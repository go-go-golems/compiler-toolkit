export type Scalar = number | bigint | { numerator: bigint; denominator: bigint };
export type Numeric = Scalar | { real: Scalar; imag: Scalar };

function ratio(n: bigint, d: bigint): Scalar | undefined {
  if (!d) return undefined;
  let a = n < 0n ? -n : n, b = d;
  while (b) [a, b] = [b, a % b];
  return a === d ? n / d : { numerator: n / a, denominator: d / a };
}

// One external grammar for literals and string->number. Decimal #e reads
// digits directly, so there is no intervening binary floating-point round.
export function parseNumber(source: string, radix = 10, conversion = false): Numeric | undefined {
  let text = source.toLowerCase(), exact: boolean | undefined, explicit = false;
  while (text.startsWith('#')) {
    const prefix = text[1];
    if (prefix === 'e' || prefix === 'i') {
      if (exact !== undefined) return;
      exact = prefix === 'e';
    } else {
      if (explicit) return;
      radix = ({ b: 2, o: 8, d: 10, x: 16 } as Record<string, number>)[prefix];
      explicit = true;
    }
    text = text.slice(2);
  }
  const base = ({ 2: '0b', 8: '0o', 10: '', 16: '0x' } as Record<number, string>)[radix];
  if (base === undefined) return;
  const digits = (s: string) => /^[0-9a-f]+$/.test(s) && [...s].every(c => parseInt(c, 16) < radix);
  function scalar(token: string): Scalar | undefined {
    if (/^[+-](inf|nan)\.0$/.test(token))
      return exact ? undefined : token.includes('nan') ? NaN : token[0] === '-' ? -Infinity : Infinity;
    const sign = token[0] === '-' ? -1n : 1n, body = token.replace(/^[+-]/, '');
    const [top, bottom, extra] = body.split('/');
    if (extra !== undefined) return;
    if (digits(top)) {
      const n = sign * BigInt(base + top);
      if (bottom === undefined) return exact === false ? Number(sign) * Number(base + top) : n;
      if (!digits(bottom)) return;
      // Chibi sexp.c switches to sexp_read_bignum after overflowing its
      // signed fixnum (one tag bit on a 64-bit host). bignum.c reads a
      // decimal denominator. Reject ambiguous nondecimal spellings at
      // string conversion only. Literal syntax always honors its radix.
      if (conversion && BigInt(base + top) >= 1n << 62n && !/^\d+$/.test(bottom)) return;
      const d = BigInt(base + bottom);
      return exact === false ? Number(n) / Number(d) : ratio(n, d);
    }
    if (radix !== 10 || bottom !== undefined) return;
    const match = /^(\d*\.?\d+|\d+\.)(?:[esfdl]([+-]?\d+))?$/.exec(body);
    if (!match) return;
    if (!exact) return Number(token.replace(/[sfdl]/, 'e'));
    const [whole, part = ''] = match[1].split('.');
    const n = sign * BigInt(whole + part), scale = BigInt(match[2] ?? '0') - BigInt(part.length);
    return scale >= 0n ? n * 10n ** scale : ratio(n, 10n ** -scale);
  }
  if (!text.endsWith('i')) return scalar(text);
  const parts = text.slice(0, -1);
  let split = -1;
  for (let i = 0; i < parts.length; i++)
    if ((parts[i] === '+' || parts[i] === '-') &&
        !(radix === 10 && i > 0 && /[esfdl]/.test(parts[i - 1]))) split = i;
  if (split < 0) return;
  const tail = parts.slice(split);
  const real = scalar(parts.slice(0, split) || '0'), imag = scalar(tail.length === 1 ? tail + '1' : tail);
  if (real === undefined || imag === undefined) return;
  return imag === 0n ? real : { real, imag };
}

// Both source literals (Core expressions) and runtime reads (tagged i64)
// use the same digit ordering, promotion threshold and component layout.
export function materialize<T>(n: Numeric, make: {
  small: (n: number) => T;
  real: (n: number) => T;
  big: (negative: boolean, digits: number[]) => T;
  parts: (kind: 'rect' | 'ratio', a: T, b: T) => T;
}): T {
  if (typeof n === 'number') return make.real(n);
  if (typeof n === 'bigint') {
    if (BigInt.asIntN(32, n) === n) return make.small(Number(n));
    const digits: number[] = [];
    for (let m = n < 0n ? -n : n; m; m >>= 15n) digits.push(Number(m & 32767n));
    return make.big(n < 0n, digits);
  }
  if ('real' in n) return make.parts('rect', materialize(n.real, make), materialize(n.imag, make));
  return make.parts('ratio', materialize(n.numerator, make), materialize(n.denominator, make));
}
