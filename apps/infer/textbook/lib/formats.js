// lib/formats.js: numbers with fewer bits. A 16-bit format is described by the bits of its exponent and of its fraction.
//#region round
// the nearest number with e exponent bits and f fraction bits
function toFormat(x, e, f) {
  if (x === 0 || !Number.isFinite(x)) return x;
  const low = 2 - 2 ** (e - 1);             // the smallest exponent
  const exponent = Math.max(Math.floor(Math.log2(Math.abs(x))), low);
  const step = 2 ** (exponent - f);         // distance of neighbours
  const y = roundEven(x / step) * step;
  const top = (2 - 2 ** -f) * 2 ** (1 - low);  // the largest number
  return Math.abs(y) > top ? Math.sign(x) * Infinity : y;
}
//#endregion
//#region even
// to the nearest whole number; from the middle, to the even one
function roundEven(x) {
  const r = Math.round(x);
  return r - x === 0.5 && r % 2 !== 0 ? r - 1 : r;
}
//#endregion
const f16 = (x) => toFormat(x, 5, 10), bf16 = (x) => toFormat(x, 8, 7);
const FORMATS = { f32: { e: 8, f: 23 }, bf16: { e: 8, f: 7 }, f16: { e: 5, f: 10 }, f8: { e: 4, f: 3 } }, largest = ({ e, f }) => (2 - 2 ** -f) * 2 ** (2 ** (e - 1) - 1), smallest = ({ e }) => 2 ** (2 - 2 ** (e - 1));
// the 16 bits of a half-precision number as a number
const fromHalf = (h) => { const s = h >> 15 ? -1 : 1, e = (h >> 10) & 31, f = h & 1023; return s * (e === 0 ? f * 2 ** -24 : e === 31 ? (f ? NaN : Infinity) : (1 + f / 1024) * 2 ** (e - 15)); };
module.exports = { fromHalf, toFormat, roundEven, f16, bf16, FORMATS, largest, smallest };
