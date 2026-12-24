// How many text keys the first evaluations build, in the tree ROOT: see 19-count-keys.hook.mjs.
import { pathToFileURL } from 'node:url';

const load = (path: string) => import(pathToFileURL(`${process.argv[2]}/${path}`).href);
const { datalog } = await load('apps/datalog/src/index.ts');
const { graph, rules } = await load('ttmp/2026/12/23/CTK-DATALOG-002--datalog-updates-in-linear-memory/scripts/workloads.ts');
for (const [name, nodes] of [['path, two recursive goals', 200], ['same generation', 400], ['path, linear', 400]] as const) for (const s of ['indexed', 'delta']) {
  const program = datalog.compiler(graph(nodes, 2 * nodes, 1).facts(name) + rules[name]).set('strategy', datalog.strategies[s]).get('program');
  (globalThis as any).keys = 0;
  const { components } = datalog.open(program).report, sum = (what: string) => components.reduce((n: number, c: any) => n + c[what], 0);
  console.log(name.padEnd(26), s.padEnd(8), ...['attempts', 'novel', 'visited', 'probes'].map(w => `${w} ${sum(w)}`), 'text keys', (globalThis as any).keys);
}
