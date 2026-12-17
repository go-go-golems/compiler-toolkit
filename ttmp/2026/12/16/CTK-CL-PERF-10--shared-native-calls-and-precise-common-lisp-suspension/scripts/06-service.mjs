import assert from 'node:assert/strict';
import { native, onEntry } from '@go-go-golems/ctk-common-lisp';
import { nativeWindow } from '@go-go-golems/ctk-run/window';
import { application, serve } from '../../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/50-ctk.mjs';

const [mode, trial, policy] = process.argv.slice(2);
assert.equal(mode, 'entry');
// PERF-08 r11137. The two leading anonymous functions and the anonymous
// conversion reader are identified by their actual file and source span.
const hot = new Map([
  ['/cl-ppcre/repetition-closures.lisp', [32487, 7582]],
  ['/cl-ppcre/convert.lisp', [3986]],
]);
const select = e => e.id !== 0 && (application(e) || hot.get(e.file)?.includes(e.start));
const backend = native(nativeWindow);
if (policy === 'stack') backend.stack(65536 / BigInt64Array.BYTES_PER_ELEMENT);
const plans = [], reach = new Map();
if (trial === 'check') {
  // Never install a region observer. It intentionally disables stack mode.
  // Preserve the original executable object, including its window identity.
  backend.specialize(site => {
    if (site.kind === 'stack') plans.push(site);
    return true;
  });
  const compile = backend.compile.bind(backend);
  backend.compile = (graph, world, linkage) => {
    const executable = compile(graph, world, linkage);
    const code = graph.get('bytecode');
    const resume = executable.resume.bind(executable);
    executable.resume = (id, frame) => {
      const result = resume(id, frame);
      const chain = result.chain;
      if (chain) {
        const { file, start } = graph.get('core').lambdas[id].body.span;
        const op = chain.frames.length === 1 ? code.functions[id].instructions[result.pc] : undefined;
        const name = !op ? 'nested' : op.op === 'call' && op.direct !== undefined ?
          world.symbol(op.direct).name : op.op;
        const key = [file,start,id,name].join(' ');
        const row = reach.get(key) ?? { visits: 0, calls: 0, services: 0, peers: 0 };
        row.visits++;
        for (const field of ['calls','services','peers']) row[field] += chain[field];
        reach.set(key, row);
      }
      return result;
    };
    return executable;
  };
}
await serve(mode,trial,session => {
  session.use(onEntry(backend).when(select));
  if (trial === 'check') return () => ({ plans:plans.length, words:plans.reduce((n,x)=>n+x.words,0),
    stops:Object.fromEntries(reach) });
});
