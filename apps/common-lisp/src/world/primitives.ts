import { fault, typeFault } from './faults.ts';
import { NIL } from '../atoms.ts';
import { selector } from '../lists.ts';
import { installStrings, upcase } from './strings.ts';
import { standardNames } from './names.ts';
import type { Heap, Word, WordKind } from './heap.ts';
import type { World } from './world.ts';

type Primitive = (args: Word[]) => Word[];
export type Arity = number | [min: number, max?: number];
type Rational = [n: bigint, d: bigint];
export function checked(name: string, arity: Arity, body: Primitive): Primitive {
  const [min, max = Infinity] = typeof arity === 'number' ? [arity, arity] : arity;
  return args => {
    if (args.length < min || args.length > max) fault('wrong argument count for ' + name);
    return body(args);
  };
}

export type Registration = {
  text(x: Word): string;
  define(name: string, arity: Arity, body: Primitive): void;
  one(name: string, arity: Arity, body: (args: Word[]) => Word): void;
  test(name: string, arity: Arity, body: (args: Word[]) => boolean): void;
};
const abs = (x: bigint) => x < 0n ? -x : x;
const integer = (k: WordKind) => k === 'fixnum' || k === 'integer';
const rational = (k: WordKind) => integer(k) || k === 'ratio';
const real = (k: WordKind) => rational(k) || k === 'float';
const numeric = (k: WordKind) => real(k) || k === 'complex';
export const vector = (k: WordKind) => k === 'vector' || k === 'string' || k === 'bit-vector';

/** Arguments belong to the caller. Each cons protects its own new tail during allocation. */
export function list(heap: Heap, words: readonly Word[], tail: Word = NIL): Word {
  for (let i = words.length - 1; i >= 0; i--) tail = heap.cons(words[i], tail);
  return tail;
}

export function spine(heap: Heap, value: Word) {
  const cells: Word[] = [], seen = new Set<Word>();
  while (heap.kind(value) === 'pair') {
    if (seen.has(value)) return { cells, tail: value, circular: true };
    seen.add(value);
    cells.push(value);
    value = heap.get(value, 1);
  }
  return { cells, tail: value, circular: false };
}

export function nconc(h: Heap, args: Word[]): Word {
  let result = NIL, last = NIL;
  for (const [i, x] of args.entries()) {
    if (last === NIL) result = x;
    else h.set(last, 1, x);
    if (i + 1 === args.length || x === NIL) continue;
    const { cells, circular } = spine(h, x);
    if (!cells.length || circular) throw Error('expected a finite list in NCONC');
    last = cells[cells.length - 1];
  }
  return result;
}

export function indexFault(world: World, index: Word, length: number): never {
  const { heap } = world;
  const type = length ? list(heap, [world.cl('INTEGER'), 0n, heap.integer(BigInt(length - 1))]) : world.nil;
  typeFault(world, index, type, 'sequence index out of bounds');
}

/** Proper-list arguments for APPLY, VALUES-LIST and sequence operations. */
export function unpack(world: World, value: Word): Word[] {
  const heap = world.heap;
  const { cells, tail } = spine(heap, value);
  if (tail !== NIL) typeFault(world, tail, 'LIST', 'expected a proper list');
  return cells.map(cell => heap.get(cell, 0));
}

/** CATCH and EQL share the same numeric, character and identity semantics. */
export function eql(h: Heap, a: Word, b: Word): boolean {
  if (a === b) return true;
  const kind = h.kind(a);
  if (kind !== h.kind(b)) return false;
  switch (kind) {
    case 'integer': return h.integerValue(a) === h.integerValue(b);
    case 'float': return h.floatFormat(a) === h.floatFormat(b) && Object.is(h.floatValue(a), h.floatValue(b));
    case 'ratio': case 'complex':
      return eql(h, h.get(a, 0), h.get(b, 0)) && eql(h, h.get(a, 1), h.get(b, 1));
    default: return false;
  }
}

// Decode finite floats to their exact value for EQUALP. Rounding a ratio to
// the other argument's precision would incorrectly equate 1/10 and 0.1d0.
function realValue(h: Heap, w: Word): Rational {
  if (h.kind(w) !== 'float') return exact(h, w);
  const bits = new BigInt64Array(new Float64Array([h.floatValue(w)]).buffer)[0];
  const leading = 1n << 52n;
  const exponent = (bits >> 52n) & 2047n;
  const magnitude = (bits & (leading - 1n)) + (exponent ? leading : 0n);
  const n = bits < 0n ? -magnitude : magnitude;
  const shift = (exponent || 1n) - 1023n - 52n;
  return shift >= 0n ? [n << shift, 1n] : [n, 1n << -shift];
}

export function compareReal(h: Heap, left: Word, right: Word): bigint {
  return difference(realValue(h, left), realValue(h, right));
}

function equalNumbers(h: Heap, a: Word, b: Word): boolean {
  const parts = (x: Word) => h.kind(x) === 'complex' ? [h.get(x, 0), h.get(x, 1)] : [x, 0n];
  const x = parts(a), y = parts(b);
  return x.every((component, i) => compareReal(h, component, y[i]) === 0n);
}

function equal(h: Heap, op: 'EQUAL' | 'EQUALP' | 'TREE-EQUAL', a: Word, b: Word): boolean {
  // Compare car and cdr independently. Different sharing need not imply different contents.
  const pending: [Word, Word][] = [[a, b]], seen = new Map<Word, Set<Word>>();
  while (pending.length) {
    const [x, y] = pending.pop()!;
    if (eql(h, x, y)) continue;
    const left = h.kind(x), right = h.kind(y);
    if (op === 'EQUALP') {
      if (numeric(left) && numeric(right)) {
        if (!equalNumbers(h, x, y)) return false;
        continue;
      }
      if (left === 'character' && right === 'character') {
        if (upcase(h.characterValue(x)) !== upcase(h.characterValue(y))) return false;
        continue;
      }
    }
    if (left !== 'pair' || right !== 'pair') {
      if (op === 'TREE-EQUAL') return false; // only EQL leaves
      if (op === 'EQUAL' && (left !== right || (left !== 'string' && left !== 'bit-vector'))) return false;
      if (!vector(left) || !vector(right)) return false;
    }
    if (h.length(x) !== h.length(y)) return false;
    const matches = seen.get(x) ?? new Set<Word>();
    if (matches.has(y)) continue;
    matches.add(y);
    seen.set(x, matches);
    for (let i = h.length(x) - 1; i >= 0; i--) pending.push([h.get(x, i), h.get(y, i)]);
  }
  return true;
}

function gcd(a: bigint, b: bigint): bigint {
  while (b) [a, b] = [b, a % b];
  return abs(a);
}

function exact(h: Heap, w: Word): Rational {
  const kind = h.kind(w);
  if (integer(kind)) return [h.integerValue(w), 1n];
  if (kind === 'ratio') return [h.integerValue(h.get(w, 0)), h.integerValue(h.get(w, 1))];
  throw Error('expected an exact rational');
}

const difference = ([a, b]: Rational, [c, d]: Rational) => a * d - c * b;

function combine(op: string, [a, b]: Rational, [c, d]: Rational): Rational {
  if (op === '/') {
    [c, d] = [c < 0n ? -d : d, abs(c)];
  }
  const n = op === '+' ? a * d + c * b : op === '-' ? a * d - c * b : a * c;
  const den = b * d;
  // Reduce during the fold to avoid denominator growth on repeated equal fractions.
  if (den === 1n) return [n, den];
  const g = gcd(n, den);
  return [n / g, den / g];
}

function divide(op: string, [a, b]: Rational, [c, d]: Rational): [bigint, Rational] {
  // x / y = (a*d)/(b*c). BigInt division truncates toward zero. Compute
  // the remainder in the original units of x after adjusting the quotient.
  const n = a * d, den = b * c;
  let q = n / den;
  const rem = n % den;
  if (rem) {
    const direction = (n < 0n) === (den < 0n) ? 1n : -1n;
    if ((op === 'FLOOR' || op === 'MOD') && direction < 0n) q--;
    if (op === 'CEILING' && direction > 0n) q++;
    if (op === 'ROUND') {
      const twice = 2n * abs(rem);
      if (twice > abs(den) || (twice === abs(den) && (q & 1n))) q += direction;
    }
  }
  return [q, [n - q * den, b * d]];
}

/** Synchronous bootstrap procedures. The caller roots all arguments until the result packet is published. */
export function primitives(world: World, extend?: (registration: Registration) => void): Map<string, Primitive> {
  const h = world.heap;
  const procedures = new Map<string, Primitive>();
  function pair(w: Word, type = 'CONS'): Word {
    if (h.kind(w) !== 'pair') typeFault(world, w, type, 'expected a cons');
    return w;
  }
  function divisor(op: string, value: Rational, args: Word[]): Rational {
    if (!value[0]) fault('division by zero', 'DIVISION-BY-ZERO', {
      OPERATION: world.cl(op), OPERANDS: list(h, args),
    });
    return value;
  }
  function define(name: string, arity: Arity, body: Primitive) {
    if (procedures.has(name)) throw Error('duplicate primitive ' + name);
    procedures.set(name, checked(name, arity, body));
  }
  function one(name: string, arity: Arity, body: (args: Word[]) => Word) {
    define(name, arity, args => [body(args)]);
  }
  function test(name: string, arity: Arity, body: (args: Word[]) => boolean) {
    one(name, arity, args => body(args) ? world.t : NIL);
  }
  const number = (w: Word) => {
    if (!rational(h.kind(w))) typeFault(world, w, 'RATIONAL', 'expected an exact rational');
    return exact(h, w);
  };
  const int = (w: Word) => {
    if (!integer(h.kind(w))) typeFault(world, w, 'INTEGER', 'expected an integer');
    return h.integerValue(w);
  };
  const encode = ([n, d]: Rational) => d === 1n ? h.integer(n) : h.ratio(n, d);

  for (const op of ['+', '-', '*', '/']) {
    const identity: Rational = [op === '+' || op === '-' ? 0n : 1n, 1n];
    one(op, [op === '+' || op === '*' ? 0 : 1], args => {
      if (args.length === 0) return encode(identity);
      const first = number(args[0]);
      const operand = (value: Rational) => op === '/' ? divisor(op, value, args) : value;
      if (args.length === 1) return encode(combine(op, identity, operand(first)));
      let acc = first;
      for (let i = 1; i < args.length; i++) acc = combine(op, acc, operand(number(args[i])));
      return encode(acc);
    });
  }
  for (const op of ['1+', '1-']) one(op, 1, ([x]) => encode(combine(op[1], number(x), [1n, 1n])));
  one('ABS', 1, ([x]) => { const [n, d] = number(x); return encode([abs(n), d]); });
  one('SIGNUM', 1, ([x]) => { const [n] = number(x); return h.integer(n === 0n ? 0n : n > 0n ? 1n : -1n); });
  for (const op of ['MIN', 'MAX']) one(op, [1], args => {
    let best = args[0], current = number(best);
    for (let i = 1; i < args.length; i++) {
      const next = number(args[i]);
      if (op === 'MIN' ? difference(next, current) < 0n : difference(next, current) > 0n) {
        best = args[i];
        current = next;
      }
    }
    return best;
  });
  for (const op of ['=', '/=', '<', '>', '<=', '>=']) test(op, [1], args => {
    const values = args.map(number);
    // All inputs are canonical. /= compares every pair, including nonadjacent operands.
    if (op === '/=') return new Set(values.map(([n, d]) => n + '/' + d)).size === values.length;
    for (let i = 1; i < values.length; i++) {
      const cmp = difference(values[i - 1], values[i]);
      if (op === '=' ? cmp !== 0n : op === '<' ? cmp >= 0n : op === '>' ? cmp <= 0n :
        op === '<=' ? cmp > 0n : cmp < 0n) return false;
    }
    return true;
  });
  for (const op of ['FLOOR', 'CEILING', 'TRUNCATE', 'ROUND', 'MOD', 'REM']) {
    const onlyRemainder = op === 'MOD' || op === 'REM';
    define(op, onlyRemainder ? 2 : [1, 2], args => {
      const [x, y] = args;
      const [q, r] = divide(op, number(x), y === undefined ? [1n, 1n] : divisor(op, number(y), args));
      if (onlyRemainder) return [encode(r)];
      return h.scope(keep => [keep(h.integer(q)), encode(r)]);
    });
  }
  one('NUMERATOR', 1, ([x]) => h.integer(number(x)[0]));
  one('DENOMINATOR', 1, ([x]) => h.integer(number(x)[1]));
  one('GCD', [0], args => h.integer(args.map(int).reduce(gcd, 0n)));
  one('LCM', [0], args => h.integer(args.map(int).reduce((a, b) => a && b ? abs(a / gcd(a, b) * b) : 0n, 1n)));
  one('ASH', 2, ([x, n]) => h.integer(int(x) << int(n)));
  one('LOGNOT', 1, ([x]) => h.integer(~int(x)));
  one('LOGAND', [0], args => h.integer(args.map(int).reduce((a, b) => a & b, -1n)));
  one('LOGIOR', [0], args => h.integer(args.map(int).reduce((a, b) => a | b, 0n)));
  one('LOGXOR', [0], args => h.integer(args.map(int).reduce((a, b) => a ^ b, 0n)));
  test('ZEROP', 1, ([x]) => number(x)[0] === 0n);
  test('PLUSP', 1, ([x]) => number(x)[0] > 0n);
  test('MINUSP', 1, ([x]) => number(x)[0] < 0n);
  test('ODDP', 1, ([x]) => (int(x) & 1n) === 1n);
  test('EVENP', 1, ([x]) => (int(x) & 1n) === 0n);

  one('IDENTITY', 1, ([x]) => x);
  define('VALUES', [0], args => args.slice());
  define('VALUES-LIST', 1, ([x]) => unpack(world, x));
  test('EQ', 2, ([a, b]) => a === b);
  test('EQL', 2, ([a, b]) => eql(h, a, b));
  for (const op of ['EQUAL', 'EQUALP', 'TREE-EQUAL'] as const)
    test(op, 2, ([a, b]) => equal(h, op, a, b));
  test('NOT', 1, ([x]) => x === NIL);
  test('NULL', 1, ([x]) => x === NIL);
  test('ATOM', 1, ([x]) => h.kind(x) !== 'pair');
  test('CONSP', 1, ([x]) => h.kind(x) === 'pair');
  test('LISTP', 1, ([x]) => x === NIL || h.kind(x) === 'pair');
  test('ENDP', 1, ([x]) => {
    if (x !== NIL) pair(x, 'LIST');
    return x === NIL;
  });
  test('SYMBOLP', 1, ([x]) => h.kind(x) === 'symbol');
  test('KEYWORDP', 1, ([x]) => h.kind(x) === 'symbol' && world.symbol(x).home === world.package('KEYWORD'));
  test('INTEGERP', 1, ([x]) => integer(h.kind(x)));
  test('RATIONALP', 1, ([x]) => rational(h.kind(x)));
  test('FLOATP', 1, ([x]) => h.kind(x) === 'float');
  test('REALP', 1, ([x]) => real(h.kind(x)));
  test('COMPLEXP', 1, ([x]) => h.kind(x) === 'complex');
  test('NUMBERP', 1, ([x]) => numeric(h.kind(x)));
  test('FUNCTIONP', 1, ([x]) => h.kind(x) === 'closure');
  test('BIT-VECTOR-P', 1, ([x]) => h.kind(x) === 'bit-vector');
  test('VECTORP', 1, ([x]) => vector(h.kind(x)));
  test('SIMPLE-VECTOR-P', 1, ([x]) => h.kind(x) === 'vector');
  test('ARRAYP', 1, ([x]) => vector(h.kind(x)));

  for (const name of standardNames) {
    const path = selector(name);
    if (path === undefined) continue;
    one(name, 1, ([x]) => {
      for (const step of path) if (x !== NIL) x = h.get(pair(x, 'LIST'), step === 'A' ? 0 : 1);
      return x;
    });
  }
  one('CONS', 2, ([a, d]) => h.cons(a, d));
  one('RPLACA', 2, ([x, value]) => { h.set(pair(x), 0, value); return x; });
  one('RPLACD', 2, ([x, value]) => { h.set(pair(x), 1, value); return x; });
  one('LIST', [0], args => list(h, args));
  one('LIST*', [1], args => list(h, args.slice(0, -1), args[args.length - 1]));
  one('APPEND', [0], args => {
    let tail = args.length ? args[args.length - 1] : NIL;
    for (let i = args.length - 2; i >= 0; i--) tail = list(h, unpack(world, args[i]), tail);
    return tail;
  });
  one('COPY-TREE', 1, ([x]) => {
    if (h.kind(x) !== 'pair') return x;
    // Duplicate every occurrence of a cons. The root keeps the growing
    // tree alive, including a subtree whose children are still pending.
    return h.scope(keep => {
      const root = keep(h.cons(NIL, NIL));
      const pending = [[x, root]];
      while (pending.length) {
        const [source, target] = pending.pop()!;
        for (const i of [0, 1]) {
          const part = h.get(source, i);
          if (h.kind(part) === 'pair') {
            const child = h.cons(NIL, NIL);
            h.set(target, i, child);
            pending.push([part, child]);
          } else h.set(target, i, part);
        }
      }
      return root;
    });
  });
  one('NCONC', [0], args => nconc(h, args));
  one('COPY-LIST', 1, ([x]) => {
    const { cells, tail, circular } = spine(h, x);
    if (circular || (!cells.length && tail !== NIL)) throw Error('expected a finite list');
    return list(h, cells.map(c => h.get(c, 0)), tail);
  });
  one('LIST-LENGTH', 1, ([x]) => {
    const { cells, tail, circular } = spine(h, x);
    if (circular) return NIL;
    if (tail !== NIL) typeFault(world, tail, 'LIST', 'expected a proper list');
    return h.integer(BigInt(cells.length));
  });
  function nonnegative(w: Word): bigint {
    const n = int(w);
    if (n < 0n) typeFault(world, w, 'UNSIGNED-BYTE', 'expected a nonnegative index');
    return n;
  }

  function nthTail(index: Word, value: Word) {
    let n = nonnegative(index);
    const seen = new Map<Word, bigint>();
    while (n && value !== NIL) {
      // A circular input may be indexed by a bignum. Skip full periods on the first repeat.
      const prior = seen.get(value);
      if (prior !== undefined) {
        n %= prior - n;
        if (!n) break;
      }
      seen.set(value, n);
      value = h.get(pair(value), 1);
      n--;
    }
    return value;
  }
  one('NTHCDR', 2, ([n, xs]) => nthTail(n, xs));
  one('NTH', 2, ([n, xs]) => {
    const cell = nthTail(n, xs);
    return cell === NIL ? NIL : h.get(pair(cell), 0);
  });
  one('ACONS', 3, ([key, value, alist]) => h.cons(h.cons(key, value), alist));
  for (const op of ['MEMBER', 'ASSOC']) one(op, 2, ([key, xs]) => {
    const { cells, tail } = spine(h, xs);
    if (tail !== NIL) typeFault(world, tail, 'LIST', 'expected a proper list');
    for (const cell of cells) {
      const entry = h.get(cell, 0);
      if (op === 'MEMBER') {
        if (eql(h, key, entry)) return cell;
      } else if (entry !== NIL && eql(h, key, h.get(pair(entry), 0))) return entry;
    }
    return NIL;
  });

  function elements(x: Word): Word[] {
    if (!vector(h.kind(x))) return unpack(world, x);
    return Array.from({ length: h.length(x) }, (_, i) => h.get(x, i));
  }
  function rebuild(x: Word, fields: Word[]): Word {
    switch (h.kind(x)) {
      case 'vector': return h.allocate('vector', fields);
      case 'string': return h.string(fields.map(c => h.characterValue(c)).join(''));
      case 'bit-vector': return h.bits(fields.map(bit => bit ? '1' : '0').join(''));
      default: return list(h, fields);
    }
  }
  one('LENGTH', 1, ([x]) => h.integer(BigInt(vector(h.kind(x)) ? h.length(x) : unpack(world, x).length)));
  one('VECTOR', [0], args => h.allocate('vector', args));
  one('COPY-SEQ', 1, ([x]) => rebuild(x, elements(x)));
  one('REVERSE', 1, ([x]) => rebuild(x, elements(x).reverse()));
  one('SUBSEQ', [2, 3], ([x, start, end = NIL]) => {
    const fields = elements(x);
    const first = nonnegative(start), limit = end === NIL ? BigInt(fields.length) : nonnegative(end);
    if (limit < first || limit > fields.length) throw Error('invalid subsequence bounds');
    return rebuild(x, fields.slice(Number(first), Number(limit)));
  });
  for (const op of ['ELT', 'AREF', 'SVREF', 'BIT', 'SBIT']) one(op, 2, ([x, index]) => {
    const n = nonnegative(index), kind = h.kind(x);
    if (op === 'ELT' && !vector(kind)) {
      const fields = unpack(world, x);
      if (n >= fields.length) indexFault(world, index, fields.length);
      return fields[Number(n)];
    }
    if (!vector(kind)) typeFault(world, x, 'VECTOR', 'expected a vector');
    if (op === 'SVREF' && kind !== 'vector') typeFault(world, x, 'SIMPLE-VECTOR', 'expected a simple vector');
    if ((op === 'BIT' || op === 'SBIT') && kind !== 'bit-vector') typeFault(world, x, 'BIT-VECTOR', 'expected a bit vector');
    if (n >= h.length(x)) indexFault(world, index, h.length(x));
    return h.get(x, Number(n));
  });

  function text(x: Word): string {
    switch (h.kind(x)) {
      case 'character': return h.characterValue(x);
      case 'symbol': return world.symbol(x).name;
      case 'string': return h.text(x);
      default: throw Error('expected a string designator');
    }
  }
  const registration = { define, one, test, text };
  installStrings(world, registration);
  extend?.(registration);
  one('MAKE-SYMBOL', 1, ([x]) => world.uninterned(h.text(x)));
  for (const op of ['INTERN', 'FIND-SYMBOL']) define(op, [1, 2], ([x, pkg]) => {
    const name = h.text(x), p = pkg === undefined ? world.current : world.package(text(pkg));
    const status = p.status(name);
    if (status) return [p.find(name)!, world.keyword(status.toUpperCase())];
    return [op === 'INTERN' ? p.intern(name) : NIL, NIL];
  });

  return procedures;
}
