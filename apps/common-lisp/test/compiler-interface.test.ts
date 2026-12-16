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

test('COMPILE observes diagnostics after expansion-local handlers and before caller handlers', () => {
  const { s, run } = fixture(true);
  try {
    let output = '';
    s.output(text => { output += text; });
    run(`(defmacro quiet ()
           (handler-case (error "handled") (error () nil))
           (handler-bind ((warning #'muffle-warning)) (warn "muffled"))
           (signal (make-condition 'storage-condition))
           (handler-case (parse-integer "?") (parse-error () 42)))
         (defmacro audible ()
           (handler-bind ((warning (constantly nil))) (warn "passed on"))
           (warn (make-condition 'style-warning))
           43)
         (defmacro advice () (warn (make-condition 'style-warning)) 44)`);
    assert.deepEqual(run(`(multiple-value-bind (name w f) (compile 'receipt '(lambda () (quiet)))
      (values name w f (receipt)))`), ['RECEIPT', 'NIL', 'NIL', '42']);
    assert.equal(output, '');
    assert.deepEqual(run(`(multiple-value-bind (fn w f) (compile nil '(lambda () (audible)))
      (values (funcall fn) w f))`), ['43', 'T', 'T']);
    assert.match(output, /passed on.*STYLE-WARNING/s);
    output = '';
    assert.deepEqual(run(`(handler-bind ((warning (lambda (c)
        (signal (make-condition 'error)) ; the handler is outside this compiler
        (muffle-warning c))))
      (multiple-value-bind (fn w f) (compile nil '(lambda () (advice)))
        (values (funcall fn) w f)))`), ['44', 'T', 'NIL']);
    assert.equal(output, '');
  } finally { s.close(); }
});

test('COMPILE restores its parent after a transfer out of the inner expansion', () => {
  const { s, run } = fixture();
  try {
    run(`(defmacro abandon () (warn "inner") (throw :leave 45))
         (defmacro resume ()
           (let ((n (catch :leave (compile nil '(lambda () (abandon))))))
             (signal (make-condition 'style-warning)) n))`);
    assert.deepEqual(run(`(handler-bind ((warning (lambda (c)
        (unless (typep c 'style-warning) (muffle-warning c)))))
      (multiple-value-bind (fn w f) (compile nil '(lambda () (resume)))
        (values (funcall fn) w f)))`), ['45', 'T', 'NIL']);
  } finally { s.close(); }
});

test('a Lisp caller can recover from malformed expansions and recompile in the same session', () => {
  const { s, run } = fixture(true);
  try {
    run(`(defparameter *trace* nil)
         (defmacro generated () '(if t))
         (defmacro recover ()
           (handler-case
               (unwind-protect (compile 'result '(lambda () (generated)))
                 (push :cleanup *trace*))
             (program-error () (push :handled *trace*) 48)))`);
    assert.deepEqual(run(`(multiple-value-bind (fn w f) (compile nil '(lambda () (recover)))
        (values (funcall fn) w f (reverse *trace*)))`), ['48', 'NIL', 'NIL', '(:CLEANUP :HANDLED)']);
    assert.throws(() => run("(compile nil '(lambda () (generated)))"), /<compile>:0: wrong number of operands/);
    for (const decl of ['(special 10)', '()'])
      assert.deepEqual(run(`(handler-case (compile nil '(lambda () (declare ${decl}) 49))
        (program-error () :handled))`), [':HANDLED']);
    assert.deepEqual(run(`(defmacro generated () 49)
      (multiple-value-bind (name w f) (compile 'result '(lambda () (generated)))
        (values name w f (result)))`), ['RESULT', 'NIL', 'NIL', '49']);
  } finally { s.close(); }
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

test('public control and definition macros use the normal expansion protocol', () => {
  const { s, run } = fixture();
  const forms = ['(and 1 2)', '(or nil t)', '(cond (t 2))', '(prog1 1 2)', '(prog2 1 2)',
    '(lambda () 13)', '(defun f () 1)', '(defvar *z*)', '(defparameter *z* 1)', '(multiple-value-bind (a) 1 a)'];
  for (const form of forms) {
    assert.deepEqual(run(`(let ((op (car '${form})))
      (values (functionp (macro-function op)) (not (special-operator-p op))
        (nth-value 1 (macroexpand-1 '${form}))))`), ['T', 'T', 'T'], form);
  }
  assert.deepEqual(run(`(let ((n 0)) (values (or (incf n) (incf n)) n
    (cond ((incf n)) (t :bad)) n (and) (or) (cond)))`), ['1', '1', '2', '2', 'T', 'NIL', 'NIL']);
  for (const op of ['(and t', '(or nil', '(cond (t']) {
    assert.deepEqual(run(op + ' (values 3 4)' + (op.startsWith('(cond') ? '))' : ')')), ['3', '4']);
  }
  assert.deepEqual(run('(prog1 (values 1 2) (values))'), ['1']);
  assert.deepEqual(run('(prog2 :discard (values) :discard)'), ['NIL']);
  assert.deepEqual(run('(flet ((%defun () 2)) (%defun))'), ['2']);
  assert.deepEqual(run(`(defvar *documented* 55 "first")
    (defvar *documented* 23 "second")
    (values *documented* (documentation '*documented* 'variable))`), ['55', '"second"']);
  assert.deepEqual(run(`(macrolet ((my-value () (list 'or nil 4))) (my-value))`), ['4']);
  s.close();
});

test('declaration identifiers and type names exclude each other in either order', () => {
  const { s, run } = fixture();
  for (const [i, form] of ['(deftype # () t)', '(defstruct # value)', '(define-condition # () ())',
    '(defstruct (# (:type list)) value)'].entries()) {
    const a = 'extension-a' + i, b = 'extension-b' + i;
    run(`(declaim (declaration ${a}))`);
    assert.deepEqual(run(`(handler-case (eval '${form.replace('#', a)}) (error () :blocked))`), [':BLOCKED']);
    run(form.replace('#', b));
    assert.deepEqual(run(`(handler-case (proclaim '(declaration ${b})) (error () :blocked))`), [':BLOCKED']);
  }
  assert.deepEqual(run(`(handler-case (eval '(symbol-macrolet ((x 4)) (declare (special x)) x))
    (program-error () :blocked))`), [':BLOCKED']);
  assert.deepEqual(run(`(handler-case (eval '(let () (symbol-macrolet ((x 4)) (declare (special x)) x)))
    (program-error () :blocked))`), [':BLOCKED']);
  s.close();
});

test('WITH-COMPILATION-UNIT evaluates its option once and preserves the last result packet', () => {
  const { s, run } = fixture();
  try {
    assert.deepEqual(run(`(let ((n 0))
      (with-compilation-unit (:override (incf n))
        (with-compilation-unit (:override (incf n)))
        (values n (with-compilation-unit (:override t))
                  (funcall (compile nil '(lambda () 3))))))`), ['2', 'NIL', '3']);
    assert.deepEqual(run('(with-compilation-unit () (values))'), []);
    assert.deepEqual(run('(catch :out (with-compilation-unit () (throw :out 7)))'), ['7']);
  } finally { s.close(); }
});

test('unknown declaration names signal in the active compiler and respect live type and proclamation bindings', () => {
  const { s, run } = fixture(true);
  try {
    assert.deepEqual(run(`(block caught
      (handler-bind ((style-warning
                       (lambda (c) (return-from caught (simple-condition-format-arguments c)))))
        (eval '(let () (declare (unchecked tag)) nil))))`), ['(UNCHECKED)']);
    assert.deepEqual(run(`(handler-bind ((warning #'muffle-warning))
      (multiple-value-bind (fn warned failed)
          (compile nil '(lambda () (declare (unchecked)) 7))
        (values (funcall fn) warned failed)))`), ['7', 'T', 'NIL']);
    assert.deepEqual(run(`(deftype named () 'integer)
      (defclass item () ())
      (proclaim '(declaration unchecked))
      (handler-case
        (eval '(let ((x 4))
                 (declare (unchecked x) (named x) (integer x) ((integer 0 9) x))
                 (locally (declare (item y)) x)))
        (warning () :unexpected))`), ['4']);
    assert.deepEqual(run(`(handler-case (eval '(locally (declare (unknown-local)) t))
                           (style-warning () :warned))`), [':WARNED']);
  } finally { s.close(); }
});
