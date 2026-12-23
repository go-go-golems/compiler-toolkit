# Programs for SQLite's virtual machine

[Application catalog](../README.md) · [The IR](src/vdbe.ts) · [One question at every level](examples/reach.ts) · [Handout for newcomers](docs/handout.md)

SQLite compiles each query to a small program and runs it on a virtual machine, the VDBE. This application gives those programs an IR, `vdbe`, with values, cursors and blocks in place of register numbers and addresses. Three routes meet in it:

- [Datalog](../datalog/README.md) rules become loops over cursors, and those become bytecode that SQLite runs as an ordinary prepared statement.
- The program that SQLite's own planner wrote for a query is read back into the IR, improved, and sent in again.
- Either one can be compiled to WebAssembly while its statement runs. SQLite calls the new code through an operation in its bytecode.

Use Node.js 22.18 or newer and run `npm ci` once at the repository root. The first two commands download SQLite 3.54.1 and wasi-libc, both checked by their SHA-256. The third builds SQLite with [ctk-c](../c/README.md), which takes about half a minute once, and prints one question at every level.

```sh
npm run -s sqlite:fetch -w apps/sqlite
npm run libc:fetch -w apps/c
npm run -s example -w apps/sqlite
```

## Run rules over tables

Save this as `reach.mjs` at the repository root and run `node --conditions=ctk-source --stack-size=4000 reach.mjs`.

```js
import { prepareCompiled, rules } from '@go-go-golems/ctk-sqlite';
import { openDatabase } from '@go-go-golems/ctk-sqlite/build';

const db = openDatabase().exec(`
  CREATE TABLE link(a, b, PRIMARY KEY(a, b)) WITHOUT ROWID;
  INSERT INTO link VALUES ('a', 'b'), ('b', 'c'), ('c', 'a'), ('c', 'd');
`);
const g = rules(db, `
  reach(X, Y) :- link(X, Y).
  reach(X, Z) :- reach(X, Y), link(Y, Z).
`);

const statement = db.prepare(g.get('bytecode'));   // runs in SQLite's interpreter
console.log(statement.columns, statement.rows().length); // [ 'X', 'Y' ] 12

const compiled = prepareCompiled(db, g.get('kept')); // becomes WebAssembly when it runs for the first time
db.exec("INSERT INTO link VALUES ('d', 'e')");
console.log(statement.drain().rows, compiled.drain().rows); // 16 16
statement.finalize();
compiled.finalize();
```

Rules read tables by name. They may use the recursion as often as they like. SQLite's SQL allows a recursive table once per rule, so `toSql` refuses `reach(X, Z) :- reach(X, Y), reach(Y, Z)` with `NotSql`, and the bytecode does not mind. The goal is the last rule's predicate unless you set the stage `goal`. After a change of the schema, prepare again: a statement made from a program fails with SQLite's message `database schema has changed`.

## Read SQLite's plan, change it, send it back

```js
import { tk } from '@go-go-golems/compiler-toolkit';
import { improve, lines, mainOf, query } from '@go-go-golems/ctk-sqlite';
import { openDatabase } from '@go-go-golems/ctk-sqlite/build';

const db = openDatabase().exec(`
  CREATE TABLE f(id INTEGER PRIMARY KEY, name TEXT);
  CREATE TABLE c(a INTEGER, b INTEGER);
`);
const g = query(db, 'SELECT DISTINCT f.name FROM c JOIN f ON f.id = c.b');
console.table(g.stages().filter(s => !!s.label).describe()); // runs nothing
console.log(g.get('decoded').ops.length); // 16, the operations SQLite wrote
for (const { text, from } of lines(mainOf(g.get('vdbe')))) console.log(text.padEnd(40), from ?? ''); // and where each line comes from

const opens = [];
const count = tk.pass('count opens').run(f => { opens.push(f.values('open').length); })
  .doc({ summary: 'Record how many cursors a program opens.' });
g.set('passes', improve.derive('counted').use(count));
db.prepare(g.get('bytecode')).finalize();
console.log(opens, g.runs('lifted')); // [ 3 ] 1
```

`improve` undoes what SQLite repeats because it writes a program from left to right in one go: it opens tables once, drops NULL tests and conversions that the schema rules out, and reads the queue of a recursive query in place instead of deleting from it. `lifted` throws `Unread`, with the operation's name, for a plan outside the IR. The statement itself is unchanged and can run as it is.

| `rules` | `query` | Result |
| --- | --- | --- |
| `source`, `inputs`, `strategy`, … `program` | | [apps/datalog's stages](../datalog/README.md#inspect-and-edit-the-compiler), with the new row leading every join |
| | `sql`, `decoded` | The statement's text and SQLite's program for it |
| | `lifted` | That program in the IR, as it was read |
| `goal`, `access`, `passes` | `passes` | What to answer, how tables can be read, and the passes over the IR |
| `vdbe` | `vdbe` | The IR. For a query this is also what `prepareCompiled` takes |
| `bytecode` | `bytecode` | Operations for `db.prepare` |
| `kept` | | The IR for `prepareCompiled`: free to look up by any key, with the answer left in a set |

## Where things are

| File | What it does |
| --- | --- |
| [vdbe.ts](src/vdbe.ts) | The IR, and `verify`, which refuses programs that would make SQLite read what is not there |
| [model.ts](src/model.ts) | B-trees in JavaScript, so that the IR runs without SQLite |
| [lower.ts](src/lower.ts) | Datalog plans to loops over cursors |
| [assemble.ts](src/assemble.ts) | The IR to bytecode: the order of the blocks, registers, addresses |
| [lift.ts](src/lift.ts), [passes.ts](src/passes.ts) | SQLite's bytecode to the IR, and the passes that improve it |
| [storage.ts](src/storage.ts) | What each cursor's rows are kept in when a program is compiled |
| [lookup.ts](src/lookup.ts) | Whether a lookup stays with the rows of one key: `verify` and the compiler ask |
| [compile.ts](src/compile.ts) | The IR to WebAssembly by way of Mid |
| [native.ts](src/native.ts) | A statement whose middle is compiled when SQLite first gets there |
| [database.ts](src/database.ts) | SQLite in this process: SQL, programs in, programs out, functions for its bytecode |
| [sql.ts](src/sql.ts) | The same rules as one SQL statement, to compare with |
| [build.ts](src/build.ts) | SQLite built by ctk-c |
| [ctk-sqlite.c](c/ctk-sqlite.c) | The entry points added to SQLite, and what compiled code calls |
| [ctk-sqlite.patch](sqlite/ctk-sqlite.patch) | One operation added to SQLite's interpreter: call a function |

`npm run -s sqlite -w apps/sqlite -- run query.sql --data tables.sql --show` runs a file of SQL or rules (`.dl`) every way that works, compares the rows, and prints the IR and the bytecode.

## What compiled code does differently

SQLite keeps everything in B-trees. [The compiler](src/storage.ts) looks at what each cursor is used for and gives it less: a table that is looked up becomes rows grouped by the key's first column, a set that is only asked for membership becomes one bit per possible row while the values are few and a hash table otherwise, and the queue of new rows becomes an array. Values are numbered as the tables are read, so equal numbers mean equal values, and rules and joins only move numbers.

Compiling waits until the statement runs, because then the number of different values is known. If a later run has more of them than the code was made for, the code puts the compiler back in its place and the operation runs again.

`npm run -s example:calls -w apps/sqlite` asks about the 6,029 calls between the functions of the SQLite that answers. One run on Node 22.24, x86-64, all rows handed out:

| Question | Rows | SQLite's SQL | Bytecode | Compiled |
| --- | ---: | ---: | ---: | ---: |
| Which function can end up running which other one? | 244,407 | 1,580 ms | 1,105 ms | 40 ms |
| The same, joining what was found with itself | 244,407 | cannot be said | 32,656 ms | 284 ms |
| Which two functions call the same one? | 190,434 | 260 ms | 234 ms | 29 ms |

Making the code took 10 to 70 ms more in the first run. Speed is reported here and not checked by any test.

## Limits

- Rules are [apps/datalog's](../datalog/README.md#supported-syntax): positive, without negation, comparisons or arithmetic. SQLite has no symbols, so `abc` and `"abc"` are the same text. Integer constants have to fit into 32 bits. Integers in tables may use all 64.
- Tables are read from the main database: no views, virtual tables, temporary tables or generated columns. Rules compare values as they are, so an index with another collation is left aside.
- From SQL the IR covers joins, `DISTINCT`, `IN`, `count(*)`, `UNION` and recursion. Sorting, ranges, outer joins, `GROUP BY` and expressions stay with SQLite.
- Compiled code refuses a set that the program restarts inside a loop, a set it reads in sorted order, and conversions between types. `NotCompiled` says which. The same program still runs as bytecode. Where the data holds a number both as an integer and as a real, a row that would have to show it ends the statement with an error, because compiled code cannot tell which of the two was meant.
- Databases live in memory. A program that runs out of it traps, and the module cannot be used after that.
- Bytecode is private to each SQLite release. The operations' numbers are read from the build, and their meaning is checked for 3.54.1 only.

## Tests

[ir.test.ts](test/ir.test.ts) runs the IR in JavaScript: loops, bytecode, the checker's refusals, and random rules against apps/datalog. [sqlite.test.ts](test/sqlite.test.ts) does the same inside SQLite, with tables that have column types, NULL, blobs, defaults, collations and partial indexes. [random.ts](test/random.ts) makes rules, tables and queries. Every random question is answered by apps/datalog or SQLite, by the IR in JavaScript, as bytecode, and compiled with and without Mid's passes, and all have to agree. For a long run:

```sh
npm run -s fuzz -w apps/sqlite -- rules 1500 2026
npm run -s fuzz -w apps/sqlite -- sql 6000 2026
```
