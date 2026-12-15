import assert from 'node:assert/strict';
import test from 'node:test';
import { Heap, printer, Session, World } from '../src/index.ts';

function run(s: Session, source: string, ...expected: string[]) {
  const out = printer(s.world);
  assert.deepEqual(s.evaluate(source).map(x => out.print(x)), expected, source);
}

test('DO and DO* retain old or new bindings, tag scopes and all exit values', () => {
  const s = new Session();
  try {
    run(s, `(let ((x :outside))
      (values (do ((x :inside) (y x)) (t y)) (do* ((x :inside) (y x)) (t y))))`, ':OUTSIDE', ':INSIDE');
    run(s, `(do ((x 1 y) (y 2 x) (i 0 (1+ i)) z (unchanged 3) (changed 3 nil))
               ((plusp i) (values x y z unchanged changed))
             (let ((local (+ x y))) (setq z local) (go later))
             (error "bad transfer") later)`, '2', '1', '3', '3', 'NIL');
    run(s, `(do* ((x 1 y) (y 2 x) (i 0 (1+ i))) ((plusp i) (values x y)))`, '2', '2');
    run(s, '(do () (t (values)))');
    run(s, '(do () (t))', 'NIL');
    run(s, `(let ((log nil))
      (values (do ((x (return :init))) (nil))
              (do* ((i 0 (1+ i))) (nil)
                (unwind-protect (when (plusp i) (return i)) (push i log)))
              log))`, ':INIT', '1', '(1 0)');
    run(s, `(let ((x :outer)) (declare (special x))
      (flet ((read-x () (declare (special x)) x))
        (values (do ((x 1 (1+ x))) ((= x 3) (read-x)) (declare (special x))) (read-x))))`, '3', ':OUTER');
  } finally { s.close(); }
});

test('LOOP order covers all initializers, stepped groups and body-position tests', () => {
  const s = new Session();
  try {
    run(s, `(loop (return (values :simple 2)))`, ':SIMPLE', '2');
    run(s, `(let ((n 0))
      (loop for x = (incf n) for i below 2 collect x into xs finally (return (values xs n))))`, '(1 2)', '3');
    run(s, `(let ((n 0)) (loop for i below 0 for x = (incf n) finally (return n)))`, '0');
    run(s, `(let ((x :outer)) (loop with x = :inner and y = x with z = x
      for i below 1 initially (setq x :init) return (list x y z)))`, '(:INIT :OUTER :INNER)');
    run(s, `(loop for x = y then (1+ x) with y = 2 repeat 4 collect x)`, '(2 3 4 5)');
    run(s, `(loop repeat 7 for a = 0 then b and b = 1 then (+ a b) collect a)`, '(0 1 1 2 3 5 8)');
    run(s, `(loop for (a b) = '(0 1) then (list b (+ a b)) repeat 5 collect (cons a b))`,
      '((0 . 1) (1 . 1) (1 . 2) (2 . 3) (3 . 5))');
    run(s, `(loop for i below 4 for j = i collect j)`, '(0 1 2 3)');
    run(s, `(loop for i from 2 to 8 by 2 collect i until (= i 4) collect (- i))`, '(2 -2 4)');
    run(s, `(let ((log nil))
      (loop for i by (progn (push :by log) 2)
            below (progn (push :bound log) 5)
            from (progn (push :start log) 1)
            initially (push :init log) do (push i log)
            finally (push :final log) finally (return (reverse log))))`,
      '(:BY :BOUND :START :INIT 1 3 :FINAL)');
    run(s, `(let ((n 0)) (loop repeat (progn (incf n) -2) do (error "body") finally (return n)))`, '1');
    run(s, '(loop for i below 2 and j = 0 then i finally (return (list i j)))', '(2 1)');
    run(s, '(loop for i below 3 and x across #(10) finally (return (list i x)))', '(0 10)');
    run(s, '(loop for x on (cons 1 2) finally (return x))', '2');
    run(s, '(loop for x on (list 1 2) initially (return x))', '(1 2)');
    run(s, `(loop as i downfrom 5 to 1 by 2 collecting i)`, '(5 3 1)');
    run(s, `(loop for x from 0 to 1 by 1/3 sum x)`, '2');
    run(s, `(loop for x across (make-array 5 :fill-pointer 3 :initial-contents '(1 2 3 4 5)) sum x)`, '6');
    run(s, `(loop for c across "🐾λ" collect (char-code c))`, '(128062 955)');
    run(s, `(let ((n 0))
      (loop for x on '(1 2 3 4 . end) by (progn (incf n) #'cddr)
            collect (car x) into heads finally (return (values n heads))))`, '1', '(1 3)');
    run(s, `(loop for (x nil . y) in '((1 2 3) (4)) collect (list x y))`, '((1 (3)) (4 NIL))');
  } finally { s.close(); }
});

test('lexical LOOP-FINISH targets, IT, early exits and finalization preserve full packets', () => {
  const s = new Session();
  try {
    run(s, `(loop named outer for i below 3
                collect (loop for j from 0 until (= i j) collect j
                              do (when (plusp j) (loop-finish))) into r
                finally (return-from outer (values :normal r)))`, ':NORMAL', '(NIL (0) (0 1))');
    run(s, `(loop named scan for x in '(nil 0 2) when x return (values x :good)
                finally (return-from scan :bad))`, '0', ':GOOD');
    run(s, `(loop repeat 1 do (loop-finish) finally (return (values)))`);
    run(s, `(let ((n 0)) (loop named test for i below 3
      when (progn (incf n) (and (= i 2) (list :yes))) collect it into xs and do (incf n)
      else collect :no into xs end finally (return-from test (values n xs))))`, '4', '(:NO :NO (:YES))');
    run(s, `(loop for i below 4 if (evenp i) if (zerop i) collect :zero else collect :two end
                                else collect :odd)`, '(:ZERO :ODD :TWO :ODD)');
    run(s, `(loop for x in '(nil nil :found) when x return it)`, ':FOUND');
    run(s, "(let ((it :outer)) (loop for x in '(nil 2) unless x collect it else collect it))", '(NIL :OUTER)');
    run(s, "(let ((it :outer)) (loop for x in '(nil 2) when x collect it and collect it))", '(2 :OUTER)');
    run(s, `(values (loop repeat 0 always nil) (loop repeat 0 never t)
                 (loop repeat 0 thereis :wrong) (loop for x below 3 always (evenp x) finally (return :wrong))
                 (loop repeat 1 never t finally (return :wrong))
                 (loop repeat 1 thereis :witness finally (return :wrong)))`, 'T', 'T', 'NIL', 'NIL', 'NIL', ':WITNESS');
    run(s, `(let ((log nil))
      (loop do (unwind-protect (loop-finish) (push :cleanup log))
            finally (push :final log) (return log)))`, '(:FINAL :CLEANUP)');
    run(s, `(handler-case (macroexpand-1 '(loop with i for i from 0)) (program-error () :rejected))`, ':REJECTED');
  } finally { s.close(); }
});

test('typed destructuring and compatible accumulators preserve contribution ownership', () => {
  const s = new Session();
  try {
    run(s, `(loop with (a (b . c)) of-type (fixnum (float . double-float))
             return (list a (floatp b) (typep c 'double-float)))`, '(0 T T)');
    run(s, `(loop with (a b) of-type fixnum return (list a b))`, '(0 0)');
    run(s, `(loop repeat 0 sum 1 into n of-type double-float finally (return (typep n 'double-float)))`, 'T');
    run(s, `(loop for x below 4 counting (oddp x) summing x)`, '8');
    run(s, `(loop for x in '(-1 -2 -3) maximize x into hi minimizing x into lo
                 finally (return (values hi lo)))`, '-1', '-3');
    run(s, `(let ((copy (list 2 3)) (share (list 4)))
      (loop repeat 1 collect 1 into xs append nil into xs appending copy into xs
        nconcing share into xs collect 5 into xs finally
        (return (values xs copy share (eq (cdr xs) copy) (eq (nthcdr 3 xs) share)))))`,
      '(1 2 3 4 5)', '(2 3)', '(4 5)', 'NIL', 'T');
    run(s, `(loop repeat 1 collect 1 into a do (assert (= (first a) 1)))`, 'NIL');
  } finally { s.close(); }
});

test('package and hash drivers consume real iterator packets through a fresh link and collection', () => {
  const compiler = new Session();
  const file = compiler.compile(`
    (defun scan-table (h)
      (let ((calls 0))
        (loop for (a . b) being each hash-value in (progn (incf calls) h) using (hash-key k)
              do (remhash k h)
              sum (+ a b) into sum collect k into keys
              finally (return (values calls sum (sort keys #'<) (hash-table-count h))))))
    (defun scan-packages ()
      (values (loop for s being each symbol in :source count s)
              (loop for s being the present-symbols of :source count s)
              (loop for s being each external-symbol in :source collect (symbol-name s))
              (let ((*package* (find-package :source))) (loop for s being the symbols count s))))
  `);
  compiler.close();
  const s = new Session(new World(new Heap({ stress: true, verify: true })));
  try {
    s.load(file);
    s.world.heap.collect();
    run(s, `(let ((h (make-hash-table)))
      (setf (gethash 2 h) '(7 . 3) (gethash 1 h) '(8 . 2)) (scan-table h))`, '1', '20', '(1 2)', '0');
    run(s, `(let ((h (make-hash-table)))
      (setf (gethash nil h) nil)
      (loop for k being the hash-keys of h using (hash-value v) collect (list k v)))`, '((NIL NIL))');
    s.evaluate('(defpackage :base (:use) (:export #:shared)) (defpackage :source (:use :base) (:intern #:secret) (:export #:visible))');
    run(s, '(scan-packages)', '3', '2', '("VISIBLE")', '3');
  } finally { s.close(); }
});
