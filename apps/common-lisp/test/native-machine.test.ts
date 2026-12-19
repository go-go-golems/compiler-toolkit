import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { nativeWindow } from '@go-go-golems/ctk-run/window';
import { Heap, native, printer, Session, World, type RegionEvent } from '../src/index.ts';
import { header } from '../src/world/native-abi.ts';
import { web } from './native-web.ts';

function fixture(t: TestContext, stress = false) {
  const heap = new Heap({ stress, verify: true });
  const s = new Session(new World(heap));
  t.after(() => s.close());
  const output = printer(s.world);
  const check = (source: string, ...expected: string[]) =>
    assert.deepEqual(s.evaluate(source, 'live.lisp').map(w => output.print(w)), expected, source);
  return { s, heap, check };
}

test('the ordinary path runs every region, including defaults and recursive closures, with both specializations disabled', t => {
  const { s, check } = fixture(t);
  const events: RegionEvent[] = [];
  const backend = native(nativeWindow).specialize(() => false).observe(e => events.push(e));
  const before = s.describe();
  s.use(backend);
  check(`(defparameter *defaults* 0)
    (defun combine (x &optional (y (progn (incf *defaults*) (1+ x)) given)
                      &rest tail &key ((:extra z) (+ x y) present))
      (labels ((walk (n acc) (if (zerop n) acc (walk (1- n) (+ acc x)))))
        (values y given tail z present *defaults* (walk x 0))))
    (combine 3)`, '4', 'NIL', 'NIL', '7', 'NIL', '1', '9');
  check('(combine 4 nil :extra nil :extra 42)', 'NIL', 'T', '(:EXTRA NIL :EXTRA 42)', 'NIL', 'T', '1', '16');
  check('(values (+ 1 2) (if nil :bad :right) (values))', '3', ':RIGHT', 'NIL');
  const after = s.describe();
  assert.equal(after.instructions, before.instructions);
  const { entries, regions, fast, misses, steps, kernelHits, kernelMisses, requests } = after.native;
  assert(entries > after.native.linked && regions > entries && steps > entries);
  assert.equal(regions, events.length);
  assert.equal(events.filter(e => e.entry === 0).length, entries);
  assert(events.some(e => e.id === 0 && e.op === 'done' && e.steps > 0));
  assert(events.every(e => e.file === 'live.lisp' && e.start >= 0 && e.end >= e.start));
  assert.equal(fast + misses + kernelHits + kernelMisses, 0);
  assert(requests.call && requests.closure && requests.reserve && requests.done);
  assert.equal(requests.argument, undefined);
  // Snapshots must not provide write access to machine-owned counters.
  requests.call = 0;
  assert(s.describe().native.requests.call);
});

test('two captured functions, recursive reentry and opaque packets retain identities through collection', t => {
  const { s, heap, check } = fixture(t, true);
  let entered = 0;
  const target = native((p, words) => {
    heap.collect(); // The pool must already be published, even at top level.
    return nativeWindow(p, words);
  }).observe(event => {
    if (event.id !== 0 && event.entry === 0) entered++;
    heap.collect();
  });
  s.use(target);
  check(`(defun pair-up (n)
           (values (lambda (notify)
                     (incf n)
                     (multiple-value-prog1 (values n (funcall notify n) n) (list n)))
                   (lambda () n)))
         (defparameter *both* (multiple-value-list (pair-up 40)))
         (funcall (car *both*) (lambda (x) (funcall (car *both*) #'1+)))`, '41', '42', '42');
  assert(entered >= 4);
  s.use();
  check('(funcall (cadr *both*))', '42');
  check(`(defun external-results (head)
           (values-list (cons head '(1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17))))`, 'EXTERNAL-RESULTS');
  s.use(target);
  check(`(defun hold-results (x)
           (let ((packet (multiple-value-call #'list
                           (values)
                           (multiple-value-prog1
                            (multiple-value-prog1 (external-results x) (cons x x))
                            (list x))
                           (values x x))))
             (values (eq (car packet) x) (eq (car (last packet)) x) (length packet) (nth 17 packet))))
         (hold-results (list :identity))`, 'T', 'T', '20', '17');
  heap.collect();
  heap.verify();
  const { requests, wordsIn, wordsOut } = s.describe().native;
  assert(requests.mvCall && requests.set && requests.read);
  assert(wordsIn > 0 && wordsOut > 0);
});

test('a published call snapshots every argument packet before reading the first word', t => {
  const { s, check, heap } = fixture(t);
  const capture = s.world.intern('CAPTURE-PAIR');
  let reads = 0, calls = 0;
  s.platform().install(capture, 2, args => { calls++; return args; });
  const target = native(nativeWindow);
  s.use({
    compile(graph, world, linkage) {
      const code = graph.get('bytecode');
      const unit = target.compile(graph, world, linkage);
      return {
        bytes: unit.bytes,
        close() { unit.close(); },
        resume(id, frame) {
          const request = unit.resume(id, frame);
          const op = code.functions[id].instructions[request.pc];
          if ((op.op === 'call' && op.direct === capture) || op.op === 'mvCall') {
            assert.equal(op.count, 2);
            const stack = frame.stack, first = stack.length - 2;
            const value = stack[first][0];
            // A single loop over the live stack would deliver (1, 3).
            Object.defineProperty(stack[first], 0, { get() {
              reads++;
              stack[first + 1] = [heap.integer(3n)];
              return value;
            } });
          }
          return request;
        },
      };
    },
  });
  check('(capture-pair 1 2)', '1', '2');
  check("(multiple-value-call #'capture-pair (values 1) (values 2))", '1', '2');
  assert.equal(reads, 2);
  assert.equal(calls, 2);
});

test('the evaluated callable survives a change to its cell while the last argument runs', t => {
  const { s, check, heap } = fixture(t);
  const w = s.world;
  const plus = w.symbol(w.cl('+')).function;
  const original = w.retain(plus.get());
  const replacement = w.symbol(w.cl('-')).function.get();
  try {
    s.evaluate('(defparameter *right* 3)');
    const backend = native(nativeWindow).observe(e => {
      if (e.op === 'global') {
        // Restore the original cell *after* evaluating the replacement.
        plus.set(original.get());
        heap.collect();
      }
    });
    plus.set(replacement);
    s.use(backend);
    check('(+ 9 *right*)', '6');
    assert.equal(s.describe().native.misses, 1);
    check('(+ 9 *right*)', '12');
    assert.equal(s.describe().native.fast, 1);
  } finally {
    plus.set(original.get());
    original.release();
  }
});

test('a transfer crosses bytecode, host callbacks, a pending cleanup and a resumed tagbody', t => {
  const { s, check, heap } = fixture(t, true);
  s.evaluate('(defun trampoline (fn) (funcall fn)) (defparameter *scope* :outer)');
  s.use(native(nativeWindow));
  check(`(let ((i 0) (sum 0))
           (tagbody top (incf i)
             (unwind-protect
                 (trampoline (lambda () (if (< i 4) (go top) (go end))))
               (incf sum i))
             (setq sum 0)
             end)
           (values i sum))`, '4', '10');
  check(`(block escape
           (let ((*scope* :inner))
             (unwind-protect
                 (trampoline (lambda () (return-from escape (values *scope* 13))))
               (list *scope*))))`, ':INNER', '13');
  check(`(defparameter *order* nil)
         (catch :replacement
           (catch :original
             (let ((*scope* :inner))
               (unwind-protect
                   (unwind-protect
                       (throw :original (values (list 1) (list 2)))
                     (push *scope* *order*)
                     (throw :replacement (values (list 3) (list 4))))
                 (push :outer-cleanup *order*)))))`, '(3)', '(4)');
  check('(values *scope* *order*)', ':OUTER', '(:OUTER-CLEANUP :INNER)');
  const { requests } = s.describe().native;
  assert(requests.go === 4 && requests.return && requests.resume && requests.throw === 2);
  heap.verify();
});

test('old bytecode callers see relocated native closures and old function objects still run', t => {
  const { s, check, heap } = fixture(t);
  s.evaluate("(defun prior (x) (future x)) (defun future (n) (- n 1)) (defparameter *saved* #'future)");
  const source = new Session();
  const artifact = source.compile(`
    (defmacro neighbor (v) (list '1+ v))
    (defun future (n) (let ((v (neighbor n))) (values (list :new v) (lambda () v))))`, 'origin.lisp');
  source.close();
  s.world.intern('DIFFERENT-SYMBOL-ORDER');
  const events: RegionEvent[] = [];
  s.use(native(nativeWindow).observe(e => events.push(e))).load(artifact);
  heap.collect();
  s.use();
  check(`(multiple-value-bind (x g) (prior 19)
           (values x (funcall g) (funcall *saved* 19)))`, '(:NEW 20)', '20', '18');
  assert(events.some(e => e.id > 0 && e.op === 'closure' && e.file === 'origin.lisp'));
  assert(events.some(e => e.id > 1 && e.op === 'done'));
  heap.verify();
});

test('the live debugger sees a direct lexical write and can transfer into a suspended compiled caller', t => {
  const { s, check, heap } = fixture(t, true);
  let stops = 0;
  s.debug(stop => {
    stops++;
    const top = stop.frames().describe()[0];
    assert.equal(top.name, 'FAIL-HERE');
    assert.equal(top.file, 'live.lisp');
    assert(top.args.some(a => a.name === 'X' && a.value === '4'));
    assert(top.locals.some(a => a.name === 'Y' && a.value === '15'));
    assert.equal(stop.report(), 'bad 15');
    const [v] = stop.evaluate('(list *scope*)');
    heap.collect();
    stop.restarts().get('0').invoke(v);
  });
  s.use(native(nativeWindow));
  check(`(defparameter *scope* :outer)
    (defun fail-here (x)
      (let ((y (1+ x)) (*scope* :inner))
        (setq y (+ 10 y))
        (error "bad ~D" y)))
    (restart-case (fail-here 4) (supply (v) (values v *scope*)))`, '(:INNER)', ':OUTER');
  assert.equal(stops, 1);
  check(`(handler-bind ((error (lambda (e) (invoke-restart 'supply (list :yes)))))
           (restart-case (error "again") (supply (v) v)))`, '(:YES)');
  assert.equal(stops, 1);
  heap.verify();
});

test('a generated entry reporting an inappropriate PC cannot execute a VM instruction', t => {
  const { s } = fixture(t);
  const before = s.describe();
  s.use(native((p, words) => {
    const target = web(p, words);
    return { ...target, invoke(id, data) { target.invoke(id, data); data[header.exit] = 0n; } };
  }));
  assert.throws(() => s.evaluate('5'), /expected native service point/);
  assert.equal(s.describe().instructions, before.instructions);
  assert.equal(s.describe().native.regions, 0);
  assert.deepEqual(s.use().evaluate('6'), [12n]);
});

test('a native type predicate that reorders a class cannot redirect an assignment to the old neighbor', t => {
  const { s, heap, check } = fixture(t, true);
  let visits = 0;
  s.use(native(nativeWindow).observe(e => {
    if (e.op === 'done' && e.id !== 0) visits++;
  }));
  check(`(defvar *visits* 0)
         (defvar *target* nil)
         (defun accept-payload (v)
           (incf *visits*)
           (defclass packet () (spare payload other))
           (slot-value *target* 'spare)
           (consp v))
         (defclass packet () ((payload :type (satisfies accept-payload) :initarg :payload)
                              (other :initarg :other) spare))
         (setq *target* (allocate-instance (find-class 'packet)))
         (setf (slot-value *target* 'spare) :untouched)
         (shared-initialize *target* nil :payload (list :changed) :other nil)
         (values *visits* (slot-value *target* 'payload) (slot-value *target* 'spare)
                 (slot-boundp *target* 'other) (slot-value *target* 'other))`,
    '1', '(:CHANGED)', ':UNTOUCHED', 'T', 'NIL');
  assert(visits > 0);
  heap.verify();
});

test('the relocated counter preserves its old cell across collecting callbacks, replacement, throw and restart', t => {
  const source = new Session();
  const file = source.compile(`
    (defun make-counter (n)
      (lambda (notify)
        (incf n)
        (unwind-protect
             (values n (funcall notify n))
          (note-finish n))))
    (defparameter *seen* nil)
    (defun note-finish (x) (push x *seen*))
    (defparameter *next* (make-counter 40))`, 'counter.lisp');
  source.close();
  const { s, heap, check } = fixture(t, true);
  const events: RegionEvent[] = [];
  const backend = native(nativeWindow).observe(event => {
    if (event.file === 'counter.lisp') events.push(event);
    heap.collect();
  });
  s.use(backend).load(file);
  events.length = 0;
  s.use();
  check('(funcall *next* (lambda (x) (car (list (1+ x)))))', '41', '42');
  check('(defun make-counter (n) (lambda (notify) (funcall notify (- n))))', 'MAKE-COUNTER');
  check("(catch 'stop (funcall *next* (lambda (x) (throw 'stop (values x :stop)))))", '42', ':STOP');
  check('*seen*', '(42 41)');
  s.use(backend);
  check(`(restart-case
             (funcall *next* (lambda (x) (invoke-restart 'finish (list x))))
           (finish (xs) (values xs *seen*)))`, '(43)', '(43 42 41)');
  assert.equal(events.filter(e => e.id === 2 && e.entry === 0).length, 3);
  assert.equal(events.filter(e => e.op === 'resume').length, 3);
  assert.equal(events.filter(e => e.op === 'cleanup').length, 1);
  heap.verify();
});
