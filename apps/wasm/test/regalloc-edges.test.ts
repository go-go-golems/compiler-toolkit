// A jump that passes many spilled values to its target's parameters. The allocator used to reload every spilled
// edge argument just before the jump, so all the reloads (values that may not be spilled again) had to be in
// registers at once; with more of them than registers, allocation failed with "no register left for a value that
// cannot be spilled". ctk-c's scanf (apps/c/libc/src/scanf.c, `vscan`) hit it: a loop's back edge passing 18 values.
// Now the target's parameter is spilled too and each edge stores into its slot, one value at a time.
//
// The function: 24 values, each updated every round of a loop from its neighbour, then a call (which clobbers the
// caller-saved registers), and the back edge passing all 24 to the loop header.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compile } from '../src/runtime.ts';
import { compileWasm } from '../src/backend/compile.ts';
import { I, wasm } from './asm.ts';
import { outcomes, scriptAgrees } from './differential.ts';
import type { Calls } from './differential.ts';

const N = 24;
const v = (i: number) => 1 + i; // locals 1 … N; local N + 1 counts the rounds
const counter = N + 1;
const body = [
  ...Array.from({ length: N }, (_, i) => [...I.get(0), ...I.i32(i * 7 + 1), ...I['i32.add'], ...I.set(v(i))]).flat(),
  ...I.i32(3), ...I.set(counter),
  ...I.loop(),
  // v[i] ^= rotl(v[i + 1], i + 1): every value is read and written each round, before the call, so the new values
  // live across it (and are spilled) and the loop's parameters do not
  ...Array.from({ length: N }, (_, i) => [...I.get(v(i)), ...I.get(v((i + 1) % N)), ...I.i32(i + 1), ...I['i32.rotl'], ...I['i32.xor'], ...I.set(v(i))]).flat(),
  ...I.get(counter), ...I.call(1), ...I.drop,
  ...I.get(counter), ...I.i32(1), ...I['i32.sub'], ...I.tee(counter), ...I.br_if(0),
  ...I.end,
  ...I.get(v(0)),
  ...Array.from({ length: N - 1 }, (_, i) => [...I.get(v(i + 1)), ...I.i32(i), ...I['i32.rotl'], ...I['i32.xor']]).flat(),
];
const bytes = wasm({
  types: [[['i32'], ['i32']]],
  funcs: [
    { type: 0, locals: Array(N + 1).fill('i32'), export: 'many', body: [body] },
    // the callee: something it computes, so the call is not trivial
    { type: 0, body: [[...I.get(0), ...I.i32(0x9e3779b9 | 0), ...I['i32.mul']]] },
  ],
});
const calls: Calls = [['many', 0], ['many', 1], ['many', 12345], ['many', -1]];
const reference = outcomes(compile(bytes), calls);

test('a jump passing many spilled values allocates (the parameters take the spill)', () => {
  const { stats } = compileWasm(bytes, { checked: false, verify: true });
  assert.ok(stats.some(f => f.alloc.spilled > 0), 'the function spills');
});

test('a jump passing many spilled values: same outcomes natively, both builds', () => scriptAgrees('regalloc-edges', bytes, calls, reference));
