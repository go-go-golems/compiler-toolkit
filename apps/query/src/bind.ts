// bind.ts — the binder: a syntax tree to a logical module. It resolves names (tables, aliases, columns, output
// columns in ORDER BY), types every expression, checks grouping, and builds each query as a function of the logical
// IR, in the plan shape SQL defines: FROM's joins, WHERE as a selection, the aggregate, HAVING as a selection, the
// projection, DISTINCT, the sort and the limit. Every error is a SourceError at the position of what is wrong. Each
// operator is built with the source line it comes from (`b.loc`), so a trace of any later value ends in the SQL text.
import type { BuilderOfIR } from '@go-go-golems/compiler-toolkit';
import type {
  Agg,
  Catalog,
  ColumnType,
  Expr,
  OutputColumn,
  QueryMeta,
  Table,
  Type,
  Value,
} from './model.ts';
import { sourceError } from './parser.ts';
import type { ColumnSyntax, Position, QuerySyntax, Select, StatsSyntax, SyntaxExpr } from './parser.ts';
import { Logical } from './logical.ts';
import type { LogicalModule, LogicalValue } from './logical.ts';

/** The catalog: tables with their keys and statistics (defaults: 1 row, every value distinct, no NULLs). */
export function bindCatalog(syntax: QuerySyntax): Catalog {
  const tables = new Map<string, Table>();
  const statistics = new Map<string, StatsSyntax>();
  for (const stats of syntax.statistics) {
    const { name, at } = stats.table;
    if (statistics.has(name)) sourceError(at, `duplicate STATS for table ${name}`);
    statistics.set(name, stats);
  }
  for (const declaration of syntax.tables) {
    const { name, at } = declaration.name;
    if (tables.has(name)) sourceError(at, `duplicate table ${name}`);
    const names = new Map<string, ColumnType>();
    for (const column of declaration.columns) {
      if (names.has(column.name)) sourceError(column.at, `duplicate column ${column.name}`);
      names.set(column.name, column.type);
    }
    const key = new Set<string>();
    for (const column of declaration.key ?? []) {
      if (!names.has(column.name)) sourceError(column.at, `unknown key column ${column.name}`);
      if (key.has(column.name)) sourceError(column.at, `duplicate key column ${column.name}`);
      key.add(column.name);
    }
    const stats = statistics.get(name);
    statistics.delete(name);
    const rows = stats?.rows ?? 1;
    const ndv = new Map<string, number>();
    const nulls = new Map<string, number>();
    const range = new Map<string, readonly [number, number]>();
    for (const entry of stats?.entries ?? []) {
      const { name, at } = entry.column;
      const type = names.get(name);
      if (!type) sourceError(at, `unknown statistics column ${name}`);
      const map = { ndv, nulls, range }[entry.kind];
      if (map.has(name)) sourceError(at, `duplicate ${entry.kind.toUpperCase()} for column ${name}`);
      if (entry.kind === 'range') {
        if (type !== 'int' && type !== 'float') sourceError(at, 'RANGE requires a numeric column');
        if (entry.value[0] > entry.value[1]) sourceError(at, 'RANGE lower bound exceeds upper bound');
        range.set(name, entry.value);
      } else ({ ndv, nulls })[entry.kind].set(name, entry.value);
    }
    for (const name of names.keys()) {
      if (!ndv.has(name)) ndv.set(name, rows);
      if (!nulls.has(name)) nulls.set(name, 0);
    }
    tables.set(name, {
      name,
      columns: declaration.columns.map(({ name, type, nullable }) => ({ name, type, nullable: nullable && !key.has(name) })),
      ...(key.size ? { key: [...key] } : {}),
      stats: { rows, ndv: Object.fromEntries(ndv), nulls: Object.fromEntries(nulls), range: Object.fromEntries(range) },
    });
  }
  for (const { table } of statistics.values()) sourceError(table.at, `unknown table ${table.name}`);
  return { tables: Object.fromEntries(tables) };
}

interface Bound {
  readonly expr: Expr;
  readonly type: Type;
  readonly nullable: boolean;
}
interface ScopeColumn extends OutputColumn {
  readonly alias: string;
}

function literal(value: Value, type: Type): Bound {
  // an integral FLOAT literal (`3.0`) is the number 3: the expression carries its type
  const float = type === 'float' && typeof value === 'number' && Number.isSafeInteger(value);
  return { expr: { kind: 'lit', value, ...(float ? { type: 'float' as const } : {}) }, type, nullable: value === null };
}
const reference = (column: OutputColumn): Bound => ({
  expr: { kind: 'col', id: column.id },
  type: column.type,
  nullable: column.nullable,
});

function resolve(scope: readonly ScopeColumn[], expr: ColumnSyntax): ScopeColumn {
  const matches = scope.filter(col => col.name === expr.name && (!expr.qualifier || col.alias === expr.qualifier));
  const name = expr.qualifier ? `${expr.qualifier}.${expr.name}` : expr.name;
  if (!matches.length) sourceError(expr.at, `unknown column ${name}`);
  if (matches.length > 1) sourceError(expr.at, `ambiguous column ${name}`);
  return matches[0];
}
function requireBoolean(value: Bound, at: Position): Expr {
  if (value.type !== 'bool' && value.type !== 'null') sourceError(at, 'expected a boolean expression');
  return value.expr;
}
const numeric = (type: Type) => type === 'int' || type === 'float' || type === 'null';
const isLiteral = (expr: Expr, value: Value) => expr.kind === 'lit' && expr.value === value;

type ResolveColumn = (expr: ColumnSyntax) => Bound;
type BindAggregate = (expr: Extract<SyntaxExpr, { kind: 'agg' }>) => Bound;

function bindExpr(syntax: SyntaxExpr, column: ResolveColumn, aggregate: BindAggregate, floats: WeakSet<Expr>): Bound {
  const bind = (expr: SyntaxExpr) => bindExpr(expr, column, aggregate, floats);
  switch (syntax.kind) {
    case 'col':
      return column(syntax);
    case 'agg':
      return aggregate(syntax);
    case 'lit': {
      const { value } = syntax;
      const type: Type =
        value === null
          ? 'null'
          : typeof value === 'number'
            ? syntax.float
              ? 'float'
              : 'int'
            : typeof value === 'boolean'
              ? 'bool'
              : 'string';
      const bound = literal(value, type);
      if (type === 'float') floats.add(bound.expr);
      return bound;
    }
    case 'isnull':
      return { expr: { kind: 'isnull', arg: bind(syntax.arg).expr, negated: syntax.negated }, type: 'bool', nullable: false };
    case 'not': {
      const arg = bind(syntax.arg);
      return { expr: { kind: 'not', arg: requireBoolean(arg, syntax.arg.at) }, type: 'bool', nullable: arg.nullable };
    }
    case 'negate': {
      const arg = bind(syntax.arg);
      if (!numeric(arg.type)) sourceError(syntax.at, 'expected a numeric operand');
      return {
        expr: { kind: 'arith', op: '-', args: [{ kind: 'lit', value: 0 }, arg.expr] },
        type: arg.type === 'float' ? 'float' : 'int',
        nullable: arg.nullable,
      };
    }
    case 'binary': {
      const a = bind(syntax.left);
      const b = bind(syntax.right);
      const { op, at } = syntax;
      const args = [a.expr, b.expr] as const;
      const nullable = a.nullable || b.nullable;
      if (op === '+' || op === '-' || op === '*') {
        if (!numeric(a.type) || !numeric(b.type)) sourceError(at, 'expected numeric operands');
        return { expr: { kind: 'arith', op, args }, type: a.type === 'float' || b.type === 'float' ? 'float' : 'int', nullable };
      }
      if (op === 'and' || op === 'or') {
        requireBoolean(a, syntax.left.at);
        requireBoolean(b, syntax.right.at);
        const absorbs = op === 'or';
        const known = isLiteral(a.expr, absorbs) || isLiteral(b.expr, absorbs);
        return { expr: { kind: op, args }, type: 'bool', nullable: nullable && !known };
      }
      if (a.type !== 'null' && b.type !== 'null' && a.type !== b.type && !(numeric(a.type) && numeric(b.type)))
        sourceError(at, 'incompatible comparison types');
      return { expr: { kind: 'cmp', op, args }, type: 'bool', nullable };
    }
  }
}

function hasAggregate(expr: SyntaxExpr): boolean {
  switch (expr.kind) {
    case 'agg':
      return true;
    case 'not':
    case 'negate':
    case 'isnull':
      return hasAggregate(expr.arg);
    case 'binary':
      return hasAggregate(expr.left) || hasAggregate(expr.right);
    default:
      return false;
  }
}

function uniqueId(used: Set<string>, node: string, name: string): string {
  const base = `${node}.${name}`;
  let id = base;
  for (let suffix = 2; used.has(id); suffix++) id = `${base}_${suffix}`;
  used.add(id);
  return id;
}

type B = BuilderOfIR<typeof Logical>;

/** Bind one query and build its operators with `b`; returns its root, output and order. */
function bindSelect(syntax: Select, catalog: Catalog, b: B, at: (p: Position) => B): { root: LogicalValue } & QueryMeta {
  const floats = new WeakSet<Expr>();
  const bind = (expr: SyntaxExpr, column: ResolveColumn, aggregate: BindAggregate) => bindExpr(expr, column, aggregate, floats);
  // An integral FLOAT and an INT share a value but are different source expressions.
  const expressionKey = (expr: Expr) =>
    JSON.stringify(expr, (_, value) => (floats.has(value) ? { ...value, float: true } : value));
  let count = 0;
  const nextId = () => `n${count + 1}`;
  /** a node: the next id, built at a source position */
  const node = <V extends LogicalValue>(p: Position, make: (b: B) => V): V => {
    const id = nextId();
    count++;
    return make(at(p)).named(id);
  };
  function scalar(expr: SyntaxExpr, scope: readonly ScopeColumn[], clause: string): Bound {
    return bind(
      expr,
      col => reference(resolve(scope, col)),
      agg => sourceError(agg.at, `aggregate in ${clause}`),
    );
  }
  const aliases = new Set<string>();
  function from(input: Select['from']): { root: LogicalValue; scope: ScopeColumn[] } {
    if (input.kind === 'table') {
      const tableName = input.table.name;
      if (!Object.hasOwn(catalog.tables, tableName)) sourceError(input.table.at, `unknown table ${tableName}`);
      const table = catalog.tables[tableName];
      const alias = input.alias.name;
      if (aliases.has(alias)) sourceError(input.alias.at, `duplicate table alias ${alias}`);
      aliases.add(alias);
      return {
        root: node(input.table.at, b => b.scan({ table: tableName, alias, columns: table.columns.map(col => col.name) })),
        scope: table.columns.map(col => ({ ...col, alias, id: `${alias}.${col.name}` })),
      };
    }
    const left = from(input.left);
    const right = from(input.right);
    const scope = [...left.scope, ...right.scope];
    const cond = input.on ? requireBoolean(scalar(input.on, scope, 'JOIN ON'), input.on.at) : literal(true, 'bool').expr;
    return { root: node(input.at, b => b.join(left.root, right.root, { cond })), scope };
  }

  let { root, scope } = from(syntax.from);
  if (syntax.where) {
    const pred = requireBoolean(scalar(syntax.where, scope, 'WHERE'), syntax.where.at);
    const input = root;
    root = node(syntax.where.at, b => b.select(input, { pred }));
  }
  const grouped = Boolean(
    syntax.group.length ||
      syntax.having ||
      syntax.items.some(item => 'expr' in item && hasAggregate(item.expr)) ||
      syntax.order.some(key => hasAggregate(key.expr)),
  );
  const group = new Set(syntax.group.map(col => resolve(scope, col).id));
  function checkGroup(column: ScopeColumn, at: Position): Bound {
    if (grouped && !group.has(column.id)) sourceError(at, `ungrouped column ${column.id}`);
    return reference(column);
  }

  const aggregateId = nextId();
  const aggs: Agg[] = [];
  const aggregateNames = new Set(group);
  const aggregateRefs = new Map<string, Bound>();
  function aggregate(expr: Extract<SyntaxExpr, { kind: 'agg' }>, preferredName?: string): Bound {
    const { fn } = expr;
    const arg =
      expr.arg &&
      bind(
        expr.arg,
        col => reference(resolve(scope, col)),
        nested => sourceError(nested.at, 'nested aggregate'),
      );
    const numericAgg = fn === 'sum' || fn === 'avg';
    if (numericAgg && arg && !numeric(arg.type)) sourceError(expr.arg!.at, `${fn.toUpperCase()} requires a numeric argument`);
    // a numeric context for SUM(NULL)
    const value: Expr | undefined =
      fn === 'sum' && arg?.type === 'null' ? { kind: 'arith', op: '+', args: [arg.expr, { kind: 'lit', value: 0 }] } : arg?.expr;
    const key = JSON.stringify([fn, arg?.type, arg && expressionKey(arg.expr)]);
    const existing = aggregateRefs.get(key);
    if (existing) return existing;
    const id = uniqueId(aggregateNames, aggregateId, preferredName ?? (fn === 'count*' ? 'count' : fn));
    aggs.push({ id, fn, ...(value ? { arg: value } : {}) });
    const isCount = fn === 'count' || fn === 'count*';
    const resultType = isCount ? 'int' : fn === 'avg' ? 'float' : arg!.type;
    const type = resultType === 'null' ? (fn === 'sum' ? 'int' : 'string') : resultType;
    const bound = reference({ id, name: id, type, nullable: !isCount && (!group.size || arg!.nullable) });
    aggregateRefs.set(key, bound);
    return bound;
  }

  const scopedColumn: ResolveColumn = col => checkGroup(resolve(scope, col), col.at);
  const items: { name: string; bound: Bound }[] = [];
  for (const item of syntax.items) {
    if ('star' in item) {
      for (const col of scope) items.push({ name: col.name, bound: checkGroup(col, item.star) });
    } else {
      const { expr, alias } = item;
      const name = alias?.name ?? (expr.kind === 'col' ? expr.name : `expr${items.length + 1}`);
      const bound = bind(expr, scopedColumn, agg => aggregate(agg, agg === expr ? name : undefined));
      items.push({ name, bound });
    }
  }
  const having = syntax.having && requireBoolean(bind(syntax.having, scopedColumn, aggregate), syntax.having.at);
  const order = syntax.order.map(key => ({
    ...key,
    bound: bind(
      key.expr,
      col => {
        if (!col.qualifier) {
          const matches = items.filter(item => item.name === col.name);
          if (matches.length > 1) sourceError(col.at, `ambiguous output column ${col.name}`);
          if (matches.length === 1) return matches[0].bound;
        }
        return scopedColumn(col);
      },
      aggregate,
    ),
  }));
  if (grouped) {
    const input = root;
    root = node(syntax.at, b => b.aggregate(input, { group: [...group], aggs }));
  }
  if (having) {
    const input = root;
    root = node(syntax.having!.at, b => b.select(input, { pred: having }));
  }

  const projected = syntax.distinct || items.some(item => item.bound.expr.kind !== 'col');
  const projectId = nextId();
  const taken = new Set(grouped ? [...group, ...aggs.map(agg => agg.id)] : scope.map(col => col.id));
  const expressions = new Map<string, Expr>();
  const visible = new Map<string, string>();
  const selected = new Map<Expr, string>();
  const output = items.map(({ name, bound }): OutputColumn => {
    const { expr, type, nullable } = bound;
    const id = expr.kind === 'col' ? expr.id : uniqueId(taken, projectId, name);
    if (projected) {
      expressions.set(id, expr);
      visible.set(expressionKey(expr), id);
      selected.set(expr, id);
    }
    return { name, id, type: type === 'null' ? 'string' : type, nullable };
  });

  function sortExpr(expr: Expr, at: Position): Expr {
    const id = selected.get(expr) ?? (syntax.distinct ? visible.get(expressionKey(expr)) : undefined);
    if (id) return { kind: 'col', id };
    switch (expr.kind) {
      case 'col':
        if (syntax.distinct) sourceError(at, 'ORDER BY with DISTINCT must be determined by the SELECT outputs');
        expressions.set(expr.id, expr);
        return expr;
      case 'lit':
        return expr;
      case 'not':
      case 'isnull':
        return { ...expr, arg: sortExpr(expr.arg, at) };
      case 'and':
      case 'or':
        return { ...expr, args: expr.args.map(arg => sortExpr(arg, at)) };
      case 'arith':
      case 'cmp':
        return { ...expr, args: [sortExpr(expr.args[0], at), sortExpr(expr.args[1], at)] };
    }
  }

  const keys = order.map(({ expr, desc, bound }) => ({ expr: projected ? sortExpr(bound.expr, expr.at) : bound.expr, desc }));
  if (projected) {
    const input = root;
    root = node(syntax.at, b => b.project(input, { exprs: [...expressions].map(([id, expr]) => ({ id, expr })) }));
  }
  if (syntax.distinct) {
    const input = root;
    root = node(syntax.at, b => b.distinct(input));
  }
  const ordered = keys.length > 0;
  if (ordered) {
    const input = root;
    const all = [...keys, ...output.map(col => ({ expr: reference(col).expr, desc: false }))];
    root = node(syntax.order[0].expr.at, b => b.sort(input, { keys: all }));
  }
  if (syntax.limit) {
    if (!ordered) sourceError(syntax.limit.at, 'LIMIT requires ORDER BY');
    const input = root;
    const count = syntax.limit.count;
    root = node(syntax.limit.at, b => b.limit(input, { count }));
  }
  return { root, output, ordered };
}

/** A syntax tree as a logical module: the catalog in `meta.catalog`, one function per query. */
export function bindQuery(syntax: QuerySyntax, source = '', file = 'q1'): LogicalModule {
  const catalog = bindCatalog(syntax);
  const mod = Logical.module();
  mod.meta.catalog = catalog;
  const lines = source.split(/\r\n|[\r\n]/);
  const names = new Set<string>();
  for (const query of syntax.queries) {
    const { name, at } = query.name;
    if (names.has(name)) sourceError(at, `duplicate query ${name}`);
    names.add(name);
    let meta: QueryMeta | undefined;
    const fn = mod.fn(name, [], b => {
      const located = (p: Position) => b.loc(`${file}:${p.line}:${p.column}`, (lines[p.line - 1] ?? '').trim());
      const { root, ...rest } = bindSelect(query, catalog, b, located);
      meta = rest;
      b.loc(null).ret(root);
    });
    Object.assign(fn.meta, meta);
  }
  return mod;
}
