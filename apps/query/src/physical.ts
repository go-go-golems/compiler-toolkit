// physical.ts — the physical IR: executable operators as toolkit ops, and the executor. A physical query has the
// logical one's shape with an algorithm per operator: `seqscan`, `filter`, `project`, `nljoin`, `hashjoin` (equality
// keys, a residual, a build side), `mergejoin` (keys, residual; both inputs sorted on their keys), `hashagg`,
// `sortagg` (input sorted on the grouping), `hashdistinct`, `sort` (a sort the lowering inserts to give an input the
// order its consumer needs is an enforcer), `limit`.
//
// The ops' eval lambdas are the executor. It counts its work in rows touched, the quantities the cost table
// (`cost.ts`) estimates: a scan its rows; a filter, a projection, an aggregate, a DISTINCT their input rows; a sort
// n·⌈log₂ n⌉; a limit its output; the joins per the cost table. `ctx.work` holds the count, also after a QueryError.
//   - A hash or merge join evaluates its computed keys only when both inputs have rows, and a merge join's enforcer
//     sorts run only then: an enforcer sort's eval returns its input unsorted with the order still to establish,
//     and its consumer establishes it (`force`); a merge join forces both sides only when neither is empty.
//   - A residual that can raise is evaluated on every pair first (SQL's AND is strict: a false key does not excuse
//     it).
//   - `hashagg` adds FLOATs in arrival order (a running sum, what a hash table does), and a group again exactly when
//     that sum overflows; `sortagg` adds them exactly.
//     Every other aggregate is exact, as in the reference evaluator.
import { tk } from '@go-go-golems/compiler-toolkit';
import type { FnOf, ModuleOf, ValueOf } from '@go-go-golems/compiler-toolkit';
import { QueryError } from './model.ts';
import type { Agg, Catalog, ColumnId, Database, Expr, Row, SortKey, Type, Value } from './model.ts';
import { aggregateType, canOverflow, canonical, exprType } from './expr.ts';
import { exactSum } from './numerics.ts';
import { scanRows } from './logical.ts';
import { evalExpr, showExpr } from './scalar.ts';
import { order, valuesKey } from './values.ts';

/** What flows between the executor's operators: rows and their columns' types; for an enforcer, the pending order. */
export interface Rel {
  readonly types: ReadonlyMap<ColumnId, Type>;
  readonly rows: readonly Row[];
  /** an enforcer sort's keys, not yet applied */
  readonly pending?: readonly SortKey[];
}
export interface ExecContext {
  readonly catalog: Catalog;
  readonly db: Database;
  work: number;
}
export type JoinKeys = readonly (readonly [Expr, Expr])[];

const typeError = (message: string): never => {
  throw new QueryError('type', message);
};

function sortRows(r: Rel, keys: readonly SortKey[], ctx: ExecContext): Row[] {
  const n = r.rows.length;
  ctx.work += n > 1 ? n * Math.ceil(Math.log2(n)) : 0;
  const keyed = r.rows.map(row => ({ row, k: keys.map(k => evalExpr(k.expr, row, r.types)) }));
  keyed.sort((x, y) => {
    for (let i = 0; i < keys.length; i++) {
      const c = order(x.k[i], y.k[i]);
      if (c) return keys[i].desc ? -c : c;
    }
    return 0;
  });
  return keyed.map(x => x.row);
}
/** A relation with its pending order established. */
function force(r: Rel, ctx: ExecContext): Rel {
  return r.pending ? { types: r.types, rows: sortRows(r, r.pending, ctx) } : r;
}

function aggregateValue(a: Agg, rows: readonly Row[], types: ReadonlyMap<ColumnId, Type>, running: boolean): Value {
  if (a.fn === 'count*') return rows.length;
  const arg = a.arg!;
  let xs = rows.map(r => evalExpr(arg, r, types)).filter(x => x !== null);
  if (a.distinct) xs = [...new Set(xs)];
  if (a.fn === 'count') return xs.length;
  if (!xs.length) return null;
  if (a.fn === 'min' || a.fn === 'max')
    return xs.reduce((best, x) => ((a.fn === 'min' ? order(x, best) < 0 : order(x, best) > 0) ? x : best));
  const numbers = xs as number[],
    floating = exprType(arg, types, typeError) === 'float';
  if (floating && !Number.isFinite(exactSum(numbers.map(Math.abs))))
    throw new QueryError('overflow', 'sum of magnitudes overflows');
  // A running sum can round past Number.MAX_VALUE although the magnitudes' exact sum does not: then the hash
  // aggregate adds the group again exactly, which is finite (|exact sum| <= the magnitudes' sum), rather than
  // return a non-finite SUM or AVG that only this plan would give.
  const inOrder = floating && running ? numbers.reduce((s, x) => s + x) : undefined;
  const sum = inOrder !== undefined && Number.isFinite(inOrder) ? inOrder : exactSum(numbers);
  if (!floating && !Number.isSafeInteger(sum)) throw new QueryError('overflow', 'integer aggregate overflows');
  return a.fn === 'avg' ? sum / numbers.length : sum;
}

function compareKeys(a: readonly Value[], b: readonly Value[]): number {
  for (let i = 0; i < a.length; i++) {
    const c = order(a[i], b[i]);
    if (c) return c;
  }
  return 0;
}

function nestedLoop([l, r]: Rel[], cond: Expr, ctx: ExecContext): Rel {
  const types = new Map([...l.types, ...r.types]);
  ctx.work += l.rows.length * r.rows.length;
  const out: Row[] = [];
  for (const a of l.rows)
    for (const b of r.rows) {
      const row = { ...a, ...b };
      if (evalExpr(cond, row, types) === true) out.push(row);
    }
  return { types, rows: out };
}

function keyJoin(
  kind: 'hashjoin' | 'mergejoin',
  [ls, rs]: Rel[],
  { keys, residual, build }: { keys: JoinKeys; residual?: Expr; build?: 'left' | 'right' },
  ctx: ExecContext,
): Rel {
  let l = ls,
    r = rs;
  if (kind === 'mergejoin' && l.rows.length && r.rows.length) {
    l = force(l, ctx);
    r = force(r, ctx);
  }
  const types = new Map([...l.types, ...r.types]);
  const left = l.rows,
    right = r.rows;
  const out: Row[] = [];
  if (residual && canOverflow(residual)) {
    ctx.work += left.length * right.length;
    for (const a of left) for (const b of right) evalExpr(residual, { ...a, ...b }, types);
  }
  const emit = (a: Row, b: Row) => {
    const row = { ...a, ...b };
    if (!residual || evalExpr(residual, row, types) === true) out.push(row);
  };
  if (kind === 'hashjoin') ctx.work += build === 'left' ? 2 * left.length + right.length : 2 * right.length + left.length;
  else ctx.work += left.length + right.length;
  if (!left.length || !right.length) return { types, rows: out };
  const key = (row: Row, side: 0 | 1) => keys.map(pair => evalExpr(pair[side], row, (side === 0 ? l : r).types));
  if (kind === 'hashjoin') {
    const buildLeft = build === 'left';
    const buckets = new Map<string, Row[]>();
    for (const row of buildLeft ? left : right) {
      const k = key(row, buildLeft ? 0 : 1);
      if (k.includes(null)) continue;
      const s = valuesKey(k),
        bucket = buckets.get(s);
      if (bucket) bucket.push(row);
      else buckets.set(s, [row]);
    }
    for (const row of buildLeft ? right : left) {
      const k = key(row, buildLeft ? 1 : 0);
      if (k.includes(null)) continue;
      for (const hit of buckets.get(valuesKey(k)) ?? []) {
        if (buildLeft) emit(hit, row);
        else emit(row, hit);
      }
    }
  } else {
    const lk = left.map(row => key(row, 0)),
      rk = right.map(row => key(row, 1));
    let i = 0,
      j = 0;
    while (i < lk.length && j < rk.length) {
      const c = compareKeys(lk[i], rk[j]);
      if (c < 0) {
        i++;
        continue;
      }
      if (c > 0) {
        j++;
        continue;
      }
      let endL = i + 1,
        endR = j + 1;
      while (endL < lk.length && !compareKeys(lk[i], lk[endL])) endL++;
      while (endR < rk.length && !compareKeys(rk[j], rk[endR])) endR++;
      if (!lk[i].includes(null)) for (let x = i; x < endL; x++) for (let y = j; y < endR; y++) emit(left[x], right[y]);
      i = endL;
      j = endR;
    }
  }
  ctx.work += out.length;
  return { types, rows: out };
}

function groupBy(kind: 'hashagg' | 'sortagg', r: Rel, group: readonly ColumnId[], aggs: readonly Agg[], ctx: ExecContext): Rel {
  ctx.work += r.rows.length;
  const rows = r.rows;
  const types = new Map<ColumnId, Type>(group.map(g => [g, r.types.get(g) ?? typeError(`unproduced column ${g}`)] as const));
  for (const a of aggs) types.set(a.id, aggregateType(a.fn, a.arg ? exprType(a.arg, r.types, typeError) : 'int'));
  const out: Row[] = [];
  const finish = (members: Row[]) =>
    out.push(
      Object.fromEntries([
        ...group.map(g => [g, members[0][g]]),
        ...aggs.map(a => [a.id, aggregateValue(a, members, r.types, kind === 'hashagg')]),
      ]),
    );
  if (!group.length) finish([...rows]);
  else if (kind === 'sortagg') {
    let start = 0;
    while (start < rows.length) {
      let end = start + 1;
      while (end < rows.length && group.every(g => rows[start][g] === rows[end][g])) end++;
      finish(rows.slice(start, end));
      start = end;
    }
  } else {
    const groups = new Map<string, Row[]>();
    for (const row of rows) {
      const k = valuesKey(group.map(g => row[g])),
        members = groups.get(k);
      if (members) members.push(row);
      else groups.set(k, [row]);
    }
    for (const members of groups.values()) finish(members);
  }
  return { types, rows: out };
}

const list = (xs: readonly unknown[]) => xs.join(', ');
const ref = (v: { args: readonly { ref: string }[] }) => list(v.args.map(a => a.ref));
const showKeys = (keys: JoinKeys) => list(keys.map(([a, b]) => `${showExpr(a)} = ${showExpr(b)}`));
const showAggs = (aggs: readonly Agg[]) =>
  list(aggs.map(a => `${a.id} = ${a.fn === 'count*' ? 'count' : a.fn}(${a.distinct ? 'DISTINCT ' : ''}${a.arg ? showExpr(a.arg) : '*'})`));
const residualText = (r?: Expr) => (r ? ` residual ${showExpr(r)}` : '');

/** The physical IR. */
export const Physical = tk
  .ir('q1.physical')
  .use(tk.frag.cfg)
  .op('seqscan', {
    attrs: { table: 'str', alias: 'str', columns: 'any' },
    eval: (_, { table, alias, columns }, ctx: ExecContext): Rel => {
      const out = scanRows(ctx.catalog, ctx.db, table, alias, columns);
      ctx.work += out.rows.length;
      return out;
    },
    format: v => `seqscan ${v.attrs.table} AS ${v.attrs.alias} (${list(v.attrs.columns)})`,
  })
  .op('filter', {
    args: 1,
    attrs: { pred: 'any' },
    eval: ([input], { pred }, ctx: ExecContext): Rel => {
      const r = force(input, ctx);
      ctx.work += r.rows.length;
      return { types: r.types, rows: r.rows.filter(row => evalExpr(pred, row, r.types) === true) };
    },
    format: v => `filter ${ref(v)} where ${showExpr(v.attrs.pred)}`,
  })
  .op('project', {
    args: 1,
    attrs: { exprs: 'any' },
    eval: ([input], { exprs }, ctx: ExecContext): Rel => {
      const r = force(input, ctx);
      ctx.work += r.rows.length;
      const xs = exprs as { id: ColumnId; expr: Expr }[];
      return {
        types: new Map(xs.map(x => [x.id, exprType(x.expr, r.types, typeError)] as const)),
        rows: r.rows.map(row => Object.fromEntries(xs.map(x => [x.id, evalExpr(x.expr, row, r.types)]))),
      };
    },
    format: v => `project ${ref(v)}: ${list(v.attrs.exprs.map((x: { id: string; expr: Expr }) => `${x.id} ← ${showExpr(x.expr)}`))}`,
  })
  .op('nljoin', {
    args: 2,
    attrs: { cond: 'any' },
    eval: (args, { cond }, ctx: ExecContext) => nestedLoop(args.map(a => force(a, ctx)), cond, ctx),
    format: v => `nljoin ${ref(v)} on ${showExpr(v.attrs.cond)}`,
  })
  .op('hashjoin', {
    args: 2,
    attrs: { keys: 'any', residual: 'any?', build: 'str' },
    eval: (args, attrs, ctx: ExecContext) => keyJoin('hashjoin', args.map(a => force(a, ctx)), attrs as any, ctx),
    format: v => `hashjoin ${ref(v)} build ${v.attrs.build} keys ${showKeys(v.attrs.keys)}${residualText(v.attrs.residual)}`,
  })
  .op('mergejoin', {
    args: 2,
    attrs: { keys: 'any', residual: 'any?' },
    eval: (args, attrs, ctx: ExecContext) => keyJoin('mergejoin', args, attrs as any, ctx),
    format: v => `mergejoin ${ref(v)} keys ${showKeys(v.attrs.keys)}${residualText(v.attrs.residual)}`,
  })
  .op('hashagg', {
    args: 1,
    attrs: { group: 'any', aggs: 'any' },
    eval: ([input], { group, aggs }, ctx: ExecContext) => groupBy('hashagg', force(input, ctx), group, aggs, ctx),
    format: v => `hashagg ${ref(v)} group (${list(v.attrs.group)}): ${showAggs(v.attrs.aggs)}`,
  })
  .op('sortagg', {
    args: 1,
    attrs: { group: 'any', aggs: 'any' },
    eval: ([input], { group, aggs }, ctx: ExecContext) => groupBy('sortagg', force(input, ctx), group, aggs, ctx),
    format: v => `sortagg ${ref(v)} group (${list(v.attrs.group)}): ${showAggs(v.attrs.aggs)}`,
  })
  .op('hashdistinct', {
    args: 1,
    eval: ([input], _, ctx: ExecContext): Rel => {
      const r = force(input, ctx);
      ctx.work += r.rows.length;
      const seen = new Set<string>(),
        cols = [...r.types.keys()];
      return {
        types: r.types,
        rows: r.rows.filter(row => {
          const k = valuesKey(cols.map(c => row[c]));
          return !seen.has(k) && !!seen.add(k);
        }),
      };
    },
    format: v => `hashdistinct ${ref(v)}`,
  })
  .op('sort', {
    args: 1,
    attrs: { keys: 'any', enforcer: 'any?' },
    eval: ([input], { keys, enforcer }, ctx: ExecContext): Rel => {
      const r = force(input, ctx);
      return enforcer ? { ...r, pending: keys } : { types: r.types, rows: sortRows(r, keys, ctx) };
    },
    format: v =>
      `sort ${ref(v)}${v.attrs.enforcer ? ' (enforcer)' : ''} by ${list(v.attrs.keys.map((k: SortKey) => `${showExpr(k.expr)} ${k.desc ? 'DESC' : 'ASC'}`))}`,
  })
  .op('limit', {
    args: 1,
    attrs: { count: 'int' },
    eval: ([input], { count }, ctx: ExecContext): Rel => {
      const r = force(input, ctx);
      const rows = r.rows.slice(0, count);
      ctx.work += rows.length;
      return { types: r.types, rows };
    },
    format: v => `limit ${ref(v)} ${v.attrs.count}`,
  });

export type PhysicalModule = ModuleOf<typeof Physical>;
export type PhysicalFn = FnOf<typeof Physical>;
export type PhysicalValue = ValueOf<typeof Physical>;

/** The executor's answer: the rows and the work. */
export interface Execution {
  readonly rows: readonly Row[];
  readonly work: number;
}

/**
 * Execute a query of a physical module on a database. A QueryError is raised as the reference evaluator raises it;
 * `onError` gets the work counted until then.
 */
export function execute(mod: PhysicalModule, query: string, db: Database, onError?: (work: number) => void): Execution {
  const ctx: ExecContext = { catalog: mod.meta.catalog, db, work: 0 };
  try {
    const out: Rel = force(mod.run(query, [], ctx), ctx);
    return { rows: out.rows, work: ctx.work };
  } catch (e) {
    if (e instanceof QueryError) onError?.(ctx.work);
    throw e;
  }
}

// ---------- orders ----------

/** Whether an operator's output is sorted ascending on `keys` (a prefix of its order). */
export function hasOrder(v: PhysicalValue, keys: readonly Expr[]): boolean {
  if (!keys.length) return true;
  const a = v.attrs;
  const matches = (available: readonly Expr[]) => keys.every((e, i) => available[i] && canonical(e) === canonical(available[i]));
  switch (v.kind) {
    case 'sort':
      return keys.every((_, i) => a.keys[i] && !a.keys[i].desc) && matches(a.keys.map((k: SortKey) => k.expr));
    case 'sortagg':
      return matches(groupKeys(a.group));
    case 'mergejoin':
      return keys.every((e, i) => a.keys[i]?.some((k: Expr) => canonical(k) === canonical(e)));
    case 'filter':
    case 'limit':
    case 'hashdistinct':
      return hasOrder(v.args[0], keys);
    case 'project': {
      const source: Expr[] = [];
      for (const key of keys) {
        if (key.kind !== 'col') return false;
        const projection = a.exprs.find((x: { id: string }) => x.id === key.id);
        if (!projection) return false;
        source.push(projection.expr);
      }
      return hasOrder(v.args[0], source);
    }
    default:
      return false;
  }
}
export const groupKeys = (ids: readonly string[]): Expr[] => ids.map(id => ({ kind: 'col', id }));
