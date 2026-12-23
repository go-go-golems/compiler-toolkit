// From the vdbe IR to WebAssembly, by way of Mid. The program keeps its blocks and loops. Each question it asks a
// cursor becomes a few instructions on the storage that storage.ts chose for that cursor.
//
// The result is one function, `run(vdbe, pc)`, for a Native operation (c/ctk-sqlite.c). It works on relations of
// small numbers in SQLite's own memory: each different value of the tables and constants has a number, and equal
// numbers mean equal values. Counters are kept as they are.
import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue, Edge, Fn } from '@go-go-golems/compiler-toolkit';
import { mid, MidControl, SsaBuilder, verifyMid } from '@go-go-golems/ctk-mid';
import type { Label, MidProgram } from '@go-go-golems/ctk-mid';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { allCursors, NOTHING, owner } from './vdbe.ts';
import type { Cursor, Scalar } from './vdbe.ts';
import { choose, counters, lookedFirst, needs } from './storage.ts';
import type { Choice, ListStorage, Members, SetStorage, TableStorage } from './storage.ts';

export interface CompileOptions {
  /** How many different values the tables and the constants have. */
  readonly distinct: number;
  /** The place in the function table of what to put back if a later run has more of them than the code is made for. */
  readonly again?: number;
  /** A set of up to this many possible rows is kept as one bit per row. */
  readonly bits?: number;
  /** Mid's passes. Null leaves the code as it is written here. */
  readonly passes?: typeof mid.standard | null;
}
export interface Compiled {
  readonly program: MidProgram;
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly choice: Choice;
}
export const BITS = 2 ** 28;

/** What the module imports from SQLite's: names, parameters and results, all 32-bit numbers. */
const IMPORTS = {
  ctk_frame: [2, 1],
  ctk_patch: [3, 0],
  ctk_more: [1, 0],
  ctk_zero: [2, 1],
  ctk_index: [4, 1],
  ctk_set: [2, 1],
  ctk_set_add: [3, 1],
  ctk_number: [2, 1],
} as const;
type Import = keyof typeof IMPORTS;
type V = AnyValue;

export function compile(f: Fn<any>, { distinct, again, bits = BITS, passes = mid.standard }: CompileOptions): Compiled {
  const choice = choose(f, { distinct, bits });
  const m = mid.program();
  const i32s = (n: number) => Array<'i32'>(n).fill('i32');
  const functions = Object.fromEntries(
    Object.entries(IMPORTS).map(([name, [args, results]]) => [
      name,
      m.importFunction('sqlite', name, i32s(args), i32s(results)),
    ]),
  ) as Record<Import, number>;
  const run = m.declare('run', i32s(2), i32s(1));
  m.define(run, (b: AnyBuilder, vdbe: V, pc: V) =>
    new Translation(f, choice, new Code(b, functions), vdbe, pc, again).write(),
  );
  m.exportFunction('run', run);
  const program = m.finish();
  program.module.imports.push({
    module: 'sqlite',
    name: 'memory',
    desc: { kind: 'memory', mem: { limits: { min: 1 } } },
  });
  program.ir.apply(verifyMid);
  if (passes) passes.run(program.ir);
  return { program, bytes: wasmBinary(program) as Uint8Array<ArrayBuffer>, choice };
}

/** Mid's builder with names for what is needed here: 32-bit numbers, memory, calls, variables and loops. */
class Code {
  readonly b: AnyBuilder;
  readonly control: MidControl;
  readonly ssa: SsaBuilder;
  readonly #functions: Record<Import, number>;
  constructor(b: AnyBuilder, functions: Record<Import, number>) {
    this.b = b;
    this.#functions = functions;
    this.control = new MidControl(b);
    this.control.ssa = this.ssa = new SsaBuilder(b, []);
  }
  n(x: number): V {
    return this.b['i32.const'](x);
  }
  add(x: V, y: V | number): V {
    return this.b['i32.add'](x, typeof y === 'number' ? this.n(y) : y);
  }
  sub(x: V, y: number): V {
    return this.b['i32.sub'](x, this.n(y));
  }
  times(x: V, y: V | number): V {
    return this.b['i32.mul'](x, typeof y === 'number' ? this.n(y) : y);
  }
  equal(x: V, y: V): V {
    return this.b['i32.eq'](x, y);
  }
  differ(x: V, y: V): V {
    return this.b['i32.ne'](x, y);
  }
  /** x < y, both without a sign. */
  below(x: V, y: V): V {
    return this.b['i32.lt_u'](x, y);
  }
  and(x: V, y: V): V {
    return this.b['i32.and'](x, y);
  }
  load(p: V, offset = 0): V {
    return this.b['i32.load'](p, { offset, align: 2 });
  }
  store(p: V, x: V, offset = 0): void {
    this.b['i32.store'](p, x, { offset, align: 2 });
  }
  call(name: Import, ...args: V[]): V {
    return this.b.call(...args, { func: this.#functions[name], ty: IMPORTS[name][1] ? 'i32' : '' });
  }
  variable(): { get(): V; set(x: V): void } {
    const x = this.ssa.addVar('i32');
    return {
      get: () => this.ssa.readVar(x, this.b.current as never),
      set: v => this.ssa.writeVar(x, this.b.current as never, v),
    };
  }
  /** If the condition is not zero, `leave` ends the function. */
  unless(condition: V, leave: () => void): void {
    const { control } = this;
    const out = control.cold(() => control.label('leave'));
    const on = control.label('on');
    control.branch(condition, out, on);
    control.bind(out);
    leave();
    control.bind(on);
  }
  /** Run `body` only if the condition is not zero. */
  when(condition: V, body: () => void, cold = false): void {
    const { control } = this;
    const make = () => control.label('then');
    const inside = cold ? control.cold(make) : make();
    const after = control.label('after');
    control.branch(condition, inside, after);
    control.bind(inside);
    body();
    control.goto(after);
    control.bind(after);
  }
  /** for (p = from; p !== to; p += step) */
  each(from: V, to: V, step: number, body: (p: V) => void): void {
    const { control } = this;
    const head = control.label('each', ['i32'], true);
    const inside = control.label('row');
    const after = control.label('done');
    control.goto(head, from);
    const [p] = control.bind(head);
    control.branch(this.equal(p, to), after, inside);
    control.bind(inside);
    body(p);
    control.goto(head, this.add(p, step));
    control.seal(head);
    control.bind(after);
  }
}

/** Where a cursor is. Each question returns a condition: zero for no. */
interface Reader {
  /** Go to the first row. */
  rewind(): V;
  next(): V;
  /** Go to the first row whose first key column has this value. The rest of the key is `match`'s. */
  seek(key: V): V;
  take(): V;
  drop(): void;
  /** Read from the row it is on: a table's column by its number there, anything else by its position in the row. */
  column(x: number): V;
}
/** What each storage has in common: it is never asked what storage.ts did not choose it for. */
abstract class BaseReader implements Reader {
  rewind(): V {
    throw Error('no rewind here');
  }
  seek(_: V): V {
    throw Error('no seek here');
  }
  take(): V {
    throw Error('no take here');
  }
  drop(): void {
    throw Error('no drop here');
  }
  abstract next(): V;
  abstract column(x: number): V;
}

/** A table's rows from first to last, or grouped by a value: group i begins at row `starts[i]`, counted from first. */
type TableRows = { readonly first: V; readonly last: V } | { readonly first: V; readonly starts: V };
/** Rows that stay where they are: the cursor is an address, and a second one says where to stop. */
class Fixed extends BaseReader {
  readonly #code: Code;
  readonly #rows: TableRows;
  /** The table's columns in the order in which they stand in a row. */
  readonly #columns: readonly number[];
  readonly #step: number;
  readonly #at;
  readonly #end;
  constructor(code: Code, rows: TableRows, columns: readonly number[]) {
    super();
    this.#code = code;
    this.#rows = rows;
    this.#columns = columns;
    this.#step = 4 * columns.length;
    this.#at = code.variable();
    this.#end = code.variable();
  }
  #between(first: V, last: V): V {
    this.#at.set(first);
    this.#end.set(last);
    return this.#code.differ(first, last);
  }
  override rewind(): V {
    return 'last' in this.#rows ? this.#between(this.#rows.first, this.#rows.last) : super.rewind();
  }
  override seek(key: V): V {
    if (!('starts' in this.#rows)) return super.seek(key);
    const code = this.#code;
    const { starts, first } = this.#rows;
    const group = code.add(starts, code.times(key, 4));
    const row = (i: V) => code.add(first, code.times(i, this.#step));
    return this.#between(row(code.load(group)), row(code.load(group, 4)));
  }
  next(): V {
    const at = this.#code.add(this.#at.get(), this.#step);
    this.#at.set(at);
    return this.#code.differ(at, this.#end.get());
  }
  column(x: number): V {
    return this.#code.load(this.#at.get(), 4 * this.#columns.indexOf(x));
  }
}

/** Rows in an array that grows and can move while it is read: the cursor is a row number. */
class Growing extends BaseReader {
  readonly #code: Code;
  readonly #rows: Rows;
  readonly #places: readonly number[] | null;
  readonly #at;
  readonly #first;
  constructor(code: Code, rows: Rows, places: readonly number[] | null = null) {
    super();
    this.#code = code;
    this.#rows = rows;
    this.#places = places;
    this.#at = code.variable();
    this.#first = code.variable(); // zero before anything is written to it
  }
  #to(at: V): V {
    this.#at.set(at);
    return this.#code.below(at, this.#rows.count());
  }
  override rewind(): V {
    return this.#to(this.#first.get());
  }
  next(): V {
    return this.#to(this.#code.add(this.#at.get(), 1));
  }
  override take(): V {
    const at = this.#first.get();
    this.#first.set(this.#code.add(at, 1));
    return this.#to(at);
  }
  override drop(): void {
    this.#first.set(this.#code.add(this.#at.get(), 1));
  }
  column(at: number): V {
    return this.#code.load(this.#rows.row(this.#at.get()), 4 * (this.#places?.[at] ?? at));
  }
}

/** Rows that each name the one before them with the same first column, as its number plus one. */
class Chained extends BaseReader {
  readonly #code: Code;
  readonly #rows: Rows;
  readonly #heads: V;
  readonly #at;
  constructor(code: Code, rows: Rows, heads: V) {
    super();
    this.#code = code;
    this.#rows = rows;
    this.#heads = heads;
    this.#at = code.variable();
  }
  #follow(link: V): V {
    this.#at.set(this.#code.sub(link, 1));
    return link;
  }
  override seek(key: V): V {
    return this.#follow(this.#code.load(this.#code.add(this.#heads, this.#code.times(key, 4))));
  }
  next(): V {
    return this.#follow(this.#code.load(this.#rows.row(this.#at.get())));
  }
  column(at: number): V {
    return this.#code.load(this.#rows.row(this.#at.get()), 4 * (at + 1));
  }
}

/** A relation of the frame that grows. */
class Rows {
  readonly #code: Code;
  readonly #relation: V;
  readonly #width: number;
  constructor(code: Code, relation: V, width: number) {
    this.#code = code;
    this.#relation = relation;
    this.#width = width;
    code.store(relation, code.n(width), 12);
  }
  count(): V {
    return this.#code.load(this.#relation, 4);
  }
  row(at: V): V {
    return this.#code.add(this.#code.load(this.#relation), this.#code.times(at, 4 * this.#width));
  }
  /** Returns the number of rows after it. */
  add(values: readonly V[]): V {
    const code = this.#code;
    const at = this.count();
    code.when(
      code.equal(at, code.load(this.#relation, 8)),
      () => {
        code.call('ctk_more', this.#relation);
      },
      true,
    );
    const row = this.row(at);
    const count = code.add(at, 1);
    values.forEach((x, i) => code.store(row, x, 4 * i));
    code.store(this.#relation, count, 4);
    return count;
  }
}

/** Which rows a set has: a bit for each possible one, or a hash table. */
interface Known {
  has(key: readonly V[]): V;
  add(key: readonly V[]): void;
  /** Add the row. Was it new? */
  addNew(key: readonly V[]): V;
}
class Bits implements Known {
  readonly #code: Code;
  readonly #distinct: V;
  readonly #bits: V;
  constructor(code: Code, frame: V, distinct: V, columns: number) {
    this.#code = code;
    this.#distinct = distinct;
    const rows = columns === 1 ? distinct : code.times(distinct, distinct);
    this.#bits = code.call('ctk_zero', frame, code.add(code.b['i32.shr_u'](rows, code.n(3)), 1));
  }
  #find(key: readonly V[]) {
    const code = this.#code;
    const { b } = code;
    const row = key.length === 1 ? key[0] : code.add(code.times(key[0], this.#distinct), key[1]);
    const at = code.add(this.#bits, b['i32.shr_u'](row, code.n(3)));
    return {
      at,
      byte: b['i32.load8_u'](at, { offset: 0, align: 0 }) as V,
      bit: b['i32.shl'](code.n(1), code.and(row, code.n(7))) as V,
    };
  }
  has(key: readonly V[]): V {
    const { byte, bit } = this.#find(key);
    return this.#code.and(byte, bit);
  }
  add(key: readonly V[]): void {
    const { at, byte, bit } = this.#find(key);
    const { b } = this.#code;
    b['i32.store8'](at, b['i32.or'](byte, bit), { offset: 0, align: 0 });
  }
  addNew(key: readonly V[]): V {
    const there = this.has(key);
    this.add(key);
    return this.#code.b['i32.eqz'](there);
  }
}
class Hashed implements Known {
  readonly #code: Code;
  readonly #scratch: V;
  readonly #set: V;
  constructor(code: Code, frame: V, scratch: V, columns: number) {
    this.#code = code;
    this.#scratch = scratch;
    this.#set = code.call('ctk_set', frame, code.n(columns));
  }
  #ask(key: readonly V[], add: number): V {
    key.forEach((x, i) => this.#code.store(this.#scratch, x, 4 * i));
    return this.#code.call('ctk_set_add', this.#set, this.#scratch, this.#code.n(add));
  }
  has(key: readonly V[]): V {
    return this.#code.b['i32.eqz'](this.#ask(key, 0));
  }
  add(key: readonly V[]): void {
    this.#ask(key, 1);
  }
  addNew(key: readonly V[]): V {
    return this.#ask(key, 1);
  }
}

/** One program on its way to Mid. The constructor writes what comes before the loops, `write` the loops. */
class Translation {
  readonly #f: Fn<any>;
  readonly #choice: Choice;
  readonly #code: Code;
  readonly #pc: V;
  readonly #frame: V;
  readonly #relations: V;
  readonly #counters: ReadonlySet<V>;
  readonly #readers = new Map<Cursor, Reader>();
  readonly #known = new Map<Cursor, Known>();
  /** What a new row of a set or a list goes into. */
  readonly #keepers = new Map<Cursor, (row: readonly V[]) => void>();
  readonly #values = new Map<V, V>();
  readonly #labels = new Map<unknown, Label>();
  readonly #answer: Rows | null = null;
  /** Insertions that the question before them has already done. */
  readonly #done = new Set<V>();

  constructor(f: Fn<any>, choice: Choice, code: Code, vdbe: V, pc: V, again?: number) {
    this.#f = f;
    this.#choice = choice;
    this.#code = code;
    this.#pc = pc;
    this.#frame = code.call('ctk_frame', vdbe, pc);
    this.#counters = f.get(counters);
    const distinct = code.load(this.#frame);
    if (choice.most !== Infinity) {
      // sets of bits have a size for this many values, and no more
      code.unless(code.below(code.n(choice.most), distinct), () => {
        if (again === undefined) {
          code.b.unreachable();
          return;
        }
        code.call('ctk_patch', vdbe, pc, code.n(again));
        code.control.ret(pc);
      });
    }
    this.#relations = code.load(this.#frame, 16);
    const rows = [...f.values('row')] as V[];
    this.#allocate(distinct);
    if (rows.length) this.#answer = new Rows(code, this.#relation(choice.answer), Math.max(1, rows[0].args.length));
    const { relations, constants } = f.get(needs);
    const table = constants.length ? code.load(this.#relation(relations.length)) : null;
    for (const v of f.values('const') as V[])
      if (v.uses.length) {
        const x: Scalar = v.value;
        this.#values.set(v, x === NOTHING ? code.n(-1) : code.load(table!, 4 * constants.indexOf(x)));
      }
  }
  #relation(i: number): V {
    return this.#code.add(this.#relations, 16 * i);
  }

  /** Make the storage, and a reader for each cursor. */
  #allocate(distinct: V): void {
    const code = this.#code;
    const { storage } = this.#choice;
    const frame = this.#frame;
    const cursors = this.#f.get(allCursors);
    const widest = Math.max(
      1,
      ...cursors.map(c => c.order.length),
      ...[...storage.values()].map(s => (s.kind === 'table' ? s.columns.length : 0)),
    );
    const scratch = code.call('ctk_zero', frame, code.n(4 * widest));
    const known = ({ key, by }: Members): Known =>
      by === 'bits' ? new Bits(code, frame, distinct, key.length) : new Hashed(code, frame, scratch, key.length);
    const lists = new Map<number, Rows>();
    const grouped = new Map<string, { starts: V; first: V }>();

    const table = (c: Cursor, s: TableStorage) => {
      const relation = this.#relation(s.relation);
      const first = code.load(relation);
      const width = s.columns.length;
      const rows = { first, last: code.add(first, code.times(code.load(relation, 4), 4 * width)) };
      if (s.members) {
        const set = known(s.members);
        const places = s.members.key.map(at => s.columns.indexOf(c.order[at]));
        code.each(rows.first, rows.last, 4 * width, row => set.add(places.map(i => code.load(row, 4 * i))));
        this.#known.set(c, set);
      }
      if (!s.grouped) return () => new Fixed(code, rows, s.columns);
      const name = s.relation + '/' + s.grouped;
      let groups = grouped.get(name);
      if (!groups) {
        s.grouped.forEach((x, i) => code.store(scratch, code.n(s.columns.indexOf(x)), 4 * i));
        const starts = code.call('ctk_index', frame, code.n(s.relation), scratch, code.n(width));
        grouped.set(name, (groups = { starts, first: code.add(code.add(starts, code.times(distinct, 4)), 8) }));
      }
      return () => new Fixed(code, groups, s.grouped!);
    };
    const list = (c: Cursor, s: ListStorage) => {
      const rows = new Rows(code, this.#relation(s.relation), s.width);
      lists.set(s.relation, rows);
      this.#keepers.set(c, row => {
        rows.add(row);
      });
      return () => new Growing(code, rows);
    };
    const set = (c: Cursor, s: SetStorage) => {
      const members = s.members && known(s.members);
      if (members) this.#known.set(c, members);
      const rows = s.rows === null || s.borrowed ? null : new Rows(code, this.#relation(s.rows), s.width);
      const chain = s.chained === null ? null : new Rows(code, this.#relation(s.chained), s.width + 1);
      const heads = chain && code.call('ctk_zero', frame, code.times(distinct, 4));
      this.#keepers.set(c, row => {
        rows?.add(identityOf(c).map(column => row[c.order.indexOf(column)]));
        if (!chain) return;
        const head = code.add(heads!, code.times(row[0], 4));
        code.store(head, chain.add([code.load(head), ...row]));
      });
      return (reads: boolean) =>
        chain && !reads
          ? new Chained(code, chain, heads!)
          : s.rows === null
            ? null
            : new Growing(code, rows ?? lists.get(s.rows)!, c.order);
    };

    // Lists first: a set can use a list's array.
    const inOrder = [...storage].sort(([, a], [, b]) => Number(b.kind === 'list') - Number(a.kind === 'list'));
    const readers = new Map(
      inOrder.map(
        ([c, s]) => [c, s.kind === 'table' ? table(c, s) : s.kind === 'list' ? list(c, s) : set(c, s)] as const,
      ),
    );
    for (const c of cursors) {
      if (c.kind === 'table' && c.follows) continue;
      const reads = (this.#f.values('rewind') as V[]).some(v => v.on === c);
      const reader = readers.get(owner(c))!(reads);
      if (reader) this.#readers.set(c, reader);
    }
    // A cursor that follows an index stands on the same row as the index's cursor.
    for (const c of cursors) if (c.kind === 'table' && c.follows) this.#readers.set(c, this.#readers.get(c.follows)!);
  }

  write(): void {
    const { control, ssa } = this.#code;
    const blocks = tk.std.depthFirst(this.#f).rpo;
    for (const block of blocks)
      if (block !== this.#f.entry) {
        const label = control.label(
          block.name,
          block.params.map(() => 'i32'),
          true,
        );
        this.#labels.set(block, label);
        block.params.forEach((p, i) => this.#values.set(p as V, label.params[i]));
      }
    for (const block of blocks) {
      if (block !== this.#f.entry) control.bind(this.#labels.get(block)!);
      for (const v of block.values() as V[]) {
        this.#code.b.loc(v.loc?.where ?? null);
        this.#operation(v);
      }
    }
    for (const label of this.#labels.values()) if (!ssa.sealed.has(label.block as never)) control.seal(label);
  }

  /** The number of a value that the program only moves and compares. */
  #data(v: V): V {
    return this.#code.ssa.resolve(this.#values.get(v)!);
  }
  /** A counter as it is. */
  #counter(v: V): V {
    return v.kind === 'const' ? this.#code.n(Number(v.value)) : this.#data(v);
  }
  #edge(e: Edge<any>) {
    const params = e.block!.params as V[];
    return this.#labels
      .get(e.block)!
      .block.to(...e.args.map((x, i) => (this.#counters.has(params[i]) ? this.#counter(x) : this.#data(x))));
  }
  #go(e: Edge<any>): void {
    this.#code.b.jump(this.#edge(e));
    this.#code.ssa.edgesOut();
  }
  #either(condition: V, [yes, no]: readonly Edge<any>[]): void {
    this.#code.b.br(condition, this.#edge(yes), this.#edge(no));
    this.#code.ssa.edgesOut();
  }

  #operation(v: V): void {
    const code = this.#code;
    const kind: string = v.kind;
    const on: Cursor | undefined = v.attrs.on;
    const reader = on && this.#readers.get(on)!;
    switch (kind) {
      case 'arg':
      case 'const':
      case 'record':
      case 'open':
      case 'follow':
        break;
      case 'column':
        if (v.uses.length) this.#values.set(v, this.#column(on!, v.at));
        break;
      case 'add':
        this.#values.set(v, code.add(this.#counter(v.args[0]), this.#counter(v.args[1])));
        break;
      case 'insert':
        this.#insert(v);
        break;
      case 'drop':
        reader!.drop();
        break;
      case 'row':
        this.#answer!.add(
          v.args.length
            ? v.args.map((x: V) =>
                this.#counters.has(x) ? code.call('ctk_number', this.#frame, this.#counter(x)) : this.#data(x),
              )
            : [code.n(0)],
        );
        break;
      case 'rewind':
        this.#either(reader!.rewind(), v.edges);
        break;
      case 'next':
        this.#either(reader!.next(), v.edges);
        break;
      case 'take':
        this.#either(reader!.take(), v.edges);
        break;
      case 'seek':
      case 'find':
        this.#either(reader!.seek(this.#data(v.own[0])), v.edges);
        break;
      case 'match':
        this.#match(v, reader!);
        break;
      case 'has':
        this.#has(v);
        break;
      case 'same': {
        const [x, y] = v.own;
        const counts = this.#counters.has(x) || this.#counters.has(y);
        this.#either(
          counts ? code.equal(this.#counter(x), this.#counter(y)) : code.equal(this.#data(x), this.#data(y)),
          v.edges,
        );
        break;
      }
      case 'jump':
        this.#go(v.edges[0]);
        break;
      case 'ret':
        code.store(this.#frame, code.n(this.#choice.answer), 4);
        code.control.ret(code.add(this.#pc, 1));
        break;
      default:
        throw Error('no code for ' + v);
    }
  }
  #column(c: Cursor, at: number): V {
    return this.#readers.get(c)!.column(c.kind === 'table' ? c.order[at] : at);
  }
  /** The rows with the key's first column stand together. Pass over those where the rest of the key differs. */
  #match(v: V, reader: Reader): void {
    const { control, b, ssa } = this.#code;
    const [yes, no] = v.edges;
    const rest = v.own.slice(1).map((x: V) => this.#data(x));
    if (!rest.length) {
      this.#go(yes);
      return;
    }
    const test = control.label('test', [], true);
    const miss = control.label('miss');
    control.goto(test);
    control.bind(test);
    const fits = rest
      .map((x: V, i: number) => this.#code.equal(this.#column(v.on, i + 1), x))
      .reduce((x: V, y: V) => this.#code.and(x, y));
    b.br(fits, this.#edge(yes), miss.block.to());
    ssa.edgesOut();
    control.bind(miss);
    b.br(reader.next(), test.block.to(), this.#edge(no));
    ssa.edgesOut();
    control.seal(test);
  }
  #has(v: V): void {
    const c = owner(v.on);
    const known = this.#known.get(c)!;
    const [, no] = v.edges as Edge<any>[];
    const key = v.own.map((x: V) => this.#data(x));
    // Looking for a row and adding it then is one walk through a hash table.
    const add = (no.block!.values() as V[]).find(w => w.kind === 'insert' && owner(w.on) === c && lookedFirst(w));
    if (add && known instanceof Hashed) {
      this.#done.add(add);
      this.#either(this.#code.b['i32.eqz'](known.addNew(key)), v.edges);
    } else this.#either(known.has(key), v.edges);
  }
  #insert(v: V): void {
    const c = owner(v.on);
    const s = this.#choice.storage.get(c)!;
    const known = this.#known.get(c);
    const row = v.args[0].args.map((x: V) => this.#data(x));
    const keep = () => this.#keepers.get(c)!(row);
    if (s.kind === 'set' && s.guarded && !lookedFirst(v)) this.#code.when(known!.addNew(row), keep);
    else {
      if (known && !this.#done.has(v)) known.add(row.slice(0, (s as SetStorage).members!.key.length));
      keep();
    }
  }
}
const identityOf = (c: Cursor) => c.order.map((_, i) => i);
