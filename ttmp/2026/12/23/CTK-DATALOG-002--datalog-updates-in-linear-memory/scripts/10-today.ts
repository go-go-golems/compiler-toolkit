// What the compiled version of today does with a new edge and with a full relation. No prototype in here.
// From the repository root: node --conditions=ctk-source <this file>
import { datalog } from '@go-go-golems/ctk-datalog';
import { evaluate, lower, withMid } from '@go-go-golems/ctk-datalog/mid';
import { mid } from '@go-go-golems/ctk-mid';
import { graph, median, now, rules } from './workloads.ts';

const small = 'edge(a,b). edge(b,c). edge(c,a). edge(c,d). edge(d,e). edge(e,a). ' + rules['path, linear'];
const g = withMid(datalog.compiler(small), { rows: 16 });
try { console.log(evaluate(g.get('mid')).rows('path').length); } catch (e) { console.log(`25 paths with room for 16: ${(e as Error).name}: ${(e as Error).message}`); }
console.log('functions:', g.get('mid').program.ir.fns.map(f => f.name).join(', '));

const { facts, later } = graph(1000, 2000, 1), w = 'path, linear', whole: number[] = [];
for (let k = 0; k < 7; k++) {
  const t = now(), program = datalog.compiler(facts(w) + `edge(${later[0]}).` + rules[w]).get('program');
  evaluate(lower(program), { plan: mid.standard });
  whole.push(now() - t);
}
console.log(`one more edge in a graph with 1,000 nodes and 2,000 edges, compiled and evaluated again: ${median(whole).toFixed(0)} ms (median of 7)`);
