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
    ['(1)', '3', '4', '5', 'NIL', 'NIL', '5', 'NIL', '3']);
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
      \`(setf (nth (if ,supplied (+ ,n ,offset) ,offset) ,xs) ,new))`);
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

test('selectors, NTH, one-dimensional arrays, bit vectors, strings and APPLY are ordinary setters', () => {
  const run = fixture(true);
  assert.deepEqual(run(`
    (let ((xs (list (list 1 2) 3)) (v (vector 4 5)) (bits (copy-seq #*010)) (s (copy-seq "aa")))
      (setf (cadar xs) 6 (second xs) 7 (elt v 1) 8 (apply #'aref v '(0)) 9
            (bit bits 0) 1 (sbit bits 1) 0 (char s 1) #\\🦉)
      (funcall #'(setf car) 42 (car xs))
      (values xs (svref v 0) (row-major-aref v 1) bits s))`),
    ['((42 6) 7)', '9', '8', '#*100', '"a🦉"']);
  assert.deepEqual(run(`
    (let ((xs (list 1 2 3 4)) (v (vector 5 6 7 8)))
      (setf (subseq xs 1) xs (subseq v 1 4) xs (subseq xs 0) (list 9))
      (values xs v))`), ['(9 1 2 3)', '#(5 1 1 2)']);
  assert.throws(() => run('(setf (char (copy-seq "abc") 0) 1)'), /expected a character/);
  assert.throws(() => run('(setf (elt (list 1) 1) 2)'), /index out of bounds/);
});

test('PUSH, PUSHNEW and POP evaluate item, place and keyword expressions once before access', () => {
  const run = fixture(true);
  assert.deepEqual(run(`
    (let ((xs (list nil)) (n 0))
      (push (incf n) (car (progn (incf n) xs)))
      (pushnew (incf n) (car (progn (incf n) xs)) :test (progn (incf n) #'=))
      (pushnew 1 (car xs))
      (values (pop (car (progn (incf n) xs))) xs n))`), ['3', '((1))', '6']);
  assert.deepEqual(run(`
    (let ((xs (list (list 2))))
      (pushnew (list 2 3) xs :key #'car :test #'=)
      (pushnew (list 4) xs :key #'car :test-not #'/=)
      xs)`), ['((4) (2))']);
});

test('nested GETF retains place effects, updates the first key and removes one property', () => {
  const run = fixture(true);
  assert.deepEqual(run(`
    (let ((xs (list nil)) (i 0))
      (incf (getf (getf (car (progn (incf i) xs)) :inner) :count (incf i)) (incf i))
      (values (getf (getf (car xs) :inner) :count) i
              (remf (getf (car xs) :inner) :count)
              (remf (getf (car xs) :inner) :count)
              (getf (car xs) :inner)))`), ['5', '3', 'T', 'NIL', 'NIL']);
  assert.deepEqual(run(`
    (let ((sym (gensym)) (n 0))
      (setf (symbol-plist sym) (list :a 1 :b 2 :b 3))
      (setf (get sym :b (incf n)) 7)
      (values (get sym :b) (remprop sym :b) (get sym :b) n
              (multiple-value-list (get-properties (symbol-plist sym) '(:b)))))`),
    ['7', 'T', '3', '1', '(:B 3 (:B 3))']);
});

test('bit-field locations deposit into the underlying place, including bignums', () => {
  const run = fixture();
  assert.deepEqual(run(`
    (let ((v (vector -1)) (n -1) (field (byte 4 70)))
      (setf (ldb field (aref v (incf n))) 2)
      (values (ldb field (aref v 0)) (mask-field (byte 4 0) (aref v 0))
              (setf (mask-field (byte 3 2) (aref v 0)) 8)
              (ldb (byte 5 0) (aref v 0)) n))`), ['2', '15', '8', '11', '0']);
});

test('a custom expander wins over a macro and receives the lexical environment', () => {
  const run = fixture(true);
  run(`
    (defmacro alias-of (x) (declare (ignore x)) 'bad)
    (define-setf-expander alias-of (x &environment env) (get-setf-expansion x env))`);
  assert.deepEqual(run(`
    (let ((a (list 9)))
      (symbol-macrolet ((x (car a)))
        (values (decf (alias-of x)) a)))`), ['8', '(8)']);
  assert.deepEqual(run(`
    (let ((a 3))
      (macrolet ((alias-of (x) x))
        (setf (alias-of a) 11) a))`), ['11']);
  run('(define-setf-expander malformed (x) (values x))');
  assert.throws(() => run('(setf (malformed x) 3)'), /five values/);
});

test('fallback resolves global and local SETF function names at the call site', () => {
  const run = fixture();
  run(`
    (defun field-of (x) (car x))
    (defun (setf field-of) (value x) (setf (car x) value))`);
  assert.deepEqual(run(`
    (let ((x (list 1 2)))
      (incf (the integer (field-of x)) 3)
      (flet (((setf field-of) (value obj) (setf (second obj) value)))
        (setf (field-of x) 8))
      x)`), ['(4 8)']);
});

// SBCL observations are recorded in CTK-CL-012/scripts/places-probe.lisp
// and sources/places-sbcl-b.txt. This catches eagerly reading x while the
// second place's subforms have yet to execute.
test('SHIFTF prepares every location before accessing the first value', () => {
  const run = fixture();
  assert.deepEqual(run(`
    (let ((x 1) (xs (list 2)))
      (values (shiftf x (car (progn (setq x 7) xs)) 3) x xs))`), ['7', '2', '(3)']);
});

test('user-defined multi-store places participate in exchange and nested VALUES assignment', () => {
  const run = fixture(true);
  run(`
    (define-setf-expander ends-of (pair)
      (let ((x (gensym)) (a (gensym)) (b (gensym)))
        (values (list x) (list pair) (list a b)
                \`(progn (rplaca ,x ,a) (rplacd ,x ,b) (values ,a ,b))
                \`(values (car ,x) (cdr ,x)))))`);
  assert.deepEqual(run(`
    (let ((p (cons 1 2)) (q (cons 3 4)) (count 0) answer)
      (rotatef (ends-of (progn (incf count) p)) (ends-of (progn (incf count) q)))
      (values count (car p) (cdr p) (car q) (cdr q)
              (multiple-value-list (setf (values (ends-of p) answer) (values 9 8)))
              (car p) (cdr p) answer))`), ['2', '3', '4', '1', '2', '(9 8)', '9', 'NIL', '8']);
});

test('symbol-macro places honor lexical masking, SETQ and multiple assignment', () => {
  const run = fixture();
  assert.deepEqual(run(`
    (let ((pair (list 1 2)))
      (symbol-macrolet ((x (first pair)) (y (second pair)))
        (setq x 8)
        (psetq x y y x)
        (values (let ((x 7)) (incf x)) x y (multiple-value-setq (x y) (values 4 5)) pair)))`),
    ['8', '2', '8', '4', '(4 5)']);
  assert.deepEqual(run(`
    (defparameter *outside* 1)
    (values (let ((*outside* 5)) (incf (symbol-value '*outside*) 3)) *outside*)`), ['8', '1']);
});

test('SHIFTF transfers whole incoming packets but returns only the old primary value', () => {
  const run = fixture(true);
  assert.deepEqual(run(`
    (let ((left 7) (right 9) (count 0))
      (values (multiple-value-list
                (shiftf (values left right) (progn (incf count) (values 11 12))))
              left right count
              (multiple-value-list (multiple-value-setq () (values :first :other)))
              (multiple-value-list (multiple-value-setq () (progn (incf count) (values))))
              count))`), ['(7)', '11', '12', '1', '(:FIRST)', '(NIL)', '2']);
});

test('macro and special operator reflection does not turn them into ordinary calls', () => {
  const run = fixture(true);
  assert.deepEqual(run(`
    (defmacro test-reflection (value) value)
    (values (eq (fdefinition 'test-reflection) (macro-function 'test-reflection))
            (eq (symbol-function 'test-reflection) (macro-function 'test-reflection))
            (eq (fdefinition 'setq) 'setq)
            (eq (symbol-function 'if) 'if)
            (handler-case (funcall 'test-reflection :bad) (undefined-function () :macro))
            (handler-case (funcall 'setq :bad) (undefined-function () :special)))`),
    ['T', 'T', 'T', 'T', ':MACRO', ':SPECIAL']);
});

test('function-name errors retain the entire malformed name and specify its accepted type', () => {
  const run = fixture(true);
  assert.deepEqual(run(`
    (flet ((invalid (fn x)
             (handler-case (funcall fn x)
               (type-error (c)
                 (let ((type (type-error-expected-type c)))
                   (and (eq (type-error-datum c) x) (not (typep x type))
                        (typep 'foo type) (typep '(setf foo) type)))))))
      (values (invalid #'fboundp '(setf . foo))
              (invalid #'fdefinition '(setf foo . tail))
              (invalid #'fmakunbound '(setf 10))
              (invalid #'fdefinition 4)
              (invalid #'fboundp '(setf x y))))`), ['T', 'T', 'T', 'T', 'T']);
});

test('the universal type can precede an OTHERWISE clause in TYPECASE', () => {
  const run = fixture();
  assert.deepEqual(run(`(typecase 7 (string :no) (t (values :yes 7)) (otherwise :no))`), [':YES', '7']);
});

test('DEFSETF and DEFINE-MODIFY-MACRO retain documentation across file linking', () => {
  const compiler = new Session();
  const unit = compiler.compile(`
    (defun read-first (xs) (car xs))
    (defun put-first (xs new) (rplaca xs new) new)
    (defsetf read-first put-first "Short writer")
    (defun read-next (xs) (cadr xs))
    (defsetf read-next (xs) (new)
      (declare (ignorable xs))
      "Long writer"
      (list 'setf (list 'cadr xs) new))
    (define-modify-macro add-one () 1+ "Increment once")
  `, 'writer-definitions.lisp');
  compiler.close();
  compiler.world.heap.collect();
  const target = new Session(new World(new Heap({ stress: true, verify: true })));
  try {
    target.load(unit);
    const output = printer(target.world);
    const packet = target.evaluate(`
      (let ((xs (list 0 1)))
        (values (documentation 'read-first 'setf)
                (documentation 'read-next 'setf)
                (documentation 'add-one 'function)
                (documentation (macro-function 'add-one) t)
                (setf (read-first xs) 5) (add-one (read-next xs)) xs))`);
    assert.deepEqual(packet.map(x => output.print(x)),
      ['"Short writer"', '"Long writer"', '"Increment once"', '"Increment once"', '5', '2', '(5 2)']);
  } finally { target.close(); }
});
