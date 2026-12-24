// One question at every level: rules, loops, SQLite's bytecode, WebAssembly. The answer is the same twelve pairs.
import { openDatabase } from '../src/build.ts';
import { lines, listing, mainOf, prepareCompiled, query, rules } from '../src/index.ts';

const db = openDatabase({ log: console.log }).exec(`
  CREATE TABLE link(a, b, PRIMARY KEY(a, b)) WITHOUT ROWID;
  INSERT INTO link VALUES ('a', 'b'), ('b', 'c'), ('c', 'a'), ('c', 'd');
`);
const show = (title: string, text: string) => console.log('\n' + title + '\n\n' + text);
const pairs = (rows: readonly (readonly unknown[])[]) =>
  rows
    .map(r => r.join(''))
    .sort()
    .join(' ');

const reach = rules(
  db,
  `
  reach(X, Y) :- link(X, Y).
  reach(X, Z) :- reach(X, Y), link(Y, Z).
`,
);
show(
  'The rules as loops over cursors',
  lines(mainOf(reach.get('vdbe')))
    .map(l => l.text)
    .join('\n'),
);
show("The loops as SQLite's operations", listing(reach.get('bytecode')));

const statement = db.prepare(reach.get('bytecode'));
show('Run by SQLite', pairs(statement.rows()));
statement.finalize();

const compiled = prepareCompiled(db, reach.get('kept'), {
  onCompile: ({ bytes, distinct, milliseconds }) =>
    console.log(
      '\ncompiled for ' +
        distinct +
        ' different values in ' +
        milliseconds.toFixed(0) +
        ' ms: ' +
        bytes.length +
        ' bytes',
    ),
});
show('Run as WebAssembly, by the same SQLite', pairs(compiled.rows()));
compiled.finalize();

const sql = query(
  db,
  `
  WITH RECURSIVE reach(x, y) AS (SELECT a, b FROM link UNION SELECT x, b FROM reach JOIN link ON a = y)
  SELECT count(*) FROM reach`,
);
show(
  "SQLite's own plan for the same question, read back and improved",
  lines(mainOf(sql.get('vdbe')))
    .map(l => l.text.padEnd(52) + (l.from ?? ''))
    .join('\n'),
);
db.close();
