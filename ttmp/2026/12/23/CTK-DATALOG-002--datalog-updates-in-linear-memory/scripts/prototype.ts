// The prototype behind the design guide: apps/datalog/src/mid.ts at 7bb2556 with the changes that the guide proposes, and
// with options that switch single decisions off, so that they can be measured. Not the implementation: that is Step 2.
import type { AnyBuilder, AnyValue as V } from '@go-go-golems/compiler-toolkit';
import { tk } from '@go-go-golems/compiler-toolkit';
import { mid, MidControl, verifyMid } from '@go-go-golems/ctk-mid';
import type { MidPlan, MidProgram } from '@go-go-golems/ctk-mid';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { instantiate } from '@go-go-golems/ctk-run';
import { instantiateWeb } from '@go-go-golems/ctk-run/web';
import type { JoinStep, Plan, Program } from '../../../../../../apps/datalog/src/plan.ts';
import type { Operand } from '../../../../../../apps/datalog/src/resolve.ts';
import type { Row, Value } from '../../../../../../apps/datalog/src/parser.ts';
import { tupleKey } from '../../../../../../apps/datalog/src/relation.ts';

interface Index { columns: readonly number[]; heads: number; next: number; linked: number; link: number }
interface Table { id: number; arity: number; room: number; rows: number; slots: number; indexes: Map<string, Index>; insert: number }
const access = { offset: 0, align: 2 };

class Emit extends MidControl {
  i(n: number): V { return this.b['i32.const'](n | 0); }
  get(global: number): V { return this.b['global.get']({ global, ty: 'i32' }); }
  set(global: number, v: V) { this.b['global.set'](v, { global }); }
  load(p: V): V { return this.b['i32.load'](p, access); }
  store(p: V, v: V) { this.b['i32.store'](p, v, access); }
  add(x: V, y: V | number): V { return this.b['i32.add'](x, typeof y === 'number' ? this.i(y) : y); }
  /** the address of word k of an array */
  word(base: number, k: V): V { return this.add(this.b['i32.shl'](k, this.i(2)), base); }
  hash(xs: V[], mask: number): V {
    const { b } = this;
    let h: V = this.i(0x9e3779b9);
    for (const x of xs) h = b['i32.mul'](b['i32.xor'](b['i32.xor'](h, b['i32.shr_u'](h, this.i(15))), x), this.i(0x85ebca6b));
    return b['i32.and'](b['i32.xor'](h, b['i32.shr_u'](h, this.i(13))), this.i(mask));
  }
}

export type Room = number | Readonly<Record<string, number>>;
export interface LowerOptions {
  /** room for rows, for every relation or by name */ rows?: Room;
  /** false: no insert variants, no indexes for them, no `begin` and `update` (as today) */ updates?: boolean;
  /** true: a function `evaluate` too, which begins with the seed variants (as today) */ seeds?: boolean;
  /** true: a variant whose delta, or one of whose old views, is empty is not called */ guard?: boolean;
  /** when a row enters the indexes: in `insert` (as today), in a function that runs before a variant reads the index, or when `hi` moves past it */ link?: 'insert' | 'before' | 'advance';
}

export interface Lowered {
  program: MidProgram; bytes: number; facts: { name: string; row: number[] }[]; number(v: Value): number; tables: Table[]; values: Value[];
  names: string[]; room: Record<string, number>; resized(rows: Room): Lowered; rows(memory: DataView, name: string, size: number): Row[];
}
export function lower({ bound, plans }: Program, options: LowerOptions = {}): Lowered {
  const { rows: asked = 1 << 20, updates = true, seeds = !updates, guard = true, link = 'advance' } = options;
  const roomOf = (name: string) => (typeof asked === 'number' ? asked : asked[name]) ?? 1 << 20;
  for (const { name } of bound.predicates) if (roomOf(name) < 1 || !Number.isInteger(Math.log2(roomOf(name)))) throw Error(`rows: ${roomOf(name)} is not a power of two`);
  let end = 65536;
  const take = (words: number) => { const at = end; end += 4 * words; return at; };
  // four marks for each relation: where the batch began, where the last round began and ended, and the number of rows
  const start = (id: number) => 4 * id, lo = (id: number) => 4 * id + 1, hi = (id: number) => 4 * id + 2, count = (id: number) => 4 * id + 3;
  // An insert variant reads what the batch has added, a round variant what the last round has added.
  const since = ({ phase }: Plan) => phase === 'round' ? lo : start;
  const tables: Table[] = bound.predicates.map(({ id, arity, name }) => { const room = roomOf(name); return { id, arity, room, rows: take(room * arity), slots: take(2 * room), indexes: new Map(), insert: 0 }; });
  const used = plans.flatMap(s => s.variants.filter(v => v.phase === 'round' || v.phase === 'insert' && updates || v.phase === 'seed' && seeds));
  let globals = 4 * tables.length;
  for (const { steps } of used) for (const { atom, key } of steps) {
    const t = tables[atom.predicate.id];
    if (key.length && !t.indexes.has(key.join())) t.indexes.set(key.join(), { columns: key, heads: take(t.room), next: take(t.room), linked: link === 'before' ? globals++ : hi(t.id), link: 0 });
  }
  const pages = Math.ceil(end / 65536);
  if (pages > 65536) throw Error(`${tables.length} relations need more than 4 GB: ask for fewer rows`);
  const p = mid.program({
    mems: [{ limits: { min: pages, max: pages } }], exports: [{ name: 'memory', kind: 'memory', index: 0 }],
    globals: Array.from({ length: globals }, () => ({ type: { type: 'i32', mutable: true }, init: [{ op: 'i32.const', value: 0 }] })) as any,
  });
  const numbers = new Map<string, number>(), values: Value[] = [];
  const number = (v: Value) => { const k = tupleKey([v]); let n = numbers.get(k); if (n === undefined) { numbers.set(k, n = values.length); values.push(v); } return n; };

  for (const { head, body } of bound.rules) for (const { args } of [head, ...body]) for (const op of args) if (typeof op !== 'number') number(op);
  const facts = bound.facts.map(f => ({ name: f.predicate.name, row: f.row.map(number) }));

  // insert(row) -> 1 if it is new. Slots hold row numbers from 1, so that empty memory is an empty table.
  // The names of functions that belong to a relation contain a space. So none is `memory` or `evaluate`, which a relation may be called.
  for (const t of tables) {
    const name = 'insert ' + bound.predicates[t.id].name, mask = 2 * t.room - 1;
    t.insert = p.declare(name, Array(t.arity).fill('i32'), ['i32']);
    p.define(t.insert, (b: AnyBuilder, ...xs: V[]) => {
      const c = new Emit(b), probe = c.label('probe', ['i32'], true), known = c.label('known'), fresh = c.label('fresh'), other = c.label('other');
      c.goto(probe, c.hash(xs, mask));
      const [h] = c.bind(probe), slot = c.word(t.slots, h), r = c.load(slot);
      c.branchOut(b['i32.eqz'](r), fresh);
      const row = c.add(b['i32.mul'](c.add(r, -1), c.i(4 * t.arity)), t.rows);
      xs.forEach((x, k) => c.branchOut(b['i32.ne'](c.load(c.add(row, 4 * k)), x), other));
      c.goto(known);
      c.bind(other);
      c.goto(probe, b['i32.and'](c.add(h, 1), c.i(mask)));
      c.seal(probe);
      c.bind(known);
      c.ret(c.i(0));
      c.bind(fresh);
      const n = c.get(count(t.id)), full = c.label('full');
      c.branchOut(b['i32.ge_u'](n, c.i(t.room)), full);
      const place = c.add(b['i32.mul'](n, c.i(4 * t.arity)), t.rows);
      xs.forEach((x, k) => c.store(c.add(place, 4 * k), x));
      c.store(slot, c.add(n, 1));
      if (link === 'insert') for (const { columns, heads, next } of t.indexes.values()) {         // the newest row of a key comes first
        const head = c.word(heads, c.hash(columns.map(k => xs[k]), t.room - 1));
        c.store(c.word(next, n), c.load(head));
        c.store(head, c.add(n, 1));
      }
      c.set(count(t.id), c.add(n, 1));
      c.ret(c.i(1));
      c.bind(full);
      b.unreachable();
    });
    p.exportFunction(name, t.insert);
    // restore(count): the host has copied `count` different rows to the beginning of the area. Insert each where it stands.
    const restore = p.declare('restore ' + bound.predicates[t.id].name, ['i32'], []);
    p.define(restore, (b: AnyBuilder, rows: V) => {
      const c = new Emit(b), loop = c.label('row', ['i32'], true), out = c.label('done');
      c.goto(loop, c.i(0));
      const [r] = c.bind(loop);
      c.branchOut(b['i32.ge_u'](r, rows), out);
      const row = c.add(b['i32.mul'](r, c.i(4 * t.arity)), t.rows);
      b.call(...Array.from({ length: t.arity }, (_, k) => c.load(c.add(row, 4 * k))), { func: t.insert, ty: 'i32' });
      c.goto(loop, c.add(r, 1));
      c.seal(loop);
      c.bind(out);
      c.ret();
    });
    p.exportFunction('restore ' + bound.predicates[t.id].name, restore);
  }

  // link(): enter the rows from `linked` to `hi` into one index. The newest row of a key comes first.
  if (link === 'before') for (const t of tables) for (const [key, index] of t.indexes) {
    index.link = p.declare(`link ${bound.predicates[t.id].name} ${key}`, [], []);
    p.define(index.link, b => {
      const c = new Emit(b), loop = c.label('row', ['i32'], true), out = c.label('done'), to = c.get(hi(t.id));
      c.goto(loop, c.get(index.linked));
      const [r] = c.bind(loop);
      c.branchOut(b['i32.ge_u'](r, to), out);
      const row = c.add(b['i32.mul'](r, c.i(4 * t.arity)), t.rows), at = c.add(r, 1);
      const head = c.word(index.heads, c.hash(index.columns.map(k => c.load(c.add(row, 4 * k))), t.room - 1));
      c.store(c.word(index.next, r), c.load(head));
      c.store(head, at);
      c.goto(loop, at);
      c.seal(loop);
      c.bind(out);
      c.set(index.linked, to);
      c.ret();
    });
  }

  // advance(): the rows that were found become visible. lo = hi, hi = n, and the rows between enter every index.
  const advances = new Map<number, number>();
  if (link === 'advance') for (const t of tables) {
    const f = p.declare('advance ' + bound.predicates[t.id].name, [], []);
    advances.set(t.id, f);
    p.define(f, b => {
      const c = new Emit(b), from = c.get(hi(t.id)), to = c.get(count(t.id));
      c.set(lo(t.id), from);
      c.set(hi(t.id), to);
      if (t.indexes.size) {
        const loop = c.label('row', ['i32'], true), out = c.label('done');
        c.goto(loop, from);
        const [r] = c.bind(loop);
        c.branchOut(b['i32.ge_u'](r, to), out);
        const row = c.add(b['i32.mul'](r, c.i(4 * t.arity)), t.rows), at = c.add(r, 1);
        for (const { columns, heads, next } of t.indexes.values()) {           // the newest row of a key comes first
          const head = c.word(heads, c.hash(columns.map(k => c.load(c.add(row, 4 * k))), t.room - 1));
          c.store(c.word(next, r), c.load(head));
          c.store(head, at);
        }
        c.goto(loop, at);
        c.seal(loop);
        c.bind(out);
      }
      c.ret();
    });
  }

  const rules = new Map<Plan, number>();
  for (const plan of used) {
    const f = p.declare(`rule ${plan.rule.id} ${plan.phase}${plan.pivot ? ' ' + plan.pivot.occurrence : ''}`, [], []);
    rules.set(plan, f);
    p.define(f, b => {
      const c = new Emit(b), slots: V[] = [];
      const read = (op: Operand): V => typeof op === 'number' ? slots[op] : c.i(number(op));
      const step = (k: number) => {
        if (k === plan.steps.length) {
          b.call(...plan.rule.head.args.map(read), { func: tables[plan.rule.head.predicate.id].insert, ty: 'i32' });
          return;
        }
        const { atom, view, key, writes }: JoinStep = plan.steps[k], t = tables[atom.predicate.id];
        const from = view === 'delta' ? c.get(since(plan)(t.id)) : c.i(0), to = c.get(view === 'old' ? since(plan)(t.id) : hi(t.id));
        // Rows are read from the newest to the oldest, on a chain or in the array; `at` is a row number from 1.
        const index = key.length ? t.indexes.get(key.join())! : undefined, keys = key.map(i => read(atom.args[i]));
        const loop = c.label('row', ['i32'], true), out = c.label('done'), skip = c.label('next');
        c.goto(loop, index ? c.load(c.word(index.heads, c.hash(keys, t.room - 1))) : to);
        const [at] = c.bind(loop), r = c.add(at, -1);
        c.branchOut(b['i32.le_u'](at, from), out);
        if (index && (link === 'insert' || view === 'old')) c.branchOut(b['i32.ge_u'](r, to), skip);              // found in this round: not part of the view yet
        const row = c.add(b['i32.mul'](r, c.i(4 * t.arity)), t.rows);
        atom.args.forEach((op, i) => {
          const x = c.load(c.add(row, 4 * i));
          if (writes[i]) slots[op as number] = x; else c.branchOut(b['i32.ne'](x, read(op)), skip);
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
    });
  }

  const derived = new Set(plans.flatMap(s => s.component.predicates));
  const passes = (name: string, first: 'seed' | 'insert') => {
    const f = p.declare(name, [], []);
    p.define(f, b => {
      const c = new Emit(b);
      for (const q of bound.predicates) if (!derived.has(q)) if (link === 'advance') b.call({ func: advances.get(q.id)!, ty: '' }); else c.set(hi(q.id), c.get(count(q.id)));
      for (const { component: { predicates, recursive }, variants } of plans) {
        const run = (phase: string) => {
          for (const v of variants) if (v.phase === phase) {
            const skip = c.label('skip');
            if (guard && v.pivot) c.branchOut(b['i32.eq'](c.get(since(v)(v.pivot.predicate.id)), c.get(hi(v.pivot.predicate.id))), skip);
            if (guard) for (const id of new Set(v.steps.filter(s => s.view === 'old').map(s => s.atom.predicate.id))) c.branchOut(b['i32.eqz'](c.get(since(v)(id))), skip);
            if (link === 'before') for (const index of new Set(v.steps.filter(s => s.key.length).map(s => tables[s.atom.predicate.id].indexes.get(s.key.join())!))) b.call({ func: index.link, ty: '' });
            b.call({ func: rules.get(v)!, ty: '' });
            c.goto(skip);
            c.bind(skip);
          }
        };
        const advance = () => { for (const { id } of predicates) if (link === 'advance') b.call({ func: advances.get(id)!, ty: '' }); else { c.set(lo(id), c.get(hi(id))); c.set(hi(id), c.get(count(id))); } };
        run(first);
        advance();
        if (recursive) {
          const round = c.label('round', [], true), done = c.label('settled');
          c.goto(round);
          c.bind(round);
          c.branchOut(b['i32.eqz'](predicates.map(({ id }) => b['i32.sub'](c.get(hi(id)), c.get(lo(id)))).reduce((x, y) => b['i32.or'](x, y))), done);
          run('round');
          advance();
          c.goto(round);
          c.seal(round);
          c.bind(done);
        }
      }
      c.ret();
    });
    p.exportFunction(name, f);
  };
  if (seeds) passes('evaluate', 'seed');
  if (updates) {
    passes('update', 'insert');
    const begin = p.declare('begin', [], []);
    p.define(begin, b => {
      const c = new Emit(b);
      for (const { id } of bound.predicates) { if (link === 'advance') b.call({ func: advances.get(id)!, ty: '' }); else c.set(hi(id), c.get(count(id))); c.set(start(id), c.get(count(id))); }
      c.ret();
    });
    p.exportFunction('begin', begin);
  }
  for (const { id, name } of bound.predicates) {
    const f = p.declare('size of ' + name, [], ['i32']);
    p.define(f, b => { const c = new Emit(b); c.ret(c.get(count(id))); });
    p.exportFunction('size of ' + name, f);
  }
  const program: MidProgram = p.finish();
  program.ir.apply(tk.seq(tk.std.verifySSA, verifyMid));
  return {
    program, bytes: end, facts, number, tables, values,
    names: bound.predicates.map(p => p.name),
    room: Object.fromEntries(tables.map(t => [bound.predicates[t.id].name, t.room])) as Record<string, number>,
    resized: (rows: Room): Lowered => { const next = lower({ bound, plans } as Program, { ...options, rows }); values.forEach(next.number); return next; },
    /** the rows of a relation, read from the program's memory */
    rows(memory: DataView, name: string, size: number): Row[] {
      const t = tables[bound.predicates.find(q => q.name === name)!.id];
      return Array.from({ length: size }, (_, r) => Array.from({ length: t.arity }, (_, k) => values[memory.getInt32(t.rows + 4 * (r * t.arity + k), true)]));
    },
  };
}



/** Optimize, encode and instantiate. The times are for the measurements. */
export function start(lowered: Lowered, { engine = 'wasm', plan = mid.standard as MidPlan | undefined } = {}) {
  const t0 = performance.now(), program = { ...lowered.program, ir: lowered.program.ir.clone() };
  if (plan) plan.run(program.ir, {} as never);
  const t1 = performance.now();
  if (engine === 'mid') {
    const vm = instantiate(program);
    return { call: (name: string, ...xs: number[]) => vm.invoke(name, xs)[0] as number, memory: () => vm.mem0().dv, ms: { optimize: t1 - t0, encode: 0, instantiate: 0 }, code: 0 };
  }
  const bytes = wasmBinary(program), t2 = performance.now(), { exports } = instantiateWeb(bytes) as { exports: any };
  return { call: (name: string, ...xs: number[]) => exports[name](...xs) as number, memory: () => new DataView(exports.memory.buffer),
    ms: { optimize: t1 - t0, encode: t2 - t1, instantiate: performance.now() - t2 }, code: bytes.length };
}
