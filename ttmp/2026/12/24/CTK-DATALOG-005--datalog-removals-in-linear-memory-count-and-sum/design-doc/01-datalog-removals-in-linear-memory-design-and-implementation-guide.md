---
Title: 'Datalog removals in linear memory: design and implementation guide'
Ticket: CTK-DATALOG-005
Status: active
Topics:
    - backend
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/datalog/src/mid.ts
      Note: The generator of the module
    - Path: repo://apps/datalog/src/linear.ts
      Note: The host side, with batches, versions, growth and snapshots
    - Path: repo://apps/datalog/src/repair.ts
      Note: The same repair in the JavaScript database, and the rule for giving up
    - Path: repo://apps/datalog/src/plan.ts
      Note: Variants, negated plans and checks that the generator turns into functions
ExternalSources: []
Summary: 'How the Datalog database in linear memory takes rows out one by one: row numbers as heights, one word per row that says when it dies, a second module for programs that remove, and when to give up.'
LastUpdated: 2026-12-24T10:30:00-05:00
WhatFor: 'Understanding, reviewing and building D6'
WhenToUse: 'Before changing how rows die in apps/datalog/src/mid.ts'
---

# Datalog removals in linear memory: design and implementation guide

This guide is for an engineer who knows TypeScript and has not seen this repository. After reading it you can explain how a database in an array of bytes can lose rows although it never overwrites one, and you can build package **D6** in `apps/datalog`.

Two earlier guides explain the ground at length: CTK-DATALOG-003 describes relations in linear memory (§8 to §13 there), and CTK-DATALOG-004 describes removals by height. §2 repeats what is needed here. `T` stands for `ttmp/2026/12/24/CTK-DATALOG-005--datalog-removals-in-linear-memory-count-and-sum`. A statement that was reasoned and not measured is marked **(reasoned)**.

The package is built. "Today" in this guide means the state before it (047842b).

## 1. What we build, in one page

`apps/datalog` has two databases for the same compiled program. One keeps its rows in JavaScript maps. The other keeps them in linear memory, and generated code does the joins. The second one is faster, and it can only take new facts:

```ts
const db = open(withMid(graph).get('mid'));
db.apply(b => b.insert('edge', 'a', 'b'));
db.apply(b => b.remove('edge', 'a', 'b'));   // today: cannot remove from edge
```

After D6 the last line works. The generated code repairs each group of relations as the JavaScript database does, or computes it again if that is cheaper.

| Question | Decision | Section |
|---|---|---|
| What does a program pay that never removes a fact? | Nothing. The first removal makes a second module with the additional functions. An option makes it from the start. | 4 |
| What is the height of a row? | Its row number. In a recursive group with several relations, the number of the round that found it, in one more word per row. | 5 |
| Where does "this row is out" stand? | In the word that already says when a row dies. It gets a number that is alive for the version before the batch and dead for every later one. | 6 |
| What if a repair gives up? | Nothing has to be undone. The group starts behind all its rows, as a group with negation does today. | 6, 9 |
| How do later groups see which rows are lost and which are new? | A list of lost rows for each relation, and one more word per row that leads from a new copy to the old row | 7 |
| When does a repair give up? | The rule of the JavaScript database, which now also counts the searches that are certain to come | 10 |

## 2. The ground

### The program of the examples

```
edge(a,b).  edge(b,c).  edge(c,b).  edge(a,c).
path(X,Y) :- edge(X,Y).
path(X,Z) :- path(X,Y), edge(Y,Z).
```

A **match** is one choice of rows for the goals of a rule that agrees on all variables. A **group** is a set of relations whose rules read each other, here `path` alone. Groups are computed in order, so all relations that a group reads from outside are finished when it begins. A **round** finds the matches that use at least one row of the round before. The compiler makes a **variant** of a rule for each goal that can be new, its **pivot**. An `insert` variant has its pivot in another group, a `round` variant in its own.

### A repair

The rows of a group have **heights**: each row has a match whose rows of the same group are all lower. When facts or rows of other groups are lost, the group is repaired:

```
follow the lost rows of other groups to the matches they were in: the rows those gave are in doubt
while there are rows in doubt, take the lowest one:
    if some match gives it from lower rows that are not out:  it stays
    else:  it is out, and the higher rows whose matches used it are in doubt, too
for each row that is out: if any match gives it from rows that are not out, it comes back
then: an ordinary insertion, with the rows that came back among the new ones
```

CTK-DATALOG-004 proves that this is right (§7 there). The proof uses only that heights are numbers with the property above.

### A relation in memory

The generator `lower` in `src/mid.ts` writes a module in Mid, the intermediate language of this repository. It runs on an interpreter or as WebAssembly. A relation is an array of rows with a fixed **room**, a hash table `slots` from the words of a row to its newest row number, and for each index a chain of row numbers, the newest first. Rows are added at the end. **Nobody moves or overwrites a row that a version contains.** So a snapshot costs nothing, and a batch that fails in the middle has destroyed nothing.

The host, `src/linear.ts`, calls exported functions: `begin`, then `insert R` for each fact, then `update`. If a relation is full, the code traps. The host copies the rows of the last version into a new instance with more room and runs the batch again.

Five **marks** divide the row numbers of a relation:

```
0 ........ base ........ start ........ lo ........ hi ........ n
| no longer | before     | earlier     | last      | found, not
| valid     | this batch | rounds      | round     | yet visible
```

`base` moves up to `start` when a group starts again. Rows can also die alone: since CTK-DATALOG-003, a better value replaces a row, and the old row notes the number of the new one.

## 3. What is missing

| Statement of today's code | Why it fails with removals |
|---|---|
| Inputs only grow | `remove` takes their rows out |
| A row dies when a newer row takes its place | A row that goes out has no successor |
| A group that reads a relation with lost rows starts again | A repair needs to know which rows were lost |
| Goals in front of an `insert` pivot read `[base, start)` | A row that went out and came back stands behind `start`, and is not new |
| An index exists for each key of a variant | The search for one row has other keys |

## 4. Two modules

A module that can repair is larger. For each variant there is a second function that follows lost rows, for each rule a function that searches for one row, and there are indexes for these searches. Each row that is read needs a look at the word that says whether it is dead. And each match has to be counted, because the number of matches decides when a repair gives up.

A program that only inserts should not pay for this. So `lower` gets an option, and the plain module stays as it is:

```ts
interface LowerOptions {
  rows?: Room;
  limit?: number;
  /** Functions that take rows out one by one. Without them, `open` makes them at the first removal. */
  repairs?: boolean;
}
interface Lowered {
  readonly groups?: …;            // only with repairs
  resized(rows: Room): Lowered;   // keeps `repairs`
  repairing(): Lowered;           // the same program and room, with repairs
}
```

At the first `remove`, the database makes the larger module, gives it the input rows of the last version, and lets it compute them. Then it runs the batch there. This costs one compilation and one first evaluation, once. Copying the derived rows would be faster. But then heights and the numbers of matches would be unknown, and the first repair of each group would have to work without them. One rule with no exceptions is worth more than a faster first removal, and who wants neither asks for `withMid(graph, { repairs: true })`.

A program with `not` or `min` can lose rows without any removal. Today its groups start again, and the plain module goes on doing that. With `repairs: true` they are repaired.

Measured on uu, for reachability with 1,000 nodes and 2,000 edges (`T/sources/06`, item `modules`):

| Module | Functions | Bytes | Memory | Made in | First evaluation | 200 new edges, one by one |
|---|---|---|---|---|---|---|
| before this ticket | 21 | 2,702 | 72 MB | 20 ms | 49 ms | 12.8 ms |
| plain | 21 | 2,742 | 72 MB | 19 ms | 46 ms | 12.5 ms |
| with repairs | 48 | 8,369 | 124 MB | 73 ms | 62 ms | 15.5 ms |

The plain module is as fast as the old one, here and in the four other programs of that item. With repairs, a first evaluation takes 1.2 to 1.7 times as long. The first removal takes 0.36 s. Most of that is the loading of the facts, the first evaluation and the compilation of the second module.

## 5. Heights

The rows of a match have been visible before the row that they gave was added. So in a group with one relation, **the row number is a height**, and it is there already. It also survives the copy into another instance, because the copy keeps the order.

The rows of two relations have no common order of row numbers. For recursive groups with several relations, the module with repairs keeps a **rank**: one word per row, with the value of a counter of the group that goes up after each round. The rows of a match come from earlier rounds, so they have smaller ranks. The host copies the ranks and hands the counter over.

All other groups need no heights: a group without recursion never reads its own rows.

## 6. One word that says when a row dies

### Fate

Each relation that can lose rows has an array `fate` with one word per row. A view ends at some row number *m*: the current rows end at `hi`, a snapshot ends where its version ended.

```
fate = 0          the row lives
fate = k > 0      the row lives for views that end below k, and is dead for the others
dead(r, m)   =    fate[r] - 1 < m      (unsigned; 0 - 1 is the largest number)
```

Today's better values fit: the old row gets the number of the new one plus 1. As long as the new row is not visible (`hi` is at most its number), the old one lives.

### Rows that are out

A row that goes out must live for the version before the batch and for all older snapshots, and be dead for the group from now on. The version before ends at `end`, the number of rows when the batch began. If `hi` were `end + 1`, the word `end + 1` would say exactly this.

So the first row that goes out of a relation in a batch **uses up one row number**. The row `end` gets no content and is dead from the start: its own word is `end + 1`, too. It is in no index and no slot leads to it. After it, `hi`, `start` and `n` are `end + 1`, and `fate[r] = end + 1` takes *r* out.

Nobody may conclude from the number `end + 1` that a row went out. If a batch only inserts, no number is used up, and the first new row can be a better value. The row that it replaces gets the same word. Views only compare words with row numbers, and for them both cases are the same.

Now nothing has to be undone. If the repair gives up, the group starts again with `base = n`, and the old rows do not count whatever their words say. If the batch fails, the host goes back to the version that ends at `end`, where the number means "alive".

The example after `remove edge(a,b)`, as `T/scripts/07-example.ts` reads it from memory:

```
number     0    1    2    3    4    5   |  6  |  7
row       ab   bc   cb   ac   cc   bb   |  -  |  ab
fate       7    0    0  mark   0    0   |  7  |  0
link       0    0    0    0    0    0   |  0  |  1        (row 0, plus 1)
        dead                             dead    came back
          \______ version before ____/
```

The row `ac` had a mark, because it was in doubt and stayed.

### Rows in doubt

A row must enter the queue once, however many matches it loses. A mark for this can also stand in `fate`: the two highest bits and the number of the batch. Such a word is larger than any row number, so the row lives. A mark from an earlier batch has another number and means nothing. So nobody has to clear marks.

### What each word states, and for how long

A word in memory is only useful as long as what it states is true. This table has all of them.

| Word | States | Stops being true | Read by |
|---|---|---|---|
| `fate[r]`, a row number plus 1 | *r* is dead for every view that ends there or later | Never. It is written once, when *r* dies. | every view, `insert`, `there R`, snapshots, `changes` |
| `fate[r]`, a mark | *r* lives, and is or was in the queue in the batch with this number | The second half: when the batch ends, or when the repair gives up. The first half: when *r* dies, and then the word is overwritten. | the second half only by `lost`, in the same repair; the first half by every view |
| `link[r]` | the newest row with these columns from before the batch in which *r* was added | Never, but "before the batch" means that batch. In later batches nobody may take it for the present one. | `again`, only for rows behind `start`; `changes`, only for rows of the last batch |
| `rank[r]` | some match gives *r* from rows of the group with smaller ranks | If the group starts again, for all rows behind `base`. They are not read any more. | `lost` and `check`, in recursive groups with several relations |
| `number[r]`, 64 bits, only for sums | how many matches are in the sum of *r* | From the end of the group, never. Before, matches of this batch are still missing. | `tally`, when a later batch changes the sum; `finish`; the host, when it copies rows |
| `total[r]`, 64 bits, only for sums | the sum so far, for a row of this batch | At the end of the group, when `finish` writes the sum into the last column. Nobody reads it for a visible row. | `tally` and `finish`, only for rows behind `hi` |
| the slot of a row | the newest row with these columns (without a best value or a sum), dead or alive | At the next `insert` of such a row, which writes it again | `insert`, `remove`, `there R`, `settle`, and goals whose columns are all known |
| matches of a group | how many matches give its rows. Too high with best values, because replaced rows leave their matches behind. | Between the start of a repair and the end of the insertion after it. If the batch fails, for good: the host has the number of the last version. | the estimate in `repair G`, before anything is followed |
| counter of rounds of a group | it is larger than the rank of every visible row | Never. It goes on after a restart. | `insert`, for the rank of a new row |
| lost list of a relation | during the repair: the rows that are out. After `settle`: the rows of the version before that are not valid now. | When the next batch begins | the driver, for the way back; later groups, only after `settle` |

### Why not a list of changes to undo?

It would need room for every row that goes out, and code that runs in three situations: giving up, failure, and growth. Here the old words are simply right for the old version.

## 7. What later groups see

A group that reads `path` has to know two things after `path` was repaired: which rows were lost, and which are new. Rows that went out and came back are neither.

**Lost rows.** Each relation has a list of row numbers. `remove`, a repair, and a better value append to it. When a group that was repaired is finished, `settle R` drops those that came back. In a group that started again, it makes the list from all rows of the version before.

`settle` decides from the state at the end of the group and from nothing that was noted on the way. A row *o* has come back if the slot of its columns leads to a row that is valid now and has the same best value or sum. *o* was the newest row with its columns, so this one is a copy from this batch. A test of its link would find nothing else. A note would not do: a best value can go out with 10, come back with 10, and then a round finds 5.

The number of rows then says whether there is anything new: `valid now = valid before - lost + new`. If there is nothing new, `settle` moves `start` up to `n`, and later groups do not look at the copies at all.

The plain module has no lists. There `settle` counts the rows that are really new, and `valid before + new - valid now` says how many are lost. A group that reads such a relation only asks whether that is more than none.

**Links.** Each new row that has the columns of an older row notes that row's number in `link`. If the older row is itself from this batch, it notes the older row's link instead. So a link always leads to the newest such row from before the batch. It is written once and never changed.

```
again(r) =  link[r] leads to a row o that was valid in the version before
            and has the same best value or sum, if there is one
```

`again(r)` says that a row behind `start` is not new. With it, the views for the first step of a group are:

| View | Rows |
|---|---|
| new | in `[start, hi)`, alive, not `again` |
| kept | in `[base, hi)`, alive, and in front of `start` or `again` |
| now | in `[base, hi)`, alive |
| before | in `[was, end)`, alive at `end` |

`was` is `base` before the batch. These views do not ask whether the other group was repaired or started again. In both cases, `settle` makes the list of lost rows, and `again` recognises the others. So a small group that starts again does not force a large one behind it to do the same.

`changes(name)` in the host uses the same words: a row of the version before is removed if it is not valid now and no link of a new row with the same value leads to it.

**Links replace heirs.** Today a row that is found again after a restart gets the number of its copy, and `settle` follows such numbers. A link in the other direction does this without touching the old row. The plain module gets it, too, so there is one scheme.

## 8. The repair in generated code

### Which rows a goal reads

`follow` finds matches of the version before the batch, each exactly once. For one lost row *p*:

| Goal | reads |
|---|---|
| the pivot | *p* alone |
| in another group, in front of an `insert` pivot | kept |
| in another group, behind it | before |
| in another group, in a `round` plan | kept |
| in this group, in front of a `round` pivot | now |
| in this group, behind it | now, and in the relation of the pivot also *p* |
| in this group, in an `insert` plan | now |

The JavaScript database handles all rows of one height together. Here the rows go one by one, because a row that is out is marked at once. A lost match with two such rows is found from the one that went first: at that time the other one was still alive, and later the first one is dead. Only *p* itself is read although it is dead, because it can stand in one match twice. *p* is the number of a row in one relation. Another relation of the group has another row with this number, and if that one is dead, it must stay out.

A negated goal held before if its row was not there: `not before(row)`. Behind an `insert` pivot, this is all. In front of it, and everywhere in a `round` plan, the goal must also hold now, because otherwise the match was already found from that goal. One search in the hash table answers both questions, because the slot leads to the newest row and its link to the one before the batch. So the function `there R(row)` returns two bits: 1 for now, 2 for before.

The insertion after the repair is exact in the same way. A goal in front of an `insert` pivot reads *kept*. A negated goal must hold now, and in front of the pivot it must have held before, too. The plans for negated goals (`Schedule.negated`) begin with rows that the negated relation has lost. Rows that come back are not visible before the first round. Otherwise a match of a new row of another group with such a row would be found twice, once from each.

### The queue

The queue is a heap of 64-bit words, height above row. A **row** is numbered through all relations of its group here, so that one word names it. Each row enters once in a batch, so the heap needs one entry for each row that has room. One heap serves all groups, because only one is repaired at a time. A repair that gives up leaves entries in it, so each repair begins by emptying it.

### The search for one row

`check K(columns…, below)` runs the plan `Schedule.checks[k]` of rule K, which knows the head's columns from the start. It is used twice:

- With a height in `below`, it looks for a match from rows of the group with smaller heights, and returns 1 at the first one that gives the same value.
- With `below = -1` it reads all rows that are not out, and puts the row that a match gives back with `insert`. For a best value it goes through all matches, and `insert` keeps the best.

If all columns of a goal are known, or all but a best value, the hash table finds the row. No index is made for such keys. While a group with best values is computed, the newest row of a key can be one that is not visible yet. Then the match is left out. Nothing is lost by that: the better row is in the next round, and its match gives a value that is at least as good.

### The driver

```
repair G:                                              returns 1, or 0 if it gives up
  for each insert plan, for each lost row p of its pivot's relation:       lost PLAN(p)
  for each negated plan, for each new row p of its pivot's relation:       lost PLAN(p)
  while the heap is not empty:
    (h, r) = pop
    if not supported(r, h):
      take r out: a row number if this is the first one, fate, lost list
      for each round plan with r's relation as pivot:                      lost PLAN(r)
  for each lost row of the group's relations:                              check K(r's columns, -1)

lost PLAN(p):  for each match of the version before with p:
  matches of the group - 1
  if the head's row exists, lives, is not marked in this batch, and, if p is in this group, is higher than p:
    mark it, and push it
```

`update` decides for each group:

```
if nothing that it reads or negates has changed:          nothing
if nothing was lost, and nothing negated is new:          insertion
if the group can be repaired, and `repair G` returns 1:   insertion, with what came back
else:                                                     start again
settle the relations of a group that was repaired or started again, or has a sum
```

For a group with a sum, `repair G` consists of the first two loops. The second guide of this ticket explains it.

A group cannot be repaired if a rule ignores a best value of its own group (`Component.repairable`). It always starts again.

## 9. Dead rows, growth and failures

**`insert`** treats a found row that is behind `base` or dead as missing. It adds a new one, links it to the old one, and the slot leads to the new one. Chains stay sorted, because new rows have the highest numbers. Dead rows stay in the chains, and a view skips them.

**Leaving dead rows behind.** The rule of CTK-DATALOG-003 stays: before a batch, if a relation has more than 65,536 dead rows and more dead rows than others, the host copies the valid ones into an empty instance of the same module. The row numbers that are used up count as dead rows.

**A full relation** traps, in a repair or anywhere else. The host copies the last version, now with ranks, and tells the module the number of matches and the counter of each group. These two belong to the last version, so the host reads them after each batch that succeeded. Then the batch runs again from its beginning, with the removals.

**A failed batch** ends in the state before it, as today. If it was the first one with a removal, the plain module stays, too.

**Order in a batch.** The last edit of a fact counts, as in the JavaScript database. The order of different facts does not matter. If a row comes in before the first one goes out, it has the number `end`, and no number needs to be used up: the new row makes `hi` larger than `end`, as in the case of a better value.

## 10. When to give up

### The rule

The JavaScript database compares what a repair has cost with 0.6 of what computing the group again would cost, both in rows read:

```
cost of a repair   = HERE * (rows read + ROW * (searches + rows out))
cost of a restart  = matches + ROW * rows of the group + rows of the relations that it reads
```

`ROW` is 8 and `HERE` is 2. We expected that linear memory would need its own weights, and it does not. `T/scripts/02-weights.ts` measures twelve repairs without a limit and as many restarts, and divides each time by its cost in the units of these formulas, without `HERE`. The quotient of the two is what `HERE` should be. With `ROW = 8` it was between 1.2 and 4.7, in the middle about 1.9. With `ROW = 4` or 16 the spread is the same. So both databases use the numbers in `repair.ts`.

### Batches that remove a large part of the facts

The estimate describes the version before the batch. If half of the edges go, the new version is much cheaper to compute than the old one, and the repair still spends up to 0.6 of the old cost. The brief asks for a rule that notices this earlier and has no constant from one kind of program. We compared four rules in the JavaScript database (`T/scripts/01-rules.py`, `T/scripts/01-when-to-give-up.ts`):

- **now**: a search is counted when it happens.
- **certain**: a row in doubt is counted with its search as soon as it is in doubt, and a row that goes out also with the search for its way back. Both will happen in any case. So this rule gives up exactly when the first one would, but sooner.
- **share**: the brief's candidate. While the lost facts are followed, the cost so far is divided by the share of them that is done.
- **height**: *share*, and the same projection while rows are taken out, with the heights that are done.

One batch, in multiples of starting again; the second number is for the first removal (laptop, `T/sources/03` and `04`):

| Case | now | certain | share | height |
|---|---|---|---|---|
| random 300/600, 5 % removed | 1.51 / 1.58 | 1.44 / 2.93 | 1.34 / 1.34 | 1.06 / 1.17 |
| 10 % | 1.49 / 1.67 | 1.30 / 1.43 | 2.09 / 2.20 | 1.55 / 2.19 |
| 25 % | 2.02 / 2.29 | 1.27 / 1.32 | 1.05 / 1.24 | 1.18 / 1.45 |
| half | 6.69 / 8.22 | 2.11 / 2.72 | 2.24 / 2.72 | 1.89 / 2.57 |
| all | 14.0 / 15.7 | 2.94 / 4.00 | 5.42 / 5.07 | 4.37 / 5.27 |
| dense 120/1200, half | 2.23 / 2.21 | 1.24 / 1.46 | 1.34 / 1.12 | 1.13 / 1.23 |

The columns *share* and *height* are from another run than the first two, so differences below about a third mean nothing.

**Decision: certain.** The large loss came from an order of work, not from a wrong estimate. The first part of a repair follows the lost facts, and the second searches for the rows in doubt. When half of the edges go, the first part alone puts tens of thousands of rows in doubt. The old rule began to count them in the second part.

The projections add nothing that can be seen above the noise in these cases, and *height* gives up too early in others: in 25 batches of five edges it gave up 19 of 25 repairs instead of 7, and the batches took 8.4 instead of 5.8 seconds (`T/sources/02`). The reason is that the consequences of the lost facts overlap. The first ones are expensive, and later ones find rows that are already in doubt.

What remains is the attempt itself: with all edges gone, the new version costs almost nothing, and any attempt is a large multiple of that. It is bounded by the limit. `{ repair: 0 }` avoids it.

The rule in both databases, on uu (`T/sources/06`, item `table`). A number is the time of the batch as a multiple of starting again. A star says that the repair gave up:

| One batch | JavaScript: again | first removal | later | Memory: again | later | later, no limit |
|---|---|---|---|---|---|---|
| random 1000/2000, 1 % of the edges | 3,002 ms | 0.41 | 0.27 | 91 ms | 0.35 | 0.33 |
| 10 % | 2,601 ms | 1.39* | 1.26* | 88 ms | 1.40* | 2.64 |
| half | 418 ms | 2.62* | 1.97* | 22 ms | 2.66* | 18.5 |
| random 300/600, 5 % | 229 ms | 1.51* | 1.40* | 5.0 ms | 2.68* | 2.43 |
| half | 33 ms | 2.55* | 2.01* | 1.4 ms | 4.62* | 21.4 |
| all | 31 ms | 2.41* | 2.06* | 1.3 ms | 5.14* | 17.6 |
| dense 120/1200, half | 68 ms | 1.16* | 1.14* | 3.3 ms | 1.08* | 3.13 |
| chain of 400, the middle edge | 150 ms | 1.68* | 1.43* | 3.1 ms | 3.22* | 3.58 |
| two recursive goals, 120/240, one edge | 299 ms | 0.32 | 0.31 | 5.8 ms | 1.75* | 0.80 |
| half | 22 ms | 4.40* | 4.37* | 0.7 ms | 4.52* | 36.3 |

In linear memory, giving up is more expensive for small graphs than the limit says. The first part of a repair, which only puts rows in doubt, takes about twice as long for each unit as the whole repair does **(from one run on the laptop)**. This concerns batches that take a few milliseconds. We did not add a weight for it.

### Interface

```ts
interface LinearOptions {
  engine?: 'wasm' | 'mid';
  plan?: MidPlan;
  /** As in the JavaScript database: give up a repair at this share of computing the group again. 0.6 unless given. */
  repair?: number;
}
db.apply((b: Batch) => b.insert('edge', 'a', 'b').remove('edge', 'c', 'd'));
db.report.groups   // [{ predicates: ['path'], mode: 'repair', repair: { matches, searches, searched, out, back } }]
```

`groups` exists when the module has repairs. Pieces of a batch now fit both databases, whether they remove or not.

## 11. Why it is right

The proof of CTK-DATALOG-004 needs four things, and each has a place here:

1. **Heights hold.** Row numbers and ranks are larger than those of the rows in the match that found the row (§5). A row that comes back gets a new number.
2. **Every lost match is followed.** The table in §8 finds each match of the version before from the first of its lost rows.
3. **A row is searched for when all lower rows are decided.** The heap returns the lowest height, and only higher rows are pushed.
4. **The search uses only lower rows that are not out.** `check` compares the height, and a row that is out is dead at `hi`.

What is new here is that the old version must stay readable. No step changes the content of a row below `end`. The words `fate` below `end` only get values above `end`, or marks. So a view that ends at `end` or earlier sees the same rows as before, whatever has happened.

## 12. Steps

1. The rule *certain* in `repair.ts`.
2. Links instead of heirs in both modules, with the existing tests.
3. Views and joins as one generator for all kinds of functions. The plain module must not change its speed.
4. `repairs`: `remove R`, lost lists, `again`, `there R`, `settle`, every group starts again. Random programs with removals beside new databases.
5. `lost`, `check`, the heap, the driver. The naive check of heights and match numbers from CTK-DATALOG-004.
6. Weights and the limit (§10), the report, the switch at the first removal, growth and failures in the middle.
7. README, test counts, one `npm test`, a minute of random programs, planted mistakes, one timing request.

## 13. Tests

- **Random programs.** `maintain` runs batches with removals beside a new database after each batch. Linear memory joins it, with repairs that never give up, with 0.6, and with a small share. A second instance with little room grows in the middle of repairs.
- **What nobody sees.** Rows can be right while a height is wrong, and the damage comes batches later. So the naive check of `test/heights.ts` also reads heights and match numbers from linear memory.
- **Snapshots and failed batches.** All old snapshots are read at the end. A batch that fails must leave rows, changes and version as they were.
- **Two cases by name.** A batch that only inserts and improves two values, whose old rows get the words `end + 1` and `end + 2`, although nothing went out. And a best value that goes out with 10, comes back with 10, and is then improved to 5 in the same batch: later groups must see 10 as lost.
- **A repair that is cut at every point.** One batch runs with thirty limits, one closer to the other than the cost of one search. The repair gives up while it follows, takes rows out and puts rows back. Rows and match numbers have to be right each time.
- **Planted mistakes** in the words of §6 and the table of §8 (`T/scripts/04-mistakes.py`, results in `T/sources/08-…`). The app comes from a commit and has to pass without a mistake first. The time of that run gives the limit for the others.

## 14. What else was considered

- **One module for all programs.** Simplest, and every row that is read would cost one more load in programs that never lose a row.
- **Compact on every loss.** Moving the last row into the gap keeps relations dense. It breaks snapshots, heights and chains.
- **Counting matches per row** instead of searching. It does not work with recursion (§2 of CTK-DATALOG-004).
- **A bitmap for rows that are out**, merged into the rows at the end of a repair. It is an undo list by another name: it must be cleared, and every view must read it as well.

## 15. Risks

- The larger module takes longer to make. For a small program the first removal takes 0.15 to 0.4 s, far more than its batches (§4). `repairs: true` moves this to the beginning.
- Chains of a key whose rows die often get long until dead rows are left behind. The rule for best values has the same cost, measured in CTK-DATALOG-003 (§13).

## 16. Words

- **fate**: the word of a row that says from which view on it is dead.
- **link**: the word of a new row that leads to the newest row with the same columns from before the batch.
- **rank**: the height of a row in a recursive group with several relations.
- **out**: taken out by the repair that is running. **Back**: put back by it, as a new row.
- **kept, new, now, before**: the views of §7.
