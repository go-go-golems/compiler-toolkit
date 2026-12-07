// Block layout (common/layout.ts): a loop whose back edge needs copies of its parameters gets the block with those
// copies just before its header, so that an iteration takes one branch (to the copies, which fall into the header)
// instead of two. Fibonacci's (a, b) = (b, a + b) is such a loop; its outcomes are compared with the reference
// interpreter's, natively in both builds (differential.ts). A loop's first block is aligned to 16 bytes (CTK-015
// phase 4b).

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
