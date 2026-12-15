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

test('COMPILE preserves literals, live captures, compound names and macro bindings', () => {
  const { s, run } = fixture(true);
  assert.deepEqual(run(`(let* ((x (list 1)) (g (compile nil (list 'lambda nil (list 'quote x)))))
    (values (eq x (funcall g)) (compiled-function-p g) (eq g (compile nil g))))`), ['T', 'T', 'T']);
  assert.deepEqual(run(`(compile 'plus-one '(lambda (x) (1+ x)))`), ['PLUS-ONE', 'NIL', 'NIL']);
  assert.deepEqual(run("(compile 'plus-one) (plus-one 9)"), ['10']);
  assert.deepEqual(run(`(compile '(setf sink) '(lambda (v x) (setf (car x) v)))
    (let ((xs (list 1))) (setf (sink xs) 7) xs)`), ['(7)']);
  assert.deepEqual(run(`(defmacro a () 5)
    (compile 'a '(lambda (form env) 6))
    (a)`), ['6']);
  assert.deepEqual(run(`(defun (setf item) (value place) value)
    (function-lambda-expression #'(setf item))`), ['NIL', 'NIL', '(SETF ITEM)']);
  assert.deepEqual(run(`(let* ((x 12) (fn (compile nil (lambda () x))))
    (incf x) (multiple-value-call #'values (funcall fn) (function-lambda-expression fn)))`), ['13', 'NIL', 'T', 'NIL']);
  assert.deepEqual(run("(function-lambda-expression #'cons)"), ['NIL', 'NIL', 'CONS']);
  s.close();
});

test('COMPILE reports diagnostics during expansion and restores the enclosing signal context', () => {
  const { s, run } = fixture();
  run(`(defmacro noisy () (warn "Careful") 2)
    (defmacro advisory () (signal (make-condition 'style-warning)) 3)
    (defmacro nested () (compile nil '(lambda () (advisory))) 4)`);
  assert.deepEqual(run(`(handler-bind ((warning #'muffle-warning))
    (multiple-value-bind (fn w f) (compile nil '(lambda () (noisy))) (values (funcall fn) w f)))`), ['2', 'T', 'T']);
  for (const [name, result] of [['advisory', ['3', 'T', 'NIL']], ['nested', ['4', 'NIL', 'NIL']]] as const) {
    assert.deepEqual(run(`(multiple-value-bind (fn w f) (compile nil '(lambda () (${name})))
      (values (funcall fn) w f))`), result);
  }
  s.close();
});

test('implementation limits describe the indexed storage and character domains', () => {
  const { s, run } = fixture();
  assert.deepEqual(run(`(values (<= 50 lambda-parameters-limit call-arguments-limit)
    (<= 20 multiple-values-limit) (= #x110000 char-code-limit)
    (every (lambda (x) (member x lambda-list-keywords))
      '(&whole &optional &rest &body &key &allow-other-keys &aux &environment))
    (constantp 'lambda-list-keywords))`), ['T', 'T', 'T', 'T', 'T']);
  s.close();
});
