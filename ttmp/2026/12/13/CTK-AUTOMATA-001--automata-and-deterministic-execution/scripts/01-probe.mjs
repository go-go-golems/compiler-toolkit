// Each row holds transitions on a and b. State 3 is unreachable.
import {tk} from '@go-go-golems/compiler-toolkit';
const rows = [[1,0],[1,2],[1,0],[3,3]];
for (const [name, delta] of [['suffix-ab',rows],['swapped',rows.map(([a,b])=>[b,a])]]) {
  const graph = tk.view.graph({nodes:[0,1,2,3], entry:0, succ:q=>[...new Set(delta[q])].sort()});
  const run = word => [...word].reduce((q,c)=>delta[q][c==='a'?0:1],0)===2;
  console.log(name,tk.std.depthFirst(graph).rpo, {ab:run('ab'),ba:run('ba')});
}
