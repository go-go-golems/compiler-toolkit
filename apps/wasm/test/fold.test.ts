// Address folding (x64/select.ts, memOperand): `i32.add x, k` and `i32.shl y, 1..3` fold into [r15 + y*s + k + offset]
// only where the range analysis proves that they do not wrap modulo 2^32. Each function below is at an edge: a
// negative constant that wraps for small x, a shift that wraps, an offset that does not fit a displacement, an
// induction variable whose sum with a constant wraps, merged checks with a scaled index. Memory holds distinct words
// (`init`), so an access to the wrong address gives a wrong value, and the outcomes are compared with the reference
// interpreter's, natively in both builds (test/differential.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compile } from '../src/runtime.ts';
import { compileWasm } from '../src/backend/compile.ts';
import { I, wasm } from './asm.ts';
import { outcomes, scriptAgrees } from './differential.ts';
import type { Calls } from './differential.ts';

const add = (k: number) => [...I.i32(k), ...I['i32.add']];
const and = (k: number) => [...I.i32(k), ...I['i32.and']];
const shl = (k: number) => [...I.i32(k), ...I['i32.shl']];
const loop = (...body: number[][]): number[] => [...I.loop(), ...body.flat(), ...I.end];
/** s += load(address); i += step; continue while i != stop (locals: 1 = i, 2 = s) */
const sumLoop = (init: number, step: number, stop: number, address: number[]) => [
  ...I.i32(init),
  ...I.set(1),
  ...loop(
    [...address, ...I.load(), ...I.get(2), ...I['i32.add'], ...I.set(2)],
    [...I.get(1), ...add(step), ...I.tee(1), ...I.i32(stop), ...I['i32.ne'], ...I.br_if(0)],
  ),
  ...I.get(2),
];
const x = I.get(0),
  i = I.get(1);

const funcs: [name: string, locals: number, body: number[]][] = [
  // mem[a] = a * 0x9e3779b1 for every word
  ['init', 1, [...I.i32(0), ...I.set(1), ...loop([...i, ...i, ...I.i32(-1640531535), ...I['i32.mul'], ...I.store(), ...i, ...add(4), ...I.tee(1), ...I.i32(65536), ...I['i32.ne'], ...I.br_if(0)]), ...I.i32(0)]],
  // (x & 0xffff) - 8: wraps for x < 8, so no fold
  ['neg', 0, [...x, ...and(0xffff), ...add(-8), ...I.load()]],
  // (x & 0xfff0) + 8: folds
  ['pos', 0, [...x, ...and(0xfff0), ...add(8), ...I.load()]],
  // ((x & 1023) << 2) + 64: folds to [r15 + y*4 + 64]
  ['scaled', 0, [...x, ...and(1023), ...shl(2), ...add(64), ...I.load()]],
  // ((x & 0x3fffffff) << 3) + 16: the shift wraps (x = 2^29 reads address 16), so no fold of the shift
  ['shwrap', 0, [...x, ...and(0x3fffffff), ...shl(3), ...add(16), ...I.load()]],
  // ((x & 0xffff) + 16) with offset 0x7ffffff0: the sum of the two does not fit a displacement
  ['bigoff', 0, [...x, ...and(0xffff), ...add(16), ...I.load(0x7ffffff0)]],
  // two loads of one scaled base: a merged check (checked build) with a scaled index; x = 2 is out of bounds
  ['pair', 0, [...x, ...and(1023), ...shl(2), ...add(4), ...I.load(), ...x, ...and(1023), ...shl(2), ...add(65528), ...I.load(), ...I['i32.add']]],
  // store and load back through a folded address
  ['st', 0, [...x, ...and(1023), ...shl(2), ...add(4), ...x, ...I.store(), ...x, ...and(1023), ...shl(2), ...add(4), ...I.load()]],
  // i from 16 to 252: i - 16 folds as [r15 + i - 16]
  ['ivneg', 2, sumLoop(16, 4, 256, [...i, ...add(-16)])],
  // i from 0 to 63: (i << 3) + 8 folds as [r15 + i*8 + 8]
  ['ivscaled', 2, sumLoop(0, 1, 64, [...i, ...shl(3), ...add(8)])],
  // i from 2^32 - 256 to 2^32 - 16: i + 512 wraps to 256..496, so no fold (and no hoisted check)
  ['ivwrap', 2, sumLoop(-256, 16, 0, [...i, ...add(512)])],
];
const bytes = wasm({
  types: [[['i32'], ['i32']]],
  funcs: funcs.map(([name, locals, body]) => ({ type: 0, locals: Array(locals).fill('i32'), export: name, body: [body] })),
  memory: 1,
});

const calls: Calls = [
  ['init', 0],
  ['neg', 100], ['neg', 4], ['neg', 8], ['neg', 7], ['neg', 0xffff],
  ['pos', 0], ['pos', 0xfff8], ['pos', 0xffff], ['pos', 0x12345],
  ['scaled', 0], ['scaled', 1023], ['scaled', 5000], ['scaled', -1],
  ['shwrap', 0], ['shwrap', 0x20000000], ['shwrap', 0x20000001], ['shwrap', 0x1ffd], ['shwrap', 0x1fff], ['shwrap', 0x2000],
  ['bigoff', 0], ['bigoff', 5],
  ['pair', 0], ['pair', 1], ['pair', 2], ['pair', 1023],
  ['st', 7], ['st', 1023], ['st', -1], ['scaled', 0x3fd],
  ['ivneg', 0], ['ivscaled', 0], ['ivwrap', 0],
];

const reference = outcomes(compile(bytes), calls);

test('address folding: the cases trap where expected and read distinct words', () => {
  assert.ok(reference.filter(o => 'trap' in o).length >= 5);
  const values = reference.flatMap(o => ('value' in o ? [o.value] : []));
  assert.ok(new Set(values).size > 15);
});

test('address folding happens where the ranges allow it', () => {
  const asm = compileWasm(bytes, { checked: false, verify: true }).asm;
  assert.match(asm, /PTR \[r15 \+ \w+\*4 \+ 64\]/, 'scaled: [r15 + y*4 + 64]');
  assert.match(asm, /PTR \[r15 \+ \w+\*8 \+ 8\]/, 'ivscaled: [r15 + i*8 + 8]');
  assert.match(asm, /PTR \[r15 \+ \w+ - 16\]/, 'ivneg: [r15 + i - 16]');
});

test('address folding: same outcomes natively, both builds', () => scriptAgrees('fold', bytes, calls, reference));
