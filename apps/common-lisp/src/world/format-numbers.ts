import { arrayDimensionLimit } from './arrays.ts';
import { fault } from './faults.ts';
import { asFraction, formats, isFloat, negative, roundTo, type FloatFormat, type Real } from './real.ts';

export type Parameters = (bigint | string | undefined)[];

export function width(text: string) {
  let n = 0;
  for (const _ of text) n++;
  return n;
}

export function count(param: Parameters[number], fallback = 0, signed = false): number {
  if (param === undefined) return fallback;
  if (typeof param !== 'bigint' || (!signed && param < 0n)) fault('expected integer FORMAT parameter');
  const n = Number(param);
  if (Math.abs(n) >= arrayDimensionLimit) fault('FORMAT field exceeds string length limit', 'STORAGE-CONDITION');
  return n;
}

/** A negative minimum cannot force padding. Keep the exact Lisp integer
 * until after this check, including minima larger than any host index. */
export function minimum(param: Parameters[number]) {
  return typeof param === 'bigint' && param < 0n ? 0 : count(param);
}

export function character(param: Parameters[number], fallback = ' ') {
  if (param === undefined) return fallback;
  if (typeof param !== 'string') fault('expected character FORMAT parameter');
  return param;
}

export function repeat(ch: string, length: number) {
  if (ch.length * length >= arrayDimensionLimit) fault('FORMAT field exceeds string length limit', 'STORAGE-CONDITION');
  return length > 0 ? ch.repeat(length) : '';
}

export function tabSpaces(position: number, target: number, step: number, relative: boolean) {
  if (relative) return target + (step ? (step - (position + target) % step) % step : 0);
  if (position < target) return target - position;
  return step ? step - (position - target) % step : 0;
}

export function padding(size: number, minimum: number, increment: number, extra: number) {
  if (!increment) fault('zero FORMAT column increment');
  return extra + Math.max(0, Math.ceil((minimum - size - extra) / increment) * increment);
}

const ones = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const ordinals = 'zeroth first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth thirteenth fourteenth fifteenth sixteenth seventeenth eighteenth nineteenth'.split(' ');
const tens = '  twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
const scales = (' thousand million billion trillion quadrillion quintillion sextillion septillion octillion nonillion decillion' +
  ' undecillion duodecillion tredecillion quattuordecillion quindecillion sexdecillion septendecillion octodecillion novemdecillion vigintillion').split(' ');

function group(x: number, ordinal: boolean): string {
  if (x < 20) return (ordinal ? ordinals : ones)[x];
  const divisor = x < 100 ? 10 : 100;
  const head = Math.floor(x / divisor), tail = x % divisor;
  const part = divisor === 10 ? tens[head] : ones[head] + ' hundred';
  if (tail) return part + (divisor === 10 ? '-' : ' ') + group(tail, ordinal);
  if (!ordinal) return part;
  return divisor === 10 ? part.slice(0, -1) + 'ieth' : part + 'th';
}

function english(x: bigint, ordinal: boolean) {
  if (!x) return group(0, ordinal);
  let magnitude = x < 0n ? -x : x;
  const words: string[] = [];
  for (let scale = 0; magnitude; scale++, magnitude /= 1000n) {
    const part = Number(magnitude % 1000n);
    if (!part) continue;
    if (scale >= scales.length) fault('FORMAT integer exceeds named English scales');
    const last = !words.length && ordinal;
    words.push(group(part, !scale && last) + (scale ? ' ' + scales[scale] + (last ? 'th' : '') : ''));
  }
  return (x < 0n ? 'negative ' : '') + words.reverse().join(' ');
}

function roman(x: bigint, old: boolean) {
  if (x < 1n || x >= (old ? 5000n : 4000n)) fault('integer outside Roman numeral range');
  let result = '';
  for (const [power, digits] of [[1000n, 'M'], [100n, 'CDM'], [10n, 'XLC'], [1n, 'IVX']] as const) {
    const n = Number(x / power);
    x %= power;
    result += !old && (n === 4 || n === 9) ? digits[0] + digits[n === 4 ? 1 : 2]
      : (n >= 5 ? digits[1] : '') + digits[0].repeat(n % 5);
  }
  return result;
}

export function digits(x: bigint, base: number) {
  if (base < 2 || base > 36) fault('expected print base between 2 and 36');
  return x.toString(base).toUpperCase();
}

export function integerField(n: bigint, code: string, p: Parameters, colon: boolean, at: boolean) {
  if (code === 'R' && p.every(param => param === undefined)) return at ? roman(n, colon) : english(n, colon);
  const base = code === 'R' ? count(p[0], 10) : code === 'D' ? 10 : code === 'B' ? 2 : code === 'O' ? 8 : 16;
  const [min, pad, separator, interval] = code === 'R' ? p.slice(1) : p;
  let body = digits(n < 0n ? -n : n, base);
  if (colon) {
    const step = count(interval, 3);
    if (!step) fault('zero grouping interval');
    const parts = [];
    for (let end = body.length; end > 0; end -= step) parts.push(body.slice(Math.max(end - step, 0), end));
    body = parts.reverse().join(character(separator, ','));
  }
  const result = (n < 0n ? '-' : at ? '+' : '') + body;
  return repeat(character(pad), minimum(min) - width(result)) + result;
}

// Work on the magnitude. Rounding takes place once, after decimal scaling,
// even for subnormals and exact fractions. At a tie choose an even last digit.
function scaled(n: bigint, d: bigint, places: number) {
  if (Math.abs(places) >= arrayDimensionLimit) fault('decimal field is too large', 'STORAGE-CONDITION');
  if (places >= 0) n *= 10n ** BigInt(places);
  else d *= 10n ** BigInt(-places);
  const q = n / d, twice = 2n * (n % d);
  return twice > d || (twice === d && q % 2n) ? q + 1n : q;
}

function magnitude(n: bigint, d: bigint) {
  if (!n) return 0;
  const e = String(n).length - String(d).length;
  const small = e >= 0 ? n < d * 10n ** BigInt(e) : n * 10n ** BigInt(-e) < d;
  return small ? e - 1 : e;
}

// The shortest coefficient that rounds back at source precision. Rational
// free-format output uses single precision per CLHS 22.3.3, retaining the
// exact fraction for explicitly rounded fields or out-of-range inputs.
function shortest(n: bigint, d: bigint, e: number, format: FloatFormat) {
  if (!n) return { digits: '0', exponent: 0 };
  const target = roundTo(n, d, format).value;
  const limit = Math.ceil(1 + formats[format].digits * Math.LOG10E * Math.LN2);
  for (let i = 1; ; i++) {
    const power = i - 1 - e;
    const coeff = scaled(n, d, power);
    if (i < limit) {
      const value = power < 0 ? roundTo(coeff * 10n ** BigInt(-power), 1n, format).value
        : roundTo(coeff, 10n ** BigInt(power), format).value;
      if (target === 0 || !Number.isFinite(target) || value !== target) continue;
    }
    const all = String(coeff);
    return { digits: all.replace(/0+$/, ''), exponent: all.length - power - 1 };
  }
}

function point(digits: string, position: number, minimum = 1) {
  const whole = position <= 0 ? '' : digits.slice(0, position) + repeat('0', position - digits.length);
  return repeat('0', minimum - whole.length) + whole + '.' + repeat('0', -position) + digits.slice(Math.max(0, position));
}

export function realField(value: Real, code: string, p: Parameters, colon: boolean, at: boolean, defaultFormat: FloatFormat) {
  const [signed, d] = asFraction(value);
  const n = signed < 0n ? -signed : signed;
  const sign = negative(value) ? '-' : at ? '+' : '';
  const format = isFloat(value) ? value.format : 'single';
  const e = magnitude(n, d);
  if (code === '$') {
    const places = count(p[0], 2), digits = String(scaled(n, d, places));
    const field = point(digits, digits.length - places, count(p[1], 1));
    const pad = repeat(character(p[3]), count(p[2]) - field.length - sign.length);
    return (colon ? sign + pad : pad + sign) + field;
  }
  let fieldWidth = count(p[0], Infinity), precision = count(p[1], -1), suffix = '';
  const exponentWidth = code === 'F' ? 0 : count(p[2]);
  const pad = character(p[code === 'F' ? 4 : 5]);
  const overflow = character(p[code === 'F' ? 3 : 4], '');
  let compact = precision < 0 ? shortest(n, d, e, format) : undefined;
  if (code === 'G') {
    const pos = (compact?.exponent ?? e) + 1;
    if (compact) precision = Math.max(compact.digits.length, Math.min(pos, 7));
    if (0 <= pos && pos <= precision) {
      suffix = repeat(' ', p[2] === undefined ? 4 : exponentWidth + 2);
      fieldWidth = Math.max(0, fieldWidth - suffix.length);
      precision -= pos;
    }
    compact = undefined;
  }
  const scientific = code === 'E' || (code === 'G' && !suffix);
  const k = scientific ? count(p[3], 1, true) : code === 'G' ? 0 : count(p[2], 0, true);
  let exp = scientific ? (compact?.exponent ?? e) - k + 1 : -k;
  const marker = scientific ? character(p[6], format === defaultFormat ? 'e' : format === 'double' ? 'd' : 'f') : '';
  const rounded = (places: number) => {
    let digits = String(scaled(n, d, places - exp));
    // A carry at the scale boundary can only produce 10^(places+k).
    // Move the trailing zero into the exponent without rounding again.
    if (scientific && n && digits.length > places + k) {
      exp++;
      digits = digits.slice(0, -1);
    }
    return point(digits, digits.length - places);
  };
  let fraction: string;
  let tooWide = false;
  if (compact) {
    const pos = compact.exponent + 1 - exp;
    fraction = point(compact.digits, pos);
    const room = () => fieldWidth - sign.length -
      (scientific ? Math.max(String(Math.abs(exp)).length, exponentWidth) + 2 : 0);
    // Omit the zero before the decimal point when that saves one more
    // significant digit. Only round if the remaining field still won't fit.
    if (fraction.length - Number(fraction.startsWith('0.')) > room()) {
      // Leave at least one significant digit after the scale prefix.
      const places = Math.max(0, scientific ? 1 - k : 0, room() - Math.max(0, n ? pos : 0) - 1);
      fraction = rounded(places);
      if (places) fraction = fraction.replace(/(\.\d*?[1-9])0+$|(\.0)0+$/, '$1$2');
    }
    // The exponent may have gained or lost a digit at the carry.
    if (fraction.endsWith('.') && (fraction.length < room() || !n)) fraction += '0';
    if (fraction.length > room() && !fraction.startsWith('0.') && fraction.endsWith('.0'))
      fraction = fraction.slice(0, -1);
  } else {
    if (scientific && (k >= precision + 2 || k <= -precision)) {
      tooWide = true;
      precision = Math.max(precision, k - 1, 1 - k);
    }
    const places = precision - (scientific ? Math.max(0, k - 1) : 0);
    fraction = rounded(places);
  }
  let exponent = '';
  if (scientific) {
    const power = String(Math.abs(exp));
    if (exponentWidth && power.length > exponentWidth) tooWide = true;
    exponent = marker + (exp < 0 ? '-' : '+') + repeat('0', exponentWidth - power.length) + power;
  }
  const extra = sign.length + width(exponent);
  // Rounding can leave only the leading zero. Retain one digit even
  // when the requested field cannot hold a decimal point and a digit.
  if (compact && fraction === '0.') fraction = '0.0';
  if (extra + fraction.length > fieldWidth && fraction.startsWith('0.') && fraction !== '0.')
    fraction = fraction.slice(1);
  if (fieldWidth !== Infinity && overflow && (tooWide || extra + fraction.length > fieldWidth))
    return repeat(overflow, fieldWidth) + suffix;
  const spaces = fieldWidth === Infinity ? 0 : fieldWidth - extra - fraction.length;
  return repeat(pad, spaces) + sign + fraction + exponent + suffix;
}
