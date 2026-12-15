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
