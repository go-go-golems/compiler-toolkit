import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { bindings, callback, handle } from './node-foreign.ts';

/** Evaluate in a fresh session after installing the module. Saved images
 * retain these definitions, so restoration only reattaches the native code. */
export const sqliteSource = readFileSync(new URL('foreign/sqlite.lisp', import.meta.url), 'utf8');

/** Directory containing the reviewed SQLite 3.54.1 sqlite3.c and sqlite3.h. */
export function sqlite(directory: string) {
  const path = resolve(directory);
  const db = handle('sqlite3', 'CLOSE-DATABASE', 'close_database');
  return bindings('CTK-SQLITE')
    .source(readFileSync(new URL('foreign/sqlite.c', import.meta.url), 'utf8'))
    .bind('OPEN-DATABASE', 'open_database', f => f.returns(db).errors())
    .bind('EXECUTE-SQL', 'execute_sql', f => f.takes(db, 'text', callback('strings', 'strings'))
      .returns('i32').errors().doc({ summary: 'Deliver a copied values vector and labels vector for each SQLite row.' }))
    .plan('-I', path, '-DSQLITE_TEMP_STORE=3', '-DSQLITE_OMIT_LOAD_EXTENSION', join(path, 'sqlite3.c'), '-lm', '-pthread');
}
