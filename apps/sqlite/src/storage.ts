// What the rows behind each cursor are kept in when a program is compiled. SQLite uses one structure for all of them,
// the B-tree: sorted, searchable, on pages that can live on disk. A program shows what each of its cursors is really
// used for, and most need less than that.
//
//   a table read from end to end          an array
//   a table looked up by a key            the rows grouped by the key's first column
//   a set asked whether it has a row      one bit per possible row while the values are few, a hash table otherwise
//   a set looked up by a key              the rows chained by the key's first column
//   a set read from end to end            an array beside the bits or the hash table
//   a list                                an array
//
// The compiled part gets its tables as relations of small numbers (c/ctk-sqlite.c): each different value has one.
import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyValue, Edge, Fn } from '@go-go-golems/compiler-toolkit';
import { allCursors, metaOf, NOTHING, owner } from './vdbe.ts';
import type { Cursor, ListCursor, Path, Scalar, SetCursor, TableCursor } from './vdbe.ts';
import { looksUpOneKey } from './lookup.ts';
import { identity } from './lower.ts';

/** The program needs something that compiled code does not have. It can still run as bytecode. */
export class NotCompiled extends Error {}
const refuse = (why: string): never => {
  throw new NotCompiled(why);
};

const valuesOf = (f: Fn<any>, ...kinds: string[]) => (f.values() as AnyValue[]).filter(v => kinds.includes(v.kind));
const sorted = (columns: Iterable<number>) => [...new Set(columns)].sort((a, b) => a - b);
const sameValues = (a: readonly AnyValue[], b: readonly AnyValue[]) =>
  a.length === b.length && a.every((x, i) => x === b[i]);

// ---------------------------------------------------------------- what the compiled part is given

/**
 * Rows of a table with the columns the program uses, -1 for the rowid, read the way the program's cursor reads them.
 */
export interface Relation {
  readonly path: Path;
  readonly columns: readonly number[];
}
/** Relation i holds `relations[i]`, and the one after the last of them holds the constants, one to a row. */
export interface Needs {
  readonly relations: readonly Relation[];
  readonly constants: readonly Scalar[];
}

// The order of the rows can matter to a program, so two cursors share a relation only if they read the table the same
// way.
const wayOf = (path: Path) => path.table + '/' + (path.index ?? '');

export const needs = tk.analysis('needs', (f): Needs => {
  const used = new Map<string, { path: Path; columns: number[] }>();
  function use(c: TableCursor, columns: readonly number[]): void {
    const known = used.get(wayOf(c));
    used.set(wayOf(c), { path: c, columns: [...(known?.columns ?? []), ...columns] });
  }
  for (const c of f.get(allCursors)) if (c.kind === 'table' && !c.follows) use(c, []);
  for (const v of f.values() as AnyValue[]) {
    const c: Cursor | undefined = v.attrs.on;
    if (c?.kind !== 'table') continue;
    use(
      c.follows ?? c,
      v.kind === 'column'
        ? [c.order[v.at]]
        : v.kind === 'find'
          ? [c.rowid ?? -1]
          : ['seek', 'match', 'has'].includes(v.kind)
            ? c.order.slice(0, v.own.length)
            : [],
    );
  }
  const relations = [...used.values()].map(({ path, columns }) => ({
    path,
    columns: sorted(columns.length ? columns : [path.order[0]]),
  }));
  const constants = valuesOf(f, 'const')
    .filter(v => v.uses.length && v.value !== NOTHING)
    .map(v => v.value as Scalar);
  return { relations, constants: [...new Set(constants)] };
});

/** Values that are counted and not moved: sums, what goes into them, and the block parameters between. */
export const counters = tk.analysis('counters', (f): ReadonlySet<AnyValue> => {
  const found = new Set<AnyValue>();
  const add = (v: AnyValue) => {
    if (v.kind !== 'const') found.add(v);
  };
  for (const v of valuesOf(f, 'add')) for (const x of [v, ...v.args] as AnyValue[]) add(x);
  for (let size = -1; size !== found.size;) {
    size = found.size;
    for (const block of f.blocks)
      for (const e of (block.terminator?.edges ?? []) as Edge<any>[])
        e.args.forEach((x, i) => {
          const param = e.block!.params[i] as AnyValue;
          if (found.has(x) || found.has(param)) {
            add(x);
            add(param);
          }
        });
  }
  return found;
});

// ---------------------------------------------------------------- how it keeps its own rows

/** What answers `has`. `key` are the positions of the row that are asked for. */
export interface Members {
  readonly key: readonly number[];
  readonly by: 'bits' | 'hash';
}
export interface TableStorage {
  readonly kind: 'table';
  readonly relation: number;
  /** The table's columns in the relation. */
  readonly columns: readonly number[];
  /** The same columns in another order, if rows are looked up. The rows are grouped by the first. */
  readonly grouped: readonly number[] | null;
  readonly members: Members | null;
}
export interface ListStorage {
  readonly kind: 'list';
  readonly relation: number;
  readonly width: number;
}
export interface SetStorage {
  readonly kind: 'set';
  readonly width: number;
  readonly members: Members | null;
  /** The relation of its rows, each with a link to an earlier row that has the same first column. */
  readonly chained: number | null;
  /** The relation of its rows in the order they came, in the columns' own order. */
  readonly rows: number | null;
  /** `rows` belongs to a list that receives the same rows. */
  readonly borrowed: boolean;
  /** The program adds rows without asking first whether they are there. A B-tree keeps each row once, so we ask. */
  readonly guarded: boolean;
}
export type Kept = TableStorage | ListStorage | SetStorage;
export interface Choice {
  /** By the cursor that owns the storage. */
  readonly storage: ReadonlyMap<Cursor, Kept>;
  /** The relation to hand out. */
  readonly answer: number;
  /** The choice holds for up to this many different values. */
  readonly most: number;
}

/** Did the program just find that this row is not there? */
export function lookedFirst(v: AnyValue): boolean {
  const [only, ...more] = v.block!.preds;
  const t: AnyValue | null = only?.terminator ?? null;
  return (
    !more.length &&
    t?.kind === 'has' &&
    t.on === v.on &&
    t.edges[1].block === v.block &&
    sameValues(t.own, v.args[0].args)
  );
}

export function choose(f: Fn<any>, { distinct, bits }: { readonly distinct: number; readonly bits: number }): Choice {
  const { answer, anyOrder } = metaOf(f);
  const cursors = f.get(allCursors);
  const given = f.get(needs);
  const loops = f.get(tk.std.loops);
  const on = (c: Cursor, ...kinds: string[]) => valuesOf(f, ...kinds).filter(v => owner(v.on) === c);
  let relations = given.relations.length + 1;
  let most = Infinity;
  checkUses();

  function members(key: readonly number[]): Members {
    if (key.length > 2 || distinct ** key.length > bits) return { key, by: 'hash' };
    most = Math.min(most, Math.floor(bits ** (1 / key.length)));
    return { key, by: 'bits' };
  }
  /** The positions that `has` asks for. */
  function asked(c: Cursor): readonly number[] | null {
    const [first, ...rest] = on(c, 'has').map(v => v.own.length as number);
    if (first === undefined) return null;
    if (rest.some(n => n !== first)) refuse('a set asked for keys of two lengths');
    return identity(first);
  }

  const storage = new Map<Cursor, Kept>();
  for (const c of cursors) {
    if (c.shares || (c.kind === 'table' && c.follows)) continue;
    if (c.kind === 'table') storage.set(c, table(c));
    else {
      if (on(c, 'open').some(v => loops.depthOf(v.block!))) refuse('a ' + c.kind + ' that starts again inside a loop');
      storage.set(c, c.kind === 'list' ? list(c) : set(c));
    }
  }
  borrow();
  const rows = valuesOf(f, 'row').length;
  const kept = cursors.find(c => c.id === answer);
  if (rows && kept) refuse('a program that hands out rows and keeps an answer');
  return { storage, answer: kept ? (storage.get(kept) as SetStorage).rows! : relations, most };

  function table(c: TableCursor): TableStorage {
    const relation = given.relations.findIndex(r => wayOf(r.path) === wayOf(c));
    const { columns } = given.relations[relation];
    const by = on(c, 'find').length
      ? [c.rowid ?? -1]
      : on(c, 'seek').length
        ? c.order.filter(x => columns.includes(x))
        : null;
    const key = asked(c);
    return {
      kind: 'table',
      relation,
      columns,
      grouped: by && [...new Set([...by, ...columns])],
      members: key && members(key),
    };
  }
  function list(c: ListCursor): ListStorage {
    return {
      kind: 'list',
      relation: relations++,
      width: Math.max(1, ...on(c, 'insert').map(v => v.args[0].args.length)),
    };
  }
  function set(c: SetCursor): SetStorage {
    const read = on(c, 'rewind').length > 0;
    const width = c.order.length;
    const key = asked(c);
    if (read && !anyOrder) refuse('a set that is read in order');
    const chained = on(c, 'seek').length ? relations++ : null;
    const rows = read || c.id === answer ? relations++ : null;
    const guarded = (rows ?? chained) !== null && on(c, 'insert').some(v => !v.once && !lookedFirst(v));
    if (guarded && key && key.length < width) refuse('a set asked for a part of its rows, and filled without asking');
    return {
      kind: 'set',
      width,
      chained,
      rows,
      guarded,
      borrowed: false,
      members: guarded ? members(identity(width)) : key && members(key),
    };
  }
  /** A list that receives every new row of a set, and nothing else, can stand in for the set's own array. */
  function borrow(): void {
    for (const [c, s] of storage) {
      if (s.kind !== 'set' || s.rows === null || s.guarded || !c.order.every((column, at) => column === at)) continue;
      const inserts = on(c, 'insert');
      const lists = new Set(
        inserts.map(v => {
          const values = v.block!.values() as AnyValue[];
          const next = values[values.indexOf(v) + 1];
          return next.kind === 'insert' && next.on.kind === 'list' && next.args[0] === v.args[0]
            ? owner(next.on)
            : null;
        }),
      );
      const [l] = lists;
      if (lists.size === 1 && l && on(l, 'insert').length === inserts.length)
        storage.set(c, { ...s, borrowed: true, rows: (storage.get(l) as ListStorage).relation });
    }
  }

  /** Uses of a cursor that need a sorted B-tree. */
  function checkUses(): void {
    for (const v of valuesOf(f, 'convert')) refuse('a conversion: ' + v);
    const counted = f.get(counters);
    const counts = (x: AnyValue) => counted.has(x) || (x.kind === 'const' && typeof x.value === 'bigint');
    for (const v of counted) {
      if (v.kind !== 'add' && v.kind !== 'arg') refuse('arithmetic on data');
      for (const u of v.uses as AnyValue[]) {
        const compared = u.kind === 'same' && u.own.every(counts);
        const passed = u.op.terminator && !u.own?.includes(v);
        if (!compared && !passed && u.kind !== 'add' && u.kind !== 'row') refuse('a counter used as data');
      }
    }
    for (const v of valuesOf(f, 'add')) if (!v.args.every(counts)) refuse('arithmetic on data');
    for (const block of f.blocks)
      for (const e of (block.terminator?.edges ?? []) as Edge<any>[])
        if (e.args.some((x, i) => counted.has(e.block!.params[i] as AnyValue) && !counts(x)))
          refuse('arithmetic on data');
    for (const v of valuesOf(f, 'const'))
      if (v.value === NOTHING && !onlyCompared(v)) refuse('a value that is equal to nothing');
    for (const c of cursors) {
      const mine = (...kinds: string[]) => valuesOf(f, ...kinds).filter(v => v.on === c);
      if (mine('rewind', 'take').length && mine('seek', 'find').length)
        refuse('a cursor that is both looked up and read from end to end');
      if (mine('column').some(v => foundByHas(v))) refuse('a row found by its key and then read');
      if (mine('drop').length && (mine('next').length || cursors.some(o => o !== c && owner(o) === owner(c))))
        refuse('a list that loses rows while it is read');
      if (mine('seek', 'match').length && !looksUpOneKey(f, c)) refuse('a range of keys');
    }
  }
  /** SQLite's `has` also puts the cursor on the row. Bits and hash tables only know that it is there. */
  function foundByHas(column: AnyValue): boolean {
    const seen = new Set<unknown>();
    const work = [column.block!];
    for (const block of work) {
      if (seen.has(block)) continue;
      seen.add(block);
      for (const p of block.preds) {
        const t = p.terminator as AnyValue;
        if (t.attrs.on !== column.on || t.kind === 'match') work.push(p);
        else if (t.kind === 'has') return true;
      }
    }
    return false;
  }
  /** Every use, also behind block parameters, is a comparison. */
  function onlyCompared(v: AnyValue): boolean {
    const seen = new Set<AnyValue>();
    const work = [v];
    for (const x of work) {
      if (seen.has(x)) continue;
      seen.add(x);
      for (const u of x.uses as AnyValue[]) {
        if (u.kind === 'same' && u.own.includes(x)) continue;
        if (!u.op.terminator || u.own?.includes(x)) return false;
      }
      for (const b of f.blocks)
        for (const e of b.terminator?.edges ?? [])
          (e as Edge<any>).args.forEach((a, i) => {
            if (a === x) work.push(e.block!.params[i] as AnyValue);
          });
    }
    return true;
  }
}
