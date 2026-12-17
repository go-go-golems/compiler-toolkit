// Check the contract at the boundary between the independently tested features.
// No clocks. Each invocation belongs to a new process, including the producer.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Heap, World, Session, native, onInstall, printer, restore } from '@go-go-golems/ctk-common-lisp';
import { NativeHeap } from '@go-go-golems/ctk-common-lisp/node-heap';
import { nodeFiles } from '@go-go-golems/ctk-common-lisp/node-files';
import { systems } from '@go-go-golems/ctk-common-lisp/systems';
import { windowStore } from '@go-go-golems/ctk-run/window';

const [root, step] = process.argv.slice(2);
const files = nodeFiles(join(root, 'system'));
const image = join(root, 'program.core');
const system = session => systems(session.readEval(), files).sources('/sample').artifacts('/cache/', 'perf07');
const application = '/calls.lisp';
const sample = /^\/sample\/(helper|consumer|independent)\.lisp$/;
const probes = [
  'ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/scripts/03-workload.lisp',
  'ttmp/2026/12/16/CTK-CL-PERF-04--native-lisp-activation-records-and-runtime-services/scripts/07-calls.lisp',
];

function produce() {
  const s = new Session();
  try {
    const app = system(s);
    app.boot();
    app.load('sample');
    const text = probes.map(path => readFileSync(path, 'utf8')).join('\n') + `
      (defvar *cleaned* 0)
      (defun pause-here (n x)
        (let ((v (+ n 10)))
          (if (zerop n)
              (if (eq x :again) (+ 40 2) (error "paused ~D" v))
              (+ v (pause-here (1- n) x)))))`;
    s.load(s.compile(text, application));
    const display = printer(s.world);
    const result = s.evaluate('(values (sample:answer) (numeric-batch 3) (packet-batch 16) (tree-batch 12))');
    assert.deepEqual(result.map(x => display.print(x)), ['42', '19', '152', '144']);
    writeFileSync(image, s.image().entry('SAMPLE', 'ANSWER').save());
  } finally { s.close(); }
}

function consume() {
  const useScanner = step === 'scanner' || step === 'upgrade';
  const heap = useScanner ? new NativeHeap() : new Heap();
  const world = new World(heap);
  const build = step === 'upgrade' ? 'perf07-next' : 'perf07-base';
  // Two builds and two groups. Allow up to an individual PERF-03
  // library plus its digest per selected definition in each build.
  const count = 8 + 7 + 1 + 3; // CL-022, PERF-04, PAUSE-HERE and ASDF
  const store = windowStore(join(root, 'products'), build, 2 * count * (69616 + 32));
  const selected = [], sites = [];
  const compiler = native(store.link).stack(65536 / BigInt64Array.BYTES_PER_ELEMENT)
    .specialize(site => { sites.push(site.kind); return true; });
  const plan = onInstall(compiler)
    .when(unit => sample.test(unit.file) || unit.file === application)
    .groupBy(unit => { selected.push(unit.file); return unit.file === application ? 'calls' : 'sample'; });
  let app;
  const s = restore(readFileSync(image), receiver => {
    app = system(receiver);
    app.resume();
    receiver.use(plan);
  }, undefined, world);
  const stats = () => s.describe().native;
  const display = printer(world);
  const values = words => words.map(x => display.print(x));
  const evaluate = (source, ...expected) => assert.deepEqual(values(s.evaluate(source)), expected, source);
  try {
    const info = store.describe();
    const reused = step === 'warm' || step === 'scanner';
    assert.equal(s.world.heap, heap);
    assert.equal(stats().linked, 2);
    assert(selected.filter(f => f === application).length > 1);
    assert(sites.includes('stack'));
    assert.equal(info.hits, reused ? 2 : 0);
    assert.equal(info.published, reused ? 0 : 2);
    assert.equal(info.invalid + info.skipped, 0);
    assert.deepEqual(values(s.start()), ['42']);
    assert.deepEqual(app.actions().describe(), []);
    // Keep new host evaluation on the VM, including all redefinitions.
    s.use();
    evaluate('(in-package :cl-user) (values sample::*loaded* (sample::independent))', '1', '7');
    const before = stats();
    evaluate('(numeric-batch 3)', '19');
    assert.equal(stats().invocations - before.invocations, 1);
    const tree = stats();
    evaluate('(tree-batch 12)', '144');
    assert.equal(stats().stackCalls - tree.stackCalls, 464);
    assert.equal(stats().invocations - tree.invocations, 1);
    const packet = stats();
    evaluate('(packet-batch 16)', '152');
    assert.equal(stats().stackCalls - packet.stackCalls, 17);
    const alloc = stats();
    evaluate('(allocate-batch 16)', '136');
    assert.equal(stats().stackPublished - alloc.stackPublished, 17);

    const stopStats = stats(), collections = heap.describe().collections;
    let visits = 0;
    s.debug(stop => {
      visits++;
      assert.equal(stop.report(), 'paused 10');
      const frames = stop.frames().describe().filter(f => f.name === 'PAUSE-HERE');
      assert.equal(frames.length, 5);
      for (const [i, frame] of frames.entries()) {
        assert(frame.args.some(a => a.name === 'X' && a.value === '(:LIVE)'));
        assert(frame.locals.some(a => a.name === 'V' && a.value === String(10 + i)));
      }
      const [saved] = stop.evaluate('(list (pause-here 0 :again))');
      heap.collect();
      heap.verify();
      stop.restarts().get('0').invoke(saved);
    });
    evaluate(`(restart-case
       (unwind-protect (pause-here 4 (list :live)) (incf *cleaned*))
       (supply (x) (values x *cleaned*)))`, '(42)', '1');
    s.debug();
    assert.equal(visits, 1);
    assert.equal(stats().stackCalls - stopStats.stackCalls, 4);
    assert.equal(stats().stackPublished - stopStats.stackPublished, 6);
    assert(heap.describe().collections > collections);
    const old = world.symbol(world.intern('AFFINE-NORM')).function.get();
    const drop = heap.roots(() => [old]);
    try {
      s.evaluate('(defun affine-norm (x y) 7)', 'edit.lisp');
      heap.collect();
      evaluate('(numeric-batch 3)', '21');
      assert.deepEqual(values(s.call(old, heap.integer(1n), heap.integer(2n))), ['5']);
      assert.deepEqual(values(s.start()), ['42']);
    } finally { drop(); }
    heap.collect();
    heap.verify();
    const { stackCalls, stackPublished, linked, liveBytes } = stats();
    console.log('COMBINED', JSON.stringify({ arch: process.arch, step, groups: linked,
      units: selected.length, hits: info.hits, published: info.published, liveBytes,
      stackCalls, stackPublished, visits, collections: heap.describe().collections - collections }));
  } finally {
    s.close();
    const { linked, released, liveBytes } = stats();
    assert.equal(released, linked);
    assert.equal(liveBytes, 0);
  }
}
try {
  if (step === 'produce') produce();
  else consume();
} finally { files.close(); }
