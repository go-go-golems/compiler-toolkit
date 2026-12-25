---
Title: Diary
Ticket: CTK-PROLOG-006
Status: active
Topics:
    - prolog
    - compilers
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-24T13:33:52.666686678-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## Step 1: What the merge of the two halves left open

The tables of CTK-PROLOG-004 and the waiting goals of CTK-PROLOG-005 were built side by side. Their merge (`17fc56c`) passed the type check. I wrote 14 small programs that use both, each with the answers it must have, before changing anything.

### Prompt Context

**User prompt (verbatim):** "ok, continue all the way to phase 4, i'm taking of."

### What didn't work

- My script called all 14 wrong. Three of them it had misread (step 2). With the corrected script, 12 of 15 questions fail on the merge, with and without a collection at every call (`sources/01-cases-on-the-merge.txt`). `freeze(Q, Q \== b), path(a, Q)` gave `Q = '$cut'`, `late(X)` also gave c and d, and with a collection at every call the run ended with `memory access out of bounds`.
- Both halves had a goal `'$wait'/2` and a function `$waiting`. In the merge the tables have `'$await'/2` and `$waiting_goal`.

### What I did

- I read both halves for the places where one assumes something that the other makes false. There were seven. The guide has one section for each decision, and was written before the code.

## Step 2: The combination

All ten changes of the guide went in at once, since most programs need several of them. After that 10 of the 14 programs were right. The other four were right too, and my expectations wrong: the script read an answer without variables as no answer, and `cut(X)` with `freeze(X, X = 2)` has none at all.

**Commits:** `3353e19` (combination), `b7764e4` (stored clauses).

### What didn't work

- Script 17 with `WAITS=1` failed for three seeds of three: `uncaught error: incomplete_table(r3(_A,2),p3(_B,_C))`. A stored clause whose head wakes goals has its body in the environment, as a term, and the frame of a term must say whether it has cuts. The two functions `'$run_clause/5 1.0@2'` and `2.0@2` now have the rule that the first goal of a conjunction already had.
- After that a run of 35 seconds ended without a result for two seeds. The programs took 3 seconds each on Wasm. With a collection at every call on the interpreter that is minutes. Script 17 no longer combines these two.
- With this, four seeds had no difference: 35 programs, 1,050 questions, 2,036 rows.

## Step 3: A name with two functions

To see which environments can hold an address, I compiled a program that uses nearly everything. The verifier refused it: `verify-mid: $index: 1 problem, %5 (call) in ok3: 1 arguments, the callee takes 2`.

- `src/names.ts` and `src/walk.ts` both had a function `$hash`, and `src/names.ts` and `src/tables.ts` a function `$begin`. A program with a table and `atom_codes/2`, without any goal that waits, already failed. So CTK-PROLOG-004 had this mistake, and its tests had no such program.
- The functions have names of their own now, and `library` throws if a name is taken. `text/1` in the new test is such a program.

### What was tricky to build

- `$retract/2` keeps the address of the clause that it removes while goals can run. I took that for a mistake. It is none: `$first` and `$next` hand out addresses as integers (`boxed`), which any copy leaves alone. A program with `retract/1`, a woken goal and an open table is in the tests.

## Step 4: Tests, and mistakes on purpose

`test/tables-wait.test.ts` has four tests. I broke eleven places of the combination, one at a time. Eight were noticed at first. The other three need a woken goal that waits for an open table; three questions more, and all eleven are noticed.

### Code review instructions

- Begin with Section 3 of the guide, then `copies` in `src/side.ts` and `moved` in `src/tables.ts`.
- `TK_CHECKS=1 node --conditions=ctk-source --stack-size=4000 --test test/tables-wait.test.ts` in `apps/prolog`, and `python3 -I scripts/02-planted-mistakes.py APP`.

## Step 5: The checks of the whole of phase 4

One full check on both machines, one timing, one round of long random runs, all on `ctk/logic-phase-4`.

- `r12521`: PASS, 177 items. apps/prolog has 167 tests without the checks of the toolkit and 159 with them, apps/datalog 107 and 107, on x86-64 and AArch64. The first try (`r12503`) had failed in apps/sqlite, see step 29 of the roadmap's diary.
- `npm run rv32 -w apps/prolog` on the laptop: 11 of 11, and the new test with both features passed on its own.
- Timing `r12527` (`sources/prolog-006-speed.md`), with the app of phase 3 beside this one: the seven programs take 0.969 to 1.029 times as long.
- The call of `'$go_on'/3` for each row, which this ticket added, has no cost that this timing can show. Where most rows are handed over, 2,317,499 of them, the times are 233 ms before (`r12481`) and 239 now as WebAssembly, 176 and 182 as machine code. But other rows moved much more between the two requests, in both directions: 485 and 332 ms for all paths with 1,000 nodes in one table, and 20.6 and 28.9 for apps/datalog, whose code is the same. A cost of a few percent would need both versions in one request, in turns, as for the seven programs.

### What didn't work

- `npm run gate -- wait` for a timing that was sent with `--detach` does not bring the results. They were in `~/ctk-uu/results` on uu, and I copied them with `scp`.

