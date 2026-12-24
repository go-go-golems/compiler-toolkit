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
Summary: 'The experiments behind the design of negation and best values, the build in ten steps, three real mistakes in the prototype, and what the tests missed at first.'
LastUpdated: 2026-12-24T02:15:00.073353324-05:00
WhatFor: 'Checking how a decision was reached'
WhenToUse: 'When a number or decision in the guide is in doubt'
---

# Diary

Steps are in the order of the work. Steps 1 to 7 cover the design (step 1 of the [brief](../sources/01-brief.md)). They changed no file in `apps/`, `packages/` or `.gate.d/`. The code follows from step 8 on. Steps 1 to 3 were written down after step 4, from the scripts, their output and the session's record.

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

# Building it

From here on, step 2 of the brief: the code in `apps/datalog`. `S` is the session's scratch folder; what matters from it is in `sources/`. Steps 8 to 14 were written down after the first complete version, from the commits, the outputs and the session's record.

## Step 8: The review, and the comparison before the code

The design was accepted with one defect. I began with the random programs and the reference, so that every later step had something to be compared with.

### Prompt Context
**User prompt (verbatim, from the coordinator):** "The design of CTK-DATALOG-003 is accepted: build it (step 2 of the brief), D3 first, then D4, in the steps of Section 18. **Your four questions:** yes to all of your proposals. `added` is replaced by `dead`, the limit of 65,536 is a constant without an option, `apps/sqlite` only refuses, and the difference for large integers is documented (README, too). **What I checked.** I wrote a naive evaluator and a generator of my own, which share nothing with the app, the textbook or your generator, and ran them on your prototype: 1,681 random programs, 9,712 batches (a third of the programs with removals), 243 endless and 79 with a symbol in a sum, 72,000 old snapshots read at the end. No difference, and no valid program refused. I also went through the argument of Section 6 and agree with it. **One defect found:** a best relation without key columns, `p(min(C)) :- s(X, C).`, works in the database, but `lower` makes an invalid module: `verify-ssa: insert p: … %21 (i32.add) in other6 uses %1, which does not dominate it`. In `search`, no column leads to the block `other`. Your generator never makes such a relation. Please fix it, add the shape to the generator, and give it a directed test. I added it to the guide as T14, with a sentence in Section 5. […] **While building** - Measure again what you cite in the README and the guide with the finished code, and correct the guide where the code differs from it. - Plant the mistakes again in the finished code, as you did for D2. - Name the scripts for timings that should run on uu; I send those requests. - When it is finished, report back before you write the vault report. I review the code first."
**Assistant interpretation:** Build in the ten steps of Section 18, with a commit for each. Treat the prototype as a sketch and not as code to copy.
**Inferred user intent:** Two finished packages whose tests would notice a mistake, and a guide that describes the code as it is.
**Commit (code):** 1587ecc — "datalog: random programs beside the textbook's evaluator, and a generator that can negate and keep best values"

### What I did
- `test/random.ts`: `not` and best values as options of the generator, off until the compiler has them. `test/reference.ts`: `Strata.evaluate` of the textbook.

### What warrants a second pair of eyes
- `reference.ts` translates `not` to `\+` and a text to a symbol that begins with `text_`.

### Code review instructions
- `apps/datalog/test/random.ts`, `reference.ts`, `updates.ts`.

## Step 9: D3 in the compiler, the database and in questions

Three small commits. A negated goal is a test behind the first step that knows its variables. In the database, a change of a negated relation is one more reason to compute a group again.

### Prompt Context
See step 8.
**Commit (code):** f6d3d05, c63938a, 99cf26b (steps 2 to 4 of Section 18)

### What I did
- `parser.ts`, `resolve.ts`, `components.ts`, `plan.ts`, then `execute.ts` and `incremental.ts`, then `demand.ts`. `test/negation.test.ts` has the messages and the modes of the example.

### What was tricky to build
- `body` keeps the order of the text and `occurrence` its positions, but the plain goals have to be bound before the negated ones.

### Code review instructions
- `Plan.absent` and `JoinStep.absent` in `src/plan.ts`, and `free` in `src/execute.ts`.

## Step 10: D3 in linear memory

This is where a group leaves its rows behind and starts again. The first evaluation became a special case of it, which the prototype did not have.

### Prompt Context
See step 8.
**Commit (code):** 18aa3c6 (step 5)

### What I did
- `base`, `heirs`, `has`, `settle` in `mid.ts`; `Extent`, `valid`, `changes` and `dead` in `linear.ts`.
- `compare` with seeds 101 and 102 and `{ not: true }`: 600 programs, 2,400 batches, 48,000 snapshots, no difference.
- `14-mistakes-in-the-app.py`, first version, 26 mistakes in the finished D3.

### What worked
- `FIRST` as a reason to start again replaces the special treatment of `seed` rules in the first evaluation.
- `begin` writes down how many rows are valid (`size`). `settle` compares two numbers and does not have to count.

### What didn't work
- Seven of the 26 were not noticed. Three were about dead rows, which had no test yet (T11). *Dead rows are copied* cannot happen without best values, because a restart leaves only a range behind. *Rules with only negated goals run once* was planted so that it changed nothing. Two were in `demand.ts`, see step 12. *Ask rules test negated goals too early* is no mistake, because the plan never tests a goal with an unknown variable.
- `c.cold()` does not come back to the block in which it was called, and marks only labels that are made inside. `Emit.rarely(when, body)` does what I wanted.

### What I learned
- `wasmBinary` clones the module itself, so `start` clones only when a plan is given. The tests became about a third faster.

### Code review instructions
- `update`, `settle` and `begin` in `src/mid.ts`; `#materialize` in `src/linear.ts`.

## Step 11: D4 in the compiler and in the database

### Prompt Context
See step 8.
**Commit (code):** d09edb9 (step 6), d1c617c (step 7)

### What I did
- `min(…)` and `max(…)` in heads, sums, `steady`, `improves`, `passes`; words 2n + 1. `holder` and `covers` in `relation.ts`, the undo list in `incremental.ts`, and `origins.ts` for the check, which both executors use.
- `maintain(31, 150, { not, best })`: 539 batches, 6 programs refused, 5 endless, 17 failed batches, 46 improved.

### What didn't work
- One expected message in `best.test.ts` was wrong, not the code: `a rule of p takes the min of the value, while the max of q can still change`.

### What warrants a second pair of eyes
- The undo list. Each entry is written down before the change that it undoes.

### Code review instructions
- `src/origins.ts`, and `#materialize` in `src/incremental.ts`.

## Step 12: D4 in linear memory, and a stronger generator

### Prompt Context
See step 8.
**Commit (code):** 917d8d9 (step 8)

### What I did
- Heirs of better values, replacing in place, sums with 64 bits, faults, origins and pauses, new instances for dead rows.
- T14: a relation without key columns has no block `other`, and no way back to the loop in `search`. The generator makes such relations now, and `best.test.ts` has a directed test.
- `test/endless.ts`: random groups with weights of any sign beside a naive evaluation. `endless(41, 120)`: 35 endless, 1,218 rows.
- The coordinator's `06-naive-negation-best.mjs apps/datalog/src SEED 60` with seeds 71, 72 and 73 at the same time, without `keyed`: 624 programs, 3,604 batches, 114 endless, 19 with a symbol, 7 too large, 28,420 snapshots, 0 refused, no difference.

### What didn't work
- My naive evaluation began with `before = ''`, which is also the text of an empty group. It ended too early. `before` is `undefined` at first now.
- The generator made a negated relation that reads another derived one in 12 of 300 programs. So nobody noticed `whole.add(…)` instead of `include(…)` in `demand.ts`. Programs with `not` have five derived relations now, and 55 of 300 have this shape. `demand.test.ts` also has a directed case.
- Programs with best values can be endless although no weight has the wrong sign, because two changing values can be added. `compare` and `questions` accept this in the first evaluation.

### What I learned
- The coordinator asked whether the generator negates often enough the row that another goal has read. *Settle does not compare best values* is noticed by the random batches with best values and by a directed test.

### Code review instructions
- `insert`, `search` and `update` in `src/mid.ts`. `#failure` and `#endless` in `src/linear.ts`.

## Step 13: The other app, the README and an example

### Prompt Context
See step 8.
**Commit (code):** 13c1ecc (step 9), 313a3b7 (step 10)

### What I did
- `notPositive` in `apps/sqlite/src/lower.ts`, used by `lower` and `toSql`, with a test (T13).
- README: the language, what is refused, what an update costs, endless programs, dead rows, large integers. `examples/distances.ts` runs the same batches in both databases.
- I ran all `js` blocks of the README as one module. All results are as the comments say.
- `.gate.d/10-suites-packages.ts` and `npm run plans:update -w tools/gate`. The planner's 33 tests pass.

### Code review instructions
- `node --conditions=ctk-source examples/distances.ts` in `apps/datalog`.

## Step 14: A program that ends was refused

I ran the comparisons of the design step again with the finished code, one of them with a larger number than before. `08-endless-random.ts` stopped with an error for a graph that has a shortest distance for every node. This was a mistake of the design, and it was in the prototype as well.

### Prompt Context
See step 8. The step comes from "Measure again what you cite in the README and the guide with the finished code".
**Commit (code):** 9279e87 — "datalog: a best value improved in place takes the origin of the better one"

### What I did
- `15-with-the-finished-code.py 10-directed.ts 08-endless-random.ts`, which puts `apps/datalog/src` in the place of the prototype.
- The second half of `08` alone, with 60 graphs for each of the seeds 1, 2, 3, on the prototype and on the finished code. Both failed for seeds 1 and 3, with the same messages.
- The fix is one store in `insert`. Afterwards 300 graphs (seeds 1 to 5) passed, with 204 to 230 rounds.

### What didn't work
- The error was `the min improves without end, each time around m(n175) -> n(n176) -> m(n21) -> … 29 more -> m(n175)`. The circle does not exist in the graph with a sum below 0.
- The guide said that a row improved in place may keep its first origin, because that value was better than the last version's, too. And it listed "leaving out the origin of a row that is improved in place" as a planted mistake that is none, because no test had noticed it. The argument of Section 6 needs a line in which each value was made from the next. With the old origin this is not so.
- My first new test, a line of 60 nodes in front of a small random graph, found the mistake in 1 of 100 graphs. I threw it away.
- `npm run fuzz` with the new features failed in the textbook: `J+-3 needs numbers, but one value is x`. In both programs that I looked at, a negated goal excludes the row with the symbol. The textbook computes the sum before it tests negated goals. The app computes it when all goals hold. `reference` returns `undefined` in this case, and `maintain` counts it (`not in the textbook`).

### What I learned
- A line of code that no test needs is either superfluous or untested. An argument has to decide which, and mine was wrong.
- The origins can be tested directly. In the memory, each value has to be the sum of its origin's value and the weight of an edge. 40 of 60 small graphs show the mistake that way.

### What warrants a second pair of eyes
- Section 10 of the guide, "Origins in linear memory", and the test `random graphs: each value is the sum of the value it comes from and a weight`.

### Code review instructions
- `git show 9279e87 -- apps/datalog/src/mid.ts`, then `origins` in `test/endless.ts`.

## Step 15: The mistakes planted again, and a test that tested nothing

All planted mistakes went into the finished code once more, now 70 of them, and the script says separately what the random programs and the directed tests notice. This showed that one directed test had never looked at linear memory.

### Prompt Context
See step 8. "Plant the mistakes again in the finished code, as you did for D2."
**Commit (code):** afa0c63, and "datalog: tests of pauses in updates, circles in linear memory, and room for a relation with few dead rows"

### What I did
- `14-mistakes-in-the-app.py`, which takes the app from a commit, plants one change in a copy, and runs the tests twice: only the random ones, and all others.
- `shortest` in `test/endless.ts`: all distances of random graphs beside three loops, with negative weights, through batches that add edges, and then ones that also remove some. D4's "Done when" asks for this, and the guide had promised it. 60 graphs in `npm test`.

### What didn't work
- *The old view keeps rows that the delta replaced* was not noticed. `compare` finds it with each of the seeds 8 to 13 and 100 programs, but the 50 programs of `npm test` just miss it. There is a directed test now, which counts the matches of two goals on a best relation.
- Four mistakes about origins and pauses were not noticed by the directed tests, although one of these tests has the right programs. It called `databases(source)`, which opens the JavaScript database first. So the error always came from there, and nobody asked linear memory. Now each one is opened by itself.
- *After a pause, the group begins again* also passed the test with a line of 1,000 edges. All edges were new in that batch, so the `insert` variants found what the lost delta would have found. The new test has the edges in place before the batch that starts the line.
- *After a pause, the groups before it run again* gives the right rows. Only the number of dead rows shows it, and the new test looks at that.
- *The same room again, whatever is in it* changes only how much room a relation gets. The test of dead rows has a case for it now.

- `14-mistakes-in-the-app.py` stopped `node --test` at its time limit, but not the process that runs the test file. A mutated program that never ends went on computing, nine of them in the end, and held the place of my `npm test`. I stopped these nine by process number, after checking the working directory and the parent of each. The script now ends the whole process group.
- A run that I had cut off with `timeout` left three copies of the app behind: `apps/.mistake-1393325-0`, `-1` and `-2`. The session did not permit their removal. They are not in any commit, and can go.

### What I learned
- A planted mistake that only the random tests notice is a question to the directed tests. The separate report made this visible.

### Code review instructions
- `T/sources/15-mistakes-in-the-app.txt`, then the tests that it names.

## Step 16: Measure again, and correct the guide

The times, the example, the messages and the comparison with the app before the ticket were run again with the finished code. Rows and matches are those of the prototype. The times are lower, because the machine was quieter.

### Prompt Context
See step 8.
**Commit (code):** the commit that adds this entry

### What I did
- `15-with-the-finished-code.py` with 03, 04, 05, 06, 09, 10, 11 and 13 → `sources/16-finished-code.txt`. All distances between 400 nodes with 4,000 edges: 10.3 s in the database, 97 ms in Wasm.
- 303 programs without the new features: the same plans, rows, matches and operations, modules 3.2% larger (2,004,792 bytes, before 1,943,354).
- `npm run fuzz` with the seeds 201 and 202 (150 programs) and 301 and 302 (350), and the coordinator's evaluator with the seeds 81 to 84 on the fixed code → `sources/17-random-finished.txt`. No difference.
- `npm test`: `apps/datalog` 74 of 74, `apps/sqlite` 22 of 22, `apps/hm` 33 of 33, each with checks off and on.
- The guide: first evaluation as a restart, nine marks, `size` in `settle`, `again`, faults by relation, the origin of a value improved in place, T14 to T17, all times.

### What didn't work
- I started the coordinator's script without `--conditions=ctk-source`, and all four runs ended with `ERR_MODULE_NOT_FOUND … compiler-toolkit/dist/index.js`. The second start was right.

### What warrants a second pair of eyes
- The "Done when" lists. D3: 1,000 random programs with `not` and 951 with both features, and the same matches as before without `not`. D4: random weighted graphs beside a loop, through batches that add and remove edges; all distances in 97 ms; each refusal has a test.

### What should be done in the future
- The timings on a quiet machine: 03, 04, 05, 06 and 13 through `15-with-the-finished-code.py`, from the root of the repository.
- The review of the code. Then the vault report.

### Code review instructions
- `sources/16-finished-code.txt` beside the tables of the guide.

## Step 17: Programs without the new features had become slower

The coordinator read the code, found it correct, and timed it on uu. Programs that use neither `not` nor best values were 6 to 17% slower in the database than in phase 1. The guide had promised that they pay nothing, and I had compared plans, rows, matches and generated functions, but not the time.

### Prompt Context
**User prompt (verbatim, from the coordinator):** "D3 and D4 are correct as far as I can tell, but programs without the new features got slower in the database. Please fix that, then write the vault report.

**What I checked**
- I read the whole change. The origin fix is right, and so was your correction of the design: I had agreed to the wrong claim.
- `06-naive-negation-best.mjs`, seeds 91 to 93 without `keyed`: 1,864 programs, 10,822 batches, no difference.
- New: `scripts/09-long-lines.mjs SOURCE_FOLDER SEED SECONDS` in the parent ticket, against Bellman-Ford, with graphs that improve for up to 391 rounds. 4,008 batches in seeds 2 and 3, 1,191 of them with more than 64 rounds, no difference. Without your fix it finds 163 wrong results in 917 batches.
- I merged your branch into `ctk/logic-phase-2` (`deb7287`), so you can fast-forward `ctk/datalog-003` to it. It has the timings and the scripts below.

**1. The slowdown.** On uu, programs without `not`, `min` and `max`, medians of 9 (`sources/timing/logic-datalog-1.md` is phase 1, `logic-d3d4-1.md` is now):

| First evaluation in the database | before | now |
| --- | --- | --- |
| path, two recursive goals: indexed / delta | 1376 / 1443 ms | 1469 / 1536 ms |
| same generation, 400: indexed / delta | 665 / 679 ms | 772 / 799 ms |
| path, linear, 400: indexed / delta | 460 / 461 ms | 548 / 545 ms |

- A likely cause, which I have not measured: `Relation.add` calls `covers`, which builds the text key, and then builds it again to store the row. A new row goes through three `add`s. Look at `join` and `evaluate`, too (`free`, `passes.indexOf`, `holder`).
- The 30 insertions in linear memory went from 3.95 to 4.19 ms, and from 3.69 to 3.94 ms in generated code. That is one run each, so it may be noise. You found that only `begin` and `update` differ. Find out whether it is real.
- Goal: no program without the new features is measurably slower. If something remains, explain it with numbers.
- Time it on uu, before and after with the same script and several times each: `npm run gate -- link <parent ticket>/gate`, then `npm run gate -- timing --label LABEL --out DIR -- datalog-first datalog-thirty` (`scripts/04-timed.sh` has the items). For "before", make a temporary worktree at `ctk/logic-002`. Unlink afterwards, and do not commit the link.

**2. Numbers.** Replace the laptop times in the README and the guide with those from uu, and run the new features' items again after the fix (`datalog-again datalog-best datalog-dead datalog-endless datalog-variants`). One correction to an earlier message of mine: my script checked 70,536 old snapshots, not 72,000.

**3. Tests.** Take what you need from `09-long-lines.mjs` into `npm run fuzz` if your graphs do not already cover it: several relations that take turns, `max` as well as `min`, and lines beyond 128 rounds. Run both of my scripts again on the final code, two new seeds each.

**4. The vault report**, after 1 to 3. As for CTK-DATALOG-002: a deep technical article in textbook style, no analogies, in `Projects/2026/12/24` of the vault, figures in `_assets/`. Do not commit or push there; I review it first. The mistake with the origins belongs in it: what the argument needs, why the wrong claim looked right, and why two independent checks missed it.

The leftover folders `apps/.mistake-1393325-*` and the `__pycache__`: leave them, and do not try another way to delete them. I will tell the user. Keep the diary, commit as you go, and report back when the article is ready."
**Assistant interpretation:** Find what costs the time, remove it, show it with numbers from uu, then renew the other numbers, add long lines to the tests, and write the article.
**Inferred user intent:** New features must not cost anything for programs that do not use them, and every published number must come from a machine that can measure it.
**Commit (code):** 4bdf5a3 — "datalog: a new row builds one text key in the database, not seven"

### What I did
- Fast-forwarded the branch to `deb7287`, and made the worktree `compiler-toolkit-wt/datalog-003-before` at `ctk/logic-002` (86832aa) with `batch npm ci`.
- Linked the parent's gate folder in both, and sent six timing requests in turns: before, now, before, now, before, now. Then three for each version of the fix. Unlinked in both. → `sources/18-without-the-new-features.txt`
- Counted the text keys in a first evaluation (`19-count-keys.ts` with a loader hook): the linear path builds 644,952 in phase 1 and 961,880 now.
- Counted instructions with `perf stat` in both trees (`18-without-the-new-features.py`), because the laptop's clock was of no use: two runs of the same program took 1.1 and 4.3 s.
- First version of the fix: `join` builds the key of a result once and passes it on to `covers` and to each `add`. `passes.indexOf` runs only in groups with origins, and an empty `absent` calls nothing.
- Second version: a best relation is keyed by the columns without the best value. So `#holders` is gone, and `has`, `covers`, `holder`, `add` and `remove` all start from the same key.

### Why
- A new row had cost four keys in phase 1 (`has`, and one in each of three `add`s). `add` began to call `covers` and then built the key again, which makes seven. A key is a new string made of all columns. Everything else in `join` is small beside it.

### What worked
- Medians of the three runs, indexed: two recursive goals 1,366 → 1,463 → 1,237 ms, same generation 672 → 759 → 507, linear path 461 → 538 → 311. The delta strategy moves in the same way.
- Best values gain most. All distances between 400 nodes in the database: 13.1 s before the fix, 4.8 s after it.
- The 30 insertions are not slower: 3.93 to 4.09 ms in all six runs, and the two versions are mixed. In generated code 3.74 to 3.84 before and 3.70 to 3.82 now. The 4.19 was one run.

### What didn't work
- The first version of the second fix gave `tupleKey` an optional parameter for the number of columns. One test failed: `random groups with weights of any sign`, where the app had a row that the naive evaluation did not have. The app was right. The tests' helper `sorted` is `Array.from(rows, tupleKey)`, and `Array.from` passes the index as the second argument. So it shortened every key, the texts of two rounds looked alike, and the naive evaluation stopped too early. The other tests that use this helper passed all the same. `tupleKey` has one parameter again, and the prefix is a function of its own that nobody else can call.
- `18-without-the-new-features.ts` first called `b.delete`, which does not exist: `TypeError: b.delete is not a function`. It is `remove`.

### What I learned
- "The same matches" says nothing about the cost of a match. A comparison of counts needs a comparison of times or instructions beside it. Instructions work on a busy laptop.
- An optional parameter on a function that is also used as a callback changes its callers without a type error.

### What was tricky
- The runs above 10 ms among the 45 repetitions of the 30 insertions: one or two in every version. They contain a large garbage collection. In 45 runs on the laptop there are 37 to 41 of these in both versions, and where they fall is chance.

### What warrants a second pair of eyes
- `Relation.keyOf` and the callers that pass a key: the relation that gets the key must have the same `best` as the one that made it. In `evaluate` these are `next`, the table and `added`. `lost` has no `best`, so it builds its own.
- What remains: making a plan needs 0.62 million instructions instead of 0.56, less than a tenth of a millisecond.

### Code review instructions
- `git show 4bdf5a3`, then `sources/18-without-the-new-features.txt`.

## Step 18: Long lines in the tests, and all numbers from uu

The tests now have random graphs that improve for hundreds of rounds, in up to three relations that take turns. The coordinator's script showed that such graphs find the mistake with the origins at once. All times in the README and the guide come from uu now.

### Prompt Context
See step 17, parts 2 and 3.
**Commit (code):** c7a97cc — "datalog: random graphs that improve for hundreds of rounds, in relations that take turns"

### What I did
- `lines` in `test/endless.ts`: a cheap line through 40 to 239 nodes in random order, dearer edges beside it, weights of any sign, `min` or `max`, one to three relations that take turns, and a negated relation behind them. Afterwards single edges, and sometimes one that closes a circle without end. Compared with Bellman and Ford's algorithm. 12 graphs in `npm test`, more in `npm run fuzz`. Before this, `origins` and `shortest` had one relation and few rounds.
- The gate expects 75 tests now.
- The items `datalog-again datalog-best datalog-dead datalog-endless datalog-variants` on uu after the fix → `sources/19-new-features-on-uu.txt`.
- `npm run speed` on uu for the README, three runs, with a gate script of this ticket (`gate/56-datalog-speed.ts`, linked and unlinked) → `sources/20-speed-on-uu.txt`. The parent's items do not contain this program.
- README and guide: all times, Section 7 (one map, one key), Section 17 (the slowdown), Sections 19 and 23.
- Coordinator's scripts on the final code: `09-long-lines.mjs` with the seeds 11 and 12, `06-naive-negation-best.mjs` with 101 and 102. No difference. 5,379 batches of random programs, 3,954 batches of long lines with up to 433 rounds.
- `npm run fuzz` with the seeds 401 and 402, 150 programs of each kind, and `npm test` of `apps/datalog` (75 of 75) and `apps/sqlite` (22 of 22), with checks off and on. No difference. → `sources/22-random-final.txt`

- `21-one-origin.ts`: one graph with the rows and origins in memory, with and without the fix, for the article → `sources/21-one-origin.txt`

### What I learned
- The wrong origin is in the memory of every graph of this shape. It gives a wrong answer only if the check comes in exactly the right round: for 2 of 100 lengths.
- The guide's statement about origins had only the half that finds endless programs. The other half, that the value is made from the origin's value, is what keeps programs that end from being refused. Section 12 has both now.
- The coordinator corrected a number: his first script checked 70,536 old snapshots. Step 8 quotes his message with 72,000.

### Code review instructions
- `lines` in `test/endless.ts`, and Section 17 of the guide.

## Step 19: The report for the vault

The article explains both packages for a reader who has not seen the app. Its main line is one question: which rows belong to a version, if rows are only ever appended. The two mistakes of this ticket each have a section, because both passed checks that looked sufficient.

### Prompt Context
See step 17, part 4.
**Commit (code):** the commit that adds this entry

### What I did
- `PROJECT REPORT - CTK-DATALOG-003 - When a new fact makes an old row wrong.md` in `Projects/2026/12/24` of the vault, with three figures in `_assets/`, drawn by `22-figures.py`. Not committed there.
- Compared the numbers in the text with the files in `sources/`. The table of Section 10 has the times with the default strategy, `delta`. The guide had those with `indexed`. It has the same ones as the article now.
- `JOBS=2 python3 scripts/14-mistakes-in-the-app.py unchanged database: origin pause 'endless line' both:` on commit 245ce78: 21 mistakes, all noticed, and the unchanged app passes. The other 51 were not planted again. The files that they change are the same as in the full run (`git diff --stat 9279e87 HEAD -- apps/datalog/src` names only `execute.ts` and `relation.ts`).
- `npm test -w apps/hm`: 33 of 33, with checks off and on.
- Removed the worktree `datalog-003-before`.

### What was tricky to build
- The run of the mistakes took a little over 20 minutes. `database: no origin if the value of the pivot is ignored` makes a program endless. It ended at the time limit of 400 s in the first run. This time the output names whole test files instead of tests. I did not look into why.

### What I learned
- Writing Section 7 of the article showed exactly where the old argument breaks. Each sentence of it is true. It proves that endless programs are found, and says nothing about programs that end.

### What warrants a second pair of eyes
- The links in the article point to a commit of this branch. They work once the branch is pushed.

### Code review instructions
- The article beside `sources/10-example.txt`, `21-one-origin.txt` and `18-without-the-new-features.txt`.
