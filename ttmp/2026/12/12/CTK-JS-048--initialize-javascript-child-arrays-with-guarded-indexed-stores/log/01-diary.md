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

## Step 3 — Time the three builds on uu

The first timing job succeeded but the Node samples were too variable to accept. Kept the original build for the timing-only repeats. This also makes it possible to retrieve precisely the executable used by the scheduler.

### Prompt Context

See Step 1, in particular “report node timing results here”.

**Commit (code)** `88e05ac`

### What I did

- Ran `batch bash "$S/01-timing.sh" js048-ssr` from the repository root with `S` set to this ticket's scripts directory. The script temporarily applied 043's experiment and RSS patch. Request `r4842` on tree `77538aae57471e6d` passed both scheduler items in 3m43s.
- Prepared `02-prepare.sh`, reusing 044's capture scripts in an ignored directory. The inputs in the benchmark result match both of 044's SHA-256 digests. An initial read `cat "$P/scripts/10-replay.sh"` returned `No such file or directory`. 044's offline literal trial is `10-replay.py` and is unnecessary here.
- Adapted the 043 repeat patch to use the 048 request directory and label. Verified `git apply --check "$S/03-reuse.patch"`. Ran `batch bash "$S/04-remeasure.sh" 1` and then `batch bash "$S/04-remeasure.sh" 2`. Reviewed each result with `node --conditions=ctk-source "$B/scripts/03-review.ts" "$T/sources/LABEL.json"`, with `B` the 043 ticket.

### Why

The workload spread must clear the existing 10% flag. Startup-only samples are reported separately. Use the first clean workload comparison irrespective of the ratio.

### What worked

`batch bash "$S/04-remeasure.sh" 3` produced request `r4852` with wall spreads of 5.18%, 0.30% and 0.08% for Node, ordinary PGO and SSR. All checks passed. Posted the startup-adjusted medians of 350.38, 1305.79 and 743.73 ms in chat and stopped timing. `git diff --exit-code -- tools` showed no residual harness edits. Trimmed trailing spaces in the CPU logs only.

### What didn't work

The first job flagged Node at 11.29%. Request `r4846` had 29.7% activity on a sibling in the reserved group and flagged Node and SSR at 10.46% and 12.89%. Request `r4849` flagged Node at 16.51%. All three commands exited successfully. They failed the workload noise criterion. Kept all their results.

### What I learned

Using every round instead gives 376.49 ms on Node and 745.48 ms for SSR. The measurements support a gap close to twofold. The native median moved much less between requests.

### What was tricky to build

A timing-only request gets a different scheduler tree. `03-reuse.patch` directs the measurement to the original build directory. It reuses the original renderer RSS samples too.

### What warrants a second pair of eyes

The adjusted comparison deducts each program's own startup median. The CSV ratio is for whole processes. Startup spreads are high relative to intervals of a few milliseconds.

### What should be done in the future

Use the recorded source and profile for the capture, then compare the generated text to the measured library.

### Code review instructions

Check `sources/js048-remeasure-3.json` and `tools/bench-js/render.ts`. The table in design document 02 also gives the process samples in execution order.

### Technical details

The retained library is `react-ssr-N200-R200-SEED12345.iteration.pgo.so` from `js048-ssr-77538aae57471e6d`. Work on the 048 runtime is common to both native variants. No separate pre-048 timing was requested.
