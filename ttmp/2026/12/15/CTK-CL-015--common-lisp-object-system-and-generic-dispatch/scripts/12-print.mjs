import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { Session, printer } from '@go-go-golems/ctk-common-lisp';

const setup = `(defclass frame () ((value :initarg :value :accessor frame-value)))
  (defmethod print-object ((o frame) stream)
    (write-string (if *print-escape* "<" "[") stream)
    (write (frame-value o) :stream stream)
    (write-string (if *print-escape* ">" "]") stream)
    o)
  (defmethod describe-object ((o frame) stream)
    (format stream "value=~S" (frame-value o))
    (values :ignored 7))
  (defvar *frame* (make-instance 'frame :value :ok))`;
const forms = [
  "(typep #'print-object 'generic-function)",
  "(typep #'describe-object 'generic-function)",
  "(not (null (find-method #'print-object nil (list (find-class 'standard-object) (find-class 't)))))",
  "(not (null (find-method #'print-object nil (list (find-class 'structure-object) (find-class 't)))))",
  '(prin1-to-string *frame*)',
  '(princ-to-string *frame*)',
  '(format nil "~S / ~A / ~W" *frame* *frame* *frame*)',
  '(write-to-string (list *frame* *frame*) :circle t)',
  '(let ((o (make-instance \'frame))) (setf (frame-value o) o) (write-to-string o :circle t))',
  '(let ((s (make-string-output-stream))) (values (eq *frame* (write *frame* :stream s)) (get-output-stream-string s)))',
  '(let ((s (make-string-output-stream))) (values (multiple-value-list (describe *frame* s)) (get-output-stream-string s)))',
];
const source = '(setq *print-pretty* nil)\n' + setup + '\n' +
  forms.map(f => '(format t "~s~%" (multiple-value-list ' + f + '))').join('\n');
const reference = execFileSync('sbcl', ['--noinform', '--no-userinit', '--no-sysinit', '--disable-debugger', '--script'],
  { input: source, encoding: 'utf8' }).trimEnd().split('\n');
console.log('REFERENCE', JSON.stringify(reference));
assert.equal(reference.length, forms.length);
const session = new Session(), show = printer(session.world);
try {
  session.evaluate(setup);
  const actual = forms.map(f => {
    session.world.heap.collect();
    return '(' + session.evaluate(f).map(x => show.print(x)).join(' ') + ')';
  });
  console.log('ACTUAL', JSON.stringify(actual));
  assert.deepEqual(actual, reference);
} finally { session.close(); }

await import('../../../../../../apps/common-lisp/test/printing.test.ts');
await import('../../../../../../apps/common-lisp/test/format.test.ts');
await import('../../../../../../apps/common-lisp/test/recovery.test.ts');
