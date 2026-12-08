// logical.ts — the logical IR: relational operators as toolkit ops, and their meaning. A query is a function of a
// module with one block; its operators are values in that block, each naming its inputs as arguments, and the root
// is returned. Value names are the plan's node ids (`n1`, `n4.1`); the catalog is `module.meta.catalog`, and a
// query's output columns and order are `fn.meta` (QueryMeta).
//
// The ops' eval lambdas are the reference evaluator: `module.run(query, [], ctx)` computes a query's result the most
// direct way (a join is a nested loop, a grouping a partition by the grouping values), so that it can be read against
// SQL's bag semantics. It is the meaning of a query and the oracle every other stage is tested against.
//   - Types are static: each relation carries its columns' types, so an INT result outside the safe integers raises
//     QueryError('overflow') and a FLOAT one does not; a FLOAT result that is not finite raises too.
//   - Errors are strict: an operator evaluates its expressions on every row (or pair) it is defined on, and every
//     argument of AND and OR, so whether a query raises does not depend on evaluation order.
//   - SUM and AVG are exactly rounded (`exactSum`), so the result does not depend on the order of rows. For a FLOAT
//     SUM or AVG the evaluation also gives a bound: every summation order lies within it, which is what a comparison
//     against an executor that adds in arrival order uses. A bounded column read by anything but a plain column
//     reference above its aggregate, or a sort the bounds cannot decide, makes the bounds no claim (`claim: false`).
import { tk } from '@go-go-golems/compiler-toolkit';
import type { FnOf, ModuleOf, ValueOf } from '@go-go-golems/compiler-toolkit';
import { QueryError } from './model.ts';
import type { Agg, Catalog, ColumnId, Database, Expr, QueryMeta, Row, SortKey, Type, Value } from './model.ts';
import { aggregateType, exprType, readsAny } from './expr.ts';
import { BINARY64, exactSum, sumBound } from './numerics.ts';
import { evalExpr, showExpr } from './scalar.ts';
import { order, truth, valuesKey } from './values.ts';

/** What flows between the reference evaluator's operators: rows, their columns' types, and the bounded columns. */
export interface Relation {
  readonly types: ReadonlyMap<ColumnId, Type>;
  readonly bounded: ReadonlySet<ColumnId>;
  readonly rows: readonly Row[];
}
type Bounds = Readonly<Record<ColumnId, number>>;
/** The run context of the reference evaluator. */
export interface EvalContext {
  readonly catalog: Catalog;
  readonly db: Database;
  /** the bound of each bounded column of a row */
  readonly bounds: Map<Row, Bounds>;
  /** whether the bounds decide a comparison of this result */
  claim: boolean;
}

const typeError = (message: string): never => {
  throw new QueryError('type', message);
};
const list = (xs: readonly unknown[]) => xs.join(', ');

/** A scan's rows from the database, its columns named `alias.column`. */
export function scanRows(catalog: Catalog, db: Database, table: string, alias: string, columns: readonly string[]) {
  const t = catalog.tables[table],
    rows = db[table];
  if (!rows) throw new Error(`database has no table ${table}`);
  const at = columns.map(c => t.columns.findIndex(x => x.name === c));
  const types = new Map(columns.map(c => [`${alias}.${c}`, t.columns.find(x => x.name === c)!.type] as const));
  return {
    types: types as ReadonlyMap<ColumnId, Type>,
    rows: rows.map((r): Row => Object.fromEntries(columns.map((c, i) => [`${alias}.${c}`, r[at[i]]]))),
  };
}

/** The output types of an aggregate over input columns `types`. */
export function aggregateTypes(group: readonly ColumnId[], aggs: readonly Agg[], types: ReadonlyMap<ColumnId, Type>) {
  const out = new Map<ColumnId, Type>(group.map(g => [g, types.get(g) ?? typeError(`unproduced column ${g}`)] as const));
  for (const a of aggs) out.set(a.id, aggregateType(a.fn, a.arg ? exprType(a.arg, types, typeError) : 'int'));
  return out;
}

/** SUM or AVG of non-null numbers: the exact value (overflow decided on it) and, for FLOAT, its bound. */
function total(fn: 'sum' | 'avg', xs: number[], type: Type): { v: number; bound?: number } {
  const s = exactSum(xs),
    m = exactSum(xs.map(Math.abs));
  if (type === 'float' ? !Number.isFinite(m) : !Number.isSafeInteger(s))
    throw new QueryError('overflow', `${fn} of ${xs.length} values overflows`);
  const { u, eta } = BINARY64,
    n = xs.length;
  const bSum = sumBound(n, m, 0) + u * Math.abs(s);
  if (fn === 'sum') return type === 'float' ? { v: s, bound: bSum } : { v: s };
  const a = s / n;
  return type === 'float' ? { v: a, bound: (bSum / n + 2 * u * Math.abs(a) + 2 * eta) / (1 - u) } : { v: a };
}

function select([r]: Relation[], pred: Expr, ctx: EvalContext): Relation {
  if (readsAny(pred, r.bounded)) ctx.claim = false;
  return { ...r, rows: r.rows.filter(row => truth(evalExpr(pred, row, r.types)) === 'true') };
}

function project([r]: Relation[], exprs: readonly { id: ColumnId; expr: Expr }[], ctx: EvalContext): Relation {
  for (const x of exprs) if (x.expr.kind !== 'col' && readsAny(x.expr, r.bounded)) ctx.claim = false;
  const types = new Map(exprs.map(x => [x.id, exprType(x.expr, r.types, typeError)] as const));
  const bounded = new Set(exprs.filter(x => x.expr.kind === 'col' && r.bounded.has(x.expr.id)).map(x => x.id));
  const rows = r.rows.map(row => {
    const out: Row = Object.fromEntries(exprs.map(x => [x.id, evalExpr(x.expr, row, r.types)]));
    const b = ctx.bounds.get(row);
    if (b) {
      const carried = exprs.filter(x => x.expr.kind === 'col' && x.expr.id in b);
      if (carried.length) ctx.bounds.set(out, Object.fromEntries(carried.map(x => [x.id, b[(x.expr as { id: string }).id]])));
    }
    return out;
  });
  return { types, bounded, rows };
}

function join([l, r]: Relation[], cond: Expr, ctx: EvalContext): Relation {
  const types = new Map([...l.types, ...r.types]);
  const bounded = new Set([...l.bounded, ...r.bounded]);
  if (readsAny(cond, bounded)) ctx.claim = false;
  const rows: Row[] = [];
  for (const a of l.rows)
    for (const b of r.rows) {
      const row = { ...a, ...b };
      if (truth(evalExpr(cond, row, types)) !== 'true') continue;
      const ba = ctx.bounds.get(a),
        bb = ctx.bounds.get(b);
      if (ba || bb) ctx.bounds.set(row, { ...ba, ...bb });
      rows.push(row);
    }
  return { types, bounded, rows };
}

function aggregate([r]: Relation[], group: readonly ColumnId[], aggs: readonly Agg[], ctx: EvalContext): Relation {
  if (group.some(g => r.bounded.has(g)) || aggs.some(a => a.arg && readsAny(a.arg, r.bounded))) ctx.claim = false;
  const types = aggregateTypes(group, aggs, r.types);
  const bounded = new Set<ColumnId>();
  for (const a of aggs)
    if ((a.fn === 'sum' || a.fn === 'avg') && exprType(a.arg!, r.types, typeError) === 'float') bounded.add(a.id);
  const groups = new Map<string, Row[]>();
  for (const row of r.rows) {
    const key = valuesKey(group.map(g => row[g]));
    (groups.get(key) ?? groups.set(key, []).get(key)!).push(row);
  }
  if (group.length === 0 && groups.size === 0) groups.set('[]', []);
  const rows: Row[] = [];
  for (const members of groups.values()) {
    const row: Record<ColumnId, Value> = {};
    const b: Record<ColumnId, number> = {};
    for (const g of group) row[g] = members[0][g];
    for (const a of aggs) {
      if (a.fn === 'count*') {
        row[a.id] = members.length;
        continue;
      }
      let xs = members.map(m => evalExpr(a.arg!, m, r.types)).filter((v): v is Exclude<Value, null> => v !== null);
      if (a.distinct) xs = [...new Set(xs)];
      if (a.fn === 'count') row[a.id] = xs.length;
      else if (xs.length === 0) row[a.id] = null;
      else if (a.fn === 'min' || a.fn === 'max') row[a.id] = xs.reduce((m, x) => (order(x, m) < 0 === (a.fn === 'min') ? x : m));
      else {
        const t = total(a.fn, xs as number[], exprType(a.arg!, r.types, typeError));
        row[a.id] = t.v;
        if (t.bound !== undefined) b[a.id] = t.bound;
      }
    }
    if (Object.keys(b).length) ctx.bounds.set(row, b);
    rows.push(row);
  }
  return { types, bounded, rows };
}

function distinct([r]: Relation[], ctx: EvalContext): Relation {
  if (r.bounded.size) ctx.claim = false;
  const seen = new Set<string>();
  const rows = r.rows.filter(row => {
    const key = valuesKey(
      Object.keys(row)
        .sort()
        .map(k => row[k]),
    );
    return !seen.has(key) && !!seen.add(key);
  });
  return { ...r, rows };
}

function sort([r]: Relation[], keys: readonly SortKey[], ctx: EvalContext): Relation {
  const keyed = r.rows.map(row => ({ row, k: keys.map(k => evalExpr(k.expr, row, r.types)) }));
  keyed.sort((x, y) => {
    for (let i = 0; i < keys.length; i++) {
      const c = order(x.k[i], y.k[i]);
      if (c !== 0) return keys[i].desc ? -c : c;
    }
    return 0;
  });
  // whether every summation order within the bounds sorts two adjacent rows the same way
  const decided = (x: (typeof keyed)[number], y: (typeof keyed)[number]): boolean => {
    for (let i = 0; i < keys.length; i++) {
      const e = keys[i].expr,
        a = x.k[i],
        b = y.k[i];
      if (!readsAny(e, r.bounded)) {
        if (order(a, b) !== 0) return true;
        continue;
      }
      // whether a FLOAT aggregate is NULL does not depend on summation order
      if (a === null || b === null) {
        if (a !== b) return true;
        continue;
      }
      if (e.kind !== 'col') return false;
      const ea = ctx.bounds.get(x.row)?.[e.id] ?? Infinity,
        eb = ctx.bounds.get(y.row)?.[e.id] ?? Infinity;
      return Math.abs((a as number) - (b as number)) > ea + eb;
    }
    return true;
  };
  if (keys.some(k => readsAny(k.expr, r.bounded)))
    for (let j = 1; j < keyed.length && ctx.claim; j++) ctx.claim = decided(keyed[j - 1], keyed[j]);
  return { ...r, rows: keyed.map(x => x.row) };
}

const showKeys = (keys: readonly SortKey[]) => list(keys.map(k => `${showExpr(k.expr)} ${k.desc ? 'DESC' : 'ASC'}`));
const showAggs = (aggs: readonly Agg[]) =>
  list(aggs.map(a => `${a.id} = ${a.fn === 'count*' ? 'count' : a.fn}(${a.distinct ? 'DISTINCT ' : ''}${a.arg ? showExpr(a.arg) : '*'})`));
const ref = (v: { args: readonly { ref: string }[] }) => list(v.args.map(a => a.ref));

/** The logical IR. `format` prints each op for the toolkit's own listing (`module.print()`). */
export const Logical = tk
  .ir('q1.logical')
  .use(tk.frag.cfg)
  .op('scan', {
    attrs: { table: 'str', alias: 'str', columns: 'any' },
    eval: (_, { table, alias, columns }, ctx: EvalContext): Relation => ({
      ...scanRows(ctx.catalog, ctx.db, table, alias, columns),
      bounded: new Set(),
    }),
    format: v => `scan ${v.attrs.table} AS ${v.attrs.alias} (${list(v.attrs.columns)})`,
  })
  .op('select', {
    args: 1,
    attrs: { pred: 'any' },
    eval: (args, { pred }, ctx) => select(args, pred, ctx),
    format: v => `select ${ref(v)} where ${showExpr(v.attrs.pred)}`,
  })
  .op('project', {
    args: 1,
    attrs: { exprs: 'any' },
    eval: (args, { exprs }, ctx) => project(args, exprs, ctx),
    format: v => `project ${ref(v)}: ${list(v.attrs.exprs.map((x: { id: string; expr: Expr }) => `${x.id} ← ${showExpr(x.expr)}`))}`,
  })
  .op('join', {
    args: 2,
    attrs: { cond: 'any' },
    eval: (args, { cond }, ctx) => join(args, cond, ctx),
    format: v => `join ${ref(v)} on ${showExpr(v.attrs.cond)}`,
  })
  .op('aggregate', {
    args: 1,
    attrs: { group: 'any', aggs: 'any' },
    eval: (args, { group, aggs }, ctx) => aggregate(args, group, aggs, ctx),
    format: v => `aggregate ${ref(v)} group (${list(v.attrs.group)}): ${showAggs(v.attrs.aggs)}`,
  })
  .op('distinct', { args: 1, eval: (args, _, ctx) => distinct(args, ctx), format: v => `distinct ${ref(v)}` })
  .op('sort', {
    args: 1,
    attrs: { keys: 'any' },
    eval: (args, { keys }, ctx) => sort(args, keys, ctx),
    format: v => `sort ${ref(v)} by ${showKeys(v.attrs.keys)}`,
  })
  .op('limit', {
    args: 1,
    attrs: { count: 'int' },
    eval: ([r]: Relation[], { count }): Relation => ({ ...r, rows: r.rows.slice(0, count) }),
    format: v => `limit ${ref(v)} ${v.attrs.count}`,
  });

export type LogicalModule = ModuleOf<typeof Logical>;
export type LogicalFn = FnOf<typeof Logical>;
export type LogicalValue = ValueOf<typeof Logical>;

/** A query function's output and order. */
export const metaOf = (fn: { meta: Record<string, any> }): QueryMeta => fn.meta as unknown as QueryMeta;
/** The catalog of a module. */
export const catalogOf = (m: { meta: Record<string, any> }): Catalog => m.meta.catalog as Catalog;
/** A query's root operator: the value its function returns. */
export function rootOf<V>(fn: { entry: { terminator: { args: readonly unknown[] } | null } }): V {
  return fn.entry.terminator!.args[0] as V;
}

/** The reference evaluator's answer: the rows, and the bounds of the FLOAT aggregates in them. */
export interface Evaluation {
  readonly rows: readonly Row[];
  /** the columns of the result that carry a bound: FLOAT SUM and AVG aggregates, passed up by column references */
  readonly bounded: ReadonlySet<ColumnId>;
  /** the bound of each bounded column of a row */
  bound(row: Row): Bounds | undefined;
  /** whether the bounds decide a comparison of this result (else such a comparison is inconclusive) */
  readonly claim: boolean;
}

/** The reference result of a query of a logical module on a database. Raises QueryError on overflow. */
export function evaluate(mod: LogicalModule, query: string, db: Database): Evaluation {
  const ctx: EvalContext = { catalog: catalogOf(mod), db, bounds: new Map(), claim: true };
  const out: Relation = mod.run(query, [], ctx);
  return { rows: out.rows, bounded: out.bounded, bound: row => ctx.bounds.get(row), claim: ctx.claim };
}
