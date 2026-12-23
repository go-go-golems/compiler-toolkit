// SQLite runs a query as a program for a virtual machine, the VDBE. The program's operands are register numbers, cursor
// numbers and addresses. This IR says the same with values, cursors and blocks, so a pass can move an operation without
// renumbering the rest. Its operations are the VDBE's: assemble.ts turns each into one to four of them, and lift.ts
// reads them back.
import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyValue, BlockOf, Edge, Fn, ModuleOf, ValueOf } from '@go-go-golems/compiler-toolkit';
import { strayMatch } from './lookup.ts';

/**
 * A cursor stands on one row of a B-tree. `order` names the relation's column at each position of the row, -1 the
 * rowid.
 */
interface Common {
  readonly id: number;
  readonly name: string;
  readonly order: readonly number[];
  /** Another cursor on the same storage. A set or a list is created by the first cursor on it. */
  readonly shares?: Cursor;
}
/** What the schema says about a column. */
export interface Column {
  readonly name: string;
  /** The type it prefers, as SQLite's letter: A for none, B for text, C to E for numbers. */
  readonly affinity: string;
  readonly notNull: boolean;
  /** SQL compares it by a collation of its own, such as NOCASE. */
  readonly collated: boolean;
}
/** How a table can be read: all its rows, or by an index whose leading columns are the key. */
export interface Path {
  readonly table: string;
  /** An index by name. Without one the table itself is read, sorted by its primary key if it is WITHOUT ROWID. */
  readonly index?: string;
  readonly order: readonly number[];
  readonly sorted: boolean;
  /** The column that is another name for the rowid, which SQLite does not store in the row. */
  readonly rowid?: number;
  /** The table's columns, where they are known. */
  readonly columns?: readonly Column[];
}
/** A table or index of the database, read only. */
export interface TableCursor extends Common, Path {
  readonly kind: 'table';
  /** The index cursor that puts this one on its rows (`follow`). */
  follows?: TableCursor;
}
/** A temporary B-tree that holds each row once, sorted. */
export interface SetCursor extends Common {
  readonly kind: 'set';
}
/** A temporary table that is read in the order its rows are added, also while it grows. */
export interface ListCursor extends Common {
  readonly kind: 'list';
}
export type Cursor = TableCursor | SetCursor | ListCursor;
export type Storage = SetCursor | ListCursor;

/** The cursor that owns the storage. */
export const owner = (c: Cursor): Cursor => c.shares ?? c;

/** What a register holds before the first row where SQLite marks its NULL as equal to nothing, itself included. */
export const NOTHING: unique symbol = Symbol('nothing');
export type Scalar = bigint | string | null | typeof NOTHING;
export type Row = readonly Scalar[];

/** What runs the IR in JavaScript (model.ts): `module.run(name, [], machine)`. */
export interface Machine {
  open(c: Cursor): void;
  at(c: Cursor): Position;
  emit(row: Row): void;
}
export interface Position {
  readonly row: Row;
  rewind(): boolean;
  next(): boolean;
  take(): boolean;
  seek(key: Row): boolean;
  match(key: Row): boolean;
  has(key: Row): boolean;
  find(rowid: Scalar): boolean;
  insert(row: Row): void;
  drop(): void;
}

const AFFINITY: Record<string, string> = { A: 'blob', B: 'text', C: 'numeric', D: 'integer', E: 'real', F: 'numeric' };
const refs = (xs: readonly AnyValue[]) => '[' + xs.map(x => x.ref).join(', ') + ']';
const targets = (v: AnyValue) =>
  v.edges.map((e: Edge<any>) => e.block!.name + '(' + e.args.map(a => a.ref).join(', ') + ')').join(', ');
/** To text, or to a number if the text is one. The model has no reals, and 1 stands for 1.0 there. */
const converted = (x: Scalar, to: string): Scalar =>
  to === 'B'
    ? typeof x === 'bigint'
      ? String(x)
      : x
    : typeof x === 'string' && /^\s*[+-]?\d+\s*$/.test(x)
      ? BigInt(x)
      : x;
const constant = (x: Scalar) =>
  typeof x === 'string' ? JSON.stringify(x) : typeof x === 'symbol' ? 'nothing' : String(x);

// Every question about a cursor ends a block, and its first edge is the yes.
function question(ask: (at: Position, key: Row) => boolean) {
  return {
    args: '*' as const,
    attrs: { on: 'any' as const },
    terminator: true,
    control: (args: Row, _: unknown, m: Machine, v: AnyValue) => (ask(m.at(v.on), args.slice(0, v.own.length)) ? 0 : 1),
    format: (v: AnyValue) => v.kind + ' ' + v.on.name + (v.own.length ? refs(v.own) : '') + ' ? ' + targets(v),
  };
}

export const vdbe = tk
  .ir('vdbe')
  .use(tk.frag.edges)
  .doc({ summary: "SQLite's bytecode with values, cursors and blocks in place of registers, numbers and addresses." })
  .op('const', {
    attrs: { value: 'any' },
    eval: (_, { value }) => value,
    format: v => 'const ' + constant(v.attrs.value),
  })
  .op('column', {
    attrs: { on: 'any', at: 'int' },
    effect: 'read',
    eval: (_, { on, at }, m: Machine) => m.at(on).row[at],
    format: v => 'column ' + v.attrs.on.name + '.' + v.attrs.at,
  })
  .op('add', { args: 2, eval: ([a, b]: bigint[]) => a + b })
  .op('convert', {
    args: 1,
    attrs: { to: 'str' },
    eval: ([x], { to }) => converted(x, to),
    format: v => 'convert ' + v.args[0].ref + ' to ' + AFFINITY[v.attrs.to],
  })
  .op('record', { args: '*', eval: xs => xs, format: v => 'record' + refs(v.args) })
  .op('open', {
    attrs: { on: 'any' },
    effect: 'write',
    result: false,
    eval: (_, { on }, m: Machine) => m.open(on),
    format: v => 'open ' + v.attrs.on.name,
  })
  .op('insert', {
    args: 1,
    attrs: { on: 'any', once: 'bool?' },
    effect: 'write',
    result: false,
    eval: ([row], { on }, m: Machine) => m.at(on).insert(row),
    format: v => 'insert ' + v.attrs.on.name + ', ' + v.args[0].ref,
  })
  .op('drop', {
    attrs: { on: 'any' },
    effect: 'write',
    result: false,
    eval: (_, { on }, m: Machine) => m.at(on).drop(),
    format: v => 'drop ' + v.attrs.on.name,
  })
  .op('follow', {
    attrs: { on: 'any', from: 'any' },
    effect: 'write',
    result: false,
    eval: () => {
      throw Error('follow has no model: it needs a database');
    },
    format: v => 'follow ' + v.attrs.on.name + ' from ' + v.attrs.from.name,
  })
  .op('row', {
    args: '*',
    effect: 'write',
    result: false,
    eval: (xs, _, m: Machine) => m.emit(xs),
    format: v => 'row' + refs(v.args),
  })
  .op(
    'rewind',
    question(at => at.rewind()),
  )
  .op(
    'next',
    question(at => at.next()),
  )
  .op(
    'take',
    question(at => at.take()),
  )
  .op(
    'seek',
    question((at, key) => at.seek(key)),
  )
  .op(
    'match',
    question((at, key) => at.match(key)),
  )
  .op(
    'has',
    question((at, key) => at.has(key)),
  )
  .op(
    'find',
    question((at, key) => at.find(key[0])),
  )
  .op('same', {
    args: '*',
    terminator: true,
    control: ([a, b]: Row) => (a === b ? 0 : 1),
    format: v => 'same ' + (v as AnyValue).own.map((x: AnyValue) => x.ref).join(', ') + ' ? ' + targets(v),
  });

export type Program = ModuleOf<typeof vdbe>;
export type V = ValueOf<typeof vdbe>;
export type Kind = keyof typeof DOCS;

const DOCS = {
  const: 'A constant.',
  column: 'A column of the row the cursor is on.',
  add: 'Add two numbers, such as a count and one.',
  convert: 'Convert to the type a column prefers, as SQLite does before it compares or stores.',
  record: 'Pack values into a row.',
  open: 'Open a cursor. A set or a list starts empty.',
  insert: 'Add a row to a set or a list. `once` says that the row cannot be there yet.',
  drop: 'Take the first row out of a list.',
  follow: 'Put a table cursor on the row that an index cursor is on.',
  row: 'Hand a result row to the caller.',
  rewind: 'Go to the first row: is there one?',
  next: 'Go to the next row: is there one?',
  take: 'Go to the first row of a list that was not taken yet: is there one?',
  seek: 'Go to the first row that is not before the key: is there one?',
  match: 'Does the row the cursor is on begin with the key?',
  has: 'Is there a row that begins with the key?',
  find: 'Go to the row with this rowid: is there one?',
  same: 'Are two values equal? NULL is equal to NULL here.',
} as const;
for (const [kind, summary] of Object.entries(DOCS))
  vdbe
    .ops()
    .get(kind as Kind)
    .doc({ summary });

/** What a function knows beyond its code. */
export interface Meta {
  /** The result columns' names. */
  columns: string[];
  /** The number of the set that holds the answer, for a program that leaves handing it out to its surroundings. */
  answer?: number;
  /** The program does not depend on the order in which a set is read. */
  anyOrder?: boolean;
}
/** A function's cursors, in the order of their numbers. */
export const allCursors = tk.analysis('cursors', (f): readonly Cursor[] => {
  const found = new Set<Cursor>();
  for (const {
    attrs: { on, from },
  } of f.values())
    for (const c of [on, on?.shares, from]) if (c) found.add(c);
  return [...found].sort((a, b) => a.id - b.id);
});
export const metaOf = (f: Fn<any>): Meta => f.meta as unknown as Meta;
export const mainOf = (m: Program) => m.fn('main');

/** A function's text a line at a time, reachable blocks only, each line with the place in the source it comes from. */
export function lines(f: Fn<any>): { readonly text: string; readonly from: string | null }[] {
  return tk.std.depthFirst(f).rpo.flatMap((block, i) => [
    ...(i ? [{ text: block.name + (block.params.length ? refs(block.params) : '') + ':', from: null }] : []),
    ...block
      .values()
      .filter((v: AnyValue) => !v.is('arg'))
      .map((v: AnyValue) => ({ text: '  ' + v, from: v.loc?.where ?? null })),
  ]);
}

/**
 * SQLite runs a program without checking it, and a wrong one can crash the process. This refuses the mistakes that
 * would: a cursor used before it is open, a column read while its cursor is on no row, a row of the wrong width, a
 * key longer than the row, an operation the cursor's storage does not have. It also refuses a `match` that SQLite would
 * answer in another way than the IR means it.
 */
export function verify(m: Program): Program {
  m.apply(tk.std.verifySSA);
  const allowed: Record<Cursor['kind'], ReadonlySet<string>> = {
    table: new Set(['open', 'column', 'rewind', 'next', 'seek', 'match', 'has', 'find', 'follow']),
    set: new Set(['open', 'column', 'rewind', 'next', 'seek', 'match', 'has', 'insert']),
    list: new Set(['open', 'column', 'rewind', 'next', 'take', 'insert', 'drop']),
  };
  for (const f of m.fns) {
    const { columns } = metaOf(f);
    const cursors = f.get(allCursors);
    const ids = new Set(cursors.map(c => c.id));
    if (ids.size !== cursors.length) throw Error('vdbe: two cursors have the same number');
    const fail = (v: AnyValue, why: string): never => {
      throw Error('vdbe: ' + why + ': ' + v + (v.loc ? ' (' + v.loc.where + ')' : ''));
    };
    // Forward over the blocks: which cursors are open, and which are on a row. A bit per cursor and question.
    const bit = (c: Cursor, row: boolean) => 1n << BigInt(2 * c.id + (row ? 1 : 0));
    const all = (1n << BigInt(2 * Math.max(...ids, 0) + 2)) - 1n;
    /** The state after the block and on each of its edges. `visit` sees each operation with the state before it. */
    function through(block: BlockOf<typeof vdbe>, before: bigint, visit?: (v: AnyValue, state: bigint) => void) {
      let state = before;
      const out: bigint[] = [];
      for (const v of block.values() as AnyValue[]) {
        visit?.(v, state);
        const c: Cursor | undefined = v.attrs.on;
        const kind: string = v.kind;
        if (!c) continue;
        if (kind === 'open') state = (state | bit(c, false)) & ~bit(c, true);
        else if (kind === 'follow') state |= bit(c, true);
        else if (kind === 'insert' || kind === 'drop') state &= ~bit(c, true);
        else if (v.op.terminator) out.push(state | bit(c, true), kind === 'match' ? state : state & ~bit(c, true));
      }
      return { state, out };
    }
    const states = new Map<BlockOf<typeof vdbe>, bigint>([[f.entry, 0n]]);
    const work = [f.entry];
    while (work.length) {
      const block = work.pop()!;
      const { state, out } = through(block, states.get(block)!);
      block.terminator?.edges.forEach((e, i) => {
        const to = e.block as BlockOf<typeof vdbe>;
        const before = states.get(to) ?? all;
        const after = before & (out[i] ?? state);
        if (states.has(to) && after === before) return;
        states.set(to, after);
        work.push(to);
      });
    }
    for (const [block, before] of states)
      through(block, before, (v, state) => {
        const kind: string = v.kind;
        const c: Cursor | undefined = v.attrs.on;
        if (kind === 'row' && v.args.length !== columns.length)
          fail(v, 'a result row needs ' + columns.length + ' columns');
        if (!c) return;
        if (!allowed[c.kind].has(kind)) fail(v, 'a ' + c.kind + ' has no ' + kind);
        if (kind === 'open') {
          if (c.shares && !(state & bit(c.shares, false))) fail(v, 'the storage is not there yet');
          return;
        }
        if (!(state & bit(c, false))) fail(v, 'the cursor is not open');
        const width = c.kind === 'list' ? Infinity : c.order.length;
        if ((kind === 'column' || kind === 'match') && !(state & bit(c, true))) fail(v, 'the cursor is on no row');
        if (kind === 'column' && v.attrs.at >= width) fail(v, 'the row has ' + width + ' columns');
        if (kind === 'insert') {
          const row: AnyValue = v.args[0];
          if (!row.is('record')) fail(v, 'only a record can be inserted');
          if (c.kind === 'set' && row.args.length !== width) fail(v, 'a row of this set has ' + width + ' columns');
        }
        if (kind === 'seek' || kind === 'match' || kind === 'has') {
          if (!v.own.length) fail(v, 'the key is empty');
          if (v.own.length > width) fail(v, 'the key is longer than the row');
        }
      });
    for (const c of cursors) {
      const stray = strayMatch(f, c);
      if (stray) fail(stray, 'it asks for another key than the one the cursor was sent to');
    }
  }
  return m;
}
