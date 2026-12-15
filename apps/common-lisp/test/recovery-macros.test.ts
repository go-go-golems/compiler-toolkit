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
  const replies = ['', '(+ 2 5)', '(1+ *base*)'], prompts: string[] = [];
  const session = new Session().prompt(message => {
    prompts.push(message);
    return replies.shift();
  });
  const output = printer(session.world);
  const run = (text: string) => session.evaluate(text).map(x => output.print(x));
  assert.deepEqual(run(`(let ((a 1) (xs (list 2)) (i -1))
    (handler-bind ((error (lambda (c)
          (invoke-restart-interactively (find-restart 'continue c)))))
      (values (assert (= (car xs) 7) (a (nth (incf i) xs))) a xs i)))`),
    ['NIL', '1', '(7)', '0']);
  assert.deepEqual(run(`(defparameter *base* 0)
    (let ((x :bad) (*base* 5))
      (handler-bind ((type-error (lambda (c)
            (invoke-restart-interactively (find-restart 'store-value c)))))
        (values (check-type x integer) x)))`), ['NIL', '6']);
  assert.equal(prompts.length, 3);
  assert.match(prompts[0], /A.*1/);
  assert.match(prompts[1], /NTH.*2/);
  assert.match(prompts[2], /X/);
  session.close();
});

test('nested restart selection filters a restart associated only with the first condition', () => {
  const run = fixture();
  assert.deepEqual(run(`(symbol-macrolet ((first-failure (error "first")))
    (handler-bind ((simple-error (lambda (second)
                     (invoke-restart (find-restart 'choose second)))))
      (handler-bind ((simple-error (lambda (first) (declare (ignore first)) (error "second"))))
        (restart-case (restart-case first-failure (choose () :wrong))
          (choose () :outer)))))`), [':OUTER']);
  assert.deepEqual(run(`(restart-case (invoke-restart 'choose)
      (choose () :test (lambda (c) (declare (ignore c)) nil) :wrong)
      (choose () :ok))`), [':OK']);
  assert.deepEqual(run(`(restart-case (invoke-restart (car (compute-restarts)))
    (nil () :report "Anonymous" (values 1 2)))`), ['1', '2']);
});

test('restart reports are deferred, evaluated through the current stream and can call a lexical function', () => {
  const run = fixture();
  assert.deepEqual(run(`(let ((calls 0))
    (flet ((report-it (stream) (format stream "Report ~D" (incf calls))))
      (values (restart-case 1 (choose () :report report-it))
              calls
              (restart-case (format nil "~A" (find-restart 'choose))
                (choose () :report report-it))
              calls
              (with-simple-restart (again "Try ~D" 3)
                (format nil "~A" (find-restart 'again))))))`),
    ['1', '0', '"Report 1"', '1', '"Try 3"']);
});

test('malformed recovery expansions signal a program error through a live macro invocation', () => {
  const run = fixture();
  for (const form of ['(handler-case)', '(handler-case 1 (:no-error ()) (:no-error ()))',
    '(handler-bind ((condition)) nil)', '(restart-case 1 (retry () :report))',
    '(restart-bind ((retry (lambda () 1) :unknown nil)))', '(with-condition-restarts nil)',
    '(with-simple-restart (continue))', '(assert)', '(check-type x)']) {
    assert.deepEqual(run("(handler-case (macroexpand '" + form + ") (program-error () :ok))"), [':OK'], form);
  }
});

test('compiled and relocated recovery forms preserve lexical expansion and restart identity', () => {
  const compiler = new Session();
  const unit = compiler.compile(`
    (defun recover-in-file (input)
      (let ((c (make-condition 'simple-condition))
            (other (make-condition 'simple-condition))
            (seen nil))
        (handler-bind ((type-error (lambda (e) (store-value 9 e))))
          (check-type input integer))
        (handler-bind ((simple-error (lambda (e) (incf input) (continue e))))
          (assert (> input 9)))
        (restart-bind ((inspect-it (lambda (x) (1+ x))))
          (with-condition-restarts c (list (find-restart 'inspect-it))
            (push (list (invoke-restart (find-restart 'inspect-it c) input)
                        (find-restart 'inspect-it other)) seen)))
        (macrolet ((first-step (x) (list 'signal x)))
          (macrolet ((second-step (x &environment env)
                       (macroexpand (list 'first-step x) env)))
            (symbol-macrolet ((indirect (second-step c)))
              (handler-bind ((simple-condition
                               (lambda (e)
                                 (invoke-restart (find-restart 'save e)
                                     (find-restart 'save other)))))
                (restart-case indirect
                  (save (hidden)
                    (values input seen hidden (find-restart 'save))))))))))
    (defun suppressed ()
      (multiple-value-bind (value c) (ignore-errors (error "catch me"))
        (values value (typep c 'simple-error))))
    (with-simple-restart (exit "Exit") (invoke-restart 'exit))`, 'recovery-file.lisp');
  compiler.close();
  const target = new Session(new World(new Heap({ stress: true, verify: true })));
  // Shift the identities of user symbols and heap handles before relocation.
  target.evaluate("(defparameter unrelated (list 'dummy))");
  const output = printer(target.world);
  assert.deepEqual(target.load(unit).map(x => output.print(x)), ['NIL', 'T']);
  target.world.heap.collect();
  assert.deepEqual(target.evaluate('(recover-in-file :bad)').map(x => output.print(x)), ['10', '((11 NIL))', 'NIL', 'NIL']);
  assert.deepEqual(target.evaluate('(suppressed)').map(x => output.print(x)), ['NIL', 'T']);
  target.close();
});
