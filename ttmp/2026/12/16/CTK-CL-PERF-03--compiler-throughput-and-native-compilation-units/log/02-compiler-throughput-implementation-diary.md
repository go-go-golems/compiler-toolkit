---
Title: Compiler throughput implementation diary
Ticket: CTK-CL-PERF-03
Status: active
Topics:
    - frontend
    - backend
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-16T11:03:14.21282933-05:00
WhatFor: ""
WhenToUse: ""
---

# Compiler throughput implementation diary


## Step 1: Define the installation boundary

I traced the implementation between `Session`, `Machine`, Mid and Run. The historical experiments already cover six entry policies. The missing comparison is between separate and grouped compilation of the same selected programs, with retained code measured during an edit.

### Prompt Context

**User prompt (verbatim)**

> Then implement, you can use subagents when appropriate. All should commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
>
> After each milestone / significant work is done:
>  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>  Commit and push the bsidian vault when done (go-go-parc vault).

**Assistant interpretation**

Implement the compiler throughput and ownership work in CTK-CL-PERF-03, coordinated with the independent live-call pilot and the baseline measurements.

**Inferred user intent**

Demonstrate substantive reductions in preparation cost while preserving the existing semantic, test and ownership contracts. The coordinator publishes the reports and uploads.

### What I did

- Started the branch from `9b64a50`. Read RET6, the new PERF-03 guide, the release controls, live linkage design, the application, Mid and Run implementation, the Gate workflow and the API checklist.
- Updated the guide with concrete callers, ownership and the matched trial before coding.
- Ran `docmgr status --summary-only` and `docmgr doc add --ticket CTK-CL-PERF-03 --doc-type log --title 'Compiler throughput implementation diary'` in this worktree.

### Why

Grouped compilation is sound at a checked restore boundary. Source forms execute in order and may observe the results of earlier initializers. The simpler source path remains per form.

### What worked

`npm install --offline --ignore-scripts --no-audit --no-fund` installed the workspace dependencies without modifying tracked files. The local docmgr resolved this worktree and its own ticket tree.

### What didn't work

The initial `ls -d node_modules` returned `ls: cannot access 'node_modules': No such file or directory` in the new worktree. Offline installation resolved it. A source search included a nonexistent `apps/common-lisp/src/world/compiler.ts` and returned `rg: apps/common-lisp/src/world/compiler.ts: No such file or directory (os error 2)`. Graph construction is in the actual phase files, including `bytecode.ts`.

### What I learned

The existing loader owns one module descriptor per library. A single checked Mid program can already contain many bounded entry points. Starting with this facility avoids a platform-dependent assembly concatenation layer.

### What was tricky to build

The previous install loop published one definition at a time on restore. PERF-02 first registers every program and only then links them. I coordinated adoption of that shared revision with both agents so the group pilot has access to the same verified targets.

### What warrants a second pair of eyes

Index rebasing, release accounting when a group is partly live, and accidental retention of the Mid graph through executable closures.

### What should be done in the future

Implement and test the policy, one shared lowering path, lifetime control and measured comparison. Run through Gate with `--base 9b64a50`.

### Code review instructions

Start at the new implementation section of the design guide and follow `Machine.installPools`, `Native.extend` and `withWindowImage`.

### Technical details

The baseline scalar run reports nine links and about 134 ms of exclusive assembly time in the instrumented combined profile. RET6 also found that an eager application restore may prepare more than a thousand links, with most never entered. These are hypotheses about possible savings, not measurements of the new policy.

## Step 2: Give one checked window independent entry ranges

I committed the design at `eae1088`, then merged the shared linkage and helper substitution commits `8d2a9ba` and `65a5dec` into this worktree at `806409a`. Run now owns the operation that links several owners' frame lists together. Its returned handles use local function numbers.

### Prompt Context

**User prompt (verbatim)** See Step 1.

**Assistant interpretation** Build and verify grouped preparation using the existing checked window loader.

**Inferred user intent** Allow a measured compiler policy to change the unit of native preparation without changing callers' assumptions about local ids or ownership.

### What I did

- Moved the structural window contract to Run's portable module and added `linkWindows`. One call flattens the checked group widths and creates disjoint local ranges with a common remaining-owner count.
- Added native window cases covering both close orders, call-after-close, cross-range requests, backing width checks and actual Linux executable mapping counts. Updated the Run README.

### Why

The simplest alternative copies relative offsets into each application-specific call. Putting the translation next to shared ownership also protects origin-independent users of the same image, including a future installed target and the current fresh link.

### What worked

Source inspection confirmed that the native bridge already guards each backing range on every invoke. No replacement loader, descriptor or C ABI change was needed.

### What didn't work

No implementation failure yet. Gate execution is planned at the application integration boundary.

### What I learned

A single installed window does not require an additional wrapper. A multiple-owner window does, since invoking beyond one range can reach a legal but unrelated entry in the parent.

### What was tricky to build

The closures returned by Run capture only a link receiver, integer bounds and a remaining-reference count. They do not retain the supplied Mid program, graph or callback.

### What warrants a second pair of eyes

The distribution of entry indices and the final close under skewed lifetimes. The surviving owner still pins the entire image.

### What should be done in the future

Use these handles from the Common Lisp installation and measure actual grouping against the independent control.

### Code review instructions

Inspect `packages/run/src/window.ts` and `packages/run/test/window.test.ts`. The latter measures live mappings by the existing path convention.

### Technical details

The native window still validates every generated function against its own fixed frame prefix twice. The API takes only an existing linker, an existing Mid program and a list of lists of widths.

## Step 3: Build the installation policy and prove release

The common lease operation is in `6faa46f`. I implemented the actual application policy and installed an image containing unrelated programs and interleaved files. The explicit `onInstall` builder accepts an eligibility predicate and grouping key. Existing ordinary and on-entry deployments remain independent choices.

### Prompt Context

**User prompt (verbatim)** See Step 1.

**Assistant interpretation** Expose a source-level policy with passive inspection and unambiguous callback timing, then exercise the resulting native ownership.

**Inferred user intent** Improve startup without weakening verification, observability or live redefinition.

### What I did

- Added `InstallPlan` and `GroupBackend` to the Common Lisp backend contract. The machine now adopts each completed group and charges the image once. An ungrouped source still runs its initializer before subsequent definitions.
- Added the `verified` graph stage and one lowering path accepting a list of program inputs. Each member keeps its local indices and an independent transfer buffer. A binding helper outside the graph owner captures only live execution state.
- Added a native and WebAssembly differential fixture in `apps/common-lisp/test/install.test.ts`, plus group release tests in Run. The eligibility predicate changes itself during restoration to establish binding time. The source test uses an earlier initializer's effect to distinguish source order.
- Added the ticket suite, linked it with `npm run -s gate -- link ttmp/2026/12/16/CTK-CL-PERF-03--compiler-throughput-and-native-compilation-units/gate`, and planned its reach before submitting.
- Temporarily changed the final release condition to `--owner.remaining < 0`. Submitted `ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 9b64a50 --suites cl/install-policies --arch x64` and restored the original comparison after the failing result.

### Why

Selecting all groups before any linking preserves a single view of the policy. The materialized sequence of groups exists only during installation. The backend remains in charge of target preparation. Observers receive the existing local function id. A group never allows an observer-bearing callee to be silently substituted.

### What worked

The planted fault produced two independent kinds of evidence. [r10575](../sources/01-planted-detail.txt) failed `a later group failure releases every completed library exactly once` with `0 !== 1` and `disjoint windows own one checked native image through the last close` with `1 !== 0`. The application test counted closes and Run counted executable mappings. With the mutation removed the focused request's x64 suite and Common Lisp typecheck passed. The complete workspace request is still in progress at this step.

### What didn't work

- `npm run -s gate -- plan test --base 9b64a50 --suites cl/install-policies` first failed under sandbox access with `error: unable to create temporary file: Read-only file system` and `fatal: updating files failed`. Gate snapshots write Git objects in the common repository. The elevated plan succeeded.
- `ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 9b64a50` submitted r10577 with 42,530 items, including Test262 from shared Run reach. The projected time was about six hours. I coordinated the broader checks with the integration owner and superseded only this worktree's request with `ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 9b64a50 --suites cl/install-policies,typecheck/apps/common-lisp,typecheck/packages/run,test/packages/run,test/apps/common-lisp` (r10613). A superseded request has no passing verdict.
- An inspection command `tail -7 ttmp/2026/12/16/CTK-CL-PERF-03--compiler-throughput-and-native-compilation-units/sources/{02-test,03-focused}.txt` returned `tail: option used in invalid context -- 7`. I used `tail -n 7` instead.

### What I learned

Changing the unit of preparation does not require a change to the live service contract. An old closure's future call through a named binding still uses the current function, while the old machine image stays mapped until the saved closure's owner dies.

### What was tricky to build

Run's release count controls real library lifetime. The machine separately counts live resources and cumulative bytes. They agree even after partial collection and an exception in the next group. The interpreter also sees a complete program registry before linkage, provided by the shared PERF-02 revision.

### What warrants a second pair of eyes

Check the lifecycle of nonadjacent pools compiled into one module and the snapshot of selector callbacks. Confirm that future changes to live call specialization preserve the observer guards.

### What should be done in the future

Finish the workspace run and compare the separate, grouped, deferred and edited schedules under the same saved application.

### Code review instructions

Start with `InstallPlan.install` and `Machine.installPools`. Read `Native.compileGroup`, the dense numbering in `lowerNative` and the call to `linkWindows`. The negative controls are in the two linked files. The failure receipt has trailing spaces trimmed.

### Technical details

The x64 Gate diagnostic reported 2,344.8 ms for the final mode of the linked test process, including both test files. The Run lookup still uses each member's declared word width regardless of a sibling's frame size.

## Step 4: Freeze the comparative deployment trace

I committed the application changes at `67469cc`. The focused workspace run concluded successfully on both machines. I then wrote a fresh-process comparison of the eight selected definitions using separate, deferred, grouped, edited and VM deployments. The quantities reported for each include actual executed links, independent answers and an edit that retains an old closure.

### Prompt Context

**User prompt (verbatim)** See Step 1.

**Assistant interpretation** Test the selected compiler policy with attributable observations and a control that changes only the schedule.

**Inferred user intent** Distinguish paying less for the same preparation from deferring the work to a user request.

### What I did

- Retained the [workspace verdict](../sources/03-focused.txt), [x64 focused details](../sources/03-x64.txt) and [AArch64 focused details](../sources/03-arm64.txt) under the ticket.
- Implemented the paired producer and consumers, a separate profile worker, replay on actual pre-plan Mid, a new Gate declaration and an offline reducer.
- Linked the dedicated measurement suite after the previous request finished with `npm run -s gate -- link ttmp/2026/12/16/CTK-CL-PERF-03--compiler-throughput-and-native-compilation-units/gate/51-measure.ts`.

### Why

Cross-process installations incur loader setup and must rebind live word identities. Repeated calls in a single process would conceal part of the cost. The same image digest within each rotation controls for the source data.

### What worked

`r10613` passed all 392 items, with 390 shared and two already proven. Common Lisp reported 869 checks in each mode on each host, and Run reported 27. Both typechecks passed. The original unfocused request no longer scheduled new work for its uncovered suites. The x64 linked test process reported 2.20 s and 2.34 s across checks off and on, with the individual installation cases totaling about 1.22 s and 1.27 s respectively. These are Gate job durations, not performance observations.

### What didn't work

No remaining linked-suite failures. This verdict covers the changed applications, Run and typechecks. The coordinator is handling broader integration.

### What I learned

The five optional loop transforms in the historical combined profile each had 17 visits and zero recorded changes. Their omission is a testable hypothesis. The new grouping and helper specializations may change which transforms pay off.

### What was tricky to build

The replay worker must start with pre-plan Mid. It runs a baseline plan during grouping, then derives ordinary and edited runs from a single replay owner and links the edited output. A separate cold process runs the edited plan directly. The profile timing is never mixed into the paired deployment timing.

### What warrants a second pair of eyes

The process boundary includes import, setup, the entire edit trace and shutdown. Phase sums exclude parent overhead. The application invokes eight selected functions and one unrelated VM function.

### What should be done in the future

Verify the complete protocol on both hosts, then run the dedicated timing job with a quiet CPU through Gate.

### Code review instructions

See [the controller](../scripts/04-drive.py), [worker](../scripts/04-worker.mjs), [reducer](../scripts/05-summary.py) and [Gate inputs](../gate/51-measure.ts).

### Technical details

Use `ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 9b64a50 --suites cl/installation-trace` while the local measurement configuration is linked. The timed path requests a full rotation for each policy and separate profiler workers.

[Request r10649](../sources/04-trace.txt) passed the complete correctness trace on uu and bling in 14 s, with two newly executed items. I used the declared timing variant only after both hosts agreed.

## Step 5: Measure the cost of grouping and of retaining one old definition

I committed the worker and controls at `4622c43`. Both timed trials used that implementation with receipt files and documentation changing in the worktree. I captured both runs because sibling activity varied. Repeating all policies and keeping the original run limits the risk of selecting an attractive result from one pass.

### Prompt Context

**User prompt** — Same implementation, diary and project report request as Step 1.

**Assistant interpretation** — Compare the completed policies on matched inputs, include unfavorable findings and establish a reviewable performance claim.

**Inferred user intent** — Give a maintainer the evidence to choose an installation unit, identify the costs of a long-lived old closure and understand whether an optional transform should be omitted.

### What I did

- Submitted `PATH="/tmp/ctk-perf03-policy/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/tmp/ctk-perf03-policy/ttmp/2026/12/16/CTK-CL-PERF-03--compiler-throughput-and-native-compilation-units/sources tools/bench/uu.sh perf03-install` and repeated it with label `perf03-repeat`. [r10652](../sources/05-time.txt) and [r10661](../sources/06-time.txt) passed on uu. Each rotation moves every policy through every order position. Each recorded worker has a distinct process. Timing covers both ordinary launches and separate profiler launches.
- Ran the following reductions on recorded data, then inspected the ranges and signs of paired differences before writing the [technical report](../reference/01-choosing-and-measuring-the-native-preparation-unit.md).

```sh
python3 ttmp/2026/12/16/CTK-CL-PERF-03--compiler-throughput-and-native-compilation-units/scripts/05-summary.py ttmp/2026/12/16/CTK-CL-PERF-03--compiler-throughput-and-native-compilation-units/sources/perf03-install.jsonl > ttmp/2026/12/16/CTK-CL-PERF-03--compiler-throughput-and-native-compilation-units/sources/perf03-summary.tsv
python3 ttmp/2026/12/16/CTK-CL-PERF-03--compiler-throughput-and-native-compilation-units/scripts/05-summary.py ttmp/2026/12/16/CTK-CL-PERF-03--compiler-throughput-and-native-compilation-units/sources/perf03-repeat.jsonl > ttmp/2026/12/16/CTK-CL-PERF-03--compiler-throughput-and-native-compilation-units/sources/perf03-repeat-summary.tsv && python3 ttmp/2026/12/16/CTK-CL-PERF-03--compiler-throughput-and-native-compilation-units/scripts/07-combine.py > ttmp/2026/12/16/CTK-CL-PERF-03--compiler-throughput-and-native-compilation-units/sources/perf03-combined.tsv
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-PERF-03--compiler-throughput-and-native-compilation-units/gate/52-release.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 9b64a50 --suites cl/last-owner
```

- Added a separate last-owner correctness control and retained the complete logs on both architectures. Removed the three temporary Gate links before requesting the final focused checkpoint.
- Used `docmgr task check` to record the implemented steps, related the application, Run and experiment code to the report and ran `docmgr doctor --ticket CTK-CL-PERF-03 --stale-after 30` successfully. The coordinator handles integration and publication.

### Why

Final release alone does not address the interval between replacing most definitions and dropping the last old function. The compiler can save bytes initially but retain more during that interval.

### What worked

- The grouped library saved 104.0 ms at the median of paired restore differences. The VM finished the complete consumer faster in nine pairs. On-entry compilation had the best native latency to the first answer, then lost to the group in nine pairs after first use of all the selected operations.
- [r10674](../sources/07-final-owner.txt) checked the replacement and collection path. AArch64 used 69,616 bytes grouped and 540,608 separate with all closures alive. With one closure left, the grouped code occupied all 69,616 bytes and the separate code 67,576. Both released everything at the end.

### What didn't work

The edited schedule skipped five optional passes that had produced no changes in replay. It lost in six restore pairs, with a median difference of +22.4 ms. No job failed in these measurements. The first timed rotation showed enough sibling activity to justify repeating the entire protocol.

### What I learned

Installation and retirement are coupled. A group prepared for throughput can remain mapped longer. Latency to the first answer can also favor a different deployment than full use of the selected module.

### What was tricky to build

The delayed entry policy compiles during the workload. Looking at restore alone would count work the on-entry policy has yet to perform as saved work. Separate totals through first and full use make that distinction observable.

### What warrants a second pair of eyes

Review the paired reducer and the workload's fixed arithmetic. The complete consumer includes a short editing session and a mixed batch. Its comparison with the VM need not extrapolate to a long-lived worker.

### What should be done in the future

Carry the fixed grouped selector into PERF-06 to measure the part of repeated compilation that a trusted local native product can actually avoid.

### Code review instructions

Read the [report](../reference/01-choosing-and-measuring-the-native-preparation-unit.md), [combined reduction](../scripts/07-combine.py), [last-owner probe](../scripts/06-last.mjs) and [original evidence](../sources/perf03-combined.tsv). Check that the all, one and zero closure samples are taken after roots change and the collector runs.

### Technical details

Gate receipt trailing whitespace was trimmed. The server reported a different Gate build than this tree and ran its existing scheduler and executors. No deploy was requested. Final focused checkpoint command:

```sh
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate checkpoint --base 9b64a50 --suites test/packages/run,test/apps/common-lisp,typecheck/apps/common-lisp,typecheck/packages/run
```

[Checkpoint r10677](../sources/08-checkpoint.txt) passed all 390 required items on tree `5fdf402d61101591`. Both hosts reported 869 Common Lisp tests per mode and 27 Run tests per mode. The x86-64 type checks passed for both workspaces.
