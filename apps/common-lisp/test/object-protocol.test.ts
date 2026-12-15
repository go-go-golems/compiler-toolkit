import assert from 'node:assert/strict';
import test from 'node:test';
import { Heap, Session, World, printer } from '../src/index.ts';

function fixture(t: test.TestContext, stress = false) {
  const s = new Session(new World(new Heap({ stress, verify: true })));
  t.after(() => s.close());
  const show = printer(s.world);
  const run = (source: string) => s.evaluate(source, 'object-protocol.lisp').map(value => show.print(value));
  return { s, run };
}

test('changing a reported name preserves an old receiver across a fresh definition', t => {
  const { run, s } = fixture(t, true);
  for (const name of ['nil', "'renamed"]) {
    run(`(defclass old () ((x :initform 9)) (:documentation "first"))
         (defparameter *class* (find-class 'old))
         (defparameter *old* (make-instance *class*))
         (setf (class-name *class*) ${name})`);
    assert.deepEqual(run("(eq (find-class 'old) *class*)"), ['T']);
    s.evaluate('(defclass old () ((y :initform 11)) (:documentation "second"))');
    s.world.heap.collect();
    assert.deepEqual(run(`(values (eq (class-of *old*) *class*) (eq *class* (find-class 'old))
             (typep *old* *class*) (typep *old* 'old) (slot-value *old* 'x)
             (documentation *class* t) (documentation 'old 'type)
             (eq (type-of *old*) *class*))`),
      ['T', 'NIL', 'T', 'NIL', '9', '"first"', '"second"', 'T']);
  }
});

test('a condition reader and a standard slot reader participate in one generic function', t => {
  const { s, run } = fixture(t, true);
  run(`(define-condition measurement-error (error)
         ((datum :accessor reading :initarg :datum)) (:documentation "Invalid measurement."))
       (defclass observation () ((x :accessor reading :initform 0)))
       (defparameter *condition* (make-instance 'measurement-error :datum 5))
       (defparameter *observation* (make-instance 'observation))`);
  s.world.heap.collect();
  assert.deepEqual(run(`(values (reading *condition*) (reading *observation*)
          (setf (reading *condition*) nil) (slot-boundp *condition* 'datum)
          (setf (reading *observation*) 4) (reading *observation*)
          (typep #'reading 'standard-generic-function)
          (class-name (class-of *condition*))
          (documentation 'measurement-error 'type))`),
    ['5', '0', 'NIL', 'T', '4', '4', 'T', 'MEASUREMENT-ERROR', '"Invalid measurement."']);
  assert.deepEqual(run(`(handler-case (error *condition*)
       (measurement-error (it) (slot-makunbound it 'datum)
                            (values (eq it *condition*) (slot-boundp it 'datum))))`), ['T', 'NIL']);
});

test('generic documentation follows objects, names, method replacement and user specializations', t => {
  const { run } = fixture(t);
  assert.deepEqual(run(`(defclass note () () (:documentation "Note."))
    (defgeneric note-name (n) (:documentation "Choose a name."))
    (defparameter *method* (defmethod note-name ((n note)) "Old name." :first))
    (setf (documentation 'note 'type) "Revised.")
    (values (documentation (find-class 'note) t)
            (documentation #'note-name t)
            (documentation *method* t)
            (setf (documentation *method* t) "Changed.")
            (typep #'documentation 'generic-function))`),
    ['"Revised."', '"Choose a name."', '"Old name."', '"Changed."', 'T']);
  assert.deepEqual(run(`(defmethod note-name ((n note)) "New name." :second)
    (defmethod documentation ((n note) (role (eql t))) "Result." "Object.")
    (values (documentation *method* t)
            (documentation (find-method #'note-name nil (list (find-class 'note))) t)
            (documentation (make-instance 'note) t))`),
    ['"Changed."', '"New name."', '"Object."']);
});

test('the introductory class history agrees with the recorded independent reference', t => {
  const { s, run } = fixture(t);
  run(`(defclass reading ()
  ((amount :initarg :amount :accessor amount)
   (unit :initform :ms :allocation :class :reader unit)))

(defclass corrected (reading)
  ((offset :initform 1 :accessor offset)))

(defgeneric measure (sample scale))

(defmethod measure ((sample reading) (scale number))
  (values (* (amount sample) scale) (unit sample)))

(defmethod measure ((sample corrected) (scale number))
  (multiple-value-bind (n u) (call-next-method)
    (values (+ n (offset sample)) u)))

(defmethod measure ((sample corrected) (scale (eql :raw)))
  (values (amount sample) :raw))

(defparameter *sample* (make-instance 'corrected :amount 8))
`);
  assert.deepEqual(run('(measure *sample* 3)'), ['25', ':MS']);
  assert.deepEqual(run('(measure *sample* :raw)'), ['8', ':RAW']);
  run("(defparameter *saved-class* (find-class 'corrected)) (setf (find-class 'corrected) nil)");
  s.world.heap.collect();
  assert.deepEqual(run(`(multiple-value-call #'values
           (eq *saved-class* (class-of *sample*)) (class-name *saved-class*) (measure *sample* 3))`),
    ['T', 'CORRECTED', '25', ':MS']);
  s.evaluate(`(setf (find-class 'corrected) *saved-class*)
       (defclass corrected (reading) ((offset :initform 4 :accessor offset) (tag :initform :new)))`);
  assert.deepEqual(run(`(multiple-value-call #'values (eq *saved-class* (find-class 'corrected))
                                      (slot-value *sample* 'tag) (measure *sample* 3))`),
    ['T', ':NEW', '25', ':MS']);
});

test('load forms reconstruct bound, absent, shared, read-only and condition slots without reinitializing', t => {
  const { s, run } = fixture(t, true);
  const definitions = `(defvar *times* 0)
    (defclass node ()
      ((x :initform (incf *times*))
       (a :initarg :a) (b) (ignored :initform 9) (shared :allocation :class :initform :early)))
    (defstruct token (code 7 :read-only t :type integer))
    (define-condition tagged (error)
      ((x :initform (incf *times*)) (other :allocation :class :initform :old)))
    (defun rebuild (obj &rest keys)
      (multiple-value-bind (build fill) (apply #'make-load-form-saving-slots obj keys)
        (let ((other (eval build)))
          (eval (subst other obj fill))
          other)))`;
  s.evaluate(definitions);
  assert.deepEqual(run(`(let* ((a (make-instance 'node :a nil)) (b (rebuild a :slot-names '(x a b))))
    (values (not (eq a b)) (eq (class-of a) (class-of b)) (slot-value b 'x)
       (slot-boundp b 'a) (slot-value b 'a) (slot-boundp b 'b)
       (slot-boundp b 'ignored) (slot-value b 'shared) *times*))`),
    ['T', 'T', '1', 'T', 'NIL', 'NIL', 'NIL', ':EARLY', '1']);
  assert.deepEqual(run(`(let ((a (make-condition 'tagged)))
    (multiple-value-bind (create fill) (make-load-form-saving-slots a)
      (setf (slot-value a 'other) :new)
      (let ((other (eval create)))
        (eval (subst other a fill))
        (values (slot-value other 'x) (slot-value other 'other) *times*))))`),
    ['2', ':NEW', '2']);
  assert.deepEqual(run(`(let* ((a (make-token :code 42)) (b (rebuild a)))
    (values (not (eq a b)) (token-code b) (eq (eval (make-load-form (class-of a))) (class-of a))
            (handler-case (make-load-form a) (error () :missing))
            (handler-case (make-load-form (make-instance 'node)) (error () :missing))))`),
    ['T', '42', 'T', ':MISSING', ':MISSING']);
});
