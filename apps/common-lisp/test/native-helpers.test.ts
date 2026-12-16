import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { mid } from '@go-go-golems/ctk-mid';
import { nativeWindow } from '@go-go-golems/ctk-run/window';
import { bytecodeCompiler, CompiledFile, native, onEntry, printer, reader, restore, Session, type Linkage, type NativeLink, type RegionEvent, type Specialization, type Word } from '../src/index.ts';
import { web } from './native-web.ts';

const leaf = '(defun affine-norm (x y) (+ (* x x) (* y y)))';
const loop = '(defun batch (n) (let ((s 0)) (dotimes (i n s) (incf s (affine-norm i (- n i))))))';
const bound = 1518500249n; // floor(sqrt((2^62 - 1) / 2))

function fixture(t: TestContext, link: NativeLink = nativeWindow) {
  const s = new Session(), w = s.world, display = printer(w);
  t.after(() => s.close());
  const events: RegionEvent[] = [], choices: Specialization[] = [];
  const target = native(link).specialize(site => { choices.push(site); return true; })
    .observe(event => { if (event.id) events.push(event); });
  // Observe the caller only. The observer on a callee is itself a reason to decline.
  function install(source: string) {
    s.use(target).evaluate(source);
    s.use();
  }
  function run(form: string, ...expected: string[]) {
    events.length = 0;
    assert.deepEqual(s.evaluate(form).map(x => display.print(x)), expected, form);
    return events;
  }
  function hit(form: string, ...expected: string[]) {
    assert.deepEqual(run(form, ...expected).map(e => [e.entry, e.kernel, e.op]), [[0, 1, 'done']], form);
  }
  function miss(form: string, ...expected: string[]) {
    const first = run(form, ...expected)[0];
    assert.deepEqual([first.entry, first.kernel, first.op], [0, -1, 'block'], form);
  }
  return { s, w, target, install, run, hit, miss, choices };
}

for (const [name, link, plan] of [['native', nativeWindow, mid.standard], ['WebAssembly', web, mid.baseline]] as const) {
  test(name + ' substitutes verified helpers in the caller with private stores and exact packets', t => {
    const { s, target, hit, install, choices } = fixture(t, link);
    target.plan(plan);
    s.evaluate(leaf + ' (defun scale (x) (- 0 x))');
    install(loop + `
      (defun repeated (n)
        (let ((r 0))
          (dotimes (i n (values r n))
            (incf r (scale (affine-norm i (affine-norm 1 2)))))))
      (defun early (n)
        (block out
          (dotimes (i n)
            (+ 9 (if (= i 0) (return-from out (values (affine-norm n i) i n)) 3)))
          (values 1 2 3)))`);
    assert.deepEqual(choices.flatMap(c => c.kind === 'loop' ? [c.helpers] : []), [1, 2, 1]);
    for (const n of [0, 1, 3, 256]) {
      const sum = Array.from({length: n}, (_, i) => i*i + (n-i)**2).reduce((a,b) => a+b,0);
      hit(`(batch ${n})`, String(sum));
      hit(`(repeated ${n})`, String(-(n * (n-1) * (2*n-1) / 6 + 25*n)), String(n));
    }
    hit('(early 0)', '1','2','3');
    hit('(early 4)', '16','0','4');
  });

  test(name + ' checks tags, intervals, late overflow and callable results on the ordinary path', t => {
    const { s, target, hit, miss, install } = fixture(t, link);
    target.plan(plan);
    s.evaluate(leaf);
    install(`(defun edge (n x)
      (let ((value 0))
        (dotimes (i n value) (setq value (affine-norm (+ x i) x)))))`);
    for (const sign of [1n, -1n]) {
      const x = sign * bound, y = sign * (bound + 1n);
      hit(`(edge 1 ${x})`, String(2n*x*x));
      miss(`(edge 1 ${y})`, String(2n*y*y));
    }
    miss(`(edge 2 ${bound})`, String((bound+1n)**2n + bound**2n));
    miss('(edge 1 1/2)', '1/2');
    miss("(handler-case (edge 1 'bad) (type-error () :ok))", ':OK');
    hit("(edge 0 'bad)", '0');
  });
}

test('identity guards preserve old closures without retaining a dead helper', t => {
  const { s, w, install, hit, miss } = fixture(t);
  s.evaluate(leaf);
  install(loop);
  hit('(batch 3)', '19');
  const stock = w.symbol(w.intern('AFFINE-NORM')).function;
  const old = stock.get(), owner = w.retain(old);
  s.evaluate('(defparameter *seen* nil) (defun affine-norm (x y) (push (list x y) *seen*) 7)');
  miss('(values (batch 3) *seen*)', '21', '((2 1) (1 2) (0 3))');
  assert.deepEqual(s.call(old, 2n, 4n), [10n]);
  s.evaluate("(fmakunbound 'affine-norm)");
  hit('(batch 0)', '0');
  miss('(handler-case (batch 1) (undefined-function () :unbound))', ':UNBOUND');
  stock.set(owner.get());
  hit('(batch 3)', '19');
  owner.release();
  s.evaluate('(defun affine-norm (x y) 11)');
  w.heap.collect();
  assert.equal(w.heap.alive(old), false);
  miss('(batch 3)', '33');
  w.heap.verify();
});

test('a hidden primitive edit forces exact replay and rechecking after restoration', t => {
  const { s, w, install, hit, miss } = fixture(t);
  s.evaluate(leaf + ' (defparameter *seen* nil)');
  install(loop);
  const cell = w.symbol(w.cl('*')).function, saved = w.retain(cell.get());
  try {
    cell.set(s.evaluate('(lambda (x y) (push x *seen*) (+ x y))')[0]);
    miss('(values (batch 2) *seen*)', '8', '(1 1 2 0)');
    hit('(batch 0)', '0');
  } finally { cell.set(saved.get()); saved.release(); }
  hit('(batch 3)', '19');
});

test('an alias trace and a callee observer both require actual invocations', t => {
  const { s, install, hit, miss } = fixture(t);
  let text = '';
  s.output(chunk => { text += chunk; });
  s.evaluate(leaf + " (setf (symbol-function 'watch) #'affine-norm)");
  install(loop);
  s.evaluate('(trace watch)');
  miss('(batch 1)', '1');
  assert.deepEqual(text.trim().split('\n'), ['Enter WATCH (0 1)', 'Return WATCH (1)']);
  s.evaluate('(untrace watch)');
  hit('(batch 1)', '1');
  const seen: number[] = [];
  s.use(native(web).observe(e => {
    if (e.id && e.entry === 0) seen.push(e.kernel);
    s.world.heap.collect();
  })).evaluate(leaf);
  install(loop);
  miss('(batch 3)', '19');
  assert.deepEqual(seen, [1, 1, 1]);
});

test('a binding edit during selection cannot replace the captured proof or its guard', t => {
  const { s, w, install, miss, target } = fixture(t);
  s.evaluate(leaf + ' (defun new-answer (x y) (- x y))');
  const original = w.symbol(w.intern('AFFINE-NORM')).function;
  const old = original.get();
  let changed = 0;
  target.specialize(site => {
    if (site.kind === 'loop') {
      changed++;
      original.set(w.symbol(w.intern('NEW-ANSWER')).function.get());
      w.heap.collect();
    }
    return true;
  });
  install(loop);
  assert.equal(changed, 1);
  assert.equal(w.heap.alive(old), false);
  miss('(batch 3)', '-3');
});

test('verification reconstructs all live targets, dependency cells and helper counts', t => {
  const { s, w } = fixture(t);
  s.evaluate(leaf);
  const links: Linkage[] = [];
  s.use({ compile(_g, _world, linkage) { links.push(linkage); return undefined; } }).evaluate('42');
  const input = reader(w, loop);
  t.after(() => input.close());
  const form = input.read()!;
  const make = () => native(web).extend(bytecodeCompiler(w, form), w, links[0]);
  const helper = w.intern('AFFINE-NORM');
  const a = make(), layout = a.get('sites').functions[1].layout;
  assert.equal(layout.targets!.get(helper), w.symbol(helper).function.get());
  (layout.targets as Map<Word,Word>).set(helper, w.nil);
  assert.throws(() => a.get('mid'), /frame layout/);
  const b = make(), functions = b.get('sites').functions[1].layout.functions as Map<Word,number>;
  assert.ok(functions.delete(w.cl('*')));
  assert.throws(() => b.get('mid'), /frame layout/);
  const c = make();
  Object.assign(c.get('sites').functions[1].loop!, { helpers: 0 });
  assert.throws(() => c.get('mid'), /loop proof/);
});

test('unproved arity, special parameters, dynamic effects and captured calls remain ordinary', t => {
  const { s, install, run, choices } = fixture(t);
  s.evaluate(leaf + ` (defvar *special* 0)
    (defun read-special (*special*) (1+ *special*))
    (defun optional (x &optional (y 1)) (+ x y))
    (defun store (x) (incf *special* x))`);
  install(`(defun a (n) (dotimes (i n n) (affine-norm i)))
    (defun b (n) (dotimes (i n n) (read-special i)))
    (defun c (n) (dotimes (i n n) (optional i)))
    (defun d (n) (dotimes (i n *special*) (store i)))
    (defun e (n) (flet ((local (x) (+ x n))) (dotimes (i n n) (local i))))`);
  assert.ok(!choices.some(site => site.kind === 'loop'));
  run('(values (b 4) (c 4) (d 4) (e 4))', '4','4','6','4');
});

test('restored images can specialize a forward call while fresh eager loads observe source order', t => {
  const producer = new Session();
  t.after(() => producer.close());
  const source = loop + ' ' + leaf;
  const bytes = producer.compile(source, 'batch.lisp').encode();
  producer.evaluate(source, 'batch.lisp');
  const image = producer.image().entry('COMMON-LISP-USER', 'BATCH').save();
  for (const mode of ['source','file','image']) for (const delayed of [false,true]) {
    const backend = native(web);
    const policy = delayed ? onEntry(backend).when(e => e.id !== 0) : backend;
    const s = mode === 'image' ? restore(image, r => r.use(policy)) : new Session().use(policy);
    try {
      if (mode === 'file') s.load(CompiledFile.decode(bytes));
      if (mode === 'source') s.evaluate(source);
      const before = s.describe().native;
      const call = (n: bigint) => s.call(s.world.intern('BATCH'), s.world.heap.integer(n));
      assert.deepEqual(call(0n), [0n]);
      const empty = s.describe().native;
      if (delayed) assert.equal(empty.linked - before.linked, 1);
      assert.deepEqual(call(3n), [38n]);
      const first = s.describe().native;
      if (delayed) {
        assert.equal(first.kernelMisses - empty.kernelMisses, 1);
        assert.equal(first.linked - empty.linked, 1);
      }
      assert.deepEqual(call(3n), [38n]);
      const second = s.describe().native;
      const eligible = mode === 'image' || delayed;
      assert.equal(second.kernelHits - first.kernelHits, eligible ? 1 : 3);
      assert.equal(second.invocations - first.invocations === 1, eligible);
    } finally { s.close(); }
  }
});

test('a deferred helper is offered for every actual call until activation succeeds', t => {
  const { s, install, hit, miss } = fixture(t);
  let accept = false;
  const offers: number[] = [];
  s.use(onEntry(native(web)).when(entry => {
    if (entry.id === 0) return false;
    offers.push(entry.calls);
    s.world.heap.collect();
    return accept;
  })).evaluate(leaf);
  install(loop);
  hit('(batch 0)', '0');
  assert.deepEqual(offers, []);
  miss('(batch 3)', '19');
  assert.deepEqual(offers, [2,3,4]); // the initializer was offer number one
  accept = true;
  miss('(batch 3)', '19');
  hit('(batch 3)', '19');
  assert.deepEqual(offers, [2,3,4,5]);
});

test('STEP can replace a running helper without changing its already selected closure', t => {
  const { s, install, miss } = fixture(t);
  s.evaluate(leaf);
  install(loop);
  let edits = 0;
  s.debug(stop => {
    if (stop.report() === 'Step into AFFINE-NORM' && edits++ === 0) {
      stop.evaluate('(defun affine-norm (x y) 7)');
      s.world.heap.collect();
    }
    stop.restarts().get('0').invoke();
  });
  // The first choice was already made on the old function. Later calls see 7.
  miss('(step (batch 3))', '23');
  assert.equal(edits, 3);
  miss('(batch 3)', '21');
});
