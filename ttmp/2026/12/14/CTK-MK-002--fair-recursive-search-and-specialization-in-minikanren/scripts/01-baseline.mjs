import { tk } from '@go-go-golems/compiler-toolkit';
import { compile, call, eq, either, fresh, v, run } from '@go-go-golems/ctk-minikanren';
const q=v('q'), x=v('x'), y=v('y'), z=v('z');
const rows=[['A','B'],['A','C'],['B','D'],['C','D'],['D','A']];
const edge={ params:['x','y'], rows };
const walk={ params:['x','y'], body:either(call('edge',x,y),
    fresh(['z'],call('edge',x,z),call('walk',z,y))) };
const graph=tk.view.graph({nodes:['query','walk','edge'], entry:'query',
  succ:n=>n==='query'?['walk']:n==='walk'?['edge','walk']:[]});
console.log('components',tk.std.scc(graph));
const relations=new Map([['edge',edge], ['walk',walk]]);
const finite=compile({names:['q'], relations, body:fresh(['z'],call('edge','A',z),call('edge',z,q))});
for(const name of ['checked','specialized']){
  const p=finite.get(name), {answers,work}=run(p);
  console.log(name, JSON.stringify({instructions:p.nodes.length, answers, rows:work.rows, probes:work.probes}));
}
try {
  const p=compile({names:['q'], relations, body:call('walk','A',q)}).get('specialized');
  console.log('walk',run(p,{limit:rows.length}).answers);
} catch(e) {
  if(e.message!=='recursive relation: walk') throw e;
  console.log(e.message);
}
