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
