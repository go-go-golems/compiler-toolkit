import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Heap, printer, Session, World } from '../src/index.ts';

function fixture(stress = false) {
  const session = new Session(new World(new Heap({ stress, verify: stress })));
  const output = printer(session.world);
  return (text: string) => session.evaluate(text, 'recovery.lisp').map(x => output.print(x));
}

test('ordinary completion preserves zero and multiple values including :NO-ERROR outside the handlers', () => {
  const run = fixture();
  assert.deepEqual(run('(handler-case (values) (condition () 1))'), []);
  assert.deepEqual(run('(ignore-errors (values 1 2 3))'), ['1', '2', '3']);
  assert.deepEqual(run(`(handler-case (values)
      (:no-error (&optional (x 12) &rest rest) (values x rest)))`), ['12', 'NIL']);
  assert.deepEqual(run(`(handler-case
      (handler-case (values 1 2 3)
        (error () :wrong)
        (:no-error (a &rest rest) (error "in continuation ~S" (cons a rest))))
      (simple-error (e) (values :outer (simple-condition-format-arguments e))))`),
    [':OUTER', '((1 2 3))']);
  assert.deepEqual(run(`(multiple-value-bind (x c) (ignore-errors (error "problem"))
    (values x (typep c 'simple-error)))`), ['NIL', 'T']);
});

test('handler establishment is simultaneous, recursive signaling hides the running group and declines continue', () => {
  const run = fixture();
  assert.deepEqual(run(`(let ((events nil))
    (handler-bind ((condition (lambda (c) (declare (ignore c)) (push :outer events))))
      (handler-bind
          ((condition (progn (signal 'simple-condition) (lambda (c)
                        (declare (ignore c)) (push :first events) (signal 'simple-condition))))
           (simple-condition (lambda (c) (declare (ignore c)) (push :second events))))
        (signal 'simple-condition)))
    events)`), ['(:OUTER :SECOND :OUTER :FIRST :OUTER)']);
});

test('selected clauses execute only after cleanup and restoration, even through a caller in another unit', () => {
  const compiler = new Session();
  const program = compiler.compile(`
    (defparameter *where* :outside)
    (defparameter *events* nil)
    (defun try-recovery ()
      (handler-bind ((error (lambda (c)
                              (declare (ignore c))
                              (push (list :handle *where*) *events*)
                              (invoke-restart 'supply 12))))
        (restart-case
            (let ((*where* :inside))
              (unwind-protect (error "failure")
                (push (list :cleanup *where*) *events*)))
          (supply (x &optional (y (1+ x)))
            :report "Supply a replacement"
            (push (list :resume *where* (find-restart 'supply)) *events*)
            (values x y *events*)))))
    (try-recovery)`, 'exported.lisp');
  compiler.close();
  const runtime = new Session(new World(new Heap({ stress: true, verify: true })));
  const output = printer(runtime.world);
  assert.deepEqual(runtime.load(program).map(x => output.print(x)),
    ['12', '13', '((:RESUME :OUTSIDE NIL) (:CLEANUP :INSIDE) (:HANDLE :INSIDE))']);
  assert.deepEqual(runtime.evaluate(`(block done
    (handler-case (unwind-protect (error "first") (return-from done :replacement))
      (error () :wrong)))`).map(x => output.print(x)), [':REPLACEMENT']);
  runtime.close();
});

test('RESTART-BIND evaluates options in order and a returning action resumes its caller', () => {
  const run = fixture();
  assert.deepEqual(run(`(let ((events nil))
    (restart-bind
        ((retry (progn (push :action events) (lambda (x) (values x (1+ x))))
          :test-function (progn (push :test events) (lambda (c) (declare (ignore c)) t))
          :interactive-function (progn (push :input events) (lambda () (list 7)))
          :report-function (progn (push :report events) (lambda (s) (format s "Retry")))))
      (values (multiple-value-list (invoke-restart-interactively 'retry))
              (multiple-value-list (invoke-restart 'retry 10)) events)))`),
    ['(7 8)', '(10 11)', '(:REPORT :INPUT :TEST :ACTION)']);
  assert.deepEqual(run(`(flet ((answers () (list 7 :scale 3)))
      (restart-case (invoke-restart-interactively 'retry)
        (retry (x &key (scale 1 supplied)) :interactive answers
          :test (lambda (c) (null c)) :report "Retry"
          (values (* x scale) supplied))
        (retry () :wrong)))`), ['21', 'T']);
  assert.deepEqual(run("(with-simple-restart (retry \"Retry\") (invoke-restart 'retry))"), ['NIL', 'T']);
  assert.deepEqual(run('(with-simple-restart (retry "Retry") (values 1 2))'), ['1', '2']);
});

test('explicit associations compose by condition identity and restore the prior view', () => {
  const run = fixture();
  assert.deepEqual(run(`(let ((a (make-condition 'simple-condition))
                             (b (make-condition 'simple-condition)) (order nil))
    (restart-bind ((go-on (lambda () nil)))
      (let ((r (find-restart 'go-on)))
        (values (with-condition-restarts (progn (push :a order) a) (progn (push :r order) (list r))
                  (list (eq r (find-restart r a)) (find-restart r b)
                        (with-condition-restarts b (list r)
                          (list (eq r (find-restart r a)) (eq r (find-restart r b))))
                        (eq r (find-restart r))))
                order (eq r (find-restart 'go-on b))))))`),
    ['(T NIL (T T) T)', '(:R :A)', 'T']);
});

test('implicit association follows lexical macro expansion and applies only to the direct signal', () => {
  const run = fixture();
  assert.deepEqual(run(`(let ((other (make-condition 'simple-condition)) (n 0))
    (macrolet ((fail () '(error "try ~D" (incf n))))
      (handler-bind ((error (lambda (c)
          (invoke-restart 'supply (simple-condition-format-arguments c)
            (not (null (find-restart 'supply c))) (find-restart 'supply other)))))
        (restart-case (fail)
          (supply (&rest seen) (values seen n))))))`), ['((1) T NIL)', '1']);
  for (const signal of ["(signal 'simple-condition)", '(warn "problem")', '(cerror "try ~D" "bad ~D" 3)']) {
    assert.deepEqual(run(`(let ((other (make-condition 'simple-condition)))
      (handler-bind ((condition (lambda (c)
          (invoke-restart 'leave (not (null (find-restart 'leave c))) (find-restart 'leave other)))))
        (restart-case ` + signal + ` (leave (visible hidden) (values visible hidden)))))`),
      ['T', 'NIL'], signal);
  }
  assert.deepEqual(run(`(handler-bind ((error (lambda (c) (declare (ignore c))
      (invoke-restart 'leave (not (null (find-restart 'leave (make-condition 'simple-condition))))))))
    (restart-case (progn (error "nested")) (leave (visible) visible)))`), ['T']);
});

test('CHECK-TYPE retries the same generalized place and carries the original datum and expected type', () => {
  const run = fixture(true);
  assert.deepEqual(run(`(let ((xs (list :bad)) (i -1) (attempts 0) (seen nil))
    (symbol-macrolet ((here (nth (incf i) xs)))
      (handler-bind ((type-error
         (lambda (c)
           (push (list (type-error-datum c) (type-error-expected-type c)) seen)
           (store-value (if (= 1 (incf attempts)) :still-bad 17) c))))
        (values (check-type here integer "an integer") xs i seen))))`),
    ['NIL', '(17)', '0', '((:STILL-BAD INTEGER) (:BAD INTEGER))']);
  assert.deepEqual(run(`(let ((n 0) (ok 5))
    (values (check-type ok integer (incf n)) n))`), ['NIL', '0']);
});

test('ASSERT retries explicitly, delays argument evaluation and preserves programmatic CONTINUE', () => {
  const run = fixture();
  assert.deepEqual(run(`(let ((tests 0) (messages 0) (seen nil))
    (handler-bind ((simple-error (lambda (c)
          (push (simple-condition-format-arguments c) seen)
          (continue c))))
      (values (assert (= 3 (incf tests)) () "attempt ~D" (incf messages))
              tests messages seen)))`), ['NIL', '3', '2', '((2) (1))']);
  assert.deepEqual(run(`(let ((n 0) (xs (list :ok)))
    (values (assert t ((nth (incf n) xs)) "failure ~D" (incf n)) n))`), ['NIL', '0']);
});

test('interactive correction prompts only on request and updates selected places in source order', () => {
  const run = fixture();
  // Replace only the terminal boundary. The machine still calls the
  // interactive function and invokes the actual lexical restart.
  assert.deepEqual(run(`(let ((a 1) (xs (list 2)) (i -1) (seen nil))
    (flet ((ctk::prompt-assert (place old)
             (declare (ignore place)) (push old seen)
             (values (= old 2) 7)))
      (handler-bind ((error (lambda (c)
            (invoke-restart-interactively (find-restart 'continue c)))))
        (values (assert (= (car xs) 7) (a (nth (incf i) xs))) a xs i seen))))`),
    ['NIL', '1', '(7)', '0', '(2 1)']);
  assert.deepEqual(run(`(let ((x :bad))
    (flet ((ctk::prompt-value (place) (if (eq place 'x) 6 7)))
      (handler-bind ((type-error (lambda (c)
            (invoke-restart-interactively (find-restart 'store-value c)))))
        (values (check-type x integer) x))))`), ['NIL', '6']);
});
