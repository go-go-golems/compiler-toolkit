// Removals in both databases. `edges`: ten times one edge less, in graphs of the last ticket and with `not` and `min`.
// `table`: the table in §10 of the last guide, one batch on graphs of different shapes, in multiples of starting again.
// From the repository root: node --expose-gc --conditions=ctk-source <this file> edges|table
import { RULES, chain, edges, facts, mean, median, ms, time } from '../../CTK-DATALOG-004--datalog-removing-facts-by-height/scripts/graphs.ts';
import type { Edge } from '../../CTK-DATALOG-004--datalog-removing-facts-by-height/scripts/graphs.ts';
import { datalog } from '../../../../../../apps/datalog/src/index.ts';
import type { Batch } from '../../../../../../apps/datalog/src/index.ts';
import { open, withMid } from '../../../../../../apps/datalog/src/mid.ts';

const rows = 2 ** 21, compile = (source: string) => datalog.compiler(source, s => s.input('closed', 1));
interface Db { apply(edit: (b: Batch) => void): unknown; report: any }
const gave = (db: Db) => (db.report.components ?? db.report.groups).some((c: any) => c.mode === 'rebuild' && c.repair);
if (process.argv[2] === 'edges') {
  const weighted = (list: readonly Edge[]) => list.map((e, i) => [...e, BigInt(1 + i * 7 % 20)] as const);
  const cases: [string, string, readonly (readonly (string | bigint)[])[], number][] = [
    ['one goal, 1000/2000', RULES.linear, edges(1000, 2000), 1], ['two goals, 200/400', RULES.pairs, edges(200, 400), 1], ['odd and even, 400/800', RULES.both, edges(400, 800), 1],
    ['open nodes, 20000/40000', 'reach(n0). reached(X) :- reach(X). reached(Y) :- reached(X), edge(X,Y), not closed(Y).', edges(20000, 40000), 1],
    ['distances, 20000/100000', 'm(n0, min(0)) :- edge(n0,Y,W). m(Y, min(C + W)) :- m(X, C), edge(X,Y,W).', weighted(edges(20000, 100000)), 1],
  ];
  for (const [name, rules, list] of cases) {
    const source = facts(list) + rules, program = compile(source).get('program'), out = Array.from({ length: 11 }, (_, k) => list[7 * k + 3]);
    console.log(name);
    const sizes = new Set<number>();
    for (const [what, make] of [
      ['database', () => datalog.open(program)], ['database, starting again', () => datalog.open(program, { repair: 0 })],
      ['memory, first with switch', () => open(withMid(compile(source), { rows }).get('mid'))], ['memory, repairs', () => open(withMid(compile(source), { rows, repairs: true }).get('mid'))],
      ['memory, starting again', () => open(withMid(compile(source), { rows, repairs: true }).get('mid'), { repair: 0 })],
    ] as [string, () => Db][]) {
      const db = make(), first = db.report.ms, times: number[] = [], inside: number[] = [];
      let n = 0;
      for (const row of out) { times.push(time(() => db.apply(b => b.remove('edge', ...row)))); inside.push(db.report.ms); if (gave(db)) n++; }
      sizes.add(db.report.rows);
      const later = times.slice(1);
      console.log(`  ${what.padEnd(26)} first evaluation ${first === undefined ? '     -' : ms(first).padStart(6)} | first removal ${ms(times[0]).padStart(6)} ms, ten others mean ${ms(mean(later)).padStart(6)} median ${ms(median(later)).padStart(6)} max ${ms(Math.max(...later)).padStart(6)}${first === undefined ? '' : `, in generated code ${ms(median(inside.slice(1)))}`}, gave up ${n}`);
    }
    if (sizes.size > 1) throw Error('other rows');
  }
} else {
  const ring = (n: number): Edge[] => Array.from({ length: n }, (_, i) => [`n${i}`, `n${(i + 1) % n}`]);
  const part = (list: readonly Edge[], share: number) => list.filter((_, i) => i % Math.round(1 / share) === 0);
  const c400 = chain(400), c120 = chain(120), r = edges(300, 600), large = edges(1000, 2000), d = edges(120, 1200), p = edges(120, 240);
  const cases: [string, keyof typeof RULES, readonly Edge[], readonly Edge[]][] = [
    ['chain of 400, the middle edge', 'linear', c400, [c400[200]]], ['chain of 400, edge 40', 'linear', c400, [c400[40]]], ['chain of 120, the middle edge', 'pairs', c120, [c120[60]]],
    ['ring of 300, one edge', 'linear', ring(300), [ring(300)[150]]], ['ring of 80, one edge', 'pairs', ring(80), [ring(80)[40]]], ['chain of 300, the middle edge', 'both', chain(300), [chain(300)[150]]],
    ['random 300/600, 1 %', 'linear', r, part(r, .01)], ['random 300/600, 5 %', 'linear', r, part(r, .05)], ['random 300/600, 10 %', 'linear', r, part(r, .1)], ['random 300/600, half', 'linear', r, part(r, .5)], ['random 300/600, all', 'linear', r, r],
    ['random 1000/2000, 1 %', 'linear', large, part(large, .01)], ['random 1000/2000, 10 %', 'linear', large, part(large, .1)], ['random 1000/2000, half', 'linear', large, part(large, .5)],
    ['dense 120/1200, 10 %', 'linear', d, part(d, .1)], ['dense 120/1200, half', 'linear', d, part(d, .5)],
    ['random 120/240, one edge', 'pairs', p, [p[7]]], ['random 120/240, 10 %', 'pairs', p, part(p, .1)], ['random 120/240, half', 'pairs', p, part(p, .5)],
  ];
  console.log(`${''.padEnd(38)}| database: again, × first removal, later | memory: again, × later, no limit      (* gave up)`);
  for (const [name, rules, list, out] of cases) {
    const g = withMid(compile(facts(list) + RULES[rules]), { rows, repairs: true }), program = g.get('program'), lowered = g.get('mid'), sizes = new Set<number>();
    function run(make: () => Db, later: boolean, inside: boolean) {
      let db!: Db;
      const t = median([1, 2, 3].map(() => {
        db = make();
        if (later) { db.apply(b => b.insert('edge', 'x', 'y')); db.apply(b => b.remove('edge', 'x', 'y')); }
        globalThis.gc?.();
        const t = time(() => db.apply(b => { for (const e of out) b.remove('edge', ...e); }));
        return inside ? db.report.ms as number : t;
      }));
      sizes.add(db.report.rows);
      return { t, gave: gave(db) };
    }
    const again = run(() => datalog.open(program, { repair: 0 }), false, false), first = run(() => datalog.open(program), false, false), later = run(() => datalog.open(program), true, false);
    const memory = [0, .6, Infinity].map(repair => run(() => open(lowered, { repair }), true, true)), x = (r: { t: number; gave: boolean }, one: { t: number }) => ((r.t / one.t).toFixed(2) + (r.gave ? '*' : ' ')).padStart(7);
    if (sizes.size > 1) throw Error('other rows');
    console.log(`${name.padEnd(31)}${rules.padEnd(7)}| ${ms(again.t).padStart(6)} ms ${x(first, again)} ${x(later, again)} | ${ms(memory[0].t).padStart(6)} ms ${x(memory[1], memory[0])} ${x(memory[2], memory[0])}`);
  }
}
