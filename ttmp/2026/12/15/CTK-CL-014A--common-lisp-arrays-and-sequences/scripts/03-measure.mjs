// Submit through tools/bench/uu.sh with 91-array-timing linked.
import assert from 'node:assert/strict';
import { World } from '@go-go-golems/ctk-common-lisp';
import { arrayInfo, makeArray, rowMajorRef } from '../../../../../../apps/common-lisp/src/world/arrays.ts';
import { primitives } from '../../../../../../apps/common-lisp/src/world/primitives.ts';

const commit = process.argv[2];
// Compare a vector spanning the standard minimum dimension limit, then
// repeat that many scans. All timings use identical tagged contents.
const count = 1024, checksum = count * (count - 1) / 2;
function measure(name) {
  const w = new World(), h = w.heap;
  const push = primitives(w).get('VECTOR-PUSH-EXTEND');
  let array = makeArray(w, [0], 'T', { adjustable: true, fillPointer: 0 });
  const args = [0n, array];
  if (name === 'unit') args.push(h.integer(1n));
  const read = name.startsWith('read');
  let copied = 0, capacity = 0, sum = 0;
  const release = h.roots(() => [array]);
  let start = performance.now();
  for (let i = 0; i < count; i++) {
    args[0] = h.integer(BigInt(i));
    if (i === capacity) copied += i;
    assert.equal(push(args)[0], args[0]);
    if (i === capacity) capacity = arrayInfo(h, array).totalSize;
  }
  let ms = performance.now() - start;
  if (read) {
    if (name === 'read-view') {
      array = makeArray(w, [count], 'T', { displacedTo: array });
      array = makeArray(w, [count], 'T', { displacedTo: array });
    }
    h.collect();
    start = performance.now();
  }
  const passes = read ? count : 1;
  for (let j = 0; j < passes; j++) for (let i = 0; i < count; i++)
    sum += Number(h.integerValue(rowMajorRef(h, array, i)));
  if (read) ms = performance.now() - start;
  release();
  assert.equal(sum, passes * checksum);
  return { name, commit, count: passes * count, sum, copied, capacity, ms };
}
const order = ['unit', 'geometric', 'read-owner', 'read-view'];
const reverse = order.slice().reverse();
for (const key of order) measure(key);
for (const repeat of [order, reverse, order, reverse])
  for (const key of repeat) console.log(JSON.stringify(measure(key)));
