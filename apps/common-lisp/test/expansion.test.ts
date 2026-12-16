import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Heap, printer, Session, World, type ExpansionEvent } from '../src/index.ts';

function fixture(stress = true) {
  const session = new Session(new World(new Heap({ stress, verify: stress })));
  const output = printer(session.world);
  const run = (source: string) => session.evaluate(source, 'scope.lisp').map(w => output.print(w));
  return { session, run };
}

test('expand one step or through a chain, preserving the lexical environment of the call', () => {
  const { run } = fixture();
  run(`(defmacro left (x) \`(right ,x)) (defmacro right (x) \`(+ ,x 1))
       (defmacro reveal (form &environment e)
         (multiple-value-bind (expansion yes) (macroexpand form e)
           \`(list ',expansion ,yes)))`);
  assert.deepEqual(run("(macroexpand-1 '(left 4))"), ['(RIGHT 4)', 'T']);
  assert.deepEqual(run("(macroexpand '(left 4))"), ['(+ 4 1)', 'T']);
  assert.deepEqual(run("(macroexpand ''(left 4))"), ['(QUOTE (LEFT 4))', 'NIL']);
  assert.deepEqual(run(`
    (macrolet ((right (x) \`(- ,x 1)))
      (let ((v (left 4)))
        (values (reveal (left 4)) (macroexpand '(left 4)) v)))`),
    ['((- 4 1) T)', '(+ 4 1)', '3']);
  assert.deepEqual(run(`
    (flet ((right (x) (right x)))
      (values (reveal (right 4)) (right 4)))`), ['((RIGHT 4) NIL)', '5']);
  assert.deepEqual(run(`
    (labels ((right (x) (if (zerop x) :done (right (1- x)))))
      (right 3))`), [':DONE']);
  assert.deepEqual(run(`
    (macrolet ((answer () 19))
      (macrolet ((sub () (answer))) (sub)))`), ['19']);
});

test('lexical and global symbol macros obey initializer visibility, masking and place semantics', () => {
  const { run } = fixture();
  run(`(defparameter *v* (list 4))
       (define-symbol-macro slot (car *v*))
       (define-symbol-macro often-nil nil)`);
  assert.deepEqual(run("(macroexpand 'often-nil)"), ['NIL', 'T']);
  assert.deepEqual(run(`
    (values (let ((slot 1) (z slot)) (list slot z))
            (let* ((slot 1) (z slot)) (list slot z))
            ((lambda (a &optional (slot slot) (b slot)) (list a slot b)) slot)
            (multiple-value-bind (slot) 7 slot)
            (symbol-macrolet ((slot (cadr '(a b)))) slot))`),
    ['(1 4)', '(1 1)', '(4 4 4)', '7', 'B']);
  assert.deepEqual(run(`
    (let ((x (list 8)))
      (symbol-macrolet ((alias (car x)))
        (setq alias (1+ alias) slot (+ slot alias))
        (values x slot *v*)))`), ['(9)', '13', '(13)']);
  assert.deepEqual(run(`
    (symbol-macrolet ((x 71))
      (values (let ((x 2)) (declare (special x)) x) x))`), ['2', '71']);
  assert.throws(() => run('(symbol-macrolet ((x y) (y x)) x)'), /cyclic macro expansion/);
});

test('compiler macros may decline once, respect local bindings and NOTINLINE, and see FUNCALL', () => {
  const { run } = fixture();
  run(`(defvar *attempts* 0)
       (defun twice (x) (+ x x))
       (define-compiler-macro twice (&whole form x)
         (incf *attempts*)
         (if (integerp x) (* 2 x) form))`);
  assert.deepEqual(run('(twice (1+ 3))'), ['8']);
  assert.deepEqual(run('*attempts*'), ['1']);
  assert.deepEqual(run("(macroexpand '(twice 3))"), ['(TWICE 3)', 'NIL']);
  assert.deepEqual(run(`
    (values (twice 3) (funcall #'twice 4)
      (locally (declare (notinline twice)) (twice 5))
      (flet ((twice (x) (- x))) (twice 6))
      (macrolet ((twice (x) (1+ x))) (twice 7)))`), ['6', '8', '10', '-6', '8']);
  assert.deepEqual(run('*attempts*'), ['3']);
  assert.deepEqual(run(`(declaim (notinline twice))
      (locally (declare (inline twice)) (values (twice 11) (locally (declare (notinline twice)) (twice 2))))`),
    ['22', '4']);
  assert.deepEqual(run('*attempts*'), ['4']);
  assert.deepEqual(run(`(declaim (inline twice)) (twice 4) *attempts*`), ['5']);
});

test('the macroexpand hook receives the function, original form and environment even for a symbol', () => {
  const { run } = fixture();
  assert.deepEqual(run(`
    (defmacro inc (x) \`(1+ ,x))
    (define-symbol-macro amount 8)
    (let ((log nil))
      (let ((*macroexpand-hook* (lambda (fn form env)
                     (setq log (cons (list form (null env)) log))
                     (funcall fn form env))))
        (values (macroexpand '(inc 4)) (macroexpand 'amount) log)))`),
    ['(1+ 4)', '8', '((AMOUNT T) ((INC 4) T))']);
  assert.deepEqual(run("(eq (first (read-from-string \"(1+ 4)\")) '1+)"), ['T']);
  assert.deepEqual(run(`
    (defmacro inspect-env (&environment e)
      (if (and (macro-function 'local e) (not (macro-function 'local))) 1 0))
    (macrolet ((local () 2)) (inspect-env))`), ['1']);
  assert.deepEqual(run(`
    (setf (macro-function 'plus-one) (macro-function 'inc))
    (plus-one 4)`), ['5']);
  assert.deepEqual(run(`(defun plus-one (x) (- x)) (values (plus-one 3) (macro-function 'plus-one))`), ['-3', 'NIL']);
});

test('EVAL uses the live dynamic state and a fresh lexical scope', () => {
  const { run } = fixture();
  assert.deepEqual(run(`
    (defparameter *where* :outer)
    (let ((*where* :dynamic) (local 3))
      (declare (ignore local))
      (values (eval '*where*) (catch 'done (eval '(throw 'done (list *where*))))))`),
    [':DYNAMIC', '(:DYNAMIC)']);
  assert.throws(() => run("(let ((local 1)) (eval 'local))"), /unbound variable LOCAL/);
  assert.deepEqual(run('*where*'), [':OUTER']);
});

test('an observation describes the expanded occurrence without executing the replacement twice', () => {
  const { session, run } = fixture();
  run('(defmacro outer (v) (list (quote inner) v)) (defmacro inner (v) (list (quote 1+) v))');
  const events: ExpansionEvent[] = [];
  session.observe(event => {
    events.push(event);
    assert.throws(() => session.evaluate('1'), /already evaluating/);
  });
  assert.deepEqual(run('(+ 1 (outer 4))'), ['6']);
  session.observe();
  session.world.heap.collect();
  assert.deepEqual(events, [
    { file: 'scope.lisp', start: 5, end: 14, kind: 'macro', operator: 'OUTER', before: '(OUTER 4)', after: '(INNER 4)' },
    { file: 'scope.lisp', start: 5, end: 14, kind: 'macro', operator: 'INNER', before: '(INNER 4)', after: '(1+ 4)' },
  ]);
});

test('observing a macro that quotes a live instance does not require readable output', () => {
  const { session, run } = fixture();
  try {
    run(`(defclass observed () ())
         (defvar *object* (make-instance 'observed))
         (defmacro object () (list 'quote *object*))`);
    const events: ExpansionEvent[] = [];
    session.observe(event => events.push(event));
    assert.deepEqual(run('(eq (object) *object*)'), ['T']);
    assert.equal(events[0].operator, 'OBJECT');
    assert.match(events[0].after, /#</);
  } finally { session.close(); }
});
