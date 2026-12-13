---
Title: Implementation diary
Ticket: CTK-WB-004
Status: active
Topics:
    - workbench
    - backend
    - provenance
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T14:06:59.575280052-05:00
WhatFor: ""
WhenToUse: ""
---

# Implementation diary

## Step 1: Link each line of code to its value, and make one listing for every target

A reader can follow a value from the IR into its RV32 or bytecode lines, and from a line back to its value. All targets
share one listing with columns, branch arrows, an explanation of the selected line and the keyboard.

This step was written after the work, from its commands and output. The verdict of a gate is not in it, because none was
requested for this ticket yet.

### Prompt Context

**User prompt (verbatim):** "can we make the "output" view of emitted assembly / bytecode pretty / feature rich too? or is it already?"

**User prompt (verbatim):** "check if that branch actually also added the stuff you would need for the better bytecode/asm tile"

**User prompt (verbatim):** "no need to test, go ahead. leet's get things done"

**Assistant interpretation:** Build steps 1 to 3 of the proposal, RV32 and bytecode first. #89 streams x86-64 functions and
records no values, so the record had to be made here.

**Inferred user intent:** Output should be as useful as the IR listing.

**Commits:** 5d0577e (backend), 59fb9a3 (worker), 22e184b (view)

### What I did

- `emit.ts` keeps what is being emitted and stores it for each line in `made`, with `keepOrigins` only.
- The worker turns that into value ids, registers and a short explanation for each line of the traced functions.
- Bytecode lines use the positions `translate` puts on Ign values, and the real jump targets.
- `listing.ts` reads functions, branches and columns from the text. `output-view.ts` replaces the old view.
- `code()` in `app.ts` finds the lines of the followed value, from the picked step onward.

### Why

The emitter knows the value. Matching registers and opcodes afterwards would be a guess.

### What worked

- The RV32 text is the same with and without the record (`packages/backend/test/rv32-origins.test.ts`).
- In `stack`, all 3,228 lines of `evaluate` are accounted for, and every value they name is in the last IR.
- In `gcd`, `f64.eq` is two moves and `call __eqdf2`.
- An arrow key takes 4 to 27 ms in the `stack` trace (30.5 MB).

### What didn't work

- The C page loads the backends as a bundle of its own, so value ids made there would not match the worker's. The worker
  passes its `identify`.
- Switching from RV32 to bytecode lost the followed value. The path now starts from its nearest recorded origin.
- The cursor did not move when only the target changed.
- The first browser run used the wrong directory: `Cannot find module '…/wb-asm/build/capture.ts'`.
- In that run the C page also failed "Run then compiles the edit" and "C still runs with x86-64 selected". The next 7 runs
  here and 6 on `ctk-wb-003/follow-a-value` passed. The cause is not known.

### What I learned

The last RV32 snapshot is taken after allocation, so spills and reloads can be named too.

### What was tricky to build

A memory check can continue in a cold copy of later values. Each copied instruction has to name its own value, not the
check's.

### What warrants a second pair of eyes

- `code()` includes every value made from the followed one. The argument moves of a call count as its lines.
- `writerOf` stops at labels and at calls. It does not look through a block's predecessors.

### What should be done in the future

- Value links for x86-64 and AArch64. Their emitters edit the text after writing it.
- Compare the assembly of two settings.
- Find the cause of the failed edit check.

### Code review instructions

Start at `made` in `packages/backend/src/rv32/emit.ts`, then `packages/workbench/src/page/output-view.ts`. Run
`npm run build -w apps/workbench -- --js` and `npm run smoke -w apps/workbench -- --js`.

### Technical details

Both browser suites passed at the end: 95 checks (JS served and file, C file, without Doom, SQLite and the core page).
`scripts/01-shots.mjs` makes the screenshots and `scripts/02-walk.mjs` the keyboard walk.
