import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { mid } from '@go-go-golems/ctk-mid';
import { nativeWindow } from '@go-go-golems/ctk-run/window';
import { bytecodeCompiler, native, onEntry, printer, reader, restore, Session, type Activation, type NativeLink, type RegionEvent, type Specialization } from '../src/index.ts';
import { web } from './native-web.ts';

const triangle = '(defun triangle (n) (let ((s 0)) (dotimes (i n s) (incf s i))))';
const maximum = (1n << 62n) - 1n;

function session(t: TestContext, link: NativeLink = nativeWindow) {
  const s = new Session();
  t.after(() => s.close());
  const events: RegionEvent[] = [], choices: Specialization[] = [];
  const target = native(link).specialize(c => { choices.push(c); return true; })
    .observe(e => { if (e.id) events.push(e); });
  const display = printer(s.world);
  const define = (source: string) => {
    s.use(target).evaluate(source, 'definitions.lisp');
    // The control and the caller run on the VM. Observe only the installed definitions.
    s.use();
  };
  const check = (form: string, ...expected: string[]) => {
    events.length = 0;
    assert.deepEqual(s.evaluate(form, 'caller.lisp').map(x => display.print(x)), expected, form);
    return events;
  };
  const hit = (form: string, ...expected: string[]) => {
    assert.deepEqual(check(form, ...expected).map(e => [e.entry, e.op, e.kernel, e.invoked]),
      [[0, 'done', 1, true]], form);
  };
  return { s, target, events, choices, define, check, hit };
}

for (const [name, link, plan] of [['native', nativeWindow, mid.standard], ['WebAssembly', web, mid.baseline]] as const) {
  test(name + ' compiles local control, joins, parallel assignments and early exits in one invocation', t => {
    const { target, define, hit } = session(t, link);
    target.plan(plan);
    define(`${triangle}
      (defun parallel (n)
        (do ((i 0 (1+ i)) (x 0 y) (y 1 (+ x y))) ((>= i n) (values x y))))
      (defun nested (n)
        (let ((s 0)) (dotimes (i n s) (dotimes (j i) (if (< j 2) (incf s j) (decf s j))))))
      (defun prefix (n)
        (+ 70 (block out (dotimes (i n) (+ 123 (if (= i 2) (return-from out i) i))) 7)))
      (defun seek (n k) (dotimes (i n -1) (when (= i k) (return i))))
      (defun sumloop (n) (loop for i from 0 below n sum i))
      (defun explicit (n)
        (let ((s 0))
          (tagbody top (if (<= n 0) (go end)) (setq n (1- n) s (+ s n)) (go top) end)
          s))`);
    for (const n of [-1, 0, 1, 2, 5, 10]) {
      const limit = Math.max(0, n);
      for (const f of ['triangle','explicit','sumloop'])
        hit(`(${f} ${n})`, String(limit * (limit - 1) / 2));
      let x = 0, y = 1, sum = 0;
      for (let i = 0; i < limit; i++) {
        [x,y] = [y,x+y];
        for (let j = 0; j < i; j++) sum += j < 2 ? j : -j;
      }
      hit(`(parallel ${n})`, String(x), String(y));
      hit(`(nested ${n})`, String(sum));
      hit(`(prefix ${n})`, n > 2 ? '72' : '77');
      for (const k of [0, n-1, n]) hit(`(seek ${n} ${k})`, String(k >= 0 && k < n ? k : -1));
    }
  });

  test(name + ' retains packet width, NIL filling and object identity through final publication', t => {
    const { s, define, hit, target, events } = session(t, link);
    target.plan(plan).observe(e => {
      if (e.id) events.push(e);
      s.world.heap.collect();
    });
    define(`(defun empty (n) (dotimes (i n (values))))
      (defun carry (n item)
        (dotimes (i n (values item n)) (when (= i 1) (return (values item i)))))
      (defun packets (n)
        (let ((x 1) (y 2) z)
          (dotimes (i n (values x y z))
            (multiple-value-bind (a b c) (values y x)
              (setq x a y b z c)))))
      (defun single (n) (dotimes (i n (values 9 (values))) (values 3 4)))`);
    for (const n of [0,1,2,3]) {
      hit(`(empty ${n})`);
      hit(`(single ${n})`, '9', 'NIL');
      hit(`(packets ${n})`, ...(n % 2 ? ['2','1'] : ['1','2']), 'NIL');
      hit(`(let ((v (list 1))) (multiple-value-bind (a b) (carry ${n} v) (values (eq v a) b)))`,
        'T', String(Math.min(n, 1)));
    }
    s.world.heap.verify();
  });
}

test('entry projection publishes final parameters and discards every write on late overflow', t => {
  const { s } = session(t);
  const w = s.world;
  const input = reader(w, `(defun advance (n seed)
    (tagbody top (if (zerop n) (go end)) (setq seed (1+ seed) n (1- n)) (go top) end)
    (values seed n))`);
  t.after(() => input.close());
  const g = bytecodeCompiler(w, input.read()!);
  const fn = g.get('bytecode').functions[1], [n, seed] = fn.required;
  const target = native(nativeWindow).compile(g, w, { resolve: () => undefined, matches: () => true });
  t.after(() => target.close());
  for (const value of [maximum-3n, maximum-2n, 2n]) {
    const args = new Map([[n, 6n], [seed, 2n*value]]);
    const frame: Activation = { pc:0, stack:[], args, slots:new Map(), locals:[] };
    const req = target.resume(1, frame);
    const success = value + 3n <= maximum;
    assert.equal(req.kernel, success ? 1 : -1);
    assert.equal(fn.instructions[req.pc].op, success ? 'done' : 'block');
    assert.deepEqual(frame.stack, success ? [[2n*(value+3n), 0n]] : []);
    assert.deepEqual([...frame.slots], success ? [[n, 0n], [seed, 2n*(value+3n)]] : [...args]);
    assert.deepEqual(frame.locals, [n, seed]);
  }
});

test('rejection retains exact bignums, ratios, floats and exceptional arguments', t => {
  const { define, check, hit } = session(t);
  define(`(defun series (n x) (dotimes (i n x) (setq x (1+ x))))
          (defun product (n x) (dotimes (i n x) (setq x (* 2 x))))`);
  const miss = (form: string, expected: string) => {
    const events = check(form, expected);
    assert.deepEqual(events.filter(e => e.kernel !== 0).map(e => e.kernel), [-1]);
  };
  hit(`(series 2 ${maximum - 2n})`, String(maximum));
  miss(`(series 3 ${maximum - 2n})`, String(maximum + 1n));
  miss('(product 4 -576460752303423488)', '-9223372036854775808');
  miss('(series 4 1/3)', '13/3');
  miss('(= (series 3 1.5d0) 4.5d0)', 'T');
  miss("(handler-case (series 2 'bad) (type-error () :caught))", ':CAUGHT');
  hit("(series 0 'pass)", 'PASS');
  hit('(series 3 17)', '20');
});

test('observed calls, late redefinition and an unbound cell use the live machine once', t => {
  const { s, define, check, hit } = session(t);
  let output = '';
  s.output(text => { output += text; });
  define('(defun late (n) (dotimes (i n n) (when (= i 2) (setq n (+ n i)))))');
  hit('(late 3)', '5');
  assert.equal(check('(trace +) (late 3)', '5')[0].kernel, -1);
  assert.deepEqual(output.trim().split('\n'), ['Enter + (3 2)', 'Return + (5)']);
  s.evaluate('(untrace +)');
  const w = s.world, cell = w.symbol(w.cl('+')).function;
  const original = w.retain(cell.get());
  try {
    const [replacement] = s.evaluate('(defparameter *calls* 0) (lambda (x y) (setq *calls* (1+ *calls*)) (- x y))');
    cell.set(replacement);
    hit('(late 2)', '2'); // the changed binding is never read
    assert.equal(check('(values (late 3) *calls*)', '1', '1')[0].kernel, -1);
    s.evaluate("(fmakunbound '+)");
    hit('(late 2)', '2');
    assert.equal(check('(handler-case (late 3) (undefined-function () :caught))', ':CAUGHT')[0].kernel, -1);
  } finally {
    cell.set(original.get());
    original.release();
  }
  hit('(late 3)', '5');
});

test('stateful loops and incompatible packets stay ordinary, a shadowed operator uses its own definition', t => {
  const { s, choices, define, check } = session(t);
  s.evaluate(`(defparameter *effects* 0)
    (defpackage :other (:use :cl) (:shadow :+) (:export :+))
    (defun other:+ (x y) (- x y))`);
  define(`(defun writer (n x) (dotimes (i n (car x)) (incf (car x))))
    (defun cleanup (n) (dotimes (i n *effects*) (unwind-protect nil (incf *effects*))))
    (defun count-special (n) (dotimes (i n *effects*) (incf *effects*)))
    (defun callback (n f) (dotimes (i n n) (funcall f i)))
    (defun capture (n) (let ((x 0)) (dotimes (i n (lambda () x)) (incf x))))
    (defun shadow (n) (let ((x 0)) (dotimes (i n x) (setq x (other:+ x i)))))
    (defun mismatched (n) (dotimes (i n (values)) (when (= i 1) (return (values 2 3)))))
    (defun defaulted (n &optional (x 1)) (dotimes (i n x) (incf x)))`);
  // OTHER:+ is not CL:+. Its own proved subtraction can run inside SHADOW.
  assert.deepEqual(choices.filter(c => c.kind === 'loop').map(c => c.helpers), [1]);
  check('(let ((x (list 3))) (values (writer 4 x) (car x)))', '7','7');
  check('(values (cleanup 2) (count-special 3))', '2','5');
  check('(callback 3 (lambda (i) (incf *effects* i))) *effects*', '8');
  check('(funcall (capture 3))', '3');
  assert.equal(check('(shadow 4)', '-6')[0].kernel, 1);
  check('(mismatched 0)');
  check('(mismatched 2)', '2','3');
  check('(defaulted 4)', '5');
});

test('selection is passive until sites, detached, verified at lowering and separate from ordinary calls', t => {
  const { s, target, choices, define, hit, check } = session(t);
  const input = reader(s.world, triangle);
  t.after(() => input.close());
  const form = input.read()!;
  const g = target.extend(bytecodeCompiler(s.world, form), s.world);
  assert(g.stages().describe().every(stage => stage.runs === 0));
  assert.equal(choices.length, 0);
  const fn = g.get('sites').functions[1];
  const loops = choices.filter(c => c.kind === 'loop');
  assert.equal(loops.length, 1);
  assert(fn.loop && fn.loop.calls > 0 && fn.loop.backEdges > 0);
  assert.deepEqual({ ...fn.loop, kind:'loop', id:1 }, loops[0]);
  Object.assign(loops[0], { backEdges:-1 });
  const count = choices.length;
  assert.equal(g.get('sites').functions[1].loop, fn.loop);
  g.get('mid');
  assert.equal(choices.length, count);
  const again = target.extend(bytecodeCompiler(s.world, form), s.world);
  Object.assign(again.get('sites').functions[1].loop!, { backEdges:0 });
  assert.throws(() => again.get('mid'), /invalid native loop proof/);
  target.specialize(c => c.kind === 'loop');
  define(triangle);
  hit('(triangle 10)', '45');
  target.specialize(c => c.kind !== 'loop');
  define(triangle);
  const events = check('(triangle 10)', '45');
  assert(events.every(e => !e.kernel) && events.some(e => e.fast > 0));
});

test('a bounded attempt hands a long traversal back to ordinary code at entry', t => {
  const { s, target, define } = session(t);
  const signal = Error('ordinary path is observable');
  let hits = 0, misses = 0;
  target.observe(e => {
    if (e.id && e.entry === 0) {
      if (e.kernel === 1) {
        assert.equal(e.op, 'done');
        hits++;
        return;
      }
      assert.equal(e.kernel, -1);
      assert.equal(e.op, 'block');
      misses++;
      throw signal;
    }
  });
  define('(defun downward (n) (tagbody top (if (zerop n) (go end)) (setq n (1- n)) (go top) end) n)');
  assert.deepEqual(s.evaluate('(downward #x110000)'), [0n]);
  assert.throws(() => s.evaluate('(downward #x110001)'), e => e instanceof Error && e.cause === signal);
  // A reachable exit lets the analyzer consider the self-loop. Inspect
  // the first request before the ordinary dispatcher can execute the jump.
  define('(defun spin (x) (tagbody top (if x (go top))) x)');
  assert.throws(() => s.evaluate('(spin t)'), e => e instanceof Error && e.cause === signal);
  assert.equal(hits, 1);
  assert.equal(misses, 2);
});

test('the receiving session selects loops afresh for compiled and restored definitions', t => {
  const { s } = session(t);
  const file = s.compile(triangle, 'triangle.lisp');
  const receiver = new Session().use(onEntry(native(nativeWindow)).when(e => e.id !== 0));
  t.after(() => receiver.close());
  receiver.load(file);
  assert.equal(receiver.describe().native.linked, 0);
  assert.deepEqual(receiver.call(receiver.world.intern('TRIANGLE'), 20n), [90n]);
  assert.equal(receiver.describe().native.kernelHits, 1);
  const image = receiver.image().entry('COMMON-LISP-USER','TRIANGLE').save();
  for (const loop of [false,true]) {
    const resumed = restore(image, r => r.use(onEntry(native(web).specialize(c => loop || c.kind !== 'loop'))));
    t.after(() => resumed.close());
    assert.equal(resumed.describe().native.linked, 0);
    assert.deepEqual(resumed.start(20n), [90n]);
    assert.equal(resumed.describe().native.kernelHits, Number(loop));
  }
});
