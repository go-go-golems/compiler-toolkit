---
Title: Diary
Ticket: CTK-DATALOG-003
Status: active
Topics:
    - frontend
    - backend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: 'The experiments behind the design of negation and best values, two real mistakes in the prototype, and what the tests missed at first.'
LastUpdated: 2026-12-24T02:15:00.073353324-05:00
WhatFor: 'Checking how a decision was reached'
WhenToUse: 'When a number or decision in the guide is in doubt'
---

# Diary

Steps are in the order of the work. This part covers the design (step 1 of the [brief](../sources/01-brief.md)). No file in `apps/`, `packages/` or `.gate.d/` was changed. Steps 1 to 3 were written down after step 4, from the scripts, their output and the session's record.

Paths begin at the root of the repository. `T` is `ttmp/2026/12/24/CTK-DATALOG-003--datalog-negation-and-best-values`. Scripts ran as `batch node --conditions=ctk-source $T/scripts/<name>`. Times are from a laptop with other work running, so they are rough.

## Step 1: Read the parent's work and look for defects in the trials

The ticket joins D3 (negation) and D4 (best values). Both have a trial by the author of the parent guide. The brief says that its results are claims, so I looked for programs that its own comparisons do not contain, before designing anything.

### Prompt Context
**User prompt (verbatim):** "Create and fill out new tickets as you progress and check them off in the parent ticket." For the guide: "for each Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical."
**Assistant interpretation:** The coordinator gave this ticket to me with a brief. Now: the guide with its measurements and prototypes. The source code waits for the review.
**Inferred user intent:** A design that a newcomer can build from, with evidence behind each decision.
**Commit (code):** 1206804 — "CTK-DATALOG-003: a prototype of negation and best values, and scripts that compare and measure it" (steps 1 to 4)

### What I did
- Read `apps/datalog/src`, `apps/sqlite/src/{index,lower,sql}.ts`, `apps/hm/examples/allocate.ts`, D3 and D4 in the parent's `reference/01-work-packages.md`, Sections 7 and 17 of the parent guide, the trial patches 0002, 0004 and 0005, and `logic/textbook/lib/15.js`.
- `01-trial-defects.ts` with nine probes, in the worktree `logic-trials` → `sources/02-trial-defects.txt`

### What worked
- All nine probes found something. The worst: a batch with a symbol in a sum throws in the middle, leaves its edges in the database, and the next batch gives a wrong result without an error.

### What didn't work
- Probe 9 first failed with `ERR_MODULE_NOT_FOUND …/logic-trials/packages/run/src/index.ts`. The entry is `packages/run/src/runtime.ts`.

### What I learned
- The trial's `has` answers two questions: "exactly this row?" for `not`, and "anything new?" for a rule's result. For a best relation the answers differ.
- In the trial a replaced row dies at once. So the work of a round depends on the order of its rows, and 163 of 300 random graphs have different match counts in the two engines.
- The trial's Mid version relies on `seed` functions, which phase 1 removed.

### What warrants a second pair of eyes
- The list of defects in the guide's Section 22. The author sees some of them as known gaps.

### Code review instructions
- `sources/02-trial-defects.txt`, then the probe in the script.

## Step 2: A prototype of both features

I copied `apps/datalog/src` to `scripts/prototype/` and changed it there, so that `diff -r apps/datalog/src $T/scripts/prototype` shows the design. The database came first, linear memory second.

### Prompt Context
See step 1.

### What I did
- The language and the refusals: `parser.ts`, `resolve.ts`, `components.ts`, `plan.ts`.
- The database: `relation.ts`, `execute.ts`, `incremental.ts`. A batch that fails is undone.
- Linear memory: `mid.ts`, `linear.ts`, `constants.ts`. Questions: `demand.ts`.
- Type check: `npx tsc --noEmit --strict --target es2022 --module nodenext --allowImportingTsExtensions --skipLibCheck --customConditions ctk-source --erasableSyntaxOnly --noUnusedLocals $T/scripts/prototype/{index,demand,mid}.ts`

### Why
- A fifth mark `base` and one word per row for its heir serve both features. Old rows stay untouched, so snapshots and recovery work as in phase 1.

### What worked
- A group starts again without `seed` functions: its inputs are declared new for a moment, and the ordinary `insert` variants compute it.

### What didn't work
- The first run stopped with `TkError: verify-ssa: update: 4 problems / round36 has no terminator …`. I made the labels of the round loop for groups without rounds, too.

### What was tricky to build
- A row that is replaced during a round must stay visible until the round is over. The test "has an heir below `hi`" does it, also for the old view.

### What warrants a second pair of eyes
- The invariants in the guide's Section 12.

### Code review instructions
- `insert`, `settle` and `update` in `scripts/prototype/mid.ts`; `changes` and `#materialize` in `scripts/prototype/linear.ts`.

## Step 3: Random programs, and two real mistakes that they did not find

`02-random.ts` compares four databases and the textbook's evaluator. It passed for more than 1,000 programs. Then I read the generated `update` again for the guide and found a mistake, and a second one in the check for programs that never end.

### Prompt Context
See step 1.

### What I did
- `random-programs.ts`, `02-random.ts`: rows, changes, sizes, matches, snapshots, questions, removals.
- `10-directed.ts`: refusals, failures, limits of integers, and both mistakes below.
- `08-endless-random.ts`: is "improves without end" said exactly when it is true?

### What worked
- After the repairs, both engines agree with a naive evaluation about which random groups never end.

### What didn't work
- **`settle` was skipped for a whole group if its first relation had been empty.** `p(X) :- q(X), p(X). p(X) :- g(X), not c(X). q(X) :- p(X), f(X). r(X) :- p(X).` with `g(a)` and then `c(a)`: linear memory kept `r(a)`. The test compared `base` with `was` for the first relation only, and the base of an empty relation does not move. Now it asks for any relation of the group.
- **Some endless programs were not noticed.** `m(X,min(V + -1)) :- m(X,W), n(X,V). n(X,min(V + -1)) :- n(X,W), m(X,V).` ran until `timeout 10` stopped it (exit 124), in both engines. The origin was always the pivot, with a flag whether its value was used. Here it never is, although the other goal's value is. Now the origin is a row whose value is in the sum.
- One of the first three runs with 400 programs failed: a sum became too large for linear memory before the first check, so the message was "a sum is too large" instead of "without end". The host now follows the origins before it says "too large".
- The reference of `08-endless-random.ts` was wrong at first: it allowed as many rounds as there are keys and called a program endless that ends. Where a value is ignored, a second path can follow. The limit is now twice the number of keys.

### What I learned
- With origins that are always rows whose value was used, no flag is needed, and the argument in the guide's Section 6 has two short directions. The first version had neither.

### What warrants a second pair of eyes
- The two statements in the guide's Section 6. They replace any limit on the number of rounds.

### Code review instructions
- `passes` in `scripts/prototype/plan.ts`, `circle` in `execute.ts`, `#endless` in `linear.ts`.

## Step 4: Planted mistakes, and a better generator

Two mistakes had passed the random programs, so I planted more to see what else passes. Of the first 18, the tests did not notice eight. I stopped reading there and improved the tests.

### Prompt Context
See step 1.

### What I did
- `12-mistakes.py`: one change in a copy of the prototype, then three scripts → `sources/13-mistakes.txt`
- Changed the generator: a program has no, some or much negation; most best relations get rules that walk along weighted edges; negated goals prefer derived relations; rules with negated goals only.
- `08-endless-random.ts` got long graphs with negative weights and no circle.

### What worked
- All 45 mistakes of the last run are noticed. The prototype itself passes, also with the first check after 2 rounds instead of 64.

### What didn't work
- In the next run some mistakes were "noticed" with `does not end`, because three jobs ran at the same time with a limit of 45 seconds. With 150 seconds, five of these were not noticed. Two more had failed only because the change was no valid program (a syntax error, and `verify-ssa`), and one of them was not noticed after I repaired the change. The generator had to get better again.

### What I learned
- Two planted mistakes were none, and showed code that is not needed: storing the origin of a row that is improved in place, and not advancing the inputs again after a pause. Both are gone from the prototype.
- A third one, new instances before every batch, changes only the time. It needs a test that counts instances.

### What was tricky to build
- Nearly every group in the first random programs negated something, so it started again in any case and hid mistakes in ordinary updates.

### What should be done in the future
- The generator goes into `apps/datalog/test/random.ts` in step 2, with the counts that show what it reaches.

### Code review instructions
- `sources/13-mistakes.txt`; every line needs a script name behind it.

## Step 5: What updates cost, and dead rows

The brief asks how often a group starts again and whether dead rows need compaction now. I measured both with the prototype. The answer to the second question changed the design: waiting until a relation is full is not enough.

### Prompt Context
See step 1.
**Commit (code):** 1206804 for the first scripts; `13-variants.ts` comes with the commit of the guide

### What I did
- `03-start-again.ts`, `04-best-values.ts`, `05-dead-rows.ts`, `06-endless.ts`, `13-variants.ts` → `sources/04` to `07` and `14`
- `02-random.ts` with seeds 1 to 3 and 350 programs each → `sources/03-random.txt`
- `08-endless-random.ts` with seeds 1 to 3 and 1,000 groups each → `sources/09-endless-random.txt`

### What worked
- In the random programs 2,852 of 8,036 group runs started again (35%). Of the 2,059 that had rows before, 1,514 found the same rows, so `settle` is worth its place.
- A limit of 65,536 dead rows keeps a scan at 69 µs after 1,000 batches that improve everything. Without it, the scan takes 1,105 µs.

### What didn't work
- I started three measuring commands together by mistake, so the first timings overlapped. I ran the timed scripts again, one after another. Another agent's job was still running, so the times in `sources/` are rough: `uptime` showed a load of 4.0 before and 5.9 after.
- `02-random.ts` with seed 2 stopped with `Error: the min improves without end, each time around n(c,c) -> n(c,c)`. It was a mistake in the script. It opens each program once without facts, and there a negated goal no longer held the circle back. The script now counts and skips such a program (1 of 1,050) and the three seeds ran again.

### What I learned
- Origins cost no time that I can measure: 165 and 166 ms for all pairs, 147 and 157 ms with two recursive goals.

### What warrants a second pair of eyes
- The constant 65,536 (the guide's Section 21, question 2).

### Code review instructions
- `sources/06-dead-rows.txt`, then `SPARE` in `scripts/prototype/linear.ts`.

## Step 6: Programs without the new features, and the other apps

A program that uses neither feature must not pay, and the two other users of the app must not break. The first holds. `apps/sqlite` would give wrong answers without an error.

### Prompt Context
See step 1.
**Commit (code):** with the commit of the guide

### What I did
- `11-unchanged.ts 1 300` → `sources/12-unchanged.txt`
- `07-in-the-app.sh` copies the repository's packages and apps, puts the prototype in place of `apps/datalog/src`, and runs the tests of three apps → `sources/08-in-the-app.txt`
- `07-sqlite.ts` gives two programs with the new features to `apps/sqlite`.

### What worked
- 303 programs: the same plans, rows and matches. Only `begin` and `update` have other operations.
- `apps/hm` 33 of 33, `apps/sqlite` 21 of 21, `apps/datalog` 38 of 40.

### What didn't work
- The two tests of `apps/datalog` that fail are expected. One reads `added` in the report, which becomes `dead`. The other counts that a module is built again after a failed batch, which is not necessary any more. Both have to change in step 2 of the ticket, for the reasons in the guide's Section 16.
- The SQLite tests failed at first in the copy with `SQLite's source is not here. Run: npm run sqlite:fetch`. `CTK_THIRD_PARTY` now points to the shared folder.
- `07-sqlite.ts` first printed a `TypeError: Cannot read properties of undefined (reading '_fns')` for `lower`. That was my script, not the app. The last part of `sources/08-in-the-app.txt` comes from a second run of the repaired script alone, in the same copy.

### What I learned
- `toSql` turns `not closed(X)` into a join with `closed`, which is the opposite. `lower` ignores the goal.
- `11-unchanged.ts` found a `global.get` that nobody used in views of ordinary relations. It is gone.

### What warrants a second pair of eyes
- Refusing both features in `apps/sqlite`, instead of supporting them.

### Code review instructions
- `sources/08-in-the-app.txt` and `sources/12-unchanged.txt`.

## Step 7: Write the guide

One guide for both packages, in the form of the guide of CTK-DATALOG-002. Each number comes from a file in `sources/`, and Section 23 says from which one.

### Prompt Context
See step 1.
**Commit (code):** the commit that adds the guide

### What I did
- `design-doc/01-datalog-negation-and-best-values-design-and-implementation-guide.md`, `index.md`, `tasks.md`, `changelog.md`
- Checked that no line in a code block is longer than 90 columns, and that no placeholder is left.
- Read the assembled guide once from start to end against `sources/`.

### What worked
- Writing `update` and its invariants in words led to the first mistake of step 3.

### What didn't work
- While I filled in the numbers, I wrote that "more than 1,300" random programs had missed the mistake in `settle`. The record says 1,121 (seeds 11 to 13). The guide now says "more than 1,100".

### What warrants a second pair of eyes
- Section 5 (what is accepted), Section 6 (what ends a program) and Section 12 (what must hold).

### What should be done in the future
- The review, with the four questions in Section 21. Then step 2 of the brief, in the order of Section 18.

### Code review instructions
- Read Sections 1, 9 and 10 first. `diff -r apps/datalog/src $T/scripts/prototype` shows the code.
