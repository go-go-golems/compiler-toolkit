import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nativeWindow } from '@go-go-golems/ctk-run/window';
import { Heap, native, printer, restore, Session, World } from '../src/index.ts';

function driver(s: Session) {
  const show = printer(s.world);
  let output = '';
  s.output(text => { output += text; });
  const run = (form: string) => s.evaluate(form, 'observe.lisp').map(x => show.print(x));
  const lines = () => {
    const result = output.trim().split('\n').filter(Boolean);
    output = '';
    return result;
  };
  return { run, lines };
}

for (const mode of ['vm', 'native']) test('TIME and TRACE preserve lexical bindings and value packets in ' + mode, t => {
  const s = new Session(new World(new Heap({ stress: true, verify: true })));
  t.after(() => s.close());
  const { run, lines } = driver(s);
  if (mode === 'native') s.use(native(nativeWindow));

  let elapsed = 1n, cpu = 1n;
  s.platform().clock('elapsed', () => elapsed += 9n).clock('cpu', () => cpu += 3n);
  run("(macroexpand-1 '(time (values 1 2)))");
  assert.deepEqual([elapsed, cpu], [1n, 1n]);
  assert.deepEqual(run(`(let ((x 5))
    (macrolet ((dup (n) (list 'values n n)))
      (flet ((local () (dup x))) (time (local)))))`), ['5','5']);
  assert.deepEqual(run('(time (values))'), []);
  assert.deepEqual(run("(catch 'ok (time (throw 'ok (values :one :two))))"), [':ONE',':TWO']);
  assert.deepEqual(lines(), Array(3).fill('Elapsed 9 us, CPU 3 us.'));
  assert.deepEqual([elapsed, cpu], [55n, 19n]);

  run(`(defun count-down (n) (if (zerop n) (values 0 :ok) (count-down (1- n))))
       (defparameter *prior* #'count-down)`);
  assert.deepEqual(run('(trace count-down count-down)'), ['(COUNT-DOWN)']);
  assert.deepEqual(run("(eq *prior* #'count-down)"), ['T']);
  assert.deepEqual(run('(flet ((count-down (n) n)) (count-down 3))'), ['3']);
  assert.deepEqual(lines(), []);
  assert.deepEqual(run('(count-down 1)'), ['0',':OK']);
  assert.deepEqual(lines(), ['Enter COUNT-DOWN (1)', 'Enter COUNT-DOWN (0)',
    'Return COUNT-DOWN (0 :OK)', 'Return COUNT-DOWN (0 :OK)']);
  run('(trace apply)');
  assert.deepEqual(run("(apply 'count-down '(0))"), ['0',':OK']);
  assert.deepEqual(lines(), ['Enter APPLY (COUNT-DOWN (0))', 'Enter COUNT-DOWN (0)',
    'Return COUNT-DOWN (0 :OK)', 'Return APPLY (0 :OK)']);
  run('(untrace apply) (defun count-down (n) (declare (ignore n)) (values))');
  assert.deepEqual(run('(count-down 8)'), []);
  assert.deepEqual(lines(), ['Enter COUNT-DOWN (8)', 'Return COUNT-DOWN ()']);
  run("(defun count-down (n) (throw 'leave n))");
  assert.deepEqual(run("(catch 'leave (count-down 7))"), ['7']);
  assert.deepEqual(lines(), ['Enter COUNT-DOWN (7)']);
  run('(untrace)');

  s.evaluate(`(defun (setf score) (value cell) (setf (car cell) value))
       (defgeneric score (cell))
       (defparameter *generic* #'score)
       (trace (setf score) score)
       (defmethod score ((cell cons)) (car cell))`);
  assert.deepEqual(run(`(setf (cadar (trace)) 'changed)
    (let ((cell (list 1)))
      (values (trace) (eq *generic* #'score) (setf (score cell) 6) (score cell)))`),
    ['((SETF SCORE) SCORE)','T','6','6']);
  assert.deepEqual(lines(), ['Enter (SETF SCORE) (6 (1))', 'Return (SETF SCORE) (6)',
    'Enter SCORE ((6))', 'Return SCORE (6)']);
  run('(untrace (setf score) score) (defparameter *right* 3)');
  assert.deepEqual(run('(trace +) (+ 9 *right*)'), ['12']);
  assert.deepEqual(lines(), ['Enter + (9 3)', 'Return + (12)']);
  assert.deepEqual(run('(untrace +) (+ 9 *right*)'), ['12']);
  assert.deepEqual(lines(), []);
  if (mode === 'native') {
    assert(s.describe().native.invocations > 0);
    assert(s.describe().native.fast > 0);
  }
  s.world.heap.verify();
});

test('a reporting stream can invoke Lisp and collect before delivering a fresh result packet', t => {
  const s = new Session(), { run, lines } = driver(s);
  t.after(() => s.close());
  const { world: w } = s;
  let collections = 0;
  s.platform().install(w.intern('SWEEP'), 0, () => {
    w.heap.collect();
    collections++;
    return [];
  });
  assert.deepEqual(run(`
    (require :ctk-gray)
    (defclass observer (ctk.gray:fundamental-character-output-stream) ())
    (defun fresh () (values (list 11) (list 22)))
    (defmethod ctk.gray:stream-write-char ((s observer) c)
      (fresh) (sweep) c)
    (trace fresh)
    (let ((*trace-output* (make-instance 'observer))) (fresh))`), ['(11)','(22)']);
  assert(collections > 0);
  assert.deepEqual(lines(), []);
  assert.deepEqual(run('(fresh)'), ['(11)','(22)']);
  assert.deepEqual(lines(), ['Enter FRESH ()', 'Return FRESH ((11) (22))']);
  w.heap.verify();
});

test('saved trace names reattach to restored definitions and do not leak into a new session', t => {
  const original = new Session();
  let bytes: Uint8Array;
  try {
    original.evaluate(`(defun (setf rate) (v x) (setf (car x) v)) (trace (setf rate))`);
    bytes = original.image().save();
  } finally { original.close(); }
  const resumed = restore(bytes), { run, lines } = driver(resumed);
  const other = new Session();
  t.after(() => { resumed.close(); other.close(); });
  assert.deepEqual(driver(other).run('(trace)'), ['NIL']);
  assert.deepEqual(run('(trace)'), ['((SETF RATE))']);
  assert.deepEqual(run('(setf (rate (list 4)) 7)'), ['7']);
  assert.deepEqual(lines(), ['Enter (SETF RATE) (7 (4))','Return (SETF RATE) (7)']);
  assert.deepEqual(run('(untrace) (trace)'), ['NIL']);
});
