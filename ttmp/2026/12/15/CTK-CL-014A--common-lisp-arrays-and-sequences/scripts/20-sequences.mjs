import '../../../../../../apps/common-lisp/test/sequences.test.ts';
import { Heap, World, Session, printer } from '@go-go-golems/ctk-common-lisp';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

const forms = [
  "(let ((log nil)) (values (reduce (lambda (a b) (push (list a b) log) (- a b)) #(1 2 3) :from-end t :key (lambda (x) (push x log) x) :initial-value 4) log))",
  "(let ((log nil)) (values (reduce #'+ '(1) :key (lambda (x) (push x log) (+ x 5))) log))",
  "(values (reduce #'+ nil) (reduce #'+ nil :initial-value 7))",
  "(values (mismatch #(1 2 3) #(9 2 3) :from-end t) (mismatch #(1 2 3) #(2 3) :from-end t))",
  "(values (search nil #(1 2 3) :from-end t :end2 2) (search '(2 2) '(1 2 2 2) :from-end t))",
  "(values (remove-duplicates '(a b a c b)) (remove-duplicates '(a b a c b) :from-end t))",
  "(let ((log nil)) (values (remove 2 #(2 2 2) :from-end t :count 2 :key (lambda (v) (push v log) v)) log))",
  "(let ((x (make-array 5 :initial-element 8 :fill-pointer 0))) (map-into x #'list '(1 2 3) #(4 5)) (values x (fill-pointer x) (aref x 4)))",
  "(let ((x (vector 1 2 3 4))) (replace x x :start1 1) x)",
  "(let ((z (list 1 2 3)) (v (list 8 7 6))) (values (setf (subseq z 1) v) z v))",
  "(values (map 'null #'list nil) (make-sequence 'cons 2 :initial-element 3) (concatenate '(array t 1) '(1) #(2)))",
  "(let ((n 0) (x (list 1 2 3))) (values (map-into x (lambda () (incf n))) n))",
  "(let ((n 0)) (values (some (lambda (x) (incf n) (if (oddp x) (values (list x) :more) nil)) '(2 3 1)) n))",
  "(let ((x (vector 1 2 3))) (values (map nil #'identity x) (map 'string #'char-upcase \"xyz\")))",
  "(values (stable-sort (list '(1 a) '(2 b) '(1 c)) #'< :key #'car) (merge 'list (list '(1 x) '(3 y)) (list '(1 a) '(2 b)) #'< :key #'car))",
];
const reference = execFileSync('sbcl', ['--noinform', '--no-sysinit', '--no-userinit', '--disable-debugger', '--script'], {
  encoding: 'utf8', input: '(setq *print-pretty* nil)\n' + forms.map(form =>
    '(format t "~s~%" (multiple-value-list ' + form + '))').join('\n'),
}).trim().split('\n');
assert.equal(reference.length, forms.length);
const session = new Session(new World(new Heap({ stress: true, verify: true })));
const output = printer(session.world);
let failures = 0;
try {
  for (const [i, form] of forms.entries()) {
    let actual;
    try {
      const packet = session.evaluate(form).map(x => output.print(x));
      actual = packet.length ? '(' + packet.join(' ') + ')' : 'NIL';
    } catch (e) { actual = String(e); }
    if (actual !== reference[i]) failures++;
    console.log(JSON.stringify({ form, reference: reference[i], actual }));
  }
} finally { session.close(); }
assert.equal(failures, 0);
await import('./20-audit.mjs');
