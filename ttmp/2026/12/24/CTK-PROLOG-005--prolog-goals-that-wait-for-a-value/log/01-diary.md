---
Title: Diary
Ticket: CTK-PROLOG-005
Status: active
Topics:
    - prolog
    - compiler
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/prolog/src/wait.ts
      Note: Variables with goals
    - Path: repo://apps/prolog/src/compile.ts
      Note: The test behind heads and goals in line
ExternalSources: []
Summary: 'How goals that wait for a value were designed, built and tested.'
LastUpdated: 2026-12-24T16:00:00-05:00
WhatFor: To see what was tried, what failed, and why the code is as it is.
WhenToUse: Before continuing this ticket or reviewing it.
---

# Diary

## Step 1: The design

I read the brief, the source of `apps/prolog/src`, chapter 11 of the textbook with `lib/11.js`, Section 16 of the guide, the design guide of the tables, and the branches of the two tickets that are built at the same time. Then I wrote the design guide. Two proposals of the guide do not hold, and the design does something else for both.

### Prompt Context

**User prompt (verbatim, from the coordinator of CTK-LOGIC-002):**

> You own ticket CTK-PROLOG-005: goals that wait for a value (`freeze/2`, `dif/2`, `when/2`, `frozen/2`) for the Prolog compiler in `apps/prolog`. That means its design guide, code, tests, diary, commits and vault report. […] Order: read, write the design guide in `design-doc/`, commit it, tell me in one short message (SendMessage to "main") that it is there, and start to build at once without waiting for my review. I review while you build and send you what I find.
>
> The user is away and wants the work to go on without questions, with no more tests than needed while building. If something in the brief proves wrong or impossible, decide, write down why, and say so in your report.

The rest of the prompt names the worktree, the branches of the other two agents, and `sources/01-brief.md`, which has the task in full.

**Assistant interpretation:** Design, build and test the four predicates, such that programs without them pay nothing.
**Inferred user intent:** Package P8 of the roadmap, ready to be combined with clauses that change and with tables.

### What I did
- Went through every file of `apps/prolog/src` for places that ask for a variable or give one a value. The list is Section 4.3 of the guide.
- Wrote `design-doc/01-goals-that-wait-design-and-implementation-guide.md`.

### Why
- **The cell.** The guide of CTK-LOGIC-002 lets `deref` return the word `p << 2 | 15`. A copy of this word in an argument or a structure would still say "no value" after p has got one, because constants are not followed. So the word stands only in its own cell, and `deref` returns a plain reference to it, as in the textbook.
- **The trail.** The brief expects an old content on the trail for an added goal, as one more root for the collector. Goals are only ever added, and the new content leads to the old one. So one word is enough, and there is no new root.
- **The detour.** The brief asks whether the rest of a clause can always be written as a term. It cannot: `'$push'(T, S)`, `$or12` and barriers have no meaning for `$goal`. The place is treated as a call instead, with an environment and a function that goes on.

### What worked
- Nothing has been run in this step.

### What didn't work
- No failures. Nothing was built.

### What I learned
- The first draft of `when/2` let `?=(X, Y)` wait for the first equation, like `dif/2`. That is wrong: `?=(f(A, B), f(1, 2))` is decided by B = 3 alone. It waits for all variables of both terms now.

### What was tricky to build
- N/A: design only.

### What warrants a second pair of eyes
- Section 8, the table of trail entries: an entry `p | 1` that stays has to mark the whole record.
- Section 5.1: that one step back can be read from the present content depends on goals only being added.

### What should be done in the future
- Programs that change attributes (`put_attr/3`) need an entry of two words. Section 12.

### Code review instructions
- Read Sections 3, 5, 7 and 8 of the guide.

### Technical details
- Branch `ctk/prolog-005`, from `9c2cbaf`.

## Step 2: The four predicates

I built everything of the guide's steps 1 to 4 in one go, because `freeze/2` alone needs almost all of it: the cell, the trail, the detour, the collector and the copies. It worked on the first small programs, but not for goals that `$unify` wakes.

### Prompt Context

**User prompt (verbatim):** (see Step 1)

**Assistant interpretation:** Steps 1 to 4 of the guide.
**Inferred user intent:** The same as in Step 1.

**Commit (code):** `c5ae0a0` — "prolog: freeze/2, dif/2, when/2 and frozen/2, goals that wait for a value"

### What I did
- New `src/wait.ts`: `$wait`, `$waiting`, `$unifier`, `$woken`, the forms of `$deref` and `$undo` that know variables with goals, `rest` for the environment of the detour, and `waiting` for the host.
- `machine.ts`: `assign` and the counter `Emit.binds`. `compile.ts`: the test, `wake`, `resumed`. `collect.ts`, `walk.ts`, `side.ts`, `cells.ts`: Section 4.3 of the guide.
- `library.ts`: the clauses. `link.ts`: `LATE`, the names that a program finds only if it contains them.
- `prolog.ts`: `Answer.goals`, and the goals in the text of an answer.
- `test/wait.test.ts`, and the simple collector of the tests in `test/collector.ts` learned the record and the three kinds of entries.

### Why
- The host leaves out a `dif/2` whose terms can never be equal any more. Nobody has asked in the run, so the goal is still there (Section 9.2).

### What worked
- `freeze(X, X =\= 5), step(4, X)` has the answer `X = 4`, and `X = 5` without `freeze/2`.
- `batch node --conditions=ctk-source --stack-size=4000 --experimental-test-isolation=none --test test/*.test.ts`: 114 of 115 tests passed. The one that failed says that a program that makes names can call every predicate. That is no longer so for the four names (Section 9.5 of the guide), and the test says so now.

### What didn't work
- `X = Z` with a goal on X gave the value and woke nothing, and so did `catch(X = 1, …)` and `A = C, B = D` behind `dif/2`. `Emit.assign` counted, but a call of `$unify` did not. `Emit.call` counts it now. The example `step/2` had not shown this, although its second clause goes through `$unify`: `woken` was set, and the next clause that looked at it ran the goals, only later.
- `test/link.test.ts` failed as described above.

### What I learned
- A test that is missing somewhere does not lose goals. It delays them to the next test. So a test program needs a cut directly behind the place, otherwise the answer is right by chance.

### What was tricky to build
- A function that goes on behind woken goals has only the goals up to the next place that can wake. There it always writes an environment, so the code stays linear. `later`, the list of functions that are still to be compiled, has to be emptied once more behind the continuations, because those add functions to it.

### What warrants a second pair of eyes
- `test/collector.ts` and `collect.ts` have the same idea of the entries of the trail. An error in the idea shows only in the answers.

### What should be done in the future
- N/A

### Code review instructions
- `src/wait.ts` from the top, then `wake` and `resumed` in `compile.ts`, then the two lines with `waiting` in the loop `trail` of `collect.ts`.
- `node --conditions=ctk-source --stack-size=4000 --test test/wait.test.ts` in `apps/prolog`.

### Technical details
- Environment of `@j`: `[words … | barrier | prev | cp]`, the slot table names the barrier as a raw word.

## Step 3: Random programs beside the textbook

`test/waiting.ts` makes programs in three layers, with `freeze/2` and `dif/2` in front of heads, unifications and cuts. The textbook's machine of chapter 11 answers them, too, and all answers, their order and the goals that are left over have to be the same. After three corrections of the comparison itself, 710 programs showed no difference.

### Prompt Context

**User prompt (verbatim):** (see Step 1)

**Assistant interpretation:** Step 5 of the guide.
**Inferred user intent:** A check that does not depend on what I thought of.

**Commit (code):** `3ac0bd8` — "test(prolog): random programs with goals that wait, beside the textbook's machine of chapter 11"

### What I did
- `sources` (the generator), `expected` (the textbook), `found` (this compiler, ten programs in one), `compareWaiting`, and `bench/fuzz.mjs … waits`.
- A test with `dif(X, Y)` in front of other goals beside `X \== Y` behind them.

### Why
- A predicate and a waiting goal call only what is below them, so every run ends.

### What worked
- `bench/fuzz.mjs mid 1000 500 waits`: `473 of 500 programs compared, no difference; 1232 answers, 1013 of them with goals left over`. `bench/fuzz.mjs wasm 2000 250 waits`: `237 of 250 programs compared, no difference; 589 answers, 498 of them with goals left over`.

### What didn't work
- `Right-hand side of 'instanceof' is not an object`: `Stopped` belongs to `Prolog`, not to `Attend`.
- Program 7 of seed 1 seemed to differ: `want r(1,_0,_1)`, `got r(1,2,_0)`. The generated clause was `p1(U) :- freeze(Z,1);Y=a, p0(U,2).` The comparison had joined the goals of a body with commas as text, and `;` binds weaker than `,`. It builds a term first now and lets the writer set the parentheses.
- Program 8 of seed 2: `want r(_0,_1,_0) | dif(.(_0,_),.(_0,1))`, `got r(_0,_1,_0)`. The textbook lists a `dif/2` with a variable for which it does not wait any more. The variable that it does wait for is not in the values. The comparison counts a `dif/2` only if a variable of its first equation is in the values.

### What I learned
- The textbook keeps `freeze/2` and `dif/2` of one variable in two lists. So the order between the two kinds is another one than here. Only an error, output or an endless goal can show it, and the generator makes none of these in a waiting goal.

### What was tricky to build
- Of the first 400 programs 182 had no answer. Clauses with only variables in the head, and `1` twice in the choice of constants, brought that down to 93.

### What warrants a second pair of eyes
- `shown` and `first` in `test/waiting.ts`: what they leave out is not compared.

### What should be done in the future
- N/A

### Code review instructions
- `npm run -s fuzz -w apps/prolog -- mid 1 200 waits`

### Technical details
- A program whose answer contains itself, that does not end within 30,000 steps of the textbook, or that ends with an error of `findall/3` is not compared: 40 of 750.

## Step 4: Clauses that change

The coordinator merged CTK-PROLOG-003 into `ctk/logic-phase-2`, and I merged that. Its review had found that `retract/1` can remove the wrong clause if a woken goal runs between the match and the removal. `retract/1` now asks whether the clause is still the same.

### Prompt Context

**User prompt (verbatim, from the coordinator):**

> CTK-PROLOG-005: clauses that change are in `ctk/logic-phase-2` now (`1267400`). Merge that branch at your next good moment, and settle `retract/1` with a woken goal then (my last message, point 1). `$insert`, `$first` and `$next` in `src/store.ts` look at terms with their own code: see whether they have to know a variable with goals.

**Assistant interpretation:** Merge, protect the clause, and go through the store.
**Inferred user intent:** The two parts work together, not only beside each other.

**Commit (code):** `fc4ef00` (merge), `b8de364` — "prolog: retract/1 removes the clause that it matched, also if a goal that waited has run in between"

### What I did
- Three conflicts: `At` in `compile.ts` has both new fields, `program` in `machine.ts` has both new arguments, one import in `link.ts`.
- `$now/2`, `$erase/2` and `still` in `store.ts`. Section 9.4 of the guide has the reasons.
- Went through `store.ts`: `$key` asks for the kind of the first argument with `deref`, so a variable with goals is a variable there. `$insert` copies with `$copy`, which knows it. Nothing had to be changed.
- Went through `library.ts` for addresses behind a goal that can bind: only `$erase` had one.

### Why
- The other way, a reader for the last clause, too, needs a choice point that stays behind each `retract/1`.

### What worked
- The program of the coordinator has the answer `X = 1` with `p/1` empty and `q(1)` in place.
- A goal that removes `p(1)` and adds it again: the new `p(1)` stays, because it is younger than the call.

### What didn't work
- N/A: no failures in the code. Three expected texts in the new test were wrong (the order of the bindings, the name of a variable).

### What I learned
- The manual of SWI-Prolog says that hooks run behind the "successful completion of a foreign language (built-in) predicate". So `dif(X, 1), retract(p(X))` may remove `p(1)` there. Here it does not. I could not try it, because SWI-Prolog is not installed here, and the installed `scryer-prolog` does not start: `error while loading shared libraries: libssl.so.1.1`.

### What was tricky to build
- The number of changes has 64 bits, and an integer of the program 28. Two of them hold 56 bits.

### What warrants a second pair of eyes
- `still` in `store.ts`: that a clause which is removed but still read has `died` set, so `$erase` leaves it alone.

### What should be done in the future
- N/A

### Code review instructions
- The test "clauses that change: …" in `test/wait.test.ts`.

### Technical details
- **A mistake of mine outside of the ticket.** Before the merge commit I ran `rm -rf` on the folder `keep` in the scratchpad, which all agents share. It had two files of the agent that builds the tables. I put both back, `aside.diff` from a copy and `compile-before-bounds.ts` from commit `21afe66`, and told the coordinator. My files are in a folder of their own now.

## Step 5: Planted mistakes, costs, and tests that disturbed each other

The planted mistakes showed one missing test and one piece of code that nobody needs. The times on uu are in the guide. The first run of all test files in one process then failed in 14 old tests, because of the way in which my new tests load the textbook.

The user asked in the meantime that agents test less, so the whole suite was not run again after the correction.

### Prompt Context

**User prompt (verbatim, passed on by the coordinator):**

> tell the agents to not over test, no need to run full test suites, only what they care about

**Assistant interpretation:** Stop the full run, run only what the last change touches, write down what was not run, and finish. The coordinator runs the full suites once, on the combined code.
**Inferred user intent:** Less load on the laptop, and no waiting for the same tests twice.

**Commit (code):** `8318758` — "prolog: a clause that goes on behind woken goals needs no heap test at its end, and the times on uu"; `2b880f2` — "prolog tests: one load of the textbook for all files of a process, and the counts for the gate"

### What I did
- `scripts/04-planted-mistakes.ts 20`, in two parts, at `3010e96`: 19 changes, `sources/04-planted-mistakes.txt`. After the new test once more for one change, at `8318758`.
- The one `timing` request, `r12483`: `sources/prolog-005-waiting.md`, and the table in Section 12 of the guide.
- `bench/fuzz.mjs native 5000 100 waits` at `8318758`: 96 of 100 compared, no difference, 230 answers, 200 of them with goals left.
- `npm test`, checks off: 145 tests, 131 passed, 14 failed. The run ended there, so the second mode did not start.
- After the correction, checks off: `programs`, `random`, `store`, `conform` and `wait` in one process, 54 of 54. The one failure in `collect.test.ts` alone, 1 of 1. `tsc` is clean.
- A second `npm test` was running when the message came. I stopped it before it had a result.

### Why
- Three changes were noticed by nothing. Going back without a reset of the link to the next record is a real mistake: the collector follows a link into memory that was given up. The heap test at the end of `@j` was not needed, because `'$wake'` tests shortly before. The direction between two variables only saves work.

### What worked
- With the new goal in "a collection leaves what the host's collector leaves", the missing reset is noticed.

### What didn't work
- `npm test`: `TypeError: Cannot read properties of undefined (reading 'name')`, and `{"compared":0,"answers":0,"errors":0,"skipped":{"refused by the reference":80},"waiting":0}`. `test/waiting.ts` loaded the textbook's chapters again, up to 11, and replaced the globals that `test/reference.ts` had. Now `reference.ts` loads up to 11 once, and `waiting.ts` imports from it.
- `npm run gate -- timing --detach` followed by `unlink` did not copy the results back. I fetched them with `scp`.

### What I learned
- Running a new test file alone does not show what it does to the others in the same process.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- The count for the checks-on mode in `.gate.d/10-suites-packages.ts`, 139, is calculated from 122 and the 17 new tests, which are declared in both modes.

### What should be done in the future
- **Not run on the final code:** the whole suite in either mode; anything with `TK_CHECKS=1`; the random programs on Mid and as WebAssembly with the long seeds (473 of 500 and 237 of 250 compared, no difference, before `8318758`); the planted mistakes other than the one; RV32.
- Together with tables: Section 11 of the guide.

### Code review instructions
- `git diff 1267400..2b880f2 -- apps/prolog/src`, beginning with `wait.ts`.
- `node --conditions=ctk-source --stack-size=4000 --test test/wait.test.ts` in `apps/prolog`.

### Technical details
- The report is in the vault, `Projects/2026/12/24/PROJECT REPORT - CTK-PROLOG-005 - How a compiled clause stops for a goal that it does not contain.md`, not committed there.
