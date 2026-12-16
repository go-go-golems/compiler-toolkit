import { fault, typeFault } from './faults.ts';
import { integerValue } from './bounds.ts';
import { storageLengthLimit, type Word } from './heap.ts';
import { list } from './list.ts';
import { standardNames } from './names.ts';
import { bitOperation } from './bit-arrays.ts';
import { rowMajorRef } from './arrays.ts';
import { stringLength } from './array-text.ts';
import { parseKeywords } from './keywords.ts';
import type { Registration } from './primitives.ts';
import { gcd } from './real.ts';
import { digitWeight } from './strings.ts';
import type { World } from './world.ts';

function magnitude(x: bigint) { return x < 0n ? ~x : x; }
function length(x: bigint) {
  const bits = magnitude(x);
  return bits === 0n ? 0n : BigInt(bits.toString(2).length);
}

// Descend from a power-of-two upper bound. On exit x² <= n < (x+1)².
// No conversion of the radicand to a host float is involved.
function isqrt(n: bigint) {
  if (n < 2n) return n;
  let x = 1n << ((length(n) + 1n) >> 1n);
  for (;;) {
    const y = (x + n / x) >> 1n;
    if (y >= x) return x;
    x = y;
  }
}

// The index is the four-bit truth table. Bit (2*a + b) is the result on
// input bits a and b. The optional third column identifies a variadic fold.
type Logical = [name: string, combine: (a: bigint, b: bigint) => bigint, identity?: bigint];
const logical: Logical[] = [
  ['CLR', () => 0n], ['NOR', (a, b) => ~(a | b)],
  ['ANDC1', (a, b) => ~a & b], ['C1', a => ~a],
  ['ANDC2', (a, b) => a & ~b], ['C2', (_, b) => ~b],
  ['XOR', (a, b) => a ^ b, 0n], ['NAND', (a, b) => ~(a & b)],
  ['AND', (a, b) => a & b, -1n], ['EQV', (a, b) => ~(a ^ b), -1n],
  ['2', (_, b) => b], ['ORC1', (a, b) => ~a | b],
  ['1', a => a], ['ORC2', (a, b) => a | ~b],
  ['IOR', (a, b) => a | b, 0n], ['SET', () => -1n],
];

export function integerConstants(w: World) {
  const constant = (name: string, value: bigint) => w.symbol(w.cl(name)).value.defineConstant(w.heap.integer(value));
  // The low tag bit leaves a signed 63-bit immediate.
  constant('MOST-POSITIVE-FIXNUM', (1n << 62n) - 1n);
  constant('MOST-NEGATIVE-FIXNUM', -(1n << 62n));
  // All lists of arguments, parameter descriptors and value packets must
  // fit the same indexed word-vector representation as the literal pool.
  for (const name of ['CALL-ARGUMENTS-LIMIT', 'LAMBDA-PARAMETERS-LIMIT', 'MULTIPLE-VALUES-LIMIT'])
    constant(name, BigInt(storageLengthLimit));
  constant('CHAR-CODE-LIMIT', 0x110000n); // exclusive bound of Unicode
  w.symbol(w.cl('LAMBDA-LIST-KEYWORDS')).value.defineConstant(() =>
    list(w.heap, standardNames.filter(name => name.startsWith('&')).map(name => w.cl(name))));
  for (const [code, [name]] of logical.entries()) constant('BOOLE-' + name, BigInt(code));
}

export function installIntegers(w: World, r: Registration) {
  const { heap: h } = w, { one, test } = r;
  const int = (x: Word) => integerValue(w, x);
  const natural = (x: Word) => {
    const n = int(x);
    if (n < 0n) typeFault(w, x, 'UNSIGNED-BYTE', 'expected a nonnegative integer');
    return n;
  };
  const abs = (x: bigint) => x < 0n ? -x : x;
  one('GCD', [0], args => h.integer(args.map(int).reduce(gcd, 0n)));
  one('LCM', [0], args => h.integer(args.map(int).reduce((a, b) => a && b ? abs(a / gcd(a, b) * b) : 0n, 1n)));
  one('ISQRT', 1, ([x]) => h.integer(isqrt(natural(x))));
  one('ASH', 2, ([x, n]) => h.integer(int(x) << int(n)));
  test('ODDP', 1, ([x]) => (int(x) & 1n) === 1n);
  test('EVENP', 1, ([x]) => (int(x) & 1n) === 0n);
  one('INTEGER-LENGTH', 1, ([x]) => h.integer(length(int(x))));
  one('LOGCOUNT', 1, ([x]) => {
    const bits = magnitude(int(x)).toString(2);
    let total = 0;
    for (const bit of bits) if (bit === '1') total++;
    return h.integer(BigInt(total));
  });
  one('LOGNOT', 1, ([x]) => h.integer(~int(x)));
  test('LOGBITP', 2, ([index, x]) => ((int(x) >> natural(index)) & 1n) !== 0n);
  test('LOGTEST', 2, ([a, b]) => (int(a) & int(b)) !== 0n);
  for (const [name, combine, identity] of logical) {
    if (identity !== undefined) {
      one('LOG' + name, [0], args => h.integer(args.map(int).reduce(combine, identity)));
      bitOperation(w, r, name, combine);
    } else if (name.startsWith('AND') || name.startsWith('OR') || name === 'NOR' || name === 'NAND') {
      one('LOG' + name, 2, ([a, b]) => h.integer(combine(int(a), int(b))));
      bitOperation(w, r, name, combine);
    } else if (name === 'C1') bitOperation(w, r, 'NOT', combine);
  }
  one('BOOLE', 3, ([op, a, b]) => {
    const entry = logical[Number(int(op))];
    if (!entry) fault('expected a BOOLE operation');
    return h.integer(entry[1](int(a), int(b)));
  });

  // The existing place expander in places.ts uses these same value operations.
  const tag = w.cl('BYTE');
  one('BYTE', 2, ([size, position]) => {
    natural(size);
    natural(position);
    return h.allocate('record', [tag, size, position]);
  });
  function field(spec: Word, i: number) {
    if (h.kind(spec) !== 'record' || h.length(spec) !== 3 || h.get(spec, 0) !== tag)
      fault('expected a byte specifier');
    return h.get(spec, i);
  }
  one('BYTE-SIZE', 1, ([spec]) => field(spec, 1));
  one('BYTE-POSITION', 1, ([spec]) => field(spec, 2));
  function bits(spec: Word) {
    return { size: int(field(spec, 1)), pos: int(field(spec, 2)) };
  }
  // An arithmetic shift followed by subtraction discards high bits without
  // allocating a mask the size of a huge position or an already exhausted value.
  function low(x: bigint, size: bigint) { return x - ((x >> size) << size); }
  test('LDB-TEST', 2, ([spec, x]) => {
    const { size, pos } = bits(spec), shifted = int(x) >> pos;
    // The lowest one bit lies inside the selected width.
    return shifted !== 0n && ((shifted & -shifted) >> size) === 0n;
  });
  for (const name of ['LDB', 'MASK-FIELD']) {
    one(name, 2, ([spec, x]) => {
      const { size, pos } = bits(spec), result = low(int(x) >> pos, size);
      return h.integer(name === 'LDB' ? result : result << pos);
    });
  }
  for (const name of ['DPB', 'DEPOSIT-FIELD']) one(name, 3, ([value, spec, target]) => {
    const { size, pos } = bits(spec), old = int(target);
    const source = name === 'DPB' ? int(value) : int(value) >> pos;
    const change = low(source ^ (old >> pos), size);
    return h.integer(old ^ (change << pos));
  });
  installParseInteger(w, r);
}

function installParseInteger(w: World, { define }: Registration) {
  const { heap: h, nil } = w;
  const keys = ['START', 'END', 'RADIX', 'JUNK-ALLOWED'].map(k => w.keyword(k));
  const [start, end, radix, junk] = keys;
  define('PARSE-INTEGER', [1], args => {
    const source = args[0];
    const length = stringLength(h, source);
    if (length === undefined) typeFault(w, source, 'STRING', 'expected a string');
    const kw = parseKeywords(w, args, 1, keys);
    const base = Number(integerValue(w, kw.get(radix) ?? h.integer(10n)));
    if (base < 2 || base > 36) fault('expected a radix from 2 through 36');
    let i = Number(integerValue(w, kw.get(start) ?? 0n));
    const bound = kw.get(end) ?? nil;
    const limit = bound === nil ? length : Number(integerValue(w, bound));
    if (i < 0 || limit < i || limit > length) fault('invalid string bounds');
    const current = () => i < limit ? h.characterValue(rowMajorRef(h, source, i)) : '';
    const skipSpace = () => { while (/\s/.test(current())) i++; };
    skipSpace();
    const negative = current() === '-';
    if (negative || current() === '+') i++;
    const first = i;
    let n = 0n;
    while (i < limit) {
      const digit = digitWeight(current(), base);
      if (digit < 0) break;
      n = n * BigInt(base) + BigInt(digit);
      i++;
    }
    const found = first < i;
    if ((kw.get(junk) ?? nil) === nil) {
      skipSpace();
      if (!found || i !== limit) fault('expected integer syntax', 'PARSE-ERROR');
    }
    return [found ? h.integer(negative ? -n : n) : nil, h.integer(BigInt(i))];
  });
}
