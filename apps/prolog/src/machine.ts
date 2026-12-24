// What every compiled program needs: the areas of linear memory, the machine's registers, and the few operations that
// are functions of their own. Everything the engine must find again after a call is in linear memory, because every
// call is a tail transfer: no activation of the host's stack waits for it.
import type { AnyBuilder, AnyValue as V } from '@go-go-golems/compiler-toolkit';
import { mid, MidControl } from '@go-go-golems/ctk-mid';
import type { Label, ProgramBuilder } from '@go-go-golems/ctk-mid';
import { IMM, INT, LIS, REF, STR } from './cells.ts';
import type { Clause } from './cells.ts';

const PAGE = 65536;
export interface Options {
  heapBytes?: number;
  envBytes?: number;
  choiceBytes?: number;
  /** what is outside of the heap while the program goes back */
  sideBytes?: number;
  /** room for the clauses that can change. Nothing if the program has no goal that changes or reads them */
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
  /** room for the symbol table, if a goal can be a term: 16 bytes for each name with each number of arguments */
  symbolBytes?: number;
  /** predicates such as `p/2` that may have no clauses: a call to them fails */
  dynamic?: readonly string[];
  /** note this many calls, for `trace` */
  trace?: number;
  /** the clauses behind call/N, once/1, throw/1 and so on. Their names may begin with $. Default: library.ts */
  library?: readonly Clause[];
}

// Machine registers that stay in globals.
export const G = { h: 0, hb: 1, tr: 2, e: 3, b: 4, cp: 5, goal: 6, max: 7 };
/** An environment: its Yi below, two words at E. */
export const ENV = { prev: 0, cp: 4, size: 8 };
/** A choice point: the arguments below, these words at B. */
export const CHOICE = { alt: 0, e: 4, cp: 8, tr: 12, h: 16, env: 20, size: 24 };

/**
 * Words of the first page: the term that is thrown, or 0; the end of the notes in the log; the end of the side area; the
 * bytes that the next collection has to make free; how many collections there were; the findall/3 that runs and began last;
 * and up to 255 arguments of a call.
 */
export const WORDS = { error: 16, noted: 20, side: 24, want: 28, collections: 32, findall: 36, args: 64 };
/**
 * A findall/3 that runs, in the side area: the one around it; the end of its answers; where the end of their list has to be
 * written; and the list. The area begins with the first two words for the program itself.
 */
export const FINDALL = { around: 0, end: 4, last: 8, list: 12, size: 16 };
/** bytes of a note: the number of the function, E, CP, B, TR and H */
export const NOTE = 24;

/** `terms`: can a goal be a term? `changes`: does the program change or read clauses while it runs? */
export function areas(o: Options, terms: boolean, changes: boolean) {
  const round = (n: number) => Math.ceil(n / PAGE) * PAGE, heapBytes = round(o.heapBytes ?? 64 << 20);
  const symbols = PAGE, heap = symbols + (terms ? round(o.symbolBytes ?? 1 << 20) : 0), env = heap + heapBytes, choice = env + round(o.envBytes ?? 16 << 20);
  const log = choice + round(o.choiceBytes ?? 16 << 20);
  // For store.ts: 16 bytes for each row of the symbol table; the clauses; and the calls that read, each of which has a choice point that is larger than its entry.
  const procs = log + round(NOTE * (o.trace ?? 0)), store = procs + (changes ? heap - symbols : 0), readers = store + (changes ? round(o.storeBytes ?? 64 << 20) : 0), sides = readers + (changes ? log - choice + PAGE : 0);
  // For the collector: a bit for each word of the heap and of the environments, and for each 32 of the heap the number of marked ones in front.
  const bits = sides + round(o.sideBytes ?? 16 << 20), counts = bits + (choice - heap >>> 5) + 4, trail = round(counts + (heapBytes >>> 5) + 4);
  // Each entry of the trail is another cell of the heap. The marking stack stands above it (collect.ts).
  const end = trail + round(heapBytes + heapBytes / 3 + 64);
  if (end > 2 ** 30) throw Error('the areas are larger than 1 GB together');        // see `boxed`
  return { ...WORDS, symbols, heap, env, choice, log, procs, store, readers, sides, bits, counts, trail, info: end, end };
}
/** the most bytes that one clause may write */
export const CLAUSE = 60 << 10;
/** What may be written between two tests of the heap: two clauses, one that is called and the rest of one, and what the machine's own functions add. */
export const MARGIN = 128 << 10;

export class Emit extends MidControl {
  readonly rt: Runtime;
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
  call(f: number, ...args: V[]): V { return this.b.call(...args, { func: f, ty: 'i32' }); }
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
  /** r is the address of a variable without a value. Older than the newest choice point: note it. */
  assign(r: V, x: V) {
    this.store(r, x);
    const old = this.label('old'), done = this.label('bound');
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
export const boxed = (c: Emit, a: V): V => c.b['i32.or'](c.b['i32.shl'](a, c.i(2)), c.i(INT));
export const unboxed = (c: Emit, x: V): V => c.b['i32.and'](c.b['i32.shr_u'](x, c.i(2)), c.i(-4));

export interface Runtime { deref: number; unify: number; undo: number }

export function program(o: Options, terms: boolean, changes: boolean) {
  const at = areas(o, terms, changes), mems = [{ limits: { min: 0, max: 0 } }];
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
  return { p, at, rt: runtime(p), watch, close };
}

function runtime(p: ProgramBuilder): Runtime {
  const rt = { deref: p.declare('$deref', ['i32'], ['i32']), unify: p.declare('$unify', ['i32', 'i32'], ['i32']), undo: p.declare('$undo', ['i32'], ['i32']) };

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

  p.define(rt.unify, (b, a0, b0) => {
    const c = new Emit(b, rt), i = (n: number) => c.i(n);
    const loop = c.label('pair', ['i32', 'i32'], true), yes = c.label('yes'), no = c.label('no');
    c.goto(loop, a0, b0);
    const [l, r] = c.bind(loop), x = c.deref(l), y = c.deref(r);
    c.branchOut(c.eq(x, y), yes);
    const xv = c.label('left_var'), yv = c.label('right_var'), both = c.label('both'), xOnly = c.label('bind_left', ['i32', 'i32']);
    c.branchOut(c.eq(c.tag(x), REF), xv);
    c.branchOut(c.eq(c.tag(y), REF), yv);
    c.need(c.eq(c.tag(x), c.tag(y)), no);
    c.branchOut(c.eq(c.tag(x), IMM), no);
    const list = c.label('list'), str = c.label('structure');
    c.branch(c.eq(c.tag(x), LIS), list, str);
    c.bind(list);
    c.need(c.call(rt.unify, c.load(x, -LIS), c.load(y, -LIS)), no);
    c.goto(loop, c.load(x, 4 - LIS), c.load(y, 4 - LIS));
    c.bind(str);
    const f = c.load(x, -STR);
    c.need(c.eq(f, c.load(y, -STR)), no);
    const last = b['i32.shl'](b['i32.and'](b['i32.shr_u'](f, i(4)), i(255)), i(2));
    const args = c.label('args', ['i32'], true), rest = c.label('last'), arg = c.label('arg');
    c.goto(args, i(4));
    const [k] = c.bind(args);
    c.branch(b['i32.ge_u'](k, last), rest, arg);
    c.bind(arg);
    c.need(c.call(rt.unify, c.load(c.add(x, k), -STR), c.load(c.add(y, k), -STR)), no);
    c.goto(args, c.add(k, 4));
    c.seal(args);
    c.bind(rest);
    c.goto(loop, c.load(c.add(x, last), -STR), c.load(c.add(y, last), -STR));
    c.seal(loop);
    c.bind(xv);
    c.branch(c.eq(c.tag(y), REF), both, xOnly.types.length ? hop(c, xOnly, x, y) : xOnly);
    c.bind(both);                                         // the younger variable refers to the older one
    const [p1, q1] = [b.select(x, y, b['i32.gt_u'](x, y)), b.select(y, x, b['i32.gt_u'](x, y))];
    c.goto(xOnly, p1, q1);
    c.bind(yv);
    c.goto(xOnly, y, x);
    const [v, t] = c.bind(xOnly);
    c.assign(v, t);
    c.goto(yes);
    c.bind(yes); c.ret(i(1));
    c.bind(no); c.ret(i(0));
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

/** Continue with the untagged value of an integer. */
export function integer(c: Emit, x: V, otherwise: Label): V {
  const y = c.deref(x);
  c.need(c.eq(c.b['i32.and'](y, c.i(15)), INT), otherwise);
  return c.b['i32.shr_s'](y, c.i(4));
}
/** The remainder with the sign of the divisor, which is not 0. */
export function modulo(c: Emit, x: V, y: V): V {
  const { b } = c, m = b['i32.rem_s'](x, y), other = b['i32.lt_s'](b['i32.xor'](m, y), c.i(0));
  return b.select(b['i32.add'](m, y), m, b['i32.and'](b['i32.ne'](m, c.i(0)), other));
}

/** Functions of the machine that a program contains only if something calls them: the first use of a number builds the function. */
export function library<T extends object>(p: ProgramBuilder, rt: Runtime, functions: { [K in keyof T]: [name: string, params: number] }) {
  const f = {} as { readonly [K in keyof T]: number }, bodies = new Map<keyof T, (c: Emit, ...xs: V[]) => void>();
  for (const key of Object.keys(functions) as (keyof T)[]) Object.defineProperty(f, key, { get() {
    const [name, params] = functions[key];
    if (p.has(name)) return p.index(name);
    const func = p.declare(name, Array(params).fill('i32'), ['i32']);
    p.define(func, (b, ...xs) => bodies.get(key)!(new Emit(b, rt), ...xs));
    return func;
  } });
  return { f, define: (key: keyof T, body: (c: Emit, ...xs: V[]) => void) => { bodies.set(key, body); } };
}
