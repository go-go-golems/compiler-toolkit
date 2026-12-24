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
