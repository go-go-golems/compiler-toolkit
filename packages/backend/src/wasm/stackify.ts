// stackify.ts — which values of a mid function the Wasm emitter writes as operands on the stack instead of in locals
// (design §5.1; LLVM's WebAssemblyRegStackify). A value with one use, in its block, that is not an edge's argument,
// can be computed where it is used: its instruction moves down to just before its user's other operands' trees, and the
// tree of operands it and its user form is written in postorder. Moving it must not change what the function does:
// a pure value moves past anything; a value with an effect (it reads or writes memory or globals, calls, or traps) only
// past pure values, and past values that only read when neither writes and their traps are alike (two loads), so
// writes, calls and the order of different traps stay as they were.
//
// A value with several uses joins the tree of its first one the same way, as a `local.tee` (LLVM's tee
// stackification): it is computed where it is first read, which keeps its local's live range from starting early (a
// load a loop carries to its next iteration, read after the old value's last read, can then share the old value's
// local, and the back edge needs no copy). Its other uses must all come later: in later operands of the same user, in
// later instructions or the terminator of the block, or in other blocks.
//
// Each block is walked from its last instruction up: a root's operands are taken right to left, and each one that can
// move joins the tree (its own operands are then looked at the same way). A block's values are then in emission
// order: each tree is contiguous and in postorder, just before its root, so the liveness the locals' allocation computes
// on the block (locals.ts) is that of the code the emitter writes.
//
// Constants (and ref.func) are not values here: the emitter writes them again at every use (they are as short as a
// local.get, or nearly), so they need no local and never keep a local alive.

import type { AnyValue, Block, Fn } from '@go-go-golems/compiler-toolkit';

type AnyFn = Fn<any>;

/** ops the emitter writes at every use instead of keeping them in a local */
export const REMAT: ReadonlySet<string> = new Set(['i32.const', 'i64.const', 'f32.const', 'f64.const', 'v128.const', 'ref.null', 'ref.func']);

/** the effects that keep a value in order: everything but pure ops (no `effect`) */
const pure = (v: AnyValue): boolean => !v.op.spec.effect;
/** how a value that reads may trap: memory accesses alike, table accesses alike, others not at all */
const trapClass = (v: AnyValue): string | null =>
  v.kind === 'table.get' ? 'table' : v.kind.includes('.load') ? 'memory' : null;
/**
 * whether a and b may change order: one is pure, or both only read and cannot trap differently (two loads trap with
 * the same message, and nothing between them writes)
 */
const commute = (a: AnyValue, b: AnyValue): boolean => {
  if (pure(a) || pure(b)) return true;
  if (a.op.spec.effect !== 'read' || b.op.spec.effect !== 'read') return false;
  const ta = trapClass(a),
    tb = trapClass(b);
  return ta === null || tb === null || ta === tb;
};

/** whether a switch is written as a br_table (its condition read once) rather than a chain of comparisons */
export function switchTable(v: AnyValue): { min: number; size: number } | null {
  const cases = v.attrs.cases as unknown[];
  if (!cases.length) return { min: 0, size: 0 };
  if (!cases.every(k => typeof k === 'number' && Number.isInteger(k) && k === (k | 0))) return null;
  const ks = cases as number[];
  const min = Math.min(...ks),
    max = Math.max(...ks);
  const size = max - min + 1;
  // a table at most four times as long as the cases (and a little), else comparisons
  return size <= 4 * ks.length + 8 ? { min, size } : null;
}

/** the operands a user takes from the stack, in order: an ordinary value's arguments, a terminator's own operands */
export function stackOperands(u: AnyValue): AnyValue[] {
  if (!u.op.terminator) return u.args;
  if (u.kind === 'switch' && !switchTable(u)) return [];
  return u.own as AnyValue[];
}

/** the values written as operands: on the stack only, or also set to their local where first read (`local.tee`) */
export interface Stackified {
  stack: Set<AnyValue>;
  /** each tee value, and the operand it is computed in (its user's stack operand `slot`) */
  tee: Map<AnyValue, { user: AnyValue; slot: number }>;
}

/**
 * Decide the stack values of a function and put each block's values in emission order. Constants are in neither set:
 * they are never in a local.
 */
export function stackify(fn: AnyFn): Stackified {
  const out: Stackified = { stack: new Set(), tee: new Map() };
  for (const blk of fn.blocks) stackifyBlock(blk, out);
  return out;
}

function stackifyBlock(blk: Block<any>, { stack, tee }: Stackified): void {
  const vals = (blk.values() as AnyValue[]).filter(v => v.kind !== 'arg');
  const pos = () => new Map(vals.map((v, i) => [v, i]));
  let at = pos();
  /** whether a, at index i, may move to just before index `to`: nothing it must stay behind lies between */
  const movable = (a: AnyValue, i: number, to: number): boolean => {
    if (pure(a)) return true;
    for (let j = i + 1; j < to; j++) if (!commute(a, vals[j])) return false;
    return true;
  };
  /**
   * how a, operand k of u, can join u's tree (which starts at index `start`; `path` is the tree's root to u, each with
   * the operand it is entered by): alone ('stack'), as a tee, or not at all. A tee's other uses must all be read
   * after it: not in an earlier operand of u or of a tree above u, nor in a value that is not in the tree yet
   */
  const candidate = (a: AnyValue, u: AnyValue, k: number, start: number, path: readonly [AnyValue, number][]): 'stack' | 'tee' | null => {
    if (a.block !== blk || a.kind === 'arg' || a.kind === 'proj' || REMAT.has(a.kind) || !a.hasResult) return null;
    if (typeof a.type !== 'string' || a.type === 'tuple' || stack.has(a) || tee.has(a)) return null;
    if (a.uses.length === 1) return a.uses[0] === u ? 'stack' : null;
    const earlier = (w: AnyValue, slot: number) => stackOperands(w).some((o, j) => j < slot && o === a);
    if (earlier(u, k) || path.some(([w, slot]) => earlier(w, slot))) return null;
    for (const w of a.uses as AnyValue[]) if (w.block === blk && at.get(w)! < start) return null;
    return 'tee';
  };
  /** take u's operands into its tree, right to left; `start` is the index of the tree's first value; returns the new one */
  const walk = (u: AnyValue, start: number, path: readonly [AnyValue, number][]): number => {
    const ops = stackOperands(u);
    for (let k = ops.length - 1; k >= 0; k--) {
      const a = ops[k];
      const how = candidate(a, u, k, start, path);
      if (!how) continue;
      const i = at.get(a)!;
      if (i === undefined || i >= start || !movable(a, i, start)) continue;
      if (i !== start - 1) {
        a.moveTo(blk, { before: vals[start] });
        vals.splice(i, 1);
        vals.splice(start - 1, 0, a);
        at = pos();
      }
      if (how === 'stack') stack.add(a);
      else tee.set(a, { user: u, slot: k });
      start = walk(a, start - 1, [...path, [u, k]]);
    }
    return start;
  };
  for (let k = vals.length - 1; k >= 0; k--) {
    const v = vals[k];
    if (stack.has(v)) continue;
    k = walk(v, k, []);
  }
}
