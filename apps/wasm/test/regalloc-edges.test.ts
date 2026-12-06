// A jump that passes many spilled values to its target's parameters. The allocator reloads every spilled edge
// argument just before the jump, so all the reloads (values that may not be spilled again) must be in registers at
// once; with more of them than registers, allocation failed with "no register left for a value that cannot be
// spilled". ctk-c's scanf (apps/c/libc/src/scanf.c, `vscan`) hit it: a loop's back edge passing 18 values; so did the
// GCC test 20021120-1 (32 doubles leaving a loop by two exits into one join, which jumps on to a second join).
// Now such a round relieves the jump instead of failing (regalloc.ts, `relieve`): the parameters the stuck reloads
// go to are spilled too, and each edge stores into its slot one value at a time.
//
// The first function: 24 values, each updated every round of a loop from its neighbour, then a call (which clobbers
// the caller-saved registers), and the back edge passing all 24 to the loop header.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compile } from '../src/runtime.ts';
import { compileWasm } from '../src/backend/compile.ts';
import { I, wasm } from './asm.ts';
import { outcomes, scriptAgrees } from './differential.ts';
import { compileRv32Image } from '../src/backend/rv32/compile.ts';
import { EmuRuntime } from '../src/backend/rv32/emu.ts';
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

// The second: the values leave a loop by two exits into one join, whose parameters are spilled (24 of them live at
// once) and passed on by its jump to the parameters of a second join, which the entry reaches too. The reloads before
// that jump were the ones left without a register; spilling only values (not parameters) that jumps pass on, as the
// first fix did, did not reach them. i32 and f64 (the f64 values in the other register class).
function chain(ty: 'i32' | 'f64', n = N): Uint8Array {
  const counter = n + 1;
  const f = ty === 'f64';
  const init = (i: number) =>
    f
      ? [...I.get(0), ...I['f64.convert_i32_s'], ...I.f64bits(i + 0.5), ...I['f64.add'], ...I.set(v(i))]
      : [...I.get(0), ...I.i32(i * 7 + 1), ...I['i32.add'], ...I.set(v(i))];
  const upd1 = (i: number) =>
    f
      ? [...I.get(v(i)), ...I.f64bits(0.5), ...I['f64.mul'], ...I.f64bits(i + 1), ...I['f64.add'], ...I.set(v(i))]
      : [...I.get(v(i)), ...I.i32(i + 1), ...I['i32.rotl'], ...I.set(v(i))];
  const upd2 = (i: number) =>
    f
      ? [...I.get(v(i)), ...I.get(v((i + 1) % n)), ...I.f64bits(0.25), ...I['f64.mul'], ...I['f64.sub'], ...I.set(v(i))]
      : [...I.get(v(i)), ...I.get(v((i + 1) % n)), ...I['i32.xor'], ...I.set(v(i))];
  const all = (g: (i: number) => number[]) => Array.from({ length: n }, (_, i) => g(i)).flat();
  const fold = f
    ? [
        ...I.get(v(0)),
        ...Array.from({ length: n - 1 }, (_, i) => [...I.get(v(i + 1)), ...I.f64bits(i + 1.5), ...I['f64.mul'], ...I['f64.add']]).flat(),
        ...I['i64.reinterpret_f64'], ...I.tee(n + 2), ...I.get(n + 2), ...I.i64(32n), ...I['i64.shr_u'], ...I['i64.xor'], ...I['i32.wrap_i64'],
      ]
    : [...I.get(v(0)), ...Array.from({ length: n - 1 }, (_, i) => [...I.get(v(i + 1)), ...I.i32(i), ...I['i32.rotl'], ...I['i32.xor']]).flat()];
  const body = [
    ...all(init),
    ...I.get(0), ...I.i32(7), ...I['i32.and'], ...I.set(counter),
    ...I.block(), // $end: the second join (from the entry when the count is 0, and from $next)
    ...I.get(counter), ...I['i32.eqz'], ...I.br_if(0),
    ...I.block(), // $next: the first join (the loop's two exits)
    ...I.loop(),
    ...all(upd1),
    ...I.get(counter), ...I.i32(3), ...I['i32.and'], ...I['i32.eqz'], ...I.br_if(1),
    ...all(upd2),
    ...I.get(counter), ...I.i32(1), ...I['i32.sub'], ...I.tee(counter), ...I.br_if(0),
    ...I.end,
    ...I.end,
    ...I.end,
    ...fold,
  ];
  return wasm({
    types: [[['i32'], ['i32']]],
    funcs: [{ type: 0, locals: [...Array(n).fill(ty), 'i32', 'i64'], export: 'many', body: [body] }],
  });
}
const chainCalls: Calls = [['many', 0], ['many', 1], ['many', 4], ['many', 7], ['many', 12345], ['many', -1]];

for (const ty of ['i32', 'f64'] as const) {
  const m = chain(ty);
  test(`${ty} values passed from one join to another allocate (the parameters take the spill)`, () => {
    for (const checked of [false, true]) {
      const { stats } = compileWasm(m, { checked, verify: true });
      assert.ok(stats[0].alloc.spilled > 0, 'the function spills');
    }
  });
  test(`${ty} values passed from one join to another: same outcomes natively, both builds`, () =>
    scriptAgrees(`regalloc-chain-${ty}`, m, chainCalls, outcomes(compile(m), chainCalls)));
}

// On RV32 (31 registers, f64 values in pairs of them) 40 i32 values leaving the loop were what took a jump past its
// registers; compiled with verify, run on the emulator against the interpreter.
test('RV32: 40 i32 values passed from one join to another allocate; same outcomes on the emulator', () => {
  const m = chain('i32', 40);
  compileRv32Image(m, { verify: true });
  const rt = new EmuRuntime();
  const inst = rt.instantiate(compileRv32Image(m).image, () => undefined);
  const e = inst.exports.get('many');
  assert.ok(e && e.kind === 'func');
  const ref = outcomes(compile(m), chainCalls);
  chainCalls.forEach(([, x], i) => {
    const o = ref[i];
    assert.ok('value' in o);
    assert.equal(Number(rt.call(e.value as number, [BigInt(x >>> 0)])[0]) | 0, o.value | 0);
  });
});

// The third: blocks nested at random, with branches out of them to random enclosing blocks, so that the values of
// 30 locals pass from join to join, inside a loop with calls. A spilled node can hold two parameters that one edge
// connects (coalesced); spilling it makes the argument's only use the edge to the other, which nobody reads any more:
// a chain of parameters that is passed on but ends unread. A round sees such parameters as never live and may give
// two of one block the same register, which the emitter, copying into every parameter that has a use, wrote twice
// ("parallel copy writes a register twice", as in ctk-c's compiles of the GCC tests arith-rand and arith-rand-ll).
// Now every round starts by removing them (regalloc.ts, `pruneParams`). Seeds 40, 48 and 56 of this generator hit it.
function nested(seed: number, N = 30, K = 24, calls = 10): Uint8Array {
  let s = seed;
  const rnd = (n: number) => ((s = (s * 1103515245 + 12345) & 0x7fffffff), s % n);
  const v = (i: number) => 1 + i;
  const counter = N + 1;
  const body: number[] = [];
  for (let i = 0; i < N; i++) body.push(...I.get(0), ...I.i32(i * 7 + 1), ...I['i32.add'], ...I.set(v(i)));
  body.push(...I.i32(3), ...I.set(counter), ...I.loop());
  let depth = 0;
  for (let k = 0; k < K; k++) {
    for (let o = rnd(3); o > 0 && depth < 6; o--) (body.push(...I.block()), depth++);
    const a = rnd(N), b = rnd(N), c = rnd(N);
    body.push(...I.get(v(a)), ...I.get(v(b)), ...I['i32.xor'], ...I.set(v(a)));
    if (depth) body.push(...I.get(v(a)), ...I.i32(1 + rnd(7)), ...I['i32.and'], ...I.br_if(rnd(depth)));
    body.push(...I.get(v(c)), ...I.get(v(a)), ...I.i32(1 + rnd(30)), ...I['i32.rotl'], ...I['i32.add'], ...I.set(v(c)));
    if (rnd(K) < calls) body.push(...I.get(v(c)), ...I.call(1), ...I.set(v(rnd(N))));
    for (let o = rnd(3); o > 0 && depth > 0; o--) (body.push(...I.end), depth--);
  }
  for (; depth > 0; depth--) body.push(...I.end);
  body.push(...I.get(counter), ...I.i32(1), ...I['i32.sub'], ...I.tee(counter), ...I.br_if(0), ...I.end);
  // some locals are not read after the loop
  body.push(...I.get(v(0)));
  for (let i = 1; i < N; i++) if (rnd(3)) body.push(...I.get(v(i)), ...I['i32.xor']);
  return wasm({
    types: [[['i32'], ['i32']]],
    funcs: [
      { type: 0, locals: Array(N + 1).fill('i32'), export: 'f', body: [body] },
      { type: 0, body: [[...I.get(0), ...I.i32(0x9e3779b9 | 0), ...I['i32.mul']]] },
    ],
  });
}
const nestedCalls: Calls = [['f', 0], ['f', 1], ['f', 12345], ['f', -1]];

for (const seed of [40, 48, 56]) {
  const m = nested(seed);
  test(`values passed on through nested joins and spilled, seed ${seed}: allocates, and the same outcomes natively`, () => {
    for (const checked of [false, true]) {
      const { stats } = compileWasm(m, { checked, verify: true });
      assert.ok(stats[0].alloc.spilled > 0, 'the function spills');
    }
    scriptAgrees(`regalloc-nested-${seed}`, m, nestedCalls, outcomes(compile(m), nestedCalls));
  });
}
