// softfloat.test.ts — libgcc's soft-float double routines (and 64-bit division), as the P4 firmware will link them
// for Wasm's f64 (no D extension), run in the emulator and checked bit for bit against JavaScript doubles and BigInts.
// Operands: signed zeros, ones, subnormals, the normal extremes, infinities, NaNs (canonical of both signs, quiet with
// a payload, signaling of both signs), integers at the conversion limits, and random values.
//
// What the routines return for NaN results is recorded (the `NaN results` diagnostic) and asserted: the question of
// design §10 is whether it satisfies Wasm's rule (canonical NaN when no operand is a non-canonical NaN, otherwise any
// arithmetic, i.e. quiet, NaN).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadProgram, STACK_TOP } from './c-fixture.ts';

const p = loadProgram('softfloat');
const sym = (n: string) => {
  const a = p.syms[n];
  if (a === undefined) throw new Error(`no ${n} in the image`);
  return a;
};
const call = (n: string, args: number[], fargs: number[] = []) => {
  const r = p.m.call(sym(n), args, { fargs, sp: STACK_TOP, limit: 1e6 });
  assert.equal(r.reason, 'return', n);
  return r;
};

type B = bigint; // 64-bit patterns
const f64 = new Float64Array(1), b64 = new BigUint64Array(f64.buffer);
const val = (b: B) => ((b64[0] = b), f64[0]!);
const bits = (d: number): B => ((f64[0] = d), b64[0]!);
const lo = (b: B) => Number(b & 0xffffffffn) | 0, hi = (b: B) => Number(b >> 32n) | 0;
const join = (l: number, h: number): B => (BigInt(h >>> 0) << 32n) | BigInt(l >>> 0);
const isNaNb = (b: B) => (b & 0x7ff0000000000000n) === 0x7ff0000000000000n && (b & 0xfffffffffffffn) !== 0n;
const canonical = (b: B) => (b & 0x7fffffffffffffffn) === 0x7ff8000000000000n;
const quiet = (b: B) => isNaNb(b) && (b & 0x8000000000000n) !== 0n;
const hex = (b: B) => '0x' + b.toString(16).padStart(16, '0');

const NANS: B[] = [0x7ff8000000000000n, 0xfff8000000000000n, 0x7ff8000000000001n, 0x7ffc000000000123n, 0x7ff0000000000001n, 0xfff4000000000000n];
const EDGE: B[] = [
  0n, 1n << 63n, ...[1, -1, 0.5, -0.5, 1.5, -1.5, 2, 3, -3, Math.PI, Math.E, 1 / 3, 2 ** 53, 2 ** 53 + 2, 2 ** 31, -(2 ** 31), -(2 ** 31) - 1, 2 ** 32, 2 ** 63, -(2 ** 63), 2 ** 64, 1e308, -1e308, 4294967295.5, -0.75, 0.9999999999999999].map(bits),
  0x7fefffffffffffffn, 0xffefffffffffffffn, 0x0010000000000000n, 0x8010000000000000n, 1n, 0x8000000000000001n, 0x000fffffffffffffn,
  0x7ff0000000000000n, 0xfff0000000000000n, ...NANS,
];
let seed = 0x9e3779b9;
const rnd32 = () => ((seed ^= seed << 13), (seed ^= seed >>> 17), (seed ^= seed << 5), seed >>> 0);
const RANDOM: B[] = Array.from({ length: 150 }, (_, i) => {
  if (i % 2) return bits(((rnd32() | 0) / 65536) * 2 ** ((rnd32() % 40) - 20));
  let b: B;
  do b = join(rnd32(), rnd32());
  while (isNaNb(b));
  return b;
});
const VALUES = [...EDGE, ...RANDOM];

// NaN results by routine: the distinct patterns, and the Wasm rule's verdict
const nanResults = new Map<string, Set<string>>();
let wasmViolations = 0;
function noteNaN(op: string, r: B, ins: B[], nonCanonicalIn = ins.some((b) => isNaNb(b) && !canonical(b))) {
  if (!nanResults.has(op)) nanResults.set(op, new Set());
  nanResults.get(op)!.add(hex(r));
  if (!(nonCanonicalIn ? quiet(r) : canonical(r))) wasmViolations++;
}

test('arithmetic: __adddf3, __subdf3, __muldf3, __divdf3 give JavaScript doubles bit for bit', () => {
  const ops: [string, (a: number, b: number) => number][] = [['__adddf3', (a, b) => a + b], ['__subdf3', (a, b) => a - b], ['__muldf3', (a, b) => a * b], ['__divdf3', (a, b) => a / b]];
  const pairs: [B, B][] = [];
  for (const a of EDGE) for (const b of EDGE) pairs.push([a, b]);
  for (let i = 0; i + 1 < RANDOM.length; i++) pairs.push([RANDOM[i]!, RANDOM[i + 1]!], [RANDOM[i]!, EDGE[i % EDGE.length]!]);
  let n = 0;
  for (const [name, js] of ops)
    for (const [a, b] of pairs) {
      const r = call(name, [lo(a), hi(a), lo(b), hi(b)]);
      const got = join(r.a0, r.a1), want = js(val(a), val(b));
      if (Number.isNaN(want)) {
        assert.ok(isNaNb(got), `${name}(${hex(a)}, ${hex(b)}) = ${hex(got)}, want a NaN`);
        noteNaN(name, got, [a, b]);
      } else assert.equal(hex(got), hex(bits(want)), `${name}(${hex(a)}, ${hex(b)})`);
      n++;
    }
  assert.ok(n > 8000, `${n} calls`);
});

test('comparisons: __eqdf2 ... __unorddf2 order as JavaScript does, NaN unordered', () => {
  const cmp: [string, (r: number, a: number, b: number) => boolean][] = [
    ['__eqdf2', (r, a, b) => (r === 0) === (a === b)], ['__nedf2', (r, a, b) => (r !== 0) === (a !== b)],
    ['__ltdf2', (r, a, b) => r < 0 === a < b], ['__ledf2', (r, a, b) => r <= 0 === a <= b],
    ['__gtdf2', (r, a, b) => r > 0 === a > b], ['__gedf2', (r, a, b) => r >= 0 === a >= b],
    ['__unorddf2', (r, a, b) => (r !== 0) === (Number.isNaN(a) || Number.isNaN(b))],
  ];
  for (const [name, ok] of cmp)
    for (const a of VALUES.slice(0, 60))
      for (const b of VALUES.slice(0, 60)) {
        const r = call(name, [lo(a), hi(a), lo(b), hi(b)]).a0;
        assert.ok(ok(r, val(a), val(b)), `${name}(${hex(a)}, ${hex(b)}) = ${r}`);
      }
});

test('conversions between double, float, int32, uint32, int64, uint64', () => {
  const f32 = new Float32Array(1), u32 = new Uint32Array(f32.buffer);
  const fbits = (x: number) => ((f32[0] = x), u32[0]!);
  const outOfRange: Record<string, Set<string>> = {};
  const note = (op: string, a: B, r: string) => ((outOfRange[op] ??= new Set()).add(`${Number.isNaN(val(a)) ? 'NaN' : val(a) < 0 ? '-big' : '+big'} -> ${r}`));
  for (const a of VALUES) {
    const d = val(a);
    // double -> int32, uint32 (truncation); out of range and NaN: recorded
    const s = call('__fixdfsi', [lo(a), hi(a)]).a0;
    if (Math.trunc(d) >= -(2 ** 31) && Math.trunc(d) < 2 ** 31) assert.equal(s, Math.trunc(d) | 0, `__fixdfsi(${d})`);
    else note('__fixdfsi', a, String(s));
    const u = call('__fixunsdfsi', [lo(a), hi(a)]).a0 >>> 0;
    if (Math.trunc(d) >= 0 && Math.trunc(d) < 2 ** 32) assert.equal(u, Math.trunc(d) >>> 0, `__fixunsdfsi(${d})`);
    else note('__fixunsdfsi', a, String(u));
    // double -> int64, uint64
    const r64 = call('__fixdfdi', [lo(a), hi(a)]);
    const s64 = BigInt.asIntN(64, join(r64.a0, r64.a1));
    if (Number.isFinite(d) && Math.trunc(d) >= -(2 ** 63) && Math.trunc(d) < 2 ** 63) assert.equal(s64, BigInt(Math.trunc(d)), `__fixdfdi(${d})`);
    else note('__fixdfdi', a, String(s64));
    const ru = call('__fixunsdfdi', [lo(a), hi(a)]);
    const u64 = join(ru.a0, ru.a1);
    if (Number.isFinite(d) && Math.trunc(d) >= 0 && Math.trunc(d) < 2 ** 64) assert.equal(u64, BigInt(Math.trunc(d)), `__fixunsdfdi(${d})`);
    else note('__fixunsdfdi', a, String(u64));
    // double -> float (fa0)
    const t = call('__truncdfsf2', [lo(a), hi(a)]).fa0 >>> 0;
    if (Number.isNaN(d)) {
      assert.ok((t & 0x7fffffff) > 0x7f800000, `__truncdfsf2(${hex(a)}) is a NaN`);
      (nanResults.get('__truncdfsf2') ?? nanResults.set('__truncdfsf2', new Set()).get('__truncdfsf2')!).add('0x' + t.toString(16));
    } else assert.equal(t, fbits(Math.fround(d)), `__truncdfsf2(${d})`);
    // double -> -double
    const n = call('__negdf2', [lo(a), hi(a)]);
    assert.equal(hex(join(n.a0, n.a1)), hex(a ^ (1n << 63n)), `__negdf2(${hex(a)})`);
  }
  for (const v of [0, 1, -1, 7, -7, 0x7fffffff, -0x80000000, 0x12345678, ...Array.from({ length: 50 }, rnd32)]) {
    const s = call('__floatsidf', [v | 0]);
    assert.equal(hex(join(s.a0, s.a1)), hex(bits(v | 0)), `__floatsidf(${v | 0})`);
    const u = call('__floatunsidf', [v | 0]);
    assert.equal(hex(join(u.a0, u.a1)), hex(bits(v >>> 0)), `__floatunsidf(${v >>> 0})`);
    const w = join(v, rnd32() >> (v & 31));
    const sd = call('__floatdidf', [lo(w), hi(w)]);
    assert.equal(hex(join(sd.a0, sd.a1)), hex(bits(Number(BigInt.asIntN(64, w)))), `__floatdidf(${BigInt.asIntN(64, w)})`);
    const ud = call('__floatundidf', [lo(w), hi(w)]);
    assert.equal(hex(join(ud.a0, ud.a1)), hex(bits(Number(w))), `__floatundidf(${w})`);
    // float (fa0) -> double
    const fb = v >>> 0;
    const e = call('__extendsfdf2', [], [fb]);
    const got = join(e.a0, e.a1);
    if ((fb & 0x7fffffff) > 0x7f800000) noteNaN('__extendsfdf2', got, [], (fb & 0x7fffffff) !== 0x7fc00000);
    else {
      u32[0] = fb;
      assert.equal(hex(got), hex(bits(f32[0]!)), `__extendsfdf2(0x${fb.toString(16)})`);
    }
  }
  for (const fb of [0x7fc00000, 0xffc00000, 0x7f800001, 0x7fc00123]) {
    const e = call('__extendsfdf2', [], [fb]);
    noteNaN('__extendsfdf2 (promote)', join(e.a0, e.a1), [], (fb & 0x7fffffff) !== 0x7fc00000);
    (nanResults.get('__extendsfdf2') ?? nanResults.set('__extendsfdf2', new Set()).get('__extendsfdf2')!).add(`0x${fb.toString(16)} -> ${hex(join(e.a0, e.a1))}`);
  }
  console.log('# out-of-range conversions:', JSON.stringify(Object.fromEntries(Object.entries(outOfRange).map(([k, s]) => [k, [...s]]))));
});

test('64-bit division: __divdi3, __udivdi3, __moddi3, __umoddi3 against BigInt', () => {
  for (let i = 0; i < 300; i++) {
    const a = join(rnd32(), rnd32() >>> (i % 33)), b = join(rnd32() | 1, i % 3 ? rnd32() >>> (i % 31) : 0);
    const sa = BigInt.asIntN(64, a), sb = BigInt.asIntN(64, b);
    const r = (n: string) => {
      const x = call(n, [lo(a), hi(a), lo(b), hi(b)]);
      return join(x.a0, x.a1);
    };
    assert.equal(r('__udivdi3'), a / b);
    assert.equal(r('__umoddi3'), a % b);
    assert.equal(BigInt.asIntN(64, r('__divdi3')), sa / sb);
    assert.equal(BigInt.asIntN(64, r('__moddi3')), sa % sb);
  }
});

test('NaN results: what libgcc returns, and whether it satisfies Wasm', () => {
  const table = Object.fromEntries([...nanResults].map(([k, s]) => [k, [...s].sort()]));
  console.log('# NaN results:', JSON.stringify(table));
  console.log('# Wasm NaN rule violations (arithmetic ops, __extendsfdf2):', wasmViolations);
  // every arithmetic NaN is the positive canonical NaN, whatever the operands' payloads and signs
  for (const op of ['__adddf3', '__subdf3', '__muldf3', '__divdf3']) assert.deepEqual(table[op], ['0x7ff8000000000000'], op);
  assert.equal(wasmViolations, 0);
});
