// One version of the module, evaluated 20 times: for `perf stat`, whose counters do not depend on what else the machine does.
//   for v in none today insert before advance; do perf stat -e instructions:u,cycles:u node --conditions=ctk-source <this file> "path, linear" 1000 $v; done
// `none` builds the module and does not run it: subtract its counts.
import { datalog } from '@go-go-golems/ctk-datalog';
import { lower, start } from './prototype.ts';
import { graph, rules, strategies } from './workloads.ts';

const [w, nodes, version] = process.argv.slice(2) as [keyof typeof rules, string, string], n = +nodes;
const program = datalog.compiler(graph(n, 2 * n, 0).facts(w) + rules[w]).set('strategy', strategies['both, input on a tie']).get('program');
const lowered = lower(program, version === 'today' ? { updates: false, link: 'insert', guard: false } : { link: version === 'none' ? 'advance' : version as 'insert' });
// V8 shares the optimized code of modules with the same bytes while one of them lives, so only the first run is a cold one.
const first = start(lowered);
for (let k = 0; k < 20; k++) {
  const { call } = k ? start(lowered) : first;
  if (version === 'none') continue;
  for (const { name, row } of lowered.facts) call('insert ' + name, ...row);
  call(version === 'today' ? 'evaluate' : 'update');
}
if (!first) throw Error();
