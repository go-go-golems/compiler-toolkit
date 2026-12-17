import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { tk } from '@go-go-golems/compiler-toolkit';
import { nativeWindow } from '@go-go-golems/ctk-run/window';
import { Heap, native, onEntry, printer, restore, Session, World, type Backend, type ProgramEntry } from '../src/index.ts';
import { web } from './native-web.ts';

function session(t: TestContext, stress = false) {
  const s = new Session(new World(new Heap({ stress, verify: true })));
  t.after(() => s.close());
  return s;
}

test('entry plans are passive, bind their predicate per pool and share the two verified inputs', t => {
  const s = session(t), h = s.world.heap;
  const offers: ProgramEntry[] = [];
  const compiled: string[][] = [];
  const inspect: Backend = {
    compile(graph) {
      compiled.push(graph.names);
      assert(graph.get('core').lambdas.length);
      assert(graph.get('bytecode').functions.length);
      return undefined;
    },
  };
  const plan = onEntry(inspect);
  assert.deepEqual(plan.describe(), { filtered: false, dynamic: false });
  assert.match(plan.help().summary, /first entry/);
  plan.when(entry => { offers.push(entry); return entry.id !== 0; })
    .doc(({ params }) => ({ summary: String(params.filtered) }));
  assert.equal(plan.help().summary, 'true');
  assert.deepEqual(plan.describe(), { filtered: true, dynamic: false });
  assert.equal(offers.length, 0);
  const source = '(defun identity-here (x) x)';
  s.use(plan).evaluate(source, 'active.lisp');
  plan.when(() => false);
  s.evaluate('(defun other () 3)');
  s.use();
  const name = s.world.intern('IDENTITY-HERE');
  const stages: string[] = [];
  tk.instrument({ after(e) { if (e.kind === 'stage') stages.push(e.name); } }, () => {
    assert.deepEqual(s.call(name, h.integer(41n)), [h.integer(41n)]);
    assert.deepEqual(s.call(name, h.integer(42n)), [h.integer(42n)]);
    assert.deepEqual(s.call(s.world.intern('OTHER')), [h.integer(3n)]);
  });
  assert(!stages.includes('cl.verify-bytecode'));
  assert.deepEqual(offers.map(x => [x.file, x.id, x.calls]), [['active.lisp', 0, 1], ['active.lisp', 1, 2]]);
  assert(offers[1].end > offers[1].start && offers[1].end <= source.length);
  assert.deepEqual(compiled, [['core', 'bytecode']]);
  assert.equal(s.describe().native.linked, 0);
});

for (const [engine, link] of [['WebAssembly', web], ['native window', nativeWindow]] as const) {
  test(engine + ' activates in recursion without changing any suspended caller', t => {
    const s = session(t, true), h = s.world.heap, out = printer(s.world);
    const offers: number[] = [], ids: number[] = [];
    const target = native(link).observe(e => {
      if (e.entry === 0) ids.push(e.id);
      h.collect();
    });
    s.evaluate('(defparameter *trace* nil) (defparameter *bias* 1)');
    let offered: ProgramEntry | undefined, resolved = 0;
    const plan = onEntry(entry => {
      resolved++;
      assert.equal(entry, offered);
      assert.equal(entry.calls, 3);
      h.collect();
      return target;
    }).when(entry => {
      offered = entry;
      offers.push(entry.calls);
      h.collect();
      return entry.calls === 3; // initializer and outer call stay interpreted
    });
    assert.deepEqual(plan.describe(), { filtered: true, dynamic: true });
    assert.match(plan.help().summary, /Select a backend/);
    assert.equal(resolved, 0);
    s.use(plan).evaluate(`(defun walk (n)
      (let ((*bias* (+ *bias* 1)))
        (unwind-protect
            (if (zerop n) (values 1 *bias*)
                (multiple-value-bind (v b) (walk (1- n)) (values (* n v) b)))
          (push (list n *bias*) *trace*))))`);
    s.use();
    assert.equal(s.describe().native.linked, 0);
    const run = () => s.evaluate("(multiple-value-call #'values (walk 3) (values *trace* *bias*))").map(x => out.print(x));
    assert.deepEqual(run(), ['6', '5', '((3 2) (2 3) (1 4) (0 5))', '1']);
    assert.deepEqual(offers, [1, 2, 3]);
    assert.deepEqual(ids, [1, 1, 1]);
    s.evaluate('(setq *trace* nil)');
    assert.deepEqual(run(), ['6', '5', '((3 2) (2 3) (1 4) (0 5))', '1']);
    assert.deepEqual(ids, [1, 1, 1, 1, 1, 1, 1]);
    assert.equal(s.describe().native.linked, 1);
    assert.equal(resolved, 1);
    h.verify();
  });

  test(engine + ' delivers a transfer through an interpreted caller after activation', t => {
    const s = session(t), out = printer(s.world);
    s.evaluate('(defparameter *unwinds* nil)');
    s.use(onEntry(native(link)).when(e => e.calls > 2)).evaluate(`(defun escape (n)
      (unwind-protect
          (if (zerop n) (throw 'stop (values (list 42) :done)) (escape (1- n)))
        (push n *unwinds*)))`);
    const packet = s.use().evaluate("(multiple-value-call #'values (catch 'stop (escape 2)) *unwinds*)");
    assert.deepEqual(packet.map(x => out.print(x)), ['(42)', ':DONE', '(2 1 0)']);
    const { entries, linked, invocations } = s.describe().native;
    assert.deepEqual([entries, linked], [2, 1]);
    assert(invocations > 0);
  });

  test(engine + ' restores without invoking the backend or replaying the initializer', t => {
    const s = session(t);
    s.evaluate('(defparameter *n* 40) (defun next () (incf *n*)) (next)', 'counter.lisp');
    const image = s.image().entry('COMMON-LISP-USER', 'NEXT').save();
    const offered: ProgramEntry[] = [];
    const plan = onEntry(native(link)).when(e => { offered.push(e); return true; });
    const restored = restore(image, app => app.use(plan));
    t.after(() => restored.close());
    assert.equal(restored.describe().native.linked, 0);
    assert.equal(restored.describe().native.bytes, 0);
    assert.equal(offered.length, 0);
    restored.world.heap.collect();
    assert.deepEqual(restored.start(), [restored.world.heap.integer(42n)]);
    assert.deepEqual(restored.start(), [restored.world.heap.integer(43n)]);
    assert.deepEqual(offered.map(e => [e.file, e.id, e.calls]), [['counter.lisp', 1, 1]]);
    assert.equal(restored.describe().native.linked, 1);
    const vm = restore(restored.image().save());
    t.after(() => vm.close());
    assert.deepEqual(vm.start(), [vm.world.heap.integer(44n)]);
    assert.equal(vm.describe().native.linked, 0);
  });
}

test('a compiled file relocates an independent decision into each world', t => {
  const compiler = session(t);
  const file = compiler.compile('(defun stepper (n) (values (+ n 1) n))', 'stepper.lisp');
  const offered: ProgramEntry[] = [];
  const plan = onEntry(native(web)).when(e => {
    offered.push(e);
    return e.id !== 0;
  });
  const left = session(t), right = session(t);
  for (const s of [left, right]) {
    s.use(plan).load(file);
    assert.equal(s.describe().native.linked, 0);
    s.use();
  }
  for (const s of [right, left]) {
    s.world.heap.collect();
    const n = s.world.heap.integer(41n);
    assert.deepEqual(s.call(s.world.intern('STEPPER'), n), [s.world.heap.integer(42n), n]);
    assert.equal(s.describe().native.linked, 1);
  }
  assert.deepEqual(offered.map(e => [e.file, e.calls]), [
    ['stepper.lisp', 1], ['stepper.lisp', 1], ['stepper.lisp', 2], ['stepper.lisp', 2],
  ]);
});

test('a live closure owns its code independently of replacement and unselected units', t => {
  const s = session(t), w = s.world, h = w.heap;
  let opened = 0;
  const closed: number[] = [];
  const plan = onEntry(native((p, words) => {
    h.collect();
    const id = ++opened;
    const target = nativeWindow(p, words);
    return { ...target, close() { closed.push(id); target.close(); } };
  })).when(e => e.id !== 0);
  s.use(plan).evaluate('(defun choose (n) (+ n 1))');
  const keep = w.retain(s.use().evaluate("#'choose")[0]);
  const n = h.integer(40n);
  assert.deepEqual(s.call(keep.get(), n), [h.integer(41n)]);
  s.use(plan).evaluate('(defun choose (n) (+ n 2)) (values :discarded)');
  assert.deepEqual(s.call(w.intern('CHOOSE'), n), [h.integer(42n)]);
  h.collect();
  assert.deepEqual(s.call(keep.get(), n), [h.integer(41n)]);
  assert.equal(s.describe().native.linked, 2);
  assert.equal(closed.length, 0);
  keep.release();
  h.collect();
  const { released, liveBytes, bytes } = s.describe().native;
  assert.equal(released, 1);
  assert(liveBytes > 0 && liveBytes < bytes);
  assert.deepEqual(closed, [1]);
  s.close();
  assert.deepEqual(closed, [1, 2]);
});

for (const where of ['selector', 'linker']) {
  test('a host callback re-entering its own ' + where + ' uses the VM without another compilation', t => {
    const s = session(t, true), w = s.world, h = w.heap;
    const attempts: number[] = [];
    let reenter: (() => number) | undefined;
    let links = 0;
    const activate = (stage: string) => {
      if (stage !== where) return;
      h.collect();
      assert(reenter);
      assert.equal(reenter(), 0);
    };
    const target = native((p, widths) => {
      links++;
      activate('linker');
      return web(p, widths);
    });
    const plan = onEntry(target).when(e => {
      attempts.push(e.calls);
      if (e.id === 0) return false;
      activate('selector');
      return true;
    });
    s.platform().install(w.intern('RECALL'), 1, ([fn], call) => {
      const nested = call.callback(fn, () => []);
      reenter = nested;
      try { return [h.integer(BigInt(nested()))]; }
      finally { reenter = undefined; }
    });
    s.evaluate('(defparameter *times* 0)');
    s.use(plan).evaluate('(defun tick () (incf *times*) nil)');
    assert.deepEqual(s.use().evaluate("(values (recall #'tick) *times*)"), [h.integer(0n), h.integer(2n)]);
    assert.deepEqual(attempts, [1, 2]);
    assert.equal(links, 1);
    assert.equal(s.describe().native.entries, 1);
    assert.equal(s.platform().describe().activeCalls, 0);
  });

  test('a throwing ' + where + ' cannot silently run a call twice or strand a live frame', t => {
    const s = session(t), w = s.world, h = w.heap;
    let raised = false;
    const action = (stage: string) => {
      if (!raised && stage === where) {
        raised = true;
        throw Error('pause activation');
      }
    };
    const seen: number[] = [];
    const plan = onEntry(native((p, widths) => {
      action('linker');
      return web(p, widths);
    })).when(e => {
      seen.push(e.calls);
      if (e.id === 0) return false;
      action('selector');
      return true;
    });
    s.evaluate('(defparameter *hits* 0)');
    s.use(plan).evaluate('(defun hit () (incf *hits*))');
    s.use();
    const name = w.intern('HIT');
    assert.throws(() => s.call(name), /pause activation/);
    h.collect();
    assert.equal(s.describe().native.linked, 0);
    assert.deepEqual(s.call(name), [h.integer(1n)]);
    assert.deepEqual(s.call(name), [h.integer(2n)]);
    assert.deepEqual(seen, [1, 2, 3]);
    assert.equal(s.describe().native.linked, 1);
    h.verify();
  });
}

test('default first entry compiles fresh initializers and first calls after restore', t => {
  const s = session(t);
  const h = s.world.heap;
  const target = native((program, words) => { h.collect(); return web(program, words); });
  const plan = onEntry(target);
  s.use(plan).evaluate('(defun twice (x) (+ x x))');
  assert.equal(s.describe().native.linked, 1);
  const bytes = s.image().entry('COMMON-LISP-USER', 'TWICE').save();
  const restored = restore(bytes, receiver => receiver.use(onEntry(native(nativeWindow))));
  t.after(() => restored.close());
  const integer = (n: number) => restored.world.heap.integer(BigInt(n));
  assert.equal(restored.describe().native.linked, 0);
  assert.deepEqual(restored.start(integer(21)), [integer(42)]);
  assert.deepEqual(restored.start(integer(17)), [integer(34)]);
  assert.equal(restored.describe().native.linked, 1);
});

test('selecting a unit compiles all its closures, with the backend settings at the accepted entry', t => {
  const s = session(t), w = s.world;
  const seen: number[] = [], offers: number[] = [];
  const target = native(web);
  const plan = onEntry(target).when(e => {
    offers.push(e.id);
    return e.id !== 0;
  });
  s.use(plan).evaluate(`(let ((n 40))
    (defun next () (incf n))
    (defun read-it () n))`);
  assert.equal(s.describe().native.linked, 0);
  target.observe(e => { if (e.entry === 0) seen.push(e.id); });
  s.use();
  for (const [name, answer] of [['NEXT', 41n], ['READ-IT', 41n], ['NEXT', 42n]] as const)
    assert.deepEqual(s.call(w.intern(name)), [w.heap.integer(answer)]);
  assert.deepEqual(offers, [0, 1]);
  assert.deepEqual(seen, [1, 2, 1]);
  assert.equal(s.describe().native.linked, 1);
});
