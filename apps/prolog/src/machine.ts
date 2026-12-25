// What every compiled program needs: the areas of linear memory, the machine's registers, and the few operations that
// are functions of their own. Everything the engine must find again after a call is in linear memory, because every
// call is a tail transfer: no activation of the host's stack waits for it.
import type { AnyBuilder, AnyValue as V } from '@go-go-golems/compiler-toolkit';
import { mid, MidControl } from '@go-go-golems/ctk-mid';
import type { Label, ProgramBuilder } from '@go-go-golems/ctk-mid';
import { BAR, CUT, INT } from './cells.ts';
import type { Clause } from './cells.ts';

const PAGE = 65536;
export interface Options {
  heapBytes?: number;
  envBytes?: number;
  choiceBytes?: number;
  /** what is outside of the heap while the program goes back */
  sideBytes?: number;
  /** room for the clauses that can change and for tables. Nothing if the program has no goal that changes or reads clauses, and no table */
  storeBytes?: number;
  /** when the heap is collected: when it needs room (the default), never, or at every call, with everything that is given up overwritten */
  collect?: boolean | 'stress';
  /** cells of new terms before the first collection */
  first?: number;
  /** for tests: call the import prolog.watch before, during and after each collection */
  watch?: boolean;
  /** where the top of the heap is between two functions */
  heapTop?: 'argument' | 'global';
  /** choose clauses by the first argument */
  index?: boolean;
  /** run the tests in front of a cut before a choice point is made */
  shallow?: boolean;
  /** room for the symbol table, if the program needs it: 16 bytes for each name with each number of arguments */
  symbolBytes?: number;
  /** room for the characters of the names, if the program compares names or takes them apart: 4 bytes for each character, and 12 for each name */
  textBytes?: number;
  /** predicates such as `p/2` that may have no clauses: a call to them fails */
  dynamic?: readonly string[];
  /** predicates such as `p/2` that keep their answers in tables: each different one is found once, and a call that asks what is asked already waits for it */
  tabled?: readonly string[];
  /** note this many calls, for `trace` */
  trace?: number;
  /** the clauses behind call/N, once/1, throw/1 and so on. Their names may begin with $. Default: library.ts */
  library?: readonly Clause[];
}

// Machine registers that stay in globals. `woken`: the entry on the trail of the first variable whose goals have to run now, or 0 (wait.ts).
export const G = { h: 0, hb: 1, tr: 2, e: 3, b: 4, cp: 5, goal: 6, max: 7, woken: 8 };
/** An environment: its Yi below, two words at E. */
export const ENV = { prev: 0, cp: 4, size: 8 };
/** A choice point: the arguments below, these words at B. */
export const CHOICE = { alt: 0, e: 4, cp: 8, tr: 12, h: 16, env: 20, size: 24 };

/**
 * Words of the first page: the term that is thrown, or 0; the end of the notes in the log; the end of the side area; the
 * bytes that the next collection has to make free; how many collections there were; the findall/3 that
 * runs and began last; the next free row of the symbol table and the next free text (names.ts); whether the texts are in their
 * buckets; and up to 255 arguments of a call.
 */
export const WORDS = { error: 16, noted: 20, side: 24, want: 28, collections: 32, findall: 36, nextRow: 40, nextText: 44, indexed: 48, args: 64, tables: 1088 };
/**
 * The words behind the arguments. For capture.ts: the bytes that a function has not found in the heap; the variable of reset/3 for
 * the rest, or whether a goal cannot wait; and the number of table slots. For tables.ts: the questions, by their hash; the first
 * table with goals that may be behind, 1 if there is none; the youngest open table; the leader of the youngest group; the innermost
 * evaluation; tables that are forgotten and may still be read; two results of `$table` and `$evaluation`; and four counters: goals
 * that began to wait, rows that have been handed to goals, goals that have been brought back, and goals that have been looked at for that.
 */
export const TABLES = { need: 0, rest: 4, slots: 8, goals: 12, agenda: 28, open: 32, leader: 36, running: 40, old: 44, table: 48, list: 52, waits: 56, handed: 60, brought: 64, steps: 68 };
/**
 * A findall/3 that runs, in the side area: the one around it; the end of its answers; where the end of their list has to be
 * written; and the list. The area begins with the first two words for the program itself.
 */
export const FINDALL = { around: 0, end: 4, last: 8, list: 12, size: 16 };
/** bytes of a note: the number of the function, E, CP, B, TR and H */
export const NOTE = 24;

/** what a program reads of its names: nothing, the rows of the symbol table, or the characters, too */
export type Needs = 'rows' | 'texts' | undefined;
/** `changes`: does the program change or read clauses while it runs, or has it tables? */
export function areas(o: Options, needs: Needs, changes: boolean) {
  const round = (n: number) => Math.ceil(n / PAGE) * PAGE, heapBytes = round(o.heapBytes ?? 64 << 20);
  const symbols = PAGE, texts = symbols + (needs ? round(o.symbolBytes ?? 1 << 20) : 0), textBytes = needs === 'texts' ? round(o.textBytes ?? 4 << 20) : 0, heap = texts + textBytes;
  if (texts - symbols > 16 << 20) throw Error('symbolBytes can be 16 MB at most: a cell has 20 bits for the number of a row');
  /** The buckets of the texts are as many as the greatest power of 2 that takes no more than a 64th of the area. */
  const records = texts + (textBytes && 4 << 29 - Math.clz32(textBytes >>> 6)), env = heap + heapBytes, choice = env + round(o.envBytes ?? 16 << 20);
  const log = choice + round(o.choiceBytes ?? 16 << 20);
  // For store.ts: 16 bytes for each row of the symbol table; the clauses; and the calls that read, each of which has a choice point that is larger than its entry.
  const procs = log + round(NOTE * (o.trace ?? 0)), store = procs + (changes ? texts - symbols : 0), readers = store + (changes ? round(o.storeBytes ?? 64 << 20) : 0), sides = readers + (changes ? log - choice + PAGE : 0);
  // For the collector: a bit for each word of the heap and of the environments, and for each 32 of the heap the number of marked ones in front.
  const bits = sides + round(o.sideBytes ?? 16 << 20), counts = bits + (choice - heap >>> 5) + 4, trail = round(counts + (heapBytes >>> 5) + 4);
  // Each entry of the trail is another cell of the heap. The marking stack stands above it (collect.ts).
  const end = trail + round(heapBytes + heapBytes / 3 + 64);
  if (end > 2 ** 30) throw Error('the areas are larger than 1 GB together');        // see `boxed`
  return { ...WORDS, symbols, texts, records, heap, env, choice, log, procs, store, readers, sides, bits, counts, trail, info: end, end };
}
/** the most bytes that one clause may write */
export const CLAUSE = 60 << 10;
/** What may be written between two tests of the heap: two clauses, one that is called and the rest of one, and what the machine's own functions add. */
export const MARGIN = 128 << 10;

export class Emit extends MidControl {
  readonly rt: Runtime;
  /** how often code was emitted that can give a value to a variable */
  binds = 0;
  constructor(b: AnyBuilder, rt: Runtime) { super(b); this.rt = rt; }
  i(n: number): V { return this.b['i32.const'](n | 0); }
  get(g: number): V { return this.b['global.get']({ global: g, ty: 'i32' }); }
  set(g: number, v: V) { this.b['global.set'](v, { global: g }); }
  /** a word of the first page */
  word(a: number): V { return this.load(this.i(a)); }
  setWord(a: number, v: V) { this.store(this.i(a), v); }
  load(p: V, offset = 0): V {
    return offset < 0 ? this.b['i32.load'](this.add(p, offset), { offset: 0, align: 2 }) : this.b['i32.load'](p, { offset, align: 2 });
  }
  store(p: V, v: V, offset = 0) {
    if (offset < 0) this.b['i32.store'](this.add(p, offset), v, { offset: 0, align: 2 });
    else this.b['i32.store'](p, v, { offset, align: 2 });
  }
  add(x: V, n: number | V): V { return typeof n === 'number' ? (n === 0 ? x : this.b['i32.add'](x, this.i(n))) : this.b['i32.add'](x, n); }
  tag(x: V): V { return this.b['i32.and'](x, this.i(3)); }
  eq(x: V, y: V | number): V { return this.b['i32.eq'](x, typeof y === 'number' ? this.i(y) : y); }
  call(f: number, ...args: V[]): V { if (f === this.rt.unify) this.binds++; return this.b.call(...args, { func: f, ty: 'i32' }); }
  /** Continue only if c is not zero. */
  need(c: V, otherwise: Label) { this.branchOut(this.b['i32.eqz'](c), otherwise); }
  /** Go on while `body` gives new values. It leaves through `out`, and the result is what the values were then. */
  loop(name: string, first: V[], body: (values: readonly V[], out: Label) => V[]): readonly V[] {
    const head = this.label(name, first.map(() => 'i32'), true), out = this.label(name + '_end');
    this.goto(head, ...first);
    const values = this.bind(head);
    this.goto(head, ...body(values, out));
    this.seal(head);
    this.bind(out);
    return values;
  }

  deref(x: V): V {
    const done = this.label('value', ['i32']), follow = this.label('follow');
    this.b.br(this.tag(x), done.block.to(x), follow.block.to());
    this.bind(follow);
    this.goto(done, this.call(this.rt.deref, x));
    return this.bind(done)[0];
  }
  /**
   * r is the address of a variable without a value. If it is older than the newest choice point, the trail notes it. A variable
   * with goals is noted always, because the entries say whose goals have to run.
   */
  assign(r: V, x: V) {
    this.binds++;
    const old = this.label('old'), done = this.label('bound');
    if (this.rt.waits) {
      const goals = this.cold(() => this.label('goals')), plain = this.label('plain'), was = this.load(r);
      this.store(r, x);
      this.branch(this.eq(was, r), plain, goals);
      this.bind(goals);
      const tr = this.get(G.tr), first = this.get(G.woken);
      this.store(tr, this.add(r, GOT));
      this.set(G.tr, this.add(tr, 4));
      this.set(G.woken, this.b.select(first, tr, first));
      this.goto(done);
      this.bind(plain);
    } else this.store(r, x);
    this.branch(this.b['i32.lt_u'](r, this.get(G.hb)), old, done);
    this.bind(old);
    const tr = this.get(G.tr);
    this.store(tr, r);
    this.set(G.tr, this.add(tr, 4));
    this.goto(done);
    this.bind(done);
  }
}

/** An address as an integer of the program, and back. It is a multiple of 4 below 2 ** 30, so nothing is lost. */
export const boxed = (c: Emit, a: V, kind = INT): V => c.b['i32.or'](c.b['i32.shl'](a, c.i(2)), c.i(kind));
export const unboxed = (c: Emit, x: V): V => c.b['i32.and'](c.b['i32.shr_u'](x, c.i(2)), c.i(-4));
/** What the cell at p contains if it is a variable without a value that has goals. This word stands nowhere else (wait.ts). */
export const own = (c: Emit, p: V): V => boxed(c, p, BAR);
/** the marks of the entries on the trail that are no plain variables: one with goals got a value, or the cell for its goals got one more */
export const GOT = 1, ADDED = 2;

/**
 * A word of the kind BAR is an address like those of `boxed`, and the area of the address says what it is. 0 is CUT. Below the heap
 * it is the number of a variable (tables.ts). In the heap, and in a copy that stands in the store, it is `own` of a variable with
 * goals. In the choice area it is a barrier, if the program can take goals out of the stacks; the barriers of other programs are
 * integers. A copy has no barriers.
 */
export const isBarrier = (c: Emit, x: V, at: { readonly choice: number }): V => c.b['i32.and'](c.eq(c.b['i32.and'](x, c.i(15)), BAR), c.b['i32.ge_u'](x, c.i(at.choice << 2)));
export const isNumbered = (c: Emit, x: V, at: { readonly heap: number }): V => c.b['i32.and'](c.eq(c.b['i32.and'](x, c.i(15)), BAR), c.b['i32.lt_u'](c.add(x, -CUT - 1), c.i((at.heap << 2) - CUT - 1)));
/** `own`, for a word of a copy */
export const isRecord = (c: Emit, x: V, at: { readonly heap: number }): V => c.b['i32.and'](c.eq(c.b['i32.and'](x, c.i(15)), BAR), c.b['i32.ge_u'](x, c.i(at.heap << 2)));
/** a constant that is no name: a number, or a word of the kind BAR, which a program finds if it takes the rest of a goal apart */
export const isNoName = (c: Emit, x: V): V => c.eq(c.b['i32.and'](x, c.i(7)), INT);

/** the first word behind the newest environment and everything that the newest choice point protects */
export function room(c: Emit): V {
  const e = c.add(c.get(G.e), ENV.size), b = c.load(c.get(G.b), CHOICE.env);
  return c.b.select(e, b, c.b['i32.gt_u'](e, b));
}

/** `unify` is defined in walk.ts. `waits`: can a goal wait for the value of a variable? Then wait.ts defines the other two */
export interface Runtime { deref: number; unify: number; undo: number; readonly waits: boolean }

export function program(o: Options, needs: Needs, changes: boolean, waits: boolean) {
  const at = areas(o, needs, changes), mems = [{ limits: { min: 0, max: 0 } }];
  const zero = { type: { type: 'i32' as const, mutable: true }, init: [{ op: 'i32.const', value: 0 }] };
  const p = mid.program({
    mems,
    exports: [{ name: 'memory', kind: 'memory', index: 0 }],
    globals: Object.keys(G).map(() => zero) as any,
  });
  const watch = o.watch ? p.importFunction('prolog', 'watch', Array(7).fill('i32'), ['i32']) : undefined;
  /** The table of live words (collect.ts) stands behind the areas, and its size is known when all code is made. Behind it are copies of other areas. */
  const close = (info: Uint8Array, ...more: Uint8Array[]): number[] => {
    let end = at.info;
    const places = [info, ...more].map(bytes => { const place = end; p.datas.push({ at: place, bytes }); end += bytes.length + 3 & -4; return place; });
    at.end = Math.ceil(end / PAGE) * PAGE;
    mems[0].limits = { min: at.end / PAGE, max: at.end / PAGE };
    return places;
  };
  return { p, at, rt: runtime(p, waits), watch, close };
}

function runtime(p: ProgramBuilder, waits: boolean): Runtime {
  const rt = { deref: p.declare('$deref', ['i32'], ['i32']), unify: p.declare('$unify', ['i32', 'i32'], ['i32']), undo: p.declare('$undo', ['i32'], ['i32']), waits };
  if (waits) return rt;

  p.define(rt.deref, (b, first) => {                      // first is a reference
    const c = new Emit(b, rt), loop = c.label('loop', ['i32'], true), more = c.label('more'), out = c.label('out', ['i32']);
    c.goto(loop, first);
    const [x] = c.bind(loop), y = c.load(x);
    c.branchOut(c.eq(x, y), out, y);
    b.br(c.tag(y), out.block.to(y), more.block.to());
    c.bind(more);
    c.goto(loop, y);
    c.seal(loop);
    c.ret(c.bind(out)[0]);
  });

  // Reset the variables noted since the trail had this length.
  p.define(rt.undo, (b, mark) => {
    const c = new Emit(b, rt), loop = c.label('entry', ['i32'], true), out = c.label('done');
    c.goto(loop, c.get(G.tr));
    const [t] = c.bind(loop);
    c.branchOut(b['i32.le_u'](t, mark), out);
    const r = c.load(t, -4);
    c.store(r, r);
    c.goto(loop, c.add(t, -4));
    c.seal(loop);
    c.bind(out);
    c.set(G.tr, mark);
    c.ret(c.i(0));
  });
  return rt;
}

/** A label without parameters that goes on to one with parameters: `branch` takes only the former. */
export function hop(c: MidControl, to: Label, ...args: V[]): Label {
  const from = (c.b as any).current, l = c.label('hop');
  c.bind(l);
  c.goto(to, ...args);
  c.b.at(from);
  return l;
}

export const arityOf = (c: Emit, functor: V): V => c.b['i32.and'](c.b['i32.shr_u'](functor, c.i(4)), c.i(255));
/** Continue with the untagged value of an integer. */
export function integer(c: Emit, x: V, otherwise: Label): V {
  const y = c.deref(x);
  c.need(c.eq(c.b['i32.and'](y, c.i(15)), INT), otherwise);
  return c.b['i32.shr_s'](y, c.i(4));
}
/** Functions of the machine that a program contains only if something calls them: the first use of a number builds the function. */
export function library<T extends object>(p: ProgramBuilder, rt: Runtime, functions: { [K in keyof T]: [name: string, params: number] }) {
  const f = {} as { readonly [K in keyof T]: number }, bodies = new Map<keyof T, (c: Emit, ...xs: V[]) => void>(), made = new Map<keyof T, number>();
  for (const key of Object.keys(functions) as (keyof T)[]) Object.defineProperty(f, key, { get() {
    const [name, params] = functions[key], known = made.get(key);
    if (known !== undefined) return known;
    if (p.has(name)) throw Error(`two functions with the name ${name}`);          // `declare` would give the other one
    const func = p.declare(name, Array(params).fill('i32'), ['i32']);
    made.set(key, func);
    p.define(func, (b, ...xs) => bodies.get(key)!(new Emit(b, rt), ...xs));
    return func;
  } });
  return { f, define: (key: keyof T, body: (c: Emit, ...xs: V[]) => void) => { bodies.set(key, body); } };
}
