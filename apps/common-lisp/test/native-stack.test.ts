import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { mid } from '@go-go-golems/ctk-mid';
import { nativeWindow } from '@go-go-golems/ctk-run/window';
import { Heap, native, onEntry, onInstall, printer, restore, Session, World, type NativeLink, type Specialization, type Word } from '../src/index.ts';
import { web } from './native-web.ts';

// One wasm page for the private stack. Each test checks the generated path
// independently from the Lisp result, which also has a machine fallback.
const page = 65536 / BigInt64Array.BYTES_PER_ELEMENT;
const fib = '(defun f (n) (if (< n 2) n (+ (f (1- n)) (f (- n 2)))))';

function fixture(t: TestContext, link: NativeLink) {
  const s = new Session(), display = printer(s.world);
  t.after(() => s.close());
  const choices: Specialization[] = [];
  const target = native(link).stack(page).specialize(site => { choices.push(site); return true; });
  if (link === web) target.plan(mid.baseline);
  function install(source: string) {
    s.use(target).evaluate(source);
    s.use();
  }
  function run(form: string, ...expected: string[]) {
    assert.deepEqual(s.evaluate(form).map(x => display.print(x)), expected, form);
    return stats();
  }
  function stats() { return s.describe().native; }
  return { s, target, install, run, stats, choices };
}

for (const [name, link] of [['native', nativeWindow], ['WebAssembly', web]] as const) {
  test(name + ' computes a branching recursive tree in one native entry', t => {
    const { install, run, stats } = fixture(t, link);
    install(fib);
    const before = stats();
    const result = run('(f 8)', '21');
    // F(9) = 34 leaves in a full binary tree with 33 internal nodes.
    assert.equal(result.stackCalls, 66);
    assert.equal(result.stackPeak, 8);
    assert.equal(result.stackPublished, 1);
    assert.equal(result.invocations - before.invocations, 1);
  });

  test(name + ' returns zero and several values through a verified indirect call', t => {
    const { install, run } = fixture(t, link);
    install(`(defun carry (fn n)
               (if (zerop n) (values 1 2 3)
                 (multiple-value-bind (x y z extra) (funcall fn fn (1- n))
                   (values (+ x y) y z extra))))
             (defun none (n) (if (zerop n) (values) (none (1- n))))`);
    assert.equal(run("(carry #'carry 4)", '9', '2', '3', 'NIL').stackCalls, 4);
    assert.equal(run('(none 5)').stackCalls, 9);
    run('(list (none 2))', '(NIL)');
  });

  test(name + ' resumes after a full segment with the pending operands intact', t => {
    const { target, install, run, choices } = fixture(t, link);
    // 1 KiB forces an exit even with the minimum nonempty frame.
    target.stack(1024 / 8);
    install('(defun sum-down (n) (if (zerop n) 0 (+ n (sum-down (1- n)))))');
    const site = choices.find(c => c.kind === 'stack');
    assert(site?.kind === 'stack');
    const n = 2 * site.capacity;
    const result = run('(sum-down ' + n + ')', String(n * (n + 1) / 2));
    assert.equal(result.stackFull, 2);
    assert.equal(result.stackPeak, site.capacity);
    assert.equal(result.stackCalls, n - 2);
  });

  test(name + ' observes replaced definitions and invokes the previously chosen closure', t => {
    const { s, install, run } = fixture(t, link);
    s.evaluate('(defun work (x) (+ x 10)) (defparameter *original* (function work))');
    install('(defun call-work (x) (+ 3 (work x)))');
    assert.equal(run('(call-work 1)', '14').stackCalls, 1);
    s.evaluate('(defun work (x) (- x 10))');
    s.world.heap.collect();
    assert.equal(run('(call-work 1)', '-6').stackCalls, 1);
    run('(funcall *original* 1)', '11');
    s.world.heap.verify();
  });

  test(name + ' restores suspended callers before one effect, a block exit and cleanup', t => {
    const { s, install, run } = fixture(t, link);
    s.evaluate(`(defparameter *hits* 0)
                (defun visit (x) (incf *hits*) (list x))`);
    install(`(defun descend (n x)
               (let ((k (1+ n)))
                 (if (zerop n) (return-from descend (visit x))
                   (cons k (descend (1- n) x)))))`);
    const after = run(`(unwind-protect (descend 4 '(a)) (incf *hits* 10))`, '(5 4 3 2 (A))');
    assert(after.stackPublished >= 5);
    run('*hits*', '11');
    s.world.heap.verify();
  });

  test(name + ' leaves all observable region events with the machine', t => {
    const { target, install, run, choices } = fixture(t, link);
    let entries = 0;
    target.observe(e => { if (e.entry === 0 && e.id) entries++; });
    install(fib);
    assert.equal(run('(f 4)', '3').stackRuns, 0);
    assert.equal(entries, 9);
    assert(!choices.some(c => c.kind === 'stack'));
  });
}

for (const [name, link] of [['native', nativeWindow], ['WebAssembly', web]] as const) {
  test(name + ' restores all debug frames and roots before reentry and a nonlocal restart', t => {
    const { s, install, run, stats } = fixture(t, link);
    s.evaluate('(defparameter *cleanup* 0)');
    install(`(defun paused (n x)
               (let ((v (+ n 10)))
                 (if (zerop n) (if (eq x :reenter) (+ 40 2) (error "paused ~D" v))
                     (+ v (paused (1- n) x)))))`);
    let visits = 0;
    s.debug(stop => {
      visits++;
      assert.equal(stop.report(), 'paused 10');
      const frames = stop.frames().describe().filter(f => f.name === 'PAUSED');
      assert.equal(frames.length, 5);
      for (const [i, frame] of frames.entries()) {
        assert(frame.args.some(a => a.name === 'N' && a.value === String(i)));
        assert(frame.args.some(a => a.name === 'X' && a.value === '(:LIVE)'));
        assert(frame.locals.some(a => a.name === 'V' && a.value === String(i + 10)));
      }
      // Calls into the same code may reuse its scratch, so no caller can
      // still rely on that array once the debugger runs.
      const [packet] = stop.evaluate('(list (paused 0 :reenter))');
      s.world.heap.collect();
      s.world.heap.verify();
      stop.restarts().get('0').invoke(packet);
    });
    run(`(restart-case
            (unwind-protect (paused 4 (list :live)) (incf *cleanup*))
           (supply (x) (values x *cleanup*)))`, '(42)', '1');
    assert.equal(visits, 1);
    assert.equal(stats().stackCalls, 4);
    assert.equal(stats().stackPublished, 6); // including the reentrant call
    run('*cleanup*', '1');
    s.world.heap.verify();
  });

  test(name + ' enters mutually recursive definitions and respects a trace on a shared closure', t => {
    const { s, install, run, stats } = fixture(t, link);
    s.evaluate('(defun other (x) (if (zerop x) nil (this-one (1- x))))');
    install('(defun this-one (x) (if (zerop x) t (other (1- x))))');
    assert.equal(run('(this-one 7)', 'NIL').stackCalls, 7);
    assert.equal(run('(this-one 6)', 'T').stackCalls, 13);
    let log = '';
    s.output(chunk => { log += chunk; });
    s.evaluate("(setf (symbol-function 'alias) #'other) (trace alias)");
    const was = stats();
    assert.equal(run('(this-one 2)', 'T').stackCalls, was.stackCalls);
    assert.deepEqual(log.trim().split('\n'), ['Enter ALIAS (1)', 'Return ALIAS (T)']);
    s.evaluate('(untrace alias)');
    assert.equal(run('(this-one 2)', 'T').stackCalls, was.stackCalls + 2);
  });

  test(name + ' hands off at a failed arithmetic guard with the operands evaluated exactly once', t => {
    const { install, run } = fixture(t, link);
    install(`(defun bump (n x) (if (zerop n) (1+ x) (+ n (bump (1- n) x))))`);
    const answer = run('(bump 4 4611686018427387903)', '4611686018427387914');
    assert.equal(answer.stackPublished, 5);
    assert.equal(answer.stackCalls, 4);
    run('(bump 4 1/2)', '23/2');
    run('(bump 4 5)', '16');
  });

  test(name + ' publishes an indirect unknown closure for one effect and a nested nonlocal exit', t => {
    const { s, install, run } = fixture(t, link);
    s.evaluate('(defparameter *marks* nil)');
    install(`(defun relay (n f)
               (if (zerop n) (funcall f 7) (+ n (relay (1- n) f))))`);
    const result = run(`(block escape
        (unwind-protect
          (relay 5 (lambda (v) (push v *marks*) (return-from escape (values v :done))))
          (push :cleanup *marks*)))`, '7', ':DONE');
    assert.equal(result.stackPublished, 6);
    run('*marks*', '(:CLEANUP 7)');
  });
}

for (const [name, link] of [['native', nativeWindow], ['WebAssembly', web]] as const) {
  test(name + ' delivers successive host results without expanding suspended callers', t => {
    const { install, run, stats } = fixture(t, link);
    install(`(defun gather (n)
               (if (zerop n) (car (nth 0 '((7)))) (+ n (gather (1- n)))))`);
    const before = stats();
    const result = run('(gather 16)', '143');
    assert.equal(result.invocations - before.invocations, 3);
    assert.equal(result.stackCalls, 16);
    assert.equal(result.stackResumes, 2);
    assert.equal(result.stackServices, 2);
    assert.equal(result.stackScans, 0);
    assert.equal(result.stackPublished, 1);
  });

  test(name + ' transfers a packet through a distinct linked callee and back into recursive code', t => {
    const { install, run, stats } = fixture(t, link);
    install('(defun terminal (x) (values (car x) (cdr x)))');
    const linked = stats().linked;
    install(`(defun use-terminal (n x)
               (if (zerop n)
                 (multiple-value-bind (v tail) (terminal x) (values (1+ v) tail))
                 (multiple-value-bind (v tail) (use-terminal (1- n) x)
                   (values (+ n v) tail))))`);
    assert(stats().linked > linked);
    const before = stats();
    const result = run("(use-terminal 2 '(7 . 11))", '11', '11');
    assert.equal(result.invocations - before.invocations, 5);
    assert.equal(result.stackPeers, 1);
    assert.equal(result.stackServices, 2);
    assert.equal(result.stackCalls, 3);
    assert.equal(result.stackResumes, 3);
    assert.equal(result.stackPeak, 4);
    assert.equal(result.stackPublished, 1);
  });

  test(name + ' dispatches FUNCALL by actual closure and preserves each captured environment', t => {
    const { install, s, run, stats } = fixture(t, link);
    install('(defun offset-reader (offset) (lambda (n) (+ n offset)))');
    install('(defun apply-offset (reader n) (+ 1 (funcall reader n)))');
    s.evaluate('(defparameter *a* (offset-reader 2)) (defparameter *b* (offset-reader 9))');
    const before = stats();
    run('(values (apply-offset *a* 5) (apply-offset *b* 5))', '8', '15');
    s.world.heap.collect();
    const result = run('(values (apply-offset *b* 7) (apply-offset *a* 7))', '17', '10');
    assert.equal(result.stackPeers - before.stackPeers, 4);
    assert.equal(result.stackRedirects - before.stackRedirects, 4);
    assert.equal(result.stackPublished - before.stackPublished, 4);
    s.world.heap.verify();
  });

  test(name + ' returns an empty packet and hands an over-width completed child to the machine', t => {
    const { install, run, stats } = fixture(t, link);
    install(`(defun many (x) (values (car x) 20 30))
             (defun empty-result () (values))
             (defun forward (f x) (funcall f x))
             (defun forwarded-none () (empty-result))`);
    let before = stats();
    run("(forward #'many '(10))", '10', '20', '30');
    const wide = stats();
    assert.equal(wide.stackPeers - before.stackPeers, 1);
    assert.equal(wide.stackServices - before.stackServices, 1);
    assert.equal(wide.stackPublished - before.stackPublished, 2);
    before = stats();
    run('(forwarded-none)');
    const zero = run('(list (forwarded-none))', '(NIL)');
    assert.equal(zero.stackPeers - before.stackPeers, 2);
    assert.equal(zero.stackPublished - before.stackPublished, 2);
  });

  test(name + ' calls the retained closure after rebinding and respects tracing and retirement', t => {
    const { s, install, run, stats } = fixture(t, link);
    install('(defun peer (x) (car x))');
    s.evaluate("(defparameter *saved* #'peer)");
    install(`(defun caller (x) (peer x))
             (defun caller-value (f x) (funcall f x))`);
    const before = stats();
    run("(caller '(7 . 9))", '7');
    install('(defun peer (x) (cdr x))');
    run("(caller '(7 . 9))", '9');
    s.world.heap.collect();
    run("(caller-value *saved* '(7 . 9))", '7');
    assert.equal(stats().stackPeers - before.stackPeers, 3);
    let text = '';
    s.output(x => { text += x; });
    s.evaluate("(setf (symbol-function 'peer-alias) #'peer) (trace peer-alias)");
    const trace = stats();
    assert.equal(run("(caller '(7 . 9))", '9').stackPeers, trace.stackPeers);
    assert.deepEqual(text.trim().split('\n'), ['Enter PEER-ALIAS ((7 . 9))', 'Return PEER-ALIAS (9)']);
    s.evaluate('(untrace peer-alias) (setf *saved* nil)');
    s.world.heap.collect();
    assert(run("(caller '(7 . 9))", '9').released > trace.released);
    s.world.heap.verify();
  });

  test(name + ' leaves deferred compilation and region observers in control of the call', t => {
    const { s, install, target, run } = fixture(t, link);
    const offered: number[] = [];
    s.use(onEntry(target).when(e => { offered.push(e.id); return e.id !== 0; }))
      .evaluate('(defun deferred (x) (car x))');
    install('(defun through (x) (deferred x))');
    assert.deepEqual(offered, [0]);
    assert.equal(run("(through '(12))", '12').stackPeers, 0);
    assert.deepEqual(offered, [0, 1]);
    assert.equal(run("(through '(15))", '15').stackPeers, 1);
    let observed = 0;
    target.observe(e => { if (e.entry === 0 && e.id) observed++; });
    install('(defun deferred (x) (cdr x))');
    assert.equal(run("(through '(16 . 17))", '17').stackPeers, 1);
    assert.equal(observed, 1);
  });

  test(name + ' resumes a captured closure without losing bindings after lexical scope exit', t => {
    const { install, run, s, stats } = fixture(t, link);
    install(`(defun make-peek (value)
               (lambda (x) (let ((a (cons x value))) (list a)) value))
             (defun make-count (value)
               (lambda (x) (setq value (+ x value))))
             (defun through (f x) (funcall f x))`);
    s.evaluate('(defparameter *peek* (make-peek :retained)) (defparameter *count* (make-count 2))');
    const before = stats();
    run('(through *peek* 1)', ':RETAINED');
    run('(through *count* 3)', '5');
    s.world.heap.collect();
    const result = run('(through *count* 4)', '9');
    // The shared binding requires the ordinary cell read before any
    // compact return is possible. Only the immutable reader borrows a peer.
    assert.equal(result.stackPeers - before.stackPeers, 1);
    assert.equal(result.stackPublished - before.stackPublished, 4);
    s.world.heap.verify();
  });

  test(name + ' calls a lexical function despite an unrelated global with the same name', t => {
    const { s, install, run, stats } = fixture(t, link);
    s.evaluate('(defun choose-x (p) (cdr p))');
    install(`(defun local-reader ()
               (flet ((choose-x (p) (car p))) #'choose-x))
             (defun apply-reader (f p) (funcall f p))`);
    s.evaluate('(defparameter *reader* (local-reader))');
    const before = stats();
    run("(funcall *reader* '(3 . 9))", '3');
    s.evaluate("(setf (symbol-function 'choose-x) (lambda (p) (cons :new p)))");
    s.world.heap.collect();
    const result = run("(apply-reader *reader* '(4 . 8))", '4');
    assert.equal(result.stackPeers - before.stackPeers, 1);
    assert.equal(result.stackServices - before.stackServices, 2);
    assert.equal(result.stackRedirects - before.stackRedirects, 1);
  });

  test(name + ' restores a captured exit key across a linked closure and runs cleanup once', t => {
    const { install, s, run, stats } = fixture(t, link);
    s.evaluate('(defparameter *effects* 0)');
    install(`(defun apply-then-add (f x) (+ 1 (funcall f x)))
             (defun landing (item)
               (block accept
                 (unwind-protect
                     (apply-then-add
                       (lambda (x) (return-from accept (values (car x) (cdr x)))) item)
                   (incf *effects*))))`);
    const before = stats();
    const result = run("(landing '(7 . 11))", '7', '11');
    run('*effects*', '1');
    assert.equal(result.stackPeers - before.stackPeers, 1);
    assert.equal(result.stackServices - before.stackServices, 2);
    assert.equal(result.stackResumes - before.stackResumes, 2);
    assert(result.stackPublished - before.stackPublished >= 2);
    s.world.heap.verify();
  });

  test(name + ' bounds borrowing across recursive links without overwriting an older invocation', t => {
    const { install, run } = fixture(t, link);
    install(`(defun even-peer (n) (if (zerop n) t (odd-peer (1- n))))
             (defun odd-peer (n) (if (zerop n) nil (even-peer (1- n))))`);
    const result = run('(even-peer 5)', 'NIL');
    assert(result.stackFull > 0);
    assert(result.stackPeers > 0);
    assert(result.stackPeak <= 2);
  });

  test(name + ' restores the faulting peer before the debugger, cleanup and a nonlocal restart', t => {
    const { s, install, run, stats } = fixture(t, link);
    s.evaluate('(defparameter *effects* 0)');
    install(`(defun head (x) (car x))
             (defun outer-head (n x)
                (if (zerop n) (head x) (+ n (outer-head (1- n) x))))`);
    let visits = 0;
    s.debug(stop => {
      visits++;
      assert.equal(stop.describe().type, 'TYPE-ERROR');
      const frames = stop.frames().describe();
      assert.equal(frames.filter(f => f.name === 'OUTER-HEAD').length, 3);
      const head = frames.find(f => f.name === 'HEAD');
      assert(head?.args.some(a => a.name === 'X' && a.value === '43'));
      const [packet] = stop.evaluate("(outer-head 0 '(1))");
      s.world.heap.collect();
      stop.restarts().get('0').invoke(packet);
    });
    const before = stats();
    const result = run(`(restart-case (unwind-protect (outer-head 2 43) (incf *effects*))
                        (accept (x) (values x *effects*)))`, '1', '1');
    assert.equal(visits, 1);
    assert.equal(result.stackFaults - before.stackFaults, 1);
    assert.equal(result.stackPeers - before.stackPeers, 2);
    assert.equal(result.stackPublished - before.stackPublished, 5);
  });
}

test('the collector sees a private caller-only pair while the peer allocates exactly once', t => {
  // Arm after source loading. Collect at the second CONS so the first
  // returned pair is live only in the suspended caller's generated data.
  class CollectInPeer extends Heap {
    armed = false;
    calls = 0;
    override cons(a: Word, d: Word) {
      if (this.armed && ++this.calls === 2) this.collect();
      return super.cons(a, d);
    }
  }
  const heap = new CollectInPeer({ verify: true }), w = new World(heap);
  const s = new Session(w);
  t.after(() => s.close());
  s.use(native(nativeWindow).stack(page))
    .evaluate(`(defparameter *current* t)
               (defun child (x) (cons nil x))
               (defun parent (x)
                 (let ((saved (cons x nil)))
                   (values saved (child x) *current*)))`);
  s.use();
  const fn = w.intern('PARENT');
  heap.collect();
  // A collection can run metadata providers. A pre-collection binding
  // projection is no longer a proof about the value visible afterwards.
  const current = w.symbol(w.intern('*CURRENT*')).value;
  const release = heap.roots(() => { current.set(w.nil); return []; });
  heap.armed = true;
  const [saved, child, later] = s.call(fn, w.t);
  heap.armed = false;
  release();
  assert.equal(later, w.nil);
  assert.deepEqual([heap.get(saved, 0), heap.get(saved, 1), heap.get(child, 0), heap.get(child, 1)],
    [w.t, w.nil, w.nil, w.t]);
  assert.equal(heap.calls, 2);
  const stats = s.describe().native;
  assert.equal(stats.stackPeers, 1);
  assert.equal(stats.stackServices, 2);
  assert.equal(stats.stackPublished, 2);
  assert(stats.stackScans >= 1);
  heap.verify();
});

test('restored programs in one link group keep independent owners and actual cross-unit entries', t => {
  const s = new Session();
  t.after(() => s.close());
  s.evaluate(`(defun a-child (x) (values x x))
              (defun a-parent (x)
                (multiple-value-bind (a b) (a-child x) (+ a b)))`, 'owners.lisp');
  const image = s.image().entry('COMMON-LISP-USER', 'A-PARENT').save();
  const policy = onInstall(native(nativeWindow).stack(page))
    .when(source => source.file === 'owners.lisp').groupBy(source => source.file);
  const after = restore(image, receiver => receiver.use(policy));
  t.after(() => after.close());
  const before = after.describe().native;
  const h = after.world.heap;
  assert.equal(before.linked, 1);
  assert.deepEqual(after.start(h.integer(9n)), [h.integer(18n)]);
  assert.equal(after.describe().native.stackPeers - before.stackPeers, 1);
  h.collect();
  h.verify();
});

for (const [name, link] of [['native', nativeWindow], ['WebAssembly', web]] as const) {
  test(name + ' refreshes a dynamic value and respects an unbound shadow and a host mutation', t => {
    const { install, s, run, stats } = fixture(t, link);
    s.evaluate('(defparameter *delta* 5)');
    install(`(defun adjust (n)
               (if (zerop n) (+ *delta* (car '(1))) (+ n (adjust (1- n)))))
             (defun intervening (x) (+ (update-delta x) *delta*))`);
    s.evaluate('(defun update-delta (x) (setq *delta* x))');
    const before = stats();
    run('(let ((*delta* 0)) (adjust 3))', '7');
    const active = run('(adjust 3)', '12');
    assert.equal(active.stackPublished - before.stackPublished, 2);
    assert.equal(active.stackServices - before.stackServices, 2);
    run("(handler-case (progv '(*delta*) nil (adjust 3)) (unbound-variable () :unbound))", ':UNBOUND');
    run('(intervening 12)', '24');
    run('(adjust 0)', '13');
  });

  test(name + ' rechecks a selected closure below a full stack and after rebinding', t => {
    const { install, s, run, stats, choices, target } = fixture(t, link);
    target.stack(1024 / 8);
    install(`(defun get-first (x) (car x))
             (defun get-second (x) (cdr x))
             (defparameter *selected* #'get-first)
             (defun via-value (n item)
               (if (zerop n) (funcall *selected* item)
                 (+ n (via-value (1- n) item))))`);
    const site = choices.find(c => c.kind === 'stack' && c.capacity > 1);
    assert(site?.kind === 'stack');
    const n = site.capacity, sum = n*(n+1)/2;
    const before = stats();
    run("(via-value " + n + " '(2 . 7))", String(sum + 2));
    s.evaluate("(setq *selected* #'get-second)");
    s.world.heap.collect();
    const after = run("(via-value " + n + " '(2 . 7))", String(sum + 7));
    assert.equal(after.stackFull - before.stackFull, 2);
    assert.equal(after.stackPeers - before.stackPeers, 2);
    assert.equal(after.stackRedirects - before.stackRedirects, 2);
  });

  test(name + ' checks the live structure reader at a peer boundary before each invocation', t => {
    const { install, s, run, stats } = fixture(t, link);
    install(`(defstruct note value)
             (defun read-note (x) (1+ (note-value x)))`);
    s.evaluate('(defparameter *note* (make-note :value 40))');
    const before = stats();
    const active = run('(read-note *note*)', '41');
    assert.equal(active.stackPeers - before.stackPeers, 1);
    assert.equal(active.stackServices - before.stackServices, 1);
    assert.equal(active.stackPublished - before.stackPublished, 1);
    const w = s.world;
    const read = w.package('CTK').intern('STRUCTURE-REF');
    w.symbol(w.intern('WATCHED')).function.set(w.symbol(read).function.get());
    let trace = '';
    s.output(text => { trace += text; });
    s.evaluate('(trace watched)');
    const guarded = run('(read-note *note*)', '41');
    assert.equal(guarded.stackServices, active.stackServices);
    assert.equal(trace.match(/Enter WATCHED/g)?.length, 1);
    s.evaluate('(untrace watched) (setf (note-value *note*) 99)');
    run('(read-note *note*)', '100');
    run('(handler-case (read-note 42) (type-error (e) (type-error-datum e)))', '42');
    s.world.heap.verify();
  });
}
