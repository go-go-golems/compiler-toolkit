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
