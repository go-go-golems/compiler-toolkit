# SQL for functions that take seconds

[Application catalog](../README.md) · [Example](examples/reviews.ts) · [Plan and passes](src/late.ts) · [The cut](src/cut.ts) · [Engine](src/engine.ts) · [Design](../../ttmp/2026/12/23/CTK-ASK-001--sql-for-functions-that-take-seconds/design-doc/01-a-query-that-can-wait.md)

A SQL engine whose functions may be slow, such as a question to a language model. A query is compiled to WebAssembly that never waits. Where a row needs an answer, the program writes down what the row will need later and returns. So many questions can be out at once, their answers can come in any order, and a query that has asked half of its questions is a few kilobytes that can be written to a file and go on in another process.

It asks as little as possible. A question is asked only when a row is certain to need the answer, unless you allow it to look ahead.

Use Node.js 22.18 or newer and run `npm ci` once at the repository root. Then `npm run -s example -w apps/ask` runs a query over 150 reviews of a small shop, stops it after twelve answers, and finishes it in a second process:

```text
SELECT id, posted, summary(body) AS summary
FROM reviews
WHERE angry(body)
ORDER BY posted DESC
LIMIT 5

give reviews.id, reviews.posted, a2 as summary
└ ask a2 = summary(reviews.body)
  └ take s1
    └ filter a1
      └ ask a1 = angry(reviews.body)
        └ seats s1: 5
          └ sort by reviews.posted DESC
            └ scan reviews

150 reviews. Process 1:
  145  2026-12-17  Not here before Christmas
  146  2026-12-17  Colour rubs off
  147  2026-12-17  Sings at two in the morning
  … 13 calls, 12 answers, 1 given up. Saved: 3704 bytes.

Process 2:
  145  2026-12-17  Not here before Christmas
  146  2026-12-17  Colour rubs off
  147  2026-12-17  Sings at two in the morning
  136  2026-12-15  Not waterproof at all
  134  2026-12-14  Cannot connect
  10 calls, 10 answers.
```

Those are 22 answers. The query as it is written, filter first, needs 155.

## Tables, slow functions, a query

Save this as `ask.mjs` at the repository root and run `node --conditions=ctk-source ask.mjs`.

```js
import { ask } from '@go-go-golems/ctk-ask';

const db = ask.database()
  .table('notes', { id: 'integer', body: 'text' }, [
    { id: 1, body: 'Call the plumber' }, { id: 2, body: 'Buy milk' }, { id: 3, body: 'Pay the rent today' },
  ])
  .function('urgent', {
    args: ['text'], returns: 'boolean', atOnce: 8,
    call: async (text, { signal }) => { await new Promise(r => setTimeout(r, 300)); return /today|call/i.test(text); },
  });

const run = db.query('SELECT id, body FROM notes WHERE urgent(body) LIMIT 1').start();
for await (const row of run) console.log(row); // { id: 1, body: 'Call the plumber' }
console.log(run.counts.calls); // 1
```

A table is given with the type of each column: `integer`, `real`, `text` or `boolean`. A slow function has either `call`, for one question, or `batch`, for several at once.

| Option | Meaning |
| --- | --- |
| `call(…args, { signal })` | The answer to one call. `signal` is aborted when no row needs the answer any more. |
| `batch(calls, { signal })` | The answers to up to `batchSize` calls, in their order. Each call is an array of arguments. |
| `atOnce` | How many calls, or batches, may be out at the same time. 4 unless you say so. |
| `cost`, `holds` | What a call costs compared with other functions, and how often a condition on it holds. They decide which of two slow conditions comes first. |

A function is called once for each different argument, and never with a NULL: the answer is NULL then. Answers stay in `db.answers`, so the next query over the same database does not ask again. Use the engine for functions that always give the same answer to the same question.

`start` returns a run. `await run.idle()` waits until it is `finished`, `paused` or `failed`, `run.rows()` has the rows that are complete, and `for await` gives each row as soon as it and all rows before it are certain. `db.query(sql).all()` is short for all of that.

## Pause, save, go on

```js
run.pause();                                  // no new calls. Those that are out may still come back
run.pause({ now: true });                     // they are given up, and made again later
run.resume();

const saved = run.save();                     // { sql, stamp, memory }, at any time
const later = otherDatabase.resume(saved);    // also in another process
```

If a call fails, the query pauses with everything it knows. `run.error` says why, and `resume` makes that one call again. A saved query goes on only with the same rows in the tables it reads and the same version of the compiler. `stamp` is a hash of both, and `resume` refuses if it differs.

## Look ahead

`LIMIT 5` hands out five seats. A row takes one before it asks, and gives it back if it is out. So five rows ask at the same time, and none of them for nothing. If time matters more than calls, let more rows ask:

```js
db.query(sql).start({ lookAhead: 8 });        // up to eight rows more than there are seats
db.query(sql).start({ lookAhead: 'likely' }); // as many as will probably be needed, by what has passed so far
```

The rows of the result are the same. Calls that turn out to be unnecessary are aborted.

## Where the calls go

The [binder](src/bind.ts) does not compute an output column where the query says SELECT. The expression stays an expression until an operator has to look at the answer, and only then an `ask` is put directly below that operator. Free conditions come first. Then [four passes](src/late.ts) move questions behind everything that can make them unnecessary:

| Pass | What it does | Queries that gain |
| --- | --- | --- |
| `smallest` | Finds `MIN` or `MAX` over a slow condition as the first row that passes in sorted order. | the latest angry review of each product |
| `sort first` | Moves a sort below slow conditions, so that rows are asked about in their final order. | the five newest angry reviews |
| `ties` | Asks for a slow sort key only where the free keys before it leave a tie. | `ORDER BY stars, urgency(body) LIMIT 5` |
| `seats` | Lets a row ask only while a `LIMIT` or `DISTINCT` above can still use it. | products with an angry review |

`db.query(sql).explain()` shows the plan. The passes are an input of the compiler, so they can be exchanged to see what each of them does:

```js
import { ask } from '@go-go-golems/ctk-ask';

const other = ask.late.derive('without sorting first');
other.steps().get('sort first').disable();
const run = db.query(sql, stages => stages.set('passes', other)).start(); // the example: 155 calls instead of 22
```

## Look into the compiler

`db.compiler(sql)` is a [stage graph](../../packages/toolkit/docs/guide.md). Asking for a stage runs what it needs, and each stage runs once.

```js
import { queryOf, tree } from '@go-go-golems/ctk-ask';

const stages = db.compiler(sql);
stages.stages().filter(s => s.label).describe();   // what there is, without compiling
tree(queryOf(stages.get('plan')));                 // lines of text, each with its place in the SQL
stages.get('cut').toString();
```

| Stage | Result |
| --- | --- |
| `source`, `catalog`, `passes` | The inputs: the text, the tables and functions, the passes |
| `syntax` | [Names, literals and calls](src/parser.ts) with their places in the text |
| `plan`, `late` | [Operators over rows](src/plan.ts), as written and after the passes |
| `rows` | [What happens to one row](src/rows.ts), with the answer to a question on the spot |
| `cut` | [The same as functions that never wait](src/cut.ts) |
| `storage` | The tables the query reads, as they lie in memory |
| `mid`, `optimized` | [Mid](src/mid.ts), the IR of the repository's back ends, before and after its standard passes |
| `wasm` | The module |

The plan and both forms of the rows IR can be run as they are. That is how each stage is tested against the one before.

Three files are worth reading first. [`lower.ts`](src/lower.ts) turns a plan into functions that take one row. [`cut.ts`](src/cut.ts) ends a function wherever the row has to wait, and makes a function of the rest. [`runtime.ts`](src/runtime.ts) has the scheduler, which decides which row goes on next. The [design document](../../ttmp/2026/12/23/CTK-ASK-001--sql-for-functions-that-take-seconds/design-doc/01-a-query-that-can-wait.md) follows one row through all of them and says why no question is asked too many.

## The SQL

```text
query  = [ WITH name AS ( query ), … ]
         SELECT [ DISTINCT ] item, …  [ FROM table [ join … ] ]  [ WHERE condition ]
         [ GROUP BY expr, … ]  [ HAVING condition ]  [ ORDER BY expr [ ASC | DESC ], … ]  [ LIMIT n ]  [ OFFSET n ]
item   = * | name.* | expr [ AS name ]
table  = ( name | ( query ) ) [ AS name ]
join   = , table | [ INNER ] JOIN table [ ON condition ] | LEFT JOIN table ON condition | CROSS JOIN table
```

- Expressions have `+ - * / %`, `||`, comparisons, `AND`, `OR`, `NOT`, `IS NULL`, `IN` with a list, `LIKE`, `BETWEEN`, `CASE` and `CAST`.
- Functions that cost nothing: `abs`, `round`, `length`, `lower`, `upper`, `trim`, `substr`, `replace`, `instr`, `coalesce`, `ifnull`, `nullif`. Aggregates: `count`, `sum`, `avg`, `min`, `max`, `group_concat`, each also with `DISTINCT`.
- The meaning is SQLite's, with two differences. Types are checked when the query is compiled, so `body = 3` is an error for a TEXT column. And an INTEGER is exact up to 2⁵³. A larger result ends the query with an error.

What it does not do:

- There are no queries inside expressions, no `UNION`, no window functions and no recursive `WITH`.
- Joins happen in the order in which they are written, and a slow function cannot stand in the `ON` of a `LEFT JOIN`.
- If a question comes before a join that finds several rows, and another question after it, the first loop ends before the second begins. A `LIMIT` above does not save questions of the first.
- `DISTINCT` never looks ahead: one row asks for each value.
- A query can have at most six limits over slow functions.

## Tests

`npm test -w apps/ask` checks written queries against SQLite, and random ones at every stage. The first reference is the plan as it was bound, run one row at a time. After the passes it has to give the same rows for no more questions. The program for one row, the program after the cut and the WebAssembly module then have to give those rows and ask exactly those questions, with answers in random orders, and with the memory moved to a new instance now and then. Half of the queries are made so that their rows compete for seats. The engine runs them again with batches, pauses and saves at random moments, and another look-ahead each time.

`npm run fuzz -w apps/ask -- 1 10000` does that for as many seeds as you like. A failure prints its seed and the query.
