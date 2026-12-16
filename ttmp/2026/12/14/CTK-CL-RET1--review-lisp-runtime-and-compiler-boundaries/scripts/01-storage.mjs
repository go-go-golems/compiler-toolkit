import { Heap, World, Session, printer } from '@go-go-golems/ctk-common-lisp';
import assert from 'node:assert/strict';

const workloads = [
  ['direct', ['(flet ((next (x) (1+ x))) (next 4))'], ['5']],
  ['captured', ['(flet ((next (x) (1+ x))) (funcall (lambda () (next 4))))'], ['5']],
  ['escaped', ['(defparameter *next* (flet ((f (x) (1+ x))) (lambda () (f 4))))',
    '(funcall *next*)'], ['5']],
  ['recursive', ['(labels ((walk (n) (if (= n 0) 0 (1+ (walk (1- n)))))) (walk 4))'], ['4']],
  ['mutual', [`(labels ((odd (n) (if (= n 0) nil (even (1- n))))
    (even (n) (if (= n 0) t (odd (1- n))))) (values (odd 3) (even 4)))`], ['T', 'T']],
  ['mutation', ['(let ((x 1)) (funcall (lambda () (incf x))) x)'], ['2']],
  ['pending', ["(catch 'key (unwind-protect (throw 'key (values (list 1) 2)) (list 3)))"], ['(1)', '2']],
  ['counter', [
    '(defun make-counter (n) (lambda (&optional (step 1)) (incf n step)))',
    '(defparameter *old* (make-counter 10))',
    '(funcall *old*)',
    '(defun make-counter (n) (lambda (&optional (step 1)) (decf n step)))',
    '(values (funcall *old* 5) (funcall (make-counter 10) 5))',
  ], ['16', '5']],
];
console.log('policy workload answer cells allocations moves instructions calls depth remaining-pools');
for (const stress of [false, true]) {
  for (const [name, inputs, expected] of workloads) {
    const h = new Heap({stress, verify: true});
    const s = new Session(new World(h));
    const out = printer(s.world);
    const a = s.describe();
    let answer;
    for (const source of inputs) {
      const results = s.evaluate(source);
      h.collect();
      h.verify();
      answer = results.map(w => out.print(w));
      if (source === '(funcall *old*)') assert.deepEqual(answer, ['11']);
    }
    assert.deepEqual(answer, expected);
    const b = s.describe();
    s.evaluate('');
    h.collect();
    const pools = s.describe().programs;
    assert.equal(pools, name === 'escaped' ? 1 : name === 'counter' ? 2 : 0);
    console.log(stress ? 'stress' : 'ordinary', name, JSON.stringify(answer), b.cells - a.cells,
      b.heap.allocations - a.heap.allocations, b.heap.movedWords - a.heap.movedWords,
      b.instructions, b.calls, b.maximumDepth, pools);
  }
}
