import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

const program = `(defpackage "MEASURES" (:use "COMMON-LISP") (:export "LOOKUP"))
(in-package "MEASURES")
(defun lookup ()
  (let ((tab (make-hash-table :test 'equalp)))
    (setf (gethash (list 'sample 1) tab) nil)
    (multiple-value-bind (v present)
        (gethash (list 'sample 1.0d0) tab :missing)
      (values v present (typep tab 'hash-table)
              (eq 'sample (intern "SAMPLE"))))))`;
const forms = [
  '(measures:lookup)',
  '(let ((*package* (find-package "MEASURES"))) (measures:lookup))',
  `(let* ((p (make-package "METRICS" :use nil)) (s (intern "X" p)))
     (rename-package p "READINGS" '("RD"))
     (values (eq p (find-package "RD")) (eq p (symbol-package s))
             (delete-package p) (packagep p) (package-name p)
             (symbol-package s) (find-package "RD")))`,
  `(multiple-value-bind (s status) (find-symbol "NIL" "CL-USER")
     (values (null s) status))`,
  `(let ((x (make-hash-table :test 'equalp :size 1 :rehash-size 2 :rehash-threshold 0.5))
         (a (make-array 3 :fill-pointer 2 :initial-contents '(1 2 3))))
     (setf (gethash a x) 6)
     (values (gethash #(1.0d0 2) x) (hash-table-test x)
             (hash-table-rehash-size x) (hash-table-rehash-threshold x)))`,
  `(let ((h (make-hash-table)))
     (dotimes (i 10) (setf (gethash i h) (* i i)))
     (maphash (lambda (k v) (if (oddp k) (remhash k h) (setf (gethash k h) (1+ v)))) h)
     (values (hash-table-count h) (gethash 6 h) (gethash 7 h :absent)))`,
  "(subtypep '(integer 0 9) '(integer 0 (10)))",
  "(subtypep '(integer 0 10) '(integer 0 9))",
  "(subtypep '(array bit (*)) '(array t (*)))",
  "(subtypep '(array bit (*)) '(array * (*)))",
  "(values (typep 7 '(satisfies oddp)) (typep 8 '(satisfies oddp)))",
  `(let* ((x (list 'a 'b)) (a (list x x)) (b (list (list 'a 'b) (list 'a 'b))))
     (values (equal a b) (= (sxhash a) (sxhash b))))`,
];
const expected = ['(NIL T T NIL)', '(NIL T T T)', '(T T T T NIL NIL NIL)', '(T :INHERITED)',
  '(6 EQUALP 2 0.5)', '(5 37 :ABSENT)', '(T T)', '(NIL T)', '(NIL T)', '(T T)', '(T NIL)', '(T T)'];
const ref = execFileSync('sbcl', ['--noinform', '--no-sysinit', '--no-userinit', '--disable-debugger', '--script'], {
  encoding: 'utf8', input: '(setq *print-pretty* nil)\n' + program + '\n(in-package "COMMON-LISP-USER")\n' +
    forms.map(form => '(format t "~s~%" (multiple-value-list ' + form + '))').join('\n')
}).trim().split('\n');
console.log(JSON.stringify({ reference: ref }));
assert.deepEqual(ref, expected);
