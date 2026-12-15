import assert from 'node:assert/strict';
import test from 'node:test';
import { Heap } from '../src/world/heap.ts';
import type { Word } from '../src/world/heap.ts';
import { eql, primitives, unpack } from '../src/world/primitives.ts';
import { World } from '../src/world/world.ts';

// Model a caller owning both input words and returned packets. Every allocation
// can collect, including allocations between two results of the same primitive.
function fixture() {
  const h = new Heap({ stress: true, verify: true }), w = new World(h);
  const functions = primitives(w), held = new Set<Word>();
  h.roots(() => held);
  function keep(x: Word) { held.add(x); return x; }
  function packet(name: string, ...args: Word[]) {
    const fn = functions.get(name);
    assert.ok(fn, name);
    return fn(args.map(keep)).map(keep);
  }
  function call(name: string, ...args: Word[]) {
    const results = packet(name, ...args);
    assert.equal(results.length, 1, name);
    return results[0];
  }
  const i = (n: bigint | number) => keep(h.integer(BigInt(n)));
  const r = (n: bigint | number, d: bigint | number) => keep(h.ratio(BigInt(n), BigInt(d)));
  const same = (a: Word, b: Word) => assert.ok(eql(h, a, b));
  return { h, w, i, r, keep, same, functions, packet, call };
}

test('bootstrap names resolve as CL externals except the private CTK setter, with no VM dispatch collisions', t => {
  const { w, functions } = fixture();
  for (const name of functions.keys()) {
    if (name !== 'SET-CHAR') assert.equal(w.symbol(w.cl(name)).name, name);
  }
  for (const name of ['APPLY', 'FUNCALL', 'BOUNDP', 'SYMBOL-VALUE']) assert.equal(functions.has(name), false);
  t.diagnostic('bootstrap functions ' + functions.size + ': ' + [...functions.keys()].sort().join(' '));
});

test('exact operations retain large integers and ratios through variadic arithmetic and comparisons', () => {
  const { i, r, call, same, w } = fixture();
  const big = 1n << 100n, x = i(big), y = i(big + 1n);
  same(call('+'), i(0));
  same(call('*'), i(1));
  same(call('1+', x), y);
  same(call('1-', r(-2, 3)), r(-5, 3));
  same(call('-', x), i(-big));
  same(call('-', x, r(2, 3), y), r(-5, 3));
  same(call('*', r(3, big), x, r(2, 3)), i(2));
  same(call('/', r(-1, 3)), i(-3));
  same(call('/', x, y, r(big, big + 1n)), i(1));
  same(call('+', r(big, 5), r(-big, 5), r(5, 15)), r(1, 3));
  same(call('NUMERATOR', r(big, 3)), x);
  same(call('DENOMINATOR', r(big, 3)), i(3));
  same(call('MIN', y, x), x);
  same(call('MAX', x, y), y);
  assert.equal(call('<', x, y), w.t);
  assert.equal(call('>=', x, x, y), w.nil);
  assert.equal(call('/=', r(2, 6), i(1), r(1, 3)), w.nil);
  assert.equal(call('=', r(2, 6), r(1, 3)), w.t);
  assert.equal(call('=', x, y), w.nil);
  assert.throws(() => call('-'), /argument count/);
  assert.throws(() => call('/', x, i(0)), /division by zero/);
  assert.throws(() => call('<', w.nil), /exact rational/);
});

test('quotient and remainder agree with SBCL for signs, half ties and rationals', () => {
  const { h, i, r, call, packet, same } = fixture();
  function division(op: string, x: Word, y: Word, q: Word, rem: Word) {
    const results = packet(op, x, y);
    assert.equal(results.length, 2);
    same(results[0], q);
    same(results[1], rem);
    same(call('+', call('*', results[0], y), results[1]), x);
  }
  division('FLOOR', r(7, 3), r(-2, 5), i(-6), r(-1, 15));
  division('CEILING', r(-7, 3), r(2, 5), i(-5), r(-1, 3));
  for (const sign of [-1, 1]) {
    division('ROUND', i(sign * 7), i(2), i(sign * 4), i(-sign));
    division('ROUND', i(sign * 5), i(2), i(sign * 2), i(sign));
    division('TRUNCATE', i(sign * 7), i(-3), i(-sign * 2), i(sign));
  }
  same(call('MOD', i(-7), i(3)), i(2));
  same(call('REM', i(-7), i(3)), i(-1));
  same(call('MOD', i(7), i(-3)), i(-2));
  const big = 1n << 100n;
  const [q, remainder] = packet('FLOOR', r(3n * big + 1n, 3));
  h.collect();
  same(q, i(big));
  same(remainder, r(1, 3));
  assert.throws(() => packet('ROUND', i(1), i(0)), /division by zero/);
});

test('integer operations preserve unbounded signed bit patterns', () => {
  const { i, call, same, r, w } = fixture();
  const big = 1n << 127n;
  same(call('ASH', i(1), i(127)), i(big));
  same(call('ASH', i(-3), i(-1)), i(-2));
  same(call('LOGNOT', i(big)), i(-1n - big));
  same(call('LOGAND', i(-1), i(big)), i(big));
  same(call('LOGIOR', i(1), i(big)), i(big + 1n));
  same(call('LOGXOR', i(big), i(-1)), i(-1n - big));
  same(call('GCD', i(-18), i(24), i(0)), i(6));
  same(call('LCM', i(-18), i(24)), i(72));
  same(call('LCM', i(0), i(0)), i(0));
  assert.equal(call('ODDP', i(-3)), w.t);
  assert.throws(() => call('EVENP', r(1, 2)), /integer/);
});

test('EQL distinguishes numeric type, precision and signed zero while comparing large numeric values', () => {
  const { h, w, i, r, call, keep } = fixture();
  const a = i(1n << 90n), b = i(1n << 90n);
  assert.equal(call('EQ', a, b), w.nil);
  assert.equal(call('EQL', a, b), w.t);
  const f = (x: number) => keep(h.float(x, 'single'));
  assert.equal(call('EQL', f(0), f(-0)), w.nil);
  assert.equal(call('EQL', f(1), h.float(1, 'double')), w.nil);
  assert.equal(call('EQL', f(1), i(1)), w.nil);
  const z1 = keep(h.complex(a, r(1, 3))), z2 = keep(h.complex(b, r(2, 6)));
  assert.equal(eql(h, z1, z2), true);
  assert.equal(call('NUMBERP', z1), w.t);
  assert.equal(call('REALP', z1), w.nil);
  assert.throws(() => call('+', f(1)), /exact rational/);
});

test('selectors, packet/list conversion and APPEND preserve tail identity', () => {
  const { h, i, call, packet, w } = fixture();
  const xs = call('LIST', i(1), i(2)), last = call('LIST', i(3));
  const joined = call('APPEND', xs, last);
  assert.notEqual(joined, xs);
  assert.equal(call('CDDR', joined), last);
  assert.equal(call('CADR', joined), i(2));
  assert.equal(call('THIRD', joined), i(3));
  assert.equal(call('TENTH', joined), w.nil);
  assert.deepEqual(packet('VALUES-LIST', joined), [i(1), i(2), i(3)]);
  assert.deepEqual(packet('VALUES-LIST', w.nil), []);
  assert.deepEqual(packet('VALUES'), []);
  assert.deepEqual(packet('VALUES', w.nil, last), [w.nil, last]);
  const dotted = call('APPEND', xs, i(3));
  assert.equal(call('EQUAL', dotted, call('LIST*', i(1), i(2), i(3))), w.t);
  assert.equal(call('CDDR', call('COPY-LIST', dotted)), i(3));
  assert.throws(() => unpack(h, dotted), /proper list/);
  assert.throws(() => call('APPEND', dotted, w.nil), /proper list/);
  assert.throws(() => call('CAR', i(0)), /cons/);
});

test('cyclic pair graphs compare iteratively, with proper-list operations detecting cycles', () => {
  const { call, i, w, packet } = fixture();
  const a = call('LIST', i(1)), b = call('LIST', i(1));
  assert.equal(call('RPLACD', a, a), a);
  call('RPLACD', b, b);
  assert.equal(call('LIST-LENGTH', a), w.nil);
  assert.equal(call('EQUAL', a, b), w.t);
  call('RPLACA', b, i(2));
  assert.equal(call('EQUAL', a, b), w.nil);
  assert.throws(() => packet('VALUES-LIST', a), /proper list/);
});

test('list indexing handles bignum indices, dotted tails and periodic spines', () => {
  const { call, i, w } = fixture();
  const xs = call('LIST', i(0), i(1), i(2));
  const big = i(1n << 100n);
  assert.equal(call('NTH', big, xs), w.nil);
  assert.equal(call('NTHCDR', i(1), call('CONS', w.t, i(5))), i(5));
  assert.throws(() => call('NTH', i(-1), xs), /nonnegative/);
  call('RPLACD', call('CDDR', xs), call('CDR', xs));
  assert.equal(call('NTH', big, xs), i(2));
  assert.equal(call('NTHCDR', i((1n << 100n) + 1n), xs), call('CDR', xs));
  assert.throws(() => call('LENGTH', xs), /proper list/);
});

test('default EQL association and membership retain the original cell identities', () => {
  const { i, call, w } = fixture();
  const key = i(1n << 80n), other = i(1n << 80n);
  const alist = call('ACONS', key, i(1), call('ACONS', key, i(2), w.nil));
  const keys = call('LIST', w.nil, key);
  assert.equal(call('MEMBER', other, keys), call('CDR', keys));
  assert.equal(call('ASSOC', other, alist), call('CAR', alist));
  assert.equal(call('ASSOC', i(0), alist), w.nil);
  assert.throws(() => call('ASSOC', key, keys), /cons/);
});

test('sequence operations retain the input kind and enforce bounds without rounding indices', () => {
  const { h, keep, call, i, w } = fixture();
  const text = keep(h.string('α𝄞C')), bits = keep(h.bits('011'));
  const xs = call('LIST', i(1), i(2), i(3)), v = call('VECTOR', i(1), i(2), i(3));
  for (const x of [text, bits, xs, v]) {
    const rev = call('REVERSE', x), copy = call('COPY-SEQ', x);
    const suffix = call('SUBSEQ', x, i(1), w.nil);
    assert.equal(h.kind(suffix), h.kind(x));
    assert.equal(call('LENGTH', suffix), i(2));
    assert.equal(call('ELT', suffix, i(0)), call('ELT', x, i(1)));
    assert.equal(call('ELT', rev, i(0)), call('ELT', x, i(2)));
    assert.notEqual(copy, x);
    assert.equal(call('EQUAL', copy, x), x === v ? w.nil : w.t);
    assert.throws(() => call('ELT', x, i(1n << 90n)), /bounds/);
    assert.throws(() => call('SUBSEQ', x, i(2), i(1)), /bounds/);
  }
  assert.equal(call('SVREF', v, i(2)), i(3));
  assert.equal(call('CHAR', text, i(1)), h.character('𝄞'));
  assert.equal(call('SBIT', bits, i(2)), i(1));
  assert.equal(call('AREF', bits, i(0)), i(0));
  assert.throws(() => call('SVREF', text, i(0)), /simple vector/);
  assert.throws(() => call('AREF', xs, i(1)), /vector/);
  assert.throws(() => call('CHAR', bits, i(0)), /string/);
  assert.throws(() => call('BIT', v, i(0)), /bit vector/);
});

test('symbol lookup exposes status as a second value and preserves exact spelling', () => {
  const { w, h, keep, packet, call } = fixture();
  const name = keep(h.string('New')), car = keep(h.string('CAR'));
  assert.deepEqual(packet('FIND-SYMBOL', name), [w.nil, w.nil]);
  const [created, status] = packet('INTERN', name);
  assert.equal(status, w.nil);
  assert.equal(w.symbol(created).name, 'New');
  assert.deepEqual(packet('INTERN', name), [created, w.keyword('INTERNAL')]);
  assert.deepEqual(packet('FIND-SYMBOL', car), [w.cl('CAR'), w.keyword('INHERITED')]);
  assert.deepEqual(packet('FIND-SYMBOL', car, w.keyword('CL')), [w.cl('CAR'), w.keyword('EXTERNAL')]);
  const fresh = call('MAKE-SYMBOL', name);
  assert.notEqual(fresh, created);
  assert.equal(w.symbol(fresh).home, undefined);
  assert.equal(h.text(call('SYMBOL-NAME', fresh)), 'New');
  assert.equal(call('STRING=', fresh, name), w.t);
  assert.equal(call('SYMBOLP', w.nil), w.t);
  assert.equal(call('KEYWORDP', w.keyword('TEST')), w.t);
});

test('plain messages are reported by ERROR without a VM cleanup masking the source', () => {
  const { h, call } = fixture();
  assert.throws(() => call('ERROR', h.string('bad argument')), /^Error: bad argument$/);
  assert.throws(() => call('ERROR', h.string('control'), h.character('a')), /argument count/);
});

test('all composed selectors agree with a binary tree read from root to leaf', () => {
  const { call, i } = fixture();
  // Every possible path up through the four-letter limit has a unique code:
  // start at 1 and append 0 for car or 1 for cdr.
  function tree(code: number): Word {
    if (code >= 1 << 4) return i(code);
    return call('CONS', tree(code * 2), tree(code * 2 + 1));
  }
  const root = tree(1);
  for (let depth = 1; depth <= 4; depth++) {
    for (let bits = 0; bits < 1 << depth; bits++) {
      let name = 'C';
      for (let j = 0; j < depth; j++) name += bits & (1 << j) ? 'D' : 'A';
      const subtree = call(name + 'R', root);
      // Descending only through left children completes the numeric leaf code.
      let leaf = subtree;
      for (let j = depth; j < 4; j++) leaf = call('CAR', leaf);
      assert.equal(leaf, i(((1 << depth) + bits) << (4 - depth)), name);
    }
  }
  const names = ['FIRST', 'SECOND', 'THIRD', 'FOURTH', 'FIFTH', 'SIXTH', 'SEVENTH', 'EIGHTH', 'NINTH', 'TENTH'];
  const xs = call('LIST', ...names.map((_, index) => i(index)));
  names.forEach((name, index) => assert.equal(call(name, xs), i(index)));
  assert.equal(call('REST', xs), call('CDR', xs));
});

test('all four integer division conventions satisfy signed quotient and remainder constraints', () => {
  const { h, packet, i } = fixture();
  const abs = (n: bigint) => n < 0n ? -n : n;
  // Four gives an exact midpoint and neighbors, five gives the two nearest
  // residues without an exact tie. Cover both quotient parities and every sign.
  for (const den of [4n, -4n, 5n, -5n]) {
    for (const parity of [2n, 3n]) for (let residue = 0n; residue < abs(den); residue++) {
      for (const sign of [-1n, 1n]) {
        const num = sign * (parity * abs(den) + residue);
        for (const op of ['FLOOR', 'CEILING', 'TRUNCATE', 'ROUND']) {
          const [q, r] = packet(op, i(num), i(den)).map(x => h.integerValue(x));
          const label = op + ' ' + num + '/' + den;
          assert.equal(q * den + r, num, label);
          assert.ok(abs(r) < abs(den), label);
          if (op === 'FLOOR') assert.ok(r * den >= 0n, label);
          if (op === 'CEILING') assert.ok(r * den <= 0n, label);
          if (op === 'TRUNCATE') assert.ok(r * num >= 0n, label);
          if (op === 'ROUND') {
            assert.ok(2n * abs(r) <= abs(den), label);
            if (2n * abs(r) === abs(den)) assert.equal(q & 1n, 0n, label);
          }
        }
      }
    }
  }
});

test('ENDP accepts NIL and conses, and detects a dotted tail when reached', () => {
  const { w, call, i } = fixture();
  const dotted = call('CONS', i(0), i(1));
  assert.equal(call('ENDP', w.nil), w.t);
  assert.equal(call('ENDP', dotted), w.nil);
  assert.throws(() => call('ENDP', call('CDR', dotted)), /cons/);
});

test('EQUAL, TREE-EQUAL and EQUALP traverse pairs but differ on their leaves', () => {
  const { h, keep, w, call } = fixture();
  const s = keep(h.string('ab')), copy = keep(h.string('ab')), upper = keep(h.string('AB'));
  const left = call('LIST', s), right = call('LIST', copy);
  assert.equal(call('EQUAL', left, right), w.t);
  assert.equal(call('TREE-EQUAL', left, right), w.nil);
  assert.equal(call('TREE-EQUAL', left, call('LIST', s)), w.t);
  assert.equal(call('EQUAL', s, upper), w.nil);
  assert.equal(call('EQUALP', left, call('LIST', upper)), w.t);
  assert.equal(call('EQUALP', s, h.character('a')), w.nil);
  assert.equal(call('EQUALP', w.nil, call('VECTOR')), w.nil);
});

test('EQUALP compares dimensions and elements across array kinds and handles cyclic arrays', () => {
  const { h, w, keep, call, i } = fixture();
  const bits = keep(h.bits('011')), text = keep(h.string('aB'));
  assert.equal(call('EQUALP', bits, call('VECTOR', i(0), i(1), i(1))), w.t);
  assert.equal(call('EQUALP', text, call('VECTOR', h.character('A'), h.character('b'))), w.t);
  assert.equal(call('EQUALP', bits, keep(h.bits('01'))), w.nil);
  const a = call('VECTOR', w.nil, bits), b = call('VECTOR', w.nil, bits);
  h.set(a, 0, a).set(b, 0, b);
  assert.equal(call('EQUALP', a, b), w.t);
  h.set(b, 1, text);
  assert.equal(call('EQUALP', a, b), w.nil);
});

test('EQUALP compares represented numeric values exactly across types and formats', () => {
  const { h, w, call, keep, i, r } = fixture();
  const f = (x: number) => keep(h.float(x, 'double'));
  assert.equal(call('EQUALP', i(1), keep(h.complex(f(1), f(0)))), w.t);
  assert.equal(call('EQUALP', i(1), keep(h.complex(f(1), f(1)))), w.nil);
  assert.equal(call('EQUALP', r(1, 10), f(0.1)), w.nil);
  assert.equal(call('EQUALP', r(-1, 2), f(-0.5)), w.t);
  assert.equal(call('EQUALP', f(-0), f(0)), w.t);
  assert.equal(call('EQUALP', f(1), h.float(1, 'single')), w.t);
  assert.equal(call('EQUALP', f(Number.MIN_VALUE), r(1n, 1n << 1074n)), w.t);
  assert.equal(call('EQUALP', f(2 ** 100), i(1n << 100n)), w.t);
  assert.equal(call('EQUALP', f(2 ** 100), i((1n << 100n) + 1n)), w.nil);
});
