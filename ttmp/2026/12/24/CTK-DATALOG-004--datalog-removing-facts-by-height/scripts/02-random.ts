// The prototype after random batches, beside a new database: rows, changes, counts, heights, and the number of matches
// that a new computation would make (check.ts).
// From the repository root: node --conditions=ctk-source <this file> [seed] [programs]
import { inputs, print, random } from '../../../../../../apps/datalog/test/random.ts';
import type { Edit, Features } from '../../../../../../apps/datalog/test/random.ts';
import { datalog } from './prototype/index.ts';
import type { Database, Program } from './prototype/index.ts';
import { remembered, same, sorted } from './check.ts';
import { tupleKey } from './prototype/relation.ts';

const [seed = 1, programs = 200] = process.argv.slice(2, 4).map(Number);
const keyOf = ({ name, row }: Edit) => name + tupleKey(row);
const known = /without end|needs integers/;
const attempt = <T>(f: () => T): T | Error => { try { return f(); } catch (e) { if (known.test(String(e))) return e as Error; throw e; } };

const total = { batches: 0, wrong: 0 };
for (const features of [{}, { not: true }, { best: true }, { not: true, best: true }] as Features[]) {
  const r = random(seed), done: Record<string, number> = { programs: 0, 'not repairable': 0, batches: 0, failed: 0, insert: 0, repair: 0, rebuild: 0, 'given up': 0, followed: 0, searches: 0, out: 0, back: 0, 'rows with a height': 0, 'heights from the order': 0, 'recursive groups without heights': 0, 'counts compared': 0, 'other matches (best)': 0 };
  for (let i = 0; i < programs; i++) {
    const { rules, facts, constants } = r.program({ ...features, wild: features.best && i % 5 === 0 }), make = (facts: Iterable<Edit>) => datalog.compiler(print(facts) + rules, inputs);
    let g: Program;
    try { g = make(facts).get('program'); } catch { continue; }
    const share = r.pick([Infinity, Infinity, .5, .2]), strategy = r.pick(Object.values(datalog.strategies));
    const first = attempt(() => datalog.open(make(facts).set('strategy', strategy).get('program'), { repair: share }));
    if (first instanceof Error) continue;
    const db = first, names = g.bound.predicates.map(p => p.name);
    done.programs++;
    done['not repairable'] += g.plans.filter(p => !p.component.repairable).length;
    let now = new Map(facts.map(f => [keyOf(f), f])), before = attempt(() => datalog.open(g)) as Database;
    const wrong = (what: string, k: number, batch: unknown) => { total.wrong++; if (total.wrong < 4) console.log(`WRONG ${what}, program ${i} batch ${k} share ${share} ${strategy.name}\n${String(batch)}\n${print(now.values())}${rules}`); };
    for (let k = 1; k <= 8; k++) {
      const list = [...now.values()], next = new Map(now);
      const batch = [...r.batch(constants, { rows: 3, wrong: features.best }).map(e => ({ ...e, present: true })), ...r.list(r.int(5) < 2 ? 0 : 1 + r.int(4), () => ({ ...r.pick(list), present: false }))];
      for (const { present, ...e } of batch) if (present) next.set(keyOf(e), e); else next.delete(keyOf(e));
      const limits = g.plans.map(({ component: { predicates } }, j) => share * (db.past[j].matches + 8 * predicates.reduce((n, p) => n + db.relation(p.name).size, 0)));
      const said = batch.map(e => (e.present ? '+' : '-') + keyOf(e)).join(' ');
      const fresh = attempt(() => datalog.open(make(next.values()).get('program')));
      const error = attempt(() => db.apply(b => { for (const { name, row, present } of batch) b[present ? 'insert' : 'remove'](name, ...row); }));
      if (error instanceof Error !== fresh instanceof Error) { wrong(`error: ${error}, new: ${fresh}`, k, said); break; }
      const want = fresh instanceof Error ? before : fresh;
      done.batches++; total.batches++;
      if (fresh instanceof Error) done.failed++;
      else now = next;
      const bad = names.find(n => !same(sorted(db.relation(n).rows()), sorted(want.relation(n).rows())));
      if (bad) { wrong('rows of ' + bad, k, said); break; }
      if (!(fresh instanceof Error)) {
        for (const n of names) {
          const [a, b] = [before, fresh].map(d => new Map(d.relation(n).rows().map(row => [tupleKey(row), row]))), { added, removed } = db.changes(n);
          if (!same(sorted(added), [...b.keys()].filter(x => !a.has(x)).sort()) || !same(sorted(removed), [...a.keys()].filter(x => !b.has(x)).sort())) wrong('changes of ' + n, k, said);
        }
        if (db.report.rows !== fresh.report.rows || db.report.peakLiveRows < db.report.rows) wrong('count', k, said);
        for (const c of db.report.components) {
          done[c.mode]++;
          if (c.mode === 'rebuild' && c.repair) done['given up']++;
          done.followed += c.repair?.matches ?? 0; done.searches += c.repair?.searches ?? 0;
          // A repair stops at the limit, and not before it.
          const at = limits[g.plans.findIndex(p => p.component.predicates[0].name === c.predicates[0])], cost = c.repair ? 2 * (c.repair.searched + 8 * (c.repair.searches + c.repair.out)) : 0;
          if (cost > at + 32 || c.mode === 'rebuild' && c.repair && cost + 2 * 8 * c.repair.searches < at) wrong(`cost: ${c.mode} ${cost}, limit ${at}`, k, said);
          if (c.mode === 'repair') { done.out += c.repair!.out; done.back += c.repair!.back; }
        }
        before = fresh;
      }
      // what the database remembers of each group
      for (const what of remembered(db, g, done)) wrong(what, k, said);
    }
  }
  console.log(JSON.stringify(features), JSON.stringify(done));
}
console.log(`seed ${seed}: ${total.batches} batches, ${total.wrong} wrong`);
if (total.wrong) process.exitCode = 1;
