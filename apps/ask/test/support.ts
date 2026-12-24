// support.ts — what the tests share: tables, slow functions with known answers, and random queries over them. The
// queries are valid for SQLite too, so it can check the meaning of the dialect.
import { DatabaseSync } from 'node:sqlite';
import { FINISHED, MORE } from '../src/layout.ts';
import type { Storage } from '../src/layout.ts';
import { Memory } from '../src/memory.ts';
import type { Compiled } from '../src/mid.ts';
import type { Catalog, Slow, SqlType, Table, Value } from '../src/model.ts';
import { keyText } from '../src/plan.ts';

/** A small generator of random numbers, so that a failure can be repeated from its seed. */
export function random(seed: number) {
  let s = seed >>> 0 || 1;
  const next = () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return (t ^ (t >>> 14)) >>> 0; };
  const below = (n: number) => next() % n;
  return { below, chance: (percent: number) => below(100) < percent, pick: <T>(xs: readonly T[]): T => xs[below(xs.length)] };
}
export type Random = ReturnType<typeof random>;

type Columns = Record<string, SqlType>;
export interface Facts {
  readonly catalog: Catalog;
  readonly data: Map<string, Value[][]>;
}
export function table(name: string, columns: Columns, rows: readonly (readonly Value[])[]): Table {
  const names = Object.keys(columns), cells = (i: number) => rows.map(r => r[i]);
  const set = (test: (xs: Value[]) => boolean) => new Set(names.filter((_, i) => test(cells(i))));
  return {
    name, rows: rows.length, columns: names.map(n => ({ name: n, type: columns[n] })),
    unique: set(xs => !xs.includes(null) && new Set(xs).size === xs.length), nulls: set(xs => xs.includes(null)),
  };
}

const REVIEWS: Columns = { id: 'integer', product: 'integer', stars: 'integer', day: 'integer', body: 'text', note: 'text', price: 'real', ok: 'boolean' };
const PRODUCTS: Columns = { id: 'integer', name: 'text', category: 'text', maker: 'integer' };
const words = ['late', 'broken', 'great', 'Ünique', 'zip', 'cheap', '', 'box', 'Box', 'it was fine', '日本', '🙂'];

/** Tables with few different values, so that joins, groups and ties happen, and with NULLs. */
export function tables(r: Random, size = r.below(40)): Facts {
  const maybe = (v: Value): Value => (r.chance(15) ? null : v);
  const reviews = Array.from({ length: size }, (_, i): Value[] => [
    i + 1, maybe(r.below(9)), 1 + r.below(5), r.below(20), `${r.pick(words)} ${r.below(30)}`, maybe(r.pick(words)), maybe(r.below(40) / 4), maybe(r.chance(50)),
  ]);
  const products = Array.from({ length: r.below(9) }, (_, i): Value[] => [i, r.pick(words), maybe(r.pick(['toys', 'tools', 'food'])), maybe(r.below(4))]);
  const data = new Map([['reviews', reviews], ['products', products]]);
  return { data, catalog: { tables: new Map([['reviews', table('reviews', REVIEWS, reviews)], ['products', table('products', PRODUCTS, products)]]), functions: SLOW } };
}

const hash = (s: string) => [...s].reduce((h, c) => Math.imul(h ^ c.codePointAt(0)!, 0x01000193) >>> 0, 0x811c9dc5) >>> 5;
const slow = (name: string, args: SqlType[], returns: SqlType, cost: number, holds = 0.5): [string, Slow] => [name, { name, args, returns, cost, holds }];
export const SLOW = new Map([
  slow('angry', ['text'], 'boolean', 1, 0.3), slow('topic', ['text'], 'text', 2), slow('urgency', ['text'], 'integer', 3),
  slow('summary', ['text'], 'text', 9), slow('fits', ['text', 'integer'], 'boolean', 2, 0.6), slow('score', ['text'], 'real', 1),
]);
/** The answers. Each function is NULL for some of its arguments. */
export const ANSWERS: Record<string, (...args: any[]) => Value> = {
  angry: (s: string) => (hash(s) % 11 === 0 ? null : hash(s) % 3 === 0),
  topic: (s: string) => (hash(s) % 13 === 0 ? null : ['price', 'delivery', 'toys', 'box', ''][hash(s) % 5]),
  urgency: (s: string) => (hash(s) % 17 === 0 ? null : hash(s) % 4),
  summary: (s: string) => `short: ${s.slice(0, 3)}`,
  fits: (s: string, n: number) => (hash(s) + n) % 2 === 0,
  score: (s: string) => (hash(s) % 9) / 4,
};
export const answer = (fn: string, args: readonly Value[]): Value => ANSWERS[fn](...args);
/** A place for answers that counts how many different ones were asked for. */
export function asking() {
  const asked = new Map<string, Value>();
  return {
    asked,
    ask(fn: string, args: readonly Value[]): Value {
      const key = fn + keyText(args);
      if (!asked.has(key)) asked.set(key, answer(fn, args));
      return asked.get(key)!;
    },
  };
}

/** The same tables and functions in SQLite. BOOLEAN is 0 and 1 there. */
export function sqlite({ catalog, data }: Facts): (sql: string) => Value[][] {
  const db = new DatabaseSync(':memory:');
  const plain = (v: Value) => (typeof v === 'boolean' ? Number(v) : v);
  // a number from JavaScript is a REAL there, a BigInt an INTEGER
  const typed = (v: Value, type: SqlType) => (v === null || type === 'real' || type === 'text' ? v : BigInt(v));
  for (const t of catalog.tables.values()) {
    db.exec(`CREATE TABLE ${t.name}(${t.columns.map(c => `${c.name} ${c.type === 'boolean' ? 'INTEGER' : c.type}`).join(', ')})`);
    const insert = db.prepare(`INSERT INTO ${t.name} VALUES (${t.columns.map(() => '?').join(', ')})`);
    for (const row of data.get(t.name)!) insert.run(...row.map(plain));
  }
  for (const s of catalog.functions.values()) {
    db.function(s.name, { deterministic: true, varargs: true }, (...args: any[]) => (args.includes(null) ? null : typed(answer(s.name, args), s.returns)) as any);
  }
  return sql => db.prepare(sql).all().map(row => Object.values(row) as Value[]);
}

// ---------------------------------------------------------------- random queries
interface Scope {
  readonly columns: readonly { readonly text: string; readonly type: SqlType }[];
}
export interface RandomQuery {
  readonly sql: string;
  /** SQL says in which order all rows come */
  readonly ordered: boolean;
  /** SQL says which rows there are: no LIMIT without a complete order */
  readonly definite: boolean;
  /** what a value depends on is not the order of rows: no GROUP_CONCAT */
  readonly portable: boolean;
}
export function query(r: Random): RandomQuery {
  let portable = true, aliases = 0;
  const type = (): SqlType => r.pick(['integer', 'integer', 'text', 'real', 'boolean'] as const);
  function expr(t: SqlType, s: Scope, depth: number, slowOnes = 25): string {
    const sub = (u: SqlType) => expr(u, s, depth - 1, slowOnes);
    const cols = s.columns.filter(c => c.type === t);
    if (depth <= 0 || r.chance(35)) {
      if (cols.length && !r.chance(12)) return r.pick(cols).text;
      return { integer: String(r.below(12)), real: `${r.below(20)}.${r.pick(['0', '5', '25'])}`, text: `'${r.pick(['late 3', 'toys', 'price', 'box', ''])}'`, boolean: r.pick(['TRUE', 'FALSE', 'NULL IS NULL']) }[t];
    }
    if (r.chance(slowOnes)) {
      const text = () => (s.columns.some(c => c.type === 'text') ? r.pick(s.columns.filter(c => c.type === 'text')).text : sub('text'));
      return { integer: () => `urgency(${text()})`, real: () => `score(${text()})`, text: () => (r.chance(70) ? `topic(${text()})` : `summary(${text()})`), boolean: () => (r.chance(75) ? `angry(${text()})` : `fits(${text()}, ${sub('integer')})`) }[t]();
    }
    if (r.chance(10)) return `coalesce(${sub(t)}, ${sub(t)})`;
    if (r.chance(10)) return `CASE WHEN ${sub('boolean')} THEN ${sub(t)}${r.chance(40) ? ` WHEN ${sub('boolean')} THEN ${sub(t)}` : ''}${r.chance(70) ? ` ELSE ${sub(t)}` : ''} END`;
    switch (t) {
      case 'integer': return r.pick([
        () => `(${sub('integer')} ${r.pick(['+', '-', '*', '/', '%'])} ${sub('integer')})`, () => `length(${sub('text')})`, () => `abs(${sub('integer')} - ${sub('integer')})`,
        () => `(-${sub('integer')})`, () => `instr(${sub('text')}, ${sub('text')})`,
      ])();
      case 'real': return r.pick([() => `(${sub('real')} ${r.pick(['+', '-', '*', '/'])} ${sub(r.pick(['real', 'integer']))})`, () => `abs(${sub('real')})`, () => `round(${sub('real')}, 1)`])();
      case 'text': return r.pick([
        () => `(${sub('text')} || ${sub(r.pick(['text', 'integer']))})`, () => `${r.pick(['lower', 'upper', 'trim'])}(${sub('text')})`,
        () => `substr(${sub('text')}, ${1 + r.below(3)}, ${r.below(6)})`, () => `replace(${sub('text')}, 'o', '0')`,
      ])();
      case 'boolean': {
        const u = r.pick(['integer', 'integer', 'text', 'real'] as const);
        return r.pick([
          () => `${sub(u)} ${r.pick(['=', '<>', '<', '<=', '>', '>='])} ${sub(u)}`, () => `${sub(u)} ${r.pick(['=', '<', '>'])} ${sub(u)}`,
          () => `(${sub('boolean')} ${r.pick(['AND', 'OR'])} ${sub('boolean')})`, () => `(${sub('boolean')} ${r.pick(['AND', 'OR'])} ${sub('boolean')})`,
          () => `NOT (${sub('boolean')})`, () => `(${sub(type())}) IS ${r.pick(['', 'NOT '])}NULL`, () => `${sub('text')} LIKE '${r.pick(['%o%', 'b_x%', '%3', 'toys'])}'`,
          () => `${sub('integer')} BETWEEN ${r.below(5)} AND ${5 + r.below(10)}`, () => `${sub('integer')} IN (${r.below(5)}, ${r.below(9)}, ${r.below(20)})`,
        ])();
      }
    }
  }
  const all: Record<string, Columns> = { reviews: REVIEWS, products: PRODUCTS };
  /** a table or a query in FROM, and what it offers */
  function relation(depth: number): { text: string; alias: string; scope: Scope } {
    const alias = `t${++aliases}`;
    if (depth > 0 && r.chance(25)) {
      const q = select(depth - 1, true);
      return { text: `(${q.sql}) AS ${alias}`, alias, scope: { columns: q.types.map((t, i) => ({ text: `${alias}.c${i}`, type: t })) } };
    }
    const name = r.pick(['reviews', 'reviews', 'products']);
    return { text: `${name} AS ${alias}`, alias, scope: { columns: Object.entries(all[name]).map(([c, t]) => ({ text: `${alias}.${c}`, type: t })) } };
  }
  function select(depth: number, inner = false): { sql: string; types: SqlType[]; ordered: boolean; definite: boolean } {
    const first = relation(depth);
    let scope = first.scope, from = first.text, definite = true;
    for (let n = r.pick([0, 0, 1, 1, 2]); n > 0; n--) {
      const next = relation(depth - 1), both = { columns: [...scope.columns, ...next.scope.columns] };
      const how = r.pick(['JOIN', 'JOIN', 'LEFT JOIN', 'LEFT JOIN', ',']);
      const same = (t: SqlType, slowOnes: number) => `${expr(t, scope, r.below(2), slowOnes)} = ${expr(t, next.scope, r.below(2), slowOnes)}`;
      const on = [same(r.pick(['integer', 'integer', 'text']), how === 'LEFT JOIN' ? 0 : 8), ...(r.chance(25) ? [expr('boolean', both, 1, 0)] : [])].join(' AND ');
      from += how === ',' ? `, ${next.text}` : ` ${how} ${next.text} ON ${on}`;
      scope = both;
    }
    const where = r.chance(70) ? ` WHERE ${Array.from({ length: 1 + r.below(3) }, () => expr('boolean', scope, 2)).join(' AND ')}` : '';
    const types = Array.from({ length: 1 + r.below(3) }, type), out: string[] = [];
    let tail = '', distinct = '', sortable: string[] = [];
    if (r.chance(30)) {
      const keys = Array.from({ length: r.below(3) }, () => { const t = r.pick(['integer', 'text', 'boolean'] as const); return { text: expr(t, scope, 1), type: t }; });
      types.length = 0;
      const agg = (): { text: string; type: SqlType } => r.pick([
        () => ({ text: 'count(*)', type: 'integer' as const }), () => ({ text: `count(${r.pick(['', 'DISTINCT '])}${expr(type(), scope, 1)})`, type: 'integer' as const }),
        () => { const t = r.pick(['integer', 'real'] as const); return { text: `sum(${r.chance(15) ? 'DISTINCT ' : ''}${expr(t, scope, 1)})`, type: t }; },
        () => ({ text: `avg(${expr('integer', scope, 1)})`, type: 'real' as const }),
        () => { const t = r.pick(['integer', 'real', 'text'] as const); return { text: `${r.pick(['min', 'max'])}(${expr(t, scope, 1)})`, type: t }; },
        () => { if (inner || r.chance(70)) return { text: 'count(*)', type: 'integer' as const }; portable = false; return { text: `group_concat(${expr('text', scope, 1)}, '|')`, type: 'text' as const }; },
      ])();
      for (const x of [...keys.filter(() => r.chance(80)), ...Array.from({ length: 1 + r.below(2) }, agg)]) { out.push(x.text); types.push(x.type); }
      if (keys.length) tail += ` GROUP BY ${keys.map(k => k.text).join(', ')}`;
      if (keys.length && r.chance(30)) tail += ` HAVING ${r.pick(['count(*) > 1', 'count(*) < 4', 'min(1) = 1'])}`;
      sortable = [...keys.map(k => k.text), 'count(*)'];
    } else {
      types.forEach(t => out.push(expr(t, scope, 2)));
      if (r.chance(20)) distinct = 'DISTINCT ';
      sortable = distinct ? out.map((_, i) => String(i + 1)) : Array.from({ length: 1 + r.below(2) }, () => expr(r.pick(['integer', 'text', 'real']), scope, 1));
    }
    const complete = !tail && !distinct ? scope.columns.filter(c => /\.id$/.test(c.text) || depth >= 0 && /\.c\d+$/.test(c.text)).map(c => c.text) : [];
    let ordered = false;
    if (r.chance(inner ? 15 : 55)) {
      // a sort by every output column decides everything that can be seen
      const full = r.chance(60), keys = [...new Set([...sortable.filter(() => r.chance(80)), ...(full ? [...complete, ...out.map((_, i) => String(i + 1))] : [])])];
      if (keys.length) {
        tail += ` ORDER BY ${keys.map(k => k + r.pick(['', ' DESC'])).join(', ')}`;
        ordered = full;
      }
    }
    if (r.chance(inner ? 15 : 45)) {
      tail += ` LIMIT ${r.below(8)}${r.chance(25) ? ` OFFSET ${r.below(4)}` : ''}`;
      definite = ordered;
    }
    return { sql: `SELECT ${distinct}${out.map((x, i) => `${x} AS c${i}`).join(', ')} FROM ${from}${where}${tail}`, types, ordered, definite };
  }
  const q = select(2);
  return { sql: q.sql, ordered: q.ordered, definite: q.definite && !/LIMIT.*\) AS/.test(q.sql), portable };
}

/**
 * A query whose rows ask a lot and get in each other's way: conditions that ask, below limits and distincts, which can
 * be inside each other. `query` has all of the language in it, but few of its rows wait for one another.
 */
export function contested(r: Random): RandomQuery {
  const slow = (t: string) => r.pick([
    `angry(${t}.body)`, `angry(${t}.body)`, `NOT angry(${t}.body)`, `fits(${t}.body, ${t}.stars)`, `topic(${t}.body) <> 'price'`, `urgency(${t}.body) > 1`, `angry(${t}.note)`, `score(${t}.body) < 1.5`,
  ]);
  const where = (t: string, n: number) => [...(r.chance(30) ? [`${t}.stars < 5`] : []), ...Array.from({ length: n }, () => slow(t))].map(x => (r.chance(10) ? `(${x} OR ${slow(t)})` : x)).join(' AND ');
  const limit = () => ` LIMIT ${1 + r.below(7)}${r.chance(20) ? ` OFFSET ${r.below(4)}` : ''}`;
  const order = (t: string) => r.pick(['', '', ` ORDER BY ${t}.day DESC, ${t}.id`, ` ORDER BY ${t}.stars, ${t}.id DESC`, ` ORDER BY ${t}.stars, urgency(${t}.body), ${t}.id`]);
  const rows = (depth: number): string => {
    if (!depth || r.chance(50)) return 'reviews';
    const t = `i${depth}`, all = ['id', 'product', 'stars', 'day', 'body', 'note'].map(c => `${t}.${c}`).join(', ');
    return `(SELECT ${r.pick([`${t}.*`, `${t}.*`, `DISTINCT ${all}`])} FROM ${rows(depth - 1)} AS ${t} WHERE ${where(t, 1)}${r.chance(70) ? order(t) : ''}${limit()})`;
  };
  // the last one finds several rows, which all want a seat at once
  const from = rows(3), join = r.pick(['', '', '', ' JOIN products AS p ON p.id = t.product', ' LEFT JOIN products AS p ON p.id = t.product', ' JOIN products AS p ON p.maker = t.stars', ' JOIN products AS p ON p.maker = t.stars']);
  const kind = r.pick(['rows', 'rows', 'distinct', 'distinct', 'groups']), condition = where('t', 1 + r.below(2)) + (join && r.chance(60) ? ' AND fits(p.name, t.id + p.id)' : '');
  const whole = (out: string, tail: string, ordered: boolean): RandomQuery => ({
    sql: `SELECT ${out} FROM ${from} AS t${join} WHERE ${condition}${tail}`, ordered, definite: from === 'reviews' && (ordered || !/LIMIT/.test(tail)), portable: true,
  });
  if (kind === 'distinct') {
    const out = r.pick(['t.product', 't.stars', 't.product, t.stars', 't.day', 'topic(t.note), t.stars', ...(join ? ['p.category', 'p.name, t.stars'] : [])]);
    return whole(`DISTINCT ${out}`, r.chance(40) ? '' : limit(), false);
  }
  if (kind === 'groups') {
    const best = r.pick(['max(t.id)', 'min(t.id)', 'max(t.day)', 'count(*)', 'count(DISTINCT topic(t.body))', 'sum(urgency(t.body))']);
    if (r.chance(30)) return whole(best, '', true);
    const key = r.pick(['t.product', 't.stars', 'topic(t.note)']);
    return whole(`${key}, ${best}`, ` GROUP BY ${key}${r.chance(30) ? ' HAVING count(*) > 1' : ''}${r.pick(['', limit(), ` ORDER BY 1${limit()}`])}`, false);
  }
  const tail = order('t');
  return whole(r.pick(['t.id', 't.id, summary(t.body)', 't.id, topic(t.body)', 't.body, urgency(t.note)']), tail + limit(), tail !== '' && !/maker/.test(join));
}
/** Tables and a query for a seed: one with a bit of everything, or one whose rows compete. */
export function problem(r: Random): { facts: Facts; q: RandomQuery } {
  return r.chance(50) ? { facts: tables(r, 15 + r.below(45)), q: contested(r) } : { facts: tables(r), q: query(r) };
}

// ---------------------------------------------------------------- running a program by hand
export interface Driven {
  readonly rows: Value[][];
  /** each question that was asked, once for each time */
  readonly asked: string[];
  /** questions whose answers nobody wanted any more */
  readonly dropped: number;
  readonly restores: number;
}
/**
 * Runs a compiled program with answers in random order. `restore`: from time to time its memory is copied and a new
 * instance goes on with the copy, while calls that were out are forgotten and made again. `ahead`: how many rows it
 * looks ahead changes on the way, up to this many and down to none.
 */
export function drive(code: Compiled, module: WebAssembly.Module, storage: Storage, r: Random, { ahead = 0, restore = false } = {}): Driven {
  let m = new Memory(code, module, storage), restores = 0, dropped = 0;
  const set = () => { m.set(m.header('window'), 1 + r.below(30)); m.set(m.header('ahead'), ahead && r.below(ahead + 1)); };
  const asked: string[] = [], out: number[] = [];
  set();
  for (let turn = 0; turn < 50_000; turn++) {
    if (restore && r.chance(8)) {
      m = new Memory(code, module, storage, m.save());
      asked.splice(asked.length - out.length); // they are asked again
      out.length = 0;
      restores++;
      set();
    }
    if (ahead && r.chance(20)) set();
    const status = m.run.step(1 + r.below(20));
    if (status === FINISHED) return { rows: m.rows(), asked, dropped, restores };
    if (status === MORE) continue;
    const open = () => m.get(m.header('unanswered')), before = open();
    for (let i = 0; i < out.length; i++) {
      if (m.run.wanted(out[i])) continue;
      m.run.forget(out.splice(i--, 1)[0]);
      dropped++;
    }
    for (let c; (c = m.run.next_call()); ) {
      out.push(c);
      const { fn, args } = m.call(c);
      asked.push(fn + keyText(args));
    }
    if (open() < before) continue; // nobody wants those calls any more, so there is room for new ones
    if (!out.length) throw new Error('stuck: no row can go on, and no question is open');
    // answers come one at a time or several at once
    for (let n = 1 + (r.chance(30) ? r.below(4) : 0); n > 0 && out.length; n--) {
      const [c] = out.splice(r.below(out.length), 1), { fn, args } = m.call(c);
      // keep `asked` in step with `out`: those that are out come last
      const key = fn + keyText(args), at = asked.lastIndexOf(key);
      asked.splice(at, 1);
      asked.splice(asked.length - out.length, 0, key);
      m.answer(c, answer(fn, args));
    }
  }
  throw new Error('goes on for ever');
}
