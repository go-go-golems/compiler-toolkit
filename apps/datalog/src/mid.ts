// The joins of a compiled program as Mid functions over relations in linear memory. The plans are the ones that
// execute.ts runs. A constant is a word that the host has given out (constants.ts). A relation is an array of rows that
// only grows, so the views of semi-naive evaluation are ranges of row numbers between four marks:
//
//   0 …………… start …………… lo …………… hi …………… n
//   | before the | earlier  |  last  | found, not
//   |   batch    |  rounds  |  round | yet visible
//
// An insert variant reads what the batch has added, [start, hi), a round variant what the last round has added, [lo, hi).
// An index contains exactly the visible rows, [0, hi). The first evaluation is an update of empty relations.
import type { AnyBuilder, AnyValue as V, StageGraph } from '@go-go-golems/compiler-toolkit';
import { tk } from '@go-go-golems/compiler-toolkit';
import { mid, MidControl, verifyMid } from '@go-go-golems/ctk-mid';
import type { MidProgram } from '@go-go-golems/ctk-mid';
import { Constants } from './constants.ts';
import type { Value } from './parser.ts';
import type { JoinStep, Plan, Program } from './plan.ts';
import type { Fact, Operand, Predicate } from './resolve.ts';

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
interface Table extends Area { slots: number; indexes: Map<string, Index> }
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
  const variants = plans.flatMap(s => s.variants.filter(v => v.phase !== 'seed'));
  for (const { steps } of variants) for (const { atom, key } of steps) {
    const { indexes, room } = tables[atom.predicate.id];
    if (key.length && !indexes.has(key.join())) indexes.set(key.join(), { columns: key, heads: take(room), next: take(room) });
  }
  if (end > Math.min(limit, 2 ** 32)) throw Error(`the relations need ${end} bytes, more than ${limit < 2 ** 32 ? 'the limit of ' + limit : '4 GB'}: ask for fewer rows`);
  const pages = Math.ceil(end / 65536), constants = new Constants();
  for (const { head, body } of bound.rules) for (const { args } of [head, ...body]) for (const x of args) if (typeof x !== 'number') constants.word(x);

  const start = (id: number) => 4 * id, lo = (id: number) => 4 * id + 1, hi = (id: number) => 4 * id + 2, count = (id: number) => 4 * id + 3;
  const since = ({ phase }: Plan) => phase === 'round' ? lo : start;
  const p = mid.program({
    mems: [{ limits: { min: pages, max: pages } }], exports: [{ name: 'memory', kind: 'memory', index: 0 }],
    globals: Array.from({ length: 4 * tables.length }, () => ({ type: { type: 'i32', mutable: true }, init: [{ op: 'i32.const', value: 0 }] })) as any,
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

  // insert(row) -> 1 if it is new. Slots hold row numbers from 1, so that empty memory is an empty table.
  const insert = tables.map(t => exported('insert ' + t.name, t.arity, ['i32'], (c, ...xs) => {
    const { b } = c, probe = c.label('probe', ['i32'], true), known = c.label('known'), fresh = c.label('fresh'), other = c.label('other'), full = c.label('full');
    c.goto(probe, c.hash(xs, 2 * t.room));
    const [h] = c.bind(probe), slot = c.word(t.slots, h), r = c.load(slot);
    c.branchOut(b['i32.eqz'](r), fresh);
    const row = c.row(t, c.add(r, -1));
    xs.forEach((x, k) => c.branchOut(b['i32.ne'](c.load(c.column(row, k)), x), other));
    c.goto(known);
    c.bind(other);
    c.goto(probe, b['i32.and'](c.add(h, 1), c.i(2 * t.room - 1)));
    c.seal(probe);
    c.bind(known);
    c.ret(c.i(0));
    c.bind(fresh);
    const n = c.get(count(t.id));
    c.branchOut(b['i32.ge_u'](n, c.i(t.room)), full);
    const place = c.row(t, n);
    xs.forEach((x, k) => c.store(c.column(place, k), x));
    c.store(slot, c.add(n, 1));
    c.set(count(t.id), c.add(n, 1));
    c.ret(c.i(1));
    c.bind(full);
    b.unreachable();
  }));
  // restore(count): the host has copied `count` rows to the beginning of the area. Insert each where it stands.
  for (const t of tables) exported('restore ' + t.name, 1, [], (c, rows) => {
    c.each(c.i(0), rows, r => {
      const row = c.row(t, r);
      c.b.call(...Array.from({ length: t.arity }, (_, k) => c.load(c.column(row, k))), { func: insert[t.id], ty: 'i32' });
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

  const rules = new Map(variants.map(plan => [plan, define(`rule ${plan.rule.id} ${plan.phase} ${plan.pivot!.occurrence}`, 0, [], c => {
    const { b } = c, { head } = plan.rule, slots: V[] = [], mark = since(plan);
    const read = (x: Operand): V => typeof x === 'number' ? slots[x] : c.i(constants.word(x));
    const step = (k: number) => {
      if (k === plan.steps.length) {
        b.call(...head.args.map(read), { func: insert[head.predicate.id], ty: 'i32' });
        return;
      }
      const { atom, view, key, writes }: JoinStep = plan.steps[k], t = tables[atom.predicate.id];
      const from = view === 'delta' ? c.get(mark(t.id)) : c.i(0), to = c.get(view === 'old' ? mark(t.id) : hi(t.id));
      // Rows are read from the newest to the oldest, on a chain or in the array; `at` is a row number from 1.
      const index = key.length ? t.indexes.get(key.join())! : undefined, keys = key.map(i => read(atom.args[i]));
      const loop = c.label('row', ['i32'], true), out = c.label('done'), skip = c.label('next');
      c.goto(loop, index ? c.load(c.word(index.heads, c.hash(keys, t.room))) : to);
      const [at] = c.bind(loop), r = c.add(at, -1);
      c.branchOut(b['i32.le_u'](at, from), out);
      if (index && view === 'old') c.branchOut(b['i32.ge_u'](r, to), skip);
      const row = c.row(t, r);
      atom.args.forEach((x, i) => {
        const v = c.load(c.column(row, i));
        if (writes[i]) slots[x as number] = v; else c.branchOut(b['i32.ne'](v, read(x)), skip);
      });
      step(k + 1);
      c.goto(skip);
      c.bind(skip);
      c.goto(loop, index ? c.load(c.word(index.next, r)) : r);
      c.seal(loop);
      c.bind(out);
    };
    step(0);
    c.ret();
  })]));

  exported('begin', 0, [], c => {
    for (const { id } of tables) { c.run(advance[id]); c.set(start(id), c.get(count(id))); }
    c.ret();
  });
  exported('update', 0, [], c => {
    const { b } = c;
    for (const { id, input } of tables) if (input) c.run(advance[id]);
    for (const { component: { predicates, recursive }, variants } of plans) {
      const pass = (phase: Plan['phase']) => {
        for (const v of variants) if (v.phase === phase) {
          const mark = since(v), skip = c.label('skip'), pivot = v.pivot!.predicate.id;
          c.branchOut(b['i32.eq'](c.get(mark(pivot)), c.get(hi(pivot))), skip);
          for (const id of new Set(v.steps.filter(s => s.view === 'old').map(s => s.atom.predicate.id))) c.branchOut(b['i32.eqz'](c.get(mark(id))), skip);
          c.run(rules.get(v)!);
          c.goto(skip);
          c.bind(skip);
        }
        for (const { id } of predicates) c.run(advance[id]);
      };
      pass('insert');
      if (!recursive) continue;
      const round = c.label('round', [], true), done = c.label('settled');
      c.goto(round);
      c.bind(round);
      c.branchOut(b['i32.eqz'](predicates.map(({ id }) => b['i32.sub'](c.get(hi(id)), c.get(lo(id)))).reduce((x, y) => b['i32.or'](x, y))), done);
      pass('round');
      c.goto(round);
      c.seal(round);
      c.bind(done);
    }
    c.ret();
  });
  for (const { id, name } of tables) exported('size of ' + name, 0, ['i32'], c => c.ret(c.get(count(id))));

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
