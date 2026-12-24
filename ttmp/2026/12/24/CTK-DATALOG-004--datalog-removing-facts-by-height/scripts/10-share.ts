// Which share of a full computation may a repair cost before it gives up? The time of many batches one after another, for
// several shares: in each batch, one or more random edges go, and as many new ones come.
// From the repository root: node --expose-gc --conditions=ctk-source <this file> [batches]
import { datalog } from './prototype/index.ts';
import { RULES, edges, facts, ms, time } from './graphs.ts';
import type { Edge } from './graphs.ts';
import { numbers } from '../../../../../../apps/datalog/test/random.ts';

const batches = Number(process.argv[2] ?? 25), shares = [0, .1, .2, .3, .4, .6, 1, Infinity];
const DIST = 'dist(X,Y,min(W)) :- edge(X,Y,W). dist(X,Z,min(C + W)) :- dist(X,Y,C), edge(Y,Z,W).';
const cases: [string, string, number, number, number, boolean?][] = [
  ['linear 300/450', RULES.linear, 300, 450, 1], ['linear 300/600', RULES.linear, 300, 600, 1], ['linear 300/600, 10 edges', RULES.linear, 300, 600, 10], ['linear 150/1500', RULES.linear, 150, 1500, 1],
  ['pairs 120/180', RULES.pairs, 120, 180, 1], ['pairs 120/240', RULES.pairs, 120, 240, 1], ['pairs 120/240, 5 edges', RULES.pairs, 120, 240, 5],
  ['both 200/400', RULES.both, 200, 400, 1], ['distances 100/400', DIST, 100, 400, 1, true],
];
console.log(`${batches} batches; ms in all, and how many repairs gave up\n${'share'.padEnd(26)}${shares.map(s => String(s).padStart(14)).join('')}`);
for (const [name, rules, nodes, count, each, weighted] of cases) {
  let line = name.padEnd(26), rows = 0;
  for (const repair of shares) {
    const next = numbers(3), weight = (e: Edge) => weighted ? [...e, BigInt(1 + Math.floor(next() * 99))] : e;
    const list = edges(nodes, count).map(weight), fresh = edges(nodes, batches * each, 9).map(weight), db = datalog.open(datalog.compiler(facts(list) + rules).get('program'), { repair });
    let total = 0, gave = 0;
    globalThis.gc?.();
    for (let k = 0; k < batches; k++) {
      const out = Array.from({ length: each }, () => list.splice(Math.floor(next() * list.length), 1)[0]), into = fresh.slice(k * each, (k + 1) * each);
      total += time(() => db.apply(b => { for (const e of out) b.remove('edge', ...e); }));
      for (const c of db.report.components) if (c.mode === 'rebuild' && c.followed !== undefined) gave++;
      total += time(() => db.apply(b => { for (const e of into) b.insert('edge', ...e); }));
      list.push(...into);
    }
    if (rows && rows !== db.report.rows) throw Error('other rows');
    rows = db.report.rows;
    line += `${ms(total)} (${gave})`.padStart(14);
  }
  console.log(line);
}
