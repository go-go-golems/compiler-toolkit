// What a database keeps for its next repair, beside a naive search that shares no code with it: the number of matches of
// each group, and for each row of a recursive group a match from rows with smaller heights. Rows can be right for a long
// time while one of these is wrong.
import { tupleKey } from '../src/relation.ts';
import type { Relation } from '../src/relation.ts';
import { rank } from '../src/repair.ts';
import type { Database, Program, Row, Rule, Snapshot, Value } from '../src/index.ts';
import type { LinearDatabase } from '../src/mid.ts';

interface Used { readonly name: string; readonly row: Row }
interface Finished { relation(name: string): Snapshot }
/** All matches of a rule in a finished database: every combination of rows is tried. */
function* naive(rule: Rule, db: Finished): Generator<{ row: Row; rows: readonly Used[] }> {
  const goals = rule.body.filter(a => !a.negated), absent = rule.body.filter(a => a.negated), text = (v: Value) => tupleKey([v]);
  const has = new Map(absent.map(a => [a, new Set(db.relation(a.predicate.name).rows().map(tupleKey))]));
  function* go(k: number, env: ReadonlyMap<number, Value>, rows: readonly Used[]): Generator<{ row: Row; rows: readonly Used[] }> {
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

/** For each group, what the database has kept: its matches, the matches in each sum by key, and its heights by relation and row if it can be repaired. */
type Kept = { readonly matches: number; readonly sums?: ReadonlyMap<string, number>; readonly heights?: readonly (readonly [key: string, height: number | undefined])[] };
export function remembered(db: Database, program: Program): Generator<string> {
  return wrong(db, program, program.plans.map((plan, i): Kept => {
    const { matches, order, heights, sums } = db.past[i], { predicates, recursive } = plan.component;
    // Without heights: those that a repair would read from the order of the tables now.
    const all = recursive ? heights ?? (order && rank(plan, program.bound.predicates.map(p => db.relation(p.name) as unknown as Relation), order).heights) : undefined;
    const rows = all && predicates.flatMap(({ name }) => db.relation(name).rows().map(row => [name + tupleKey(row), all.get(row)] as const));
    // One more entry for each height that no row has any more.
    return { matches, sums, heights: rows && [...rows, ...Array(Math.max(0, all!.size - rows.length)).fill(['a row that is gone', undefined])] };
  }));
}
export function rememberedInMemory(db: LinearDatabase, program: Program): Generator<string> {
  return wrong(db, program, program.plans.map(({ component: { recursive, repairable } }, i): Kept => {
    const { matches, heights, sums } = db.past[i];
    return { matches, sums: new Map(sums.map(([, row, n]) => [tupleKey(row.slice(0, -1)), n])), heights: recursive && repairable ? heights.map(([name, row, height]) => [name + tupleKey(row), height]) : undefined };
  }));
}
/** What is wrong. */
function* wrong(db: Finished, { plans }: Program, kept: readonly Kept[]): Generator<string> {
  for (const [i, plan] of plans.entries()) {
    const { predicates, rules } = plan.component, { matches, heights, sums } = kept[i], names = predicates.map(p => p.name);
    const found = rules.flatMap(rule => [...naive(rule, db)].map(m => ({ ...m, of: rule.head.predicate.name })));
    // A row that a better one has replaced leaves its matches behind.
    if (predicates.some(p => p.aggregate && p.aggregate !== 'sum') ? matches < found.length : matches !== found.length) yield `${names} remembers ${matches} matches of ${found.length}`;
    if (predicates[0].aggregate === 'sum') {                          // the loop over all rows: every match adds to its key
      const all = new Map<string, readonly [n: number, sum: bigint]>(), show = (of: Iterable<readonly [string, unknown]>) => Array.from(of, x => x.join(' ')).sort().join(', ');
      for (const { row } of found) { const key = tupleKey(row.slice(0, -1)), [n, sum] = all.get(key) ?? [0, 0n]; all.set(key, [n + 1, sum + (row.at(-1) as bigint)]); }
      const has = db.relation(names[0]).rows().map(row => { const key = tupleKey(row.slice(0, -1)); return [key, [sums!.get(key), row.at(-1)]] as const; });
      if (show(all) !== show(has)) yield `${names} has the sums ${show(has)}, not ${show(all)}`;
      if (sums!.size !== all.size) yield `${names} remembers ${sums!.size} sums of ${all.size}`;
      continue;
    }
    if (!heights) continue;
    const height = new Map(heights), lowest = new Map<string, number>();
    for (const { of, row, rows } of found) {
      const key = of + tupleKey(row), highest = Math.max(0, ...rows.map(r => height.get(r.name + tupleKey(r.row)) ?? 0));
      lowest.set(key, Math.min(lowest.get(key) ?? Infinity, highest));
    }
    for (const [key, h] of height) if (h === undefined || !(lowest.get(key)! < h)) yield `${key} has height ${h}, and its lowest match ${lowest.get(key)}`;
  }
}

/** Call it before a batch, and the result after it: has each repair stopped at the limit, and not before it? */
export function limits(db: Database | LinearDatabase, { plans }: Program, share: number): () => Generator<string> {
  const names = plans.map(p => String(p.component.predicates.map(q => q.name))), size = (ps: readonly { name: string }[]) => ps.reduce((n, p) => n + db.relation(p.name).size, 0);
  const before = plans.map(({ component }, i) => db.past[i]?.matches + 8 * size(component.predicates));
  return function* () {
    for (const { mode, predicates, repair } of 'components' in db.report ? db.report.components : db.report.groups ?? []) if (repair) {
      const i = names.indexOf(String(predicates)), limit = share * (before[i] + size(plans[i].component.read));
      const cost = 2 * (repair.searched + 8 * (repair.searches + repair.out));
      if (cost > limit + 32) yield `the repair of ${predicates} costs ${cost}, and its limit is ${limit}`;
      // The rows that were out when it gave up are not in the report. There was a search for each.
      if (mode === 'rebuild' && cost + 16 * repair.searches < limit) yield `the repair of ${predicates} gave up at ${cost}, and its limit is ${limit}`;
    }
  };
}
