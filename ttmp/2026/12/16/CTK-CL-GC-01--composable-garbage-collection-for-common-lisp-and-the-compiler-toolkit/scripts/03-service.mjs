// Same VM and REPORT as PERF-07, no timer and no extra collection in service.
import assert from 'node:assert/strict';
import { readFileSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { World, printer, restore } from '@go-go-golems/ctk-common-lisp';
import { nodeFiles } from '@go-go-golems/ctk-common-lisp/node-files';
import { systems } from '@go-go-golems/ctk-common-lisp/systems';
import { census } from './01-study.mjs';
import { ObservedHeap } from './02-observe.mjs';

const [before, after] = process.argv.slice(2);
const plan = census();
const observe = plan.build();
const files = nodeFiles(process.cwd()), changes = [];
let app;
const heap = new ObservedHeap();
const s = restore(readFileSync('app.core'), session => {
  app = systems(session.readEval(),files).sources('/cl-alexandria','/cl-ppcre','/event-report')
    .artifacts('/cache/', 'ctk-cl-017')
    .observe(e => {
      if (e.operation === 'compile-op' && e.outcome === 'done') changes.push(e.input);
    });
  app.resume();
},undefined,new World(heap));
assert.equal(s.world.heap,heap);
const display = printer(s.world);
const report = () => display.print(s.start()[0]);
try {
  assert.equal(report(),before);
  const start = heap.describe();
  let phase = 'report', index = 0, cycles = 0;
  heap.observe((data,trace) => {
    const coverage = observe(trace);
    assert.deepEqual(coverage.observed,{missing:0, missingWords:0, extra:0});
    ++cycles;
    console.log('CYCLE ' + JSON.stringify({phase,index,...data,coverage}));
  });
  // Match the 1,000 service replies per worker in PERF-07, which retains
  // ten observations beyond its nearest-rank p99. This probe has no clock.
  for (; index<1000; ++index) assert.equal(report(),before);
  const service = heap.describe();
  assert.equal(cycles,service.collections-start.collections);
  phase = 'flush';
  const flushed = heap.collect();
  heap.verify();
  changes.length = 0;
  phase = 'edit';
  const file = 'event-report/rules.lisp', stat = statSync(file);
  const source = readFileSync(file,'utf8');
  const changed = source.replace('milliseconds 400','milliseconds 200');
  assert.notEqual(changed,source);
  writeFileSync(file,changed);
  utimesSync(file,stat.atime,stat.mtime);
  app.load('event-report');
  assert.equal(report(),after);
  const compiled = changes.splice(0);
  phase = 'warm';
  app.load('event-report');
  assert.deepEqual(changes,[]);
  assert.equal(report(),after);
  phase = 'final';
  const final = heap.collect();
  heap.verify();
  assert.equal(cycles,final.collections-start.collections);
  heap.observe(undefined);
  assert.equal(report(),after);
  assert.equal(s.describe().native.linked,0);
  console.log('RESULT ' + JSON.stringify({version:process.version,plan:plan.describe(),cycles,
    verified:index,before,after,start,service,flushed,compiled,final}));
} finally {
  s.close();
  files.close();
}
