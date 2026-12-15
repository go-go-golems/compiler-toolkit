import assert from 'node:assert/strict';
import test from 'node:test';
import { Heap } from '../src/world/heap.ts';
import type { Word } from '../src/world/heap.ts';

const nil = 1n;

test('moving an overlapping range preserves identity, sharing and a cycle', () => {
  const h = new Heap({ initialWords: 7, verify: true });
  h.allocate('cell', [42n]); // two dead words before five live words
  const pair = h.cons(nil, nil);
  const name = h.string('A');
  h.set(pair, 0, name).set(pair, 1, pair);
  const release = h.roots(() => [pair, pair]);
  assert.deepEqual(h.collect(), {
    objects: 2, usedWords: 5, capacityWords: 7, maxWords: Number.MAX_SAFE_INTEGER,
    allocations: 3, collections: 1, movedWords: 5, reclaimedWords: 2,
  });
  assert.equal(h.get(pair, 1), pair);
  assert.equal(h.text(h.get(pair, 0)), 'A');
  release();
  assert.equal(h.collect().usedWords, 0);
  const replacement = h.cons(nil, nil);
  assert.notEqual(replacement, pair);
  assert.throws(() => h.get(pair, 0), /unknown heap handle/);
  assert.throws(() => new Heap().cons(replacement, nil), /unknown heap handle/);
});

test('temporary roots unwind on exceptions, while registered owners publish current values', () => {
  const h = new Heap({ stress: true, verify: true });
  const cells = new Set<Word>();
  let reads = 0;
  const provider = () => { reads++; return cells; };
  const first = h.roots(provider);
  const second = h.roots(provider);
  first();
  first();
  h.doc(({ params }) => ({ summary: String(params.objects) }));
  assert.equal(h.help().summary, '0');
  assert.equal(reads, 0);
  assert.throws(() => h.scope(keep => {
    const name = keep(h.string('Name'));
    h.scope(other => {
      other(h.allocate('record', [name]));
      const cell = h.allocate('cell', [name]);
      cells.add(h.allocate('closure', [12n, cell]));
    });
    throw Error('abort read');
  }), /abort read/);
  assert.equal(h.collect().objects, 3);
  const [fn] = cells;
  const cell = h.get(fn, 1);
  assert.equal(h.text(h.get(cell, 0)), 'Name');
  h.set(cell, 0, nil);
  assert.equal(h.collect().objects, 2);
  cells.clear();
  assert.equal(h.collect().objects, 0);
  second();
});

test('weak reachability is decided only after all strong paths are traversed', () => {
  const h = new Heap({ stress: true, verify: true });
  h.scope(keep => {
    const weak = keep(h.allocate('weak', [h.cons(nil, nil)]));
    const target = h.get(weak, 0);
    h.set(target, 1, target);
    const via = keep(h.allocate('record', [h.allocate('vector', [target])]));
    h.collect();
    assert.equal(h.get(weak, 0), target);
    h.set(via, 0, nil);
    h.collect();
    assert.equal(h.get(weak, 0), nil);
    assert.throws(() => h.kind(target), /unknown heap handle/);
    h.set(weak, 0, 42n);
    h.collect();
    assert.equal(h.get(weak, 0), 42n);
  });
});

test('growth under a word budget protects pending arguments and charges empty objects', () => {
  const h = new Heap({ maxWords: 4, verify: true });
  const empty = h.allocate('vector', []);
  const pair = h.cons(empty, empty);
  assert.equal(h.length(h.get(pair, 0)), 0);
  assert.equal(h.get(pair, 0), h.get(pair, 1));
  assert.throws(() => h.cons(pair, nil), /heap word limit exceeded/);
  h.cons(nil, nil);
  assert.equal(h.describe().reclaimedWords, 4);
  assert.equal(h.describe().capacityWords, 4);
  assert.throws(() => h.allocate('pair', []), /pair length/);
  assert.throws(() => h.allocate('closure', []), /closure length/);
  assert.throws(() => h.allocate('closure', [nil]), /code identifier/);
  assert.throws(() => h.allocate('cell', [1n << 63n]), /signed i64/);
});

test('string and bit-vector stores enforce their element types and scalar indices', () => {
  const h = new Heap({ stress: true, verify: true });
  h.scope(keep => {
    const s = keep(h.string('A𝄞'));
    const bits = keep(h.bits('0110'));
    assert.equal(h.length(s), 2);
    assert.equal(h.characterValue(h.get(s, 1)), '𝄞');
    h.set(s, 0, h.character('β')).set(bits, 1, 0n);
    h.collect();
    assert.equal(h.text(s), 'β𝄞');
    assert.deepEqual(Array.from({ length: h.length(bits) }, (_, i) => h.get(bits, i)), [0n, 0n, 2n, 0n]);
    assert.throws(() => h.set(s, 0, 0n), /expected a character/);
    assert.throws(() => h.set(bits, 0, 4n), /expected a bit/);
    assert.throws(() => h.get(s, -1), /bounds/);
    assert.throws(() => h.set(s, 2, s), /bounds/);
    assert.throws(() => h.character('\ud800'), /one character/);
  });
});

test('signed integer storage crosses fixnum and limb boundaries without losing sign extension', () => {
  const h = new Heap({ stress: true, verify: true });
  // Fixnum sign, first and second limb signs and carries, then multiple full limbs.
  for (const exponent of [62n, 63n, 64n, 127n, 128n, 256n]) {
    for (const sign of [-1n, 1n]) for (const delta of [-1n, 0n, 1n]) {
      const n = (sign << exponent) + delta;
      const w = h.integer(n);
      assert.equal(h.integerValue(w), n);
      assert.equal(h.kind(w), n >= -(1n << 62n) && n < (1n << 62n) ? 'fixnum' : 'integer');
    }
  }
});

test('a raw limb identical to a live handle neither marks it nor becomes a tagged field', () => {
  const h = new Heap({ initialWords: 6, verify: true });
  const pair = h.cons(nil, nil);
  const bignum = h.integer((1n << 64n) | pair);
  h.roots(() => [bignum]);
  assert.equal(h.collect().objects, 1);
  assert.throws(() => h.kind(pair), /unknown heap handle/);
  assert.throws(() => h.get(bignum, 0), /indexed/);
  assert.equal(h.integerValue(bignum), (1n << 64n) | pair);
});

test('ratios normalize and retain both bignums through collection and complex construction', () => {
  const h = new Heap({ stress: true, verify: true });
  const n = 1n << 100n;
  assert.equal(h.ratio(0n, -12n), 0n);
  assert.equal(h.ratio(-9n, 3n), h.integer(-3n));
  assert.throws(() => h.ratio(1n, 0n), /zero denominator/);
  const r = h.ratio(3n * n, -3n * (n + 1n));
  assert.equal(h.complex(r, 0n), r);
  const c = h.complex(r, h.integer(1n));
  h.roots(() => [c]);
  assert.equal(h.collect().objects, 4);
  assert.equal(h.get(c, 0), r);
  assert.equal(h.integerValue(h.get(r, 0)), -n);
  assert.equal(h.integerValue(h.get(r, 1)), n + 1n);
  assert.throws(() => h.set(r, 1, 0n), /immutable/);
  assert.throws(() => h.set(c, 1, nil), /immutable/);
});

test('complex promotion rounds exact components directly to the common float precision', () => {
  const h = new Heap({ stress: true, verify: true });
  const convert = (n: bigint, d: bigint, format: 'single' | 'double') => h.scope(keep => {
    const x = keep(h.ratio(n, d));
    const c = keep(h.complex(x, h.float(-0, format)));
    h.collect();
    assert.equal(h.floatFormat(h.get(c, 0)), format);
    assert.equal(h.floatValue(h.get(c, 1)), -0);
    return h.floatValue(h.get(c, 0));
  });
  // Just above and exactly on the single-precision midpoint above 1. The
  // former would round down if first represented as a JavaScript number.
  const unit = 1n << 100n, half = 1n << (100n - 24n);
  assert.equal(convert(unit + half + 1n, unit, 'single'), 1 + 2 ** -23);
  assert.equal(convert(unit + half, unit, 'single'), 1);
  assert.equal(convert(unit + 3n * half, unit, 'single'), 1 + 2 ** -22);
  assert.equal(convert(1n, 1n << 1075n, 'double'), 0);
  assert.equal(convert(-3n, 1n << 1075n, 'double'), -2 * Number.MIN_VALUE);
  assert.equal(convert(1n << 1024n, (1n << 1025n) + 1n, 'double'), 0.5);
  h.scope(keep => {
    const x = keep(h.float(0.1, 'single'));
    const c = h.complex(x, h.float(0, 'double'));
    assert.equal(h.floatFormat(h.get(c, 0)), 'double');
    assert.equal(h.floatValue(h.get(c, 0)), Math.fround(0.1));
  });
  assert.throws(() => h.float(Number.MAX_VALUE, 'single'), /finite float/);
});
