// When does a repair cost more than starting again? One batch of removals on graphs of different shapes: starting again,
// a repair without a limit, and repairs that give up after a share of the matches that starting again would make.
// From the repository root: node --expose-gc --conditions=ctk-source <this file> [share…]
import { datalog } from '../../../../../../apps/datalog/src/index.ts';
import { RULES, chain, edges, facts, median, ms, time } from './graphs.ts';
import type { Edge } from './graphs.ts';

const shares = process.argv.slice(2).map(Number); if (!shares.length) shares.push(.5, .6);
const ring = (n: number): Edge[] => Array.from({ length: n }, (_, i) => [`n${i}`, `n${(i + 1) % n}`]);
const part = (list: readonly Edge[], share: number) => list.filter((_, i) => i % Math.round(1 / share) === 0);
const c400 = chain(400), c120 = chain(120), r = edges(300, 600), d = edges(120, 1200), p = edges(120, 240);
const cases: [string, keyof typeof RULES, readonly Edge[], readonly Edge[]][] = [
  ['chain of 400, the middle edge', 'linear', c400, [c400[200]]], ['chain of 400, the first edge', 'linear', c400, [c400[0]]], ['chain of 400, the last edge', 'linear', c400, [c400[399]]],
  ['chain of 400, edge 40', 'linear', c400, [c400[40]]],
  ['chain of 120, the middle edge', 'pairs', c120, [c120[60]]], ['chain of 120, edge 12', 'pairs', c120, [c120[12]]],
  ['ring of 300, one edge', 'linear', ring(300), [ring(300)[150]]], ['ring of 80, one edge', 'pairs', ring(80), [ring(80)[40]]],
  ['chain of 300, the middle edge', 'both', chain(300), [chain(300)[150]]],
  ['random 300/600, 1 % of the edges', 'linear', r, part(r, .01)], ['random 300/600, 5 %', 'linear', r, part(r, .05)], ['random 300/600, 10 %', 'linear', r, part(r, .1)], ['random 300/600, half', 'linear', r, part(r, .5)], ['random 300/600, all', 'linear', r, r],
  ['dense 120/1200, one edge', 'linear', d, [d[7]]], ['dense 120/1200, 10 %', 'linear', d, part(d, .1)], ['dense 120/1200, half', 'linear', d, part(d, .5)],
  ['random 120/240, one edge', 'pairs', p, [p[7]]], ['random 120/240, 10 %', 'pairs', p, part(p, .1)], ['random 120/240, half', 'pairs', p, part(p, .5)],
];
// "Cost" is what the limit counts: rows read, and 8 for each row that is looked for, taken out or computed, twice as
// much in a repair. The cost of
// starting again is counted for the old version. "First": there are no heights yet. "Later": an edge from a new node to
// a new node has been put in and taken out before.
console.log(`${''.padEnd(36)}       starting again   | no limit: later, cost, first | limit ${shares.join(', ')}: later/first, * gave up`);
for (const [name, rules, list, out] of cases) {
  const program = datalog.compiler(facts(list) + RULES[rules]).get('program'), old = datalog.open(program);
  const matches = old.report.components.reduce((n, c) => n + c.attempts, 0), size = old.report.rows - list.length;
  function run(repair: number, later: boolean) {
    let db!: ReturnType<typeof datalog.open>;
    const t = median([1, 2, 3].map(() => {
      db = datalog.open(program, { repair });
      if (later) db.apply(b => b.insert('edge', 'x', 'y')).apply(b => b.remove('edge', 'x', 'y'));
      globalThis.gc?.();
      return time(() => db.apply(b => { for (const e of out) b.remove('edge', ...e); }));
    }));
    const cost = db.report.components.reduce((n, { repair: r }) => n + (r ? 2 * (r.searched + 8 * (r.searches + r.out)) : 0), 0);
    return { t, cost, gave: db.report.components.some(c => c.mode === 'rebuild' && c.repair), rows: db.report.rows };
  }
  const again = run(0, false), full = matches + 8 * size, free = run(Infinity, true), first = run(Infinity, false), limited = shares.map(share => [run(share, true), run(share, false)]);
  if (new Set([again, free, first, ...limited.flat()].map(x => x.rows)).size > 1) throw Error('other rows');
  const x = (r: { t: number; gave: boolean }) => (r.t / again.t).toFixed(2) + (r.gave ? '*' : '');
  console.log(`${name.padEnd(36)}${rules.padEnd(6)} ${ms(again.t).padStart(6)} ms ${(1e6 * again.t / full).toFixed(0).padStart(4)} ns/cost | ${x(free).padStart(5)} ${(free.cost / full).toFixed(2).padStart(5)} ${(1e6 * free.t / free.cost).toFixed(0).padStart(4)} ns/cost ${x(first).padStart(6)} | ${limited.map(p => p.map(x).join('/').padStart(12)).join(' ')}`);
}
