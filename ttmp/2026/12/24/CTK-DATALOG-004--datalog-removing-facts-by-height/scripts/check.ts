// What a database remembers for a repair, compared with a naive search that shares no code with the prototype: the number of
// matches of each group, and that each row has a match from rows with smaller heights.
import type { Database, Program, Row, Rule, Value } from './prototype/index.ts';
import { rank } from './prototype/repair.ts';
import { tupleKey } from './prototype/relation.ts';
import type { Relation } from './prototype/relation.ts';

export const sorted = (rows: Iterable<Row>) => Array.from(rows, row => tupleKey(row)).sort();
export const same = (a: readonly unknown[], b: readonly unknown[]) => a.length === b.length && a.every((x, i) => x === b[i]);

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

/** `done` counts what was compared. */
export function* remembered(db: Database, g: Program, done: Record<string, number> = {}): Generator<string> {
  const count = (what: string, n = 1) => { done[what] = (done[what] ?? 0) + n; };
  for (const [j, plan] of g.plans.entries()) {
    const { predicates, rules: own, recursive } = plan.component, { matches, order } = db.past[j], all = own.map(rule => [...naive(rule, db)]), n = all.reduce((n, m) => n + m.length, 0);
    if (predicates.every(p => !p.best)) { count('counts compared'); if (matches !== n) yield `matches of ${predicates.map(p => p.name)}: ${matches}, not ${n}`; }
    else if (matches !== n) { count('other matches (best)'); if (matches < n) yield `fewer matches than there are, ${predicates.map(p => p.name)}`; }
    // The heights, or what they would be if a repair began now.
    const heights = db.past[j].heights ?? (order && rank(plan, g.bound.predicates.map(p => db.relation(p.name) as unknown as Relation), order).heights);
    if (recursive) count(!heights ? 'recursive groups without heights' : order ? 'heights from the order' : 'heights kept');
    if (!heights || !recursive) continue;
    const inner = new Map(predicates.map(p => [p.name, new Map(db.relation(p.name).rows().map(row => [tupleKey(row), heights.get(row)]))]));
    const lowest = new Map<string, number>();
    all.forEach((ms, q) => { for (const { row, rows } of ms) {
      const key = own[q].head.predicate.name + tupleKey(row), h = Math.max(0, ...rows.map(x => inner.get(x.name)?.get(tupleKey(x.row)) ?? 0));
      lowest.set(key, Math.min(lowest.get(key) ?? Infinity, h));
    } });
    let size = 0;
    for (const [name, rows] of inner) for (const [key, h] of rows) {
      size++;
      if (h === undefined || !((lowest.get(name + key) ?? Infinity) < h)) { yield `height ${h} of ${name} ${key}, its lowest match is ${lowest.get(name + key)}`; break; }
    }
    count('rows with a height', size);
    if (heights.size !== size) yield `${heights.size} heights for ${size} rows`;
  }
}
