# Incremental Datalog

[Application catalog](../README.md) · [Planner](src/plan.ts) · [Database](src/incremental.ts) · [Linear memory](src/mid.ts) · Examples: [paths](examples/paths.ts), [distances](examples/distances.ts)

Datalog rules define a set of facts. This compiler turns the rules into indexed joins and computes the least fixed point of each recursive component. A rule can ask that a fact is absent, and a relation can keep the smallest or largest value for each key. An open database maintains the results as you insert and delete input facts.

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
console.log(db.report.components[0].mode); // rebuild, because more than half of the paths go (see "What an update costs")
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

## Negated goals and best values

```js
const roads = datalog.compiler(`
  node(a). node(b). node(c). node(d).
  edge(a,b,7). edge(a,c,1). edge(c,b,2). source(a,0).
  dist(X, min(C))     :- source(X, C).
  dist(Y, min(C + W)) :- dist(X, C), edge(X, Y, W).
  reach(X)            :- dist(X, C).
  alone(X)            :- node(X), not reach(X).
`);
const map = datalog.open(roads.get('program'));
console.log(map.relation('dist').size, map.relation('alone').rows()); // 3 [ [ 'd' ] ]
map.apply(b => b.insert('edge', 'b', 'd', 1n));
console.log(map.changes('dist').added, map.changes('alone').removed); // [ [ 'd', 4n ] ] [ [ 'd' ] ]
map.apply(b => b.insert('edge', 'a', 'd', 1n));
console.log(map.changes('dist').removed); // [ [ 'd', 4n ] ]
```

**`not p(X)`** holds if `p` has no such row. Every variable in it needs a value from another goal of the rule. To say that X has no edge at all, write `has(X) :- edge(X, Y).` and negate `has(X)`. `p` has to be finished before the rule is used, so no relation may depend on its own negation.

**`min(C + W)`** and `max(…)` stand in the last column of a head. The relation keeps one row for each combination of the other columns, the one with the best value. All rules of the relation have to say the same, `min` or `max`. The operands are integers and variables. If all goals of a rule hold and such a variable is no integer, that is an error.

Rules of the same recursive group see values that are not final yet. They may ignore such a value, or add to it for the same kind of best value. Everything else is refused with a reason, such as `a rule of p asks for one exact value, while the min of p can still change`. When the group is finished, its values are ordinary columns.

**A program can improve its values without end**, for example the distances in a graph with a negative circle. Negative weights are allowed. The circle is an error that names it, at the first evaluation or in the batch that closes it:

```text
the min improves without end, each time around dist(b) -> dist(a) -> dist(b)
```

A batch in which a rule fails changes nothing: rows, `changes`, version and report are those from before.

**What an update costs.** Usually much less than a new evaluation. A component continues with the rows that are new, and it takes out the rows that are not derived any more. If its rows are the same in the end, the components behind it do not run.

| A relation | A component with a plain goal on it | A component with `not` on it |
| --- | --- | --- |
| gains rows | continues with them | takes rows out |
| loses rows | takes rows out | continues with what is possible now |
| gains a better value for a known key | does both | does both |

To take rows out, a component looks at each row that has lost a match. The row stays if other rows still give it, and rows in a circle do not count for each other. When this costs more than computing the component again would, it gives up and starts again. This is likely when a large part of the rows goes, and for very small components. `datalog.open(program, { repair })` sets the limit as a share of the cost of starting again: 0.6 unless given, 0 to start again always, `Infinity` never. It changes only the time, never a result.

For example, one edge less in a graph with 1,000 nodes and 2,000 edges takes 12 ms in the middle and 69 ms on average, and 3.1 s with `repair: 0`. The first removal takes 0.4 s, because the heights and indexes are made then. A repair that gives up makes the batch 1.1 to 2.6 times as slow as starting again. The limit is a share of what the rows from before the batch cost. So the worst case that we found is a batch that removes half of the facts from rules with two recursive goals. It takes 4.4 times as long as with `repair: 0`.

Two kinds of components start again more often. One with a rule that ignores a best value of its own component always does. One with several relations that need each other, among them one with best values, does so the first time that it loses a row.

`npm run -s example:distances -w apps/datalog` runs these rules in both databases and shows what each batch changes and which components run.

## Count and add up

```js
const trips = datalog.open(datalog.compiler(`
  node(a). node(b). node(z). road(a,b,5). road(a,c,5). road(b,c,1).
  length(X, sum(W))   :- road(X, Y, W).
  degree(X, count(Y)) :- road(X, Y, W).
  degree(X, sum(0))   :- node(X).
`).get('program'));
console.log(trips.relation('length').rows()); // [ [ 'a', 10n ], [ 'b', 1n ] ]
console.log(trips.relation('degree').rows()); // [ [ 'a', 2n ], [ 'b', 1n ], [ 'z', 0n ] ]
trips.apply(b => b.insert('road', 'a', 'd', 2n).remove('road', 'b', 'c', 1n));
console.log(trips.changes('length')); // { added: [ [ 'a', 12n ] ], removed: [ [ 'b', 1n ], [ 'a', 10n ] ] }
```

**`sum(C + W)`** and **`count(Y)`** stand in the last column of a head, too. The relation keeps one row for each combination of the other columns, the key. Its value is the sum over all matches of all rules that give this key. A match is one way to choose a row for each goal that is not negated. `count(Y)` adds 1 for each match, and `Y` has to have a value. Four things follow:

- Equal values count each time: `length` of a is 5 + 5. To count different values, write a relation that has each of them once: `to(X, Y) :- road(X, Y, W).` and `next(X, count(Y)) :- to(X, Y).`
- A join multiplies. `tagged(X, count(Y)) :- road(X, Y, W), tag(Y, T).` counts a road once for each tag of its end, so two roads to a place with three tags give 6. Write the pairs first: `goes(X, Y) :- road(X, Y, W), tag(Y, T).` and `tagged(X, count(Y)) :- goes(X, Y).` give the places that a leads to and that have a tag.
- A key without a match has no row. A second rule with `sum(0)` gives it one, as for `z` above.
- Rules of one relation add up, and they may mix `count` and `sum`, but not with `min` or `max`.

What is added up has to be finished: `t depends on its own sum, through t` refuses a relation that needs its own sum. In linear memory only the sum itself has to fit, not every sum on the way to it.

An update adds the matches that are new and takes away those that are gone. One more road from a changes one key and looks at no other road, however many a has. In a graph with 100,000 edges, one edge more or less takes 0.05 ms in the database and at most 4 µs in the generated code for linear memory. Counting all edges again takes 92 and 2 ms. If a sum is the same in the end, the components behind it do not run.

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
| `bound` | Interned predicates, ground facts, checked rules, their sums and rule-local variable slots |
| `components` | Strongly connected groups in dependency order, what they negate, and whether they can improve their own values |
| `plans` | Schedules with a seed variant where applicable and one delta variant for each goal that is not negated. A negated goal is a test behind the first step that knows its variables |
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

A negated relation and one with best values or sums are derived completely, with everything that they read. A question saves work only in front of them.

## Updates in linear memory

`withMid(graph)` from `@go-go-golems/ctk-datalog/mid` adds a stage behind `program`: the same plans as [Mid](../../packages/mid/README.md) functions over relations in linear memory. `open(graph.get('mid'))` runs them as WebAssembly. What it returns works like the database of `datalog.open`.

```js
import { open, withMid } from '@go-go-golems/ctk-datalog/mid';

const compiled = withMid(datalog.compiler('edge(a,b). edge(b,c). edge(c,d). path(X,Y) :- edge(X,Y). path(X,Z) :- path(X,Y), edge(Y,Z).'));
const linear = open(compiled.get('mid'));
linear.apply(b => b.insert('edge', 'd', 'a'));
console.log(linear.relation('path').size, linear.changes('path').added.length); // 16 10
linear.apply(b => b.remove('edge', 'b', 'c'));
console.log(linear.relation('path').size, linear.changes('path').removed.length); // 6 10
console.table(linear.report.relations); // name, rows, dead, room
```

- **Batches.** `apply` records and checks the rows, then the generated code derives what follows from them. If a row is refused or the callback throws, nothing has happened. A piece of a batch fits both databases.
- **Removals.** The first batch with a removal makes a second module, with the functions that take rows out one by one, and computes the version before it once more there. From then on `report.groups` says what was done for each component, with the modes and repairs of the other database, and `open(lowered, { repair })` sets the same limit. Without a removal nobody pays for this. `withMid(graph, { repairs: true })` makes the second module at once. Then rows that are lost because of `not` or a better value are taken out one by one, too. In the first module, their component starts again. The second module needs 1.7 times the memory, and its first evaluation takes 1.2 to 1.7 times as long.
- **Room.** A relation has room for 2^20 rows. `withMid(graph, { rows: { path: 2 ** 22 } })` gives one relation more or less, and `rows: 1024` all of them. Memory that is not used costs address space only. When a relation is full, the database builds the program with twice the room, copies its rows and runs the batch again. This happens inside `apply`, and only `report.restarts` and the time show it.
- **Dead rows.** Rows that no longer hold stay where they are until there is a reason to leave them behind: the relation is full, or more than 65,536 of its rows are dead, and more than half. Then the next batch begins in a new instance with the valid rows. `report.relations[k].dead` counts them.
- **Integers.** A word has 32 bits, so rules can add integers from -2^30 to 2^30 - 1. A sum that leaves this range is an error, and so is a larger integer in a sum. Such integers can still be stored, joined and negated. The database of `datalog.open` has no limit. So a few programs work there and fail here, but no result is ever wrong.
- **Limit.** `withMid(graph, { limit })` is the most bytes of linear memory, 4 GB unless given. A batch that needs more throws and is lost. The database keeps the version before it, and the next batch works.
- **Snapshots** read their rows from linear memory when `rows()` is called. A snapshot that you keep also keeps the memory it reads from, even after a growth.
- **Options.** `open(lowered, { engine: 'mid' })` runs on Mid's interpreter. `plan` takes passes such as `mid.standard`. They made no measurable difference to WebAssembly here.

`npm run -s speed -w apps/datalog` compares the two databases on four programs. One example is reachability in a graph with 1,000 nodes and 2,000 edges, which has 671,577 rows. On one CPU of an AMD Ryzen 9 3950X, the first evaluation takes 2.5 s in the database and 0.05 s in generated code. After that, one more edge takes 1 ms and 0.1 ms, and one edge less 12 ms and 0.7 ms. The first removal takes 0.4 s in both. Building the module and reading all rows back as strings costs more than the evaluation: with them, linear memory takes 0.63 s. So it pays off for large results and for many updates. The same holds for best values: all distances between 400 nodes with 4,000 edges are 4.1 million matches, and take 4.8 s in the database and 0.08 s in generated code.

`npm run -s fuzz -w apps/datalog -- [seed] [programs]` compares random programs and batches with new databases: rows, changes and the number of matches.

## Supported syntax

```text
fact   = groundAtom "."
rule   = head ":-" goal { "," goal } "."
head   = atom | predicate "(" { term "," } last ")"
last   = ( "min" | "max" | "sum" ) "(" term { "+" term } ")" | "count" "(" term ")"
goal   = [ "not" ] atom
atom   = predicate "(" term { "," term } ")"
term   = Variable | symbol | signedInteger | quotedString
```

- Predicates and symbols begin with a lowercase ASCII letter. Variables start with uppercase. Remaining characters are letters, digits or underscores. `%` introduces a line comment.
- Symbols are bare JavaScript strings. Quoted strings use JSON escaping in Datalog and `datalog.string(text)` in JavaScript. Signed decimal integers use `bigint` or `datalog.integer(decimalText)`. These three domains stay distinct in joins.
- Predicate arities must be consistent and positive. Each variable of a rule must occur in a goal that is not negated. A repeated variable constrains all its occurrences to the same value.
- `not`, `min`, `max`, `sum` and `count` are ordinary names everywhere else: `not(X)` is an atom.
- Rules are function-free. Apart from the operands of `min`, `max` and `sum` there is no arithmetic, and there are no comparisons, other aggregates or term constructors. Facts define inputs, and derived predicates start from the conclusions of rules. The keys of all relations stay finite within a batch.

## What the executor does

[Dependency analysis](src/components.ts) uses `tk.std.scc`. A component starts with rules whose bodies read only completed inputs. Each recursive round extends the known sets using the rows newly added in the previous round. [The planner](src/plan.ts) partitions matches by the first new occurrence in logical order. Earlier occurrences read the old rows, the selected occurrence reads the delta and later ones read all current rows. Physical execution may reorder these tests. Distinct insertion also collapses conclusions with different witnesses.

[Insertion](src/incremental.ts) starts with a delta of changed external inputs, so a new edge can join paths from earlier batches. When a match is gone, because a row that it reads is gone or a relation that it negates has a new one, [the repair](src/repair.ts) looks for another match for its row. It may only use rows that are lower, which means found earlier. So rows in a cycle cannot hold each other, and each needs a derivation from outside. Before the first removal, the order of the rows in the tables says which are lower, and nothing else is stored. Until all rows that have to go are known, the tables do not change. So a repair can give up at any time, and then the database clears the component and recomputes it. Only actual output changes activate downstream consumers.

Read `db.report` for the version, materialized row count, peak logical rows and per-component work. Peak rows include both old and replacement tables during a rebuild. This is a tuple count, not a memory estimate. Each component reports its mode (`initial`, `insert`, `repair` or `rebuild`), recursive rounds, scans, probes, index builds, candidates visited, head tuples attempted and novel tuples. During a rebuild novel tuples include previously supported rows that were rederived. After a repair, and after one that gave up, `repair` holds the matches that were lost, the rows that were searched for and read, and the rows taken out and put back. Use `changes` for the observable difference.

For a relation with sums the database also keeps the number of matches behind each row, because a sum of 0 and a key without a match are different things. New matches are added and lost ones subtracted, both before the new rows are made. Nothing has to be searched for: a match that is gone takes away exactly what it has brought.

In linear memory nobody overwrites a row. A component that starts again leaves its rows behind, and each other row that dies has a word that says for which versions. So a repair that gives up and a batch that fails have nothing to undo. [The comment in mid.ts](src/mid.ts) shows this and the marks between the rows.

[Tests](test/incremental.test.ts) compare fresh and maintained results with breadth-first search over every directed graph on three vertices, with both single and repeated recursive occurrences, and random programs with the evaluator of the [logic textbook](../../logic/textbook/README.md). After each batch, [a naive search](test/heights.ts) checks what the database keeps for the next repair, because rows stay right for a while after that has gone wrong. [The tests in linear memory](test/linear.test.ts) also count matches, because a view that is too large repeats work and leaves the result right. [Another test](test/endless.ts) asks a naive evaluation whether a program ends.
