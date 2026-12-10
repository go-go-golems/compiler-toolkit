---
Title: Build diary
Ticket: CTK-JS-015
Status: active
Topics:
    - compiler
    - javascript
    - performance
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "The build agent's diary for CTK-JS-015: the user's answers, phase 0's timing, phases 1-7 as built, every failure with its command, the gate verdicts, the after timing and the pull request."
LastUpdated: 2026-12-10T08:00:00-05:00
WhatFor: ""
WhenToUse: ""
---

# Build diary

The build agent's diary for CTK-JS-015 (the design agent's is `01-diary.md`). Commands run from the worktree
`compiler-toolkit-wt/js-015`, branch `ctk-js-015/doubles-strings`, unless they say otherwise. `$T` is the ticket folder;
`$S` the build agent's scratchpad (`/tmp/claude-1000/s/311601399593/scratchpad`).

## Step 1: The request and the user's answers

### Prompt Context

**The brief (verbatim, abridged where it only lists paths):** "You are the build agent for ticket **CTK-JS-015** in
compiler-toolkit's apps/js: "unboxed doubles in object fields and array elements, and string fast paths". The design is
written and approved; your job is to implement it, end to end, up to an opened pull request. … Its base, PR #59
(`ctk-js-007/objects`), is now merged into origin/main (merge commit e8172b7). First `git fetch origin && git rebase
origin/main` (only the three CTK-JS-015 ticket commits replay), then `git push --force-with-lease origin
ctk-js-015/doubles-strings`."

"**The user's decisions.** The user answered the design's questions Q1–Q9 (§10.1) on 2026-12-10: "design questions: go
with your recommendations". So every recommendation in §10.1 is decided, and D1–D9 (§10.2) stand. Write this into the
ticket first: tick the task, add a changelog entry, and quote the user's words in your diary."

"**How to work** … **Phases:** follow design §8 in order (phase 0 timing before the first code change on uu and bling,
then phases 1–7). If the code shows that the design is wrong somewhere, change the design doc first … **Refactors:** the
end result is gated, not each step. … **Testing (the user's policy):** while building, run tier 0 only … Per design D9,
send one `npm run gate -- test --base origin/main` request after phase 2. At the end, the final verdict is a **narrowed
checkpoint** … on x86-64 and AArch64. Native only … **Timing:** only on uu and bling, with apps/js's benchmark protocol
… Before (phase 0) and after (phase 7). The kernels that matter are nbody, arrays, strbuild, strsearch and numstr against
node's tiers, plus all the others so slowdowns are seen. … Also record the React rung's mid size and native compile time
before and after phase 2 (design §10.3). **Another agent** (CTK-JS-016 …) works in parallel on toolkit/mid/backend
compile time and on bench-js real-program benchmarks. Stay within apps/js …"

"**Finishing** 1. Narrowed checkpoint passes on both hosts. Push. 2. Open the PR … 3. Wait for the GitHub Actions run … 4.
**Vault report** … 5. Final message … Don't merge the PR."

**The user's answers to Q1-Q9 (verbatim, as the brief quotes them):** "design questions: go with your recommendations".

### What I did

- `git fetch origin && git rebase origin/main`: the three ticket commits replayed (df2b3ee ticket created, e22284c
  design doc, 53fc3a5 the changelog's hash). `git push --force-with-lease origin
  ctk-js-015/doubles-strings:ctk-js-015/doubles-strings`: `+ 1ab5ac5...53fc3a5 (forced update)`.
- tasks.md: the answers' task ticked. changelog.md: the answers, quoted.

## Step 2: Phase 0, the timing before

### What I did

On 53fc3a5 (origin/main e8172b7 plus the ticket's documents), before any code change:

- uu: `OUT=$PWD/$T/sources/timing tools/bench-js/uu.sh ctk-js-015-uu-before --rounds 5 --builds
  node,node-sparkplug,ours,ours-pgo,ours-wasm,ours-pgo-wasm`: "submitted r3401: timing timing/ctk-js-015-uu-before: 1
  items, expected about 15 min (measured times)".
- bling: `ttmp/2026/12/09/CTK-JS-008*/scripts/01-bling-bench-detached.sh start . js015 ctk-js-015-bling-before
  --rounds 5 --builds node,node-sparkplug,ours,ours-pgo,ours-wasm,ours-pgo-wasm`: pid 2537515.

## Step 3: The user's update on testing and compatibility

**The user (2026-12-10, verbatim, as the coordinator relayed it):** "minimize test burden in both subagents. things will
be tested in full at integration timie, and tests really should be focused on the work at hand to make progress
quickly. btw we can break any backwards compatibility that would make the design more elegant / streamlined /
composable / consistent".

What this changes (the coordinator's reading):

- Tests: only focused tests of what I touch, while I work. **No `test` gate request after phase 2** (D9's middle step
  is dropped). At the end, one narrowed checkpoint (`--suites` limited to what the change reaches) **on x86-64 only**,
  unless something is AArch64-specific. GitHub CI on the PR is still checked.
- Compatibility: any backwards compatibility (APIs, image or runtime formats, flags, internal interfaces) may be broken
  when that makes the design more elegant, streamlined, composable or consistent. No shims, no old paths. Each break is
  recorded in the design doc and here.
- Timing before and after on uu and bling stays.

## Step 4: Phase 0's results, and React's size before

- uu: r3401 passed ("pass bench/timed @x64 uu 1 of 1 items"; "at its start 0 cores of other work"). Results in
  `sources/timing/ctk-js-015-uu-before.{json,md,csv,state.txt}`. Run time ÷ node (ours-pgo): nbody 16.08, arrays 3.65,
  strbuild 6.85, strsearch 4.76, numstr 2.89; geometric means ours 2.489, ours-pgo 1.977.
- bling: started (pid 2537515), fetched at the end.
- React's rung, `$T/scripts/03-react-size.ts` (new: bundles the rung as the ladder does, captures it, compiles it whole,
  counts mid values before and after mid's optimizer, times each step, runs it natively and compares with node). A
  compile time on the laptop: the brief's "native compile time" for design §10.3; compared only with the same script on
  the same machine after phase 2. `sources/react-before-phase2.txt`:

  | step | before |
  |---|---:|
  | compileWhole | 8.3 s |
  | mid values (662 functions) | 457 861 |
  | optimizeMid | 13.7 s |
  | mid values after the optimizer | 420 398 |
  | emit Wasm | 10.4 s |
  | compileNative | 59.0 s |
  | native run | exit 0, node's output |

## Step 5: Phase 1, double fields

### What I did

- `runtime/maps.rtq`: details bit 5 (Double); `LoadField(o, details)` copies a box (`Float64ToNumber`), `StoreField(o,
  e, v)` writes a number into the box (`StoreDoubleField`) or generalizes; raw `LoadFieldWord`/`StoreFieldWord`;
  `GeneralizeField` (owner by back pointers, `ClearDoubleInTree`, the map itself, then `ClearDoubleICEntries`);
  `CopyAddField(m, key, attrs, rep)` with `RepresentationOf(value)`; `AddDataProperty` generalizes a Double transition
  taken with a non-number, allocates the box before the map store, clears a replaced PropertyArray;
  `MakePrototypeMap` copies the descriptors (`CopyDescriptors`); `VerifyMap` (a representation only on fields, the
  parent's representation inherited) and `VerifyObject` (a Double slot holds a Smi or a HeapNumber); `CopyDoubleBox`.
- `runtime/ics.rtq`: handler bit 32; `FieldHandler(m, details, flags)` sets it; `TransitionHandler` too;
  `LoadICHit` copies; `StoreICHit` writes into the box, stores Smis, allocates a new field's box before the map, and
  returns false for a non-number (the generic store generalizes); `ClearDoubleICEntries` scans RuntimeState slot 3.
- `runtime/gc.rtq` + `src/rtq/gc.ts`: rule 7, one reference per box, after a collection (`MarkBoxes`,
  `CountBoxReferences`, `CountBoxSlot`; externs `CountBoxReferences`, `AddressOf`).
- `src/image.ts`: `STATE.feedbackVector` (slot 3); `src/whole.ts` writes the vector there.
- `src/ics.ts`: `lowerNamedLoad` copies (CopyDoubleBox) or, fused with the guard, reads the double; `lowerNamedStore`
  takes `StoredValue` (`{ tagged }` or `{ f64 }`): into the box, a Smi over a Smi, a new field's own box allocated
  inline before the map store. `src/whole.ts`: the fusion of `named_load` + `untag_float64`, and stores of doubles
  boxed only where needed. Design §3.7 says how this differs from §3.4 (no tjs attributes), and §12 lists the
  compatibility breaks.
- `corpus/fieldreps.js` (captured: `npm run corpus -- fieldreps`, "364 bytes of output"); added to `WHOLE`.

### What worked

- `run corpus/fieldreps.listing --whole --check`: "same output as node" on wasm and native, with `--no-ics`, with
  `--gc-interval 1 --verify-heap`, with `TK_CHECKS=1`, with its profile (wasm, native), with the wrong profiles `smi`,
  `heapnumber`, `seed:3`, and with `--bail all`.
- nbody, `$T/scripts/01-alloc-count.ts` at N = 100 and 200 (laptop, Wasm): with a profile 37 120 and 69 120 bytes:
  **320 bytes per step** (20 HeapNumbers: `Math.sqrt`'s, phase 3), from 1520. Without a profile 518 096 and
  1 030 096: **5120 bytes per step**, from 2240 (Q2's finding: tagged loads copy, 320 HeapNumbers per step).
  `run nbody (N=10) --whole --engine native --check`: node's output, with and without the profile.
- Tier 0, checks off: `node --test test/ics.test.ts test/ics-profiles.test.ts test/ics-setters.test.ts
  test/verify.test.ts test/objects-builtins.test.ts`: "tests 14, pass 14, fail 0".

### The planted fault (design §7.4)

`LoadField` made to return the box (`return b;` for `return Float64ToNumber(b.value);`):

- `run corpus/fieldreps.listing --whole --engine wasm --check --no-ics`: "DIFFERENT from node"; the aliasing line
  printed `9.75 9.75 2.25 9.75 -1.5 -1.5` for node's `1.25 9.75 2.25 9.75 2.5 -1.5`.
- with `--gc-interval 1 --verify-heap`: "ctk-js: heap verifier: broken rule 7 at address 172168", "wasm trap:
  unreachable".

Reverted (`grep -c "return Float64ToNumber(b.value);" runtime/maps.rtq` → 2; the run again "same output as node").

### What failed

- My first patch script for maps.rtq stopped on its first replacement: the header comment's text wraps across lines
  ("AssertionError: ('// the field index in bits 8-23. Field index f < n', 0)"). Edited that line with sed instead.
- The first tier-0 run's summary grep matched nothing (`^# tests`): node's spec reporter prints `ℹ tests N`. Rerun with
  the output in a file.
- Whole programs, checks off: `CTK_JS_WHOLE_PROGRAMS=fieldreps,objects,shapes,profiles,literals,construct
  CTK_JS_WHOLE_ENGINES=wasm,native node --test 'test/whole-*.test.ts'`: "tests 33, pass 12, fail 0". Checks on
  (`TK_CHECKS=1`, fieldreps,objects,shapes, wasm): "tests 31, pass 3, fail 0". The five tier-0 files with checks on:
  "tests 14, pass 14, fail 0".
- A first run of the whole-program files failed (12 of 12: "RtqError: arrays.rtq:34:48: argument 3 of
  AllocateJSArray, true: bool is not int32"): it read the runtime's sources while I had begun phase 2's edits. I saved
  the tree (`$S/p2/tree.tar`), put back phase 1's files alone (maps.rtq from a copy made before phase 2, the others from
  HEAD and phase 1's one-line edits), and ran it again: the results above.
