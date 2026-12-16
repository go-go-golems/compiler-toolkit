import assert from 'node:assert/strict';
import test from 'node:test';
import { arrayDimensionLimit, arrayInfo, arrayRankLimit, makeArray, rowMajorRef, rowMajorSet, setFillPointer } from '../src/world/arrays.ts';
import { Heap } from '../src/world/heap.ts';
import { World } from '../src/world/world.ts';

const stress = () => new Heap({ stress: true, verify: true });

test('direct storage checks the heap budget before filling and protects its pending repeated reference', () => {
  const h = new Heap({ maxWords: 7, stress: true, verify: true });
  const item = h.cons(0n, 0n);
  const x = h.filled('vector', 3, item);
  h.roots(() => [x]);
  assert.equal(h.collect().usedWords, 7);
  for (const i of [0, 1, 2]) assert.equal(h.get(x, i), item);
  assert.throws(() => h.filled('vector', arrayDimensionLimit - 1, 0n), /word limit/);
  assert.throws(() => h.filled('bit-vector', 2, 4n), /expected a bit/);
  assert.throws(() => h.filled('string', 3, 2n), /expected a character/);
  h.verify();
});

test('simple vector storage stays direct while other shapes use traced descriptors', () => {
  const h = stress(), w = new World(h);
  for (const [element, kind, value] of [
    ['T', 'vector', w.t], ['BIT', 'bit-vector', 2n], ['OCTET', 'octet-vector', h.integer(255n)], ['CHARACTER', 'string', h.character('🎵')],
  ] as const) {
    const x = makeArray(w, [3], element, { initialElement: value });
    assert.equal(h.kind(x), kind);
    assert.equal(rowMajorRef(h, x, 2), value);
    const y = makeArray(w, [2, 3], element, { initialElement: value });
    assert.equal(h.kind(y), 'array');
    const info = arrayInfo(h, y)!;
    assert.equal(info.simple, true);
    assert.equal(info.displacedTo, undefined);
    assert.equal(info.totalSize, 6);
    assert.equal(info.element, element);
    assert.equal(rowMajorRef(h, y, 5), value);
    assert.throws(() => rowMajorRef(h, y, 6), /bounds/);
    assert.throws(() => setFillPointer(h, y, 0), /fill pointer/);
  }
  const x = makeArray(w, [arrayDimensionLimit - 1], 'NIL');
  assert.equal(arrayInfo(h, x)!.element, 'NIL');
  assert.throws(() => rowMajorRef(h, x, 0), /NIL/);
  assert.equal(arrayInfo(h, w.t), undefined);
});

test('rank and total-size limits are independent even after a zero axis', () => {
  const h = stress(), w = new World(h);
  const scalar = makeArray(w, [], 'T', { initialContents: w.t });
  assert.equal(rowMajorRef(h, scalar, 0), w.t);
  assert.equal(arrayInfo(h, scalar)!.totalSize, 1);
  // 254 large factors overflow binary64, but the final axis is zero.
  const shape = Array<number>(arrayRankLimit - 2).fill(arrayDimensionLimit - 1);
  const empty = makeArray(w, [...shape, 0], 'T');
  const info = arrayInfo(h, empty)!;
  assert.equal(info.totalSize, 0);
  assert.equal(info.dimensions.length, arrayRankLimit - 1);
  assert.throws(() => rowMajorRef(h, empty, 0), /bounds/);
  const leading = makeArray(w, [0, ...shape], 'T');
  assert.deepEqual(arrayInfo(h, leading)!.dimensions, [0, ...shape]);
  assert.equal(arrayInfo(h, leading)!.totalSize, 0);
  assert.throws(() => rowMajorSet(h, leading, 0, w.nil), /bounds/);
  assert.throws(() => makeArray(w, [...shape, 0, 0], 'T'), /rank/);
  assert.throws(() => makeArray(w, [0, arrayDimensionLimit], 'T'), /dimension/);
  assert.throws(() => makeArray(w, [arrayDimensionLimit - 1, 2], 'T'), /total size/);
});

test('inactive positions, chained displacements and owner cycles are traced exactly', () => {
  const h = stress(), w = new World(h);
  const hidden = h.cons(h.character('λ'), w.nil);
  const base = makeArray(w, [5], 'T', { initialElement: hidden, adjustable: true, fillPointer: 0 });
  const middle = makeArray(w, [2, 2], 'T', { displacedTo: base, offset: 1 });
  const view = makeArray(w, [2], 'T', { displacedTo: middle, offset: 2, fillPointer: 0 });
  const release = h.roots(() => [view]);
  rowMajorSet(h, view, 0, view);
  h.collect();
  assert.equal(arrayInfo(h, view)!.displacedTo, middle);
  assert.equal(arrayInfo(h, middle)!.displacedTo, base);
  assert.equal(rowMajorRef(h, base, 3), view);
  assert.equal(rowMajorRef(h, view, 1), hidden);
  assert.equal(h.get(hidden, 0), h.character('λ'));
  assert.throws(() => rowMajorSet(h, view, 2, w.nil), /bounds/);
  const before = arrayInfo(h, view)!;
  setFillPointer(h, view, 2);
  assert.equal(before.fillPointer, 0);
  assert.equal(arrayInfo(h, view)!.fillPointer, 2);
  release();
  h.collect();
  for (const word of [hidden, base, middle, view]) assert.equal(h.alive(word), false);
});

test('views reject mismatched specialization and use physical capacity for displacement', () => {
  const h = stress(), w = new World(h);
  h.scope(keep => {
    const x = keep(makeArray(w, [4], 'BIT', { initialElement: 2n, fillPointer: 0 }));
    assert.throws(() => makeArray(w, [1], 'T', { displacedTo: x }), /element types/);
    assert.throws(() => makeArray(w, [1], 'BIT', { offset: 0 }), /target/);
    assert.throws(() => makeArray(w, [3], 'BIT', { offset: 2, displacedTo: x }), /bounds/);
    assert.throws(() => makeArray(w, [1], 'BIT', { initialElement: 0n, displacedTo: x }), /initialize/);
    const view = makeArray(w, [2], 'BIT', { offset: 2, displacedTo: x });
    assert.equal(rowMajorRef(h, view, 1), 2n);
    rowMajorSet(h, view, 0, 0n);
    assert.equal(rowMajorRef(h, x, 2), 0n);
  });
});

test('row copies use matching direct leaf kinds and stay inside both payloads after relocation', () => {
  const h = stress();
  h.scope(keep => {
    const prefix = h.cons(0n, 0n);
    const dropPrefix = h.roots(() => [prefix]);
    const x = keep(h.string('α𐐀βγ')), y = keep(h.string('12345'));
    const bits = keep(h.bits('0101')), pair = keep(h.cons(0n, 2n));
    const before = h.describe().movedWords;
    dropPrefix();
    assert.ok(h.collect().movedWords > before);
    h.copyStorage(x, 1, y, 2, 2);
    assert.equal(h.text(y), '12𐐀β5');
    h.copyStorage(bits, 1, bits, 0, 3);
    assert.deepEqual([0, 1, 2, 3].map(i => h.get(bits, i)), [2n, 0n, 2n, 2n]);
    assert.throws(() => h.copyStorage(x, 0, bits, 0, 1), /matching array/);
    assert.throws(() => h.copyStorage(pair, 0, pair, 0, 2), /matching array/);
    assert.throws(() => h.copyStorage(x, -1, y, 0, 1), /bounds/);
    assert.throws(() => h.copyStorage(x, 3, y, 0, 2), /bounds/);
    assert.throws(() => h.copyStorage(x, 0, y, 4, 2), /bounds/);
    assert.throws(() => h.copyStorage(x, 0, y, 0, -1), /bounds/);
    h.verify();
  });
});
