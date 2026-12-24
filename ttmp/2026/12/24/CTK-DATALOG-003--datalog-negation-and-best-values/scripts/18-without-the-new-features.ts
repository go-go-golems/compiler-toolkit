// One kind of work with a program that has no `not`, no `min` and no `max`, REPEAT times. For the script 18-….py, which
// counts the instructions of it in two trees: node --conditions=ctk-source <this file> ROOT CASE REPEAT
import { pathToFileURL } from 'node:url';

const [root, what, repeat] = process.argv.slice(2), load = (path: string) => import(pathToFileURL(`${root}/${path}`).href);
const { datalog } = await load('apps/datalog/src/index.ts'), { open, withMid } = await load('apps/datalog/src/mid.ts');
const { graph, rules } = await load('ttmp/2026/12/23/CTK-DATALOG-002--datalog-updates-in-linear-memory/scripts/workloads.ts');

const [kind, name, option] = what.split(':');
let run: () => void;
if (kind === 'first') {
  const nodes = name === 'path, two recursive goals' ? 200 : 400;
  const program = datalog.compiler(graph(nodes, 2 * nodes, 1).facts(name) + rules[name]).set('strategy', datalog.strategies[option]).get('program');
  run = () => { datalog.open(program); };
} else if (kind === 'batches') {
  // 20 edges put in, one per batch, and taken out again, which computes the paths anew each time
  const { facts, later } = graph(100, 200, 20), db = datalog.open(datalog.compiler(facts(name) + rules[name]).get('program'));
  run = () => {
    if (option !== 'removals') for (const e of later) db.apply((b: any) => b.insert('edge', ...e));
    if (option === 'removals') for (const e of later) { db.apply((b: any) => b.insert('edge', ...e)); db.apply((b: any) => b.remove('edge', ...e)); }
    else db.apply((b: any) => { for (const e of later) b.remove('edge', ...e); });
  };
} else if (kind === 'linear') {
  const { facts, later } = graph(1000, 2000, 30), lowered = withMid(datalog.compiler(facts(name) + rules[name])).get('mid');
  run = () => { const db = open(lowered); if (option === 'insertions') for (const e of later) db.apply((b: any) => b.insert('edge', ...e)); };
} else {
  const text = graph(5, 5, 1).facts(name) + rules[name];
  run = () => { option === 'mid' ? withMid(datalog.compiler(text)).get('mid') : datalog.compiler(text).get('program'); };
}
for (let k = 0; k < Number(repeat); k++) run();
