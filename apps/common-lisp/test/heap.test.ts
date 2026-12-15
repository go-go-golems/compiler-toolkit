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
