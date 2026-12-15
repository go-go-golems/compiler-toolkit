import assert from 'node:assert/strict';
import test from 'node:test';
import { Heap, printer, Session, World } from '../src/index.ts';

const examples: [string, string[]][] = [
  [`(let ((r nil)) (dolist (v '(a b c) (values v r))
      (if (eq v 'b) (go skip)) (push v r) skip))`, ['NIL', '(C A)']],
  [`(values (dotimes (i -1 i)) (dotimes (i 3 i)) (dolist (x nil x)))`, ['0', '3', 'NIL']],
  [`(dolist (x '(1 2 3)) (if (eql x 2) (return (values 2 7))))`, ['2', '7']],
  [`(let ((n 0) (v '(1 2)) (i 3))
      (dolist (v (progn (incf n) v)) (incf n v))
      (dotimes (i (progn (incf n) i) (values n i)) (incf n i)))`, ['8', '3']],
  [`(let ((functions nil))
      (dolist (x '(1 2 3)) (push (lambda () x) functions))
      (mapcar #'funcall functions))`, ['(3 2 1)']],
  [`(dotimes (next 3 (values)) (declare (ignore next)))`, []],
  [`(let ((v :original)) (declare (special v))
      (flet ((read-v () (declare (special v)) v))
        (values (dolist (v '(1 2)) (declare (special v)) (return (read-v)))
                (dolist (v '(1 2) (read-v)) (declare (special v)))
                (read-v))))`, ['1', 'NIL', ':ORIGINAL']],
];

test('iteration macros preserve bindings, tags, evaluation counts and full packets across file linking', () => {
  const compiler = new Session(), runtime = new Session(new World(new Heap({ stress: true, verify: true })));
  const output = printer(runtime.world);
  try {
    for (const [source, expected] of examples) {
      const file = compiler.compile(source, 'iteration.lisp');
      assert.deepEqual(runtime.load(file).map(x => output.print(x)), expected, source);
      assert.deepEqual(runtime.evaluate(source).map(x => output.print(x)), expected, source);
    }
  } finally { compiler.close(); runtime.close(); }
});
