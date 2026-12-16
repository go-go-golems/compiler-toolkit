import assert from 'node:assert/strict';
import { compiler, decode } from '@go-go-golems/ctk-scheme';
import { Heap, World } from '@go-go-golems/ctk-common-lisp';
import { primitives } from '../../../../../../apps/common-lisp/src/world/primitives.ts';

const world = new World(new Heap({ verify: true }));
const { heap, nil, t } = world;
const eq = primitives(world).get('EQ');
const baseline = heap.collect();
const [a, b, c] = heap.scope(keep => [0, 1, 2].map(() => keep(heap.filled('vector', 3, nil))));
heap.set(a, 2, c).set(b, 1, b).set(c, 0, a);
const release = heap.roots(() => [a]);
const held = heap.collect();
assert.equal(held.objects - baseline.objects, 2);
assert.equal(heap.alive(b), false);
assert.equal(eq([a, heap.get(heap.get(a, 2), 0)])[0], t);
assert.equal(eq([a, c])[0], nil);
release();
assert.equal(heap.collect().objects, baseline.objects);
console.log('CL', held.objects - baseline.objects, held.usedWords - baseline.usedWords);

const source = `
(import (scheme base) (ctk observe))
(define (build)
  (let ((a (make-vector 3 #f)) (b (make-vector 3 #f)) (c (make-vector 3 #f)))
    (vector-set! a 2 c)
    (vector-set! b 1 b)
    (vector-set! c 0 a)
    (vector a #f #f)))
(define (suspend) #t)
(let ((roots (build)))
  (observe! 0)
  (suspend)
  (observe! 1)
  (let* ((a (vector-ref roots 0)) (c (vector-ref a 2)))
    (and (eq? a (vector-ref c 0)) (not (eq? a c)))))`;
const stages = compiler(source, { heap: { stress: true } });
for (const policy of ['direct', 'checked']) {
  const events = [];
  const mod = new WebAssembly.Module(stages.get(policy).wasm());
  const { exports: vm } = new WebAssembly.Instance(mod, { scheme: {
    '%observe'(value) {
      events.push([decode(value), vm.__collections(), vm.__reclaimed(), vm.__copied()]);
      return value;
    },
  } });
  assert.equal(decode(vm.main()), true);
  assert.deepEqual(events.map(row => row[0]), [0, 1]);
  assert.ok(events[1][1] > events[0][1]);
  console.log('Scheme', policy, events);
}
