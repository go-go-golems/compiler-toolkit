// Correctness via cl/object-workloads. Only an isolated Gate timing request supplies a commit.
import assert from 'node:assert/strict';
import { Session } from '@go-go-golems/ctk-common-lisp';

const [, , commit, label] = process.argv;
const probe = !commit, pilot = label?.endsWith('-pilot');
const now = () => probe ? 0 : performance.now();
const policies = ['direct', 'last', 'two'];
const definitions = `
  (defclass low () ())
  (defclass high () ())
  (defclass current (low) ())
  (defparameter *low* (make-instance 'low))
  (defparameter *high* (make-instance 'high))
  (defparameter *current* (make-instance 'current))
  (defun settle () (slot-exists-p *current* 'unused))
  (defgeneric sample (row col))
  (defmethod sample ((row low) col) 3)
  (defmethod sample ((row high) col) 5)
  (defmethod sample ((row low) (col (eql :raw))) 7)
  (defmethod sample ((row low) (col (eql :costly)))
    (let ((result 0))
      (dotimes (j 8) (incf result (* j j)))
      result))
  (defgeneric single (x))
  (defmethod single (x) 3)
  (defgeneric combined (x) (:method-combination +))
  (defmethod combined + ((x low)) 3)
  (defmethod combined + (x) 5)
  (defgeneric population (x))
  (defmethod population (x) 1)`;

// The dense method set consists of the registered concrete condition
// types. It models dispatch to a handler with an unrelated default.
const population = [
  'ARITHMETIC-ERROR', 'CELL-ERROR', 'CONTROL-ERROR', 'DIVISION-BY-ZERO',
  'END-OF-FILE', 'FILE-ERROR', 'FLOATING-POINT-INEXACT', 'FLOATING-POINT-INVALID-OPERATION',
  'FLOATING-POINT-OVERFLOW', 'FLOATING-POINT-UNDERFLOW', 'PACKAGE-ERROR', 'PARSE-ERROR',
  'PRINT-NOT-READABLE', 'PROGRAM-ERROR', 'READER-ERROR', 'SERIOUS-CONDITION', 'SIMPLE-CONDITION',
  'SIMPLE-ERROR', 'SIMPLE-TYPE-ERROR', 'SIMPLE-WARNING', 'STORAGE-CONDITION', 'STREAM-ERROR',
  'STYLE-WARNING', 'TYPE-ERROR', 'UNBOUND-SLOT', 'UNBOUND-VARIABLE', 'UNDEFINED-FUNCTION', 'WARNING',
];
const handlers = population.map((name, i) => `(defmethod population ((x ${name})) ${i + 2})`).join('\n');

const cases = [
  ['single', '(single *low*)', 3],
  ['uniform', '(sample *low* :normal)', 3],
  ['dense', '(population *low*)', 1],
  ['alternating', '(sample (if (evenp i) *low* *high*) :normal)', 4],
  ['eql', '(sample *low* (if (evenp i) :normal :raw))', 5],
  ['edits', `(progn (if (evenp i) (defclass current (low) ()) (defclass current (high) ()))
                   (sample *current* :normal))`, 4],
  ['body', '(sample *low* :costly)', 140],
  ['combined', '(combined *low*)', 8],
];

const s = new Session();
const h = s.world.heap;
const driver = cases.map(([name, expr]) =>
  `(defun run-${name} (n)
      (let ((total 0)) (dotimes (i n total) (incf total ${expr}))))`).join('\n');
s.evaluate(definitions + '\n' + handlers + '\n' + driver, 'dispatch-input.lisp');
// The next function is a compiled entry. Do not time source reading or
// driver compilation. This ticket experiment invokes the session's machine
// directly to isolate object calls from file parsing and linking.
const runners = new Map(cases.map(([name]) => [name, s.world.intern('RUN-' + name.toUpperCase())]));
function measure(spec, policy, round, count) {
  const [name, , average] = spec;
  const fn = runners.get(name);
  const args = [h.integer(BigInt(count))];
  s.dispatch().policy(policy);
  const heap = h.collect();
  const before = s.describe();
  const start = now();
  const [answer] = s.machine.call(fn, args);
  const elapsed = now() - start;
  const after = s.describe(), lookup = after.dispatch;
  const checksum = Number(h.integerValue(answer));
  assert.equal(checksum, average * count, name);
  // Each redefinition dispatches MAKE-INSTANCES-OBSOLETE in addition to SAMPLE.
  const edits = name === 'edits' ? count : 0;
  assert.equal(lookup.hits + lookup.misses, count + edits, name);
  const retained = h.collect().usedWords - heap.usedWords;
  // A receiver used only for selection still holds its prior layout. A
  // slot lookup brings it up to date. Report the difference outside timing.
  if (edits) s.machine.call(s.world.intern('SETTLE'), []);
  const settled = edits ? h.collect().usedWords - heap.usedWords : retained;
  const row = { commit, name, policy, count, edits, round, checksum, elapsed,
    instructions: after.instructions - before.instructions,
    calls: after.calls - before.calls,
    allocations: after.heap.allocations - before.heap.allocations,
    collections: after.heap.collections - before.heap.collections,
    retainedWords: retained, settledWords: settled, ...lookup };
  if (round >= 0) console.log(JSON.stringify(row));
}

try {
  // One full byte of call indices, including each parity equally often.
  const size = 1 << 8;
  // For each row use enough sweeps of the byte domain that its faster
  // pilot policy would last as long as the slowest observed pilot case.
  // ceil(max(all elapsed) / min(case elapsed)), r7309 j7310.
  const sweeps = {"single":53,"uniform":49,"dense":48,"alternating":52,"eql":49,"edits":19,"body":11,"combined":32};
  // Cross every policy with each position and neighboring policy.
  const rounds = probe || pilot ? [policies] : policies.flatMap((_, i) => {
    const seq = policies.slice(i).concat(policies.slice(0, i));
    return [seq, seq.slice().reverse()];
  });
  for (const spec of cases) {
    if (!probe) for (const policy of policies) measure(spec, policy, -1, size);
    for (const [i, order] of rounds.entries())
      for (const policy of order) measure(spec, policy, i, probe ? 4 : pilot ? size : size * sweeps[spec[0]]);
  }
} finally { s.close(); }
