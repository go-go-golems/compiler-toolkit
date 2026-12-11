// Branches on combined conditions (common/branches.ts, CTK-JS-017 D10): each rule on a mid function, run on the
// interpreter over every combination of its inputs before and after the pass, and the shape it leaves (every split
// branch on a predicate, the moved compares in the new blocks, the cold mark carried); and what it leaves alone. The
// selected code is apps/wasm's test/branches.test.ts (x86-64, AArch64 and RV32), with the native runs.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue } from '@go-go-golems/compiler-toolkit';
import { COLD, Mid } from '@go-go-golems/ctk-mid';
import { splitBranches } from '../src/common/branches.ts';

type V = AnyValue;
type B = AnyBuilder & Record<string, (...a: unknown[]) => V>;
/** builds the condition from the three parameters (and the builder) */
type Cond = (b: B, x: V, y: V, z: V) => V;

const k = (b: B, n: number) => b['i32.const'](n);
const lt = (b: B, x: V, n: number) => b['i32.lt_s'](x, k(b, n));
const gt = (b: B, x: V, n: number) => b['i32.gt_s'](x, k(b, n));
const eq = (b: B, x: V, n: number) => b['i32.eq'](x, k(b, n));

/**
 * f(x, y, z) = cond ? x * 3 + z : y - z, the two targets reached with edge arguments (x, z) and (y, z): the arguments
 * must reach every new edge to their target. `cold` marks the entry, where the branch is, as cold.
 */
function build(cond: Cond, opts: { hint?: unknown; cold?: boolean; extra?: (b: B, c: V) => V } = {}) {
  const mod = Mid.module();
  const fn = mod.fn('f', [null, null, null], (b0: unknown, x0: unknown, y0: unknown, z0: unknown) => {
    const b = b0 as B;
    const [x, y, z] = [x0, y0, z0] as V[];
    const T = b.block('T'),
      F = b.block('F');
    const [tp, tq] = b.params(T, 2) as V[];
    const [fp, fq] = b.params(F, 2) as V[];
    const c = cond(b, x, y, z);
    // a second use of the condition, when a case wants one (the branch must then keep it)
    const keep = opts.extra ? opts.extra(b, c) : null;
    if (opts.cold) COLD.set(b.current as object, true);
    b.br(c, T.to(x, z), F.to(y, z), ...(opts.hint === undefined ? [] : [opts.hint]));
    b.at(T);
    const rt = b['i32.add'](b['i32.mul'](tp, k(b, 3)), tq);
    b.ret(keep ? b['i32.add'](rt, keep) : rt);
    b.at(F);
    const rf = b['i32.sub'](fp, fq);
    b.ret(keep ? b['i32.add'](rf, keep) : rf);
  });
  return { mod, fn };
}

const INPUTS = [-7, -1, 0, 1, 3, 5, 8];
function results(mod: { run(name: string, args: unknown[]): unknown }): unknown[] {
  const out: unknown[] = [];
  for (const x of INPUTS) for (const y of INPUTS) for (const z of INPUTS) out.push(mod.run('f', [x, y, z]));
  return out;
}

const PRED = /^(i32|i64|f32|f64)\.(eq|ne|lt|gt|le|ge|eqz|add_overflow|sub_overflow|mul_overflow)/;
/** the pass applied: results agree with the unsplit function's, SSA verifies; returns the split function */
function splitAgrees(cond: Cond, opts: Parameters<typeof build>[1] = {}) {
  const before = results(build(cond, opts).mod);
  const { mod, fn } = build(cond, opts);
  fn.apply(splitBranches);
  fn.apply(tk.std.verifySSA);
  assert.deepEqual(results(mod), before);
  return fn;
}
/** every branch is on a predicate defined in its own block, and no and, or or select is left */
function allFused(fn: ReturnType<typeof build>['fn']): void {
  for (const t of fn.values('br') as V[]) {
    const c = t.args[0] as V;
    assert.match(c.kind, PRED, `${t} branches on ${c.kind}`);
    assert.equal(c.block, t.block, `${c} is in ${(c.block as { name: string }).name}, its branch in ${(t.block as { name: string }).name}`);
  }
  for (const kind of ['i32.and', 'i32.or', 'select'] as const) assert.equal(fn.values(kind).length, 0, `${kind} left`);
}
const branches = (fn: ReturnType<typeof build>['fn']) => fn.values('br').length;

test('and, or: one branch per compare, the second compare in the new block', () => {
  for (const op of ['i32.and', 'i32.or']) {
    const fn = splitAgrees((b, x, y) => b[op](lt(b, x, 2), gt(b, y, 0)));
    allFused(fn);
    assert.equal(branches(fn), 2);
    assert.equal(fn.blocks.length, 4);
  }
});

test('select of compares: a branch on the selector, then one per arm', () => {
  const fn = splitAgrees((b, x, y, z) => b.select(lt(b, x, 2), gt(b, y, 0), eq(b, z, 3)));
  allFused(fn);
  assert.equal(branches(fn), 3);
});

test('select with a constant arm (|| and && as mid simplifies them): the constant is its target directly', () => {
  // c ? 1 : d is c || d; c ? d : 0 is c && d
  for (const [a, bb] of [
    [1, null],
    [null, 0],
    [7, null], // any constant other than 0 is true
  ] as const) {
    const fn = splitAgrees((b, x, y, z) => b.select(a === null ? gt(b, y, 0) : k(b, a), bb === null ? gt(b, y, 0) : k(b, bb), lt(b, z, 1)));
    allFused(fn);
    assert.equal(branches(fn), 2);
  }
});

test('a select whose constant arms both go one way: the other target, now unreachable, is removed', () => {
  // Wasm's select.0 spec module: br (select 2 3 x) T F, with F's block only reached from that branch
  for (const arms of [[2, 3], [0, 0]]) {
    const fn = splitAgrees((b, x) => b.select(k(b, arms[0]!), k(b, arms[1]!), x));
    assert.equal(fn.blocks.length, 2);
  }
});

test('nested combinations and chains split fully', () => {
  const cases: Cond[] = [
    (b, x, y, z) => b['i32.or'](b['i32.and'](lt(b, x, 2), gt(b, y, 0)), b['i32.and'](eq(b, z, 3), lt(b, y, 5))),
    (b, x, y, z) => b['i32.and'](lt(b, x, 2), b['i32.or'](gt(b, y, 0), eq(b, z, 3))),
    (b, x, y, z) => b['i32.or'](b['i32.or'](lt(b, x, -1), gt(b, y, 4)), b['i32.or'](eq(b, z, 0), eq(b, x, 8))),
    (b, x, y, z) => b.select(b['i32.and'](lt(b, x, 2), gt(b, y, 0)), k(b, 0), b['i32.or'](eq(b, z, 3), lt(b, y, 0))),
  ];
  const want = [4, 3, 4, 4];
  cases.forEach((c, i) => {
    const fn = splitAgrees(c);
    allFused(fn);
    assert.equal(branches(fn), want[i], `case ${i}`);
  });
});

test('a negated combination: the branch on it with the targets swapped, then split', () => {
  const fn = splitAgrees((b, x, y, z) => b['i32.eqz'](b['i32.and'](lt(b, x, 2), b['i32.or'](gt(b, y, 0), eq(b, z, 3)))));
  allFused(fn);
  assert.equal(branches(fn), 3);
  assert.equal(fn.values('i32.eqz').length, 0);
});

test('i64 and f64 compares, zero tests and overflow predicates are conditions', () => {
  const fn = splitAgrees((b, x, y, z) =>
    b['i32.and'](
      b['i32.or'](b['i64.lt_s'](b['i64.extend_i32_s'](x), b['i64.const'](2n)), b['i32.eqz'](z)),
      b['i32.or'](b['f64.gt'](b['f64.convert_i32_s'](y), b['f64.const']({ bits: 0n } as never)), b['i32.add_overflow'](x, y)),
    ),
  );
  allFused(fn);
  assert.equal(branches(fn), 4);
});

test('a condition with another use, an and of values that are not 0 or 1, and a hinted branch stay combined', () => {
  // the and is also returned: splitting would compute both compares anyway
  let fn = splitAgrees((b, x, y) => b['i32.and'](lt(b, x, 2), gt(b, y, 0)), { extra: (_, c) => c });
  assert.equal(branches(fn), 1);
  // x & y is not x && y
  fn = splitAgrees((b, x, y) => b['i32.and'](x, y));
  assert.equal(branches(fn), 1);
  fn = splitAgrees((b, x, y) => b['i32.and'](lt(b, x, 2), b['i32.and'](y, k(b, 4))));
  assert.equal(branches(fn), 1);
  fn = splitAgrees((b, x, y) => b['i32.or'](lt(b, x, 2), gt(b, y, 0)), { hint: 'likely' });
  assert.equal(branches(fn), 1);
});

test('a compare with another use stays where it is; a cold branch makes cold blocks, a hot one hot blocks', () => {
  // y > 0 is also an operand of the T block's result: it stays in the entry, read by the new block's branch
  const fn = splitAgrees((b, x, y) => b['i32.and'](lt(b, x, 2), gt(b, y, 0)), { extra: (_, c) => c.args[1] as V });
  assert.equal(branches(fn), 2);
  for (const t of fn.values('br') as V[]) assert.equal((t.args[0] as V).block, fn.entry);
  assert.ok(fn.blocks.every(blk => !COLD.has(blk)));
  const cold = splitAgrees((b, x, y) => b['i32.or'](lt(b, x, 2), gt(b, y, 0)), { cold: true });
  const added = cold.blocks.filter(blk => blk.name.startsWith('entry.'));
  assert.equal(added.length, 1);
  assert.ok(COLD.has(added[0]!));
});
