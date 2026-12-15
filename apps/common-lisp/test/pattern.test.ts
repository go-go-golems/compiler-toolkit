import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Heap, Session, World, printer } from '../src/index.ts';

function fixture(stress = false) {
  const session = new Session(new World(new Heap({ stress, verify: stress })));
  const output = printer(session.world);
  return (source: string) => session.evaluate(source, 'patterns.lisp').map(x => output.print(x));
}

test('nested whole, empty, dotted and body patterns preserve the original tails and all body values', () => {
  const run = fixture(true);
  assert.deepEqual(run(`(let ((source (list (cons 1 2) nil 3 4)) (count 0))
    (destructuring-bind (&whole all (&whole sub a . b) () &body rest)
        (progn (setq count (+ count 1)) source)
      (values count (eq all source) (eq sub (car source)) a b (eq rest (cddr source)) rest)))`),
    ['1', 'T', 'T', '1', '2', 'T', '(3 4)']);
  assert.deepEqual(run("(destructuring-bind (&whole (a b) x y) '(1 2) (list a b x y))"), ['(1 2 1 2)']);
  assert.deepEqual(run("(destructuring-bind (a &rest (b . c)) '(1 2 . 3) (values a b c))"), ['1', '2', '3']);
  assert.deepEqual(run("(destructuring-bind (&rest x) 'z x)"), ['Z']);
});

test('optional, key and aux defaults run sequentially, supplied NIL counts and first duplicate wins', () => {
  const run = fixture();
  assert.deepEqual(run(`(let ((n 1))
    (destructuring-bind (a &optional ((b &optional (c (+ a b) pc))
                                       (list (setq n (+ n a))) pb)
                          &key ((:point (x . y)) (cons (+ b c) (setq n (+ n b))) px)
                          &aux (z (+ x y)))
        '(2) (values a b c pc pb x y px z n)))`),
    ['2', '3', '5', 'NIL', 'NIL', '8', '6', 'NIL', '14', '6']);
  assert.deepEqual(run(`(destructuring-bind (&optional (a (/ 1 0) pa) &rest args
                          &key (b (/ 1 0) pb) ((:point (x y)) nil supplied))
       '(nil :point (2 3) :b nil :b 9 :ignored 7 :allow-other-keys t)
       (values a pa b pb x y supplied (car args)))`),
    ['NIL', 'T', 'NIL', 'T', '2', '3', 'T', ':POINT']);
  assert.deepEqual(run("(destructuring-bind (&key &allow-other-keys) '(:a nil) (values))"), []);
  assert.deepEqual(run("(destructuring-bind (&key ((plain a) 1)) '(plain 4) a)"), ['4']);
});

test('SPECIAL applies to pattern variables and the dynamic binding ends at the body boundary', () => {
  const run = fixture();
  assert.deepEqual(run(`(defun read-dynamic () (declare (special var)) var)
    (let ((var 2))
      (declare (special var))
      (values (destructuring-bind (var &optional (b (read-dynamic))) '(7)
                (declare (special var)) (+ b (read-dynamic))) (read-dynamic)))`), ['14', '2']);
});

test('macro arguments remain syntax, &environment is live before defaults and RETURN-FROM names the macro', () => {
  const run = fixture(true);
  assert.deepEqual(run(`(defmacro inspect-use (&whole w (name &body forms)
                               &optional (v (macroexpand name env)) &environment env)
       "Expand NAME before evaluating the body."
       (declare (ignorable forms))
       (return-from inspect-use (list 'quote (list (car w) v (eq forms (cdr (cadr w))))))
       0)
    (macrolet ((answer () 42)) (inspect-use ((answer) (/ 1 0))))`),
    ['(INSPECT-USE 42 T)']);
  assert.deepEqual(run(`(defmacro dotted (head . tail) (list 'quote (cons head tail)))
    (dotted ok . end)`), ['(OK . END)']);
});

test('compiler macro argument offsets differ for FUNCALL but the complete form retains its identity', () => {
  const run = fixture();
  assert.deepEqual(run(`(define-compiler-macro (setf coordinate) (&whole w new place)
       (return-from coordinate (list w new place)))
    (let* ((fn (compiler-macro-function '(setf coordinate)))
           (source '(funcall #'(setf coordinate) 42 dest))
           (out (funcall fn source nil)))
      (values (eq source (car out)) (cdr out)
              (cdr (funcall fn '(coordinate 3 obj) nil))))`), ['T', '(42 DEST)', '(3 OBJ)']);
});

test('malformed pattern syntax and mismatched data fail before entering the body', () => {
  const run = fixture();
  for (const [pattern, data, reason] of [
    ['(a (a))', '(1 (2))', /duplicate destructuring variable/],
    ['(a &whole w)', '(1)', /misplaced/],
    ['(&rest a &body b)', '()', /misplaced/],
    ['(&environment env)', '()', /invalid &ENVIRONMENT/],
    ['((&environment env))', '(())', /invalid &ENVIRONMENT/],
    ['(&key ((:a)))', '()', /invalid destructuring keyword/],
    ['(&aux ((a . b) (cons 1 2)))', '()', /expected a destructuring variable/],
    ['(a &optional b &rest r)', '(1 . 2)', /expected a cons/],
    ['#1=(a . #1#)', '()', /circular destructuring pattern/],
    ['#1=(#1#)', '()', /circular destructuring pattern/],
    ['(() a)', '((2) 1)', /expected the end/],
    ['(a (b c))', '(1 (2))', /expected another element/],
    ['(a)', '(1 . 2)', /expected the end/],
    ['(&key a)', '(:b nil)', /unknown keyword/],
    ['(&key a)', '(:allow-other-keys nil :allow-other-keys t :b nil)', /unknown keyword/],
    ['(&key a)', '(:a)', /odd number/],
  ] as const) assert.throws(() => run("(destructuring-bind " + pattern + " '" + data + " (/ 1 0))"), reason);
});

test('backquote evaluates commas and splices once left-to-right, through vector and final dotted tail', () => {
  const run = fixture();
  assert.deepEqual(run(`(let ((n 0))
    \`(,(setq n (+ n 1)) ,@(list (setq n (+ n 1))) ,.(list (setq n (+ n 1)))
      #(four ,(setq n (+ n 1)) ,@(list (setq n (+ n 1)))) . ,(setq n (+ n 1))))`),
    ['(1 2 3 #(FOUR 4 5) . 6)']);
  assert.deepEqual(run("(let ((x '(a b))) \`(,@x . c))"), ['(A B . C)']);
  assert.deepEqual(run("(let ((x 5)) \`,x)"), ['5']);
  assert.throws(() => run("\`,@'(1 2)"), /splice requires/);
  assert.throws(() => run("\`(0 . ,@'(1 2))"), /splice requires/);
  assert.throws(() => run("\`#1=(a . #1#)"), /circular backquote/);
  assert.throws(() => run("\`#1=#(#1#)"), /circular backquote/);
});

test('a deeper inner splice distributes each delayed comma, matching the SBCL observations', () => {
  const run = fixture(true);
  assert.deepEqual(run(`(defmacro grouped (x) \`\`(0 ,,@x 3))
    (defmacro distributed (x) \`\`(0 ,@,@x 3))
    (defmacro single (x) \`\`(0 ,@,x 3))
    (defmacro in-vector (x) \`\`#(0 ,,@x 3))
    (values (grouped (1 2)) (distributed ((list 1) (list 2))) (single (list 1 2)) (in-vector (1 2)))`),
    ['(0 1 2 3)', '(0 1 2 3)', '(0 1 2 3)', '#(0 1 2 3)']);
});

test('an outer macro pattern can destructure the operator and pass through exact source identities', () => {
  const run = fixture();
  assert.deepEqual(run(`(defmacro mirror (&whole (op &rest raw)
                          (&whole pair key . val) &rest tail)
       (list 'quote (list op key val (eq pair (car raw)) (eq tail (cdr raw)))))
    (mirror (a . b) (/ 1 0))`), ['(MIRROR A B T T)']);
  assert.deepEqual(run(`(defmacro echo (x &environment env &body forms)
      (declare (ignore env)) "Return all supplied forms."
      \`(values ,x ,@forms))
    (echo 1 2 3)`), ['1', '2', '3']);
  assert.throws(() => run('(defmacro issue (&environment e &environment f) 1)'), /misplaced/);
});

test('backquote preserves symbols and active subexpressions at different depths', () => {
  const run = fixture();
  assert.deepEqual(run(`(defmacro capture (literal)
      \`\`(,local ,,literal . ,tail))
    (let ((local 1) (tail 3)) (capture (+ 1 1)))`), ['(1 2 . 3)']);
  assert.deepEqual(run(`(let ((atom (list 4)))
    (values (eq atom (car \`(,atom))) \`#() \`#(1 2) \`(,@nil ,@nil)))`), ['T', '#()', '#(1 2)', 'NIL']);
});

test('a runtime destructuring mismatch transfers to the active Lisp handler', () => {
  const run = fixture(true);
  assert.deepEqual(run(`
    (let ((actions 0))
      (values
       (handler-case (destructuring-bind (x (y z)) '(a (b)) (incf actions))
         (program-error () :missing))
       (handler-case (destructuring-bind (x () y) '(1 2 3) (incf actions))
         (program-error () :extra))
       actions))`), [':MISSING', ':EXTRA', '0']);
});
