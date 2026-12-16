import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

import { Session, printer } from '@go-go-golems/ctk-common-lisp';

const setup = `(defpackage #:vendor (:use) (:export #:entry))
(defpackage #:buyer (:export #:read-entry) (:nicknames #:buy)
  (:import-from #:vendor #:entry) (:shadow #:list) (:use #:cl))
(in-package #:buy)
(defun read-entry () (values (eq 'entry (intern "ENTRY")) (package-name *package*)))`;
const forms = [
  `(let ((p (find-package 'buy)))
     (values (eq p (find-package "BUYER")) (nth-value 1 (find-symbol "ENTRY" p))
             (nth-value 1 (find-symbol "NIL" p)) (eq (find-symbol "ENTRY" p) 'vendor:entry)
             (not (eq 'list (find-symbol "LIST" p)))))`,
  '(buy:read-entry)',
  '(let ((*package* (find-package :buy))) (buyer:read-entry))',
  `(let* ((p (make-package "EMPTY" :use nil)) (x (make-symbol "X")))
     (import x p) (export x p) (rename-package p "RENAMED" '("RN"))
     (values (eq p (symbol-package x)) (eq p (find-package "RN"))
             (delete-package p) (packagep p) (package-name p)
             (symbol-package x) (find-package "RN") (delete-package p)))`,
  `(let* ((s (make-symbol "A")) (key (list 1)))
     (set s 10) (setf (get s key) 7 (symbol-function s) #'1+)
     (let ((c (copy-symbol s t)) (b (copy-symbol s)))
       (setf (get c key) 3)
       (values (symbol-package c) (eq s c) (get c key) (get s key)
               (funcall c (symbol-value c)) (boundp b) (fboundp b))))`,
  `(let ((*gensym-counter* 17))
     (values (symbol-name (gensym)) (symbol-name (gensym 9))
             (symbol-name (gensym "Q")) *gensym-counter*))`,
  `(let* ((p (make-package "PUBLIC" :use nil))
          (q (make-package "CLIENT" :use (list p)))
          (x (intern "X" p)) (y (intern "Y" q)) (i 0) (j 0))
     (export x p)
     (with-package-iterator (next q :inherited :internal)
       (dotimes (n 2)
         (multiple-value-bind (more s k owner) (next)
           (if (and more (eq owner q) (eq s x) (eq k :inherited)) (incf i))
           (if (and more (eq owner q) (eq s y) (eq k :internal)) (incf j))))
       (values i j (next))))`,
  `(let* ((p (make-package "SIDE" :use nil))
          (q (make-package "MAIN" :use (list p))) (x (intern "X" p)))
     (export x p) (shadow "X" q)
     (let ((y (intern "X" q)))
       (values (not (eq x y)) (unintern y q) (eq (intern "X" q) x)
               (not (null (member p (package-use-list q))))
               (not (null (member q (package-used-by-list p)))))))`,
  `(let* ((p (make-package "NS" :use nil)) (x (intern "X" p))
          (h (gentemp "X" p)) (k (gentemp "X" p)))
     (values (eq p (symbol-package h)) (eq h k) (eq x h)
             (eq h (find-symbol (symbol-name h) p))))`,
  `(let* ((p (make-package "SMALL" :use nil)) (a (intern "A" p))
          (b (intern "B" p)) (n 0) (m 0))
     (export b p)
     (do-symbols (s p) (incf n))
     (do-external-symbols (s p) (incf m))
     (values n m (eq a b)))`,
];
const expected = [
  '(T :INTERNAL :INHERITED T T)', '(NIL "COMMON-LISP-USER")', '(T "BUYER")',
  '(T T T T NIL NIL NIL NIL)', '(NIL NIL 3 7 11 NIL NIL)', '("G17" "G9" "Q18" 19)',
  '(1 1 NIL)', '(T T T T T)', '(T NIL NIL T)', '(2 1 NIL)',
];
const reference = execFileSync('sbcl', ['--noinform', '--no-sysinit', '--no-userinit', '--disable-debugger', '--script'], {
  encoding: 'utf8', input: '(setq *print-pretty* nil)\n' + setup + '\n(in-package "COMMON-LISP-USER")\n' +
    forms.map(form => '(format t "~s~%" (multiple-value-list ' + form + '))').join('\n'),
}).trim().split('\n');
console.log(JSON.stringify({ reference }));
assert.deepEqual(reference, expected);

const compiler = new Session();
const file = compiler.compile(setup, 'package-declarations.lisp');
assert.equal(compiler.world.current.name, 'COMMON-LISP-USER');
compiler.close();
for (const mode of ['interactive', 'compiled']) {
  const session = new Session();
  try {
    if (mode === 'compiled') session.load(file);
    else session.evaluate(setup + '\n(in-package "COMMON-LISP-USER")');
    assert.equal(session.world.current.name, 'COMMON-LISP-USER');
    const show = printer(session.world);
    const packets = forms.map((form, index) => {
      const result = session.evaluate(form, 'probe-' + index);
      const packet = '(' + result.map(word => show.print(word)).join(' ') + ')';
      assert.equal(packet, reference[index], form);
      return packet;
    });
    console.log(JSON.stringify({mode, packets}));
  } finally { session.close(); }
}

await import('../../../../../../apps/common-lisp/test/packages.test.ts');
