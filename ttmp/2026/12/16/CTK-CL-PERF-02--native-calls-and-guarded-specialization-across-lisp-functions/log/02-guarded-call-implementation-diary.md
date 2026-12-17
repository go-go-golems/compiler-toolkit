---
Title: Guarded call implementation diary
Ticket: CTK-CL-PERF-02
Status: active
Topics:
    - frontend
    - backend
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/backend.ts
      Note: Backend linkage contract
    - Path: repo://apps/common-lisp/test/linkage.test.ts
      Note: Resolved identity controls
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-02--native-calls-and-guarded-specialization-across-lisp-functions/reference/01-ret8-review-of-arithmetic-helper-boundaries-costs-and-qualification.md
      Note: Review and measured decisions
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-02--native-calls-and-guarded-specialization-across-lisp-functions/scripts/03-paired.py
      Note: Matched control with a named deployment
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-02--native-calls-and-guarded-specialization-across-lisp-functions/sources/06-feature.txt
      Note: Workspace verdict
ExternalSources: []
Summary: Implementation evidence for cross-function specialization in native Common Lisp.
LastUpdated: 2026-12-16T10:51:55.94970464-05:00
WhatFor: Review changes and reproduce measurements.
WhenToUse: Before changing the substitution proof or its runtime guards.
---

# Guarded call implementation diary

## Step 1: Reconcile the parked call experiment with the merged compiler

The release branch excluded the helper experiment. Before writing implementation code I compared the parked commits and the merged tree, then revised the implementation guide with the activation and observation constraints. The existing private-loop bailout can support this experiment without a new service dispatcher.

### Prompt Context

**User prompt (verbatim)**

> Then implement, you can use subagents when appropriate. All should commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
>
> After each milestone / significant work is done:
>  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>  Commit and push the bsidian vault when done (go-go-parc vault).

**Assistant interpretation** Implement CTK-CL-PERF-02 on its isolated branch. The coordinator integrates the milestone and publishes the vault report.

**Inferred user intent** Reduce whole-program cost while retaining Common Lisp's live binding model and auditable measurements.

### What I did

- Ran `git diff ee47129 9b64a50 --stat -- apps/common-lisp` and examined the two helper patches and the previous twelve-path experiment.
- Reviewed the stage graph, bytecode, loop planner, machine, tracing and loader, then revised the guide before editing code.

### Why

The frozen r10529 helper case entered the target 2,054 times despite 256 successful kernels. Fusion can avoid those transitions, but only if a call has no hidden observations.

### What worked

- The merged branch changed only generic dispatch and its tests in the application relative to the prior parent.
- `docmgr doc add --ticket CTK-CL-PERF-02 --doc-type log --title "Guarded call implementation diary"` created this diary.

### What didn't work

`npm install --offline --no-audit --no-fund` failed during esbuild installation with `Error: spawnSync /tmp/ctk-perf02-live/node_modules/esbuild/bin/esbuild EPERM`. The same command under approved execution installed 40 packages.

### What I learned

An entry selector counts calls per pool and an image restores all definition cells before installing the pools. The correct visibility order differs between images and source.

### What was tricky to build

A trace through a different symbol may still refer to the exact closure being substituted. The guard must query observability on the live closure, not the spelling of the call.

### What warrants a second pair of eyes

Examine deferral, reentrant selector edits and the meaning of an executable that explicitly opts into substitution.

### What should be done in the future

Port the isolated application edits and test missed guards with ordinary and native applications. Review whether sharing arithmetic leaf bodies warrants broadening the loader.

### Code review instructions

Read the [design revision](../design-doc/01-keeping-arithmetic-calls-in-native-code-across-live-definitions.md) and compare `git diff ee47129 7f79572 -- apps/common-lisp`.

### Technical details

The starting revision is `9b64a50`. No tests have run on the feature branch yet.

## Step 2: Integrate helper proofs with the checked private loop

I ported the applicable application changes from `c453b95` and `7f79572`. The new machine interface is committed in `8d2a9ba`. A compiler graph now obtains a private memo of resolved arithmetic expressions and non-owning target words. It uses that same memo when rechecking the candidate layout.

### Prompt Context

See Step 1. The requested implementation needs to work with the parallel compilation-policy changes. I shared the linkage commit with that workstream to give both views of the image installer a common base.

### What I did

Ported only `apps/common-lisp` with `git diff ee47129 c453b95 -- apps/common-lisp | git apply` followed by `git diff c453b95 7f79572 -- apps/common-lisp | git apply`. Confirmed there are no remaining uses of `Original` or `installPool` inside the workspace.

### Why

A helper's body may contain primitive calls the caller does not otherwise reference. A verified helper adds those dependencies to the same transfer map as an ordinary kernel. This lets both entry and loop lowering use one arithmetic emitter.

### What worked

Both patches applied to the merged application. The first changed the machine and backend API, including native frame callers and image tests. The second added the private path and stage inspection metadata.

### What didn't work

No failed commands this step. The candidate still needs live-binding, path-count and timing validation.

### What I learned

The current transfer projection already packs all function cells for a private loop at entry. No special transfer opcode is needed for a hidden operator.

### What was tricky to build

The emitter can calculate an uncommitted integer value on a failed guard because all operations in the admitted IR are total. Only the success edge may publish that value. A committed operation with an effect could not use this protocol.

### What warrants a second pair of eyes

The conditional activation check on a helper and the distinction between a VM-only definition and an observed executable are the critical conditions.

### What should be done in the future

Check the proof with actual redefinition, trace and restore, then obtain matched cost data.

### Code review instructions

Start at `Machine.linkage`, `planLoop` and `frameLayout`. Follow the computed inputs into `pack` and `guardedCall`.

### Technical details

The affine expression inlines raw integer operations only after the compiler derives the exact symmetric interval. The outer loop still handles its own arithmetic overflow and backedge budget.

## Step 3: Challenge the optimized path before timing

The integrated application change is `65a5dec`. The new tests exercised helper identity, repetition and effect boundaries under two execution adapters and both checks modes. A separate driver proved that the six configurations run the intended mechanisms on a shared arithmetic input. This is focused evidence, with the workspace checkpoint still pending.

### Prompt Context

See Step 1. I am responsible for qualifying the live helper path against the pre-change compiler and leaving a repeatable measurement.

### What I did

- Added eleven tests in `test/native-helpers.test.ts`, a focused suite with two linkage tests, eleven existing loop tests and one site verifier test, and the rotation under `scripts/03-paired.py`.
- Applied the helper exclusion explicitly to the old worker's combined, baseline and entry deployments. Reused CL-022's rotation, builders, arithmetic checksums and calibrated worker. Added distinct helper, helper-entry and helper-baseline names.
- Linked `gate/50-helpers.ts` and `gate/51-rotation.ts` using `npm run -s gate -- link`. Ran the two commands below.

### Why

A counter contract that still expected 256 hits on a fused call would reject the intended transformation. Keeping a paired control with all local loops enabled isolates cross-function substitution from other optimizations.

### What worked

- [r10562](../sources/01-helpers.txt) passed type checking and 25 tests per mode on x64 and arm64 on tree `139dc182a27ad7ef`.
- [r10569](../sources/02-pair.txt) passed the correctness rotation on tree `0976ecf74535bedb`, including SBCL on uu.
- Both requests warned that server `b24aba9e4bbc` differs from local Gate `6be1c63176d2`. These receipts are test results, not PR qualification.

### What didn't work

`npm run -s gate -- plan test --base 9b64a50 --also cl/helpers,typecheck/apps/common-lisp --suites cl/helpers,typecheck/apps/common-lisp` initially failed with `error: unable to create temporary file: Read-only file system` during Gate's Git snapshot. Approved execution produced the intended three-item plan.

### What I learned

A zero-iteration loop can complete before its helper is compiled. The first positive deferred call misses once, activates the helper and completes all ordinary calls. The next succeeds in one target invocation.

### What was tricky to build

The verifier must recreate the whole map. Tests independently replace the expected callee, delete a hidden multiplication dependency and corrupt the helper count. These edits all failed verification as intended. A selector that replaced the binding and collected the old function left an obsolete identity, which correctly missed.

### What warrants a second pair of eyes

The ordinary path must preserve exact effect counts even after a late miss. The matched worker deliberately uses the full source digest and the old preconditions for all other cases.

### What should be done in the future

Run the matched six-position rotation and evaluate a direct-call alternative using the independent Mid native host.

### Code review instructions

Read `native-helpers.test.ts` against the case matrix in the guide. Review the difference between `combined` and `helper` in CL-016's `41-ctk.mjs`.

### Technical details

```sh
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 9b64a50 --also cl/helpers,typecheck/apps/common-lisp --suites cl/helpers,typecheck/apps/common-lisp
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 9b64a50 --also cl/helper-paired --suites cl/helper-paired
```

## Step 4: Compare a private typed call with substitution

A separate native process can execute an ordinary typed Mid call. This let me preserve Run's stricter in-process contract and test whether sharing a single emitted arithmetic leaf reduces the generated code. The normal implementation substitutes this body. The comparison uses the same Lisp input, loop and frame-lowering code for both choices.

### Prompt Context

See Step 1 and the guide's two lowering experiments. The validation driver and its first focused tests were committed in `de5728f`.

### What I did

- Added a private callback to `emitFunction` for the isolated lowering study. The production path still uses `emitKernel`.
- Wrote [the direct-call experiment](../scripts/05-private.mjs). It builds one, two and four static helper sites, declares a private two-i64-argument leaf for the direct variant, disables automatic inlining on both sides and verifies SSA and Mid before and after optimization.
- Reused `nativeInstance` for execution outside the main process. The child memory is accessed by a word transfer adapter for the experiment. No loader permission changed.
- Added checks for a repeatedly declining deferred selector and a reentrant STEP edit. Launched all reached package tests with the focused suites attached.

### Why

A direct call can avoid duplicating arithmetic, but introduces argument passing and registers that must survive the call. The first sharing case is two sites. Doubling that case gives a trend control. The fixed call ABI of an in-process native window does not support such a module.

### What worked

[r10616](../sources/05-private.txt) passed both architectures on tree `18136fb0121bad2e`. Inspect the [x64](../sources/05-x64.txt) and [arm64](../sources/05-arm64.txt) logs. Both lowerings returned independently enumerated results at 0, 1, 3 and 256 inputs. Rebinding the helper to 7, collecting and calling again took the ordinary path. The expected typed calls survived into both assemblies.

### What didn't work

Sharing this leaf failed to reduce the emitted instruction count at any tested width. All direct versions also increased spill slots in the generated caller. The study does not measure transfer latency because an isolated process exchanges words over pipes.

### What I learned

For a three-operation affine norm formula, spill pressure outweighs sharing even at four sites. This is a result about a small arithmetic proof and the measured target code.

### What was tricky to build

Mid's standard plan may inline a small leaf. Both variants use the same plan with `module/inline` disabled and explicit IR call counts. Each program still exports both ordinary frame functions and two transfer helpers. Its assembly includes the same export wrappers. The extra direct branches and spill slots are distinguishable by the recorded target symbols and function names.

### What warrants a second pair of eyes

Inspect the recipe's `graph.set('mid', ...)` override and proof reconstruction. The pilot re-proves the static helper before lowering and tests a changed function cell after installation. This is not an execution path for arbitrary live graphs.

### What should be done in the future

Keep Run's trusted window unchanged. Reconsider a shared leaf only if real application profiles contain larger repeated bodies.

### Code review instructions

The command `ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 9b64a50 --also cl/helper-private --suites cl/helper-private --no-supersede` ran the experiment. Retrieve each result with `ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r10616 cl/helper-private@x64` and the equivalent arm64 item.

### Technical details

Counting assembly instruction lines with the same emitted wrappers gave 694, 977, 1520 for x64 substitution and 710, 1019, 1623 for direct calls. AArch64 emitted 688, 951, 1471 and 717, 967, 1539 respectively. The x64 caller used 4, 9, 9 spill slots versus 8, 16, 26. The AArch64 caller used 0, 0, 0 versus 4, 10, 18.

## Step 5: Measure production behavior and hold work constant

Timing r10573 evaluated the intended user path. Every matched worker reported a substantial improvement for the helper loop. The peak resident memory increased during calibration. I added a separate unclocked fixed-work experiment instead of ascribing that peak to the code generator. The isolated typed-call comparison is committed in `8403d71`.

### Prompt Context

Continue the implementation request in Step 1. The timing needs to isolate the chosen mechanism and explain differences in memory use.

### What I did

- Submitted `PATH="/tmp/ctk-perf02-live/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/tmp/ctk-perf02-live/ttmp/2026/12/16/CTK-CL-PERF-02--native-calls-and-guarded-specialization-across-lisp-functions/sources tools/bench/uu.sh clperf02-helpers` on the clean `de5728f` revision. Saved raw JSONL, host state and Gate receipt. Removed the state file's trailing blank at end of one line.
- Extended CL-022's offline validator to recognize the exact new engine matrix, including the distinct deferred first-call expectations. Recomputed both frozen r10529 tables with no textual difference.
- Added `07-memory.py`, with process statistics emitted only in unclocked mode. Replayed matching workload sizes through fresh workers on both hosts. Reversed order and checked answers at every batch.
- Added repeated deferral and debugger replacement tests. Ran the complete test event on the application tree.

### Why

The calibration loop changed batch sizes on already optimized cases because the median ping differed by engine. Larger process peaks may result from more work. The fixed diagnostic keeps the input sequence and repetition counts equal while recording process high-water, current memory, live Lisp objects, used words, backing capacity and loaded code.

### What worked

- [r10573](../sources/03-timing.txt) passed on `bbfcd9c650cec199`. The [offline auditor](../scripts/04-summary.py) accepted all 928 rows and 52 workers. Median steady helper time fell from 3,727.15 to 5.76 µs on uu. Extra load took 9–37 such calls to recover within each order.
- [r10624](../sources/06-feature.txt) passed all 375 items on `35927cf52bcd18a5`. Both hosts ran 878 application checks in each mode, 27 focused tests per mode and the isolated native leaf pilot. The CL and workbench type checks passed.
- [r10654](../sources/07-memory.txt) passed both hosts on `20503d5e7fc8b5d8`. See the [memory deltas](../sources/08-memory.tsv) and [RET8 interpretation](../reference/01-ret8-review-of-arithmetic-helper-boundaries-costs-and-qualification.md).

### What didn't work

No failed Gate requests. The calibrated peak comparison failed as an estimate of fixed-work resident overhead. In the calibrated run the named batch repeated 32 versus 262,144 times at the median. The x64 peak delta changed sign on equal work. AArch64 showed mixed changes.

### What I learned

Total library file bytes were identical in both eager modes. The optimized path reduced transfer traffic from 4,615 input and 2,822 output words to seven and two. The profile showed that register allocation, emission, assembly and simplification remain substantial installation costs.

### What was tricky to build

The historical worker and the new comparison share the same checksum and phase model. An optimized call must be validated differently while retaining the previous audit. The new matrix uses explicit variant names for that reason.

### What warrants a second pair of eyes

The steady ratio includes result extraction. The payback estimates omit deferred costs and use the full program load. A production weighting would require an application trace. A pair of diagnostic orders cannot support a general memory improvement claim.

### What should be done in the future

Recheck the combined branch after grouped compilation and runtime changes. Use a fresh batch protocol for policy comparisons that require equal memory work.

### Code review instructions

```sh
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 9b64a50 --no-supersede
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 9b64a50 --also cl/helper-memory --suites cl/helper-memory --no-supersede
python3 ttmp/2026/12/16/CTK-CL-PERF-02--native-calls-and-guarded-specialization-across-lisp-functions/scripts/04-summary.py > ttmp/2026/12/16/CTK-CL-PERF-02--native-calls-and-guarded-specialization-across-lisp-functions/sources/clperf02-helpers.tsv
python3 ttmp/2026/12/16/CTK-CL-PERF-02--native-calls-and-guarded-specialization-across-lisp-functions/scripts/08-memory-summary.py
python3 ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/scripts/04-summary.py ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/sources/r10529.jsonl | diff - ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/sources/r10529.tsv && python3 ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/scripts/01-payback.py | diff - ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/sources/01-payback.tsv
```

### Technical details

The fixed-work Gate logs came from `ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r10654 cl/helper-memory@x64 --tail 30` and its arm64 counterpart. The classifier accepts only complete ordered rotations. The fixed-work diagnostics explicitly collect the Lisp heap but do not force a V8 collection.

## Step 6: Qualify the combined application changes and record the RET8 decision

**Commit (code)** `0d063e4` — test(cl): verify reentrant helper guards and record matched timing and memory controls

The prior commit included the two last semantic regressions, the offline auditor and the equal-work control. I used the milestone checkpoint to include the workbench consumer and both native architectures in one verdict. I also updated the design guide's pseudocode to the actual linkage contract and added a separate review for implementation choices and measurement limits.

### Prompt Context

See Step 1 for the implementation request. The coordinator asked for the equal-work control and the confounding factors to be preserved when reporting the performance result.

### What I did

- Ran `ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate checkpoint --base 9b64a50 --no-supersede --also cl/helpers,cl/helper-paired,cl/helper-private,cl/helper-memory`. Saved the [receipt](../sources/09-checkpoint.txt).
- Related the implementation files and measurement artifacts to the docmgr records and checked all five tasks.
- Reviewed the live guard and replay sequence in `native-mid.ts` against the guide. Updated the ticket links, the reproduction sequence and the final [RET8 report](../reference/01-ret8-review-of-arithmetic-helper-boundaries-costs-and-qualification.md).
- Unlinked this worktree's four local Gate definitions after qualification.

### Why

The broad application test and the focused experiments answer different questions. The former exercises callers of the changed backend interface. The latter reproduce exact observations about liveness, code generation and the workload. The distinction matters when the ticket's Gate links are removed.

### What worked

r10663 passed all 393 items in 7 minutes 24 seconds. Gate ran 391 and accepted two existing proofs. The receipt includes 878 Common Lisp tests in both checks modes on both hosts, 56 workbench tests in each mode on x64, the two type checks and all four ticket suites. The ticket doctor found no problems. The relative link check found every referenced file.

### What didn't work

The read-only lookup `sed -n '1,115p' apps/common-lisp/src/world/native-lower.ts` reported `sed: can't read apps/common-lisp/src/world/native-lower.ts: No such file or directory`. The implementation is in `apps/common-lisp/src/world/native-mid.ts`. I used the actual file to distinguish a guard flag prepared at entry from checking its value at a call site.

### What I learned

The isolated typed function gave larger code and more caller spill slots for the tested formulas. The calibrated process high-water mark changed with execution protocol. Neither finding warrants adding machinery to Run. Retain the ordinary direct-call features of Mid and the isolated native host for experiments.

### What was tricky to build

A program can contain a proved call site and still execute the loop zero times. A guard computed in the host must not itself invoke the callee, consume its pending offer or publish a trace. A pending offer forces replay only when its call is reached.

### What warrants a second pair of eyes

When integrating grouped compilation, ensure each original definition remains independently observable and that binding checks remain live across entries. Keep whole-loop restart limited to regions with no published effects.

### What should be done in the future

Measure the combined deployment separately. PERF-04 needs explicit continuation and root ownership for side effects and recursive calls. A direct typed leaf would need fresh size evidence with a larger body before revisiting the call-free trusted window.

### Code review instructions

Start at `Machine.linkage` and `kernelLookup`, then inspect `planLoop`, `verifySites`, `frameLayout` and `guardedCall`. Review the zero-trip and debugger tests before interpreting the matched worker counters. Compare order-specific deltas in the timing table with the two-order memory table.

### Technical details

Checkpoint tree `244002aacdafbbec` contained HEAD `0d063e4` together with ticket documentation changes. The Gate client reported scheduler and executor revision `b24aba9e4bbc` and checkout revision `6be1c63176d2` for Gate code. This is a branch checkpoint. The coordinator owns the combined verdict and the separate vault publication.
