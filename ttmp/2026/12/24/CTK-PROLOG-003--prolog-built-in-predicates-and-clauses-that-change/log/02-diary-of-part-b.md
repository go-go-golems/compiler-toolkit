---
Title: Diary of part B
Ticket: CTK-PROLOG-003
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
Summary: "Clauses that change (P6): the design with a stack of readers, its model, and the work step by step."
LastUpdated: 2026-12-24T14:00:00-05:00
WhatFor: Evidence for the design guide of part B.
WhenToUse: To see how a decision was reached, or to repeat a measurement.
---

# Diary of part B

Commands run in the worktree `logic-prolog`, branch `ctk/prolog-003-clauses`. Outputs are in `sources/`, with the numbers of their scripts.

## Step 1: The design

I read the brief, P6 in the work packages, Section 14 of the implementation guide, the trial's store, the guide of part A, and Chapter 9 of the textbook's machine. The main question was how to know that a removed clause can go. The design has a stack of the calls that are still reading, and a model of it runs.

### Prompt Context
**User prompt (verbatim):** "Create and fill out new tickets as you progress and check them off in the parent ticket." And about testing: "alright, please make sure we don't tst any more than needed, and instead plow ahead, we can do big testing at the end."

**Assistant interpretation:** The coordinator gave me part B of this ticket (brief: `sources/02-brief-clauses.md`): the guide first, then the code without waiting.

**Inferred user intent:** Prolog programs that keep and change facts, also in loops that run for a long time.

**Commit (code):** none

### What I did
- `scripts/31-reference.ts` asks the textbook's machine of Chapter 9 50 goals. Output: `sources/31-reference.txt`.
- `scripts/30-reader-stack.mjs` runs the design of the readers beside a simple model. Output: `sources/30-reader-stack.txt`.
- Tried `i64.load`, `i64.store` and `i32.ctz` in a small Mid program on the interpreter, Wasm, native and the RV32 emulator: the same results on all four.
- Read part A's branch at `36bbcff` for the symbol table (`src/names.ts`) and the table of goals that are functions (`src/direct.ts`).
- Wrote the guide `design-doc/02-…`.

### Why
- The textbook finds the calls that still read by a walk over all choice points, from time to time. That needs a threshold, and with a deep stack either the walk or the list of dead clauses gets long. I looked for a way without a threshold.

### What worked
- The model agrees in 2,000 random runs, and the search takes at most 55 steps for a million open calls.

### What didn't work
- My first `grep` for a reference looked only at `logic/textbook/lib/05.js`, the system that the other random tests use. It has none of these predicates. The machine of Chapter 9, `lib/09.js`, has all of them but `abolish/1`.
- The first version of the model kept what a call had read itself in its list of what is "needed", and reported records that were "given back too late". The model was wrong: a call that goes on keeps its entry, so what it has removed itself waits until it is over.

### What I learned
- The number of a call does not have to be a cell. If it stands in an entry of the readers, it can have 64 bits, and the question of the counter's last value goes away.

### What was tricky to build
- Whether an entry is over is seen at the choice stack: the frame at its address has to have the slot of `$pick`. I first believed that this is exact in both directions, because the other words of a frame are addresses or cells. But the cell of the atom number 1 is 19, and a slot can have the number 19, too. The accident can only keep a clause longer than necessary, never shorter. The guide says so.

### What warrants a second pair of eyes
- Section 6.3: between the choice point of `$pick` and the `$fetch` behind it nothing may give memory back.

### What should be done in the future
- A hash table for predicates with many facts.

### Code review instructions
- Read Section 6 of the guide next to `scripts/30-reader-stack.mjs`.

### Technical details
- `node scripts/30-reader-stack.mjs 2000`, 5 seconds.

## Step 2: Reading, adding and removing

The whole store works on Mid's interpreter, as Wasm and as native code: `$stored` for calls, `clause/2`, `asserta/1`, `assertz/1`, `retract/1`, `retractall/1`, `abolish/1`, `dynamic/1` as a goal, and their errors. I built steps 1 to 3 of the guide in one go, because a check of the store's memory (`test/store.ts`) and random programs find more with all of them.

### Prompt Context
**User prompt (verbatim):** (see Step 1)

**Assistant interpretation:** The coordinator accepted the design ("Go on building. No answer is needed."), asked for two rules of order as invariants, each with a planted mistake, and for three remarks in the README and the guide.

**Inferred user intent:** (see Step 1)

**Commit (code):** `2da5d6e` — "prolog: clauses that change: assertz/1, asserta/1, retract/1, retractall/1, abolish/1, clause/2 and dynamic/1"

### What I did
- `src/store.ts` with the records, the readers and the blocks; the goals in line in `src/compile.ts`; the library's clauses; the second pass in `src/link.ts`; three areas and `storeBytes` in `src/machine.ts`.
- `test/store.ts`: `contents(compiled, engine)` reads the memory and checks the invariants of Section 11 of the guide.
- `test/random.ts`: `compareChanges`, programs that change themselves, compared with the machine of the textbook's Chapter 9. The last answer of each program is the list of all clauses that there are.

### Why
- The check of the memory after each answer finds a mistake where it happens. An answer shows it only when the memory is used again.

### What worked
- 50 goals of `scripts/31-reference.ts` give the outcome of the reference, except for the four where the guide has decided otherwise.
- After the corrections below, random programs on the interpreter: seeds 2 to 5 with 100 programs each and seed 6 with 60 programs and a collection at every call. 440 of 460 were compared (the other 20 did not end in the reference), 1,195 answers, no difference.

### What didn't work
- `'$erase'(F)`: F has its value through a chain of variables, and I passed the variable itself. Nothing was removed. The argument is dereferenced now.
- The function in the symbol table's row of `$stored/1` took the first argument of the goal, as for all others, and not the goal. `WHOLE` in `compile.ts` names the two predicates that get the whole goal.
- A name without a predicate had the slot 0 in a program with a store, because `$none/1` could not be called there. The result was a wrong call and `type_error(list, 17793026)`.
- `dynamic(atom/1)` failed instead of throwing, because no term had the name `atom` with one argument, so there was no row. Now each fixed predicate has a row, and `Name/Arity` in the text counts as a mention.
- The first random comparison of a larger number of programs stopped with `want r(_0,_1,_2)`, `got r(_0,1,_1)`: the query contained `_`, and the comparison writes the query with the list of its variables. Each `_` in a text is a new variable, so the reference showed another one than the goal had. I changed the query to `q(A, B)`.
- Two tests of the reader failed: the number of the library's clauses, and `dynamic p/1`, which is an operator here and not in the textbook's Chapter 5.

### What I learned
- A second pass of the linker is enough to keep everything out of a program that does not change clauses. The first pass needs to know nothing about the store.

### What was tricky to build
- The image of the entries `PROC` needs all rows of the symbol table, and the symbol table is complete only when everything is compiled. So the image has two parts, and the second one is a function that is called last.

### What warrants a second pair of eyes
- `$erase` and `$settle` in `src/store.ts`, with Sections 6.3 and 6.4 of the guide.

### What should be done in the future
- The merge with part A: Section 10 of the guide lists the places.

### Code review instructions
- `src/store.ts` from `define('first', …)` to `define('drop', …)`, then `'$stored'` in `src/library.ts`.

### Technical details
- `node --conditions=ctk-source --stack-size=4000 --test test/store.test.ts` in `apps/prolog`.

## Step 3: Tests, and a call that failed without a reason

The directed tests compare 93 goals with the reference and have the outcome written out for 16 more. They found one real mistake.

### Prompt Context
**User prompt (verbatim):** (see Step 1)

**Assistant interpretation:** One feature inside the other, with several answers on both sides, as the brief asks.

**Inferred user intent:** (see Step 1)

**Commit (code):** the commit "prolog: tests of clauses that change, and fewer calls on the way to a stored clause", and "prolog: stress overwrites what the store gives back"

### What I did
- `test/store.test.ts`: the predicates and their errors, control constructs and cuts in stored bodies, what a call sees, no clause is kept too long, loops with the same memory at each step, a full store, a large clause in a small heap, programs without a store, and random programs on three engines.
- With `collect: 'stress'` the store overwrites each block and each reader that it gives back. A use after that shows at once.

### Why
- The rule that `$erase` looks at `died` before it calls `settle` could be broken without a visible sign: the memory of a block that was given back still has its old contents until somebody takes it.

### What worked
- `$run_clause` takes the place of three calls of the first version for each clause. Reversing 30 elements went from 86 to 53 µs as Wasm on the laptop, which was busy.

### What didn't work
- `p(X), retractall(p(_))` had no answer. `p(X) ; retractall(q(1))` had one answer instead of three. The reason: the body of a fact in the store is the goal `true`, and the linker did not count it as mentioned. In a program where nothing else mentions `true/0`, its row had the slot of an unknown predicate, whose clause then failed quietly, because `'$nowhere'(G)` asked whether the predicate is unknown, and `true/0` is fixed. Two corrections: the linker counts the body as the store has it, and `$stored` fails only for a predicate that can change. Everything else throws.
- Six expectations of mine were wrong. In four of them a loop left a choice point at each step, because `retract/1` still had another clause to try. One loop had no end in the reference either (`p(X), drain, assertz(p(X))`), and one predicate of a test went on below zero. The tests now say `\\+ \\+ next(_)` where the loop has to be without choice points.
- `timeout 60 node --test FILE` stops the runner, but its child goes on. My script for planted mistakes starts the file without `--test`.

### What I learned
- The random programs did not find the mistake with `true/0`, because their query always contains `true` through `catch(…, G, true)`. A generator that always adds the same frame around its programs hides what the frame supplies.

### What was tricky to build
- Nothing was difficult except the question which of two sides is wrong. For each difference I asked the reference with smaller goals until the reason was visible.

### What warrants a second pair of eyes
- The outcomes that are written out in the first test, where the reference has none.

### What should be done in the future
- N/A

### Code review instructions
- `test/store.test.ts`, from the top.

### Technical details
- `scripts/33-programs-without-changes.ts`: of the seven programs without a store, `nrev` and `zebra` are the same as before, byte for byte. The other five have seven bytes more: the second parameter of `$copy`.

## Step 4: Speed, the emulator, and planted mistakes

The million changes take the same time per step from the first to the last, and the kind of the first argument makes stored clauses 2.7 to 2.9 times faster. The planted mistakes showed that one of the two rules of order was not covered by any test.

### Prompt Context
**User prompt (verbatim):** (see Step 1)

**Assistant interpretation:** One `timing` request, a handful of planted mistakes, and the two rules of order that the coordinator named, each with a mistake.

**Inferred user intent:** (see Step 1)

**Commit (code):** `8c3d20f` — "prolog: test that retract/1 meets a clause that only its own call has kept"

### What I did
- `scripts/32-speed.ts` with `gate/80-clauses-speed.ts`: `npm run gate -- timing --label prolog-003-clauses`, request r12459, 31 seconds. Output: `sources/prolog-003-clauses.md`.
- `scripts/34-planted-mistakes.ts`: one mistake at a time, in a copy of the app. Step 5 has its final form and output.
- `scripts/36-rv32.ts`, once by hand: five goals as on the interpreter, a loop of 20,000 changes, and 17 of 20 random programs on the RV32 emulator without a difference (the other three do not end in the reference). A change takes 3,029 cycles on the model of the ESP32-P4. Output: `sources/36-rv32.txt`.
- `scripts/35-report-values.ts`: the store and the readers of small queries, for the report.

### Why
- The coordinator asked for a planted mistake for each of the two rules of order, "because the correctness hangs on them and a later change could break them without a visible error".

### What worked
- Times on uu: 157 to 162 ns for each step of the million as machine code, 186 to 187 ns as Wasm after the first 100,000. Reversing 30 elements: 30.2 µs and 32.2 µs with stored clauses.

### What didn't work
- The first version of the script ran 24 random programs and 12 with a collection at every call, for each mistake. It needed three minutes for each one, and the random programs showed almost nothing. Now it looks for the first one of 200 that shows the mistake, and runs the programs with collections only if there is none.
- The row "nothing is wrong" had one hit: a program that needs 119 s with a collection at every call, and was stopped. The seeds begin behind it now.
- The mistake "`$erase` calls `settle` before it looks at `died`" passed all directed tests. The memory of a record keeps its contents after it was given back, so `died` was still right. With `collect: 'stress'` the store overwrites it, and one random program showed the mistake. Two goals for exactly this case are in the tests now, and the test "a call sees …" runs on the interpreter in stress mode.
- I stopped two runs. The copies of the app stayed behind, because the script was waiting in `spawnSync` and could not clean up. I removed them by name. The script waits without blocking now.

### What I learned
- The mistake "`$open` runs after `$fetch`" cannot be seen, and it is none: nothing gives memory back between the two, and if `$fetch` fails, no goal has run in the meantime. What has to hold is that `$open` runs before the body. The guide says it in this form, and the mistake "`$open` runs only when the call comes back" is found by three tests.

### What was tricky to build
- A mistake can make a program run forever, so each one runs in a process with a limit.

### What warrants a second pair of eyes
- N/A

### What should be done in the future
- N/A

### Code review instructions
- `sources/34-planted-mistakes.txt` next to Section 11 of the guide.

### Technical details
- `node --conditions=ctk-source --stack-size=4000 scripts/34-planted-mistakes.ts 200 0/2`, and `1/2` beside it.

## Step 5: What a planted mistake proves

Several rows of the planted mistakes were not evidence, for four different reasons. The script is repaired, one loop of `$open` turned out to be unnecessary, and two tests are sharper.

### Prompt Context
**User prompt (verbatim):** (see Step 1)

**Assistant interpretation:** The coordinator wrote that the script copies the live worktree again for each mistake, and that a commit during a run can make a mixture that fails without any mistake. The app has to come from a commit, run without a mistake first, and time limits have to be checked.

**Inferred user intent:** A table of planted mistakes in which each line means what it says.

**Commit (code):** `6906c7c` — "prolog: test a reader whose place another choice point has taken, and a heap with room for one copy"; `71e88b6` — "prolog: a call that goes on leaves the newer readers to settle"

### What I did
- Rewrote `scripts/34-planted-mistakes.ts`: the app comes from a commit once, runs without a mistake first, and a stop counts only if the app without the mistake needs less than a third of the limit at that moment.
- Took the loop out of `$open` that removed the newer readers when a call goes on.
- Two tests: a reader whose choice point has been cut off while others stand at its place, and a large clause in a heap that has room for one copy and not for two.

### Why
- The table is the argument that the tests can see a mistake. A row that is there for another reason is worse than no row.

### What worked
- `scripts/37-random.ts`, a minute on three kinds of runs with the code of `71e88b6`: 86 programs agree, 4 do not end in the reference. The laptop had a load of 30.

### What didn't work
- Three mistakes did not compile (a label without a jump to it), so everything "noticed" them. They are written as conditions that are always true now, and the script checks that a small program compiles.
- Two rows said "47, with collections" and "22, with collections". Program 47 alone needs 19 seconds with a collection at every call, and program 22 was stopped because the laptop was busy. Neither had shown anything.
- The mistake "nobody asks for room in the heap for the copy" passed the test that was written for it, two times. With 1 MB there was room for one more copy. I made the heap 640 KB, and did not run the mistake again before `6906c7c`. The run with the repaired script said "none" for it: the copy had the size of all that was alive, and after a collection the heap may grow to twice of that, so each copy began behind a collection. The test has a copy now that is a little smaller than what is alive. Then a second one follows without a collection, and goes over the end.
- The mistake "only the address of the choice point is compared" passed everything, because the answers stay right and a clause only waits longer.
- The last row of one part ran while I edited `test/store.test.ts`.

### What I learned
- The mistake "a call that goes on leaves the newer readers" is none. Their choice points are above the present one, so the next `settle` finds them. 71e88b6 corrects no wrong behaviour; it takes out code on which nothing depended.

### What was tricky to build
- A limit in seconds means something different when the load of the laptop goes from 5 to 30. So the script asks the app without the mistake at the moment of the stop.

### What warrants a second pair of eyes
- `$open` in `src/store.ts`: that a reader above the present call can stay until the next `settle`.

### What should be done in the future
- N/A

### Code review instructions
- `sources/34-planted-mistakes.txt` says for each row from which commit it is.

### Technical details
- `COMMIT=71e88b6 node --conditions=ctk-source --stack-size=4000 scripts/34-planted-mistakes.ts 200 0/1 'NAME,NAME'`

## Step 6: The merge with part A

Both halves are in one program now. Section 10 of the guide had listed where they touch. It was right about the places, wrong about one of them, and it did not name two others.

### Prompt Context
**User prompt (verbatim):** (see Step 1)

**Assistant interpretation:** The coordinator read the change up to `71e88b6` without a finding, and asked for the merge of `origin/ctk/logic-phase-2`, which has part A at `81c91c8`: go through Section 10, write a test for the names that a run has made, test stored clauses with such names at a collection at every call, and check `clause/2` and `retract/1` with goals that part A compiles in line. Then one `npm test`, a minute of random programs, the conformance count and one timing request.

**Inferred user intent:** One Prolog that has everything of phase 2, without mistakes that neither half could have shown.

**Commit (code):** `6aa9280` — "Merge ctk/logic-phase-2 (built-in predicates) into ctk/prolog-003-clauses"

### What I did
- `git merge --no-commit --no-ff origin/ctk/logic-phase-2`: conflicts in twelve files. Then I read the whole difference between part A and the result, because what git merges without a conflict can be wrong as well.
- `start` writes zeros over the entries `PROC` behind the first ones.
- The image of the store is made before any code.
- One value `none` in `compile.ts` is the slot for all names without a compiled predicate.
- `'$skeleton'` is gone. `dynamic/1` and `abolish/1` use `functor/3`, and with it most of my own checks of names and numbers went, too.
- Three tests in `test/store.test.ts`, and three mistakes for them in `scripts/34-planted-mistakes.ts`.
- The earlier rows of the planted mistakes again, first their random programs and then their fixed tests.

### Why
- The goals of the store did not become rows of `DIRECT`: `$first`, `$next` and `$fetch` need code of their own in any case, and for the other goals the table would be longer than the five lines that they have now.

### What worked
- `scripts/37-random.ts 9000 60` on the merged code: 68 programs agree, 2 do not end in the reference (`sources/37-random.txt`).
- The conformance table: 187 of 210, as in part A.

### What didn't work
- `src/goals.ts(33,47): error TS2741: Property 'skeleton' is missing in type …`: git had kept the declaration of a function that both sides no longer had. The type check found it.
- The timing request was sent with `--detach` and the configuration unlinked afterwards, so `gate -- wait` did not fetch the results. They are copied from `uu:ctk-uu/results/`.

- The three tests passed at their first run, and one of them did not test what it was for. The mistake "the image of the store is made last" passed everything. The query `f(E), X is E` changes nothing, so the program has no store and `f/1` is compiled. I put `retractall(p(0))` behind it, and the test still passed with the mistake: another clause of the same program has `=..`, whose clauses contain `$functor`, and then `$eval` gets all functions. In a program of its own the mistake gives `error type_error(evaluable,max/2)`, and the merged code gives `X = 2` (`b939b2a`).
- I wanted to keep the fixed tests of the earlier rows from the first script. Three of these rows ran again, and one had named a test that does not fail ("a full store keeps the side area" and "a call sees"): the old limit was three times the normal time and five seconds, on a laptop that got busier. So I ran the fixed tests of the other nine again, too.

### What I learned
- Section 10 said that `start` of part A sets the end of the rows back. It does not, and must not: terms of the program's text do not depend on it, but the rows are linked into chains and buckets. So the rows stay, and only what the store knows about them goes.
- `$eval` contains the functions whose names are known when it is made. For `f(max(1, 2)).` in a dynamic predicate and `f(E), X is E`, my image came too late, and the answer would have been `type_error(evaluable, max/2)`. Section 10 did not have this.
- Both halves had `'$atom'/1` and `'$name'/2` with different meanings, in different lines of `library.ts`. There was no conflict for them.
- A program that makes names and runs terms as goals has all of the library, so it has a store now, too.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- The order in `compile.ts`: `image` before `side`, `goalFunctions` and the others, and `begin.procs()` after `tables`, which gives every name its row.

### What should be done in the future
- Random programs with names that are made at run time. The reference for programs that change themselves does not have `atom_concat/3` or `=..`.

### Code review instructions
- `git diff origin/ctk/logic-phase-2 -- apps/prolog/src` shows what this part adds to the other one.

### Technical details
- `npm run -s gate -- timing --label prolog-003-merged --detach`: r12470, passed. Output: `sources/prolog-003-merged.md`.

## Step 7: The second merge, and one program for many questions

Part A had changed its tests: one compiled program answers many questions. This came in with `e0b6945`. My tests have the same form now. The merge had one mistake in it that no conflict showed.

### Prompt Context
**User prompt (verbatim):** (see Step 1)

**Assistant interpretation:** The coordinator reviewed the merge up to `b6d1023` without a finding and asked for `e0b6945` on top. It also asked one question. `together` puts the tables of names and `nextRow` back before each question: does anything of the last run stay behind then that `$reset` would have cleared? After that: my tests in the new form if `npm test` takes more than 8 CPU minutes, one `npm test`, and the rest of the last list. No further random programs or planted mistakes.

**Inferred user intent:** A tree on which the large round for phases 2 and 3 can start.

**Commit (code):** `d2d9f60` — "Merge ctk/logic-phase-2 (tests in which one program answers many questions) into ctk/prolog-003-clauses"

### What I did
- `git merge --no-commit --no-ff origin/ctk/logic-phase-2`. Conflicts: `.gate.d/10-suites-packages.ts`, `README.md`, `test/random.ts`, `changelog.md`.
- `foundChanges` in `test/random.ts` takes a group of programs, like `found`. `d/1`, `e/2` and `c/0` are declared as dynamic also under the names that they have in a group (`d_3/1`).
- The question of the coordinator, by reading and with a small script: one program is asked four times.
- `test/store.test.ts`: `check(program, rows)` and `agree(goals)` ask all goals of a test at once. All goals that were written down are still asked.

### Numbers
- `batch npm test -w apps/prolog` on `b6d1023`, before this merge: 133 and 133 tests, none fails; 4,663 s of CPU time, 36:36 minutes.
- The same on the final tree: 128 and 122 tests, none fails; 453.57 s user and 7.94 s system, 5:28 minutes. So it is 7.7 minutes of CPU time. `test/store.test.ts` alone takes about 60 s in each run.
- Part A has 115 and 110 tests, and this part 13 and 12. The gate expects 128 and 122.
- The conformance table is one of these tests, and its count is still 187 of 210.
- There is no second timing request. In the generated code this merge only leaves out the second test in `$unify` and `$note`. The times of r12470 are from before that.

### What I found
**The answer to the question is yes.** The entries `PROC` do not lie between `at.symbols` and `at.heap`. They lie behind the choice points, in front of the store. `fresh` put `nextRow` back, so `$reset` saw no new row and cleared nothing, and the entries of the last question stayed. The next name that a run made got the same row, with `first` and `last` of a record that no longer existed. The question

`atom_concat(foo_, '1', N), G =.. [N, a], catch(( call(G), R = known ), error(R, _), true), assertz(G), H =.. [N, X], call(H)`

four times (the third time with `bar_` and without the `assertz/1`), before the repair:

- on Mid and Wasm: the right answer, then `no`, `no`, `no`
- natively: right each time. The host cannot write into that memory, so `nextRow` stays, and `$reset` clears the entries.

`fresh` puts the area from `at.procs` to `at.store` back as well, and all three engines are right. Nothing else stays: the header of the store with the lists of free blocks and the end of the readers is in the image that `$reset` copies, and so is the first free block. What stands behind that is in no list. No other program puts `nextRow` back, so this was only possible in the tests. "a run forgets the predicates that the last one made and named" asks the question twice in one program now.

### What didn't work
- My tests in the new form took longer than 170 s in the second run at first, and `timeout` ended them before they had printed a line. Run one by one, three things were slow on the interpreter with `TK_CHECKS=1`: a collection at every call, loops of 20,000 steps (more than 60 s), and a large clause (more than 60 s). Now the interpreter collects only when it has to, and the long loops run on Wasm in both runs, as they did before.
- The base of the random programs was `stress` for a moment, which would have changed what `scripts/36-rv32.ts` and `37-random.ts` do. It is `large`, and the caller asks for a collection at every call.

### What is less than before
- Each goal ran on the interpreter and in one of four other ways, in each run of `npm test`. Now it runs on Wasm and natively in the first run, and on the interpreter with two sets of options in the second.
- 140 random programs that change themselves in both runs together, instead of 140 in each.
- A full store is tested on Wasm and natively, and no longer on the interpreter.

### What I learned
- "From `symbols` to `heap`" was a complete description of what a run changes about names until this part added an area elsewhere.

### What warrants a second pair of eyes
- `fresh` in `test/together.ts`: an area that a later part adds for names has to go in there.

### Code review instructions
- `git diff origin/ctk/logic-phase-2 -- apps/prolog/test/together.ts apps/prolog/test/random.ts`, then `test/store.test.ts`.
