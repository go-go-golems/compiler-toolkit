// The RV32 backend on packages/rv32's emulator: a representative part of the spec suite compiled to RV32 code images
// and run by the emulator runtime (`npm run spec:rv32-emu` runs all of it), then the runtime's boundary by hand:
// arguments and results on the stack, a memory that outgrows its reservation and moves, a missing bounds check that
// the emulator catches, and the helper library's symbols.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runScriptRv32Emu } from '../src/spec/rv32emu.ts';
import { compileRv32Image } from '../src/backend/rv32/compile.ts';
import { EmuRuntime, PAGE, Trap32 } from '../src/backend/rv32/emu.ts';
import { HELPERS_LIB } from '../src/backend/rv32/helpers-lib.ts';
import { HELPERS } from '../src/rv32/helpers.ts';
import { f64bits } from '@go-go-golems/ctk-mid';
import { I, wasm } from './asm.ts';

const V1 = ['i64', 'f64', 'f32', 'conversions', 'float_exprs', 'memory_trap', 'address', 'call_indirect', 'linking', 'traps', 'call', 'memory_grow', 'left-to-right'];
const V2 = ['bulk', 'memory_copy', 'table_copy', 'func', 'call_indirect', 'linking', 'global', 'ref_func', 'table_grow'];

for (const [suite, scripts] of [
  ['v1', V1],
  ['v2', V2],
] as const)
  for (const name of scripts)
    test(`spec on the rv32 emulator: ${suite} ${name}`, () => {
      const r = runScriptRv32Emu(name, { suite });
      assert.deepEqual(r.failures, []);
      assert.ok(r.passed > 0);
      assert.deepEqual(r.notes.filter(n => n.includes(': expected')), []);
    });

const instantiate = (rt: EmuRuntime, bytes: Uint8Array) => rt.instantiate(compileRv32Image(bytes).image, () => undefined);
const func = (inst: ReturnType<typeof instantiate>, name: string) => {
  const e = inst.exports.get(name);
  assert.ok(e && e.kind === 'func');
  return e.value as number;
};

test('arguments and results past the registers go on the stack, in both directions', () => {
  // shuffle(i64 a..f, f64 g, h, i) -> (f64 i, i64 f, i64 a, i64 b, i32 (low word of e), f64 g): 9 pairs in (18 words, 8 in
  // registers), 5 pairs and a word out (11 words, 8 in registers)
  const P = ['i64', 'i64', 'i64', 'i64', 'i64', 'i64', 'f64', 'f64', 'f64'] as const;
  const bytes = wasm({
    types: [[[...P], ['f64', 'i64', 'i64', 'i64', 'i32', 'f64']]],
    funcs: [{ type: 0, export: 'shuffle', body: [I.get(8), I.get(5), I.get(0), I.get(1), I.get(4), [0xa7] /* i32.wrap_i64 */, I.get(6)] }],
  });
  const rt = new EmuRuntime();
  const inst = instantiate(rt, bytes);
  const args = [1n, 0x2_0000_0003n, -4n & 0xffffffffffffffffn, 5n, 0x6_0000_0007n, 0x8000_0000_0000_0009n, f64bits(1.5), f64bits(-2.25), f64bits(1e300)];
  const out = rt.call(func(inst, 'shuffle'), args);
  assert.deepEqual(out, [f64bits(1e300), 0x8000_0000_0000_0009n, 1n, 0x2_0000_0003n, 7n, f64bits(1.5)]);
});

test('a host function gets the arguments past the registers from the caller\'s stack (WASI path_open\'s shape)', () => {
  // h(i32, i32, i32, i32, i32, i64, i64, i32, i32) -> i32, path_open's signature: the second i64 and the two i32 after
  // it are past a0-a7. call_h passes its own 9 parameters through to h.
  const P = ['i32', 'i32', 'i32', 'i32', 'i32', 'i64', 'i64', 'i32', 'i32'] as const;
  const bytes = wasm({
    types: [[[...P], ['i32']]],
    imports: [{ module: 'env', name: 'h', type: 0 }],
    funcs: [{ type: 0, export: 'call_h', body: [...P.map((_, i) => I.get(i)), I.call(0)] }],
  });
  const rt = new EmuRuntime();
  let got: bigint[] = [];
  const h = rt.hostFunc({ params: [...P], results: ['i32'] }, a => ((got = a), [77n]));
  const inst = rt.instantiate(compileRv32Image(bytes).image, (m, n) => (m === 'env' && n === 'h' ? { kind: 'func', value: h } : undefined));
  const args = [3n, 1n, 0x1000n, 14n, 9n, 0x1fff_ffbdn, 0x1fff_ffffn, 0n, 0x2000n];
  assert.deepEqual(rt.call(func(inst, 'call_h'), args), [77n]);
  assert.deepEqual(got, args);
});

test('a memory that outgrows its reservation moves, and the code follows it', () => {
  // grow(n) = memory.grow n; put(a, v) stores; get(a) loads
  const bytes = wasm({
    types: [[['i32'], ['i32']], [['i32', 'i32'], []]],
    memory: 1,
    funcs: [
      { type: 0, export: 'grow', body: [I.get(0), [0x40, 0x00]] },
      { type: 1, export: 'put', body: [I.get(0), I.get(1), [0x36, 0x02, 0x00]] },
      { type: 0, export: 'get', body: [I.get(0), [0x28, 0x02, 0x00]] },
    ],
  });
  const rt = new EmuRuntime();
  const inst = instantiate(rt, bytes);
  const [grow, put, get] = ['grow', 'put', 'get'].map(n => func(inst, n));
  rt.spectest(); // its memory takes the address space after this one's reservation
  rt.call(put, [100n, 0x12345678n]);
  const base0 = inst.mem!.base;
  assert.deepEqual(rt.call(grow, [3n]), [1n]); // within the reservation: in place
  assert.equal(inst.mem!.base, base0);
  assert.deepEqual(rt.call(grow, [400n]), [4n]); // 404 pages are more than the reservation: the memory moves
  assert.notEqual(inst.mem!.base, base0);
  assert.equal(inst.mem!.size, 404 * PAGE);
  assert.deepEqual(rt.call(get, [100n]), [0x12345678n]);
  const last = BigInt(404 * PAGE - 4);
  rt.call(put, [last, 7n]);
  assert.deepEqual(rt.call(get, [last]), [7n]);
  assert.throws(() => rt.call(get, [last + 1n]), (e: unknown) => e instanceof Trap32 && e.message === 'out of bounds memory access');
  assert.deepEqual(rt.call(grow, [70000n]), [0xffffffffn]);
});

test('the helper library defines every helper the legalization calls', () => {
  for (const name of Object.keys(HELPERS)) assert.ok(HELPERS_LIB.symbols[name] >= HELPERS_LIB.base, name);
  assert.ok(HELPERS_LIB.size >= HELPERS_LIB.bytes.length * 0.75 - 2);
});

test('the scheduler puts an independent instruction between a load and its use, and the result is unchanged', () => {
  // f(p, a, b) = mem[p] + 3 ^ (a * b) * a: the load comes first in the Wasm order, its use right after it
  const body = [I.get(0), I.load(), I.i32(3), I['i32.add'], I.get(1), I.get(2), I['i32.mul'], I.get(1), I['i32.mul'], I['i32.xor']];
  const bytes = wasm({ types: [[['i32', 'i32', 'i32'], ['i32']]], funcs: [{ type: 0, export: 'f', body }], memory: 1 });
  const gap = (sched: boolean) => {
    const out = compileRv32Image(bytes, { sched });
    const vs = out.mir.fns[0]!.values() as { kind: string; args: unknown[] }[];
    const at = vs.findIndex(v => v.kind === 'load');
    return { gap: vs.findIndex(v => v.args.includes(vs[at])) - at, image: out.image };
  };
  assert.equal(gap(false).gap, 1);
  assert.ok(gap(true).gap > 1);
  for (const sched of [false, true]) {
    const rt = new EmuRuntime();
    const inst = rt.instantiate(gap(sched).image, () => undefined);
    rt.call(func(inst, 'f'), [0n, 0n, 0n]);
    assert.deepEqual(rt.call(func(inst, 'f'), [0n, 5n, 7n]), [BigInt((3 ^ (5 * 7 * 5)) >>> 0)]);
  }
});

test('shrink-wrapping: the base case of a recursion returns without the frame, results unchanged', () => {
  // fib as clang compiles it: f(n) = n < 2 ? n : { acc = 0; do { acc += f(n - 1); n -= 2 } while (n > 1); acc + n }
  // (the two paths meet in one return block, which retdup.ts copies)
  const body = [I.get(0), I.i32(2), I['i32.lt_u'], I.if('i32'), I.get(0), I.else, I.loop(),
    I.get(0), I.i32(1), I['i32.sub'], I.call(0), I.get(1), I['i32.add'], I.set(1),
    I.get(0), I.i32(2), I['i32.sub'], I.tee(0), I.i32(1), I['i32.gt_u'], I.br_if(0), I.end,
    I.get(0), I.get(1), I['i32.add'], I.end];
  const bytes = wasm({ types: [[['i32'], ['i32']]], funcs: [{ type: 0, locals: ['i32'], export: 'f', body }] });
  const run = (retdup: boolean, n: number) => {
    const rt = new EmuRuntime();
    const inst = rt.instantiate(compileRv32Image(bytes, { retdup }).image, () => undefined);
    const i0 = rt.m.counters.insts;
    const r = rt.call(func(inst, 'f'), [BigInt(n)]);
    return { r, insts: rt.m.counters.insts - i0 };
  };
  assert.deepEqual(run(true, 20).r, [6765n]);
  assert.deepEqual(run(false, 20).r, [6765n]);
  // f(1): a frameless return is a handful of instructions; with the frame, the stack check and saves come first
  assert.ok(run(true, 1).insts < 8, `f(1) ran ${run(true, 1).insts} instructions`);
  assert.ok(run(false, 1).insts > run(true, 1).insts);
});

test('stores of the constant 0 store x0, results unchanged', () => {
  // clear(p): 32-, 8- and 16-bit stores of 0 at p, p + 5, p + 6 (and one at the constant address 64); get(a) loads
  const bytes = wasm({
    types: [[['i32'], []], [['i32'], ['i32']], [['i32', 'i32'], []]],
    memory: 1,
    funcs: [
      { type: 0, export: 'clear', body: [I.get(0), I.i32(0), I.store(0), I.get(0), I.i32(0), I.store8(5), I.get(0), I.i32(0), I.store16(6), I.i32(0), I.i32(0), I.store(64)] },
      { type: 1, export: 'get', body: [I.get(0), I.load(0)] },
      { type: 2, export: 'put', body: [I.get(0), I.get(1), I.store(0)] },
    ],
  });
  const img = compileRv32Image(bytes).image;
  // the 32-bit words at every halfword (instructions are 2-byte aligned with compressed ones among them)
  const words = new Set(Array.from({ length: (img.length >> 1) - 1 }, (_, i) => new DataView(img.buffer, img.byteOffset).getUint32(2 * i, true)));
  // an sw and an sb whose value register (rs2) is x0, through any base register (t6, or a shared native address)
  const storeOfX0 = (funct3: number) => [...words].some(w => (w & 0x01f0707f) === ((funct3 << 12) | 0x23));
  assert.ok(storeOfX0(2) && storeOfX0(0), 'no store of x0 in the image');
  const rt = new EmuRuntime();
  const inst = instantiate(rt, bytes);
  for (const a of [4, 8, 12, 64, 68]) rt.call(func(inst, 'put'), [BigInt(a), -1n]);
  rt.call(func(inst, 'clear'), [8n]);
  const get = (a: number) => Number(rt.call(func(inst, 'get'), [BigInt(a)])[0]) >>> 0;
  assert.deepEqual([get(4), get(8), get(12), get(64), get(68)], [0xffffffff, 0, 0xff, 0, 0xffffffff]);
});

test('wrapsplit: entry values split at the branch, so the base case runs without the frame; results unchanged', () => {
  // check(p) as binary_trees has it: l = p->left; l ? 1 + check(l) + check(p->right) : 1. p and l are read on both
  // paths and live across a call on one, so without the split both get callee-saved registers and the leaf needs the
  // frame
  const check = [I.get(0), I.load(0), I.tee(1), I.if('i32'), I.get(1), I.call(0), I.get(0), I.load(4), I.call(0),
    I['i32.add'], I.i32(1), I['i32.add'], I.else, I.i32(1), I.end];
  const bytes = wasm({
    types: [[['i32'], ['i32']], [['i32', 'i32'], []]],
    memory: 1,
    funcs: [
      { type: 0, locals: ['i32'], export: 'check', body: check },
      { type: 1, export: 'put', body: [I.get(0), I.get(1), I.store(0)] },
    ],
  });
  const run = (wrapSplit: boolean) => {
    const rt = new EmuRuntime();
    const inst = rt.instantiate(compileRv32Image(bytes, { wrapSplit }).image, () => undefined);
    // a tree of 5 nodes: 8 -> (16, 24), 16 -> (32, 40); the leaves' words stay 0
    for (const [a, x] of [[8, 16], [12, 24], [16, 32], [20, 40]]) rt.call(func(inst, 'put'), [BigInt(a), BigInt(x)]);
    const i0 = rt.m.counters.insts;
    const leaf = rt.call(func(inst, 'check'), [32n]);
    const insts = rt.m.counters.insts - i0;
    return { leaf, tree: rt.call(func(inst, 'check'), [8n]), insts };
  };
  for (const s of [true, false]) {
    assert.deepEqual(run(s).leaf, [1n]);
    assert.deepEqual(run(s).tree, [5n]);
  }
  // check(leaf): check, add, load, branch, li, ret without the frame; the stack check and the saves with it
  assert.ok(run(true).insts <= 6, `check(leaf) ran ${run(true).insts} instructions`);
  assert.ok(run(false).insts > run(true).insts + 6);
});

test('nataddr: accesses through one address share s11 + x across blocks, but not across a call; results unchanged', () => {
  // bump(p, c): x = mem[p]; if (c) mem[p] = x + 1 (the store in another block: one nat); bumpc(p, c): the same with a
  // call between (in the then-block, before the store: none); bumpl(p, n): x = mem[p]; loop { if (n & 1) id(n); n -= 1 }
  // while (n); mem[p] = x (a call on a path between the load and the store: none)
  const bytes = wasm({
    types: [[['i32', 'i32'], []], [['i32'], ['i32']]],
    memory: 1,
    funcs: [
      { type: 0, locals: ['i32'], export: 'bump', body: [I.get(0), I.load(0), I.set(2), I.get(1), I.if(), I.get(0), I.get(2), I.i32(1), I['i32.add'], I.store(0), I.end] },
      { type: 0, locals: ['i32'], export: 'bumpc', body: [I.get(0), I.load(0), I.set(2), I.get(1), I.if(), I.get(1), I.call(3), I.drop, I.get(0), I.get(2), I.i32(1), I['i32.add'], I.store(0), I.end] },
      {
        type: 0, locals: ['i32'], export: 'bumpl',
        body: [I.get(0), I.load(0), I.set(2), I.loop(), I.get(1), I.i32(1), I['i32.and'], I.if(), I.get(1), I.call(3), I.drop, I.end,
          I.get(1), I.i32(1), I['i32.sub'], I.set(1), I.get(1), I.br_if(0), I.end, I.get(0), I.get(2), I.store(0)],
      },
      { type: 1, export: 'id', body: [I.get(0)] },
      { type: 1, export: 'get', body: [I.get(0), I.load(0)] },
    ],
  });
  const nats = (nat: boolean, fi: number) =>
    (compileRv32Image(bytes, { nat, inline: false }).mir.fns[fi]!.values() as { kind: string }[]).filter(v => v.kind === 'nat').length;
  assert.deepEqual([0, 1, 2].map(fi => nats(true, fi)), [1, 0, 0]);
  assert.equal(nats(false, 0), 0);
  for (const nat of [true, false]) {
    const rt = new EmuRuntime();
    const inst = rt.instantiate(compileRv32Image(bytes, { nat }).image, () => undefined);
    rt.call(func(inst, 'bump'), [16n, 1n]);
    rt.call(func(inst, 'bump'), [16n, 0n]);
    rt.call(func(inst, 'bumpc'), [16n, 1n]);
    assert.deepEqual(rt.call(func(inst, 'get'), [16n]), [2n]);
    rt.call(func(inst, 'bumpl'), [16n, 5n]);
    assert.deepEqual(rt.call(func(inst, 'get'), [16n]), [2n]);
  }
});

test('nataddr: accesses of one block through one address share s11 + x, but not across a call; results unchanged', () => {
  // swap(p, q): the words at p and q exchanged (a load and a store through each); twice(p) = mem[p] + id(0) + mem[p]
  // (a call between the two loads of p)
  const bytes = wasm({
    types: [[['i32', 'i32'], []], [['i32'], ['i32']], [['i32', 'i32'], []]],
    memory: 1,
    funcs: [
      { type: 0, locals: ['i32'], export: 'swap', body: [I.get(0), I.load(0), I.set(2), I.get(0), I.get(1), I.load(0), I.store(0), I.get(1), I.get(2), I.store(0)] },
      { type: 1, export: 'twice', body: [I.get(0), I.load(0), I.i32(0), I.call(2), I['i32.add'], I.get(0), I.load(0), I['i32.add']] },
      { type: 1, export: 'id', body: [I.get(0)] },
      { type: 2, export: 'put', body: [I.get(0), I.get(1), I.store(0)] },
      { type: 1, export: 'get', body: [I.get(0), I.load(0)] },
    ],
  });
  const nats = (nat: boolean, fi: number) =>
    (compileRv32Image(bytes, { nat, inline: false }).mir.fns[fi]!.values() as { kind: string }[]).filter(v => v.kind === 'nat').length;
  assert.equal(nats(true, 0), 2);
  assert.equal(nats(false, 0), 0);
  assert.equal(nats(true, 1), 0);
  for (const nat of [true, false]) {
    const rt = new EmuRuntime();
    const inst = rt.instantiate(compileRv32Image(bytes, { nat }).image, () => undefined);
    rt.call(func(inst, 'put'), [8n, 11n]);
    rt.call(func(inst, 'put'), [20n, 22n]);
    rt.call(func(inst, 'swap'), [8n, 20n]);
    assert.deepEqual([rt.call(func(inst, 'get'), [8n]), rt.call(func(inst, 'get'), [20n])], [[22n], [11n]]);
    assert.deepEqual(rt.call(func(inst, 'twice'), [8n]), [44n]);
  }
});

test('shared fast tests: a check implied by an earlier fast test of the same register is left out, traps unchanged', () => {
  // put2(p, a, b): mem[p] = a; mem[p + 4] = b. The store between keeps the checks of [p, p + 4) and [p + 4, p + 8)
  // apart; the first one's fast test (p < memsize - 7) proves both
  const bytes = wasm({
    types: [[['i32', 'i32', 'i32'], []], [['i32'], ['i32']]],
    memory: 1,
    funcs: [
      { type: 0, export: 'put2', body: [I.get(0), I.get(1), I.store(0), I.get(0), I.get(2), I.store(4)] },
      { type: 1, export: 'get', body: [I.get(0), I.load(0)] },
    ],
  });
  const insts: number[] = [];
  for (const shareChecks of [true, false]) {
    const rt = new EmuRuntime();
    const inst = rt.instantiate(compileRv32Image(bytes, { shareChecks }).image, () => undefined);
    const get = (a: number) => rt.call(func(inst, 'get'), [BigInt(a)])[0];
    const i0 = rt.m.counters.insts;
    rt.call(func(inst, 'put2'), [8n, 3n, 4n]);
    insts.push(rt.m.counters.insts - i0);
    rt.call(func(inst, 'put2'), [65528n, 1n, 2n]); // the last 8 bytes: in bounds
    assert.deepEqual([get(65528), get(65532)], [1n, 2n]);
    // [65532, 65536) is in bounds, [65536, 65540) is not: the first store happens, then the trap (the slow path's copy)
    assert.throws(() => rt.call(func(inst, 'put2'), [65532n, 7n, 8n]), (e: unknown) => e instanceof Trap32 && e.message === 'out of bounds memory access');
    assert.equal(get(65532), 7n);
    assert.throws(() => rt.call(func(inst, 'put2'), [65536n, 9n, 9n]), (e: unknown) => e instanceof Trap32);
  }
  // in bounds, the second check's bgeu is not executed
  assert.equal(insts[0], insts[1]! - 1);
});

test('sink: a loop increment moves into the back edge and coalesces with its parameter; results unchanged', () => {
  // tri(n): s += i; t = i; i += 1; while (t < n) — the branch reads the old i after the new one is made, so without
  // sinking the back edge copies the new i into the parameter's register on every iteration
  const bytes = wasm({
    types: [[['i32'], ['i32']]],
    funcs: [
      {
        type: 0, locals: ['i32', 'i32', 'i32'], export: 'tri',
        body: [I.loop(), I.get(2), I.get(1), I['i32.add'], I.set(2), I.get(1), I.set(3), I.get(1), I.i32(1), I['i32.add'], I.set(1),
          I.get(3), I.get(0), I['i32.lt_s'], I.br_if(0), I.end, I.get(2)],
      },
    ],
  });
  const insts: number[] = [];
  for (const sink of [true, false]) {
    const rt = new EmuRuntime();
    const inst = rt.instantiate(compileRv32Image(bytes, { sink }).image, () => undefined);
    for (const n of [0, 1, 7]) assert.deepEqual(rt.call(func(inst, 'tri'), [BigInt(n)]), [BigInt((n * (n + 1)) / 2)]);
    const i0 = rt.m.counters.insts;
    rt.call(func(inst, 'tri'), [100n]);
    insts.push(rt.m.counters.insts - i0);
  }
  // one instruction fewer per iteration (101 iterations)
  assert.ok(insts[1]! - insts[0]! >= 100, `${insts}`);
});

test('sink: an induction value passed on the back edge and on an exit edge gets a copy on each; results unchanged', () => {
  // down(n, lim): j = n; loop { s += j; if (s > lim) exit with j; t = j; j -= 1; } while (t > 0); exit with j;
  // the result is j + 1000 * s. The new j goes both to the header and to the exit block, and the latch reads the old j
  // after making it (0x4a: i32.gt_s)
  const gt = [0x4a];
  const bytes = wasm({
    types: [[['i32', 'i32'], ['i32']]],
    funcs: [
      {
        type: 0, locals: ['i32', 'i32', 'i32'], export: 'down',
        body: [I.get(0), I.set(2), I.block('i32'), I.loop(),
          I.get(3), I.get(2), I['i32.add'], I.set(3), I.get(2), I.get(3), I.get(1), gt, I.br_if(1), I.drop,
          I.get(2), I.set(4), I.get(2), I.i32(1), I['i32.sub'], I.set(2),
          I.get(4), I.i32(0), gt, I.br_if(0), I.end, I.get(2), I.end, I.get(3), I.i32(1000), I['i32.mul'], I['i32.add']],
      },
    ],
  });
  const ref = (n: number, lim: number) => {
    let j = n, s = 0, t: number;
    do {
      s = (s + j) | 0;
      if (s > lim) break;
      t = j;
      j = (j - 1) | 0;
    } while (t > 0);
    return BigInt((j + Math.imul(1000, s)) | 0);
  };
  const insts: number[] = [];
  for (const sink of [true, false]) {
    const rt = new EmuRuntime();
    const inst = rt.instantiate(compileRv32Image(bytes, { sink }).image, () => undefined);
    for (const [n, lim] of [[0, 5], [3, 100], [10, 20], [-4, 0]]) assert.deepEqual(rt.call(func(inst, 'down'), [BigInt(n!), BigInt(lim!)]).map(x => BigInt.asIntN(32, x)), [ref(n!, lim!)]);
    const i0 = rt.m.counters.insts;
    rt.call(func(inst, 'down'), [100n, 1000000n]);
    insts.push(rt.m.counters.insts - i0);
  }
  assert.ok(insts[1]! - insts[0]! >= 100, `${insts}`);
});

test('natbase: a call-free loop reads table[i] through s11 + table made before the loop; results unchanged', () => {
  // walk(n): s = 0; for i in 0..n: s = s + mem[4096 + ((s ^ i) & 255) * 4] (the check is proved: 4096 + 1020 + 4 is
  // within the minimum), and walkc(n), the same with a call in the loop (left alone); fill(k): mem[4096 + 4j] = j * k
  const step = (call: boolean) => [
    I.get(1), I.get(2), I['i32.xor'], I.i32(255), I['i32.and'], I.i32(2), I['i32.shl'], I.i32(4096), I['i32.add'], I.load(0),
    ...(call ? [I.call(3)] : []), I.get(1), I['i32.add'], I.set(1),
  ];
  const loop = (call: boolean) => [
    I.block(), I.get(0), I['i32.eqz'], I.br_if(0), I.loop(), ...step(call),
    I.get(2), I.i32(1), I['i32.add'], I.set(2), I.get(2), I.get(0), I['i32.lt_u'], I.br_if(0), I.end, I.end, I.get(1),
  ];
  const bytes = wasm({
    types: [[['i32'], ['i32']], [['i32'], []]],
    memory: 1,
    funcs: [
      { type: 0, locals: ['i32', 'i32'], export: 'walk', body: loop(false) },
      { type: 0, locals: ['i32', 'i32'], export: 'walkc', body: loop(true) },
      {
        type: 1, locals: ['i32'], export: 'fill',
        body: [I.loop(), I.get(1), I.i32(2), I['i32.shl'], I.i32(4096), I['i32.add'], I.get(1), I.get(0), I['i32.mul'], I.store(0),
          I.get(1), I.i32(1), I['i32.add'], I.set(1), I.get(1), I.i32(256), I['i32.lt_u'], I.br_if(0), I.end],
      },
      { type: 0, body: [I.get(0)] },
    ],
  });
  const nats = (natBase: boolean, fi: number) =>
    (compileRv32Image(bytes, { natBase, inline: false }).mir.fns[fi]!.values() as { kind: string }[]).filter(v => v.kind === 'nat').length;
  assert.equal(nats(true, 0), 1);
  assert.equal(nats(false, 0), 0);
  assert.equal(nats(true, 1), 0);
  const insts: number[] = [];
  const results: bigint[][] = [];
  for (const natBase of [true, false]) {
    const rt = new EmuRuntime();
    const inst = rt.instantiate(compileRv32Image(bytes, { natBase, inline: false }).image, () => undefined);
    rt.call(func(inst, 'fill'), [2654435761n]);
    const i0 = rt.m.counters.insts;
    results.push(rt.call(func(inst, 'walk'), [1000n]));
    insts.push(rt.m.counters.insts - i0);
    assert.deepEqual(rt.call(func(inst, 'walkc'), [1000n]), results.at(-1));
    assert.deepEqual(rt.call(func(inst, 'walk'), [0n]), [0n]);
  }
  assert.deepEqual(results[0], results[1]);
  assert.ok(insts[1]! - insts[0]! >= 999, `${insts}`);
});

test('nativ: an address induction value from a constant carried natively; traps and memory unchanged at the bounds', () => {
  // up(n): p = 65520; do { s += mem[p]; mem[p] = s; p += 4 } while (--n); down(n): the same from p = 8 with p -= 4;
  // grown(n): memory.grow(1) first, then up's loop; upc(n): up with a call in the loop (left alone). One page: up(4)
  // ends at 65532 (the last word, past the fast test's bound: the exact test out of line), up(5) traps at 65536 after
  // four stores; down(3) ends at 0, down(4) traps at -4 (the address wraps) after three stores
  const loop = (start: number, step: number, call: boolean) => [
    I.i32(start), I.set(1), I.loop(),
    I.get(2), I.get(1), I.load(0), I['i32.add'], I.set(2), I.get(1), I.get(2), I.store(0), ...(call ? [I.get(2), I.call(4), I.drop] : []),
    I.get(1), I.i32(step), I['i32.add'], I.set(1), I.get(0), I.i32(1), I['i32.sub'], I.tee(0), I.br_if(0), I.end, I.get(2),
  ];
  const grow = [[0x41, 1], [0x40, 0x00], I.drop]; // i32.const 1; memory.grow; drop
  const bytes = wasm({
    types: [[['i32'], ['i32']]],
    memory: 1,
    funcs: [
      { type: 0, locals: ['i32', 'i32'], export: 'up', body: loop(65520, 4, false) },
      { type: 0, locals: ['i32', 'i32'], export: 'down', body: loop(8, -4, false) },
      { type: 0, locals: ['i32', 'i32'], export: 'grown', body: [...grow, ...loop(65520, 4, false)] },
      { type: 0, locals: ['i32', 'i32'], export: 'upc', body: loop(65520, 4, true) },
      { type: 0, export: 'id', body: [I.get(0)] },
      { type: 0, export: 'get', body: [I.get(0), I.load(0)] },
    ],
  });
  const count = (nativ: boolean, fi: number) =>
    (compileRv32Image(bytes, { nativ, inline: false }).mir.fns[fi]!.values() as { kind: string }[]).filter(v => v.kind === 'memcheckn').length;
  assert.deepEqual([0, 1, 2, 3].map(fi => count(true, fi)), [1, 1, 1, 0]);
  assert.deepEqual([0, 1, 2].map(fi => count(false, fi)), [0, 0, 0]);
  const oob = (e: unknown) => e instanceof Trap32 && e.message === 'out of bounds memory access';
  const outcomes: unknown[][] = [];
  for (const nativ of [true, false]) {
    const rt = new EmuRuntime();
    const inst = rt.instantiate(compileRv32Image(bytes, { nativ, inline: false }).image, () => undefined);
    const get = (a: number) => rt.call(func(inst, 'get'), [BigInt(a)])[0];
    const o: unknown[] = [];
    o.push(rt.call(func(inst, 'up'), [4n]), get(65532));
    assert.throws(() => rt.call(func(inst, 'up'), [5n]), oob);
    o.push(get(65520), get(65532));
    o.push(rt.call(func(inst, 'down'), [3n]), get(0));
    assert.throws(() => rt.call(func(inst, 'down'), [4n]), oob);
    o.push(get(0), get(8));
    o.push(rt.call(func(inst, 'grown'), [8n]), get(65548));
    o.push(rt.call(func(inst, 'upc'), [3n]));
    outcomes.push(o);
  }
  assert.deepEqual(outcomes[0], outcomes[1]);
});

test('inlining a call that never returns removes the code after it (a loop with a checked access); results and traps unchanged', () => {
  // never(x) always traps; f(p) returns 0 for p = 0, else calls never(p), after which a loop adds 1 to mem[p] 8 times.
  // Inlined, never's copy has no return, so the block after the call and the loop are reached from nowhere. Inlining
  // removes them: loop versioning hoisted the loop's check, whose block cloneLoop does not copy ("Cannot read
  // properties of undefined (reading 'erase')" in opt/checks.ts versionOne, as in ctk-c's pr55875), and verifySSA
  // rejects their uses ("does not dominate it").
  const loop = [I.loop(), I.get(0), I.get(0), I.load(0), I.i32(1), I['i32.add'], I.store(0),
    I.get(1), I.i32(1), I['i32.add'], I.tee(1), I.i32(8), I['i32.ne'], I.br_if(0), I.end];
  const bytes = wasm({
    types: [[['i32'], []], [['i32'], ['i32']]],
    memory: 1,
    funcs: [
      { type: 0, body: [I.unreachable] },
      { type: 1, locals: ['i32'], export: 'f', body: [I.get(0), I['i32.eqz'], I.if(), I.i32(0), I.return, I.end, I.get(0), I.call(0), ...loop, I.get(1)] },
    ],
  });
  compileRv32Image(bytes, { verify: true });
  const c = compileRv32Image(bytes);
  assert.ok(!c.mir.fns.some(f => f.values().some((v: { kind: string }) => ['memcheck', 'store', 'storen'].includes(v.kind))), 'the loop is gone');
  const rt = new EmuRuntime();
  const inst = rt.instantiate(c.image, () => undefined);
  assert.deepEqual(rt.call(func(inst, 'f'), [0n]), [0n]);
  assert.throws(() => rt.call(func(inst, 'f'), [5n]), (e: unknown) => e instanceof Trap32);
});

test('native addresses: a pointer loaded through a shared address and then accessed twice (two groups, one through the other)', () => {
  // f(p) = p->next->a + p->next->b + p->val, with next at p + 0 and val at p + 4: the load of p->next is in the group
  // of the accesses through p (two of them, one nat for both), and the two loads through it form a group of their own.
  // Rewriting the first group replaces that load with a loadn and erases it; the second group's nat used to take the
  // erased load as its address register ("%N (load) was erased", in ctk-c's scanf and files modules and 145 of the
  // c-testsuite's).
  const bytes = wasm({
    types: [[['i32'], ['i32']], [['i32'], []]],
    memory: 1,
    funcs: [
      {
        type: 1,
        export: 'init',
        body: [I.get(0), I.get(0), I.i32(64), I['i32.add'], I.store(0), I.get(0), I.i32(7), I.store(4),
          I.get(0), I.i32(100), I.store(64), I.get(0), I.i32(1000), I.store(68)],
      },
      {
        type: 0,
        locals: ['i32'],
        export: 'f',
        body: [I.get(0), I.load(0), I.tee(1), I.load(0), I.get(1), I.load(4), I['i32.add'], I.get(0), I.load(4), I['i32.add']],
      },
    ],
  });
  compileRv32Image(bytes, { verify: true });
  const c = compileRv32Image(bytes);
  const f = c.mir.fns.find((g: { values(): { kind: string }[] }) => g.values().some(v => v.kind === 'loadn' || v.kind === 'load') && !g.values().some(v => v.kind === 'store' || v.kind === 'storen'))!;
  assert.equal(f.values().filter((v: { kind: string }) => v.kind === 'nat').length, 2, 'two nat values');
  const rt = new EmuRuntime();
  const inst = rt.instantiate(c.image, () => undefined);
  rt.call(func(inst, 'init'), [256n]);
  assert.deepEqual(rt.call(func(inst, 'f'), [256n]), [1107n]);
});

test('native addresses across blocks: a memory.grow on a path between two accesses separates them, one in a branch that traps does not', () => {
  // f(p, c) = p[0] + p[4], with a memory.grow(0) in between when c is not 0: on the way to the second access (two
  // groups of one access each, so no nat), or followed by unreachable (it reaches no access: one group, one nat).
  const grow = [0x41, 0x00, 0x40, 0x00, 0x1a]; // i32.const 0; memory.grow 0; drop
  const f = (trap: boolean) =>
    wasm({
      types: [[['i32', 'i32'], ['i32']]],
      memory: 1,
      funcs: [
        {
          type: 0,
          export: 'f',
          body: [I.get(0), I.load(0), I.get(1), I.if(), grow, trap ? I.unreachable : [], I.end, I.get(0), I.load(4), I['i32.add']],
        },
      ],
    });
  for (const trap of [false, true]) {
    const bytes = f(trap);
    compileRv32Image(bytes, { verify: true });
    const c = compileRv32Image(bytes);
    const nats = c.mir.fns.flatMap((g: { values(): { kind: string }[] }) => g.values().filter(v => v.kind === 'nat')).length;
    assert.equal(nats, trap ? 1 : 0, trap ? 'one group' : 'two groups');
    const rt = new EmuRuntime();
    const inst = rt.instantiate(c.image, () => undefined);
    assert.deepEqual(rt.call(func(inst, 'f'), [64n, 0n]), [0n]);
    if (trap) assert.throws(() => rt.call(func(inst, 'f'), [64n, 1n]), (e: unknown) => e instanceof Trap32);
    else assert.deepEqual(rt.call(func(inst, 'f'), [64n, 1n]), [0n]);
  }
});
