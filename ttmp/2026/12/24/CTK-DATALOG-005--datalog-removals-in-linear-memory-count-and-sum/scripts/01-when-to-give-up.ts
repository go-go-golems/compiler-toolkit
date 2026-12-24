// Rules for giving up a repair, side by side, with the limit of 0.6: one batch of removals on graphs of different shapes,
// and the time of many small batches. ./rules/NAME has the source of apps/datalog with one rule each (01-rules.py).
// From the repository root: node --expose-gc --conditions=ctk-source <this file> single|small NAME…
import { RULES, chain, edges, facts, median, ms, time } from '../../CTK-DATALOG-004--datalog-removing-facts-by-height/scripts/graphs.ts';
import type { Edge } from '../../CTK-DATALOG-004--datalog-removing-facts-by-height/scripts/graphs.ts';
import { numbers } from '../../../../../../apps/datalog/test/random.ts';
type App = typeof import('../../../../../../apps/datalog/src/index.ts');

const [what, ...names] = process.argv.slice(2), apps = await Promise.all(names.map(async n => [n, (await import(`./rules/${n}/index.ts`) as App).datalog] as const));
const ring = (n: number): Edge[] => Array.from({ length: n }, (_, i) => [`n${i}`, `n${(i + 1) % n}`]);
const part = (list: readonly Edge[], share: number) => list.filter((_, i) => i % Math.round(1 / share) === 0);
if (what === 'single') {
  const c400 = chain(400), c120 = chain(120), r = edges(300, 600), d = edges(120, 1200), p = edges(120, 240);
  const cases: [string, keyof typeof RULES, readonly Edge[], readonly Edge[]][] = [
    ['chain of 400, the middle edge', 'linear', c400, [c400[200]]], ['chain of 400, edge 40', 'linear', c400, [c400[40]]],
    ['chain of 120, the middle edge', 'pairs', c120, [c120[60]]], ['chain of 120, edge 12', 'pairs', c120, [c120[12]]],
    ['ring of 300, one edge', 'linear', ring(300), [ring(300)[150]]], ['ring of 80, one edge', 'pairs', ring(80), [ring(80)[40]]],
    ['chain of 300, the middle edge', 'both', chain(300), [chain(300)[150]]],
    ...([.01, .05, .1, .25, .5, 1].map(s => [`random 300/600, ${100 * s} %`, 'linear', r, part(r, s)]) as any),
    ...([.05, .1, .25, .5, 1].map(s => [`dense 120/1200, ${100 * s} %`, 'linear', d, part(d, s)]) as any),
    ['random 120/240, one edge', 'pairs', p, [p[7]]], ...([.05, .1, .5, 1].map(s => [`random 120/240, ${100 * s} %`, 'pairs', p, part(p, s)]) as any),
  ];
  console.log(`${''.padEnd(37)}starting again | ${names.map(n => n.padStart(13)).join(' ')}   (× starting again, later/first removal, * gave up)`);
  for (const [name, rules, list, out] of cases) {
    const text = facts(list) + RULES[rules], rows = new Set<number>();
    const run = (datalog: App['datalog'], repair: number, later: boolean) => {
      const program = datalog.compiler(text).get('program');
      let gave = false;
      const t = median([1, 2, 3].map(() => {
        const db = datalog.open(program, { repair });
        if (later) db.apply(b => b.insert('edge', 'x', 'y')).apply(b => b.remove('edge', 'x', 'y'));
        globalThis.gc?.();
        const t = time(() => db.apply(b => { for (const e of out) b.remove('edge', ...e); }));
        gave = db.report.components.some(c => c.mode === 'rebuild' && c.repair);
        rows.add(db.report.rows);
        return t;
      }));
      return { t, gave };
    };
    const again = run(apps[0][1], 0, false).t, all = apps.map(([, d]) => [run(d, .6, true), run(d, .6, false)].map(x => (x.t / again).toFixed(2) + (x.gave ? '*' : '')).join('/'));
    if (rows.size > 1) throw Error('other rows');
    console.log(`${name.padEnd(30)}${rules.padEnd(6)} ${ms(again).padStart(7)} ms     | ${all.map(x => x.padStart(13)).join(' ')}`);
  }
} else {
  const DIST = 'dist(X,Y,min(W)) :- edge(X,Y,W). dist(X,Z,min(C + W)) :- dist(X,Y,C), edge(Y,Z,W).';
  const cases: [string, string, number, number, number, boolean?][] = [
    ['linear 300/450', RULES.linear, 300, 450, 1], ['linear 300/600', RULES.linear, 300, 600, 1], ['linear 300/600, 10 edges', RULES.linear, 300, 600, 10], ['linear 150/1500', RULES.linear, 150, 1500, 1],
    ['pairs 120/180', RULES.pairs, 120, 180, 1], ['pairs 120/240', RULES.pairs, 120, 240, 1], ['pairs 120/240, 5 edges', RULES.pairs, 120, 240, 5],
    ['both 200/400', RULES.both, 200, 400, 1], ['distances 100/400', DIST, 100, 400, 1, true], ['distances 100/400, 20 edges', DIST, 100, 400, 20, true],
  ];
  const batches = 25, sums = names.map(() => 0);
  console.log(`${batches} batches; ms in all, and how many repairs gave up\n${''.padEnd(30)}${names.map(s => s.padStart(14)).join('')}`);
  for (const [name, rules, nodes, count, each, weighted] of cases) {
    let line = name.padEnd(30);
    apps.forEach(([, datalog], a) => {
      const next = numbers(3), weight = (e: Edge) => weighted ? [...e, BigInt(1 + Math.floor(next() * 99))] : e;
      const list = edges(nodes, count).map(weight), fresh = edges(nodes, batches * each, 9).map(weight), db = datalog.open(datalog.compiler(facts(list) + rules).get('program'));
      let total = 0, gave = 0;
      globalThis.gc?.();
      for (let k = 0; k < batches; k++) {
        const out = Array.from({ length: each }, () => list.splice(Math.floor(next() * list.length), 1)[0]), into = fresh.slice(k * each, (k + 1) * each);
        total += time(() => db.apply(b => { for (const e of out) b.remove('edge', ...e); }));
        for (const c of db.report.components) if (c.mode === 'rebuild' && c.repair) gave++;
        total += time(() => db.apply(b => { for (const e of into) b.insert('edge', ...e); }));
        list.push(...into);
      }
      sums[a] += total;
      line += `${ms(total)} (${gave})`.padStart(14);
    });
    console.log(line);
  }
  console.log('sum'.padEnd(30) + sums.map(x => ms(x).padStart(14)).join(''));
}
