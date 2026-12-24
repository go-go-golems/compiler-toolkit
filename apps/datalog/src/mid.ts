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
// - A group that has to start again, because a relation that it negates has changed, leaves its rows behind: `base` moves
//   up to `start`. If such a row is found again, the old one notes the number of the new one, its heir. So `settle` can
//   tell whether anything has changed.
// - A better value for the same key is a new row, and the heir of the old one. For a view that ends at row m, a row is
//   dead if its heir is below m. So a round does not depend on the order in which it finds its rows.
import type { AnyBuilder, AnyValue as V, StageGraph } from '@go-go-golems/compiler-toolkit';
import { tk } from '@go-go-golems/compiler-toolkit';
import { mid, MidControl, verifyMid } from '@go-go-golems/ctk-mid';
import type { Label, MidProgram } from '@go-go-golems/ctk-mid';
import { Constants, fits, tooLarge } from './constants.ts';
import type { Value } from './parser.ts';
import type { JoinStep, Plan, Program, Schedule } from './plan.ts';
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
}
/** A relation in linear memory. */
export interface Area extends Predicate {
  /** in rows */
  readonly room: number;
  /** the address of row 0 */
  readonly rows: number;
  /** If the relation can lose rows: the address of one word for each row, with the number of its heir from 1, or 0. */
  readonly heirs?: number;
  /** If its values can improve each other: one word for each row, with the address of the row whose value is a part of its own, or 0. */
  readonly origins?: number;
}
export interface Lowered {
  readonly program: MidProgram;
  readonly bytes: number;
  /** by predicate ID */
  readonly relations: readonly Area[];
  /** those of the rules, in the order of their words */
  readonly constants: readonly Value[];
  readonly facts: readonly Fact[];
  /** The same program with other room. A relation that is not named keeps its own. */
  resized(rows: Room): Lowered;
}

interface Index { columns: readonly number[]; heads: number; next: number }
interface Table extends Area { heirs?: number; origins?: number; slots: number; indexes: Map<string, Index> }
/** `insert` variants over empty relations do the work of `seed` variants, unless a rule has nothing but negated goals. */
const needed = (v: Plan) => v.phase !== 'seed' || !v.steps.length;
const access = { offset: 0, align: 2 };

class Emit extends MidControl {
  i(n: number): V { return this.b['i32.const'](n | 0); }
  get(global: number): V { return this.b['global.get']({ global, ty: 'i32' }); }
  set(global: number, v: V) { this.b['global.set'](v, { global }); }
  load(p: V): V { return this.b['i32.load'](p, access); }
  store(p: V, v: V) { this.b['i32.store'](p, v, access); }
  add(x: V, y: V | number): V { return this.b['i32.add'](x, typeof y === 'number' ? this.i(y) : y); }
  run(func: number, ...args: V[]) { this.b.call(...args, { func, ty: '' }); }
  /** the address of word k of an array */
  word(base: number, k: V): V { return this.add(this.b['i32.shl'](k, this.i(2)), base); }
  row(t: Table, r: V): V { return this.add(this.b['i32.mul'](r, this.i(4 * t.arity)), t.rows); }
  column(row: V, k: number): V { return this.add(row, 4 * k); }
  hash(xs: V[], size: number): V {
    const { b } = this;
    let h: V = this.i(0x9e3779b9);
    for (const x of xs) h = b['i32.mul'](b['i32.xor'](b['i32.xor'](h, b['i32.shr_u'](h, this.i(15))), x), this.i(0x85ebca6b));
    return b['i32.and'](b['i32.xor'](h, b['i32.shr_u'](h, this.i(13))), this.i(size - 1));
  }
  /** A way out that is hardly ever taken. The body has to leave the function. */
  rarely(when: V, body: () => void) {
    const out = this.cold(() => this.label('rare')), on = this.label('on');
    this.branch(when, out, on);
    this.bind(out);
    body();
    this.bind(on);
  }
  each(from: V, to: V, body: (r: V, next: V) => void) {
    const loop = this.label('row', ['i32'], true), out = this.label('done');
    this.goto(loop, from);
    const [r] = this.bind(loop);
    this.branchOut(this.b['i32.ge_u'](r, to), out);
    const next = this.add(r, 1);
    body(r, next);
    this.goto(loop, next);
    this.seal(loop);
    this.bind(out);
  }
}

export function lower(source: Program, { rows: room = {}, limit = 2 ** 32 }: LowerOptions = {}): Lowered {
  const { bound, plans } = source, { predicates } = bound;
  if (typeof room !== 'number') for (const name of Object.keys(room)) if (!predicates.some(p => p.name === name)) throw Error('rows: unknown predicate ' + name);
  let end = 65536;
  const take = (words: number) => { const at = end; end += 4 * words; return at; };
  const tables = predicates.map((p): Table => {
    const size = typeof room === 'number' ? room : Object.hasOwn(room, p.name) ? room[p.name] : 2 ** 20;
    if (size < 1 || !Number.isInteger(Math.log2(size))) throw Error(`rows: ${size} is not a power of two`);
    return { ...p, room: size, rows: take(size * p.arity), slots: take(2 * size), indexes: new Map() };
  });
  // A group starts again if a relation that it negates changes, or if one that it reads loses a row. So its own can lose rows.
  const losing = new Set(tables.filter(t => t.best).map(t => t.id)), starting = new Set<Schedule>();
  for (const plan of plans) {
    const { negated, dependencies, predicates, improves } = plan.component;
    if (negated.length || dependencies.some(d => losing.has(d.id))) { starting.add(plan); for (const { id } of predicates) losing.add(id); }
    if (improves) for (const { id, best } of predicates) if (best) tables[id].origins = take(tables[id].room);
  }
  for (const id of losing) tables[id].heirs = take(tables[id].room);
  const variants = plans.flatMap(s => s.variants.filter(needed));
  for (const { steps } of variants) for (const { atom, key } of steps) {
    const { indexes, room } = tables[atom.predicate.id];
    if (key.length && !indexes.has(key.join())) indexes.set(key.join(), { columns: key, heads: take(room), next: take(room) });
  }
  if (end > Math.min(limit, 2 ** 32)) throw Error(`the relations need ${end} bytes, more than ${limit < 2 ** 32 ? 'the limit of ' + limit : '4 GB'}: ask for fewer rows`);
  const pages = Math.ceil(end / 65536), constants = new Constants();
  for (const { head, body, sum } of bound.rules) {
    for (const { args } of [head, ...body]) for (const x of args) if (typeof x !== 'number') constants.word(x);
    for (const x of sum?.of ?? []) if (typeof x === 'bigint' && !fits(x)) throw tooLarge(head.predicate.name, x);
  }

  // The marks of each relation are globals. `replaced` counts the rows from `base` on that have an heir. `was` is `base`
  // before the batch, and `size` the number of valid rows then. `lost` says that one of them is gone.
  const MARKS = ['start', 'lo', 'hi', 'n', 'base', 'replaced', 'was', 'size', 'lost'] as const, own = MARKS.length * tables.length;
  const [start, lo, hi, count, base, replaced, was, size, lost] = MARKS.map((_, k) => ({ id }: Predicate) => MARKS.length * id + k);
  // Is this the first evaluation? In which group has `update` paused, from 1, and after how many rounds of it? Why has a
  // rule failed, and at which word?
  const [FIRST, PAUSED, ROUNDS, FAULT, WORD] = [own, own + 1, own + 2, own + 3, own + 4];
  const since = ({ phase }: Plan) => phase === 'round' ? lo : start;
  const p = mid.program({
    mems: [{ limits: { min: pages, max: pages } }], exports: [{ name: 'memory', kind: 'memory', index: 0 }],
    globals: Array.from({ length: own + 5 }, () => ({ type: { type: 'i32', mutable: true }, init: [{ op: 'i32.const', value: 0 }] })) as any,
  });
  const define = (name: string, arity: number, results: 'i32'[], body: (c: Emit, ...xs: V[]) => void) => {
    const f = p.declare(name, Array(arity).fill('i32'), results);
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
    return t.best ? c.b['i32.sub'](rows, c.get(replaced(t))) : rows;
  };
  /** The columns by which a row is found: with a best value, all others. */
  const keyOf = (t: Predicate, row: V[]) => t.best ? row.slice(0, t.arity - 1) : row;
  const bestOf = (c: Emit, t: Table, r: V) => c.column(c.row(t, r), t.arity - 1);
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

  // insert(row) -> 1 if it is new, or better than the one with its key. Slots hold row numbers from 1, so that empty
  // memory is an empty table. If there are origins, the last argument is that of the row.
  const insert = tables.map(t => exported('insert ' + t.name, t.arity + (t.origins ? 1 : 0), ['i32'], (c, ...args) => {
    const { b } = c, found = c.label('found'), known = c.label('known'), fresh = c.label('fresh'), full = c.label('full');
    const xs = args.slice(0, t.arity), { slot, r } = search(c, t, keyOf(t, xs), found, fresh);
    c.bind(found);
    if (losing.has(t.id)) {
      const old = c.add(r, -1), behind = c.label('behind');
      c.branchOut(b['i32.lt_u'](old, c.get(base(t))), behind);
      if (t.best) {
        const value = xs[t.arity - 1], place = bestOf(c, t, old), seen = c.label('seen');
        c.branchOut(b[t.best === 'min' ? 'i32.ge_s' : 'i32.le_s'](value, c.load(place)), known);
        c.branchOut(b['i32.lt_u'](old, c.get(hi(t))), seen);
        c.store(place, value);                                       // no view and no version contains the row yet
        c.ret(c.i(1));                                               // its origin stays: that value was better than the last version's, too
        c.bind(seen);
        c.set(replaced(t), c.add(c.get(replaced(t)), 1));
        c.set(lost(t), b['i32.or'](c.get(lost(t)), b['i32.lt_u'](old, c.get(start(t)))));
        c.goto(behind);
      } else c.goto(known);
      c.bind(behind);
      c.store(c.word(t.heirs!, old), c.add(c.get(count(t)), 1));
      c.goto(fresh);
    } else c.goto(known);
    c.bind(known);
    c.ret(c.i(0));
    c.bind(fresh);
    const n = c.get(count(t));
    c.branchOut(b['i32.ge_u'](n, c.i(t.room)), full);
    const place = c.row(t, n);
    xs.forEach((x, k) => c.store(c.column(place, k), x));
    if (t.origins) c.store(c.word(t.origins, n), args[t.arity]);
    c.store(slot, c.add(n, 1));
    c.set(count(t), c.add(n, 1));
    c.ret(c.i(1));
    c.bind(full);
    b.unreachable();
  }));
  // has(row) -> 1 if exactly this one is valid. Only finished relations are negated, so all their rows are visible.
  const has = new Map([...new Set(plans.flatMap(s => s.component.negated))].map(({ id }) => {
    const t = tables[id];
    return [id, define('has ' + t.name, t.arity, ['i32'], (c, ...xs) => {
      const { b } = c, found = c.label('found'), absent = c.label('absent'), { r } = search(c, t, keyOf(t, xs), found, absent);
      c.bind(found);
      if (t.best) c.branchOut(b['i32.ne'](c.load(bestOf(c, t, c.add(r, -1))), xs[t.arity - 1]), absent);
      c.ret(b['i32.gt_u'](r, first(c, t)));
      c.bind(absent);
      c.ret(c.i(0));
    })];
  }));
  // restore(count): the host has copied `count` rows to the beginning of the area. Insert each where it stands.
  for (const t of tables) exported('restore ' + t.name, 1, [], (c, rows) => {
    c.each(c.i(0), rows, r => {
      const row = c.row(t, r);
      c.b.call(...Array.from({ length: t.arity }, (_, k) => c.load(c.column(row, k))), ...t.origins ? [c.i(0)] : [], { func: insert[t.id], ty: 'i32' });
    });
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

  const rules = new Map(variants.map(plan => [plan, define(`rule ${plan.rule.id} ${plan.phase} ${plan.pivot?.occurrence ?? ''}`, 0, [], c => {
    const { b } = c, { head, body, sum } = plan.rule, target = tables[head.predicate.id], slots: V[] = [], mark = since(plan);
    const read = (x: Operand): V => typeof x === 'number' ? slots[x] : c.i(constants.word(x));
    const test = (absent: readonly BoundAtom[], otherwise: Label) => {
      for (const a of absent) c.branchOut(b.call(...a.args.map(read), { func: has.get(a.predicate.id)!, ty: 'i32' }), otherwise);
    };
    /** The host reads why, and says it (linear.ts). */
    const fail = (why: 0 | 1, word: V) => { c.set(FAULT, c.i(2 * target.id + 2 + why)); c.set(WORD, word); b.unreachable(); };
    // What comes from a best value is an integer, and the compiler has looked at the constants.
    const integers = new Set(body.flatMap(a => a.predicate.best && !a.negated ? [a.args.at(-1)!] : []));
    const total = (of: readonly Operand[]): V => {
      for (const x of of) if (typeof x === 'number' && !integers.has(x)) c.rarely(b['i32.eqz'](b['i32.and'](read(x), c.i(1))), () => fail(0, read(x)));
      if (of.length === 1) return read(of[0]);
      // The word of n is 2n + 1. So the word of a sum is the sum of the words, less 1 for each but one.
      const wide = b['i64.sub'](of.map(x => b['i64.extend_i32_s'](read(x))).reduce((x, y) => b['i64.add'](x, y)), b['i64.const'](BigInt(of.length - 1)));
      const word = b['i32.wrap_i64'](wide);
      c.rarely(b['i64.ne'](b['i64.extend_i32_s'](word), wide), () => fail(1, word));
      return word;
    };
    /** For each goal that passes its value on: the address of its row, and whether that is one of the last round. */
    const passed: { row: V; recent: V }[] = [];
    const step = (k: number) => {
      if (k === plan.steps.length) {
        if (sum) slots[sum.slot] = total(sum.of);
        // The pivot is a new row. If its value is not in the sum, another new row may pass its value on (execute.ts).
        const origin = () => plan.pivot && plan.passes[0] === plan.pivot ? passed[0].row : passed.reduceRight((other, { row, recent }) => b.select(row, other, recent), c.i(0));
        b.call(...head.args.map(read), ...target.origins ? [origin()] : [], { func: insert[target.id], ty: 'i32' });
        return;
      }
      const { atom, view, key, writes, absent }: JoinStep = plan.steps[k], t = tables[atom.predicate.id];
      const from = view === 'delta' ? c.get(mark(t)) : first(c, t), to = c.get(view === 'old' ? mark(t) : hi(t));
      // Rows are read from the newest to the oldest, on a chain or in the array; `at` is a row number from 1.
      const index = key.length ? t.indexes.get(key.join())! : undefined, keys = key.map(i => read(atom.args[i]));
      const loop = c.label('row', ['i32'], true), out = c.label('done'), skip = c.label('next');
      c.goto(loop, index ? c.load(c.word(index.heads, c.hash(keys, t.room))) : to);
      const [at] = c.bind(loop), r = c.add(at, -1);
      c.branchOut(b['i32.le_u'](at, from), out);
      if (index && view === 'old') c.branchOut(b['i32.ge_u'](r, to), skip);
      // Dead for this view? Without an heir, 0 - 1 is the largest number. A better row in the delta counts for the old view, too.
      if (t.best) c.branchOut(b['i32.lt_u'](c.add(c.load(c.word(t.heirs!, r)), -1), c.get(hi(t))), skip);
      const row = c.row(t, r);
      atom.args.forEach((x, i) => {
        const v = c.load(c.column(row, i));
        if (writes[i]) slots[x as number] = v; else c.branchOut(b['i32.ne'](v, read(x)), skip);
      });
      if (target.origins && plan.passes.includes(atom)) passed[plan.passes.indexOf(atom)] = { row, recent: b['i32.ge_u'](r, c.get(lo(t))) };
      test(absent, skip);
      step(k + 1);
      c.goto(skip);
      c.bind(skip);
      c.goto(loop, index ? c.load(c.word(index.next, r)) : r);
      c.seal(loop);
      c.bind(out);
    };
    const never = c.label('never');
    test(plan.absent, never);
    step(0);
    c.goto(never);
    c.bind(never);
    c.ret();
  })]));

  const any = (c: Emit, xs: V[]) => xs.reduce((x, y) => c.b['i32.or'](x, y));
  // settle(): a group has started again. Has the relation lost a row, or found the same rows, or only more?
  const settle = new Map([...starting].flatMap(s => s.component.predicates).map(({ id }) => {
    const t = tables[id];
    return [id, define('settle ' + t.name, 0, [], c => {
      const { b } = c, begin = c.get(base(t)), gone = c.label('gone'), more = c.label('more'), heir = (r: V) => c.load(c.word(t.heirs!, r));
      c.each(c.get(was(t)), begin, r => {
        const next = c.label('next'), to = heir(r);
        c.branchOut(b['i32.eqz'](to), gone);                         // it was valid, and nobody has found it again
        if (t.best) {
          c.branchOut(b['i32.le_u'](to, begin), next);               // it was dead before the batch
          const follow = c.label('follow', ['i32'], true), last = c.label('last');
          c.goto(follow, c.add(to, -1));
          const [s] = c.bind(follow), then = heir(s);
          c.branchOut(b['i32.eqz'](then), last);
          c.goto(follow, c.add(then, -1));
          c.seal(follow);
          c.bind(last);
          c.branchOut(b['i32.ne'](c.load(bestOf(c, t, r)), c.load(bestOf(c, t, s))), gone);
        }
        c.goto(next);
        c.bind(next);
      });
      c.branchOut(b['i32.ne'](valid(c, t), c.get(size(t))), more);
      c.set(start(t), c.get(count(t)));                              // the same rows in another place: nobody has to look at them
      c.ret();
      c.bind(gone);
      c.set(lost(t), c.i(1));
      c.ret();
      c.bind(more);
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
      if (losing.has(t.id)) { c.set(was(t), c.get(base(t))); c.set(size(t), valid(c, t)); c.set(lost(t), c.i(0)); }
    }
    c.ret();
  });
  // update(patience) -> 0: derive everything that follows from the batch, one group after the other. If the values of a
  // group still improve after so many rounds, it pauses, and does not return 0. The next call goes on from there.
  exported('update', 1, ['i32'], (c, patience) => {
    const { b } = c, paused = c.get(PAUSED), improving = plans.filter(s => s.component.improves);
    for (const t of tables) if (t.input) c.run(advance[t.id]);        // a second time, this only changes `lo`, which nobody reads
    plans.forEach((plan, g) => {
      const { component: { predicates, dependencies, negated, recursive, improves }, variants } = plan, later = improving.some(s => plans.indexOf(s) >= g);
      const finished = c.label('finished'), round = recursive ? c.label('round', [], true) : undefined;
      const pass = (phase: Plan['phase']) => {
        for (const v of variants) if (v.phase === phase && needed(v)) {
          const mark = since(v), skip = c.label('skip'), pivot = v.pivot?.predicate;
          if (pivot) c.branchOut(b['i32.eq'](c.get(mark(pivot)), c.get(hi(pivot))), skip);
          for (const old of new Set(v.steps.filter(s => s.view === 'old').map(s => s.atom.predicate))) c.branchOut(b['i32.eq'](c.get(mark(old)), first(c, old)), skip);
          c.run(rules.get(v)!);
          c.goto(skip);
          c.bind(skip);
        }
      };
      const show = () => { for (const { id } of predicates) c.run(advance[id]); };
      if (later) c.branchOut(b['i32.gt_u'](paused, c.i(g + 1)), finished);
      if (improves) {
        c.branchOut(b['i32.eq'](paused, c.i(g + 1)), round!);
        c.set(ROUNDS, c.i(0));
      }
      if (starting.has(plan)) {
        // To start again, the group leaves its rows behind, and takes all rows that it reads for new ones.
        const reads = dependencies.filter(d => variants.some(v => v.pivot?.predicate === d)), starts = reads.map(d => c.get(start(d))), go = c.label('go');
        const again = any(c, [c.get(FIRST), ...dependencies.filter(d => losing.has(d.id)).map(d => c.get(lost(d))), ...negated.map(d => b['i32.ne'](c.get(start(d)), c.get(hi(d))))]);
        c.branchOut(b['i32.eqz'](again), go);
        for (const q of predicates) { c.set(base(q), c.get(start(q))); if (q.best) c.set(replaced(q), c.i(0)); }
        for (const d of reads) c.set(start(d), first(c, d));
        pass('seed');
        c.goto(go);
        c.bind(go);
        pass('insert');
        reads.forEach((d, k) => c.set(start(d), starts[k]));
      } else pass('insert');
      show();
      if (round) {
        const done = c.label('settled');
        c.goto(round);
        c.bind(round);
        c.branchOut(b['i32.eqz'](any(c, predicates.map(q => b['i32.sub'](c.get(hi(q)), c.get(lo(q)))))), done);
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
        c.branchOut(b['i32.eqz'](any(c, predicates.map(q => b['i32.sub'](c.get(base(q)), c.get(was(q)))))), same);
        for (const { id } of predicates) c.run(settle.get(id)!);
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
  if (tables.some(t => t.best)) { shown('fault', c => c.get(FAULT)); shown('word', c => c.get(WORD)); }

  const program: MidProgram = p.finish();
  program.ir.apply(tk.seq(tk.std.verifySSA, verifyMid));
  const relations = tables.map(({ slots, indexes, ...area }): Area => Object.freeze(area));
  return Object.freeze({
    program, bytes: end, relations: Object.freeze(relations), constants: constants.values(), facts: bound.facts,
    resized: (rows: Room) => lower(source, { limit, rows: typeof rows === 'number' ? rows : { ...Object.fromEntries(relations.map(r => [r.name, r.room])), ...rows } }),
  });
}

/** Extend a compiler's graph with its program in Mid. */
export function withMid<S extends { program: Program }>(graph: StageGraph<S>, options?: LowerOptions) {
  const extended = graph.node('mid', ['program'], program => lower(program, options));
  extended.stages().get('mid').output('Mid').doc({ summary: 'One function for each version of a rule, over relations in linear memory.' });
  return extended;
}
