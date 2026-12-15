import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Heap, printer, Session, World } from '../src/index.ts';

function fixture(stress = false) {
  const world = new World(new Heap({ stress, verify: stress }));
  const session = new Session(world), output = printer(world);
  return (text: string) => session.evaluate(text, 'places.lisp').map(x => output.print(x));
}

test('SETF interleaves pairs, PSETF delays writes and INCF reads after the delta', () => {
  const run = fixture(true);
  assert.deepEqual(run(`
    (let ((i 0) (a 2) (b 3) (xs (list 4 5)))
      (values (setf a b b (+ a 1))
              (psetq a b b a)
              (psetf (nth (incf i) xs) a a (nth i xs))
              (incf (nth (decf i) xs) (progn (setf (car xs) 7) 2))
              a b xs i))`), ['4', 'NIL', 'NIL', '9', '5', '3', '(9 4)', '0']);
  assert.deepEqual(run('(values (setf) (psetf) (psetq) (rotatef))'), ['NIL', 'NIL', 'NIL', 'NIL']);
});

test('VALUES composes receivers, truncates excess results and pads missing stores', () => {
  const run = fixture();
  assert.deepEqual(run(`
    (let (a b c)
      (values (multiple-value-list (setf (values (values a b) c) (values 1 2 3)))
              a b c (multiple-value-setq (a b c) (values 8 9)) a b c))`),
    ['(1 2)', '1', 'NIL', '2', '8', '8', '9', 'NIL']);
  assert.deepEqual(run('(setf (values) (values 1 2))'), []);
  assert.deepEqual(run(`
    (let ((a 1) (b 2) (c 3) (d 4))
      (values (multiple-value-list (shiftf (values a b) (values c d) (values 5)))
              a b c d (rotatef (values a b) c) a b c))`),
    ['(1 2)', '3', '4', '5', 'NIL', 'NIL', '5', 'NIL', '3']);
});

test('the GET-SETF-EXPANSION packet is executable syntax with fresh, parallel name lists', () => {
  const run = fixture(true);
  run(`
    (defmacro store-one (place expr &environment env)
      (multiple-value-bind (names forms vars writer reader) (get-setf-expansion place env)
        (declare (ignore reader))
        \`(let* (,@(mapcar #'list names forms) (,(car vars) ,expr)) ,writer)))`);
  assert.deepEqual(run(`
    (let ((xs (list 1 2)) (i -1))
      (symbol-macrolet ((here (nth (incf i) xs)))
        (values (store-one here 7) i xs)))`), ['7', '0', '(7 2)']);
  assert.deepEqual(run(`
    (multiple-value-bind (a b c) (get-setf-expansion '(nth 1 xs))
      (values (= (length a) (length b)) (length c) (eq (car a) (car c))))`), ['T', '1', 'NIL']);
});

test('short and long DEFSETF, supplied-p, computed keywords and multiple stores', () => {
  const run = fixture();
  run(`
    (defun head-of (p) (car p))
    (defun set-head (p val) (rplaca p val) val)
    (defsetf head-of set-head)
    (defun both (pair) (values (car pair) (cdr pair)))
    (defsetf both (pair) (a b)
      \`(progn (rplaca ,pair ,a) (rplacd ,pair ,b) (values ,a ,b)))
    (defsetf slot-of (xs &optional (n 0) &key (offset n supplied)) (new)
      \`(setf (nth (if ,supplied (+ ,n ,offset) ,offset) ,xs) ,new)))`);
  assert.deepEqual(run(`
    (let ((p (cons 1 2)) (i 0))
      (values (incf (head-of p))
              (multiple-value-list (setf (both (progn (incf i) p)) (values 7 9)))
              i p))`), ['2', '(7 9)', '1', '(7 . 9)']);
  assert.deepEqual(run(`
    (let ((xs (list 1 2 3)) (key :offset))
      (setf (slot-of xs) 7 (slot-of xs 1) 8 (slot-of xs 1 key 1) 9)
      xs)`), ['(7 8 9)']);
});

test('DEFINE-MODIFY-MACRO delays reads, honors the lexical environment and forwards rest arguments', () => {
  const run = fixture();
  run(`(define-modify-macro addf (&optional (delta 1) &rest more) +)`);
  assert.deepEqual(run(`
    (let ((x 5))
      (symbol-macrolet ((a x))
        (values (addf a) (addf a (setq x 7) 3 5) x)))`), ['6', '22', '22']);
});
