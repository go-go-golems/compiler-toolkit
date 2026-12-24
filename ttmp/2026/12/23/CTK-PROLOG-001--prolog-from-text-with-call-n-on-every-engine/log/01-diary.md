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
