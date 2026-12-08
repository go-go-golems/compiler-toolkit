// generate.ts — databases for testing a query against the reference evaluator, and a sample database for counting
// work. Values come from small pools per column, so that joins match and predicates split rows both ways:
//   - a column's pool holds a few values of its type and the constants the module's queries compare it with (each
//     number with its neighbours ±1); columns compared with each other share one pool (union-find);
//   - a nullable column is NULL with probability `nullRate` (0.2); a declared key is unique and not null;
//   - FLOAT pools hold values whose sum depends on the order of addition (1e16, 1, -1e16, 0.1) and -0.
// `databases` draws from a seeded generator, so a counterexample reruns from its seed: database 0 has every table
// empty, database 1 one row per table, the others 0 to `maxRows` (6) rows per table. `exhaustiveDatabases` lists
// every database with at most one row per table over smaller pools, NULL included. `sampleDatabase` has the
// catalog's row counts and roughly its statistics.
import type { Catalog, Column, ColumnType, Database, Expr, Table, Value } from './model.ts';
import { operands } from './expr.ts';
import { catalogOf } from './logical.ts';
import type { LogicalModule } from './logical.ts';

/** A small deterministic generator (mulberry32): a seed gives the same sequence everywhere. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface GenerateOptions {
  readonly maxRows?: number;
  readonly nullRate?: number;
}

/** Base values per type: random databases, and the smaller set exhaustive enumeration uses. */
const BASE: Readonly<Record<ColumnType, readonly Value[]>> = {
  int: [0, 1, 2],
  float: [0, -0, 0.1, 1, 1e16, -1e16],
  string: ['a', 'b'],
  bool: [false, true],
};
const SMALL: Readonly<Record<ColumnType, readonly Value[]>> = {
  int: [0, 1],
  float: [0, 1],
  string: ['a'],
  bool: [false, true],
};

/**
 * The catalog's tables in name order, and a query's operators in id order (`n1`, `n10`, `n2`, …): the order in which
 * the generators draw, so that a seed names the same databases as in the workbench, whose artifacts keep their
 * records' keys sorted.
 */
const tablesOf = (catalog: Catalog): Table[] => Object.values(catalog.tables).sort((a, b) => (a.name < b.name ? -1 : 1));
const byId = <V extends { name: string | null }>(vs: readonly V[]): V[] =>
  [...vs].sort((a, b) => (a.name! < b.name! ? -1 : a.name! > b.name! ? 1 : 0));

/** Values in first-seen order, distinct under Object.is (so -0 and 0 both stay in a FLOAT pool). */
function distinct(values: readonly Value[]): Value[] {
  const out: Value[] = [];
  for (const v of values) if (!out.some(x => Object.is(x, v))) out.push(v);
  return out;
}
function fits(type: ColumnType, v: Value): boolean {
  return type === 'int'
    ? Number.isSafeInteger(v)
    : type === 'float'
      ? typeof v === 'number'
      : type === 'string'
        ? typeof v === 'string'
        : typeof v === 'boolean';
}
const subexprs = (e: Expr): Expr[] => [e, ...operands(e).flatMap(subexprs)];

/** The expressions a plan operator carries. */
function exprsOf(v: { kind: string; attrs: Record<string, any> }): Expr[] {
  const a = v.attrs;
  switch (v.kind) {
    case 'select':
      return [a.pred];
    case 'join':
      return [a.cond];
    case 'project':
      return a.exprs.map((x: { expr: Expr }) => x.expr);
    case 'aggregate':
      return a.aggs.flatMap((g: { arg?: Expr }) => (g.arg ? [g.arg] : []));
    case 'sort':
      return a.keys.map((k: { expr: Expr }) => k.expr);
    default:
      return [];
  }
}

/**
 * The pool of every `table.column` of the module's catalog: the base values of its type, the constants it is compared
 * with (numbers with ±1), shared with every column it is compared with, restricted to its type.
 */
export function pools(
  m: LogicalModule,
  base: Readonly<Record<ColumnType, readonly Value[]>> = BASE,
  queries = m.fns,
): ReadonlyMap<string, readonly Value[]> {
  const catalog = catalogOf(m);
  const columns = new Map<string, Column>();
  for (const t of tablesOf(catalog)) for (const c of t.columns) columns.set(`${t.name}.${c.name}`, c);
  const parent = new Map([...columns.keys()].map(k => [k, k]));
  const find = (k: string): string => (parent.get(k) === k ? k : find(parent.get(k)!));
  const constants = new Map<string, Value[]>([...columns.keys()].map(k => [k, []]));
  for (const q of queries) {
    const alias = new Map<string, string>();
    for (const v of q.values('scan')) alias.set(v.alias, v.table);
    // `alias.column` of a scan as `table.column`; a computed column id names no table column
    const ref = (e: Expr): string | undefined => {
      if (e.kind !== 'col') return undefined;
      const dot = e.id.indexOf('.');
      const k = `${alias.get(e.id.slice(0, dot))}.${e.id.slice(dot + 1)}`;
      return columns.has(k) ? k : undefined;
    };
    for (const e of byId(q.values().filter(v => v.name !== null)).flatMap(exprsOf).flatMap(subexprs)) {
      if (e.kind !== 'cmp') continue;
      const [a, b] = e.args.map(ref);
      if (a && b) parent.set(find(a), find(b));
      for (const [col, other] of [
        [a, e.args[1]],
        [b, e.args[0]],
      ] as const)
        if (col && other.kind === 'lit' && other.value !== null) {
          const c = other.value;
          constants
            .get(col)!
            .push(
              ...(typeof c === 'number'
                ? Number.isSafeInteger(c)
                  ? [c - 1, c, c + 1]
                  : [Math.floor(c), c, Math.ceil(c), c - 1, c + 1]
                : [c]),
            );
        }
    }
  }
  const shared = new Map<string, Value[]>();
  for (const [k, c] of columns) {
    const root = find(k);
    shared.set(root, [...(shared.get(root) ?? []), ...base[c.type], ...constants.get(k)!]);
  }
  return new Map([...columns].map(([k, c]) => [k, distinct(shared.get(find(k))!.filter(v => fits(c.type, v)))] as const));
}

/** A key column's pool, extended with fresh values of its type to at least `size` values (a BOOL key is not). */
function keyPool(pool: readonly Value[], type: ColumnType, size: number): readonly Value[] {
  const out = [...pool];
  for (let i = 0; out.length < size && type !== 'bool'; i++) {
    const fresh: Value = type === 'string' ? `k${i}` : 3 + i;
    if (!out.some(x => x === fresh)) out.push(fresh);
  }
  return out;
}

/** `count` random databases for the module's catalog, drawn from `random`. */
export function databases(m: LogicalModule, random: () => number, count: number, options: GenerateOptions = {}): Database[] {
  const maxRows = options.maxRows ?? 6,
    nullRate = options.nullRate ?? 0.2;
  const p = pools(m);
  const tables = tablesOf(catalogOf(m)).map(t => {
    const key = new Set(t.key ?? []);
    return {
      t,
      key,
      pools: t.columns.map(c => {
        const pool = p.get(`${t.name}.${c.name}`)!;
        return key.has(c.name) ? keyPool(pool, c.type, 2 * maxRows) : pool;
      }),
    };
  });
  const pick = (pool: readonly Value[]) => pool[Math.floor(random() * pool.length)];
  const out: Database[] = [];
  for (let i = 0; i < count; i++) {
    const db: Record<string, Value[][]> = {};
    for (const { t, key, pools } of tables) {
      const size = i === 0 ? 0 : i === 1 ? 1 : Math.floor(random() * (maxRows + 1));
      const rows: Value[][] = [],
        keys = new Set<string>();
      for (let r = 0; r < size; r++) {
        const row = t.columns.map((c, j) => (c.nullable && !key.has(c.name) && random() < nullRate ? null : pick(pools[j])));
        if (key.size) {
          const at = t.columns.flatMap((c, j) => (key.has(c.name) ? [j] : []));
          const keyOf = () => JSON.stringify(at.map(j => row[j]));
          // redraw a duplicate key up to 8 times; then drop the row
          for (let tries = 0; keys.has(keyOf()) && tries < 8; tries++) for (const j of at) row[j] = pick(pools[j]);
          if (keys.has(keyOf())) continue;
          keys.add(keyOf());
        }
        rows.push(row);
      }
      db[t.name] = rows;
    }
    out.push(db);
  }
  return out;
}

/**
 * Every database for the tables one query reads (the others empty) with at most one row per table, over the smaller pools (`SMALL` and
 * the query's constants, with NULL in a nullable column that is not part of a key). Refused above `limit` databases.
 */
export function exhaustiveDatabases(m: LogicalModule, query: string, limit = 100_000): Database[] {
  const q = m.fn(query);
  const p = pools(m, SMALL, [q]);
  const catalog = catalogOf(m);
  const tables = [...new Set(q.values('scan').map(v => v.table))];
  const choices = tables.map(name => {
    const t = catalog.tables[name];
    const key = new Set(t.key ?? []);
    const columnPools = t.columns.map(c => {
      const pool = p.get(`${t.name}.${c.name}`)!;
      return c.nullable && !key.has(c.name) ? [...pool, null] : pool;
    });
    let rows: (readonly Value[])[] = [[]];
    for (const pool of columnPools) {
      rows = rows.flatMap(r => pool.map(v => [...r, v]));
      if (rows.length > limit) throw new Error(`exhaustive databases: table ${t.name} alone exceeds ${limit}`);
    }
    return { name: t.name, options: [[], ...rows.map(r => [r])] as (readonly (readonly Value[])[])[] };
  });
  const total = choices.reduce((n, c) => n * c.options.length, 1);
  if (total > limit) throw new Error(`exhaustive databases: ${total} exceed the limit ${limit}`);
  const out: Database[] = [];
  for (let i = 0; i < total; i++) {
    // the tables the query does not read are empty
    const db: Record<string, readonly (readonly Value[])[]> = Object.fromEntries(Object.keys(catalog.tables).map(t => [t, []]));
    let k = i;
    for (const c of choices) {
      db[c.name] = c.options[k % c.options.length];
      k = Math.floor(k / c.options.length);
    }
    out.push(db);
  }
  return out;
}

/** One synthetic database with the catalog's row counts and approximately uniform column frequencies. */
export function sampleDatabase(m: LogicalModule, random: () => number): Database {
  const shared = pools(m);
  return Object.fromEntries(
    tablesOf(catalogOf(m)).map(table => {
      const { rows, ndv, nulls, range } = table.stats;
      const domains = table.columns.map(column => {
        const key = table.key?.includes(column.name) ?? false;
        const distinct = Math.max(1, Math.min(rows, ndv[column.name]));
        const bounds = range[column.name];
        let low = bounds?.[0] ?? 0;
        let high = bounds?.[1] ?? distinct - 1;
        if (column.type === 'int') {
          low = Math.max(Number.MIN_SAFE_INTEGER, Math.ceil(low));
          high = Math.min(Number.MAX_SAFE_INTEGER, Math.floor(high));
          if (low > high) low = high = 0;
        }
        const strings = shared.get(`${table.name}.${column.name}`)!.filter((v): v is string => typeof v === 'string');
        const literals = [...strings.filter(v => v !== 'a' && v !== 'b'), ...strings.filter(v => v === 'a' || v === 'b')];
        let prefix = 'value ';
        while (strings.some(v => v.startsWith(prefix))) prefix += '_';
        const size =
          column.type === 'bool'
            ? Math.min(2, distinct)
            : column.type === 'int'
              ? Math.max(1, Math.min(distinct, high - low + 1))
              : column.type === 'float' && low === high
                ? 1
                : distinct;
        return { column, key, size, low, high, literals, prefix, offset: 0 };
      });
      const keys = domains.filter(domain => domain.key);
      const capacity = () => keys.reduce((size, domain) => size * domain.size, 1);
      // Statistics are estimates: a non-Boolean key whose distinct counts cannot encode the row count is widened.
      if (keys.length && capacity() < rows) {
        const expandable = keys.find(domain => domain.column.type !== 'bool');
        if (expandable) {
          const others = capacity() / expandable.size;
          expandable.size = Math.ceil(rows / others);
          expandable.low = 0;
          expandable.high = expandable.size - 1;
        } else for (const domain of keys) domain.size = 2;
      }
      for (const domain of keys.slice(1)) domain.offset = Math.floor(random() * domain.size);
      const count = keys.length ? Math.min(rows, capacity()) : rows;
      const data: Value[][] = [];
      for (let row = 0; row < count; row++) {
        let keyStride = 1;
        data.push(
          domains.map(({ column, key, size, low, high, literals, prefix, offset }) => {
            if (column.nullable && random() < nulls[column.name]) return null;
            // adding the row ordinal to each higher mixed-radix digit spreads composite keys and stays injective
            let index: number;
            if (key) {
              index = (Math.floor(row / keyStride) + (row % keyStride) + offset) % size;
              keyStride *= size;
            } else index = Math.floor(random() * size);
            if (column.type === 'bool') return index === 0;
            if (column.type === 'string') return literals[index] ?? `${prefix}${index}`;
            const fraction = size === 1 ? 0 : index / (size - 1);
            if (column.type === 'int') return low + (high - low === size - 1 ? index : Math.floor(fraction * (high - low)));
            return low * (1 - fraction) + high * fraction;
          }),
        );
      }
      return [table.name, data];
    }),
  );
}
