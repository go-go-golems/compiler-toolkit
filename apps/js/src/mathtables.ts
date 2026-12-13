// mathtables.ts — the image objects of runtime/math.rtq (CTK-JS-004 design-doc/01 §5.8): the tables of V8 12.4's
// __ieee754_rem_pio2 and __kernel_rem_pio2 (src/base/ieee754.cc), the scratch arrays of the argument reduction, and
// Math.random's state; their names are rtq/externs.ts's MATH_IMAGE_OBJECTS. math.ts imports this file.

import { registerImageObject } from './image.ts';

/** 2/π in 24-bit chunks: two_over_pi[] of __ieee754_rem_pio2 (396 hexadecimal digits) */
export const TWO_OVER_PI = [
  0xa2f983, 0x6e4e44, 0x1529fc, 0x2757d1, 0xf534dd, 0xc0db62, 0x95993c, 0x439041, 0xfe5163, 0xabdebb, 0xc561b7, 0x246e3a, 0x424dd2, 0xe00649,
  0x2eea09, 0xd1921c, 0xfe1deb, 0x1cb129, 0xa73ee8, 0x8235f5, 0x2ebb44, 0x84e99c, 0x7026b4, 0x5f7e41, 0x3991d6, 0x398353, 0x39f49c, 0x845f8b,
  0xbdf928, 0x3b1ff8, 0x97ffde, 0x05980f, 0xef2f11, 0x8b5a0a, 0x6d1f6d, 0x367ecf, 0x27cb09, 0xb74f46, 0x3f669e, 0x5fea2d, 0x7527ba, 0xc7ebe5,
  0xf17b3d, 0x0739f7, 0x8a5292, 0xea6bfb, 0x5fb11f, 0x8d5d08, 0x560330, 0x46fc7b, 0x6babf0, 0xcfbc20, 0x9af436, 0x1da9e3, 0x91615e, 0xe61b08,
  0x659985, 0x5f14a0, 0x68408d, 0xffd880, 0x4d7327, 0x310606, 0x1556ca, 0x73a8c9, 0x60e27b, 0xc08c6b,
];

/** the high words of n × π/2 for n = 1 … 32: npio2_hw[] of __ieee754_rem_pio2 */
export const NPIO2_HW = [
  0x3ff921fb, 0x400921fb, 0x4012d97c, 0x401921fb, 0x401f6a7a, 0x4022d97c, 0x4025fdbb, 0x402921fb, 0x402c463a, 0x402f6a7a, 0x4031475c,
  0x4032d97c, 0x40346b9c, 0x4035fdbb, 0x40378fdb, 0x403921fb, 0x403ab41b, 0x403c463a, 0x403dd85a, 0x403f6a7a, 0x40407e4c, 0x4041475c,
  0x4042106c, 0x4042d97c, 0x4043a28c, 0x40446b9c, 0x404534ac, 0x4045fdbb, 0x4046c6cb, 0x40478fdb, 0x404858eb, 0x404921fb,
];

/** π/2 in chunks of 24 bits: PIo2[] of __kernel_rem_pio2, as the bits ieee754.cc's comments give */
const piOver2Bits = () => [
  0x3ff921fb40000000n, 0x3e74442d00000000n, 0x3cf8469880000000n, 0x3b78cc5160000000n, 0x39f01b8380000000n, 0x387a252040000000n,
  0x36e3822280000000n, 0x3569f31d00000000n,
];

const int32s = (xs: number[]): Uint8Array => {
  const dv = new DataView(new ArrayBuffer(4 * xs.length));
  xs.forEach((x, i) => dv.setInt32(4 * i, x | 0, true));
  return new Uint8Array(dv.buffer);
};
const uint64s = (xs: bigint[]): Uint8Array => {
  const dv = new DataView(new ArrayBuffer(8 * xs.length));
  xs.forEach((x, i) => dv.setBigUint64(8 * i, x, true));
  return new Uint8Array(dv.buffer);
};

registerImageObject('TwoOverPi', image => image.byteArray(int32s(TWO_OVER_PI)));
registerImageObject('NPio2HighWords', image => image.byteArray(int32s(NPIO2_HW)));
registerImageObject('PiOver2Chunks', image => image.byteArray(uint64s(piOver2Bits())));
// math.rtq's arrays (y, tx, f, fq, q as doubles, iq as int32s at byte 544): 624 bytes
registerImageObject('MathScratch', image => image.byteArray(new Uint8Array(640)));
// Math.random: the xorshift128+ state (two uint64s, both 0 until the first call), the index (int32 at byte 16), the
// cache (64 doubles from byte 24)
registerImageObject('MathRandomState', image => image.byteArray(new Uint8Array(24 + 64 * 8)));
