import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Heap, Session, World, printer } from '../src/index.ts';

function run(source: string, stress = true) {
  const session = new Session(new World(new Heap({ stress, verify: stress })));
  try {
    const display = printer(session.world);
    return session.evaluate(source, 'library-lists.lisp').map(x => display.print(x));
  } finally { session.close(); }
}

test('TREE-EQUAL compares every occurrence of each leaf and preserves test direction', () => {
  assert.deepEqual(run(`
    (let* ((count 0) (a (cons 1 2)) (b (cons a a)))
      (values (tree-equal b b :test (lambda (x y) (incf count) (equal (list x) (list y))))
              count
              (tree-equal b b :test (constantly nil))
              (tree-equal '(1 . 2) '(2 . 3) :test-not #'>=)
              (tree-equal "a" (copy-seq "a") :test #'equal)
              (tree-equal b a :test (constantly t))
              (catch :stop (tree-equal b b :test (lambda (x y) (throw :stop (+ x y)))))
              (handler-case (tree-equal a a :test #'eq :test-not #'eq)
                (program-error () :invalid))))`), ['T', '4', 'NIL', 'T', 'T', 'NIL', '2', ':INVALID']);
});
