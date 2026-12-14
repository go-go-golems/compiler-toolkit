// Choose a stress depth from the stack limit of this Node process. The
// compiler uses explicit continuations and needs no new JavaScript frames.
import { compile, call, run } from '@go-go-golems/ctk-minikanren';
let depth = 0;
function nested() { ++depth; nested(); }
try { nested(); } catch (e) { if (!(e instanceof RangeError)) throw e; }
const body = call('spin');
const relations = new Map([['spin', {params: [], body}]]);
const graph = compile({names: [], relations, body});
for (const stage of ['checked', 'specialized']) {
  const result = run(graph.get(stage), {maxSteps: depth + 1});
  console.log(JSON.stringify({node:process.version, depth, stage, stopped:result.stopped, work:result.work}));
}
