import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { Heap, Session, World } from '@go-go-golems/ctk-common-lisp';

// A slot predicate is allowed to run Lisp. The reference may omit the
// optimization-dependent type check. Assert the two visible values in
// either case. An explicit initializer must execute on both engines.
const prologue = `
  (defvar *picked* nil)
  (defvar *ready* nil)
  (defvar *evaluations* 0)
  (defun ret-reorder ()
    (incf *evaluations*)
    (defclass ret-probe () (spare payload))
    (slot-value *picked* 'spare))
  (defun ret-accept (x)
    (when *ready* (setq *ready* nil) (ret-reorder))
    (consp x))
  (defun ret-init ()
    (ret-reorder)
    (list :changed))
`;
const cases = [
  ['type', '(payload :type (satisfies ret-accept))',
    "(setq *ready* t) (setf (slot-value *picked* 'payload) (list :changed))"],
  ['init', '(payload :initform (ret-init))',
    "(shared-initialize *picked* '(payload))"],
];
const expected = '(T (:CHANGED) T :UNTOUCHED)';
console.log(execFileSync('sbcl', ['--version'], { encoding: 'utf8' }).trim());
const observations = [];
for (const [name, declaration, action] of cases) {
  const source = prologue + `
    (defclass ret-probe () (${declaration} spare))
    (setq *picked* (allocate-instance (find-class 'ret-probe)))
    (setf (slot-value *picked* 'spare) :untouched)
    ${action}
    (let ((a (slot-boundp *picked* 'payload)) (b (slot-boundp *picked* 'spare)))
      (write-line (write-to-string (list a (and a (slot-value *picked* 'payload))
                                         b (and b (slot-value *picked* 'spare))))))
    (write-line (write-to-string *evaluations*))
  `;
  const [ref, invoked] = execFileSync('sbcl', ['--noinform', '--no-sysinit', '--no-userinit', '--disable-debugger', '--script'],
    { input: source, encoding: 'utf8' }).trim().split('\n');
  console.log(name, 'SBCL', ref, 'callbacks', invoked);
  const chunks = [];
  const s = new Session(new World(new Heap({ stress: true, verify: true }))).output(part => chunks.push(part));
  try { s.evaluate(source, 'reentrant-slot.lisp'); } finally { s.close(); }
  const [actual, count] = chunks.join('').trim().split('\n');
  console.log(name, 'CTK', actual, 'callbacks', count);
  observations.push({ name, ref, actual, count, invoked });
}
for (const { name, ref, actual, count, invoked } of observations) {
  if (name === 'init') assert.equal(invoked, '1', name);
  // SBCL 2.2.9 also overwrites SPARE during the explicit initializer. The
  // reference records an observation, the target invariant decides CTK.
  if (ref !== expected) {
    assert.equal(name, 'init');
    assert.equal(ref, '(NIL NIL T (:CHANGED))');
    console.log('SBCL initializer retained the old offset. CTK must preserve SPARE.');
  }
  assert.equal(actual, expected, name);
  assert.equal(count, '1', name);
}
