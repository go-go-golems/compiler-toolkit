// bind.ts — a syntax tree to a plan. Names become columns, every expression gets a type, and the operators are put
// in SQL's order: FROM and WHERE, GROUP BY, HAVING, DISTINCT, ORDER BY, LIMIT.
//
// The rule that saves calls is here and has no pass of its own. An output column of a query is not computed where the
// query says SELECT. It stays an expression, and whoever reads it gets the expression. Only when an operator has to
// look at a slow call's answer, `Stream.read` puts an `ask` directly below that operator. So a call in the SELECT list
// stands above the sort and the limit, and one in WHERE above every join and below every cheaper condition.
import type { BuilderOfIR } from '@go-go-golems/compiler-toolkit';
import { TRUE, and, asksIn, call, canBeNull, col, conjuncts, hasAsk, isNull, lit, not, nullWithout, owner, reads, replace, show } from './expr.ts';
import { SqlError } from './model.ts';
import type { Agg, AggName, Catalog, Expr, Output, SortKey, Span, SqlType } from './model.ts';
import type { From, Named, Node, Select } from './parser.ts';
import { columnsOf, plan } from './plan.ts';
import type { JoinKey, Keyed, PlanModule, PlanValue } from './plan.ts';
import { SCALARS, isNumeric } from './scalar.ts';
import type { Kind } from './scalar.ts';

type B = BuilderOfIR<typeof plan>;
interface ScopeColumn {
  readonly name: string;
  readonly expr: Expr;
}
interface Source {
  readonly alias: string;
  readonly columns: readonly ScopeColumn[];
}
/** Tables that are joined, and conditions on them, before anything is decided about their order. */
interface Relation {
  /** what it provides: table aliases, groups */
  readonly owners: ReadonlySet<string>;
  readonly root: PlanValue;
  readonly join: 'inner' | 'left';
  readonly on: readonly Expr[];
  readonly at: Span;
  /** a column that says whether a LEFT JOIN found a row */
  readonly mark?: string;
}
interface Block {
  readonly relations: readonly Relation[];
  readonly where: readonly Expr[];
}
type Bound = { readonly columns: readonly ScopeColumn[] } & ({ readonly block: Block } | { readonly root: PlanValue });

const AGGREGATES: Record<string, AggName> = { count: 'count', sum: 'sum', avg: 'avg', min: 'min', max: 'max', group_concat: 'group_concat', string_agg: 'group_concat' };
const OTHER_NAMES: Record<string, string> = { ifnull: 'coalesce', substring: 'substr', char_length: 'length', strpos: 'instr' };

const kindOf = (e: Expr): Kind => (e.kind === 'lit' && e.value === null ? 'null' : e.type);
const typed = (e: Expr, type: SqlType): Expr => (kindOf(e) === 'null' ? lit(null, type, e.at) : e);
const wrap = (at: Span): string => `${at.start}:${at.end}`;
const subset = (a: Iterable<string>, b: ReadonlySet<string>) => [...a].every(x => b.has(x));
const ownersOf = (e: Expr) => new Set([...reads(e)].map(owner));
const isAggregate = (n: Node) => n.kind === 'call' && Object.hasOwn(AGGREGATES, n.fn) && (n.fn !== 'min' && n.fn !== 'max' || n.args.length === 1);
const hasAggregate = (n: Node): boolean => isAggregate(n) || (n.kind === 'call' && n.args.some(hasAggregate));

/** Whether at most one row of `v` can have a given value for `e`. */
function isUnique(v: PlanValue, e: Expr): boolean {
  if (e.kind !== 'col') return false;
  if (v.is('scan')) return v.table.unique.has(e.id.slice(v.alias.length + 1));
  if (v.is('group')) return v.keys.length === 1 && v.keys[0].id === e.id;
  return (v.is('filter') || v.is('sort') || v.is('limit') || v.is('ask')) && isUnique(v.args[0] as PlanValue, e);
}

/** How often a condition is expected to hold. Only the order of slow conditions depends on it. */
export function chance(e: Expr, catalog: Catalog): number {
  const args = 'args' in e ? e.args : [];
  if (e.kind === 'ask') return catalog.functions.get(e.fn)!.holds;
  if (e.kind !== 'call') return 0.5;
  if (e.fn === 'not') return 1 - chance(args[0], catalog);
  if (e.fn === 'and') return args.reduce((p, a) => p * chance(a, catalog), 1);
  if (e.fn === 'or') return 1 - args.reduce((p, a) => p * (1 - chance(a, catalog)), 1);
  const asked = asksIn(e)[0];
  return asked ? catalog.functions.get(asked.fn)!.holds : 0.3;
}
/** What the slow calls of an expression cost, each counted once. */
const costOf = (e: Expr, catalog: Catalog) => [...new Map(asksIn(e).map(a => [show(a), catalog.functions.get(a.fn)!.cost])).values()].reduce((s, c) => s + c, 0);
/** Free conditions first, then the ones that rule out the most rows for what they cost. */
const byWorth = (catalog: Catalog) => (a: Expr, b: Expr) => {
  const [x, y] = [a, b].map(e => { const cost = costOf(e, catalog); return cost ? (1 - chance(e, catalog)) / cost : Infinity; });
  return x === y ? 0 : y - x;
};

export function bind(query: Select, catalog: Catalog, text: string): PlanModule {
  const mod = plan.module();
  const count = { a: 0, g: 0, d: 0, m: 0 };
  const aliases = new Set<string>();
  const fail = (message: string, at: Span): never => { throw new SqlError(message, at); };
  const worth = byWorth(catalog);
  let b: B;
  /** the builder, for an operator that comes from this place in the text */
  const at = (span: Span | undefined): B => (span ? b.loc(wrap(span), text.slice(span.start, span.end)) : b.loc(null)) as B;
  const nullable = new Set<string>();
  const mayBeNull = (e: Expr) => canBeNull(e, nullable);
  /** TRUE unless the condition already decides an AND (is FALSE) or an OR (is TRUE) */
  const stillOpen = (fn: 'and' | 'or', e: Expr): Expr => {
    const open = fn === 'and' ? e : not(e);
    return mayBeNull(e) ? call('coalesce', [open, TRUE], 'boolean', e.at) : open;
  };

  /** Rows on their way through the operators. */
  class Stream {
    declare root: PlanValue;
    /** calls that every row here has the answer of */
    private known = new Map<string, Expr>();
    constructor(root: PlanValue) { this.root = root; }

    filter(where: Expr): void { this.root = at(where.at).filter(this.root, { where }); }
    /** Conditions, the free ones first. */
    keep(conditions: readonly Expr[]): void {
      const free = conditions.filter(c => !hasAsk(c));
      if (free.length) this.filter(and(...free));
      for (const c of conditions.filter(hasAsk).sort(worth)) this.filter(this.read(c));
    }
    /** What the rows are now is all that is left of them. */
    become(root: PlanValue): void {
      this.root = root;
      this.known.clear();
    }
    /**
     * The expression with its slow calls as columns. Each call gets an `ask` on top of the rows so far, with the
     * condition under which its answer matters: the second half of an OR, a branch of a CASE, the last resort of a
     * COALESCE.
     */
    read(e: Expr, when?: Expr): Expr {
      if (!hasAsk(e) || !('args' in e)) return e;
      const under = (more: Expr) => (when ? and(when, more) : more);
      if (e.kind === 'ask') {
        const asked = { ...e, args: e.args.map(a => this.read(a, when)) }, id = show(asked);
        const old = this.known.get(id);
        if (old) return old;
        const answer = col(`a${++count.a}`, e.type, e.at);
        this.root = at(e.at).ask(this.root, { as: (answer as { id: string }).id, call: asked, when: when && !(when.kind === 'lit' && when.value === true) ? when : undefined });
        if (!when) this.known.set(id, answer);
        return answer;
      }
      if (e.fn === 'and' || e.fn === 'or') {
        const { fn } = e, done: Expr[] = [];
        for (const a of [...e.args].sort(worth)) {
          const r = this.read(a, when);
          done.push(r);
          when = under(stillOpen(fn, r));
        }
        return call(fn, done, 'boolean', e.at);
      }
      if (e.fn === 'case') {
        const args = e.args.map((a, i) => {
          if (i === e.args.length - 1) return this.read(a, when);
          if (i % 2 === 0) return a;
          const c = this.read(e.args[i - 1], when), v = this.read(a, under(c));
          when = under(stillOpen('or', c));
          return [c, v];
        });
        return call('case', args.filter((_, i) => i % 2 === 1 || i === args.length - 1).flat() as Expr[], e.type, e.at);
      }
      if (e.fn === 'coalesce') {
        const args = e.args.map(a => {
          const r = this.read(a, when);
          when = under(isNull(r));
          return r;
        });
        return call('coalesce', args, e.type, e.at);
      }
      return { ...e, args: e.args.map(a => this.read(a, when)) };
    }
  }

  // ---------------------------------------------------------------- expressions
  interface Names {
    readonly column: (n: Extract<Node, { kind: 'name' }>) => Expr;
    /** an aggregate, or why there can be none here */
    readonly aggregate: ((n: Extract<Node, { kind: 'call' }>) => Expr) | string;
  }
  function toText(e: Expr): Expr {
    if (e.type === 'text' || kindOf(e) === 'null') return typed(e, 'text');
    return e.type === 'boolean' ? fail('expected text or a number, not BOOLEAN', e.at!) : call(`${e.type} to text`, [e], 'text', e.at);
  }
  function apply(fn: string, args: readonly Expr[], span: Span, name = fn): Expr {
    const sign = SCALARS.get(fn)!.sign(args.map(kindOf));
    if (typeof sign === 'string') return fail(`${name.toUpperCase()} ${sign}`, span);
    return call(fn, args.map((a, i) => typed(a, sign.args[i])), sign.gives, span);
  }
  function expression(n: Node, names: Names): Expr {
    const sub = (x: Node) => expression(x, names);
    if (n.kind === 'name') return names.column(n);
    if (n.kind === 'literal') return lit(n.value, typeof n.value === 'number' ? (n.real ? 'real' : 'integer') : typeof n.value === 'boolean' ? 'boolean' : 'text', n.at);
    if (isAggregate(n)) return typeof names.aggregate === 'string' ? fail(names.aggregate, n.at) : names.aggregate(n);
    const cast = /^cast (.*)$/.exec(n.fn);
    if (cast) {
      const e = sub(n.args[0]), to = cast[1] as SqlType;
      return kindOf(e) === 'null' ? lit(null, to, n.at) : e.type === to ? e : e.type === 'boolean' ? fail(`cannot turn BOOLEAN into ${to.toUpperCase()}`, n.at) : apply(`${e.type} to ${to}`, [e], n.at);
    }
    const slow = catalog.functions.get(n.fn);
    if (slow) {
      const args = n.args.map(sub);
      if (args.length !== slow.args.length) fail(`${n.fn} takes ${slow.args.length} argument${slow.args.length === 1 ? '' : 's'}, not ${args.length}`, n.at);
      return {
        kind: 'ask', fn: slow.name, type: slow.returns, at: n.at,
        args: args.map((a, i) => {
          const want = slow.args[i], has = kindOf(a);
          if (want === 'text') return toText(a);
          return has === 'null' || has === want || (want === 'real' && has === 'integer') ? typed(a, want) : fail(`${n.fn} takes ${want.toUpperCase()} here, not ${has.toUpperCase()}`, a.at ?? n.at);
        }),
      };
    }
    const fn = OTHER_NAMES[n.fn] ?? n.fn;
    if (fn === '||') return call('||', n.args.map(a => toText(sub(a))), 'text', n.at);
    if (fn === 'nullif') {
      const [x, y] = n.args.map(sub);
      return apply('case', [apply('=', [x, y], n.at, 'NULLIF'), lit(null, 'text'), x], n.at);
    }
    if (!SCALARS.has(fn) || n.star || n.distinct) fail(`there is no function ${n.fn}`, n.at);
    return apply(fn, n.args.map(sub), n.at, n.fn);
  }
  const condition = (n: Node, names: Names): Expr => {
    const e = expression(n, names);
    return kindOf(e) === 'null' || e.type === 'boolean' ? typed(e, 'boolean') : fail(`expected a condition, not ${e.type.toUpperCase()}`, n.at);
  };

  // ---------------------------------------------------------------- FROM and WHERE
  function find(sources: readonly Source[], n: Extract<Node, { kind: 'name' }>): Expr | undefined {
    const found = sources.filter(s => !n.of || s.alias === n.of).flatMap(s => s.columns.filter(c => c.name === n.name));
    if (found.length > 1) fail(`${n.of ? `${n.of}.` : ''}${n.name} could be from more than one table`, n.at);
    return found[0] && { ...found[0].expr, at: n.at };
  }
  const unknown = (n: Extract<Node, { kind: 'name' }>) => fail(`there is no column ${n.of ? `${n.of}.` : ''}${n.name} here`, n.at);

  /** Joins the tables in the order they are written, as far as each has a condition that connects it. */
  function join({ relations, where }: Block): Stream {
    let open = where.filter(c => !(c.kind === 'lit' && c.value === true));
    if (!relations.length) {
      const s = new Stream(at(query.at).once());
      s.keep(open);
      return s;
    }
    const [first, ...rest] = relations;
    const use = (test: (c: Expr) => boolean): Expr[] => { const used = open.filter(test); open = open.filter(c => !used.includes(c)); return used; };
    const push = (r: Relation, conditions: readonly Expr[]) => (conditions.length ? at(conditions[0].at).filter(r.root, { where: and(...conditions) }) : r.root);
    const s = new Stream(push(first, use(c => !hasAsk(c) && subset(ownersOf(c), first.owners))));
    const have = new Set(first.owners);
    /** the two sides of an equality between what is there and `r` */
    const sides = (c: Expr, r: Relation): JoinKey | null => {
      if (c.kind !== 'call' || c.fn !== '=') return null;
      const [x, y] = c.args, a = ownersOf(x), z = ownersOf(y);
      if (!a.size || !z.size) return null;
      return subset(a, have) && subset(z, r.owners) ? { left: x, right: y } : subset(z, have) && subset(a, r.owners) ? { left: y, right: x } : null;
    };
    while (rest.length) {
      const fence = rest.findIndex(r => r.join === 'left'), near = fence < 0 ? rest : rest.slice(0, fence);
      const linked = (free: boolean) => near.find(r => open.some(c => sides(c, r) && hasAsk(c) !== free));
      const r = near.length ? linked(true) ?? linked(false) ?? near[0] : rest[0];
      rest.splice(rest.indexOf(r), 1);
      const isLeft = r.join === 'left';
      if (isLeft && r.on.some(hasAsk)) fail('a slow function in the ON of a LEFT JOIN is not supported', r.on.find(hasAsk)!.at ?? r.at);
      const own = isLeft ? r.on.filter(c => subset(ownersOf(c), r.owners)) : use(c => !hasAsk(c) && ownersOf(c).size > 0 && subset(ownersOf(c), r.owners));
      const root = push(r, own);
      let equal = (isLeft ? r.on : open).filter(c => sides(c, r));
      // an equality that needs an answer joins only if nothing free does
      if (equal.some(c => !hasAsk(c))) equal = equal.filter(c => !hasAsk(c));
      if (!isLeft) use(c => equal.includes(c));
      const right = new Stream(root);
      const keys = equal.map(c => { const k = sides(c, r)!; return { left: s.read(k.left), right: right.read(k.right) }; });
      const more = isLeft ? r.on.filter(c => !own.includes(c) && !equal.includes(c)) : [];
      if (isLeft) for (const o of r.owners) nullable.add(o);
      s.root = at(r.on[0]?.at ?? r.at).join(s.root, right.root, {
        how: r.join, keys, where: more.length ? and(...more) : undefined, single: keys.some(k => isUnique(right.root, k.right)),
        gives: [...columnsOf(right.root), ...(r.mark ? [r.mark] : [])], mark: r.mark,
      });
      for (const o of [...r.owners, ...(r.mark ? [r.mark] : [])]) have.add(o);
      const ready = use(c => !hasAsk(c) && subset(ownersOf(c), have));
      if (ready.length) s.filter(and(...ready));
    }
    s.keep(open);
    return s;
  }

  function from(item: From, withs: ReadonlyMap<string, Select>): { source: Source; relations: Relation[]; where: readonly Expr[] } {
    const alias = item.alias.name, { source } = item;
    const inner = 'items' in source ? source : withs.get(source.name);
    if (inner) {
      const q = select(inner, new Map([...withs].filter(([, s]) => s !== inner)));
      const columns = { alias, columns: q.columns };
      const join_ = item.join ?? 'inner', span = item.alias.at;
      if ('block' in q && join_ === 'inner') return { source: columns, relations: [...q.block.relations], where: q.block.where };
      const root = 'block' in q ? join(q.block).root : q.root;
      const relation = { owners: new Set(columnsOf(root).map(owner)), root, join: join_, on: [], at: span };
      if (join_ === 'inner' || q.columns.every(c => nullWithout(c.expr))) return { source: columns, where: [], relations: [relation] };
      // a constant or a COALESCE has to be NULL too where the LEFT JOIN finds nothing
      const mark = `m${++count.m}`;
      const given = q.columns.map(c => (nullWithout(c.expr) ? c : { name: c.name, expr: call('case', [col(mark, 'boolean'), c.expr, lit(null, c.expr.type)], c.expr.type, c.expr.at) }));
      return { source: { alias, columns: given }, where: [], relations: [{ ...relation, mark }] };
    }
    const { name, at: span } = source as Named;
    const table = catalog.tables.get(name) ?? fail(`there is no table ${name}`, span);
    let id = alias;
    for (let i = 2; aliases.has(id); i++) id = `${alias}_${i}`;
    aliases.add(id);
    for (const c of table.nulls) nullable.add(`${id}.${c}`);
    return {
      source: { alias, columns: table.columns.map(c => ({ name: c.name, expr: col(`${id}.${c.name}`, c.type) })) },
      relations: [{ owners: new Set([id]), root: at(span).scan({ table, alias: id }), join: item.join ?? 'inner', on: [], at: span }],
      where: [],
    };
  }

  // ---------------------------------------------------------------- SELECT
  function select(q: Select, outer: ReadonlyMap<string, Select>): Bound {
    const withs = new Map([...outer, ...q.with.map(w => [w.name.name, w.select] as const)]);
    const sources: Source[] = [], relations: Relation[] = [], where: Expr[] = [];
    const plain: Names = { column: n => find(sources, n) ?? unknown(n), aggregate: 'an aggregate cannot stand here' };
    for (const item of q.from) {
      const f = from(item, withs);
      if (sources.some(s => s.alias === f.source.alias)) fail(`two tables are called ${f.source.alias}: give one another name with AS`, item.alias.at);
      sources.push(f.source);
      where.push(...f.where);
      const on = item.on ? conjuncts(condition(item.on, plain)) : [];
      if (item.join === 'left') {
        // ON is about rows that are there
        const { mark } = f.relations[0], there = (e: Expr) => replace(e, x => (mark && x.kind === 'call' && x.fn === 'case' && x.args[0].kind === 'col' && x.args[0].id === mark ? x.args[1] : undefined));
        relations.push({ ...f.relations[0], on: on.map(there) });
      }
      else {
        relations.push(...f.relations);
        where.push(...on);
      }
    }
    if (q.where) where.push(...conjuncts(condition(q.where, plain)));

    // the SELECT list. `*` stands for all columns.
    const items = q.items.flatMap((item): { name: string; node?: Node; expr?: Expr }[] => {
      if ('expr' in item) return [{ name: item.alias?.name ?? (item.expr.kind === 'name' ? item.expr.name : text.slice(item.expr.at.start, item.expr.at.end).replace(/\s+/g, ' ')), node: item.expr }];
      const of = sources.filter(s => !item.of || s.alias === item.of);
      if (!of.length) fail(item.of ? `there is no table ${item.of} here` : 'SELECT * needs a FROM', item.star);
      return of.flatMap(s => s.columns.map(c => ({ name: c.name, expr: c.expr })));
    });
    const byName = (n: Node) => (n.kind === 'name' && !n.of ? items.find(i => i.name === n.name && i.node !== n) : undefined);
    const byPlace = (n: Node) => (n.kind === 'literal' && typeof n.value === 'number' && !n.real ? items[n.value - 1] ?? fail(`there is no output column ${n.value}`, n.at) : undefined);

    const grouped = q.group.length > 0 || !!q.having || items.some(i => i.node && hasAggregate(i.node)) || q.order.some(o => hasAggregate(o.expr));
    if (!grouped && !q.distinct && !q.order.length && q.limit === undefined && q.offset === undefined)
      return { columns: items.map(i => ({ name: i.name, expr: i.expr ?? expression(i.node!, plain) })), block: { relations, where } };

    const s = join({ relations, where });
    if (grouped) {
      const g = `g${++count.g}`, aggs: Agg[] = [], refs = new Map<string, Expr>();
      const keys = q.group.map((n, i): Keyed => {
        const item = byPlace(n) ?? (n.kind === 'name' && !find(sources, n) ? byName(n) : undefined);
        const e = item ? item.expr ?? expression(item.node!, plain) : expression(n, plain);
        return { id: `${g}.k${i}`, expr: { ...e, at: n.at } };
      });
      const byText = new Map(keys.map(k => [show(k.expr), col(k.id, k.expr.type)]));
      for (const k of keys) if (mayBeNull(k.expr)) nullable.add(k.id);
      /** an expression over single rows as one over groups */
      const over = (e: Expr, span: Span): Expr => replace(e, x => {
        const key = byText.get(show(x));
        if (key) return { ...key, at: x.at };
        return x.kind === 'col' && owner(x.id) === g ? x : x.kind === 'col' ? fail(`${x.id} is neither in GROUP BY nor inside an aggregate`, x.at ?? span) : undefined;
      });
      const names: Names = {
        ...plain,
        aggregate: n => {
          const fn = AGGREGATES[n.fn];
          if (n.star && fn !== 'count') fail(`${n.fn}(*) has no meaning`, n.at);
          let arg = n.star ? undefined : expression(n.args[0] ?? fail(`${n.fn} needs an argument`, n.at), plain);
          if (arg && (fn === 'sum' || fn === 'avg') && !isNumeric(kindOf(arg))) fail(`${n.fn} needs numbers, not ${arg.type.toUpperCase()}`, n.at);
          if (arg && (fn === 'min' || fn === 'max') && arg.type === 'boolean') fail(`${n.fn} needs numbers or text, not BOOLEAN`, n.at);
          let between: string | undefined;
          if (fn === 'group_concat') {
            const sep = n.args[1] && expression(n.args[1], plain);
            if (sep && (sep.kind !== 'lit' || typeof sep.value !== 'string')) fail('the separator has to be a text in quotes', sep.at ?? n.at);
            between = sep ? ((sep as { value: unknown }).value as string) : ',';
            arg = toText(arg!);
          } else if (n.args.length > 1) fail(`${n.fn} takes one argument`, n.at);
          const type: SqlType = fn === 'count' ? 'integer' : fn === 'avg' ? 'real' : arg!.type;
          const key = `${fn} ${n.distinct ? 'distinct ' : ''}${arg ? show(arg) : '*'} ${between ?? ''}`;
          let ref = refs.get(key);
          if (!ref) {
            const id = `${g}.${aggs.length}`;
            aggs.push({ id, fn, arg, distinct: n.distinct || undefined, between, type });
            if (fn !== 'count' && (!keys.length || !arg || mayBeNull(arg))) nullable.add(id);
            refs.set(key, (ref = col(id, type)));
          }
          return { ...ref, at: n.at };
        },
      };
      // everything above the group has to be bound before the group is built: that is where its aggregates are
      const exprs = items.map(i => (i.expr ? over(i.expr, q.at) : over(expression(i.node!, names), i.node!.at)));
      const having = q.having ? conjuncts(over(condition(q.having, orOutput(exprs, names)), q.having.at)) : [];
      const sort = q.order.map(o => over(orderBy(o.expr, exprs, names), o.expr.at));
      const group = keys.map(k => ({ ...k, expr: s.read(k.expr) }));
      const read = aggs.map(a => ({ ...a, arg: a.arg && s.read(a.arg) }));
      s.become(at(q.group.length ? { start: q.group[0].at.start, end: q.group[q.group.length - 1].at.end } : (aggs.length ? items.find(i => i.node && hasAggregate(i.node))?.node?.at : undefined) ?? q.at).group(s.root, { keys: group, aggs: read }));
      s.keep(having);
      return finish(exprs, sort);
    }
    const exprs = items.map(i => i.expr ?? expression(i.node!, plain));
    return finish(exprs, q.order.map(o => orderBy(o.expr, exprs, plain)));

    /** names that can also be output columns, where no table has such a column */
    function orOutput(exprs: readonly Expr[], names: Names): Names {
      return { ...names, column: n => { const own = byName(n); return own && !find(sources, n) ? exprs[items.indexOf(own)] : names.column(n); } };
    }
    function orderBy(n: Node, exprs: readonly Expr[], names: Names): Expr {
      const item = byPlace(n) ?? byName(n);
      return item ? { ...exprs[items.indexOf(item)], at: n.at } : expression(n, orOutput(exprs, names));
    }
    function finish(exprs: readonly Expr[], sort: readonly Expr[]): Bound {
      let out = exprs;
      if (q.distinct) {
        const d = `d${++count.d}`;
        const keys = exprs.map((e, i): Keyed => ({ id: `${d}.${i}`, expr: e }));
        const byText = new Map(keys.map(k => [show(k.expr), col(k.id, k.expr.type)]));
        keys.forEach(k => { if (mayBeNull(k.expr)) nullable.add(k.id); });
        sort = sort.map((e, i) => replace(e, x => byText.get(show(x)) ?? (x.kind === 'col' ? fail('with DISTINCT, ORDER BY can only use what is selected', q.order[i].expr.at) : undefined)));
        out = keys.map(k => byText.get(show(k.expr))!);
        const read = keys.map(k => ({ ...k, expr: s.read(k.expr) }));
        s.become(at(q.distinctAt).distinct(s.root, { keys: read }));
      }
      if (sort.length) {
        const keys = sort.map((e, i): SortKey => ({ expr: s.read(e), desc: q.order[i].desc }));
        s.root = at({ start: q.order[0].expr.at.start, end: q.order[q.order.length - 1].expr.at.end }).sort(s.root, { keys });
      }
      if (q.limit !== undefined || q.offset) s.root = at(q.limitAt).limit(s.root, { count: q.limit ?? Number.MAX_SAFE_INTEGER, skip: q.limit === 0 ? 0 : q.offset ?? 0 });
      return { columns: items.map((i, k) => ({ name: i.name, expr: out[k] })), root: s.root };
    }
  }

  const fn = mod.fn('query', [], builder => {
    b = builder;
    const q = select(query, new Map());
    const s = 'block' in q ? join(q.block) : new Stream(q.root);
    const output = q.columns.map((c): Output => ({ name: c.name, expr: s.read(c.expr) }));
    b.loc(null).ret(s.root);
    builder.fn.meta.output = output;
  });
  fn.meta.nullable = [...nullable];
  return mod;
}
