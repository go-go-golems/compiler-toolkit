import assert from 'node:assert/strict';
import test from 'node:test';
import { Heap, printer, Session, World } from '../src/index.ts';

function fixture(t: test.TestContext, stress = false) {
  const w = new World(new Heap({ stress, verify: stress }));
  const session = new Session(w), show = printer(w);
  t.after(() => session.close());
  const run = (source: string) => session.evaluate(source, 'classes.lisp');
  const check = (source: string, ...expected: string[]) =>
    assert.deepEqual(run(source).map(value => show.print(value)), expected, source);
  return { session, run, check, heap: w.heap, world: w };
}

test('forward declarations, differing packages and shadowed allocations use the effective layout', t => {
  const { check, run } = fixture(t);
  run(`(defclass bottom (left-side right-side) ((own :initform :local)))
       (defclass left-side (base) ((x :type integer :initarg :left)))
       (defclass right-side (base) ((x :initform 3 :type (integer 1 10) :initarg :right)))`);
  check("(handler-case (make-instance 'bottom) (error () :wait))", ':WAIT');
  run(`(defclass base () ((x :allocation :class :initform 5 :initarg :base :accessor read-x)))
       (defvar *b* (make-instance 'bottom))
       (defvar *base* (make-instance 'base))`);
  check("(values (read-x *b*) (read-x *base*) (slot-value *b* 'own))", '3', '5', ':LOCAL');
  check("(progn (incf (read-x *b*)) (values (read-x *b*) (read-x *base*)))", '4', '5');
  check("(read-x (make-instance 'bottom :right 8 :left 6 :base 1 :right 1))", '8');
  check("(handler-case (setf (read-x *b*) 18) (type-error (e) (type-error-datum e)))", '18');
  check("(values (subtypep 'bottom 'base) (typep *b* 'standard-object) (type-of *b*))", 'T', 'T', 'BOTTOM');
  run(`(defpackage :named (:use :cl))
       (defclass named-slots () ((x :initform :first) (named::x :initform :second)))`);
  check(`(with-slots (x (y named::x)) (make-instance 'named-slots) (list x y))`, '(:FIRST :SECOND)');
});

test('class initialization and dynamic slot defaults have distinct lifetimes', t => {
  const { check, run, heap } = fixture(t, true);
  run(`(defvar *scope* 0)
       (let ((n 0) (*scope* 5))
        (defclass history ()
         ((events :initform (list *scope* (incf n)) :accessor events :allocation :class)
          (local :initform (list *scope* (incf n)) :accessor history-local)
          (data :initarg :v :accessor history-data))
         (:default-initargs :v (list *scope* (incf n)))))
       (defvar *first* (let ((*scope* 6)) (make-instance 'history)))`);
  heap.collect();
  check("(values (events *first*) (history-data *first*) (history-local *first*))", '(5 1)', '(6 2)', '(6 3)');
  check(`(let ((*scope* 7) (n 0))
          (with-accessors ((e events) (l history-local)) (progn (incf n) (make-instance 'history :v nil))
            (push :changed e) (values l n e (eq e (events *first*)))))`,
        '(7 4)', '1', '(:CHANGED 5 1)', 'T');
  heap.verify();
});

test('missing, unbound and bound NIL remain distinct through direct and generated methods', t => {
  const { run, check } = fixture(t);
  run(`(defclass sample () ((state :reader sample-read :writer store :writer (setf sample-read))))
       (defvar *s* (allocate-instance (find-class 'sample)))`);
  check("(values (slot-exists-p *s* 'state) (slot-boundp *s* 'state) (slot-exists-p *s* 'other))", 'T', 'NIL', 'NIL');
  check("(handler-case (slot-value *s* 'other) (error () :missing))", ':MISSING');
  check(`(handler-case (sample-read *s*)
          (unbound-slot (e) (values (cell-error-name e) (eq *s* (unbound-slot-instance e)))))`, 'STATE', 'T');
  check("(values (store nil *s*) (slot-boundp *s* 'state) (sample-read *s*) (setf (sample-read *s*) 4))",
    'NIL', 'T', 'NIL', '4');
  check("(values (eq *s* (slot-makunbound *s* 'state)) (slot-boundp *s* 'state))", 'T', 'NIL');
  run(`(defvar *seen* nil)
       (defmethod slot-missing (c (s sample) name op &optional (v :omitted))
         (push (list name op v) *seen*) (values 21 22))
       (defmethod slot-unbound (c (s sample) name) (values name 6))`);
  check("(sample-read *s*)", 'STATE');
  check("(slot-value *s* 'no)", '21');
  check("(not (not (slot-boundp *s* 'no)))", 'T');
  check("(eq *s* (slot-makunbound *s* 'no))", 'T');
  check("(setf (slot-value *s* 'no) nil)", 'NIL');
  check("*seen*", '((NO SETF NIL) (NO SLOT-MAKUNBOUND :OMITTED) (NO SLOT-BOUNDP :OMITTED) (NO SLOT-VALUE :OMITTED))');
});

test('initialization checks declared method keys, preserves duplicates and calls all phases once', t => {
  const { check, run } = fixture(t);
  run(`(defclass event () ((q :initarg :one :initarg :two :accessor q)
                            (v :initform 5 :accessor v))
         (:default-initargs :two 2 :tag :default))
       (defvar *trace* nil)
       (defmethod initialize-instance :before ((obj event) &rest args &key tag)
         (push (list :init tag args) *trace*) (setf (v obj) 6))
       (defmethod shared-initialize :after ((obj event) names &key extra)
         (push (list :shared names (q obj) (v obj) extra) *trace*))
       (defvar *e* (make-instance 'event :one nil :one 1 :extra t))`);
  check("*trace*", '((:SHARED T NIL 6 T) (:INIT :DEFAULT (:ONE NIL :ONE 1 :EXTRA T :TWO 2 :TAG :DEFAULT)))');
  check("(eq *e* (reinitialize-instance *e* :one 6 :extra 7))", 'T');
  check("(car *trace*)", '(:SHARED NIL 6 6 7)');
  check("(handler-case (reinitialize-instance *e* :tag t) (error () :invalid))", ':INVALID');
  check("(handler-case (make-instance 'event :unknown 2) (error () :invalid))", ':INVALID');
  check("(q (make-instance 'event :unknown 2 :allow-other-keys t))", '2');
  check("(handler-case (make-instance 'event :unknown 1 :allow-other-keys nil :allow-other-keys t) (error () t))", 'T');
});

test('class replacement migrates descendants on access with historical values and fresh slots', t => {
  const { check, run, heap } = fixture(t);
  run(`(defclass parent () ((old :initform nil) empty (x :initform 5) (y :allocation :class :initform 8)))
       (defclass child (parent) ((keep :initform :value)))
       (defvar *child* (make-instance 'child))
       (defvar *saved-class* (find-class 'child))
       (defvar *updates* nil)
       (defmethod update-instance-for-redefined-class :before ((o child) added discarded plist &rest args)
         (push (list added (sort (copy-list discarded) #'string<) (getf plist 'old :absent)
                 (getf plist 'empty :absent) (getf plist 'x :absent)
                 (slot-value o 'x) (slot-value o 'y)) *updates*))
       (defclass parent () ((new :initform 9) (x :allocation :class :initform 15) (y :initform 18)))`);
  heap.collect();
  check(`(values (eq *saved-class* (class-of *child*)) (slot-value *child* 'keep)
          (slot-value *child* 'new) (slot-value *child* 'y) *updates*)`,
        'T', ':VALUE', '9', '8', '(((NEW) (EMPTY OLD X) NIL :ABSENT 5 15 8))');
  run("(make-instances-obsolete 'child)");
  check("(values (slot-value *child* 'keep) (length *updates*))", ':VALUE', '2');
  check("(values (slot-value *child* 'keep) (length *updates*))", ':VALUE', '2');
});

test('detachment and class change preserve identities, state and unboundness', t => {
  const { check, run, heap } = fixture(t);
  run(`(defclass before () ((x :initform 3 :accessor x) (y :initform 4 :allocation :class) q))
       (defclass after () ((y :initform 1) (z :initform 6) (q :initform 9)))
       (defvar *old-class* (find-class 'before))
       (defvar *prior* (make-instance 'before))
       (defmethod update-instance-for-different-class :after ((o before) (n after) &key delta)
         (setf (slot-value n 'z) (+ (x o) delta (slot-value n 'z))))
       (setf (find-class 'before) nil)`);
  heap.collect();
  check("(values (eq *old-class* (class-of *prior*)) (x *prior*))", 'T', '3');
  check(`(let ((n (change-class *prior* 'after :delta 7)))
           (values (eq n *prior*) (type-of n) (slot-value n 'y) (slot-value n 'z) (slot-boundp n 'q)))`,
        'T', 'AFTER', '4', '16', 'NIL');
});

test('compiled declarations expose class identities without running shared initializers twice', t => {
  const { session, world, run } = fixture(t);
  run('(defvar *count* 0)');
  const unit = session.compile(`
    (defvar *count* 0)
    (defclass measurement () ((x :allocation :class :initform (incf *count*) :accessor score)))
    (defclass corrected (measurement) ((offset :initform 4 :accessor offset)))`);
  assert.ok(world.types.findClass(world.intern('MEASUREMENT')));
  assert.deepEqual(run('*count*'), [0n]);
  const target = fixture(t);
  target.session.load(unit);
  target.heap.collect();
  target.check("(values *count* (score (make-instance 'corrected)) (offset (make-instance 'corrected)))", '1', '1', '4');
});

test('successive revisions preserve each transition, shared storage and retired closures only as needed', t => {
  const { run, check, heap } = fixture(t);
  run(`(defvar *retired* nil)
       (defvar *calls* 0)
       (let ((n (list 3)))
         (defclass history ()
          ((v :initform n :reader inspect-history)
           (shared :allocation :class :initform (incf *calls*)))))
       (defvar *h* (make-instance 'history))
       (defmethod update-instance-for-redefined-class :before ((o history) added gone discarded &rest initargs)
         (push (list added gone (getf discarded 'v)) *retired*))`);
  const old = run('(inspect-history *h*)')[0];
  run(`(defclass history () ((shared :allocation :class :initform (incf *calls*))))
       (defclass history () ((shared :allocation :class :initform (incf *calls*))
                              (v :initform 42 :accessor inspect-history)))`);
  heap.collect();
  assert.ok(heap.alive(old));
  check("(values (inspect-history *h*) *calls* *retired*)", '42', '1', '(((V) NIL NIL) (NIL (V) (3)))');
  run('(setf *retired* nil)');
  heap.collect();
  assert.equal(heap.alive(old), false);
  heap.verify();
});

test('an accessor replaced by a user method survives removal of its generating declaration', t => {
  const { run, check, heap } = fixture(t);
  run(`(defclass named () ((value :accessor name-of :reader legacy :initform :first)))
       (defmethod name-of ((x named)) :custom)
       (defclass named () ((other :initform :second)))
       (defvar *item* (make-instance 'named))`);
  heap.collect();
  check("(name-of *item*)", ':CUSTOM');
  check("(handler-case (legacy *item*) (error () :absent))", ':ABSENT');
  check("(handler-case (setf (name-of *item*) t) (error () :absent))", ':ABSENT');
});

test('a forward class initializes an inherited class slot once when its parent is available', t => {
  const { run, check } = fixture(t);
  run(`(defvar *effects* 0)
       (defclass earlier (later) ((x :allocation :class :accessor x)))
       (defclass later () ((x :initform (incf *effects*))))`);
  check("(values *effects* (x (make-instance 'earlier)) (x (make-instance 'earlier)) *effects*)", '1', '1', '1', '1');
  check("(values (slot-boundp (allocate-instance (find-class 'earlier)) 'x) (typep (make-instance 'standard-object) 'standard-object))", 'T', 'T');
});

test('malformed definitions are reported through ordinary Lisp conditions', t => {
  const { check } = fixture(t);
  for (const form of [
    '(defclass dup () (x x))', '(defclass dup () ((a :initform 1 :initform 2)))',
    '(defclass dup () ((a :allocation :instance :allocation :class)))',
    '(defclass dup () ((a #:unknown 1)))', '(defclass dup () () (:default-initargs :x 1 :x 3))',
    '(defclass dup () () (:metaclass :invalid))',
  ]) check("(handler-case (eval '" + form + ") (program-error () :invalid))", ':INVALID');
});
