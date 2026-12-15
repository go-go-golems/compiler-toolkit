import assert from 'node:assert/strict';
import test from 'node:test';
import { Heap, Session, World, printer } from '../src/index.ts';
import type { DebugStop } from '../src/index.ts';

function fixture(stress = true) {
  const output: [string, string][] = [];
  const h = new Heap({ stress, verify: stress });
  const s = new Session(new World(h)).output((text, channel) => output.push([channel, text]));
  const print = printer(s.world);
  const run = (source: string) => s.evaluate(source, 'trial.lisp').map(w => print.print(w));
  return { h, s, output, run };
}

test('a primitive failure carries its operands into a live Lisp handler before cleanup', () => {
  const { run } = fixture();
  assert.deepEqual(run(String.raw`
    (defparameter *events* nil)
    (defparameter *scope* :outside)
    (defun reciprocal (x)
      (let ((*scope* :inside))
        (unwind-protect (/ 2 3 x)
          (push (list :cleanup *scope*) *events*))))
    (handler-bind
      ((arithmetic-error
        (lambda (c)
          (push (list (type-of c) *scope* (arithmetic-error-operation c)
                      (arithmetic-error-operands c)) *events*)
          (invoke-restart 'supply 7))))
      (restart-case (reciprocal 0)
        (supply (a) (values a *scope* (reverse *events*)))))`),
    ['7', ':OUTSIDE', '((DIVISION-BY-ZERO :INSIDE / (2 3 0)) (:CLEANUP :INSIDE))']);
  for (const op of ['floor', 'ceiling', 'truncate', 'round', 'mod', 'rem']) {
    assert.deepEqual(run('(handler-case (' + op + ' 4 0) (division-by-zero (c) (arithmetic-error-operation c)))'),
      [op.toUpperCase()]);
  }
  assert.deepEqual(run('(handler-case (/ 0) (division-by-zero (c) (arithmetic-error-operands c)))'), ['(0)']);
});

test('the runtime distinguishes cell, type, control and argument failures', () => {
  const { run } = fixture();
  assert.deepEqual(run(`
    (list (handler-case missing (unbound-variable (c) (cell-error-name c)))
          (handler-case (missing-fn) (undefined-function (c) (cell-error-name c)))
          (handler-case (fdefinition '(setf no-place)) (undefined-function (c) (cell-error-name c)))
          (handler-case (car "X") (type-error (c) (list (type-error-datum c) (type-error-expected-type c))))
          (handler-case (throw (gensym) 9) (control-error () :caught))
          (handler-case (car) (program-error () :arity))
          (handler-case ((lambda (&key key) key) :bad t) (program-error () :keyword)))`),
    ['(MISSING MISSING-FN (SETF NO-PLACE) ("X" LIST) :CAUGHT :ARITY :KEYWORD)']);
  assert.throws(() => run('(error "bad ~A" :argument)'), /trial\.lisp:0: bad ARGUMENT/);
  assert.throws(() => run('(error)'), /argument count/);
  assert.deepEqual(run('(values 1 2)'), ['1', '2']);
});

test('a declining warning handler permits output, MUFFLE-WARNING exits through cleanup', () => {
  const { output, run } = fixture();
  assert.deepEqual(run(`
    (let ((trace nil))
      (values (handler-bind ((warning (lambda (c)
                    (unwind-protect (muffle-warning c) (push :clean trace)))))
                (warn "silent ~D" 42))
              trace (warn "use ~S" "later")))`), ['NIL', '(:CLEAN)', 'NIL']);
  assert.deepEqual(output, [['error', 'WARNING: use "later"\n']]);
  assert.deepEqual(run(`
    (with-output-to-string (s)
      (let ((*error-output* s)) (warn "captured ~A" 3)))`), ['"WARNING: captured 3\n"']);
  assert.equal(output.length, 1);
  assert.deepEqual(run(`(handler-case (warn (make-condition 'simple-warning) :format-control "unused")
    (type-error (c) (type-error-datum c)))`), ['(:FORMAT-CONTROL "unused")']);
  assert.equal(output.length, 1);
  assert.deepEqual(run(`
    (catch 'supersede
      (handler-bind ((warning (lambda (c)
          (unwind-protect (muffle-warning c) (throw 'supersede (values 4 5))))))
        (warn "changed")))`), ['4', '5']);
});

test('CERROR offers a lazy report and returns only through its own CONTINUE', () => {
  const { run } = fixture();
  assert.deepEqual(run(`
    (let ((report nil) (c (make-condition 'simple-error :format-control "bad")))
      (values
        (handler-bind ((error (lambda (obj)
            (setq report (list (eq c obj) (princ-to-string (find-restart 'continue obj))))
            (continue obj))))
          (cerror "accept ~D" c 7))
        report (continue) (store-value 1) (use-value 1)))`),
    ['NIL', '(T "accept 7")', 'NIL', 'NIL', 'NIL']);
  assert.deepEqual(run(`
    (values (handler-case (abort) (control-error () :abort))
            (handler-case (muffle-warning) (control-error () :warning))
            (handler-case (invoke-restart 'missing) (control-error () :missing)))`),
    [':ABORT', ':WARNING', ':MISSING']);
  assert.deepEqual(run(`
    (let ((stale nil))
      (restart-bind ((local (lambda () :ok))) (setq stale (find-restart 'local)))
      (values (restart-name stale) (find-restart stale)
              (handler-case (invoke-restart stale) (control-error () :inactive))))`),
    ['LOCAL', 'NIL', ':INACTIVE']);
});

test('reports write streamed text and invoke lexical closures, object output respects escaping', () => {
  const { run } = fixture();
  assert.deepEqual(run(String.raw`
    (define-condition at-offset (error) ((index :initarg :index :reader offset-of))
      (:report (lambda (obj stream)
        (write-string "abc" stream :start 1)
        (write-char #\Space stream)
        (format stream "~D ~~ ~S" (offset-of obj) "OK"))))
    (let* ((c (make-condition 'at-offset :index 37))
           (s (make-string-output-stream)))
      (let ((*print-escape* nil)) (print-object c s))
      (values (get-output-stream-string s) (get-output-stream-string s)
              (princ-to-string c) (prin1-to-string c)
              (format nil "~&~A~%~&~?" "x" "~S" '(2))))`),
    ['"bc 37 ~ \\"OK\\""', '""', '"bc 37 ~ \\"OK\\""', '"#<AT-OFFSET>"', '"x\n2"']);
  assert.deepEqual(run(`
    (define-condition custom (error) () (:report "literal"))
    (values (princ-to-string (make-condition 'custom))
            (princ-to-string (make-condition 'simple-error :format-control
               (lambda (s name) (princ name s)) :format-arguments '("computed"))))`),
    ['"literal"', '"computed"']);
});

test('the debugger hook executes with its previous value disabled and can recover without a client', () => {
  const { s, run } = fixture();
  s.debug(() => assert.fail('the hook should leave through a restart'));
  assert.deepEqual(run(`
    (let ((hook nil))
      (setq hook (lambda (c old)
        (invoke-restart 'result (list (eq hook old) *debugger-hook* (type-of c)))))
      (let ((*debugger-hook* hook))
        (restart-case (invoke-debugger (make-condition 'simple-error))
          (result (data) data))))`), ['(T NIL SIMPLE-ERROR)']);
});

test('a live debugger separates passive inspection, report callbacks and lexical transfer', () => {
  const { s, h, run } = fixture();
  let saved: DebugStop | undefined;
  s.debug(stop => {
    saved = stop;
    assert.equal(stop.describe().type, 'SIMPLE-ERROR');
    assert.equal(stop.report(), 'bad 5');
    const trace = stop.frames().describe();
    assert.equal(trace[0].name, 'FAIL-HERE');
    assert.equal(trace[0].file, 'trial.lisp');
    assert.ok(trace[0].end > trace[0].start);
    assert.ok(trace[0].args.some(a => a.name === 'X' && a.value === '4'));
    assert.ok(trace[0].locals.some(a => a.name === 'Y' && a.value === '5'));
    const choices = stop.restarts();
    assert.deepEqual(choices.describe().map(x => x.name), ['SUPPLY', 'SUPPLY']);
    assert.deepEqual(stop.evaluate('*reports*'), [0n]);
    assert.equal(choices.get('0').report(), 'Supply 1');
    assert.throws(() => s.evaluate('0'), /already evaluating/);
    const [value] = stop.evaluate('(list *scope* *reports*)');
    h.collect();
    assert.equal(choices.get('1').report(), 'second');
    choices.get('1').invoke(value);
    assert.fail('escaping restart returned');
  });
  assert.deepEqual(run(`
    (defparameter *reports* 0)
    (defparameter *scope* :outer)
    (defun fail-here (x)
      (let ((y (1+ x)) (*scope* :inner)) (error "bad ~D" y)))
    (restart-case (fail-here 4)
      (supply () :report (lambda (s) (format s "Supply ~D" (incf *reports*))) :wrong)
      (supply (v) :report "second" (values v *scope*)))`), ['(:INNER 1)', ':OUTER']);
  assert.ok(saved);
  const action = saved.restarts().get('1');
  assert.equal(action.name, 'SUPPLY');
  assert.throws(() => action.invoke(), /expired/);
  assert.throws(() => saved!.evaluate('1'), /expired/);
  assert.throws(() => saved!.report(), /expired/);
  assert.deepEqual(run('*reports*'), ['1']);
});

test('BREAK disables the hook, and break-on-signals pauses before normal handler search', () => {
  const { s, run } = fixture();
  const messages: string[] = [];
  s.debug(stop => {
    messages.push(stop.report());
    stop.restarts().get('0').interactive();
  });
  assert.deepEqual(run(`
    (let ((*debugger-hook* (lambda (c old) (declare (ignore c old)) (throw 'bad t)))
          (*break-on-signals* 'simple-condition) (trace nil))
      (values (break "first")
              (handler-bind ((condition (lambda (c) (push (princ-to-string c) trace))))
                (signal "second"))
              trace))`), ['NIL', 'NIL', '("second")']);
  assert.deepEqual(messages, ['first', 'second']);
});

test('returning interactive actions retain packets, leaving the stop runs protected cleanups exactly once', () => {
  const { s, run } = fixture();
  let calls = 0;
  s.debug(stop => {
    calls++;
    const packet = stop.restarts().get('0').interactive();
    assert.deepEqual(packet, [s.world.t, s.world.nil]);
  });
  assert.throws(() => run(`
    (defparameter *cleanup* 0)
    (unwind-protect
      (restart-bind ((retry (lambda (x) (values x nil)) :interactive-function (lambda () (list t))))
        (error "unhandled"))
      (incf *cleanup*))`), /unhandled/);
  assert.equal(calls, 1);
  assert.deepEqual(run('*cleanup*'), ['1']);
});
