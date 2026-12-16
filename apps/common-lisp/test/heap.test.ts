import assert from 'node:assert/strict';
import test from 'node:test';
import { Heap } from '../src/world/heap.ts';
import { NativeHeap } from '@go-go-golems/ctk-common-lisp/node-heap';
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

for (const H of [Heap, NativeHeap]) test(H.name + ' a raw limb identical to a live handle neither marks it nor becomes a tagged field', () => {
  const h = new H({ initialWords: 6, verify: true });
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

for (const H of [Heap, NativeHeap]) test(H.name + ' all directed graphs on three vertices retain exactly the reachable vertices', () => {
  // Three is the smallest graph allowing a two-edge path through distinct
  // vertices. Encode each possible row as a 3-bit subset. Every shortest
  // simple path has length at most two, so two expansions suffice.
  for (let graph = 0; graph < 1 << 9; graph++) {
    const rows = [graph & 7, (graph >> 3) & 7, (graph >> 6) & 7];
    const expand = (mask: number) =>
      rows.reduce((out, row, i) => mask & (1 << i) ? out | row : out, mask);
    for (let roots = 0; roots < 8; roots++) {
      const h = new H({ initialWords: 3 * 4, verify: true });
      const objects = rows.map(() => h.allocate('vector', [nil, nil, nil]));
      for (const [i, row] of rows.entries()) {
        for (const [j, target] of objects.entries()) if (row & (1 << j)) h.set(objects[i], j, target);
      }
      const expected = expand(expand(roots));
      h.roots(() => objects.filter((_, i) => roots & (1 << i)));
      const stats = h.collect();
      const at = 'graph ' + graph + ', roots ' + roots;
      let count = 0;
      for (const [i, object] of objects.entries()) {
        if (!(expected & (1 << i))) {
          assert.throws(() => h.kind(object), /unknown heap handle/, at);
          continue;
        }
        count++;
        for (const [j, target] of objects.entries())
          assert.equal(h.get(object, j), rows[i] & (1 << j) ? target : nil, at);
      }
      assert.equal(stats.objects, count, at);
      assert.equal(stats.usedWords, 4 * count, at);
    }
  }
});

for (const H of [Heap, NativeHeap]) test(H.name + ' a deep list spanning the unsigned 16-bit domain is traced iteratively', () => {
  const h = new H();
  let root = nil;
  const size = 1 << 16;
  for (let i = 0; i < size; i++) root = h.cons(h.integer(BigInt(i)), root);
  h.roots(() => [root]);
  assert.equal(h.collect().objects, size);
  for (let i = size - 1; i >= 0; i--) {
    assert.equal(h.get(root, 0), h.integer(BigInt(i)));
    root = h.get(root, 1);
  }
  assert.equal(root, nil);
  assert.equal(h.collect().usedWords, 0);
});

test('replacing a byte table with a list under three different collection schedules', t => {
  // One cell per byte, then a pair per byte. Drop each old cell immediately
  // before appending the corresponding pair. No unbounded workload parameter.
  const n = 1 << 8;
  for (const [schedule, capacity] of [['defer', 5 * n], ['bounded', 3 * n], ['stress', 3 * n]] as const) {
    const h = new Heap({ stress: schedule === 'stress', initialWords: capacity, maxWords: capacity });
    const pending: Word[] = [];
    let list = nil;
    h.roots(function* () { yield list; yield* pending; });
    for (let i = 0; i < n; i++) pending.push(h.allocate('cell', [h.integer(BigInt(i))]));
    while (pending.length) list = h.cons(h.get(pending.shift()!, 0), list);
    const stats = h.collect();
    t.diagnostic(schedule + ' ' + JSON.stringify(stats));
    assert.equal(stats.usedWords, 3 * n);
    assert.equal(stats.reclaimedWords, 2 * n);
    for (let i = n - 1; i >= 0; i--) {
      assert.equal(h.integerValue(h.get(list, 0)), BigInt(i));
      list = h.get(list, 1);
    }
    assert.equal(list, nil);
  }
});

for (const H of [Heap, NativeHeap]) test(H.name + ' verification detects a stale external root and stress exposes an unprotected argument', () => {
  const h = new H({ stress: true, verify: true });
  const lost = h.string('left');
  const next = h.string('right');
  assert.throws(() => h.cons(lost, next), /unknown heap handle/);
  const detach = h.roots(() => [lost]);
  assert.throws(() => h.verify(), /unknown heap handle/);
  detach();
  h.verify();
});

test('a VM can prune external code only when the last closure releases its shared vector', () => {
  const h = new Heap({ stress: true, verify: true });
  const active = new Set<Word>();
  h.roots(() => active);
  const key = h.allocate('vector', [h.string('literal')]);
  active.add(h.allocate('closure', [0n, key]));
  active.add(h.allocate('closure', [2n, key]));
  const before = h.describe();
  assert.equal(h.alive(key), true);
  assert.equal(h.alive(nil), false);
  assert.equal(h.alive(0n), false);
  assert.equal(h.alive(h.character('x')), false);
  assert.equal(new Heap().alive(key), false);
  assert.deepEqual(h.describe(), before);
  const [first] = active;
  active.delete(first);
  h.collect();
  assert.equal(h.alive(first), false);
  assert.equal(h.alive(key), true);
  assert.equal(h.text(h.get(key, 0)), 'literal');
  active.clear();
  assert.equal(h.alive(key), true);
  h.collect();
  assert.equal(h.alive(key), false);
});

test('a dense live set leaves allocation room after pressure with an explicit ceiling', () => {
  for (const limit of [8, 12, 16]) {
    const h = new Heap({ initialWords: 8, maxWords: limit, verify: true });
    const kept = h.allocate('vector', [nil, nil, nil, nil, nil]); // six of eight words live
    const release = h.roots(() => [kept]);
    h.allocate('cell', [nil]);
    h.allocate('cell', [nil]); // exactly enough would be recovered for just one cell
    const first = h.describe();
    assert.equal(first.collections, 1);
    assert.equal(first.reclaimedWords, 2);
    assert(first.capacityWords <= limit);
    if (limit > 8) {
      h.allocate('cell', [nil]);
      assert.equal(h.describe().collections, first.collections);
    }
    assert.equal(h.length(kept), 5);
    release();
  }
});

test('one pending pair fits the allowance but an additional header crosses the hard limit', () => {
  const pairWords = 3, header = 1;
  const maxWords = 2 * pairWords + header;
  const h = new Heap({ initialWords: maxWords, maxWords, verify: true });
  const refusal = Error('normal limit');
  const guard = h.reservation(pairWords, refusal);
  guard.enter();
  h.scope(keep => {
    const v = h.allocate('vector', []);
    const pair = keep(h.cons(v, v));
    const full = h.describe();
    assert.equal(full.usedWords, maxWords - pairWords);
    assert.throws(() => h.allocate('vector', []), error => error === refusal);
    assert.equal(h.describe().collections, full.collections + 1);
    assert.equal(h.describe().allocations, full.allocations);
    const emergency = keep(h.cons(pair, nil));
    assert.equal(h.describe().usedWords, maxWords);
    assert.throws(() => h.allocate('vector', []), /heap word limit exceeded/);
    assert.equal(h.get(h.get(emergency, 0), 1), v);
    h.verify();
  });
  guard.leave();
  assert.equal(h.collect().usedWords, 0);
  h.filled('vector', maxWords - header, nil);
  assert.equal(h.describe().usedWords, maxWords);
});

for (const H of [Heap, NativeHeap]) test(H.name + ' ordinary quota collection protects repeated initial values and weak arguments in flight', () => {
  // Four occupied words plus two more exceed the ordinary five-word limit.
  // Only the three-word dead pair is collectible while building the result.
  for (const kind of ['vector', 'weak', 'cell'] as const) {
    const h = new H({ initialWords: 8, maxWords: 8, verify: true });
    const guard = h.reservation(3, Error('unexpected pressure'));
    guard.enter();
    h.cons(nil, nil);
    const value = h.allocate('vector', []);
    const object = kind === 'vector' ? h.filled(kind, 1, value) : h.allocate(kind, [value]);
    assert.equal(h.describe().reclaimedWords, 3);
    assert.equal(h.get(object, 0), value);
    assert.equal(h.length(value), 0);
    h.verify();
    guard.leave();
  }
});

for (const H of [Heap, NativeHeap]) test(H.name + ' a selected continuation can allocate before a second independent reservation is armed', () => {
  const pairWords = 3, maxWords = pairWords * 3;
  const h = new H({ maxWords, verify: true });
  const refusal = Error('normal limit');
  const guard = h.reservation(pairWords, refusal);
  guard.enter();
  const pad = h.filled('vector', 2 * pairWords - 1, nil);
  const drop = h.roots(() => [pad]);
  assert.throws(() => h.allocate('vector', []), error => error === refusal);
  guard.delivered();
  const selected = h.cons(nil, nil);
  assert.equal(h.describe().usedWords, maxWords);
  drop();
  // The pending argument is the last owner of selected. After collection
  // exactly two pairs fit. The larger request must be checked afresh.
  assert.throws(() => h.filled('vector', pairWords, selected), error => error === refusal);
  assert.equal(h.describe().usedWords, pairWords);
  assert.equal(h.get(selected, 0), nil);
  guard.leave();
});

test('a prepared reservation is passive between drives and only its owner can release it', () => {
  const pairWords = 3, maxWords = 2 * pairWords;
  const h = new Heap({ maxWords, verify: true });
  const refusal = Error('ordinary limit');
  const guard = h.reservation(pairWords, refusal);
  const other = h.reservation(pairWords, Error('unrelated'));
  const fill = () => h.filled('vector', maxWords - 1, nil);
  function drive() {
    guard.enter();
    assert.throws(() => other.enter(), /heap reservation already active/);
    other.leave();
    assert.throws(fill, e => e === refusal);
    fill(); // During delivery only the hard limit applies.
    guard.leave();
  }
  fill(); // Before the first drive the host has the full heap.
  drive();
  fill();
  drive(); // The previous drive ended during delivery. Start armed again.
  fill();
  h.verify();
});

for (const H of [Heap, NativeHeap]) test(H.name + ' compaction preserves sparse world identities and rejects an alias with equal folded halves', () => {
  const h = new H({ verify: true }), other = new H({ verify: true });
  const keep: Word[] = [];
  h.roots(() => keep);
  // Use every possible byte length, including empty storage. Another heap
  // interleaves identities. Each successive vector is one word longer.
  for (let n = 0; n < 1 << 8; n++) {
    const foreign = other.allocate('vector', []);
    const w = h.filled('vector', n, h.integer(BigInt(n)));
    keep.push(w);
    const alias = w ^ (1n << 4n) ^ (1n << 36n);
    for (const x of [foreign, alias]) {
      assert.equal(h.alive(x), false);
      assert.throws(() => h.length(x), /unknown heap handle/);
    }
  }
  while (keep.length) {
    const dead = keep.splice(Math.floor(keep.length / 2));
    h.collect();
    for (const w of dead) assert.equal(h.alive(w), false);
    keep.forEach((w, i) => {
      assert.equal(h.length(w), i);
      if (i) assert.equal(h.get(w, i - 1), h.integer(BigInt(i)));
    });
  }
  // A new allocation after a completely empty population remains independent.
  assert.equal(h.length(h.allocate('vector', [])), 0);
});

for (const H of [Heap, NativeHeap]) test(H.name + ' a failed trace cannot contaminate retries, image reachability or weak cleanup', () => {
  const h = new H({ initialWords: 16, verify: true });
  const symbol = 5n; // Symbol tag, distinct from NIL.
  h.allocate('cell', [nil]);
  const earlier = h.allocate('weak', [nil]);
  const pair = h.cons(symbol, nil);
  const later = h.allocate('weak', [pair]);
  h.set(earlier, 0, pair);
  let fail = true;
  const retired: Word[] = [];
  h.attach(symbol, function* () {
    yield pair;
    if (fail) throw Error('interrupted side traversal');
  }, () => retired.push(symbol));
  h.attach(pair, () => [symbol], () => retired.push(pair));
  const remove = h.worldRoots(() => [symbol]);
  h.roots(() => [earlier, later]);
  assert.throws(() => h.collect(), /interrupted side traversal/);
  assert.equal(retired.length, 0);
  fail = false;
  const live = h.imageLiveness();
  assert.ok(live(pair));
  assert.equal(live(earlier), false);
  assert.equal(h.collect().objects, 3);
  assert.equal(h.get(earlier, 0), pair);
  assert.equal(h.get(later, 0), pair);
  remove();
  assert.equal(h.imageLiveness()(pair), false);
  assert.equal(h.collect().objects, 2);
  assert.ok(live(pair)); // The original snapshot retained membership, not ownership.
  assert.equal(h.alive(pair), false);
  assert.equal(h.get(earlier, 0), nil);
  assert.equal(h.get(later, 0), nil);
  h.collect();
  assert.deepEqual(new Set(retired), new Set([pair, symbol]));
  assert.equal(retired.length, 2);
});
