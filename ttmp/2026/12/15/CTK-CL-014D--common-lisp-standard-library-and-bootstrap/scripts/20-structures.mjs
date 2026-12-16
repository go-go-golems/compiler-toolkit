import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

// Evaluate one complete top-level form at a time. Only stable portable packets
// enter the comparison. Object sharing and identity are checked in Lisp.
const forms = [
  '(defvar *hits* 0)',
  '(defstruct point (x (incf *hits*)) (y 3 :read-only t))',
  '(defstruct (sample (:include point (x 7)) (:constructor at (x y &optional label))) (label 8))',
  '(let ((p (at 3 4))) (incf (point-x p)) (values (point-p p) (sample-p p) (point-x p) (sample-label p)))',
  "(subtypep 'sample 'point)",
  "(typep (at 1 2) 'structure-object)",
  '(let ((a (make-point :x nil))) (values (point-x a) *hits*))',
  '(let ((a (make-point)) (b (make-point))) (values (point-x a) (point-x b) *hits*))',
  '(let* ((a (at 3 4 (list :shared))) (b (copy-point a))) (values (eq a b) (eq (sample-label a) (sample-label b)) (type-of b)))',
  '(defstruct (boa (:constructor assemble (a &optional b (c 5) &rest d &key ((:other e)) &allow-other-keys &aux (f (+ a b)) (g nil)))) a (b 10) c d (e 12) f (g (incf *hits*)))',
  '(let ((q (assemble 1))) (values (boa-a q) (boa-b q) (boa-c q) (boa-d q) (boa-e q) (boa-f q) *hits*))',
  '(let ((q (assemble 1 2 3 :other 9 :extra 6))) (values (boa-d q) (boa-e q) (boa-f q)))',
  '(defstruct (marker (:type list) :named (:initial-offset 2)) x)',
  '(defstruct (extra (:include marker) (:type list) :named (:initial-offset 1)) y)',
  '(let ((a (make-extra :x 2 :y 3))) (setf (marker-x a) 4) (values a (marker-p a) (extra-p a) (extra-x a)))',
  '(defstruct (bits (:type (vector bit))) (head 0) (tail 1))',
  '(let ((v (make-bits))) (setf (bits-head v) 1) (values v (typep v (quote bit-vector))))',
  '(defstruct (node (:constructor build-node)) link data)',
  '(let ((n #1=#S(node :link #1# :data hi))) (values (eq n (node-link n)) (node-data n)))',
  '(let* ((n (build-node :data "Hi")) (r (read-from-string (prin1-to-string n)))) (values (equal n r) (equalp n r)))',
  '(let ((table (make-hash-table :test (quote equalp)))) (setf (gethash (build-node :data "Hi") table) 23) (gethash (build-node :data "HI") table))',
  '(defstruct (tagged (:print-object (lambda (o s) (write (tagged-id o) :stream s)))) id)',
  '(defstruct (child (:include tagged)) data)',
  '(prin1-to-string (make-child :id 19))',
];
const source = '(setq *print-pretty* nil)\n' + forms.map(form =>
  '(format t "~s~%" (multiple-value-list ' + form + '))').join('\n');
const reference = execFileSync('sbcl', ['--noinform', '--no-sysinit', '--no-userinit', '--disable-debugger', '--script'],
  { input: source, encoding: 'utf8' }).trim().split('\n');
console.log(JSON.stringify({ forms, reference }));
assert.equal(reference.length, forms.length);
await import('../../../../../../apps/common-lisp/test/structures.test.ts');

const { Session, printer } = await import('@go-go-golems/ctk-common-lisp');
const session = new Session(), show = printer(session.world);
try {
  const actual = forms.map((form, i) => {
    try {
      const packet = session.evaluate(form, 'structures-' + i + '.lisp');
      return '(' + packet.map(x => show.print(x)).join(' ') + ')';
    } catch (error) { return { form, error: error.message }; }
  });
  console.log(JSON.stringify({ actual }));
  assert.deepEqual(actual, reference);
} finally { session.close(); }
