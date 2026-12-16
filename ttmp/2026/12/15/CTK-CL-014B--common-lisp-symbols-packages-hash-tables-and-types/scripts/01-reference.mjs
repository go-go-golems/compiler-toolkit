import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

const program = `(defpackage "MEASURES" (:use "COMMON-LISP") (:export "LOOKUP"))
(in-package "MEASURES")
(deftype positive-sample () '(integer 1 *))
(defun lookup ()
  (let ((tab (make-hash-table :test 'equalp)))
    (setf (gethash (list 'sample 1) tab) nil)
    (multiple-value-bind (v present)
        (gethash (list 'sample 1.0d0) tab :missing)
      (values v present (typep tab 'hash-table)
              (eq 'sample (intern "SAMPLE"))))))
(defun qualifies (n)
  (let ((types (make-hash-table)))
    (setf (gethash 'sample types) 'positive-sample)
    (typep n (gethash 'sample types))))`;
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
const constants = [
  "(let ((table (copy-readtable nil))) (setf (readtable-case table) :preserve)" +
    " (values (readtablep table) (readtable-case table) (eq table (copy-readtable nil table)) (readtable-case table)))",
  "(values (constantp 'pi) (constantp 'test-constant-1) (symbol-value 'test-constant-1) (constantp ''(a b)))",
  "(values (not (special-operator-p (make-symbol \"IF\"))) (not (null (special-operator-p 'if))) (not (null (fboundp 'if))))",
];
forms.push(...constants);
expected.push('(T :PRESERVE T :UPCASE)', '(T T 17 T)', '(T T T)');
forms.push(
  '(values (measures::qualifies 0) (measures::qualifies 1))',
  '(let ((x 5)) (values (prog ((x 7) (y x)) (return y)) (prog* ((x 7) (y x)) (return y))))',
  '(prog ((counter 0)) again (incf counter) (when (< counter 3) (go again)) (return (values counter :done)))',
  "(let ((a (list 2 4 6)) (b (list 1 4))) (values (subsetp b a) (sort (copy-list (union a b)) #'<) (intersection a b)" +
    " (sort (copy-list (set-difference a b)) #'<) (sort (copy-list (set-exclusive-or a b)) #'<)))",
  "(sort (set-exclusive-or (list 2 6) (list 1 4) :test #'<) #'<)",
  "(let* ((a (cons 1 2)) (b (cons 3 4)) (items (list a b)))" +
    " (values (eq (member 3 items :key #'car) (cdr items)) (eq a (rassoc 2 items))" +
    " (eq b (assoc-if #'oddp (list nil b))) (eq items (adjoin '(1) items :key #'car))))",
);
expected.push('(NIL T)', '(5 7)', '(3 :DONE)', '(NIL (1 2 4 6) (4) (2 6) (1 2 6))', '((1 6))', '(T T T T)');
const ref = execFileSync('sbcl', ['--noinform', '--no-sysinit', '--no-userinit', '--disable-debugger', '--script'], {
  encoding: 'utf8', input: '(setq *print-pretty* nil)\n' + program + '\n(in-package "COMMON-LISP-USER")\n(defconstant test-constant-1 17)\n' +
    forms.map(form => '(format t "~s~%" (multiple-value-list ' + form + '))').join('\n')
}).trim().split('\n');
console.log(JSON.stringify({ reference: ref }));
assert.deepEqual(ref, expected);

import { Heap, Session, World, printer } from '@go-go-golems/ctk-common-lisp';

for (const mode of ['evaluate', 'load']) {
  const source = new Session();
  const target = new Session(new World(new Heap({ stress: true, verify: true })));
  const out = printer(target.world), h = target.world.heap;
  // The only floating result is the supplied single-float threshold. The
  // reference uses the default single syntax while the VM prints 0.5f0.
  function render(x) {
    if (h.kind(x) !== 'float') return out.print(x);
    assert.equal(h.floatFormat(x), 'single');
    return String(h.floatValue(x));
  }
  try {
    const init = '(defconstant test-constant-1 17)\n' + program;
    if (mode === 'evaluate') target.evaluate(init + '\n(in-package "COMMON-LISP-USER")');
    else {
      const unit = source.compile(init, 'measures.lisp');
      source.close();
      target.load(unit);
    }
    assert.equal(target.world.current, target.world.package('CL-USER'));
    for (const [index, form] of forms.entries()) {
      const result = target.evaluate(form);
      const actual = '(' + result.map(render).join(' ') + ')';
      console.log(JSON.stringify({ mode, form, actual }));
      assert.equal(actual, ref[index], form);
    }
  } finally { source.close(); target.close(); }
}
