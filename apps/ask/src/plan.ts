// plan.ts — the plan: what a query computes, as a tree of operators over rows. A slow call is an operator of its own,
// `ask`: it adds a column with the answer to each row, so where it stands decides how many calls there are.
//
// Every operator's eval is a generator that takes one row after the other from its input. Running a plan this way asks
// one question at a time and only when somebody wants the next row. That is slow, but it is the fewest calls a plan
// can do with, and what the compiled program is checked against.
import { tk } from '@go-go-golems/compiler-toolkit';
import type { FnOf, ModuleOf, ValueOf } from '@go-go-golems/compiler-toolkit';
import { evaluate, show, showAgg } from './expr.ts';
import type { Agg, Expr, Output, SortKey, Table, Value } from './model.ts';
import { numberText, order } from './scalar.ts';

/** A column an operator makes from an expression: a grouping key, a distinct value. */
export interface Keyed {
  readonly id: string;
  readonly expr: Expr;
}
/** `count` rows may pass, or `count` for each key. A row takes a seat before it asks and gives it back if it fails. */
export interface Seats {
  readonly id: string;
  readonly count: number;
  readonly keys: readonly Keyed[];
}
export interface JoinKey {
  readonly left: Expr;
  readonly right: Expr;
}

export type Row = Readonly<Record<string, Value>>;
type Rows = () => Iterable<Row>;
/** Rows by table, each with its values in column order. */
export type Data = ReadonlyMap<string, readonly (readonly Value[])[]>;
/** What a plan needs to run. */
export interface Facts {
  readonly data: Data;
  ask(fn: string, args: readonly Value[]): Value;
}
interface Run extends Facts {
  readonly taken: Map<string, Map<string, number>>;
}

const get = (row: Row) => (id: string): Value => {
  const v = row[id];
  if (v === undefined) throw new Error(`no column ${id} here`);
  return v;
};
const values = (row: Row, exprs: readonly Expr[]) => exprs.map(e => evaluate(e, get(row)));
/** Two lists of values are the same key exactly if their texts are equal. */
export const keyText = (vs: readonly Value[]) => JSON.stringify(vs.map(v => (typeof v !== 'number' ? v : Number.isFinite(v) ? v + 0 : [String(v)])));
const holds = (row: Row, e: Expr) => evaluate(e, get(row)) === true;

/** An aggregate over the values of its argument, or over the number of rows for count(*). */
export function aggregate(a: Agg, given: readonly Value[], rows: number): Value {
  if (!a.arg) return rows;
  let xs = given.filter(v => v !== null);
  if (a.distinct) xs = [...new Map(xs.map(x => [keyText([x]), x])).values()];
  if (a.fn === 'count') return xs.length;
  if (!xs.length) return null;
  if (a.fn === 'min' || a.fn === 'max') return xs.reduce((m, x) => ((a.fn === 'min' ? order(x, m) < 0 : order(x, m) > 0) ? x : m));
  if (a.fn === 'group_concat') return xs.map(x => (typeof x === 'number' ? numberText(x, a.arg!.type) : String(x))).join(a.between);
  const sum = (xs as number[]).reduce((s, x) => {
    if (a.type === 'integer' && !Number.isSafeInteger(s + x)) throw new RangeError('an INTEGER result is outside ±(2^53 - 1)');
    return s + x;
  }, 0);
  return a.fn === 'avg' ? sum / xs.length : sum;
}

const compareKeys = (keys: readonly SortKey[]) => (a: readonly Value[], b: readonly Value[]) => {
  for (let i = 0; i < keys.length; i++) {
    const c = order(a[i], b[i]);
    if (c) return keys[i].desc ? -c : c;
  }
  return 0;
};

const list = (xs: readonly unknown[]) => xs.join(', ');
const named = (ks: readonly Keyed[]) => list(ks.map(k => `${k.id} = ${show(k.expr)}`));
const showSort = (keys: readonly SortKey[]) => list(keys.map(k => show(k.expr) + (k.desc ? ' DESC' : '')));

export const plan = tk
  .ir('plan')
  .use(tk.frag.cfg)
  .doc({ summary: 'Operators over rows, with slow calls as operators of their own.' })
  .op('scan', {
    attrs: { table: 'any', alias: 'str' },
    eval: (_, { table, alias }, run: Run): Rows => function* () {
      const { columns, name } = table as Table;
      for (const r of run.data.get(name)!) yield Object.fromEntries(columns.map((c, i) => [`${alias}.${c.name}`, r[i]]));
    },
    format: v => `scan ${v.attrs.table.name}${v.attrs.alias === v.attrs.table.name ? '' : ` as ${v.attrs.alias}`}`,
  })
  // a single row without columns, for a SELECT without FROM
  .op('once', { eval: (): Rows => () => [{}], format: () => 'one row' })
  .op('filter', {
    args: 1, attrs: { where: 'any' },
    eval: ([rows]: Rows[], { where }): Rows => function* () { for (const r of rows()) if (holds(r, where)) yield r; },
    format: v => `filter ${show(v.attrs.where)}`,
  })
  // ask: the answer as column `as`. NULL without a call if an argument is NULL, or if `when` is given and does not hold.
  .op('ask', {
    args: 1, attrs: { as: 'str', call: 'any', when: 'any?' },
    eval: ([rows]: Rows[], { as, call, when }, run: Run): Rows => function* () {
      for (const r of rows()) {
        const args = !when || holds(r, when) ? values(r, call.args) : [null];
        yield { ...r, [as]: args.includes(null) ? null : run.ask(call.fn, args) };
      }
    },
    format: v => `ask ${v.attrs.as} = ${show(v.attrs.call)}${v.attrs.when ? ` when ${show(v.attrs.when)}` : ''}`,
  })
  // join: rows of the left input in their order, each with its matches in the right input's order. The right input is
  // computed first. A left join keeps rows without a match, with NULL in the columns `gives` of the right. `single`: at
  // most one row matches. `mark`: a column that is TRUE for a match and NULL for a row without one.
  .op('join', {
    args: 2, attrs: { how: 'str', keys: 'any', where: 'any?', gives: 'any', single: 'bool', mark: 'str?' },
    eval: ([left, right]: Rows[], { how, keys, where, gives, mark }): Rows => function* () {
      const all = mark ? [...right()].map(r => ({ ...r, [mark]: true })) : [...right()];
      const none = Object.fromEntries((gives as string[]).map(id => [id, null]));
      for (const l of left()) {
        let matched = false;
        const ls = values(l, (keys as JoinKey[]).map(k => k.left));
        for (const r of all) {
          const rs = values(r, (keys as JoinKey[]).map(k => k.right));
          if (!ls.every((x, i) => x !== null && rs[i] !== null && order(x, rs[i]) === 0)) continue;
          const both = { ...l, ...r };
          if (where && !holds(both, where)) continue;
          matched = true;
          yield both;
        }
        if (!matched && how === 'left') yield { ...l, ...none };
      }
    },
    format: v => `${v.attrs.how} join${v.attrs.keys.length ? ` on ${v.attrs.keys.map((k: JoinKey) => `${show(k.left, 5)} = ${show(k.right, 5)}`).join(' AND ')}` : ''}${v.attrs.where ? ` where ${show(v.attrs.where)}` : ''}${v.attrs.mark ? `, ${v.attrs.mark} if there is one` : ''}`,
  })
  // group: one row for each key, in the order in which the keys first appear. Without keys there is always one row.
  .op('group', {
    args: 1, attrs: { keys: 'any', aggs: 'any' },
    eval: ([rows]: Rows[], { keys, aggs }): Rows => function* () {
      const groups = new Map<string, { key: Value[]; rows: number; given: Value[][] }>();
      const group = (key: Value[]) => {
        const text = keyText(key);
        let g = groups.get(text);
        if (!g) groups.set(text, (g = { key, rows: 0, given: (aggs as Agg[]).map(() => []) }));
        return g;
      };
      if (!keys.length) group([]);
      for (const r of rows()) {
        const g = group(values(r, (keys as Keyed[]).map(k => k.expr)));
        g.rows++;
        (aggs as Agg[]).forEach((a, i) => { if (a.arg) g.given[i].push(evaluate(a.arg, get(r))); });
      }
      for (const g of groups.values()) {
        const row: Record<string, Value> = {};
        (keys as Keyed[]).forEach((k, i) => (row[k.id] = g.key[i]));
        (aggs as Agg[]).forEach((a, i) => (row[a.id] = aggregate(a, g.given[i], g.rows)));
        yield row;
      }
    },
    format: v => `group${v.attrs.keys.length ? ` by ${named(v.attrs.keys)}` : ''}${v.attrs.aggs.length ? `: ${list(v.attrs.aggs.map((a: Agg) => `${a.id} = ${showAgg(a)}`))}` : ''}`,
  })
  // distinct: the first row for each key, with the key's values as columns
  .op('distinct', {
    args: 1, attrs: { keys: 'any' },
    eval: ([rows]: Rows[], { keys }): Rows => function* () {
      const seen = new Set<string>();
      for (const r of rows()) {
        const vs = values(r, (keys as Keyed[]).map(k => k.expr)), text = keyText(vs);
        if (seen.has(text)) continue;
        seen.add(text);
        yield { ...r, ...Object.fromEntries((keys as Keyed[]).map((k, i) => [k.id, vs[i]])) };
      }
    },
    format: v => `distinct ${named(v.attrs.keys)}`,
  })
  .op('sort', {
    args: 1, attrs: { keys: 'any' },
    eval: ([rows]: Rows[], { keys }): Rows => function* () {
      const all = [...rows()].map(row => ({ row, k: values(row, (keys as SortKey[]).map(k => k.expr)) }));
      const compare = compareKeys(keys);
      for (const { row } of all.sort((a, b) => compare(a.k, b.k))) yield row;
    },
    format: v => `sort by ${showSort(v.attrs.keys)}`,
  })
  // limit: `count` rows after the first `skip`. With `ties`, also the rows after them that are equal in those columns
  .op('limit', {
    args: 1, attrs: { count: 'int', skip: 'int', ties: 'any?' },
    eval: ([rows]: Rows[], { count, skip, ties }): Rows => function* () {
      let n = 0, last = '';
      if (!count) return;
      for (const r of rows()) {
        const key = ties ? keyText(values(r, ties)) : '';
        if (n >= count + skip && key !== last) return;
        n++;
        last = key;
        if (n > skip) yield r;
        if (!ties && n === count + skip) return;
      }
    },
    format: v => `limit ${v.attrs.count}${v.attrs.skip ? ` after ${v.attrs.skip}` : ''}${v.attrs.ties ? ` and all equal in ${list(v.attrs.ties.map((e: Expr) => show(e)))}` : ''}`,
  })
  // seats and take: a limit or a distinct in two halves. `seats` stands before the first question and lets a row
  // through only while it can still matter. `take` stands where the limit was, and uses the seat up.
  .op('seats', {
    args: 1, attrs: { seats: 'any' },
    eval: ([rows]: Rows[], { seats }, run: Run): Rows => function* () {
      const s = seats as Seats;
      for (const r of rows()) if ((run.taken.get(s.id)!.get(keyText(values(r, s.keys.map(k => k.expr)))) ?? 0) < s.count) yield r;
    },
    format: v => showSeats(v.attrs.seats),
  })
  .op('take', {
    args: 1, attrs: { seats: 'any', skip: 'int' },
    eval: ([rows]: Rows[], { seats, skip }, run: Run): Rows => function* () {
      const s = seats as Seats, taken = new Map<string, number>();
      run.taken.set(s.id, taken);
      if (!s.count) return;
      for (const r of rows()) {
        const vs = values(r, s.keys.map(k => k.expr)), text = keyText(vs), n = (taken.get(text) ?? 0) + 1;
        if (n > s.count) continue;
        taken.set(text, n);
        if (n > skip) yield { ...r, ...Object.fromEntries(s.keys.map((k, i) => [k.id, vs[i]])) };
        if (!s.keys.length && n === s.count) return;
      }
    },
    format: v => `take ${v.attrs.seats.id}${v.attrs.skip ? `, without the first ${v.attrs.skip}` : ''}`,
  });

export const showSeats = (s: Seats) => `seats ${s.id}: ${s.count}${s.keys.length ? ` for each ${named(s.keys)}` : ''}`;

export type PlanModule = ModuleOf<typeof plan>;
export type PlanFn = FnOf<typeof plan>;
export type PlanValue = ValueOf<typeof plan>;

export const queryOf = (m: PlanModule): PlanFn => m.fn('query');
export const rootOf = (f: PlanFn): PlanValue => f.entry.terminator!.args[0] as PlanValue;
/** The columns of the result, as expressions over the root's rows. */
export const outputOf = (f: PlanFn): readonly Output[] => f.meta.output as Output[];

/** The columns an operator's rows have. */
export function columnsOf(v: PlanValue): string[] {
  const a = v.attrs;
  switch (v.kind) {
    case 'scan': return a.table.columns.map((c: { name: string }) => `${a.alias}.${c.name}`);
    case 'once': return [];
    case 'join': return [...columnsOf(v.args[0]), ...columnsOf(v.args[1]), ...(a.mark ? [a.mark] : [])];
    case 'group': return [...a.keys, ...a.aggs].map((k: { id: string }) => k.id);
    case 'ask': return [...columnsOf(v.args[0]), a.as];
    case 'distinct': return [...columnsOf(v.args[0]), ...a.keys.map((k: Keyed) => k.id)];
    case 'take': return [...columnsOf(v.args[0]), ...a.seats.keys.map((k: Keyed) => k.id)];
    default: return columnsOf(v.args[0]);
  }
}

/** The result of a plan, computed one row at a time. */
export function runPlan(m: PlanModule, facts: Facts): Value[][] {
  const rows: Rows = m.run('query', [], { ...facts, taken: new Map() } satisfies Run);
  const out = outputOf(queryOf(m)).map(o => o.expr);
  return [...rows()].map(r => values(r, out).map(v => (typeof v === 'number' ? v + 0 : v)));
}

/** The operators as a tree, the root first, each with the place in the SQL text it comes from. */
export function tree(f: PlanFn): { text: string; from: string | null; kind: string }[] {
  const lines: { text: string; from: string | null; kind: string }[] = [];
  const out = outputOf(f);
  lines.push({ text: `give ${list(out.map(o => (show(o.expr) === o.name || show(o.expr).endsWith(`.${o.name}`) ? show(o.expr) : `${show(o.expr)} as ${o.name}`)))}`, from: null, kind: 'give' });
  (function visit(v: PlanValue, before: string, last: boolean): void {
    lines.push({ text: `${before}└ ${plan.ops().get(v.kind).spec.format!(v)}`, from: v.loc?.where ?? null, kind: v.kind });
    const inputs = v.args as readonly PlanValue[];
    inputs.forEach((x, i) => visit(x, before + (last ? '  ' : '│ '), i === inputs.length - 1));
  })(rootOf(f), '', true);
  return lines;
}
