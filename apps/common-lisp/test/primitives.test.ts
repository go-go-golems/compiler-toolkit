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

test('all bootstrap names are external CL symbols, with no VM dispatch collisions', t => {
  const { w, functions } = fixture();
  for (const name of functions.keys()) assert.equal(w.symbol(w.cl(name)).name, name);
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
