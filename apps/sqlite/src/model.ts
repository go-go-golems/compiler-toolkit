// Enough of SQLite's B-trees to run the IR in JavaScript. A program can be tried, traced and compared without SQLite.
import { allCursors, mainOf, metaOf, owner } from './vdbe.ts';
import type { Cursor, Machine, Position, Program, Row, Scalar } from './vdbe.ts';

// SQLite sorts NULL first, then numbers, then text by its bytes.
const rank = (x: Scalar) => (typeof x === 'string' ? 2 : typeof x === 'bigint' ? 1 : 0);
function order(a: Scalar, b: Scalar): number {
  return rank(a) - rank(b) || (a === b ? 0 : (a as bigint) < (b as bigint) ? -1 : 1);
}
/** The row against a key that may be shorter: how their common columns compare. */
function compare(row: Row, key: Row): number {
  for (let i = 0; i < key.length; i++) {
    const c = order(row[i], key[i]);
    if (c) return c;
  }
  return 0;
}

class Tree {
  readonly sorted: boolean;
  readonly rows: Row[];
  constructor(sorted: boolean, rows: Row[] = []) {
    this.sorted = sorted;
    this.rows = sorted ? rows.sort(compare) : rows;
  }
  /** The position of the first row that is not before the key. */
  from(key: Row): number {
    let low = 0;
    let high = this.rows.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (compare(this.rows[mid], key) < 0) low = mid + 1;
      else high = mid;
    }
    return low;
  }
}

class Place implements Position {
  readonly tree: Tree;
  row: Row = [];
  #at = 0;
  #taken = 0;
  constructor(tree: Tree) {
    this.tree = tree;
  }
  #go(at: number): boolean {
    this.#at = at;
    if (at >= this.tree.rows.length) return false;
    this.row = this.tree.rows[at];
    return true;
  }
  rewind() {
    return this.#go(0);
  }
  // A set can have grown before this row, so its place is looked up again.
  next() {
    return this.#go(this.tree.sorted ? this.tree.from(this.row) + 1 : this.#at + 1);
  }
  take() {
    return this.#go(this.#taken) && ++this.#taken > 0;
  }
  seek(key: Row) {
    return this.#go(this.tree.from(key));
  }
  match(key: Row) {
    return !compare(this.row, key);
  }
  has(key: Row) {
    return this.seek(key) && this.match(key);
  }
  find(rowid: Scalar) {
    const at = this.tree.rows.findIndex(r => r.at(-1) === rowid);
    return at >= 0 && this.#go(at);
  }
  insert(row: Row) {
    const { rows, sorted } = this.tree;
    if (!sorted) {
      rows.push(row);
      return;
    }
    const at = this.tree.from(row);
    if (!rows[at] || compare(rows[at], row)) rows.splice(at, 0, row);
  }
  drop() {
    this.tree.rows.shift();
    this.#at--;
  }
}

/** Tables by name, each row in the table's own column order. `rows` collects what the program hands out. */
export class Model implements Machine {
  readonly rows: Row[] = [];
  readonly fuel = 1e8;
  readonly #tables: Readonly<Record<string, readonly Row[]>>;
  readonly #places = new Map<Cursor, Place>();
  constructor(tables: Readonly<Record<string, readonly Row[]>> = {}) {
    this.#tables = tables;
  }
  open(c: Cursor): void {
    const shared = c.shares && this.#places.get(owner(c))!.tree;
    const tree =
      shared ??
      (c.kind === 'table'
        ? new Tree(
            c.sorted,
            this.#tables[c.table].map(row => c.order.map(i => row[i])),
          )
        : new Tree(c.kind === 'set'));
    this.#places.set(c, new Place(tree));
  }
  at(c: Cursor): Position {
    const place = this.#places.get(c);
    if (!place) throw Error(c.name + ' is not open');
    return place;
  }
  emit(row: Row): void {
    this.rows.push(row);
  }
}

/** Run a program over tables given by name. Its rows, or those of the set that holds its answer. */
export function run(program: Program, tables: Readonly<Record<string, readonly Row[]>>): readonly Row[] {
  const model = new Model(tables);
  const f = mainOf(program);
  const answer = f.get(allCursors).find(c => c.id === metaOf(f).answer);
  program.run('main', [], model);
  if (answer)
    for (let at = model.at(answer), more = at.rewind(); more; more = at.next())
      model.emit(answer.order.map((_, column) => at.row[answer.order.indexOf(column)]));
  return model.rows;
}
