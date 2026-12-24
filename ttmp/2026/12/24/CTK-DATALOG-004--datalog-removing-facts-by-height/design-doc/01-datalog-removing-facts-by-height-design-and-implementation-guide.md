---
Title: 'Datalog removing facts by height: design and implementation guide'
Ticket: CTK-DATALOG-004
Status: active
Topics:
    - frontend
    - backend
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/datalog/src/incremental.ts
      Note: Batches of the database, and the undo list
    - Path: repo://apps/datalog/src/execute.ts
      Note: Rounds, joins and frontiers
    - Path: repo://apps/datalog/src/plan.ts
      Note: Variants of a rule, and the new plans for a repair
    - Path: repo://apps/datalog/src/components.ts
      Note: Groups, and which of them can be repaired
    - Path: repo://ttmp/2026/12/24/CTK-DATALOG-004--datalog-removing-facts-by-height/scripts/prototype/repair.ts
      Note: Prototype of the repair
    - Path: repo://ttmp/2026/12/24/CTK-DATALOG-004--datalog-removing-facts-by-height/scripts/check.ts
      Note: The naive check of heights and match counts
ExternalSources: []
Summary: 'How the Datalog database takes rows out without computing their group again: heights read from the order of the tables, a repair that decides row by row, a limit, and what has to be true at each step.'
LastUpdated: 2026-12-24T14:00:00-05:00
WhatFor: 'Understanding, reviewing and building D5'
WhenToUse: 'Before changing how apps/datalog removes rows'
---

# Datalog removing facts by height: design and implementation guide

This guide is for an engineer who knows TypeScript and has not seen this repository. After reading it you can explain why removing a fact is harder than inserting one, how a number for each row makes it cheap, and how to build package **D5** in `apps/datalog`.

The words *fact, rule, goal, group, round, variant* and *view* are explained in §2 and §3 as far as they are needed here. The guide of CTK-DATALOG-003 explains them at length.

`T` stands for `ttmp/2026/12/24/CTK-DATALOG-004--datalog-removing-facts-by-height`. Unless something else is said, times are from uu, on a CPU reserved for timing, and a number that was reasoned and not measured is marked **(reasoned)**.

## 1. What we build, in one page

A database holds facts and the rows that rules derive from them. Before this ticket, removing a fact emptied each group of relations that reads it and computed it from the start. For one edge of a graph with 1,000 nodes and 2,000 edges that takes 3.1 seconds, although only about 1,300 of 663,000 paths change.

D5 replaces this by a **repair**:

1. Find the matches of rules that used the removed fact. The rows they gave are in doubt.
2. For each row in doubt, look for another match that still holds. If there is one, the row stays. If not, it goes, and the matches that used it are lost too.
3. Rows that went out but have a match after all come back, by the way insertions work already.

Step 2 has one difficulty. Two rows can hold each other in a cycle: each has a match that uses the other, and no fact supports either of them. So a row may only stand on rows with a smaller **height**. Heights are numbers with one property: each row of a recursive group has a match whose rows in the group are all lower.

The decisions:

| Question | Decision | Section |
|---|---|---|
| Where do heights come from? | From the order of the rows in the tables, at the first removal. Before that, nothing is stored. | 5 |
| Height of a row that comes later | The number of the round that found it, counted on over all batches | 5 |
| Which losses are repaired? | All three: removed facts, replaced best values, new rows in a negated relation | 4 |
| Which groups still start again? | Those with a rule that ignores a best value of its own group | 8 |
| When does a repair give up? | When its cost passes 0.6 of what computing the group would cost | 10 |
| What if it gives up, or a batch fails? | Until it is finished, a repair changes nothing in the tables | 6, 11 |

The effect, from `T/sources/07-uu-the-app-before-and-after.md`. Each row has the medians of the same batches in the app before this ticket and after it.

| Batch | before | after | the first such batch |
|---|---|---|---|
| one edge less, 1,000 nodes, 2,000 edges, `path` with one recursive goal | 3,059 ms | 48.7 ms | 457 ms |
| the same with 150 nodes, 300 edges, two recursive goals | 554 ms | 11.5 ms | 13.8 ms |
| one node closed, 20,000 nodes, `not closed(Y)` | 77.1 ms | 0.20 ms | 20.9 ms |
| one weighted edge less, 20,000 nodes, 100,000 edges, `min` distance | 334 ms | 0.14 ms | 4.6 ms |
| half of all edges less, 300 nodes, 600 edges | 27.8 ms | 231 ms | 268 ms |
| first evaluations and batches that only insert | | no difference beyond the noise | |

The fifth row is a loss, and §10 explains it. In the first row, single removals differ a lot: the mean of ten is 98.9 ms, with the first one in it.

## 2. What a removal has to find out

### The program of the examples

```
edge(a,b).  edge(b,c).  edge(c,b).  edge(a,c).
path(X,Y) :- edge(X,Y).
path(X,Z) :- path(X,Y), edge(Y,Z).
```

A **match** of a rule is one choice of rows for its goals that agrees on all variables. `path(a,b), edge(b,c)` is a match of the second rule, and it gives `path(a,c)`. A row can have several matches: `path(a,c)` also comes from `edge(a,c)`.

A **group** is a set of relations whose rules read each other, here `path` alone. Groups are computed one after another, so everything outside of a group is finished when the group begins. A **round** finds all matches that use at least one row of the round before. This way each match is found exactly once (§3).

### Why counting is not enough

One idea is to store the number of matches with each row and to take the row out at zero. This fails in cycles. Remove `edge(a,b)` and `edge(a,c)`: nothing leads out of `a` any more. But `path(a,b)` still has the match `path(a,c), edge(c,b)`, and `path(a,c)` has `path(a,b), edge(b,c)`. Both counts stay at one, and both rows are wrong.

```
      edge(b,c)
  path(a,b) ------> path(a,c)
      ^                 |
      +-----------------+
           edge(c,b)
```

Another idea is to take out everything that depends on the fact, and to put back what has another match. It is correct, and in a graph with cycles it takes out most of the relation. We measured it: 500,793 of 663,000 rows per removal, and 8.3 seconds instead of 3.2 for starting again (`T/sources/03-uu-variants-of-heights.md`, "no heights").

### Heights

Number the rows in the order in which they were found:

```
  1  path(a,b)   from edge(a,b)
  2  path(b,c)   from edge(b,c)
  3  path(c,b)   from edge(c,b)
  4  path(a,c)   from edge(a,c)
  5  path(b,b)   from path(b,c), edge(c,b)
  6  path(c,c)   from path(c,b), edge(b,c)
```

The match that found a row can only use rows found before it. So each row has a match from lower rows. If we only accept such matches, two rows cannot hold each other: one of them would have to be lower than itself.

Now remove `edge(a,b)`:

1. The lost match `edge(a,b)` gave `path(a,b)`, height 1. Is there another match from rows below 1? `path(a,c), edge(c,b)` uses height 4. No. The row goes **out**.
2. The lost match `path(a,b), edge(b,c)` gave `path(a,c)`, height 4. Is there a match from rows below 4? `edge(a,c)` uses no row of the group at all. The row **stays**. Nothing else is in doubt.
3. Has `path(a,b)` any match from the rows that are left, whatever their height? Yes, `path(a,c), edge(c,b)`. It comes **back**, as a new row with height 7.

The report of the prototype says: 2 lost matches, 3 searches, 1 row out, 1 back. `changes('path')` is empty.

Remove `edge(a,c)` as well. `path(a,c)` has height 4, and its only other match uses `path(a,b)` with height 7, so it goes. Then `path(a,b)` loses that match and goes, too. Neither comes back. That is the case that counting gets wrong.

## 3. The code that is there

All paths are in `apps/datalog/src/`.

| File | What it does |
|---|---|
| `components.ts` | Finds the groups. `Component` has `predicates`, `rules`, `dependencies`, `negated`, `recursive`, `improves`. |
| `plan.ts` | Turns each rule into join plans. `Schedule` = a group and its `variants`. |
| `execute.ts` | `join` runs one plan. `evaluate` runs the rounds of a group. |
| `incremental.ts` | `Database`: `open`, `apply`, `relation`, `changes`, `report`. |
| `relation.ts` | `Relation`: rows by text key, with indexes that are made when they are first asked for. |
| `batch.ts` | The editor that `apply` gives to its callback. |

### Variants and views

For each rule there is one plan per goal that can bring something new. That goal is the **pivot**. A plan has a **phase**:

- `seed`: no pivot. Runs when a group is computed from the start.
- `insert`: the pivot belongs to another group. Runs once, for the rows that a batch has added there.
- `round`: the pivot belongs to the same group. Runs in each round, for the rows of the round before.

Each goal reads its relation through a **view**: `delta` (only the new rows), `current` (all) or `old` (all without the new ones). Goals in front of the pivot in the text of the rule read `old`. So a match with two new rows is found once, from the first of them.

`Strategy.score` puts the goals in an order. `strategies.delta` begins with the pivot, and then takes the goal with the most known columns.

### A batch before this ticket

```
apply(edit):
  collect the edits, one per row
  put them into the tables; added, removed = what has really changed
  for each group that reads something changed, in order:
    rebuild = an input has lost rows, or a negated relation has any change
    if rebuild: replace the tables of the group by empty ones, run seed and rounds
    else:       run insert and rounds
    added, removed += what has changed in this group
  on an error: run the undo list backwards
```

### Facts about the code that the design uses

- `Relation` keeps its rows in a `Map` from text key to row. A `Map` keeps its entries in the order in which they came. A row that is deleted and set again goes to the end.
- A row is a frozen array. The same object is in the table and in the frontiers of a batch, so a `Set` of rows finds a row without building its text key.
- To build a text key costs more than to look it up. CTK-DATALOG-003 took these keys out of the inner loop.
- With `best`, a relation keeps one row per key. A better row replaces the holder.

## 4. Three ways to lose a row

The trial of this package knew one way to lose a row. Since D3 and D4 there are three:

| Loss | Example | What it does to other rows |
|---|---|---|
| A fact is removed | `remove('edge', a, b)` | Matches that used it are lost |
| A better value replaces a row | `dist(b,5)` becomes `dist(b,3)` | Matches of **later groups** that used `dist(b,5)` are lost |
| A negated relation gains a row | `closed(b)` is new | Matches with `not closed(b)` are lost |

All three end in the same question: which matches of the version before do not hold any more? A repair answers it for all of them, in all groups, recursive or not. In a group that is not recursive no heights are needed: its rows cannot hold each other, and any other match will do.

There is a counterpart. If a **negated relation loses a row**, matches become possible. Today this also starts the group again. With one more plan per negated goal, whose pivot is that goal, it is an ordinary insertion. In the measured case that is 0.13 ms instead of 79.8.

## 5. Heights, and why insertions do not pay

### What must be true

> **H.** Each row of a recursive group has a match in which all rows of the group have smaller heights.

Nothing more. Heights need not be dense, and different rows may have equal ones.

### Four ways to get them

Measured with programs that never remove anything (`T/sources/04-uu-first-measurements.md`). Ranges are over five programs, medians.

| Way | Time | Memory |
|---|---|---|
| A `Map` from row to the number of its round, from the start | +3 to 9 % | +35 to 77 bytes per row |
| A `Map` from row to 1 + the highest row of its match | +3 to 23 % | the same |
| A `Map` from text key to a number, as in the trial | +4 to 14 % | +14 to 62 bytes per row |
| **Read from the order of the tables at the first removal** | none | none |

The last one is chosen. A program that never removes anything stores nothing extra, except for the short log described below.

### Reading them from the tables

`rank` in `repair.ts` makes a `Map<Row, number>` at the first repair of a group. From then on, `evaluate` adds each new row to it.

**One relation in the group.** The height of a row is its position in the table. H holds, because a row enters the table after all rows of the match that found it. It also holds after a better value has replaced a row: the better row goes to the end, and §8 shows that the rows made from the old one move as well.

**Several relations without best values.** Positions in different tables cannot be compared. So `evaluate` appends the sizes of all tables of the group to a log after each round. The height of a row is the first round whose size exceeds its position. A round that adds no row is not logged, so the log is never longer than the tables. Apart from two numbers per group, this is all that a program without removals stores.

**Several relations, one of them with a best value.** A replaced row changes positions without changing the size, so the log says nothing. Such a group starts again at its first loss and writes heights from then on.

**Later rows.** They get the number of the round that finds them. The count continues over all batches and starts above the highest position. The rows of a match were found in earlier rounds, so H holds.

### Do they get worse with time?

A row that comes back gets a high number, so rows above it are in doubt more often. After 1,500 batches on 200 nodes and 400 edges a removal took out 283 rows, and 220 in a new database with the same facts. With two recursive goals it was 133 against 48, and the time stayed between 12.9 and 17.0 ms per batch. It levels off, and a restart resets it.

## 6. The repair

`retract(schedule, tables, change, ranks, limit)` in `repair.ts` finds out what has to go. **It changes nothing in the tables.** The caller takes the rows out when the answer is complete.

```
retract:
  for each plan with phase insert whose pivot lost rows:       follow(plan, removed)
  for each plan of a negated goal whose relation gained rows:  follow(plan, added)
  give each row found a height, and put it into the queue
  while the queue is not empty:
    h = the lowest height in it
    for each row with height h:
      if there is no match from rows that are not out and lower than h: the row is out
    for each plan with phase round:
      follow(plan, the rows that have just gone out), and queue every row found above h
  for each row that is out:
    look for a match from rows that are not out, whatever their heights -> back
  return gone, back
```

The queue is a heap of heights, with a list of rows for each height. A row is searched for once, however many matches it loses. The trial searched again for each lost match. In one of our cases it needed 12 times as long as a restart, and read 1.1 million rows for 218,000 matches.

### Which rows a lost match may use

`follow` finds matches **of the version before the batch**, each exactly once. The tables already hold the new rows of other groups, and no longer the lost ones. So the version before is put together:

- `kept` = the table without the rows that this batch has added
- `before` = `kept` and the removed rows

| Goal | reads |
|---|---|
| the pivot | the removed rows, or the rows that have just gone out |
| in another group, in front of an `insert` pivot | `kept` |
| in another group, behind an `insert` pivot | `before` |
| in another group, in a `round` plan | `kept` |
| in this group, in front of a `round` pivot (`old`) | the table without all rows that are out |
| in this group, behind it, or in an `insert` plan | the table without the rows that were followed before |

A negated goal gets the same treatment, with the roles exchanged. It held in the version before if its row was not there then. In front of the pivot it must also hold now, because otherwise the match was already found from that goal.

Why does "exactly once" matter? The rows would be right without it, because a row is only searched for once. But the number of lost matches is subtracted from the number of matches of the group, and that number decides when to give up (§10).

### The search for one row

The question "which match gives this row?" needs a plan of its own, because the variables of the head are known from the start. For `path(X,Z) :- path(X,Y), edge(Y,Z)` with X and Z known, the plan looks up `edge` by its second column and then `path(X,Y)` as a whole.

Two details keep this cheap:

- When all columns of a goal are known, or all but a best value, the table itself finds the row. `Relation.probe` would build an index over all columns, with a text key for each row. With such an index, the first removal in the graph with 1,000 nodes took 1.7 seconds on the laptop.
- For a best value, the search passes the key and compares the value of each match with the row (§8).

## 7. Why it is right

**Claim.** When the queue is empty, a row that is not out has a match from the new version, built of rows that are not out and lower than itself. So no row stays without a reason.

*Proof.* By induction over the heights, from the lowest. Take a row *r* with height *h* that is not out, and assume the claim for all lower rows. By H, it had such a match *m* before the batch.

- If all of *m* still holds, *m* is the match that the claim needs.
- If *m* is lost because of another group, `follow` found *m* at the beginning, so *r* was in the queue.
- If *m* is lost because one of its rows went out, that row is lower than *r*. It was followed when its own height was handled, and *r* was put into the queue at height *h*.

In the last two cases *r* was searched for at height *h*. At that time all lower rows were decided, because rows only enter the queue above the height that is being handled. *r* is not out, so the search found a match from lower rows that are not out, and these stay. ∎

**The other direction.** A row that went out may still have a match, from rows that are not lower. The last loop looks for one. Rows whose only matches use other rows that come back are found by the ordinary rounds, because rows that are put back are the first delta of an insertion. So the result has all rows that a new database has.

**H holds again.** Rows that stay keep their heights, and the claim is H for them. Rows that come back or are new get the number of their round, which is above all others.

**Which mistakes would nobody see?** H can be broken while all rows are right. The damage appears in a later batch, when two rows hold each other. So comparing rows is not enough. After each batch, the test makes all matches of all rules by a naive search and checks two things: each row has a match from lower rows, and the remembered number of matches is the real one (`T/scripts/check.ts`). We planted 44 mistakes in the prototype. The test noticed 39, and for 23 of these the first three reports of the run were only about heights or match counts (`T/sources/05-mistakes-before-the-generator-was-changed.txt`).

## 8. Best values

`dist(Y, min(C + W)) :- dist(X, C), edge(X, Y, W).` keeps one row per key.

**Inside the group, a better value is no loss.** When `dist(b,5)` becomes `dist(b,3)`, the rule passes the improvement on, and each row made from the old one gets a better value too. In the finished version, each row has the match that gave it its value, and that match uses current rows.

**This needs every rule to pass the value on.** A rule may also ignore it:

```
reach(X, min(C)) :- start(X, C).
reach(Y, min(W)) :- reach(X, C), edge(X, Y, W).
```

The value `C` is read and not used. If `reach(X)` improves, `reach(Y)` does not change. It keeps its place in the table, and the row it was made from now stands behind it. H is broken. We saw this in random programs, for example as "height 2 of p, its lowest match is 3".

So `Component` gets a field `repairable`, false if a rule reads a best value of its own group without passing it into the head. These groups **start again**, as today. In our random programs with best values that was about one group in 15 programs. What it costs is what it costs today.

**A row in doubt** is searched for by its key. It stays if a match from lower rows gives *the same value*. No match can give a better one, because the old version had the best value and a removal adds no matches.

**A row that is out** needs the next best value. The last loop of `retract` therefore goes through all matches of the key and takes the best value. That value can still improve when other rows come back, and the ordinary rounds do that.

**Programs that never end.** A removal can leave a best value that improves around a negative cycle. The check of CTK-DATALOG-003 is in `evaluate`, which also runs after a repair, so nothing changes there.

## 9. Negation

- New rows in a negated relation take matches away. `Schedule.negated` has one plan for each negated goal, with this goal as its pivot. `follow` uses it with the added rows.
- Lost rows in a negated relation make matches possible. `evaluate` runs the same plans in the first round of an insertion, with the removed rows as the pivot's delta.
- A batch can do both, and it can change positive goals as well. All these pivots are in one order, the order of the goals in the rule, so that each match is found once.

A negated relation always belongs to an earlier group, so `round` plans have no negated pivots.

## 10. Giving up

### Why at all

Some removals change most of the group. Cutting a chain of 400 nodes in the middle takes out half of all paths, and none come back. Without a limit, this took 3.7 times as long as starting again in the prototype (`sources/06`) and takes 3.35 times in the finished code (`sources/07`), and 6.8 times with two recursive goals on 120 nodes.

### What is counted

A repair counts its cost in rows read, plus 8 for each search and 8 for each row taken out. The total is doubled, because each row read in a repair is also looked up among the heights. Computing the group again is estimated with the same unit:

```
cost of the repair   = 2 * (rows read + 8 * (searches + rows out))
cost of a restart    = matches of the group + 8 * rows of the group + rows of the relations that it reads
give up when           cost of the repair > repair * cost of a restart
```

`repair` is an option of the database, 0.6 by default. The limit also holds inside a search, so one bad join order cannot run away.

The third term of a restart was missing in the prototype. Without it, a group with few rows that reads a large relation always gave up, although computing it again means reading all of that relation.

**Can the estimate be wrong for a group that has changed much?** The parent's guide proposes the matches of the last full computation. For a group that has grown by insertions, that number is far too small. We keep the present number of matches instead: a full computation sets it, insertions add theirs, and a repair subtracts the lost ones. For groups without best values it is exact, and the test compares it with a naive count after each batch. With best values it can be too high, because replaced rows leave their matches behind. A repair then gives up later than it should, and the next restart corrects the number.

### Which share

Say that a repair may take as long as starting again, and gives up then. If it would have needed longer, the batch costs two restarts, and the better choice would have cost one. If it finishes before, it was the better choice. So a batch never costs more than twice the better of the two choices. A smaller limit saves time on hopeless repairs and loses it on repairs that were almost finished. A larger one does the opposite.

The limit is in units of rows, and it should be the share where the *time* of a given-up repair is about one restart. The table has the time of such a batch as a multiple of starting again. One restart is in each number, so 2 is the goal. The first number is for a group that has heights already, the second for its first removal (`T/sources/07`, item `fallback`):

| Case that gives up | share 0.5 | share 0.6 |
|---|---|---|
| chain of 400, middle edge, one recursive goal | 1.62 / 1.93 | 1.70 / 1.91 |
| chain of 120, middle edge, two recursive goals | 2.06 / 2.09 | 2.16 / 2.15 |
| chain of 300, middle edge, two relations | 1.53 / 1.70 | 1.63 / 1.93 |
| ring of 300, one edge, one recursive goal | 2.02 / 2.28 | 2.07 / 2.28 |
| ring of 80, one edge, two recursive goals | 2.31 / 2.30 | 2.50 / 2.52 |

A ring is the worst case for one edge: each path that used the edge has no other way. The other side is what is lost when a repair gives up too early. 25 batches of one removal and one insertion in nine programs took 43.5 s when every group started again, 24.6 s with a share of 0.1, 19.3 s with 0.2, 15.7 s with 0.4, 10.4 s with 0.6 and 8.6 s with 1 (`T/sources/06`, item `share`, with the prototype). So **0.6** is the default. The parent's guide asks for at most 1.5 on the chain. No share from 0.2 up reaches that.

### Where the bound of two does not hold

The estimate describes the **old** version, because that is what the database knows. If a batch removes a large part of the facts, the new version is much cheaper to compute, and the repair may spend a share of the old cost before it gives up:

| Random graph, 300 nodes, 600 edges | starting again | share 0.6 | multiple |
|---|---|---|---|
| 5 % of the edges removed | 237 ms | 356 ms | 1.5 |
| 10 % | 181 ms | 331 ms | 1.8 |
| half | 27.8 ms | 231 ms | 8.3 (first removal 9.6) |
| all | 16.3 ms | 240 ms | 14.7 (first removal 17.7) |

In the last two rows, nearly all of the time is the attempt, which is bounded by about one computation of the old version (234 to 237 ms). Before this ticket, a batch took the time in the first column. A program that often removes most of its facts at once should open the database with `{ repair: 0 }`. The database could look at the share of the input rows that a batch removes, and start again at once if it is large. That is not built, because no measurement says yet where that share lies.

### The state at that moment

`retract` has changed nothing. The caller forgets its result and starts the group again, exactly as before.

## 11. A batch that fails

A sum over a symbol fails, and so does a program without end. This can happen in any group, after earlier groups have been repaired. The undo list then has to restore the rows, and what the group remembers for a repair:

```ts
export interface Past {
  matches: number;               // how many matches give its rows
  order?: 'rows' | number[][];   // how the tables tell the order; undefined: not at all
  heights?: Map<Row, number>;    // from the first repair on
  top: number;                   // the highest one
}
```

- A repair that succeeds puts its lost and found rows into the same frontiers as an insertion. The step that takes them back exists already.
- **Rows put back go to the end of their table.** After that, the order of the table says nothing. If the group has heights, they are kept, because they belong to the version before. If it has none, and rows had been replaced, `order` becomes undefined, and the group starts again at its next loss.
- Heights of lost rows are deleted only when the whole batch has succeeded. Until then the rows can come back.
- Heights of new rows are deleted by the undo step, and the log of rounds is cut to its old length.

A batch that starts a group again puts the old tables back as objects, with their order.

## 12. What the user sees

### Interface

```ts
datalog.open(program, { repair: 0.6 });

export interface Options {
  /** How much a repair may cost, as a share of computing the group again. This changes only the time, never a result.
   *  0: always compute it again. Infinity: never. By default 0.6. */
  readonly repair?: number;
}
```

A trap: `programs.map(datalog.open)` now passes the index as the options. An index is a number without a field `repair`, so nothing fails, but the type check refuses it. Write `map(p => datalog.open(p))`.

### Report

`report.components[]` has one entry for each group that was looked at.

| `mode` | Meaning |
|---|---|
| `initial` | the first evaluation |
| `insert` | nothing was lost |
| `repair` | **new:** rows were taken out one by one |
| `rebuild` | the group was computed from the start |

`attempts`, `visited`, `novel` and the other counters keep their meaning: the work of finding rows. After a repair that is the work of putting rows back and of inserting. What the repair did is in a new field:

```ts
repair?: {
  matches: number;    // lost matches
  searches: number;   // rows for which another match was looked for
  searched: number;   // rows read for both
  out: number;        // rows taken out
  back: number;       // those that have another match after all
}
```

A `rebuild` with this field is a repair that gave up. Then `out` and `back` are 0.

`changes(name)` compares the finished versions. A row that went out and came back is in neither list. `peakLiveRows` is the larger of the counts before and after, because a repair never holds two tables.

### Strategies

A user strategy scores three more kinds of candidates. They have the same shape as before.

- In a plan for one row, all views are `current`, and `key` already has the columns that the head knows.
- In a plan for a negated pivot, that goal has the view `delta` and `atom.negated` is true.

`strategies.delta` needs no change: it takes the pivot first, and then the goal with the most known columns. The plans are made when the program is planned, not at the first removal, so a strategy is called at the same time as today and its errors come at the same time. This costs 0.15 million instructions for a small program and was not visible on uu (0.39 ms both).

With `strategies.source` a search can begin with a whole table. The limit ends it.

### Identity

A row that comes back is a **new object**, because its table lost the old one. Within a batch, sets of rows decide what is new, and they are built from the objects that are in the tables at that time. No code compares rows of different batches by identity, and snapshots keep the old objects.

## 13. D6: the same in linear memory

Rows in linear memory never move, and their numbers grow with time. So the row number is the height for a group of one relation, without any map. Groups with several relations need the log of rounds or a common counter. A row that comes back has to be a new row at the end, and the old one stays dead; the heirs of CTK-DATALOG-003 can say so. The queue can be a heap of row numbers.

What carries over is the order of decisions, the table of what each goal reads, `repairable`, and the plans in `Schedule`. Nothing here is in the way: `variants` keeps its content, and `mid.ts` ignores the new lists. One thing is open there: a repair that gives up must not have marked rows as dead, or it needs an undo list in memory.

## 14. How it was built

The code is in commit `082bb91`, in the shape of the prototype. It was built in this order:

1. **Plans.** `components.ts`: `repairable` and `read` (the relations read by positive goals). `plan.ts`: `Schedule.negated` and `Schedule.checks`.
2. **Relation.** `relation.ts`: `get` returns the stored object, `starting` finds a row by its first columns, `difference` works for relations with different keys.
3. **Insertions.** `execute.ts`: `Past`, the count of rounds, the log, heights if they exist, `negated` plans in the first round, and rows to put back. The inner loop of `join` stays as it was.
4. **Repair.** `repair.ts` as in §6, and `incremental.ts`: the option, the report, undo.
5. **Tests.** `test/repair.test.ts` has the directed cases, the kinds of groups and the order of check plans. `test/heights.ts` has the naive check, and `test/updates.ts` calls it after each random batch. Where a restart is the subject of an older test, it opens the database with `{ repair: 0 }`. So does the comparison of match counts with linear memory, which still starts again.
6. **README**, `examples/distances.ts`, counts in `.gate.d/10-suites-packages.ts`.

What differs from the first version of this guide: the default is 0.6 and not 0.4, and the estimate of a restart counts the relations that a group reads (§10).

One thing to know before touching `join`: we first used one search for insertions and repairs, with a callback per match. That cost 1.7 % more instructions in programs without removals, where the noise was 0.2 %. So the two loops are separate on purpose.

## 15. Test plan

- **Random programs** in four kinds: plain, with `not`, with best values, with both (`test/updates.ts`, `maintain`). After each batch: rows, `changes`, `peakLiveRows`, and heights and match counts by the naive search.
- **Both sides of each limit.** The databases of a program get the shares ∞, 0.6 and 0.2 in turns, so that repairs finish and give up. The test checks that no repair costs more than its limit, and that none gives up before it.
- **Directed cases** for what random programs rarely reach: a failed batch with many rounds in a group of two relations; a failed batch that improves a value, before and after the first repair; two rows of a cycle; two removed rows in one match; a chain; a graph emptied edge by edge.
- **Planted mistakes** where the argument is subtle: `T/scripts/13-mistakes-in-the-app.py` changes a copy of the app in 18 ways. The tests notice all of them (`T/sources/09-mistakes-in-the-app.txt`). Three are noticed by the directed cases alone, all in the undo step.
- **One minute of random programs** at the end: 2,336 programs, 9,180 batches, 20,567 finished repairs and 11,956 that gave up, no difference.
- **Speed** on uu, once at the end: `T/sources/07` and `08`.

## 16. What else was considered

- **Counting matches per row.** Fails in cycles (§2).
- **Taking everything out and putting it back.** Correct, needs no heights, and is slower than starting again in all three programs that we measured.
- **Heights from the match** instead of the round. After 1,500 batches a removal took 6.0 ms instead of 6.9. It needs the rows of the match in the inner loop, and costs more whenever heights are written.
- **Heights by round from the start** for a group with one relation. Positions are finer: with two recursive goals, 39 rows went out instead of 111.
- **Making the plans at the first removal.** A user strategy would then be called, and could fail, inside `apply`.
- **Measuring time to decide when to give up.** The result would depend on the machine.

## 17. Risks

- The weights 8 and 2 come from measurements on one kind of machine with rows of two or three columns. Wide rows shift them. The effect is a limit that is too early or too late, never a wrong result.
- A group that starts again loses its heights and its indexes, and the next removal makes them again. A program whose removals always give up pays the share each time. `{ repair: 0 }` turns it off.
- Heights cost about 44 bytes per row after the first removal, next to about 180 to 290 for the row itself.

## 18. Defects of the trial

`T/sources/02-trial.txt`, and `trials/datalog/removal.ts` in the trial's worktree. Its rows, changes and row counts were right in 5,945 batches of our random programs, and its published numbers came out again. But:

1. It has no limit. The middle edge of a chain takes 2.4 times as long as starting again, and 12 times with two recursive goals.
2. It searches once for each lost match, not once for each row.
3. It keeps a height for each row of each program, under a text key that it builds again for each candidate.
4. With `strategies.source` or `indexed`, a removal reads 577,154 rows instead of 12,401.
5. `peakLiveRows` can be smaller than `rows` (95 of 5,945 batches).
6. It starts again for every group with a best value in a head, and for every change of a negated relation.
7. It has no undo and no check for programs without end. Both came later, with D3 and D4.

Two statements of the parent's guide do not hold: that the matches of the last full computation tell when to give up (§10), and that each derived row has to carry a height from the start (§5).

## 19. Words

| Word | Meaning here |
|---|---|
| match | one choice of rows for all goals of a rule |
| group | relations whose rules read each other, computed together |
| height | a number per row; some match gives the row from lower rows |
| in doubt | the row has lost a match and has not been searched for yet |
| out | no match from lower rows; the row leaves its table |
| back | was out, and has a match from rows that stayed |
| follow | find the matches that a lost row was part of |
| restart, start again | empty the group and compute it: mode `rebuild` |
