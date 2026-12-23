// A statement whose middle is compiled. SQLite's own bytecode reads the tables, hands out the rows, and holds the
// locks and the transaction. Between the two stands one Native operation, and at first the function it calls is the
// compiler:
//
//   read the tables, number their values      ctk_begin, ctk_take
//   Native: the compiler                      compile now, put the new function here instead, run this operation again
//   Native: the compiled program
//   hand out the rows                         ctk_give
//
// Compiling waits until the statement runs because then the number of different values is known, and with it whether
// a set of rows can be a set of bits.
import { loadConstant } from './assemble.ts';
import type { Operation, P4 } from './assemble.ts';
import { compile } from './compile.ts';
import type { Compiled, CompileOptions } from './compile.ts';
import type { Database, Function32, Statement } from './database.ts';
import { keyFirst } from './lower.ts';
import type { Access } from './lower.ts';
import { choose, needs } from './storage.ts';
import { allCursors, mainOf, metaOf, verify } from './vdbe.ts';
import type { Program } from './vdbe.ts';

/** For lower.ts when the program will be compiled. Compiled code groups rows itself, so it can look up by any key. */
export const anyKey: Access = (table, key, arity) => ({ table, order: keyFirst(key, arity), sorted: true });

export interface NativeOptions extends Pick<CompileOptions, 'bits' | 'passes'> {
  /** One row with the number of rows, in place of the rows. */
  readonly count?: boolean;
  /** Called after each compilation: the first run has one. */
  readonly onCompile?: (code: Compiled & { readonly distinct: number; readonly milliseconds: number }) => void;
}

const STATE = 1;
const ROW = 2; // registers

export function prepareCompiled(
  db: Database,
  program: Program,
  { count = false, bits, passes, onCompile }: NativeOptions = {},
): Statement {
  const f = mainOf(verify(program));
  choose(f, { distinct: 1, bits: bits ?? 1 }); // refuse now what cannot be compiled
  const { relations, constants } = f.get(needs);
  const columns = metaOf(f).columns;
  const ops: Operation[] = [];
  const emit = (op: string, p1 = 0, p2 = 0, p3 = 0, p4: P4 | null = null, note = '', p5 = 0) =>
    ops.push({ op, p1, p2, p3, p4, p5, note, from: null }) - 1;
  const call = (name: string, p1: number, p2: number, p5: number, note: string) =>
    emit('Native', p1, p2, STATE, { code: slotOf(name) }, note, p5);
  const slots: number[] = [];
  const shared = new Map<string, number>();
  function slot(run: Function32): number {
    const i = db.native(run);
    slots.push(i);
    return i;
  }
  function slotOf(name: string): number {
    if (!shared.has(name)) shared.set(name, slot(db.exports[name] as Function32));
    return shared.get(name)!;
  }

  // Tables: how each is read, and for an index that lacks a column, a second cursor on the table itself.
  let cursors = 0;
  const sources = relations.map(({ path, columns }) => {
    const read = path.index ? path : db.access(path.table, [], Math.max(...columns, 0) + 1);
    const at = cursors++;
    emit('OpenRead', at, 0, 0, read.index ? { index: read.index } : { table: read.table }, path.table);
    if (!read.index || columns.every(c => read.order.includes(c))) return { read, at, columns, beside: null };
    emit('OpenRead', cursors, 0, 0, { table: path.table }, path.table);
    return { read, at, columns, beside: { read: db.access(path.table, [], 1), at: cursors++ } };
  });
  // The compiled part has at most two relations of its own for each cursor, and one for the answer.
  call('ctk_begin', relations.length + 2 + 2 * f.get(allCursors).length, 0, 0, 'an empty state');
  sources.forEach(({ read, at, columns, beside }, i) => {
    const top = emit('Rewind', at, 0, 0, null, read.table);
    const loop = ops.length;
    if (beside) emit('DeferredSeek', at, 0, beside.at, null, read.table);
    columns.forEach((column, k) => {
      const direct = read.order.includes(column) || column < 0;
      const { read: from, at: cursor } = direct || !beside ? { read, at } : beside;
      const info = from.columns?.[column];
      const note = read.table + '.' + (info?.name ?? 'rowid');
      const rowid = column < 0 || (!from.index && column === from.rowid);
      if (rowid && !from.index) emit('Rowid', cursor, ROW + k, 0, null, note);
      else emit('Column', cursor, from.order.indexOf(column), ROW + k, null, note);
      if (info?.affinity === 'E') emit('RealAffinity', ROW + k);
    });
    call('ctk_take', ROW, i, columns.length, 'a row in');
    emit('Next', at, loop, 0, null, read.table);
    ops[top].p2 = ops.length;
  });
  for (const x of constants) {
    ops.push(loadConstant(x, ROW));
    call('ctk_take', ROW, relations.length, 1, 'a constant in');
  }

  let compiled: number | undefined;
  const compiler = slot((statement, address) => {
    const distinct = db.int(db.exports.ctk_frame(statement, address));
    const start = performance.now();
    const code = compile(f, { distinct, again: compiler, bits, passes });
    const { run } = new WebAssembly.Instance(new WebAssembly.Module(code.bytes), { sqlite: db.exports as never })
      .exports;
    if (compiled !== undefined) db.release(compiled);
    db.exports.ctk_patch(statement, address, (compiled = db.native(run as Function32)));
    onCompile?.({ ...code, distinct, milliseconds: performance.now() - start });
    return address;
  });
  emit('Native', 0, 0, STATE, { code: compiler }, 'the compiled part');

  if (count) {
    call('ctk_count', ROW, 0, 0, 'how many rows');
    emit('ResultRow', ROW, 1);
  } else {
    const give = call('ctk_give', ROW, 0, 0, 'a row out');
    emit('ResultRow', ROW, columns.length);
    emit('Goto', 0, give);
    ops[give].p2 = ops.length + 1; // Native's p2 is the address itself, and Init comes first
  }
  emit('Halt');

  const width = Math.max(1, columns.length, ...relations.map(r => r.columns.length));
  const statement = db.prepare({ ops, registers: ROW + width, cursors, columns: count ? ['count'] : columns });
  statement.onFinalize(() => {
    for (const i of compiled === undefined ? slots : [...slots, compiled]) db.release(i);
  });
  return statement;
}
