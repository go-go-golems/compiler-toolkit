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
