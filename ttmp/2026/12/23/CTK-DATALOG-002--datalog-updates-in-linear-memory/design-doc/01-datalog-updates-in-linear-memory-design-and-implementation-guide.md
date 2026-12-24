---
Title: 'Datalog updates in linear memory: design and implementation guide'
Ticket: CTK-DATALOG-002
Status: review
Topics:
    - backend
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/datalog/src/incremental.ts
      Note: The open database whose interface D2 follows
    - Path: repo://apps/datalog/src/mid.ts
      Note: The compiled version, changed by D2
    - Path: repo://apps/datalog/src/plan.ts
      Note: Strategies and variants, changed by D1
    - Path: repo://ttmp/2026/12/23/CTK-DATALOG-002--datalog-updates-in-linear-memory/scripts/prototype-open.ts
      Note: Prototype of the host's side
    - Path: repo://ttmp/2026/12/23/CTK-DATALOG-002--datalog-updates-in-linear-memory/scripts/prototype.ts
      Note: Prototype of the generated module
ExternalSources: []
Summary: 'How apps/datalog works, why one new fact was expensive, and the design that begins rules with new rows and makes the compiled version updatable, with measurements.'
LastUpdated: 2026-12-24T00:17:50.684284782-05:00
WhatFor: 'Understanding, reviewing and building D1 and D2'
WhenToUse: 'Before changing plan.ts or mid.ts in apps/datalog'
---

# Datalog updates in linear memory: design and implementation guide

This guide is for an engineer who knows TypeScript and has not seen Datalog, Mid or this repository. After reading it you can explain how `apps/datalog` computes its results, why adding one fact is expensive today, and how to build the two changes of ticket CTK-DATALOG-002:

- **D1** changes the order in which a rule's conditions are looked up, so that the work after an insertion begins with the inserted rows.
- **D2** makes the compiled version of a program updatable. Today it computes a result once.

**State of the work.** Both changes are built. The guide was written before them, and "today" in it means the app before this ticket, at commit `7bb2556`. "The prototype" is the experiment in the ticket's `scripts/` that the design was tested with. Where the build proved the text wrong, the text is corrected, and Section 18 lists what changed. Every number and every printed value below comes from a script. Section 16 says which one, and how far the times can be trusted. Figures that the text calls earlier runs are in the diary.

## 1. What we build, in one page

A Datalog program is a set of facts and a set of rules that derive more facts. `apps/datalog` can execute such a program in two ways:

| | The database | The compiled program |
| --- | --- | --- |
| Entry point | `datalog.open(program)` | `evaluate(lowered)` in `mid.ts` |
| Rows are | JavaScript arrays in a `Map` | numbers in one array of bytes |
| Rules are | interpreted, step by step | functions, one for each way to run a rule |
| Takes updates | yes | no |
| 105,376 derived rows take | about 480 ms | about 20 ms |

The database is slow and flexible, and the compiled program is fast and rigid. After this ticket the compiled program is also an open database. It takes batches of new facts, and the cost of a batch depends on the matches that its rows take part in, and not on the size of the whole result.

Take a graph with 1,000 nodes and 2,000 edges, and the rules that say which node can be reached from which. The result has 671,577 rows. Then one edge is added:

| How the new edge is processed | Time | Rows looked at |
| --- | --: | --: |
| Database, today | 423 ms | 693,165 |
| Database, with D1 | 1.47 ms | 827 |
| Compiled program, today: compile and evaluate everything again | 95 ms | all |
| Compiled program, with D1 and D2 (prototype) | about 0.25 ms | not counted |

Three things are left out on purpose. Removing rows from the compiled version is package D6. Negation and best values are D3 and D4. The design keeps room for them, and Section 13 says where.

## 2. What a Datalog program computes

### Facts, rules and rows

One small program serves the whole guide:

```text
edge(a,b). edge(b,c). edge(c,a). edge(c,d).

path(X,Y) :- edge(X,Y).
path(X,Z) :- path(X,Y), edge(Y,Z).
```

The first line has four *facts*. `edge(a,b)` says that an edge leads from a to b. `edge` is a *relation*, which is a set of *rows*, and (a, b) is one of its rows. Each row of `edge` has two columns, so the *arity* of `edge` is 2. The lower-case names a, b, c and d are *constants*.

The other two lines are *rules*. Names with a capital letter are *variables*, `:-` means "if", and the comma means "and". The second rule says: for all X, Y and Z, there is a path from X to Z if there is a path from X to Y and an edge from Y to Z. The part before `:-` is the *head*. Each condition after it is a *goal*.

`edge` gets its rows from outside, so it is an *input* relation. `path` gets its rows from rules, so it is a *derived* relation. In this language a relation is one or the other, never both.

A program means the smallest set of rows that contains the facts and satisfies the rules. In our program, `path` has 12 rows. The node d has no outgoing edge, and the other three nodes reach all four.

### Rounds, and the delta

The rows can be found in rounds. Apply the rules to what is known, add what is new, and stop when a round adds nothing. This ends, because no rule creates a constant that was not there before, so there are only finitely many possible rows.

A *match* is one way to satisfy all goals of a rule at the same time. For the second rule, `path(a,b)` with `edge(b,c)` is a match, and it gives `path(a,c)`. If every round tried all rows again, it would repeat all matches of the rounds before it. The remedy is a simple observation: a match that uses only old rows was already made in an earlier round. So a round has to look only at matches that use at least one row that the previous round found. The set of those rows is the *delta* of the round. This method is called *semi-naive evaluation*.

Here is what it does with the example. ab stands for `path(a,b)`.

| Step | Delta it starts from | New rows of `path` | Matches |
| --- | --- | --- | --: |
| First rule | the four edges | ab, bc, ca, cd | 4 |
| Round 1 | ab, bc, ca, cd | ac, ba, bd, cb | 4 |
| Round 2 | ac, ba, bd, cb | aa, ad, bb, cc | 4 |
| Round 3 | aa, ad, bb, cc | none | 4 |

That makes 16 matches for 12 rows.

### An update is another delta

Now a fifth edge arrives, `edge(d,e)`. The result needs four more paths: de, ae, be and ce. Nothing that was derived before has to be derived again, since a new fact cannot make an old conclusion wrong in this language. So the same observation helps once more: only matches that use a row added since the last result can give something new. The new edge is the delta to begin with, and rounds follow until nothing changes. This takes 4 matches.

The guide follows two updates all the way through the machine:

- **`edge(d,e)`** brings a constant that the program has not seen. It adds 1 edge and 4 paths.
- **`edge(e,a)`** closes a cycle through all five nodes. It adds 1 edge and 9 paths, so that `path` has 25 rows, all pairs of five nodes.

**Key points**

- A match is one way to satisfy all goals of a rule. The number of matches is the natural measure of work.
- Semi-naive evaluation makes each match once, because it demands a new row in each match.
- An insertion is a delta that comes from outside. It can start the same rounds.

## 3. From the text to a plan

`apps/datalog` compiles a program in stages. Each stage is a function, and `datalog.compiler(text)` in `src/index.ts` connects them to a graph. `graph.get('program')` runs the stages that are needed and keeps their results.

```text
 text --> syntax --> bound --> components --> plans --> program --> datalog.open
          parser.ts  resolve.ts components.ts  plan.ts              (the database)
                                                 ^           |
                                              strategy       +----> mid --> evaluate
                                                                    mid.ts  (compiled)
```

**`bound`** checks the program and replaces names. Each relation becomes a `Predicate` with an `id`, a name, an arity and a flag `input`. In each rule the variables get numbers, called *slots*. Our second rule becomes `path(0,2) :- path(0,1), edge(1,2)`: X has slot 0, Y has slot 1 and Z has slot 2. Constants stay what they are, a string, a `bigint` or a `{ text }` object. So in all later stages a JavaScript number in an atom is a variable, and anything else is a constant.

**`components`** sorts the relations into *groups*. Relations that need each other are in the same group, and each group comes after the groups that it reads. In our program there is one group with rules, {`path`}. It is *recursive*, because a rule for `path` reads `path`. It reads `edge` from outside. The rounds of Section 2 run inside one group. When a group is finished, its relations do not change any more, and later groups can use them like inputs.

**`plans`** is the stage that D1 changes. It decides how to find the matches of a rule.

### Variants: one for each way in

Suppose a rule has two recursive goals:

```text
path(X,Z) :- path(X,Y), path(Y,Z).
```

A new row can stand at the first goal, at the second, or at both. A match with new rows at both places must not be made twice. The planner therefore makes one *variant* of the rule for each recursive goal, and lets each goal read one of three *views* of its relation:

| Variant | First goal reads | Second goal reads |
| --- | --- | --- |
| 1 | delta | current |
| 2 | old | delta |

The *delta* holds the new rows. The *old* view holds the rows without the delta, and the *current* view holds both. A match with two new rows belongs to variant 1. Variant 2 cannot make it, because its first goal sees old rows only. In general, the variant whose delta is at goal k lets every earlier goal read old rows and every later one current rows. So a match belongs to exactly one variant, the one of its first new row. "Earlier" means earlier in the text of the rule, whatever order the goals are looked up in.

Rows can be new in two ways, and this gives two kinds of variants, plus a third kind that needs no delta. The code calls them *phases*:

| Phase | When it runs | Which goal reads the delta |
| --- | --- | --- |
| `seed` | when a group is computed from the start | none |
| `insert` | after rows were added to a relation outside the group | a goal on a relation outside the group |
| `round` | in every round after that | a goal on a relation of the group itself |

### Steps, keys and indexes

A variant lists its goals in the order in which they are looked up. Each entry is a *step*. For our second rule, the round variant has two steps:

```text
round   path(0,1) delta,   then   edge(1,2) current, key {0}
```

Read it as two nested loops. The outer loop goes through the delta of `path`, and each row gives values for slots 0 and 1. The inner loop looks for edges whose first column equals slot 1. The columns whose values are known when a step is reached are its *key*, here column 0. For each key that occurs in a plan, the executor keeps an *index*, which finds the rows with given values in the key columns without reading the others. A step without a key has to read its whole view.

Which goal comes first is not a question of correctness. Any order gives the same matches. It is decided by a *strategy*, an object with a function `score(candidate)`. The planner asks it about each goal that is left and takes the one with the highest score. On equal scores it takes the first in the text. A candidate says which atom it is, which view it reads and which columns are known:

```ts
export interface Candidate {
  readonly atom: BoundAtom;          // the goal: relation, arguments, position
  readonly view: View;               // 'current' | 'delta' | 'old'
  readonly key: readonly number[];   // the columns whose values are known by now
}
```

Today's default is `strategies.indexed`. Its score is `key.length`, so it prefers the goal with the most known columns.

### How the database runs a plan

`join` in `src/execute.ts` walks through the steps of one variant with a recursive function. For each row that fits step k it fills the slots and continues with step k + 1. Behind the last step it has a match. It builds the row of the head and adds it to the set of new rows, unless it is known. `evaluate` in the same file runs the variants of a group in rounds.

`Database` in `src/incremental.ts` is what a user holds:

```ts
const db = datalog.open(graph.get('program'));
db.apply(b => b.insert('edge', 'd', 'e'));    // one batch
db.relation('path').size;                     // 16
db.changes('path').added;                     // the 4 new rows
db.report.components[0].visited;              // rows that the loops looked at
```

`apply` runs the callback, collects the changes, and then goes through the groups in order. A group whose inputs have new rows runs its `insert` variants and then its rounds. What the group has added is the delta for the groups that read it. The report counts the work. `attempts` is the number of matches, and `visited` is the number of rows that the loops looked at, including rows that did not fit.

**Key points**

- A rule has one variant for each goal that can supply the delta. Views make sure that each match belongs to one variant.
- The strategy orders the steps. It changes the work and never the result.
- A step with a key uses an index. A step without one reads everything in its view.

## 4. D1: begin with what is new

### What is wrong

Here are the two variants of our second rule, as the planner makes them today:

```text
round    path(0,1) delta,     then  edge(1,2) current, key {0}
insert   path(0,1) current,   then  edge(1,2) delta,   key {0}
```

The first line is good. The second one runs after an edge was added, and its outer loop reads *all* paths to find the few that end where the new edge begins. When the variant is planned, no column is known for either goal. Both have score 0, so the first goal in the text wins. In our example the database looks at 20 rows for 4 matches. In a graph with 400 nodes and 800 edges it looks at 106,357.

The other order is better:

```text
insert   edge(1,2) delta,     then  path(0,1) current, key {1}
```

The outer loop reads the new edge. The inner loop uses an index on the second column of `path`, which finds the paths that end at that node. The small example needs 9 rows instead of 20.

### Should rounds begin with the delta, too?

In a round variant the same thing can happen. In `path(X,Z) :- path(X,Y), path(Y,Z)`, the variant with its delta at the second goal has the first goal read all old rows, in every round. But "the delta is small" is true after an insertion and not necessarily in the first evaluation, when whole result sets pass through the delta. So this had to be measured.

The table counts the rows that the database looks at, which does not depend on the machine. The graphs are random and have twice as many edges as nodes. "One edge" is the median of 15 insertions.

| Rules | Order | First evaluation | One edge |
| --- | --- | --: | --: |
| `path`, as above (400 nodes) | today | 316,861 | 106,357 |
| | delta first in `insert` | 316,861 | 328 |
| | delta first in both | 316,861 | 328 |
| `path(X,Z) :- edge(X,Y), path(Y,Z)` | today | 228,783 | 327 |
| | delta first in `insert` | 228,783 | 327 |
| | delta first in both | 318,159 | 327 |
| `path(X,Z) :- path(X,Y), path(Y,Z)` (200 nodes) | today | 2,859,431 | 66,684 |
| | delta first in `insert` | 2,859,431 | 66,684 |
| | delta first in both | 4,032,869 | 17,561 |
| Same generation (400 nodes) | today | 639,023 | 215,907 |
| | delta first in `insert` | 639,023 | 1,972 |
| | delta first in both | 734,741 | 1,972 |
| `path` that ends at a marked node (400 nodes) | today | 823 | 13 |
| | delta first in `insert` | 823 | 10 |
| | delta first in both | 3,246 | 5 |

*Same generation* relates nodes that have the same distance from a common ancestor: `sg(X,Y) :- edge(P,X), edge(P,Y).` and `sg(X,Y) :- edge(P,X), sg(P,Q), edge(Q,Y).` The last program has the recursive rule `path(X,Z) :- path(X,Y), edge(Y,Z), mark(Z,red).`, and one node in a hundred is marked red.

For insertions, beginning with the delta in `insert` variants is worth a factor of 100 and more in two of the five programs. The program with two recursive goals gains nothing from it, because its time goes into the rounds. There, beginning rounds with the delta saves three quarters of the work.

The price is paid in the first evaluation. Three of the large programs look at 15%, 39% and 41% more rows. The program with marked nodes looks at almost four times as many.

Where does the additional work come from?

- **The delta itself is read.** Each row is in the delta of one round only. So reading the deltas costs one visit for each row and variant, over the whole evaluation. This explains the difference for the program that names the edge first, and for same generation.
- **Rejected rows.** With two recursive goals, the inner step finds rows by an index that also leads to rows of the delta, and the old view rejects them. Such a pair of two delta rows is a match of variant 1. So there are never more of these visits than matches.
- **A selective goal comes later.** In the program with marked nodes, the constant `red` selects 4 rows out of 400. Today's order begins with them. The new order begins with the delta, follows the edges, and checks the mark last. Nothing limits this loss in general. It depends on how many rows the goals in between find.

And what does the other order cost after an insertion? A round that begins with another goal reads that goal's view, however small the delta is. An insertion that takes ten rounds reads it ten times, so the cost grows with the database and not with the change.

**Decision.** The new default begins with the delta in both kinds of variants. An open database is made for updates, and it is evaluated from the start only once. The first evaluation pays for that, almost four times in one of our five programs. An author who sees this in the report can choose `indexed`.

This also answers the question of the interface. A rule for insert variants alone would need to know the phase, which `score` does not see. The chosen rule holds in every phase, so `Candidate` stays as it is.

### Equal scores: prefer an input relation

After the first step, two goals often have equally many known columns. Take a rule that checks whether a given pair is a path with a last edge:

```text
hit(X,Z) :- ask(X,Z), path(X,Y), edge(Y,Z).
```

When `ask` has given X and Z, one column of `path` is known, and one of `edge`. Beginning with the paths from X reads hundreds of rows, and beginning with the edges into Z reads two or so. For one question the order of the text costs 325 visited rows, and preferring the input relation costs 4. Derived relations are usually the larger ones. Package D5 will ask exactly this kind of question for every row that might have to go, so it depends on this choice.

What if *no* column of either goal is known? Then both would be read completely, and nothing says that the input is the smaller one. On 400 random programs, preferring the input in this case as well made the work slightly larger: 6,351 rows at first instead of 6,272. The order of the text is the better default there, because an author can change it.

### The new strategy

```ts
export const strategies = {
  source: …,        // unchanged
  indexed: …,       // unchanged: the most known columns, then the order of the text
  delta: new Strategy('delta', c => c.view === 'delta' ? Infinity
      : c.key.length + (c.key.length && c.atom.predicate.input ? .5 : 0)).doc({
    summary: 'Begin with the new rows. Then prefer the most known columns, '
      + 'and an input relation on a tie.',
  }),
};
```

`datalog.compiler` uses `strategies.delta` by default. `indexed` keeps its name and meaning. It is still the better choice for a program that is evaluated once and never updated, and `graph.set('strategy', datalog.strategies.indexed)` selects it.

One existing test pins the plan of the old default, *reordering uses constants and prior bindings, preserving first-new occurrence identity* in `test/compiler.test.ts`. We tried the new default in a copy of the app. The other 27 tests pass unchanged. This one gets `strategy: indexed` set explicitly and keeps its assertions, and a new test pins the new default's plans.

### Other users of the app

Two more applications compile through `datalog.compiler`, so a new default could change them.

**`apps/sqlite` is not affected.** It turns the plans into bytecode for SQLite's virtual machine. Its function `rules` sets a strategy of its own, `agendaFirst`, because its lowering only works if every `round` variant begins with the delta. The bytecode and the IR of 450 random programs were the same before and after the change. SQLite uses the `seed` and `round` variants and evaluates every program from the start, so it is also a case where beginning with the delta was chosen for a first evaluation.

**`apps/hm` gains.** Its example `allocate.ts` decides which local variables of a function can share a place. It opens a database without facts and then inserts all facts in one batch. To the database this is an insertion, and `insert` variants do the work:

| Rows visited by the allocator | `indexed` | `delta` |
| --- | --: | --: |
| `examples/slots.ts` | 707 | 455 |
| 30 nested `let` | 17,082 | 8,585 |
| 120 nested `let` | 268,137 | 126,170 |

The allocation is the same. So neither application has to name another strategy.

**Key points**

- The delta is the only view whose size is limited by what has changed. So it comes first. This makes insertions cheap and can make the first evaluation more expensive.
- The strategy needs no information about the phase.
- On a tie with known columns, an input relation is probably the smaller one. Without known columns the author's order decides.

## 5. The compiled version today

### Just enough Mid

*Mid* is the intermediate language of this repository. A front end produces Mid, and shared packages interpret it, optimize it, and turn it into WebAssembly or machine code. `apps/datalog/src/mid.ts` is such a front end. You need four facts about Mid.

**A program has functions, global variables and one linear memory.** The memory is an array of bytes. An address is an ordinary 32-bit integer (`i32`), and the program decides what lies where. There are no objects.

**A function is a list of blocks.** Each operation makes one value that never changes. A loop is a block with parameters: whoever jumps to the block passes the next values. Here is a function that the prototype generates, for the variant `path(X,Y) :- edge(X,Y)` with the delta at `edge`. It is shortened where the dots are, and constants are written into the operations that use them. Lines with `%5 = …` compute a value. `br %5, a(), b()` goes to a if %5 is not zero, and to b otherwise.

```text
fn rule 0 insert 0() {
  entry:
    %0 = global.get global=0          the first new row of edge
    %1 = global.get global=2          the end of the visible rows of edge
    jump row1(%1)
  row1:
    %2 = arg                          a row number, counted from 1
    %4 = i32.add %2, -1               ... counted from 0
    %5 = i32.le_u %2, %0
    br %5, done2(), ok4()             below the first new row: finished
  ok4:
    ...                               %9 = the address of row %4
    %12 = i32.load %11                column 0
    %15 = i32.load %14                column 1
    %16 = call insert path(%12, %15)
    jump next3()
  next3:
    jump row1(%4)                     the next older row
  done2:
    ret
}
```

**A program can stop itself.** The operation `unreachable` ends the run. So does a load behind the end of the memory. This is called a *trap*. The host, here our TypeScript code, receives an exception. The memory stays as it was at that moment, and the host can still read it.

**The host calls exported functions and reads the memory.** `instantiate(program)` from `packages/run` gives an *instance* on the interpreter, which is slow and strict. `instantiateWeb(wasmBinary(program))` gives one that runs as WebAssembly. An instance has its own memory and its own globals.

TypeScript code writes Mid through a builder. `MidControl` in `packages/mid/src/control.ts` manages the blocks. `c.label(name, types)` makes a block, `c.goto(label, …values)` jumps to it, `c.bind(label)` continues building there, and `c.branchOut(condition, label)` leaves if a condition holds. `mid.ts` adds shorthands for loads, stores and globals in its class `Emit`.

### A relation in linear memory

The function `lower(program, { rows })` gives each constant a number, called its *word*: a is 0, b is 1, c is 2, d is 3. A row of `edge` is then two words. Each relation gets a fixed number of places for rows, its *room*, which is a power of two. These arrays belong to a relation:

- **`rows`** holds the rows one after the other. A row is only ever added at the end. It never moves and never changes. Its position is its *row number*.
- **`slots`** answers whether a row is known. It is a hash table with two entries for each place in `rows`. An entry is a row number plus 1, so that 0 means empty. If the entry for a hash value belongs to another row, the search goes on with the next entry.
- **`heads` and `next`** are one index. There is one such pair for each set of key columns that a plan uses. `heads[h]` is the newest row whose key has the hash value h, and `next[r]` is the next older row with the same hash value as row r. Both store row numbers plus 1, and 0 ends the chain.

This is the memory with room for 16 rows in each relation, after `edge(d,e)` has been added. The plans are those of the new strategy, so `path` has an index on column 1. The addresses are bytes, and the first 64 KB are not used.

```text
address   array                    content
65536     edge rows     16 x 2     0 1  1 2  2 0  2 3  3 4
65664     edge slots    32         5 0 0 0 0 2 0 ...
65792     path rows     16 x 2     2 3  2 0  1 2  0 1  0 2  1 3  1 0  2 1 ...
65920     path slots    32         13 9 10 12 0 3 0 ...
66048     edge heads    16         index {0}
66112     edge next     16
66176     path heads    16         index {1}
66240     path next     16
66304     end
```

Now look up the paths that end at c. The key is column 1, and c is the word 2. Its hash value is 5, and `heads[5]` leads to three rows:

```text
row number      0  1  2  3  4  5  6  7  8  9 10 11 | 12 13 14 15
path           cd ca bc ab ac bd ba cb cc bb ad aa | de ae be ce

heads[5] = 9 --> row 8 (cc) --> row 4 (ac) --> row 2 (bc) --> end
```

Two properties of these chains matter later. Rows with different keys can share a hash value, so each row's key is compared again. And row numbers fall along a chain, because each new row is put in front.

### Views are ranges of row numbers

Rows are only added, so the views of Section 3 need no sets of their own. Three global variables for each relation are enough. We call them *marks*:

```text
row number   0 .............. lo .............. hi .............. n
             |      old       |      delta      | found in this    |
             |                                  | round, not in    |
             |            current               | any view yet     |
```

`n` is the number of rows. When a round ends, `lo` moves to `hi` and `hi` moves to `n`. So the rows that were found become the delta, and nothing is copied. A step that reads the delta through an index follows the chain and stops at the first row number below `lo`. That is correct because the numbers fall.

### The generated functions

For our program, `lower` generates `insert edge`, `insert path`, `rule 0 seed`, `rule 1 round 0`, `evaluate`, `size of edge` and `size of path`. `insert r` adds a row unless `slots` knows it, puts it into each index, and returns 1 if it was new. A `rule` function is one variant, as nested loops that call `insert` for each match. `evaluate` runs the groups in order: first their `seed` variants, then rounds while there is a delta. `size of r` returns `n`.

On the host's side, the function `evaluate(lowered)` creates an instance, inserts the facts, calls the generated `evaluate`, and can then read the rows.

### What is missing

1. **There is no way to update.** `lower` drops all `insert` variants (line 52 of `mid.ts`). One more edge means compiling and evaluating everything again, which takes 95 ms on the graph with 1,000 nodes.
2. **A constant cannot arrive later.** The table of words is a local variable of `lower`, and the host cannot reach it.
3. **A full relation ends the program.** With room for 16 rows, the 25 paths of the graph with the edge (e, a) do not fit: `RuntimeError: unreachable`. The caller has to guess the size of a result before it is computed.
4. **Reading needs luck with the order of calls.** The object that `evaluate` returns has only `ms` and `rows`. There are no changes, no report, and no error messages for wrong names or arities.

**Key points**

- A relation is an array of rows that only grows, a hash table for "is it known", and one chain structure for each key.
- Views are ranges between marks. This works because rows never move.
- Marks and room are fixed when the module is generated. Only a new module can have more room.

## 6. D2: the marks of an update

### Two meanings of "delta"

For an input relation the delta of a batch is easy to say: the host adds the new edges at the end, and everything behind the old end is new. A derived relation needs more care, because two kinds of variants read it, and they mean different things by "new":

- The `round` variants of its own group want the rows that the *last round* has added.
- The `insert` variants of later groups want the rows that the *whole batch* has added. The later group runs when the rounds are over, and by then the last round's delta is empty.

One pair of marks cannot say both. So each relation gets a fourth mark, `start`, the number of rows when the batch began. Each phase reads the mark that it means:

```text
row number   0 ........ start ........ lo ........ hi ........ n
             | before    | earlier      | last      | found,    |
             | the batch | rounds       | round     | not yet   |
             |           |              |           | visible   |

insert variants    old = [0, start)    delta = [start, hi)    current = [0, hi)
round variants     old = [0, lo)       delta = [lo, hi)       current = [0, hi)
```

The generator knows the phase of each variant, so the choice costs nothing at run time. In `lower` it is one line, used wherever a view begins or ends:

```ts
const since = ({ phase }: Plan) => phase === 'round' ? lo : start;
```

The parent guide solves this differently. Its rule functions always read `lo`, and the generated `update` sets `lo` back to `start` at the end of each group. That works, but then `lo` means one thing inside a group and another behind it, and forgetting the last step gives later groups an empty delta. With two marks, each has one meaning at all times.

### The marks during `edge(d,e)`

These are the marks while the batch runs. The prototype printed them on the interpreter:

| Moment | edge: start, lo, hi, n | path: start, lo, hi, n |
| --- | --- | --- |
| `begin` | 4, 4, 4, 4 | 12, 12, 12, 12 |
| the host has inserted (d, e) | 4, 4, 4, **5** | 12, 12, 12, 12 |
| the new edge becomes visible | 4, 4, **5**, 5 | 12, 12, 12, 12 |
| `rule 0 insert 0` found de | 4, 4, 5, 5 | 12, 12, 12, **13** |
| `rule 1 insert 1` found ae, be, ce | 4, 4, 5, 5 | 12, 12, 12, **16** |
| these four become visible | 4, 4, 5, 5 | 12, 12, **16**, 16 |
| `rule 1 round 0` found nothing | 4, 4, 5, 5 | 12, 12, 16, 16 |
| the end | 4, 4, 5, 5 | 12, **16**, 16, 16 |

Read the fifth line closely. `rule 1 insert 1` looks for paths that end at d, and at that moment row 12, the path de, is already in the array. The variant must not see it. A match of a *new* path with an edge belongs to the rounds. It does not see it, because row 12 is not below `hi`.

At the end, the rows 12 to 15 of `path` are what the batch has added. The host reads them from the memory, starting at the old size.

### When a row becomes visible

Today `insert` puts a new row into the indexes at once. A chain can then lead to rows that are not visible yet, so each loop over a chain tests every row number against `hi`.

The new design moves this work to the moment when the row becomes visible. A generated function `advance r` moves the marks and enters exactly the rows that the move uncovers:

```text
advance r:
  lo(r) = hi(r)
  hi(r) = n(r)
  for row = lo(r) up to hi(r) - 1:
    for each index of r:
      h = hash of the row's key columns
      next[row] = heads[h]
      heads[h] = row + 1
```

Now a simple statement holds whenever a rule function runs: **an index of r contains exactly the visible rows, [0, hi)**. A step that reads the current view needs no test at all. A step that reads the old view skips the first rows of the chain, those from `lo` or `start` on. A step that reads the delta stops at the first older row, as before.

There is a question of cost. The new strategy needs an index on column 1 of `path`, which only an `insert` variant uses. So the first evaluation has to fill one more index than today. We compared three moments at which a row can enter the indexes, with the new strategy: in `insert`, in `advance`, and in a function that runs just before a variant reads the index. There were six runs, three with the clock and three with the processor's cycle counter. The table gives the smallest and the largest difference among the six:

| First evaluation with `advance`, compared with | `path` | same generation | `path`, two recursive goals |
| --- | --: | --: | --: |
| filling in `insert` | -11% to +10% | -24% to -11% | -28% to +4% |
| filling just before reading | +6% to +21% | -11% to +16% | -34% to +108% |
| the same rules without support for updates | 0% to +48% | -2% to +53% | -38% to +25% |

Compared with filling in `insert`, `advance` is better for same generation in all six runs, and for two recursive goals in five of them. For `path` the runs do not agree. Filling just before reading is better for `path` in all six runs. But the first update then pays for the whole index, with 3 to 10 ms for `path` and same generation, where the others need 0.1 to 0.4 ms. An updated relation would also need a mark for each index. Later updates cost the same with all three.

So speed does not decide this. We choose `advance` for the simple statement above: an index contains the visible rows, always.

The last line of the table is the price of being updatable. A first evaluation can take half as long again as in a module without `insert` variants and their indexes.

### One entry point

Today `seed` variants compute the first result. Do we need them, now that there are `insert` variants? Begin with empty relations and call all facts of the program the first batch. Then `start` is 0 everywhere, so the delta of `edge` is the whole relation, and the `insert` variants find what the `seed` variants would have found. The first evaluation is an update of the empty database.

There is one difference. A rule with two goals on input relations has one `seed` variant and two `insert` variants. The second of these reads old rows, and there are none. So `update` tests before each call whether the variant can find anything, and skips it if its delta or one of its old views is empty. With this test, the first evaluation took between 14% less and 14% more time than with `seed` variants in 14 comparisons, without a clear direction. So the module has one entry point, `update`, and no `seed` functions.

This concerns the generated module only. `plan.ts` still makes `seed` variants, because two others need them: the JavaScript database, for its first evaluation and for rebuilding a group after a removal, and `apps/sqlite`, which has no `insert` variants at all.

```text
update:
  for each input relation q:  advance q
  for each group g, in order:
    run(insert variants of g)
    for each relation r of g:  advance r
    if g is recursive:
      while lo(r) != hi(r) for some r of g:
        run(round variants of g)
        for each relation r of g:  advance r

run(variants):
  for each variant v:
    if the delta that v reads is empty:             skip v
    if an old view that v reads is empty:           skip v
    call the function of v
```

These tests also make a batch cheap in a large program. A group whose inputs have not changed costs a few comparisons.

**Key points**

- `start` marks the batch, `lo` marks the last round. An insert variant reads from `start`, a round variant from `lo`.
- A row is found, then it becomes visible. `advance` does the second step for the marks and the indexes together.
- The first evaluation is the first update.

## 7. D2: the generated functions

For our program with the new default strategy, the module exports these functions:

| Function | Called by | What it does |
| --- | --- | --- |
| `begin` | host | Every row is visible and old: advance each relation, then `start = n` |
| `insert edge`, `insert path` | host, rules | Add a row at the end unless it is known. Return 1 if it was new |
| `update` | host | Derive everything that follows from the rows since `begin` |
| `restore edge`, `restore path` | host | Take over rows that the host has copied (Section 8) |
| `size of edge`, `size of path` | host | Return `n` |

These are internal:

| Function | What it does |
| --- | --- |
| `advance edge`, `advance path` | Make the rows that were found visible |
| `rule 0 insert 0`, `rule 1 insert 1`, `rule 1 round 0` | One variant each |

The number after `rule` is the rule's `id`. The last number is the position of the goal that reads the delta. A name that belongs to a relation contains a space, and relation names in a program do not. So a relation can be called `begin` or `memory` without a conflict.

`insert r` is today's function without the loop over the indexes:

```text
insert r (x0, x1, ...):
  h = hash(x0, x1, ...) in the range of slots
  while slots[h] != 0:
    if row slots[h] - 1 equals (x0, x1, ...):  return 0
    h = h + 1, back to 0 behind the end
  if n(r) == room(r):  trap
  write the row at position n(r)
  slots[h] = n(r) + 1
  n(r) = n(r) + 1
  return 1
```

The search ends, because `slots` is twice as long as `rows` and so has empty entries at all times.

A rule function is the plan, written as nested loops. This is `rule 1 insert 1`, for the plan `edge(1,2) delta, then path(0,1) current, key {1}`:

```text
rule 1 insert 1:
  for e = hi(edge) down to start(edge) + 1:             row numbers from 1
    y, z = row e - 1 of edge
    p = heads of path {1} at hash(y)
    while p > 0:
      x, y2 = row p - 1 of path
      if y2 == y:  insert path (x, z)
      p = next of path {1} at p - 1
```

For the batch `edge(e,a)` the outer loop runs once, with y = e and z = a. The chain leads to ce, be, ae and de, in this order, and the function inserts (c,a), (b,a), (a,a) and (d,a). Only the last one is new. These are 4 of the 16 matches of this batch, and all 16 together add 9 rows: ea, da, db, eb, ec, dc, dd, ed and ee.

`insert path` adds rows to `path` while the inner loop reads a chain of `path`. This is safe. The rows that the loop reads do not move, and the chains do not change before the next `advance`.

### What must hold, and why

The correctness of an update rests on a few statements. Each one is needed by the next.

1. **A row never moves and never changes.** Only `insert` writes to `rows`, and only at position `n`.
2. **`start ≤ lo ≤ hi ≤ n ≤ room` for every relation.** `begin` makes the first four equal, `insert` raises `n`, and `advance` moves `lo` and `hi` upwards. `insert` traps before `n` could pass `room`.
3. **Rows of a relation differ from each other.** `insert` is the only way in, and it searches first.
4. **An index contains exactly the rows below `hi`, and row numbers fall along each chain.** Only `advance` writes to an index. It enters the rows between the old and the new `hi`, in rising order, each in front.
5. **When the variants of a group run, everything they read from outside is finished.** The groups are ordered that way, and `hi = n` holds for a finished relation.
6. **Each match of a batch is made once.** Take a match that uses at least one row from the batch. If none of its new rows belongs to the group itself, an `insert` variant makes it. Otherwise it is made in the round in which the last of its own-group rows is in the delta. In both cases the views of Section 3 leave one variant for it, the one of the first goal with a delta row.
7. **Between batches, nothing can be derived that is not there.** The loop over the rounds ends only when a round has added nothing. By statement 6, all matches were made by then.

Statement 6 has a consequence for testing. If a view is too large, matches are made twice, and the result is still right, because `insert` ignores known rows. So a test that compares rows cannot see such a mistake. Section 12 deals with this.

**Key points**

- Only `insert` and `advance` write to a relation's arrays. The other functions call them.
- Reading and inserting at the same time is safe, because found rows are invisible until `advance`.
- A wrong view costs time and leaves the result right. It has to be tested by counting matches.

## 8. D2: a relation is full

### What happens in the middle of a batch

Nobody can know before a batch how many rows it will derive. So the room can run out at any `insert`, in the middle of the nested loops of a rule. In our example the relations have room for 16 rows, and after `edge(d,e)` there are exactly 16 paths. The batch `edge(e,a)` needs 25.

`insert path` traps at the first new path. At that moment the instance is in no useful state: the new edge is in its array, the marks are somewhere in between, and some rows may have been derived and others not. We never call `update` on it again.

Two things in the memory are still good, though. By statement 1 of Section 7, rows never move and never change. So the rows below the *old* sizes are exactly the rows of the last complete version, 5 edges and 16 paths. The host knows the old sizes, because it reads them after every batch.

### Copy, and run the batch again

The host makes a new instance with twice the room for the relation that is full. It copies the rows of the last complete version into it. Then it runs the whole batch again:

```text
the instance that trapped               the new instance
edge  room 16   n = 6                   edge  room 16
      5 rows of the last version  --->        the same 5 rows, n = 5
      1 row of the batch                path  room 32
path  room 16   n = 16 = room                 the same 16 rows, n = 16
      16 rows of the last version --->
                                        begin, insert edge(e,a), update
                                              edge n = 6, path n = 25
```

The copy has two parts. The host copies the bytes of the `rows` arrays, which is one call for each relation. After that, `slots` and `n` of the new instance still say that it is empty. The generated function `restore r` repairs this with the code that exists already. It goes through the copied rows and calls `insert` with each:

```text
restore r (count):
  for row = 0 up to count - 1:
    insert r (the words of row `row`)
```

At each call `n` equals `row`. So `insert` writes the row to the place where it already is, and enters its number in `slots`. The indexes follow when `begin` advances the relation.

Which relation is full? After a trap the host asks each relation for its size. A relation whose size equals its room is full, and gets twice the room. Usually it is one. If a second one happens to have used its last place as well, it grows too, which does no harm. If no relation is full, the trap had another reason, and the host passes the exception on.

The new module comes from `lower` again, with other numbers for the room. Addresses and hash ranges are constants in the generated code, so another room needs another module. Building it took 25 to 45 ms for our program. The constants keep their words, because `lower` numbers the constants of the rules first and in a fixed order, and the database keeps its own table (Section 9).

### Why the caller cannot notice

The rows, the reported changes and even the order of the rows are the same as if there had been room from the beginning. The order deserves an argument. A rule function reads the delta by row number and an index chain from new to old. The room changes the hash values, so other rows may share a chain, but a chain still leads to the rows with the right key in the same order. So the rule functions call `insert` with the same rows in the same order, whatever the room is. The prototype was compared with a roomy one in 480 growths, 363 of them inside a batch, and the order was the same each time.

Section 14 says why the parent guide's method, to load the input rows into the new instance and to evaluate everything, was not chosen. In short, it takes about three to four times as long, and it loses the knowledge which rows the batch has added.

### What it costs

| 499,279 paths, one batch of 60 edges adds 25,793 paths | Time |
| --- | --: |
| with room | 9.6 ms |
| the relation becomes full in the batch | 115.4 ms |

Of the 115 ms, 43 go into the new module, 45 into copying 501,027 rows, and the rest into two attempts at the batch. An earlier run took 90.7 ms. The room doubles, so a relation that ends with n rows was copied at most n times in total over all its growths: n/2 + n/4 + … Starting with much too little room is still unwise, because each growth builds a module. From 2^14 to 2^20 paths that is six modules. The default room stays 2^20 rows. Memory that is not used costs address space only: 3,000 memories of 48 MB each, with one page in use, together take 63 MB.

A growth can fail. Linear memory ends at 4 GB, the host may refuse a large memory, and a caller can set a lower limit. Then `apply` throws, and the next section says what the caller can rely on.

**Key points**

- After a trap the rows below the old sizes are still the last complete version.
- A growth copies these rows and repeats the batch. It does not derive them again.
- Which relation was full can be read from the sizes. The generated code needs no error reporting.

## 9. D2: what a caller sees

### The same words as the database

The prototype of the parent guide has its own small interface: `insert(facts, names)`, `rows(name)` and `added(name)`. The database has another one: `apply(b => …)`, `relation(name)` and `changes(name)`. Both mean the same thing. `packages/toolkit/docs/api-design.md` asks to write three callers before choosing an interface: the smallest useful one, one that composes, and one that inspects without running anything.

**The smallest caller:**

```ts
import { datalog } from '@go-go-golems/ctk-datalog';
import { open, withMid } from '@go-go-golems/ctk-datalog/mid';

const graph = withMid(datalog.compiler(`
  edge(a,b). edge(b,c). edge(c,a). edge(c,d).
  path(X,Y) :- edge(X,Y).
  path(X,Z) :- path(X,Y), edge(Y,Z).
`));
const db = open(graph.get('mid'));
db.apply(b => b.insert('edge', 'd', 'e'));
db.relation('path').size;        // 16
db.changes('path').added;        // [['d','e'], ['a','e'], ['b','e'], ['c','e']]
```

Only the line with `open` differs from a program that uses `datalog.open`. So a caller can begin with the database and change one line when speed matters. The random tests use this, too: one function drives both.

**A caller that composes.** Pieces of a batch are functions, and a batch applies them with `use`. The type `Insertions` is the part of a batch that every open database understands. `Batch` adds `remove`, which only the JavaScript database has. A piece that only inserts works with both:

```ts
import type { Insertions } from '@go-go-golems/ctk-datalog';

const road = (from: string, to: string) => (b: Insertions) => {
  b.insert('edge', from, to).insert('edge', to, from);
};
linear.apply(b => b.use(road('e', 'a')).insert('edge', 'e', 'f'));
db.apply(road('e', 'a'));                        // the JavaScript database
linear.apply(b => b.remove('edge', 'e', 'a'));   // a type error
```

Stages compose as well. `withQuestion` rewrites the rules so that only the answers to one question are derived, and the question is a row of an input relation. With an open linear database, another question becomes a cheap batch. Before this ticket, `withMid(withQuestion(…))` worked when it ran, but did not type-check, because `withMid` accepted only the exact type of `datalog.compiler`'s graph. Now any graph with a stage `program` will do.

**A caller that inspects:**

```ts
graph.stages().get('mid').help();          // runs nothing
console.table(graph.get('mid').relations); // name, arity, input, room, address
console.table(db.report.relations);        // name, rows, added, room
db.report.restarts;                        // 1 if a relation had to grow in this batch
```

`report` is a frozen object that was made at the end of the last batch. Reading it runs no generated code, and neither does reading rows: they are decoded from memory.

### Batches

`apply` runs its callback at once and only *records* the rows. Each row is checked when it is recorded. The generated code runs after the callback has returned. So an error in the callback leaves the database as it was, and a read inside the callback sees the version before the batch. These are the rules of `Database.apply`, and the same code enforces them: the recording part of `incremental.ts` moves into a class `Editor` in a new file `batch.ts`, and both databases own one.

| The batch contains | What happens |
| --- | --- |
| a constant that is new | It gets the next word. Nothing else changes, because generated code contains only the constants of the rules |
| a name that is not in the program | `Error: unknown predicate x`, nothing is changed |
| a row with the wrong number of columns | `Error: inconsistent arity for edge`, nothing is changed |
| a derived relation | `Error: cannot update derived predicate path`, nothing is changed |
| a JavaScript number, or a symbol in upper case | `Error: expected symbol, quoted string or bigint`, nothing is changed |
| a row that is known, or the same row twice | `insert` finds it. It is not in `changes` |
| `remove`, called from JavaScript without types | `Error: cannot remove from edge: …`, nothing is changed |
| nothing | A new version without changes |

### Snapshots and changes

`relation(name)` returns a snapshot with `size` and `rows()`, as the database does. The database copies its rows for this. The linear database does not have to. Rows are only added, so the first `size` rows of the array stay what they are, whatever comes later. A snapshot remembers its memory and its size, and decodes the rows when `rows()` is called for the first time. After a growth it still reads the memory of the old instance, which stays alive as long as the snapshot does.

`changes(name).added` holds the rows from the old size on. `removed` is there for the common type, and always empty. As in the database, all rows of version 0 count as added.

### Constants

A class of its own translates between values and words. Each open database has one:

```ts
export class Constants {
  constructor(values?: Iterable<Value>);   // numbered in this order
  word(value: Value): number;              // equal values, equal words
  value(word: number): Value;
  values(): readonly Value[];              // all of them, by their words
}
```

`lower` puts the constants of the rules into a list, `lowered.constants`, in the order of the rules and of their arguments. The generated code contains their words. A database begins with `new Constants(lowered.constants)` and numbers whatever arrives later. After a growth it keeps its table, because lowering the same rules gives the same first words.

In the prototype of the parent guide, `lower` returns its own table, and all databases opened from one compiled program write into it. The results stay right, because a word still means one value. But the table then keeps the constants of every database that was ever opened, and the graph keeps the compiled program as the result of a stage, which should not change. So the table belongs to the database.

This class is also the place where D4 will change the numbering. It needs an integer n to have the word 2n + 1, so that comparing two words compares the integers. Other constants then get even words. Only `word` and `value` know the rule. The generated code compares words for equality and otherwise copies them, and nothing else in `mid.ts` may rely on words being small or dense.

### When something fails

There is one promise: **`apply` either completes the batch or throws, and after a throw the database is at the version before the batch.** It can be read, and it takes further batches.

| Failure | Handling |
| --- | --- |
| The callback throws, or a row is refused | Nothing has run yet |
| A relation is full | Growth. The caller sees a slower batch |
| The larger program would exceed the limit, or the host refuses the memory | `apply` throws. The batch is lost, the version stays |
| Another trap or error in generated code | `apply` throws the original error. This would be a bug in `mid.ts` |

In the last two cases the instance is used up, but its rows below the old sizes are good. The database remembers that the instance is not clean. The next `apply` first makes a new instance of the same room from these rows, exactly as a growth does. This is the core of the class:

```text
materialize(facts):                                  facts: relation and words of each row
  next = instance if it is clean, else restored(lowered)
  program = lowered
  clean = false
  restarts = 0
  repeat:
    try:
      next.begin(); next.insert each fact; next.update()
      leave the loop
    catch error:
      full = the relations of next whose size equals their room
      if full is empty:  throw error
      program = program.resized(twice the room for each of full)     may throw
      next = restored(program)                                       may throw
      restarts = restarts + 1
  lowered, instance, clean = program, next, true
  before = size;  size = the sizes of next
  report = ...

restored(program):
  next = a new instance of program
  for each relation r:
    copy size(r) rows from instance to next           the last complete version
    next.restore r (size(r))
  return next
```

`instance`, `lowered` and `size` change together, and only after success. So `restored` always copies from the last complete version, also when a batch needs several growths. The constructor calls `materialize` with the facts of the program, while all sizes are 0.

**Key points**

- Same words as the database, minus `remove`. One type, `Insertions`, says what both can do.
- The callback records, then the generated code runs. Errors in a batch cost nothing.
- State is replaced only after success. That one rule gives both growth and recovery.

## 10. The interface in full

These are the declarations as built.

```ts
// src/plan.ts
export const strategies: { source: Strategy; indexed: Strategy; delta: Strategy };

// src/batch.ts
export interface Insertions {
  insert(name: string, ...row: Value[]): this;
  use(edit: (batch: this) => void): this;
}
export interface Batch extends Insertions {
  remove(name: string, ...row: Value[]): this;
}
export class Editor {                                  // internal: both databases own one
  constructor(predicates: readonly Predicate[]);
  lookup(name: string): Predicate;                     // or: unknown predicate
  run(edit: (batch: Batch) => void,
      write: (predicate: Predicate, row: Row, present: boolean) => void): void;
}

// src/constants.ts, internal: class Constants, Section 9

// src/mid.ts
/** Room for rows, a power of two: for every relation, or by name. */
export type Room = number | Readonly<Record<string, number>>;
export interface LowerOptions {
  /** 2 ** 20 where nothing is given. `open` gives a relation more when it is full. */
  rows?: Room;
  /** The most bytes of linear memory. 4 GB unless given. */
  limit?: number;
}
export interface Area extends Predicate {              // id, name, arity, input
  readonly room: number;                               // in rows
  readonly rows: number;                               // the address of row 0
}
export interface Lowered {
  readonly program: MidProgram;
  readonly bytes: number;
  readonly relations: readonly Area[];                 // by predicate id
  readonly constants: readonly Value[];                // of the rules, by their words
  readonly facts: readonly Fact[];
  resized(rows: Room): Lowered;                        // the same rules with other room
}
export function lower(program: Program, options?: LowerOptions): Lowered;
export function withMid<S extends { program: Program }>(
  graph: StageGraph<S>, options?: LowerOptions): StageGraph<S & { mid: Lowered }>;

// src/linear.ts, exported through src/mid.ts
export interface LinearOptions {
  engine?: 'wasm' | 'mid';                             // default: 'wasm'
  plan?: MidPlan;                                      // the optimizer; default: none
}
export interface LinearReport {
  readonly version: number;
  readonly rows: number;                               // of all relations
  readonly bytes: number;                              // of linear memory
  readonly ms: number;                                 // in `update`, for the last batch
  readonly restarts: number;                           // growths in the last batch
  readonly relations: readonly {
    readonly name: string; readonly rows: number;
    readonly added: number; readonly room: number;
  }[];
}
export class LinearDatabase {
  constructor(lowered: Lowered, options?: LinearOptions);
  get report(): LinearReport;
  relation(name: string): Snapshot;
  changes(name: string): Changes;
  apply(edit: (batch: Insertions) => void): this;
}
export function open(lowered: Lowered, options?: LinearOptions): LinearDatabase;
```

`Snapshot` and `Changes` are the existing types from `incremental.ts`. A name in `rows` that is not a relation of the program is an error, so that a typing mistake does not go unnoticed.

The optimizer is off by default, as it is in `evaluate` today. V8 optimizes the WebAssembly itself, and `mid.standard` made no measurable difference here: the first evaluation took 115 ms with it and 107 ms without, and 30 insertions 7.6 ms and 7.3 ms. Tests run with both.

**`evaluate(lowered)` goes away.** It did three things: load the facts, compute, and read rows. `open(lowered)` does the same and can do more. The time that `evaluate` returned is `report.ms`. Keeping both would mean two host paths over the same module, one of which traps where the other grows. This changes four existing tests and the script `examples/speed.ts`. Three tests keep their assertions and call `open` instead. The fourth, *a relation that outgrows its area stops the run*, asserted the limit that this ticket removes. It becomes the test that the relation grows, and it keeps its checks of `rows` that is not a power of two and of the 4 GB limit.

## 11. Implementation steps

Each step ends with passing tests and a commit. Tests are written before the code that they test, and are seen to fail.

| Step | Files | What to do |
| --- | --- | --- |
| 1. D1 | `plan.ts`, `index.ts`, `compiler.test.ts`, `incremental.test.ts`, `README.md` | Add `strategies.delta` (Section 4) and make it the default. Set `indexed` in the one test that pins the old plan. Tests T1 to T3 |
| 2. One batch recorder | new `batch.ts`, `incremental.ts`, `index.ts` | Move `Batch` and the recording part of `Database.apply` into `Editor`. `Database` passes a `write` that fills its `Edits`. Export `Insertions`. No behaviour changes, so the existing tests are the check |
| 3. The comparison | `test/random.ts`, new `test/linear.test.ts` | Add `batch(arity, constants)` to the generator: rows for `e`, `f` and `g` with known and new constants, among them integers and quoted strings. Write T4 against `open`, which does not exist yet |
| 4. The module | `mid.ts`, new `constants.ts` | `lower` numbers the constants of the rules first. Room for each relation, and `limit`. Four marks and `since`. `insert` without indexes, `advance`, `restore`, `begin`, `update` with its tests for empty views. Remove `seed` functions and the generated `evaluate`. Return `Lowered` |
| 5. The open database | new `linear.ts`, `mid.ts`, `mid.test.ts` | `LinearDatabase` and `open`, without growth: a trap is passed on. Remove the host's `evaluate` and move its tests. T4 passes now, then T5, T7, T8 and T9 |
| 6. Growth | `linear.ts`, `linear.test.ts` | `resized`, `restored`, the loop of Section 9. T6 and T10 |
| 7. Around it | `README.md`, `examples/speed.ts`, `package.json`, `.gate.d/10-suites-packages.ts`, the planner's fixtures | Describe `open`, the new default and growth. Measure the four workloads again, first evaluation and one insertion, old and new alternately. New test counts, `npm run plans:update -w tools/gate` |

Details that are easy to get wrong:

- **Step 4, indexes.** `lower` collects the keys of all `insert` and `round` variants. `seed` variants no longer count.
- **Step 4, the tests in `update`.** The delta of an `insert` variant begins at `start`, that of a `round` variant at `lo`. The test must use the same mark as the rule function, so both call `since`.
- **Step 4, `begin`.** It calls `advance r` before it sets `start`. After `restore` this fills the indexes. Between ordinary batches it finds nothing to do.
- **Step 5, order.** Read the sizes after a successful `update`, never after a trap, except to find the full relation.
- **Step 6, copying.** Take both addresses from the `relations` of the two modules. They differ as soon as one relation before them has grown.
- **Step 7, `package.json`.** `./mid` keeps pointing to `src/mid.ts`, which exports `open` from `linear.ts`. `linear.ts` imports only types from `mid.ts`, so there is no cycle at run time.

**As built:** steps 4 and 5 are one commit, because the host's `evaluate` cannot run a module without `seed` functions. The other steps are one commit each.

The prototype can be read beside this: `scripts/prototype.ts` for step 4 and `scripts/prototype-open.ts` for steps 5 and 6. It has switches for the alternatives that were measured, and no error handling. Port the ideas and leave the switches behind.

## 12. Test plan

### What the comparison must notice

The obvious test compares the rows and the reported additions with a new database. We broke the prototype in six places to see what this test notices. Three of the six mistakes passed it:

| Mistake made on purpose | Rows and additions | Matches |
| --- | --- | --- |
| An `insert` variant reads from `lo` instead of `start` | noticed | noticed |
| Input relations do not advance | noticed | noticed |
| The `insert` variants do not run | noticed | noticed |
| A `round` variant reads from `start` instead of `lo` | **not noticed** | noticed |
| `begin` does not move `start` | **not noticed** | noticed |
| An old view reads the delta, too | **not noticed** | noticed |

The three are exactly the mistakes that make an update as expensive as a new evaluation, which is what this ticket is about. Section 7 explained the reason: extra matches produce rows that are known already.

So the test also counts matches. On the interpreter, every call of a generated function goes through the method `call` of the instance. The test replaces it by a function that counts the calls of `insert r` while `update` runs. That number must equal the sum of `attempts` in the report of the JavaScript database after the same batch. Both run the same plans, so the numbers are equal and not merely close: 3,130 matches in 1,000 batches agreed.

### The tests

| | Test | Checks |
| --- | --- | --- |
| T1 | Plans of the default strategy | The steps of all variants of the example, of `hit`, and of the pinned program |
| T2 | 15 single edges in the graph with 400 nodes and 800 edges | The median is at most 500 visited rows, counted in the report. 328 are expected. The most expensive of the 15 needs 2,290, because it adds more paths |
| T3 | Random programs in the database, every strategy | Insertions and removals. Rows and changes equal those of new databases |
| T4 | Random programs in linear memory | 30 programs with 4 batches each in `npm test`, and 250 with `npm run fuzz`. After each batch: rows and additions of a new database, and on the interpreter the matches of an updated one. Every strategy, both engines, with and without `mid.standard` |
| T5 | The example of this guide | Both updates, rows and changes, step by step |
| T6 | Growth | A relation grows three times, at least once inside a batch. Rows, order, changes and snapshots equal those of a database with room. The random programs run with room for 4 rows, too |
| T7 | Mistakes in a batch | Each line of the table in Section 9, a nested batch, a batch used after its end. The version, the rows and the next batch are as if nothing had happened |
| T8 | A question | `withMid(withQuestion(…))` type-checks, and another question is an insertion |
| T9 | Independence | Two databases from one compiled program do not see each other's rows or constants. A snapshot stays the same after later batches |
| T10 | A growth that is refused | With a small `limit`, `apply` throws. The database keeps its version, and a smaller batch succeeds afterwards |

A test that the plan missed, T11, counts how often a module is built: once at first, once for each growth, and once after a batch that failed. Without it, a database that builds a new module for every batch passes all other tests.

The finished code was broken in 19 places to check the tests (`scripts/15-mutations.py`). They notice 18. The other one lets databases share their constants, which does not change any result (Section 9).

Types get negative cases in the same files: `remove` in a linear batch, and a piece that needs `Batch`.

A counted number is better than a time in a test. The ticket's condition that 30 single insertions into the graph with 1,000 nodes take less than 10 ms together is checked by `scripts/17-thirty.ts`. The prototype needed 7.3 ms, and between 5.5 and 9.6 ms in earlier runs. This is close enough to the limit that a busy machine can miss it.

Following AGENTS.md, all tests run with toolkit checks off and on. The new counts go into `.gate.d/10-suites-packages.ts`, which expects 28 today.

## 13. Room for the next packages

| Package | What it will need | What is prepared |
| --- | --- | --- |
| D3, negation | A function `has r` that searches and does not add | It is the search loop of `insert`. A group that negates a changed relation has to be computed again, which this design does not offer: a restart from the input rows is possible |
| D4, `min` and `max` | Integers as words 2n + 1. A better row replaces a worse one | `Constants` is the only place that numbers. Replacing means appending a row and marking the old one dead |
| D5, removal in the database | On a tie, the input relation first | The new default strategy |
| D6, removal here | Dead rows | `Insertions` becomes `Batch`, `changes().removed` gets rows, and copying only the living rows is what `restored` does |

One promise has to be given up then. When rows can die, the first `size` rows no longer are the snapshot. D4 or D6 must decode a snapshot when it is made, or give rows a version. The interface does not change, because `rows()` never said when it decodes.

## 14. Alternatives

### For D1

- **Begin with the delta only in `insert` variants.** This keeps today's first evaluations. The work package asks to treat rounds the same way only if they gain, and our result is mixed: they gain in updates and lose in first evaluations. It leaves the program with two recursive goals at 66,684 visited rows for one edge instead of 17,561, and it needs the phase in `Candidate`.
- **Decide while running, by comparing sizes.** Begin with whichever goal has fewer rows at the moment. This would avoid most of the loss in the first evaluation, also with marked nodes. It needs two functions for each such variant, or an interpreter for plans. We did not try it.
- **Prefer a goal with a constant to the delta.** This would keep today's order for marked nodes. But a constant does not have to be selective, and each round would read all rows with that constant.
- **Prefer the input on every tie.** Slightly more work on random programs, and it takes the choice away from the author where no column is known.

### For the marks and functions

- **Three marks, and `lo` goes back to `start` behind each group.** This is the trial's way. We did not compare the speed. We prefer one meaning for each mark.
- **`insert` fills the indexes, as today.** Slower for same generation in all runs, and about equal for `path` (Section 6). The loops need a test for rows that are not visible.
- **Fill an index only when a variant reads it.** Faster for `path` in all runs, by 6% to 21%, and mixed for the others (Section 6). The first batch pays for the whole index, and each index needs a mark of its own. If the first evaluation matters more than we assume, this is the alternative to come back to.
- **Keep `seed` variants and a function `evaluate`.** One more function for each rule without recursion, and a second way in. No clear gain in time.

### For a full relation

- **Load the input rows into the new module and evaluate everything.** This is the parent guide's proposal. It takes 128 ms where copying takes 46 ms for 671,577 paths, and 195 ms against 52 ms for 697,919 rows of same generation. It also loses the marks: the new instance has derived old and new rows together, so the host would have to compare all rows to find out what the batch has added.
- **Insert the old rows one by one from JavaScript.** 220 ms and 227 ms for the same rows. That is slower than evaluating.
- **Grow in place with `memory.grow`.** No second instance and no repeated batch. But every base address and every hash range becomes a variable that each access has to read, and a generated function has to rebuild tables in the middle of a rule. All programs would pay in their inner loops for something that happens rarely. We did not measure this.
- **Check the room before the batch.** Possible for input relations, whose new rows the host can count. The number of derived rows is not known in advance.
- **`insert` returns "full" and the rules return early.** One more test behind each match, and the instance is still in the middle of a batch.

### For the interface

- **`insert(facts)`, `rows(name)` and `added(name)`.** Shorter to implement. Users and tests would need two vocabularies for one idea.
- **One class for both storages.** `datalog.open` could take either program. The two share the recorder and the types, and nothing of the evaluation. A common class would only forward calls.
- **`remove` by computing everything again.** The recovery code makes this easy. But it is what D6 replaces, and until then an operation that is a thousand times slower than its neighbour should not look the same.

## 15. Risks and open questions

**Risks.**

- *A growth holds two instances at once.* With the doubled room, that is three times the memory of the old instance for a moment. A database near 1.5 GB may not be able to grow. The `limit` makes the failure clean, not impossible.
- *A snapshot keeps an instance alive.* After a growth, a snapshot that nobody drops keeps the old memory. The README says so.
- *The time for many small batches is spent on the host's side.* Each inserted row is a call from JavaScript with its words. This is fine for batches of a few thousand rows and was not optimized.
- *V8 decides when to optimize the module.* A first evaluation of 60 ms runs partly in unoptimized code. Its time varies more from this than from most changes discussed here.

**Answers from the review.**

1. The host's `evaluate` goes, and the test that expected a trap becomes a test of growth. The repository prefers a clean break to two ways of doing one thing.
2. `strategies.delta` is the default for both kinds of variants, with its more expensive first evaluations.
3. One kind of module is enough. A program that is evaluated once can choose `strategies.indexed`.
4. The option `limit` stays.

## 16. Evidence

The scripts are in the ticket's `scripts/`, their output is in `sources/`. All run from the root of the repository with `node --conditions=ctk-source <script>`.

| Script | Output | Used in |
| --- | --- | --- |
| `01-strategies.ts` | `02-strategies-database.txt` | Section 4, visited rows |
| `02-ties.ts` | `03-ties.txt` | Section 4, equal scores |
| `03-mid-strategies.ts` | `04-strategies-mid.txt` | The strategies in linear memory |
| `04-one-shot.ts` | `05-one-shot.txt` | Section 6, `seed` variants or not |
| `05-link.ts` | `06-link.txt`, `06-link-earlier-runs.txt` | Section 6, when rows enter the indexes, three runs |
| `12-one-version.sh` | `12-one-version.txt` | Section 6, the same with cycle counters, three runs |
| `06-random-batches.ts` | `11-random-batches.txt` | 1,000 batches, 480 growths, matches |
| `07-example.ts` | `07-example.txt` | All printed values of the example |
| `08-growth.ts` | `08-growth.txt` | Sections 8, 10 and 14 |
| `09-mutations.sh` | `09-mutations.txt` | Section 12 |
| `14-other-apps.ts` | `14-other-apps-before.txt`, `15-other-apps-after.txt` | Section 4, other users of the app |
| `10-today.ts` | `10-today.txt` | Section 5, what is missing |
| `13-memories.mjs` | `13-memories.txt` | Section 8, unused memory |
| `15-mutations.py` | `16-mutations-built.txt` | Section 12, mistakes in the finished code |
| `16-before-after.ts` | `17-before-after.txt` | Section 18 |
| `17-thirty.ts` | `20-thirty.txt` | Section 18, the ticket's condition |
| `18-first-evaluation.ts` | `21-first-evaluation.txt` | Section 18, first evaluation after the review |
| `19-walkthrough.ts` | `22-walkthrough.txt` | The example on the finished code, and matches for one edge |
| `20-text-keys.ts` | `23-text-keys.txt` | Section 18, order and text keys |
| `16-before-after.ts` | `24-before-after-merged.txt` | The table of Section 18, repeated on the merged code |
| `21-growth.ts` | `25-growth-built.txt` | A growth in the finished code |
| `15-mutations.py` with `ROWS_ALONE=1` | `26-mutations-rows-alone.txt` | The planted mistakes without counting matches |
| `03-naive-check.mjs` of CTK-LOGIC-002 | `27-naive-check.txt` | Both databases beside a naive evaluator |

The first two rows of the second table in Section 1 come from the parent ticket CTK-LOGIC-002, `sources/02-delta-first.txt`.

**How far to trust the times.** They were measured on a laptop with Node 24.18 while other work was running. The versions of one comparison ran alternately in one process, except for the cycle counters, which need a process for each version. In `04-one-shot.ts` and `05-link.ts` they also changed places. Even so, the same measurement varied by up to a factor of two between runs. Differences below about 20% mean nothing here, unless several runs agree. Counted rows and matches do not have this problem, and the decisions rest on them wherever possible. The README gives rounded times for one example only, for the same reason.

**Cycle counters disagree, too.** The three runs with `12-one-version.sh` differ in how much of the work ran in code that V8 had optimized: each evaluation in a fresh module, in a module whose code is shared, or in optimized code only. In the last case, filling the indexes just before reading takes half the cycles of `advance` for two recursive goals. In the first two cases it takes more. We have no explanation for this.

### Two updates in linear memory, by strategy

Prototype as Wasm, optimized by `mid.standard`. The first evaluation is the median of 5 runs, one edge the median of 5 runs with 15 insertions each. Graphs as in Section 4:

| Rules | First, today's order | First, new default | One edge, today's order | One edge, new default |
| --- | --: | --: | --: | --: |
| `path` | 36.8 ms | 31.5 ms | 0.584 ms | 0.040 ms |
| `path`, edge first | 29.6 ms | 27.3 ms | 0.027 ms | 0.045 ms |
| `path`, two recursive goals | 35.3 ms | 44.2 ms | 0.312 ms | 0.106 ms |
| Same generation | 32.6 ms | 35.3 ms | 1.165 ms | 0.093 ms |
| `path` to a marked node | 11.9 ms | 15.1 ms | 0.009 ms | 0.010 ms |
| Triangles | 8.7 ms | 8.1 ms | 0.038 ms | 0.008 ms |
| Two edges | 10.9 ms | 8.8 ms | 0.018 ms | 0.011 ms |

First evaluations vary between runs. With the new default, two recursive goals took 23 ms in one other script and 43 ms in another.

## 17. Where everything is

| File in `apps/datalog` | What it has | Changed by |
| --- | --- | --- |
| `src/index.ts` | `datalog`, the stage graph, the default strategy | steps 1, 2 |
| `src/parser.ts` | Syntax, `Value`, `copyValue` | |
| `src/resolve.ts` | `Predicate`, `BoundAtom`, `Rule`, `Fact`, slots | |
| `src/components.ts` | Groups in order | |
| `src/plan.ts` | `Strategy`, `strategies` (line 22), `variants` (line 44) | step 1 |
| `src/execute.ts` | `join` and the rounds of the database | |
| `src/incremental.ts` | `Database`, `apply` (line 70), `#materialize` (line 96) | step 2 |
| `src/relation.ts` | Rows and indexes of the database, `tupleKey` | |
| `src/mid.ts` | `lower` (line 44), `insert` (line 70), rule functions (line 103), `evaluate` (line 141), `withMid` (line 183) | steps 4, 5 |
| `src/demand.ts` | `withQuestion` | |
| `src/batch.ts`, `src/constants.ts`, `src/linear.ts` | New | steps 2, 4, 5, 6 |
| `test/random.ts` | Random programs | step 3 |
| `test/mid.test.ts`, `test/compiler.test.ts` | Existing tests that change | steps 1, 5 |
| `test/linear.test.ts`, `test/updates.ts`, `test/fuzz.ts` | New | steps 3, 5, 6 |

| Elsewhere | What it has |
| --- | --- |
| `packages/mid/src/control.ts` | `MidControl`: labels, jumps, loops |
| `packages/mid/README.md` | The manual of Mid |
| `packages/run/src/runtime.ts` | The interpreter's `Instance`, with `invoke`, `call` and `mem0` |
| `packages/run/src/run/web.ts` | `instantiateWeb` |
| `packages/toolkit/docs/api-design.md` | How interfaces are designed here |
| `ttmp/2026/12/23/CTK-LOGIC-002--logic-engines-on-mid-roadmap/` | The parent ticket: roadmap, work packages, and the parent guide in `sources/` |

Line numbers refer to commit `7bb2556`, whose `apps/datalog` was last changed in `996918b`.

### Words

| Word | Meaning |
| --- | --- |
| Advance | Make the found rows of a relation visible: move its marks and enter the rows into its indexes |
| Batch | The rows that one call of `apply` adds |
| Current, delta, old | The three views of a relation: all visible rows, the new ones, the others |
| Group | Relations that need each other, computed together. In the code: component |
| Match | One way to satisfy all goals of a rule at once. In reports: attempt |
| Phase | Which kind of variant: `seed`, `insert` or `round` |
| Room | The number of rows for which a relation has memory |
| Round | One pass over a recursive group, which begins with the rows that the last one found |
| Slot | The number of a variable in a rule. The array `slots` of a relation is something else: its hash table |
| Variant | One plan for a rule, for one goal that supplies the delta |
| Version | The state after a batch. Version 0 is the first evaluation |
| Word | The 32-bit number that stands for a constant |

## 18. As built

What the build changed or added, compared with the reviewed version of this guide:

- **Other users of the app** were missing. Section 4 has them now. `apps/sqlite` names its own strategy, and `apps/hm` gains.
- **`seed` variants stay** in `plan.ts`. Only the generated module has none (Section 6).
- **The first evaluation of the database** with two recursive goals costs more than the "quarter to a third" that the review was told. The rows visited are still 41% more. But the median time was 43% to 107% higher in four runs, and 46% in the last one, which is in the table. The reason was found in the review: `join` built a text key for each row that it checked against the delta, and the new order makes it check more rows. A row of a delta is the same object as in its table, so `join` now looks for the object in a set, and builds no key. With that, the new order takes as long as the old one here: medians of 1,704 and 1,874 ms in five runs in turns (`scripts/18-first-evaluation.ts`, `sources/21-first-evaluation.txt`). The table below was measured before this change.
- **Sharing constants** between databases does not give wrong results, as the first version suggested. It only lets one table grow for all (Section 9).
- **An untested waste.** A database that never reuses its module is correct and slow. Test T11 is for this (Section 12).
- **`Area` has the `id`** of its predicate, and `Constants` can list its values.
- **Smaller random tests in `npm test`.** Encoding one module as WebAssembly takes about 30 ms, and 100 ms with the toolkit's checks. The 1,000 batches of the ticket's condition run with `npm run fuzz`.

The app before and after, on a laptop with other work running, both versions alternately in one process. The times are medians of the last of four runs. The first two overlapped by mistake, and a stray process of this ticket disturbed the first three. `sources/17-before-after.txt` has all of them. Before, one more edge in Wasm meant compiling and evaluating everything again:

| Program | | Before | After |
| --- | --- | --: | --: |
| `path`, 400 nodes | Database, first evaluation | 927 ms | 1,144 ms |
|  | Database, one edge | 82 ms | 0.66 ms |
|  | Wasm, first evaluation | 24 ms | 25 ms |
|  | Wasm, with building the module | 50 ms | 105 ms |
|  | Wasm, one edge | 57 ms | 0.06 ms |
| | Database, rows visited at first | 316,861 | 316,861 |
| | Database, rows visited for one edge | 106,357 | 328 |
| `path`, 1,000 nodes | Database, first evaluation | 5,648 ms | 5,427 ms |
|  | Database, one edge | 445 ms | 2.33 ms |
|  | Wasm, first evaluation | 96 ms | 128 ms |
|  | Wasm, with building the module | 237 ms | 153 ms |
|  | Wasm, one edge | 110 ms | 0.16 ms |
| | Database, rows visited at first | 2,019,704 | 2,019,704 |
| | Database, rows visited for one edge | 693,165 | 827 |
| `path`, two recursive goals, 200 nodes | Database, first evaluation | 2,520 ms | 3,687 ms |
|  | Database, one edge | 77 ms | 12 ms |
|  | Wasm, first evaluation | 40 ms | 46 ms |
|  | Wasm, with building the module | 68 ms | 64 ms |
|  | Wasm, one edge | 68 ms | 0.14 ms |
| | Database, rows visited at first | 2,859,431 | 4,032,869 |
| | Database, rows visited for one edge | 66,684 | 17,561 |
| Same generation, 400 nodes | Database, first evaluation | 1,464 ms | 1,522 ms |
|  | Database, one edge | 228 ms | 3.49 ms |
|  | Wasm, first evaluation | 57 ms | 43 ms |
|  | Wasm, with building the module | 88 ms | 106 ms |
|  | Wasm, one edge | 104 ms | 0.15 ms |
| | Database, rows visited at first | 639,023 | 734,741 |
| | Database, rows visited for one edge | 215,907 | 1,972 |

Opening a compiled program takes longer than before in most runs, probably because the module is larger. The ticket's condition is 30 single insertions into the graph with 1,000 nodes in less than 10 ms. The guide wanted `examples/speed.ts` to check it. That does it once, and printed 12 ms (`sources/18-speed.txt`). So `scripts/17-thirty.ts` repeats it: three times 15 runs, with medians of 7.6, 7.5 and 8.7 ms. 41 of the 45 runs are below 10 ms, and the slowest took 18.7 ms (`sources/20-thirty.txt`). On this machine the condition holds for the median, not for every run.

**Times on uu.** Both conditions were measured again on a reserved processor of uu (Ryzen 9 3950X, 3.8 GHz), with the merged code. The source is `sources/timing/logic-datalog-1.md` in the parent ticket CTK-LOGIC-002. These numbers replace the laptop's where both exist.

| Measured on uu | Result |
| --- | --- |
| 30 single insertions, 1,000 nodes, 45 runs | median 3.95 ms, from 3.73 to 11.56 ms, 44 of 45 below 10 ms |
| of it in generated code | median 3.69 ms, from 3.51 to 4.65 ms |
| First evaluation, two recursive goals, `indexed` and `delta` | 1,376 and 1,443 ms (+4.9%) |
| First evaluation, same generation | 665 and 679 ms |
| First evaluation, `path` | 460 and 461 ms |

The first evaluations are medians of nine runs in turns, both orders with the lookup by identity. `scripts/20-text-keys.ts` separates the order from the lookup on the laptop: with text keys the new order takes 49% longer in the median, and 2% with identity. It makes 1,983,057 lookups in a delta, and the old order 49,755.

**What an update costs.** Earlier versions of this guide said that an update costs what it adds. That is not exact. The median edge in the graph with 400 nodes makes 327 matches and adds no path at all, because its ends were connected before. Of the 30 edges in the condition above, 19 add nothing, and all 30 together make 74,214 matches for 27,442 new rows. So an update costs the matches that its rows take part in (`sources/22-walkthrough.txt`).
