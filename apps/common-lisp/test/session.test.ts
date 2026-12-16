import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Heap, printer, Repl, Session, World } from '../src/index.ts';

function fixture(stress = true) {
  const heap = new Heap({ stress, verify: stress });
  const s = new Session(new World(heap));
  const output = printer(s.world);
  const run = (source: string) => s.evaluate(source, 'trial.lisp').map(w => output.print(w));
  return { s, heap, run };
}

// CTK-CL-011/scripts/01-session.lisp captures the independent SBCL observations.
test('old closure keeps its mutable location, direct calls see redefinition', () => {
  const { s, run, heap } = fixture();
  assert.deepEqual(run(`
    (defun make-counter (n) (lambda (&optional (step 1)) (incf n step)))
    (defparameter *old* (make-counter 10))
    (funcall *old*)`), ['11']);
  heap.collect();
  assert.deepEqual(run(`
    (defun make-counter (n) (lambda (&optional (step 1)) (decf n step)))
    (values (funcall *old* 5) (funcall (make-counter 10) 5))`), ['16', '5']);
  assert.equal(s.describe().cells, 2);
  heap.verify();
});

test('pending packets, dynamic restoration and superseding transfers', () => {
  const { run } = fixture();
  assert.deepEqual(run(`
    (defparameter *observed* nil)
    (defparameter *x* 1)
    (catch 'out (let ((*x* 2))
      (unwind-protect (throw 'out (values *x* 9)) (setq *observed* *x*))))`), ['2', '9']);
  assert.deepEqual(run('(list *x* *observed*)'), ['(1 2)']);
  assert.deepEqual(run("(catch 'b (catch 'a (unwind-protect (throw 'a 1) (throw 'b 2))))"), ['2']);
  assert.deepEqual(run(`
    (catch (list 'other)
      (catch 'out
        (unwind-protect (throw 'out (values (list 1 2) (list 3)))
          (catch 'nested (throw 'nested (list 4 5))))))`), ['(1 2)', '(3)']);
  assert.deepEqual(run('(unwind-protect (values (list 1) (list 2)) (list 3))'), ['(1)', '(2)']);
});

test('nonlocal exits preserve destination demand and invalidate escaped targets', () => {
  const { run } = fixture();
  assert.deepEqual(run(`
    (block exit (funcall (lambda () (return-from exit (values 3 4)))) 5)`), ['3', '4']);
  assert.deepEqual(run('(list (block done (return-from done (values))) 8)'), ['(NIL 8)']);
  assert.deepEqual(run("(progn (catch 'a (throw 'a (values 1 2))) 3)"), ['3']);
  run('(defun escape () (lambda () (return-from escape 42))) (defparameter *out* (escape))');
  assert.throws(() => run('(funcall *out*)'), /inactive lexical exit/);
  assert.deepEqual(run('(values 23)'), ['23']);
});

test('GO crosses a closure and cleanup repeatedly, including a final tag', () => {
  const { run } = fixture();
  assert.deepEqual(run(`
    (let ((i 0) (sum 0))
      (tagbody top (incf i)
        (unwind-protect
          (funcall (lambda () (if (< i 4) (go top) (go end))))
          (incf sum i))
        (setq sum 0)
        end)
      (values i sum))`), ['4', '10']);
});

test('binding defaults are sequential, rest retains duplicate keywords and first value wins', () => {
  const { run } = fixture();
  run(`(defun collect (x &optional (y (1+ x) present) &rest tail
                       &key (z (+ x y) supplied) &aux (sum (+ y z)))
          (values present tail sum supplied))`);
  assert.deepEqual(run('(collect 2 4 :z 8 :z 9)'), ['T', '(:Z 8 :Z 9)', '12', 'T']);
  assert.deepEqual(run('(collect 2)'), ['NIL', 'NIL', '8', 'NIL']);
  assert.deepEqual(run("(apply 'collect 2 '(4 :z 0))"), ['T', '(:Z 0)', '4', 'T']);
  assert.throws(() => run('(collect 2 4 :bad 2)'), /unknown keyword/);
  assert.throws(() => run('(collect 2 4 :z)'), /odd number/);
  assert.throws(() => run('(collect)'), /too few/);
  assert.deepEqual(run('(collect 2 4 :bad 2 :allow-other-keys t)'),
    ['T', '(:BAD 2 :ALLOW-OTHER-KEYS T)', '10', 'NIL']);
  assert.throws(() => run('(collect 2 4 :bad 2 :allow-other-keys nil :allow-other-keys t)'), /unknown keyword/);
  assert.deepEqual(run('((lambda (&optional (x 9 p)) (values x p)) nil)'), ['NIL', 'T']);
  assert.throws(() => run('((lambda () 3) 5)'), /too many/);
});

test('parallel and sequential specials, defaults and skipped DEFVAR initializers', () => {
  const { run } = fixture();
  run('(defvar *x* 1) (defvar *x* (error "must skip")) (defun get-x () *x*)');
  assert.deepEqual(run(`
    (values (let ((*x* 2) (y (get-x))) y)
            (let* ((*x* 2) (y (get-x))) y)
            ((lambda (*x* &optional (y (get-x))) y) 3)
            *x*)`), ['1', '2', '3', '1']);
  assert.deepEqual(run(`
    (defvar *unbound*)
    (values (boundp '*unbound*)
            (let ((*unbound* nil)) (boundp '*unbound*))
            (let ((*x* 4)) (setq *x* 9) (symbol-value '*x*)))`), ['NIL', 'T', '9']);
});

test('zero results and multiple-value calls, padding, discards and saved packets', () => {
  const { run } = fixture();
  assert.deepEqual(run('(values)'), []);
  assert.deepEqual(run('(list (values) (values 2 3))'), ['(NIL 2)']);
  assert.deepEqual(run(`(multiple-value-call #'list (values) (values 1 2) 3)`), ['(1 2 3)']);
  assert.deepEqual(run(`(multiple-value-bind (x y z) (values (list 2) 9)
                           (multiple-value-prog1 (values x y z) (list 3)))`), ['(2)', '9', 'NIL']);
  assert.deepEqual(run('(multiple-value-list (values))'), ['NIL']);
});

test('shared captured mutations and transitive captures differ across factory calls', () => {
  const { run } = fixture();
  assert.deepEqual(run(`
    (defun pair (n)
      (list (lambda () (incf n)) (lambda () (lambda () n))))
    (let ((a (pair 3)) (b (pair 6)))
      (funcall (car a))
      (funcall (car a))
      (values (funcall (funcall (cadr a))) (funcall (funcall (cadr b)))))`), ['5', '6']);
  assert.deepEqual(run(`
    (labels ((even (x) (if (= x 0) t (odd (1- x))))
             (odd (x) (if (= x 0) nil (even (1- x)))))
      (values (even 6) (odd 7)))`), ['T', 'T']);
});

test('abrupt primitive errors run cleanups and report a source offset', () => {
  const { run } = fixture();
  run('(defparameter *visible* 10) (defparameter *saved* nil)');
  assert.throws(() => run(`
    (let ((*visible* 3))
      (unwind-protect (unknown-function 2) (setq *saved* (list *visible*))))`),
    /trial\.lisp:\d+: unbound function UNKNOWN-FUNCTION/);
  assert.deepEqual(run('(values *visible* *saved*)'), ['10', '(3)']);
  assert.deepEqual(run("(catch 'ok (unwind-protect (error \"bad\") (throw 'ok 42)))"), ['42']);
});

test('metadata follows a live literal vector through collection and release', () => {
  const { s, run, heap } = fixture();
  heap.collect();
  const library = s.describe().programs;
  const saved = s.world.retain(s.evaluate('(lambda () (list "old"))')[0]);
  run('(values)');
  heap.collect();
  assert.equal(s.describe().programs - library, 1);
  s.world.symbol(s.world.intern('EXTERNAL')).function.set(saved.get());
  saved.release();
  assert.deepEqual(run('(external)'), ['("old")']);
  s.world.symbol(s.world.intern('EXTERNAL')).function.clear();
  heap.collect();
  assert.equal(s.describe().programs, library);
  heap.verify();
});

test('Lisp recursion uses the VM stack and returns through every continuation', () => {
  const { s, run } = fixture(false);
  // Exceed the host call stack with a non-tail-recursive call at each depth.
  const n = 16384;
  assert.deepEqual(run(`
    (defun count-down (x) (if (= x 0) 0 (1+ (count-down (1- x)))))
    (count-down ${n})`), [String(n)]);
  assert.equal(s.describe().maximumDepth, n + 2); // entry, n recursive steps, base case
});

test('interactive input resumes only an unfinished suffix and binds history across submissions', () => {
  const { s } = fixture();
  const repl = new Repl(s), lines: string[] = [];
  const submit = (line: string) => repl.submit(line, x => lines.push(x));
  submit('(defparameter *n* 0) (incf *n*) (values');
  assert.equal(repl.incomplete, true);
  submit(' *n* 3)');
  assert.equal(repl.incomplete, false);
  submit('(list * / +)');
  submit('(lambda () 1)');
  assert.deepEqual(lines, ['*N*', '1', '1', '3', '(1 (1 3) (VALUES *N* 3))', '#<FUNCTION>']);
  assert.throws(() => submit(')'), /unexpected/);
  submit('(1+ *n*)');
  assert.equal(lines[lines.length - 1], '2');
});

test('a top-level form can change how the next form is read', () => {
  const { s, run } = fixture();
  const x = s.world.intern('X');
  s.world.readtable.macro('!', () => s.world.symbol(x).value.get());
  assert.deepEqual(run('(defparameter x 7) (+ ! 1)'), ['8']);
});

test('variable updates evaluate side effects before fetching the stored value', () => {
  const { run } = fixture();
  assert.deepEqual(run('(let ((x 0)) (values (incf x (setq x 1)) x))'), ['2', '2']);
  assert.deepEqual(run('(let ((x 0)) (values (decf x (setq x 1)) x))'), ['0', '0']);
  assert.deepEqual(run("(let ((x nil)) (push (progn (setq x (list 2)) 1) x) (values (pop x) x))"),
    ['1', '(2)']);
  assert.deepEqual(run('(let ((x nil)) (values (pop x) x))'), ['NIL', 'NIL']);
});

test('escaping local functions keep their code without an extra mutable location', () => {
  const { run, s, heap } = fixture();
  run('(defparameter *escaped* (flet ((f (xs) (car xs))) (lambda () (f (list 4)))))');
  heap.collect();
  assert.deepEqual(run('(funcall *escaped*)'), ['4']);
  assert.equal(s.describe().cells, 0);
  assert.deepEqual(run('(labels ((walk (n) (if (= n 0) n (walk (1- n))))) (walk 4))'), ['0']);
  assert.equal(s.describe().cells, 1);
});

test('history belongs to the initial world and only REPL evaluation advances it', t => {
  const s = new Session();
  t.after(() => s.close());
  const show = printer(s.world);
  const state = () => s.evaluate('(list * ** *** + ++ +++ / // /// -)').map(x => show.print(x));
  assert.deepEqual(state(), ['(NIL NIL NIL NIL NIL NIL NIL NIL NIL NIL)']);
  const repl = new Repl(s);
  repl.submit('(values 1 2)', () => {});
  new Repl(s).submit('(+ 2 3)', () => {});
  assert.deepEqual(state(), ['(5 1 NIL #1=(+ 2 3) (VALUES 1 2) NIL (5) (1 2) NIL #1#)']);
  assert.deepEqual(s.evaluate('(let ((* 9)) (list * (* 2 3)))').map(x => show.print(x)), ['(9 6)']);
  assert.equal(s.world.heap.integerValue(s.evaluate('*')[0]), 5n);
});
