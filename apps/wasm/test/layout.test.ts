// Block layout (common/layout.ts): a loop whose back edge needs copies of its parameters gets the block with those
// copies just before its header, so that an iteration takes one branch (to the copies, which fall into the header)
// instead of two. Fibonacci's (a, b) = (b, a + b) is such a loop; its outcomes are compared with the reference
// interpreter's, natively in both builds (differential.ts). A loop's first block is aligned to 16 bytes (CTK-015
// phase 4b). A select on an integer compare is cmp + cmov even when the compare's value is used elsewhere too. A function
// whose entry branches to an early exit saves its registers only on the other path (shrink-wrapping, x64/shrink.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compile } from '../src/runtime.ts';
import { compileWasm } from '../src/backend/compile.ts';
import { I, wasm } from './asm.ts';
import { outcomes, scriptAgrees } from './differential.ts';
import type { Calls } from './differential.ts';

// a = 0, b = 1; do { (a, b) = (b, a + b) } while (--n != 0) for n = (x & 63) + 1; a (locals 1 = a, 2 = b, 3 = n)
const fibl = [
  ...I.i32(0), ...I.set(1), ...I.i32(1), ...I.set(2),
  ...I.get(0), ...I.i32(63), ...I['i32.and'], ...I.i32(1), ...I['i32.add'], ...I.set(3),
  ...I.loop(),
  ...I.get(2), ...I.get(1), ...I.get(2), ...I['i32.add'], ...I.set(2), ...I.set(1),
  ...I.get(3), ...I.i32(1), ...I['i32.sub'], ...I.tee(3), ...I.br_if(0),
  ...I.end,
  ...I.get(1),
];
const bytes = wasm({
  types: [[['i32'], ['i32']]],
  funcs: [{ type: 0, locals: ['i32', 'i32', 'i32'], export: 'fibl', body: [fibl] }],
  memory: 1,
});
const calls: Calls = [['fibl', 0], ['fibl', 1], ['fibl', 9], ['fibl', 46], ['fibl', 63]];
const reference = outcomes(compile(bytes), calls);

test('layout: the back edge copies fall into the loop header', () => {
  assert.deepEqual(reference.slice(0, 3), [{ value: 1 }, { value: 1 }, { value: 55 }]);
  for (const checked of [false, true]) {
    const asm = compileWasm(bytes, { checked, verify: true }).asm;
    const fn = asm.slice(asm.indexOf('__ctkw_f0:'), asm.indexOf('ret', asm.indexOf('__ctkw_f0:')));
    // a block of register moves, ending without a jump, followed by the label of the block its branch goes to
    const m = fn.match(/\n(\.L\w+):\n((?:  (?:mov|xchg)[^\n]*\n)+)(\.L\w+):\n/);
    assert.ok(m, `copies before the header (${checked ? 'checked' : 'plain'}):\n${fn}`);
    assert.match(fn, new RegExp(`\\n  j\\w+ ${m[1]}\\n`), 'the latch branches to the copies');
  }
});

test('layout: same outcomes natively, both builds', () => scriptAgrees('layout', bytes, calls, reference));

test('layout: the loop\'s first block is aligned', () => {
  for (const checked of [false, true]) {
    const asm = compileWasm(bytes, { checked, verify: true }).asm;
    const fn = asm.slice(asm.indexOf('__ctkw_f0:'), asm.indexOf('ret', asm.indexOf('__ctkw_f0:')));
    assert.match(fn, /\n  \.p2align 4\n\.L\w+:\n/, `an aligned block (${checked ? 'checked' : 'plain'}):\n${fn}`);
  }
});

// sel(x): a = x & 255, b = rotl(x, 24) & 255, c = a < b (unsigned); select(a, b, c) + c   (c used twice)
// selz(x): select(x, 99, eqz(x & 7))
const a = [...I.get(0), ...I.i32(255), ...I['i32.and']];
const b = [...I.get(0), ...I.i32(24), ...I['i32.rotl'], ...I.i32(255), ...I['i32.and']];
const sel = [...a, ...b, ...a, ...b, ...I['i32.lt_u'], ...I.tee(1), ...I.select, ...I.get(1), ...I['i32.add']];
const selz = [...I.get(0), ...I.i32(99), ...I.get(0), ...I.i32(7), ...I['i32.and'], ...I['i32.eqz'], ...I.select];
const selBytes = wasm({
  types: [[['i32'], ['i32']]],
  funcs: [
    { type: 0, locals: ['i32'], export: 'sel', body: [sel] },
    { type: 0, locals: [], export: 'selz', body: [selz] },
  ],
  memory: 1,
});
const selCalls: Calls = [0, 1, 0x100, 0x0201, 0x0102, 0xffff, 0x8000, 7, 8, 16, -1].flatMap(x => [['sel', x], ['selz', x]] as Calls);
const selReference = outcomes(compile(selBytes), selCalls);

test('select: cmp + cmov on a compare used twice, and on eqz', () => {
  const asm = compileWasm(selBytes, { verify: true }).asm;
  for (const f of ['__ctkw_f0:', '__ctkw_f1:']) {
    const fn = asm.slice(asm.indexOf(f), asm.indexOf('ret', asm.indexOf(f)));
    assert.match(fn, /\n  cmp [^\n]*\n  cmov\w+ /, `cmp + cmov in ${f}\n${fn}`);
    assert.doesNotMatch(fn, /\n  test [^\n]*\n  cmov/, `no test before the cmov in ${f}\n${fn}`);
  }
});

test('select: same outcomes natively, both builds', () => scriptAgrees('select', selBytes, selCalls, selReference));

// fib(x) = x < 2 ? x : fib(x - 1) + fib(x - 2), with x = (x & 15) on the way in: an early exit, then calls
const fibr = [
  ...I.get(0), ...I.i32(15), ...I['i32.and'], ...I.set(0),
  ...I.get(0), ...I.i32(2), ...I['i32.lt_u'], ...I.if('i32'),
  ...I.get(0),
  ...I.else,
  ...I.get(0), ...I.i32(1), ...I['i32.sub'], ...I.call(0), ...I.get(0), ...I.i32(2), ...I['i32.sub'], ...I.call(0), ...I['i32.add'],
  ...I.end,
];
const fibBytes = wasm({ types: [[['i32'], ['i32']]], funcs: [{ type: 0, locals: [], export: 'fib', body: [fibr] }], memory: 1 });
const fibCalls: Calls = [0, 1, 2, 3, 10, 15, 17, -1].map(x => ['fib', x] as [string, number]);
const fibReference = outcomes(compile(fibBytes), fibCalls);

test('shrink-wrapping: the early exit returns without saving registers; the other path saves them', () => {
  assert.deepEqual(fibReference.slice(0, 5), [{ value: 0 }, { value: 1 }, { value: 1 }, { value: 2 }, { value: 55 }]);
  const asm = compileWasm(fibBytes, { verify: true }).asm;
  const start = asm.indexOf('__ctkw_f0:');
  const fn = asm.slice(start, asm.indexOf('.p2align', start + 12));
  const lines = fn.split('\n').filter(l => l.startsWith('  '));
  assert.ok(!lines[0]!.startsWith('  push'), `no push before the test:\n${fn}`);
  assert.match(fn, /\n  push /, `a push on the path with calls:\n${fn}`);
  // a ret right after a non-pop instruction: the early exit
  assert.ok(lines.some((l, i) => l === '  ret' && i > 0 && !lines[i - 1]!.startsWith('  pop') && !lines[i - 1]!.startsWith('  add rsp')), fn);
});

test('shrink-wrapping: same outcomes natively, both builds', () => scriptAgrees('shrink', fibBytes, fibCalls, fibReference));
