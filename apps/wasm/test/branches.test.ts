// Branches on combined conditions (ctk-backend's common/branches.ts, CTK-JS-017 D10) in the selected code: functions
// that branch on `&&`, `||`, a select of compares and nestings of them, with edge arguments on both sides (a br_if that
// carries a value), in a loop, and with i64 and f64 compares.
//   - x86-64 and AArch64: no setcc (cset) is left in those functions: every compare is fused with a branch; with the
//     pass off (`splitBranches: false`), they are there.
//   - AArch64 redoes a compare whose value has other uses at the branch (x86-64's rule): cmp and b.cond, not cset and
//     cbnz.
//   - RV32: the selected machine IR has no compare value either, and the emulator gives the reference outcomes.
//   - The outcomes are the reference interpreter's on the interpreter after the passes and natively in both builds
//     (differential.ts; the machine's own target).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compile } from '../src/runtime.ts';
import { compileWasm } from '../src/compile.ts';
import { compileRv32Image } from '../src/rv32/compile.ts';
import { EmuRuntime } from '@go-go-golems/ctk-backend/rv32';
import type { AnyValue, Fn } from '@go-go-golems/compiler-toolkit';
import { I, wasm } from './asm.ts';
import { outcomes, scriptAgrees } from './differential.ts';
import type { Calls } from './differential.ts';

const OP = { 'i32.gt_s': [0x4a], 'i32.eq': [0x46], 'i32.or': [0x72], 'i32.shr_u': [0x76], 'f64.lt': [0x63], 'i64.gt_s': [0x55], 'i64.extend_i32_s': [0xac] };
// the parameter's fields: a = x & 15, b = (x >> 4) & 15, c = (x >> 8) & 15 (locals 1, 2, 3)
const field = (shift: number, local: number) => [...I.get(0), ...I.i32(shift), ...OP['i32.shr_u'], ...I.i32(15), ...I['i32.and'], ...I.set(local)];
const fields = [...field(0, 1), ...field(4, 2), ...field(8, 3)];
const a = I.get(1),
  b = I.get(2),
  c = I.get(3);
const lt = (x: number[], k: number) => [...x, ...I.i32(k), ...I['i32.lt_s']];
const gt = (x: number[], k: number) => [...x, ...I.i32(k), ...OP['i32.gt_s']];
const eq = (x: number[], k: number) => [...x, ...I.i32(k), ...OP['i32.eq']];
const and = (p: number[], q: number[]) => [...p, ...q, ...I['i32.and']];
const or = (p: number[], q: number[]) => [...p, ...q, ...OP['i32.or']];
/** cond ? p : q, as Wasm's select (the condition last) */
const sel = (cond: number[], p: number[], q: number[]) => [...p, ...q, ...cond, ...I.select];
/**
 * A branch on cond that carries a value to its target, and an if on it: (cond ? 100 + a : 200 + b) * 3 + c. The br_if
 * passes 100 + a along its taken edge (an edge argument), the fallthrough computes the other.
 */
const branchOn = (cond: number[]) => [
  ...fields,
  ...I.block('i32'), ...a, ...I.i32(100), ...I['i32.add'], ...cond, ...I.br_if(0), ...I.drop, ...b, ...I.i32(200), ...I['i32.add'], ...I.end,
  ...I.i32(3), ...I['i32.mul'], ...c, ...I['i32.add'],
];
const CONDS: Record<string, number[]> = {
  and: and(lt(a, 5), gt(b, 7)),
  or: or(lt(a, 5), gt(b, 7)),
  select: sel(lt(a, 5), gt(b, 7), eq(c, 3)),
  nested: or(and(lt(a, 5), gt(b, 7)), and(eq(c, 3), [...a, ...b, ...OP['i32.gt_s']])),
  chain: or(or(eq(a, 0), eq(b, 0)), or(eq(c, 0), gt(a, 11))),
};
// count the low zero bits of x, at most 16: while (i < 16 && ((x >> i) & 1) == 0) i++ (local 1 = i)
const loop = [
  ...I.block(), ...I.loop(),
  ...and(lt(I.get(1), 16), [...I.get(0), ...I.get(1), ...OP['i32.shr_u'], ...I.i32(1), ...I['i32.and'], ...I['i32.eqz']]),
  ...I['i32.eqz'], ...I.br_if(1),
  ...I.get(1), ...I.i32(1), ...I['i32.add'], ...I.set(1), ...I.br(0),
  ...I.end, ...I.end, ...I.get(1),
];
// i64 and f64 compares: (f64(a) < 2.5 || i64(b) > 7) && c != 4
const wide = branchOn(
  and(or([...a, ...I['f64.convert_i32_s'], ...I.f64bits(2.5), ...OP['f64.lt']], [...b, ...OP['i64.extend_i32_s'], ...I.i64(7n), ...OP['i64.gt_s']]), [...c, ...I.i32(4), ...I['i32.ne']]),
);

const NAMES = [...Object.keys(CONDS), 'loop', 'wide'];
const bytes = wasm({
  types: [[['i32'], ['i32']]],
  funcs: [
    ...Object.entries(CONDS).map(([name, cond]) => ({ type: 0, locals: ['i32', 'i32', 'i32'] as const, export: name, body: [branchOn(cond)] })),
    { type: 0, locals: ['i32'] as const, export: 'loop', body: [loop] },
    { type: 0, locals: ['i32', 'i32', 'i32'] as const, export: 'wide', body: [wide] },
  ].map(f => ({ ...f, locals: [...f.locals] })),
});
// every combination of a, b and c in 0, 3, 5, 8, 12, and a few others
const XS: number[] = [];
for (const z of [0, 3, 5, 8, 12]) for (const y of [0, 3, 5, 8, 12]) for (const x of [0, 3, 5, 8, 12]) XS.push(x + 16 * y + 256 * z);
XS.push(-1, 0x8000, 0x7fffffff, -0x80000000, 1 << 16);
const calls: Calls = NAMES.flatMap(n => XS.map(x => [n, x] as [string, number]));
const reference = outcomes(compile(bytes), calls);

/** the text of each function of x86-64 or AArch64 assembler output */
const bodies = (asm: string): string[] => asm.split(/^(?=__ctkw_f\d+:)/m);

test('x86-64 and AArch64: every compare of a combined condition is fused with a branch (no setcc, no cset)', () => {
  for (const [target, re] of [
    ['x64', /\n\s+set[a-z]+\s/],
    ['a64', /\n\s+cset\s/],
  ] as const) {
    const on = compileWasm(bytes, { target, verify: true }).asm;
    const off = compileWasm(bytes, { target, verify: true, splitBranches: false }).asm;
    assert.ok(re.test(off), `${target}: without the pass, the conditions are computed`);
    assert.ok(!re.test(on), `${target}: with the pass, no condition is computed:\n${bodies(on).filter(p => re.test(p)).join('\n')}`);
  }
});

test('RV32: no compare value is left in the selected code; the emulator gives the reference outcomes', () => {
  const compares = (c: ReturnType<typeof compileRv32Image>, index: number) =>
    ((c.mir.fns as Fn<any>[]).find(f => f.meta.index === index)!.values() as AnyValue[]).filter(v => v.kind === 'setcc' || v.kind === 'setcci' || (v.kind === 'un' && /^s(eq|ne)z$/.test(v.attrs.o))).length;
  const on = compileRv32Image(bytes, { verify: true });
  const off = compileRv32Image(bytes, { verify: true, splitBranches: false });
  // the i64 and f64 compares are legalized after the split (pairs of words, helper calls): not counted
  for (let i = 0; i < NAMES.length - 1; i++) {
    assert.ok(compares(off, i) > 0, `${NAMES[i]}: without the pass`);
    assert.equal(compares(on, i), 0, NAMES[i]);
  }
  const rt = new EmuRuntime();
  const inst = rt.instantiate(on.image, () => undefined);
  calls.forEach(([f, x], i) => {
    const e = inst.exports.get(f);
    assert.ok(e && e.kind === 'func');
    const o = reference[i]!;
    assert.ok('value' in o);
    assert.equal(Number(rt.call(e.value as number, [BigInt(x >>> 0)])[0]) | 0, (o.value as number) | 0, `${f}(${x})`);
  });
});

test('combined conditions: the reference outcomes natively, both builds', () => scriptAgrees('branches', bytes, calls, reference));

test('AArch64: a compare whose value is also used elsewhere is done again by its branch (cmp and b.cond, not cbnz)', () => {
  // t = x < 5; r = t ? 10 : 20; return r + t
  const body = [...I.get(0), ...I.i32(5), ...I['i32.lt_s'], ...I.tee(1), ...I.if('i32'), ...I.i32(10), ...I.else, ...I.i32(20), ...I.end, ...I.get(1), ...I['i32.add']];
  const m = wasm({ types: [[['i32'], ['i32']]], funcs: [{ type: 0, locals: ['i32'], export: 'redo', body: [body] }] });
  const f = bodies(compileWasm(m, { target: 'a64', verify: true }).asm).find(p => p.startsWith('__ctkw_f0:'))!;
  assert.match(f, /\n\s+b\.lt\s/);
  assert.doesNotMatch(f, /\n\s+(cbnz|cbz|tbnz|tbz)\s/);
});
