import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { nativeWindow } from '@go-go-golems/ctk-run/window';
import { native, Session, World, Heap, printer } from '@go-go-golems/ctk-common-lisp';

const source = readFileSync(new URL('./46-visitor.lisp', import.meta.url), 'utf8');
// On the second row, 3 + (4 + 10). After layout and method replacement,
// 3 + 5*4. The callback then increases the leaf from 4 to 24.
const expected = ['((7 :VISITED) 2 2)', '((17 :VISITED) 2 2)', '(((:SAVED 4) :STOP) 2 2)',
  '((23 :VISITED) 2 2)', '((123 :VISITED) 3 3)', '(NIL 2 2)', '((123 :VISITED) 2 2)'];
if (process.argv.includes('--sbcl')) {
  const printed = execFileSync('sbcl', ['--noinform', '--no-userinit', '--no-sysinit', '--disable-debugger', '--script'],
    { input: source, encoding: 'utf8' }).trimEnd().split('\n');
  assert.deepEqual(printed, expected);
  console.log('sbcl', JSON.stringify(printed));
} else {
  const build = new Session();
  const artifact = build.compile(source, 'visitor-r5.lisp');
  const old = build.compile('(defun version-r5 (n) (- n 1))', 'old-r5.lisp');
  const fresh = build.compile('(defun version-r5 (n) (+ n 1))', 'new-r5.lisp');
  build.close();
  for (const policy of ['vm', 'general', 'specialized']) {
    const heap = new Heap({ verify: true, stress: true });
    const out = [];
    const session = new Session(new World(heap)).output(x => out.push(x));
    const stats = { policy, peak: 0, links: 0, closes: 0, observers: 0, calls: 0 };
    const target = policy === 'vm' ? undefined : native((program, words) => {
      const linked = nativeWindow(program, words);
      stats.links++;
      stats.peak = Math.max(stats.peak, stats.links - stats.closes);
      return {
        bytes: linked.bytes,
        invoke(id, data) { stats.calls++; linked.invoke(id, data); },
        close() { stats.closes++; linked.close(); },
      };
    }).specialize(() => policy === 'specialized').observe(() => { stats.observers++; heap.collect(); });
    try {
      session.world.intern('DIFFERENT-RELOCATION');
      session.use(target).load(artifact);
      assert.deepEqual(out.join('').trimEnd().split('\n'), expected, policy);
      session.use(target).load(old);
      session.use().evaluate("(defparameter *old-r5* #'version-r5)");
      const live = [];
      // First replacement retains two pools. Switch back and forth to require
      // both superseded definitions to be reclaimed while keeping the original.
      for (const file of [fresh, old, fresh, old, fresh]) {
        session.use(target).load(file);
        heap.collect();
        const words = session.use().evaluate('(values (version-r5 20) (funcall *old-r5* 20))');
        const text = printer(session.world);
        assert.deepEqual(words.map(x => text.print(x)), [file === fresh ? '21' : '19', '19']);
        const { linked, released } = session.describe().native;
        live.push(linked-released);
      }
      assert.equal(new Set(live).size, 1);
      session.evaluate('(setq *old-r5* nil)');
      heap.collect();
      const { native: report, maximumDepth, heap: h } = session.describe();
      assert.equal(report.regions, stats.observers);
      assert.equal(report.invocations, stats.calls);
      if (target) {
        assert(stats.calls && report.requests.throw && report.requests.resume);
        assert.equal(report.linked-report.released, live[0]-1);
      }
      heap.verify();
      Object.assign(stats, { answers: expected, live, afterDrop: report.linked-report.released,
        maximumDepth, collections: h.collections, fast: report.fast, misses: report.misses });
    } finally { session.close(); }
    assert.equal(stats.links, stats.closes);
    assert.equal(session.describe().native.liveBytes, 0);
    console.log(JSON.stringify(stats));
  }
}
