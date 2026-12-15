import assert from 'node:assert/strict';
import test from 'node:test';
import { Heap, printer, Session, World } from '../src/index.ts';

function fixture(stress = false) {
  const s = new Session(new World(new Heap({ stress, verify: stress })));
  const show = printer(s.world);
  const run = (text: string) => s.evaluate(text).map(x => show.print(x));
  return { s, run };
}

test('definition documentation follows functions across compilation, relocation and redefinition', () => {
  const a = fixture(), { s, run } = fixture(true);
  const unit = a.s.compile(`
    (defun foo (x) (declare (ignorable x)) "Function." x)
    (defun (setf foo) (v x) "Setter." v)
    (defmacro twice (x) "Macro." (list '+ x x))
    (define-compiler-macro foo (x) "Optimization." x)
    (define-setf-expander bar (x) "Place." (values nil nil nil x x))`);
  a.s.close();
  s.load(unit);
  s.world.heap.collect();
  assert.deepEqual(run(`(values (documentation 'foo 'function) (documentation #'foo t)
    (documentation '(setf foo) 'function) (documentation 'twice 'function)
    (documentation (macro-function 'twice) 'function) (documentation 'foo 'compiler-macro)
    (documentation 'bar 'setf))`), ['"Function."', '"Function."', '"Setter."', '"Macro."', '"Macro."', '"Optimization."', '"Place."']);
  run("(defparameter *old* #'foo) (setf (documentation *old* t) \"Updated.\")");
  assert.deepEqual(run("(documentation 'foo 'function)"), ['"Updated."']);
  run("(setf (compiler-macro-function 'foo) nil) (defun foo () \"Result.\")");
  assert.deepEqual(run("(values (documentation *old* t) (documentation #'foo t) (foo))"), ['"Updated."', 'NIL', '"Result."']);
  assert.deepEqual(run("(setf (documentation *old* 'function) nil) (documentation *old* t)"), ['NIL']);
  s.close();
});

test('the direct expansion function checks its two-argument protocol', () => {
  const { s, run } = fixture();
  for (const args of ['', "'(when t 1)", "'(when t 1) nil nil"])
    assert.deepEqual(run(`(handler-case (funcall (macro-function 'when) ${args}) (program-error () :bad-arity))`), [':BAD-ARITY']);
  s.close();
});
