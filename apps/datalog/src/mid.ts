// An experiment: the joins of a compiled program as Mid functions over relations in linear memory. The plans are the
// ones that execute.ts runs. A constant is a number that the host has given out. A relation is an array of rows that
// only grows, so the three views of semi-naive evaluation are ranges of row numbers:
//
//   0 …………… lo …………… hi ……………… n
//   |  old   |  delta  |  found in this round
//   |     current      |
import type { AnyBuilder, AnyValue as V } from '@go-go-golems/compiler-toolkit';
import { tk } from '@go-go-golems/compiler-toolkit';
import { mid, MidControl, verifyMid } from '@go-go-golems/ctk-mid';
import type { MidPlan, MidProgram } from '@go-go-golems/ctk-mid';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { instantiate } from '@go-go-golems/ctk-run';
import { instantiateWeb } from '@go-go-golems/ctk-run/web';
import type { datalog } from './index.ts';
import type { JoinStep, Plan, Program } from './plan.ts';
import type { Operand } from './resolve.ts';
import type { Row, Value } from './parser.ts';
import { tupleKey } from './relation.ts';

interface Index { columns: readonly number[]; heads: number; next: number }
interface Table { id: number; arity: number; rows: number; slots: number; indexes: Map<string, Index>; insert: number }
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

export interface LowerOptions { /** the most rows of one relation, a power of two */ rows?: number }

export function lower({ bound, plans }: Program, { rows: capacity = 1 << 20 }: LowerOptions = {}) {
  if (capacity < 1 || !Number.isInteger(Math.log2(capacity))) throw Error(`rows: ${capacity} is not a power of two`);
  const mask = 2 * capacity - 1;
  let end = 65536;
  const take = (words: number) => { const at = end; end += 4 * words; return at; };
  // three counters for each relation: lo, hi, n
  const lo = (id: number) => 3 * id, hi = (id: number) => 3 * id + 1, count = (id: number) => 3 * id + 2;
  const tables: Table[] = bound.predicates.map(({ id, arity }) => ({ id, arity, rows: take(capacity * arity), slots: take(2 * capacity), indexes: new Map(), insert: 0 }));
  const used = plans.flatMap(s => s.variants.filter(v => v.phase !== 'insert'));
  for (const { steps } of used) for (const { atom, key } of steps) {
    const t = tables[atom.predicate.id];
    if (key.length && !t.indexes.has(key.join())) t.indexes.set(key.join(), { columns: key, heads: take(capacity), next: take(capacity) });
  }
  const pages = Math.ceil(end / 65536);
  if (pages > 65536) throw Error(`${tables.length} relations with ${capacity} rows each need more than 4 GB: ask for fewer rows`);
  const p = mid.program({
    mems: [{ limits: { min: pages, max: pages } }], exports: [{ name: 'memory', kind: 'memory', index: 0 }],
    globals: Array.from({ length: 3 * tables.length }, () => ({ type: { type: 'i32', mutable: true }, init: [{ op: 'i32.const', value: 0 }] })) as any,
  });
  const numbers = new Map<string, number>(), values: Value[] = [];
  const number = (v: Value) => { const k = tupleKey([v]); let n = numbers.get(k); if (n === undefined) { numbers.set(k, n = values.length); values.push(v); } return n; };

  // insert(row) -> 1 if it is new. Slots hold row numbers from 1, so that empty memory is an empty table.
  // The names of functions that belong to a relation contain a space. So none is `memory` or `evaluate`, which a relation may be called.
  for (const t of tables) {
    const name = 'insert ' + bound.predicates[t.id].name;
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
      c.branchOut(b['i32.ge_u'](n, c.i(capacity)), full);
      const place = c.add(b['i32.mul'](n, c.i(4 * t.arity)), t.rows);
      xs.forEach((x, k) => c.store(c.add(place, 4 * k), x));
      c.store(slot, c.add(n, 1));
      for (const { columns, heads, next } of t.indexes.values()) {         // the newest row of a key comes first
        const head = c.word(heads, c.hash(columns.map(k => xs[k]), capacity - 1));
        c.store(c.word(next, n), c.load(head));
        c.store(head, c.add(n, 1));
      }
      c.set(count(t.id), c.add(n, 1));
      c.ret(c.i(1));
      c.bind(full);
      b.unreachable();
    });
    p.exportFunction(name, t.insert);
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
        const from = view === 'delta' ? c.get(lo(t.id)) : c.i(0), to = c.get(view === 'old' ? lo(t.id) : hi(t.id));
        // Rows are read from the newest to the oldest, on a chain or in the array; `at` is a row number from 1.
        const index = key.length ? t.indexes.get(key.join())! : undefined, keys = key.map(i => read(atom.args[i]));
        const loop = c.label('row', ['i32'], true), out = c.label('done'), skip = c.label('next');
        c.goto(loop, index ? c.load(c.word(index.heads, c.hash(keys, capacity - 1))) : to);
        const [at] = c.bind(loop), r = c.add(at, -1);
        c.branchOut(b['i32.le_u'](at, from), out);
        if (index) c.branchOut(b['i32.ge_u'](r, to), skip);              // found in this round: not part of the view yet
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

  const evaluate = p.declare('evaluate', [], []);
  p.define(evaluate, b => {
    const c = new Emit(b), derived = new Set(plans.flatMap(s => s.component.predicates));
    for (const q of bound.predicates) if (!derived.has(q)) c.set(hi(q.id), c.get(count(q.id)));
    for (const { component: { predicates, recursive }, variants } of plans) {
      const run = (phase: string) => { for (const v of variants) if (v.phase === phase) b.call({ func: rules.get(v)!, ty: '' }); };
      const advance = () => { for (const { id } of predicates) { c.set(lo(id), c.get(hi(id))); c.set(hi(id), c.get(count(id))); } };
      run('seed');
      advance();
      if (!recursive) continue;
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
    c.ret();
  });
  p.exportFunction('evaluate', evaluate);
  for (const { id, name } of bound.predicates) {
    const f = p.declare('size of ' + name, [], ['i32']);
    p.define(f, b => { const c = new Emit(b); c.ret(c.get(count(id))); });
    p.exportFunction('size of ' + name, f);
  }
  const program: MidProgram = p.finish();
  program.ir.apply(tk.seq(tk.std.verifySSA, verifyMid));
  return {
    program, bytes: end,
    facts: bound.facts.map(f => ({ name: f.predicate.name, row: f.row.map(number) })),
    /** the rows of a relation, read from the program's memory */
    rows(memory: DataView, name: string, size: number): Row[] {
      const t = tables[bound.predicates.find(q => q.name === name)!.id];
      return Array.from({ length: size }, (_, r) => Array.from({ length: t.arity }, (_, k) => values[memory.getInt32(t.rows + 4 * (r * t.arity + k), true)]));
    },
  };
}

/** Extend a compiler's graph with its program in Mid. */
export function withMid(graph: ReturnType<typeof datalog.compiler>, options?: LowerOptions) {
  const extended = graph.node('mid', ['program'], program => lower(program, options));
  extended.stages().get('mid').output('Mid').doc({ summary: 'One function for each version of a rule, over relations in linear memory.' });
  return extended;
}

/** Load the program's facts and evaluate once. */
export function evaluate(lowered: ReturnType<typeof lower>, { engine = 'wasm', plan }: { engine?: 'mid' | 'wasm'; plan?: MidPlan } = {}) {
  const program = { ...lowered.program, ir: lowered.program.ir.clone() };
  if (plan) plan.run(program.ir, {} as never);
  let call: (name: string, ...xs: number[]) => number, memory: () => DataView;
  if (engine === 'mid') {
    const vm = instantiate(program);
    call = (name, ...xs) => vm.invoke(name, xs)[0] as number;
    memory = () => vm.mem0().dv;
  } else {
    const { exports } = instantiateWeb(wasmBinary(program)) as { exports: any };
    call = (name, ...xs) => exports[name](...xs);
    memory = () => new DataView(exports.memory.buffer);
  }
  for (const { name, row } of lowered.facts) call('insert ' + name, ...row);
  const start = performance.now();
  call('evaluate');
  return { ms: performance.now() - start, rows: (name: string) => lowered.rows(memory(), name, call('size of ' + name)) };
}
