import { hm } from './index.ts';

const graph = hm.compiler('let id = fun x -> x in let f = fun y -> id (id y) in (f 21, (f true, f 22))');
console.log(hm.display(graph.get('schemes').result));
const instances = graph.get('instances');
console.log(instances.work);
for (const f of instances.functions) console.log(f.name, hm.display(f.type));
console.log(hm.run(graph.get('closures')));
