# Incremental Datalog

[Application catalog](../README.md) · [Planner](src/plan.ts) · [Database](src/incremental.ts) · [Linear memory](src/mid.ts) · [Example](examples/paths.ts)

Datalog rules define a set of facts. This compiler turns the rules into indexed joins and computes the least fixed point of each recursive component. An open database maintains those results as you insert and delete input facts.

Use Node.js 22.18 or newer and run `npm ci` once at the repository root. Then run `npm run -s example -w apps/datalog`. The example prints the stage graph, physical joins, changes and work for three versions of an edge relation. There are six reachable pairs in a chain of four vertices, sixteen after closing the cycle and six again after removing that edge.

## Compile once and change facts

Save this example as `paths.mjs` at the repository root and run `node --conditions=ctk-source paths.mjs`.

```js
import { datalog } from '@go-go-golems/ctk-datalog';

const g = datalog.compiler(`
  edge(a,b). edge(b,c). edge(c,d).
  path(X,Y) :- edge(X,Y).
  path(X,Z) :- path(X,Y), edge(Y,Z).
`);

const program = g.get('program');
const db = datalog.open(program);
const chain = db.relation('path');
db.apply(b => b.insert('edge', 'd', 'a'));
console.log(chain.size, db.relation('path').size); // 6 16
console.log(db.changes('path').added.length); // 10

db.apply(b => b.remove('edge', 'd', 'a'));
console.log(db.changes('path').removed.length); // 10
console.log(db.report.components[0].mode); // rebuild
```

Each `open` creates isolated facts and indexes. `relation(name)` returns an immutable snapshot with `size` and `rows()`. Order has no semantic significance. `changes(name)` holds the net `added` and `removed` rows of the last completed batch. At version zero the initial rows count as additions.

An `apply` callback runs synchronously. Writes become visible together after the callback returns. Repeated writes to a tuple take effect in callback order. Inside the callback a read sees the preceding version. Do not use asynchronous callbacks. Updates accept input predicates only.

## Compose schema and update fragments

The compiler infers each predicate's arity from its occurrences. An atom with no defining rule names an input, which may be empty. A schema fragment can declare additional empty inputs and constrain the arity of others.

```js
const schema = s => s.input('alloc', 2).input('copy', 2);
const analysis = datalog.compiler(`
  points(V,S) :- alloc(V,S).
  points(D,S) :- copy(D,V), points(V,S).
`, s => s.use(schema).input('note', 2));

const facts = datalog.open(analysis.get('program'));
const assign = b => b.insert('copy', 'q', 'p').insert('copy', 'r', 'q');
facts.apply(b => b
  .insert('alloc', 'p', datalog.integer('9007199254740993'))
  .use(assign)
  .insert('note', 'q', datalog.string('copied pointer')));
console.log(facts.relation('points').size); // 3
```

A schema callback runs during graph construction. The compiler snapshots its declarations. A batch fragment runs in the active batch. For a larger example see the [allocation, load and store analysis](test/analysis.test.ts), which requires mutual recursion and tests deletion of cyclic support.

## Inspect and edit the compiler

```js
const outputs = g.stages().filter(s => !!s.label);
console.table(outputs.describe());
console.log(outputs.get('plans').help({ revision: 2 }));

const { delta } = datalog.strategies;
const edgeFirst = datalog.strategy('edge first', candidate =>
  candidate.atom.predicate.name === 'edge' ? Infinity : delta.score(candidate)
).doc({ summary: 'Read the edges first. This program has few of them.' });
g.set('strategy', edgeFirst);
const alternative = datalog.open(g.get('program'));
console.log(g.runs('components')); // 1, shared across both policies
console.log(alternative.relation('path').size); // 6
```

Inspecting a handle or requesting help runs no compiler stage. A strategy callback runs during planning. It receives one candidate at a time and returns a score. The highest score wins, with ties going to the first remaining source occurrence. Three strategies are built in:

| `datalog.strategies` | Order of the goals |
| --- | --- |
| `delta` (default) | The new rows first. Then the most bound columns, and an input relation on a tie |
| `indexed` | The most bound columns |
| `source` | The order of the source |

With `delta` an update reads little more than the matches that its new rows take part in, however large the relations are. In a graph with 105,376 paths, one more edge visits 328 rows, and 106,357 with `indexed`. A first evaluation can be dearer: up to 41% more visited rows in four larger programs that we measured, and four times as many in a small one whose rule has a constant that few rows match. If you evaluate a program once, compare it with `indexed`. The choice never changes a result.

Setting another strategy invalidates `plans` and `program`. Previously opened instances keep their original plans.

| Stage | Result |
| --- | --- |
| `source`, `inputs`, `strategy` | Independent text, schema and policy inputs |
| `syntax` | Parsed clauses with source offsets |
| `bound` | Interned predicates, ground facts, checked rules and rule-local variable slots |
| `components` | Strongly connected groups in dependency order |
| `plans` | Schedules with a seed variant where applicable and one delta variant per body occurrence |
| `program` | Immutable execution plan with reverse edges for scheduling consumers |

## Ask one question

`withQuestion(graph, question)` from `@go-go-golems/ctk-datalog/demand` puts a stage between `bound` and `components`. It rewrites the rules so that only what a question needs is derived (magic sets). The planner and the database stay as they are, and because the question is an input relation, an open database can be asked something else by an ordinary update.

```js
import { answersOf, withQuestion } from '@go-go-golems/ctk-datalog/demand';

const question = { name: 'path', args: ['a', null] };
const asked = withQuestion(datalog.compiler('edge(a,b). edge(b,c). edge(x,y). path(X,Y) :- edge(X,Y). path(X,Z) :- path(X,Y), edge(Y,Z).'), question);
const some = datalog.open(asked.get('program'));
console.log(some.relation(answersOf(question)).size); // 2
some.apply(b => b.insert('question', 'x'));
console.log(some.changes(answersOf(question)).added); // [ [ 'x', 'y' ] ]
```

## Updates in linear memory

`withMid(graph)` from `@go-go-golems/ctk-datalog/mid` adds a stage behind `program`: the same plans as [Mid](../../packages/mid/README.md) functions over relations in linear memory. `open(graph.get('mid'))` runs them as WebAssembly. What it returns works like the database of `datalog.open`, except that facts can only be added.

```js
import { open, withMid } from '@go-go-golems/ctk-datalog/mid';

const compiled = withMid(datalog.compiler('edge(a,b). edge(b,c). edge(c,d). path(X,Y) :- edge(X,Y). path(X,Z) :- path(X,Y), edge(Y,Z).'));
const linear = open(compiled.get('mid'));
linear.apply(b => b.insert('edge', 'd', 'a'));
console.log(linear.relation('path').size, linear.changes('path').added.length); // 16 10
console.table(linear.report.relations); // name, rows, added, room
```

- **Batches.** `apply` records and checks the rows, then the generated code derives what follows from them. If a row is refused or the callback throws, nothing has happened. A piece of a batch that is typed `Insertions` fits both databases, one typed `Batch` can also remove.
- **Room.** A relation has room for 2^20 rows. `withMid(graph, { rows: { path: 2 ** 22 } })` gives one relation more or less, and `rows: 1024` all of them. Memory that is not used costs address space only. When a relation is full, the database builds the program with twice the room, copies its rows and runs the batch again. This happens inside `apply`, and only `report.restarts` and the time show it.
- **Limit.** `withMid(graph, { limit })` is the most bytes of linear memory, 4 GB unless given. A batch that needs more throws and is lost. The database keeps the version before it, and the next batch works.
- **Snapshots** read their rows from linear memory when `rows()` is called. A snapshot that you keep also keeps the memory it reads from, even after a growth.
- **Options.** `open(lowered, { engine: 'mid' })` runs on Mid's interpreter. `plan` takes passes such as `mid.standard`. They made no measurable difference to WebAssembly here.

`npm run -s speed -w apps/datalog` compares the two databases on four programs. One example is reachability in a graph with 1,000 nodes and 2,000 edges, which has 671,577 rows. On a laptop with other work running, the first evaluation took 5 to 9 s in the database and 0.1 to 0.2 s in generated code. After that, one more edge took 2 to 3 ms and 0.1 to 0.2 ms. Building the module and reading all rows back as strings costs more than the evaluation. So linear memory pays off for large results and for many updates.

`npm run -s fuzz -w apps/datalog -- [seed] [programs]` compares random programs and batches with new databases: rows, changes and the number of matches.

## Supported syntax

```text
fact   = groundAtom "."
rule   = atom ":-" atom { "," atom } "."
atom   = predicate "(" term { "," term } ")"
term   = Variable | symbol | signedInteger | quotedString
```

- Predicates and symbols begin with a lowercase ASCII letter. Variables start with uppercase. Remaining characters are letters, digits or underscores. `%` introduces a line comment.
- Symbols are bare JavaScript strings. Quoted strings use JSON escaping in Datalog and `datalog.string(text)` in JavaScript. Signed decimal integers use `bigint` or `datalog.integer(decimalText)`. These three domains stay distinct in joins.
- Predicate arities must be consistent and positive. Each variable in a rule's head must occur in its body. A repeated variable constrains all its occurrences to the same value.
- Rules are positive and function-free. The language excludes negation, aggregates and term constructors. Facts define inputs, and derived predicates start from the conclusions of rules. The active domain remains finite within a batch.

## What the executor does

[Dependency analysis](src/components.ts) uses `tk.std.scc`. A component starts with rules whose bodies read only completed inputs. Each recursive round extends the known sets using the rows newly added in the previous round. [The planner](src/plan.ts) partitions matches by the first new occurrence in logical order. Earlier occurrences read the old rows, the selected occurrence reads the delta and later ones read all current rows. Physical execution may reorder these tests. Distinct insertion also collapses conclusions with different witnesses.

[Insertion](src/incremental.ts) starts with a delta of changed external inputs, so a new edge can join paths from earlier batches. When input rows disappear the database clears the affected component and recomputes it. Even a cycle needs a surviving external derivation. Only actual output changes activate downstream consumers.

Read `db.report` for the version, materialized row count, peak logical rows and per-component work. Peak rows include both old and replacement tables during a rebuild. This is a tuple count, not a memory estimate. Each component reports its mode, recursive rounds, scans, probes, index builds, candidates visited, head tuples attempted and novel tuples. During a rebuild novel tuples include previously supported rows that were rederived. Use `changes` for the observable difference.

[Tests](test/incremental.test.ts) compare fresh and maintained results with breadth-first search over every directed graph on three vertices, with both single and repeated recursive occurrences. [The tests in linear memory](test/linear.test.ts) also count matches, because a view that is too large repeats work and leaves the result right.
