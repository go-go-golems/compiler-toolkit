import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Heap, printer, Session, World } from '../src/index.ts';

function fixture() {
  const s = new Session(new World(new Heap({ stress: true, verify: true })));
  const output = printer(s.world);
  return (text: string) => s.evaluate(text, 'callbacks.lisp').map(w => output.print(w));
}

test('mapping calls use primary values, walk the shortest list and retain partial results', () => {
  const run = fixture();
  assert.deepEqual(run(`
    (let ((xs (list 1 2 3)))
      (values (mapcar #'list xs '(a b))
              (maplist #'length xs)
              (eq xs (mapl #'cdr xs))
              (eq xs (mapc #'identity xs))
              (mapcar (lambda (x) (if (oddp x) (values) (values x x))) xs)
              (mapcan (lambda (x) (when (oddp x) (list x x))) xs)
              (mapcon (lambda (x) (list (length x))) xs)))`),
    ['((1 A) (2 B))', '(3 2 1)', 'T', 'T', '(NIL 2 NIL)', '(1 1 3 3)', '(3 2 1)']);
});

test('a callback can abandon two host calls, running both cleanups in dynamic order', () => {
  const run = fixture();
  assert.deepEqual(run(`
    (defvar *log* nil)
    (defvar *x* 0)
    (block done
      (let ((*x* 1))
        (unwind-protect
          (mapcar (lambda (x)
            (let ((*x* x))
              (unwind-protect
                (mapcar (lambda (y) (return-from done (values (list y) (list *x*)))) '(answer))
                (push *x* *log*)))) '(2 3))
          (push *x* *log*)))
      42)`), ['(ANSWER)', '(2)']);
  assert.deepEqual(run('(values *x* *log*)'), ['0', '(1 2)']);
  assert.deepEqual(run(`
    (catch 'end (mapcar (lambda (x)
      (unwind-protect (throw 'end 1) (throw 'end (list x)))) '(4 5)))`), ['(4)']);
  run('(defparameter *exit* (block done (lambda (x) (return-from done x))))');
  assert.throws(() => run("(mapcar *exit* '(1))"), /inactive lexical exit/);
  assert.deepEqual(run("(mapcar #'1+ '(1))"), ['(2)']);
});

test('function and value cells, unbinding, gensym and copying shared trees', () => {
  const run = fixture();
  assert.deepEqual(run(`
    (defvar *a* 1)
    (defun observe () *a*)
    (let ((*a* 2) (*gensym-counter* 17))
      (makunbound '*a*)
      (values (boundp '*a*) (set '*a* 9)
              (funcall (symbol-function 'observe))
              (eq (fdefinition 'observe) #'observe)
              (symbol-name (gensym "CELL")) (symbol-name (gensym 3))
              (eq (gensym 1) (gensym 1)) *gensym-counter*))`),
    ['NIL', '9', '9', 'T', '"CELL17"', '"G3"', 'NIL', '18']);
  assert.deepEqual(run(`
    (let* ((x (cons 'a 'b)) (y (copy-tree (cons x x))))
      (rplaca (car y) 'z) (values x y *a* (fboundp (fmakunbound 'observe))))`),
    ['(A . B)', '((Z . B) A . B)', '1', 'NIL']);
});
