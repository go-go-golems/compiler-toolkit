import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Heap, Session, World, printer } from '../src/index.ts';

function run(source: string) {
  const w = new World(new Heap({ stress: true, verify: true })), s = new Session(w);
  try {
    const out = printer(w);
    return s.evaluate(source, 'list-sets.lisp').map(x => out.print(x));
  } finally { s.close(); }
}

test('PROG encloses initializers and executes declaration-bearing tagged statements', () => {
  assert.deepEqual(run(`
    (let ((x 5))
      (values (prog ((x 7) (y x)) (return y))
              (prog* ((x 7) (y x)) (return y))
              (prog ((a (return :early))) (return a))
              (prog () (list :fall-through))
              (multiple-value-list
               (prog ((counter 0))
                 (declare (special counter))
                again
                 (incf counter)
                 (when (< (symbol-value 'counter) 3) (go again))
                 (return (values counter :done))))
              (boundp 'counter)))`), ['5', '7', ':EARLY', 'NIL', '(3 :DONE)', 'NIL']);
});

test('membership returns the original tail and association searches skip NIL entries', () => {
  assert.deepEqual(run(`
    (let* ((a (cons 1 2)) (b (cons 3 4)) (xs (list nil a b)))
      (values (eq (member 3 (cdr xs) :key #'car) (cddr xs))
              (eq (member-if #'identity xs) (cdr xs))
              (eq (member-if-not #'null xs) (cdr xs))
              (eq (assoc (list 1) xs :key #'list :test 'equal) a)
              (eq (rassoc 4 xs) b)
              (eq (assoc-if #'oddp xs) a)
              (eq (rassoc-if-not #'oddp xs) a)
              (eq (rassoc-if #'evenp xs) a)
              (eq (assoc-if-not #'evenp xs) a)
              (eq (assoc 1 xs :test-not #'eql) b)
              (assoc 9 xs)))`), [...Array(10).fill('T'), 'NIL']);
});

test('ADJOIN projects its query, returns old list on a hit and extends the same tail on a miss', () => {
  assert.deepEqual(run(`
    (let* ((items (list (list 2) (list 4))) (new (list 6))
           (result (adjoin new items :key #'car)))
      (values (eq items (adjoin '(2) items :key (lambda (x) (list (car x))) :test #'equal))
              (eq (cdr result) items) (eq (car result) new)
              (member 2 items :key #'car :key #'identity)
              (handler-case (adjoin 3 items :test #'eql :test-not #'eq)
                (program-error () :conflict))))`), ['T', 'T', 'T', '((2) (4))', ':CONFLICT']);
});

test('the same directional relation governs both halves of exclusive-or and can eliminate several right keys', () => {
  assert.deepEqual(run(`
    (flet ((compare (fn)
             (sort (copy-list (funcall fn (list 2 6) (list 1 3 4)
                                       :key #'list :test (lambda (a b) (< (car a) (car b))))) #'<)))
      (values (compare #'set-exclusive-or) (compare #'nset-exclusive-or)
              (compare #'intersection) (compare #'nintersection)
              (compare #'set-difference) (compare #'nset-difference)
              (compare #'union) (compare #'nunion)
              (subsetp '(2 6) '(1 3 4) :test #'<)
              (subsetp nil nil)
              (subsetp '(2) '(1 3 4) :test-not #'>=)))`),
  ['(1 6)', '(1 6)', '(2)', '(2)', '(6)', '(6)', '(1 3 4 6)', '(1 3 4 6)', 'NIL', 'T', 'T']);
});

test('list predicates can transfer through a callback and errors are Lisp conditions', () => {
  assert.deepEqual(run(`
    (values (catch :hit (intersection '(1) '(2) :test (lambda (a b) (throw :hit (+ a b)))))
            (handler-case (set-difference '(1) '(2 . 3)) (type-error () :dotted))
            (handler-case (assoc 2 '(3)) (type-error () :pair))
            (handler-case (member 1 '(1 2) :start 0) (program-error () :unknown))
            (member 'a '(0 a c)))`), ['3', ':DOTTED', ':PAIR', ':UNKNOWN', '(A C)']);
});
