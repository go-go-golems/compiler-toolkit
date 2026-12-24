---
Title: 'Datalog negation and best values: design and implementation guide'
Ticket: CTK-DATALOG-003
Status: active
Topics:
    - frontend
    - backend
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/datalog/src/mid.ts
      Note: The generated module, changed by D3 and D4
    - Path: repo://apps/datalog/src/linear.ts
      Note: Versions, changes and failures of the linear database
    - Path: repo://apps/datalog/src/incremental.ts
      Note: Batches of the database, and the undo list
    - Path: repo://apps/datalog/src/components.ts
      Note: Groups, and most refusals
    - Path: repo://ttmp/2026/12/24/CTK-DATALOG-003--datalog-negation-and-best-values/scripts/prototype/mid.ts
      Note: Prototype of the generated module
    - Path: repo://ttmp/2026/12/24/CTK-DATALOG-003--datalog-negation-and-best-values/scripts/prototype/linear.ts
      Note: Prototype of the host
    - Path: repo://ttmp/2026/12/24/CTK-DATALOG-003--datalog-negation-and-best-values/scripts/random-programs.ts
      Note: Random programs with not, min and max
ExternalSources: []
Summary: 'What negation and best values mean in Datalog, why they make insertions remove rows, and a design for both in the database, in linear memory and with questions, with measurements.'
LastUpdated: 2026-12-24T03:05:06.325150689-05:00
WhatFor: 'Understanding, reviewing and building D3 and D4'
WhenToUse: 'Before changing apps/datalog'
---

# Datalog negation and best values: design and implementation guide

This guide is for an engineer who knows TypeScript and has not seen Datalog, Mid or this repository. After reading it you can explain what `not` and `min` mean in a Datalog rule, why both make an update harder, and how to build the two packages of ticket CTK-DATALOG-003:

- **D3, negation.** A rule may ask for the absence of a row: `alone(X) :- node(X), not reach(X).`
- **D4, best values.** A relation may keep only the smallest or the largest value for each key: `dist(Y, min(C + W)) :- dist(X, C), edge(X, Y, W).`

**State of the work.** Both packages are built in `apps/datalog` as described here. "Today" and "phase 1" mean the app before that, at commit `0c44d21`. The design was first tried in a prototype, which is still in the ticket's `scripts/prototype/`. Every number and every printed value below comes from a script. Section 23 says which one, and how far the times can be trusted.

The earlier guide of ticket CTK-DATALOG-002 explains updates in linear memory in more detail. This one repeats what is needed here.

## 1. What we build, in one page

A Datalog program is a set of facts and a set of rules that derive more facts. `apps/datalog` compiles a program and runs it in two ways. The *database* (`datalog.open`) interprets the rules over JavaScript objects, and takes insertions and removals. *Linear memory* (`open` from `ctk-datalog/mid`) generates a module that runs as WebAssembly over arrays of 32-bit words, and takes insertions only.

This is the program that we use throughout the guide:

```text
node(a). node(b). node(c). node(d). node(e).
edge(a,b,7). edge(a,c,1). edge(c,b,2). edge(b,d,1). source(a,0).

dist(X, min(C))     :- source(X, C).
dist(Y, min(C + W)) :- dist(X, C), edge(X, Y, W).
reach(X)            :- dist(X, C).
alone(X)            :- node(X), not reach(X).
```

The result is `dist(a,0) dist(c,1) dist(b,3) dist(d,4)`, `reach` with a, b, c and d, and `alone(e)`. Today's compiler accepts neither `min(…)` nor `not`.

Both features break the same rule, on which everything in the app rests: *a row that was derived once stays*. A shorter way replaces the row `dist(d,4)`. A new row in `reach` takes a row out of `alone`. So an insertion can now remove rows, in a storage where rows cannot be removed.

| Question | Answer of this design |
| --- | --- |
| What does an update do when a negated relation changes? | The group that negates it is computed again. In linear memory it starts behind its old rows, which stay where they are |
| What does an update do with a better value? | It appends a row. The old row gets a note which row took its place |
| What do readers of a replaced row do? | They are computed again. If the result is the same, nothing behind them runs |
| What ends a program whose values improve without end? | A check after 64, 128, 256, … rounds. It finds the circle of rules and names it |
| What if an integer does not fit into a word? | It can still be stored and compared for equality. Adding it is an error that leaves the database as it was |

What it costs, measured with the finished code on uu (Section 23):

| | Database | Wasm |
| --- | --: | --: |
| All distances between 400 nodes with 4,000 edges, 160,000 rows | 4.8 s | 80 ms |
| One more edge there, median of 30 | 1.3 ms | 0.09 ms |
| Reachable nodes that are not closed, 20,000 nodes: first evaluation | 168 ms | 6.0 ms |
| One more closed node there. The group starts again | 77 ms | 2.6 ms |

A program that uses neither feature gets the same plans and the same generated operations as before, and is not slower (Section 17).

## 2. What a Datalog program computes

### Facts, rules and rounds

A *relation* is a named set of rows. A *fact* like `edge(a,b,7).` states one row. A *rule* has a head and a body: whenever the body can be satisfied, the head is a row. `X` begins with a capital letter, so it is a variable, and `a` is a constant. The parts of the body are *goals*. One way to satisfy all goals of a rule at once is a *match*. A relation with rules is *derived*. The others are *inputs*, and only inputs can be updated.

A rule may read the relation that it derives. Then the engine works in *rounds*. Each round uses the rows that the last round has found, the *delta*, and stops when a round finds nothing. For `dist` in our program:

| Round | New or better rows |
| --- | --- |
| Start | a 0 |
| 1 | b 7, c 1 |
| 2 | d 8, b 3 |
| 3 | d 4 |
| 4 | none |

An *update* uses the same method. The inserted rows are a delta, and the rules run for matches that use at least one of them.

### Groups

Relations that need each other are computed together, as one *group*. The groups are put in order, so that each one reads only finished relations and its own. Our program has three groups with rules: {`dist`}, then {`reach`}, then {`alone`}. `dist` is *recursive*, because it reads itself.

The order of the groups is what makes negation possible. `not reach(e)` is a safe statement when `reach` is finished. During the rounds of `reach` it would only mean "not found yet".

### Three things that were true and are not any more

1. **A row that was found stays.** Therefore an update never had to take a row back.
2. **A delta contains rows, and every reader of a relation only needs the delta.** If a row disappears, a reader needs to know that, too.
3. **There are only finitely many rows, so the rounds end.** Rules without arithmetic cannot make new constants. A sum can.

Sections 4 and 5 say what replaces these statements in the language. Sections 8 to 12 say what replaces them in linear memory.

**Key points**

- A group reads finished relations and its own. Rounds happen inside one group.
- `not` is safe on a finished relation only.
- With `not` and `min`, an insertion can take rows away.

## 3. From the text to a plan

### The stages

`datalog.compiler(text)` in `src/index.ts` connects the stages to a graph. `graph.get('program')` runs those that are needed.

```text
 text --> syntax --> bound --> components --> plans --> program --> datalog.open
          parser.ts  resolve.ts components.ts  plan.ts     |        execute.ts
                        |                                  |        incremental.ts
                        v                                  +--> mid --> open
                     question (demand.ts)                       mid.ts  linear.ts
```

Neither feature needs a new stage. Each stage passes a little more on:

| Stage | Today | New |
| --- | --- | --- |
| `syntax` | names and terms | `negated` on a goal, `best` on a head |
| `bound` | relations with an `id`, rules with numbered variables | `Predicate.best`, `BoundAtom.negated`, `Rule.sum` |
| `components` | the groups in order | `negated`, `improves`, and most refusals |
| `plans` | variants of each rule, as a list of steps | tests between the steps, and `passes` |

In `bound`, each variable of a rule has a number, its *slot*. Constants stay strings, `bigint`s or `{ text }` objects. So a JavaScript number in an atom is always a variable.

### Variants, views and steps

A rule has one *variant* for each goal that can supply new rows. This goal is the *pivot* of the variant. The other goals read a *view* of their relation:

- **delta** has the new rows,
- **current** has all rows,
- **old** has the current rows without the delta.

A goal before the pivot, in the order of the text, reads `old`. A goal behind it reads `current`. So a match with two new rows belongs to one variant only, that of the first new row.

Variants run in different *phases*. An `insert` variant has a pivot outside its group, and runs once per update. A `round` variant has a pivot inside its group, and runs in every round. A `seed` variant has no pivot. It computes a rule from the start.

A variant lists its goals as *steps*, in the order in which they are looked up. The columns whose values are known when a step is reached are its *key*. These are the variants of our program, printed by `09-example.ts`. `=X` is a column whose value is known already:

```text
dist, recursive
  rule 0 insert   delta source(X,C)                                 sum C
  rule 1 round    delta dist(X,C), current edge(=X,Y,W)             sum C, W
  rule 1 insert   delta edge(X,Y,W), current dist(=X,C)             sum C, W
reach
  rule 2 insert   delta dist(X,C)
alone, negates reach
  rule 3 insert   delta node(X), not reach(=X)
```

A step is a loop over the rows that fit. A negated goal is no step. It is a test between two steps, as the last line shows.

Every row that the last step finds is a match. The number of matches is a good measure of the work, because it does not depend on the machine. Both engines run the same plans, so they make the same number of matches, and the tests use that.

**Key points**

- One variant for each goal that can be new. Views make sure that a match is made once.
- A negated goal becomes a test, `min` becomes a sum behind the last step.

## 4. D3: what `not` means

### Syntax and safety

`not p(X)` in a body holds if the row is not in `p`. The parser reads `not` as a keyword only if a name follows. `not(X)` stays an ordinary relation with the name `not`.

Three programs have to be refused. Each message below is the compiler's:

| Program | Message |
| --- | --- |
| `not p(X) :- f(X).` | `a head cannot be negated at offset 4` |
| `p(X) :- not f(X).` | `X occurs only under not, in a rule of p: another goal must give it a value` |
| `win(X) :- w(X, Y, C), not win(Y).` | `win depends on its own negation, through not win` |

The second one asks for everything that is not in `f`, and nothing says what everything is. The place of the negated goal in the text does not matter: `p(X) :- not c(X), f(X).` is fine. Therefore `resolve` numbers the variables of the plain goals first.

In the third one, `win` would have to be finished before it can be computed. This also covers longer circles, because all relations of a group need each other. `components` refuses a negated goal whose relation is in the group of the rule.

A rule may have no plain goal at all, if it has no variables either: `quiet(yes) :- not alarm(on).` It has no goal that can supply new rows, so it has a `seed` variant and nothing else.

### In the plan

`variants` in `plan.ts` makes variants for the plain goals only. While it orders the steps, it attaches each negated goal to the first step behind which all of its variables are known. Goals without variables come before the first step.

```ts
export interface JoinStep extends Candidate {
  readonly writes: readonly boolean[];
  /** Negated goals whose variables are all known behind this step. */
  readonly absent: readonly BoundAtom[];
}
export interface Plan {
  readonly rule: Rule;
  readonly phase: 'seed' | 'insert' | 'round';
  readonly pivot?: BoundAtom;
  /** Negated goals without variables, to test before the first step. */
  readonly absent: readonly BoundAtom[];
  readonly steps: readonly JoinStep[];
  /** The goals that pass a changing best value on into the head, the pivot first. */
  readonly passes: readonly BoundAtom[];     // D4, Section 6
}
```

An early test saves the loops behind it. It does not change the number of matches.

### In an update

Suppose `reach` gains the row e. Every match of `alone` that relied on `not reach(e)` is wrong now, and the plans say nothing about such matches. The simple answer is to compute the group again. The database already does this when a relation loses rows, and calls it `rebuild`. With `not` there are two reasons for it:

```text
group g has to start again if
    a relation that g reads has lost a row, or
    a relation that g negates has lost or gained a row
```

A group that starts again may end with exactly the rows that it had. Then its readers have no reason to run. The database finds this out by comparing the old table with the new one. In our random programs, 1,514 of 2,059 groups that had rows and started again found the same rows again. So this comparison is worth its cost.

**Key points**

- A negated goal must have its variables from plain goals, and its relation must be in an earlier group.
- It is a test in the plan. It never supplies the delta.
- Any change of a negated relation makes the group start again.

## 5. D4: what `min` and `max` mean

### One row for each key

A rule may end its head with `min(…)` or `max(…)`. Inside is a sum of variables and integers. The other columns are the *key*. The relation keeps one row for each key, the one with the best value. There may be no other column: `cheapest(min(C)) :- source(X, C).` has at most one row. We call such a relation a *best relation*. For everybody who reads it, it is an ordinary relation with an integer in the last column.

The parser reads the sum, `resolve` gives the result a slot of its own, and later stages see an ordinary variable in the head:

```ts
export interface Predicate extends Declaration {
  readonly id: number;
  readonly input: boolean;
  /** One row for each combination of the other columns, with the best last column. */
  readonly best?: Best;                       // 'min' | 'max'
}
export interface Rule {
  readonly id: number;
  readonly head: BoundAtom;
  readonly body: readonly BoundAtom[];
  readonly variables: readonly string[];
  /** The best value that the head proposes: the slot gets the sum of these operands. */
  readonly sum?: { readonly slot: number; readonly of: readonly Operand[] };
}
```

For our second rule, `head.args` is `[2, 4]`, and `sum` is `{ slot: 4, of: [1, 3] }`: slot 4 = C + W.

### Why using a wrong distance does no harm

In round 2 of our example, the engine uses the distance 7 for b, which is wrong, and derives `d 8`. In the same round it finds b's distance 3. In round 3 it derives `d 4` from it, which replaces `d 8`.

This works because of one property: *if a value gets better, everything that was made from it gets better or stays*. A smaller C gives a smaller C + W. So a value that was used too early leads to a row that is replaced later, and never to a wrong row that stays.

A rule can break the property. `p(X, min(C)) :- q(X, C)` with a `max` relation q in the same group is such a rule: a better q makes a worse p. So a value that can still change may be used in one way only. It may be passed on into the same kind of best value, perhaps with something added.

"Can still change" means: the goal reads a best relation of the rule's own group. In later groups the value is final, and any use is allowed. The check is a function of `components.ts`:

```text
steady(rule, goal):              goal reads a best relation of the rule's own group
  v = the last argument of goal
  refuse if v is a constant                         "asks for one exact value"
  refuse if v occurs elsewhere in the body          "uses the value to find other rows"
  refuse if v is a column of the head               "keeps the value"
  refuse if v is in the sum, and the head has
            the other kind of best value            "takes the min of the value"
```

A rule may ignore the value: `reach(X) :- dist(X, C)` is allowed inside the group, too. That a key exists never becomes wrong. A rule may also add two values that change, as in `dist(X, min(C + D)) :- dist(X, Y, C), dist(Y, Z, D)` with its other columns.

### What is accepted, and what each refusal says

A program with best values is accepted if none of these lines applies:

| Program | Message |
| --- | --- |
| `p(min(C), X) :- w(X, Y, C).` | `min(…) must be the last column at offset 10` |
| `p(X) :- w(X, Y, min(C)).` | `min(…) belongs in the head of a rule at offset 19` |
| `p(a, min(1)).` | `a fact has no min(…) at offset 12` |
| `p(X, min(none)) :- f(X).` | `p: min needs integers, and none is none` |
| rules with `min(…)` and with a plain column | `the rules of p disagree about its last column: min(…) and a plain column` |
| rules with `min(…)` and `max(…)` | `the rules of p disagree about its last column: min(…) and max(…)` |
| `p(X, min(C)) :- p(X, 3), w(X, Y, C).` | `a rule of p asks for one exact value, while the min of p can still change` |
| `p(X, min(C)) :- q(X), p(X, C), w(X, Y, C).` | `a rule of p uses the value to find other rows, while the min of p can still change` |
| `q(C) :- p(X, C).` and p needs q | `a rule of q keeps the value, while the min of p can still change` |
| `p(X, min(C)) :- q(X, C).` and q is a `max` that needs p | `a rule of p takes the min of the value, while the max of q can still change` |
| `not p(X, C)` inside p's group | the message of Section 4 |

In the fourth line, `none` is the name of the constant. The compiler knows only the constants of the rules. A symbol that arrives in a column which a rule adds up is an error of the update that brings it: `dist: min needs integers, and x is none`.

`C+1` without spaces is read as C and +1, because the parser takes a sign and digits as one integer. `C + -1` works, too. There is no subtraction of a variable. `min(C - W)` could turn a better value into a worse one.

### `not` on a best relation

`dist(b)` is 3. Then `not dist(b, 5)` holds, because the row (b, 5) is not in the relation, and `not dist(b, 3)` does not hold. The relation must be asked for exactly this row. This sounds obvious, and the trial got it wrong (Section 22): it uses one question for two purposes. We keep them apart:

| Question | Who asks | Example with `dist(b,3)` |
| --- | --- | --- |
| Is this row in the relation? `has` | `not` | (b,5): no |
| Does this row bring anything new? `covers` | a rule that found it | (b,5): no, 3 is better |

**Key points**

- A best relation has one row for each key. Readers in later groups see an ordinary relation.
- Inside its group, a best value may be ignored or passed on into the same kind of best value.
- `has` and `covers` are different questions.

## 6. D4: what ends a program

### The problem

```text
source(a,0).  edge(a,b,1).  edge(b,a,-2).
```

Going around once makes the distance of a smaller by 1. There is no smallest distance, and the rounds never end. Negative weights as such are fine, as long as no circle adds up to less than nothing. So the compiler cannot refuse them, and it cannot see the weights in any case, because they arrive in updates.

The engine must notice at run time. It should not stop a program that would have ended, however many rounds it takes. A path of 20,000 edges needs 20,001 rounds. And the message should help to find the mistake in the data.

### Origins

A best value is often a sum with another best value of the group in it. We call the row with that value the *origin* of the new row. It must be the row that this value was really made from: if a step finds two values for a key, the better one also brings its own origin. In our example, `d 4` was made from `b 3`, `b 3` from `c 1`, and `c 1` from `a 0`. Whoever follows the origins from a row gets a line of rows, each made from the next.

> If the same key occurs twice in such a line, the program never ends.

Take the line `a -1`, `b 1`, `a 0`. The rules that led from `a 0` to `a -1` have made a better value out of their own result. They can be applied again, to `a -1`: every row that they used is still there, or a better one. By the property of Section 5 the result is better than `a -1` by at least as much. And so on without end.

The other direction needs an argument as well:

> If a program does not end, then sooner or later every new row has such a line behind it.

Rows without an origin come from finished relations and from the version before the update, or from rules that ignore the changing values. There are finitely many of them. A row can be the origin of new rows only in the round after it was found, so it is the origin of finitely many. Therefore only finitely many rows have a line of at most n rows behind them, for each n. A program that does not end finds new rows forever, so at some point all new lines are longer than the number of keys, and some key occurs twice.

So the check has no false alarms, and it misses nothing. It only has to be made often enough. The engine makes it after 64 rounds, then after 128, 256 and so on. Following one line costs at most one step per round so far, so all checks together cost less than twice the number of rounds. An endless program runs at most about twice as long as necessary.

### Which row is the origin

A rule can have several goals on best relations of its group. The plan lists those whose value goes into the sum, in `passes`. For a `round` variant:

```text
origin(match) =
  the pivot's row                       if the pivot's value is in the sum
  the row of a goal in `passes` that was found in the last round,  if there is one
  none                                  otherwise
```

The second line matters only for rules like these two, where each has a pivot whose value is ignored:

```text
m(X, min(V + -1)) :- m(X, W), n(X, V).
n(X, min(V + -1)) :- n(X, W), m(X, V).
```

The first prototype noted "no value was passed on" here, and the program ran forever. The case "none" can occur only if a key or a row of a plain relation is new. That happens finitely often, as the argument requires.

The check was compared with an independent evaluation of 3,000 random groups with weights of any sign. 722 of them never end. Both engines reported exactly these. It also passed 300 graphs with negative weights and without such a circle, which took 204 to 230 rounds. A third test reads the origins in the memory (`origins` in `test/endless.ts`): for every row, the value has to be the sum of the origin's value and the weight of an edge.

The message names the circle:

```text
the min improves without end, each time around dist(b) -> dist(a) -> dist(b)
```

How long it takes until the message comes, and what the check costs a program that has many rounds and ends:

| Program | Database | Wasm, with making the module |
| --- | --: | --: |
| Two nodes, as above | 2 ms | 123 ms |
| All pairs, 100 nodes, 1,000 edges, one circle that improves | 0.83 s | 109 ms |
| All pairs, 400 nodes, 4,000 edges, one circle that improves | not run | 238 ms |
| A line of 20,000 edges, each -1. It ends after 20,001 rounds | 199 ms | 242 ms |

Making the module takes most of the time in the first two lines for Wasm.

A circle of more than 8 keys is shortened. Everything stays as it was before the batch, as with every other error.

### Where nothing has to be checked

Origins are kept only in groups where a rule adds something to a best value of its own group (`Component.improves`). A group that only passes values on, as in `p(X, min(C)) :- p(Y, C), e(X, Y)`, chooses among finitely many values. It ends without a check and pays nothing for it.

**Key points**

- Negative weights are allowed. A circle that improves a value is an error with a name.
- The origin of a row is the row of the last round whose value went into it.
- The same key twice in a line of origins: exactly then the program does not end.

## 7. The database

These changes are in JavaScript objects, and most of them are short.

### Relation

A `Relation` (`relation.ts`) has a map from the text key of a row to the row, and indexes that are made when a plan first uses them. The key is made of all columns, or in a best relation of the columns *without* the best value. So a best relation finds the holder of a key where every other relation finds the row.

```ts
keyOf(row): string                  // the text that finds the row
has(row, key?): boolean             // exactly this row, with this value
covers(row, key?): boolean          // this row or a better one: nothing new
holder(key): Row | undefined        // the row whose place a better one would take
add(row, key?): boolean             // false if covered; removes the holder
remove(row, key?)                   // exactly this row
entries(): Iterable<[key, Row]>     // for the next relation that gets the rows
```

To build a key is the most expensive part of all these operations, because it makes a new string from every column. A new row goes through four of them: `join` asks the table whether it covers the row, and then three relations get it, the rows of the round, the table, and what the batch has added. They have the same `best`, so they have the same key for the row, too. `join` builds it once and passes it on. Section 17 has the numbers.

### A round

`join` in `execute.ts` runs one variant. Behind the last step it adds up the sum, builds the head's row and its key, and asks `covers`. The rows of a round are collected in a set of their own. When the round is over, they are moved into the tables. This is the moment when a row is replaced:

```text
for each new row of the round, with its key:
  holder = the row in the table with this key
  if there is one, and it was there before this batch:   lost(relation) += holder
  table += row            (this removes the holder)
  added(relation) += row  (this too, if the holder was added in this batch)
```

`added` and `lost` are what the batch reports for this relation. A row that is found and replaced in the same batch appears in neither.

### Identity of rows

A step that reads the old view needs to know whether a row is in the delta. Text keys would be slow, so `join` puts the row *objects* of the delta into a `Set` and asks whether the candidate is one of them (`execute.ts`, commit `e1483fe`). This relies on a statement:

> Every row of a delta is the same object as the row in the table.

A replaced row must not break it. It does not, for these reasons. `Relation.add` stores the object that it gets, and the loop above adds the same object to the table and to `added`. When a row leaves the table because of a better one, it also leaves `added`, because that is a best relation, too. The delta of a round contains one row for each key, and the table has just taken over exactly these. For a group that started again, `added` gets rows of the new table. So no delta contains a row that the table does not have, and no copies are made.

### What a batch does to a group

| Situation | Mode in the report | Readers see |
| --- | --- | --- |
| Only new rows in what it reads | `insert` | its new rows, and as lost the rows that better ones replaced |
| A lost row in what it reads, or a change in what it negates | `rebuild` | the difference between the old and the new table |

A replaced row counts as lost. So `reach` is computed again when d gets a better distance, although it never looks at the distance. This is more work than necessary. Section 20 discusses why we accept it.

### A failure in the middle

Until today, a batch could fail only before it changed anything. Now a rule can fail when it adds up a symbol, or the check of Section 6 can stop a group. By then, tables have changed. The trial left the database in that state, and gave wrong answers afterwards.

`#materialize` keeps a list of steps that undo what it did: take out the rows that were added, put back the ones that were lost, put back the old table of a group that started again. If anything throws, `apply` runs the list backwards and passes the error on. The version, the rows and `changes()` are then those from before the batch.

**Key points**

- A best relation finds its rows by the columns without the best value. A new row has one key for all relations that get it.
- Deltas and tables share row objects. This stays true with replaced rows.
- A batch that fails leaves no trace.

## 8. Linear memory today

### Just enough Mid

*Mid* is the intermediate language of this repository. `src/mid.ts` turns a program into a Mid module, and shared packages interpret it (`packages/run`) or turn it into WebAssembly (`packages/backend`). A module has functions, global variables and one memory, which is an array of bytes. There are no objects. An address is a 32-bit integer (`i32`). The operation `unreachable` ends the run with an exception in the host, our TypeScript code. This is called a *trap*. The memory stays as it was, and the host can still read it.

`lower` writes the module with a builder. `MidControl` in `packages/mid/src/control.ts` manages labels, jumps and loops, and the class `Emit` in `mid.ts` adds shorthands for loads, stores and globals.

### A relation

Each constant is a 32-bit number, its *word*. Each relation has *room* for a fixed number of rows, a power of two, and these arrays:

- `rows`: the rows, one after the other. A row is added at the end, and then never moves and never changes. Its position is its *row number*.
- `slots`: a hash table that leads from the words of a row to its number.
- `heads` and `next`: one index for each key that a plan uses. `heads[h]` is the newest row whose key has the hash value h, and `next[r]` is the next older one. Row numbers fall along such a chain.

`slots`, `heads` and `next` contain row numbers plus 1, so that 0 means nothing.

### Marks

Four global variables for each relation, the *marks*, say what a row number means at the moment:

```text
row number   0 ........ start ........ lo ........ hi ........ n
             | before    | earlier      | last      | found,    |
             | the batch | rounds       | round     | not yet   |
             |           |              |           | visible   |

insert variants    old = [0, start)    delta = [start, hi)    current = [0, hi)
round variants     old = [0, lo)       delta = [lo, hi)       current = [0, hi)
```

The generated function `insert r` adds a row at `n`. The function `advance r` makes the rows that were found visible: it moves `lo` to `hi` and `hi` to `n`, and enters these rows into the indexes. `begin` sets `start` to `n`. `update` runs the groups in order, first the `insert` variants, then rounds.

### Versions, snapshots, a full relation

The host (`src/linear.ts`) reads `n` of each relation after a batch and keeps it. The rows below it are the version. So a snapshot is a number and the memory, and the changes of a batch are the rows between two numbers.

If a relation is full, `insert` traps in the middle of a batch. The rows of the last version are still good. The host makes a new instance with more room, copies these rows, lets the generated function `restore r` fill `slots`, and runs the batch again.

### What D3 and D4 break here

| Statement of phase 1 | Why it fails |
| --- | --- |
| The rows below `n` are the version | Some of them do not hold any more |
| Changes are the rows between two numbers | Rows are lost, and a group that starts again finds old rows a second time |
| `slots` leads to a row, so the row is known | The row may be from before the restart, or worse than the new one |
| Copying the first `n` rows copies the version | It would bring the invalid rows back |

One statement stays: *a row never moves, and nobody overwrites a row that a version contains.* Everything below is built on it. It keeps snapshots cheap, and it makes a failed batch harmless.

**Key points**

- A relation is an array of rows that grows, a hash table, and chains. Marks divide the row numbers into views.
- Old rows are never touched. The new parts only add information about them.

## 9. D3 in linear memory: a group starts again

### A fifth mark

A group that starts again must behave as if its relations were empty. We do not empty them. We move the beginning:

```text
row number   0 ............. base ............. start, lo, hi, n
             | not valid any  | valid           |
             | more           |                 |

a batch lets the group start again:    base = start
```

Each view now begins at `base` instead of 0. Right after the move, all views of the relation are empty, because `base`, `start`, `lo`, `hi` and `n` are equal. This takes one store for each relation, whatever its size.

The old rows stay in `rows`, in `slots` and in the index chains. Two places have to know about it:

- **A chain** contains old rows behind the valid ones, because row numbers fall. A loop ends at the first number below `base`. It never walks through the old rows.
- **`insert`** may find an old row in `slots`. Then the row is not known. It is appended again, and the slot gets the new number.

`base`, and everything else in this section, exists only for relations that can *lose* rows. The generator knows which ones these are:

```text
losing = all best relations
for each group g, in order:
  if g negates something, or reads a relation in losing:
    g can start again                      (the set `starting`)
    losing += the relations of g
```

### Computing the group from the start

Phase 1 removed the `seed` variants from the module, because `insert` variants over empty relations do the same work. We use this again. If every relation that the group reads were new, its `insert` variants would find all matches. So `update` moves the marks of these relations for a moment:

```text
for each relation d that the group reads in a plain goal:
  saved(d) = start(d);  start(d) = base(d)
run the insert variants
for each such d:
  start(d) = saved(d)
```

The delta of d is then the whole relation, and its old view is empty. With two such goals, the first variant finds everything, and the second one is skipped because its old view is empty. So there is no second kind of rule function. The only `seed` functions in a module are those of rules without a plain goal.

The first evaluation is nothing else. All relations of a group are empty, so moving `base` changes nothing, and all inputs are new. `update` treats it as one more reason to start the group again. This is also when a rule without a plain goal runs for the first time.

### Did anything change?

Behind the group, the new rows have to be compared with those before the batch. Otherwise every reader would run, and every reader of a reader. `insert` prepares this. When it finds an old row and appends it again, it stores the new number at the old row. We call the new row the *heir* of the old one. `heirs` is one more array, with one word for each row: the number of the heir plus 1, or 0.

A generated function `settle r` runs when a group that started again is finished:

```text
settle r:
  for each row from was(r) to base(r) - 1 that was valid before the batch:
    if it has no heir, or its last heir has another value:      lost(r) = 1;  return
  if size(r) = number of valid rows from base on:               start(r) = n
```

`begin` has written down two numbers for it: `was`, the base before the batch, and `size`, how many rows were valid. If every one of them has an heir with its value, and there are as many valid rows as before, then they are the same rows. There are three outcomes:

| Outcome | What the marks say | What readers do |
| --- | --- | --- |
| Some row is lost | `lost` = 1 | they start again |
| The same rows | `start` = `n`, an empty delta | nothing |
| Only new rows | `start` = `base`, all rows are the delta | they run with the whole relation as the delta |

The third outcome costs more than in the database, where the delta has only the rows that are new. The rows of the last version and the new ones are mixed behind `base`, and a view is a range. The result is right, because the reader finds its known rows again. It is the only case in which the two engines make different numbers of matches. In 253 of 3,884 random batches a group ended this way, and in 64 of them linear memory made more matches.

### The example: edge(a,d,1)

d gets the distance 1 instead of 4. `reach` reads `dist`, which has lost a row, so it starts again. These are its rows and marks (`09-example.ts`):

```text
before    0:d  1:b  2:c  3:a                          base 0  start 4  n 4
after     0:d  1:b  2:c  3:a  4:d  5:b  6:c  7:a      base 4  start 8  n 8
heir        4    5    6    7
```

All four old rows have an heir, and there are four new rows. So `settle` sets `start` to 8. `alone` negates `reach`, sees an empty delta and no lost row, and does not run. The report of the database says the same: `dist` in mode `insert` with 1 match, `reach` in mode `rebuild` with 4 matches, and no line for `alone`.

Then edge(d,e,3) is added. `dist` and `reach` get a row each. `alone` negates `reach`, whose `start` 8 is now different from its `hi` 9. So `alone` starts again and finds nothing. `settle` finds that its row e has no heir, and sets `lost`.

### What it costs

Moving `base` costs nothing. The group then costs as much as in a first evaluation, and `settle` goes through the old rows once.

| 30 batches, one row each | Group starts again | Median | First evaluation |
| --- | --: | --: | --: |
| `apart(X,Y) :- node(X), node(Y), not path(X,Y)`, 200 nodes, 400 edges | 16 times | 0.43 ms | 4.5 ms |
| the same in the database | | 35 ms | 124 ms |
| `reach(Y) :- reach(X), edge(X,Y), not closed(Y)`, 20,000 nodes | 30 times | 2.6 ms | 6.0 ms |
| the same in the database | | 77 ms | 168 ms |

How often does it happen? In the random programs, with 1 to 3 inserted rows in a batch, 2,852 of 8,036 group runs started again, which is 35%. In 2,059 of these the group had rows before, and 1,514 of them found the same rows again.

A program in which each batch changes a negated relation is as slow as a program without updates. Package D5 brings a better method for removals to the database, and D6 to linear memory.

**Key points**

- `base` is where the valid rows begin. Starting again means moving it to `start`.
- The `insert` variants compute a group from the start when their inputs look new.
- Old rows point to their heirs. `settle` uses this to stop the chain of recomputations.

## 10. D4 in linear memory: a better value

### The old row gets an heir

`insert r` for a best relation searches `slots` with the key columns only. If there is a valid row and the new value is better, it appends a row, lets the slot lead to it, and stores the new number at the old row. So a replaced row and a row that was found again after a restart are noted in the same way: *somebody else took its place, and here is who*.

We call a row *dead* in a version if it does not belong to it: because it lies below `base`, or because it has an heir in this version. The example after the first evaluation:

```text
row      0:a 0   1:c 1   2:b 7   3:d 8   4:b 3   5:d 4
heir       -       -       4       5       -       -
```

Rows 2 and 3 are dead. Then `edge(a,d,1)` arrives, and row 6 is `d 1`. Now row 5 has the heir 6.

### A row is dead for some views only

Look at round 2 of the first evaluation. The delta contains `b 7` and `c 1`. The round reads from the newest row to the oldest: `b 7` first, which gives `d 8`, then `c 1`, which gives `b 3`. Now `b 7` has an heir, but the round is not over, and nobody may see `b 3` yet. If `b 7` disappeared at this moment, the work of a round would depend on the order of its rows.

So the test is not "has an heir". It is "has an heir that this view contains":

```text
a view that ends at row m contains row r, if
  base <= r < m   and   (heir(r) = none   or   heir(r) >= m)
```

The heir of `b 7` is row 4. In round 2, `hi` is 3, so `b 7` is still alive. In round 3 it is dead. This is also what the database does, where rows are replaced when a round is over. So both engines make the same matches. In the trial they do not: there a row dies at once, and 163 of 300 random graphs had different counts.

In the code, an heir is stored as its number plus 1, and 0 means none. The two conditions become one comparison of unsigned numbers, because 0 - 1 is the largest one:

```text
skip row r if   heirs[r] - 1 <u m
```

The old view of a variant needs a closer look. A row of the old view may have its heir in the delta. Then it is not current any more, and the database has taken it out of its table. So m is `hi` in every view, also in the old one.

The test costs one load for each row that is looked at, in best relations only.

### A better value in the same step

One step may find several values for a key, first 9, then 7. Nobody has seen the row with 9: it lies behind `hi`. So `insert` writes 7 over it, instead of appending a row. This is the one place where a row is changed, and no view and no version contains that row.

It saves rows in both programs, and more than 40% of the time where one step finds many values for a key:

| | As designed | Always a new row |
| --- | --: | --: |
| All pairs, 400 nodes, 4,000 edges | 85 ms, 254,820 dead rows | 88 ms, 423,870 dead rows |
| Two recursive goals, 150 nodes, 1,500 edges | 105 ms, 17,434 dead rows | 182 ms, 68,805 dead rows |

### Readers

A reader in a later group must learn that a row was lost. If the old row is from before the batch, that is, below `start`, `insert` sets `lost`. Readers then start again, as in Section 9. If the old row is from this batch, no reader has seen it.

### Origins in linear memory

Groups with `Component.improves` have one more array, `origins`, with one word for each row: the address of the row whose value is a part of this one, or 0. An address says relation and row at once. `insert r` gets it as an additional argument. A rule function knows the address of each row that it is looking at, so it costs a store. With and without origins, the two programs of the table above take about the same time (85 and 84 ms, 105 and 110 ms).

A row that is improved in place also gets the origin of the better value. The design first said that the old origin is good enough, because that value was better than the last version's, too. This is wrong, and it made linear memory refuse programs that end. The old origin does come from the round before, so an endless program is still found. But the argument of Section 6 that a key which occurs twice means "no end" needs a line in which each value was made from the next. Take three weighted edges between k and n and a second way to n:

```text
one round:   k 10 gives n 11,  o 1 gives n 2        n 2 is written over n 11
next round:  n 2 gives k 3
with the old origin:    k 3  <-  n 2  <-  k 10      k occurs twice: "no end"
with the right one:     k 3  <-  n 2  <-  o 1       the program ends here
```

The check has to come in the round in which k 3 is found. With a line of 40 to 139 edges in front of k and o, the origin is wrong in all 100 graphs, and only the lengths 61 and 125 give a wrong error, in the rounds 64 and 128 (`21-one-origin.ts`). So short random programs cannot show it. Two of three runs with 60 long graphs each did. The prototype had seen only 30 such graphs, and fails for the same ones. The database never had the mistake, because it makes a new row object for each better value.

`update` counts the rounds in such groups. It cannot follow the lines itself without a table for the keys. So it pauses and lets the host look:

```text
host                                        module
begin
insert ... (the batch)
update(64)        ------------------------>  runs groups, 64 rounds of group 3
                  <------------------------  returns 3
follow the origins of its newest rows
a key occurs twice?  -> throw
update(128)       ------------------------>  goes on with group 3
                  <------------------------  returns 0: finished
```

A program that has ended by then never comes back to the host. The line of 20,000 edges with -1 pauses 9 times.

**Key points**

- One word for each row says who took its place. Restarts and better values use the same word.
- Whether a row is dead depends on the end of the view. This keeps rounds independent of the order of rows, and old snapshots right.
- A row that no view contains yet may be overwritten.

## 11. Words, integers and sums

### Two kinds of words

Today words are given out in the order of arrival, and only equality has a meaning. For `min`, words have to be compared like the integers that they stand for, and added. We use the lowest bit to tell integers from other values:

| Value | Word | Read back |
| --- | --- | --- |
| an integer n from -2^30 to 2^30 - 1 | 2n + 1, odd | `word >> 1` |
| anything else: symbols, texts, and all other integers | 2k, even, where k counts them | the table of `Constants` |

For odd words, the order of the words is the order of the integers. A sum needs no conversion: the word of m + n is (2m + 1) + (2n + 1) - 1. Phase 1 promised only that equal values have equal words, and no code relied on more. So this change stays inside `constants.ts`.

### Integers that do not fit

A word has 32 bits, and one of them is used. So linear memory computes with integers from -1,073,741,824 to 1,073,741,823. The database computes with `bigint` and has no limit. What happens to 5,000,000,000?

It gets an even word. It can be stored, found, compared for equality and negated, like any symbol. Many programs use large integers as names, such as identifiers of users, and never add them up. The trial refuses such programs. We refuse only what cannot be computed:

| Where | What happens |
| --- | --- |
| A constant in a sum of the program | `lower` throws: `p: 5000000000 is too large for linear memory, which computes with integers from …` |
| A row of a batch, and nobody adds the value | nothing special |
| A row of a batch, and a rule adds the value | the batch fails: `dist: 1099511627776 is too large for linear memory, which computes with integers from …` |
| Two values fit and their sum does not | the batch fails: `dist: a sum is too large for linear memory, which computes with …` |

A batch that fails leaves the database as it was (Section 13).

This is the only difference in meaning between the two engines. It is never silent. A wrong result by overflow is impossible, because each sum is computed with 64 bits and compared with its lower 32 bits. A sum of k words of 32 bits fits into 64 bits for every k that a program can have.

### Which operands are tested

A rule function tests the lowest bit of an operand if it comes from an ordinary column. An operand from a best relation has been a sum before, so it is an integer. Constants were tested by the compiler.

The sum is computed when all goals of the rule hold, the negated ones, too. So `p(X, min(C + 1)) :- w(X, Y, C), not c(Y).` may meet a symbol in a row that `c` excludes. This does not depend on the order in which the plan visits the goals. The textbook's evaluator computes first and tests the negated goals afterwards, so it fails there. The random comparison counts these programs and compares them only with a new database.

### How a failure gets out

A rule function that cannot go on stores two numbers in globals and executes `unreachable`:

```text
fault = 2 * (number of the relation + 1) + why     why: 0 = no integer, 1 = too large
word  = the word that is the problem
```

The host reads them after the trap and makes the same message as the database.

**Key points**

- Odd words are integers and can be compared and added. Even words are names.
- An integer that does not fit is a name. Adding it is an error, never a wrong number.

## 12. The generated module

### The functions

`{r}` is the name of a relation. Exported functions are marked with *.

```text
* insert {r} (words…, [origin]) -> 1 if it is new or better
    find the slot, by all columns, or by the key columns of a best relation
    if it leads to a row `old`:
      if old >= base:
        if r is no best relation:         return 0
        if the value is not better:       return 0
        if old >= hi:
          value(old) = value;  origins[old] = origin;  return 1
        replaced += 1
        if old < start:                   lost = 1
      heirs[old] = n + 1
    if n = room:  unreachable
    rows[n] = words;  origins[n] = origin;  slots[slot] = n + 1;  n += 1
    return 1

  has {r} (words…) -> 1 if exactly this row is valid            only for negated relations
    find the slot, by all columns, or by the key columns
    return a row was found  and  row >= base
           and  (r is no best relation  or  the values are equal)

  advance {r}                                          as today
    lo = hi;  hi = n;  enter the rows from lo to hi - 1 into the indexes

  rule {i} {phase} {pivot}
    test the negated goals without variables
    nested loops over the steps:
      skip the row if it is dead for a view that ends at hi     only for best relations
      compare the known columns, take the others into variables
      test the negated goals of this step: skip the row if `has` says 1
    behind the last step:
      add up the sum: test the operands, compute with 64 bits, test the result
      call insert

  settle {r}                                          only for groups that can start again

* restore {r} (count)                                  as today
* begin (first)
    for each relation:  advance;  start = n;  was = base;  size = valid rows;  lost = 0
    first = the argument;  fault = 0;  paused = 0
* update (patience) -> 0, or the number of the group that has paused
* size of {r}, base of {r}, fault, word            read a global
* valid of {r} = n - base - replaced               only for relations that can lose rows
```

A module for a program without `not` and best values has none of the lines that are marked "only for", and neither `base` nor `heirs`.

### update

```text
update(patience):
  for each input relation q:  advance q
  for each group g, in order:
    if paused in a later group:                   continue
    if paused in g:                               go on at (*)
    if this is the first evaluation, or lost(d) for some d that g reads,
       or start(d) != hi(d) for some d that g negates:
      for each r of g that can lose rows:         base(r) = start(r);  replaced(r) = 0
      for each d that g reads in a plain goal:    save start(d);  start(d) = base(d)
      run the seed variants of rules without plain goals
      run the insert variants
      for each such d:                            restore start(d)
    else:
      run the insert variants
    advance the relations of g
    if g is recursive:
 (*)  while lo(r) != hi(r) for some r of g:
        if g improves, and it has had `patience` rounds:  paused = g;  return g
        run the round variants
        advance the relations of g
    if base(r) != was(r) for some r of g:         settle each r of g
    paused = none
  return 0
```

"Run the variants" skips a variant whose delta or whose old view is empty, as today.

The last test asks whether *some* relation of the group has another base. The first prototype looked at the first relation only. If that one had been empty before the batch, its base did not move, because `start` was 0. Then nobody settled the others, and their readers kept rows that had to go. More than 1,100 random programs had not found this. It has a test of its own now.

### What must hold, and why

1. **A row that a view or a version contains never changes.** `insert` writes to rows from `hi` on, and to `heirs` and `slots`, which are not part of a row.
2. **`base ≤ start ≤ hi ≤ n ≤ room`, and `base ≤ lo ≤ hi` during rounds.** While a group starts again, `start` of its inputs is `base` for a moment.
3. **An heir has a higher number than the row that points to it.** Heirs are appended. So following heirs ends.
4. **For each key, exactly one row in [base, n) has no heir, and the slot leads to it.** `insert` is the only function that appends, and it changes the slot and the heir together.
5. **An index contains exactly the rows below `hi`, and row numbers fall along a chain.** So a loop may stop at the first row below the beginning of its view. Dead rows are in the chain and are skipped.
6. **When a group runs, everything outside that it reads or negates is finished.** For these relations `hi` = `n`. So `has` needs no test whether a row is visible yet.
7. **`lost` = 0 and an empty delta mean: nobody has to look at this relation.** `insert` sets `lost` for a replaced row from before the batch, and `settle` for everything else.
8. **A match is made once in a batch**, except by readers of a relation that started again and has only gained rows (Section 9).
9. **A row of a round has its origin in the round before, or none, and its value is the origin's value plus what the rule adds.** Section 6 needs the first half to find every endless program, and the second half to refuse no other.

Mistakes against 5, 7 and 8 do not change the rows, only the work. Tests that compare rows cannot see them, so the tests also compare the number of matches.

**Key points**

- `insert` is the only function that writes rows. It keeps rows, slots and heirs consistent.
- `update` can be called again after a pause, and goes on where it stopped.

## 13. The host

### A version is three numbers for each relation

```ts
/** The rows of a relation in one version: from `base` to `end`, without an heir then. */
interface Extent { readonly base: number; readonly end: number; readonly size: number }

function* valid(memory, { heirs }, { base, end }, from = base) {
  for (let r = from; r < end; r++) {
    const heir = heirs === undefined ? 0 : word(memory, heirs, r);
    if (heir === 0 || heir > end) yield r;    // an heir that came later does not count
  }
}
```

After a batch the host reads `size of` for each relation, which is the end, and `base of` and `valid of` for those that can lose rows.

**A snapshot** is an extent and a memory. It is read when `rows()` is called for the first time, as today. That can be many batches later. By then the group may have started again, and rows may have been replaced. The snapshot still finds its rows: they have not moved, `base` and `end` are its own, and heirs with a number above `end` do not count.

### Changes

For a relation that only grows, the changes are the rows between two ends, as today. For the others, the host follows the heirs:

```text
changes(r):    before = the extent before the batch,  now = the extent after it
  kept = { }
  for each row that is valid in `before`:
    s = the last heir of the row that is below now.end  (or the row itself)
    if s >= now.base and the last columns are equal:   kept += s
    else:                                              removed += the row
  added = rows valid in `now`, from max(now.base, before.end) on, that are not in kept
```

`kept` contains the rows that were found again after a restart. A row can also be replaced and come back with the same value, after a restart that found a worse value first. Comparing the last heir handles this.

This runs when `changes(name)` is called, and goes through all rows of the relation, dead ones included. The caller who does not ask does not pay.

### A failed batch

A trap has one of three reasons, and an error of the check is a fourth case:

| Reason | How the host knows | What it does |
| --- | --- | --- |
| A rule cannot add up | `fault` is not 0 | throw the message of Section 11 |
| A best value has no end | the check of Section 6 | throw the message of Section 6 |
| A relation is full | its size equals its room | a new instance, and the batch again |
| Anything else | | pass the exception on |

An endless sum can become too large before the first pause, because two recursive goals double it in each round. So before the host says "too large", it follows the origins once.

After an error, the rows of the last version are intact, and the instance is not used for updates any more. This is what phase 1 does already: `#clean` stays false, and the next batch begins with a new instance and a copy of the valid rows. What is new is where it comes from. An `Instance` has a function `again()` that makes another one from the same compiled module. So a batch after a failure compiles nothing.

### Growth, and leaving dead rows behind

Copying takes only the valid rows. They lie next to each other in the new instance, so `base` is 0 there and no row has an heir. The changes of the batch are computed in the new instance, too.

Dead rows take room. If a relation is full, its valid rows may need only a small part of it. Then the same module with the same room is enough:

```text
a relation is full:
  if it had dead rows when the batch began, and its valid rows need at most half the room:
    a new instance of the same module
  else:
    a new module with twice the room
```

The module's bytes are kept, so an instance without growth does not need the generator.

**Is this enough?** It is enough for the memory. It is not enough for speed. A relation with 1,000 valid rows and the default room of 2^20 rows could collect a million dead ones before it is full. We measured updates that improve all 1,001 distances of a graph, one after the other, and between them two small updates:

| Batches | Dead rows | Improve all | One more edge | A rule that reads all distances |
| --: | --: | --: | --: | --: |
| 10 | 10,556 | 55 µs | 6.6 µs | 11 µs |
| 100 | 109,676 | 35 µs | 5.6 µs | 83 µs |
| 300 | 335,076 | 35 µs | 7.5 µs | 241 µs |
| 1,000 | 1,138,676 | 35 µs | 11.2 µs | 796 µs |

The updates that improve everything do not get slower themselves. An index chain gets longer only for a key whose own value was improved often. A step that reads the whole relation has to pass every dead row. So the host leaves dead rows behind earlier: *before a batch, if a relation has more dead rows than valid ones, and more than 65,536*. This is one condition in front of code that exists for failed batches. The same measurement with it:

| Batches | Dead rows | Improve all | One more edge | A rule that reads all distances |
| --: | --: | --: | --: | --: |
| 100 | 43,134 | 33 µs | 3.3 µs | 30 µs |
| 300 | 3,381 | 34 µs | 6.2 µs | 32 µs |
| 1,000 | 8,036 | 35 µs | 6.1 µs | 11 µs |

In 1,000 batches with about a million replaced rows, this happened 17 times. Such a batch took 30 ms with everything. Copying is paid for by the batches that made the dead rows: there are always more dead rows than rows to copy.

**Key points**

- A version is `base`, `end` and the heirs up to `end`. Snapshots and changes need nothing else.
- Every failure ends in the state before the batch.
- Dead rows are left behind when the relation is full, or when there are more than 65,536 and more than valid ones.

## 14. Questions

`withQuestion` in `src/demand.ts` limits a program to a question like "which nodes can be reached from a?". It rewrites the rules between `bound` and `components`. For each relation it adds a relation `ask …` with the values that are asked for, and each rule gets an additional goal that reads it. The rest of the compiler does not know about it.

### Which relations stay whole

"Not in `path`" is right only if `path` is complete. "The smallest" is right only if all candidates are there. So these relations must not be limited:

```text
whole = every relation that the target needs and that is negated or has best values,
        and everything that these relations read
```

They keep their own rules, unchanged. For all other rules they are like inputs: they are read, and nobody asks them.

```text
question  open(a, ?)          the rules of `open`, limited by goals `ask open …`
      |  negates
      v
   closed, and all that it reads       copied, not limited
```

### Why this is enough

Three things could go wrong.

- *A negated goal reads an incomplete relation.* It does not, because negated relations are whole. A whole relation reads only inputs and whole relations, by definition.
- *The rewriting makes a relation depend on its own negation.* This is the well-known problem of the method, because the new `ask` rules add dependencies. Here they cannot. No whole relation reads an `ask` relation. So all whole relations are in groups before the first limited one, and every negated goal points to such a group.
- *An `ask` rule tests a negated goal too early.* An `ask` rule contains the goals in front of the one that is asked for. A negated goal among them may have a variable that gets its value later. Then the `ask` rule leaves the goal out. It asks for more than necessary, which costs work and cannot add a wrong answer, because the rule for the answers has all goals.

A question about a best relation itself, like `dist(b, ?)`, is answered from the whole relation. The rewritten program has one rule that copies the rows that fit. So such a question saves nothing today. Asking only for the distances *to* some nodes would need all nodes on the way, so there is little to gain for this program. Other programs, with a key that stays the same through the recursion, could gain. That is left for later.

**Key points**

- Negated and best relations are computed completely, with all that they read.
- Whole relations come before everything that is limited, so negation stays safe.

## 15. Both together

| Combination | What happens | Tested by |
| --- | --- | --- |
| A negated best relation | `has` compares the whole row. A replaced row or a new one makes the group start again | random programs, one directed case |
| Best values over a negated relation: `dist(Y, min(C + W)) :- dist(X, C), edge(X, Y, W), not closed(Y).` | The group of `dist` can start again. `settle` compares the last heirs | random programs |
| Origins behind a restart | The `insert` variants give no origin, so no line reaches the rows before | random programs |
| With questions | Whole relations, Section 14 | two questions for each random program |
| Growth while a group starts again | The batch begins again in a new instance, from the last version | every random program also runs with room for 8 rows |
| Removal in the database | An input loses rows, so its readers start again, as today | two batches with removals for each random program |

A removal in linear memory is refused as today, by the types and at run time. That is package D6. It can use what is built here: a removed row is a dead row without a real heir.

## 16. The interface in full

### The language

```text
rule    =  head ":-" goal { "," goal } "."
head    =  name "(" terms [ "," best ] ")"   |   name "(" best ")"
best    =  ( "min" | "max" ) "(" operand { "+" operand } ")"
operand =  variable | integer
goal    =  [ "not" ] name "(" terms ")"
```

`min`, `max` and `not` stay possible as names of relations.

### What the stages carry

`Predicate.best`, `Rule.sum`, `JoinStep.absent`, `Plan.absent` and `Plan.passes` are shown in Sections 4 and 5. In addition:

```ts
export type Best = 'min' | 'max';                                  // parser.ts

export interface BoundAtom {                                       // resolve.ts
  readonly predicate: Predicate;
  readonly occurrence: number;
  /** Holds if the row is absent. Such a goal gives no variable a value. */
  readonly negated: boolean;
  readonly args: readonly Operand[];
  readonly start: number;
  readonly end: number;
}
export interface Component {                                       // components.ts
  readonly predicates: readonly Predicate[];
  readonly dependencies: readonly Predicate[];
  /** The dependencies that a rule negates. Any change of them can take rows away. */
  readonly negated: readonly Predicate[];
  readonly rules: readonly Rule[];
  readonly recursive: boolean;
  /** A rule adds to a best value of its own group. So it can improve without end. */
  readonly improves: boolean;
}
```

`body` and `dependencies` contain the negated goals and relations, too. Whoever reads a program from outside must look at `negated` (Section 17).

### Linear memory

```ts
export interface Area extends Predicate {                          // mid.ts
  readonly room: number;
  readonly rows: number;
  /** One word for each row, if rows can be lost: the number of its heir, from 1. */
  readonly heirs?: number;
  /** Best relations of a group that `improves`: the address of the origin of each row. */
  readonly origins?: number;
}
export interface Lowered {
  readonly program: MidProgram;
  readonly bytes: number;
  readonly relations: readonly Area[];
  readonly constants: readonly Value[];
  readonly facts: readonly Fact[];
  resized(rows: Room): Lowered;
}
export interface LinearReport {                                    // linear.ts
  readonly version: number;
  readonly rows: number;
  readonly bytes: number;
  readonly ms: number;
  readonly restarts: number;
  /** `dead`: rows that no longer hold, and still take room */
  readonly relations: readonly {
    readonly name: string; readonly rows: number;
    readonly dead: number; readonly room: number;
  }[];
}
```

`LinearReport.relations[].added` goes away, and `dead` comes. `added` was a subtraction. For a relation that can lose rows it would need a walk through all of them in every batch, whether somebody asks or not. `changes(name).added.length` says the same on demand. This breaks one line of the README and one test. Another test counts how often a module is built. It expected a new one after a batch that failed, and now a new instance of the same module is enough.

`open`, `apply`, `relation`, `changes` and the options stay as they are. `changes(name).removed` can now have rows.

```ts
const db = open(withMid(datalog.compiler(text)).get('mid'));
db.apply(b => b.insert('edge', 'a', 'd', 1n));
db.changes('dist').added;           // [['d', 1n]]
db.changes('dist').removed;         // [['d', 4n]]
db.changes('reach').removed;        // []
```

## 17. Other users of the app, and programs without the new features

### apps/hm

`examples/allocate.ts` compiles three positive rules and opens a database. Nothing changes. Its tests pass (33 tests), and its plans are the same with every strategy.

### apps/sqlite

This app takes `program` and makes SQLite bytecode, WebAssembly or an SQL statement from it. It reads the plans itself. If it is not told about the new fields, it gives wrong answers without an error. Before this ticket's change to it:

| Program | `toSql` | `lower` |
| --- | --- | --- |
| `p(X) :- node(X), not closed(X).` | reads `closed` like a plain goal: exactly the opposite | ignores the goal: all nodes |
| `dist(X, min(C)) :- edge(X, Y, C).` | `TypeError: Cannot read properties of undefined (reading 'real')` | `TypeError: has takes * args …` |

Both could be supported. SQLite has `NOT EXISTS`, and the bytecode of the app has a test for a row. But that is work of its own, with its own random tests. In this ticket the app refuses such programs, at the beginning of `lower` (`lower.ts:67`) and `toSql` (`sql.ts:64`):

```text
apps/sqlite compiles positive rules only, and a rule for p negates closed
apps/sqlite compiles positive rules only, and dist keeps the min of its last column
```

`toSql` throws a `NotSql`, as it does for other rules that no statement can say. The existing tests of the app pass unchanged (21 tests), and one is new.

### Programs without the new features

They must not pay, in what they compute and in time.

**The same work.** `11-unchanged.ts` compares the finished code with the app before it for 303 programs: the plans, the reports, the rows and their order, the changes, and the generated functions. All are the same, except for the fields that are new, the numbers of global variables, the words of symbols (2k instead of k), and the functions `begin` and `update`, which have an argument now. The modules are 3% larger, because there are nine globals for a relation instead of four, and some empty blocks.

**The same time.** This was not true at first. The first version of this package made the database 6 to 17% slower for programs that use nothing of it. The coordinator found it on uu. The laptop could not show it, and we had only compared what is computed, not how long it takes. Medians in milliseconds with the default strategy, the middle one of three runs for each version (`18-without-the-new-features.txt`). With `indexed` they are almost the same, 7 to 17% and 9 to 33%:

| First evaluation in the database | Phase 1 | First version | Now |
| --- | --: | --: | --: |
| Path with two recursive goals, 200 nodes | 1,436 | 1,527 | 1,302 |
| Same generation, 400 nodes | 692 | 785 | 526 |
| Path, linear, 400 nodes | 459 | 534 | 313 |

The reason was the text key of a new row. In phase 1, `join` and `evaluate` built it four times. `add` then began to ask `covers`, which builds a key, before it built one again to store the row, and it became seven times:

| Keys built in one evaluation | Phase 1 | First version | Now |
| --- | --: | --: | --: |
| Path, linear: 211,485 results of rules, 105,376 of them new | 644,952 | 961,880 | 317,661 |

Now each result of a rule needs one key, and each use of an index one more: 211,485 + 105,376 + 800 for the facts. So the package has made all programs faster than they were in phase 1, by 9 to 32%. Batches gain as much: insertions need 32% fewer instructions, removals 34% (`18-without-the-new-features.py` counts them). A relation with best values gains more, because its key has one column less and there is one map instead of two. All distances between 400 nodes took 13.1 s and now take 4.8 s.

Generated code has not changed in speed: 30 insertions into a graph with 1,000 nodes take 3.67 ms (3.80 in phase 1), with the host around it 3.91 ms (4.07). One run had shown 4.19 ms, but six runs of the two versions in turns lie between 3.93 and 4.09 ms, without an order. To make a plan needs 11% more instructions, 0.62 million instead of 0.56, which is less than a tenth of a millisecond.

## 18. Implementation steps

Each step ends with passing tests and a commit. Tests come before the code that they test. D3 is finished before D4 begins.

| Step | Files | What to do |
| --- | --- | --- |
| 1. The comparison | `test/random.ts`, new `test/reference.ts` | Random programs with `not`, `min` and `max`, as in `scripts/random-programs.ts`. `Strata.evaluate` from the workspace package `@go-go-golems/ctk-logic-textbook/engines`, as `apps/prolog/test/reference.ts` loads its reference |
| 2. D3, the compiler | `parser.ts`, `resolve.ts`, `components.ts`, `plan.ts` | Section 4. Each refusal has a test with its message |
| 3. D3, the database | `execute.ts`, `incremental.ts` | `absent` in `join`, `negated` as a reason for a rebuild. Comparison with `Strata` and with new databases |
| 4. D3, questions | `demand.ts` | `whole`, and `ask` rules without early tests |
| 5. D3, linear memory | `mid.ts`, `linear.ts` | `base`, `heirs`, `has`, `settle`, the new `update`; extents, `valid`, `changes`, `dead` in the report. Rows, changes, snapshots and matches |
| 6. D4, the compiler | the same four, `constants.ts` | `min(…)`, `Rule.sum`, `steady`, `passes`, `improves`. Words 2n + 1 |
| 7. D4, the database | `relation.ts`, `execute.ts`, `incremental.ts`, new `origins.ts` | `holder` and `covers`, `lost`, the undo list, origins and the check |
| 8. D4, linear memory | `mid.ts`, `linear.ts` | Heirs of better values, in place, sums and faults, origins and pauses, new instances for dead rows |
| 9. Other apps | `apps/sqlite/src/lower.ts`, `sql.ts` | The refusals of Section 17, with tests |
| 10. Around it | `README.md`, an example with distances, `.gate.d/10-suites-packages.ts`, the planner's fixtures | The language, what is refused, the limits of linear memory. New test counts, `npm run plans:update -w tools/gate` |

Details that are easy to get wrong:

- **Step 2.** Bind the plain goals of a rule before the negated ones, and keep the order of the text in `body`. `occurrence` is the position in the text.
- **Step 3.** `has` for `not`, `covers` for a rule's result. They are the same function until step 7, and different afterwards.
- **Step 5, `settle`.** It runs if *any* relation of the group has another base.
- **Step 5, `update`.** Put `start` of the inputs back before the rounds. Later groups read it.
- **Step 7, undo.** Write down the step that undoes before the change is made. The change may be the one that throws.
- **Step 8, views.** A dead row is tested against `hi`, also in the old view.
- **Step 8, faults.** Look at `fault` before asking whether a relation is full. Both can be true.
- **Step 8, origins.** `restore` has no origins and passes 0. A better value in place stores its origin, too.
- **Step 8, a relation without key columns.** Then nothing leads to the block `other` of `search`, and the block must not exist (T14).

The prototype in `scripts/prototype` shows how the design was tried. The finished code differs from it in names, in the first evaluation, and in the two mistakes that the review and the last comparison found.

## 19. Test plan

### What is compared

| Tested | Compared with |
| --- | --- |
| The database | `Strata.evaluate` from Chapter 15 of the textbook, which has `not`, `min` and `max` and shares no code with the app |
| The database after a batch, also with removals | A new database with the same facts, inserted in one batch |
| Linear memory | The database after the same batch: rows, changes, sizes, and the number of matches |
| Linear memory with room for 8 rows | The same |
| Snapshots | The rows that they had when they were taken, read at the end |
| Questions, in both engines | The rows of the whole program that fit |
| "Improves without end" | Naive evaluation with a limit that is large enough (Section 6) |
| All distances of a graph, with negative weights | Three loops in the test, through batches that add edges, and then ones that also remove some |
| The origins in linear memory | Each value has to be the sum of its origin's value and a weight |

In 3,884 batches the comparison with the prototype counted matches. They are equal, except in 64 batches with the case of Section 9, where linear memory may have more. The test allows more only if a relation started again and only gained rows.

### What random programs do not find

We planted 45 mistakes in the prototype, one at a time (`12-mistakes.py`), and 72 in the finished code (`14-mistakes-in-the-app.py`). All are noticed now, four of them only since new tests were written. After the last change of `relation.ts` and `execute.ts`, the 21 that concern these files, the origins and the pauses ran again (`15-mistakes-in-the-app.txt`). The way there says something about the tests:

- *The first generator was too weak.* It passed more than 1,100 programs while one of the planted mistakes was a real one, `settle` for the first relation only. Nearly every group had a negated goal, so it started again in any case. Values rarely improved twice. The generator now varies how much of `not` a program has, and most best relations get rules that walk along weighted edges.
- *A time limit is no proof.* In one run, five mistakes were "noticed" because the machine was busy and a script did not end in 45 seconds.
- *A test can look at the wrong thing.* The directed test for circles opened both databases in one call. The error always came from the first one, so linear memory was never asked. Four planted mistakes showed it, after the script had begun to report random and directed tests separately.
- *One mistake was none.* Advancing the inputs a second time after a pause changes no result. The line was removed from the design.
- *One mistake was taken for none.* Leaving out the origin of a row that is improved in place changed no result of any test, so the line was removed, too. It was needed (Section 10). A test that notices nothing shows that the tests are weak or that the line is superfluous, and an argument has to decide which. Now the origins themselves are tested. In 40 of 60 random graphs one of them is wrong without the line.
- *Random graphs are too short.* The check for circles first looks after 64 rounds. Small random graphs end after ten. The coordinator's second script makes graphs with a cheap line through all nodes and dearer edges beside it, so that values improve for up to 433 rounds, in up to three relations that take turns. Without the origin of the better value, it found 163 wrong results in 917 batches. The app's tests have such graphs now, too.

### The tests

| | Test | Checks |
| --- | --- | --- |
| T1 | Each refusal of Sections 4 and 5 | The message. For each, a similar program that is accepted |
| T2 | Random programs | The comparisons above, both engines, every strategy. 30 to 250 programs of each kind in `npm test`, more with `npm run fuzz` |
| T3 | The example of this guide | Rows, changes, modes and matches of three batches. It is also `examples/distances.ts` |
| T4 | The spread of a restart | `alone` does not run when `reach` has the same rows again |
| T5 | A group with an empty relation starts again | The case of Section 12 |
| T6 | Failures | A symbol, a text, a sum and an integer that do not fit, a circle. State, version, changes and old snapshots as before; the next batch is right. Also with a group that has started again before the failure |
| T7 | Never-ending programs | Random groups beside the naive evaluation; the two rules of Section 6; an update with 200 rounds, in which linear memory pauses |
| T8 | Words | The largest and the smallest integer in sums, both ways. Large integers as names |
| T9 | `not` on a best relation | (b,2) and (b,5) are absent, (b,3) is not |
| T10 | Questions | Random, and the directed cases with negated and best relations, among them a negated relation that reads another derived one |
| T11 | Dead rows | A new instance is made when there are more than 65,536, and not for every batch. Counted, not timed |
| T12 | Programs without the new features | The plans that existing tests pin, and the matches of the four workloads |
| T13 | `apps/sqlite` | Both refusals, in both ways to compile |
| T14 | A best relation without a key, `p(min(C)) :- s(X, C).` | Rows, a better value, a restart, growth, in both engines. The random programs contain it, too. The prototype made an invalid module for it |
| T15 | A sum in a rule with a negated goal | A symbol in an excluded row is no error |
| T16 | Origins | Each value of a random graph is the sum of its origin's value and a weight. A graph in which a value is improved in place just before the check at round 64 |
| T17 | Two goals on a best relation of the same group | The matches of both engines, with every strategy. A row that the delta has replaced must not appear in the old view |
| T18 | Hundreds of rounds | Random graphs that improve for up to 300 rounds, in one to three relations that take turns, with `min` and `max`, beside Bellman and Ford's algorithm. Single edges afterwards, and sometimes one that closes a circle without end |

Following AGENTS.md, all tests run with toolkit checks off and on.

## 20. Alternatives

### For a group that starts again

- **A new instance without the rows of the group.** The code for growth could do it. But it copies all other relations for each such batch, and the changes of the group must then be computed by comparing contents.
- **Clear `slots` and the indexes of the group, and write from row 0.** This needs time in proportion to the *room*, not to the rows. It also overwrites rows that a snapshot may still show, so every snapshot would have to be read when it is taken.
- **Remove only the rows that lost their reason.** That is D5 and D6. It will be faster where few rows change. Restarting stays necessary as a fallback.
- **Skip `settle`, and let every reader start again.** One function less. A change at the beginning of a long chain of groups would compute everything behind it again, and in our random programs 1,514 of 2,059 groups ended with the rows that they had.

### For a replaced row

- **Overwrite the value.** The obvious way, and the memory would not grow. But an index chain cannot say in which round a value changed, and snapshots, failed batches and `changes()` all need the old value.
- **A flag "dead" instead of the heir.** Enough for the current version. Older snapshots and the views of a running round need to know *since when*, and `settle` needs to know who came afterwards. The trial used a flag and made other matches than the database.
- **Tell readers only about keys.** `reach(X) :- dist(X, C)` does not need C, so it need not start again when a distance improves. The planner could see that a column is not used. This would avoid many restarts, and needs a second kind of "lost" in both engines. It can be added later without changing what is built here.

### For programs that never end

- **A limit on the number of rounds.** With one goal that changes, as many rounds as there are keys are enough. For all pairs of 400 nodes these are 160,000 rounds, and one round of an endless program can be expensive. Any smaller number would refuse programs that end.
- **Refuse negative integers.** Wrong for `max`, where the longest path in a graph without circles is a common question. It would also be too strict for `min`.
- **Wait for the overflow.** Linear memory stops at 2^30. With a circle of -1 this takes a billion rounds. The database never stops.
- **Let the module follow the origins.** It would need a set of keys in the memory. The host has one, and this happens only in groups that ran for 64 rounds.

### For integers

- **Words of 64 bits.** No limit in practice, twice the memory for each row, and a new version of every generated function. All programs would pay.
- **Sums in the host.** One call from the module into JavaScript for each match.
- **Refuse every integer that does not fit,** as the trial does. Simpler, and it takes programs away that use large integers as names.

### For the language

- **`min` as a goal in the body, or `C is min(…)`.** More general, and it raises the question which other goals may use the value. The form in the head has one meaning.
- **`<` and `is` for plain rules.** Useful, and a package of its own. Without `min` such rules can make infinitely many rows.

## 21. Risks and open questions

**Risks.**

- *An update can be as expensive as a first evaluation.* This is by design until D5 and D6. The README says which updates are cheap: insertions into relations that no rule negates, directly or indirectly, and that improve no value which another group reads.
- *A snapshot keeps its instance alive.* New instances are more frequent now, because dead rows are left behind. A program that keeps many old snapshots keeps many memories.
- *The database is slow for all pairs.* 4 million matches take 5 s. The reference is not meant for this size. The README sends such programs to linear memory.
- *The check for circles needs memory in the database.* From round 32 on, it keeps an object for each new row of an improving group until the batch ends.

**Questions for the review.** All four proposals were accepted on 2026-12-24.

1. `LinearReport.relations[].added` is replaced by `dead`. Is this acceptable?
2. The limit for dead rows, 65,536, is a constant. It could be an option of `open`. The proposal is no option until somebody needs one.
3. `apps/sqlite` refuses both features. Support would be a ticket of its own.
4. A batch with an integer that does not fit fails in linear memory and succeeds in the database. Is a documented difference enough? The proposal is yes.

## 22. The trials, and what was wrong

The author of the parent guide tried both packages (`sources/trials/patches/` in CTK-LOGIC-002). The comparisons that come with the trials pass. We looked for cases that they do not contain (`01-trial-defects.ts`):

| Defect | Should be | Trial |
| --- | --- | --- |
| `not` on a best relation: absent rows among (b,2), (b,3), (b,5), if `dist(b)` is 3 | (b,2), (b,5) | database: (b,2). Mid: all three |
| A batch with a symbol in a sum | fails and changes nothing | fails, version stays 0, but its edges stay. The next batch gives a wrong result without an error |
| `p(X, min(a)) :- f(X).` | refused | accepted. An error only when two rows meet |
| `id(5000000000). p(X) :- id(X).` in Mid | works | refused |
| Mid: a negated relation gains a row | the group is computed again | nothing happens |
| Mid: a value improves that a later group has read | the later group loses the row | the row stays (known to the author) |
| A question about a best relation | the rows | (b, undefined), or no rows. The README says that it is refused |
| A circle that always improves | an error | database: runs forever. Mid: a trap, when the memory is full |
| The same number of matches in both engines | yes | different in 163 of 300 random graphs |

The patch for Mid also relies on `seed` functions, which phase 1 has removed.

Three statements in the parent documents need a correction:

- Guide, Section 7: "`has` means 'this row or a better one'". This is right for a rule's result and wrong for `not`.
- Guide, Section 7, on what a rule may do with a changing value: the rule given there makes results right, but does not make programs end. Neither the guide nor the trial says what should happen then. The work package D4 does.
- Roadmap, `02-experiments.md`: "Questions on such a relation are refused". They are answered wrongly.

## 23. Evidence

The scripts are in the ticket's `scripts/`, their output is in `sources/`. Files 02 to 14 come from the prototype. The times in this guide come from the finished code on uu, in the files 18 to 20. Its rows and matches, in `16-finished-code.txt`, are those of the prototype. All run from the root of the repository with `node --conditions=ctk-source <script>`.

| Script | Output | Used in |
| --- | --- | --- |
| `01-trial-defects.ts` | `02-trial-defects.txt` | Section 22 |
| `02-random.ts`, seeds 1 to 3, 350 programs each | `03-random.txt` | Sections 4, 9 and 19 |
| `03-start-again.ts` | `04-start-again.txt` | Sections 1 and 9 |
| `04-best-values.ts` | `05-best-values.txt` | Section 1 |
| `05-dead-rows.ts` | `06-dead-rows.txt` | Section 13 |
| `06-endless.ts` | `07-endless.txt` | Sections 6 and 10 |
| `07-in-the-app.sh`, `07-sqlite.ts` | `08-in-the-app.txt` | Section 17, and the existing tests of three apps |
| `08-endless-random.ts`, seeds 1 to 3, 1,000 groups each | `09-endless-random.txt` | Section 6 |
| `09-example.ts` | `10-example.txt` | All printed values of the example |
| `10-directed.ts` | `11-directed.txt` | The messages of Sections 4, 5 and 11 |
| `11-unchanged.ts` | `12-unchanged.txt` | Section 17 |
| `12-mistakes.py` | `13-mistakes.txt` | Section 19 |
| `13-variants.ts` | `14-variants.txt` | Section 10 |
| `14-mistakes-in-the-app.py` | `15-mistakes-in-the-app.txt` | Section 19 |
| `15-with-the-finished-code.py`: 03 to 06, 09 to 11 and 13 with `apps/datalog/src` | `16-finished-code.txt` on the laptop, `19-new-features-on-uu.txt` for the times | Sections 1, 6, 9, 10, 13 and 17 |
| the same with 08; `npm run fuzz`; the coordinator's naive evaluation | `17-random-finished.txt` | Section 6 and below |
| `18-without-the-new-features.py`, `19-count-keys.ts`; two scripts of CTK-DATALOG-002 on uu | `18-without-the-new-features.txt` | Section 17 |
| `20-speed-on-uu.sh`: `npm run speed` on uu | `20-speed-on-uu.txt` | The app's README |
| `21-one-origin.ts`, with and without the origin of the better value | `21-one-origin.txt` | Section 10 |
| `npm run fuzz` and the coordinator's two scripts on the final code | `22-random-final.txt` | below |

**The random programs, finished code.** The final code ran `npm run fuzz` with the seeds 401 and 402, 150 programs of each kind, without a difference. The database was compared with a new one and with the textbook for 1,160 programs in 4,555 batches, linear memory with the database for 1,191 programs in 4,490 batches with 107,620 old snapshots. 300 graphs with negative weights were compared with three loops, and 300 with hundreds of rounds with Bellman and Ford's algorithm. In 348 of their 1,081 batches a group ran for more than 64 rounds, and 103 batches had no end. The coordinator's two scripts share nothing with any of this. On the final code they found no difference in 5,379 batches of random programs and 3,954 batches of long lines. Earlier versions of the code went through about 4,000 more programs (`17-random-finished.txt`).

**The random programs, prototype.** 971 programs with 4,231 negated goals and 6,208 rules with best values, 3,884 batches of insertions, 2,907 batches with removals, 1,942 questions of which 948 have answers, and 7,055 growths. 63 programs were refused by the compiler, and the reference refuses each of them, too.

**How far to trust the times.** They were measured on uu, an AMD Ryzen 9 3950X at 3.8 GHz with Node 24.18, on a CPU that is kept free for timing (`tools/uu/README.md`). Three runs of the same code differ by less than 3%. For the 30 insertions, which take only 4 ms, single runs differ by up to 7%. The times of the design came from a laptop with other work. There, the same measurement varied by up to a factor of three, and a slowdown of 17% was not to be seen. Counted rows and matches do not have this problem, and the decisions rest on them wherever possible.

**What was not measured.** The time that `heirs` costs in a loop over a best relation, separately from everything else. The time for `settle`, separately from computing the group. The memory of the database while it keeps origins.

## 24. Where everything is

| File in `apps/datalog` | What it has | Changed by |
| --- | --- | --- |
| `src/parser.ts` | Syntax, `Value`, `Best` | steps 2, 6 |
| `src/resolve.ts` | `Predicate`, `BoundAtom`, `Rule`, slots | steps 2, 6 |
| `src/components.ts` | Groups in order, the refusals inside a group | steps 2, 6 |
| `src/plan.ts` | Strategies, `variants`, `JoinStep`, `Plan` | steps 2, 6 |
| `src/relation.ts` | Rows, their keys, and indexes of the database | step 7 |
| `src/execute.ts` | `join`, `evaluate` | steps 3, 7 |
| `src/incremental.ts` | `Database`, `apply`, `#materialize`, the undo list | steps 3, 7 |
| `src/demand.ts` | `withQuestion`, `whole` | step 4 |
| `src/constants.ts` | Words, `LEAST`, `MOST` | step 6 |
| `src/mid.ts` | `lower` and all generated functions | steps 5, 8 |
| `src/linear.ts` | `LinearDatabase`: versions, changes, failures, growth | steps 5, 8 |
| `src/origins.ts` | `Origin`, `endless`: the check for circles and its message, for both engines | step 7 |
| `src/batch.ts`, `src/index.ts` | The batch recorder, the stage graph | |

| Elsewhere | What it has |
| --- | --- |
| `packages/mid/src/control.ts` | `MidControl`: labels, jumps, loops |
| `packages/run/src/runtime.ts`, `packages/run/src/run/web.ts` | The interpreter's `instantiate`, and `instantiateWeb` |
| `logic/textbook/lib/15.js`, `15.md` | `Strata`: negation, best values, and what programs with negation in a circle could mean |
| `apps/sqlite/src/lower.ts`, `sql.ts` | The other compilers behind Datalog's plans |
| `ttmp/2026/12/23/CTK-DATALOG-002--…/design-doc/` | The earlier guide: marks, growth, the default strategy |
| `ttmp/2026/12/23/CTK-LOGIC-002--…/` | The parent ticket: roadmap, work packages, the parent guide, the trials |

### Words

| Word | Meaning |
| --- | --- |
| Base | The number of the first row that is valid in a relation |
| Batch | The changes that one call of `apply` makes |
| Best relation | A relation that keeps one row for each key, the one with the smallest or largest last column |
| Current, delta, old | The three views of a relation: all rows, the new ones, the others |
| Dead row | A row in memory that does not belong to the version or view in question |
| Fault | Why a generated rule has stopped the module |
| Group | Relations that need each other, computed together. In the code: component |
| Heir | The row that took the place of another one: a better value, or the same row found again |
| Improve | Replace the row of a key by a better one |
| Key | The columns of a best relation without the last one. Also: the known columns of a step |
| Match | One way to satisfy all goals of a rule at once. In reports: attempt |
| Origin | The row whose value is a part of a best value |
| Pivot | The goal of a variant that reads the delta |
| Room | The number of rows for which a relation has memory |
| Round | One pass over a recursive group |
| Settle | Compare a group that started again with its rows before |
| Start again | Compute a group as if it were empty. In reports: rebuild |
| Variant | One plan for a rule, for one goal that supplies the delta |
| Word | The 32-bit number that stands for a constant |
