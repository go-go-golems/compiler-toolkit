// a64/simd.ts — WebAssembly SIMD on AArch64 (NEON, the baseline Advanced SIMD of ARMv8.0): the lowering table, keyed by
// the Wasm name of an IR value (`simdName(v.kind, v.attrs)`, opcodes.ts), as x64/simd.ts is for x86-64. Each rule
// gives the machine op's result class, its register constraints and the instructions the emitter writes.
//
// Registers. v128 values are in the allocator's class `v` (v0-v31), beside f32 and f64. A function with v128 values
// keeps v30 and v31 out of allocation as scratch (a64/abi.ts); x16 and x17 are the general scratch. Rules are written
// with `d` the result register and `a` the operand registers (v… or x… names); constraints as on x86-64:
//   - tied to operand k: d holds operand k on entry, and differs from every other operand;
//   - early: d differs from every operand;
//   - otherwise d may share a register with an operand that dies here: the rule reads its operands before it writes d.
// NEON is three-operand, so most rules are one instruction. Where wasm and NEON differ:
//   - shuffles: zip/uzp/trn/ext/rev/dup when the lanes are one of those patterns, else `tbl` with the indices as a
//     constant (two operands: copied to v30/v31, a consecutive register pair, as tbl needs);
//   - swizzle is `tbl` exactly (an index >= 16 gives 0);
//   - bitmask: the sign bits isolated (sshr), weighted by a constant (1, 2, 4, …) and summed across lanes (addv);
//   - any_true/all_true: umaxp over the vector (after cmeq #0 for all_true), then a scalar test;
//   - shifts by a register: the count masked to the lane width and splatted, right shifts as sshl/ushl by its
//     negation;
//   - i64x2.mul: no instruction; from 32-bit partial products (rev64, mul, addp, shll, umlal);
//   - float min/max: fmin/fmax already return a NaN for a NaN lane and order -0 below +0; pmin/pmax are fcmgt and bsl;
//   - conversions: fcvtzs/fcvtzu saturate (NaN to 0) as trunc_sat does; the f64x2 forms narrow with sqxtn/uqxtn.

import { UnsupportedError } from '@go-go-golems/ctk-mid';

/** the attributes of a SIMD machine op (a64/ir.ts `vop`) */
export interface SimdAttrs {
  simd: string;
  lane?: number;
  imm?: number;
  lanes?: readonly number[];
  bytes?: readonly number[];
}

/** what a rule emits through */
export interface SimdEmitter {
  /** one instruction */
  i(line: string): void;
  /** load a 16-byte constant of the module into a vector register (through x16) */
  k(reg: string, bytes: readonly number[]): void;
  /** a fresh local label */
  label(): string;
}

export interface SimdRule {
  /** the result's class: v (v128, f32, f64) or g (i32, i64); default v */
  cls?: 'g' | 'v';
  /** the operand the result is tied to */
  tied?: number;
  /** the result is written before every operand is read */
  early?: boolean;
  emit(e: SimdEmitter, d: string, a: readonly string[], at: SimdAttrs): void;
}

// ------------------------------------------------------------------ names
/** the arrangement of a shape's lanes, and of half of them */
const ARR: Record<string, string> = { i8x16: '16b', i16x8: '8h', i32x4: '4s', i64x2: '2d', f32x4: '4s', f64x2: '2d' };
const HALF: Record<string, string> = { i8x16: '8b', i16x8: '4h', i32x4: '2s', i64x2: '1d', f32x4: '2s', f64x2: '1d' };
const LANE: Record<string, string> = { i8x16: 'b', i16x8: 'h', i32x4: 's', i64x2: 'd', f32x4: 's', f64x2: 'd' };
const BITS: Record<string, number> = { i8x16: 8, i16x8: 16, i32x4: 32, i64x2: 64, f32x4: 32, f64x2: 64 };
/** a vector register with an arrangement */
const V = (r: string, arr: string): string => `${r}.${arr}`;
const B16 = (r: string): string => V(r, '16b');
/** a vector register as a scalar of n bits */
const S = (r: string, bits: number): string => `${{ 8: 'b', 16: 'h', 32: 's', 64: 'd', 128: 'q' }[bits]}${r.slice(1)}`;
/** a general register at 32 bits */
const W = (r: string): string => (r.startsWith('x') ? `w${r.slice(1)}` : r);
const mov = (e: SimdEmitter, d: string, s: string) => d !== s && e.i(`mov ${B16(d)}, ${B16(s)}`);

export const SIMD_A64: Record<string, SimdRule> = {};
const R = SIMD_A64;
const one = (f: (d: string, a: string) => string): SimdRule => ({ emit: (e, d, a) => e.i(f(d, a[0])) });
const two = (f: (d: string, a: string, b: string) => string): SimdRule => ({ emit: (e, d, a) => e.i(f(d, a[0], a[1])) });
const gx = (f: SimdRule['emit']): SimdRule => ({ cls: 'g', emit: f });

// ------------------------------------------------------------------ constants, splats, lanes
R['v128.const'] = {
  emit(e, d, _a, at) {
    const b = at.bytes!;
    if (b.every(x => x === 0)) return e.i(`movi ${V(d, '2d')}, #0`);
    if (b.every(x => x === 0xff)) return e.i(`movi ${V(d, '2d')}, #0xffffffffffffffff`);
    if (b.every(x => x === b[0])) return e.i(`movi ${B16(d)}, #${b[0]}`);
    e.k(d, b);
  },
};
for (const sh of ['i8x16', 'i16x8', 'i32x4']) R[`${sh}.splat`] = one((d, a) => `dup ${V(d, ARR[sh])}, ${W(a)}`);
R['i64x2.splat'] = one((d, a) => `dup ${V(d, '2d')}, ${a}`);
R['f32x4.splat'] = one((d, a) => `dup ${V(d, '4s')}, ${a}.s[0]`);
R['f64x2.splat'] = one((d, a) => `dup ${V(d, '2d')}, ${a}.d[0]`);

R['i8x16.extract_lane_s'] = gx((e, d, a, at) => e.i(`smov ${W(d)}, ${a[0]}.b[${at.lane}]`));
R['i8x16.extract_lane_u'] = gx((e, d, a, at) => e.i(`umov ${W(d)}, ${a[0]}.b[${at.lane}]`));
R['i16x8.extract_lane_s'] = gx((e, d, a, at) => e.i(`smov ${W(d)}, ${a[0]}.h[${at.lane}]`));
R['i16x8.extract_lane_u'] = gx((e, d, a, at) => e.i(`umov ${W(d)}, ${a[0]}.h[${at.lane}]`));
R['i32x4.extract_lane'] = gx((e, d, a, at) => e.i(`mov ${W(d)}, ${a[0]}.s[${at.lane}]`));
R['i64x2.extract_lane'] = gx((e, d, a, at) => e.i(`mov ${d}, ${a[0]}.d[${at.lane}]`));
// a scalar f32 or f64 is the low lane of its register (selection makes lane 0 a copy)
R['f32x4.extract_lane'] = { emit: (e, d, a, at) => (at.lane ? e.i(`mov ${S(d, 32)}, ${a[0]}.s[${at.lane}]`) : mov(e, d, a[0])) };
R['f64x2.extract_lane'] = { emit: (e, d, a, at) => (at.lane ? e.i(`mov ${S(d, 64)}, ${a[0]}.d[${at.lane}]`) : mov(e, d, a[0])) };
for (const sh of ['i8x16', 'i16x8', 'i32x4'])
  R[`${sh}.replace_lane`] = { tied: 0, emit: (e, d, a, at) => e.i(`mov ${d}.${LANE[sh]}[${at.lane}], ${W(a[1])}`) };
R['i64x2.replace_lane'] = { tied: 0, emit: (e, d, a, at) => e.i(`mov ${d}.d[${at.lane}], ${a[1]}`) };
R['f32x4.replace_lane'] = { tied: 0, emit: (e, d, a, at) => e.i(`mov ${d}.s[${at.lane}], ${a[1]}.s[0]`) };
R['f64x2.replace_lane'] = { tied: 0, emit: (e, d, a, at) => e.i(`mov ${d}.d[${at.lane}], ${a[1]}.d[0]`) };

// ------------------------------------------------------------------ shuffles
/** the 16 byte indices (0-15: a, 16-31: b) of a two-operand permutation instruction */
type Pattern = { ins: string; lanes: number[] };
function patterns(): Pattern[] {
  const out: Pattern[] = [];
  for (const [sz, t] of [
    [1, '16b'],
    [2, '8h'],
    [4, '4s'],
    [8, '2d'],
  ] as const) {
    const n = 16 / sz;
    const bytes = (elems: number[]) => elems.flatMap(x => Array.from({ length: sz }, (_, k) => x * sz + k));
    const A = (i: number) => i,
      Bx = (i: number) => n + i;
    const el = (f: (j: number) => number) => bytes(Array.from({ length: n }, (_, j) => f(j)));
    out.push({ ins: `zip1:${t}`, lanes: el(j => (j % 2 ? Bx(j >> 1) : A(j >> 1))) });
    out.push({ ins: `zip2:${t}`, lanes: el(j => (j % 2 ? Bx(n / 2 + (j >> 1)) : A(n / 2 + (j >> 1)))) });
    out.push({ ins: `uzp1:${t}`, lanes: el(j => (j < n / 2 ? A(2 * j) : Bx(2 * (j - n / 2)))) });
    out.push({ ins: `uzp2:${t}`, lanes: el(j => (j < n / 2 ? A(2 * j + 1) : Bx(2 * (j - n / 2) + 1))) });
    out.push({ ins: `trn1:${t}`, lanes: el(j => (j % 2 ? Bx(j - 1) : A(j))) });
    out.push({ ins: `trn2:${t}`, lanes: el(j => (j % 2 ? Bx(j) : A(j + 1))) });
  }
  for (let k = 1; k < 16; k++) out.push({ ins: `ext:${k}`, lanes: Array.from({ length: 16 }, (_, i) => i + k) });
  return out;
}
const PATTERNS = patterns();
/** one-operand patterns: a lane of the same size everywhere (dup), a reversal within groups (rev16/32/64) */
function onePattern(lanes: readonly number[]): string | null {
  for (const [sz, t] of [
    [1, 'b'],
    [2, 'h'],
    [4, 's'],
    [8, 'd'],
  ] as const) {
    const l = lanes[0];
    if (l % sz) continue;
    if (lanes.every((x, i) => x === l + (i % sz))) return `dup:${t}:${l / sz}`;
  }
  for (const [g, sz, ins, t] of [
    [2, 1, 'rev16', '16b'],
    [4, 1, 'rev32', '16b'],
    [4, 2, 'rev32', '8h'],
    [8, 1, 'rev64', '16b'],
    [8, 2, 'rev64', '8h'],
    [8, 4, 'rev64', '4s'],
  ] as const) {
    const want = Array.from({ length: 16 }, (_, i) => {
      const base = i - (i % g),
        e = Math.floor((i % g) / sz),
        k = i % sz;
      return base + (g / sz - 1 - e) * sz + k;
    });
    if (lanes.every((x, i) => x === want[i])) return `${ins}:${t}`;
  }
  return null;
}
/** how a shuffle is made: one instruction on (a, b) or (b, a), a one-operand pattern, or tbl */
export function shufflePlan(lanes: readonly number[], operands: number): { how: string; swap?: boolean } {
  if (lanes.every((l, i) => l === i)) return { how: 'none' };
  if (operands === 1) {
    const p = onePattern(lanes);
    if (p) return { how: p };
    // a two-operand pattern on (a, a)
    for (const q of PATTERNS) if (q.lanes.every((l, i) => l % 16 === lanes[i])) return { how: q.ins };
    return { how: 'tbl1' };
  }
  for (const q of PATTERNS) {
    if (q.lanes.every((l, i) => l === lanes[i])) return { how: q.ins };
    if (q.lanes.every((l, i) => (l + 16) % 32 === lanes[i])) return { how: q.ins, swap: true };
  }
  return { how: 'tbl2' };
}
// (every form reads its operands before it writes d: tbl2 copies them to v30, v31 first)
R['i8x16.shuffle'] = {
  emit(e, d, a, at) {
    const lanes = at.lanes!;
    const p = shufflePlan(lanes, a.length);
    const [x, y] = a.length === 1 ? [a[0], a[0]] : p.swap ? [a[1], a[0]] : [a[0], a[1]];
    const [ins, t, k] = p.how.split(':');
    switch (ins) {
      case 'none':
        return mov(e, d, a[0]);
      case 'dup':
        return e.i(`dup ${V(d, { b: '16b', h: '8h', s: '4s', d: '2d' }[t]!)}, ${x}.${t}[${k}]`);
      case 'rev16':
      case 'rev32':
      case 'rev64':
        return e.i(`${ins} ${V(d, t)}, ${V(x, t)}`);
      case 'ext':
        return e.i(`ext ${B16(d)}, ${B16(x)}, ${B16(y)}, #${t}`);
      case 'zip1':
      case 'zip2':
      case 'uzp1':
      case 'uzp2':
      case 'trn1':
      case 'trn2':
        return e.i(`${ins} ${V(d, t)}, ${V(x, t)}, ${V(y, t)}`);
      case 'tbl1':
        e.k('v31', lanes);
        return e.i(`tbl ${B16(d)}, {${B16(a[0])}}, v31.16b`);
      case 'tbl2':
        // tbl reads a consecutive pair of registers: the operands are copied to v30, v31; d (early) holds the indices
        e.i(`mov v30.16b, ${B16(a[0])}`);
        e.i(`mov v31.16b, ${B16(a[1])}`);
        e.k(d, lanes);
        return e.i(`tbl ${B16(d)}, {v30.16b, v31.16b}, ${B16(d)}`);
    }
    throw new Error(`a64 SIMD: shuffle ${p.how}`);
  },
};
// an index of 16 or more gives 0, in tbl as in wasm
R['i8x16.swizzle'] = two((d, a, b) => `tbl ${B16(d)}, {${B16(a)}}, ${B16(b)}`);

// ------------------------------------------------------------------ bitwise
R['v128.not'] = one((d, a) => `mvn ${B16(d)}, ${B16(a)}`);
R['v128.and'] = two((d, a, b) => `and ${B16(d)}, ${B16(a)}, ${B16(b)}`);
R['v128.or'] = two((d, a, b) => `orr ${B16(d)}, ${B16(a)}, ${B16(b)}`);
R['v128.xor'] = two((d, a, b) => `eor ${B16(d)}, ${B16(a)}, ${B16(b)}`);
R['v128.andnot'] = two((d, a, b) => `bic ${B16(d)}, ${B16(a)}, ${B16(b)}`);
// bits of a where c is 1, of b where c is 0: bsl with the mask in the destination
R['v128.bitselect'] = { tied: 2, emit: (e, d, a) => e.i(`bsl ${B16(d)}, ${B16(a[0])}, ${B16(a[1])}`) };
R['v128.any_true'] = gx((e, d, a) => {
  e.i(`umaxp v31.4s, ${V(a[0], '4s')}, ${V(a[0], '4s')}`);
  e.i('fmov x16, d31');
  e.i('cmp x16, #0');
  e.i(`cset ${W(d)}, ne`);
});

// ------------------------------------------------------------------ integer lanes
const INT = ['i8x16', 'i16x8', 'i32x4', 'i64x2'];
for (const sh of INT) {
  const t = ARR[sh];
  R[`${sh}.add`] = two((d, a, b) => `add ${V(d, t)}, ${V(a, t)}, ${V(b, t)}`);
  R[`${sh}.sub`] = two((d, a, b) => `sub ${V(d, t)}, ${V(a, t)}, ${V(b, t)}`);
  R[`${sh}.neg`] = one((d, a) => `neg ${V(d, t)}, ${V(a, t)}`);
  R[`${sh}.abs`] = one((d, a) => `abs ${V(d, t)}, ${V(a, t)}`);
  R[`${sh}.eq`] = two((d, a, b) => `cmeq ${V(d, t)}, ${V(a, t)}, ${V(b, t)}`);
  R[`${sh}.ne`] = {
    emit(e, d, a) {
      e.i(`cmeq ${V(d, t)}, ${V(a[0], t)}, ${V(a[1], t)}`);
      e.i(`mvn ${B16(d)}, ${B16(d)}`);
    },
  };
  // signed compares (and i8x16-i32x4's unsigned ones); a < b is b > a
  for (const [op, ins, swap] of [
    ['gt_s', 'cmgt', false],
    ['lt_s', 'cmgt', true],
    ['ge_s', 'cmge', false],
    ['le_s', 'cmge', true],
    ['gt_u', 'cmhi', false],
    ['lt_u', 'cmhi', true],
    ['ge_u', 'cmhs', false],
    ['le_u', 'cmhs', true],
  ] as const) {
    if (sh === 'i64x2' && op.endsWith('_u')) continue;
    R[`${sh}.${op}`] = two((d, a, b) => `${ins} ${V(d, t)}, ${swap ? V(b, t) : V(a, t)}, ${swap ? V(a, t) : V(b, t)}`);
  }
  R[`${sh}.all_true`] = gx((e, d, a) => {
    e.i(`cmeq v31.${t}, ${V(a[0], t)}, #0`);
    e.i('umaxp v31.4s, v31.4s, v31.4s');
    e.i('fmov x16, d31');
    e.i('cmp x16, #0');
    e.i(`cset ${W(d)}, eq`);
  });
  // shifts: a constant count modulo the lane width; a register count masked, splatted, and negated for right shifts
  const bits = BITS[sh];
  for (const [op, ins, sl] of [
    ['shl', 'shl', 'ushl'],
    ['shr_s', 'sshr', 'sshl'],
    ['shr_u', 'ushr', 'ushl'],
  ] as const)
    R[`${sh}.${op}`] = {
      emit(e, d, a, at) {
        if (at.imm !== undefined) {
          const k = at.imm & (bits - 1);
          if (k === 0) return mov(e, d, a[0]);
          return e.i(`${ins} ${V(d, t)}, ${V(a[0], t)}, #${k}`);
        }
        e.i(`and w16, ${W(a[1])}, #${bits - 1}`);
        e.i(`dup v31.${t}, ${sh === 'i64x2' ? 'x16' : 'w16'}`);
        if (op !== 'shl') e.i(`neg v31.${t}, v31.${t}`);
        e.i(`${sl} ${V(d, t)}, ${V(a[0], t)}, v31.${t}`);
      },
    };
}
for (const sh of ['i8x16', 'i16x8', 'i32x4']) {
  const t = ARR[sh];
  for (const [op, ins] of [
    ['min_s', 'smin'],
    ['min_u', 'umin'],
    ['max_s', 'smax'],
    ['max_u', 'umax'],
  ])
    R[`${sh}.${op}`] = two((d, a, b) => `${ins} ${V(d, t)}, ${V(a, t)}, ${V(b, t)}`);
}
for (const sh of ['i8x16', 'i16x8']) {
  const t = ARR[sh];
  for (const [op, ins] of [
    ['add_sat_s', 'sqadd'],
    ['add_sat_u', 'uqadd'],
    ['sub_sat_s', 'sqsub'],
    ['sub_sat_u', 'uqsub'],
    ['avgr_u', 'urhadd'],
  ])
    R[`${sh}.${op}`] = two((d, a, b) => `${ins} ${V(d, t)}, ${V(a, t)}, ${V(b, t)}`);
}
R['i16x8.mul'] = two((d, a, b) => `mul ${V(d, '8h')}, ${V(a, '8h')}, ${V(b, '8h')}`);
R['i32x4.mul'] = two((d, a, b) => `mul ${V(d, '4s')}, ${V(a, '4s')}, ${V(b, '4s')}`);
// the low 64 bits of each product: lo(a)*lo(b) + ((hi(a)*lo(b) + lo(a)*hi(b)) << 32)
R['i64x2.mul'] = {
  early: true,
  emit(e, d, a) {
    const [x, y] = a;
    e.i(`rev64 v31.4s, ${V(y, '4s')}`);
    e.i(`mul v31.4s, v31.4s, ${V(x, '4s')}`);
    e.i('addp v31.4s, v31.4s, v31.4s');
    e.i(`xtn v30.2s, ${V(x, '2d')}`);
    e.i(`shll ${V(d, '2d')}, v31.2s, #32`);
    e.i(`xtn v31.2s, ${V(y, '2d')}`);
    e.i(`umlal ${V(d, '2d')}, v30.2s, v31.2s`);
  },
};
R['i16x8.q15mulr_sat_s'] = two((d, a, b) => `sqrdmulh ${V(d, '8h')}, ${V(a, '8h')}, ${V(b, '8h')}`);
R['i32x4.dot_i16x8_s'] = {
  emit(e, d, a) {
    e.i(`smull v31.4s, ${V(a[0], '4h')}, ${V(a[1], '4h')}`);
    e.i(`smull2 v30.4s, ${V(a[0], '8h')}, ${V(a[1], '8h')}`);
    e.i(`addp ${V(d, '4s')}, v31.4s, v30.4s`);
  },
};
R['i8x16.popcnt'] = one((d, a) => `cnt ${B16(d)}, ${B16(a)}`);
// narrowing with saturation: the low half from a, the high half from b (d, early, is written before b is read)
for (const [to, from] of [
  ['i8x16', 'i16x8'],
  ['i16x8', 'i32x4'],
]) {
  for (const [u, ins] of [
    ['s', 'sqxtn'],
    ['u', 'sqxtun'],
  ])
    R[`${to}.narrow_${from}_${u}`] = {
      early: true,
      emit(e, d, a) {
        e.i(`${ins} ${V(d, HALF[to])}, ${V(a[0], ARR[from])}`);
        e.i(`${ins}2 ${V(d, ARR[to])}, ${V(a[1], ARR[from])}`);
      },
    };
}
for (const [to, from] of [
  ['i16x8', 'i8x16'],
  ['i32x4', 'i16x8'],
  ['i64x2', 'i32x4'],
]) {
  for (const u of ['s', 'u']) {
    const x = u === 's' ? 'sxtl' : 'uxtl',
      m = u === 's' ? 'smull' : 'umull',
      p = u === 's' ? 'saddlp' : 'uaddlp';
    R[`${to}.extend_low_${from}_${u}`] = one((d, a) => `${x} ${V(d, ARR[to])}, ${V(a, HALF[from])}`);
    R[`${to}.extend_high_${from}_${u}`] = one((d, a) => `${x}2 ${V(d, ARR[to])}, ${V(a, ARR[from])}`);
    R[`${to}.extmul_low_${from}_${u}`] = two((d, a, b) => `${m} ${V(d, ARR[to])}, ${V(a, HALF[from])}, ${V(b, HALF[from])}`);
    R[`${to}.extmul_high_${from}_${u}`] = two((d, a, b) => `${m}2 ${V(d, ARR[to])}, ${V(a, ARR[from])}, ${V(b, ARR[from])}`);
    if (to !== 'i64x2') R[`${to}.extadd_pairwise_${from}_${u}`] = one((d, a) => `${p} ${V(d, ARR[to])}, ${V(a, ARR[from])}`);
  }
}
// bitmask: each lane's sign bit, weighted by 2^lane, summed
const weights = (sz: number): number[] => {
  const n = 16 / sz,
    out: number[] = [];
  for (let i = 0; i < n; i++) {
    const w = sz === 1 ? 1 << (i % 8) : 1 << i;
    for (let k = 0; k < sz; k++) out.push(k < 4 ? (w >>> (8 * k)) & 0xff : 0);
  }
  return out;
};
R['i8x16.bitmask'] = gx((e, d, a) => {
  e.i(`sshr v31.16b, ${B16(a[0])}, #7`);
  e.k('v30', weights(1));
  e.i('and v31.16b, v31.16b, v30.16b');
  // bytes 0-7 weigh 1..128 and bytes 8-15 likewise: interleaved, each 16-bit lane is (low byte, high byte)
  e.i('ext v30.16b, v31.16b, v31.16b, #8');
  e.i('zip1 v31.16b, v31.16b, v30.16b');
  e.i('addv h31, v31.8h');
  e.i(`umov ${W(d)}, v31.h[0]`);
});
R['i16x8.bitmask'] = gx((e, d, a) => {
  e.i(`sshr v31.8h, ${V(a[0], '8h')}, #15`);
  e.k('v30', weights(2));
  e.i('and v31.16b, v31.16b, v30.16b');
  e.i('addv h31, v31.8h');
  e.i(`umov ${W(d)}, v31.h[0]`);
});
R['i32x4.bitmask'] = gx((e, d, a) => {
  e.i(`sshr v31.4s, ${V(a[0], '4s')}, #31`);
  e.k('v30', weights(4));
  e.i('and v31.16b, v31.16b, v30.16b');
  e.i('addv s31, v31.4s');
  e.i(`fmov ${W(d)}, s31`);
});
R['i64x2.bitmask'] = gx((e, d, a) => {
  e.i(`ushr v31.2d, ${V(a[0], '2d')}, #63`);
  e.i('mov x16, v31.d[1]');
  e.i('fmov x17, d31');
  e.i(`add ${W(d)}, w17, w16, lsl #1`);
});

// ------------------------------------------------------------------ float lanes
for (const sh of ['f32x4', 'f64x2']) {
  const t = ARR[sh];
  for (const op of ['add', 'sub', 'mul', 'div', 'min', 'max'])
    R[`${sh}.${op}`] = two((d, a, b) => `f${op} ${V(d, t)}, ${V(a, t)}, ${V(b, t)}`);
  for (const op of ['sqrt', 'abs', 'neg']) R[`${sh}.${op}`] = one((d, a) => `f${op} ${V(d, t)}, ${V(a, t)}`);
  for (const [op, ins] of [
    ['ceil', 'frintp'],
    ['floor', 'frintm'],
    ['trunc', 'frintz'],
    ['nearest', 'frintn'],
  ])
    R[`${sh}.${op}`] = one((d, a) => `${ins} ${V(d, t)}, ${V(a, t)}`);
  // pmin(a, b) = b < a ? b : a; pmax(a, b) = a < b ? b : a: a mask of where b wins, then bsl
  R[`${sh}.pmin`] = {
    emit(e, d, a) {
      e.i(`fcmgt v31.${t}, ${V(a[0], t)}, ${V(a[1], t)}`);
      e.i(`bsl v31.16b, ${B16(a[1])}, ${B16(a[0])}`);
      e.i(`mov ${B16(d)}, v31.16b`);
    },
  };
  R[`${sh}.pmax`] = {
    emit(e, d, a) {
      e.i(`fcmgt v31.${t}, ${V(a[1], t)}, ${V(a[0], t)}`);
      e.i(`bsl v31.16b, ${B16(a[1])}, ${B16(a[0])}`);
      e.i(`mov ${B16(d)}, v31.16b`);
    },
  };
  R[`${sh}.eq`] = two((d, a, b) => `fcmeq ${V(d, t)}, ${V(a, t)}, ${V(b, t)}`);
  R[`${sh}.ne`] = {
    emit(e, d, a) {
      e.i(`fcmeq ${V(d, t)}, ${V(a[0], t)}, ${V(a[1], t)}`);
      e.i(`mvn ${B16(d)}, ${B16(d)}`);
    },
  };
  R[`${sh}.gt`] = two((d, a, b) => `fcmgt ${V(d, t)}, ${V(a, t)}, ${V(b, t)}`);
  R[`${sh}.lt`] = two((d, a, b) => `fcmgt ${V(d, t)}, ${V(b, t)}, ${V(a, t)}`);
  R[`${sh}.ge`] = two((d, a, b) => `fcmge ${V(d, t)}, ${V(a, t)}, ${V(b, t)}`);
  R[`${sh}.le`] = two((d, a, b) => `fcmge ${V(d, t)}, ${V(b, t)}, ${V(a, t)}`);
}
R['f32x4.convert_i32x4_s'] = one((d, a) => `scvtf ${V(d, '4s')}, ${V(a, '4s')}`);
R['f32x4.convert_i32x4_u'] = one((d, a) => `ucvtf ${V(d, '4s')}, ${V(a, '4s')}`);
R['i32x4.trunc_sat_f32x4_s'] = one((d, a) => `fcvtzs ${V(d, '4s')}, ${V(a, '4s')}`);
R['i32x4.trunc_sat_f32x4_u'] = one((d, a) => `fcvtzu ${V(d, '4s')}, ${V(a, '4s')}`);
R['i32x4.trunc_sat_f64x2_s_zero'] = {
  emit(e, d, a) {
    e.i(`fcvtzs v31.2d, ${V(a[0], '2d')}`);
    e.i(`sqxtn ${V(d, '2s')}, v31.2d`);
  },
};
R['i32x4.trunc_sat_f64x2_u_zero'] = {
  emit(e, d, a) {
    e.i(`fcvtzu v31.2d, ${V(a[0], '2d')}`);
    e.i(`uqxtn ${V(d, '2s')}, v31.2d`);
  },
};
R['f64x2.convert_low_i32x4_s'] = {
  emit(e, d, a) {
    e.i(`sxtl v31.2d, ${V(a[0], '2s')}`);
    e.i(`scvtf ${V(d, '2d')}, v31.2d`);
  },
};
R['f64x2.convert_low_i32x4_u'] = {
  emit(e, d, a) {
    e.i(`uxtl v31.2d, ${V(a[0], '2s')}`);
    e.i(`ucvtf ${V(d, '2d')}, v31.2d`);
  },
};
R['f32x4.demote_f64x2_zero'] = one((d, a) => `fcvtn ${V(d, '2s')}, ${V(a, '2d')}`);
R['f64x2.promote_low_f32x4'] = one((d, a) => `fcvtl ${V(d, '2d')}, ${V(a, '2s')}`);

// ------------------------------------------------------------------ memory: the address is in x16 (a[0]); a[1] the value stored
for (const [n, sh] of [
  ['8', 'i8x16'],
  ['16', 'i16x8'],
  ['32', 'i32x4'],
]) {
  const from = { '8': 'i8x16', '16': 'i16x8', '32': 'i32x4' }[n]!;
  const to = { '8': 'i16x8', '16': 'i32x4', '32': 'i64x2' }[n]!;
  void sh;
  for (const u of ['s', 'u'])
    R[`v128.load${n}x${64 / Number(n)}_${u}`] = {
      emit(e, d, a) {
        e.i(`ldr ${S(d, 64)}, [${a[0]}]`);
        e.i(`${u === 's' ? 'sxtl' : 'uxtl'} ${V(d, ARR[to])}, ${V(d, HALF[from])}`);
      },
    };
}
for (const [n, t] of [
  ['8', '16b'],
  ['16', '8h'],
  ['32', '4s'],
  ['64', '2d'],
])
  R[`v128.load${n}_splat`] = { emit: (e, d, a) => e.i(`ld1r {${V(d, t)}}, [${a[0]}]`) };
R['v128.load32_zero'] = { emit: (e, d, a) => e.i(`ldr ${S(d, 32)}, [${a[0]}]`) };
R['v128.load64_zero'] = { emit: (e, d, a) => e.i(`ldr ${S(d, 64)}, [${a[0]}]`) };
for (const [n, l] of [
  ['8', 'b'],
  ['16', 'h'],
  ['32', 's'],
  ['64', 'd'],
]) {
  // load_lane is tied to its vector operand (a64/ir.ts vload): d holds it
  R[`v128.load${n}_lane`] = { emit: (e, d, a, at) => e.i(`ld1 {${d}.${l}}[${at.lane}], [${a[0]}]`) };
  R[`v128.store${n}_lane`] = { emit: (e, _d, a, at) => e.i(`st1 {${a[1]}.${l}}[${at.lane}], [${a[0]}]`) };
}

/** the rule of a SIMD op, or an UnsupportedError */
export function simdRule(simd: string): SimdRule {
  const r = SIMD_A64[simd];
  if (!r) throw new UnsupportedError(`AArch64: SIMD instruction ${simd} is not supported`);
  return r;
}

/** the class and constraints of a SIMD op */
export function simdInfo(simd: string, _at: SimdAttrs): { cls: 'g' | 'v'; tied?: number; early?: boolean } {
  const r = simdRule(simd);
  return { cls: r.cls ?? 'v', tied: r.tied, early: r.early };
}
