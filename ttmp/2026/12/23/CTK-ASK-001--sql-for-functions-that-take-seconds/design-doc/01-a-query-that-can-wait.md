---
Title: A query that can wait
Ticket: CTK-ASK-001
Status: active
Topics:
    - frontend
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/ask/src/late.ts
      Note: the passes that save questions
    - Path: repo://apps/ask/src/lower.ts
      Note: a plan to functions that take one row
    - Path: repo://apps/ask/src/cut.ts
      Note: functions that ask to functions that never wait
    - Path: repo://apps/ask/src/runtime.ts
      Note: the scheduler and the ledger
    - Path: repo://apps/ask/src/engine.ts
      Note: calls in flight, pause, save and resume
ExternalSources:
    - https://arxiv.org/abs/2605.27785
    - https://github.com/hyparam/squirreling
Summary: "How a SQL query with slow functions becomes a WebAssembly program that asks as little as possible, asks many things at once, and can be saved between any two answers."
LastUpdated: 2026-12-23T20:35:50-05:00
WhatFor: "Understanding or changing apps/ask"
WhenToUse: "Before touching the passes, the cut or the scheduler"
---

# A query that can wait

This document follows one query through `apps/ask`, from its text to the bytes that are saved when it stops half way. It is for somebody who wants to change the engine. The [README](../../../../../../apps/ask/README.md) says how to use it.

The query asks for the five newest angry reviews, with a summary of each:

```sql
SELECT id, posted, summary(body)
FROM reviews
WHERE angry(body)
ORDER BY posted DESC
LIMIT 5
```

`angry` and `summary` are questions to a language model. Each takes about a second and costs money. Everything else in the query together takes less than a millisecond.

## 1. The problem

A database calls a function when it needs the value, and waits. For this query SQLite calls `angry` for all 150 reviews and `summary` for the 39 angry ones, one after the other: 189 calls in two and a half minutes. Three things are wrong with that.

**Too many questions.** Only five rows are wanted. Sorted by date, the first 17 reviews contain five angry ones. So 17 calls of `angry` and 5 of `summary` are enough.

**One at a time.** A model answers many questions at once. But asking all of them at once brings back the first problem.

**It has to stay awake.** A query over 100,000 rows can take hours. The connection breaks, the laptop is closed, the budget for today is used up. The answers that are there are paid for, and must not be lost.

[Squirreling](https://github.com/hyparam/squirreling) addresses the first two. It is a JavaScript engine in which a cell of a row is a function that computes its value when an operator reads it, and it streams many rows at once ([A Query Engine for the Agents](https://arxiv.org/abs/2605.27785), 2026). The bound "no cell without a reader" holds while rows stream. A sort or a group reads all its rows first, and in the version measured here, a condition below a sort was then asked for every row, one after the other. An older idea is *asynchronous iteration* from WSQ/DSQ (Goldman and Widom, 2000), where an operator puts a placeholder into the row and a later one waits for it.

This engine separates the two decisions. **Which rows may ask** is decided by the plan, and is exact. **How many questions are out at once** is decided by the engine around it. And because it is compiled, there is a precise answer to what a waiting query *is*: the live values of a few functions, written to memory.

## 2. A question is an operator

`parser.ts` makes a syntax tree and `bind.ts` makes a plan from it. The plan is a toolkit IR in which every operator takes rows and gives rows. A slow call is an operator of its own:

```text
give reviews.id, reviews.posted, a2 as summary(body)
└ ask a2 = summary(reviews.body)
  └ limit 5
    └ sort by reviews.posted DESC
      └ filter a1
        └ ask a1 = angry(reviews.body)
          └ scan reviews
```

What stands below is done first. `ask a1 = …` adds a column with the answer. Where it stands decides how many questions there are.

The rule that puts it there is short. **An expression is not computed where it is written, but directly below the first operator that reads its answer.** `summary(body)` stands in the SELECT list, but neither the sort nor the limit reads it, so it ends up above both. In the binder that is `Stream.read`: an output column stays an expression, also through a subquery, until an operator has to look at it.

`read` also knows when an answer does not matter. In `a OR b` the second question gets a condition, `when NOT a`. The branches of a CASE and the arguments of COALESCE work the same way. Of several slow conditions, the one that rules out the most rows for its cost comes first.

Each operator has an `eval` that takes one row after the other from its input. Running a plan like this asks one question at a time and only if somebody wants the next row. That is slow, but no way of running this plan can do with fewer questions. It is the measure for everything below.

## 3. Four passes

What is left to win lies in the operators around the questions. `late.ts` has four passes:

- **`smallest`**: `max(posted)` over the angry reviews of a product is the first angry one in descending order. The group becomes a sort and a distinct, and those can stop early.
- **`sort first`**: a sort is free and moves below a condition that has to ask. After that, rows are asked about in their final order. In the example this is where 155 questions become 22.
- **`ties`**: for `ORDER BY stars, urgency(body) LIMIT 5` the answer matters only for rows that `stars` alone does not place. So the five best by stars come first, with all that are equal to the fifth.
- **`seats`**: a LIMIT or DISTINCT is split into two operators. The next chapter is about it.

```text
give reviews.id, reviews.posted, a2 as summary(body)
└ ask a2 = summary(reviews.body)
  └ take s1
    └ filter a1
      └ ask a1 = angry(reviews.body)
        └ seats s1: 5
          └ sort by reviews.posted DESC
            └ scan reviews
```

## 4. Seats

One row at a time, a LIMIT saves questions by itself: after the fifth row nobody asks for a sixth. With many questions out at once it is not that easy. How many rows may ask at the same time, if none of them should ask for nothing?

**Five, because five are wanted.** If five rows ask and three pass, all five answers were needed: nobody could know before which three. In place of the two that failed, two more rows may ask.

So `LIMIT 5` has five seats. A row takes one before it asks. If it passes, the seat is used up. If not, it gives the seat back, and the next row in line takes it. `DISTINCT` is the same with one seat for each value: of the reviews of one product, one asks at a time.

**Why this is exact.** Look at a row *m* that has just been given a seat. One row at a time, *m* would have been asked too, unless five rows before it pass. There are five seats, *m* has one of them, so at most four others are taken or held. If every row before *m* that can still pass is among those four, then fewer than five pass before *m*, and *m* has to ask.

The condition in the last sentence is the whole difficulty. It holds because of three rules:

1. Rows get their seats in the order of the rows.
2. If a row needs seats of two kinds, for example for `SELECT DISTINCT product … LIMIT 5`, it takes the one for the product first. A row that waits for it is *covered*: only one row of a product can pass, and the one that holds the product's seat has a seat of the limit too.
3. When a row fails and gives back both seats, the next one of the same product gets the product's seat before anybody else gets the limit's. In the scheduler: seats of the kind that rows take first are handed out first.

A question that comes before a seat would break rule 1, because answers arrive in any order. Chapter 7 says what happens then.

`firstQuestion` in `late.ts` decides how far down a seat reaches. A limit looks past filters, joins that find at most one row, distincts and other limits. A distinct does not look past a limit, because which rows that one lets through depends on all rows before it. If nothing can fail after the question, seats would be useless, and there are none.

## 5. One row

The plan says what happens to all rows. A program that can stop anywhere is easier to make from what happens to *one*. `lower.ts` puts operators that take one row at a time inside each other, and gets a function for each loop:

```text
list1(%0):
  %1 = get list1.reviews# of %0
  seat s1 ? seated(), full()
full:
  ret
seated:
  %2 = get reviews.body of %1
  %3 = ask angry(%2)
  br %3, yes(), no()
no:
  leave s1
  ret
yes:
  take s1
  %5 = ask summary(%2)
  %6 = get reviews.id of %1
  %7 = get reviews.posted of %1
  add result [%6, %7, %5]
  ret
main():
  each reviews → reviews()
  sort list1
  each list1 → list1() until s1 is full
  ret
```

A sort, a group and the right side of a join need all their rows. There the row is written down, and `main` starts another loop over what was written. A row is written down as row numbers and answers, never as columns. `body` is read from the table when it is needed.

This is still an ordinary program. `Machine` in `rows.ts` runs it, and every question is answered on the spot.

## 6. The cut

Now the function has to stop at `ask`. There are three usual ways. Generators and threads keep a stack for each row. Binaryen's Asyncify and this repository's [`packages/continuations`](../../../../../../packages/continuations/README.md) save a frame for every unfinished call, so that one computation can stop deep inside its calls and continue elsewhere. Here it is the other way round: many rows wait at the same time, and none of them is inside a call. So the third way is enough, which has no frame at all: **end the function there, and make a function of the rest.**

`cut.ts` does this with the IR. For each stop it asks which values are live across it. Those go into a line of the *ledger*. Then the function says what it waits for and where to go on, and returns:

```text
list1.1(%0):                                   list1.2(%0):
  %1 = load %0.1                                 %1 = answer %0
  %2 = get list1.reviews# of %1                  br %1, yes(), no()
  %3 = get reviews.body of %2                  no:
  request %0, angry(%3) then list1.2             leave s1
  ret                                            close %0
                                                 ret
                                               yes:
                                                 confirm %0, s1 then list1.3
                                                 ret
```

`%0` is the line. Constants and columns are not saved, because they can be read again from the row, so a line holds little more than a row number and the answers so far. `tk.std.liveness` finds the live values, and `assignSlots` from Mid gives values that are never needed at the same time the same slot.

There are four places where a row has to stop:

| In the first half | After the cut | The row goes on |
| --- | --- | --- |
| `ask` | `request … then f` | when the answer is there |
| `seat` | `stand … then f or g` | with `f` when it gets a seat, with `g` when all are used up |
| `take` of a limit | `confirm … then f` | when it is certain that it is among the first |
| `turn` | `wait … then f` | when every row before it has had this turn, or is out |

`g` is needed only for a row that holds other seats. They have to be given back.

`Machine` can run this half too. When no row can go on, it takes any of the open questions, at random in the tests.

## 7. The order of the rows

Answers come in any order, and the result must not depend on it. For the example this needs nothing: a line stands in the ledger in the place of its row, and `keep` marks it as part of the result.

Other operators look at the order. A DISTINCT takes the first row of each value. A sum of REAL numbers depends on the order in rounding. A seat has to be handed out in row order (chapter 4). If the row has asked before, others may have overtaken it, so it waits for its **turn**. A row can have several turns, one for each such operator. `inOrder` in `lower.ts` puts them there.

There is one case in which that is not enough. If a row has asked, then finds several matches in a join, and those ask again, one line would have to become several, in the middle of a ledger whose order is that of memory. Here the lowering writes the rows down and starts a new loop. The first loop then asks for all its rows, even if a LIMIT further up needs few of them. The program says so with `meta.eager`. In the random queries of chapter 12 that is about one in twenty.

## 8. The memory is the query

`layout.ts` has the map. Low addresses hold what never changes: texts, columns, literals. Then comes the header, a few words for each list, table and seat. Then the heap, which only grows:

```text
| texts | columns | header | rows, groups, lines, calls, answers, new texts →
                  ^                                                         ^
                  the paused query .........................................
```

A record never moves and is never freed. That is a waste for a long query, and it gives three things. A line that was made later has a higher address, so "comes before" is a comparison of two numbers. A saved query needs no translation of pointers, because it goes back to the address it came from. And saving is one copy.

It works because the program has no other state. `step(fuel)` runs until nothing can go on, and then returns. Between two calls nothing is on a stack or in a global. This is what the cut was for.

When a saved query is loaded, the engine puts the tables where they were and copies the bytes behind them. Calls that were out at that moment are queued again. A hash of the module and of the columns it reads makes sure that both are the same as before.

NULL is NaN for a number, 0 for a text and −1 for a boolean. A condition is kept as two bits, "it is true" and "it is false", and NULL is neither. Then AND and OR are two instructions, and a comparison with NULL needs no test at all, because every comparison with NaN is false.

## 9. The scheduler

`step` is `main`, turned into a loop that can be left and entered again. While any row waits it tries, in this order:

1. **ready**: a row whose answer is there.
2. **seats**: a row that stands for a seat that has become free. Kinds in the order in which rows take them, and in each kind the earliest row.
3. **turn**: the first row that has not had a turn, if that is what it waits for.
4. **sure**: a row that passed ahead of time, if it is certain now.
5. A **new row**, if there is a seat for it and not too many questions wait already.

It returns `FINISHED`, `MORE` if it has read as many rows as it was allowed to, or `WAITING`.

The order of the first two is not a matter of taste. A row whose answer is there may give back a seat, and rule 3 of chapter 4 needs the right row to get it before anybody asks whether a later row is certain.

Rows are handed on by the scheduler and never from inside another row. In an early version, giving back a seat resumed the next row directly. A query over a long table then went as deep as the table was long, and ran out of stack.

## 10. Looking ahead

With `lookAhead: 3`, a LIMIT 5 has eight seats. Now a row can pass although five rows before it may still pass too. It waits (`confirm`) until fewer than five rows before it have passed or are undecided. When the fifth is certain, all others are out, and their calls are aborted.

Two things here were wrong at first, and are easy to get wrong again:

- **How far to look can change while the query runs**, and a saved query can go on with another number. New rows go by the number as it is. Rows that are in the ledger go by the largest it has been in this loop (`H.most`). Otherwise a row that gives back a seat may leave the next one, which comes before rows that have a seat, without any.
- **A row can wait at one limit while it holds a seat of another.** It must be let through by the check for the one it waits at. The function that the line goes on with says which.

`'likely'` sets the number from what has happened so far. If one row in three has passed, five seats need about fifteen rows. Before anything is known, a function's `holds` counts like four rows.

## 11. The engine

`engine.ts` runs `step`, takes the calls that the program wants, and makes them: at most `atOnce` for each function, up to `batchSize` in each. When an answer arrives it is written into memory, and `step` runs again. A pause is nothing but making no new calls.

If a call fails, it goes back to the front of the queue and the query pauses. Everything else it knows stays. If a call belongs to rows that are out by now, it is aborted, or never made, and the program runs again at once, because there is room for new ones.

Work is cut into slices of eight milliseconds, so that a page stays alive while a million rows are read.

## 12. How it is checked

Every stage has something to be compared with:

```text
SQL text ──► plan ──► plan, after the passes ──► one row ──► cut ──► WebAssembly ──► engine
   │           │              │                     │          │           │             │
 SQLite    the reference:   the same rows,        the same rows and exactly the same   the same rows, with
           rows, and the    no more questions     questions, with answers in random    batches, pauses, saves
           questions of                           orders, and saved and loaded          and changing look-ahead
           one at a time                          at random moments
```

`test/check.ts` does this for one random query, and `npm run fuzz` for thousands.

**The random queries have to be hard in the right way.** The first generator had all of the language in it. It ran 11,000 queries without an error. Then reading `runtime.ts` for this document raised a question, "what if a query is saved while it looks ahead and goes on without?", and the answer was: wrong rows. The queries had asked three questions on average, and rarely were two rows in each other's way. A second generator, `contested`, makes tables of up to 60 rows and puts conditions that ask below limits and distincts, up to three inside each other. In its first 2,500 queries it found that error and four more:

- A row that got no seat for its DISTINCT kept the one of the LIMIT around it. So the result had too few rows.
- A DISTINCT above an inner LIMIT handed out seats in the order of the answers. So one question too many was asked, and the rows could come in another order.
- A row that waited at an inner limit was let through by the check for the outer one (chapter 10).
- After a loop that had looked ahead, the next one waited for calls that nobody wanted any more, and the query stopped with an error.

`scripts/03-mutants.ts` checks the tests in turn. It breaks one line at a time, in twenty ways that resemble these errors, and the tests have to notice each.

## 13. What it costs, and what it does not do

`scripts/01-compare.ts` compares the engine with SQLite and Squirreling on seven queries over 150 reviews. The diary has the numbers. The page made by `scripts/02-page.ts` shows them, and runs the engine in the browser.

A module for a query like the example is about 7 KB, and compiling it takes about a tenth of a second, most of it in the standard passes of Mid and in the back end. For a query that asks nothing and reads a few rows, an interpreter is faster.

The limits that matter:

- **Joins are not reordered.** With slow functions the best order depends on how many questions each would save, and there is no estimate of that yet.
- **A question below a join that finds several rows, with another above it,** asks for all rows of the first loop (chapter 7). A ledger ordered by keys instead of addresses would solve this.
- **Memory only grows.** A line stays after its row is out. For 100,000 rows that ask, that is 7 to 11 MB.
- **An answer is a fact.** The same question is asked once, and a model that answers differently the second time is never found out.

## 14. Where things are

| File | What is in it |
| --- | --- |
| `src/parser.ts`, `src/bind.ts` | text to syntax to plan; where questions go |
| `src/expr.ts`, `src/scalar.ts` | expressions; functions that cost nothing, with their meaning in JavaScript |
| `src/plan.ts` | the plan IR and its evaluator, which is the reference for everything after it |
| `src/late.ts` | the four passes |
| `src/rows.ts` | the rows IR, both halves, and `Machine`, which runs them |
| `src/lower.ts`, `src/cut.ts` | plan to rows; rows to functions that never wait |
| `src/layout.ts`, `src/code.ts` | addresses; a small language for writing Mid |
| `src/runtime.ts`, `src/mid.ts` | tables, sorts, seats, scheduler; the rows IR to Mid |
| `src/memory.ts`, `src/engine.ts` | tables in, rows out; calls, pause, save |
| `test/support.ts`, `test/check.ts` | random tables and queries; one query through every stage |
