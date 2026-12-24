// What a database keeps for its next repair, beside a naive search that shares no code with it: the number of matches of
// each group, and for each row of a recursive group a match from rows with smaller heights. Rows can be right for a long
// time while one of these is wrong.
import { tupleKey } from '../src/relation.ts';
import type { Relation } from '../src/relation.ts';
import { rank } from '../src/repair.ts';
import type { Database, Program, Row, Rule, Value } from '../src/index.ts';

interface Used { readonly name: string; readonly row: Row }
/** All matches of a rule in a finished database: every combination of rows is tried. */
function* naive(rule: Rule, db: Database): Generator<{ row: Row; rows: readonly Used[] }> {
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

/** What is wrong. */
export function* remembered(db: Database, { plans, bound }: Program): Generator<string> {
  for (const [i, plan] of plans.entries()) {
    const { predicates, rules, recursive } = plan.component, { matches, order, heights: kept } = db.past[i], names = predicates.map(p => p.name);
    const found = rules.flatMap(rule => [...naive(rule, db)].map(m => ({ ...m, of: rule.head.predicate.name })));
    // A row that a better one has replaced leaves its matches behind.
    if (predicates.some(p => p.best) ? matches < found.length : matches !== found.length) yield `${names} remembers ${matches} matches of ${found.length}`;
    // Without heights: those that a repair would read from the order of the tables now.
    const heights = kept ?? (order && rank(plan, bound.predicates.map(p => db.relation(p.name) as unknown as Relation), order).heights);
    if (!heights || !recursive) continue;
    const height = new Map(names.flatMap(name => db.relation(name).rows().map(row => [name + tupleKey(row), heights.get(row)] as const))), lowest = new Map<string, number>();
    for (const { of, row, rows } of found) {
      const key = of + tupleKey(row), highest = Math.max(0, ...rows.map(r => height.get(r.name + tupleKey(r.row)) ?? 0));
      lowest.set(key, Math.min(lowest.get(key) ?? Infinity, highest));
    }
    for (const [key, h] of height) if (h === undefined || !(lowest.get(key)! < h)) yield `${key} has height ${h}, and its lowest match ${lowest.get(key)}`;
    if (heights.size !== height.size) yield `${names} has ${heights.size} heights for ${height.size} rows`;
  }
}

/** Call it before a batch, and the result after it: has each repair stopped at the limit, and not before it? */
export function limits(db: Database, { plans }: Program, share: number): () => Generator<string> {
  const names = plans.map(p => String(p.component.predicates.map(q => q.name))), size = (ps: readonly { name: string }[]) => ps.reduce((n, p) => n + db.relation(p.name).size, 0);
  const before = plans.map(({ component }, i) => db.past[i].matches + 8 * size(component.predicates));
  return function* () {
    for (const { mode, predicates, repair } of db.report.components) if (repair) {
      const i = names.indexOf(String(predicates)), limit = share * (before[i] + size(plans[i].component.read));
      const cost = 2 * (repair.searched + 8 * (repair.searches + repair.out));
      if (cost > limit + 32) yield `the repair of ${predicates} costs ${cost}, and its limit is ${limit}`;
      // The rows that were out when it gave up are not in the report. There was a search for each.
      if (mode === 'rebuild' && cost + 16 * repair.searches < limit) yield `the repair of ${predicates} gave up at ${cost}, and its limit is ${limit}`;
    }
  };
}
