// The command line: npm run -s sqlite -w apps/sqlite -- <command>
//
//   fetch                          download, check, unpack and patch SQLite's source
//   build                          build SQLite with ctk-c (the other commands do it when needed)
//   run <file.dl | file.sql>       run rules or a query every way that works, and compare the rows
//     --data <file.sql>              statements that make the tables, also several times
//     --goal <predicate>             what the rules should answer: the last one's head, unless given
//     --show                         print the IR and the bytecode too
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { buildSQLite, fetchSQLite, openDatabase } from './build.ts';
import { lines, listing, mainOf, NotCompiled, NotSql, prepareCompiled, query, rules, toSql, Unread } from './index.ts';
import type { Database, Program, Statement } from './index.ts';

const {
  positionals: [command, file],
  values: options,
} = parseArgs({
  allowPositionals: true,
  options: {
    data: { type: 'string', multiple: true, default: [] },
    goal: { type: 'string' },
    show: { type: 'boolean', default: false },
  },
});
const log = (text: string) => {
  console.log(text);
};
/** npm runs a workspace's script in the workspace, and says where it was started. That is where the files are. */
const read = (path: string) => readFileSync(resolve(process.env.INIT_CWD ?? '.', path), 'utf8');

if (command === 'fetch') fetchSQLite({ log });
else if (command === 'build') log(buildSQLite({ log }).length + ' bytes');
else if (command === 'run' && file) {
  const db = openDatabase({ log });
  for (const data of options.data) db.exec(read(data));
  run(db, read(file), file.endsWith('.sql'));
  db.close();
} else {
  log('usage: fetch | build | run <file.dl | file.sql> [--data <file.sql>]... [--goal <predicate>] [--show]');
  process.exitCode = 2;
}

function run(db: Database, source: string, isSql: boolean): void {
  const ways: [string, () => Statement][] = [];
  const show = (program: Program, bytecode: string) => {
    if (options.show)
      log(
        '\n' +
          lines(mainOf(program))
            .map(l => l.text)
            .join('\n') +
          '\n\n' +
          bytecode +
          '\n',
      );
  };
  if (isSql) {
    const g = query(db, source);
    ways.push(
      ["SQLite's own plan", () => db.prepare(source)],
      [
        'its plan, improved',
        () => {
          show(g.get('vdbe'), listing(g.get('bytecode')));
          return db.prepare(g.get('bytecode'));
        },
      ],
      ['compiled', () => prepareCompiled(db, g.get('vdbe'))],
    );
  } else {
    const g = rules(db, source);
    if (options.goal) g.set('goal', options.goal);
    ways.push(
      [
        'as SQL',
        () =>
          db.prepare(toSql(g.get('program'), { goal: g.get('goal')!, columns: t => db.columnsOf(t).map(c => c.name) })),
      ],
      [
        'bytecode',
        () => {
          show(g.get('vdbe'), listing(g.get('bytecode')));
          return db.prepare(g.get('bytecode'));
        },
      ],
      ['compiled', () => prepareCompiled(db, g.get('kept'))],
    );
  }
  let first: { rows: number; sum: bigint } | undefined;
  let statement: Statement | undefined;
  for (const [name, prepare] of ways) {
    try {
      statement = prepare();
    } catch (e) {
      if (!(e instanceof Unread || e instanceof NotCompiled || e instanceof NotSql)) throw e;
      log(name.padEnd(20) + 'not this way: ' + e.message);
      continue;
    }
    const start = performance.now();
    const got = statement.drain();
    const half = performance.now();
    statement.drain();
    const end = performance.now();
    log(
      name.padEnd(20) +
        (half - start).toFixed(1).padStart(9) +
        ' ms, again ' +
        (end - half).toFixed(1).padStart(9) +
        ' ms' +
        (got.rows + ' rows').padStart(16),
    );
    if (first && (first.rows !== got.rows || first.sum !== got.sum)) throw Error('the rows are not the same');
    first ??= got;
    if (name === 'compiled' || name === ways.at(-1)![0])
      log(
        '\n' +
          [statement.columns, ...statement.rows().slice(0, 20)].map(r => r.join('\t')).join('\n') +
          (got.rows > 20 ? '\n...' : ''),
      );
    statement.finalize();
  }
}
