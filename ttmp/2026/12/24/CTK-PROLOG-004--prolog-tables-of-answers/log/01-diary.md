---
Title: Diary
Ticket: CTK-PROLOG-004
Status: active
Topics:
    - prolog
    - compiler
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "reset/3, shift/1 and tables of answers in apps/prolog: design, building, failures and measurements."
LastUpdated: 2026-12-24T11:17:26.978011781-05:00
WhatFor: Evidence for the design guide and the report.
WhenToUse: To see how a decision was reached, or to repeat a measurement.
---

# Diary

Commands in this diary run in the worktree `logic-datalog` (branch `ctk/prolog-004`) unless another place is named.

## Step 1: The design

I read what the brief names and wrote the design guide. No code has changed. The guide decides where the tables live (blocks of the store of CTK-PROLOG-003), how a question is found (its variables get numbers, then hash, comparison and copy are those of a term without variables), what a cut, `catch/3` and `findall/3` mean in the rest of a goal that runs later, and when tables that ask each other are complete.

### Prompt Context
**User prompt (verbatim, from the coordinating agent):** "You own ticket CTK-PROLOG-004: tables of answers (tabling) for the Prolog compiler in `apps/prolog`. That means its design guide, code, tests, diary, commits and vault report." The brief is `sources/01-brief.md`. Further: "Order: read, write the design guide in `design-doc/`, commit it, tell me in one short message (SendMessage to \"main\") that it is there, and start to build at once without waiting for my review. I review while you build and send you what I find." And: "The user is away and wants the work to go on without questions, with no more tests than needed while building. If something in the brief proves wrong or impossible, decide, write down why, and say so in your report."

**Assistant interpretation:** One guide, then small commits: `reset/3` and `shift/1`, one table, groups. Tests that answer many questions with one compiled program. One larger round of checks at the end.

**Inferred user intent:** Prolog programs that ask the same question again end, and give each answer once, without a cost for other programs.

**Commit (code):** none

### What I did
- Read the guides of CTK-PROLOG-001 to 003, `apps/prolog/src`, `src/store.ts` on the branch `ctk/prolog-003-clauses`, and Chapter 16 of the textbook with `lib/16.js`.
- Listed for every library clause which words of its environment are addresses: `'$findall'/4` (its list), `'$catch'/4` (two choice points), and the barriers in `'$goal'/2`, `'$once'/1`, `'$ite'/4`.

### What I learned
- A frame needs more than the collector's record. `alive` in `compile.ts` names only words that have a value already. A later chunk stores into other words of the same environment, so a copy needs the full size.
- `'$goal'((X, Y), B)` keeps a barrier although most goals have no cut. For tables an idle barrier must not look like a cut that is still to come.
- A frame of `catch/3` cannot be copied: its two words are addresses of choice points. What has to be kept is the catcher and the recovery, and they stand in the choice point.

### What was tricky to build
- **A table that is made and not yet open.** My first draft made the table in one goal and opened it in the next. Between two goals of different predicates stands a heap test, which can throw. Then a table would exist that nobody evaluates, and every later goal would wait for it for ever. Now both are one step, after everything that can fail.
- **Which tables an error ends.** The choice point at the beginning of an evaluation says that only as long as the evaluation runs. A table whose clauses are done, but whose group is not complete, has an old address there, and comparing it with the catcher would give up tables that are needed. So there is a list of the evaluations that still run, and a table leaves it when its clauses are done.

### What warrants a second pair of eyes
- Section 9.2 of the guide, which tables go after an error, and Section 8.2, why the agenda of one leader never hides an entry of its own group.

### Code review instructions
- Sections 4, 6 and 8 of the guide.

## Step 2: The review found a leader that stops leading

The coordinator reviewed the guide while I began to build. One mistake would have given wrong answers: `'$close'/2` asked only once whether its table leads, and completed it at the end in any case. A goal that is put back can ask for an older table, which unites the groups. Then the table would be complete with rows missing. The guide has both cases now, the program of the review as a test named `leader`, and an invariant.

### Prompt Context
**User prompt (verbatim excerpt, from the coordinating agent):** "The mistake: a table can stop leading while it hands out rows. Section 6.3 asks `'$leads'(T)` once, and then `'$close'/2` ends with `'$complete'(T)`. But a goal that is put back by `'$hand'/5` can ask for a table older than T. That unites the groups, and T does not lead any more. As written, T is completed with the rows that it has."

**Assistant interpretation:** Correct the guide in the next commit, build it that way, and make the program a test.

**Inferred user intent:** No table is ever complete without all of its rows.

**Commit (code):** with this entry

### What I did
- `'$close'/2` ends in `'$leads'`, `'$complete'`, `'$rows'`, or in `'$join'`, `'$wait'`. `$pick` and `$more` ask whether the table leads.
- The kind `1111` has ranges for its uses, because CTK-PROLOG-005 wants one, too. While I wrote them down I found a clash of my own: the number #0 and the constant CUT were the same word. The numbers begin one step higher now.
- A full store calls `$settle` and tries once more, as `$insert` does.
- The comparison of the generated code with the commit in front is a script, not a test.

### What I learned
- "Is the leader" is a property with an end, like the other words in Section 5.2, but it stood in no table there. I had written for each stored word when it becomes false, and not for a fact that is computed from several of them.

### What warrants a second pair of eyes
- An error in the moment when a table has stopped leading and is still handing out rows (Section 9.2): it stays on `running` until `'$join'`, so it is given up.

### Code review instructions
- Sections 4.4, 6.3, 8.1 and 9.2 of the guide.

## Step 3: reset/3 and shift/1

A goal can now be taken out of the stacks as a term and put back: `src/capture.ts`, with `reset/3`, `shift/1` and `call_continuation/1` in the library. The six programs of Interactive 16.3 and twelve more questions have the answers of the textbook's machine in four ways to run them, one of which collects at every call. 25 random programs have the same answers when a goal asks a handler for facts and when it calls them.

The design held. Two mistakes were in the code, one difference to the textbook was in the design, and the first version of the tests was too slow.

### Prompt Context
**User prompt (verbatim):** (see Step 1)

**Assistant interpretation:** Build the first part of the order of work, without the store.

**Inferred user intent:** Goals that wait for rows need exactly this: their rest as a term.

**Commit (code):** with this entry

### What I did
- `src/capture.ts`: `$measure` finds the `reset/3` and counts the bytes, `$frames` writes the list, `$shift` joins both, `$resume` puts frames back, `$cuts` says whether a goal has a cut that reaches out of it.
- The records of the slot table have six words in front (kind, size, level, a, b, functor), only in programs that can capture.
- Barriers are words of the kind `1111` in such programs. `isBarrier` in `machine.ts` has the ranges of this kind.
- `test/reset.test.ts`: one program with a table of questions, asked by one query. The textbook's machine gets the same text.

### What didn't work
- `refused: block value14 already ends with jump: b.at(another block) first`: in a loop body I wrote `[c.add(q, 4), c.bind(next)[0]]`, and the first element was emitted before the block of the second one began.
- `error existence_error(procedure,call_continuation/1)`: the term that `$shift` makes names a predicate that no clause mentions, so it was not linked. `link.ts` now mentions it when `$shift/1` is reached.
- `batch node …` did not end after 120 s, without output. `batch --list` showed four jobs of all agents, so mine was in line. I stopped it. Short runs go directly now, and long ones through `batch`.
- The first version of the test file compiled every goal four times: 36 s, and 105 s with `TK_CHECKS=1`. One program with 18 questions takes 12 s and 46 s.
- `shift/1` inside of `findall/3` without any `reset/3` had the error `permission_error(capture,goal,findall/3)`. The textbook has `existence_error('reset/3', Ball)`, and that is right: there is no `reset/3`. `$measure` stopped at the first `findall/3`. It remembers it now, and has the permission error only if a `reset/3` behind it takes the ball.

### What I learned
- The textbook runs `findall/3` in a machine of its own. There a `shift/1` inside of `findall/3` never finds a `reset/3` outside, and always has `existence_error`. Here the error names the reason.

### What was tricky to build
- A ball that does not fit must leave no trace. `$measure` sets HB to the top of the heap before `$unify`, so every variable that gets a value is on the trail, and `$undo` can reset them.

### Code review instructions
- `$measure` and `$resume` in `src/capture.ts`.
- `node --conditions=ctk-source --stack-size=4000 --test test/reset.test.ts` in `apps/prolog`: 4 tests pass, with and without `TK_CHECKS=1`.

## Step 4: Numbers for variables, and the tables, in a throwaway tree

`$number` and `$hash` went into `src/walk.ts`. The tables need the blocks of the store of CTK-PROLOG-003, which was finished on its own branch but not announced yet. To go on without waiting I merged that branch into a detached worktree in the scratchpad, `trial`, and built `src/tables.ts` there. My branch stays as it was, and the result comes over when `ctk/logic-phase-2` has the store.

The first six programs had the right answers in the first run, also with a collection at every call: `path` in three forms on a circle, the program of the review, Fibonacci, and rows with variables.

### Prompt Context
**User prompt (verbatim):** (see Step 1; from the coordinating agent in Step 2: "The store is not in `ctk/logic-phase-2` yet. Until I announce it, `reset/3`, `shift/1`, `$number` and `$hash` do not need it.")

**Assistant interpretation:** Do not merge the store into the branch, and do not wait for it either.

**Inferred user intent:** The ticket should be ready soon after the store.

**Commit (code):** N/A, the throwaway tree is not part of the repository

### What I did
- `src/tables.ts`: questions and rows in hash tables, `$suspend`, the agenda, `$complete`, `$abandon`, `$abolish`. `src/side.ts` got `$gather`, a copy of many cells, and a hook where an error ends evaluations.
- `src/link.ts` renames the clauses of a tabled predicate and makes the clause that asks. `src/reader.ts` has the directive. `src/library.ts` has the 15 clauses of Section 6.3.
- `test/tables.ts`: reads all tables from memory whenever a run stops, checks each word, and accounts for every used block of the store. `test/tables.test.ts`: ten tests.

### What worked
- `path` in five predicates on 24 random graphs, from each node and for all pairs: 660 questions with the rows of `apps/datalog`, none twice, in four ways to run.
- Counters on circles of 4 to 64 nodes agree with the table in Section 7 of the guide:

```text
n = 64      tables   goals that waited   rows handed over   goals brought back   goals looked at
left             1                   1                 64                    1                 2
right           64                  64               4096                 2080              4160
twice           64                4160             266240                 6240            143394
```

- The coordinator asked whether the search from the front of the waiting goals grows faster than the rows. It does not: for `twice` it is 0.65 goals for each row at n = 16, 0.58 at 32, 0.54 at 64.
- An error at every single step of seven programs, caught outside: the same question then has the same rows as after all tables are forgotten, and at the end the store is empty.

### What didn't work
- `Cannot access 'tableLib' before initialization`: `walks` defines `$unify` at once, `$unify` can throw, and a throw now gives up tables. `tables` gets the walks as a function and stands in front of them.
- `AssertionError: the turn is a goal that waits`: my checker looked at `turn` of a table that was not on the agenda. The guide says that the word counts only there.
- The textbook's machine ran out of memory (`JavaScript heap out of memory`, 4 GB) on a random program with `Y = [X]` and a call `p(X, X)`: the term contains itself, and it walks through it without end. The generator builds terms only around constants now, and `u/2`, which has no table, does not call itself any more.
- `a-a` was missing in the reference's answer for `p0(X, X) :- f0(X), …`. My helper had taken the tail of the list. The engine was right.
- I expected rows from `far(X, Y) :- far(Y, X), !.` and got `incomplete_table(far(1,_A),far(_B,1))`. The refusal is right: this is a circle through a cut.

### What I learned
- Leading is not the only fact with an end. The guide's sentence about `turn`, "true only while the table is on the agenda", was forgotten by its own author when he wrote the checker.

### What was tricky to build
- `$table` gives the trail back only after the list of the variables is written, because the trail is that list.
- A row is written once and read often, so constants are tested first: a row of constants needs no room in the heap.

### What warrants a second pair of eyes
- `$abandon` in `src/tables.ts`, above all the order in which blocks are given back: the word `into` of a waiting goal is read before the table it leads to goes.

### What should be done in the future
- The questions and rows with terms that contain themselves: see what the other branch does for the walks.

### Code review instructions
- `src/tables.ts` from `suspend` on, beside Sections 8 and 9 of the guide.

## Step 5: The tests find four holes in themselves, and the evaluation gets its own question

The coordinating agent sent two notes: with goals that wait for a value (CTK-PROLOG-005) nothing of the caller may take part in the evaluation of a table, and the store may be merged directly from its branch. I changed the evaluation at once, because it made the design simpler. Then I merged the store and brought the tables over from the throwaway tree.

Planted mistakes were the best use of the time here. Nineteen parts were left out or changed, one at a time. Four mistakes went unnoticed in the first round. Three of them needed better tests, and the fourth showed that a look at the heap was in the wrong place.

### Prompt Context
**User prompt (verbatim):** (from the coordinating agent) "Do not build that now. Keep it easy: the only place that hands the caller's G and V to the evaluation should be `'$table'`, so that it can return a copy later. If that costs nothing, always evaluate on the copy; you have the stored question anyway. Write one paragraph about it into Section 11." and "you may merge `ctk/prolog-003-clauses` directly: it will reach `ctk/logic-phase-2` unchanged except for tests."

**Assistant interpretation:** Evaluate on the copy, and do not wait for the merge.

**Inferred user intent:** The two features of phase 4 should fit together without a second change of the tables.

**Commit (code):** see the changelog

### What I did
- `'$question'(G, V, T)` brings the stored question into the heap, and `'$asked'` lost its fourth argument.
- `git merge ctk/prolog-003-clauses`: git reused the resolutions from the trial tree, and all files but one test were equal to those of the trial.
- `git merge ctk/logic-phase-2` was tried and aborted. It conflicts in `test/random.ts` and `10-suites-packages.ts` with the tests of the store. The agent who owns these tests makes the same merge.
- `scripts/01-random.ts`, `02-planted-mistakes.ts`, `03-programs-without-tables.ts`.
- A test that walks through the library and finds every clause that keeps an address behind a call which can run goals of the program. It must have a kind of its own. With the kind of `'$hand'/5` taken away the test reports `$hand/5 1.1: I`.

### What worked
- `node --conditions=ctk-source --stack-size=4000 01-random.ts 60` (on a laptop with load 12): "seeds from 1000: 80 programs, 1040 questions, 3819 rows, all right; 177 questions were refused, 1 of them by only one of the two".

### What didn't work
- The first checked run of the new tests was stopped after ten minutes. Two causes: 48 compilations, and the interpreter of mid with a collection at every call. Now it is about 20 compilations, and the checked mode leaves the interpreter out.
- "a leader takes work for older tables too" was not noticed. The rows are right even so, but an error of the older table's goal lands in a `catch/3` around the younger one. There is a program for it now.
- "older tables keep the goals that worked for the ones that go" was not noticed: no program had a goal that waits for an *older* table when an error ends its own evaluation.
- "a table that a call reads goes at once" was not noticed, although the memory is overwritten: the next table had the same question and the same rows, and got the same blocks in the same order. Another table stands in between now.
- "a goal comes back without a look at the heap" was not noticed, because this cannot fail: what the goal holds stood above the heap top of its leader before. What can fail is the goal together with its next row. The look asks for both now, and three tests with rows of 336 to 600 KB end with `out of bounds memory access` if one of the looks is missing.
- "a goal behind a barrier is not refused" and "an equal row is not looked for" were noticed by every test, which was suspicious: with them nothing could be compiled. The script tries to compile a small program first now.

### What I learned
- The heap is collected long before it is full. A test for the last bytes needs live data and not garbage.

### What was tricky to build
- `list(N, L)` with elements `N, f(_)` takes 24 bytes for each N and not 16. My first three versions of the test for large rows missed the limit because of that.

### What warrants a second pair of eyes
- The argument in Section 10 of the guide that a goal alone always has room.

### What should be done in the future
- N/A

### Code review instructions
- `test/tables.test.ts`, then `scripts/02-planted-mistakes.ts`.

## Step 6: The merge with the cheap tests, and the checks at the end

`ctk/logic-phase-2` has the store and the tests in which one program answers many questions, and is merged. After that came the checks that the brief wants once: all tests in both modes, a minute of random programs, the planted mistakes, and the comparison of programs without tables. Two old tests failed because they repeat a message and an object that mention tables now. The compiler had no mistake.

### Prompt Context
**User prompt (verbatim):** (from the coordinating agent) "`fresh` in `test/together.ts` puts back memory between two questions, and it has to know every area that a run changes and `start` does not reset. If your words in the first page or the tables' buckets are of that kind, add them there."

**Assistant interpretation:** Merge, and look at which words of the tables outlive a run.

**Inferred user intent:** A question must have the same answer in a program of its own and among others.

**Commit (code):** cff9fbd (merge), 9d94516 (README, gate, tests), dc721a5 (the check of the store)

### What I did
- Merged `1267400`. One conflict, in `tasks.md` of CTK-LOGIC-002; I took the newer text.
- `fresh` needs nothing for tables: `start` sets all words of `TABLES`, and it puts the store back, in which all tables and buckets are.
- README: a section on tables, `reset/3` and `shift/1`. The examples in it were run.
- `.gate.d/10-suites-packages.ts`: 143 tests without checks and 137 with them (128 and 122 before).
- `scripts/05-report-values.ts` prints the memory and the counts for the report.

### What worked
- `TK_CHECKS=1 node … --test test/*.test.ts` in `apps/prolog`: 137 tests, all pass, 493 s on a laptop with load 14.
- `01-random.ts 60 20000`: "100 programs, 1528 questions, 5683 rows, all right; 117 questions were refused, 0 of them by only one of the two".
- `02-planted-mistakes.ts` on b38e112: 21 mistakes, all noticed, the first failing test after 3 to 29 s.
- `03-programs-without-tables.ts 1267400`: `nrev` and `zebra` are the same bytes, the other five are 5 bytes shorter. Only `$copy` differs, by two values.

### What didn't work
- `npm test`, first run on the merged tree: 143 tests, 141 pass. "looking at a program compiles nothing" expects an object without the new field `tabled`, and "every error has a place and says what is wrong" the old list of directives. Both are corrected.
- `gate: unknown argument --label` for `npm run gate -- plan timing --label …`. Only `timing` itself takes a label.
- `AssertionError [ERR_ASSERTION]: the newest reader of a/0 — 2097152 !== 0`, from `05-report-values.ts`. A program that never looks up a name has no table of predicates: `at.procs` and `at.store` are the same address, and `contents` in `test/store.ts` read the store as if it were that table. The check knows this case now. All test programs so far called goals that come as terms, so they all had the table.

### What I learned
- Corrections to Step 5. The first round of planted mistakes had 18 and not 19. "48 compilations" was my estimate and not a count; it was about 50. And the two mistakes with which nothing could be compiled were noticed by the *first* test, after one second. The reason was found by compiling by hand: `verify-ssa: $suspend: 3 problems` and `$answer_of: 2 problems`.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- N/A

### What should be done in the future
- N/A

### Code review instructions
- `git diff 9d94516~1 dc721a5 -- apps/prolog/test .gate.d`.

## Step 7: Times on uu

One `timing` request, r12481: all paths in random graphs beside `apps/datalog`, and the seven programs before and after. Programs without tables did not get slower. For tables the comparison shows a cost outside of them: facts are found by comparing one constant after the other.

### Prompt Context
**User prompt (verbatim):** (see Step 1; the brief asks for one `timing` request with the seven programs and `path` on the graphs of `apps/datalog`)

**Assistant interpretation:** One request with both parts, on one reserved CPU.

**Inferred user intent:** To know what tables cost, and that others do not pay for them.

**Commit (code):** with this entry

### What I did
- `gate/77-tables-speed.ts`, linked for the request and unlinked after it. `node scripts/04-speed.ts before` made `sources/before`, the app at ff80425, which is not committed and is removed again.
- `npm run -s gate -- timing --label prolog-004-speed`: 430 s, 1 item passed. Results: `sources/prolog-004-speed.md`, `sources/prolog-004-speed.state.txt`.

### What worked
- Seven programs, now / before: 0.970 to 1.029. "Before" is ff80425, so clauses that change (CTK-PROLOG-003) are in the difference, too.
- 1,000 nodes, 671,577 paths: Datalog 53.4 and 62.9 ms for the two linear rules, Prolog 92.8 and 360 ms with one question for each node, 215 and 485 ms with one question for all pairs.

### What didn't work
- N/A

### What I learned
- `:- table edge/2` takes the 360 ms to 149. The switch on the first argument (`among` in `compile.ts`) is a chain of comparisons, up to 1,000 here, and `edge(Y, Z)` is called for every row.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- One question for all pairs is slower than a thousand questions with the same rows. I did not measure why.

### What should be done in the future
- A search instead of the chain in the switch on A1, for predicates with many constants.
- Best answers (`min`), Section 11 of the guide.

### Code review instructions
- Section 7.2 of the guide beside `sources/prolog-004-speed.md`.

## Step 8: The review finds a rest that loses its cut in a table

The coordinator read the code and found a real mistake. If the rest of a goal has a cut that is still to come, and this rest is a row of a table, stands in a question, or is held by a goal that waits, then the cut was lost. The function that brings cells from the store to the heap took the constant CUT for a variable with a number. Both are of the kind `1111`, and it looked at the kind and not at the range.

All tests had passed before. The random programs have tables and cuts and no `reset/3`, and the tests of `reset/3` have no tables.

### Prompt Context
**User prompt (verbatim excerpt):** (from the coordinating agent) "Defect: `'$bring_cells'` takes `CUT` for a numbered variable. `isNumber` only looks at the four bits of the kind, and `CUT` is number 0 of that kind. […] `isNumber` has to exclude 0. Look for other places that test only the kind. Add the program as a test by name, with a row, a question and a goal that waits."

**Assistant interpretation:** Correct it where the ranges are, look at every use of the kind, and add the test and a planted mistake.

**Inferred user intent:** The rest of a goal is the same thing in a table and outside of one.

**Commit (code):** 7e65759

### What I did
- Reproduced it with the program of the review before changing anything. `?- t(R), call(R).` and a question with such a rest ended with `null function or function signature mismatch`.
- `isNumbered` stands beside `isBarrier` in `machine.ts` and tests the range from #0 to the beginning of the heap. `tables.ts` uses it.
- `isNoName`: `call(C)` and `call(C, X)` with C = CUT took it for the name with the number 0, `call_continuation/1`, and read an argument from the first page of the memory. Both are `type_error(callable, C)` now.
- My reader of tables in `test/tables.ts` had the same mistake and would have shown `#-1`.
- `define('call')` in `tables.ts` is `wake` now, and the comment in `$take` says what the code does.
- The README and Section 10 of the guide say when a forgotten table that is still read gives its memory back.
- Test: "the rest of a goal with a cut: the same in a row, in a question, and in a goal that waits", in all four ways to run.

### What worked
- `03-programs-without-tables.ts 1267400`: the sizes and hashes are those of Step 6.
- `02-planted-mistakes.ts 0/1 cut:` on 7e65759: with either half of the correction taken back, the new test fails.
- `npm test` in `apps/prolog` on 7e65759: the type check, 144 tests without checks and 138 with them, all pass, 11 minutes on the laptop. It had ended when the coordinator passed on what the user wants from now on: "tell the agents to not over test, no need to run full test suites, only what they care about".
- Not repeated on 7e65759, and not needed for this correction: the minute of random programs (dc721a5), the 21 other planted mistakes (b38e112), and the times (9d94516).

### What didn't work
- N/A

### What I learned
- The guide had the table of the ranges, and an invariant that whoever adds a use adds its range. Nobody was told to *ask* for the range. A table in a document does not stop a function from asking only for the kind; one function beside the other in one file is easier to check.
- Two features that are tested well apart need one test together, in particular if both use the same free bits.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- A program can build a frame by hand and put another word in the place of CUT. `$resume` checks the form of a frame and not each word, so the run ends with a trap. Section 4.4 of the guide says so.

### What should be done in the future
- `X is C + 1` with C = CUT names `call_continuation/1` in its error. The error is right, and the name in it is not.

### Code review instructions
- `git show 7e65759 -- apps/prolog`.

## Step 9: The long random round: shift/1 without a collector, and an error that a program swallows

The coordinator wrote this step. Four of the 208 items of `r12524` failed in Prolog, for two reasons.

### What I did

- **`shift/1` did not compile with `collect: false`:** `verify-ssa: shift/1: 1 problem — again4 has no terminator` (three items of `prolog/goals`). The compiler made the label for "collect, then call again" in every case, and bound it only if there is a collector. It makes the label only then now. `test/reset.test.ts` runs its programs with `collect: false`, too; before the correction, this fails with the same message.
- **Question 19-7 of `prolog/tables/wasm-normal/2`** had six more rows than in the textbook's machine. Its program contains `catch(( p19(Z, Y), e19(X, Y) ), _, fail)`, which takes the error `incomplete_table` like any other one. I asked the question on both machines:

  | | new tables | after the other questions |
  |---|---|---|
  | textbook | 2 rows | not possible: each question has a machine of its own |
  | this engine | the same 2 rows | 8 rows |

  With `error(type_error(_, _), _)` instead of `_`, both refuse the same questions of this program. So the engine is right, and the generator is not: what such a program answers depends on the order, which `random` promises to avoid. It names the error now. The README and Section 9.1 of the guide say what `_` does.

### What I learned

- `collect: false` was in the options of the random programs from the beginning (`test/random.ts`), but no test of `shift/1` had it.

### Technical details

- Commit `9c4372f`. The four items pass with their seeds.
