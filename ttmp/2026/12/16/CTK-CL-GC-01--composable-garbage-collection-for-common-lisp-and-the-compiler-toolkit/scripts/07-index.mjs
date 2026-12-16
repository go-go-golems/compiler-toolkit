// An index-only experiment. Never mutate the production trace. A scratch
// view of the active arrays lets us use the actual Heap.bucket algorithm.
import assert from 'node:assert/strict';
import { Heap } from '@go-go-golems/ctk-common-lisp';

export function collision() {
  const h = new Heap();
  const view = {buckets:new Uint32Array(4), starts:new Float64Array([0,3,6])};
  const locate = h.bucket.bind(view);
  // Two records at the current maximum load factor. Choose the last
  // home bucket so a colliding insertion must cross the end of the table.
  const keys = h.scope(keep => {
    const keys = [];
    while (keys.length < 2) {
      const w = keep(h.cons(1n,1n));
      if (locate(w) === view.buckets.length-1) keys.push(w);
    }
    return keys;
  });
  const [a,b] = keys;
  view.arena = BigInt64Array.of(a,1n,1n,b,1n,1n);
  view.buckets[locate(a)] = 1;
  view.buckets[locate(b)] = 2;
  assert.equal(locate(b),0);
  view.buckets[locate(a)] = 0;
  assert.equal(view.buckets[locate(b)],0); // forward deletion hid b
  view.buckets[locate(a)] = 1;
  view.buckets[locate(b)] = 0;
  assert.equal(view.buckets[locate(a)],1);
  view.buckets[locate(a)] = 0;
  assert(view.buckets.every(x=>x===0));
  console.log('COLLISION wraparound, forward deletion hid a key, reverse deletion preserved lookup');
}

// Test whether compaction of an allocation-order suffix alone can leave
// every old index entry valid. The full mark is only a choice of subset.
// This verifies index membership, not old liveness or edge completeness.
export function replay(heap, graph, old, marked) {
  const n = graph.types.length;
  const starts = graph.starts.slice();
  const buckets = graph.buckets.slice();
  const arena = graph.arena.slice(0,starts[n]);
  const bucket = heap.bucket.bind({starts,buckets,arena});
  const handle = i => graph.arena[graph.starts[i]];
  let cleared = 0;
  for (let i=n-1; i>=old; --i) {
    const b = bucket(handle(i));
    assert.equal(buckets[b],i+1);
    buckets[b] = 0;
    ++cleared;
  }
  let keep = old, write = starts[old];
  for (let i=old; i<n; ++i) {
    if (!marked.slots[i]) continue;
    const begin = graph.starts[i], end = graph.starts[i+1];
    arena.copyWithin(write, begin, end);
    starts[keep] = write;
    const b = bucket(handle(i));
    assert.equal(buckets[b],0);
    buckets[b] = ++keep;
    write += end - begin;
  }
  starts[keep] = write;
  let ordinal = 0;
  for (let i=0; i<n; ++i) {
    const key = handle(i), slot = buckets[bucket(key)];
    if (i<old || marked.slots[i]) {
      assert.equal(slot,++ordinal);
      assert.equal(arena[starts[slot-1]],key);
      assert.equal(starts[slot]-starts[slot-1],graph.starts[i+1]-graph.starts[i]);
      if (i<old) assert.equal(starts[slot-1],graph.starts[i]);
    } else assert.equal(slot,0);
  }
  assert.equal(keep,ordinal);
  return {cleared, inserted:keep-old, keptPrefix:old, checked:n};
}
