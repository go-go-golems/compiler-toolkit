// Run with node --conditions=ctk-source. Inspect installed APIs only.
import {tk} from '@go-go-golems/compiler-toolkit';
import {compiler} from '../../../../../../apps/typed/src/compiler.ts';
import {readProject} from '../../../../../../apps/typed/src/read-project.ts';
import {compile} from '../../../../../../apps/halide/src/index.ts';
import {Revisions} from '../../../../../../packages/workbench/src/revisions.ts';

const inventory = g => g.names.map(name => ({name, summary:g.stageNamed(name).help().summary, runs:g.runs(name)}));
function observe(g, endpoint) {
  const cold = inventory(g);
  g.get(endpoint);
  return {graph:g.name,endpoint,cold,after:inventory(g)};
}
function edges(deps) {
  const g = tk.graph('toy').node('a',()=>1).node('b',()=>1)
    .node('out',deps,x=>x);
  const seen = inventory(g);
  g.set('a',2);
  return {deps,seen,afterEdit:g.get('out')};
}
const revisions = new Revisions();
const started = revisions.start();
revisions.edit();
revisions.done(started);
const late = {started,now:revisions.now,built:revisions.built,stale:revisions.stale};
console.log(JSON.stringify({
  real:[observe(compiler(readProject('apps/typed/corpus/constants'),'O1'),'optimized'),
        observe(compile({width:3,height:3}),'plan')],
  indistinguishable:[edges(['a']),edges(['b'])],late
},null,2));
