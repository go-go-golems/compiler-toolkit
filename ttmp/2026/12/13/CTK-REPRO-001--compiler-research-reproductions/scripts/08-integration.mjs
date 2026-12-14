// From the repository root, use node --conditions=ctk-source.
import { compile, compileNanopass } from '@go-go-golems/ctk-scheme';
import { compile as filter } from '@go-go-golems/ctk-halide';
import { experiment, describe } from '@go-go-golems/ctk-egraph';
import { planCalls } from '../../../../../../apps/scheme/src/calls.ts';

const source = '(let loop ((x 42)) (if (= x 0) x (loop (- x 1))))';
function calls(build) {
  const app = build(source);
  const plan = planCalls(app.core);
  return { targets:plan.targets.size, omitted:plan.omitted.size,
    midValues:app.program.ir.fns.reduce((n, f) => n+f.values().length,0) };
}

// Observe which stages actually recompute when one declared dependency changes.
function edits(g, observe, changes) {
  const results = [{initial:observe(g)}];
  for (const [key,value] of changes) {
    const before = new Map(g.names.map(k => [k,g.runs(k)]));
    const result = observe(g.set(key,value));
    results.push({key, result, recomputed:g.names.filter(k => g.runs(k)>before.get(k))});
  }
  return results;
}
const image = edits(filter({width:3,height:3}), g => {
  const p = g.get('plan');
  return {input:p.bounds.input, rows:p.liveRows, storage:p.algorithm.output.name};
}, [['schedule',{kind:'rolling'}],['kernel',{horizontal:[-1,1],vertical:[1]}]]);

const algebra = edits(experiment('(add (twice x) 0)'), g => describe(g.get('result').output).text,
  [['weight',n=>n.op==='shift' ? 2 : 1],['weight',n=>n.op==='twice' ? 2 : 1],['budget',{maxMatches:0}]]);
console.log(JSON.stringify({direct:calls(compile), checked:calls(compileNanopass), image, algebra},null,2));
