import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Heap, Session, World, printer } from '../src/index.ts';

function run(s: Session, forms: string) {
  const out = printer(s.world);
  return s.evaluate(forms, 'types.lisp').map(x => out.print(x));
}
const stress = () => new Session(new World(new Heap({ stress: true, verify: true })));

test('DEFTYPE optional and keyword defaults, nested destructuring, phases and fresh load', () => {
  const compiler = new Session();
  const file = compiler.compile(`
    (deftype between (&optional low high) "Interval." (list 'integer low high))
    (deftype either ((a b) &key c) (list 'member a b c))
    (deftype digit-type () '(between 0 9))
    (eval-when (:compile-toplevel)
      (defparameter *during* (typep 4 'digit-type)))
    (defun inspect-types ()
      (values (typep 4 'digit-type) (typep 4 'between)
              (typep -9 '(between 0)) (typep '* '(either (1 2)))
              (typep nil '(either (1 2) :c nil))
              (typep '(2 . :end) '(cons digit-type keyword))))`);
  assert.deepEqual(run(compiler, '*during*'), ['T']);
  compiler.close();
  const target = stress();
  try {
    target.load(file);
    target.world.heap.collect();
    assert.deepEqual(run(target, '(inspect-types)'), ['T', 'T', 'NIL', 'T', 'T', 'T']);
    assert.deepEqual(run(target, "(documentation 'between 'type)"), ['"Interval."']);
    assert.deepEqual(run(target, `(deftype digit-type () 'keyword)
      (values (typep 4 'digit-type) (typep :x 'digit-type) (boundp '*during*))`), ['NIL', 'T', 'NIL']);
  } finally { target.close(); }
});

test('SATISFIES preserves dynamic calls, multiple-value cases and condition transfers', () => {
  const s = stress();
  try {
    assert.deepEqual(run(s, `(defparameter *count* 0)
      (defun greater (x) (incf *count*) (values (> x 2) nil))
      (deftype candidate () '(and integer (satisfies greater)))
      (values (typep :x 'candidate) (typep 3 'candidate)
        (multiple-value-list (typecase 3 (candidate (values 5 6)) (otherwise :no)))
        (etypecase 2 (candidate :big) (integer :small)) *count*)`),
    ['NIL', 'T', '(5 6)', ':SMALL', '3']);
    assert.deepEqual(run(s, `(defun leave (x) (throw 'stop (list x)))
      (catch 'stop (typep 6 '(satisfies leave)))`), ['(6)']);
    assert.deepEqual(run(s, `(let ((v (vector :bad)) (n 0))
      (values (handler-bind ((type-error (lambda (c) (store-value 5 c))))
               (ctypecase (aref v (progn (incf n) 0)) (integer :ok) (string :no)))
             v n))`), [':OK', '#(5)', '1']);
    assert.deepEqual(run(s, `(handler-case (etypecase :bad (integer :ok) (cons nil))
      (type-error (c) (values (type-error-datum c) (type-error-expected-type c))))`),
    [':BAD', '(OR INTEGER CONS)']);
  } finally { s.close(); }
});

test('SUBTYPEP decides closed, open, unbounded and empty integer intervals and exact byte endpoints', () => {
  const s = new Session();
  try {
    const relation = (a: string, b: string, truth: boolean) =>
      assert.deepEqual(run(s, "(subtypep '" + a + " '" + b + ")"), [truth ? 'T' : 'NIL', 'T'], a + ' <= ' + b);
    const spans: [string, number, number][] = [];
    // Endpoints straddle zero and include both bits. All pairs of possible
    // endpoint kinds include empty, singleton and overlapping intersections.
    for (const a of [-1, 0, 1]) for (const b of [0, 1, 2]) if (a <= b) {
      for (const lo of [0, 1]) for (const hi of [0, 1]) {
        const source = '(integer ' + (lo ? '(' + a + ')' : a) + ' ' + (hi ? '(' + b + ')' : b) + ')';
        spans.push([source, a + lo, b - hi]);
      }
    }
    for (const [a, lo, hi] of spans) for (const [b, low, high] of spans)
      relation(a, b, lo > hi || lo >= low && hi <= high);
    for (const [a, b] of [
      ['(signed-byte 63)', 'fixnum'], ['(unsigned-byte 1)', 'bit'],
      ['(integer * *)', 'signed-byte'], ['(integer 0 *)', 'unsigned-byte'],
      ['(mod 32)', '(integer 0 31)'], ['(integer -1 0)', '(signed-byte 1)'],
      ['(integer 2 2)', '(rational 2 2)'], ['(rational 1/4 1/4)', '(real 1/4 1/4)'],
    ]) {
      relation(a, b, true);
      relation(b, a, a !== '(rational 1/4 1/4)');
    }
    relation('(integer 4611686018427387904 *)', 'bignum', true);
    relation('(integer * -4611686018427387904)', 'bignum', false);
    relation('(unsigned-byte 1000000000000000000000)', '(signed-byte 1000000000000000000001)', true);
    relation('(signed-byte 1000000000000000000000)', '(unsigned-byte 1000000000000000000001)', false);
    assert.deepEqual(run(s, `(values (typep 17 '(signed-byte 1000000000000000000000))
      (typep -1 '(signed-byte 1)) (typep 1 '(signed-byte 1)) (typep -1 'unsigned-byte))`), ['T', 'T', 'NIL', 'NIL']);
  } finally { s.close(); }
});

test('exact real bounds honor representable float neighbors and canonical rational complexes', () => {
  const s = new Session();
  try {
    for (const [a, b, yes] of [
      ['(real 1/10 1/10)', 'ratio', true], ['(real 1 1)', 'integer', false],
      ['(rational (1) (2))', 'ratio', true], ['(rational (1) 2)', 'ratio', false],
      ['(single-float (1f0) (1.0000001f0))', 'nil', true],
      ['(single-float (0.99999994f0) (1f0))', 'nil', true],
      ['(single-float (-1f0) (-0.99999994f0))', 'nil', true],
      ['(single-float (1f0) 1.0000001f0)', 'nil', false],
      ['(double-float (-5d-324) (5d-324))', '(double-float 0d0 0d0)', true],
      ['(double-float (1d0) (1.0000000000000002d0))', 'nil', true],
      ['(real (1/10) 0.1d0)', 'rational', false], ['(real (1/10) (0.1d0))', 'ratio', true],
      ['(complex (integer 0 0))', 'nil', true], ['(complex single-float)', '(complex float)', true],
      ['(complex integer)', '(complex bit)', false], ['(complex float)', '(complex rational)', false],
      ['(complex real)', 'complex', true],
    ]) assert.deepEqual(run(s, "(subtypep '" + a + " '" + b + ")"), [yes ? 'T' : 'NIL', 'T'], String(a));
    assert.deepEqual(run(s, `(values
      (typep 1/10 '(real (0.1d0) *)) (typep 0.1d0 '(real (1/10) *))
      (typep -0f0 '(real 0 0)) (typep #c(5 1) '(complex bit))
      (typep #c(1/2 1) '(complex integer)) (typep #c(1 1) '(complex bit)))`),
    ['NIL', 'T', 'T', 'NIL', 'NIL', 'T']);
  } finally { s.close(); }
});

test('array shapes, cons products, nominal conditions and opaque predicates have distinct certainty rules', () => {
  const s = stress();
  try {
    run(s, `(define-condition transient (error) ())
      (deftype retryable () 'transient)
      (defparameter *calls* 0)
      (defun effect (x) (incf *calls*) x)`);
    for (const [a, b, yes] of [
      ['retryable', 'error', true], ['retryable', 'warning', false],
      ['(cons retryable (cons bit null))', '(cons error list)', true],
      ['(cons number *)', '(cons real *)', false], ['(cons nil *)', 'nil', true],
      ['(array bit (2 *))', '(array * 2)', true], ['(array bit (2 *))', '(array t 2)', false],
      ['(simple-array (integer 0 1) (2))', 'bit-vector', true],
      ['(array * 0)', '(array * ())', true], ['(array * (* 2))', '(array * (2 *))', false],
      ['(array * 1)', 'sequence', true], ['array', 'sequence', false],
      ['simple-string', '(simple-array character 1)', false], ['vector', 'simple-vector', false],
      ['(member 0 1)', 'bit', true], ['(member 1 2)', 'bit', false],
      ['(and bit character)', 'nil', true], ['(or fixnum bignum)', 'integer', true],
      ['(and integer (satisfies effect))', 'integer', true], ['(not real)', '(not integer)', true],
    ]) assert.deepEqual(run(s, "(subtypep '" + a + " '" + b + ")"), [yes ? 'T' : 'NIL', 'T'], String(a));
    for (const [a, b] of [
      ['integer', '(satisfies effect)'], ['(satisfies effect)', 'integer'],
      ['(eql 2)', '(satisfies effect)'], ['(cons (satisfies effect) t)', 'atom'],
      ['(complex (or (eql 0) single-float))', '(complex single-float)'],
      ['(function (integer) integer)', 'function'], ['(values integer)', '(values symbol)'],
    ]) assert.deepEqual(run(s, "(subtypep '" + a + " '" + b + ")"), ['NIL', 'NIL'], a);
    assert.deepEqual(run(s, `(values *calls* (typep 3 '(satisfies effect)) *calls*
      (type-of (make-condition 'retryable))
      (handler-case (error 'transient) (retryable () :caught))
      (handler-case (typep #'car '(function (list) t)) (error () :signature))
      (handler-case (typep 1 'values) (error () :values)))`),
    ['0', 'T', '1', 'TRANSIENT', ':CAUGHT', ':SIGNATURE', ':VALUES']);
  } finally { s.close(); }
});

test('MAKE-CONDITION tests predicate constraints on the initialized record', () => {
  const s = stress();
  try {
    assert.deepEqual(run(s, `
      (defparameter *seen* nil)
      (define-condition indexed-failure (error)
        ((index :reader failure-index :initarg :index :initform (list 17))))
      (defun positive (c) (push c *seen*) (plusp (car (failure-index c))))
      (deftype checked-failure () '(and indexed-failure (satisfies positive)))
      (let ((c (make-condition 'checked-failure)))
        (values (eq c (car *seen*)) (failure-index c) (length *seen*)
          (handler-case (make-condition 'checked-failure :index (list -3))
            (type-error (e) (failure-index (type-error-datum e))))
          (type-of (make-condition '(or checked-failure warning))) (length *seen*)))`),
    ['T', '(17)', '1', '(-3)', 'WARNING', '2']);
  } finally { s.close(); }
});

test('DEFTYPE aliases reach nested storage, COERCE, CHECK-TYPE and active lexical environments', () => {
  const s = stress();
  try {
    assert.deepEqual(run(s, `(deftype flag () '(integer 0 1))
      (deftype flags (n) (list 'simple-array 'flag (list n)))
      (deftype chain () 'list)
      (deftype wide () 'double-float)
      (let* ((v (make-array 4 :element-type 'flag :initial-contents '(0 1 1 0) :fill-pointer 2))
             (x 2))
        (handler-bind ((type-error (lambda (c) (store-value 1 c)))) (check-type x flag))
        (values x (upgraded-array-element-type 'flag) (typep v '(vector flag 4)) (typep v '(vector flag 2))
          (coerce '(0 1) '(flags 2)) (coerce #*11 'chain)
          (map 'chain #'1+ #(2 3)) (coerce 1/8 'wide)
          (coerce 1/2 '(complex wide)) (upgraded-complex-part-type 'wide)))`),
    ['1', 'BIT', 'T', 'NIL', '#*01', '(1 1)', '(3 4)', '0.125d0', '#C(0.5d0 0d0)', 'DOUBLE-FLOAT']);
    assert.deepEqual(run(s, `(deftype selected (&environment env)
        (if (macro-function 'local-type env) 'integer 'character))
      (defmacro visible (&environment env)
        (list 'quote (list (typep 9 'selected env) (typep 9 'selected)
          (upgraded-array-element-type 'selected env) (upgraded-array-element-type 'selected))))
      (macrolet ((local-type () nil)) (visible))`), ['(T NIL T CHARACTER)']);
    assert.deepEqual(run(s, `(values (coerce "a" 'character) (coerce 'b 'character)
        (funcall (coerce '1+ 'function) 4)
        (funcall (coerce '(lambda (y) (+ y 3)) 'function) 7))`), ['#\\a', '#\\B', '5', '10']);
  } finally { s.close(); }
});

test('STRING is a union when discriminating and creates CHARACTER storage when constructing', () => {
  const s = stress();
  try {
    assert.deepEqual(run(s, `(let ((v (make-array 0 :element-type nil)))
      (values (type-of v) (stringp v) (simple-string-p v) (bit-vector-p v)
         (typep v 'string) (typep v '(simple-string 0)) (typep v 'base-string)
         (typep v '(vector character)) (typep v '(vector nil))
         (array-element-type (make-sequence 'string 0))
         (array-element-type (map 'simple-string #'identity nil))))`),
    ['(SIMPLE-ARRAY NIL (0))', 'T', 'T', 'NIL', 'T', 'T', 'NIL', 'NIL', 'T', 'CHARACTER', 'CHARACTER']);
    for (const [a, b, yes] of [
      ['string', '(vector character)', false], ['(string 17)', '(vector character 17)', false],
      ['(simple-string *)', '(simple-array character (*))', false],
      ['(simple-string 17)', '(simple-array character (17))', false],
      ['(vector nil)', 'string', true], ['(vector nil)', 'base-string', false],
      ['(vector character)', 'string', true], ['(vector character)', 'base-string', true],
      ['(simple-array nil (17))', '(simple-string 17)', true],
      ['(simple-array nil (17))', 'simple-base-string', false],
      ['(simple-array nil (17 0))', 'simple-string', false],
    ]) assert.deepEqual(run(s, "(subtypep '" + a + " '" + b + ")"), [yes ? 'T' : 'NIL', 'T'], String(a));
  } finally { s.close(); }
});

test('TYPE-OF returns a recognizable type for every visible representation including rank and capacity', () => {
  const s = stress();
  try {
    assert.deepEqual(run(s, `(let ((v (make-array 4 :fill-pointer 1 :element-type 'bit)))
      (values (type-of v) (type-of "🐾x") (type-of #0A1) (type-of #2A((1 2 3)))
        (compiled-function-p #'car) (compiled-function-p (lambda () nil)) (compiled-function-p 'car)
        (restart-bind ((retry #'list))
          (every (lambda (x) (typep x (type-of x)))
            (list nil t 'word :key 0 -1 4611686018427387904 -4/3 1d0 -0f0 #c(1 2) #c(0f0 1f0)
               '(1 . 2) #\\a #\\🌎 #*01 "string" #(1) #0A1 v (make-array 0 :element-type nil)
               (make-condition 'warning) (find-restart 'retry) (make-string-output-stream) #'car
               *package* (copy-readtable) (make-hash-table))))))`),
    ['(ARRAY BIT (4))', '(SIMPLE-ARRAY CHARACTER (2))', '(SIMPLE-ARRAY T NIL)', '(SIMPLE-ARRAY T (1 3))',
      'T', 'T', 'NIL', 'T']);
  } finally { s.close(); }
});

test('TYPE-OF reports a recognizable subtype of each integer class and sign restriction', t => {
  const s = stress();
  t.after(() => s.close());
  assert.deepEqual(run(s, `(let ((numbers (list 0 1 2 -1 most-positive-fixnum most-negative-fixnum
                       (1+ most-positive-fixnum) (1- most-negative-fixnum) (expt 2 190))))
    (values
      (every (lambda (n)
               (let ((actual (type-of n)))
                 (and (typep n actual) (subtypep actual (class-of n))
                      (every (lambda (required)
                               (or (not (typep n required)) (subtypep actual required)))
                             '(bit unsigned-byte signed-byte fixnum bignum integer)))))
             numbers)
      (type-of 0) (type-of 1)))`), ['T', 'BIT', 'BIT']);
});

test('method and condition class precedence agrees with nominal membership and dispatch', t => {
  const s = stress();
  t.after(() => s.close());
  assert.deepEqual(run(s, `(define-condition user-error (error) ())
    (defmethod custom ((x t)) :ordinary)
    (defmethod custom ((x standard-object)) :object)
    (let ((m (defmethod custom ((x method)) :method)) (c (make-condition 'user-error)))
      (values (typep m 'standard-object) (subtypep 'standard-method 'standard-object)
              (subtypep 'method 'standard-object) (custom m)
              (typep c 'standard-object) (subtypep 'condition 'standard-object) (custom c)))`),
    ['T','T','T',':METHOD','T','T',':OBJECT']);
});

test('SXHASH treats signed zero as similar without changing EQL key identity', t => {
  const s = stress();
  t.after(() => s.close());
  assert.deepEqual(run(s, `(let ((h (make-hash-table :test 'eql)))
    (setf (gethash 0d0 h) :plus (gethash -0d0 h) :minus)
    (values (= (sxhash 0f0) (sxhash -0f0))
            (= (sxhash #c(-0d0 0d0)) (sxhash #c(0d0 -0d0)))
            (= (sxhash '(0f0)) (sxhash '(-0f0)))
            (gethash 0d0 h) (gethash -0d0 h) (hash-table-count h)))`),
    ['T','T','T',':PLUS',':MINUS','2']);
});
