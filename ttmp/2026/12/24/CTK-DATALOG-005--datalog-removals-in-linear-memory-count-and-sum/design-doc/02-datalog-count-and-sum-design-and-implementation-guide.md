---
Title: 'Datalog count and sum: design and implementation guide'
Ticket: CTK-DATALOG-005
Status: active
Topics:
    - backend
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/datalog/src/resolve.ts
      Note: What a head with count or sum becomes
    - Path: repo://apps/datalog/src/repair.ts
      Note: Follows the matches that a batch has lost
    - Path: repo://apps/datalog/src/execute.ts
      Note: Finds the matches that a batch has gained
    - Path: repo://apps/datalog/src/mid.ts
      Note: The same in generated code
ExternalSources:
    - https://souffle-lang.github.io/aggregates
    - https://docs.datomic.com/query/query-data-reference.html
Summary: 'What count and sum mean in Datalog rules, where they may stand, and how both databases keep them up to date by adding the matches that a batch gains and subtracting those that it loses.'
LastUpdated: 2026-12-24T12:00:00-05:00
WhatFor: 'Understanding, reviewing and building D7'
WhenToUse: 'Before changing count or sum in apps/datalog'
---

# Datalog count and sum: design and implementation guide

This guide belongs to package **D7** and assumes the first guide of this ticket, above all §6 (fate), §7 (links and views) and §8 (following lost matches). `T` is the ticket's folder.

## 1. What we build, in one page

```
degree(X, count(Y)) :- edge(X, Y).
total(X, sum(W))    :- road(X, Y, W).
```

`degree` gets one row for each X that has an edge, with the number of its edges. `total` adds up the lengths of the roads that leave X. Both databases keep these rows up to date.

| Question | Decision | Section |
|---|---|---|
| What is counted? | The matches of the rules. Two rows with equal values count twice. | 2 |
| What is `count(Y)`? | Another way to write `sum(1)`. Y needs a value, and nobody looks at it. | 2 |
| What if nothing matches? | There is no row. A second rule with `sum(0)` makes one. | 2 |
| Where may it stand? | In a group of its own that reads finished relations only, as with `not` | 3 |
| What does an update do? | It adds the new matches and subtracts the lost ones. It does not read the other rows of the key. | 4 |
| What if a sum is too large for linear memory? | An error, and the batch changes nothing. Only the result counts, not the values on the way. | 6 |
| Questions (magic sets) | The relation is computed completely, as with `min` | 7 |

## 2. What is counted

### Matches

A match is one choice of rows for the plain goals of a rule that agrees on all variables, so that all negated goals hold. Every column of a goal is a constant or a variable. So a match is also one assignment of values to the variables of the rule, and no two matches are the same.

**The value of a key is the sum over all matches of all rules that give this key.** The key is the row without its last column.

Take the roads `road(a,b,5)`, `road(a,c,5)` and `road(a,c,7)`, two of them parallel:

| Rule | Result for a | Why |
|---|---|---|
| `total(X, sum(W)) :- road(X,Y,W).` | 17 | three matches, 5 + 5 + 7 |
| `roads(X, count(Y)) :- road(X,Y,W).` | 3 | three matches, although Y has only two values |
| `to(X,Y) :- road(X,Y,W).` and `next(X, count(Y)) :- to(X,Y).` | 2 | `to` is a set and has two rows |

The other possible reading collects the different values of W first. Then `total` would be 12, because the two roads of length 5 have the same W. Nobody who writes `total` wants that. And if `sum` adds for each match, `count` has to count matches, so that `sum(1)` and `count(Y)` agree. Who wants different values collects them in a relation, as in the last line. This needs no second kind of count.

| System | Reading |
|---|---|
| [Our textbook](../../../../../../logic/textbook/chapters/15.md), §15.6 | matches, "not different values" |
| SQL | `COUNT(y)` and `SUM(w)` take each row of the group. `COUNT(DISTINCT y)` is a form of its own. |
| [Datomic](https://docs.datomic.com/query/query-data-reference.html) | aggregates the set of the variables that the query names, so equal values can fall together. `:with` adds more variables to avoid it. |
| [Soufflé](https://souffle-lang.github.io/aggregates) | aggregates over the matches of a body in braces. Its page does not say what happens to equal values. |

### Several rules

The matches of all rules are added up. This counts the edges at a node in both directions:

```
degree(X, count(Y)) :- edge(X, Y).
degree(X, count(Y)) :- edge(Y, X).
```

Since `count(Y)` means `sum(1)`, a relation can have rules with both. `min` and `max` still cannot be mixed with anything.

### Nothing to count

A key without a match has no row. A row with 0 would need a list of all keys, and the rule does not name one. If the program has such a list, a second rule adds 0 for each:

```
degree(X, sum(0))   :- node(X).
degree(X, count(Y)) :- edge(X, Y).
```

Now each node has a row, also with 0. It follows that a sum of 0 and "no row" are different things. A key has a row if it has at least one match. So a database has to know how many matches there are, not only their sum.

### Syntax

`count` takes one term. `sum` takes what `min` takes, integers and variables joined by `+`. Both are only words in the last column of a head. Elsewhere they are ordinary names.

## 3. Where a sum may stand

One more match does not make a sum better, it makes it another one. A rule that has used the old value has used a wrong one. The argument for `min` in a recursion, that a better value replaces a worse one and everything else still holds, does not work here (§15.11 of the textbook).

So no goal of a rule with `sum` or `count` may belong to the group of its head. `components` refuses it:

```
cost(T, sum(C)) :- price(T, C).
cost(T, sum(C)) :- needs(T, P), cost(P, C).

Error: cost depends on its own sum, through cost
```

It follows that each such relation is a group of its own, without recursion. All that it reads is finished before it starts, and it needs no heights.

## 4. Adding the difference

Let *S* be the sum for a key, over the matches before the batch. The matches after it are the same ones, without those that are *lost* and with those that are *new*. What a match adds depends on its variables only, so it never changes:

```
S after = S before - (what the lost matches added) + (what the new matches add)
N after = N before - (how many are lost)           + (how many are new)
```

The row exists if *N after* is not 0. Integers can be subtracted exactly, so no error can build up. `min` has no such way: from the minimum of a set and an element that leaves it, one cannot tell the new minimum. That is why the repair for `min` searches.

This needs each lost and each new match **exactly once**. Everywhere else in this evaluator, finding a match twice does no harm. But the parts for it are there already, because a repair counts matches to decide when to give up. The tests compare these numbers with a naive search (`test/heights.ts`).

| Matches | Found by |
|---|---|
| new, with a new row | the `insert` plan of the first goal that has a new row |
| new, because a negated goal holds now | `Schedule.negated`, from a row that the negated relation has lost |
| lost, with a lost row | the `insert` plan of the first goal that has a lost row, over the version before the batch |
| lost, because a negated goal fails now | `Schedule.negated`, from a new row of the negated relation |

**Cost.** One new edge has one match in `degree`, and one key changes. How many rows the key has does not matter. The other possible way computes a changed key again from all its matches. For `all(count(X)) :- edge(X, Y)`, that reads all edges after each batch.

Medians on uu, in a graph with 20,000 nodes and 100,000 edges (`T/sources/11-uu-sums.md`). In linear memory only the generated code is timed:

| Rule | | One edge more | One edge less | One less, starting again |
|---|---|---:|---:|---:|
| `degree(X, count(Y)) :- edge(X,Y,W).` | JavaScript | 34 µs | 48 µs | 92.1 ms |
| | linear memory | 3.3 µs | 0.4 µs | 2.04 ms |
| `all(count(X)) :- edge(X,Y,W).` | JavaScript | 14 µs | 19 µs | 18.5 ms |
| | linear memory | 0.3 µs | 0.3 µs | 0.44 ms |
| `two(X, count(Z)) :- edge(X,Y,V), edge(Y,Z,W).` | JavaScript | 61 µs | 70 µs | 416 ms |
| | linear memory | 1.7 µs | 0.6 µs | 9.81 ms |

Four programs without sums take the same time as before, within what equal runs differ by.

**Giving up.** Following lost matches is bounded by the same limit as a repair. If most of the facts go, computing the sums again is cheaper. A sum never searches for another match of a row, so it seldom reaches the limit.

## 5. In the JavaScript database

`Predicate.best` becomes `Predicate.aggregate`, with the values `min`, `max` and `sum`. In all three cases the other columns are the key. A `Relation` with `sum` covers only the very same row, and any other value takes the place of the old one.

What a batch adds to each key is collected in a `Tally`, and nothing else changes until all matches are found:

```ts
class Tally {
  add(row: Row, key: string, by: 1 | -1): void;       // the row that a match gives, with what it adds in the last column
  entries(): Iterator<[key, { row, matches, sum }]>;  // for each key, what the batch has changed
  count(sums: Map<string, number>, by: 1 | -1): void; // add `matches` to the numbers of the version before, or take them away again
}
```

```
group with a sum:
  tally = empty
  if something was lost:  for each lost match: tally.add(row, -1)       repair.ts, retract
                          over the limit: empty tally, empty table, start again
  for each new match:     tally.add(row, +1)                            execute.ts, join
  for each key in the tally:
    N = matches of the key + its matches in the tally
    if N is 0:                     the row is lost
    else if the sum has changed:   the new row replaces the old one, which is lost
```

`Past`, which keeps heights for other groups, has the numbers of matches by key in `sums`. If a later group fails, `tally.count(sums, -1)` takes them back.

## 6. In linear memory

Nobody overwrites a row that a version contains. So a changed sum is a new row, and the old one gets a fate, as with a better value. Each row of such a relation has two more words of 64 bits:

| Word | States | From when to when | Read by |
|---|---|---|---|
| `number[r]` | how many matches are in the sum of *r* | from the end of the group for good | `tally`, when a later batch changes the sum; `finish`; the host, when it copies rows |
| `total[r]` | the sum so far, for a row of this batch | from the first match of the batch for this key to the end of the group | `tally` and `finish`, only for rows behind `hi` |
| last column of *r* | the sum | from the end of the group for good. Before it, nobody can see the row. | every goal on the relation, `tally`, `again`, `settle`, snapshots |

```
tally(key, value, by):                          by is 1 or -1, value has its sign
  r = newest row with this key, from the hash table
  if there is none, or it is not valid:   new row with number = by, total = value
  else if r is from this batch:           number[r] += by, total[r] += value
  else:                                   new row with number = number[r] + by, total = sum of r + value
                                          r is dead from that row on, and in the lost list

finish:  for each new row r:
  number[r] = 0:        r is dead, too:  fate[r] = r + 1
  the total is too large for a word:  the batch fails
  else:                 write it into the last column
```

`tally` is called with -1 by the functions that follow lost matches, and with +1 by all rules. A repair of such a group has neither a queue nor a search. If it gives up, the group starts behind its rows, as every other one.

A row that `finish` kills keeps its slot in the hash table. So `settle` looks up the old sum, finds a dead row, and counts the old one as lost.

If the sum of a key is the same as before, for example after 5 went and 3 and 2 came, the new row is a copy of the old one with another `number`. Links and `settle` recognise it, so later groups see no change.

**The plain module.** It has no functions for lost matches, so a sum starts again if one of its relations has lost a row. It has to do so in one more case. A relation that started again can have copies of old rows among its new ones. Elsewhere that costs some time, and here it would be wrong. So with a changed relation that can lose rows, a sum in the plain module always starts again. With input relations and those that only grow, it adds the new matches.

**Range.** A sum that leaves -2^30 … 2^30 - 1 is an error, as in the rules for `min`. The words for `total` have 64 bits, so only the end result has to fit. Otherwise it would depend on the order of the matches whether a batch fails: 2^30 - 1, then +5, then -10. A total cannot overflow either: it would need 2^33 matches of the largest integer.

## 7. Questions

`withQuestion` computes only what a question needs, by passing on the values that it knows. A sum needs all matches of its key. For known keys that would be possible, but the relation that says what is asked for could then depend on the sum itself. So such a relation is computed completely, with all that it reads, as one with `min` is today.

## 8. Tests

- **Naive.** After each batch, a loop over all combinations of rows computes every match again, from it each sum, and compares rows and numbers of matches. The random programs get relations with `count` and `sum`, also with `not` and over best values.
- **The textbook** computes the same programs with its own evaluator.
- **By name** (`test/sums.test.ts`). The examples of §2. The two errors. A key whose last match goes and comes back in one batch. A sum that stays the same. A sum that leaves the range on the way, and one that leaves it at the end. One new edge visits one row and changes one key. A match that two new rows give. A sum over best values of which one improves and one gets worse. Giving up at 20 different shares.
- **Planted mistakes** in `Tally`, `tally`, `finish` and the plain module's extra case (`T/scripts/09-mistakes-sums.py`, results in `T/sources/12-…`).

## 9. Steps

1. Parser, `resolve`, `aggregate` instead of `best`, the refusal in `components`.
2. The JavaScript database, with random programs, the naive loop and the textbook.
3. Linear memory: `tally`, `finish`, copies of `number` when a relation grows. Both modules.
4. README with the examples, counts for the gate, one `npm test`, a minute of random programs, planted mistakes, one timing request that also runs programs without sums.

## 10. What else was considered

- **Compute a changed key again.** It needs no exact enumeration of lost matches. The cost grows with the size of the key, and one key can have all rows.
- **`count` as a kind of its own.** It would allow the check that nobody mixes `count` and `sum`. The mixture is useful (§2), and there would be two of everything.
- **Keep only the sum, and take 0 for "no row".** `sum(W)` with 5 and -5 has a row.
- **Rows that are changed in place, and a list to undo.** Snapshots would see the change (§6 of the first guide).
- **Average** is a sum and a count, and needs a division. Rules have none.
