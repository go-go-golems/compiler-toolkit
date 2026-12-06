// Spill slots coalesced after register allocation (common/slots.ts). ChaCha's double round on sixteen words keeps
// more values live than there are registers; the loop's back edge passes values that were spilled in the body to
// parameters that live in their slots, a copy from slot to slot that coalescing removes by giving both one slot.
// Two more words are swapped on every iteration, unchanged otherwise: a copy between two spilled parameters whose
// slots interfere, which must not be merged. Wrongly merged slots (two values live at once in one slot) give a wrong
// state, so the outcomes are compared with the reference interpreter's, natively in both builds (differential.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compile } from '../src/runtime.ts';
import { compileWasm } from '../src/backend/compile.ts';
import { I, wasm } from './asm.ts';
import { outcomes, scriptAgrees } from './differential.ts';
import type { Calls } from './differential.ts';

const get = I.get,
  set = I.set;
/** s[a] += s[b]; s[d] ^= s[a]; s[d] = rotl(s[d], r) — words in locals 1..16 */
const step = (a: number, b: number, d: number, r: number) => [
  ...get(1 + a), ...get(1 + b), ...I['i32.add'], ...set(1 + a),
  ...get(1 + d), ...get(1 + a), ...I['i32.xor'], ...I.i32(r), ...I['i32.rotl'], ...set(1 + d),
];
const quarter = (a: number, b: number, c: number, d: number) => [...step(a, b, d, 16), ...step(c, d, b, 12), ...step(a, b, d, 8), ...step(c, d, b, 7)];
const round = [
  ...quarter(0, 4, 8, 12), ...quarter(1, 5, 9, 13), ...quarter(2, 6, 10, 14), ...quarter(3, 7, 11, 15),
  ...quarter(0, 5, 10, 15), ...quarter(1, 6, 11, 12), ...quarter(2, 7, 8, 13), ...quarter(3, 4, 9, 14),
];
const words = Array.from({ length: 16 }, (_, i) => i);
const mix = [
  // s[i] = x ^ (i + 1) * 0x9e3779b1; rounds = (x & 7) + 1 (local 17)
  ...words.flatMap(i => [...get(0), ...I.i32(Math.imul(i + 1, 0x9e3779b1)), ...I['i32.xor'], ...set(1 + i)]),
  ...get(0), ...I.i32(7), ...I['i32.and'], ...I.i32(1), ...I['i32.add'], ...set(17),
  // e0 = x * 3 (local 18), e1 = x ^ -1 (local 19)
  ...get(0), ...I.i32(3), ...I['i32.mul'], ...set(18), ...get(0), ...I.i32(-1), ...I['i32.xor'], ...set(19),
  ...I.loop(),
  // s[0] += e0; s[5] ^= e1; the round; e0, e1 = e1, e0
  ...get(1), ...get(18), ...I['i32.add'], ...set(1), ...get(6), ...get(19), ...I['i32.xor'], ...set(6),
  ...round,
  ...get(18), ...get(19), ...set(18), ...set(19),
  ...get(17), ...I.i32(1), ...I['i32.sub'], ...I.tee(17), ...I.br_if(0), ...I.end,
  // the words, each rotated by its index, xored, and e0 - e1
  ...get(1), ...words.slice(1).flatMap(i => [...get(1 + i), ...I.i32(i), ...I['i32.rotl'], ...I['i32.xor']]),
  ...get(18), ...get(19), ...I['i32.sub'], ...I['i32.xor'],
];
const bytes = wasm({
  types: [[['i32'], ['i32']]],
  funcs: [{ type: 0, locals: Array(19).fill('i32'), export: 'mix', body: [mix] }],
  memory: 1,
});
const calls: Calls = [['mix', 0], ['mix', 1], ['mix', 6], ['mix', 7], ['mix', 12345], ['mix', -1], ['mix', 0x7fffffff]];
const reference = outcomes(compile(bytes), calls);

test('slot coalescing: the rounds give distinct values, and the loop shares slots', () => {
  assert.equal(new Set(reference.map(o => ('value' in o ? o.value : NaN))).size, calls.length);
  const { stats } = compileWasm(bytes, { checked: false, verify: true });
  const s = stats.find(f => f.alloc.slots > 0)!;
  assert.ok(s, 'the double round spills');
  assert.ok(s.slots < s.alloc.slots, `fewer slots after coalescing (${s.alloc.slots} -> ${s.slots})`);
});

test('slot coalescing: same outcomes natively, both builds', () => scriptAgrees('slots', bytes, calls, reference));
