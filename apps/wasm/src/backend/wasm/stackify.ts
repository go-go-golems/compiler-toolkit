// stackify.ts — which values of a mid function the Wasm emitter writes as operands on the stack instead of in locals
// (design §5.1; LLVM's WebAssemblyRegStackify). A value with one use, in its block, that is not an edge's argument,
// can be computed where it is used: its instruction moves down to just before its user's other operands' trees, and the
// tree of operands it and its user form is written in postorder. Moving it must not change what the function does:
// a pure value moves past anything; a value with an effect (it reads or writes memory or globals, calls, or traps) only
// past pure values, and past values that only read when neither writes and their traps are alike (two loads), so
// writes, calls and the order of different traps stay as they were.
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

/**
 * Decide the stack values of a function and put each block's values in emission order. Returns the set of values
 * written as operands (constants are not in it: they are never in a local).
 */
export function stackify(fn: AnyFn): Set<AnyValue> {
  const stack = new Set<AnyValue>();
  for (const blk of fn.blocks) stackifyBlock(blk, stack);
  return stack;
}

function stackifyBlock(blk: Block<any>, stack: Set<AnyValue>): void {
  const vals = (blk.values() as AnyValue[]).filter(v => v.kind !== 'arg');
  const pos = () => new Map(vals.map((v, i) => [v, i]));
  let at = pos();
  /** whether a, at index i, may move to just before index `to`: nothing it must stay behind lies between */
  const movable = (a: AnyValue, i: number, to: number): boolean => {
    if (pure(a)) return true;
    for (let j = i + 1; j < to; j++) if (!commute(a, vals[j])) return false;
    return true;
  };
  const candidate = (a: AnyValue, u: AnyValue): boolean =>
    a.block === blk &&
    a.kind !== 'arg' &&
    a.kind !== 'proj' &&
    !REMAT.has(a.kind) &&
    a.hasResult &&
    typeof a.type === 'string' &&
    a.type !== 'tuple' &&
    a.uses.length === 1 &&
    a.uses[0] === u;
  /** take u's operands into its tree, right to left; `start` is the index of the tree's first value; returns the new one */
  const walk = (u: AnyValue, start: number): number => {
    const ops = stackOperands(u);
    for (let k = ops.length - 1; k >= 0; k--) {
      const a = ops[k];
      if (!candidate(a, u) || stack.has(a)) continue;
      const i = at.get(a)!;
      if (i === undefined || i >= start || !movable(a, i, start)) continue;
      if (i !== start - 1) {
        a.moveTo(blk, { before: vals[start] });
        vals.splice(i, 1);
        vals.splice(start - 1, 0, a);
        at = pos();
      }
      stack.add(a);
      start = walk(a, start - 1);
    }
    return start;
  };
  for (let k = vals.length - 1; k >= 0; k--) {
    const v = vals[k];
    if (stack.has(v)) continue;
    k = walk(v, k);
  }
}
