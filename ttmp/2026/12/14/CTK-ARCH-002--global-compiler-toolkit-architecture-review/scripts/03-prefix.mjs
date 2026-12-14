// Compare two supported checkpoint policies on the same edit (apps/typed/test/replay.test.ts).
import {readProject} from '../../../../../../apps/typed/src/read-project.ts';
import {compiler} from '../../../../../../apps/typed/src/compiler.ts';

const observations = [];
for (const keep of [0,'all']) {
  const load = name => readProject('apps/typed/corpus/'+name);
  const g = compiler(load('constants'), 'O1', {keep});
  function observe(edit) {
    const {executed, reused, steps} = g.get('optimized');
    observations.push({keep,edit,executed,reused,slots:steps.map(s=>s.slot),
      r0:g.runs('r0'), owner:g.runs('optimizer'), optimized:g.runs('optimized')});
  }
  observe('initial');
  g.set('pipeline', {name:'O1', disabled:['4:fold']});
  observe('disable');
  g.set('pipeline', 'O1');
  observe('restore');
  g.set('project', load('strength'));
  observe('replace');
}
console.log(JSON.stringify(observations,null,2));
