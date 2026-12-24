import { tk } from '@go-go-golems/compiler-toolkit';
import { datalog } from '@go-go-golems/ctk-datalog';
import type { Schema } from '@go-go-golems/ctk-datalog';
import { assemble } from './assemble.ts';
import type { Database } from './database.ts';
import { lift } from './lift.ts';
import { agendaFirst, lower } from './lower.ts';
import type { Access } from './lower.ts';
import { anyKey } from './native.ts';
import { improve, tidy } from './passes.ts';

export { assemble, listing } from './assemble.ts';
export type { Bytecode, Operation, P4 } from './assemble.ts';
export { compile } from './compile.ts';
export type { Compiled, CompileOptions } from './compile.ts';
export { Database, Statement } from './database.ts';
export type { Function32, Options, Value } from './database.ts';
export { lift, Unread } from './lift.ts';
export type { Decoded } from './lift.ts';
export { agendaFirst, dropColumns, lower } from './lower.ts';
export type { Access, LowerOptions } from './lower.ts';
export { Model, run } from './model.ts';
export { anyKey, prepareCompiled } from './native.ts';
export type { NativeOptions } from './native.ts';
export { dropChecks, improve, joinBlocks, openOnce, packLate, readInPlace, tidy } from './passes.ts';
export { NotSql, toSql } from './sql.ts';
export { choose, needs, NotCompiled } from './storage.ts';
export { allCursors, lines, mainOf, metaOf, NOTHING, vdbe, verify } from './vdbe.ts';
export type {
  Column,
  Cursor,
  ListCursor,
  Machine,
  Path,
  Program,
  Row,
  Scalar,
  SetCursor,
  TableCursor,
} from './vdbe.ts';

/**
 * Datalog rules over the tables of a database: apps/datalog's stages, with the IR and SQLite's bytecode behind them.
 * `db.prepare(g.get('bytecode'))` runs it in SQLite's interpreter, `prepareCompiled(db, g.get('kept'))` as WebAssembly.
 */
export function rules(db: Pick<Database, 'access'>, source: string, inputs?: (schema: Schema) => void) {
  const graph = datalog
    .compiler(source, inputs)
    .set('strategy', agendaFirst)
    .node('goal', ['bound'], bound => bound.rules.at(-1)?.head.predicate.name)
    .node('access', (): Access => db.access)
    .node('passes', () => tidy)
    .node('vdbe', ['program', 'goal', 'access', 'passes'], (program, goal, access, passes) =>
      lower(program, { goal, access }).apply(passes),
    )
    .node('bytecode', ['vdbe'], assemble)
    .node('kept', ['program', 'goal', 'passes'], (program, goal, passes) =>
      lower(program, { goal, access: anyKey, keep: true }).apply(passes),
    )
    .doc({ summary: "Compile positive Datalog over a database's tables to SQLite's bytecode or to WebAssembly." });
  const stages = graph.stages();
  stages.get('goal').doc({ summary: "The predicate to answer. The last rule's, unless it is set." });
  stages.get('access').doc({ summary: 'How each table can be read. Set it again after a change of the schema.' });
  stages.get('passes').doc({ summary: 'Passes over the vdbe IR.' });
  stages.get('vdbe').output('IR').doc({ summary: 'Loops over cursors that use the indexes of the database.' });
  stages.get('bytecode').output('Bytecode').doc({ summary: "Operations for SQLite's virtual machine." });
  stages
    .get('kept')
    .output('IR to compile')
    .doc({ summary: 'The same loops, free to look up by any key, with the answer left in a set.' });
  return graph;
}

/**
 * SQL, by way of the program that SQLite's planner makes of it. `lifted` throws Unread for a plan that uses operations
 * outside the IR. `vdbe` can be sent back (`bytecode`) or compiled (`prepareCompiled`).
 */
export function query(db: Database, sql: string) {
  const graph = tk
    .graph('SQL')
    .doc({ summary: "Read SQLite's plan for a statement into the vdbe IR, improve it, and write it back." })
    .node('sql', () => sql)
    .node('decoded', ['sql'], text => {
      const statement = db.prepare(text);
      try {
        return db.decode(statement);
      } finally {
        statement.finalize();
      }
    })
    .node('lifted', ['decoded'], lift)
    .node('passes', () => improve)
    .node('vdbe', ['lifted', 'passes'], (lifted, passes) => lifted.clone().apply(passes))
    .node('bytecode', ['vdbe'], assemble);
  const stages = graph.stages();
  stages.get('sql').doc({ summary: 'One statement that reads.' });
  stages
    .get('decoded')
    .output("SQLite's program")
    .doc({ summary: 'The operations of the prepared statement, by address.' });
  stages
    .get('lifted')
    .output('IR as read')
    .doc({ summary: 'Registers as values, coroutines and subroutines followed.' });
  stages.get('passes').doc({ summary: 'Passes over the vdbe IR.' });
  stages.get('vdbe').output('IR').doc({ summary: 'The plan after the passes.' });
  stages.get('bytecode').output('Bytecode').doc({ summary: "Operations for SQLite's virtual machine." });
  return graph;
}
