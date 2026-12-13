// numeric.ts — the meaning of Wasm's numeric instructions, on the values mid's eval lambdas carry:
//
//   i32  a JavaScript number, signed 32-bit (every result goes through `| 0`)
//   i64  a BigInt, signed 64-bit (every result goes through BigInt.asIntN(64, …))
//   f32  its IEEE bit pattern, an unsigned 32-bit number
//   f64  its IEEE bit pattern, an unsigned 64-bit BigInt
//
// Floats are carried as bits because a JavaScript number does not keep a NaN's payload: the spec tests check the exact
// bits that `neg`, `abs`, `copysign`, `reinterpret`, loads, stores and constants produce. Those are bit operations
// here. Arithmetic converts the bits to a number, computes (rounding to f32 with Math.fround), and converts back; a NaN
// result is the canonical NaN, which is a correct result for every arithmetic op whatever its inputs (spec 4.3.3: a
// canonical NaN is also an arithmetic NaN).

/** A Wasm trap: a thrown error whose message is the spec's ("integer divide by zero", …) */
export class Trap extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'Trap';
  }
}
export const trap = (message: string): never => {
  throw new Trap(message);
};

// ------------------------------------------------------------------ float bits
// Use one view for both widths. Integer-only compilers can build Mid without creating
// floating point arrays or evaluating any 64-bit integer expression at module startup.
const scratch = new DataView(new ArrayBuffer(8));
export const F32_NAN = 0x7fc00000;
const canonicalNaN64 = () => 0x7ff8000000000000n;
export const F64_NAN = /* @__PURE__ */ canonicalNaN64();
const sign64 = () => 0x8000000000000000n;
const magnitude64 = () => 0x7fffffffffffffffn;

/** the f32 whose bits these are, as a number */
export const f32 = (bits: number): number => {
  scratch.setUint32(0, bits);
  return scratch.getFloat32(0);
};
/** the bits of an f32 value (a number already rounded to f32); a NaN becomes the canonical NaN */
export const f32bits = (x: number): number => {
  if (x !== x) return F32_NAN;
  scratch.setFloat32(0, x);
  return scratch.getUint32(0);
};
export const f64 = (bits: bigint): number => {
  scratch.setBigUint64(0, bits);
  return scratch.getFloat64(0);
};
export const f64bits = (x: number): bigint => {
  if (x !== x) return canonicalNaN64();
  scratch.setFloat64(0, x);
  return scratch.getBigUint64(0);
};
export const isNaN32 = (bits: number): boolean => (bits & 0x7f800000) === 0x7f800000 && (bits & 0x7fffff) !== 0;
export const isNaN64 = (bits: bigint): boolean =>
  (bits & 0x7ff0000000000000n) === 0x7ff0000000000000n && (bits & 0xfffffffffffffn) !== 0n;

const i64 = (x: bigint): bigint => BigInt.asIntN(64, x);
const u64 = (x: bigint): bigint => BigInt.asUintN(64, x);
const bool = (c: boolean): number => (c ? 1 : 0);

// ------------------------------------------------------------------ integer helpers
const popcnt32 = (x: number): number => {
  x = x - ((x >>> 1) & 0x55555555);
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
  return (Math.imul((x + (x >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24) | 0;
};
const ctz32 = (x: number): number => (x === 0 ? 32 : 31 - Math.clz32(x & -x));
const lo32 = (x: bigint): number => Number(x & 0xffffffffn) | 0;
const hi32 = (x: bigint): number => Number((x >> 32n) & 0xffffffffn) | 0;

function divS32(a: number, b: number): number {
  if (b === 0) trap('integer divide by zero');
  if (a === -0x80000000 && b === -1) trap('integer overflow');
  return (a / b) | 0;
}
function divU32(a: number, b: number): number {
  if (b === 0) trap('integer divide by zero');
  return ((a >>> 0) / (b >>> 0)) | 0;
}
function remS32(a: number, b: number): number {
  if (b === 0) trap('integer divide by zero');
  return a % b | 0;
}
function remU32(a: number, b: number): number {
  if (b === 0) trap('integer divide by zero');
  return (a >>> 0) % (b >>> 0) | 0;
}
const minI64 = () => -0x8000000000000000n;
function divS64(a: bigint, b: bigint): bigint {
  if (b === 0n) trap('integer divide by zero');
  if (a === minI64() && b === -1n) trap('integer overflow');
  return a / b;
}
function divU64(a: bigint, b: bigint): bigint {
  if (b === 0n) trap('integer divide by zero');
  return i64(u64(a) / u64(b));
}
function remS64(a: bigint, b: bigint): bigint {
  if (b === 0n) trap('integer divide by zero');
  return a % b;
}
function remU64(a: bigint, b: bigint): bigint {
  if (b === 0n) trap('integer divide by zero');
  return i64(u64(a) % u64(b));
}
const rotl64 = (a: bigint, b: bigint): bigint => {
  const k = b & 63n,
    u = u64(a);
  return i64((u << k) | (u >> ((64n - k) & 63n)));
};
const rotr64 = (a: bigint, b: bigint): bigint => {
  const k = b & 63n,
    u = u64(a);
  return i64((u >> k) | (u << ((64n - k) & 63n)));
};

// ------------------------------------------------------------------ float helpers
/** round to nearest, ties to even, keeping the sign of zero (fnearest) */
function nearest(x: number): number {
  if (x === 0 || !Number.isFinite(x)) return x;
  let r = Math.round(x);
  if (r - x === 0.5 && r % 2 !== 0) r -= 1;
  if (r === 0 && x < 0) return -0;
  return r;
}
/** the float value of an integer given as a BigInt, rounded once to f32 (Number() then fround would round twice) */
function bigToF32(v: bigint): number {
  const neg = v < 0n;
  const u = neg ? -v : v;
  if (u < 1n << 53n) return Math.fround(neg ? -Number(u) : Number(u));
  const shift = BigInt(u.toString(2).length - 24);
  let m = u >> shift;
  const rem = u & ((1n << shift) - 1n),
    half = 1n << (shift - 1n);
  if (rem > half || (rem === half && m & 1n)) m += 1n;
  const r = Math.fround(Number(m) * 2 ** Number(shift));
  return neg ? -r : r;
}

// conversions to integers: NaN is an invalid conversion, out of range an overflow
function truncS32(x: number): number {
  if (x !== x) trap('invalid conversion to integer');
  if (!(x > -2147483649 && x < 2147483648)) trap('integer overflow');
  return Math.trunc(x) | 0;
}
function truncU32(x: number): number {
  if (x !== x) trap('invalid conversion to integer');
  if (!(x > -1 && x < 4294967296)) trap('integer overflow');
  return Math.trunc(x) | 0;
}
function truncS64(x: number): bigint {
  if (x !== x) trap('invalid conversion to integer');
  if (!(x >= -9223372036854775808 && x < 9223372036854775808)) trap('integer overflow');
  return BigInt(Math.trunc(x));
}
function truncU64(x: number): bigint {
  if (x !== x) trap('invalid conversion to integer');
  if (!(x > -1 && x < 18446744073709551616)) trap('integer overflow');
  return i64(BigInt(Math.trunc(x)));
}
const satS32 = (x: number): number =>
  x !== x ? 0 : x <= -2147483648 ? -2147483648 : x >= 2147483647 ? 2147483647 : Math.trunc(x) | 0;
const satU32 = (x: number): number => (x !== x || x <= 0 ? 0 : x >= 4294967295 ? -1 : Math.trunc(x) | 0);
const satS64 = (x: number): bigint =>
  x !== x ? 0n : x <= -9223372036854775808 ? minI64() : x >= 9223372036854775807 ? (1n << 63n) - 1n : BigInt(Math.trunc(x));
const satU64 = (x: number): bigint =>
  x !== x || x <= 0 ? 0n : x >= 18446744073709551615 ? -1n : i64(BigInt(Math.trunc(x)));

// f32 arithmetic on bits
const fop32 = (f: (x: number, y: number) => number) => (a: number, b: number) => f32bits(Math.fround(f(f32(a), f32(b))));
const fun32 = (f: (x: number) => number) => (a: number) => f32bits(Math.fround(f(f32(a))));
const fop64 = (f: (x: number, y: number) => number) => (a: bigint, b: bigint) => f64bits(f(f64(a), f64(b)));
const fun64 = (f: (x: number) => number) => (a: bigint) => f64bits(f(f64(a)));
// min and max: NaN wins, and -0 < +0 (Math.min and Math.max order the zeros so)
const fmin = (x: number, y: number) => (x !== x || y !== y ? NaN : Math.min(x, y));
const fmax = (x: number, y: number) => (x !== x || y !== y ? NaN : Math.max(x, y));

/** the one-operand instructions: mnemonic to meaning */
export const UNARY = {
  'i32.eqz': (a: number) => bool(a === 0),
  'i32.clz': (a: number) => Math.clz32(a),
  'i32.ctz': (a: number) => ctz32(a),
  'i32.popcnt': (a: number) => popcnt32(a),
  'i32.extend8_s': (a: number) => (a << 24) >> 24,
  'i32.extend16_s': (a: number) => (a << 16) >> 16,
  'i64.eqz': (a: bigint) => bool(a === 0n),
  'i64.clz': (a: bigint) => {
    const h = hi32(a);
    return BigInt(h !== 0 ? Math.clz32(h) : 32 + Math.clz32(lo32(a)));
  },
  'i64.ctz': (a: bigint) => {
    const l = lo32(a);
    return BigInt(l !== 0 ? ctz32(l) : 32 + ctz32(hi32(a)));
  },
  'i64.popcnt': (a: bigint) => BigInt(popcnt32(lo32(a)) + popcnt32(hi32(a))),
  'i64.extend8_s': (a: bigint) => BigInt.asIntN(8, a),
  'i64.extend16_s': (a: bigint) => BigInt.asIntN(16, a),
  'i64.extend32_s': (a: bigint) => BigInt.asIntN(32, a),

  'f32.abs': (a: number) => (a & 0x7fffffff) >>> 0,
  'f32.neg': (a: number) => (a ^ 0x80000000) >>> 0,
  'f32.ceil': fun32(Math.ceil),
  'f32.floor': fun32(Math.floor),
  'f32.trunc': fun32(Math.trunc),
  'f32.nearest': fun32(nearest),
  'f32.sqrt': fun32(Math.sqrt),
  'f64.abs': (a: bigint) => a & magnitude64(),
  'f64.neg': (a: bigint) => a ^ sign64(),
  'f64.ceil': fun64(Math.ceil),
  'f64.floor': fun64(Math.floor),
  'f64.trunc': fun64(Math.trunc),
  'f64.nearest': fun64(nearest),
  'f64.sqrt': fun64(Math.sqrt),

  'i32.wrap_i64': (a: bigint) => lo32(a),
  'i32.trunc_f32_s': (a: number) => truncS32(f32(a)),
  'i32.trunc_f32_u': (a: number) => truncU32(f32(a)),
  'i32.trunc_f64_s': (a: bigint) => truncS32(f64(a)),
  'i32.trunc_f64_u': (a: bigint) => truncU32(f64(a)),
  'i64.extend_i32_s': (a: number) => BigInt(a),
  'i64.extend_i32_u': (a: number) => BigInt(a >>> 0),
  'i64.trunc_f32_s': (a: number) => truncS64(f32(a)),
  'i64.trunc_f32_u': (a: number) => truncU64(f32(a)),
  'i64.trunc_f64_s': (a: bigint) => truncS64(f64(a)),
  'i64.trunc_f64_u': (a: bigint) => truncU64(f64(a)),
  'f32.convert_i32_s': (a: number) => f32bits(Math.fround(a)),
  'f32.convert_i32_u': (a: number) => f32bits(Math.fround(a >>> 0)),
  'f32.convert_i64_s': (a: bigint) => f32bits(bigToF32(a)),
  'f32.convert_i64_u': (a: bigint) => f32bits(bigToF32(u64(a))),
  'f32.demote_f64': (a: bigint) => f32bits(Math.fround(f64(a))),
  'f64.convert_i32_s': (a: number) => f64bits(a),
  'f64.convert_i32_u': (a: number) => f64bits(a >>> 0),
  'f64.convert_i64_s': (a: bigint) => f64bits(Number(a)),
  'f64.convert_i64_u': (a: bigint) => f64bits(Number(u64(a))),
  'f64.promote_f32': (a: number) => f64bits(f32(a)),
  'i32.reinterpret_f32': (a: number) => a | 0,
  'i64.reinterpret_f64': (a: bigint) => i64(a),
  'f32.reinterpret_i32': (a: number) => a >>> 0,
  'f64.reinterpret_i64': (a: bigint) => u64(a),

  'i32.trunc_sat_f32_s': (a: number) => satS32(f32(a)),
  'i32.trunc_sat_f32_u': (a: number) => satU32(f32(a)),
  'i32.trunc_sat_f64_s': (a: bigint) => satS32(f64(a)),
  'i32.trunc_sat_f64_u': (a: bigint) => satU32(f64(a)),
  'i64.trunc_sat_f32_s': (a: number) => satS64(f32(a)),
  'i64.trunc_sat_f32_u': (a: number) => satU64(f32(a)),
  'i64.trunc_sat_f64_s': (a: bigint) => satS64(f64(a)),
  'i64.trunc_sat_f64_u': (a: bigint) => satU64(f64(a)),
} satisfies Record<string, (a: any) => any>;

/** the two-operand instructions */
export const BINARY = {
  'i32.add': (a: number, b: number) => (a + b) | 0,
  'i32.sub': (a: number, b: number) => (a - b) | 0,
  'i32.mul': (a: number, b: number) => Math.imul(a, b),
  'i32.div_s': divS32,
  'i32.div_u': divU32,
  'i32.rem_s': remS32,
  'i32.rem_u': remU32,
  'i32.and': (a: number, b: number) => a & b,
  'i32.or': (a: number, b: number) => a | b,
  'i32.xor': (a: number, b: number) => a ^ b,
  'i32.shl': (a: number, b: number) => a << b,
  'i32.shr_s': (a: number, b: number) => a >> b,
  'i32.shr_u': (a: number, b: number) => (a >>> b) | 0,
  'i32.rotl': (a: number, b: number) => (a << (b & 31)) | (a >>> ((32 - b) & 31)),
  'i32.rotr': (a: number, b: number) => (a >>> (b & 31)) | (a << ((32 - b) & 31)),
  'i32.eq': (a: number, b: number) => bool(a === b),
  'i32.ne': (a: number, b: number) => bool(a !== b),
  'i32.lt_s': (a: number, b: number) => bool(a < b),
  'i32.lt_u': (a: number, b: number) => bool(a >>> 0 < b >>> 0),
  'i32.gt_s': (a: number, b: number) => bool(a > b),
  'i32.gt_u': (a: number, b: number) => bool(a >>> 0 > b >>> 0),
  'i32.le_s': (a: number, b: number) => bool(a <= b),
  'i32.le_u': (a: number, b: number) => bool(a >>> 0 <= b >>> 0),
  'i32.ge_s': (a: number, b: number) => bool(a >= b),
  'i32.ge_u': (a: number, b: number) => bool(a >>> 0 >= b >>> 0),

  'i64.add': (a: bigint, b: bigint) => i64(a + b),
  'i64.sub': (a: bigint, b: bigint) => i64(a - b),
  'i64.mul': (a: bigint, b: bigint) => i64(a * b),
  'i64.div_s': divS64,
  'i64.div_u': divU64,
  'i64.rem_s': remS64,
  'i64.rem_u': remU64,
  'i64.and': (a: bigint, b: bigint) => a & b,
  'i64.or': (a: bigint, b: bigint) => a | b,
  'i64.xor': (a: bigint, b: bigint) => a ^ b,
  'i64.shl': (a: bigint, b: bigint) => i64(a << (b & 63n)),
  'i64.shr_s': (a: bigint, b: bigint) => a >> (b & 63n),
  'i64.shr_u': (a: bigint, b: bigint) => i64(u64(a) >> (b & 63n)),
  'i64.rotl': rotl64,
  'i64.rotr': rotr64,
  'i64.eq': (a: bigint, b: bigint) => bool(a === b),
  'i64.ne': (a: bigint, b: bigint) => bool(a !== b),
  'i64.lt_s': (a: bigint, b: bigint) => bool(a < b),
  'i64.lt_u': (a: bigint, b: bigint) => bool(u64(a) < u64(b)),
  'i64.gt_s': (a: bigint, b: bigint) => bool(a > b),
  'i64.gt_u': (a: bigint, b: bigint) => bool(u64(a) > u64(b)),
  'i64.le_s': (a: bigint, b: bigint) => bool(a <= b),
  'i64.le_u': (a: bigint, b: bigint) => bool(u64(a) <= u64(b)),
  'i64.ge_s': (a: bigint, b: bigint) => bool(a >= b),
  'i64.ge_u': (a: bigint, b: bigint) => bool(u64(a) >= u64(b)),

  'f32.add': fop32((x, y) => x + y),
  'f32.sub': fop32((x, y) => x - y),
  'f32.mul': fop32((x, y) => x * y),
  'f32.div': fop32((x, y) => x / y),
  'f32.min': fop32(fmin),
  'f32.max': fop32(fmax),
  'f32.copysign': (a: number, b: number) => ((a & 0x7fffffff) | (b & 0x80000000)) >>> 0,
  'f32.eq': (a: number, b: number) => bool(f32(a) === f32(b)),
  'f32.ne': (a: number, b: number) => bool(f32(a) !== f32(b)),
  'f32.lt': (a: number, b: number) => bool(f32(a) < f32(b)),
  'f32.gt': (a: number, b: number) => bool(f32(a) > f32(b)),
  'f32.le': (a: number, b: number) => bool(f32(a) <= f32(b)),
  'f32.ge': (a: number, b: number) => bool(f32(a) >= f32(b)),

  'f64.add': fop64((x, y) => x + y),
  'f64.sub': fop64((x, y) => x - y),
  'f64.mul': fop64((x, y) => x * y),
  'f64.div': fop64((x, y) => x / y),
  'f64.min': fop64(fmin),
  'f64.max': fop64(fmax),
  'f64.copysign': (a: bigint, b: bigint) => (a & magnitude64()) | (b & sign64()),
  'f64.eq': (a: bigint, b: bigint) => bool(f64(a) === f64(b)),
  'f64.ne': (a: bigint, b: bigint) => bool(f64(a) !== f64(b)),
  'f64.lt': (a: bigint, b: bigint) => bool(f64(a) < f64(b)),
  'f64.gt': (a: bigint, b: bigint) => bool(f64(a) > f64(b)),
  'f64.le': (a: bigint, b: bigint) => bool(f64(a) <= f64(b)),
  'f64.ge': (a: bigint, b: bigint) => bool(f64(a) >= f64(b)),
} satisfies Record<string, (a: any, b: any) => any>;

/** the numeric instructions that can trap: division and remainder, and the trapping float-to-integer conversions */
export const TRAPPING: ReadonlySet<string> = new Set([
  'i32.div_s', 'i32.div_u', 'i32.rem_s', 'i32.rem_u', 'i64.div_s', 'i64.div_u', 'i64.rem_s', 'i64.rem_u',
  'i32.trunc_f32_s', 'i32.trunc_f32_u', 'i32.trunc_f64_s', 'i32.trunc_f64_u',
  'i64.trunc_f32_s', 'i64.trunc_f32_u', 'i64.trunc_f64_s', 'i64.trunc_f64_u',
]);

/** how a float constant prints: its value, or nan:0x… with its payload, and the sign */
export function formatF32(bits: number): string {
  if (isNaN32(bits)) return `${bits & 0x80000000 ? '-' : ''}nan:0x${(bits & 0x7fffff).toString(16)}`;
  const x = f32(bits);
  return Object.is(x, -0) ? '-0' : String(x);
}
export function formatF64(bits: bigint): string {
  if (isNaN64(bits)) return `${bits & sign64() ? '-' : ''}nan:0x${(bits & 0xfffffffffffffn).toString(16)}`;
  const x = f64(bits);
  return Object.is(x, -0) ? '-0' : String(x);
}
