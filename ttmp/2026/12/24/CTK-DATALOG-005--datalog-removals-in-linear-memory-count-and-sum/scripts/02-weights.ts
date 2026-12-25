// What does a unit of a repair cost in linear memory, beside a unit of computing the group again? Repairs that never give
// up, and restarts, of the same batch. Units: repair.ts and `repair G` in mid.ts, without HERE.
// From the repository root: node --expose-gc --conditions=ctk-source <this file>
import { RULES, chain, edges, facts, median, ms } from '../../CTK-DATALOG-004--datalog-removing-facts-by-height/scripts/graphs.ts';
import type { Edge } from '../../CTK-DATALOG-004--datalog-removing-facts-by-height/scripts/graphs.ts';
import { datalog } from '../../../../../../apps/datalog/src/index.ts';
import { open, withMid } from '../../../../../../apps/datalog/src/mid.ts';

const ring = (n: number): Edge[] => Array.from({ length: n }, (_, i) => [`n${i}`, `n${(i + 1) % n}`]);
const part = (list: readonly Edge[], share: number) => list.filter((_, i) => i % Math.round(1 / share) === 0);
const r = edges(1000, 2000), d = edges(120, 1200), p = edges(150, 300);
const cases: [string, keyof typeof RULES, readonly Edge[], readonly Edge[]][] = [
  ['chain of 400, the middle edge', 'linear', chain(400), [chain(400)[200]]], ['chain of 200, the middle edge', 'pairs', chain(200), [chain(200)[100]]],
  ['chain of 400, the middle edge', 'both', chain(400), [chain(400)[200]]], ['ring of 400', 'linear', ring(400), [ring(400)[7]]], ['ring of 150', 'pairs', ring(150), [ring(150)[7]]],
  ['random 1000/2000, 1 edge', 'linear', r, [r[7]]], ['random 1000/2000, 1 %', 'linear', r, part(r, .01)], ['random 1000/2000, 1 %', 'both', r, part(r, .01)], ['random 1000/2000, 10 %', 'linear', r, part(r, .1)],
  ['dense 120/1200, 5 %', 'linear', d, part(d, .05)], ['random 150/300, 1 edge', 'pairs', p, [p[7]]], ['random 150/300, 5 %', 'pairs', p, part(p, .05)],
];
console.log('case'.padEnd(40), 'again ms', 'ns per unit', '| repair ms', 'read', 'searches', 'out', 'back', 'ns per unit', '| ratio, for ROW = 4, 8, 16');
for (const [name, rules, list, gone] of cases) {
  const lowered = withMid(datalog.compiler(facts(list) + RULES[rules]), { repairs: true, rows: 2 ** 21 }).get('mid');
  const once = (repair: number) => { const db = open(lowered, { repair }), { matches } = db.past[0], rows = db.report.rows - list.length; globalThis.gc?.(); db.apply(b => { for (const e of gone) b.remove('edge', ...e); }); return { ms: db.report.ms, work: db.report.groups![0].repair, matches, rows }; };
  const runs = (repair: number) => { const all = [1, 2, 3].map(() => once(repair)), t = median(all.map(x => x.ms)); return { ...all.find(x => x.ms === t)! }; };
  const again = runs(0), repair = runs(Infinity), { searched, searches, out, back } = repair.work!;
  const ratio = [4, 8, 16].map(ROW => (repair.ms / (searched + ROW * (searches + out))) / (again.ms / (again.matches + ROW * again.rows + list.length)));
  const unit = (n: { ms: number }, units: number) => (1e6 * n.ms / units).toFixed(2);
  console.log(`${name} ${rules}`.padEnd(40), ms(again.ms).padStart(8), unit(again, again.matches + 8 * again.rows + list.length).padStart(11), '|', ms(repair.ms).padStart(9), searched, searches, out, back, unit(repair, searched + 8 * (searches + out)), '|', ratio.map(x => x.toFixed(2)).join('  '));
}
