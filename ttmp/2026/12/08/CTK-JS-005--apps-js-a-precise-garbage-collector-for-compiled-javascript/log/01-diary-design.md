---
Title: 'Diary: design'
Ticket: CTK-JS-005
Status: active
Topics:
    - compiler
    - javascript
    - typescript
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "The design of CTK-JS-005 (a precise copying collector), as written by the design agent: what was read, decided and left open."
LastUpdated: 2026-12-08T20:44:15.006033174-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: design

The design agent's diary for CTK-JS-005. The design document is design-doc/01.

## Step 1: The request, the reading, and the collector's design

The same agent designed CTK-JS-003 to CTK-JS-007; the shared reading and evidence are in CTK-JS-003's diary, Step 1 (the user's
request verbatim, the brief summarized, the files read, the census). This step records what was read for the
collector in particular and why the design came out as it did.

### Prompt Context

**User prompt (verbatim), 2026-12-08, as the coordinator's brief quotes it:** "can we compile ign tough?", "exactly,
lower ign into mid and then generate native code / wasm", "how would you break this into tickets?", then "ok, create
the tickets and their design docs, and then send off agents to build them (and have them keep diaries and all)." And:
"we don't care about timing for any of this work, only once significantly bigger packages start working".

**The brief, for this ticket (summary):** a precise collector in rtq: the algorithm (copying vs mark-compact, with
reasons), roots on Wasm (shadow stack) and native (mid's gcroots), heap verification, the forced-collection test mode;
ground it in apps/c's collector and gcroots use (apps/c/test/gcroots.test.ts and the code it tests).

**Assistant interpretation:** a collector design that compiled JavaScript can be tested against with a collection at
every allocation, on every engine.

**Inferred user intent:** CTK-JS-006 and CTK-JS-007 can rely on memory being reclaimed, and every later program is checked
under stress.

### What I did

- Read `packages/mid/src/opt/gcroots.ts` in full (which values, where, when; `keepCollectorsCalled`; "run it last"),
  `apps/c/test/gcroots.test.ts` (the list program prints "roots kept" with the pass and "roots missed" without),
  `apps/c/src/index.ts` (`gcRoots` option, run after the optimizer).
- Grepped mid for `volatile`: `gvn.ts` neither forwards nor merges volatile loads (lines 174, 189), `licm.ts` does not
  hoist them (line 93), `promote.ts` skips them. Read `frame.enter`/`stack.slot` in `ir.ts` (lines 514–521): frames
  are on the shadow stack (`stackPointer`) in linear memory.
- Re-read the tjs document §8.4 and the rtq document §7 ("Roots for the collector") and §11 (open question: does the
  collector move objects).

### Why

- Copying over mark-compact: fewest passes and least code, bump allocation kept, cost proportional to live data, which
  is what makes "a collection at every allocation" affordable (design-doc/01 §5.1, §6).
- A root stack instead of frame slot areas: every word is tagged, so scanning needs no frame layouts; the frame slots
  may hold raw data.
- The pass before the optimizer: after the optimizer, derived pointers may already be live across calls, which no
  reload repairs. The volatile facts above make the reloads stick.
- Card marking for the image: built-in objects and the global object are mutable and point into the heap; scanning the
  whole image per collection would make the stress mode cost the image's size per allocation.

### What worked

- The code facts the design rests on were all confirmed in the source (lines cited above).

### What didn't work

- No failures in this step; nothing was run.

### What I learned

- `gcroots` already has the right shape (liveness across calls, collectors reached transitively, volatile stores);
  what it lacks for a moving collector is the tagged predicate, the reload with SSA repair, and its place in the
  pipeline.

### What was tricky to build

- The argument area: a callee may build `arguments` or a rest array after allocating, so the caller's argument area is
  a root. This depends on CTK-JS-002's calling convention, so it is a proposed change (design-doc/01 §12.1).

### What warrants a second pair of eyes

- §5.3's claim that running the precise pass first makes the optimizer safe: GVN and LICM facts are cited; the
  inliner's behaviour (an inlined callee keeps its own prologue, saves, reloads and epilogue) should be checked in
  `opt/inline.ts` when the pass is built.
- The global numbering (4 `root_sp`, 5 its limit) continues CTK-JS-003's (0–3).

### What should be done in the future

- Record the precise mode in the toolkit's guide when it is built (AGENTS.md: the guide is the reference).

### Code review instructions

- design-doc/01 §5.1 (algorithm), §5.3 (roots), §5.4 (barrier), §5.7 (stress), §12.

### Technical details

- Forwarding word: the copy's tagged address + 2 (low bits 11). Zap word: 0xFFFFFFF1. Cards: 512 bytes. Semispaces:
  4 MiB initially, doubled when more than half full after a collection. Root stack: 1 MiB.
