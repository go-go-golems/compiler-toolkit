import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { Heap, printer, Session, World } from '@go-go-golems/ctk-common-lisp';

const a = new BigInt64Array(3);
a.fill(2n, 1);
assert.deepEqual([...a], [0n, 2n, 2n]);
assert.equal(new Set([1n, 1n, 2n]).size, 2);
console.log('Host tagged-fill and identity probe passed');
const forms = [
  "(let* ((base (make-array 6 :initial-contents '(10 20 30 40 50 60) :adjustable t))" +
    " (v (make-array 4 :displaced-to base :displaced-index-offset 1 :fill-pointer 2)))" +
    " (setf (aref v 3) 90) (values (length v) (array-total-size v) (elt v 1)" +
    " (aref base 4) (vector-push 70 v) (length v)))",
  "(let ((v (make-array 1 :element-type nil))) (values (array-element-type v) (stringp v) (bit-vector-p v) (simple-string-p v)))",
  "(let ((v (make-array 3 :fill-pointer 1 :initial-contents '(1 2 3))))" +
    " (values (typep v '(vector t 1)) (typep v '(vector t 3)) (equalp v #(1)) (equalp v #(1 2 3))))",
  "(let ((v (make-array 3 :element-type 'character :fill-pointer 1 :initial-contents \"Axy\")))" +
    " (values (char v 2) (length v) (equal v \"A\") (equalp v \"A\") (typep v '(string 1)) (typep v '(string 3))))",
  "(let ((x (make-array '(2 3) :initial-contents '((0 1 2)(3 4 5)) :adjustable t))) (adjust-array x '(2 2)) x)",
  "(let ((x (make-array 2 :fill-pointer 0 :initial-element -1))) (map-into x #'1+ #(1 2 3)) (values x (fill-pointer x)))",
  "(let ((x (make-array 2 :fill-pointer 2 :initial-contents '(1 2)))) (vector-pop x) (values (aref x 1) (length x)))",
  "(let* ((x (make-array 4 :initial-contents '(1 2 3 4))) (y (make-array 2 :displaced-to x :displaced-index-offset 1 :adjustable t))) (adjust-array y 3 :initial-element 9) (values y (array-displacement y)))",
  "(values (array-dimensions #0A42) (aref #0A42) (array-dimensions #3A(() ())))",
  "(let ((a (make-array 0 :element-type 'nil))) (values (length a) (stringp a) (equal a \"\")))",
  "(values (upgraded-array-element-type 'nil) (upgraded-array-element-type '(unsigned-byte 1)) (upgraded-array-element-type '(integer 0 1)))",
  "(let* ((x (make-array 3 :initial-contents '(1 2 3) :fill-pointer 2)) (y (make-array 5 :fill-pointer 2 :initial-contents '(1 2 4 5 6)))) (equalp x y))",
  "(let ((r nil)) (dolist (v '(a b c) (values v r)) (if (eq v 'b) (go skip)) (push v r) skip))",
  "(values (dotimes (i -1 i)) (dotimes (i 3 i)) (dolist (x nil x)))",
  "(dolist (x '(1 2 3)) (if (eql x 2) (return (values 2 7))))",
  "(let ((out (make-array 4 :fill-pointer 0))) (map-into out #'1+ #(1 2 3))" +
    " (values out (reduce #'+ out) (aref #2A((1 2) (3 4)) 1 0)))"
];
const ref = execFileSync('sbcl', ['--noinform', '--no-sysinit', '--no-userinit', '--disable-debugger', '--script'], {
  encoding: 'utf8', input: '(setq *print-pretty* nil)\n' + forms.map(form =>
    '(format t "~s~%" (multiple-value-list ' + form + '))').join('\n')
}).trim().split('\n');
assert.equal(ref.length, forms.length);
assert.equal(ref[0], '(2 4 30 90 2 3)');
// CL-014B. The CLHS discrimination rules for STRING and SIMPLE-STRING
// include every array specialization below CHARACTER, including NIL here.
// Observe both implementations explicitly. These two are no longer counted
// as SBCL comparisons in the cumulative runs.
const stringCases = new Map([
  [forms[1], '(NIL T NIL T)'],
  [forms[9], '(0 T T)'],
]);
const compiler = new Session();
const runtime = new Session(new World(new Heap({ stress: true, verify: true })));
const print = printer(runtime.world);
const show = packet => '(' + packet.map(x => print.print(x)).join(' ') + ')';
try {
  for (const [i, form] of forms.entries()) {
    const file = compiler.compile(form, 'array-probe.lisp');
    const evaluated = show(runtime.evaluate(form));
    const loaded = show(runtime.load(file));
    console.log(JSON.stringify({ form, reference: ref[i], evaluated, loaded }));
    const expected = stringCases.get(form) ?? ref[i];
    assert.equal(evaluated, expected, form);
    assert.equal(loaded, expected, form);
  }
} finally { runtime.close(); compiler.close(); }
