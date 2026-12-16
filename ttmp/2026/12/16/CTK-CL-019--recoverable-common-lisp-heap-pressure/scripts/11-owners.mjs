import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import { Heap, Session, World } from '@go-go-golems/ctk-common-lisp';

class CountingHeap extends Heap {
  active = 0;
  adds = 0;
  peak = 0;
  roots(source) {
    const detach = super.roots(source);
    this.adds++;
    this.peak = Math.max(this.peak, ++this.active);
    let live = true;
    return () => {
      detach();
      if (live) this.active--;
      live = false;
    };
  }
}

function measure(kind) {
  const bounded = kind === 'bounded';
  const heap = new CountingHeap({ initialWords: 16384, maxWords: bounded ? 32768 : Number.MAX_SAFE_INTEGER });
  const w = new World(heap), s = new Session(w);
  const before = heap.collect().usedWords;
  const extra = kind === 'inert' ? w.retain(w.nil) : undefined;
  const nil = w.nil, one = heap.integer(1n);
  const idle = heap.active, live = heap.collect().usedWords, recovery = s.describe().recoveryWords;
  assert.equal(live, before);
  const observe = run => {
    const start = heap.adds;
    heap.peak = idle;
    run();
    assert.equal(heap.active, idle);
    return { added: heap.adds - start, extraPeak: heap.peak - idle };
  };
  let normal, failed;
  try {
    normal = observe(() => {
      const [pair] = s.call(w.cl('CONS'), one, nil);
      assert.equal(heap.get(pair, 0), one);
      assert.equal(heap.get(pair, 1), nil);
    });
    failed = observe(() => {
      assert.throws(() => s.call(w.cl('CAR'), one));
    });
    heap.collect();
    heap.verify();
    assert.equal(heap.active, idle);
  } finally {
    extra?.release();
    s.close();
  }
  heap.collect();
  heap.verify();
  return { kind, idle, live, recovery, normal, failed, closed: heap.active };
}

const [control, inert, bounded] = ['control', 'inert', 'bounded'].map(measure);
console.log(JSON.stringify({ arch: process.arch, checks: tk.checks(), control, inert, bounded }));
assert.equal(inert.idle, control.idle + 1);
assert.equal(inert.recovery, 0);
assert.ok(bounded.recovery > 0);
for (const trial of [inert, bounded]) {
  assert.equal(trial.closed, control.closed);
  assert.deepEqual(trial.normal, control.normal);
  assert.deepEqual(trial.failed, control.failed);
}
