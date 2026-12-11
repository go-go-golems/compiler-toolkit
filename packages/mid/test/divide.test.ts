// Division by constants (opt/divide.ts, CTK-JS-017 design-doc/01 §5): the magic numbers, the high multiplies
// (i64.mulh_u, i64.mulh_s) and legalizeMid's expansion of them, and simplify's rule over divisors × operands on the
// interpreter, each result against BigInt's. The divisors: 2…1 000 (a share), 2^k ± 1, 10^k, the calendar's (CTK-JS-017's
// nbody count), negatives, and each width's largest; the operands: 0, ±1, the extremes, multiples of d and their
// neighbours, and seeded random ones. Native code and Wasm run the same table in apps/wasm (test/divide.test.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue } from '@go-go-golems/compiler-toolkit';
import { Mid, inverseOdd, legalizeMid, magicSigned, magicUnsigned, simplifyFunction, verifyMid } from '@go-go-golems/ctk-mid';
import type { MidType, ModuleMeta } from '@go-go-golems/ctk-mid';

type V = AnyValue;
type B = AnyBuilder & Record<string, any>;
type W = 'i32' | 'i64';
const OPS = ['div_u', 'div_s', 'rem_u', 'rem_s'] as const;
const bits = (w: W) => (w === 'i32' ? 32 : 64);

/** BigInt's answer for x op d in w bits (as the interpreter gives it: an i32 as a number, an i64 as a signed BigInt) */
function expected(w: W, op: string, x: bigint, d: bigint): number | bigint {
  const n = bits(w);
  const ux = BigInt.asUintN(n, x),
    ud = BigInt.asUintN(n, d);
  const sx = BigInt.asIntN(n, x),
    sd = BigInt.asIntN(n, d);
  const r = op === 'div_u' ? ux / ud : op === 'rem_u' ? ux % ud : op === 'div_s' ? sx / sd : sx % sd;
  return w === 'i32' ? Number(BigInt.asIntN(32, r)) : BigInt.asIntN(64, r);
}

/** a seeded generator of w-bit values */
function rng(seed: number) {
  let s = BigInt(seed) | 1n;
  return (n: number) => {
    s ^= (s << 13n) & 0xffffffffffffffffn;
    s ^= s >> 7n;
    s ^= (s << 17n) & 0xffffffffffffffffn;
    return BigInt.asIntN(n, s);
  };
}

function divisors(w: W): bigint[] {
  const n = bits(w);
  const ds = new Set<bigint>();
  for (let d = 3n; d <= 1000n; d += d < 40n ? 1n : 37n) ds.add(d);
  for (let k = 2; k < n; k++) for (const e of [-1n, 1n]) ds.add((1n << BigInt(k)) + e);
  for (let p = 10n; p < 1n << BigInt(n - 1); p *= 10n) ds.add(p);
  for (const d of [60n, 100n, 153n, 365n, 641n, 1460n, 36524n, 146096n, 60000n, 3600000n, 0x7fffffffn]) ds.add(d);
  for (const d of [-3n, -7n, -10n, -641n, -4n, -(1n << BigInt(n - 2)), -(1n << BigInt(n - 1)) + 1n]) ds.add(d);
  // each width's largest signed and unsigned (the latter is −1 as a constant: left alone), above half the unsigned range
  ds.add((1n << BigInt(n - 1)) - 1n);
  ds.add(BigInt.asIntN(n, (1n << BigInt(n - 1)) + 3n));
  ds.add(BigInt.asIntN(n, (1n << BigInt(n)) - 7n));
  return [...new Set([...ds].map(d => BigInt.asIntN(n, d)))].filter(d => d !== 0n);
}

function operands(w: W, d: bigint, next: (n: number) => bigint): bigint[] {
  const n = bits(w);
  const min = -(1n << BigInt(n - 1)),
    max = (1n << BigInt(n - 1)) - 1n;
  const ud = BigInt.asUintN(n, d);
  const xs = [0n, 1n, -1n, 2n, -2n, min, max, min + 1n, max - 1n, d, d - 1n, d + 1n, -d, -d + 1n, -d - 1n];
  // multiples of d near the top of each range, and their neighbours
  for (const top of [max, BigInt.asIntN(n, (1n << BigInt(n)) - 1n)]) {
    const u = BigInt.asUintN(n, top);
    const q = u / (ud === 0n ? 1n : ud);
    for (const e of [-1n, 0n, 1n]) xs.push(q * ud + e, -(q * ud) + e, (q - 1n) * ud + e);
  }
  for (let i = 0; i < 24; i++) xs.push(next(n));
  return xs.map(x => BigInt.asIntN(n, x));
}

/** a module of one function per divisor and op, `f(x) = x op d`; with `exact`, divisions with the exact fact */
function module(w: W, ds: bigint[], ops: readonly string[], exact = false) {
  const mod = Mid.module();
  const names: string[] = [];
  const specs: { params: MidType[]; results: MidType[] }[] = [];
  for (const d of ds)
    for (const op of ops) {
      const name = `${op}_${d}`;
      const f = mod.fn(name, [null], (b0: unknown, x: unknown) => {
        const b = b0 as B;
        const k = w === 'i32' ? b['i32.const'](Number(d)) : b['i64.const'](d);
        b.ret(exact ? b[`${w}.${op}`](x, k, { exact: true }) : b[`${w}.${op}`](x, k));
      });
      Object.assign(f.meta, { index: names.length, params: [w], results: [w] });
      names.push(name);
      specs.push({ params: [w], results: [w] });
    }
  Object.assign(mod.meta, { fnNames: names, funcTypes: specs, types: [], imports: 0, globals: [], tables: [] } as unknown as ModuleMeta);
  mod.apply(tk.seq(tk.std.verifySSA, verifyMid));
  return mod;
}

const run = (mod: ReturnType<typeof module>, name: string, x: bigint, w: W): unknown => (mod.run(name, [w === 'i32' ? Number(x) : x], {} as never) as unknown[])[0];
const kinds = (mod: ReturnType<typeof module>) => (mod.fns as any[]).flatMap(f => (f.values() as V[]).map(v => v.kind));

test('the magic numbers: Hacker\'s Delight\'s for 3, 7 and 10; an odd number\'s inverse', () => {
  assert.deepEqual(magicUnsigned(32, 10n), { m: 0xcccccccdn, p: 35 });
  assert.deepEqual(magicUnsigned(32, 3n), { m: 0xaaaaaaabn, p: 33 });
  // 7 needs 33 bits as an unsigned 32-bit magic (the "add" form), 65 as a 64-bit one
  assert.deepEqual(magicUnsigned(32, 7n), { m: 0x124924925n, p: 35 });
  assert.deepEqual(magicUnsigned(64, 7n), { m: (1n << 64n) + 0x2492492492492493n, p: 67 });
  assert.deepEqual(magicSigned(32, 7n), { m: 0x92492493n, p: 34 });
  assert.deepEqual(magicSigned(32, 3n), { m: 0x55555556n, p: 32 });
  assert.deepEqual(magicSigned(64, 3n), { m: 0x5555555555555556n, p: 64 });
  for (const d of [3n, 5n, 641n, 0x7fffffffn, (1n << 63n) - 1n])
    for (const w of [32, 64]) assert.equal(BigInt.asUintN(w, inverseOdd(w, d) * d), 1n, `${d}⁻¹ mod 2^${w}`);
});

test('i64.mulh_u and i64.mulh_s: the high half of the 128-bit product; legalizeMid\'s expansion computes the same', () => {
  const mod = Mid.module();
  for (const [i, op] of ['i64.mulh_u', 'i64.mulh_s'].entries()) {
    const f = mod.fn(op, [null, null], (b0: unknown, x: unknown, y: unknown) => {
      const b = b0 as B;
      b.ret(b[op](x, y));
    });
    Object.assign(f.meta, { index: i, params: ['i64', 'i64'], results: ['i64'] });
  }
  Object.assign(mod.meta, { fnNames: ['i64.mulh_u', 'i64.mulh_s'], funcTypes: [0, 1].map(() => ({ params: ['i64', 'i64'], results: ['i64'] })), types: [], imports: 0, globals: [], tables: [] } as unknown as ModuleMeta);
  mod.apply(tk.seq(tk.std.verifySSA, verifyMid));
  const expanded = mod.clone();
  expanded.apply(legalizeMid);
  expanded.apply(tk.seq(tk.std.verifySSA, verifyMid));
  assert.ok(!kinds(expanded as never).some(k => k.startsWith('i64.mulh')), 'legalizeMid expands them');
  const next = rng(17);
  const edge = [0n, 1n, -1n, 2n, -2n, 1n << 63n, (1n << 63n) - 1n, 0xffffffffn, 1n << 32n, -(1n << 32n), 0x123456789abcdef0n];
  const xs = [...edge, ...Array.from({ length: 40 }, () => next(64))].map(x => BigInt.asIntN(64, x));
  for (const x of xs)
    for (const y of xs) {
      const u = BigInt.asIntN(64, (BigInt.asUintN(64, x) * BigInt.asUintN(64, y)) >> 64n);
      const s = BigInt.asIntN(64, (x * y) >> 64n);
      for (const m of [mod, expanded]) {
        assert.equal(m.run('i64.mulh_u', [x, y], {} as never)[0], u, `mulh_u(${x}, ${y})`);
        assert.equal(m.run('i64.mulh_s', [x, y], {} as never)[0], s, `mulh_s(${x}, ${y})`);
      }
    }
});

for (const w of ['i32', 'i64'] as const)
  test(`${w} division and remainder by constants: simplify multiplies, and every result is BigInt's (also after legalizeMid)`, () => {
    const ds = divisors(w);
    const mod = module(w, ds, OPS);
    const opt = mod.clone();
    for (const f of opt.fns as any[]) simplifyFunction(f);
    opt.apply(tk.seq(tk.std.verifySSA, verifyMid));
    // what is left as a division: the unsigned ones by −1 (all ones), the signed ones by MIN
    const left = (opt.fns as any[]).filter(f => (f.values() as V[]).some(v => /\.(div|rem)_[su]$/.test(v.kind))).map(f => f.name as string);
    const n = bits(w);
    const min = -(1n << BigInt(n - 1));
    assert.deepEqual(left.sort(), OPS.flatMap(op => ds.filter(d => (op.endsWith('_u') && d === -1n) || (op.endsWith('_s') && d === min)).map(d => `${op}_${d}`)).sort());
    if (w === 'i64') assert.ok(kinds(opt).includes('i64.mulh_u') && kinds(opt).includes('i64.mulh_s'), 'the i64 rule multiplies high');
    const legal = opt.clone();
    legal.apply(legalizeMid);
    const next = rng(w === 'i32' ? 32 : 64);
    let checked = 0;
    for (const d of ds) {
      const xs = operands(w, d, next);
      for (const op of OPS) {
        const name = `${op}_${d}`;
        for (const x of xs) {
          const e = expected(w, op, x, d);
          assert.equal(run(opt, name, x, w), e, `${w}.${op} ${x}, ${d}`);
          assert.equal(run(legal, name, x, w), e, `${w}.${op} ${x}, ${d} after legalizeMid`);
          checked++;
        }
      }
    }
    assert.ok(checked > 10000, `${checked} results`);
  });

for (const w of ['i32', 'i64'] as const)
  test(`${w} exact division by constants: a shift and the inverse of the odd part`, () => {
    const ds = [3n, 6n, 7n, 10n, 12n, 24n, 641n, 1000n, -3n, -12n, 0x7fffffffn];
    const mod = module(w, ds, ['div_u', 'div_s'], true);
    for (const f of mod.fns as any[]) simplifyFunction(f);
    mod.apply(tk.seq(tk.std.verifySSA, verifyMid));
    assert.ok(!kinds(mod).some(k => /\.div_[su]$/.test(k)), 'no division left');
    assert.ok(!kinds(mod).some(k => k.startsWith('i64.mulh')), 'no high multiply');
    const n = bits(w);
    const next = rng(5);
    for (const d of ds)
      for (const op of ['div_u', 'div_s']) {
        const ud = op === 'div_u' ? BigInt.asUintN(n, d) : d;
        const lim = op === 'div_u' ? (1n << BigInt(n)) / (ud < 0n ? -ud : ud) : (1n << BigInt(n - 1)) / (ud < 0n ? -ud : ud);
        const qs = [0n, 1n, 2n, lim - 1n, ...Array.from({ length: 16 }, () => BigInt.asUintN(n, next(n)) % lim)].filter(q => q < lim);
        for (const q of qs)
          for (const s of op === 'div_s' ? [1n, -1n] : [1n]) {
            const x = BigInt.asIntN(n, s * q * ud);
            assert.equal(run(mod, `${op}_${d}`, x, w), expected(w, op, x, d), `${w}.${op} ${x}, ${d} exact`);
          }
      }
  });
