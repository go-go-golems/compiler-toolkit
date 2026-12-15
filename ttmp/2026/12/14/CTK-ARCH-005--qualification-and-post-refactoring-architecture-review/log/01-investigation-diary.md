---
Title: Investigation diary
Ticket: CTK-ARCH-005
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Close the Gate failures and review the compiler core."
LastUpdated: 2026-12-14T18:03:51.488289641-05:00
WhatFor: "Plan and review the implementation."
WhenToUse: "During design, implementation and qualification."
---

# Investigation diary

## Step 1 — Establish the baseline and test the worked example

I inspected the merged implementation and prepared the guide for a developer new to the repository.

### Prompt Context

> ok, make a ticket for 1-2 . then do:
>
>   • Hindley–Milner language — type inference, unification, elaboration and monomorphization.
>   • Datalog — recursive query planning, semi-naive evaluation and incremental computation.
> - Pattern-matching compiler — decision trees, exhaustiveness, redundancy and alternative compilation strategies.
>
>
> (one ticket each, with Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>  for each).

### What I did

I traced `tools/gate/src/verdict.ts`, `tools/gate/records.ts`, `apps/js/test/stress/gc-helpers.ts`, `packages/toolkit/src/plan.ts` and wrote a numerical probe in `scripts/probe.mjs`.

### Why

Close the Gate failures and review the compiler core. The probe isolates one claim before implementing the larger proposal.

### What worked

The minimum shortfall is 35 per host. The isolated differences are 207 and 205. The native GC failure was a timeout. A cause for either issue remains to be established. The local Gate run passed. OK: uploaded CTK-ARCH-005 Qualification and architecture review.pdf -> /ai/2026/12/14/Compiler-Toolkit

### What didn't work

`npm run -s gate -- log r6702 --job j6757 --tail 500` showed `native: stopped by SIGTERM (the time limit)`. The request also recorded `458 passed, expected at least 493` in both JavaScript checks-on demands.

### What I learned

The minimum shortfall is 35 per host. The isolated differences are 207 and 205. The native GC failure was a timeout. A cause for either issue remains to be established.

### What was tricky to build

Distinguishing required items from reported per-mode case totals.

### What warrants a second pair of eyes

Review the implementation assumptions in the guide against the actual callers before extracting any new shared API.

### What should be done in the future

Reconstruct JS item and count evidence for both hosts from r6702 and r6620. Keep evidence with the implementation tasks.

### Code review instructions

Compare [the guide](../design-doc/01-close-the-gate-failures-and-review-the-compiler-core.md) with [the probe output](../sources/probe.txt). Follow the tasks in dependency order.

### Technical details

The guides use `a2ec1af`. Run from the repository root in a worktree without other local Gate links.

```sh
npm run -s gate -- link ttmp/2026/12/14/CTK-ARCH-005--qualification-and-post-refactoring-architecture-review/gate
npm run -s gate -- test --here --base a2ec1af --suites task/design-studies
npm run -s gate -- unlink
```

## Step 2 — Account for missing item records before changing the judge

I compared the submitted JavaScript manifests from the isolated checkpoint with the failing milestone and PR runs. The scheduler received fewer files than the script declared. I reproduced a loss of output in the test lister and removed its forced process termination.

### Prompt Context

> Ok, do it, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

The user accepted qualification and architecture review plus parallel implementation of the three pressure applications. I own the integration branch, Gate configuration, shared verification and audit. The three implementers have separate diaries.

### What I did

- Branched from merged main `a2ec1af`. The guides landed in `037f749`. Linked all three private workspaces with `npm install --offline --ignore-scripts --no-audit --no-fund` and regenerated planner snapshots with `npm run -s -w tools/gate plans:update`. Commit `1a72c37` registered the suites for both modes and architectures. The initial minimum is one observed test, pending the actual counts.
- Used the existing Gate client via `scripts/evidence.mjs` to read submitted demand evidence. Saved the selected fields to `sources/records.jsonl`. The script needs the same scheduler access as `gate wait`. Ran `python3 ttmp/2026/12/14/CTK-ARCH-005--qualification-and-post-refactoring-architecture-review/scripts/compare.py`.
- Added a deterministic subprocess test to `tools/gate/test/node-tests.test.ts`. The preload holds writes using stdout.cork and releases them at beforeExit. Replaced process.exit with process.exitCode in `tools/gate/node-tests.ts` in `34cd031`.

### Why

The runner has one write per file. A pipe can queue a suffix after the synchronous portion. A forced exit reports success to the planner even when a later write did not reach the parent.

### What worked

The 222 items of each r6620 JavaScript demand split evenly. r6700 and r6702 both listed the exact first 171 names. The 51 omitted names in each checks-on run explain 207 cases on x64 and 205 on arm64, exactly the discrepancy. No per-file total needed correcting. The fixed runner passed the same Gate command with 286 tests, five skips and a passing typecheck.

### What didn't work

`npm run -s gate -- test --here --base 037f749 --suites test/tools/gate,typecheck/tools/gate` before the fix reported `fail     test/tools/gate @x64  checks-off/test/node-tests.test.ts`. The child returned success with no names under the controlled buffering test. Compare `sources/before.log` and `sources/after.log`.

### What I learned

Both failed requests reused the same evidence jobs. The repeated 458 does not imply two independent runtime failures. The complete item ledger was accurate for an incomplete manifest.

### What was tricky to build

The test needed to make pending writes deterministic across kernel buffer sizes. A delay-based stress test would otherwise be intermittent. The synthetic case proves the mechanism. The historical requests did not record the kernel pipe state.

### What warrants a second pair of eyes

Review other listers that use process.exit after printing a large output, particularly the C and Wasm clients. The change here is confined to the confirmed Node test runner.

### What should be done in the future

Verify both architectures actually list all 222 items on the integrated branch. Preserve the aggregate minima.

### Code review instructions

Read `listTestItems` and `main` in `tools/gate/node-tests.ts`, then the new test. Compare the ordered names with `sources/diff.txt`.

### Technical details

The runner is in the submitted worktree via TEST_RUNNER. This change requires no deployment to the server. The scheduler and verdict code are unchanged.

## Step 3 — Separate a timeout from a compiler regression

The stderr assertion in j6757 saw SIGTERM. We had no evidence of incorrect output or a collector invariant failure.

### Prompt Context

Continuation of Step 2. Qualify the failing workload on both sides of the merge.

### What I did

- Read the item times using `scripts/stress.sql` and captured the assertion in `sources/timeout.txt`.
- Used detached worktrees at `6e5cf36` and `a2ec1af`. Copied and linked `gate/86-strfast.ts` in each. Ran `npm run -s gate -- test --base REV --changed apps/js/test/stress/gc-native-3.test.ts --suites task/strfast` on uu.
- Repeated on the merge with `scripts/one-page.patch` using `npm run -s gate -- test --base a2ec1af --suites task/strfast`. The experimental patch stays in this ticket.
- Set the app minima in `c522681` after the agents reported both-mode counts. Regenerated the planner fixtures. No further diff. The navigation check verified 684 local links in 85 documents.

### Why

The native child has 1,200 seconds to finish. Compilation and test setup are outside that limit. Isolating strfast lets us test the actual verifier and output check without changing the timeout.

### What worked

r6778 and r6780 completed the one native case without skips in 167.390 and 167.819 seconds. The one-page variant r6782 ran in 168.418 seconds. These are case durations under Gate, not a benchmark. Both normal runs tested the same workload. r6794 passed all 65 integration items including 27 HM, 20 Datalog and 15 match cases per mode per host, all four typechecks and 286 Gate tests with five skips.

### What didn't work

`npm run -s gate -- checkpoint --base 037f749 --suites stress/js-gc` superseded the previous JS checkpoint. The client recorded `SUPERSEDED by r6789` and 444 not run. Resubmitted with `npm run -s gate -- checkpoint --no-supersede --base 037f749 --suites test/apps/js` as r6806. `npm run -s gate -- plan checkpoint --base 037f749` initially failed in the sandbox with `error: unable to create temporary file: Read-only file system`. Reran with Git metadata access.

### What I learned

Changing the initial semispace produced no useful reduction. A historical whole-file measurement cannot be compared as if it were the isolated child time.

### What was tricky to build

The ordinary suite runs several programs in a file. The selected case needs its own evidence. The job logs show one test passed and no skips.

### What warrants a second pair of eyes

The history shows high variance on uu. Host load is a hypothesis. There is no contemporaneous allocation trace or phase breakdown for j6757.

### What should be done in the future

If the timeout recurs, collect native child and compilation time separately and measure collector work under the observed CPU grant. Keep the existing threshold.

### Code review instructions

Compare sources/r6778.txt, r6780.txt and r6782.txt against apps/js/test/stress/gc-helpers.ts. Use git apply --unidiff-zero for the experimental patch on the merge in an isolated checkout.

### Technical details

The patch changes only the initial size. Both verification and collection at each allocation stay enabled. No workload or runtime patch shipped.

## Step 4 — Exercise live edits and fix a stale dependent

I compared six independent clients of the stage graph. I also tested the operation used in the manual to replace a declaration.

### Prompt Context

> make sure they are not just toys, but substantive implementations. does tat make sense?

### What I did

Built `scripts/routes.mjs` using only package exports. Added `gate/88-routes.ts`. Reproduced a version collision in a separate toolkit test and repaired `StageGraph.node` in `1f9014f`, including its guide entry.

### Why

When a new node starts at version zero it can reach the same version as the displaced producer. Keeping the original node retains version history, metadata and the live handle. Globally invalidating consumers would do unnecessary work and would still detach handles.

### What worked

With the CTK-API-001 and routes suites linked, `CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- test --here --base 037f749 --suites test/packages/toolkit,typecheck/packages/toolkit,definitions/dist,definitions/quickjs,task/routes` passed 20/20. Both modes passed 86 toolkit cases. QuickJS, distribution and TypeScript passed.

### What didn't work

`npm run -s gate -- test --here --base 037f749 --suites test/packages/toolkit` failed in definitions.test.ts in both modes before the repair. The downstream assertion reported `4 !== 20`. The independent two-node probe returned producer 9, consumer 2, fresh 10 and sameHandle false.

### What I learned

The six clients used set correctly. A separate producer replacement exposed stale reuse despite all six passing.

### What was tricky to build

The first probe included the first coverage demand in the edit delta. Rebased the counter snapshot on the state after that demand. Only the decision was regenerated.

### What warrants a second pair of eyes

The caller must preserve the result type of a redeclared stage. The graph has live dependents with that type.

### What should be done in the future

Check an actual collaboration between the three new compilers using emitted instructions and edits.

### Code review instructions

Read the regression in packages/toolkit/test/definitions.test.ts and compare sources/routes.txt and routes-fixed.txt.

### Technical details

The edited node releases its cached value and assignment through the existing invalidate method. Its version advances on the next computation. Unrelated cached outputs remain valid.

## Step 5 — Qualify all clients and close the three implementation tickets

The three implementations now cooperate on an optional compiler stage that produces executable HM bytecode. The integration is in the HM application as a development example. It does not extend the toolkit runtime.

### Prompt Context

Continuation of Step 4. Use the new compilers together and record the execution evidence.

### What I did

The audit reproducers and traces landed in `e4ebb30`. Recorded the match study in `0812393`, added the allocator in `b106e37` and fixed conditional tail calls in `f0854cd`. Updated the gate fixture and counts. Submitted the narrowed checkpoint r6809. Closed the three application tickets with their evidence in `5c3b197`.

### Why

This example requires an exhaustive match over a real instruction set, recursive control-flow facts and a storage transformation that must preserve behavior. It can fail in each compiler independently.

### What worked

The final focused checkpoint passed all 130 items in 71 seconds. Counts on each architecture in each mode were HM 33, Datalog 20, match 15, miniKanren 51, EVM 27 and Halide 18. The x64 toolkit passed 86 per mode. Gate passed 286 with five skips. TypeScript passed for the toolkit, three new apps and Gate. The earlier r6789 passed 126 stress cases per host including all three in gc-native-3.

### What didn't work

The HM implementation diary records the TypeScript union narrowing issue and the failing branch-continuation regression. No failures occurred in r6809. `npm run -s gate -- log r6806 --job j6807 --tail 10` reported `j6807 is not a job of r6806: log shows the jobs whose outcomes r6806 has (j6785, j6786)` while j6807 was still running. Used the live host report to inspect progress.

### What I learned

An earlier qualification r6549 also had the same prefix on both hosts. Updated CTK-ARCH-004 with the actual r6620 rerun and filename evidence. Each missing item is a checks-on file.

### What was tricky to build

The workload has forward intra-procedure branches. A bind cannot overwrite another live local, even if its own destination will never be read. Including only live destinations would be unsound.

### What warrants a second pair of eyes

The optional analysis is defined only on freshly converted, single-assignment frame slots. The full PR event was not requested. The original architecture and current integration have separate verdicts.

### What should be done in the future

Keep the strategy comparisons alongside any proposed changes to default policies.

### Code review instructions

Read apps/hm/examples/allocate.ts with apps/hm/test/slots.test.ts. Check sources/clients.log and the implementation diaries in the individual tickets.

### Technical details

`npm run -s gate -- checkpoint --no-supersede --base 037f749 --suites test/apps/hm,typecheck/apps/hm,test/apps/datalog,typecheck/apps/datalog,test/apps/match,typecheck/apps/match,test/tools/gate,typecheck/tools/gate,test/packages/toolkit,typecheck/packages/toolkit,test/apps/minikanren,test/apps/evm,test/apps/halide`. The two detached worktrees were removed after reversing the experiment and checking the copies with cmp.

## Step 6 — Separate native runtime from compiler and host setup

The stress test passed on both hosts. To measure the workload under controlled conditions I isolated the phases in a ticket script, using the existing native engine components.

### Prompt Context

Continuation of Step 3. Quantify the cost of verification independently of job load.

### What I did

After committing the ownership audit in `b01bb70`, consolidated the reserved CPU evidence. Linked `gate/89-strfast-timing.ts` and submitted `OUT=ttmp/2026/12/14/CTK-ARCH-005--qualification-and-post-refactoring-architecture-review/sources tools/bench/uu.sh ctk-strfast-phases`. Repeated in reverse order with the label `ctk-strfast-phases-reverse` to separate first-build costs. Removed the temporary links.

### Why

The test wraps compilation, while the timeout only covers the child. A diagnostic verifier-off control still collects every allocation and poisons the inactive space.

### What worked

Requests r6829 and r6831 verified exactly 1,908 bytes each time. The checked child ran in 159.89 and 161.85 seconds. Without heap verification it ran in 21.95 and 22.18 seconds. Sources include CPU state, raw JSON lines and scheduler logs.

### What didn't work

No timeout reproduced. The slower build in each pair was the first one regardless of verification. The default timing estimate was much shorter than the complete job.

### What I learned

The repeated heap walks are expensive under collection at each allocation. Neither a timing ratio nor the original error message identifies the 1,200-second event conclusively.

### What was tricky to build

Used the public run package functions from apps/js/src/engines.ts so that native execution and diagnostics were measured separately without instrumenting the test suite.

### What warrants a second pair of eyes

These are controlled observations on uu. The runtime cost ratio should not be applied to ordinary GC intervals.

### What should be done in the future

If the timeout returns, capture phase and resource data at failure.

### Code review instructions

Compare scripts/strfast.mjs with gcTests and runWhole. Follow VerifyHeapEnabled and VerifyHeap in apps/js/runtime/gc.rtq.

### Technical details

In r6789, gc-native-3.test.ts finished all three cases in 567,209 ms on uu and 197,244 ms on bling. Those are whole-file durations, available in sources/additional.jsonl.

## Step 7 — Reconcile the final JavaScript manifest

The final Gate ledger matches the full source manifest and both independent case totals. The collector phase measurements landed in 274b612.

### Prompt Context

Final verification for the request in Step 2 and the scope clarification in Step 4.

### What I did

Waited for r6806, requested `node --conditions=ctk-source ttmp/2026/12/14/CTK-ARCH-005--qualification-and-post-refactoring-architecture-review/scripts/evidence.mjs r6806` and ran `python3 ttmp/2026/12/14/CTK-ARCH-005--qualification-and-post-refactoring-architecture-review/scripts/compare.py additional.jsonl final.jsonl`. Retained the final records and updated the audit and index.

### Why

An item count alone cannot show that every intended file appeared. The comparison includes both mode-prefixed name sets and credited case counts.

### What worked

r6806 passed in 49 minutes. Both hosts had exactly 222 items split 111 and 111. The off/on totals were 772/665 on uu and 770/663 on bling. The skip counts are separate in the report. r6809 qualified the later compiler changes independently.

### What didn't work

The time estimate reached under a minute and then rose to 25 minutes when Gate assigned 145 remaining items to another job. The log showed interrupted batches in j6807. The request reached a final pass without further manual submission.

### What I learned

Execution can be divided among jobs without losing coverage when the submitted manifest is complete.

### What was tricky to build

The JS and GC qualifications were coordinated independently with the later compiler checkpoint. None of the historical request statuses were rewritten.

### What warrants a second pair of eyes

The global integration request from before the merge remains failed. A new PR would need a coordinator verdict for the complete tree under the repository policy.

### What should be done in the future

Keep the existing deadlines and counts. Revisit the timeout cause only when further evidence is available.

### Code review instructions

Compare sources/diff.txt and sources/js-final.log. Inspect the recorded snapshots before comparing requests.

### Technical details

The final JS job credited eight proven items. The other 436 ran in r6806. All 444 were required. The branch has no active local Gate link.
