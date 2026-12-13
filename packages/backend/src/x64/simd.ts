// x64/simd.ts — WebAssembly SIMD on x86-64 (CTK-009, phase S2): the lowering table, keyed by the Wasm name of an IR
// value (`simdName(v.kind, v.attrs)`, opcodes.ts). Each rule gives the machine op's result class, its register
// constraints for the allocator (the operand the result is tied to, `early`, `commutative`) and the instruction or
// sequence the emitter writes. The baseline is SSE4.1 (with SSSE3's pshufb, pabs*, pmaddubsw, pmulhrsw, palignr and
// SSE3's movddup): nothing here needs SSE4.2, AVX or later.
//
// Registers. v128 values are in the allocator's class `x` (xmm0-15), beside f32 and f64. A function that has v128 values
// keeps two scratch registers out of allocation, xmm15 (as every function does) and xmm14, so that a sequence may use
// both; r11 is the general scratch. Rules are written with `d` the result register and `a` the operand registers:
//   - tied to operand k: d holds operand k on entry (the allocator gives it a copy of its own), and d differs from
//     every other operand, so the sequence may write d at once;
//   - early: d differs from every operand;
//   - otherwise d may share a register with an operand that dies here: such a rule reads its operands before it
//     writes d, or writes d only from the operand it may share.
// Constants are 16-byte aligned (`e.k(bytes)`), as SSE requires of a memory operand.
//
// The traps of the instruction set, each handled where its rule is: pmin/pmax are minps/maxps with the operands
// swapped, min/max need extra code for NaN and -0; swizzle saturates its indices with paddusb 0x70 so that pshufb
// zeroes indices >= 16; i64x2.mul has no instruction (three pmuludq); unsigned compares come from pminu/pmaxu and
// pcmpeq; i64x2.gt_s has no instruction before SSE4.2 (a dword sequence); q15mulr_sat_s fixes pmulhrsw's one overflow;
// popcnt looks up nibbles with pshufb; shift counts are masked to the lane width, and i8x16 shifts and i64x2.shr_s
// are made from wider shifts.

/** the attributes of a SIMD machine op (x64/ir.ts `vop`) */
export interface SimdAttrs {
  simd: string;
  lane?: number;
  imm?: number;
  lanes?: readonly number[];
  bytes?: readonly number[];
}

/** what a rule emits through */
export interface SimdEmitter {
  /** one instruction (Intel syntax) */
  i(line: string): void;
  /** the memory operand of a 16-byte constant of the module (`XMMWORD PTR [rip + …]`) */
  k(bytes: readonly number[]): string;
  /** a general register's name at a width (64, 32, 16, 8) */
  r(reg: string, w: number): string;
}

export interface SimdRule {
  /** the result's class: x (v128, f32, f64) or g (i32, i64); default x */
  cls?: 'g' | 'x';
  /** the operand the result is tied to (two-address instructions) */
  tied?: number;
  /** the result is written before every operand is read */
  early?: boolean;
  /** the tied operand and the next may be swapped */
  commutative?: boolean;
  emit(e: SimdEmitter, d: string, a: readonly string[], at: SimdAttrs): void;
}

// ------------------------------------------------------------------ constants
const bytesOf = (n: number, w: number, x: bigint): number[] => {
  const out: number[] = [];
  for (let l = 0; l < 16 / w; l++) for (let i = 0; i < w; i++) out.push(Number((BigInt.asUintN(8 * w, x) >> BigInt(8 * i)) & 0xffn));
  return out.slice(0, n);
};
/** a 16-byte constant whose lanes of w bytes are all x */
export const splatBytes = (w: number, x: number | bigint): number[] => bytesOf(16, w, BigInt(x));
const f32Bits = (x: number): number => new Uint32Array(new Float32Array([x]).buffer)[0];
const f64Bits = (x: number): bigint => new BigUint64Array(new Float64Array([x]).buffer)[0];
const constants = () => ({
  ones8: splatBytes(1, 1),
  low4: splatBytes(1, 0x0f),
  sat70: splatBytes(1, 0x70),
  popcnt: [0, 1, 1, 2, 1, 2, 2, 3, 1, 2, 2, 3, 2, 3, 3, 4],
  ones16: splatBytes(2, 1),
  min16: splatBytes(2, 0x8000),
  ones32x2: splatBytes(4, 0x10000),
  sign32: splatBytes(4, 0x80000000),
  abs32: splatBytes(4, 0x7fffffff),
  sign64: splatBytes(8, 0x8000000000000000n),
  abs64: splatBytes(8, 0x7fffffffffffffffn),
  hi52: splatBytes(4, 0x43300000), // the high word of 2^52 as an f64
  two52: splatBytes(8, f64Bits(2 ** 52)),
  i32maxF64: splatBytes(8, f64Bits(2147483647)),
  u32maxF64: splatBytes(8, f64Bits(4294967295)),
});
let cached: ReturnType<typeof constants> | undefined;
const K = () => (cached ??= constants());

// ------------------------------------------------------------------ helpers
const SUF: Record<string, string> = { i8x16: 'b', i16x8: 'w', i32x4: 'd', i64x2: 'q' };
const PS: Record<string, string> = { f32x4: 'ps', f64x2: 'pd' };
const BITS: Record<string, number> = { i8x16: 8, i16x8: 16, i32x4: 32, i64x2: 64 };
const mov = (e: SimdEmitter, d: string, s: string) => d !== s && e.i(`movdqa ${d}, ${s}`);
/** d = ~d (xmm15) */
const not = (e: SimdEmitter, d: string) => {
  e.i('pcmpeqd xmm15, xmm15');
  e.i(`pxor ${d}, xmm15`);
};
/** d = d > s, signed 64-bit lanes, without SSE4.2's pcmpgtq: the high dwords decide, else the sign of s - d (xmm14, xmm15) */
function gt64(e: SimdEmitter, d: string, s: string) {
  e.i(`movdqa xmm15, ${s}`);
  e.i(`psubq xmm15, ${d}`);
  e.i(`movdqa xmm14, ${d}`);
  e.i(`pcmpeqd xmm14, ${s}`);
  e.i('pand xmm15, xmm14');
  e.i(`movdqa xmm14, ${d}`);
  e.i(`pcmpgtd xmm14, ${s}`);
  e.i('por xmm15, xmm14');
  e.i(`pshufd ${d}, xmm15, 0xf5`);
}

const two = (ins: string, commutative = false): SimdRule => ({ tied: 0, commutative, emit: (e, d, a) => e.i(`${ins} ${d}, ${a[1]}`) });
/** b op a: the result tied to the second operand */
const swapped = (ins: string): SimdRule => ({ tied: 1, emit: (e, d, a) => e.i(`${ins} ${d}, ${a[0]}`) });
const one = (ins: string): SimdRule => ({ emit: (e, d, a) => e.i(`${ins} ${d}, ${a[0]}`) });
const seq = (tied: number | undefined, f: SimdRule['emit'], extra: Partial<SimdRule> = {}): SimdRule => ({ tied, emit: f, ...extra });

/** the rules, by Wasm name */
export const SIMD_X64: Record<string, SimdRule> = {};
const R = SIMD_X64;

// ------------------------------------------------------------------ constants, splats, lanes
R['v128.const'] = {
  emit(e, d, _a, at) {
    const b = at.bytes!;
    if (b.every(x => x === 0)) return e.i(`pxor ${d}, ${d}`);
    if (b.every(x => x === 0xff)) return e.i(`pcmpeqd ${d}, ${d}`);
    e.i(`movdqa ${d}, ${e.k(b)}`);
  },
};
R['i8x16.splat'] = seq(undefined, (e, d, a) => {
  e.i(`movd ${d}, ${e.r(a[0], 32)}`);
  e.i('pxor xmm15, xmm15');
  e.i(`pshufb ${d}, xmm15`);
});
R['i16x8.splat'] = seq(undefined, (e, d, a) => {
  e.i(`movd ${d}, ${e.r(a[0], 32)}`);
  e.i(`pshuflw ${d}, ${d}, 0`);
  e.i(`pshufd ${d}, ${d}, 0`);
});
R['i32x4.splat'] = seq(undefined, (e, d, a) => {
  e.i(`movd ${d}, ${e.r(a[0], 32)}`);
  e.i(`pshufd ${d}, ${d}, 0`);
});
R['i64x2.splat'] = seq(undefined, (e, d, a) => {
  e.i(`movq ${d}, ${a[0]}`);
  e.i(`punpcklqdq ${d}, ${d}`);
});
R['f32x4.splat'] = seq(undefined, (e, d, a) => e.i(`pshufd ${d}, ${a[0]}, 0`));
R['f64x2.splat'] = seq(undefined, (e, d, a) => e.i(`movddup ${d}, ${a[0]}`));

const gx = (f: SimdRule['emit']): SimdRule => ({ cls: 'g', emit: f });
R['i8x16.extract_lane_s'] = gx((e, d, a, at) => {
  e.i(`pextrb ${e.r(d, 32)}, ${a[0]}, ${at.lane}`);
  e.i(`movsx ${e.r(d, 32)}, ${e.r(d, 8)}`);
});
R['i8x16.extract_lane_u'] = gx((e, d, a, at) => e.i(`pextrb ${e.r(d, 32)}, ${a[0]}, ${at.lane}`));
R['i16x8.extract_lane_s'] = gx((e, d, a, at) => {
  e.i(`pextrw ${e.r(d, 32)}, ${a[0]}, ${at.lane}`);
  e.i(`movsx ${e.r(d, 32)}, ${e.r(d, 16)}`);
});
R['i16x8.extract_lane_u'] = gx((e, d, a, at) => e.i(`pextrw ${e.r(d, 32)}, ${a[0]}, ${at.lane}`));
R['i32x4.extract_lane'] = gx((e, d, a, at) => e.i(at.lane ? `pextrd ${e.r(d, 32)}, ${a[0]}, ${at.lane}` : `movd ${e.r(d, 32)}, ${a[0]}`));
R['i64x2.extract_lane'] = gx((e, d, a, at) => e.i(at.lane ? `pextrq ${d}, ${a[0]}, 1` : `movq ${d}, ${a[0]}`));
// a scalar f32 or f64 in an xmm register is its low lane; what is above it does not matter (selection makes lane 0 a copy)
R['f32x4.extract_lane'] = seq(undefined, (e, d, a, at) => (at.lane ? e.i(`pshufd ${d}, ${a[0]}, ${at.lane}`) : mov(e, d, a[0])));
R['f64x2.extract_lane'] = seq(undefined, (e, d, a, at) => (at.lane ? e.i(`pshufd ${d}, ${a[0]}, 0xee`) : mov(e, d, a[0])));
R['i8x16.replace_lane'] = seq(0, (e, d, a, at) => e.i(`pinsrb ${d}, ${e.r(a[1], 32)}, ${at.lane}`));
R['i16x8.replace_lane'] = seq(0, (e, d, a, at) => e.i(`pinsrw ${d}, ${e.r(a[1], 32)}, ${at.lane}`));
R['i32x4.replace_lane'] = seq(0, (e, d, a, at) => e.i(`pinsrd ${d}, ${e.r(a[1], 32)}, ${at.lane}`));
R['i64x2.replace_lane'] = seq(0, (e, d, a, at) => e.i(`pinsrq ${d}, ${a[1]}, ${at.lane}`));
R['f32x4.replace_lane'] = seq(0, (e, d, a, at) => e.i(`insertps ${d}, ${a[1]}, ${at.lane! << 4}`));
R['f64x2.replace_lane'] = seq(0, (e, d, a, at) => e.i(at.lane ? `movlhps ${d}, ${a[1]}` : `movsd ${d}, ${a[1]}`));

// ------------------------------------------------------------------ shuffles
/** how a shuffle is made: its lanes after selection (only indices < 16 when both operands are one value) */
export interface ShufflePlan {
  how: 'none' | 'pshufd' | 'pshufb' | 'unpack' | 'palignr' | 'shufps' | 'pblendw' | 'two';
  ins?: string;
  imm?: number;
  tied: number;
}
/** the lanes as `w`-byte groups that each move whole: the group indices, or null */
function groups(lanes: readonly number[], w: number): number[] | null {
  const g: number[] = [];
  for (let i = 0; i < 16; i += w) {
    const s = lanes[i];
    if (s % w) return null;
    for (let k = 1; k < w; k++) if (lanes[i + k] !== s + k) return null;
    g.push(s / w);
  }
  return g;
}
export function shufflePlan(lanes: readonly number[]): ShufflePlan {
  if (lanes.every((l, i) => l === i)) return { how: 'none', tied: 0 };
  const d4 = groups(lanes, 4);
  if (lanes.every(l => l < 16)) {
    if (d4) return { how: 'pshufd', imm: d4.reduce((m, x, i) => m | (x << (2 * i)), 0), tied: 0 };
    return { how: 'pshufb', tied: 0 };
  }
  // the interleavings: lanes of w bytes from the low (or high) halves of a and b, alternately
  for (const [w, s] of [[1, 'bw'], [2, 'wd'], [4, 'dq'], [8, 'qdq']] as const)
    for (const [half, hl] of [[0, 'l'], [8, 'h']] as const) {
      const want = Array.from({ length: 16 }, (_, i) => {
        const k = Math.floor(i / w),
          o = i % w;
        return (k % 2 ? 16 : 0) + half + Math.floor(k / 2) * w + o;
      });
      if (lanes.every((l, i) => l === want[i])) return { how: 'unpack', ins: `punpck${hl}${s}`, tied: 0 };
    }
  // bytes k … k+15 of a followed by b
  const k = lanes[0];
  if (k > 0 && k < 16 && lanes.every((l, i) => l === k + i)) return { how: 'palignr', imm: k, tied: 1 };
  if (d4 && d4[0] < 4 && d4[1] < 4 && d4[2] >= 4 && d4[3] >= 4)
    return { how: 'shufps', imm: d4[0] | (d4[1] << 2) | ((d4[2] - 4) << 4) | ((d4[3] - 4) << 6), tied: 0 };
  const w2 = groups(lanes, 2);
  if (w2 && w2.every((x, i) => x % 8 === i)) return { how: 'pblendw', imm: w2.reduce((m, x, i) => m | ((x >= 8 ? 1 : 0) << i), 0), tied: 0 };
  return { how: 'two', tied: 0 };
}
// tied to the operand the plan names (simdInfo)
R['i8x16.shuffle'] = {
  emit(e, d, a, at) {
    const lanes = at.lanes!;
    const p = shufflePlan(lanes);
    switch (p.how) {
      case 'none':
        return;
      case 'pshufd':
        return e.i(`pshufd ${d}, ${d}, ${p.imm}`);
      case 'pshufb':
        return e.i(`pshufb ${d}, ${e.k(lanes)}`);
      case 'unpack':
        return e.i(`${p.ins} ${d}, ${a[1]}`);
      case 'palignr':
        return e.i(`palignr ${d}, ${a[0]}, ${p.imm}`);
      case 'shufps':
        return e.i(`shufps ${d}, ${a[1]}, ${p.imm}`);
      case 'pblendw':
        return e.i(`pblendw ${d}, ${a[1]}, ${p.imm}`);
      case 'two':
        e.i(`pshufb ${d}, ${e.k(lanes.map(l => (l < 16 ? l : 0x80)))}`);
        e.i(`movdqa xmm15, ${a[1]}`);
        e.i(`pshufb xmm15, ${e.k(lanes.map(l => (l >= 16 ? l - 16 : 0x80)))}`);
        return e.i(`por ${d}, xmm15`);
    }
  },
};
R['i8x16.swizzle'] = seq(0, (e, d, a) => {
  e.i(`movdqa xmm15, ${a[1]}`);
  e.i(`paddusb xmm15, ${e.k(K().sat70)}`);
  e.i(`pshufb ${d}, xmm15`);
});
// bits of a where c is 1, of b where c is 0: ((a ^ b) & c) ^ b
R['v128.bitselect'] = seq(0, (e, d, a) => {
  e.i(`pxor ${d}, ${a[1]}`);
  e.i(`pand ${d}, ${a[2]}`);
  e.i(`pxor ${d}, ${a[1]}`);
});

// ------------------------------------------------------------------ bitwise
R['v128.and'] = two('pand', true);
R['v128.or'] = two('por', true);
R['v128.xor'] = two('pxor', true);
R['v128.andnot'] = swapped('pandn'); // a & ~b: pandn b, a
R['v128.not'] = seq(0, (e, d) => not(e, d));
R['v128.any_true'] = gx((e, d, a) => {
  e.i(`xor ${e.r(d, 32)}, ${e.r(d, 32)}`);
  e.i(`ptest ${a[0]}, ${a[0]}`);
  e.i(`setne ${e.r(d, 8)}`);
});

// ------------------------------------------------------------------ integer lanes
for (const sh of ['i8x16', 'i16x8', 'i32x4', 'i64x2']) {
  const s = SUF[sh];
  R[`${sh}.add`] = two(`padd${s}`, true);
  R[`${sh}.sub`] = two(`psub${s}`);
  R[`${sh}.neg`] = seq(
    undefined,
    (e, d, a) => {
      e.i(`pxor ${d}, ${d}`);
      e.i(`psub${s} ${d}, ${a[0]}`);
    },
    { early: true },
  );
  R[`${sh}.eq`] = two(`pcmpeq${s}`, true);
  R[`${sh}.ne`] = seq(
    0,
    (e, d, a) => {
      e.i(`pcmpeq${s} ${d}, ${a[1]}`);
      not(e, d);
    },
    { commutative: true },
  );
  R[`${sh}.all_true`] = gx((e, d, a) => {
    e.i('pxor xmm15, xmm15');
    e.i(`pcmpeq${s} xmm15, ${a[0]}`);
    e.i(`xor ${e.r(d, 32)}, ${e.r(d, 32)}`);
    e.i('ptest xmm15, xmm15');
    e.i(`sete ${e.r(d, 8)}`);
  });
  if (sh !== 'i64x2') {
    R[`${sh}.abs`] = one(`pabs${s}`);
    R[`${sh}.gt_s`] = two(`pcmpgt${s}`);
    R[`${sh}.lt_s`] = swapped(`pcmpgt${s}`);
    for (const u of ['s', 'u']) {
      R[`${sh}.min_${u}`] = two(`pmin${u}${s}`, true);
      R[`${sh}.max_${u}`] = two(`pmax${u}${s}`, true);
      // a >= b iff min(a, b) == b; a <= b iff max(a, b) == b; the strict ones are their negations
      R[`${sh}.ge_${u}`] = seq(0, (e, d, a) => {
        e.i(`pmin${u}${s} ${d}, ${a[1]}`);
        e.i(`pcmpeq${s} ${d}, ${a[1]}`);
      });
      R[`${sh}.le_${u}`] = seq(0, (e, d, a) => {
        e.i(`pmax${u}${s} ${d}, ${a[1]}`);
        e.i(`pcmpeq${s} ${d}, ${a[1]}`);
      });
    }
    R[`${sh}.gt_u`] = seq(0, (e, d, a) => {
      e.i(`pmaxu${s} ${d}, ${a[1]}`);
      e.i(`pcmpeq${s} ${d}, ${a[1]}`);
      not(e, d);
    });
    R[`${sh}.lt_u`] = seq(0, (e, d, a) => {
      e.i(`pminu${s} ${d}, ${a[1]}`);
      e.i(`pcmpeq${s} ${d}, ${a[1]}`);
      not(e, d);
    });
  }
}
for (const sh of ['i8x16', 'i16x8']) {
  const s = SUF[sh];
  R[`${sh}.add_sat_s`] = two(`padds${s}`, true);
  R[`${sh}.add_sat_u`] = two(`paddus${s}`, true);
  R[`${sh}.sub_sat_s`] = two(`psubs${s}`);
  R[`${sh}.sub_sat_u`] = two(`psubus${s}`);
  R[`${sh}.avgr_u`] = two(`pavg${s}`, true);
}
R['i16x8.mul'] = two('pmullw', true);
R['i32x4.mul'] = two('pmulld', true);
// a·b = lo·lo + ((hi(a)·lo(b) + lo(a)·hi(b)) << 32), each product a pmuludq of the low dwords
R['i64x2.mul'] = seq(
  0,
  (e, d, a) => {
    const b = a[1];
    e.i(`movdqa xmm15, ${d}`);
    e.i('psrlq xmm15, 32');
    e.i(`pmuludq xmm15, ${b}`);
    e.i(`movdqa xmm14, ${b}`);
    e.i('psrlq xmm14, 32');
    e.i(`pmuludq xmm14, ${d}`);
    e.i('paddq xmm15, xmm14');
    e.i('psllq xmm15, 32');
    e.i(`pmuludq ${d}, ${b}`);
    e.i(`paddq ${d}, xmm15`);
  },
  { commutative: true },
);
R['i64x2.abs'] = seq(0, (e, d) => {
  // (x ^ s) - s with s the sign of each lane
  e.i(`movdqa xmm15, ${d}`);
  e.i('psrad xmm15, 31');
  e.i('pshufd xmm15, xmm15, 0xf5');
  e.i(`pxor ${d}, xmm15`);
  e.i(`psubq ${d}, xmm15`);
});
R['i64x2.gt_s'] = seq(0, (e, d, a) => gt64(e, d, a[1]));
R['i64x2.lt_s'] = seq(1, (e, d, a) => gt64(e, d, a[0]));
R['i64x2.le_s'] = seq(0, (e, d, a) => {
  gt64(e, d, a[1]);
  not(e, d);
});
R['i64x2.ge_s'] = seq(1, (e, d, a) => {
  gt64(e, d, a[0]);
  not(e, d);
});
R['i8x16.narrow_i16x8_s'] = two('packsswb');
R['i8x16.narrow_i16x8_u'] = two('packuswb');
R['i16x8.narrow_i32x4_s'] = two('packssdw');
R['i16x8.narrow_i32x4_u'] = two('packusdw');
R['i32x4.dot_i16x8_s'] = two('pmaddwd', true);
// pmulhrsw is (a·b + 2^14) >> 15, except that -32768·-32768 gives -32768 where Wasm saturates to 32767
R['i16x8.q15mulr_sat_s'] = seq(
  0,
  (e, d, a) => {
    e.i(`pmulhrsw ${d}, ${a[1]}`);
    e.i(`movdqa xmm15, ${e.k(K().min16)}`);
    e.i(`pcmpeqw xmm15, ${d}`);
    e.i(`pxor ${d}, xmm15`);
  },
  { commutative: true },
);
R['i8x16.popcnt'] = seq(0, (e, d) => {
  e.i(`movdqa xmm15, ${d}`);
  e.i('psrlw xmm15, 4');
  e.i(`pand xmm15, ${e.k(K().low4)}`);
  e.i(`pand ${d}, ${e.k(K().low4)}`);
  e.i(`movdqa xmm14, ${e.k(K().popcnt)}`);
  e.i(`pshufb xmm14, ${d}`);
  e.i(`movdqa ${d}, ${e.k(K().popcnt)}`);
  e.i(`pshufb ${d}, xmm15`);
  e.i(`paddb ${d}, xmm14`);
});
R['i8x16.bitmask'] = gx((e, d, a) => e.i(`pmovmskb ${e.r(d, 32)}, ${a[0]}`));
R['i16x8.bitmask'] = gx((e, d, a) => {
  e.i(`movdqa xmm15, ${a[0]}`);
  e.i('packsswb xmm15, xmm15');
  e.i(`pmovmskb ${e.r(d, 32)}, xmm15`);
  e.i(`movzx ${e.r(d, 32)}, ${e.r(d, 8)}`);
});
R['i32x4.bitmask'] = gx((e, d, a) => e.i(`movmskps ${e.r(d, 32)}, ${a[0]}`));
R['i64x2.bitmask'] = gx((e, d, a) => e.i(`movmskpd ${e.r(d, 32)}, ${a[0]}`));

// extend: the low half with pmovsx/pmovzx, the high half moved down first
for (const [to, from, x] of [
  ['i16x8', 'i8x16', 'bw'],
  ['i32x4', 'i16x8', 'wd'],
  ['i64x2', 'i32x4', 'dq'],
] as const)
  for (const u of ['s', 'u'] as const) {
    const ins = `pmov${u === 's' ? 's' : 'z'}x${x}`;
    R[`${to}.extend_low_${from}_${u}`] = one(ins);
    R[`${to}.extend_high_${from}_${u}`] = seq(undefined, (e, d, a) => {
      e.i(`pshufd ${d}, ${a[0]}, 0xee`);
      e.i(`${ins} ${d}, ${d}`);
    });
  }
R['i16x8.extadd_pairwise_i8x16_s'] = seq(
  undefined,
  (e, d, a) => {
    e.i(`movdqa ${d}, ${e.k(K().ones8)}`);
    e.i(`pmaddubsw ${d}, ${a[0]}`); // unsigned 1 times signed bytes
  },
  { early: true },
);
R['i16x8.extadd_pairwise_i8x16_u'] = seq(0, (e, d) => e.i(`pmaddubsw ${d}, ${e.k(K().ones8)}`));
R['i32x4.extadd_pairwise_i16x8_s'] = seq(0, (e, d) => e.i(`pmaddwd ${d}, ${e.k(K().ones16)}`));
R['i32x4.extadd_pairwise_i16x8_u'] = seq(0, (e, d) => {
  // (u1 - 32768) + (u2 - 32768) + 65536
  e.i(`pxor ${d}, ${e.k(K().min16)}`);
  e.i(`pmaddwd ${d}, ${e.k(K().ones16)}`);
  e.i(`paddd ${d}, ${e.k(K().ones32x2)}`);
});
// extmul: both operands extended, then multiplied; i32x4's from the low and high halves of the 16-bit products
for (const u of ['s', 'u'] as const) {
  const x = u === 's' ? 'sx' : 'zx';
  R[`i16x8.extmul_low_i8x16_${u}`] = seq(undefined, (e, d, a) => {
    e.i(`pmov${x}bw xmm15, ${a[1]}`);
    e.i(`pmov${x}bw ${d}, ${a[0]}`);
    e.i(`pmullw ${d}, xmm15`);
  });
  R[`i16x8.extmul_high_i8x16_${u}`] = seq(undefined, (e, d, a) => {
    e.i(`pshufd xmm15, ${a[1]}, 0xee`);
    e.i(`pmov${x}bw xmm15, xmm15`);
    e.i(`pshufd ${d}, ${a[0]}, 0xee`);
    e.i(`pmov${x}bw ${d}, ${d}`);
    e.i(`pmullw ${d}, xmm15`);
  });
  for (const [half, unpack] of [
    ['low', 'punpcklwd'],
    ['high', 'punpckhwd'],
  ])
    R[`i32x4.extmul_${half}_i16x8_${u}`] = seq(0, (e, d, a) => {
      e.i(`movdqa xmm15, ${d}`);
      e.i(`pmulh${u === 's' ? '' : 'u'}w xmm15, ${a[1]}`);
      e.i(`pmullw ${d}, ${a[1]}`);
      e.i(`${unpack} ${d}, xmm15`);
    });
  for (const [half, imm] of [
    ['low', '0x50'],
    ['high', '0xfa'],
  ])
    R[`i64x2.extmul_${half}_i32x4_${u}`] = seq(undefined, (e, d, a) => {
      e.i(`pshufd xmm15, ${a[1]}, ${imm}`);
      e.i(`pshufd ${d}, ${a[0]}, ${imm}`);
      e.i(`${u === 's' ? 'pmuldq' : 'pmuludq'} ${d}, xmm15`);
    });
}

// ------------------------------------------------------------------ shifts (the count modulo the lane width)
for (const sh of ['i8x16', 'i16x8', 'i32x4', 'i64x2']) {
  const s = SUF[sh],
    bits = BITS[sh];
  for (const op of ['shl', 'shr_s', 'shr_u']) {
    R[`${sh}.${op}`] = seq(0, (e, d, a, at) => {
      const ins = { shl: `psll${s}`, shr_u: `psrl${s}`, shr_s: `psra${s}` }[op]!;
      if (at.imm !== undefined) return shiftImm(e, d, sh, op, at.imm & (bits - 1));
      e.i(`mov r11d, ${e.r(a[1], 32)}`);
      e.i(`and r11d, ${bits - 1}`);
      if (sh === 'i8x16') return shift8(e, d, op);
      e.i('movd xmm15, r11d');
      if (sh === 'i64x2' && op === 'shr_s') {
        // ((x >>u n) ^ m) - m with m = 2^63 >>u n
        e.i(`movdqa xmm14, ${e.k(K().sign64)}`);
        e.i('psrlq xmm14, xmm15');
        e.i(`psrlq ${d}, xmm15`);
        e.i(`pxor ${d}, xmm14`);
        return e.i(`psubq ${d}, xmm14`);
      }
      e.i(`${ins} ${d}, xmm15`);
    });
  }
}
function shiftImm(e: SimdEmitter, d: string, sh: string, op: string, n: number) {
  if (n === 0) return;
  const s = SUF[sh];
  if (sh === 'i8x16') {
    if (op === 'shl') {
      e.i(`psllw ${d}, ${n}`);
      return e.i(`pand ${d}, ${e.k(splatBytes(1, (0xff << n) & 0xff))}`);
    }
    if (op === 'shr_u') {
      e.i(`psrlw ${d}, ${n}`);
      return e.i(`pand ${d}, ${e.k(splatBytes(1, 0xff >> n))}`);
    }
    // each byte doubled into a word, shifted arithmetically by n + 8, packed back
    e.i(`movdqa xmm15, ${d}`);
    e.i('punpckhbw xmm15, xmm15');
    e.i(`punpcklbw ${d}, ${d}`);
    e.i(`psraw xmm15, ${n + 8}`);
    e.i(`psraw ${d}, ${n + 8}`);
    return e.i(`packsswb ${d}, xmm15`);
  }
  if (sh === 'i64x2' && op === 'shr_s') {
    const m = splatBytes(8, 0x8000000000000000n >> BigInt(n));
    e.i(`psrlq ${d}, ${n}`);
    e.i(`pxor ${d}, ${e.k(m)}`);
    return e.i(`psubq ${d}, ${e.k(m)}`);
  }
  e.i(`${{ shl: 'psll', shr_u: 'psrl', shr_s: 'psra' }[op]}${s} ${d}, ${n}`);
}
/** an i8x16 shift by r11d (0..7), from 16-bit shifts and a byte mask */
function shift8(e: SimdEmitter, d: string, op: string) {
  if (op === 'shr_s') {
    e.i('add r11d, 8');
    e.i('movd xmm15, r11d');
    e.i(`movdqa xmm14, ${d}`);
    e.i('punpckhbw xmm14, xmm14');
    e.i(`punpcklbw ${d}, ${d}`);
    e.i('psraw xmm14, xmm15');
    e.i(`psraw ${d}, xmm15`);
    return e.i(`packsswb ${d}, xmm14`);
  }
  // the byte mask 0xff >> n: words of 0xffff >> (n + 8), packed to bytes
  e.i('add r11d, 8');
  e.i('movd xmm15, r11d');
  e.i('pcmpeqd xmm14, xmm14');
  e.i('psrlw xmm14, xmm15');
  e.i('packuswb xmm14, xmm14');
  e.i('sub r11d, 8');
  e.i('movd xmm15, r11d');
  if (op === 'shl') {
    // clear the bits that would cross into the next byte, then shift
    e.i(`pand ${d}, xmm14`);
    return e.i(`psllw ${d}, xmm15`);
  }
  e.i(`psrlw ${d}, xmm15`);
  e.i(`pand ${d}, xmm14`);
}

// ------------------------------------------------------------------ floats
for (const sh of ['f32x4', 'f64x2']) {
  const p = PS[sh],
    f64 = sh === 'f64x2';
  for (const op of ['add', 'mul']) R[`${sh}.${op}`] = two(`${op}${p}`, true);
  for (const op of ['sub', 'div']) R[`${sh}.${op}`] = two(`${op}${p}`);
  R[`${sh}.sqrt`] = one(`sqrt${p}`);
  R[`${sh}.abs`] = seq(0, (e, d) => e.i(`and${p} ${d}, ${e.k(f64 ? K().abs64 : K().abs32)}`));
  R[`${sh}.neg`] = seq(0, (e, d) => e.i(`xor${p} ${d}, ${e.k(f64 ? K().sign64 : K().sign32)}`));
  for (const [op, mode] of [
    ['nearest', 0],
    ['floor', 1],
    ['ceil', 2],
    ['trunc', 3],
  ] as const)
    R[`${sh}.${op}`] = seq(undefined, (e, d, a) => e.i(`round${p} ${d}, ${a[0]}, ${mode | 8}`));
  // pmin(a, b) = b < a ? b : a and pmax(a, b) = a < b ? b : a: minps/maxps return their second operand unless the first wins
  R[`${sh}.pmin`] = swapped(`min${p}`);
  R[`${sh}.pmax`] = swapped(`max${p}`);
  // min and max: NaN if either lane is, -0 below +0. Both orders of minps, merged; NaN lanes made canonical.
  const shr = f64 ? 'psrlq' : 'psrld',
    nb = f64 ? 13 : 10;
  R[`${sh}.min`] = seq(
    0,
    (e, d, a) => {
      const b = a[1];
      e.i(`movap${p[1]} xmm15, ${b}`);
      e.i(`min${p} xmm15, ${d}`);
      e.i(`min${p} ${d}, ${b}`);
      e.i(`or${p} xmm15, ${d}`); // -0 if either is; a NaN stays one
      e.i(`cmpunord${p} ${d}, xmm15`);
      e.i(`or${p} xmm15, ${d}`);
      e.i(`${shr} ${d}, ${nb}`);
      e.i(`andn${p} ${d}, xmm15`);
    },
    { commutative: true },
  );
  R[`${sh}.max`] = seq(
    0,
    (e, d, a) => {
      const b = a[1];
      e.i(`movap${p[1]} xmm15, ${b}`);
      e.i(`max${p} xmm15, ${d}`);
      e.i(`max${p} ${d}, ${b}`);
      e.i(`xor${p} ${d}, xmm15`); // where the orders disagree: a NaN, or +0 against -0
      e.i(`or${p} xmm15, ${d}`);
      e.i(`sub${p} xmm15, ${d}`); // +0 from the zeros, a NaN from a NaN
      e.i(`cmpunord${p} ${d}, xmm15`);
      e.i(`${shr} ${d}, ${nb}`);
      e.i(`andn${p} ${d}, xmm15`);
    },
    { commutative: true },
  );
  R[`${sh}.eq`] = two(`cmpeq${p}`, true);
  R[`${sh}.ne`] = two(`cmpneq${p}`, true);
  R[`${sh}.lt`] = two(`cmplt${p}`);
  R[`${sh}.le`] = two(`cmple${p}`);
  R[`${sh}.gt`] = swapped(`cmplt${p}`);
  R[`${sh}.ge`] = swapped(`cmple${p}`);
}
R['f32x4.convert_i32x4_s'] = one('cvtdq2ps');
R['f32x4.convert_i32x4_u'] = seq(0, (e, d) => {
  // the low 16 bits convert exactly; the high part, halved, converts exactly; doubled and added: one rounding
  e.i('pxor xmm15, xmm15');
  e.i(`pblendw xmm15, ${d}, 0x55`);
  e.i(`psubd ${d}, xmm15`);
  e.i('cvtdq2ps xmm15, xmm15');
  e.i(`psrld ${d}, 1`);
  e.i(`cvtdq2ps ${d}, ${d}`);
  e.i(`addps ${d}, ${d}`);
  e.i(`addps ${d}, xmm15`);
});
R['f64x2.convert_low_i32x4_s'] = one('cvtdq2pd');
R['f64x2.convert_low_i32x4_u'] = seq(0, (e, d) => {
  // 2^52 + u as the bits 0x43300000:u, minus 2^52
  e.i(`unpcklps ${d}, ${e.k(K().hi52)}`);
  e.i(`subpd ${d}, ${e.k(K().two52)}`);
});
R['f32x4.demote_f64x2_zero'] = one('cvtpd2ps');
R['f64x2.promote_low_f32x4'] = one('cvtps2pd');
R['i32x4.trunc_sat_f32x4_s'] = seq(0, (e, d) => {
  e.i(`movaps xmm15, ${d}`);
  e.i('cmpeqps xmm15, xmm15');
  e.i(`pand ${d}, xmm15`); // NaN lanes to 0
  e.i(`pxor xmm15, ${d}`); // the top bit set where the lane is >= +0
  e.i(`cvttps2dq ${d}, ${d}`); // out of range: 0x80000000
  e.i(`pand xmm15, ${d}`);
  e.i('psrad xmm15, 31'); // all ones where a lane >= 0 became 0x80000000
  e.i(`pxor ${d}, xmm15`);
});
R['i32x4.trunc_sat_f32x4_u'] = seq(0, (e, d) => {
  e.i('xorps xmm15, xmm15');
  e.i(`maxps ${d}, xmm15`); // NaN and negative lanes to 0
  e.i('pcmpeqd xmm15, xmm15');
  e.i('psrld xmm15, 1');
  e.i('cvtdq2ps xmm15, xmm15'); // 2^31
  e.i(`movaps xmm14, ${d}`);
  e.i('subps xmm14, xmm15'); // x - 2^31
  e.i('cmpleps xmm15, xmm14'); // x >= 2^32
  e.i('cvttps2dq xmm14, xmm14');
  e.i('pxor xmm14, xmm15'); // those to 0x7fffffff
  e.i('pxor xmm15, xmm15');
  e.i('pmaxsd xmm14, xmm15'); // x < 2^31: 0
  e.i(`cvttps2dq ${d}, ${d}`); // x >= 2^31: 0x80000000
  e.i(`paddd ${d}, xmm14`);
});
R['i32x4.trunc_sat_f64x2_s_zero'] = seq(0, (e, d) => {
  e.i(`movapd xmm15, ${d}`);
  e.i('cmpeqpd xmm15, xmm15');
  e.i(`andpd xmm15, ${e.k(K().i32maxF64)}`); // 2147483647, or 0 for NaN
  e.i(`minpd ${d}, xmm15`);
  e.i(`cvttpd2dq ${d}, ${d}`); // too small: 0x80000000; the upper lanes 0
});
R['i32x4.trunc_sat_f64x2_u_zero'] = seq(0, (e, d) => {
  e.i('xorpd xmm15, xmm15');
  e.i(`maxpd ${d}, xmm15`);
  e.i(`minpd ${d}, ${e.k(K().u32maxF64)}`);
  e.i(`roundpd ${d}, ${d}, 11`);
  e.i(`addpd ${d}, ${e.k(K().two52)}`); // the integer in the low dword
  e.i(`shufps ${d}, xmm15, 0x88`);
});

// ------------------------------------------------------------------ memory: [m] is the address operand
/** the code of a v128 load or store; `m` the memory operand without its size */
export function simdMemory(e: SimdEmitter, name: string, d: string, v: string | null, m: string, lane: number | undefined): void {
  switch (name) {
    case 'v128.load':
      return e.i(`movdqu ${d}, XMMWORD PTR ${m}`);
    case 'v128.store':
      return e.i(`movdqu XMMWORD PTR ${m}, ${v}`);
    case 'v128.load8x8_s':
    case 'v128.load8x8_u':
    case 'v128.load16x4_s':
    case 'v128.load16x4_u':
    case 'v128.load32x2_s':
    case 'v128.load32x2_u': {
      const [, n, u] = name.match(/load(\d+)x\d+_([su])/)!;
      const x = { 8: 'bw', 16: 'wd', 32: 'dq' }[n];
      return e.i(`pmov${u === 's' ? 's' : 'z'}x${x} ${d}, QWORD PTR ${m}`);
    }
    case 'v128.load8_splat':
      e.i(`movzx r11d, BYTE PTR ${m}`);
      e.i(`movd ${d}, r11d`);
      e.i('pxor xmm15, xmm15');
      return e.i(`pshufb ${d}, xmm15`);
    case 'v128.load16_splat':
      e.i(`movzx r11d, WORD PTR ${m}`);
      e.i(`movd ${d}, r11d`);
      e.i(`pshuflw ${d}, ${d}, 0`);
      return e.i(`pshufd ${d}, ${d}, 0`);
    case 'v128.load32_splat':
      e.i(`movd ${d}, DWORD PTR ${m}`);
      return e.i(`pshufd ${d}, ${d}, 0`);
    case 'v128.load64_splat':
      return e.i(`movddup ${d}, QWORD PTR ${m}`);
    case 'v128.load32_zero':
      return e.i(`movd ${d}, DWORD PTR ${m}`);
    case 'v128.load64_zero':
      return e.i(`movq ${d}, QWORD PTR ${m}`);
    case 'v128.load8_lane':
      return e.i(`pinsrb ${d}, BYTE PTR ${m}, ${lane}`);
    case 'v128.load16_lane':
      return e.i(`pinsrw ${d}, WORD PTR ${m}, ${lane}`);
    case 'v128.load32_lane':
      return e.i(`pinsrd ${d}, DWORD PTR ${m}, ${lane}`);
    case 'v128.load64_lane':
      return e.i(`pinsrq ${d}, QWORD PTR ${m}, ${lane}`);
    case 'v128.store8_lane':
      return e.i(`pextrb BYTE PTR ${m}, ${v}, ${lane}`);
    case 'v128.store16_lane':
      return e.i(`pextrw WORD PTR ${m}, ${v}, ${lane}`);
    case 'v128.store32_lane':
      return e.i(lane ? `pextrd DWORD PTR ${m}, ${v}, ${lane}` : `movd DWORD PTR ${m}, ${v}`);
    case 'v128.store64_lane':
      return e.i(lane ? `pextrq QWORD PTR ${m}, ${v}, 1` : `movq QWORD PTR ${m}, ${v}`);
  }
  throw new Error(`x64 SIMD: no memory access ${name}`);
}

/** the allocator's view of a SIMD op: its result class and constraints */
export function simdInfo(name: string, at: SimdAttrs): { cls: 'g' | 'x'; tied?: number; early?: boolean; commutative?: boolean } {
  const r = SIMD_X64[name];
  if (!r) throw new Error(`x64 SIMD: no rule for ${name}`);
  if (name === 'i8x16.shuffle') return { cls: 'x', tied: shufflePlan(at.lanes!).tied };
  return { cls: r.cls ?? 'x', tied: r.tied, early: r.early, commutative: r.commutative };
}
