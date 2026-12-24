// The joins of a compiled program as Mid functions over relations in linear memory. The plans are the ones that
// execute.ts runs. A constant is a word that the host has given out (constants.ts). A relation is an array of rows that
// only grows, so the views of semi-naive evaluation are ranges of row numbers between four marks:
//
//   0 …………… start …………… lo …………… hi …………… n
//   | before the | earlier  |  last  | found, not
//   |   batch    |  rounds  |  round | yet visible
//
// An insert variant reads what the batch has added, [start, hi), a round variant what the last round has added, [lo, hi).
// An index contains the visible rows, [0, hi). The first evaluation is an update of empty relations.
//
// Rows can become invalid in two ways, and stay where they are in both, for the version before the batch and its snapshots.
// - A group that has to start again leaves its rows behind: a fifth mark, `base`, moves up to `start`, and the views begin there.
// - A better value for the same key is a new row, unless the old one has not been seen by anybody yet. The old row notes
//   the number of its heir. For a view that ends at row m, it is dead if its heir is below m.
import type { AnyBuilder, AnyValue as V, StageGraph } from '@go-go-golems/compiler-toolkit';
import { tk } from '@go-go-golems/compiler-toolkit';
import { mid, MidControl, verifyMid } from '@go-go-golems/ctk-mid';
import type { Label, MidProgram } from '@go-go-golems/ctk-mid';
import type { Schedule } from './plan.ts';
import { Constants, fits, LEAST, MOST } from './constants.ts';
import type { Value } from './parser.ts';
import type { JoinStep, Plan, Program } from './plan.ts';
import type { BoundAtom, Fact, Operand, Predicate, Rule } from './resolve.ts';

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
  /** The address of one word for each row, if rows can lose their validity: the number of the row that took its place, from 1. */
  readonly heirs?: number;
  /** The address of one word for each row, if best values can improve in a circle: the address of the row whose value is a part of its own, or 0. */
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
  /** by rule ID: what a rule that proposes best values does if it cannot add them up */
  readonly rules: readonly Rule[];
  /** the relations of each group, by ID */
  readonly groups: readonly (readonly number[])[];
  /** The same program with other room. A relation that is not named keeps its own. */
  resized(rows: Room): Lowered;
}

interface Index { columns: readonly number[]; heads: number; next: number }
interface Table extends Area { slots: number; indexes: Map<string, Index>; heirs?: number; origins?: number }
/** `insert` variants do the work of `seed` variants, unless a rule has only negated goals. */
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
  // A group starts again if a relation that it negates changes, or one that it reads loses a row. So its own can lose rows, too.
  const losing = new Set(tables.filter(t => t.best).map(t => t.id)), starting = new Set<Schedule>();
  for (const plan of plans) {
    const { negated, dependencies, predicates, improves } = plan.component;
    if (negated.length || dependencies.some(d => losing.has(d.id))) { starting.add(plan); for (const { id } of predicates) losing.add(id); }
    if (improves) for (const { id } of predicates) tables[id].origins = take(tables[id].room);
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
    for (const x of sum?.of ?? []) if (typeof x === 'bigint' && !fits(x)) throw Error(`${head.predicate.name}: linear memory computes with integers from ${LEAST} to ${MOST}, and not with ${x}`);
  }

  // Marks, for each relation: where the batch began, the last round, the visible rows, all rows. For relations that lose
  // rows also: where the valid ones begin, where they began before the batch, how many from there on have been replaced, and
  // whether a row of the version before the batch is lost.
  const MARKS = 8, start = (id: number) => MARKS * id, lo = (id: number) => MARKS * id + 1, hi = (id: number) => MARKS * id + 2, count = (id: number) => MARKS * id + 3;
  const base = (id: number) => MARKS * id + 4, was = (id: number) => MARKS * id + 5, replaced = (id: number) => MARKS * id + 6, lost = (id: number) => MARKS * id + 7;
  // the first evaluation; the group in which `update` has paused, from 1; its rounds; why a rule has failed, and on which word
  const own = MARKS * tables.length, FIRST = own, PAUSED = own + 1, ROUNDS = own + 2, FAULT = own + 3, WORD = own + 4;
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

  /** the first valid row; a relation that loses none needs no mark for it */
  const first = (c: Emit, { id }: Predicate) => losing.has(id) ? c.get(base(id)) : c.i(0);
  /** Search the hash table for these columns. The jump to `found` has the number of the row, from 1. */
  const search = (c: Emit, t: Table, key: V[], found: Label, absent: Label): { slot: V; r: V } => {
    const { b } = c, probe = c.label('probe', ['i32'], true), other = c.label('other'), same = c.label('same');
    c.goto(probe, c.hash(key, 2 * t.room));
    const [h] = c.bind(probe), slot = c.word(t.slots, h), r = c.load(slot);
    c.branchOut(b['i32.eqz'](r), absent);
    const row = c.row(t, c.add(r, -1));
    key.forEach((x, k) => c.branchOut(b['i32.ne'](c.load(c.column(row, k)), x), other));
    c.goto(same);
    c.bind(other);
    c.goto(probe, b['i32.and'](c.add(h, 1), c.i(2 * t.room - 1)));
    c.seal(probe);
    c.bind(same);
    c.goto(found);
    return { slot, r };
  };
  const keyed = (t: Table) => t.best ? t.arity - 1 : t.arity;

  // insert(row) -> 1 if it is new, or better than the one with its key. Slots hold row numbers from 1, so that empty
  // memory is an empty table. A slot leads to the newest row with its columns. If best values can improve in a circle,
  // the last argument says from where the row was found.
  const insert = tables.map(t => exported('insert ' + t.name, t.arity + (t.origins ? 1 : 0), ['i32'], (c, ...args) => {
    const { b } = c, known = c.label('known'), fresh = c.label('fresh'), full = c.label('full'), found = c.label('found');
    const xs = args.slice(0, t.arity), value = xs[t.arity - 1], from = args[t.arity];
    const { slot, r } = search(c, t, xs.slice(0, keyed(t)), found, fresh);
    c.bind(found);
    if (losing.has(t.id)) {
      const old = c.add(r, -1), heir = c.label('heir'), n = c.get(count(t.id));
      const valid = c.label('valid');
      c.branch(b['i32.lt_u'](old, c.get(base(t.id))), heir, valid);
      c.bind(valid);
      if (t.best) {
        const place = c.column(c.row(t, old), t.arity - 1), better = c.label('better'), seen = c.label('seen'), unseen = c.label('unseen');
        c.branch(b[t.best === 'min' ? 'i32.lt_s' : 'i32.gt_s'](value, c.load(place)), better, known);
        c.bind(better);
        c.branch(b['i32.ge_u'](old, c.get(hi(t.id))), unseen, seen);
        c.bind(unseen);                                              // found in this step: no view contains it yet
        c.store(place, value);                                      // its origin stays: that value was better than the last version's, too
        c.ret(c.i(1));
        c.bind(seen);
        c.set(replaced(t.id), c.add(c.get(replaced(t.id)), 1));
        c.set(lost(t.id), b['i32.or'](c.get(lost(t.id)), b['i32.lt_u'](old, c.get(start(t.id)))));
        c.goto(heir);
      } else c.goto(known);
      c.bind(heir);
      c.store(c.word(t.heirs!, old), c.add(n, 1));
      c.goto(fresh);
    } else c.goto(known);
    c.bind(known);
    c.ret(c.i(0));
    c.bind(fresh);
    const n = c.get(count(t.id));
    c.branchOut(b['i32.ge_u'](n, c.i(t.room)), full);
    const place = c.row(t, n);
    xs.forEach((x, k) => c.store(c.column(place, k), x));
    if (t.origins) c.store(c.word(t.origins, n), from);
    c.store(slot, c.add(n, 1));
    c.set(count(t.id), c.add(n, 1));
    c.ret(c.i(1));
    c.bind(full);
    b.unreachable();
  }));
  // has(row) -> 1 if exactly this row is valid, for negated goals
  const has = new Map([...new Set(plans.flatMap(s => s.component.negated))].map(({ id }) => {
    const t = tables[id];
    return [id, define('has ' + t.name, t.arity, ['i32'], (c, ...xs) => {
      const { b } = c, found = c.label('found'), absent = c.label('absent'), { r } = search(c, t, xs.slice(0, keyed(t)), found, absent);
      c.bind(found);
      const old = c.add(r, -1), valid = b['i32.ge_u'](old, first(c, t));
      c.ret(t.best ? b['i32.and'](valid, b['i32.eq'](c.load(c.column(c.row(t, old), t.arity - 1)), xs[t.arity - 1])) : valid);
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
    const from = c.get(hi(t.id)), to = c.get(count(t.id));
    c.set(lo(t.id), from);
    c.set(hi(t.id), to);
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
    const { b } = c, { head, sum } = plan.rule, target = tables[head.predicate.id], slots: V[] = [], mark = since(plan);
    const best = new Set(plan.rule.body.flatMap(a => a.predicate.best && !a.negated ? [a.args.at(-1)!] : []));
    const read = (x: Operand): V => typeof x === 'number' ? slots[x] : c.i(constants.word(x));
    const test = (absent: readonly BoundAtom[], otherwise: Label) => { for (const a of absent) c.branchOut(b.call(...a.args.map(read), { func: has.get(a.predicate.id)!, ty: 'i32' }), otherwise); };
    const passed: { row: V; fresh: V }[] = [];
    const fail = (why: number, word: V) => { c.set(FAULT, c.i(2 * plan.rule.id + 2 + why)); c.set(WORD, word); b.unreachable(); };
    const total = (of: readonly Operand[]): V => {
      for (const x of of) if (typeof x === 'number' && !best.has(x)) {
        const no = c.label('no_integer'), yes = c.label('integer');
        c.branch(b['i32.and'](read(x), c.i(1)), yes, no);
        c.cold(() => { c.bind(no); fail(0, read(x)); });
        c.bind(yes);
      }
      if (of.length === 1) return read(of[0]);
      // the word of a sum: 2(m + n) + 1 = (2m + 1) + (2n + 1) - 1
      const wide = b['i64.sub'](of.map(x => b['i64.extend_i32_s'](read(x))).reduce((x, y) => b['i64.add'](x, y)), b['i64.const'](BigInt(of.length - 1))), word = b['i32.wrap_i64'](wide);
      const large = c.label('large'), good = c.label('good');
      c.branch(b['i64.eq'](b['i64.extend_i32_s'](word), wide), good, large);
      c.cold(() => { c.bind(large); fail(1, word); });
      c.bind(good);
      return word;
    };
    const step = (k: number) => {
      if (k === plan.steps.length) {
        if (sum) slots[sum.slot] = total(sum.of);
        // The pivot is a new row. Without it, another new row may pass its value on (execute.ts).
        const origin = () => plan.passes[0] === plan.pivot && plan.pivot ? passed[0].row : passed.reduceRight((other, { row, fresh }) => b.select(row, other, fresh), c.i(0));
        b.call(...head.args.map(read), ...target.origins ? [origin()] : [], { func: insert[target.id], ty: 'i32' });
        return;
      }
      const { atom, view, key, writes, absent }: JoinStep = plan.steps[k], t = tables[atom.predicate.id];
      const from = view === 'delta' ? c.get(mark(t.id)) : first(c, t), to = c.get(view === 'old' ? mark(t.id) : hi(t.id));
      const top = t.best && view === 'old' ? c.get(hi(t.id)) : to;    // a better row of the delta makes an old one dead, too
      // Rows are read from the newest to the oldest, on a chain or in the array; `at` is a row number from 1.
      const index = key.length ? t.indexes.get(key.join())! : undefined, keys = key.map(i => read(atom.args[i]));
      const loop = c.label('row', ['i32'], true), out = c.label('done'), skip = c.label('next');
      c.goto(loop, index ? c.load(c.word(index.heads, c.hash(keys, t.room))) : to);
      const [at] = c.bind(loop), r = c.add(at, -1);
      c.branchOut(b['i32.le_u'](at, from), out);
      if (index && view === 'old') c.branchOut(b['i32.ge_u'](r, to), skip);
      if (t.best) c.branchOut(b['i32.lt_u'](c.add(c.load(c.word(t.heirs!, r)), -1), top), skip);
      const row = c.row(t, r);
      atom.args.forEach((x, i) => {
        const v = c.load(c.column(row, i));
        if (writes[i]) slots[x as number] = v; else c.branchOut(b['i32.ne'](v, read(x)), skip);
      });
      if (target.origins && plan.passes.includes(atom)) passed[plan.passes.indexOf(atom)] = { row, fresh: b['i32.ge_u'](r, c.get(lo(t.id))) };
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

  // settle(): behind a group that has started again. Did the relation lose a row, gain one, or neither?
  const settle = new Map([...starting].flatMap(s => s.component.predicates).map(({ id }) => {
    const t = tables[id];
    return [id, define('settle ' + t.name, 0, [], c => {
      const { b } = c, begin = c.get(base(id)), gone = c.label('gone'), kept = c.label('row', ['i32', 'i32'], true), all = c.label('all');
      const heir = (r: V) => c.load(c.word(t.heirs!, r));
      c.goto(kept, c.get(was(id)), c.i(0));
      const [r, found] = c.bind(kept), next = c.label('next', ['i32']);
      c.branchOut(b['i32.ge_u'](r, begin), all);
      const to = heir(r);
      c.branchOut(b['i32.eqz'](to), gone);                           // it was valid, and nobody has found it again
      c.branchOut(b['i32.le_u'](to, begin), next, found);            // it was dead before the batch
      if (t.best) {
        const follow = c.label('follow', ['i32'], true), last = c.label('last');
        c.goto(follow, c.add(to, -1));
        const [s] = c.bind(follow), then = heir(s);
        c.branchOut(b['i32.eqz'](then), last);
        c.goto(follow, c.add(then, -1));
        c.seal(follow);
        c.bind(last);
        const at = (r: V) => c.load(c.column(c.row(t, r), t.arity - 1));
        c.branchOut(b['i32.ne'](at(r), at(s)), gone);
      }
      c.goto(next, c.add(found, 1));
      const [n] = c.bind(next);
      c.goto(kept, c.add(r, 1), n);
      c.seal(kept);
      c.bind(gone);
      c.set(lost(id), c.i(1));
      c.ret();
      c.bind(all);
      const more = c.label('more'), same = c.label('same_rows');
      c.branch(b['i32.eq'](found, b['i32.sub'](b['i32.sub'](c.get(count(id)), begin), c.get(replaced(id)))), same, more);
      c.bind(same);
      c.set(start(id), c.get(count(id)));                            // the same rows at another place: nobody has to look
      c.ret();
      c.bind(more);
      c.ret();
    })];
  }));

  // begin(first): the rows that are there are the version before the batch
  exported('begin', 1, [], (c, version0) => {
    c.set(FIRST, version0);
    c.set(PAUSED, c.i(0));
    c.set(FAULT, c.i(0));
    for (const { id } of tables) {
      c.run(advance[id]);
      c.set(start(id), c.get(count(id)));
      if (losing.has(id)) { c.set(was(id), c.get(base(id))); c.set(lost(id), c.i(0)); }
    }
    c.ret();
  });
  // update(patience) -> 0 when everything is derived. It pauses if best values still improve after so many rounds, and
  // returns the number of the group, from 1. The next call goes on from there.
  exported('update', 1, ['i32'], (c, patience) => {
    const { b } = c;
    for (const { id, input } of tables) if (input) c.run(advance[id]);   // a second time changes nothing that is read later
    plans.forEach((plan, g) => {
      const { component: { predicates, dependencies, negated, recursive, improves }, variants } = plan, again = starting.has(plan);
      const after = c.label('after'), [round, done] = recursive ? [c.label('round', [], true), c.label('settled')] : [];
      const pass = (phase: Plan['phase'], all?: V) => {
        for (const v of variants) if (v.phase === phase && needed(v)) {
          const mark = since(v), skip = c.label('skip'), pivot = v.pivot?.predicate;
          if (pivot) c.branchOut(b['i32.eq'](c.get(mark(pivot.id)), c.get(hi(pivot.id))), skip);
          else c.branchOut(b['i32.eqz'](b['i32.or'](all!, c.get(FIRST))), skip);
          for (const { atom: { predicate: p } } of v.steps.filter(s => s.view === 'old')) c.branchOut(b['i32.eq'](c.get(mark(p.id)), first(c, p)), skip);
          c.run(rules.get(v)!);
          c.goto(skip);
          c.bind(skip);
        }
      };
      const show = () => { for (const { id } of predicates) c.run(advance[id]); };
      if (improves) {
        c.branchOut(b['i32.gt_u'](c.get(PAUSED), c.i(g + 1)), after);
        c.branchOut(b['i32.eq'](c.get(PAUSED), c.i(g + 1)), round!);
        c.set(ROUNDS, c.i(0));
      } else if (plans.slice(g).some(s => s.component.improves)) c.branchOut(c.get(PAUSED), after);
      if (again) {
        const go = c.label('go'), plain = dependencies.filter(d => variants.some(v => v.pivot?.predicate === d)), marks = plain.map(d => c.get(start(d.id)));
        const changed = [
          ...dependencies.filter(d => losing.has(d.id)).map(d => c.get(lost(d.id))),
          ...negated.map(d => b['i32.ne'](c.get(start(d.id)), c.get(hi(d.id)))),
        ].reduce((x, y) => b['i32.or'](x, y));
        // Not in the first evaluation: there is nothing to leave behind.
        const anew = b['i32.and'](b['i32.ne'](changed, c.i(0)), b['i32.eqz'](c.get(FIRST)));
        c.branchOut(b['i32.eqz'](anew), go);
        for (const { id } of predicates) { c.set(base(id), c.get(start(id))); c.set(replaced(id), c.i(0)); }
        for (const d of plain) c.set(start(d.id), first(c, d));      // everything that the others hold is new to this group
        c.goto(go);
        c.bind(go);
        pass('seed', anew);
        pass('insert');
        plain.forEach((d, k) => c.set(start(d.id), marks[k]));
      } else pass('insert');
      show();
      if (recursive) {
        c.goto(round!);
        c.bind(round!);
        c.branchOut(b['i32.eqz'](predicates.map(({ id }) => b['i32.sub'](c.get(hi(id)), c.get(lo(id)))).reduce((x, y) => b['i32.or'](x, y))), done!);
        if (improves) {
          const on = c.label('on'), pause = c.label('pause');
          c.branch(b['i32.ge_u'](c.get(ROUNDS), patience), pause, on);
          c.bind(pause);
          c.set(PAUSED, c.i(g + 1));
          c.ret(c.i(g + 1));
          c.bind(on);
          c.set(ROUNDS, c.add(c.get(ROUNDS), 1));
        }
        pass('round');
        show();
        c.goto(round!);
        c.seal(round!);
        c.bind(done!);
      }
      if (again) {
        const no = c.label('went_on');
        // All bases together: a relation that was empty before has the same base again.
        c.branchOut(b['i32.eqz'](predicates.map(({ id }) => b['i32.sub'](c.get(base(id)), c.get(was(id)))).reduce((x, y) => b['i32.or'](x, y))), no);
        for (const { id } of predicates) c.run(settle.get(id)!);
        c.goto(no);
        c.bind(no);
      }
      if (improves) c.set(PAUSED, c.i(0));
      c.goto(after);
      c.bind(after);
    });
    c.ret(c.i(0));
  });
  const mark = (what: string, t: Table, global: number) => exported(`${what} ${t.name}`, 0, ['i32'], c => c.ret(c.get(global)));
  for (const t of tables) {
    mark('size of', t, count(t.id));
    if (losing.has(t.id)) { mark('base of', t, base(t.id)); mark('replaced of', t, replaced(t.id)); }
  }
  for (const [name, global] of [['fault', FAULT], ['word', WORD]] as const) exported(name, 0, ['i32'], c => c.ret(c.get(global)));

  const program: MidProgram = p.finish();
  program.ir.apply(tk.seq(tk.std.verifySSA, verifyMid));
  const relations = tables.map(({ slots, indexes, ...area }): Area => Object.freeze(area));
  return Object.freeze({
    program, bytes: end, relations: Object.freeze(relations), constants: constants.values(), facts: bound.facts, rules: bound.rules, groups: plans.map(s => s.component.predicates.map(p => p.id)),
    resized: (rows: Room) => lower(source, { limit, rows: typeof rows === 'number' ? rows : { ...Object.fromEntries(relations.map(r => [r.name, r.room])), ...rows } }),
  });
}

/** Extend a compiler's graph with its program in Mid. */
export function withMid<S extends { program: Program }>(graph: StageGraph<S>, options?: LowerOptions) {
  const extended = graph.node('mid', ['program'], program => lower(program, options));
  extended.stages().get('mid').output('Mid').doc({ summary: 'One function for each version of a rule, over relations in linear memory.' });
  return extended;
}
