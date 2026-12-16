import assert from 'node:assert/strict';
import test from 'node:test';
import { Heap, Session, World, printer } from '../src/index.ts';

function fixture(t: test.TestContext, stress = false) {
  const world = new World(new Heap({ stress, verify: stress }));
  const session = new Session(world), show = printer(world);
  t.after(() => session.close());
  const run = (source: string) => session.evaluate(source, 'structures.lisp');
  const check = (source: string, ...expected: string[]) => {
    assert.deepEqual(run(source).map(value => show.print(value)), expected, source);
  };
  return { world, session, run, check };
}

test('ordinary readers, writers, type ancestry and shallow copies preserve the actual layout', t => {
  const { check, run } = fixture(t);
  run(`(defstruct point "Cartesian." (x 0 :type integer) (y 1 :read-only t))
       (defstruct (child (:include point (x 7 :type (integer 1 9)))) z)
       (defvar *p* (make-child :z (list 3)))`);
  check("(values (documentation 'point 'structure) (documentation 'point 'type))", '"Cartesian."', '"Cartesian."');
  check("(subtypep 'child 'point)", 'T', 'T');
  check("(values (typep *p* 'structure-object) (type-of *p*) (point-p *p*) (child-p (make-point)))", 'T', 'CHILD', 'T', 'NIL');
  check("(values (incf (point-x *p*)) (child-x *p*) (fboundp '(setf child-y)))", '8', '8', 'NIL');
  check("(handler-case (setf (point-x *p*) 12) (type-error (e) (type-error-datum e)))", '12');
  check(`(let ((p (copy-point *p*)))
          (values (type-of p) (eq p *p*) (eq (child-z p) (child-z *p*)) (point-x (copy-structure p))))`,
        'CHILD', 'NIL', 'T', '8');
  check("(handler-case (copy-structure '(a)) (type-error () :invalid))", ':INVALID');
});

test('keyword defaults capture definition scope and call-time specials under collection', t => {
  const { check, world, run } = fixture(t, true);
  run(`(defvar *scale* 1)
       (let ((count 0))
         (defstruct (batch (:constructor new-batch) (:constructor fresh-batch))
           (x (list *scale* (incf count))) (y (list *scale* count))))`);
  world.heap.collect();
  check(`(let ((*scale* 2))
           (values (batch-x (new-batch :x nil)) (batch-x (fresh-batch)) (batch-y (new-batch :x nil))))`,
        'NIL', '(2 1)', '(2 1)');
  check("(batch-x (new-batch :x 9 :x 12))", '9');
  check("(batch-x (new-batch))", '(1 2)');
  world.heap.verify();
});

test('BOA defaults use the lexical definition, and bare AUX suppresses the slot initializer', t => {
  const { check, run } = fixture(t);
  run(`(defvar *hits* 0)
       (let ((a 8))
         (defstruct (sample (:constructor supply (a &optional b (c (+ a b)) &key ((:alt d)) &aux e (f (+ b c)))))
           a (b a) c (d 7) (e (incf *hits*) :type integer) f))`);
  check(`(let ((s (supply 2))) (values (sample-b s) (sample-c s) (sample-d s) (sample-f s) *hits*))`,
    '8', '10', '7', '18', '0');
  check("(sample-d (supply 1 2 3 :alt nil))", 'NIL');
  check("(let ((s (supply 2))) (setf (sample-e s) 12) (sample-e s))", '12');
  check("(fboundp 'make-sample)", 'NIL');
});

test('typed representations retain inherited prefixes, markers and specialized storage', t => {
  const { check, run } = fixture(t);
  for (const kind of ['list', 'vector']) {
    const id = 'row-' + kind, child = 'row2-' + kind;
    run(`(defstruct (${id} (:type ${kind}) :named (:initial-offset 2)) x)
         (defstruct (${child} (:type ${kind}) (:include ${id}) :named (:initial-offset 1)) y)`);
    check(`(let ((p (make-${child} :x 3 :y 5)))
              (incf (${id}-x p))
              (values (${child}-x p) (${child}-y p) (${id}-p p) (${child}-p (copy-${id} p))
                      (elt p 2) (elt p 5) (length p)))`,
          '4', '5', 'T', 'T', id.toUpperCase(), child.toUpperCase(), '7');
    check(`(let ((p (make-${child}))) (setf (elt p 2) nil) (${child}-p p))`, 'NIL');
    check(`(${id}-p (${kind} nil nil '${id}))`, 'NIL');
  }
  run(`(defstruct (mask (:type (vector bit))) (x 0) (y 1))
       (defstruct (initials (:type (vector character))) (x #\\A) (y #\\B))`);
  check('(let ((p (make-mask))) (setf (mask-x p) 1) (values p (fboundp (quote mask-p))))', '#*11', 'NIL');
  check('(make-initials)', '"AB"');
});

test('declaration options control prefixes, writers, copiers and constructors', t => {
  const { check, run } = fixture(t);
  run(`(defstruct (payload (:conc-name) (:constructor nil) (:predicate nil) (:copier nil)) info)
       (defstruct (envelope (:include payload) (:conc-name "GET-") (:copier clone) (:predicate envelope?)) sender)`);
  check(`(let ((x (make-envelope :info 5))) (setf (info x) 10)
            (values (get-info x) (envelope? (clone x))
                    (fboundp 'make-payload) (fboundp 'payload-p) (fboundp 'copy-payload)))`,
        '10', 'T', 'NIL', 'NIL', 'NIL');
});

test('reader invokes the standard constructor once, preserving labels and suppression', t => {
  const { check, run } = fixture(t, true);
  run(`(defvar *calls* 0)
       (defstruct (ring (:constructor circle)) (next nil :type (or null ring)) (tag (incf *calls*)))`);
  check(`(let ((*read-eval* nil))
           (let ((a (read-from-string "#1=#S(ring next #1#)")))
             (values (eq a (ring-next a)) (ring-tag a) *calls*)))`, 'T', '1', '1');
  check(`(ring-tag #S(ring "TAG" (+ 1 2)))`, '(+ 1 2)');
  check(`(ring-tag #S(ring :tag nil))`, 'NIL');
  check(`(let ((*read-suppress* t)) (read-from-string "#S(ring)"))`, 'NIL', '8');
  check('*calls*', '1');
  run('(defstruct (raw (:constructor raw-value (n))) n)');
  check(`(handler-case (read-from-string "#S(raw :n 1)") (reader-error () :no-keyword-constructor))`,
        ':NO-KEYWORD-CONSTRUCTOR');
  check(`(handler-case (write-to-string (raw-value 9) :readably t) (print-not-readable () :unreadable))`, ':UNREADABLE');
  run(`(defun circle (&key tag) (list :from tag))`);
  check("'#S(ring :tag changed)", '(:FROM CHANGED)');
});

test('EQUALP and hash lookup traverse matching nominal layouts with cycles and sharing', t => {
  const { check, run } = fixture(t);
  run(`(defstruct knot next value)
       (defstruct (other (:include knot)))
       (defvar *a* #1=#S(knot :next #1# :value "here"))
       (defvar *b* #1=#S(knot :next #S(knot :next #1# :value "HERE") :value "HERE"))`);
  check(`(values (equal *a* *b*) (equalp *a* *b*) (equalp (make-other) (make-knot)))`, 'NIL', 'T', 'NIL');
  check(`(let ((h (make-hash-table :test 'equalp)))
            (setf (gethash *a* h) :hit)
            (gethash *b* h))`, ':HIT', 'T');
  check(`(let* ((s (write-to-string *a* :readably t :circle t :pretty t))
                (r (read-from-string s)))
           (values (eq r (knot-next r)) (equalp r *a*)))`, 'T', 'T');
  check(`(let* ((item (list 1)) (p (make-knot :next item :value item))
                (q (read-from-string (write-to-string p :circle t))))
           (eq (knot-next q) (knot-value q)))`, 'T');
  check(`(let ((h (make-hash-table :test 'equalp)))
            (setf (gethash (make-knot :value (list 2)) h) :found)
            (gethash (make-knot :value (list 2.0)) h))`, ':FOUND', 'T');
});

test('printer methods inherit, reset and reenter with the same stream graph', t => {
  const { check, run } = fixture(t);
  run(`(defstruct (foo (:print-function (lambda (obj stream depth)
                (princ depth stream) (princ "/" stream) (prin1 (foo-next obj) stream)))) next)
       (defstruct (bar (:include foo)) more)
       (defstruct (baz (:include foo) (:print-object)))`);
  check(`(write-to-string (list (make-bar :next 9)) :pretty nil)`, '"(1/9)"');
  check(`(write-to-string (make-baz :next 1) :pretty nil)`, '"#S(BAZ :NEXT 1)"');
  check(`(let ((x (make-foo))) (setf (foo-next x) x)
           (write-to-string x :circle t :pretty nil))`, '"#1=0/#1#"');
  check(`(write-to-string (list (make-baz)) :level 1 :pretty nil)`, '"(#)"');
});

test('compile exposes type and private constructor, fresh load links public functions and cyclic literals', t => {
  const { session: compiler, check } = fixture(t);
  const file = compiler.compile(`
    (eval-when (:compile-toplevel :load-toplevel :execute) (defparameter *calls* 0))
    (defstruct root (payload (incf *calls*) :type (integer 0 20)))
    (defstruct (node (:include root)) next)
    (defparameter *obj* #1=#S(node :next #1#))
    (defun bump (x) (incf (root-payload x)))
    (defun snapshot () (values (eq *obj* (node-next *obj*)) (root-payload *obj*) *calls*))`, 'nodes.lisp');
  check("(values (subtypep 'node 'root) (fboundp 'make-root) (fboundp 'root-payload) *calls*)", 'T', 'NIL', 'NIL', '1');
  compiler.close();
  for (const stress of [false, true]) {
    const { session: target, check: verify, world } = fixture(t, stress);
    target.load(file);
    world.heap.collect();
    verify('(snapshot)', 'T', '1', '0');
    verify('(bump *obj*)', '2');
    verify('(root-payload (make-node))', '1');
    verify('(snapshot)', 'T', '2', '1');
    target.load(file);
    verify('(snapshot)', 'T', '1', '0');
    world.heap.verify();
  }
});

test('relocation checks identity, parent layout and slot types before running a consumer', t => {
  const { session: compiler, run } = fixture(t);
  run('(defstruct root x) (defstruct (cell (:include root)) (y 1 :type integer))');
  const file = compiler.compile('(defvar *obj* #S(cell :x 7))');
  for (const definition of ['(defstruct cell x y)', '(defstruct root z) (defstruct (cell (:include root)) y)',
    '(defstruct root x) (defstruct (cell (:include root)) (y 1 :type number))']) {
    const { session, run: declare, check } = fixture(t);
    declare(definition);
    assert.throws(() => session.load(file), /incompatible structure/);
    check("(boundp '*obj*)", 'NIL');
  }
});

test('defining package controls generated names and independent worlds share no literal words', t => {
  const { session: compiler } = fixture(t);
  const file = compiler.compile(`
      (defpackage #:storage (:use #:cl))
      (defpackage #:api (:use #:cl))
      (in-package #:api)
      (defstruct storage::thing value)
      (defmacro literal () '#S(storage::thing :value (1 2)))
      (defparameter *left* (literal))
      (defparameter *right* (literal))`);
  const { session, check } = fixture(t);
  session.load(file);
  check("(values (eq api::*left* api::*right*) (api::thing-value api::*right*) (fboundp 'storage::make-thing))", 'T', '(1 2)', 'NIL');
  check("(type-of (api::make-thing))", 'STORAGE::THING');
});

test('structure type specifiers and class lookup share a nominal identity', t => {
  const { check, run } = fixture(t, true);
  run(`(defstruct root slot)
       (defstruct (sub (:include root)))
       (defstruct (sequence-form (:type vector) :named) slot)`);
  check(`(let ((base (find-class 'root)) (c (class-of (make-sub))))
            (values (eq c (find-class 'sub)) (class-name c) (typep c 'structure-class)
                    (typep (make-sub) base) (subtypep c base) (find-class 'sequence-form nil)))`,
        'T', 'SUB', 'T', 'T', 'T', 'NIL');
  check("(subtypep (find-class 'sub) 'structure-object)", 'T', 'T');
  check("(subtypep 'stream (find-class 'sub))", 'NIL', 'T');
});

test('a repeated label retains list syntax for generated bindings and shared operand tails', t => {
  const { check } = fixture(t);
  check('(progn (defvar *visits* 0) #1=(progn (incf *visits*)) #1# *visits*)', '2');
  check('(values (funcall (lambda #1=(x) x) 4) (funcall (lambda #1# (1+ x)) 4))', '4', '5');
  check('(values (let #1=((x 7)) x) (let #1# (+ x x)))', '7', '14');
  check('(values (+ . #1=(3 4)) (* . #1#) (+ 1 . nil))', '7', '12', '1');
  check("(let ((x '#1=(a . #1#))) (eq x (cdr x)))", 'T');
});
