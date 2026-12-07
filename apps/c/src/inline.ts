// inline.ts — inlining of small straight-line leaf functions into their callers, on the wasm trees. A function
// qualifies when it has no frame, calls nothing, and its body (after the passes) is a few statements without branches
// or loops followed by `return E` (or nothing, for a void function), small in all: `static inline` helpers such as
// `rotl(x, k) { return (x << k) | (x >> (32 - k)); }` or `mix32(h, v) { h ^= v; h *= K; return h ^ (h >> 16); }`.
// A call becomes the arguments stored in fresh locals of the caller (a constant or a read of a local or global, for a
// parameter the body never assigns, is substituted directly), the statements and E with every local of the callee renumbered to a fresh
// local of the caller, each copied node keeping its C position, so a trace still leads into the callee's source.
//
// The trees are separate toolkit expression graphs, one per function, with no module around them, so this is plain
// code over them, not a toolkit module pass (README: where the toolkit did not fit).

import type { FuncOut, ModuleOut } from './codegen.ts';
import { locOf } from '@go-go-golems/ctk-wasm';
import type { Node } from '@go-go-golems/ctk-wasm';

const MAX_NODES = 60;
const FORBIDDEN = new Set(['return', 'br', 'br_if', 'br_table', 'blk', 'loop', 'unreachable', 'call', 'call_indirect', 'global.set']);

/** a copy of a tree as plain data, so that inlining into one candidate does not change what another inlines */
interface Snap {
  kind: string;
  attrs: Record<string, unknown>;
  args: Snap[];
  loc: { where: string; text: string } | null;
}
const snap = (v: Node): Snap => ({ kind: v.kind, attrs: { ...(v.attrs as object) }, args: v.args.map(snap), loc: locOf(v) });

/** the body as straight-line statements and a returned value (null for void), or null if it is not that shape */
function straightLine(root: Node, returns: boolean): { stmts: Node[]; e: Node | null } | null {
  const flat: Node[] = [];
  const flatten = (v: Node) => {
    if (v.kind === 'seq') v.args.forEach(flatten);
    else if (v.kind !== 'nop') flat.push(v);
  };
  flatten(root);
  const last = flat[flat.length - 1];
  let e: Node | null = null;
  if (last && last.kind === 'return') {
    if (returns !== (last.args.length === 1)) return null;
    e = returns ? last.args[0] : null;
    flat.pop();
  } else if (returns) return null;
  return { stmts: flat, e };
}

function size(v: Node): number {
  return 1 + v.args.reduce((n: number, a: Node) => n + size(a), 0);
}

/** no control flow but `if`, no calls, no global writes (the stack pointer) */
function inlinable(v: Node): boolean {
  if (FORBIDDEN.has(v.kind)) return false;
  return v.args.every(inlinable);
}

/** reads and pure ops only (no calls, stores or writes): safe to evaluate later or twice */
export function quiet(v: Node): boolean {
  if (!(v.pure || v.kind === 'local.get' || v.kind === 'global.get' || /\.load/.test(v.kind))) return false;
  return v.args.every(quiet);
}

const isConst = (v: Node) => /^[if](32|64)\.const$/.test(v.kind);

interface Candidate {
  f: FuncOut;
  stmts: Snap[];
  e: Snap | null;
  /** parameters the body assigns (those cannot be replaced by a constant argument) */
  written: Set<number>;
}

export function inlineCalls(m: ModuleOut): number {
  const byIndex = new Map<number, Candidate>();
  for (const f of m.funcs) {
    if (f.frameLocal !== null || f.results.length > 1) continue;
    const body = straightLine(f.root, f.results.length === 1);
    if (!body) continue;
    const all = [...body.stmts, ...(body.e ? [body.e] : [])];
    if (all.reduce((n, v) => n + size(v), 0) > MAX_NODES || !all.every(inlinable)) continue;
    const written = new Set<number>();
    const scan = (v: Node) => {
      if (v.kind === 'local.set' || v.kind === 'local.tee') written.add((v.attrs as { local: number }).local);
      v.args.forEach(scan);
    };
    all.forEach(scan);
    byIndex.set(f.index, { f, stmts: body.stmts.map(snap), e: body.e ? snap(body.e) : null, written });
  }
  if (!byIndex.size) return 0;
  let count = 0;
  for (const caller of m.funcs) {
    const calls: Node[] = [];
    const find = (v: Node) => {
      if (v.kind === 'call' && byIndex.has((v.attrs as { func: number }).func) && (v.attrs as { func: number }).func !== caller.index) calls.push(v);
      for (const a of v.args) find(a);
    };
    find(caller.root);
    for (const call of calls) {
      const { f, stmts, e, written } = byIndex.get((call.attrs as { func: number }).func)!;
      const args: Node[] = [...call.args];
      call.replaceWith((b: any) => {
        const pre: Node[] = [];
        // the callee's locals: a constant for an unassigned parameter given a constant, else a fresh caller local
        const fresh = (t: string) => {
          caller.locals.push(t as FuncOut['locals'][number]);
          return caller.params.length + caller.locals.length - 1;
        };
        const direct = new Map<number, Node>();
        const local = new Map<number, number>();
        args.forEach((a, i) => {
          // a constant, or a read of a local or global, stands for a parameter the body never assigns: the body
          // writes only its own (fresh) locals and no globals, so what the read sees does not change
          if ((isConst(a) || a.kind === 'local.get' || a.kind === 'global.get') && !written.has(i)) direct.set(i, a);
          else {
            const l = fresh(f.params[i]);
            local.set(i, l);
            pre.push(b['local.set'](a, { local: l }));
          }
        });
        f.locals.forEach((t, k) => local.set(f.params.length + k, fresh(t)));
        const copy = (v: Snap): Node => {
          b.loc(v.loc?.where ?? null, v.loc?.text);
          if (v.kind === 'local.get' && direct.has(v.attrs.local as number)) {
            const c = direct.get(v.attrs.local as number)!;
            return b[c.kind]({ ...(c.attrs as object) });
          }
          const kids = v.args.map(copy);
          b.loc(v.loc?.where ?? null, v.loc?.text);
          const attrs = { ...v.attrs };
          if (v.kind === 'local.get' || v.kind === 'local.set' || v.kind === 'local.tee') attrs.local = local.get(v.attrs.local as number)!;
          return b[v.kind](...kids, attrs);
        };
        const body = [...pre, ...stmts.map(copy), ...(e ? [copy(e)] : [])];
        return body.length === 1 ? body[0] : b.seq(...body);
      });
      count++;
    }
  }
  return count;
}

/**
 * drop the defined functions no export, table slot or call reaches any more (after inlining, a `static inline`
 * function usually), and renumber the rest: calls, table and exports
 */
export function pruneFunctions(m: ModuleOut): number {
  const nImp = m.imports.length;
  const byIndex = new Map(m.funcs.map(f => [f.index, f] as const));
  const live = new Set<number>();
  const work: number[] = [];
  const mark = (i: number) => {
    if (i >= nImp && !live.has(i)) {
      live.add(i);
      work.push(i);
    }
  };
  for (const e of m.exports) mark(e.func);
  for (const t of m.table) mark(t);
  const calls = (v: Node, out: Node[]) => {
    if (v.kind === 'call') out.push(v);
    for (const a of v.args) calls(a, out);
    return out;
  };
  while (work.length) for (const c of calls(byIndex.get(work.pop()!)!.root, [])) mark((c.attrs as { func: number }).func);
  if (live.size === m.funcs.length) return 0;
  const kept = m.funcs.filter(f => live.has(f.index));
  const renum = new Map<number, number>();
  for (let i = 0; i < nImp; i++) renum.set(i, i);
  kept.forEach((f, k) => renum.set(f.index, nImp + k));
  for (const f of kept) for (const c of calls(f.root, [])) c.setAttr('func', renum.get((c.attrs as { func: number }).func)!);
  const dropped = m.funcs.length - kept.length;
  for (const f of kept) f.index = renum.get(f.index)!;
  m.funcs = kept;
  m.table = m.table.map(i => renum.get(i)!);
  m.exports = m.exports.map(e => ({ ...e, func: renum.get(e.func)! }));
  m.names = [...m.names.slice(0, nImp), ...kept.map(f => f.name)];
  return dropped;
}
