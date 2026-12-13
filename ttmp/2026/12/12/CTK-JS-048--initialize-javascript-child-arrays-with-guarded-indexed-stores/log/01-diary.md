---
Title: Diary
Ticket: CTK-JS-048
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Decisions, measurements, errors and review notes for CTK-JS-048."
LastUpdated: 2026-12-12T21:14:41.517075716-05:00
WhatFor: "Reproduce the experiments."
WhenToUse: "When reviewing child arrays and timing."
---

# Diary

## Step 1 — Follow the store into the runtime

Started from `f67c9ea` after publishing the GC article at vault commit `7f9d59f`. The 049 pair has identical costs at offset 186. The backing array begins empty even though JavaScript length is positive. Consequently merely recognizing the hole inside the inline cache would miss the first store.

### Prompt Context

**User prompt (verbatim)**

> then once done, do 048 and then run the timing job to get clean numbers against node, then the profiling / trace-repl runs (see docs if you need to remember how that works).

> report node timing results here

**Assistant interpretation** Implement the previously scoped child-array improvement. Use the explicitly authorized timing request for React SSR only. Then profile the measured program and compare its optimizations with V8.

**Inferred user intent** Determine the remaining gap using elapsed time, then explain the costs using the same inputs.

### What I did

Read the CTK-JS-044 joined capture for `exports.createElement`, CTK-JS-049 `sources/count.json`, and `apps/js/{src/ics.ts,runtime/{arrays,elements,maps,ssr-output}.rtq}`. Checked the existing timing patch with `git apply --check ttmp/2026/12/12/CTK-JS-043*/scripts/01-baseline.patch` and consulted the gate user guide, the uu protocol and bench-js README.

### Why

Ordinary assignment can invoke inherited setters. A store to a literal does not supply a sufficient proof. The existing guarded output push has exactly the prototype check needed here.

### What worked

The 043 timing patch still applies. Both the 044 call table and the 049 site excerpt show 280,800 general calls at the child store. The earlier trace has polymorphic feedback and explicit map, bounds and elements-kind handling in TurboFan.

### What didn't work

`ls -d ../../trace-repl* ../*trace*` ended with `zsh:1: no matches found: ../*trace*`. The relevant checkout is `../../trace-repl-wt/js-028` at `b408b66`. `ls apps/js/test/*element*` and `rg -n 'SSROutputPush|ArrayPrototype' apps/js/test/*output*` had no matching filenames. Found the array harness in `objects-builtins.test.ts` and the image helpers it uses.

### What I learned

The constructor changes the logical length without reserving storage. The first assignment at index zero normally grows to 17 elements. This gives a bound for an exact reservation, independent of the observed React lengths.

### What was tricky to build

A known hole in an existing store and a zero-capacity array both need the prototype proof. The first assignment may change representation and allocate. Use the existing grow and element store operations and preserve the original generic path on a failed guard.

### What warrants a second pair of eyes

Confirm that each default map implies extensibility and the correct prototype, and that the chain is checked after evaluation of each value.

### What should be done in the future

Run focused cases before requesting a timing slot.

### Code review instructions

Start at `ArrayConstructor`, then `ArraySetLength`, `SetElement`, `SetInheritedElement` and `AddElement`. Check `src/builtins.ts` for the default maps and their kind transitions.

### Technical details

The 049 native site cost was 141,030,000 inclusive Ir. The denominator after 049 was 7,464,570,229 Ir. 043 supplies the three-round comparison. The 044 scripts retain the direct-call profile for a private copy of the frontend.

## Step 2 — Specialize additions below the current length

The unit fixture exposed the 17-slot reservation on a three-element array. The new path makes that three and leaves the other two slots absent. The native test compares observable effects with Node during collection at every allocation.

### Prompt Context

See Step 1. **Design commit** `0b6be65`.

### What I did

- In `runtime/elements.rtq` shared the existing growth expression and the output helper's prototype check. Used those macros in `runtime/ssr-output.rtq` as well. The new branch runs after the own-element check and before walking prototypes. It accepts only canonical holey Smi or tagged maps and a slot within length.
- Wrote a direct fixture check in `objects-builtins.test.ts` and a native comparison in `holey-init.test.ts`. Used the existing rtq image and compiler APIs.
- Prepared `scripts/01-timing.sh` using 043's adapter and three rounds for comparability.

### Why

A missing first backing slot would always miss a pure in-capacity optimization. The first-write rule gives small pre-sized arrays no larger backing than ordinary first growth and allows the subsequent writes to reuse that storage.

### What worked

With `T` denoting this ticket, `batch env TMPDIR="$(realpath "$T/scripts/work")" node --conditions=ctk-source --test --test-concurrency=1 --test-name-pattern='first write to a short|pre-sized array stores' apps/js/test/objects-builtins.test.ts apps/js/test/holey-init.test.ts` passed both tests. `batch node node_modules/typescript/bin/tsc --noEmit -p apps/js/tsconfig.json` passed. The native test exercised the mixed double/tagged transition, a setter installed during RHS evaluation, a throwing inherited setter and a non-writable inherited element.

### What didn't work

Before the runtime change, `batch node --conditions=ctk-source --test --test-name-pattern='first write to a short' apps/js/test/objects-builtins.test.ts` failed as intended at line 30 with `AssertionError [ERR_ASSERTION]: Expected values to be strictly equal: 17 !== 3`.

### What I learned

The existing grow and store routines cover GC and representation transitions. Avoiding an ordinary indexed lookup does not require new IR or generated pointer arithmetic.

### What was tricky to build

No prior evaluation of the source or knowledge of the Array constructor is required. The current map and prototype chain are checked at the point of assignment. Writes into an already-present slot are handled by the prior branch.

### What warrants a second pair of eyes

A later push past a short pre-sized array's length may now cause earlier growth. The first-write policy is bounded by the same growth formula as normal additions.

### What should be done in the future

Measure through the existing timing scheduler, then profile once on the measured inputs.

### Code review instructions

Inspect `SetElement`, `ArrayPrototypesHaveNoElements` and `NewElementsCapacity`, and run the two name-filtered cases above.

### Technical details

The normal fast maps are built in `src/builtins.ts`. The transition to a holey tagged array remains `FastElementStore`'s responsibility. The missing slot check does not apply to a present property or to dictionary elements.
