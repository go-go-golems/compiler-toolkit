// SQLite in this process, in memory: the usual calls, and three more. `prepare` also takes a program (assemble.ts),
// `decode` returns the program of any statement (lift.ts reads it), and `native` gives a function a number that a
// Native operation can call it by (native.ts).
import { mid } from '@go-go-golems/ctk-mid';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { JUMPS } from './assemble.ts';
import type { Bytecode, P4 } from './assemble.ts';
import { identity } from './lower.ts';
import type { Access } from './lower.ts';
import type { Decoded } from './lift.ts';
import type { Column, Path } from './vdbe.ts';

/** A result value, as SQLite has it: an integer, a real, a text, a blob or NULL. */
export type Value = bigint | number | string | Uint8Array | null;
export type Function32 = (statement: number, address: number) => number;

interface Exports {
  readonly memory: WebAssembly.Memory;
  readonly __indirect_function_table: WebAssembly.Table;
  malloc(bytes: number): number;
  free(p: number): void;
  sqlite3_open(name: number, out: number): number;
  sqlite3_close(db: number): number;
  sqlite3_exec(db: number, sql: number, each: number, context: number, message: number): number;
  sqlite3_prepare_v2(db: number, sql: number, bytes: number, out: number, tail: number): number;
  sqlite3_step(statement: number): number;
  sqlite3_reset(statement: number): number;
  sqlite3_finalize(statement: number): number;
  sqlite3_errmsg(db: number): number;
  sqlite3_column_count(statement: number): number;
  sqlite3_column_name(statement: number, column: number): number;
  sqlite3_column_type(statement: number, column: number): number;
  sqlite3_column_int64(statement: number, column: number): bigint;
  sqlite3_column_double(statement: number, column: number): number;
  sqlite3_column_text(statement: number, column: number): number;
  sqlite3_column_blob(statement: number, column: number): number;
  sqlite3_column_bytes(statement: number, column: number): number;
  ctk_prepare(
    db: number,
    ops: number,
    count: number,
    text: number,
    registers: number,
    cursors: number,
    columns: number,
    names: number,
    title: number,
  ): number;
  ctk_program(statement: number, out: number, most: number): number;
  ctk_p4text(statement: number, address: number): number;
  ctk_opname(op: number): number;
  ctk_opjumps(op: number): number;
  ctk_patch(statement: number, address: number, slot: number): void;
  ctk_frame(statement: number, address: number): number;
  ctk_drain(statement: number, sum: number): number;
  readonly [name: string]: unknown;
}
const ROW = 100;
const DONE = 101;
const P4_WORDS = { none: 0, int: 1, key: 2, index: 3, table: 4, text: 5, code: 6 };
const WORDS = 7;
const quote = (text: string) => "'" + text.replaceAll("'", "''") + "'";

export interface Options {
  /** Fills the bytes with random numbers. */
  readonly random?: (bytes: Uint8Array<ArrayBuffer>) => void;
  /** Milliseconds since 1970. */
  readonly now?: () => number;
}

export class Database {
  readonly exports: Exports;
  readonly #db: number;
  readonly #scratch: number;
  readonly #names: (string | null)[] = [];
  readonly #codes = new Map<string, number>();
  /** Places in the function table that can be used again. */
  readonly #free: number[] = [];
  /** An error that JavaScript code threw while SQLite was running. */
  #thrown: unknown;

  /** An empty database. `module` is what build.ts makes. */
  constructor(
    module: WebAssembly.Module,
    {
      random = bytes => {
        crypto.getRandomValues(bytes);
      },
      now = Date.now,
    }: Options = {},
  ) {
    const host = { now, random: (at: number, n: number) => random(this.#bytes().subarray(at, at + n)) };
    // The imports are called as soon as SQLite starts, and by then the exports are there.
    this.exports = new WebAssembly.Instance(module, { host }).exports as unknown as Exports;
    const x = this.exports;
    this.#scratch = x.malloc(8);
    const name = this.#put(':memory:');
    if (x.sqlite3_open(name, this.#scratch)) throw Error('SQLite did not start');
    x.free(name);
    this.#db = this.int(this.#scratch);
    for (let op = 0, text: string | null; (text = this.#text(x.ctk_opname(op))) !== null; op++) {
      this.#names.push(text);
      this.#codes.set(text, op);
    }
    for (const op of JUMPS)
      if (!this.#codes.has(op) || !x.ctk_opjumps(this.#codes.get(op)!))
        throw Error(op + ' is no jump in this build of SQLite');
  }

  // ---------------------------------------------------------------- memory
  #bytes(): Uint8Array<ArrayBuffer> {
    return new Uint8Array(this.exports.memory.buffer as ArrayBuffer);
  }
  /** A 32-bit number in SQLite's memory. */
  int(at: number): number {
    return new DataView(this.exports.memory.buffer).getInt32(at, true);
  }
  #text(at: number, length?: number): string | null {
    if (!at) return null;
    const bytes = this.#bytes();
    const end = length === undefined ? bytes.indexOf(0, at) : at + length;
    return new TextDecoder().decode(bytes.slice(at, end));
  }
  /** Copy to SQLite's memory. The caller frees it. */
  #put(data: string | Uint8Array): number {
    const bytes = typeof data === 'string' ? new TextEncoder().encode(data + '\0') : data;
    const at = this.exports.malloc(bytes.length || 1);
    this.#bytes().set(bytes, at);
    return at;
  }
  #error(): Error {
    return Error(this.#text(this.exports.sqlite3_errmsg(this.#db))!);
  }
  /** Why a statement ended early: what JavaScript code threw, or SQLite's message. */
  #failure(): unknown {
    const error = this.#thrown ?? this.#error();
    this.#thrown = undefined;
    return error;
  }

  // ---------------------------------------------------------------- SQL
  /** Run statements for their effect. */
  exec(sql: string): this {
    const text = this.#put(sql);
    const failed = this.exports.sqlite3_exec(this.#db, text, 0, 0, 0);
    this.exports.free(text);
    if (failed) throw this.#error();
    return this;
  }
  /** All rows of one statement. */
  all(sql: string): Value[][] {
    const statement = this.prepare(sql);
    try {
      return statement.rows();
    } finally {
      statement.finalize();
    }
  }

  /** A statement from SQL, or from a program for SQLite's virtual machine. */
  prepare(source: string | Bytecode, title = '-- a program from apps/sqlite'): Statement {
    return new Statement(
      this,
      typeof source === 'string' ? this.#prepareSql(source) : this.#prepareProgram(source, title),
    );
  }
  #prepareSql(sql: string): number {
    const text = this.#put(sql);
    const failed = this.exports.sqlite3_prepare_v2(this.#db, text, -1, this.#scratch, 0);
    this.exports.free(text);
    if (failed) throw this.#error();
    const statement = this.int(this.#scratch);
    if (!statement) throw Error('no statement in ' + JSON.stringify(sql));
    return statement;
  }
  #prepareProgram({ ops, registers, cursors, columns }: Bytecode, title: string): number {
    let texts = '';
    const offset = (text: string) => {
      const at = new TextEncoder().encode(texts).length;
      texts += text + '\0';
      return at;
    };
    const fourth = (p: P4 | null): [number, number] =>
      p === null
        ? [P4_WORDS.none, 0]
        : 'int' in p
          ? [P4_WORDS.int, p.int]
          : 'key' in p
            ? [P4_WORDS.key, p.key]
            : 'index' in p
              ? [P4_WORDS.index, offset(p.index)]
              : 'table' in p
                ? [P4_WORDS.table, offset(p.table)]
                : 'text' in p
                  ? [P4_WORDS.text, offset(p.text)]
                  : 'code' in p
                    ? [P4_WORDS.code, p.code]
                    : unknown('a fourth operand that only SQLite can write');
    const words = new Int32Array(
      ops.flatMap(o => [
        this.#codes.get(o.op) ?? unknown('no operation ' + o.op),
        o.p1,
        o.p2,
        o.p3,
        ...fourth(o.p4),
        o.p5,
      ]),
    );
    const program = this.#put(new Uint8Array(words.buffer));
    const text = this.#put(texts);
    const names = this.#put(columns.join('\0'));
    const sql = this.#put(title);
    const statement = this.exports.ctk_prepare(
      this.#db,
      program,
      ops.length,
      text,
      registers,
      cursors,
      columns.length,
      names,
      sql,
    );
    for (const p of [program, text, names, sql]) this.exports.free(p);
    if (!statement) throw this.#error();
    return statement;
  }

  /** The program of a statement, whoever wrote it. */
  decode(statement: Statement): Decoded {
    const x = this.exports;
    const count = x.ctk_program(statement.handle, 0, 0);
    const at = x.malloc(count * WORDS * 4);
    x.ctk_program(statement.handle, at, count);
    const words = new Int32Array(x.memory.buffer, at, count * WORDS).slice();
    x.free(at);
    const fourth = (kind: number, value: number, i: number): P4 | null =>
      kind === P4_WORDS.none
        ? null
        : kind === P4_WORDS.int
          ? { int: value }
          : kind === P4_WORDS.key
            ? { key: value }
            : kind === P4_WORDS.text
              ? { text: this.#text(x.ctk_p4text(statement.handle, i))! }
              : { other: true };
    const ops = identity(count).map(i => {
      const [op, p1, p2, p3, kind, value, p5] = words.subarray(i * WORDS, (i + 1) * WORDS);
      return { op: this.#names[op]!, p1, p2, p3, p4: fourth(kind, value, i), p5, jump: x.ctk_opjumps(op) !== 0 };
    });
    const roots = new Map(
      this.all("SELECT rootpage, type, name, tbl_name FROM main.sqlite_schema WHERE type IN ('table', 'index')").map(
        ([page, type, name, table]) => [
          Number(page),
          { index: type === 'index' ? String(name) : null, table: String(table) },
        ],
      ),
    );
    const root = (page: number): Path | undefined => {
      const entry = roots.get(page);
      const table = entry && this.#describe(entry.table);
      if (!table) return undefined;
      const { rowid, columns, own } = table;
      if (entry.index === null) return own.plain ? { ...own.path, rowid, columns } : undefined;
      const index = table.indexes.find(i => i.path.index === entry.index);
      return index?.plain ? index.path : undefined;
    };
    return { ops, columns: statement.columns, root };
  }

  // ---------------------------------------------------------------- the schema
  /** A table and its indexes. `plain` ones hold every row, sorted by columns that are compared as they are. */
  #describe(name: string) {
    const table = quote(name);
    const info = this.all(
      `SELECT name, type, pk, "notnull", hidden FROM pragma_table_xinfo(${table}, 'main') ORDER BY cid`,
    );
    const [listed] = this.all(`SELECT type, wr FROM pragma_table_list(${table}) WHERE schema = 'main'`);
    // A view, a virtual table or a generated column.
    if (!listed || listed[0] !== 'table' || info.some(c => c[4])) return undefined;
    const clustered = Boolean(listed[1]);
    const keys = info.filter(c => c[2]);
    const rowid =
      !clustered && keys.length === 1 && /^integer$/i.test(String(keys[0][1])) ? info.indexOf(keys[0]) : undefined;
    const columns: Column[] = info.map(([column, type, pk, notNull], i) => ({
      name: String(column),
      affinity: affinityOf(String(type)),
      notNull: Boolean(notNull) || i === rowid || (clustered && Boolean(pk)),
    }));
    const indexes = this.all(`SELECT name, origin, partial FROM pragma_index_list(${table}, 'main') ORDER BY seq`).map(
      ([index, origin, partial]) => {
        const parts = this.all(
          `SELECT cid, coll, key FROM pragma_index_xinfo(${quote(String(index))}, 'main') ORDER BY seqno`,
        );
        // -1 is the rowid, -2 an expression.
        const order = parts.map(([cid]) => (cid === -1n ? (rowid ?? -1) : Number(cid)));
        const plain =
          !partial && parts.every(([cid, collation, key]) => cid !== -2n && (!key || collation === 'BINARY'));
        return {
          primary: origin === 'pk',
          plain,
          path: { table: name, index: String(index), order, sorted: true, columns } satisfies Path,
        };
      },
    );
    const primary = clustered ? indexes.find(i => i.primary)! : null;
    const own = primary
      ? { plain: primary.plain, path: { ...primary.path, index: undefined, sorted: primary.plain } satisfies Path }
      : {
          plain: true,
          path: {
            table: name,
            order: [...identity(columns.length), ...(rowid === undefined ? [-1] : [])],
            sorted: false,
            rowid,
            columns,
          } satisfies Path,
        };
    return { rowid, columns, indexes, own };
  }
  /** A table's columns, in order. */
  columnsOf(table: string): readonly Column[] {
    return this.#describe(table)?.columns ?? unknown('no such table: ' + table);
  }

  /**
   * How lower.ts can read a table: by an index that has all the columns it needs and starts with the key, if there is
   * one.
   */
  readonly access: Access = (name, key, arity) => {
    const table =
      this.#describe(name) ??
      unknown('no such table: ' + name + ' (a view, a virtual table or a table with generated columns is not read)');
    if (table.columns.length < arity)
      throw Error(name + ' has ' + table.columns.length + ' columns, and the rules use ' + arity);
    const leads = ({ order }: Path) =>
      key.every(k => {
        const at = order.indexOf(k);
        return at >= 0 && at < key.length;
      });
    const covers = ({ order }: Path) => identity(arity).every(column => order.includes(column));
    if (!key.length || (table.own.path.sorted && leads(table.own.path))) return table.own.path;
    return table.indexes.find(i => i.plain && leads(i.path) && covers(i.path))?.path ?? table.own.path;
  };

  // ---------------------------------------------------------------- functions for Native operations
  /**
   * Give a function a number that Native operations call it by. An error it throws ends the statement and comes out of
   * `rows`. Pass the number to `release` when no statement uses it any more.
   */
  native(f: Function32): number {
    const table = this.exports.__indirect_function_table;
    const slot = this.#free.pop() ?? table.grow(1);
    const guarded: Function32 = (statement, address) => {
      try {
        return f(statement, address);
      } catch (e) {
        this.#thrown = e;
        return -1;
      }
    };
    // The table takes functions of WebAssembly modules only.
    try {
      table.set(slot, f);
    } catch {
      table.set(slot, viaModule(guarded));
    }
    return slot;
  }
  release(slot: number): void {
    this.exports.__indirect_function_table.set(slot, null);
    this.#free.push(slot);
  }

  // ---------------------------------------------------------------- what Statement needs
  /** Run a statement and look at each row. */
  run(handle: number, each: () => void): void {
    const x = this.exports;
    let result: number;
    while ((result = x.sqlite3_step(handle)) === ROW) each();
    x.sqlite3_reset(handle); // SQLite has the statement's message only after this
    if (result !== DONE) throw this.#failure();
  }
  value(handle: number, i: number): Value {
    const x = this.exports;
    switch (x.sqlite3_column_type(handle, i)) {
      case 1:
        return x.sqlite3_column_int64(handle, i);
      case 2:
        return x.sqlite3_column_double(handle, i);
      case 3: {
        const at = x.sqlite3_column_text(handle, i);
        return this.#text(at, x.sqlite3_column_bytes(handle, i));
      }
      case 4: {
        const at = x.sqlite3_column_blob(handle, i);
        return this.#bytes().slice(at, at + x.sqlite3_column_bytes(handle, i));
      }
      default:
        return null;
    }
  }
  namesOf(handle: number): string[] {
    return identity(this.exports.sqlite3_column_count(handle)).map(i =>
      this.#text(this.exports.sqlite3_column_name(handle, i))!,
    );
  }
  drain(handle: number): { readonly rows: number; readonly sum: bigint } {
    const rows = this.exports.ctk_drain(handle, this.#scratch);
    if (rows < 0) throw this.#failure();
    return { rows, sum: new DataView(this.exports.memory.buffer).getBigUint64(this.#scratch, true) };
  }

  /** Every statement has to be finalized first. */
  close(): void {
    if (this.exports.sqlite3_close(this.#db)) throw this.#error();
  }
}

/** A prepared statement. It can run again and again, until it is finalized. */
export class Statement {
  readonly handle: number;
  readonly columns: readonly string[];
  readonly #db: Database;
  readonly #atEnd: (() => void)[] = [];
  constructor(db: Database, handle: number) {
    this.#db = db;
    this.handle = handle;
    this.columns = db.namesOf(handle);
  }
  /** Run it and return the rows. */
  rows(): Value[][] {
    const rows: Value[][] = [];
    this.#db.run(this.handle, () => {
      rows.push(this.columns.map((_, i) => this.#db.value(this.handle, i)));
    });
    return rows;
  }
  /** Run it and return how many rows there are, with a checksum that does not depend on their order. */
  drain(): { readonly rows: number; readonly sum: bigint } {
    return this.#db.drain(this.handle);
  }
  onFinalize(run: () => void): void {
    this.#atEnd.push(run);
  }
  finalize(): void {
    this.#db.exports.sqlite3_finalize(this.handle);
    for (const run of this.#atEnd.splice(0)) run();
  }
}

function unknown(why: string): never {
  throw Error(why);
}

/** The type a column prefers, from the type it is declared with (sqlite.org/datatype3.html, section 3.1). */
function affinityOf(type: string): string {
  if (/int/i.test(type)) return 'D';
  if (/char|clob|text/i.test(type)) return 'B';
  if (/blob/i.test(type) || !type) return 'A';
  return /real|floa|doub/i.test(type) ? 'E' : 'C';
}

// A JavaScript function gets into a function table through a module that imports it and exports it again.
let adapter: WebAssembly.Module | undefined;
function viaModule(f: Function32): Function32 {
  if (!adapter) {
    const m = mid.program();
    m.exportFunction('f', m.importFunction('js', 'f', ['i32', 'i32'], ['i32']));
    adapter = new WebAssembly.Module(wasmBinary(m.finish()) as Uint8Array<ArrayBuffer>);
  }
  return new WebAssembly.Instance(adapter, { js: { f } }).exports['f'] as Function32;
}
