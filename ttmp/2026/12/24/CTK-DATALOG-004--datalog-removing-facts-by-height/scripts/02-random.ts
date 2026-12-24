// The prototype after random batches, beside a new database: rows, changes, counts, heights, and the number of matches
// that a new computation would make. Heights are checked by a naive search that shares no code with the prototype.
// From the repository root: node --conditions=ctk-source <this file> [seed] [programs] [heights] [first]
import { inputs, print, random } from '../../../../../../apps/datalog/test/random.ts';
import type { Edit, Features } from '../../../../../../apps/datalog/test/random.ts';
import { datalog } from './prototype/index.ts';
import type { Database, Program, Row, Rule, Value } from './prototype/index.ts';
import { tune } from './prototype/execute.ts';
import { tupleKey } from './prototype/relation.ts';

const [seed = 1, programs = 200] = process.argv.slice(2, 4).map(Number);
if (process.argv[4]) tune.heights = process.argv[4] as 'match';
if (process.argv[5]) tune.first = process.argv[5] as 'position';
const sorted = (rows: Iterable<Row>) => Array.from(rows, row => tupleKey(row)).sort(), keyOf = ({ name, row }: Edit) => name + tupleKey(row);
const same = (a: readonly unknown[], b: readonly unknown[]) => a.length === b.length && a.every((x, i) => x === b[i]);
const known = /without end|needs integers/;
const attempt = <T>(f: () => T): T | Error => { try { return f(); } catch (e) { if (known.test(String(e))) return e as Error; throw e; } };

/** All matches of a rule in a finished database, the slow way: every combination of rows. */
function* naive(rule: Rule, db: Database): Generator<{ row: Row; rows: readonly { name: string; row: Row }[] }> {
  const goals = rule.body.filter(a => !a.negated), absent = rule.body.filter(a => a.negated), text = (v: Value) => tupleKey([v]);
  const has = new Map(absent.map(a => [a, new Set(sorted(db.relation(a.predicate.name).rows()))]));
  function* go(k: number, env: ReadonlyMap<number, Value>, rows: readonly { name: string; row: Row }[]): Generator<{ row: Row; rows: readonly { name: string; row: Row }[] }> {
    const read = (x: number | Value) => typeof x === 'number' ? env.get(x)! : x;
    if (k === goals.length) {
      if (absent.some(a => has.get(a)!.has(tupleKey(a.args.map(read))))) return;
      const all = new Map(env);
      if (rule.sum) all.set(rule.sum.slot, rule.sum.of.reduce((n: bigint, x) => n + (read(x) as bigint), 0n));
      yield { row: rule.head.args.map(x => typeof x === 'number' ? all.get(x)! : x), rows };
      return;
    }
    const { predicate: { name }, args } = goals[k];
    next: for (const row of db.relation(name).rows()) {
      const more = new Map(env);
      for (const [i, x] of args.entries()) {
        const v = typeof x === 'number' ? more.get(x) : x;
        if (v === undefined) more.set(x as number, row[i]); else if (text(v) !== text(row[i])) continue next;
      }
      yield* go(k + 1, more, [...rows, { name, row }]);
    }
  }
  yield* go(0, new Map(), []);
}

const total = { batches: 0, wrong: 0 };
for (const features of [{}, { not: true }, { best: true }, { not: true, best: true }] as Features[]) {
  const r = random(seed), done: Record<string, number> = { programs: 0, 'not repairable': 0, batches: 0, failed: 0, insert: 0, repair: 0, rebuild: 0, 'given up': 0, followed: 0, searches: 0, out: 0, back: 0, 'rows with a height': 0, 'counts compared': 0, 'other matches (best)': 0 };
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
      const batch = [...r.batch(constants, { rows: 3, wrong: features.best }).map(e => ({ ...e, present: true })), ...r.list(1 + r.int(4), () => ({ ...r.pick(list), present: false }))];
      for (const { present, ...e } of batch) if (present) next.set(keyOf(e), e); else next.delete(keyOf(e));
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
          if (c.mode === 'rebuild' && c.followed !== undefined) done['given up']++;
          done.followed += c.followed ?? 0; done.searches += c.searches ?? 0;
          if (c.mode === 'repair') { done.out += c.out!; done.back += c.back!; }
        }
        before = fresh;
      }
      // what the database remembers of each group
      for (const [j, { component: { predicates, rules: own, recursive } }] of g.plans.entries()) {
        const { matches, heights } = db.past[j], all = own.map(rule => [...naive(rule, db)]), n = all.reduce((n, m) => n + m.length, 0);
        if (predicates.every(p => !p.best)) { done['counts compared']++; if (matches !== n) wrong(`matches of ${predicates.map(p => p.name)}: ${matches}, not ${n}`, k, said); }
        else if (matches !== n) { done['other matches (best)']++; if (matches < n) wrong(`fewer matches than there are, ${predicates.map(p => p.name)}`, k, said); }
        if (!heights || !recursive) continue;
        const inner = new Map(predicates.map(p => [p.name, new Map(db.relation(p.name).rows().map(row => [tupleKey(row), heights.get(row)]))]));
        const lowest = new Map<string, number>();
        all.forEach((ms, q) => { for (const { row, rows } of ms) { const key = own[q].head.predicate.name + tupleKey(row), h = Math.max(0, ...rows.map(x => inner.get(x.name)?.get(tupleKey(x.row)) ?? 0)); lowest.set(key, Math.min(lowest.get(key) ?? Infinity, h)); } });
        let size = 0;
        for (const [name, rows] of inner) for (const [key, h] of rows) {
          size++; done['rows with a height']++;
          if (h === undefined || !((lowest.get(name + key) ?? Infinity) < h)) { wrong(`height ${h} of ${name} ${key}, its lowest match is ${lowest.get(name + key)}`, k, said); break; }
        }
        if (heights.size !== size) wrong(`${heights.size} heights for ${size} rows`, k, said);
      }
    }
  }
  console.log(JSON.stringify(features), JSON.stringify(done));
}
console.log(`seed ${seed}, heights ${tune.heights}, first ${tune.first}: ${total.batches} batches, ${total.wrong} wrong`);
if (total.wrong) process.exitCode = 1;
