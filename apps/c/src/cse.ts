// cse.ts — common subexpressions of local arithmetic (C3): an integer expression of locals and constants, such as the
// address `i << 2` of `a[i]`, computed more than once in one region (below) with none of its locals written in
// between, is computed once into a fresh local (`local.tee` at its first evaluation) and read from it afterwards. The
// point is less the arithmetic saved than what the engines see: apps/wasm turns locals into SSA values, so the load
// and the store of `t = a[i]; a[i] = a[j]; a[j] = t` then use one address value, and its bounds-check passes
// (opt/checks.ts: merged and dominated checks) see that the store's check is the load's.
//
// Exact by construction: the expressions read only locals and constants (no memory, globals or calls) and cannot trap,
// so evaluating one once instead of several times changes nothing but the count, as long as no local it reads is
// written between its first evaluation and a reuse. A region is the body of a function, `blk` or `loop` or an arm of
// an `if`, with the statements of the label-less `seq`s in it: each statement dominates the next within one execution
// of the region (structured control: a branch leaves the region or restarts a loop's, and nothing is carried from one
// execution to the next). Only the unconditionally evaluated part of a statement is looked at (an `if`'s condition,
// not its arms; nested lists are regions of their own), nested candidates included (rounds, below). A statement that
// writes a local an expression reads ends that expression's reuse, and an occurrence in such a statement is left alone
// (the write could come before it).

import type { FuncOut, ModuleOut } from './codegen.ts';
import { locOf } from './emit.ts';
import { resultType } from './wir.ts';
import type { Node } from './wir.ts';

export const OPS = new Set<string>();
for (const w of ['i32', 'i64']) for (const o of ['add', 'sub', 'mul', 'and', 'or', 'xor', 'shl', 'shr_s', 'shr_u', 'rotl', 'rotr']) OPS.add(`${w}.${o}`);
for (const o of ['i32.wrap_i64', 'i64.extend_i32_s', 'i64.extend_i32_u', 'i32.extend8_s', 'i32.extend16_s']) OPS.add(o);
const LEAVES = new Set(['local.get', 'i32.const', 'i64.const']);

/** an expression of OPS over locals and constants, with at least one op and one local */
function candidate(v: Node): boolean {
  if (!OPS.has(v.kind)) return false;
  let local = false;
  const ok = (x: Node): boolean => {
    if (x.kind === 'local.get') return (local = true);
    if (LEAVES.has(x.kind)) return true;
    return OPS.has(x.kind) && x.args.every(ok);
  };
  return ok(v) && local;
}

export const keyOf = (v: Node): string =>
  `${v.kind}${JSON.stringify(v.attrs, (_, x) => (typeof x === 'bigint' ? `${x}n` : x))}(${v.args.map(keyOf).join(',')})`;

function readsOf(v: Node, out = new Set<number>()): Set<number> {
  if (v.kind === 'local.get') out.add((v.attrs as { local: number }).local);
  for (const a of v.args) readsOf(a, out);
  return out;
}
export function writesOf(v: Node, out = new Set<number>()): Set<number> {
  if (v.kind === 'local.set' || v.kind === 'local.tee') out.add((v.attrs as { local: number }).local);
  for (const a of v.args) writesOf(a, out);
  return out;
}
/** erase a replaced tree's nodes that nothing uses any more (a node still used, such as a reused operand, stays) */
export function eraseOrphans(v: Node): void {
  if (v.erased || v.uses.length) return;
  const kids = [...v.args];
  v.erase();
  for (const a of kids) eraseOrphans(a);
}

const meets = (a: Set<number>, b: Set<number>): boolean => {
  for (const x of a) if (b.has(x)) return true;
  return false;
};

/**
 * the candidates a statement evaluates unconditionally, nested ones included, in evaluation order (operands first). A
 * `seq` inside it is part of it (no label: its children run in order, as an inlined call's statements do); a `blk` or
 * `loop` and the arms of an `if` are regions of their own (a branch can skip the rest of them), queued in `regions`
 */
function occurrences(s: Node, out: Node[], regions: Node[][]): Node[] {
  if (s.kind === 'blk' || s.kind === 'loop') {
    regions.push([...s.args]);
    return out;
  }
  if (s.kind === 'if') {
    regions.push([s.args[1]], [s.args[2]]);
    return occurrences(s.args[0], out, regions);
  }
  for (const a of s.args) occurrences(a, out, regions);
  if (candidate(s)) out.push(s);
  return out;
}

const sizeOf = (v: Node): number => 1 + v.args.reduce((a: number, x: Node) => a + sizeOf(x), 0);
function nodesOf(v: Node, out: Set<Node>): void {
  out.add(v);
  for (const a of v.args) nodesOf(a, out);
}

interface Window {
  reads: Set<number>;
  occs: Node[];
}

/**
 * the CSE of one function, in rounds: a round shares the expressions that occur more than once, the largest first and
 * none inside another one shared in the same round (an expression nested in a shared one, `w + (i << 2)` in
 * `w + (i << 2) - 60`, is shared by the next round, where it occurs in the first copy and elsewhere). Returns the
 * number of expressions shared.
 */
export function cseFunction(f: FuncOut): number {
  let total = 0;
  for (let round = 0; round < 8; round++) {
    const n = cseRound(f);
    if (!n) break;
    total += n;
  }
  return total;
}

function cseRound(f: FuncOut): number {
  const windows: Window[] = [];
  const regions: Node[][] = [[f.root]];
  while (regions.length) {
    const avail = new Map<string, Window>();
    // a region's statements in order; a statement that is a `seq` is its statements (no label, so in order)
    const visit = (s: Node): void => {
      if (s.kind === 'seq') return s.args.forEach(visit);
      const w = writesOf(s);
      for (const v of occurrences(s, [], regions)) {
        const r = readsOf(v);
        if (meets(r, w)) continue;
        const k = keyOf(v);
        let win = avail.get(k);
        if (!win) {
          avail.set(k, (win = { reads: r, occs: [] }));
          windows.push(win);
        }
        win.occs.push(v);
      }
      for (const [k, win] of avail) if (meets(win.reads, w)) avail.delete(k);
    };
    regions.pop()!.forEach(visit);
  }
  let n = 0;
  const claimed = new Set<Node>();
  const chosen = windows.filter(w => w.occs.length >= 2).sort((a, b) => sizeOf(b.occs[0]) - sizeOf(a.occs[0]));
  for (const win of chosen) {
    if (win.occs.some(v => claimed.has(v))) continue;
    for (const v of win.occs) nodesOf(v, claimed);
    const [first, ...rest] = win.occs;
    const t = resultType(first.kind) as FuncOut['locals'][number];
    f.locals.push(t);
    const local = f.params.length + f.locals.length - 1;
    const copy = (b: any, v: Node): Node => {
      const kids = v.args.map((a: Node) => copy(b, a));
      const loc = locOf(v);
      b.loc(loc?.where ?? null, loc?.text);
      return b[v.kind](...kids, { ...(v.attrs as object) });
    };
    first.replaceWith((b: any) => {
      const e = copy(b, first);
      const loc = locOf(first);
      b.loc(loc?.where ?? null, loc?.text);
      return b['local.tee'](e, { local });
    });
    for (const a of first.args) eraseOrphans(a);
    for (const v of rest) {
      const loc = locOf(v);
      v.replaceWith((b: any) => {
        b.loc(loc?.where ?? null, loc?.text);
        return b['local.get']({ local });
      });
      for (const a of v.args) eraseOrphans(a);
    }
    n++;
  }
  return n;
}

export function cse(m: ModuleOut): number {
  let n = 0;
  for (const f of m.funcs) n += cseFunction(f);
  return n;
}
