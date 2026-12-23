// Who can end up calling whom inside SQLite? The table is read from the module that answers the question: one row for
// each function that contains a call to another. Then questions about it, each in every way that works, with times.
import { decode } from '@go-go-golems/ctk-wasm';
import { buildSQLite, openDatabase } from '../src/build.ts';
import { NotSql, prepareCompiled, query, rules, toSql } from '../src/index.ts';
import type { Statement } from '../src/index.ts';

const db = openDatabase({ log: console.log });
const module = decode(buildSQLite());
const imports = module.imports.filter(i => i.desc.kind === 'func').length;
const used = new Set<string>();
const names = new Map(
  [...module.names].map(([i, name]) => {
    // two C files can have a static function of the same name
    const unique = used.has(name) ? name + '#' + i : name;
    used.add(unique);
    return [i, unique];
  }),
);
const calls = module.codes.flatMap(({ body }, i) =>
  [...new Set(body.filter(o => o.op === 'call').map(o => o.x!))].map(to => [names.get(i + imports), names.get(to)]),
);
db.exec(
  'CREATE TABLE call(caller TEXT, callee TEXT, PRIMARY KEY(caller, callee)) WITHOUT ROWID;' +
    'INSERT INTO call VALUES ' +
    calls.map(([a, b]) => `('${a}', '${b}')`).join(),
);
console.log(calls.length + ' calls between ' + module.codes.length + ' functions\n');

/** The shortest of several runs. The first one makes the code, so it counts only if it takes long anyway. */
function best(statement: Statement) {
  const times: number[] = [];
  const begin = performance.now();
  const rows = statement.drain();
  const first = performance.now() - begin;
  if (first > 2000) times.push(first);
  else
    while (times.length < 3 || (performance.now() < begin + 2000 && times.length < 50)) {
      const start = performance.now();
      statement.drain();
      times.push(performance.now() - start);
    }
  statement.finalize();
  return { ...rows, time: Math.min(...times) };
}
function compare(title: string, ways: Record<string, () => Statement>): void {
  console.log(title);
  let sum: bigint | undefined;
  for (const [way, prepare] of Object.entries(ways)) {
    let statement: Statement;
    try {
      statement = prepare();
    } catch (e) {
      if (!(e instanceof NotSql)) throw e;
      console.log('  ' + way.padEnd(32) + 'not one statement');
      continue;
    }
    const got = best(statement);
    sum ??= got.sum;
    if (sum !== got.sum) throw Error('the rows are not the same');
    console.log('  ' + way.padEnd(32) + got.time.toFixed(1).padStart(9) + ' ms' + (got.rows + ' rows').padStart(16));
  }
  console.log();
}
const byRules = (title: string, source: string) => {
  const g = rules(db, source);
  compare(title, {
    "SQLite's SQL": () =>
      db.prepare(toSql(g.get('program'), { goal: g.get('goal')!, columns: t => db.columnsOf(t).map(c => c.name) })),
    'the rules as bytecode': () => db.prepare(g.get('bytecode')),
    compiled: () =>
      prepareCompiled(db, g.get('kept'), {
        onCompile: c => {
          console.log(
            '  compiled in ' +
              c.milliseconds.toFixed(0) +
              ' ms for ' +
              c.distinct +
              ' different values: ' +
              c.bytes.length +
              ' bytes',
          );
        },
      }),
  });
};
const bySql = (title: string, text: string) => {
  const g = query(db, text);
  compare(title, {
    "SQLite's plan": () => db.prepare(text),
    'its plan, improved': () => db.prepare(g.get('bytecode')),
    'its plan, compiled': () => prepareCompiled(db, g.get('vdbe')),
  });
};

byRules(
  'Which function can end up running which other one?',
  'reach(X, Y) :- call(X, Y). reach(X, Z) :- reach(X, Y), call(Y, Z).',
);
byRules(
  'The same, by joining what was found with itself',
  'reach(X, Y) :- call(X, Y). reach(X, Z) :- reach(X, Y), reach(Y, Z).',
);
byRules(
  'What can run when somebody calls sqlite3_prepare_v2?',
  'run(Y) :- call(sqlite3_prepare_v2, Y). run(Z) :- run(Y), call(Y, Z).',
);
bySql(
  'How many chains of four calls are there?',
  `SELECT count(*) FROM call a JOIN call b ON b.caller = a.callee
  JOIN call c ON c.caller = b.callee JOIN call d ON d.caller = c.callee`,
);
bySql(
  'Which two functions call the same one?',
  'SELECT DISTINCT a.caller, b.caller FROM call a JOIN call b ON a.callee = b.callee',
);
db.close();
