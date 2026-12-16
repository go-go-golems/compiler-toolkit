// One fresh process per engine. Only timing requests pass a revision and read clocks.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { getHeapStatistics } from 'node:v8';
import { Heap, Session, native } from '@go-go-golems/ctk-common-lisp';
import { nativeWindow } from '@go-go-golems/ctk-run/window';
import { plan } from '../../../15/CTK-CL-018--common-lisp-release-qualification/scripts/90-observe.mjs';

const [engine, mode = 'diagnostic', revision, label, order] = process.argv.slice(2);
assert(['heap','vm','native'].includes(engine));
assert(['diagnostic','timed'].includes(mode));
const timed = mode === 'timed';
const source = createHash('sha256').update(readFileSync(new URL(import.meta.url))).digest('hex');
const emit = fields => console.log(JSON.stringify({
  engine, mode, arch:process.arch, node:process.version, revision, label, order, source, ...fields,
}));

function step(f) {
  if (!timed) return f();
  const start = process.hrtime.bigint();
  const result = f();
  return { ...result, wall_us:Number(process.hrtime.bigint() - start) / 1000 };
}

function memory() {
  if (timed) return;
  globalThis.gc();
  const { heapUsed, arrayBuffers, external } = process.memoryUsage();
  const { total_physical_size: physical } = getHeapStatistics();
  const pages = readFileSync('/proc/self/smaps_rollup','utf8');
  const kB = name => Number(pages.match(new RegExp('^'+name+': +([0-9]+) kB','m'))[1]) * 1024;
  return { heapUsed, arrayBuffers, external, physical, peakKiB:process.resourceUsage().maxRSS,
    rss:kB('Rss'), anonymous:kB('Anonymous'), pss:kB('Pss') };
}

// 256 items per entry from CL-022. Three peaks from the repeated CL-018 diagnostic.
const width = 256;
function pairs() {
  const n = plan.live * width, words = 3 * 2 * n;
  const h = new Heap({ initialWords: words, maxWords: words });
  const nil = 1n;
  let head = nil;
  h.roots(() => [head]);
  emit({ n, phase:'empty', heap:h.describe(), memory:memory() });
  for (let cycle = 0; cycle < 3; cycle++) {
    const snapshot = (phase, event) => emit({ n,cycle,phase,...event,heap:h.describe(),memory:memory() });
    const allocated = step(() => {
      for (let i = 0; i < n; i++) {
        h.cons(nil,nil);
        head = h.cons(h.integer(BigInt(i)),head);
      }
    });
    assert.equal(h.describe().usedWords,words);
    snapshot('allocated', allocated);
    const compacted = step(() => { h.collect(); });
    assert.equal(h.describe().objects,n);
    assert.equal(h.describe().usedWords,3*n);
    snapshot('compacted', compacted);
    const result = step(() => {
      let p = head, sum = 0n;
      for (let i = 0; i < n; i++) {
        sum += h.integerValue(h.get(p,0));
        p = h.get(p,1);
      }
      assert.equal(p,nil);
      return { sum:String(sum) };
    });
    assert.equal(result.sum,String(n*(n-1)/2));
    snapshot('traversed', result);
    head = nil;
    const released = step(() => { h.collect(); });
    assert.equal(h.describe().usedWords,0);
    assert.equal(h.describe().movedWords,(cycle+1)*n*3);
    snapshot('released', released);
  }
}

function list(engine) {
  const s = new Session(), w = s.world, h = w.heap;
  if (engine === 'native') s.use(native(nativeWindow));
  try {
    s.evaluate(`(defun measure-list (n)
      (let ((items nil) (sum 0) (count 0))
        (dotimes (i n) (push i items))
        (dolist (item items) (incf sum item) (incf count))
        (values sum count)))`, 'perf05.lisp');
    const fn = w.intern('MEASURE-LIST'), n = h.integer(BigInt(width));
    const expected = [h.integer(BigInt(width*(width-1)/2)),n];
    assert.deepEqual(s.call(fn,n),expected);
    const before = h.collect(), initial = s.describe().native;
    const event = step(() => {
      for (let i=0; i<plan.files; i++) assert.deepEqual(s.call(fn,n),expected);
    });
    const after = h.collect(), state = s.describe().native;
    const invocations = state.invocations-initial.invocations;
    assert.equal(invocations>0,engine==='native');
    assert.equal(after.usedWords,before.usedWords);
    emit({phase:'list',width,count:plan.files,sum:width*(width-1)/2,...event,
      before, after, invocations, liveBytes:state.liveBytes, memory:memory()});
  } finally { s.close(); }
  const state=s.describe().native;
  assert.equal(state.linked,state.released);
}
if (engine==='heap') pairs();
else list(engine);
