// inline.ts — inlining of small leaf functions into their callers, on the wasm trees. A function qualifies when its
// whole body is `return E` (after the passes), with no frame, no branches, no assignments, E reading only the
// parameters and being small; `static inline uint32_t rotl(uint32_t x, uint32_t k) { return (x << k) | (x >> (32 -
// k)); }` is the case this exists for. A call becomes the arguments stored in fresh locals of the caller (constants,
// and side-effect-free reads when no argument has effects, are substituted directly) and a copy of E, each copied
// node keeping its C position, so a trace still leads into the callee's source.
//
// The trees are separate toolkit expression graphs, one per function, with no module around them, so this is plain
// code over them, not a toolkit module pass (README: where the toolkit did not fit).

import type { FuncOut, ModuleOut } from './codegen.ts';
import { locOf } from './emit.ts';
import type { Node } from './wir.ts';

const MAX_NODES = 40;
const CONTROL = new Set(['return', 'br', 'br_if', 'br_table', 'blk', 'loop', 'local.set', 'local.tee', 'global.set', 'unreachable']);

/** E of a body that is just `return E` (nested seqs and anything after the return ignored), else null */
function returnedExpr(root: Node): Node | null {
  let v = root;
  for (;;) {
    if (v.kind === 'return') return v.args.length === 1 ? v.args[0] : null;
    if (v.kind !== 'seq' || !v.args.length) return null;
    v = v.args[0];
  }
}

function size(v: Node): number {
  return 1 + v.args.reduce((n: number, a: Node) => n + size(a), 0);
}

/** E is copyable into any caller: no control flow, no writes, reads only parameters */
function inlinable(e: Node, nparams: number): boolean {
  if (CONTROL.has(e.kind)) return false;
  if (e.kind === 'local.get' && (e.attrs as { local: number }).local >= nparams) return false;
  return e.args.every((a: Node) => inlinable(a, nparams));
}

/** reads and pure ops only (no calls, stores or writes): safe to evaluate later or twice */
export function quiet(v: Node): boolean {
  if (!(v.pure || v.kind === 'local.get' || v.kind === 'global.get' || /\.load/.test(v.kind))) return false;
  return v.args.every(quiet);
}

const isConst = (v: Node) => /^[if](32|64)\.const$/.test(v.kind);

/** a copy of a tree as plain data, so that inlining into one candidate does not change what another inlines */
interface Snap {
  kind: string;
  attrs: Record<string, unknown>;
  args: Snap[];
  loc: { where: string; text: string } | null;
}
const snap = (v: Node): Snap => ({ kind: v.kind, attrs: { ...(v.attrs as object) }, args: v.args.map(snap), loc: locOf(v) });

export function inlineCalls(m: ModuleOut): number {
  const byIndex = new Map<number, { f: FuncOut; e: Snap }>();
  for (const f of m.funcs) {
    if (f.frameLocal !== null || f.results.length !== 1) continue;
    const e = returnedExpr(f.root);
    if (e && size(e) <= MAX_NODES && inlinable(e, f.params.length)) byIndex.set(f.index, { f, e: snap(e) });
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
      const { f, e } = byIndex.get((call.attrs as { func: number }).func)!;
      const args: Node[] = [...call.args];
      const allQuiet = args.every(quiet);
      call.replaceWith((b: any) => {
        const pre: Node[] = [];
        const subst: ((b: any) => Node)[] = args.map((a, i) => {
          if (isConst(a) || (allQuiet && a.kind === 'local.get')) {
            const k = a.kind,
              at = { ...(a.attrs as object) };
            return (bb: any) => bb[k](at);
          }
          caller.locals.push(f.params[i]);
          const local = caller.params.length + caller.locals.length - 1;
          pre.push(b['local.set'](a, { local }));
          return (bb: any) => bb['local.get']({ local });
        });
        const copy = (v: Snap): Node => {
          if (v.kind === 'local.get') {
            b.loc(v.loc?.where ?? null, v.loc?.text);
            return subst[v.attrs.local as number](b);
          }
          const kids = v.args.map(copy);
          b.loc(v.loc?.where ?? null, v.loc?.text);
          return b[v.kind](...kids, { ...v.attrs });
        };
        const body = copy(e);
        return pre.length ? b.seq(...pre, body) : body;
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
