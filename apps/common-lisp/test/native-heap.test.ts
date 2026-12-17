import assert from 'node:assert/strict';
import test from 'node:test';
import { mid } from '@go-go-golems/ctk-mid';
import { nativeWindow } from '@go-go-golems/ctk-run/window';
import { Heap, Session, World, native, type Word } from '../src/index.ts';
import { NativeHeap, scanner } from '../src/node-heap.ts';

const nil = 1n;
test('Node scan checks borrowed views, exact headers, slots and bounds before use', () => {
  const scan = scanner();
  const arena = BigInt64Array.of(19n, 19n), starts = Float64Array.of(0, 2);
  const types = Uint8Array.of(0), buckets = Uint32Array.of(1, 1);
  const strong = Uint8Array.of(1), symbols = new BigInt64Array(0);
  const watch = Uint8Array.of(0), slots = Uint8Array.of(1), queue = Uint32Array.of(0, 1, 0);
  const run = (ranges = starts, visited: Uint8Array = slots) =>
    scan(arena, ranges, types, buckets, strong, symbols, watch, visited, queue);
  assert.throws(() => run(starts, new Uint8Array(new SharedArrayBuffer(1))), /view/);
  run();
  assert.deepEqual([...queue], [1, 1, 0]);
  queue[0] = 0;
  assert.throws(() => run(starts.subarray(1)), /extent/);
  assert.throws(() => run(starts, types), /aliased/);
  for (const bad of [-1, NaN, 0.5, 3, Infinity]) {
    assert.throws(() => run(Float64Array.of(0, bad)), /bounds/);
  }
  queue[1] = 2;
  assert.throws(() => run(), /frontier/);
  queue[1] = 1;
  queue[2] = 1;
  assert.throws(() => run(), /slot/);
  queue[2] = 0;
  buckets.fill(2);
  assert.throws(() => run(), /index/);
  buckets.fill(1);
  // All buckets hit a different header. The lookup still terminates.
  arena[1] = 19n ^ (1n << 4n) ^ (1n << 36n);
  assert.throws(() => run(), /unknown heap handle/);
});

for (const H of [Heap, NativeHeap]) {
  test(H.name + ' observes owners before children and marks each cycle once', () => {
    const h = new H({ initialWords: 32, verify: true });
    const a = h.allocate('weak', [nil]), s = 5n, t = 9n;
    const live = h.cons(s, t);
    const dead = h.cons(nil, nil);
    const weak = h.allocate('weak', [dead]);
    const cell = h.allocate('cell', [live]);
    h.set(a, 0, cell);
    const calls: Word[] = [], retired: Word[] = [];
    for (const [w, edges] of [[live, [cell]], [s, [cell]], [cell, [s]], [t, [s]], [dead, [dead]]] as const) {
      h.attach(w, () => { calls.push(w); return edges; }, () => retired.push(w));
    }
    const release = h.worldRoots(() => [live, a, weak]);
    h.collect();
    assert.deepEqual(calls, [live, cell, s, t]);
    assert.deepEqual(retired, [dead]);
    assert.equal(h.get(a, 0), cell);
    assert.equal(h.get(weak, 0), nil);
    const snapshot = h.imageLiveness();
    release();
    assert.equal(h.collect().objects, 0);
    assert.equal(snapshot(live), true);
    assert.equal(retired.length, 5);
    assert.equal(new Set(retired).size, 5);
    assert.throws(() => h.get(live, 0), /unknown heap handle/);
    assert.throws(() => h.attach(live, () => []), /unknown heap handle/);
  });

  test(H.name + ' generated list and cell construction publishes all valid fields together', () => {
    const p = mid.program({ mems: [{ limits: { min:1, max:1 } }] });
    const f = p.declare('list', [], []);
    p.exportFunction('list', f);
    p.define(f, b => {
      const base = b['i32.const'](0);
      const lane = (index: number) => ({ offset: 8 * index, align: 3 });
      // Construct (42 . (21 . NIL)) by referring to the earlier reserved handle.
      b['i64.store'](base, b['i64.const'](42n), lane(1));
      b['i64.store'](base, b['i64.const'](nil), lane(2));
      b['i64.store'](base, b['i64.const'](84n), lane(4));
      b['i64.store'](base, b['i64.load'](base, lane(0)), lane(5));
      b.ret();
    });
    const image = nativeWindow(p.finish(), [6]);
    const h = new H({ initialWords: 8, maxWords: 8, verify:true });
    try {
      const values = new BigInt64Array(6);
      const list = h.construct('pair', 2, values, frame => image.invoke(0,frame))!;
      const owner = h.construct('cell', 1, values, frame => { frame[1] = list; })!;
      h.roots(() => [owner]);
      assert.equal(h.collect().usedWords, 8);
      assert.equal(h.get(owner, 0), list);
      assert.equal(h.integerValue(h.get(list, 0)), 42n);
      const next = h.get(list, 1);
      assert.equal(h.integerValue(h.get(next, 0)), 21n);
      assert.equal(h.get(next, 1), nil);
      assert.equal(h.construct('cell', 1, values, () => assert.fail()), undefined);
    } finally { image.close(); }
  });
}

test('unpublished construction guards pressure, malformed output and callback reentry', () => {
  const h = new Heap({ initialWords: 6, maxWords: 6 });
  const values = new BigInt64Array(6);
  const shared = new BigInt64Array(new SharedArrayBuffer(values.byteLength));
  assert.throws(() => h.construct('pair', 2, shared, () => {}), /window/);
  assert.throws(() => h.construct('pair', 2, values.subarray(1), () => {}), /window/);
  assert.throws(() => h.construct('pair', 2, values, b => { b[3] = nil; }), /header/);
  assert.throws(() => h.construct('pair', 2, values, b => { b[1] = b[3]; }), /edge/);
  values.fill(nil);
  assert.throws(() => h.construct('pair', 2, values, b => { b[5] = b[0] ^ 4n; }), /edge/);
  assert.throws(() => h.construct('pair', 2, values, () => h.collect()), /in progress/);
  assert.throws(() => h.construct('pair', 2, values, () => h.cons(nil,nil)), /in progress/);
  assert.throws(() => h.construct('pair', 2, values, () => h.imageLiveness()), /in progress/);
  assert.equal(h.describe().allocations, 0);
  assert.equal(h.alive(values[0]), false);
  const reserve = h.reservation(3, Error('test reserve'));
  reserve.enter();
  assert.equal(h.construct('pair', 2, values, () => assert.fail()), undefined);
  reserve.leave();
  const stress = new Heap({ initialWords: 6, stress:true });
  assert.equal(stress.construct('pair', 2, values, () => assert.fail()), undefined);
});

for (const code of [false,true]) {
  test('Node trace preserves a Session with live closures, pending cleanup and callbacks, native=' + code, () => {
    const s = new Session(new World(new NativeHeap({ verify: true })));
    const h = s.world.heap;
    let stops = 0;
    if (code) s.use(native(nativeWindow).observe(() => {
      if (!stops++) h.collect();
    }));
    try {
      s.platform().install(s.world.intern('SWEEP'), 0, () => { h.collect(); return []; });
      const [fn] = s.evaluate('(let ((x (list 20 22))) (lambda () (unwind-protect (apply #\'+ x) (sweep))))');
      const keep = s.world.retain(fn);
      h.collect();
      assert.deepEqual(s.call(fn), [h.integer(42n)]);
      if (code) assert.ok(stops > 0);
      keep.release();
      h.verify();
    } finally { s.close(); }
  });
}
