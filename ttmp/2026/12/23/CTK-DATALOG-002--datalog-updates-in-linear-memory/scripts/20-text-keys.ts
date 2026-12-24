// Why the first evaluation with two recursive goals was slow: two orders of the goals times two ways to look a row up in a
// delta. `028c6fb` built a text key for each candidate row of an `old` view, the code after it finds the row by identity.
// From the repository root: git archive 028c6fb apps/datalog | tar x -C KEYS; ln -s $PWD/node_modules KEYS/node_modules
//   node --conditions=ctk-source <this file> KEYS [runs]
import { Session } from 'node:inspector/promises';
import { resolve } from 'node:path';
import * as identity from '../../../../../../apps/datalog/src/index.ts';
import { graph, median, now, rules } from './workloads.ts';

const src = resolve(process.argv[2], 'apps/datalog/src'), runs = Number(process.argv[3] ?? 7);
const keys = await import(src + '/index.ts') as typeof identity, { Relation } = await import(src + '/relation.ts') as any;
const sum = (db: any, field: string) => db.report.components.reduce((n: number, c: any) => n + c[field], 0);
for (const [name, nodes] of [['path, two recursive goals', 200], ['same generation', 400]] as const) {
  const text = graph(nodes, 2 * nodes, 1).facts(name) + rules[name];
  const cases = (['indexed', 'delta'] as const).flatMap(s => ([['text key', keys], ['identity', identity]] as const).map(([check, { datalog }]) =>
    ({ s, check, datalog, program: datalog.compiler(text).set('strategy', datalog.strategies[s]).get('program'), ms: [] as number[] })));
  console.log(`${name}, ${nodes} nodes, ${2 * nodes} edges`);
  const has = Relation.prototype.has;
  for (const { s, check, datalog, program } of cases) if (check === 'text key') {
    let calls = 0; Relation.prototype.has = function (row: unknown) { calls++; return has.call(this, row); };
    const db = datalog.open(program); Relation.prototype.has = has;
    // `join` asks `has` once for each match, and once for each candidate of an old view
    console.log(`  ${s.padEnd(8)} ${sum(db, 'visited')} visited, ${sum(db, 'attempts')} matches, ${calls - sum(db, 'attempts')} candidates looked up in a delta`);
  }
  for (let k = 0; k < runs; k++) for (const c of k % 2 ? cases : [...cases].reverse()) { const t = now(); c.datalog.open(c.program); c.ms.push(now() - t); }
  for (const { s, check, ms } of cases) console.log(`  ${s.padEnd(8)} ${check}  median ${median(ms).toFixed(0)} ms, from ${Math.min(...ms).toFixed(0)} to ${Math.max(...ms).toFixed(0)}`);
  for (const { s, check, datalog, program } of cases) {
    const session = new Session(); session.connect();
    await session.post('Profiler.enable'); await session.post('Profiler.start');
    datalog.open(program);
    const { profile } = await session.post('Profiler.stop'); session.disconnect();
    const names = new Map(profile.nodes.map(n => [n.id, n.callFrame.functionName || '(anonymous)'])), by: Record<string, number> = {};
    for (const id of profile.samples!) by[names.get(id)!] = (by[names.get(id)!] ?? 0) + 1;
    console.log(`  profile  ${s.padEnd(8)} ${check}: ${Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([f, n]) => `${f} ${(100 * n / profile.samples!.length).toFixed(0)}%`).join(', ')}`);
  }
}
