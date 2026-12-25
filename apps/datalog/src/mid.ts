// The joins of a compiled program as Mid functions over relations in linear memory. The plans are the ones that
// execute.ts runs. A constant is a word that the host has given out (constants.ts). A relation is an array of rows that
// only grows, so the views of semi-naive evaluation are ranges of row numbers between five marks:
//
//   0 …………… base …………… start …………… lo …………… hi …………… n
//   | no longer | before the | earlier  |  last  | found, not
//   |   valid   |   batch    |  rounds  |  round | yet visible
//
// An insert variant reads what the batch has added, [start, hi), a round variant what the last round has added, [lo, hi).
// An index contains exactly the visible rows, [0, hi). The first evaluation is an update of empty relations.
//
// Rows can die, and stay where they are, for snapshots and in case the batch fails:
// - A group that has to start again leaves its rows behind: `base` moves up to where the new ones begin.
// - Each other row that dies has a fate: a row number from 1. The row is dead for a view that ends there or later. If a
//   better value takes its place, the fate is the number of that row, so a round does not depend on the order in which
//   it finds its rows. If a repair takes it out, the fate is a number that no row has, just behind the last version.
// A new row links to the newest one with the same columns from before the batch. So it is known which rows are really new.
// A sum that changes is a new row, too. It begins with what the old one had, and gets its value when all matches are found.
//
// With `repairs`, there are also functions that take rows out one by one, as in repair.ts. The number of a row is its
// height, or if a recursive group has several relations, its rank: the number of the round that found it.
import type { AnyBuilder, AnyValue as V, StageGraph } from '@go-go-golems/compiler-toolkit';
import { tk } from '@go-go-golems/compiler-toolkit';
import { mid, verifyMid } from '@go-go-golems/ctk-mid';
import type { Label, MidProgram } from '@go-go-golems/ctk-mid';
import { Constants, fits, tooLarge } from './constants.ts';
import { Emit } from './emit.ts';
import type { Value } from './parser.ts';
import type { JoinStep, Plan, Program, Schedule } from './plan.ts';
import { HERE, ROW } from './repair.ts';
import type { BoundAtom, Fact, Operand, Predicate } from './resolve.ts';

export { open } from './linear.ts';
export type { LinearDatabase, LinearOptions, LinearReport } from './linear.ts';

/** Room for rows, a power of two: for every relation, or by name. */
export type Room = number | Readonly<Record<string, number>>;
export interface LowerOptions {
  /** 2 ** 20 where nothing is given. `open` gives a relation more when it is full. */
  rows?: Room;
  /** The most bytes of linear memory, 4 GB unless given. */
  limit?: number;
  /** Also make the functions that take rows out one by one. Without them, `open` makes them at the first removal. */
  repairs?: boolean;
}
/** A relation in linear memory. */
export interface Area extends Predicate {
  /** in rows */
  readonly room: number;
  /** the address of row 0 */
  readonly rows: number;
  /** If the relation can lose rows: the address of one word for each row. From 1 to 2 ** 31: views that end there or later do not contain the row. */
  readonly fates?: number;
  /** If a row can be found again: one word for each row, with the number, from 1, of the newest row with the same columns from before its batch, or 0. */
  readonly links?: number;
  /** In a recursive group of several relations: one word for each row, and some match gives it from rows with smaller ones. */
  readonly ranks?: number;
  /** For sums: 64 bits for each row, how many matches are in it. */
  readonly numbers?: number;
  /** If its values can improve each other: one word for each row, with the address of the row whose value is a part of its own, or 0. */
  readonly origins?: number;
}
/** What the module keeps for each group, a word each. Only `matches` and `clock` outlive a batch. */
export const STATE = ['matches', 'clock', 'mode', 'lost', 'doubts', 'out', 'back', 'spent'] as const;
export const MODES = ['none', 'insert', 'repair', 'rebuild', 'gave up'] as const;
export interface Lowered {
  readonly program: MidProgram;
  readonly bytes: number;
  /** by predicate ID */
  readonly relations: readonly Area[];
  /** With `repairs`: for each group of the program, the address of its STATE. */
  readonly groups?: readonly { readonly predicates: readonly string[]; readonly at: number }[];
  /** those of the rules, in the order of their words */
  readonly constants: readonly Value[];
  readonly facts: readonly Fact[];
  /** The same program with other room. A relation that is not named keeps its own. */
  resized(rows: Room): Lowered;
  /** The same program and room, with `repairs`. */
  repairing(): Lowered;
}

interface Index { columns: readonly number[]; heads: number; next: number }
/** `list`: with `repairs`, the numbers of the rows that the batch has lost so far. `totals`: 64 bits for each new sum, until it is finished. */
interface Table extends Area { fates?: number; links?: number; ranks?: number; numbers?: number; origins?: number; list?: number; totals?: number; slots: number; indexes: Map<string, Index> }
interface Group { readonly plan: Schedule; readonly g: number; readonly at: number }
/** The rows from `from` to `to` that one goal reads. */
interface Reads {
  readonly from: V;
  readonly to: V;
  /** Without the rows that are dead for a view that ends here. */
  readonly at?: V;
  /** Rows behind `to` are on the chains, too. */
  readonly beyond?: boolean;
  /** Jumps to `skip` if the row does not belong to the view. */
  readonly but?: (r: V, skip: Label) => void;
  /** Only this row, instead of a range. */
  readonly one?: V;
}
/** What a function does with the matches of a plan. */
interface Use {
  reads(c: Emit, step: JoinStep, t: Table): Reads;
  /** A negated goal holds if its row is not there now (1), was not there before the batch (2), or both (3). */
  absent(goal: BoundAtom): 1 | 2 | 3;
  /** A match is complete. `read` gives its values. */
  found(c: Emit, read: (x: Operand) => V, origin: () => V): void;
  /** the columns of the head, if they are known from the start */
  readonly asked?: readonly V[];
  /** Leaves the function when the repair has spent too much. Then every row that is read counts. */
  readonly leave?: () => void;
}

/** `insert` variants over empty relations do the work of `seed` variants, unless a rule has nothing but negated goals. */
const needed = (v: Plan) => v.phase !== 'seed' || !v.steps.length;
const MOST = 2 ** 31 - 1, MARK = 0xc0000000;
const isSum = ({ component }: Schedule) => component.predicates[0].aggregate === 'sum';

export function lower(source: Program, { rows: room = {}, limit = 2 ** 32, repairs = false }: LowerOptions = {}): Lowered {
  const { bound, plans } = source, { predicates } = bound;
  if (typeof room !== 'number') for (const name of Object.keys(room)) if (!predicates.some(p => p.name === name)) throw Error('rows: unknown predicate ' + name);
  let end = 65536;
  const take = (words: number) => { const at = end; end += 4 * words; return at; };
  const tables = predicates.map((p): Table => {
    const size = typeof room === 'number' ? room : Object.hasOwn(room, p.name) ? room[p.name] : 2 ** 20;
    if (size < 1 || !Number.isInteger(Math.log2(size))) throw Error(`rows: ${size} is not a power of two`);
    return { ...p, room: size, rows: take(size * p.arity), slots: take(2 * size), indexes: new Map() };
  });
  // Without removals, a group starts again if a relation that it negates changes, or if one that it reads loses a row. So its own can lose rows.
  const losing = new Set(tables.filter(t => t.aggregate || repairs).map(t => t.id)), starting = new Set<Schedule>(), groups: Group[] = [];
  let queue = 0;
  for (const plan of plans) {
    const { negated, dependencies, predicates, improves, recursive, repairable } = plan.component, own = predicates.map(p => tables[p.id]), sums = isSum(plan);
    if (repairs || sums || negated.length || dependencies.some(d => losing.has(d.id))) { starting.add(plan); for (const t of own) { losing.add(t.id); t.links = take(t.room); } }
    if (improves) for (const t of own) if (t.aggregate) t.origins = take(t.room);
    if (repairs && repairable && !sums) {
      if (recursive && own.length > 1) for (const t of own) t.ranks = take(t.room);
      queue = Math.max(queue, own.reduce((n, t) => n + t.room, 0));
    }
    groups.push({ plan, g: groups.length, at: repairs ? take(STATE.length) : 0 });
  }
  for (const id of losing) { tables[id].fates = take(tables[id].room); if (repairs) tables[id].list = take(tables[id].room); }
  if (end % 8) take(1);
  for (const t of tables) if (t.aggregate === 'sum') { t.numbers = take(2 * t.room); t.totals = take(2 * t.room); }
  const heap = take(2 * queue), groupOf: Readonly<Record<number, Group>> = Object.fromEntries(groups.flatMap(group => group.plan.component.predicates.map(({ id }) => [id, group])));
  const isInside = (plan: Plan, { predicate }: BoundAtom) => groupOf[predicate.id] === groupOf[plan.rule.head.predicate.id];
  // Can the hash table find the row? It knows all columns, or all but an aggregate. If a better value has been found that
  // is not visible yet, it leads there, and the match is left out. The next round finds one with the better value.
  const direct = ({ atom: { predicate }, key }: JoinStep) => { const known = predicate.arity - (predicate.aggregate ? 1 : 0); return repairs && key[known - 1] === known - 1; };
  const variants = plans.flatMap(s => s.variants.filter(needed));
  for (const plan of [...variants, ...repairs ? plans.flatMap(s => [...s.negated, ...isSum(s) ? [] : s.checks]) : []]) for (const step of plan.steps) {
    const { atom, key } = step, { indexes, room } = tables[atom.predicate.id];
    if (key.length && !indexes.has(key.join()) && !direct(step)) indexes.set(key.join(), { columns: key, heads: take(room), next: take(room) });
  }
  if (end > Math.min(limit, 2 ** 32)) throw Error(`the relations need ${end} bytes, more than ${limit < 2 ** 32 ? 'the limit of ' + limit : '4 GB'}: ask for fewer rows`);
  const pages = Math.ceil(end / 65536), constants = new Constants();
  for (const { head, body, sum } of bound.rules) {
    for (const { args } of [head, ...body]) for (const x of args) if (typeof x !== 'number') constants.word(x);
    for (const x of sum?.of ?? []) if (typeof x === 'bigint' && !fits(x)) throw tooLarge(head.predicate.name, x);
  }

  // The marks of each relation are globals. `replaced` counts the dead rows from `base` on. `was`, `end` and `size` belong
  // to the version before the batch: its first row, the row behind it, and how many are valid. `lost` says that one of
  // these is gone, and with `repairs`, how many are in the list.
  const MARKS = ['start', 'lo', 'hi', 'n', 'base', 'replaced', 'was', 'end', 'size', 'lost'] as const, own = MARKS.length * tables.length;
  const [start, lo, hi, count, base, replaced, was, ended, size, lost] = MARKS.map((_, k) => ({ id }: Predicate) => MARKS.length * id + k);
  // Is this the first evaluation? In which group has `update` paused, from 1, and after how many rounds of it? Why has a
  // rule failed, and at which word? For repairs: rows read and other work in the same unit, and how much is allowed. The
  // mark of rows that are or were in the queue in this batch. The rows in the queue.
  const GLOBALS = ['first', 'paused', 'rounds', 'fault', 'word', 'spent', 'allowed', 'mark', 'waiting'];
  const [FIRST, PAUSED, ROUNDS, FAULT, WORD, SPENT, ALLOWED, DOUBT, WAITING] = GLOBALS.map((_, k) => own + k);
  const p = mid.program({
    mems: [{ limits: { min: pages, max: pages } }], exports: [{ name: 'memory', kind: 'memory', index: 0 }],
    globals: Array.from({ length: own + GLOBALS.length }, () => ({ type: { type: 'i32', mutable: true }, init: [{ op: 'i32.const', value: 0 }] })) as any,
  });
  const define = (name: string, params: number | readonly ('i32' | 'i64')[], results: ('i32' | 'i64')[], body: (c: Emit, ...xs: V[]) => void) => {
    const f = p.declare(name, typeof params === 'number' ? Array(params).fill('i32') : [...params], results);
    p.define(f, (b: AnyBuilder, ...xs: V[]) => body(new Emit(b), ...xs));
    return f;
  };
  // The name of a function that belongs to a relation contains a space. So a relation can be called `memory` or `update`.
  const exported = (name: string, arity: number, results: 'i32'[], body: (c: Emit, ...xs: V[]) => void) => {
    const f = define(name, arity, results, body);
    p.exportFunction(name, f);
    return f;
  };

  /** the number of the first valid row */
  const first = (c: Emit, t: Predicate) => losing.has(t.id) ? c.get(base(t)) : c.i(0);
  const valid = (c: Emit, t: Predicate) => {
    const rows = c.b['i32.sub'](c.get(count(t)), first(c, t));
    return t.aggregate || repairs ? c.b['i32.sub'](rows, c.get(replaced(t))) : rows;
  };
  const dead = (c: Emit, t: Table, r: V, at: V) => c.less(c.add(c.load(c.word(t.fates!, r)), -1), at);
  /** The columns by which a row is found: with an aggregate, all others. */
  const keyOf = (t: Predicate, row: V[]) => t.aggregate ? row.slice(0, t.arity - 1) : row;
  const lastOf = (c: Emit, t: Table, r: V) => c.column(c.row(t, r), t.arity - 1);
  const columns = (c: Emit, t: Table, r: V) => { const row = c.row(t, r); return Array.from({ length: t.arity }, (_, k) => c.load(c.column(row, k))); };
  const state = (g: number, word: typeof STATE[number]) => groups[g].at + 4 * STATE.indexOf(word);
  const told = (c: Emit, g: number, word: typeof STATE[number]) => c.load(c.i(state(g, word)));
  const tell = (c: Emit, g: number, word: typeof STATE[number], v: V) => c.store(c.i(state(g, word)), v);
  const more = (c: Emit, g: number, word: typeof STATE[number], by: V | number = 1) => tell(c, g, word, c.add(told(c, g, word), by));
  /** Look for a row in the hash table. At `found`, r is the number of the newest row with these columns, from 1. */
  const search = (c: Emit, t: Table, key: V[], found: Label, absent: Label): { slot: V; r: V } => {
    const { b } = c, probe = c.label('probe', ['i32'], true);
    c.goto(probe, c.hash(key, 2 * t.room));
    const [h] = c.bind(probe), slot = c.word(t.slots, h), r = c.load(slot);
    c.branchOut(b['i32.eqz'](r), absent);
    const row = c.row(t, c.add(r, -1));
    if (key.length) {                                                // without columns, the only row is the one
      const other = c.label('other');
      key.forEach((x, k) => c.branchOut(b['i32.ne'](c.load(c.column(row, k)), x), other));
      c.goto(found);
      c.bind(other);
      c.goto(probe, b['i32.and'](c.add(h, 1), c.i(2 * t.room - 1)));
    } else c.goto(found);
    c.seal(probe);
    return { slot, r };
  };
  /** The host reads why, and says it (linear.ts). */
  const fail = (c: Emit, { id }: Predicate, why: 0 | 1, word: V) => { c.set(FAULT, c.i(2 * id + 2 + why)); c.set(WORD, word); c.b.unreachable(); };
  /** The number that a word stands for: the word of n is 2n + 1. */
  const integer = (c: Emit, word: V) => c.b['i64.shr_s'](c.b['i64.extend_i32_s'](word), c.b['i64.const'](1n));
  /** The word with this value, if it has room for it. */
  const narrow = (c: Emit, t: Predicate, wide: V): V => {
    const word = c.b['i32.wrap_i64'](wide);
    c.rarely(c.b['i64.ne'](c.b['i64.extend_i32_s'](word), wide), () => fail(c, t, 1, word));
    return word;
  };
  /** The row is not valid any more, and it was before the batch. */
  const lose = (c: Emit, t: Table, r: V) => { const k = c.get(lost(t)); c.store(c.word(t.list!, k), r); c.set(lost(t), c.add(k, 1)); };

  // insert(row) -> 1 if it is new, or better than the one with its key. Slots hold row numbers from 1, so that empty
  // memory is an empty table. If there are origins, the last argument is that of the row.
  const insert = tables.map(t => exported('insert ' + t.name, t.arity + (t.origins ? 1 : 0), ['i32'], (c, ...args) => {
    const { b } = c, found = c.label('found'), known = c.label('known'), full = c.label('full'), fresh = c.label('fresh', t.links ? ['i32'] : []), absent = t.links ? c.label('absent') : fresh;
    const xs = args.slice(0, t.arity), { slot, r } = search(c, t, keyOf(t, xs), found, absent);
    if (t.links) { c.bind(absent); c.goto(fresh, c.i(0)); }
    c.bind(found);
    if (losing.has(t.id)) {
      const old = c.add(r, -1), missing = c.label('missing');
      c.branchOut(c.less(old, c.get(base(t))), missing);
      if (repairs) c.branchOut(dead(c, t, old, c.get(hi(t))), missing);
      if (t.aggregate && t.aggregate !== 'sum') {
        const value = xs[t.arity - 1], place = lastOf(c, t, old), seen = c.label('seen');
        c.branchOut(b[t.aggregate === 'min' ? 'i32.ge_s' : 'i32.le_s'](value, c.load(place)), known);
        c.branchOut(c.less(old, c.get(hi(t))), seen);
        c.store(place, value);                                       // no view and no version contains the row yet
        if (t.origins) c.store(c.word(t.origins, old), args[t.arity]);
        c.ret(c.i(1));
        c.bind(seen);
        c.set(replaced(t), c.add(c.get(replaced(t)), 1));
        c.store(c.word(t.fates!, old), c.add(c.get(count(t)), 1));
        if (repairs) {
          const before = c.label('before');
          c.branch(c.less(old, c.get(ended(t))), before, missing);
          c.bind(before);
          lose(c, t, old);
        } else c.set(lost(t), b['i32.or'](c.get(lost(t)), c.less(old, c.get(ended(t)))));
        c.goto(missing);
      } else c.goto(known);
      c.bind(missing);
      if (t.links) c.goto(fresh, b.select(r, c.load(c.word(t.links, old)), c.less(old, c.get(ended(t))))); else c.goto(fresh);
    } else c.goto(known);
    c.bind(known);
    c.ret(c.i(0));
    const [link] = c.bind(fresh), n = c.get(count(t));
    c.branchOut(b['i32.ge_u'](n, c.i(t.room)), full);
    const place = c.row(t, n);
    xs.forEach((x, k) => c.store(c.column(place, k), x));
    if (t.links) c.store(c.word(t.links, n), link);
    if (t.ranks) c.store(c.word(t.ranks, n), c.add(told(c, groupOf[t.id].g, 'clock'), 1));
    if (t.origins) c.store(c.word(t.origins, n), args[t.arity]);
    c.store(slot, c.add(n, 1));
    c.set(count(t), c.add(n, 1));
    c.ret(c.i(1));
    c.bind(full);
    b.unreachable();
  }));
  // tally(key…, value, by): a match that gives this key is new (by = 1) or lost (-1). `value` is what it adds, with this sign.
  const tally = new Map(tables.filter(t => t.numbers !== undefined).map(t => [t.id, define('tally ' + t.name, [...Array(t.arity - 1).fill('i32'), 'i64', 'i64'], [], (c, ...args) => {
    const { b } = c, numbers = t.numbers!, totals = t.totals!, key = args.slice(0, t.arity - 1), [value, by] = args.slice(t.arity - 1);
    const found = c.label('found'), absent = c.label('absent'), missing = c.label('missing'), here = c.label('here'), full = c.label('full'), fresh = c.label('fresh', ['i32', 'i64', 'i64']), { slot, r } = search(c, t, key, found, absent);
    c.bind(absent);
    c.goto(fresh, c.i(0), by, value);
    c.bind(found);
    const old = c.add(r, -1);
    c.branchOut(c.less(old, c.get(base(t))), missing);
    c.branchOut(b['i32.ge_u'](old, c.get(hi(t))), here);
    if (repairs) c.branchOut(dead(c, t, old, c.get(hi(t))), missing);
    // The sum from before the batch. A new row takes its place.
    c.store(c.word(t.fates!, old), c.add(c.get(count(t)), 1));
    c.set(replaced(t), c.add(c.get(replaced(t)), 1));
    if (repairs) lose(c, t, old);
    c.goto(fresh, r, c.add64(c.get64(numbers, old), by), c.add64(integer(c, c.load(lastOf(c, t, old))), value));
    // This batch has made the row, and nobody can see it yet.
    c.bind(here);
    c.set64(numbers, old, c.add64(c.get64(numbers, old), by));
    c.set64(totals, old, c.add64(c.get64(totals, old), value));
    c.ret();
    c.bind(missing);
    c.goto(fresh, b.select(r, c.load(c.word(t.links!, old)), c.less(old, c.get(ended(t)))), by, value);
    const [link, number, total] = c.bind(fresh), n = c.get(count(t)), next = c.add(n, 1);
    c.branchOut(b['i32.ge_u'](n, c.i(t.room)), full);
    key.forEach((x, k) => c.store(c.column(c.row(t, n), k), x));
    c.store(c.word(t.links!, n), link);
    c.set64(numbers, n, number);
    c.set64(totals, n, total);
    c.store(slot, next);
    c.set(count(t), next);
    c.ret();
    c.bind(full);
    b.unreachable();
  })]));
  // finish(): all matches are found. Each new row gets its value, or is dead at once if it has no match any more.
  const finish = new Map([...tally.keys()].map(id => tables[id]).map(t => [t.id, define('finish ' + t.name, 0, [], c => {
    const { b } = c;
    c.each(c.get(hi(t)), c.get(count(t)), (r, next) => {
      const none = c.label('none'), some = c.label('some'), done = c.label('done');
      c.branch(b['i64.eqz'](c.get64(t.numbers!, r)), none, some);
      c.bind(none);
      c.store(c.word(t.fates!, r), next);
      c.set(replaced(t), c.add(c.get(replaced(t)), 1));
      c.goto(done);
      c.bind(some);
      const total = c.get64(t.totals!, r);
      c.store(lastOf(c, t, r), narrow(c, t, c.add64(c.add64(total, total), b['i64.const'](1n))));
      c.goto(done);
      c.bind(done);
    });
    c.ret();
  })]));
  // again(r) -> 1 if this new row stands for one that was valid before the batch.
  const again = new Map(tables.filter(t => t.links).map(t => [t.id, define('again ' + t.name, 1, ['i32'], (c, r) => {
    const { b } = c, no = c.label('no'), old = c.add(c.load(c.word(t.links!, r)), -1);   // 0 - 1 is behind `end`
    c.branchOut(b['i32.ge_u'](old, c.get(ended(t))), no);
    c.branchOut(c.less(old, c.get(was(t))), no);
    c.branchOut(dead(c, t, old, c.get(ended(t))), no);
    c.ret(t.aggregate ? b['i32.eq'](c.load(lastOf(c, t, r)), c.load(lastOf(c, t, old))) : c.i(1));
    c.bind(no);
    c.ret(c.i(0));
  })]));
  // there(row) -> 1 if exactly this one is valid now, and with `repairs`, 2 more if it was before the batch. Only finished
  // relations are negated, so all their rows are visible.
  const there = new Map([...new Set(plans.flatMap(s => s.component.negated))].map(({ id }) => {
    const t = tables[id];
    return [id, define('there ' + t.name, t.arity, ['i32'], (c, ...xs) => {
      const { b } = c, found = c.label('found'), absent = c.label('absent'), { r } = search(c, t, keyOf(t, xs), found, absent), same = (r: V) => t.aggregate ? b['i32.eq'](c.load(lastOf(c, t, r)), xs[t.arity - 1]) : c.i(1);
      c.bind(found);
      const at = c.add(r, -1);
      if (!repairs) {
        c.ret(b['i32.and'](same(at), b['i32.gt_u'](r, first(c, t))));
      } else {
        const now = b['i32.and'](same(at), b['i32.gt_u'](b['i32.ge_u'](at, c.get(base(t))), dead(c, t, at, c.get(hi(t)))));
        const old = t.links ? b.select(at, c.add(c.load(c.word(t.links, at)), -1), c.less(at, c.get(ended(t)))) : at, never = c.label('never');
        c.branchOut(b['i32.or'](b['i32.ge_u'](old, c.get(ended(t))), c.less(old, c.get(was(t)))), never);
        const before = b['i32.gt_u'](same(old), dead(c, t, old, c.get(ended(t))));
        c.ret(b['i32.or'](now, b['i32.shl'](before, c.i(1))));
        c.bind(never);
        c.ret(now);
      }
      c.bind(absent);
      c.ret(c.i(0));
    })];
  }));
  // restore(count): the host has copied `count` rows to the beginning of the area. Insert each where it stands.
  for (const t of tables) exported('restore ' + t.name, 1, [], (c, rows) => {
    c.each(c.i(0), rows, r => { c.call(insert[t.id], ...columns(c, t, r), ...t.origins ? [c.i(0)] : []); });
    c.ret();
  });
  // advance(): the rows that were found become visible, and enter the indexes. The newest row of a key comes first.
  const advance = tables.map(t => define('advance ' + t.name, 0, [], c => {
    const from = c.get(hi(t)), to = c.get(count(t));
    c.set(lo(t), from);
    c.set(hi(t), to);
    if (t.indexes.size) c.each(from, to, (r, next) => {
      const row = c.row(t, r);
      for (const index of t.indexes.values()) {
        const head = c.word(index.heads, c.hash(index.columns.map(k => c.load(c.column(row, k))), t.room));
        c.store(c.word(index.next, r), c.load(head));
        c.store(head, next);
      }
    });
    c.ret();
  }));

  /** The body of a function that goes through the matches of a plan. */
  function join(c: Emit, plan: Plan, { reads, absent, found, asked, leave }: Use) {
    const { b } = c, { head, body, sum } = plan.rule, target = tables[head.predicate.id], slots: V[] = [];
    const read = (x: Operand): V => typeof x === 'number' ? slots[x] : c.i(constants.word(x));
    const test = (goals: readonly BoundAtom[], otherwise: Label) => {
      for (const a of goals) {
        const is = c.call(there.get(a.predicate.id)!, ...a.args.map(read));
        c.branchOut(repairs ? b['i32.and'](is, c.i(absent(a))) : is, otherwise);
      }
    };
    // What comes from an aggregate is an integer, and the compiler has looked at the constants.
    const integers = new Set(body.flatMap(a => a.predicate.aggregate && !a.negated ? [a.args.at(-1)!] : []));
    const total = (of: readonly Operand[]): V => {
      for (const x of of) if (typeof x === 'number' && !integers.has(x)) c.rarely(b['i32.eqz'](b['i32.and'](read(x), c.i(1))), () => fail(c, target, 0, read(x)));
      // What a match adds to a sum has 64 bits. Only the sum itself has to fit (`finish`).
      if (target.aggregate === 'sum') return of.map(x => typeof x === 'bigint' ? b['i64.const'](x) : integer(c, read(x))).reduce((x, y) => c.add64(x, y));
      if (of.length === 1) return read(of[0]);
      // The word of n is 2n + 1. So the word of a sum is the sum of the words, less 1 for each but one.
      const wide = b['i64.sub'](of.map(x => b['i64.extend_i32_s'](read(x))).reduce((x, y) => b['i64.add'](x, y)), b['i64.const'](BigInt(of.length - 1)));
      return narrow(c, target, wide);
    };
    /** For each goal that passes its value on: the address of its row, and whether that is one of the last round. */
    const passed: { row: V; recent: V }[] = [];
    const step = (k: number) => {
      if (k === plan.steps.length) {
        if (sum) slots[sum.slot] = total(sum.of);
        // The pivot is a new row. If its value is not in the sum, another new row may pass its value on (execute.ts).
        found(c, read, () => plan.pivot && plan.passes[0] === plan.pivot ? passed[0].row : passed.reduceRight((other, { row, recent }) => b.select(row, other, recent), c.i(0)));
        return;
      }
      const { atom, key, writes, absent }: JoinStep = plan.steps[k], t = tables[atom.predicate.id], { from, to, at: ends, beyond, but, one } = reads(c, plan.steps[k], t);
      const keys = key.map(i => read(atom.args[i])), skip = c.label('next');
      /** One row, whose first columns may be known to fit. */
      const visit = (r: V, fit = 0) => {
        if (leave) {
          const spent = c.get(SPENT);
          c.rarely(b['i32.ge_u'](spent, c.get(ALLOWED)), leave);
          c.set(SPENT, c.add(spent, 1));
        }
        if (ends) c.branchOut(dead(c, t, r, ends), skip);
        but?.(r, skip);
        const row = c.row(t, r);
        atom.args.forEach((x, i) => {
          if (i < fit) return;
          const v = c.load(c.column(row, i));
          if (writes[i]) slots[x as number] = v; else c.branchOut(b['i32.ne'](v, read(x)), skip);
        });
        if (target.origins && plan.passes.includes(atom)) passed[plan.passes.indexOf(atom)] = { row, recent: b['i32.ge_u'](r, c.get(lo(t))) };
        test(absent, skip);
        step(k + 1);
        c.goto(skip);
        c.bind(skip);
      };
      if (one) return visit(one);
      if (direct(plan.steps[k])) {
        const known = t.arity - (t.aggregate ? 1 : 0), hit = c.label('hit'), { r } = search(c, t, keys.slice(0, known), hit, skip);
        c.bind(hit);
        // The newest row, or behind `to`, the newest one from before the batch.
        const newest = c.add(r, -1), at = beyond && t.links ? b.select(newest, c.add(c.load(c.word(t.links, newest)), -1), c.less(newest, to)) : newest;
        c.branchOut(c.less(at, from), skip);
        c.branchOut(b['i32.ge_u'](at, to), skip);
        return visit(at, known);
      }
      // Rows are read from the newest to the oldest, on a chain or in the array; `at` is a row number from 1.
      const index = key.length ? t.indexes.get(key.join())! : undefined, loop = c.label('row', ['i32'], true), out = c.label('done');
      c.goto(loop, index ? c.load(c.word(index.heads, c.hash(keys, t.room))) : to);
      const [at] = c.bind(loop), r = c.add(at, -1);
      c.branchOut(b['i32.le_u'](at, from), out);
      if (index && beyond) c.branchOut(b['i32.ge_u'](r, to), skip);
      visit(r);
      c.goto(loop, index ? c.load(c.word(index.next, r)) : r);
      c.seal(loop);
      c.bind(out);
    };
    const never = c.label('never');
    if (asked) head.args.forEach((x, k) => {
      if (x === sum?.slot) return;
      if (typeof x === 'number' && !slots[x]) slots[x] = asked[k]; else c.branchOut(b['i32.ne'](read(x), asked[k]), never);
    });
    test(plan.absent, never);
    step(0);
    c.goto(never);
    c.bind(never);
  }
  const occurs = (plan: Plan) => `${plan.rule.id} ${plan.phase} ${plan.pivot?.occurrence ?? ''}`;

  // The views. A goal of a plan reads one of these.
  const now = (c: Emit, t: Table): Reads => ({ from: first(c, t), to: c.get(hi(t)), at: t.aggregate || repairs ? c.get(hi(t)) : undefined });
  /** Only with `repairs`: rows of another group that this batch has not brought. A row that has come back is one of them. */
  const kept = (c: Emit, t: Table): Reads => !t.links ? { ...now(c, t), to: c.get(start(t)), beyond: true } : { ...now(c, t), but(r, skip) {
    const fine = c.label('fine');
    c.branchOut(c.less(r, c.get(start(t))), fine);
    c.branchOut(c.b['i32.eqz'](c.call(again.get(t.id)!, r)), skip);
    c.goto(fine);
    c.bind(fine);
  } };
  const fresh = (c: Emit, t: Table): Reads => ({ ...now(c, t), from: c.get(start(t)), but: repairs && t.links ? (r, skip) => c.branchOut(c.call(again.get(t.id)!, r), skip) : undefined });
  const before = (c: Emit, t: Table): Reads => ({ from: c.get(was(t)), to: c.get(ended(t)), at: c.get(ended(t)), beyond: true });

  const add = ({ rule: { head } }: Plan): Use['found'] => (c, read, origin) => {
    const t = tables[head.predicate.id];
    if (repairs) more(c, groupOf[t.id].g, 'matches');
    if (tally.has(t.id)) c.run(tally.get(t.id)!, ...head.args.map(read), c.b['i64.const'](1n));
    else c.call(insert[t.id], ...head.args.map(read), ...t.origins ? [origin()] : []);
  };
  const rules = new Map(variants.map(plan => [plan, define('rule ' + occurs(plan), 0, [], c => {
    const mark = plan.phase === 'round' ? lo : start, exact = repairs && plan.phase === 'insert';
    join(c, plan, {
      found: add(plan),
      // In front of an insert pivot, a negated goal has to hold before the batch, too. Otherwise that goal's own plan has found the match.
      absent: a => exact && a.occurrence < plan.pivot!.occurrence ? 3 : 1,
      reads: (c, { view }, t) => view === 'delta' ? exact ? fresh(c, t) : { ...now(c, t), from: c.get(mark(t)) }
        : view === 'current' ? now(c, t) : exact ? kept(c, t) : { ...now(c, t), to: c.get(mark(t)), beyond: true },
    });
    c.ret();
  })]));

  // ------------------------------------------------------------------------------------------------------------ repairs
  // The same steps as in repair.ts, but one row at a time: a row that goes out is dead at once.
  const NONE = -1;
  /** Heights are from 1. */
  const height = (c: Emit, t: Table, r: V) => t.ranks ? c.load(c.word(t.ranks, r)) : c.add(r, 1);
  /** In a group, one number names a row of any of its relations. */
  const placeOf = (t: Predicate) => { let k = 0; for (const q of groupOf[t.id].plan.component.predicates) { if (q.id === t.id) break; k += tables[q.id].room; } return k; };
  const repairing = repairs ? groups.filter(({ plan }) => plan.component.repairable) : [], searching = repairing.filter(({ plan }) => !isSum(plan));

  // The queue: a heap of 64-bit words, height above row.
  const push = repairs ? define('push', ['i64'], [], (c, x) => {
    const { b } = c, loop = c.label('up', ['i32'], true), out = c.label('out', ['i32']), k = c.get(WAITING);
    c.set(WAITING, c.add(k, 1));
    c.goto(loop, k);
    const [i] = c.bind(loop);
    c.branchOut(b['i32.eqz'](i), out, i);
    const up = b['i32.shr_u'](c.add(i, -1), c.i(1)), y = c.get64(heap, up);
    c.branchOut(b['i64.le_u'](y, x), out, i);
    c.set64(heap, i, y);
    c.goto(loop, up);
    c.seal(loop);
    const [place] = c.bind(out);
    c.set64(heap, place, x);
    c.ret();
  }) : NONE;
  const pop = repairs ? define('pop', 0, ['i64'], c => {
    const { b } = c, least = c.get64(heap, c.i(0)), n = c.add(c.get(WAITING), -1), x = c.get64(heap, n), loop = c.label('down', ['i32'], true), out = c.label('out', ['i32']);
    c.set(WAITING, n);
    c.goto(loop, c.i(0));
    const [i] = c.bind(loop), left = c.add(b['i32.shl'](i, c.i(1)), 1), right = c.add(left, 1);
    c.branchOut(b['i32.ge_u'](left, n), out, i);
    // Behind the last child there is an old word or x itself. Neither may be chosen.
    const child = c.add(left, b['i32.and'](c.less(right, n), b['i64.lt_u'](c.get64(heap, right), c.get64(heap, left)))), y = c.get64(heap, child);
    c.branchOut(b['i64.ge_u'](y, x), out, i);
    c.set64(heap, i, y);
    c.goto(loop, child);
    c.seal(loop);
    const [place] = c.bind(out);
    c.set64(heap, place, x);
    c.ret(least);
  }) : NONE;

  // out(r): the row is dead from now on, but not for the version before the batch. For that, the first one uses up a row number.
  const out = new Map(repairs ? tables.map(t => [t.id, define('out ' + t.name, 1, [], (c, r) => {
    const { b } = c, end = c.get(ended(t)), used = c.label('used'), full = c.label('full');
    c.branchOut(b['i32.ne'](c.get(count(t)), end), used);
    c.branchOut(b['i32.ge_u'](end, c.i(t.room)), full);
    const next = c.add(end, 1);
    c.store(c.word(t.fates!, end), next);
    for (const mark of [count, hi, start]) c.set(mark(t), next);
    c.set(replaced(t), c.add(c.get(replaced(t)), 1));
    c.goto(used);
    c.bind(used);
    c.store(c.word(t.fates!, r), c.add(end, 1));
    c.set(replaced(t), c.add(c.get(replaced(t)), 1));
    lose(c, t, r);
    c.ret();
    c.bind(full);
    b.unreachable();
  })]) : []);
  // remove(row): the host has made sure that a batch has only one edit for each fact.
  if (repairs) for (const t of tables) if (t.input) exported('remove ' + t.name, t.arity, [], (c, ...xs) => {
    const found = c.label('found'), absent = c.label('absent'), { r } = search(c, t, xs, found, absent);
    c.bind(found);
    const at = c.add(r, -1);
    c.branchOut(dead(c, t, at, c.get(hi(t))), absent);
    c.run(out.get(t.id)!, at);
    c.goto(absent);
    c.bind(absent);
    c.ret();
  });
  // doubt(row, above): a match of this row is gone. If the row is there and higher than `above`, it has to be looked at once.
  const doubt = new Map(searching.flatMap(({ plan, g }) => plan.component.predicates.map(({ id }) => {
    const t = tables[id];
    return [id, define('doubt ' + t.name, t.arity + 1, [], (c, ...args) => {
      const { b } = c, xs = args.slice(0, t.arity), found = c.label('found'), no = c.label('no'), { r } = search(c, t, keyOf(t, xs), found, no);
      c.bind(found);
      const old = c.add(r, -1), fate = c.word(t.fates!, old), high = height(c, t, old), mark = c.get(DOUBT);
      c.branchOut(c.less(old, c.get(base(t))), no);
      c.branchOut(dead(c, t, old, c.get(hi(t))), no);
      c.branchOut(b['i32.eq'](c.load(fate), mark), no);
      c.branchOut(b['i32.le_u'](high, args[t.arity]), no);
      if (t.aggregate) c.branchOut(b['i32.ne'](c.load(lastOf(c, t, old)), xs[t.arity - 1]), no);
      c.store(fate, mark);
      more(c, g, 'doubts');
      c.set(SPENT, c.add(c.get(SPENT), ROW));
      c.run(push, b['i64.or'](b['i64.shl'](b['i64.extend_i32_u'](high), b['i64.const'](32n)), b['i64.extend_i32_u'](c.add(old, placeOf(t)))));
      c.goto(no);
      c.bind(no);
      c.ret();
    })] as const;
  })));
  // lost(p, above): p was in the version before the batch and is gone, or a relation that a rule negates has it now. Follow
  // each match of that version from which it was the first to go.
  const follow = new Map(repairing.flatMap(({ plan: { variants, negated }, g }) => [...variants.filter(v => v.pivot), ...negated].map(plan => [plan, define((plan.pivot!.negated ? 'denied ' : 'lost ') + occurs(plan), 2, [], (c, p, above) => {
    const { head } = plan.rule, pivot = plan.pivot!, round = plan.phase === 'round', inFront = (a: BoundAtom) => round || a.occurrence < pivot.occurrence;
    join(c, plan, {
      leave: () => c.ret(),
      absent: a => inFront(a) ? 3 : 2,
      reads(c, { atom, view }, t) {
        if (atom === pivot) return { from: p, to: p, one: p };
        if (!isInside(plan, atom)) return inFront(atom) ? kept(c, t) : before(c, t);
        const all = now(c, t);
        // Behind the pivot, the row itself is still there: it can stand in one match twice. Another relation has other rows with these numbers.
        return !round || view === 'old' || atom.predicate.id !== pivot.predicate.id ? all : { ...all, at: undefined, but: (r, skip) => c.branchOut(c.b['i32.and'](dead(c, t, r, c.get(hi(t))), c.b['i32.ne'](r, p)), skip) };
      },
      found(c, read) {
        more(c, g, 'matches', -1);
        more(c, g, 'lost');
        const { id } = head.predicate, row = head.args.map(read);
        if (tally.has(id)) c.run(tally.get(id)!, ...row.slice(0, -1), c.b['i64.sub'](c.b['i64.const'](0n), row.at(-1)!), c.b['i64.const'](-1n)); else c.run(doubt.get(id)!, ...row, above);
      },
    });
    c.ret();
  })] as const)));
  // allowed(o): a relation that a rule negates has lost o. Each new match of which this is the first new part.
  const allow = new Map(repairs ? plans.flatMap(s => s.negated).map(plan => [plan, define('allowed ' + occurs(plan), 1, [], (c, o) => {
    const pivot = plan.pivot!, inFront = (a: BoundAtom) => a.occurrence < pivot.occurrence;
    join(c, plan, {
      found: add(plan),
      absent: a => inFront(a) ? 3 : 1,
      reads: (c, { atom }, t) => atom === pivot ? { from: o, to: o, one: o } : inFront(atom) && !isInside(plan, atom) ? kept(c, t) : now(c, t),
    });
    c.ret();
  })]) : []);
  // check(row, below) -> 1 if the rule gives it from rows of its group that are lower. Below -1, all rows count, and the
  // best one that has the same key becomes a new row.
  const check = new Map(searching.flatMap(({ plan: { checks } }) => checks.map(plan => [plan, define('check ' + plan.rule.id, plan.rule.head.predicate.arity + 1, ['i32'], (c, ...args) => {
    const { b } = c, { head } = plan.rule, t = tables[head.predicate.id], below = args[t.arity];
    join(c, plan, {
      asked: args.slice(0, t.arity),
      leave: () => c.ret(c.i(0)),
      absent: () => 1,
      reads: (c, { atom }, q) => isInside(plan, atom) ? { ...now(c, q), but: (r, skip) => c.branchOut(b['i32.ge_u'](height(c, q, r), below), skip) } : now(c, q),
      found(c, read) {
        const back = c.label('back'), test = c.label('test'), on = c.label('on', ['i32']);
        c.branch(b['i32.eq'](below, c.i(-1)), back, test);
        c.bind(test);
        c.goto(on, t.aggregate ? b['i32.eq'](read(head.args.at(-1)!), args[t.arity - 1]) : c.i(1));
        c.bind(back);
        const made = c.call(insert[t.id], ...head.args.map(read), ...t.origins ? [c.i(0)] : []);
        c.goto(on, t.aggregate ? c.i(0) : made);
        const [enough] = c.bind(on);
        c.rarely(enough, () => c.ret(c.i(1)));
      },
    });
    c.ret(c.i(0));
  })] as const)));
  // support(r, below) -> 1 if some rule gives the row, as in `check`.
  const support = new Map(searching.flatMap(({ plan: { checks, component } }) => component.predicates.map(({ id }) => [id, define('support ' + tables[id].name, 2, ['i32'], (c, r, below) => {
    const xs = columns(c, tables[id], r), yes = c.label('yes');
    for (const plan of checks) if (plan.rule.head.predicate.id === id) c.branchOut(c.call(check.get(plan)!, ...xs, below), yes);
    c.ret(c.i(0));
    c.bind(yes);
    c.ret(c.i(1));
  })] as const)));
  // repair(share) -> 1 if all rows of the group that have to go are out, and those that come back are new rows. 0 if that
  // would cost too much, which is given in 1024ths of computing the group again, or -1 for never.
  const repair = new Map(repairing.map(({ plan, g }) => [plan, define('repair ' + g, 1, ['i32'], (c, share) => {
    const { b } = c, { variants, negated, component: { predicates, read } } = plan, own = predicates.map(q => tables[q.id]);
    const stop = () => c.rarely(b['i32.ge_u'](c.get(SPENT), c.get(ALLOWED)), () => c.ret(c.i(0)));
    const long = (v: V) => b['i64.extend_i32_u'](v), sum = (xs: V[]) => xs.reduce((x, y) => b['i64.add'](x, y), b['i64.const'](0n));
    const whole = b['i64.add'](sum([told(c, g, 'matches'), ...read.map(d => valid(c, d))].map(long)), b['i64.mul'](sum(own.map(t => long(valid(c, t)))), b['i64.const'](BigInt(ROW))));
    const part = b['i64.div_u'](b['i64.add'](b['i64.mul'](whole, long(share)), b['i64.const'](BigInt(1024 * HERE - 1))), b['i64.const'](BigInt(1024 * HERE))), most = b['i64.const'](BigInt(MOST));
    c.set(ALLOWED, b['i32.wrap_i64'](b.select(most, part, b['i32.or'](b['i32.eq'](share, c.i(-1)), b['i64.gt_u'](part, most)))));
    c.set(SPENT, c.i(0));
    c.set(WAITING, c.i(0));
    const outside = (plan: Plan, r: V) => { c.run(follow.get(plan)!, r, c.i(0)); stop(); };
    for (const v of variants) if (v.phase === 'insert') { const d = tables[v.pivot!.predicate.id]; c.each(c.i(0), c.get(lost(d)), k => outside(v, c.load(c.word(d.list!, k)))); }
    for (const v of negated) {
      const d = tables[v.pivot!.predicate.id];
      c.each(c.get(start(d)), c.get(hi(d)), r => {
        const skip = c.label('skip');
        c.branchOut(dead(c, d, r, c.get(hi(d))), skip);
        if (d.links) c.branchOut(c.call(again.get(d.id)!, r), skip);
        outside(v, r);
        c.goto(skip);
        c.bind(skip);
      });
    }
    if (isSum(plan)) return c.ret(c.i(1));                           // the lost matches are taken away, and nothing has to be searched for
    const loop = c.label('queue', [], true), empty = c.label('empty');
    c.goto(loop);
    c.bind(loop);
    c.branchOut(b['i32.eqz'](c.get(WAITING)), empty);
    const top = b.call({ func: pop, ty: 'i64' }), high = b['i32.wrap_i64'](b['i64.shr_u'](top, b['i64.const'](32n))), place = b['i32.wrap_i64'](top);
    own.forEach((t, k) => {
      const other = k < own.length - 1 ? c.label('other') : undefined, r = c.add(place, -placeOf(t));
      if (other) c.branchOut(b['i32.ge_u'](r, c.i(t.room)), other);
      c.branchOut(c.call(support.get(t.id)!, r, high), loop);
      c.run(out.get(t.id)!, r);
      more(c, g, 'out');
      c.set(SPENT, c.add(c.get(SPENT), 2 * ROW));
      stop();
      for (const v of variants) if (v.phase === 'round' && v.pivot!.predicate.id === t.id) { c.run(follow.get(v)!, r, high); stop(); }
      c.goto(loop);
      if (other) c.bind(other);
    });
    c.seal(loop);
    c.bind(empty);
    for (const t of own) c.each(c.i(0), c.get(lost(t)), k => { c.call(support.get(t.id)!, c.load(c.word(t.list!, k)), c.i(-1)); stop(); });
    for (const t of own) more(c, g, 'back', b['i32.sub'](c.get(count(t)), c.get(hi(t))));
    c.ret(c.i(1));
  })]));

  // settle(anew): the group is finished. Which rows from before the batch are gone, and is there a new one?
  const settle = new Map([...starting].flatMap(s => s.component.predicates).map(({ id }) => {
    const t = tables[id];
    return [id, define('settle ' + t.name, repairs ? 1 : 0, [], (c, anew) => {
      const { b } = c, nothing = c.label('nothing'), done = c.label('done');
      if (!repairs) {
        const news = lost(t);                                        // counts the rows that are really new, until it is known what is lost
        c.set(news, c.i(0));
        c.each(c.get(ended(t)), c.get(count(t)), r => {
          const next = c.label('next');
          if (t.aggregate) c.branchOut(dead(c, t, r, c.get(hi(t))), next);
          c.set(news, c.add(c.get(news), b['i32.eqz'](c.call(again.get(id)!, r))));
          c.goto(next);
          c.bind(next);
        });
        const n = c.get(news);
        c.set(lost(t), c.less(b['i32.sub'](valid(c, t), n), c.get(size(t))));
        c.branch(n, done, nothing);
      } else {
        // Has o come back? It was the newest row with its columns. So if one is valid now, it is a copy, or has a better value.
        const sift = (o: V) => {
          const back = c.label('back'), gone = c.label('gone'), found = c.label('found'), { r } = search(c, t, keyOf(t, columns(c, t, o)), found, gone);
          c.bind(found);
          const at = c.add(r, -1);
          c.branchOut(c.less(at, c.get(base(t))), gone);
          c.branchOut(dead(c, t, at, c.get(hi(t))), gone);
          if (t.aggregate) c.branchOut(b['i32.ne'](c.load(lastOf(c, t, at)), c.load(lastOf(c, t, o))), gone);
          c.goto(back);
          c.bind(gone);
          lose(c, t, o);
          c.goto(back);
          c.bind(back);
        };
        const all = c.label('all'), listed = c.label('listed'), sifted = c.label('sifted'), k = c.get(lost(t));
        c.set(lost(t), c.i(0));
        c.branch(anew, all, listed);
        c.bind(all);
        c.each(c.get(was(t)), c.get(ended(t)), o => {
          const next = c.label('next');
          c.branchOut(dead(c, t, o, c.get(ended(t))), next);
          sift(o);
          c.goto(next);
          c.bind(next);
        });
        c.goto(sifted);
        c.bind(listed);
        c.each(c.i(0), k, i => sift(c.load(c.word(t.list!, i))));
        c.goto(sifted);
        c.bind(sifted);
        c.branch(b['i32.eq'](valid(c, t), b['i32.sub'](c.get(size(t)), c.get(lost(t)))), nothing, done);
      }
      c.bind(nothing);
      c.set(start(t), c.get(count(t)));                              // the same rows in another place: nobody has to look at them
      c.goto(done);
      c.bind(done);
      c.ret();
    })];
  }));

  // begin(first): from now on, what is there is the version before the batch. `first` is 1 if there is none.
  exported('begin', 1, [], (c, first) => {
    c.set(FIRST, first);
    c.set(PAUSED, c.i(0));
    c.set(FAULT, c.i(0));
    for (const t of tables) {
      c.run(advance[t.id]);
      c.set(start(t), c.get(count(t)));
      if (losing.has(t.id)) { c.set(was(t), c.get(base(t))); c.set(ended(t), c.get(count(t))); c.set(size(t), valid(c, t)); c.set(lost(t), c.i(0)); }
    }
    if (repairs) {
      c.set(DOUBT, c.b['i32.or'](c.add(c.get(DOUBT), 1), c.i(MARK)));
      for (const { g } of groups) for (const word of STATE.slice(2)) tell(c, g, word, c.i(0));
    }
    c.ret();
  });
  // update(patience, share) -> 0: derive everything that follows from the batch, one group after the other. If the values
  // of a group still improve after so many rounds, it pauses, and does not return 0. The next call goes on from there.
  exported('update', 2, ['i32'], (c, patience, share) => {
    const { b } = c, paused = c.get(PAUSED), improving = plans.filter(s => s.component.improves);
    for (const t of tables) if (t.input) c.run(advance[t.id]);        // a second time, this only changes `lo`, which nobody reads
    plans.forEach((plan, g) => {
      const { component: { predicates, dependencies, negated, read, recursive, improves }, variants } = plan, sums = isSum(plan), later = improving.some(s => plans.indexOf(s) >= g);
      const finished = c.label('finished'), round = recursive ? c.label('round', [], true) : undefined, begun = c.label('begun');
      const isNew = (d: Predicate) => b['i32.ne'](c.get(start(d)), c.get(hi(d)));
      const pass = (phase: Plan['phase'], anew = false) => {
        for (const v of variants) if (v.phase === phase && needed(v)) {
          const mark = phase === 'round' ? lo : start, skip = c.label('skip'), pivot = v.pivot?.predicate;
          if (pivot) c.branchOut(b['i32.eq'](c.get(mark(pivot)), c.get(hi(pivot))), skip);
          // With `repairs`, a row behind `start` can be an old one.
          if (!repairs || anew || phase === 'round') for (const old of new Set(v.steps.filter(s => s.view === 'old').map(s => s.atom.predicate))) c.branchOut(b['i32.eq'](c.get(mark(old)), first(c, old)), skip);
          c.run(rules.get(v)!);
          c.goto(skip);
          c.bind(skip);
        }
      };
      const show = () => { for (const { id } of predicates) c.run(advance[id]); if (repairs) more(c, g, 'clock'); };
      /** The group leaves its rows behind, and takes all rows that it reads for new ones. */
      const anew = () => {
        const reads = repairs ? dependencies : dependencies.filter(d => variants.some(v => v.pivot?.predicate === d)), starts = reads.map(d => c.get(start(d))), wases = reads.map(d => c.get(was(d)));
        // A repair that has given up can have left rows that are not visible yet.
        for (const q of predicates) { for (const mark of repairs ? [base, start, hi] : [base]) c.set(mark(q), c.get(repairs ? count(q) : start(q))); if (q.aggregate || repairs) c.set(replaced(q), c.i(0)); if (repairs) c.set(lost(q), c.i(0)); }
        if (repairs) tell(c, g, 'matches', c.i(0));
        for (const d of reads) { c.set(start(d), first(c, d)); if (repairs) c.set(was(d), c.i(-1)); }     // and no row was there before
        pass('seed', true);
        pass('insert', true);
        reads.forEach((d, k) => { c.set(start(d), starts[k]); if (repairs) c.set(was(d), wases[k]); });
      };
      if (later) c.branchOut(b['i32.gt_u'](paused, c.i(g + 1)), finished);
      if (improves) {
        c.branchOut(b['i32.eq'](paused, c.i(g + 1)), round!);
        c.set(ROUNDS, c.i(0));
      }
      if (repairs) {
        const again = c.label('anew'), go = c.label('go');
        tell(c, g, 'mode', c.i(3));
        c.branchOut(c.get(FIRST), again);
        tell(c, g, 'mode', c.i(0));
        c.branchOut(b['i32.eqz'](c.or(dependencies.flatMap(d => [isNew(d), c.get(lost(d))]))), finished);
        tell(c, g, 'mode', c.i(1));
        c.branchOut(b['i32.eqz'](c.or([...read.map(d => c.get(lost(d))), ...negated.map(isNew)])), go);
        tell(c, g, 'mode', c.i(3));
        if (repair.has(plan)) {
          c.branchOut(b['i32.eqz'](share), again);
          tell(c, g, 'mode', c.i(2));
          const complete = c.call(repair.get(plan)!, share);
          tell(c, g, 'spent', c.get(SPENT));
          c.branchOut(complete, go);
          tell(c, g, 'mode', c.i(4));
        }
        c.goto(again);
        c.bind(again);
        anew();
        c.goto(begun);
        c.bind(go);
        pass('insert');
        for (const v of plan.negated) { const d = tables[v.pivot!.predicate.id]; c.each(c.i(0), c.get(lost(d)), k => c.run(allow.get(v)!, c.load(c.word(d.list!, k)))); }
        c.goto(begun);
      } else if (starting.has(plan)) {
        // The new rows of a relation that has started again can be old ones. Only a sum minds.
        const go = c.label('go'), again = c.label('anew');
        c.branch(c.or([c.get(FIRST), ...dependencies.filter(d => losing.has(d.id)).flatMap(d => [c.get(lost(d)), ...sums ? [isNew(d)] : []]), ...negated.map(isNew)]), again, go);
        c.bind(again);
        anew();
        c.goto(begun);
        c.bind(go);
        pass('insert');
        c.goto(begun);
      } else { pass('insert'); c.goto(begun); }
      c.bind(begun);
      if (sums) c.run(finish.get(predicates[0].id)!);
      show();
      if (round) {
        const done = c.label('settled');
        c.goto(round);
        c.bind(round);
        c.branchOut(b['i32.eqz'](c.or(predicates.map(q => b['i32.sub'](c.get(hi(q)), c.get(lo(q)))))), done);
        if (improves) {
          const rounds = c.get(ROUNDS);
          c.rarely(b['i32.ge_u'](rounds, patience), () => { c.set(PAUSED, c.i(g + 1)); c.ret(c.i(g + 1)); });
          c.set(ROUNDS, c.add(rounds, 1));
        }
        pass('round');
        show();
        c.goto(round);
        c.seal(round);
        c.bind(done);
      }
      if (starting.has(plan)) {
        // The bases of all relations together: that of a relation that was empty has not moved.
        const same = c.label('same');
        c.branchOut(sums ? c.get(FIRST) : repairs ? b['i32.or'](c.get(FIRST), c.less(told(c, g, 'mode'), c.i(2))) : b['i32.eqz'](c.or(predicates.map(q => b['i32.sub'](c.get(base(q)), c.get(was(q)))))), same);
        for (const { id } of predicates) c.run(settle.get(id)!, ...repairs ? [b['i32.gt_u'](told(c, g, 'mode'), c.i(2))] : []);
        c.goto(same);
        c.bind(same);
      }
      c.goto(finished);
      c.bind(finished);
    });
    c.ret(c.i(0));
  });
  const shown = (name: string, value: (c: Emit) => V) => exported(name, 0, ['i32'], c => c.ret(value(c)));
  for (const t of tables) {
    shown('size of ' + t.name, c => c.get(count(t)));
    if (losing.has(t.id)) { shown('base of ' + t.name, c => c.get(base(t))); shown('valid of ' + t.name, c => valid(c, t)); }
  }
  if (tables.some(t => t.aggregate)) { shown('fault', c => c.get(FAULT)); shown('word', c => c.get(WORD)); }

  const program: MidProgram = p.finish();
  program.ir.apply(tk.seq(tk.std.verifySSA, verifyMid));
  const relations = tables.map(({ slots, indexes, list, totals, ...area }): Area => Object.freeze(area)), sizes = Object.fromEntries(relations.map(r => [r.name, r.room]));
  return Object.freeze({
    program, bytes: end, relations: Object.freeze(relations), constants: constants.values(), facts: bound.facts,
    groups: repairs ? Object.freeze(groups.map(({ plan, at }) => Object.freeze({ predicates: Object.freeze(plan.component.predicates.map(p => p.name)), at }))) : undefined,
    resized: (rows: Room) => lower(source, { limit, repairs, rows: typeof rows === 'number' ? rows : { ...sizes, ...rows } }),
    repairing: () => lower(source, { limit, repairs: true, rows: sizes }),
  });
}

/** Extend a compiler's graph with its program in Mid. */
export function withMid<S extends { program: Program }>(graph: StageGraph<S>, options?: LowerOptions) {
  const extended = graph.node('mid', ['program'], program => lower(program, options));
  extended.stages().get('mid').output('Mid').doc({ summary: 'One function for each version of a rule, over relations in linear memory.' });
  return extended;
}
