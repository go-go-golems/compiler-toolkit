// Same line protocol as 50-ctk, VM only. Snapshot the forced liveness
// checks after both measured blocks, so they cannot change request work.
import assert from 'node:assert/strict';
import { createInterface } from 'node:readline';
import { readFileSync } from 'node:fs';
import { Heap, World, printer, restore } from '@go-go-golems/ctk-common-lisp';
import { NativeHeap, scanner } from '@go-go-golems/ctk-common-lisp/node-heap';
import { nodeFiles } from '@go-go-golems/ctk-common-lisp/node-files';
import { systems } from '@go-go-golems/ctk-common-lisp/systems';

// Optional study preparation runs once, after both primer replies. Charge
// all its work before serving either measured block.
export async function serve(variant, trial, prepare) {
  const prime = variant.startsWith('prime');
  const intervention = !!prepare || prime || variant.startsWith('auto');

  const timed = trial === 'measure', native = variant.startsWith('c');
  const initialWords = variant.endsWith('-large') ? 2 * 262144 : 0;
  const startWorker = timed && intervention ? process.hrtime.bigint() : undefined;
  const phase = {};
  function setup(name, action) {
    const start = timed ? process.hrtime.bigint() : undefined;
    const value = action();
    if (timed) phase[name] = Number(process.hrtime.bigint() - start);
    return value;
  }
  if (native) setup('scanner_ns', scanner);
  const H = native ? NativeHeap : Heap;
  const h = setup('heap_ns', () => new H({initialWords}));
  const compact = h.compact.bind(h), scan = h.scan;
  let calls = 0, scans = 0, active = false, index = 0, intervals = [];
  if (scan) h.scan = graph => {
    if (active) ++scans;
    return scan(graph);
  };
  h.compact = args => {
    active = true;
    const before = h.describe();
    const start = timed ? process.hrtime.bigint() : undefined;
    const result = compact(args);
    const duration_ns = timed ? Number(process.hrtime.bigint() - start) : undefined;
    active = false;
    ++calls;
    intervals.push({index, duration_ns, before, after:h.describe()});
    return result;
  };
  const files = nodeFiles(process.cwd());
  const s = setup('restore_ns', () => restore(readFileSync('app.core'), receiver => {
    systems(receiver.readEval(), files).sources('/cl-alexandria','/cl-ppcre','/event-report')
      .artifacts('/cache/', 'ctk-cl-017').resume();
  }, undefined, new World(h)));
  assert.equal(s.world.heap, h);
  const output = text => process.stdout.write(text+'\n');
  const display = printer(s.world);
  const report = () => display.print(s.start()[0]);
  const boundary = () => {
    const {native, heap, programs, instructions, calls, maximumDepth, cells} = s.describe();
    const cpu = timed ? process.cpuUsage() : undefined;
    return {native, heap, programs, instructions, calls, maximumDepth, cells, cpu, memory:process.memoryUsage(),
      peakKiB:process.resourceUsage().maxRSS, scans, intervals};
  };
  try {
    const cached = setup('first_ns', report);
    output('READY ' + JSON.stringify({version:process.version, variant, initialWords, phase,
      installed:s.describe().native.linked, setup:boundary()}));
    intervals = [];
    let prior = h.describe().collections, marks = [], prepared = false;
    for await (const op of createInterface({input:process.stdin})) {
      if (op === 'END') break;
      if (op === 'STATS') {
        // First STATS follows both checked primer responses for every order.
        let preparation;
        if (intervention && !prepared) {
          const before = h.describe();
          const begin = timed ? process.hrtime.bigint() : undefined;
          if (prime) h.collect();
          const evidence = prepare?.(s);
          const end = timed ? process.hrtime.bigint() : undefined;
          preparation = {before, evidence, elapsed_ns:timed ? Number(end-startWorker) : undefined,
            charge_ns:timed ? Number(end-begin) : undefined};
          prepared = true;
        }
        const stats = boundary();
        output('STATS ' + JSON.stringify({...stats, marks, preparation}));
        prior = stats.heap.collections;
        index = 0;
        marks = [];
        intervals = [];
        continue;
      }
      assert(op === 'REPORT' || op === 'PING');
      const answer = op === 'PING' ? cached : report();
      const current = h.describe().collections;
      if (current !== prior) marks.push(index);
      prior = current;
      ++index;
      output(answer);
    }

    // Check retained application behavior as well as the arena structure.
    const live = h.collect();
    h.verify();
    const forced = intervals[0];
    const result = report();
    // Same capture offsets as PERF-01's independent Python oracle.
    const offsets = display.print(s.evaluate(`(with-open-file (input "/event-report/events.txt")
      (loop for line = (read-line input nil)
            while line
            collect (multiple-value-bind (first end starts ends)
                        (cl-ppcre:scan event-report::*scanner* line)
                      (when first (list first end (coerce starts 'list) (coerce ends 'list))))))`)[0]);
    const state = display.print(s.evaluate(`(list (package-name *package*) *random-state*)`)[0]);
    h.verify();
    assert.equal(calls, h.describe().collections);
    assert.equal(scans, native ? calls : 0);
    s.close();
    const { linked, released, liveBytes } = s.describe().native;
    output('END ' + JSON.stringify({linked, released, liveBytes, calls, scans, live, forced, result, offsets, state}));
  } finally {
    s.close();
    files.close();
  }
}
