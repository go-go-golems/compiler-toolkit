---
Title: Implementation diary
Ticket: CTK-CL-RET5
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Compare root publication, ABI, call transfers, guard cost and reuse across real clients before extending shared infrastructure."
LastUpdated: 2026-12-15T10:05:34.224719795-05:00
WhatFor: "Compare root publication, ABI, call transfers, guard cost and reuse across real clients before extending shared infrastructure."
WhenToUse: "Read before planning or changing this subsystem."
---

# Implementation diary

## Step 1 — Reproduce both call boundaries at the native baseline

I pinned the review to `ff32cdc` in its own checkout while CL-016's qualification continued. I wanted a direct observation of a suspended computation on both clients before proposing a shared API.

### Prompt Context

**User prompt (verbatim)**

> ok, the goal is to create an industrial-grade lisp compiler. continue following the roadmap and for whatever tickets ahead of you Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>
> As you then go trough the tickets and work (in parallel subagents or serially), before you start a ticket, make sure to flesh out the design document in full with all the gained new knowledge, and then start working on them, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
>
> After each ticket is done,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>
> Do add some "retrospective" tickets in there that are used to assess and refactor and tighten up things and take a step back, to stay in line with building a powerful reusable toolkit, using common lisp as a pressure point to make the thing coherent, elegant, reusable, consistent, around a set of sound core components.
>
> Leverage the fact that we can so easily define IRs and compiler passes and different approaches to be bold and not hesitate to run experiments and try different avenues.
>
>  Commit and push the bsidian vault when done (go-go-parc vault).

### What I did

- Created `/tmp/ctk-cl-ret5-review`, linked workspace packages from the offline cache and read the Run, Scheme and Lisp implementations.
- Added `scripts/00-boundaries.mjs` and `gate/65-boundaries.ts`. Captured the verdict and job log in `sources/`.
- Described both Scheme routes before requesting output, invoked a scalar entry, and decoded a list of exact numbers with WebAssembly memory.
- Asked the Lisp compiler graph for `sites` without linking. Recorded entry and exit PCs for each of the eight CL-016 workload families with two iterations per batch, including both parity cases.

### Why

CL-016 delivered two different ways to enter native code. A comparison between Scheme and the old scalar-only Lisp experiment would miss the cost of materializing activations.

### What worked

The scoped Gate request passed on x86-64 in four seconds. Both routes returned `28n` for Scheme integer 7. The rational test used 131,072 bytes of available memory. Lisp site inspection ran no linker and fired no observer.

### What didn't work

No command failed. The expected negative checks were useful. `decode` without memory reported `expected result memory` and `nativeWindow` rejected the stateful Scheme module with `requires one memory and no imports…`. Those assertions passed.

### What I learned

The visitor had 182 same-PC service candidates out of 388 logical regions and the parser 677 out of 1,433. Such a region might still include a guard. Determine legality from the selected operation and the kernel proof before attempting elision.

### What was tricky to build

A Scheme pointer names bytes in a stateful instance. A Lisp frame is a borrowed prefix of an array whose contents the caller must publish before the next callback. They have incompatible ownership rules.

### What warrants a second pair of eyes

Recheck the separation between observed same-PC exits and eligibility proved from instruction effect. Inspect the raw counts in `sources/00-boundaries.log`.

### What should be done in the future

Update the design before starting any production work. Recheck repeated invocation and collection with both native architectures.

### Code review instructions

Start at the two client imports in `scripts/00-boundaries.mjs` and compare `native.ts` with `packages/run/src/native/instance.ts`. The local result is narrow by construction.

### Technical details

```sh
git worktree add -b ctk-cl/ret5-review /tmp/ctk-cl-ret5-review ff32cdc
cd /tmp/ctk-cl-ret5-review
npm install --offline --ignore-scripts --no-audit --no-fund
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/gate/65-boundaries.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base ff32cdc --no-supersede --suites cl/review-boundaries; npm run -s gate -- unlink 65-boundaries.local.ts
```

## Step 2 — Keep immediate service requests on the host

Committed the review guide and probe in `eb52f45` before implementation. The first production change is `189326d`. I separated requests handled entirely by the machine from regions that actually invoked generated code.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Uploaded the revised 5,875-word guide to the Common Lisp directory on reMarkable, checked docmgr health, and started the three independent reviews in their own worktrees.
- Added `transfers` to the compilation graph and a single `needsService` rule shared with the Mid emitter. Replaced linear resume membership checks with a map. Immediate cases carry a frozen request.
- Preserved activation shape checks for both paths, callback timing and service execution. Exposed `event.invoked` and `native.invocations`. Extended the README.
- Added counting-link, guarded call, active cleanup and invalid entry tests. Ran the existing activation, workload and policy controls.
- Corrected the Scheme design after checking `heap.ts`. The collector uses temporary storage above the previous top and compacts back to the heap base.

### Why

Only the machine uses an unconditional service's inputs. Reentering a native leaf to request it materialized unrelated state and incurred a call even when the native step count was necessarily zero.

### What worked

The local Gate tree `1f615ecb4809c4a3` passed all five selected checks, including 45 native application tests per mode. The two-iteration parser probe still requested 1,433 services and transferred 6,926 input values in place of 12,528. All eight programs retained the same counts of immediate events. See `sources/40-immediate.log`.

### What didn't work

No test failed. While reading source I used a malformed zsh glob (`cat ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/gate/{8[0-5]*.ts}`, `zsh:1: no matches found`) and included `packages/toolkit/src/view.ts` in an rg query (`No such file or directory`). I listed the gate directory and read the actual definitions in `function.ts`. Piping the list of local Gate job directories to `head` printed `ls: write error: Broken pipe` after the requested lines.

### What I learned

The native invocation count must come from the selected plan. Observed zero steps can also result from a lookup failure or a successful integer kernel. A counting linker cross-checks the machine totals.

### What was tricky to build

The same entry may be reached recursively during a callback. The shared immediate request has to remain immutable. The machine copies its fields into an event before user code runs.

### What warrants a second pair of eyes

Review the handling of the first PC with an eligible kernel and callback failure before SCOPE. Both checks exercise real effects that a same-PC heuristic could lose.

### What should be done in the future

Measure the unchanged CL-016 protocol with this revision on uu under `r7957`. Evaluate whether projected inputs improve the remaining calls.

### Code review instructions

Start in `src/world/native-transfer.ts`, read the specialization decision in `native-abi.ts` and the `resume` branch in `native.ts`, then compare the counting link in `test/native-transfer.test.ts`.

### Technical details

```sh
remarquee upload bundle /tmp/ctk-cl-ret5-review/ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/design-doc/01-reviewing-native-call-boundaries-across-common-lisp-and-scheme.md --name "CTK-CL-RET5 Reviewing call boundaries and frame ownership after native compilation" --remote-dir "/ai/2026/12/15/Compiler-Toolkit/Common-Lisp" --latex-header-file ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/03-wrapping.tex --toc-depth 2 --non-interactive
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/gate/72-transfers.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base ff32cdc --no-supersede --suites cl/native-application,typecheck/apps/common-lisp,cl/flow-observe,cl/review-boundaries,cl/native-policies; npm run -s gate -- unlink 72-transfers.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/gate/72-transfers.ts && PATH="/tmp/ctk-cl-ret5-review/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/tmp/ctk-cl-ret5-review/ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/sources tools/bench/uu.sh ret5-skip; npm run -s gate -- unlink 72-transfers.local.ts
```

## Step 3 — Project the values a native region can read

In `67a2a42` I used the existing toolkit solver to compute the demand on each resume. Each set is a bigint mask of physical input positions. There is one entry in the plan per verified resume point.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Read `bytecode.ts` and `native-flow.ts`. The bytecode verifier permits back edges to known addresses, so a reverse traversal alone would not be sound.
- Applied `tk.std.dataflow` with union and an empty boundary. Propagation stops at an unconditional service. A branch merges both arms. Kernel attempts add the argument and dependency inputs at entry zero.
- Changed `pack` to follow pre-resolved offsets. It still clears write markers and counts, and `publish` still owns validation and installation of changed values. No host root was removed.
- Verified the original cases and wrote direct checks for a branch, a replaced lexical, repeated execution and a primary projection from an empty packet.

### Why

Complete activation liveness pre-dates specialization. An activation needed for a handler, debugger or GC can have no current use in the native computation. Retaining it in the machine is sufficient in that case. An input cache across invocations would have to account for every callback and function cell change.

### What worked

Local Gate `e532df4ae118f616` passed all five focused items. The targeted rerun `5b534feb85a91afe` included 47 checks per mode. The parser at n = 2 now transfers 1,492 input words. The three observed totals were 12,528, 6,926 and 1,492. No timing conclusion follows from this count alone.

### What didn't work

Two lookups during repository inspection failed. `rg -n 'interface GraphView|…' packages/toolkit/src/{function,view}.ts` reported `packages/toolkit/src/view.ts: No such file or directory`. The actual interface is in `function.ts`. Looking for `ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/scripts/*.lisp` gave `zsh:1: no matches found`. The visitor is embedded in `31-holdout.mjs`.

### What I learned

Every write mark must be cleared on resume because the scratch array also serves nested invocations. The demand set limits values crossing into the native leaf. It never supplies validation evidence for a leaf result.

### What was tricky to build

The `one` operation may change only the count word and preserve the old primary. Include a demand on that primary when the packet was not built locally. Repeated zero-value cases make a stale primary visible.

### What warrants a second pair of eyes

Read the `bind`, `values` and `call` rules alongside the delayed stores in the Mid emitter. Verify the home assignment relies on service boundaries to shorten an active prefix.

### What should be done in the future

Repeat the exact CL-016 timing through Gate and pair the alternatives inside a single measurement if host interference obscures comparisons.

### Code review instructions

The projection phase appears as `g.get('transfers')`. Check that imperative callbacks run in exactly the same phase as before. Compare `sources/40-immediate.log` and `41-projection.log`.

### Technical details

```sh
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base ff32cdc --no-supersede --suites cl/native-application,typecheck/apps/common-lisp,cl/flow-observe,cl/review-boundaries,cl/native-policies
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base ff32cdc --no-supersede --suites cl/native-application,typecheck/apps/common-lisp
if test -L .gate.d/72-transfers.local.ts; then PATH="/tmp/ctk-cl-ret5-review/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/tmp/ctk-cl-ret5-review/ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/sources tools/bench/uu.sh ret5-project; else npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/gate/72-transfers.ts && PATH="/tmp/ctk-cl-ret5-review/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/tmp/ctk-cl-ret5-review/ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/sources tools/bench/uu.sh ret5-project; npm run -s gate -- unlink 72-transfers.local.ts; fi
```
