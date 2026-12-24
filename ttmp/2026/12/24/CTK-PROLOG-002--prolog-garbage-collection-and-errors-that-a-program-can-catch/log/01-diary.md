---
Title: Diary
Ticket: CTK-PROLOG-002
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
Summary: "Design of the ticket: why native tak became slower, defects of the trial and of the reference, the prototype of the collector and of catch/3, and measurements."
LastUpdated: 2026-12-24T04:00:00-05:00
WhatFor: Evidence for the design guide.
WhenToUse: To see how a decision was reached, or to repeat a measurement.
---

# Diary

Commands in this diary run in the worktree `logic-prolog`, or in a copy of it with the prototype, which `scripts/00-prototype.sh DIR` makes. The outputs are in `sources/`.

## Step 1: The slower tak, and the trial's limits

I read the brief, P7 and P4 in the work packages, Sections 13, 15 and 17 of the implementation guide, Chapter 10 of the textbook, and the trials' patches 0006, 0007, 0008 and 0010. Two questions came before the design: why machine code of `tak` is 3.6% slower since CTK-PROLOG-001, and which limits the trial has that its README does not name.

### Prompt Context
**User prompt (verbatim):** "Create and fill out new tickets as you progress and check them off in the parent ticket." And for the guide: "for each Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical."

**Assistant interpretation:** The coordinator gave me this ticket (brief: `sources/01-brief.md`). Step 1 is the design guide for P7 and P4 with its measurements and prototypes. No change in `apps/` before the review.

**Inferred user intent:** Prolog programs that run for a long time in a fixed amount of memory, and that can handle their errors.

**Commit (code):** none

### What I did
- `scripts/01-native-tak.ts`: the assembly of both versions of `tak`, function by function, and the cycles of both with `tak/4` at each of the four places that it can have in a cache line. Output: `sources/02-native-tak.txt`.
- `scripts/02-trial-defects.ts`: 17 small programs on the trial. Output: `sources/03-trial-defects.txt`.

### Why
- P7 changes the entry of every predicate. If an unexplained 3.6% stays in the numbers, nobody can say what P7 costs.

### What worked
- The instructions of every function that runs in `tak` are the same in both versions. Only `redo` differs, and it does not run. The functions stand in another order since CTK-PROLOG-001, so `tak/4` begins at address 48 modulo 64 instead of 0.
- Both versions execute 8,060 thousand instructions for one answer. With `tak/4` at 0 or 16 they need 1,741 to 1,753 thousand cycles, at 32 1,778, and at 48 1,794 to 1,801. At the same place, both versions differ by 0.4% at most.

### What didn't work
- Timing on the laptop showed nothing: in three runs the time of the same machine code was 405, 513 and 459 µs, because the clock rate changes. `perf stat -e cycles:u` gave numbers that repeat.
- My first list of trial defects printed large answers, and the host stopped with `Maximum call stack size exceeded` while it read them. That is the host's reader and not the trial's collector. The programs now keep their terms inside a predicate `t`.
- `git archive … tsconfig.json` in `00-prototype.sh`: `tar: This does not look like a tar archive`, because there is no such file and the error went to `/dev/null`. The script now archives everything but `ttmp`.

### What I learned
What the trial does wrong, beyond its README:

1. Its marking stack holds a quarter of the heap's cells, and it pushes every cell. A list of 100,000 elements in a heap of 1 MB stops the engine.
2. The trail has no test and no collection. A program that cuts in each step fills it before the heap asks for a collection: `memory access out of bounds`.
3. A result of `is/2` between 28 and 32 bits still stops the engine. Only an overflow beyond 32 bits becomes an error.
4. `$copy` calls itself for every argument but the last. A term that is nested 100,000 deep in its first argument overflows the host's stack.
5. A full heap, a full side area, and a copy of a term that contains itself end with `unreachable`.
6. The poison of its stress test overwrites only what is freed in the heap. Dead words of environments and choice points stay readable, so a wrong table of live variables is not found that way.
7. `call(1)` is an existence error for `(-)/0`.

### What was tricky to build
- One shared object for each place of `tak/4`: the script replaces the `.p2align 4` in front of the function by `.p2align 6` and a `.skip`, and checks the address with `nm`.

### What warrants a second pair of eyes
- The explanation covers the laptop's processor (Tiger Lake). uu has another one. The same cause is likely there, but I have not measured it.

### What should be done in the future
- Compare machine code with its functions at several places. `scripts/05-cost.ts` does so.

### Code review instructions
- `node --conditions=ctk-source --stack-size=4000 scripts/01-native-tak.ts 20`, about 30 s.

### Technical details
- The programs of `02-trial-defects.ts` need the checkout with the trials: `TRIALS=…/logic-trials`.

## Step 2: The prototype, and two mistakes of the reference

I wrote the prototype in a copy of the app: the collector as a function that the entry of a predicate calls, copies in a side area, `catch/3`, `findall/3`, and errors of arithmetic. Then I compared random programs, normally and with a collection at every call. The first differences were not mistakes of the prototype.

### Prompt Context
**User prompt (verbatim):** (see Step 1)

**Assistant interpretation:** Decide the open questions of the brief with running code.

**Inferred user intent:** (see Step 1)

**Commit (code):** the prototype is `sources/01-prototype.patch`

### What I did
- New files `collect.ts` and `side.ts`, changes in `machine.ts`, `compile.ts`, `goals.ts`, `clauses.ts` and `library.ts`.
- `test/collector.ts` in the prototype: the collector once more in TypeScript, on the host's side. WebAssembly calls it before and after each collection. It compares the marked cells, and then every address: heap, arguments, environments, choice points, trail.
- The random generator for goals now also makes `catch/3`, `throw/1` with terms, `findall/3` and arithmetic with errors.

### What worked
- The 17 rows of the conformance table for P4 pass, as do the control programs of the trial, on WebAssembly and as machine code, with and without the optimizer, and with a collection at every call.
- The first 200 random programs with goals and the first 197 without agree with the reference, and the 5,067 collections in the run with a collection at every call agree with the host's collector.

### What didn't work
- `block skip36 already ends with jump: b.at(another block) first`: I built the step of a loop before I had bound the block in which it belongs.
- The first difference: `catch(findall(U,1,U), E, true)`. The reference ends with the error instead of catching it.

### What I learned
Two mistakes of the textbook's complete system (`logic/textbook/lib/05.js`):

- **`findall/3` hides every `catch/3` around it.** It runs its goal in a goal list of its own that ends with `next: null`, and `raise` looks for the catcher along `next`. `catch(findall(X, throw(a), _), E, true)` ends with the error `a`. The standard and the book's own text want `E = a`.
- **An error of a built-in predicate loses values.** `throw/1` copies its term, the built-in predicates do not. `raise` first goes back to the state of the `catch/3`, and that takes values away from the variables in the error. `catch((G = 1, \+ (X, G)), 1, true)` ends with `type_error(callable, (X, _))` instead of `type_error(callable, (X, 1))`.

The prototype corrects both in `test/reference.ts`. The right place is the textbook itself, which is a decision for the review.

### What was tricky to build
- In `$copy`, a list cell has no word that only the list uses. If the first word leads to the copy, a reference to the variable in that word finds the list instead. The function tells the two cases apart by how it got there (guide, Section 11).

### What warrants a second pair of eyes
- The proof that the marking stack never holds more than a third of the cells in use.

### What should be done in the future
- N/A

### Code review instructions
- Begin with `src/collect.ts` and `test/collector.ts` of the prototype.

### Technical details
- Command, in the copy: `node --conditions=ctk-source --stack-size=4000 p7/06-random.ts watch 1 200`. An earlier version of this step said 7,110 collections. That number was the sum of two lines of a counter that never went back to 0.

## Step 3: What the cold paths cost, and a defect on `main`

The prototype was correct in all comparisons, and slower than before in arithmetic. I looked for the reason in the machine code. While I wrote down what `MARGIN` promises, I found that the promise does not hold, neither in the prototype nor on `main`.

### Prompt Context
**User prompt (verbatim):** (see Step 1)

**Assistant interpretation:** Answer the brief's question how the cold path is kept out of the hot code, with measurements, and state the limits of the memory exactly.

**Inferred user intent:** (see Step 1)

**Commit (code):** the prototype and its scripts, `docs(prolog): prototype of the collector and of catch/3, with its experiments`

### What I did
- Read the assembly of `tak/4` in both versions. Measured with `scripts/05-cost.ts`, which builds each version at four places in memory.
- `bounds(term)`: a test for 32 bits only where the operands allow such a result.
- `scripts/10-rv32.ts`: random programs with a collection at every call on the RV32 emulator, and cycles on the model of the ESP32-P4.
- Tried two changes that take work out of the hot path (`sources/02-frames-aside.patch`), and left them out.
- `scripts/11-returns.ts`, and the heap test in front of returns.

### Why
- "Errors cost nothing, the tests were there before" was my first assumption. It is wrong: the values that live across a cold call need registers which every function saves.

### What worked
- `bounds`: the instructions of `queens` go from 5,697 to 5,573 thousand without a collector (before the ticket: 5,432).
- The two changes of the patch help on RV32 (`qsort` from 1.081 to 1.027 of the old cycles, `primes` from 1.169 to 1.110). On x86-64, storing the values in memory changed `tak` from 1.104 to 1.110, `queens` from 1.085 to 1.081 and `primes` from 1.053 to 1.047 of the old cycles, which is noise.

### What didn't work
- `bounds` broke the compiler for expressions that need no test at all. `Z is 9999 * 9999` led to `verify-ssa: q0/2: 5 problems, jump (jump) in ok38 uses %151, which does not dominate it`: the cold block had no way into it. My first correction asked for the predecessors of the block after it was made: `slow13 has no terminator`. Now it is decided before any block exists. The first run of `10-rv32.ts` found this, because its random programs contain `9999 * 9999`.
- **The heap runs over on returns.** `f(N, X) :- M is N - 1, f(M, Y), X = g(Y, N, N, N, N, N)` writes a term in each return and calls nothing. In a heap of 1 MB: `N = 31000` ends with `unreachable`, `N = 40000` answers `no`, which is wrong, `N = 60000` ends with `memory access out of bounds`. `main`, the trial and my prototype did the same. All random programs had missed it, because they are not deep.
- `rm -rf` with a variable in the path was refused by the safety check of the shell. I kept the old copies and used new directories.
- A planted mistake can make a program run forever, and my script waited ten minutes for it. The script now runs the programs in a process of their own and stops it after 6 seconds of silence.
- Cycles measured while three other jobs ran were useless: one version of `nrev` needed between 8,197 and 10,737 cycles. I repeated these runs alone.

### What I learned
- The tests of a limit have to be checked from the side of the promise ("between two tests at most …"), not from the side of the tests that exist.
- On RV32 many predicates have no frame. One ordinary call in a cold block gives them one: a test of the stack, and the return address stored and loaded.

### What was tricky to build
- The return test needs no new kind of root. Before a return, `cp` and `e` have already been set back to the clause outside. This is the state of a call without arguments.

### What warrants a second pair of eyes
- The two places that test the heap now, entry and return, and the claim that at most two clauses lie between them.

### What should be done in the future
- A ticket for the backends: store values that live only across cold calls inside of the cold blocks, and make the frame there.

### Code review instructions
- `scripts/11-returns.ts`, then `body` in `src/compile.ts` of the prototype.

### Technical details
- `bounds` before and after, laptop, `05-cost.ts native 5 tak,queens,primes`, instructions without a collector: `tak` 8,524,397 and 8,428,119, `queens` 5,697,252 and 5,573,420, `primes` 98,183 and 97,890.

## Step 4: Do the tests find mistakes, and does the comparison hide any?

I planted mistakes in the collector, one at a time, to see which tests notice them. This showed gaps in the fixed programs. Then a random run did not end, and that led to two mistakes outside of the collector: one in the reference, one in the comparison.

### Prompt Context
**User prompt (verbatim):** (see Step 1)

**Assistant interpretation:** The guide must not say "tested" where a test could not have failed.

**Inferred user intent:** (see Step 1)

**Commit (code):** the prototype's tests and `scripts/07-planted-mistakes.ts`, with this step

### What I did
- `scripts/07-planted-mistakes.ts`: 26 changes of the prototype's source, each run on 60 random programs and on fixed programs.
- Compared `HB` too in `test/collector.ts`, and added fixed programs.
- Ran the app's own tests on the prototype: 11 fail. I read the reason of each.
- Read the call stack of the random run that did not end (`kill -USR1`, then the inspector of node).

### Why
- A comparison that never fails says nothing until one has seen it fail.

### What worked
- With the fixed programs, every planted mistake is noticed by at least one test.

### What didn't work
- At first five changes were noticed by nothing: the order of a choice point and its trail, an entry that stays, `HB`, `TR` of the choice points, and an error in a test in front of a cut that goes to the next clause. The first three only waste memory, and the fixed programs compared answers and not memory. Now they compare both. The last one had a program, `error in a test`, but the script threw away the answers in front of an error. With the mistake the program gives an answer and then the error. Now all answers count.
- `06-random.ts stress 204 200 native` ran for 13 minutes at 100% of one processor. The last child process was 10 minutes old, so it was no slow run. The stack of node: `CONTROL.findall/3`, line 473 of `logic/textbook/lib/05.js`, program 150 of the seed. The **reference** follows the third argument of `findall/3` to its end, and the list contained itself. `scripts/13-reference-endless-list.ts` shows it: `exit 124` after 5 seconds.
- While I corrected this I read the comparison again: `if (/contains itself|call stack|out of bounds/.test(message)) continue;`. An engine that reads a freed cell in the stress mode ends with `out of bounds`. Such a program was left out and not even counted. The line is from CTK-PROLOG-001, where a full trail ended like that. I removed `out of bounds` and count every program that is left out, with its reason. In 300 programs of the stress mode with seed 202, 5 are left out, all with "the reference gives up". So nothing was hidden in this run. All other random results and the table of planted mistakes were made again.

### What I learned
- "295 of 300 agree" needs the reason for the other 5 next to it.

### What was tricky to build
- The reference cannot copy a term that contains itself (`a term is nested too deeply`), so such programs cannot be compared at all. The adapter makes it give up in `findall/3` too.

### What warrants a second pair of eyes
- `CYCLE` in `test/random.ts`: `call stack` is still accepted, because `$unify` calls itself.

### What should be done in the future
- Correct the textbook (three mistakes, Section 17.2 of the guide), if the review agrees.

### Code review instructions
- `scripts/13-reference-endless-list.ts textbook` with a time limit, then `CYCLE` in `test/random.ts` of the prototype.

### Technical details
- Left out by the reference: seed 202, `stress`, `{"the reference gives up":5}`.

## Step 5: The final measurements, and the guide

I repeated the measurements on the final prototype and put them into the guide. The times on this laptop were not usable, because other work was running all the time.

### Prompt Context
**User prompt (verbatim):** (see Step 1)

**Assistant interpretation:** Every number in the guide needs a file and a command.

**Inferred user intent:** (see Step 1)

**Commit (code):** the guide, with this step

### What I did
- `05-cost.ts native 8`, `10-rv32.ts` again. RV32 gives the same numbers as before, now with the stricter comparison.
- `scripts/14-cost-wasm.ts`: instructions of V8's optimized code, by `perf stat` and the difference of two numbers of rounds.
- Read all parts of the guide again and compared them with the outputs.

### Why
- `05-cost.ts wasm` gave 1.357 of the old time for `queens` with the collector. The guide said "the collector costs little". One of the two had to be wrong.

### What worked
- Instructions repeat under load, if V8 runs with one thread.

### What didn't work
- Time of WebAssembly, `05-cost.ts wasm`, load average 12 to 14: `queens` 1.357, then 1.017 and 1.083 in two more runs. `tak` 1.166, 1.071, 1.128. I use none of these.
- The first version of `14-cost-wasm.ts` took the least of three differences. If the shorter run was disturbed, its difference was too small, and once it was negative (`nrev`, cycles: -0.780 of the old ones). Now the script takes the least count of each run first, runs V8 with one thread, and prints how far the counts lie apart.
- The cycles of `sources/02-frames-aside.patch` in the last run (`tak`, one version: 2,384 to 3,137 thousand). The guide shows only its instructions.
- My first explanation for the cost of `nrev` on WebAssembly was the frame, as on RV32. The listing of `node --no-liftoff --print-wasm-code` shows the same first instructions of `app/3` in both versions, so this is not the reason. `app/3` grows from 5,752 to 8,300 bytes, and I have not found out where in it the additional instructions are.

### What I learned
- An explanation that holds for one backend is only a guess for the next one.

### What was tricky to build
- The prologue in V8 is there in both versions, so only the count of executed instructions shows a difference.

### What warrants a second pair of eyes
- Section 15.2 of the guide: what it says about V8 is measured and not explained.

### What should be done in the future
- Timing on uu, with the design built.

### Code review instructions
- The guide, Sections 4 to 12, next to `sources/04-example.txt`. Then Section 22, the open questions.

### Technical details
- `14-cost-wasm.ts nrev,tak`: instructions before, without and with the collector: `nrev` 29,630, 32,283, 33,285. `tak` 9,350,816, 9,710,053, 9,733,943. The counts of one version lie at most 0.29% apart.

## Step 6: The heap at returns (design step 1)

The build begins. The first change corrects a defect that `main` has had since the first version of the app: clauses that end one after the other can write behind the end of the heap. It stands alone in its commit.

### Prompt Context
**User prompt (verbatim):** "The design of CTK-PROLOG-002 is accepted: build it (step 2 of the brief), in the steps of Section 20, P7 before P4. […] The heap fix is step 1 of this ticket and gets a commit of its own. #141 stays as it was verified, and lists the defect as known. Add a test with the default sizes, or explain why one with small areas is enough. […] No special code in the app. I propose a backend ticket to the user. `packages/backend/src/rv32/wrapsplit.ts` already keeps some paths free of a frame. Write down in the diary why it does not help here; that is where such a ticket starts. […] When it is finished, report back before you write the vault report. I review the code first." (from the coordinator)

**Assistant interpretation:** Build the thirteen steps of the guide, each with tests, a diary entry and a commit.

**Inferred user intent:** A Prolog that runs long programs in constant memory and lets them catch their errors, with evidence that can be repeated.

**Commit (code):** with this step

### What I did
- `test/programs.test.ts`: a program whose clauses each build a term behind their last call. With a heap of 1 MB (20,000 to 60,000 levels), and with the default sizes (500,000 and 800,000 levels).
- Ran it on the code before the change, then changed `src/machine.ts` (`CLAUSE` 60 KB, `MARGIN` 128 KB) and `src/compile.ts` (`body`: a chunk behind a call that has written cells tests the heap before it returns).
- The tests of the environments and of the choice points use `CLAUSE`: one clause makes one environment and one choice point.

### Why
- The test at the entry of a predicate is a promise about what can be written until the next one. Returns enter no predicate.

### What worked
- The new test fails on the old code and passes on the new one. `programs`, `link`, `control`, `errors` and `trace`: 34 pass, 0 fail.

### What didn't work
- On the old code the test did not fail at its first number: at 31,000 levels the run ends with `unreachable`, which is also the message for a full heap. It was luck; the overwritten environment led to a trap. 35,000 gives `table index is out of bounds`. So the test has four numbers and not one.

### What I learned
- **Why the shrink-wrapping of the backends does not help with cold blocks.** I read `packages/backend/src/rv32/wrapsplit.ts`, the part "shrink-wrapping" of `rv32/emit.ts`, and `x64/shrink.ts`. There are three reasons, and each of them is enough:
  1. All three look for a path that ends in `ret` (`returns` in `wrapsplit.ts`, `wrap` in `emit.ts`, `shape` in `shrink.ts`, which also accepts `trapc`). A predicate of this app never returns: every path ends in `tailjmp` or `tailjmpr`.
  2. In `emit.ts` a block that can be reached from a block with a frame has the frame as well. A cold block of an arithmetic goal goes back to the fast path. So everything behind the first such goal has a frame, although only the cold block needs it. The pass knows "the frame from here on", not "the frame around this block".
  3. `splitEntryRanges` splits only the values of the entry block, at the entry's branch. Our cold blocks hang on later blocks, and the values that must survive the cold call are made in between.
- The ticket for the backends would therefore need: a tail transfer counts as a path without a frame; a cold block that makes the frame and gives it up again before it goes back; and values that live across calls in cold blocks only are stored in those blocks. The a64 backend has no shrink-wrapping at all.

### What was tricky to build
- Nothing at this step. The state at the new test is that of a call without arguments, because `cp` and `e` belong to the clause outside already. Steps 2 and 4 make use of that.

### What warrants a second pair of eyes
- `s.h !== h0` in `body` compares SSA values and not numbers: a chunk that writes nothing keeps the same value, and only such a chunk goes without the test.

### What should be done in the future
- Check the three reasons with the finished code (step 13), by counting the functions with a frame.

### Code review instructions
- `git show` of this commit; the test is `clauses that end one after the other do not write over the end of the heap`.

### Technical details
- `node --conditions=ctk-source --stack-size=4000 --test --test-name-pattern='one after the other' test/programs.test.ts` on the old code: `AssertionError: 35000`, `RuntimeError: table index is out of bounds at f/2 2.1`.

## Step 7: Corrections of the textbook, and room for errors (design step 2)

The three mistakes of the reference are corrected in the textbook itself, so the adapter of the app needs no corrections. Full memory is now an error of the program and not a trap.

### Prompt Context
**User prompt (verbatim):** (see Step 6)

**Assistant interpretation:** (see Step 6)

**Inferred user intent:** (see Step 6)

**Commit (code):** eca2379 (textbook), and with this step

### What I did
- `logic/textbook/lib/05.js`: the last cell of `findall/3` has the goals behind the call after it; `raise` copies the term if there is a `catch/3`; `walk` stops at a list cell that it has seen. Checks in `checks/05.js`, written first, and a line in the notes `lib/05.md`.
- `src/side.ts` with `$throw` and `$full`, `library()` in `src/machine.ts` for functions that are built when something calls them, `sideBytes` instead of `trailBytes`.
- `$no_more` returns 2 if a term is thrown. `redo` clears that word first.
- Tests: full environments, a full heap and full choice points on all three engines, each twice, with the answer in front of it; and `redo` behind the error gives 0.

### Why
- An error for full memory cannot be built in the heap, so its place has to be there before.

### What worked
- `npm test -w logic/textbook`: 20 pass, 0 fail (68 seconds).
- Of the app, all tests with errors, areas and random goals: 28 pass, and one that expected `heapBytes` in the message of a trap.

### What didn't work
- My first check of the endless list called `P.writeq(r.error)`, but `P.run` gives the error as text: `TypeError: Cannot read properties of undefined (reading 'map')`.

### What I learned
- The endless loop was not only in `findall/3`. `itemsOf`, which `sort/2`, `=../2` and `atom_chars/2` use, followed such a list too and collected its elements until memory was full. P5 compares these predicates with the reference, so it would have met this.
- The mistake of `raise` cannot show in Chapter 4: its errors contain only numbers, atoms and copies.

### What was tricky to build
- `raise` copies only if some `catch/3` is in the goal list. A term that contains itself cannot be copied, and an error that nobody catches is printed with `…` today. That stays.

### What warrants a second pair of eyes
- The size of the trail. Each entry is another cell of the heap, because a cell with a value gets no second one before the first is taken back. So a trail of the heap's size cannot be full, and nothing tests it.

### What should be done in the future
- Nothing.

### Code review instructions
- `src/side.ts`, then `define` in `src/compile.ts`: `full` goes on to `fail`, whose choice point is the one that `$full` has set.

### Technical details
- The design lets `redo` give 2 again behind an error (one of the 11 changed tests of the prototype). Clearing the word in `redo` keeps the old behaviour, so that test stays as it was.

## Step 8: The table of live words, and marking alone (design steps 3 and 4)

The compiler now says for each table slot which words the code behind it still reads, and the collector marks the cells that a run can reach. Nothing moves yet, so a mistake in the table shows without other mistakes in the way.

### Prompt Context
**User prompt (verbatim):** (see Step 6)

**Assistant interpretation:** (see Step 6)

**Inferred user intent:** (see Step 6)

**Commit (code):** 9d8db80 (table), 6cc1cb3 (marking)

### What I did
- `Slot` and `slotTable` in `src/collect.ts`, `alive` and the map `live` in `src/compile.ts`. The table stands behind all other areas, because its size is known only when all code is made.
- `max`, the slow path at the entry of a predicate and at a return, and `$collect` with phases 1 to 3.
- `test/collector.ts`: the same work with sets on a copy of the memory. The option `watch` calls the host before, during and after a collection.
- `test/random.ts` counts why a program is left out, for programs without goals as terms, too. `out of bounds` is a failure now.

### Why
- The table is the part that later packages can break most easily, so it has a test that prints it for the example of Section 6.2.

### What worked
- The marks are the same in the seven programs and in 400 random runs. Two of the runs were left out ("no end").

### What didn't work
- I committed the marking with a failing assertion: `queens` had 3 collections, and the test asked for more. I had not chained the commit behind the result of the tests. The commit was local, so I amended it, with `first` chosen for each program.
- `block ok35 already ends with jump`: `c.bind(next)` was the last element of an array literal whose other elements emit values. An array literal is evaluated from left to right, so those values landed behind the jump. `bind` has to come first.

### What I learned
- One function `test()` in `src/compile.ts` is enough for both places that test the heap. The prototype had the slow path twice.

### What was tricky to build
- In the stress mode `$collect` itself must leave a normal limit: a predicate that asked for room would otherwise collect without an end. The entry sets the limit to 0 for the call after it.

### What warrants a second pair of eyes
- `alive(r, k)`: a word counts if it has a value when chunk k begins, and chunk k or a later one reads it. "Has a value" means that its variable stands in the head or in an earlier chunk.

### What should be done in the future
- Nothing.

### Code review instructions
- `test/collect.test.ts`, first test, next to Section 6.2 of the guide.

### Technical details
- Options for tests: `collect: 'stress'`, `first`, `watch`.

## Step 9: Moving the cells, and the limits (design steps 5 and 6)

The collector is complete. The second pass of `npm test`, with `TK_CHECKS=1`, now runs every test with a collection at every call and overwrites what is given up.

### Prompt Context
**User prompt (verbatim):** (see Step 6)

**Assistant interpretation:** (see Step 6)

**Inferred user intent:** (see Step 6)

**Commit (code):** with this step

### What I did
- `src/collect.ts`: early reset, counting, correcting, sliding, stress mode, and the limit for the next collection with `want`.
- `$body` gives 2 if the heap has no room. `call/1` then begins again, with a collection in front that has to find more than there was.
- 16 fixed programs, one for each place that can hold a cell (`ROOTS` in `test/collect.test.ts`). They run with a collection at every call, and every address is compared.
- The generator: clauses in front that call something and fail, so that only a later clause reads the arguments; and a recursion of up to 8 levels that builds terms on the way down and on the way back.
- `small` in `test/conform.ts` has `collect: 'stress'` in the second pass of `npm test`. `large` is for programs whose heap grows: with a collection at every call they would take the square of the time.
- Tests of the limits: lists and terms with a million levels, on Wasm and as machine code; a goal that needs a collection; a million steps with a cut; a heap that is full after a few collections.

### Why
- The package says "all tests of the app pass with a collection at every call and freed memory overwritten". As a mode of `npm test` this stays true for every test that somebody adds.

### What worked
- `batch node --conditions=ctk-source --stack-size=4000 --test --test-concurrency=3 test/*.test.ts`: 90 pass, 0 fail, and the same with `TK_CHECKS=1`. 114 and 323 seconds, while other agents used the laptop.

### What didn't work
- My first run of all tests in the stress mode seemed to hang, and I looked for a program without an end. There was none. Building an engine has become slower, because each program now contains the collector: 4.3 ms without it and 12.7 ms with it for a program with one clause (Wasm). Two tests build hundreds of engines. The one that compares 300 expressions now compiles without the collector, and the interpreter gets a smaller heap in the test of full areas.
- I started twelve test files at once, which is against the rule of three jobs through `batch`. Five of them ran into my time limit, and the times said nothing.
- A random comparison with `first: 40` saw 3 collections in 20 programs. Random programs are short. `first: 8` gives 23.

### What I learned
- One collection of a small program takes less than a microsecond: `tak` with 63,610 collections runs in 58 ms instead of 2 ms.

### What was tricky to build
- The order inside of the loop over the choice points, which Section 7.8 explains. The code follows it line by line.

### What warrants a second pair of eyes
- `$forward` for H of a choice point: it is a boundary between cells, and not a cell. The number of marked words below it is still right.

### What should be done in the future
- Building an engine is slower by 8 ms for each program. If the tests of a later package get too slow: the collector is the same for all programs with the same areas, so its code could be made once.

### Code review instructions
- `src/collect.ts` from top to bottom, with Section 7 next to it. Then `ROOTS` in `test/collect.test.ts`.

### Technical details
- Time of building, 60 programs `v(X, Y, Z) :- Z is X + 2`: compile 1.25 ms and Wasm 4.26 ms without the collector; 2.74 and 12.65 ms with it.

## Step 10: Errors that a program can catch, and `findall/3` (design steps 8 to 11)

`catch/3`, `findall/3`, errors of arithmetic and `rem` work on all engines. The conformance table has 132 right outcomes of 210, and it had 114.

### Prompt Context
**User prompt (verbatim):** (see Step 6)

**Assistant interpretation:** (see Step 6)

**Inferred user intent:** (see Step 6)

**Commit (code):** with this step

### What I did
- `src/side.ts`: `$copy`, `$throw` with the search for the catcher, `$full`, `$error`, `$push`, `$fetch`, `$partial`. The loops use `Emit.loop`.
- `src/library.ts`: the clauses of `catch/3` and `findall/3`. `src/compile.ts`: their goals in line, `number` with a cold block for each expression, `ask`.
- `src/goals.ts`: `$eval` with the errors of the standard. `src/clauses.ts`: `bounds`.
- `rem`: one line in `fast`, one in `$eval`, one name in `FUNCTIONS`. Division by zero is tested in one place for `//`, `rem` and `mod`.
- `test/errors.test.ts`: 117 goals that are compared with the textbook on three engines; 15 results at the limits of 28 and 32 bits; loops with an error in each step; copies that are shared, deep, long or contain themselves; full areas that the program catches twice in a row; 8 fixed programs in which every collection is compared.
- The expectations of the tests that the guide lists in Section 21.4.

### Why
- The four design steps are one commit. The prototype had them together, and taking them apart by hand would have made versions that nobody has tested.

### What worked
- 160 random programs with errors agree with the textbook, without the corrections that the adapter of the prototype had: step 7 was enough.

### What didn't work
- `findall(X-f(X, Y, Y), n, [Z])`: my expected text had spaces around the minus sign.
- The test of full areas ran for more than a minute. The interpreter collects a full heap of 1 MB for seconds, again and again. It now runs the three areas that are not the heap; its test for a full heap is in `programs.test.ts`, with a smaller heap.

### What I learned
- The symbol table does not have to be there always, as the prototype had it. It is there if a goal can be a term or if the program computes. So the old test "the symbols need their room only if …" stays, with one more case.

### What was tricky to build
- An error in a test in front of a cut: `inline` has two labels, `fail` for "no answer" and `thrown` for "error". In a clause that is tried without a choice point the first one is the next clause, and the second one is the newest choice point.

### What warrants a second pair of eyes
- `number` in `src/compile.ts`: `before` is the state from before the fast code. The cold block builds the expression at that heap top, so what it writes is overwritten later.
- `frame` in `compile`: the word of the environment of `'$catch'/4` that has the choice point is found by the name of its variable in `src/library.ts`, `Frame`.

### What should be done in the future
- P5: `^`, `max` and the other functions. Each needs a line in `fast` or only one in `$eval`.

### Code review instructions
- `src/side.ts` next to Sections 9 and 10, then `'$catch'` in `src/library.ts`.

### Technical details
- `for t in errors control link; …`: 12, 6 and 8 tests pass, with and without `TK_CHECKS=1`.

## Step 11: What the seven programs pay, and why (design step 13, first part)

`nrev` on WebAssembly executed 12% more instructions than before the ticket, and by time it is about 18% slower. The cause is a limit in V8, and not what the code does. On the way, one change made the predicates smaller, which helps `tak` most.

### Prompt Context
**User prompt (verbatim):** (see Step 6)

**Assistant interpretation:** The coordinator accepts a small cost, and wants the cause of everything that is more than 5% slower, or for `nrev` on WebAssembly more than its share.

**Inferred user intent:** (see Step 6)

**Commit (code):** ca1311e — "prolog: errors and collections that end a function are transfers"

### What I did
- `scripts/16-before-and-after.ts`: five versions of the seven programs. Before the ticket (`0fcee33`), the collector alone (`4a5192a`), and now, the last two also with `collect: false`. It measures size, instructions (native and WebAssembly), cycles of the ESP32-P4's model, and time. The sources of the two older versions are in `sources/versions`, so it runs in any checkout.
- An error for full memory, and a result beyond 28 bits, end a function with a transfer to `$no_room` and `$too_large`. They were calls.
- The slow path of the heap test is one function `$collect/n` for each number of arguments. It was code in every predicate and in every continuation that returns.
- `gate/75-speed.ts` for the timing on uu.

### Why
- I compared the modules of `nrev` before and after with parts of V8's optimizer turned off (`--no-wasm-inlining`, `--no-wasm-loop-unrolling`, `--wasm-inlining-max-size`, `--wasm-inlining-factor`).

### What worked
- Instructions of one run of `nrev`, called as `bench`, in V8 of Node 24.18:

| V8's options | Before | Collector alone, `collect: false` | Collector alone | Now, `collect: false` | Now |
|---|---:|---:|---:|---:|---:|
| none | 25,703 | 31,778 | 30,233 | 31,773 | 32,210 |
| inline only functions up to 400 bytes (the default is 500) | 31,850 | 31,858 | 30,312 | 31,851 | 32,297 |
| inline up to 2,000 bytes, with more room in the budget | 24,092 | 24,034 | 23,417 | 24,069 | 23,697 |

- So all five versions are the same program for V8 if it inlines `app/3` into itself in all of them, or in none. Before the ticket `app/3` had 499 bytes, one less than the limit. Now it has 513. With the collector, the budget is a second limit: inlining up to 2,000 bytes alone does not help there.
- `tak` as WebAssembly: 12.8% more instructions than before the ticket when each predicate had the slow path in it, 2.8% now. `primes`: 12.0% and 9.8%.

### What didn't work
- `meta.noinline` for `$full`, `$throw`, `$error`, `$overflow` and `$collect`. Mid's inliner copies a small function also into cold blocks, and `$full` was one. With this mark `nrev` had 6.2% more instructions than before the ticket instead of 12.2%. With a transfer in place of the call it has 4.4% and needs no mark, so I left the mark out. That Mid's inliner spends its budget on cold calls may be worth a look in a ticket of its own.
- The first version of the script timed several instances of the same WebAssembly module in one process. V8 shares the code of equal modules, so these were not four builds. Two runs of one version differed by 13% in cycles with the same number of instructions. The counter `ld_blocks_partial.address_alias` was 65 million in one and 1,963 million in the other: loads that seem to depend on an earlier store because the low 12 bits of the addresses are equal. So it depends on where the memory lies. Each time of WebAssembly now comes from six processes.

### What I learned
- The rest of `primes` (5% native, 15% on RV32) is the frame for the call of `$eval` in a cold block. `remove/3` saved one register at its entry before, and saves four now. This is question 1 of the guide.

### What was tricky to build
- `$collect/n` gets the table slot of the code behind the collection as its last parameter. RV32 passes eight arguments in registers, and `h`, seven arguments and the slot are nine. So the seventh argument goes through memory there, as those behind the seventh do in every call.

### What warrants a second pair of eyes
- `collecting` in `src/compile.ts`: which arguments are parameters of `$collect/n`, and which are stored by the caller. The planted mistake "arguments from the eighth on" is about this line.
- Every predicate has a table slot now, because `$collect/n` jumps to it. Before, only predicates that a goal as a term can call had one. The table of live words has a 0 for them.

### What should be done in the future
- A predicate whose last goal calls the predicate itself, such as `app/3`, could jump to its own first block. Then no engine has to inline anything to get a loop. I think this is worth more than what this ticket costs. It is not part of P7 or P4.

### Code review instructions
- `git show ca1311e -- apps/prolog/src/compile.ts`

### Technical details
- `node --conditions=ctk-source --stack-size=4000 scripts/16-before-and-after.ts size|native|wasm|rv32|time`
- All tests, checks off: 99 pass, 0 fail (128 s).

## Step 12: A defect that the review of my own code found

An error for full memory was written behind the side area, also when another one was already being thrown. If many `catch/3`, one inside the other, all have no room to take the error, these errors use up the reserve and then the areas behind it.

### Prompt Context
**User prompt (verbatim):** (see Step 6)

**Assistant interpretation:** I read the whole compiler, the collector and `src/side.ts` once more before the last measurements.

**Inferred user intent:** (see Step 6)

**Commit (code):** with this step

### What I did
- `$full` in `src/side.ts` writes at the place of the term that is being thrown, if there is one.
- A test in `test/errors.test.ts`. Without the correction it says `8189: 2828 bytes`: 101 errors of 28 bytes.
- I ran the coordinator's `07-iso-errors-and-long-runs.mjs` on this state: 66 goals, 7 long programs, 5 with a collection at every call, on WebAssembly and native: 0 differences (`sources/18-iso-errors-and-long-runs.txt`).

### Why
- `$copy` stops 64 bytes in front of the end of the side area. `$full` needs 28 of them. The design assumed that it writes once.

### What worked
- Reading `WORDS.side` after the run. With a heap of 1 MB, a list of 114,685 elements that stays, and 1,000 levels, the area had 28,028 bytes. Now it has 28.

### What didn't work
- My first three programs for this did not show it, because they looked at the answers only. The error that the program gets is right for a long time. With the default sizes the area is so large that the environments are full first.

### What I learned
- The window is small: the list has to leave room for one more call, and less than the 28 bytes of an error.

### What was tricky to build
- (nothing)

### What warrants a second pair of eyes
- Is the term that is being thrown always the last one in the side area? Between `$throw` and `'$ball'` only `'$thrown'` and `'$ask'` run, and neither writes there.

### What should be done in the future
- (nothing)

### Code review instructions
- `define('full', …)` in `src/side.ts`.

### Technical details
- `node --conditions=ctk-source --stack-size=4000 --test test/errors.test.ts`: 13 pass, 0 fail.

## Step 13: Measurements of the finished code, cut short, and one request on uu

The user asked for no more tests than needed. So the campaigns of the design step were not repeated in full: the planted mistakes ended after 20 of 34, and the speed was measured once on uu.

### Prompt Context
**User prompt (verbatim):** "New instruction from the user: test no more than needed, move ahead, and do the big testing once at the end. Please finish CTK-PROLOG-002 on that basis now. […] **Stop** the run of planted mistakes that is going on (your own jobs), and do not repeat the campaigns of the design step on the finished code. […] Say in the guide which numbers come from the prototype. […] **Do:** one `npm test` of `apps/prolog` with checks off and on, one minute of random programs, the conformance table, the README, the test counts in `.gate.d`. Fix what these show. […] **Speed:** one `timing` request on uu, the seven programs before and after, without variants of code placement. If a program is more than 5% slower, write it down with your best explanation. Do not chase it now." (from the coordinator)

**Assistant interpretation:** Use what already ran, mark the rest as the prototype's, and finish.

**Inferred user intent:** Reach the later phases sooner, with one large verdict at the end.

**Commit (code):** with step 14

### What I did
- Stopped my run of planted mistakes. The random run had already ended: 2,100 programs, 2,087 compared, 0 differences (`sources/12-random.txt`).
- Simplified `time` in `scripts/16-before-and-after.ts` to two versions, and sent `npm run -s gate -- timing --label prolog-002-speed --detach` (r12444, passed). A detached request does not fetch its results, so I copied the two files from `uu:ctk-uu/results/` into `sources/`.
- Guide: Sections 8.2, 13, 15.2, 20.1, 21.2, 21.3, 23; README: errors, memory, sizes, RV32 cycles.

### Why
- (see the prompt)

### What worked
- Counting instructions first. For `tak` and `primes` the times on uu follow the counts.

### What didn't work
- For `queens` on WebAssembly they do not: +14% time, +2.7% instructions. I counted without V8's first tier, and in normal use V8 inlines by that tier's counts. That is my best explanation, and I did not test it.

### What I learned
- `gate timing --detach` leaves the results on uu.

### What was tricky to build
- (nothing)

### What warrants a second pair of eyes
- The explanations in Section 15.2 for `queens` and `qsort`. They are guesses, and the text says so.

### What should be done in the future
- A loop in Mid for a predicate whose last goal calls the predicate itself. It would make `nrev` independent of V8's limit.
- For the backends: values that live only across cold calls should not cost a frame on the hot path (Step 6).

### Code review instructions
- `sources/prolog-002-speed.md`, `sources/16-cost.txt`, and Section 15.2 of the guide.

### Technical details
- Over 5% on uu: WebAssembly `nrev` +21.1%, `queens` +14.3%, `primes` +7.8%, `tak` +6.2%; machine code `qsort` +8.1%, `primes` +5.8%.

## Step 14: An error removed the answers of the `findall/3` around it

`findall(X, catch((X = 1 ; X = 2 ; throw(oops)), oops, X = 3), L)` gave `[3]`. The coordinator found this by reading the code. My tests, 2,100 random programs and the planted mistakes had not.

### Prompt Context
**User prompt (verbatim):** "I found a defect in CTK-PROLOG-002: an error that is caught inside findall/3 throws away the answers collected so far. Please fix it before you finish the ticket. […] `catch/3` notes the end of the side area when it begins (`$top(S)`), and `$ball(E, S)` sets the end back to S. The goal of the catch can have answers, and an outer findall/3 stores them behind S. […] A way to fix it, for you to check […] The random generator evidently never puts a catch with several answers into a findall. Add that shape, and see it fail on `4609b34` first." (from the coordinator)

**Assistant interpretation:** Correct it, with the nine goals, a loop of abandoned `findall/3` goals, and a generator that finds the defect.

**Inferred user intent:** The same mistake must not come back, and the generator should find its relatives.

**Commit (code):** 8e57483 — "prolog: an error keeps the answers of the findall/3 around its catch/3"

### What I did
- Reproduced it with the coordinator's script (`scripts/17-errors-inside-findall.mjs`): 48 of 54 runs are wrong at 4609b34, 0 now.
- Changed the generator first and ran it on the old code: a difference in each of 10 runs of 40 programs. On the corrected code: 0 in 5 runs of 40.
- Each `findall/3` in the side area has four words now: the one around it, the end of its answers, the end of its list, the list. `WORDS.findall` is the one that runs. `catch/3` notes that instead of the end of the area.
- A test with nine goals on three engines, normal and with a collection at every call, and three programs after which the side area has to be empty: a loop of 100,000 errors in a `findall/3`, such a loop inside of a `findall/3`, and answers for which the heap has no room.

### Why
- The coordinator proposed to look for a `findall/3` in the chain of continuations between the error and the `catch/3`. The chain has one only while its goal runs. `'$ask'(S)` in the second clause of `'$findall'` can end with full memory when all answers are there, and then the chain does not have it. The words in the side area do.
- What a `catch/3` notes must stay true for as long as it can be entered again. The end of the area does not, and the `findall/3` around it does.

### What worked
- Running the new generator on the defect before I corrected it, because the first version did not find it.

### What didn't work
- My first shape stood where a `findall/3` already stood in the generator: 0 differences in 10 runs of 40. Its list seldom reached an answer of the program. Now each program has `s(L) :- findall(…)`, and the query is `( s(A) ; p3(…) )`.
- After that, `scripts/10-rv32.ts` stopped with `Error: unification was stopped after 50,000 pairs: it is going round a cyclic term`, from the reference. The comparison counts this now as "a term that contains itself".
- I planted the simple alternative, the area ends where the thrown term begins. The loop fails then: `loop(100000) wasm`, `2 !== 1`.

### What I learned
- A generator that contains two constructs does not test them together. For each pair that shares state there has to be a place where the result is visible.

### What was tricky to build
- (nothing)

### What warrants a second pair of eyes
- Invariant 11 of the guide: `WORDS.findall` is the innermost `findall/3` in the chain, except while a term is thrown. A cut cannot leave a `findall/3` early, because its goal runs in `call/1` and nothing outside runs before it has ended.

### What should be done in the future
- `bagof/3` and `setof/3` (P5) should use `findall/3`, not these words.

### Code review instructions
- `git show 8e57483 -- apps/prolog/src`, then Section 11 of the guide.

### Technical details
- `npm test -w apps/prolog`, on 8e57483: 101 pass, 0 fail, with checks off and on. Of the 210 questions of the conformance table 132 have the right outcome.
- `scripts/06-random.ts watch 400 40`: 39 and 39 of 40 compared, 2,050 collections, 0 differences (47 s).
- `scripts/10-rv32.ts`: 79 of 80 programs compared, 0 differences.

## Step 15: The project report

I wrote the report for the Obsidian vault. It follows one question through failure, collection and errors: who can still read a cell? The defect of Step 14 is its example for the second half.

### Prompt Context
**User prompt (verbatim):** "Then write the vault report as for CTK-PROLOG-001: textbook style, no analogies, not committed in the vault. It may be shorter than the last one. I review code and report together, and nothing waits for that." (from the coordinator)

**Assistant interpretation:** A draft in the vault with numbers from committed outputs only.

**Inferred user intent:** A text from which a programmer learns what a collector and an error handler have to know in Prolog.

**Commit (code):** 3952b8e (script and output for the report), and the commit that contains this entry

### What I did
- `Projects/2026/12/24/PROJECT REPORT - CTK-PROLOG-002 - What a Prolog program still needs when its memory is taken back.md` in the vault, 6,400 words. Not committed there.
- `scripts/18-report-values.ts`: the side area when the goal of a `catch/3` in a `findall/3` throws. I ran it with the code before 8e57483, too (`sources/19-report-values.txt`).

### Why
- The report says how the answer `[3]` came about, and the memory shows it: the third answer stands where the first one was.

### What worked
- All links to files point to files that exist at revision 3952b8e. They work on GitHub when this branch is pushed.

### What didn't work
- `mmdc` could not start its browser (`No usable sandbox!`), so I have not seen the one Mermaid diagram rendered.

### What I learned
- The report of CTK-PROLOG-001 announced that `throw/1` would walk along the choice points and look for a mark. That would have been wrong (guide, Section 10.2), and the new report says so.

### What was tricky to build
- (nothing)

### What warrants a second pair of eyes
- Section 9 of the report: the explanations for `queens` and `qsort` are guesses, and it says so.

### What should be done in the future
- (nothing)

### Code review instructions
- Sections 7.2 and 7.3 of the report next to `sources/19-report-values.txt`.

### Technical details
- The times in the report are from r12444, at 4609b34.
