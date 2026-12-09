// numtables.ts — the tables of the number conversions of runtime/conversions.rtq (CTK-JS-003 design-doc/01 §5.4),
// computed here with BigInt and placed in the image as ByteArrays (image objects the rtq code names by extern macro):
//
//   RyuPow5InvSplit     Ryu's DOUBLE_POW5_INV_SPLIT: for q in [0, 342), ⌊2^(⌈log2 5^q⌉ - 1 + 125) / 5^q⌋ + 1
//   RyuPow5Split        Ryu's DOUBLE_POW5_SPLIT: for i in [0, 326), 5^i shifted to its top 125 bits (exact below)
//   EiselLemirePow10    Go strconv's detailedPowersOfTen: for e in [-348, 347], 10^e's 128-bit mantissa, top bit set,
//                       rounded down
//   DecimalLeftCheats   Go strconv's leftcheats for a decimal shifted left by k in [0, 60]: the new digits, and the
//                       decimal digits of 5^k below which there is one fewer
//   DecimalScratch      not a table: the exact decimal fallback's buffer (800 digits and a flag), written by every
//                       call of DecimalToFloat64 (which calls nothing that uses it), so that it allocates nothing
//
// The 128-bit entries are two little-endian uint64s, the low half first (read by ByteArrayUint64). Ulf Adams, "Ryū:
// fast float-to-string conversion" (PLDI 2018); Daniel Lemire, "Number Parsing at a Gigabyte per Second" (2021).

import { registerImageObject } from './image.ts';

const MASK64 = (1n << 64n) - 1n;
const bitLength = (x: bigint): number => x.toString(2).length;

/** 128-bit values as bytes: per value its low 64 bits, then its high 64 bits, little-endian */
function u128s(values: bigint[]): Uint8Array {
  const out = new Uint8Array(values.length * 16);
  const dv = new DataView(out.buffer);
  values.forEach((v, i) => {
    dv.setBigUint64(16 * i, v & MASK64, true);
    dv.setBigUint64(16 * i + 8, (v >> 64n) & MASK64, true);
  });
  return out;
}

export const RYU_POW5_INV_BITCOUNT = 125;
export const RYU_POW5_BITCOUNT = 125;

/** Ryu's DOUBLE_POW5_INV_SPLIT */
export function ryuPow5InvSplit(): bigint[] {
  return Array.from({ length: 342 }, (_, q) => {
    const pow = 5n ** BigInt(q);
    const j = bitLength(pow) - 1 + RYU_POW5_INV_BITCOUNT;
    return (1n << BigInt(j)) / pow + 1n;
  });
}

/** Ryu's DOUBLE_POW5_SPLIT */
export function ryuPow5Split(): bigint[] {
  return Array.from({ length: 326 }, (_, i) => {
    const pow = 5n ** BigInt(i);
    const shift = bitLength(pow) - RYU_POW5_BITCOUNT;
    return shift >= 0 ? pow >> BigInt(shift) : pow << BigInt(-shift);
  });
}

export const POW10_MIN_EXP = -348;
export const POW10_MAX_EXP = 347;

/** Go strconv's detailedPowersOfTen: 10^e as m × 2^k with 2^127 ≤ m < 2^128, m rounded down */
export function eiselLemirePow10(): bigint[] {
  const out: bigint[] = [];
  for (let e = POW10_MIN_EXP; e <= POW10_MAX_EXP; e++) {
    if (e >= 0) {
      const p = 10n ** BigInt(e);
      const shift = bitLength(p) - 128;
      out.push(shift >= 0 ? p >> BigInt(shift) : p << BigInt(-shift));
    } else {
      // 1 / 10^-e = 2^k / 10^-e × 2^-k, with k large enough that the quotient has at least 128 bits
      const d = 10n ** BigInt(-e);
      const k = BigInt(bitLength(d) + 127);
      const q = (1n << k) / d;
      out.push(q >> BigInt(bitLength(q) - 128));
    }
  }
  return out;
}

/** Go strconv's leftcheats, k in [0, 60]: bytes [delta, length of 5^k's digits, offset (u16 LE)] per k, then the digits */
export function decimalLeftCheats(): Uint8Array {
  const n = 61;
  const digits: string[] = Array.from({ length: n }, (_, k) => (k === 0 ? '' : (5n ** BigInt(k)).toString()));
  const header = 4 * n;
  const out = new Uint8Array(header + digits.reduce((a, d) => a + d.length, 0));
  let at = header;
  digits.forEach((d, k) => {
    // the digits a shift by k adds: ⌊k log10 2⌋ + 1 (one fewer when the number is below 5^k's digits)
    out[4 * k] = k === 0 ? 0 : Math.floor((k * Math.log(2)) / Math.log(10)) + 1;
    out[4 * k + 1] = d.length;
    out[4 * k + 2] = at & 0xff;
    out[4 * k + 3] = at >> 8;
    for (let i = 0; i < d.length; i++) out[at + i] = d.charCodeAt(i);
    at += d.length;
  });
  return out;
}

registerImageObject('RyuPow5InvSplit', image => image.byteArray(u128s(ryuPow5InvSplit())));
registerImageObject('RyuPow5Split', image => image.byteArray(u128s(ryuPow5Split())));
registerImageObject('EiselLemirePow10', image => image.byteArray(u128s(eiselLemirePow10())));
registerImageObject('DecimalLeftCheats', image => image.byteArray(decimalLeftCheats()));
registerImageObject('DecimalScratch', image => image.byteArray(new Uint8Array(801)));
// not a table either: runtime/builtins.rtq's WriteRaw's buffer, an iovec and 244 bytes of text (the abort path)
registerImageObject('AbortScratch', image => image.byteArray(new Uint8Array(256)));
