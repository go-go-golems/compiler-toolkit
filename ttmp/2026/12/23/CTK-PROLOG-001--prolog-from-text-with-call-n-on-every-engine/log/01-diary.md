---
Title: Diary
Ticket: CTK-PROLOG-001
Status: active
Topics:
    - frontend
    - backend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/12/23/CTK-PROLOG-001--prolog-from-text-with-call-n-on-every-engine/scripts/03-random.ts
      Note: Random programs with goals as terms
    - Path: repo://ttmp/2026/12/23/CTK-PROLOG-001--prolog-from-text-with-call-n-on-every-engine/sources/05-outputs.txt
      Note: Output of all scripts
ExternalSources: []
Summary: 'Design of the ticket: baseline, defects of the trial, the prototype, measurements, and a design error that a random program found.'
LastUpdated: 2026-12-24T00:32:51.057938716-05:00
WhatFor: Evidence for the design guide.
WhenToUse: To see how a decision was reached, or to repeat a measurement.
---

# Diary

Commands in this diary run in the worktree `logic-prolog`, or in a copy of it with the prototype, which `scripts/00-prototype.sh DIR` makes. `sources/05-outputs.txt` has the complete output of the scripts, from the last version of the prototype.

## Step 1: Baseline, and what the trial does not do

I read the brief, the work packages, the implementation guide, all of `apps/prolog`, the textbook's Chapter 5 and the trials. Then I ran the app's tests as they are, and the trial against the textbook's machine with goals of my own. The trial has seven defects that neither its README nor the guide lists. They decided much of the design.

### Prompt Context
**User prompt (verbatim):** "create the first couple of tickets and for each Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable. Then, implement them, in subagents if appropriate, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)"

**Assistant interpretation:** The coordinator gave me the design of this ticket (brief: `sources/01-brief.md`, Step 1): the guide with the experiments that it needs, and the ticket's documents. No change in `apps/` before the review.

**Inferred user intent:** A design that another agent can build half of without asking, and that a newcomer understands.

**Commit (code):** none

### What I did
- `batch npm test -w apps/prolog` on the unchanged source.
- In the checkout with the trials: `trials/prolog/conformance.ts`, and `scripts/01-trial-gaps.ts`.

### Why
- The work packages say that P3 was tried "except for the check of the whole goal". The size of that exception decides whether the trial's code can be the base.

### What worked
- 16 of 16 tests with checks off (109.7 s) and on (175.6 s).
- The conformance script reproduces the guide's number: 83 of 210 rows.

### What didn't work
- `sed … $G` with `G=sources/01-logic*.md` in zsh: `can't read sources/01-logic*.md`. A glob in an assignment is not expanded.

### What I learned
Defects of the trial, each against the textbook's complete system:

1. Goals in variables are not converted before the run. `call((p(Y), X = !, X))` gives one answer instead of two, because the cut reaches the outer barrier. `call((X = (fail,1), X))` fails instead of raising a type error.
2. `call/N` fails when a functor in between has no symbol: `map(size, [7,50], L)`, `call(size, 7, S)`, `call(',', p(X), X > 1)`. `call(nosuch, 7)` fails too, where an existence error is due.
3. `call('$goal'(true, 0))` runs a predicate of the library.
4. `\+ (fail, 1)` succeeds.
5. `call(1)` reads a wrong row of the symbol table: `existence_error(procedure, (-)/0)`.
6. `call(call, p, X)` raises an existence error with an unbound name.
7. A variable as a goal in the query, `G = (p(X), !), G`, crashes the compiler in the check of the Mid program.

### What was tricky to build
- N/A, reading and running only.

### What warrants a second pair of eyes
- Whether defect 1 is what the standard asks for. The textbook's system was compared with SWI-Prolog and Trealla, and I rely on it.

### What should be done in the future
- The statement about P3 in the roadmap's work packages should name these defects.

### Code review instructions
- `scripts/01-trial-gaps.ts`, with `TRIALS` set to the checkout with the trials.

### Technical details
- Outputs: first part of `sources/05-outputs.txt`.

## Step 2: A prototype of P3

I wrote the design of P3 as working code in a copy of the worktree, outside of the repository. Questions about size, speed and correctness could then be answered by running it. It covers cuts as values, `call/1` to `call/8`, `throw/1`, the symbol table, linking of what is reachable, and a trace.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Experiments that design decisions need are part of the design step.
**Inferred user intent:** Decisions with evidence.
**Commit (code):** none in `apps/`. The prototype is `sources/02-prototype.patch`, against `7bb2556`.

### What I did
- `clauses.ts`, `library.ts`, `machine.ts`, `compile.ts`, `index.ts` in the copy. Then `scripts/02-goals.ts` (59 goals at first, 69 at the end, in five configurations on three engines) and `scripts/03-random.ts`.

### Why
- The trial could not be the base: its conversion, its way to add arguments and its symbol table had to change.

### What worked
- `throw/1` through the ordinary result: 1, 2, 0, 0 and a fresh start on `mid`, `wasm` and `native` (`scripts/11-definitions.ts`).
- A million steps through `call/1`, `\+` and `once/1` with 64 KB of room for environments, choice points and the trail.

### What didn't work
- First run of the goals: 20 of the 59 goals differed. Among the causes: predicates that no term mentions with their arity had no row in the symbol table (`call(size, 7, S)` gave `existence_error(procedure,size/2)`). The table now begins with a row for each callable predicate.
- Then `call('.', X, Y)` and `call(five(1), 2, 3, 4, 5)` still failed: the chain of a name was written while rows were still being added. Rows first, chains second.
- `p3/08-long-loops.ts`, first version: `FAILED unreachable` for every program. My mistake: the areas had 64 KB, which is `MARGIN`, so nothing was free. With 128 KB the loops run.

### What I learned
- One loop still fails, and it fails in the app before this ticket as well: a cut does not shorten the trail. `loop(N) :- q(_), M is N - 1, loop(M)` with a cut in `q` ends between 10,000 and 100,000 steps with a trail of 64 KB (`memory access out of bounds`).
- `E = 1 + 2, X is E` is a trap in today's app.

### What was tricky to build
- `$barrier` must stand directly in front of the goal that needs it. At the start of the clause it hides tests in front of a cut from `guards`.
- The list functor has no functor cell. `$add` and the starred function of `'.'/2` treat it apart.

### What warrants a second pair of eyes
- The argument that `$cut` never raises `b` (guide, Section 8.4).
- The argument that names decide what is callable (guide, Section 11.2).

### What should be done in the future
- P7 shortens the trail. Open question 1 of the guide has a cheap partial remedy.

### Code review instructions
- `scripts/00-prototype.sh /tmp/x && cd /tmp/x && node --stack-size=4000 --conditions=ctk-source p3/02-goals.ts`

### Technical details
- Of the goals, four lines still print `BAD`, all explained: arithmetic on a variable that holds an expression (P4), `G = \+ p(3)` (a syntax error in both, printed differently), `foo:bar` (the textbook has modules), and `findall/3` (P4).

## Step 3: Measurements that decided something

Three questions had numbers as answers: what to link, where to check a goal, and where the top of the heap travels on RV32.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** The brief asks for the library's cost in size and build time.
**Inferred user intent:** A program that does not use the library should not pay for it.
**Commit (code):** none

### What I did
- `scripts/05-library-cost.ts`, `06-call-speed.ts`, `07-seven-programs.ts`, `09-rv32.ts`, `04-table.ts`.

### Why
- See the guide, Sections 5.4, 11.3, 11.4 and 18.3.

### What worked
| Step of the prototype | all seven programs, `G = nrev(..), G` | nrev with the library |
|---|---|---|
| every predicate callable, check of a goal in Prolog | 215 functions, 59,813 B | 107 functions, 20,832 B |
| callable by name | 51 functions, 15,961 B | 53 functions, 15,767 B |
| check in a Mid function | 37 functions, 9,063 B | 39 functions, 8,869 B |

- A program that does not use the library grows by 20 to 38 bytes.
- The RV32 engine gives the answers of Wasm, and the cycle model runs. `heapTop` makes less than one percent.
- Of the 51 reader rows, 20 run on the engine, 22 only write a term, 6 are errors of `op/3`, and 3 need other packages.

### What didn't work
- `npx tsc -p apps/prolog` with an import of the RV32 backend: `packages/backend/src/rv32/emu.ts(22,19): error TS6133: 'RETURN_ADDRESS' is declared but its value is never read.` and `wrapsplit.ts(44,9): error TS6133: 'hasCall' is declared but its value is never read.` With both removed, app and backend pass.
- `05-library-cost.ts` first compared with the app in the worktree and failed with `TypeError: fn.values is not a function`: two copies of the toolkit in one process. The app before this ticket is now a second workspace in the copy.

### What I learned
- The laptop is shared. Times of single runs differ by a fifth and more, so the guide draws conclusions only from large differences.

- qsort on Wasm was slower than before in all three runs of `07-seven-programs.ts` (best times +7, +1 and +11 percent). The other programs change sign or stay within a few percent. The laptop cannot settle this.

### What was tricky to build
- The memory map of the board has 48 MB for memories, so the cycle model needs small areas.

### What warrants a second pair of eyes
- N/A

### What should be done in the future
- Repeat 05 to 07 with the finished code (step B6).

### Code review instructions
- The scripts print one line per measurement.

### Technical details
- `sources/05-outputs.txt`

## Step 4: The shared start

Two agents will work at the same time. I separated the files that both would change, fixed the types that both use, and tested the result as a patch.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** "the guide must state exactly what the two parts share (files, types, function signatures) and which part owns each piece" (from the coordinator's message).
**Inferred user intent:** No surprises when the parts are merged.
**Commit (code):** none in `apps/`. The patch is `sources/03-shared-start.patch`.

### What I did
- `engines.ts`, `run.ts`, `errors.ts`; `Position`, `Clause.at`, `check`, `Compiled`; options `dynamic` and `library`; the result 2; `test/run.test.ts`.
- `batch npm test -w apps/prolog` in a copy with the patch.

### Why
- A tested patch says more than a list of signatures, and identical changes on two branches merge without conflicts.

### What worked
- 19 of 19 tests with checks off and on, 187.8 s for the second mode. The sizes of the seven programs are those of the app before.

### What didn't work
- No failures observed.

### What I learned
- `Index.load` and the engines need nothing else from `index.ts`.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- The table of owners in Section 17.1.

### What should be done in the future
- After the review, this patch is the first commit in `apps/`.

### Code review instructions
- `git apply` the patch in a clean checkout, then `npm test -w apps/prolog`.

### Technical details
- 9 files, 156 lines added, 63 removed.

## Step 5: A design error found by a random program

While all outputs were recorded for the last time, program 355 of seed 31 gave a different error than the reference. The prototype, and the design in the guide's draft, expanded `call(G)`, `once(G)` and `\+ G` at compile time even if `G` contains a variable in the place of a goal. The standard converts these arguments when they run. So `X = !, call((q(Y), X))` has one answer, and we gave all.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** An error in the design is repaired in the design, with its evidence.
**Inferred user intent:** A design that is right where the trial was wrong.
**Commit (code):** none in `apps/`. The patch of Step 2 has the corrected version.

### What I did
- Twelve goals that isolate the case: 7 differed. Then `closed` and `argument` in `clauses.ts`, and the goals in `scripts/02-goals.ts`.
- The generator now binds a variable to `!`, `1`, `fail`, `(true, 1)` or `(! ; true)` and uses it inside `call`, `once` and `\+`.

### Why
- More than 2,000 random programs had passed before. The generator produced such goals almost never.

### What worked
- After the correction, with the new generator: 399 of 400 programs on Wasm, 150 of 150 on the interpreter, 100 of 100 on x86-64 give the same answers and errors. One run was left out because Node's stack was exhausted.
- The recorded runs with the final scripts: 998 of 1,000 on Wasm (seed 51), 199 of 200 on x86-64 (seed 52), 300 of 300 on the interpreter (seed 53). No difference. Three were left out: one without an end within the reference's limit, two with `Maximum call stack size exceeded`.
- I looked at the one of seed 52. It has the answer `Y = f(Y, 1)`, a term that contains itself. The engine finishes, and `Symbols.read` in `cells.ts` calls itself without end when it reads the answer. Its limit of 100,000 levels is higher than what Node's stack allows. The app before this ticket has the same code.

### What didn't work
- With the new generator the corrected prototype still differed from the reference, for `G = 1, once((fail, G))`: no answer in the reference, a type error in ours. Here the reference was wrong. The textbook's machine of Chapter 9 (`Index.load`), which the app's tests use, does not check the argument of `once/1` and `\+/1`. Its complete system (`Prolog.System`, Chapter 5) does, and agrees with ours on every such goal.
- The complete system leaves unbound variables out of its answers, so the first comparison with it reported differences that were none: `want  ; …`, `got  _0, _1 ; …`. The query now collects all values in one term, `p3(A, B), R = r(A, B)`.

### What I learned
- Two implementations that share a mistake agree. The first 2,000 programs were compared with a machine that has nearly the same gap.

### What was tricky to build
- The conditions of `->` look like the same case and are not. They belong to the clause, and a variable in them is `call(X)` for good: `s(Y, X) :- ( p(Y), X, Y > 1 -> true ; Y = 9 )` with `X = !` gives `Y = 2`.

### What warrants a second pair of eyes
- `plain` in the patch, `alone` against `argument`.

### What should be done in the future
- The textbook's Chapters 8 and 9 should check the argument of `once/1` and `\+/1`. That is not part of this ticket.

### Code review instructions
- `p3/02-goals.ts`: the goals from `r(Y, !)` on. `p3/03-random.ts 41 400 wasm`.

### Technical details
- Guide, Sections 2.5 and 8.3.

## Step 6: The guide

I wrote the guide after the prototype, with values that the scripts printed. Then I read it once from the beginning as the intern would, and repaired what was unclear.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** One complete document, for a reader without knowledge of Prolog, Mid or the repository.
**Inferred user intent:** see Step 1
**Commit (code):** the commit that contains this entry

### What I did
- `design-doc/01-prolog-from-text-analysis-design-and-implementation-guide.md`, `index.md`, `tasks.md`, `changelog.md`.

### Why
- N/A

### What worked
- All code blocks and diagrams have at most 90 columns, checked with a script.

### What didn't work
- The draft counted 21 tokens for the last clause of the example. The output has 22.
- The draft gave 6.9 KB as the cost of the check in Prolog. The measured difference is 12.2 KB.

### What I learned
- The names of other packages (P4 to P7), "trial" and "textbook" were used before they were explained. Section 1.3 was added for them.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- The three open questions in Section 20.

### What should be done in the future
- After the review: the shared start, then part B.

### Code review instructions
- Sections 8, 9 and 17 first.

### Technical details
- N/A

## Step 7: Part B begins: linking (B1)

The coordinator approved the guide and asked for part B. The first piece decides which predicates are compiled, before any code is made. I ported it from the prototype, where it was a closure inside `compile`, into a file without any knowledge of Mid.

### Prompt Context
**User prompt (verbatim):** see Step 1. The coordinator's message for this part: "Now build part B (P3), steps B1 to B6 of Section 17.3, in your worktree on ctk/prolog-001."
**Assistant interpretation:** Build linking, cuts, errors, goals as terms, the tools and the measurements from the approved guide, one commit for each step, in the files of part B only.
**Inferred user intent:** see Step 1
**Commit (code):** "prolog: compile only what the query can reach; unknown predicates raise their error at run time"

### What I did
- `src/link.ts` (`link`, `Linked`, `split`), `src/library.ts` with `SUMMARIES` only, `check`, `checkGoals`, `checkArithmetic` and `refusal` in `src/clauses.ts`, `prepare` and `$throw/1` in `src/compile.ts`.
- `test/link.test.ts` (5 tests) and `test/solve.ts`, a helper that reads a program and a goal with the textbook's reader and gives the outcome as a text.
- Took three rows out of the test of what is refused, because these programs now compile: `p :- q`, `findall/3`, `p(X) :- X`. `link.test.ts` checks what the first two do instead, and B2 brings the test of the third.

### Why
- The list of reserved names comes from `SUMMARIES`, the list for people. So the two cannot disagree.

### What worked
- `batch node --conditions=ctk-source --stack-size=4000 --test test/link.test.ts`: 5 of 5. `bench/fuzz.mjs wasm 11 300`: 296 of 300 programs compared, no difference.

### What didn't work
- N/A

### What I learned
- The error of an unknown predicate does not need `throw/1`. The linker can write `'$throw'(...)`, which is a goal in line, so `compile` works without a library. Part A's tests profit from it until the merge.

### What was tricky to build
- The guide says that `compile` wraps the work on each clause to add a position. Code for one clause is made in five places (the switch, the tries, the retries, the continuations), so a wrapper would need a global that says which clause it is. Instead `prepare` checks everything before code is made: the size, integers, numbers of arguments, functions in arithmetic. It notes every constant and functor of the clause in the symbol table, which finds the first three.

### What warrants a second pair of eyes
- `prepare`: an arithmetic mistake behind `fail` was accepted before, because no code was made for it. It is refused now.

### What should be done in the future
- P4 turns unknown functions into errors at run time. Then `checkArithmetic` can go.

### Code review instructions
- `src/link.ts` from top to bottom, then `prepare` in `src/compile.ts`.

### Technical details
- The guide's Section 11.2, with an "As built" note.

## Step 8: Cuts in every position (B2)

The new `plain` replaces the one that refused inner cuts. A barrier is now a value that auxiliary predicates get as an argument.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Step B2 of the guide.
**Inferred user intent:** see Step 1
**Commit (code):** "prolog: a cut may stand anywhere in a body"

### What I did
- `plain`, `closed`, `hasCut`, `cutsTo` and `alone` in `src/clauses.ts`; `$barrier/1`, `$newest/1`, `$cut/1` and the shared function `cut` in `src/compile.ts`; `boxed`, `unboxed` and the limit of 1 GB in `src/machine.ts`.
- `test/control.test.ts`: 14 goals on five variants (Wasm, Wasm optimized, the interpreter, `heapTop: 'global'`, native) against the textbook's complete system. A test that a clause with a test, a cut and a later inner cut still has no choice point.
- `test/random.ts` puts cuts at every place where a goal can stand. Before, they stood only at the top of a body.

### Why
- See the guide, Section 8.

### What worked
- `test/control.test.ts`: 3 of 3. `bench/fuzz.mjs`: wasm seed 21, 588 of 600; mid seed 22, 100 of 100; native seed 23, 59 of 60; no difference.

### What didn't work
- N/A

### What I learned
- N/A

### What was tricky to build
- N/A: the prototype had met the difficult cases before.

### What warrants a second pair of eyes
- `cut` loads `hb` from the choice point at `B`. Section 8.4 of the guide argues why that choice point still exists.

### What should be done in the future
- N/A

### Code review instructions
- `plain` in `src/clauses.ts`, then the first test in `test/control.test.ts`.

### Technical details
- N/A

## Step 9: Errors (B3)

`throw/1` came into the library, and `Symbols.read` lost its recursion.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Step B3 of the guide.
**Inferred user intent:** see Step 1
**Commit (code):** "prolog: throw/1 ends a run with its term; reading a term back needs no stack"

### What I did
- `LIBRARY` in `src/library.ts` with the two clauses of `throw/1`. The tests read it with the textbook's reader and pass it as `Options.library`.
- `Symbols.read` keeps the structures that it is inside of in an array, with a set of their cells. A cell that is met again inside itself is reported as `a term that contains itself cannot be printed`.
- `test/errors.test.ts`: the results 1, 2, 0, 0, 1 of `start` and `redo` on three engines and both places of the heap's top; a list of 200,000 elements and a term with 200,000 levels in its first argument; four terms that contain themselves.

### Why
- The guide asked only for a better message. But the limit of 100,000 levels also refused long lists, which a program may well have as an answer, so the limit had to go and not only its message.

### What worked
- `test/errors.test.ts` and `test/link.test.ts`: 8 of 8.

### What didn't work
- The first run of the two test files "did not complete within its 120s timeout". I looked for an endless loop and found none: each test took at most 2.4 s. `batch` had waited for its turn on the busy laptop. Later calls get a longer limit.

### What I learned
- N/A

### What was tricky to build
- The same term twice, as in `X = f(Y, Y)`, is not a circle. A cell therefore leaves the set when its structure is complete.

### What warrants a second pair of eyes
- A term that is shared many times over (`X = f(A, A), A = f(B, B), ...`) is still written out in full, with a size of 2 to the depth. This was so before.

### What should be done in the future
- Part A's writer calls itself for each level, so a very deep term can be read back and still fail when it is printed.

### Code review instructions
- `Symbols.read` in `src/cells.ts`.

### Technical details
- N/A

## Step 10: Goals as terms (B4)

The largest step: the functions behind goals that are terms, the symbol table, the library, and the part of the linker that finds the predicates that such goals can reach.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Step B4 of the guide.
**Inferred user intent:** see Step 1
**Commit (code):** "prolog: goals that are terms: call/1 to call/8, once/1, \\+/1 and a variable in the place of a goal"

### What I did
- `src/goals.ts`: `$body`, `$row`, `$extend`, `$indicator`, `$eval`, and `table`, which writes the symbol table. `src/library.ts`: the clauses. `src/link.ts`: `callable`. `src/compile.ts`: `$body/2`, `$indicator/2`, `$add/3..9`, `$run/1`, and one function `p/n *` for each callable predicate.
- `test/goals.test.ts`: 75 goals against the textbook's complete system. `test/control.test.ts`: loops of a million steps in areas of 128 KB, and the room for symbols. `test/link.test.ts`: what is linked by name, and that the library defines all public names and calls nothing that a program can define.

### Why
- See the guide, Section 9.

### What worked
- All tests of the seven new and changed files, 29 of 30 in the first complete run. The last one was a mistake in the test (below).

### What didn't work
- `src/link.ts(34,77): error TS2550: Property 'groupBy' does not exist on type 'MapConstructor'`: the app's library is ES2022. A loop does it.
- Two goals of the test were wrong and not the compiler: `G = \+ p(3), G` is a syntax error (`the operator \+ has priority 900, and at most 699 is allowed here`), and the textbook calls a variable `X` that has no value by its name.
- Five variants for each goal cost 750 ms, 338 of them for optimized native code. The tests now run every goal on the interpreter and optimized on Wasm, and take turns with native code, `heapTop: 'global'` and plain Wasm. `scripts/02-goals.ts` still has all variants.

### What I learned
- The linker reads names from the terms of the library's clauses as well. The prototype left them out. With `catch/3` a program could take `error` out of an error term and call it.

### What was tricky to build
- `'$eval'(E)` is a function inside arithmetic, not a goal. `check` looked only at goals, so a program could have written `X is '$eval'(1)`. In a program without goals as terms that function does not exist, and the compiler would have failed. `checkGoals` looks into expressions now.

### What warrants a second pair of eyes
- `offer` and `mention` in `src/link.ts`: they decide which predicates exist for a goal that is a term.

### What should be done in the future
- P5 makes names at run time. Then all predicates of the program have to be offered.

### Code review instructions
- `src/library.ts`, then `src/goals.ts`, then `$body/2`, `add` and `$run/1` in `src/compile.ts`.

### Technical details
- N/A

## Step 11: Trace, random programs and the shrinker (B5)

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Step B5 of the guide.
**Inferred user intent:** see Step 1
**Commit (code):** "prolog: a trace of the calls, random programs with goals that are terms, and a shrinker for failing ones"

### What I did
- `src/trace.ts`, `test/smaller.ts`, `sources`, `expected`, `found` and `compareGoals` in `test/random.ts`, `test/random-goals.test.ts`, `test/trace.test.ts`, `bench/fuzz.mjs`, the README section "Goals as terms".
- Planted mistakes in copies of the app and ran `bench/fuzz.mjs wasm 1 300` on each.

### Why
- A comparison that never fails says little. The planted mistakes show what it finds, and what the shrinker makes of it.

### What worked
- `closed(t) ? alone(t) : [call(t)]` replaced by `alone(t)`, the design mistake of Step 5: found at program 55, reported as `p3(2):-G7980=1,\+ (G7980,G7982=X).`, with `want error error(type_error(callable,...` and `got  error error(type_error(callable,1))`.
- `$newest` replaced by the clause's own barrier: found at program 4, reported as one clause with three goals.
- `analyse` without a word for `$barrier` behind a call: found at program 10, two clauses.
- The trace of the guide's example is the table of Section 7.4, on three engines, optimized or not, with both places of the heap's top.

### What didn't work
- The first version of the generator did not find the wrong `$newest` in 300 programs. A cut in a condition was seldom followed by a goal that fails. Conditions are now conjunctions in 4 of 10 cases, and 4 of 10 of those begin with a cut.
- Leaving out `c.set(G.hb, ...)` after a cut is not found, and cannot be: `hb` is then too high, so more variables than necessary are noted on the trail. The answers stay right.
- The shrinker stopped at a program with a goal that could be left out. `cmp('r')` of `test/random.ts` printed `r()`, which the reference refuses. The file now uses `con` and `cmp` of `src/cells.ts`.

### What I learned
- 310 ms of the 700 ms that a random program needs on Wasm are the encoder of the Wasm backend, and running takes 0.7 ms. `npm test` therefore has 150 programs on the interpreter, 50 on Wasm and 20 native ones.

### What was tricky to build
- While a program gets smaller it can change into another known difference: arithmetic without a value is a trap here and an error in the reference. A smaller program counts only if it also ends with a trap when the first one did, and does not when it did not.

### What warrants a second pair of eyes
- `save` compares with the beginning of the log and not with that of the trail. In the prototype a full area of choice points could have run into the log.

### What should be done in the future
- N/A

### Code review instructions
- `test/smaller.ts` and `compareGoals`.

### Technical details
- `batch` allows four jobs at a time, and two of the places are taken by browsers that have been running for days (`batch --list`). My checks often waited for minutes.

## Step 12: Size, build time and speed (B6)

The open question of the guide was whether the seven programs without goals as terms get slower. They cannot: their code is the same as before.

### Prompt Context
**User prompt (verbatim):** see Step 1. The coordinator: "write the measurement script and measure the seven programs on the laptop, old and new alternately in one process, at a size that finishes in about a minute. Do not send a timing request yourself; tell me the exact command".
**Assistant interpretation:** Step B6, with a script that also runs on uu.
**Inferred user intent:** see Step 1
**Commit (code):** the commit that contains this entry

### What I did
- `sources/before/`: the five source files of the app at `7bb2556`, so that both versions run in one process and on a machine without the repository's history.
- `scripts/13-before-and-after.ts size` and `speed`; `scripts/14-same-code.ts`, which compares the WebAssembly of both versions section by section.
- `gate/75-speed.ts`, which lets `npm run gate -- timing --label prolog-001-speed` run the script on a timing CPU. I linked it, ran `npm run -s gate -- plan timing`, which sends nothing, and unlinked it.

### Why
- `speed` builds each version three times. Where V8 or the linker puts a function can change its speed, and then the numbers of the same code differ from build to build.

### What worked
- Size: a program without goals as terms grows by 5 to 12 bytes, 5 of them for the new global variable. With them it grows by 5.3 to 5.8 KB and 24 or 25 functions.

| Program | Before | Now | With goals that are terms |
|---|---:|---:|---:|
| nrev | 3543 B, 15 functions, 78 ms | 3548 B, 15 functions, 78 ms | 8852 B, 39 functions, 197 ms |
| tak | 1980 B, 14 functions, 51 ms | 1985 B, 14 functions, 50 ms | 7265 B, 38 functions, 171 ms |
| qsort | 5550 B, 18 functions, 89 ms | 5555 B, 18 functions, 120 ms | 10857 B, 42 functions, 242 ms |
| queens | 5779 B, 23 functions, 154 ms | 5784 B, 23 functions, 113 ms | 11075 B, 47 functions, 220 ms |
| deriv | 19740 B, 49 functions, 392 ms | 19745 B, 49 functions, 358 ms | 25081 B, 73 functions, 514 ms |
| zebra | 6280 B, 29 functions, 135 ms | 6292 B, 29 functions, 113 ms | 12065 B, 54 functions, 205 ms |
| primes | 4713 B, 20 functions, 109 ms | 4718 B, 20 functions, 131 ms | 10016 B, 44 functions, 188 ms |
| all in one text, query `nrev(...)` | 39557 B, 105 functions, 846 ms | 3012 B, 15 functions, 31 ms | 8317 B, 39 functions, 75 ms |
| the same, query `G = nrev(...), G` | refused | 9039 B, 37 functions, 80 ms | |

- `scripts/14-same-code.ts`: the code sections have the same number of bytes in six programs, and zebra has 7 more. They differ because the functions stand in another order: the linker lists them as it reaches them. In a temporary copy of the app whose linker keeps the old order, the code of nrev, tak, qsort, queens and deriv is identical byte for byte. In zebra and primes the auxiliary predicates of `\+` and `;` still had another order.

### What didn't work
- Speed on the laptop (load 6 to 8), best time of each of three builds in µs:

| Engine | Program | Before | Now | Middle / middle |
|---|---|---:|---:|---:|
| wasm | nrev | 3.72 3.81 4.07 | 3.67 4.15 4.28 | 1.088 |
| wasm | tak | 1.02e+3 1.09e+3 1.21e+3 | 1.03e+3 1.26e+3 1.26e+3 | 1.154 |
| wasm | qsort | 6.24 6.38 6.87 | 6.10 6.66 6.75 | 1.044 |
| wasm | queens | 966 971 987 | 911 945 986 | 0.973 |
| wasm | deriv | 1.40 1.45 1.49 | 1.35 1.39 1.58 | 0.960 |
| wasm | zebra | 1.04e+3 1.05e+3 1.11e+3 | 1.05e+3 1.14e+3 1.17e+3 | 1.090 |
| wasm | primes | 11.0 12.1 12.1 | 10.9 11.8 11.9 | 0.977 |
| native | nrev | 2.61 2.66 2.77 | 2.54 2.66 2.66 | 0.999 |
| native | tak | 665 671 684 | 657 700 716 | 1.043 |
| native | qsort | 4.06 4.30 4.33 | 4.04 4.08 4.52 | 0.948 |
| native | queens | 908 949 969 | 873 882 886 | 0.928 |
| native | deriv | 0.798 0.829 0.838 | 0.810 0.814 0.819 | 0.982 |
| native | zebra | 587 592 596 | 585 591 600 | 0.997 |
| native | primes | 6.76 6.83 6.95 | 6.86 6.95 7.08 | 1.017 |

  Builds of the same version differ by up to 22 percent (tak on Wasm, now: 1030 to 1260), so ratios between 0.93 and 1.15 say nothing here.

### What I learned
- The guide's worry about qsort on Wasm (1, 7 and 11 percent slower) was measured with the prototype. It had 1 MB of symbols in front of the heap in every program, so all addresses in its code were others. In the finished app the code for qsort is the same as before.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- The order of the functions is the only difference that is left. If a timing run shows one, that is where it comes from.

### What should be done in the future
- The timing run on uu.

### Code review instructions
- `scripts/14-same-code.ts`.

### Technical details
- For uu, from the repository's root: `npm run gate -- link ttmp/2026/12/23/CTK-PROLOG-001--prolog-from-text-with-call-n-on-every-engine/gate`, `npm run gate -- timing --label prolog-001-speed`, `npm run gate -- unlink`. The table comes back as `sources/prolog-001-speed.md`.

## Step 13: The merge (C1 to C3)

Part A was finished on `ctk/prolog-001-reader` at `2a51dd9`. Part B's own full run was green (46 of 46 tests in both modes), so I merged and connected the two parts.

### Prompt Context
**User prompt (verbatim):** see Step 1. The coordinator: "When part B is committed and its own full test run is green, go straight on with the merge, steps C1 to C4, in your worktree on ctk/prolog-001. Do not wait for me in between."
**Assistant interpretation:** `git merge ctk/prolog-001-reader`, then the four steps of Section 17.4 with the coordinator's additions.
**Inferred user intent:** One system: text in, answers out, with goals as terms.
**Commit (code):** `20edba2` (the merge), and "prolog: the new reader reads the library, prolog.library lists it, and 114 of 210 rows of the conformance table pass"

### What I did
- `git merge --no-ff ctk/prolog-001-reader`. One conflict, in the list of exports of `src/index.ts`: both sides had added lines at the same place. All of them stay.
- C1: `library()` in `link.ts` is the default of the option `library`. The tests of part B no longer pass it, and `test/solve.ts` is gone: `prolog.open`, `readProgram` and part A's `ask` do what it did. `test/reader.test.ts` imports `LIBRARY`, the `todo` mark is removed, and the comments of `Engine.memory` and `paged` say that an answer has to be read before the next `redo()`.
- C2: `prolog.library`, a map from functors to `{ summary }`.
- C3: the list "P3" of `test/conform.test.ts` is empty and removed.
- `examples/splits.mjs` uses `prolog.open`.

### Why
- `library()` is not in `library.ts`, as the guide had planned. `clauses.ts` reads the summaries there and `reader.ts` imports `clauses.ts`, so the import would have been a circle.

### What worked
- The conformance table at the first try: 114 of 210 questions, 66 on the engine and 48 by the reader and the writer. All 24 rows of the list "P3" pass.
- The random comparison before the merge, with goals that are terms, on Wasm: seed 71 700 of 700 programs, seed 72 698 of 700, seed 73 697 of 700, no difference. 2,174 answers, and 960 runs end with an error. Five were left out: two with a term that contains itself, three without an end.
- A list of 20,000 elements is read back and written. So is one of 200,000 elements, in 0.3 seconds, with node's default stack.

### What didn't work
- The printed list as a goal of its own, `query('X = [...]')` with 10,000 elements and more, ended with `Maximum call stack size exceeded`, after 3 to 6 seconds with the larger stack. `vars` was a recursive generator, which takes quadratic time in a long list, and `cells`, `intern` and `mention` were recursive too. They use one iterative walk now, `parts`. The answer comes after 13 to 25 ms: `a clause of $query/1 can write 25006 cells: more than the heap test keeps free`.
- `scripts/13-before-and-after.ts` imported the helper that I had removed. It uses the new reader now.

### What I learned
- A goal in a text can hold a list of about 8,000 elements. That limit was there before, and it is in the guide now (Section 13).

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- `test/conform.ts` has the two helpers `ask` and `agree`, which most tests use now. `agree` compares with the textbook's `runner()`.

### What should be done in the future
- N/A

### Code review instructions
- `src/link.ts`, `library()`; `src/prolog.ts`, `prolog.library`; `src/clauses.ts`, `parts`. Then `test/conform.test.ts`.

### Technical details
- Rows by group are in Step 14.

## Step 14: RV32 with goals as terms, and the end (C4)

The emulator had only run programs without goals as terms. The first random program with them did not compile, because RV32 cannot pass nine arguments in a tail call.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Step C4, and a check of goals as terms on the fourth engine, because the ticket is called "call/N on every engine".
**Inferred user intent:** see Step 1
**Commit (code):** the commit that contains this entry

### What I did
- `test/rv32.ts`: 50 random programs with goals that are terms, compared with the textbook's complete system.
- The arguments of a predicate behind the seventh go through words of the first page: `given` and `entry` in `compile.ts`, `at.args` in `machine.ts`. The design is in the guide, Section 5.4, with the two other ways.
- `MANY` in `test/conform.ts`: 11 goals for predicates with 7 to 10 arguments, for `test/control.test.ts` and `test/rv32.ts`.
- README; `.gate.d/10-suites-packages.ts`: 82 tests, 3 minutes; `npm run plans:update -w tools/gate`, which changed one line of the fixture; "As built" notes in the guide.

### What worked
- `batch npm test -w apps/prolog` on the final code: 82 of 82 tests with checks off (94 s) and 82 of 82 with checks on (158 s). `batch npm run rv32 -w apps/prolog`: 11 of 11, 102 s, and the cycles of part A to the last digit. `batch npm test -w tools/gate`: 292 of 292.
- `bench/fuzz.mjs` on the final code: Wasm, seed 81, 498 of 500 programs; x86-64, seed 82, 100 of 100; the interpreter, seed 83, 150 of 150. No difference. The two others had a term that contains itself.
- `bin/prolog.mjs` with `map(likes, L, [tea, milk])`, `first(likes(bob), X)` and an unknown predicate prints the same on all four engines.
- `scripts/13-before-and-after.ts size` on the final code: the sizes of Step 12 to the byte.
- Conformance rows by group:

| Group | Right | On the engine | By the reader and the writer |
|---|---:|---:|---:|
| tokens | 10 of 11 | 5 | 5 |
| operators | 25 of 26 | 7 | 18 |
| minus | 13 of 14 | 8 | 5 |
| writing | 20 of 21 | 0 | 20 |
| quoted text | 4 of 10 | 4 | 0 |
| order | 0 of 16 | 0 | 0 |
| types | 7 of 23 | 7 | 0 |
| errors | 1 of 22 | 1 | 0 |
| arithmetic | 8 of 18 | 8 | 0 |
| control | 26 of 41 | 26 | 0 |
| modules | 0 of 8 | 0 | 0 |
| all | 114 of 210 | 66 | 48 |

### What didn't work
- `npm run rv32` with the new test, before the change:

```text
Error [UnsupportedError]: call/8 *: a tail call on RV32 passes its arguments in registers, and these do not fit
```

  `call/8` has eight arguments and the top of the heap. It is compiled if a goal can be a term and the name `call` occurs in a term.

### What I learned
- The limit concerned more than `call/8`: no program with a predicate of eight or more arguments compiled for RV32 with the default option. Nobody had tried one.

### What was tricky to build
- N/A. The three places that enter a predicate all call `given`, and there is one entry.

### What warrants a second pair of eyes
- Between `given` and `entry` cells are only in the first page. No collection can run there, because the entry loads them before its test. P7 has to keep that order.

### What should be done in the future
- The timing run on uu (Step 12).

### Code review instructions
- `given` in `src/compile.ts` and its three uses, then the first lines of `entry`.

### Technical details
- A loop with 6 to 12 arguments takes 4.2 to 4.5 ns a step on Wasm with the change and 3.8 to 4.2 ns before, on the busy laptop, also for 6 arguments, where the code is the same. On x86-64 it is 3.9 to 5.8 ns and 4.1 to 5.2 ns.

## Step 15: The timing results, and the project report

The timing run on uu answers the last open question of the guide. After that I drafted the project report for the Obsidian vault. For it I printed the example's values from the finished code, measured the costs of a call again, and counted how many random programs show the design mistake of Step 5.

### Prompt Context
**User prompt (verbatim):** "After each milestone,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill)."
**Assistant interpretation:** The coordinator asked for a draft with one line of thought and one example, whose numbers come from committed outputs or new runs, and for the uu numbers in the guide. The coordinator reviews the draft and commits it to the vault.
**Inferred user intent:** A text from which a programmer learns how goals as terms work, and what the evidence is worth.
**Commit (code):** 77eab7c (timing, scripts, outputs), and the commit that contains this entry

### What I did
- Guide, Section 11.3: the table from `sources/prolog-001-speed.md` (request r12116, made by the coordinator). Sections 6.5, 11.4, 13 and 18.4: values and measurements of the finished code. `index.md`, `tasks.md`.
- `scripts/15-report-values.ts`: tokens, converted clauses, traces, memory, symbol rows, the compiled functions and 16 outcomes on four engines beside those of the textbook's system.
- `scripts/16-what-a-generator-shows.ts`: plants the mistake of Step 5 in a temporary copy of the app and counts the programs that show it, with today's generator and with one that lacks the later additions.
- `scripts/17-costs-of-a-call.ts`: nanoseconds for a call through a term, and the number of loop steps that fill the trail.
- The report: `Projects/2026/12/24/PROJECT REPORT - CTK-PROLOG-001 - What a Prolog compiler needs when a goal can be a term.md` in the vault. Not committed there.

### Why
- The guide's values of the example came from the prototype, whose symbols have other numbers.
- "More than 2,000 programs did not show it" says little without the rate at which a program can show it.

### What worked
- Generator study, 1,000 programs for each line, on the interpreter: without the later additions 0 of 993 (seed 91) and 0 of 995 (seed 92) differ from the complete system. With today's generator 24 of 992 and 25 of 994 do, the first at number 84 and 31. Against the machine of Chapter 9 it is 13 and 11.
- The coordinator's `05-iso-goals.mjs` on this worktree: `58 goals on three engines, 0 differences`. Four of the 58 have no expected outcome in the script (`null`) and are only printed. Two run on Wasm and natively only.
- With 65,536 bytes of trail a loop with a cut in each step runs 16,384 steps, with 131,072 bytes 32,768: one word a step.
- Both Mermaid diagrams of the report were rendered with mermaid-cli. All links point to files on `origin/ctk/logic-002`, except three to files of this step.

### What didn't work
- `find / -name "mermaid*.min.js"` ran into the 120 s limit and went on in the background. I stopped it and looked in `~/.npm/_npx` instead.

### What I learned
- The first generator could not show the mistake with either reference. The other reference was not the only reason why the mistake stayed hidden, as Step 5 suggests.
- A loop step on the laptop now takes half the time of the first measurement (`p(N)` on Wasm: 4.7 ns against 10.3 ns), because the machine was less busy. Only numbers of one run can be compared.

### What was tricky to build
- The first draft explained the barrier argument wrongly: that the barrier of `$or1` would not remove the choice point between its own clauses. It does. What it leaves are further clauses of `first/2` and choice points of goals in front of the semicolon. In the example both barriers are the same choice point, so the trace does not show the difference.

### What warrants a second pair of eyes
- Section 9.3 of the report. The older generator is a reconstruction from today's one (three changes in script 16), not the original file.
- tak in machine code is 3.6 percent slower in all three builds. The WebAssembly of both versions differs only in the order of the functions. I have not compared the machine code, and the cause is not known.

### What should be done in the future
- The links to the scripts 15 and 16 and to `sources/07-report-values.txt` work when this branch is merged into `ctk/logic-002` again.

### Code review instructions
- `scripts/16-what-a-generator-shows.ts first 91 1000` and `today 91 1000`. 100 programs take 3.5 seconds on the laptop.
- `scripts/15-report-values.ts` against `sources/07-report-values.txt`: the output is the same every time.

### Technical details
- Laptop: 11th Gen Intel Core i7-1165G7, Node 24.18.0. uu: AMD Ryzen 9 3950X, CPU 15 at 3796 MHz, its group idle.
