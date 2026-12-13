// a64/imm.ts — AArch64's immediate encodings, which decide what selection may put into an instruction and how the
// emitter builds a constant:
//   - add/sub (and cmp/cmn): an unsigned 12-bit value, optionally shifted left by 12;
//   - and/orr/eor (and tst): a "bitmask immediate": a 2-, 4-, 8-, 16-, 32- or 64-bit element repeated across the
//     register, the element a rotated run of ones (neither all zeros nor all ones);
//   - mov of any constant: movz (or movn) of one 16-bit chunk, then movk of each other chunk that is not 0 (0xffff),
//     or one orr from the zero register when the value is a bitmask immediate;
//   - fmov of a float constant: ±(16 + m)/16 · 2^e with m in 0..15 and e in -3..4 (an 8-bit immediate);
//   - loads and stores: an unsigned 12-bit offset scaled by the access size, or a signed 9-bit unscaled one (ldur).


/** whether k (an integer) fits add/sub's immediate: 0..4095, or that shifted left by 12 */
export function addImm(k: number | bigint): boolean {
  const n = BigInt(k);
  if (n < 0n) return false;
  return n < 4096n || ((n & 0xfffn) === 0n && n >> 12n < 4096n);
}

/** an add/sub immediate operand: `#k` or `#k>>12, lsl #12` */
export function addImmText(k: number | bigint): string {
  const n = BigInt(k);
  return n < 4096n ? `#${n}` : `#${n >> 12n}, lsl #12`;
}

const contiguous = (x: bigint): boolean => x !== 0n && ((x + (x & -x)) & x) === 0n;

/** whether `value` (taken modulo 2^w) is a bitmask immediate of a w-bit logical instruction */
export function logicalImm(value: number | bigint, w: number): boolean {
  const mask = w === 64 ? 0xffffffffffffffffn : 0xffffffffn;
  let x = BigInt.asUintN(w, BigInt(value));
  if (x === 0n || x === mask) return false;
  // the smallest element the value repeats
  let size = w;
  while (size > 2) {
    const half = size / 2;
    const m = (1n << BigInt(half)) - 1n;
    if ((x & m) !== ((x >> BigInt(half)) & m)) break;
    size = half;
  }
  const m = (1n << BigInt(size)) - 1n;
  x &= m;
  return contiguous(x) || contiguous(~x & m);
}

/** the instructions that put `value` into register `d` (an x or w name, as w says) */
export function movImm(d: string, value: number | bigint, w: number): string[] {
  const x = BigInt.asUintN(w, BigInt(value));
  const chunks = Array.from({ length: w / 16 }, (_, i) => Number((x >> BigInt(16 * i)) & 0xffffn));
  const zeros = chunks.filter(c => c === 0).length,
    ones = chunks.filter(c => c === 0xffff).length;
  const zr = w === 64 ? 'xzr' : 'wzr';
  if (x === 0n) return [`mov ${d}, ${zr}`];
  const movz = chunks.length - zeros,
    movn = chunks.length - ones;
  if (Math.min(movz, movn) > 1 && logicalImm(x, w)) return [`orr ${d}, ${zr}, #0x${x.toString(16)}`];
  const out: string[] = [];
  if (movn < movz) {
    chunks.forEach((c, i) => {
      if (c === 0xffff) return;
      out.push(out.length ? `movk ${d}, #0x${c.toString(16)}, lsl #${16 * i}` : `movn ${d}, #0x${(~c & 0xffff).toString(16)}, lsl #${16 * i}`);
    });
    if (!out.length) out.push(`movn ${d}, #0`);
    return out;
  }
  chunks.forEach((c, i) => {
    if (c === 0) return;
    out.push(`${out.length ? 'movk' : 'movz'} ${d}, #0x${c.toString(16)}, lsl #${16 * i}`);
  });
  return out;
}

/** how many instructions movImm takes */
export const movCost = (value: number | bigint, w: number): number => movImm('x0', value, w).length;

// fmov's 8-bit float immediates, by bit pattern
function floatImmediates() {
  const FMOV32 = new Map<number, string>();
  const FMOV64 = new Map<bigint, string>();
  const dv = new DataView(new ArrayBuffer(8));
  for (const s of [1, -1])
    for (let e = -3; e <= 4; e++)
      for (let m = 0; m < 16; m++) {
        const x = s * ((16 + m) / 16) * 2 ** e;
        let t = String(x);
        if (!/[.e]/.test(t)) t += '.0';
        dv.setFloat32(0, x, true);
        FMOV32.set(dv.getUint32(0, true), t);
        dv.setFloat64(0, x, true);
        FMOV64.set(dv.getBigUint64(0, true), t);
      }
  return { FMOV32, FMOV64 };
}
let immediates: ReturnType<typeof floatImmediates> | undefined;

/** the literal of fmov's immediate for a float constant's bits, or null when it has none */
export function fmovImm(bits: number | bigint, w: number): string | null {
  const { FMOV32, FMOV64 } = (immediates ??= floatImmediates());
  return (w === 32 ? FMOV32.get(Number(bits) >>> 0) : FMOV64.get(BigInt.asUintN(64, BigInt(bits)))) ?? null;
}

/** whether a load or store of `size` bytes reaches [base + off] with an immediate offset (scaled or unscaled) */
export function memImm(off: number, size: number): 'scaled' | 'unscaled' | null {
  if (off >= 0 && off % size === 0 && off / size < 4096) return 'scaled';
  if (off >= -256 && off < 256) return 'unscaled';
  return null;
}
