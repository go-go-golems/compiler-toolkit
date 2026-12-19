import assert from 'node:assert/strict';
import { Heap, World } from '@go-go-golems/ctk-common-lisp';
import { NativeHeap, scanner } from '@go-go-golems/ctk-common-lisp/node-heap';

scanner();
for (const H of [Heap, NativeHeap]) {
  const heap = new H({initialWords:524288});
  let scans = 0, compacts = 0;
  const scan = heap.scan, compact = heap.compact.bind(heap);
  if (scan) heap.scan = graph => { ++scans; return scan(graph); };
  heap.compact = args => { ++compacts; return compact(args); };
  const world = new World(heap);
  assert.equal(world.heap, heap);
  heap.collect();
  heap.verify();
  assert.equal(compacts, heap.describe().collections);
  assert.equal(scans, H === NativeHeap ? compacts : 0);
  console.log(H.name, {scans, compacts, heap:heap.describe()});
}
