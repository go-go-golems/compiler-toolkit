// Without an explicit timing commit, check only semantic results and counters via Gate.
import { Session } from '@go-go-golems/ctk-common-lisp';
import assert from 'node:assert/strict';

const [, , commit, label] = process.argv;
const clock = commit ? () => performance.now() : () => 0;
const prologue = `
  (defclass low () ())
  (defclass high () ())
  (defclass anchor (low high) ())
  (defclass receiver (anchor) ())
  (defclass neighbor (low high) ())
  (defparameter *obj* (make-instance 'receiver))
  (defgeneric value-of (x))
  (defmethod value-of ((x low)) 3)
  (defmethod value-of ((x high)) 5)
  (defgeneric score (x) (:method-combination +))
  (defmethod score + ((x low)) 3)
  (defmethod score + ((x high)) 5)
  (defun touch () (slot-exists-p *obj* 'flag))
`;

// One step reverses ancestry or changes a field. Repeating the opposite
// step makes the next run start with the original precedence.
const cases = [
  ['ordinary', '', '(value-of *obj*)', 3],
  ['combined', '', '(score *obj*)', 8],
  ['unrelated', '(if (evenp i) (defclass neighbor (high low) ()) (defclass neighbor (low high) ()))', '(score *obj*)', 8],
  ['layout', '(if (evenp i) (defclass receiver (anchor) (flag)) (defclass receiver (anchor) ()))', '(score *obj*)', 8],
  ['ancestor', '(if (evenp i) (defclass anchor (high low) ()) (defclass anchor (low high) ()))', '(value-of *obj*)', 4],
  ['ancestor-plan', '(if (evenp i) (defclass anchor (high low) ()) (defclass anchor (low high) ()))', '(score *obj*)', 8],
];
const source = prologue + cases.map(([name, edit, call]) =>
  `(defun run-${name} (n) (let ((sum 0)) (dotimes (i n sum) ${edit} (incf sum ${call}))))`).join('\n');

const session = new Session();
const { world, machine } = session, { heap } = world;
const results = [];
try {
  session.evaluate(source, 'ret4-dispatch.lisp');
  const settle = world.intern('TOUCH');
  const entries = cases.map(([name]) => world.intern('RUN-' + name.toUpperCase()));
  function measure(i, mode, round, n) {
    const [name, edit, , expected] = cases[i];
    const args = [heap.integer(BigInt(n))];
    session.dispatch().policy(mode);
    const baseline = heap.collect();
    const before = session.describe();
    const start = clock();
    const [value] = machine.call(entries[i], args);
    const elapsed = clock() - start, after = session.describe(), d = after.dispatch;
    assert.equal(heap.integerValue(value), BigInt(n * expected), name);
    // Revising the ancestor also revises the subclass. Each revision invokes
    // MAKE-INSTANCES-OBSOLETE for that class, separately from the request.
    assert.equal(d.misses + d.hits, n * (!edit ? 1 : name.startsWith('ancestor') ? 3 : 2), name);
    if (mode === 'direct') assert.equal(d.hits, 0);
    const retained = heap.collect().usedWords - baseline.usedWords;
    const t = clock();
    machine.call(settle, []);
    const settleMs = clock() - t;
    const settled = heap.collect().usedWords - baseline.usedWords;
    const row = { commit, label, name, round, n, ...d, checksum: Number(heap.integerValue(value)), elapsed, settleMs,
      instructions: after.instructions - before.instructions,
      allocations: after.heap.allocations - before.heap.allocations,
      collections: after.heap.collections - before.heap.collections,
      retainedWords: retained, settledWords: settled };
    if (round >= 0) results.push(row);
  }
  if (!commit) {
    // Two pairs cover the initial choice, its inverse and both repetitions.
    for (const mode of ['direct', 'two']) for (const i of cases.keys()) measure(i, mode, 0, 4);
  } else {
    // Use the calibrated CL-015 counts for the matching operations so
    // comparisons span the same amount of work. Each order occurs twice.
    const sweep = [...cases.keys()], reverse = sweep.slice().reverse();
    for (const i of sweep) measure(i, 'two', -1, 256);
    for (const [round, order] of [sweep, reverse, reverse, sweep].entries())
      for (const i of order) measure(i, 'two', round, i === 0 ? 12544 : i === 1 ? 8192 : 4864);
  }
  for (const record of results) console.log(JSON.stringify(record));
} finally { session.close(); }
