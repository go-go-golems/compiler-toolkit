import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { mid } from '@go-go-golems/ctk-mid';
import { nativeWindow } from '@go-go-golems/ctk-run/window';
import { native, printer, Session, type NativeLink, type Specialization } from '../src/index.ts';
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
}
