---
Title: Diary
Ticket: CTK-ASK-001
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/ask/test/check.ts
      Note: one random query through every stage, and in the engine
ExternalSources: []
Summary: "How apps/ask was built, what went wrong on the way, and what was measured."
LastUpdated: 2026-12-23T20:35:50-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## Step 1: Decide what the engine is

The request was the eighth of a list of ideas around WebAssembly, compiler IRs and databases. I read the toolkit's guide and design, `apps/query`, `apps/datalog`, Mid and the WebAssembly back end, the owner's two earlier pages about Datalog inside SQLite, and the paper and source of Squirreling.

### Prompt Context

**User prompt (verbatim, but for two links to pages that are not public)**

> Build 8. Use github.com/go-go-golems/compiler-toolkit, and look at [a handout about Datalog inside SQLite] and [a page about it]

with idea 8 being

> SQL engine for slow LLM functions. Squirreling evaluates costly cells only when a later operator needs them, and claims over 300× against DuckDB-Wasm on some filtered queries. Build: a compiled engine that can pause mid-query.

**Assistant interpretation** A new workspace that compiles SQL with slow functions to WebAssembly, and a page on which it can be watched.

**Inferred user intent** See what the toolkit is good for when the program has to stop, and have something that can be used and shown.

### What I did

- Made a branch at b09a630 and the workspace `apps/ask`. The first result was a patch, and nothing was committed.
- Decided on two IRs of its own, the plan and "what happens to one row", and Mid from there on.

### What I learned

- Squirreling 0.17.17 asks as late as possible while rows stream. Below a sort, a DISTINCT or an aggregate it evaluates a slow WHERE for one row after the other. That gap is what a planner can close.
- Pausing needs no trick if the program has nothing on the stack. So the pause became a property of the IR (the cut) and not of the runtime.

## Step 2: From SQL to a plan that asks late

### What I did

- `parser.ts`, `bind.ts`, `plan.ts` with an evaluator that runs one row at a time, and the passes in `late.ts`.
- Random queries against `node:sqlite` from the start.

### What didn't work

- Constants of a derived table under a LEFT JOIN stayed what they were where there was no match. They have to be NULL. The join now has a `mark` column, and such an output is a CASE on it.
- `node:sqlite` treats a number that a JavaScript function returns as a REAL, so `urgency(body) / 2` differed. The helper returns BigInt for INTEGER.
- REAL to text differs between versions of SQLite. The engine writes the shortest digits that give the same number back, and the tests avoid the cases in which versions differ.
- SQLite reads a number that a subquery provides in ORDER BY as the number of a column, and refuses it with "term out of range". Such queries are not compared.

### What warrants a second pair of eyes

- `Stream.read`: the conditions under which an answer does not matter, for OR, CASE and COALESCE with NULL.

## Step 3: One row, and the cut

### What I did

- `rows.ts` with both halves of the IR and a `Machine` that runs them in JavaScript, `lower.ts`, `cut.ts`.

### What didn't work

- `demand` gave each side of a join the other side's columns. They are split by `gives` now.
- A second `settle` lost the seats that a row held. A row can have several turns instead, and a new loop starts only where a row that has asked becomes several that ask again.
- With LIMIT 0 the loops below still asked. They are not run any more.
- Handing a freed seat to the next row from inside `leave` recursed once for each row. The scheduler hands out seats now, and `leave` only says that there is one.

### What was tricky to build

- Seats of two kinds. The one for the DISTINCT value has to be taken before the one of the LIMIT, and has to be handed on first.

## Step 4: Mid, WebAssembly, engine

### What I did

- `layout.ts`, `code.ts` (variables, IF and loops over MidControl and SsaBuilder), `runtime.ts`, `mid.ts`, `memory.ts`, `engine.ts`.

### What didn't work

- `wasmBinary` changes the IR it is given. The graph clones it first.
- `call` needs `ty: ''` for a function without a result. And an address ANDed with 0 or 1 is not a condition: `ne 0` first.
- A DISTINCT above a join took its key from a column that only the join provides. A seat is placed only where its key is known (`columnsOf`).
- `sure` cleared the note that something had changed before the second kind of seat had looked. It is cleared once, after all have.
- Every operator that a rewrite rule moved got the place of the sort in the SQL text, so the page highlighted the wrong lines. `as(b, v)` in `late.ts` keeps each one's own.

## Step 5: The page

`scripts/02-page.ts` strips the types from the sources and bundles the toolkit, so the page runs these very files. It starts with a query that ran in Node until nine answers were there.

### What didn't work

- A query that was saved in the browser could not go on after the reader had added rows of their own: the hash covered every table of the database. Now it covers those the query reads.
- Restoring a query saved it again under another label, and starting over showed "Saved in this browser". A run that nobody listens to any more now stops without a word.

## Step 6: The tests were too gentle

At this point 11,065 random queries had gone through every stage without an error. While reading `runtime.ts` again for the design document, I asked what happens if a query is saved while it looks ahead, and goes on without. It gave wrong rows.

### What I did

- Let the look-ahead change at random during a run. In 2,000 of the old random queries, 4 failed. They asked three questions on average, so rows were rarely in each other's way.
- Wrote `contested`: larger tables, slow conditions below limits and distincts, up to three inside each other, joins that find several rows. 11 of the first 500 seeds failed.
- Wrote `checkRun`, which runs the queries in the engine with batches, pauses, saves and other numbers for looking ahead.
- Wrote `scripts/03-mutants.ts`. It breaks the engine in twenty ways.

### What was wrong

1. Rows with a seat that was given while looking ahead were taken for certain once nobody looked ahead. `confirm` and `sure` go by `H.most`, the largest look-ahead of this loop.
2. A row that got no seat for its DISTINCT kept the seat of the LIMIT around it. `stand` has a second function now, for a row that gets none.
3. A DISTINCT above an inner LIMIT handed out seats in the order of the answers. Rows wait for their turn before it.
4. With two limits inside each other, a row that waited to be certain at the inner one was let through by the check for the outer one. The check compares the function that the line goes on with.
5. After a loop that had looked ahead, the next one could not begin, because calls that nobody wanted any more filled the window. The engine drops them and runs the program again.

While measuring memory for the design, a `count(*)` over 100,000 rows that ask took six seconds of work, while the random queries ran beside it. After every answer the engine looked through all calls that wait to be made. It looks at new ones now, and at all of them only when a limit is full or a loop is over. That made it 0.6 seconds on the same busy machine, and 0.2 on an idle one.

Two smaller ones came from the same runs and from reading: `ORDER BY 2.0` is a constant and not the second column, and LIKE ignores the case of ASCII letters only.

### What I learned

- The number of random queries says little. What matters is how often two rows of one query want the same thing.
- Compiling takes most of the time of a random test, so each program now runs 24 times with answers in other orders, for hardly more time.
- The mutants showed which rules no test needed. In the first run five of the first eleven were missed, four of them about who gets a seat. Two are noticed now because each program runs more often. The other three have a small test of their own.

### What warrants a second pair of eyes

- Chapter 4 of the design says why no question is asked too many. The argument is written for limits and distincts in one loop. The random tests cover three inside each other.

### What should be done in the future

- `npm run fuzz -w apps/ask` with new seeds after any change to `lower.ts`, `cut.ts`, `runtime.ts` or `mid.ts`.

### Code review instructions

- Start with `explain()` and the four stages of the example in the README. Then `late.ts`, `cut.ts`, and `runtime.ts` from "seats" on.

## Step 7: Measurements

All on a cloud machine with two x86-64 cores, Node 22.24.0, SQLite 3.54.1 and Squirreling 0.17.17.

### Questions and time

`scripts/01-compare.ts` over the 150 reviews of `examples/shop.ts`. A call takes 0.4 to 2.2 seconds, depending on the function and the text. The pauses were ten times shorter, and the times are scaled back. All of them gave the same rows. This engine had at most eight calls of a function out at once.

| Query | SQLite | Squirreling | this | this, `likely` | this, 8 ahead |
| --- | --- | --- | --- | --- | --- |
| the five newest angry reviews, summed up | 189 in 149.2 s | 155 in 105.5 s | 22 in 8.3 s | 25 in 3.3 s | 33 in 3.3 s |
| products that make people angry | 150 in 104.1 s | 150 in 104.0 s | 32 in 4.2 s | 32 in 4.2 s | 32 in 4.2 s |
| the five worst reviews, most urgent first | 150 in 120.0 s | 150 in 26.4 s | 27 in 3.3 s | 27 in 3.3 s | 27 in 3.2 s |
| the latest angry review of each product | 150 in 104.1 s | 150 in 104.0 s | 32 in 4.6 s | 32 in 4.6 s | 32 in 4.6 s |
| angry reviews of kitchen things | 163 in 115.7 s | 153 in 105.3 s | 14 in 5.2 s | 21 in 2.8 s | 22 in 2.4 s |
| three angry ones about delivery, with an answer | 75 in 54.1 s | 120 in 10.0 s | 37 in 11.6 s | 64 in 4.4 s | 52 in 4.5 s |
| what bad reviews are about | 55 in 40.2 s | 55 in 1.1 s | 55 in 5.2 s | 55 in 5.2 s | 55 in 5.2 s |

- Two rows are not in favour of this engine. In the last one every row has to be asked about, and Squirreling has 55 calls out at once. With `atOnce: 256` this engine also takes 1.1 s. For the one about delivery Squirreling asks 120 questions and is faster than 37 without looking ahead.
- The program itself works for one to two milliseconds in each of them. A finished query is 1.9 to 9.4 KB.

### Random queries

| | seeds | queries | refused | also in SQLite | questions before and after the passes | saved and moved | wrong |
| --- | --- | --- | --- | --- | --- | --- | --- |
| every stage, and the engine | 100001 to 109000 | 8,673 | 327 | 3,576 | 123,760 → 96,780 | 10,139 times | 0 |
| the engine once more, after its last change | 100001 to 109000 | 8,673 | 327 | | | 10,111 times | 0 |

- 420 of the 8,673 queries have a loop that asks for all its rows before the next one starts.
- `scripts/03-mutants.ts`: 20 of 20 broken copies were noticed.

### Many rows

- 100,000 rows that ask, with answers at once in batches of 100: 0.2 s of work for `count(*)`, and 7.4 MB when it is over. With `ORDER BY` and `LIMIT 500`, 0.2 s and 10.6 MB.

## Step 8: The pull request

### Prompt Context

**User prompt (verbatim)**

> create PR

### What I did

- `main` had moved to 1c3b9de in the meantime, with `packages/continuations` and changes in `packages/mid`. I put the patch on a new branch from there. Only `tools/gate/test/fixtures/plans.json` was in conflict. I took it from `main` and wrote it again with `npm run plans:update -w tools/gate`: additions only.
- Compared `cut.ts` with `packages/continuations`. That package stops one computation inside its calls and saves a frame for each. Here many rows wait at once and none is inside a call. Chapter 6 of the design says so now.

### What was run on 1c3b9de

- `npm run gate -- checkpoint --base origin/main --suites test/apps/ask,typecheck/apps/ask,test/tools/gate,typecheck/tools/gate --here`: PASS, 37 items on x86-64, with file access enforced.
- `npm run fuzz -w apps/ask` with seeds 200001 to 202000: 1,939 queries, 781 of them also in SQLite, saved and moved 2,162 times, 0 wrong.

### Main moved once more

While I pushed, #132 landed with `apps/sqlite`, which adds itself to the same lists. I merged `main` at 71d5b38 as 0643d54. `README.md` was in conflict, and both rows stay. No package changed. The same checkpoint passed on the merge, again with 37 items.

### What was not run

- Nothing on AArch64, because uu and bling cannot be reached from here. The whole `checkpoint` plan has 109 items, since a new workspace changes the list of workspaces. This change has no code outside `apps/ask`.
