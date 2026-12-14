// Run from the repository root with node --conditions=ctk-source. No timing.
import { readFileSync } from 'node:fs';
import { compile, execute } from '@go-go-golems/ctk-halide';

const {images} = JSON.parse(readFileSync('apps/halide/test/pipelines.json', 'utf8'));
const f = images.find(x => x.name === 'directional');
const graph = compile({width:f.width,height:f.height}, {kind:'rolling'}, f.pipeline);
const input = Uint8Array.from(f.input);
const runs = [];
const code = () => graph.get('mid').ir.fns.find(fn => fn.name==='filter').values().length;
for (const schedule of [{kind:'inline'}, {kind:'root'}, {kind:'strip',rows:2},
                        {kind:'rolling'}, {kind:'rolling',inline:['B','D']}]) {
  graph.set('schedule', schedule);
  const plan = graph.get('plan');
  const { output, evaluations, scratchBytes } = execute(plan, input);
  runs.push({schedule, work:Object.fromEntries(evaluations), scratchBytes, filterValues:code(),
             sum:output.reduce((a,b) => a+b,0)});
}
const domainRuns = graph.runs('domain');
graph.set('shape', {width:f.width, height:f.height*2});
console.log(JSON.stringify({name:f.name,width:f.width,height:f.height,runs,domainRuns,
  twiceHeightFilterValues:code()},null,2));
