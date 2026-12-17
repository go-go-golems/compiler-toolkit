// Instrument only the first entry. The service remains responsible for
// response, image and close checks. No clock reads in the graph-shape probe.
import assert from 'node:assert/strict';
import { native, onEntry } from '@go-go-golems/ctk-common-lisp';
import { nativeWindow } from '@go-go-golems/ctk-run/window';
import { serve } from '../../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/50-ctk.mjs';
import { admit, allow } from './02-policy.mjs';

const [mode, trial, choice, list, phase] = process.argv.slice(2);
const entries = JSON.parse(list);
assert.equal(trial,'check'); // short, verified service blocks, independent of the first-entry timer
assert(['measure','check'].includes(phase));
const measured = phase === 'measure';
const now = measured ? () => process.hrtime.bigint() : () => 0n;
const ns = start => measured ? Number(now()-start) : undefined;
await serve(mode,trial,session => {
  const pools = [];
  if (mode === 'entry') {
    let image;
    const backend = native((program,words) => {
      const started = now();
      const target = nativeWindow(program, words);
      const linkNs = ns(started);
      image = {bytes:target.bytes, linkNs, functions:words.length, peakWords:Math.max(...words)};
      if (!measured) {
        image.midValues = 0;
        for (const fn of program.ir.fns) for (const _ of fn.values()) image.midValues++;
      }
      return target;
    }).specialize(allow(choice));
    session.use(onEntry({
      compile(graph,world,linkage) {
        image = undefined;
        const started = now();
        const executable = backend.compile(graph,world,linkage);
        const compileNs = ns(started);
        assert.equal(image.bytes,executable.bytes);
        const {file,start} = graph.get('core').lambdas[0].body.span;
        pools.push({file,start,compileNs,...image});
        return executable;
      },
    }).when(admit(entries)));
  }
  const start = session.start;
  let first;
  session.start = function(...args) {
    // The initial cached REPORT is the first call made by serve().
    session.start = start;
    const begin = now();
    const reply = start.apply(this,args);
    first = {firstNs:ns(begin),pools:pools.slice()};
    return reply;
  };
  return () => {
    assert(first);
    assert.equal(pools.length,first.pools.length);
    return first;
  };
});
