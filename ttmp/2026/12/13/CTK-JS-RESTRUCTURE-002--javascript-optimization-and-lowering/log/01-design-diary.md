---
Title: Design diary
Ticket: CTK-JS-RESTRUCTURE-002
Status: active
Topics:
    - js
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/src/lower-ops.ts
      Note: Common arithmetic guards
    - Path: repo://apps/js/src/runtime-image.ts
      Note: Runtime providers
    - Path: repo://apps/js/src/whole/exits.ts
      Note: Returning exceptions and unconditional exits
    - Path: repo://apps/js/src/whole/link.ts
      Note: Ordered phase boundary
    - Path: repo://apps/js/src/whole/resumes.ts
      Note: Live arguments, cuts and after-call resumption
ExternalSources: []
Summary: Replace whole.ts with explicit JS planning, specialization, lowering and linking phases.
LastUpdated: 2026-12-13T10:32:13.741129363-05:00
WhatFor: Replace whole.ts with explicit JS planning, specialization, lowering and linking phases.
WhenToUse: Resume the design and trace decisions to the source snapshot.
---

# Design diary

## Step 1 — Establish the initial scope

Replace whole.ts with explicit JS planning, specialization, lowering and linking phases. Trace a profiled named load from Ign to its miss path and compare it with an effect-free compiled function.

### Prompt context

> Ok, create the tickets, and then create a design doc for each ticket. Start with a top-level parent ticket that contains a detailed ROADMAP.md so that we have a full context file to refer to, especially as we flesh out the tickets after a compaction.

This ticket owns item 3 in the [parent roadmap](../../CTK-ROADMAP-001--composable-compilers-and-elixir/ROADMAP.md). The request covers design and planning.

### Evidence and decisions

I reviewed `apps/js/src/whole.ts`, `apps/js/src/lower.ts`, `apps/js/src/maps.ts` at `39f7e27` and wrote the [design](../design-doc/01-splitting-whole-compilation-around-tjs-contracts.md). Require evidence that failed guards preserve prior effects and that late rewrites preserve heap facts.

### Remaining work

No implementation, compiler gate or commit yet. The [task list](../tasks.md) tracks the work. See the [parent diary](../../CTK-ROADMAP-001--composable-compilers-and-elixir/log/01-roadmap-diary.md) for workspace setup and validation.

## Step 2. Separate training from the profile and distinguish two control-flow views

A function has a CFG whose edges carry ordinary block arguments. A guard can also leave in the middle of a block. Copying a callee has to find both kinds of destinations, while speculative dominance must be computed over ordinary edges.

### Prompt Context

See [the implementation request](../../CTK-ROADMAP-001--composable-compilers-and-elixir/log/01-roadmap-diary.md#step-4-restart-the-implementation-on-the-merged-compiler). The aim here is to make artifact ownership explicit while preserving every supported input path.

### What I did

Separated the profile format, validation and algebra from the host recorder and fault injection. Replaced the inliner’s DFS with `tk.std.depthFirst(tk.view.graph(...))` and moved state lookup and argument forwarding to `tjs-flow.ts`. Retyping builds its index per iteration. Virtualization updates its own map as it rewrites uses.

### Why

An implicit edge participates in reachability without establishing that later instructions dominate the resume block.

### What worked

`npm run -s gate -- test --here --base 124a63b --suites typecheck/apps/js,js/flow` passed with [24 tests per mode](../sources/js-flow2.txt), including both Node capture tests, the proxy trap probe, and the four join paths.

### What didn't work

`npm run -s gate -- test --here --base 124a63b --suites typecheck/apps/js` failed. `test/profile.test.ts(339,11): error TS2339: Property 'ProfileRecorder' does not exist on type 'typeof import("/home/manuel/.cache/ctk-gate/gated/jobs/59ab7c-j2/enforce/apps/js/src/profile")'.` Moved that dynamic import. The installed TypeScript 7.0.2 package returned undefined for createLanguageService and createSourceFile. Used source boundaries and the gate instead.

### What I learned

The recorder still uses the same slot merge and sort operations as recorded profiles. Neither operation needs the host interpreter.

### What was tricky to build

A state can be replaced while transforming a function. A persistent index keyed by block would go stale.

### What warrants a second pair of eyes

See the bail branch of map-effects.test.ts. It verifies exclusion from ordinary reachability, inclusion in extended order, and argument index one.

### What should be done in the future

Extract planning, resumption, lowering and linking with the same distinction.

### Code review instructions

Compare inline.ts with tjs-flow.ts and inspect the package exports and pipeline separately.

### Technical details

The minimum independent of Node capture is eight effects and fourteen profile cases. The measured run has sixteen profile cases.

## Step 3. Cut over to explicit whole and streaming schedules

After `84eed23` the feedback algebra could be read without constructing a host runtime. The next dependency to remove was registration through import order. Both compilation modes need the same runtime image, but only one mode retains a whole TJS module.

### Prompt Context

See [the implementation request](../../CTK-ROADMAP-001--composable-compilers-and-elixir/log/01-roadmap-diary.md#step-4-restart-the-implementation-on-the-merged-compiler). The aim here is to make artifact ownership explicit while preserving every supported input path.

### What I did

Replaced the 2,362-line whole.ts and 857-line ics.ts. Split the ABI, liveness, access planning, literal initialization, resume construction, guard reports, image layout and cells from the two schedulers. Split IC emitters by operation, including the distinction between a miss returning a value and an unconditional bailout. Moved callers directly to their owners.

### Why

An OSR version and an ordinary function have different possible entries. A streaming compiler releases a body after emission. Preserving these choices while sharing exits and image providers keeps one implementation of the tricky operations.

### What worked

The gate ran both type checks and 24 cases of js/flow. The first js/link run produced 12 passes, including the self-contained bundle and actual native streaming case.

### What didn't work

`npm run -s gate -- test --here --base 124a63b --suites typecheck/apps/js,typecheck/apps/workbench` produced `src/whole/plan.ts(112,31): error TS2304: Cannot find name 'reachedFrom'.` Both loop selection and translation need that traversal. Put it in liveness.ts and use the toolkit graph view in both.

### What I learned

The old builtin provider list also included names later overwritten by numtables.ts. Partitioned these names at the RTQ boundary and constructed an explicit read-only catalog. The writable buffers belong to each image.

### What was tricky to build

Bailout cuts must be complete before generic blocks are emitted. The deferred loop sees newly enqueued blocks. After-call state appends the result and excludes that same value from the saved set.

### What warrants a second pair of eyes

Review the exact order of the cold continuation and the OSR adapter. Review the root pass in stream.ts before writer.emit.

### What should be done in the future

Share checked arithmetic, narrow the lowering context and make the selection and finalization phases separately observable.

### Code review instructions

Follow the direct native entry import and then start from whole/plan.ts for speculation. Compare the two uses of whole/runtime.ts.

### Technical details

The live gate is `npm run -s gate -- test --here --base 124a63b --suites typecheck/apps/js,typecheck/apps/workbench,js/flow,js/link`. Its full log will be recorded after completion.

## Step 4. Share trap checks while keeping exit policies separate

The first scheduling commit `694604c` passed the [four-part gate](../sources/js-split2.txt) including 12 linking and 24 flow cases in each mode. Extracting common checked arithmetic next removed a second ordering of checks from the two lowerers.

### Prompt Context

See [the implementation request](../../CTK-ROADMAP-001--composable-compilers-and-elixir/log/01-roadmap-diary.md#step-4-restart-the-implementation-on-the-merged-compiler). The aim here is to make artifact ownership explicit while preserving every supported input path.

### What I did

Moved numeric opcode tables and checked arithmetic to `lower-ops.ts`. The host supplies its restart callback. Whole compilation supplies the continuation associated with the last operand. Split exceptions, call ABI and property miss selection from the main visitor. Exposed an internal consuming link step for an existing plan and instrumented the TJS and Mid phase boundaries.

### Why

Overflow examines a result. Integer divide by zero must be detected before the instruction. Sharing this order is useful even though only the whole program uses a generic continuation.

### What worked

The extended checks-off run passed 21 cases including the typed optimizer trace, load-elimination switch, per-image provider test, host integer semantics and both native entry schedules.

### What didn't work

`npm run -s gate -- test --here --base 124a63b --suites typecheck/apps/js` reported `src/whole/lower.ts(112,7): error TS2304: Cannot find name 'NOT_NUMBERS'.` and `src/whole/lower.ts(112,64): error TS2304: Cannot find name 'NOT_NUMBER_BUILTINS'.` Removed the redundant local definition of stored after moving it to properties.ts.

### What I learned

Each property site needs the ability to branch to a state or call a throwing builtin. A general insertion API with automatic fallback could silently change which path returns.

### What was tricky to build

The scan selection is before builtin pruning. The output selection requires the pruned function table and the original helper, before root placement and dead-function elimination. Dispatch is decided in the branch emitter.

### What warrants a second pair of eyes

Review `lower-ops.ts` and the two failure callbacks first. Check `whole/exits.ts` for the cold propagation block and active handler.

### What should be done in the future

The x64 and arm64 distributed checkpoint and native benchmark reports are still needed.

### Code review instructions

Use `npm run -s gate -- test --here --base 124a63b --suites typecheck/apps/js,typecheck/apps/workbench,js/link,js/flow` with the ticket gate linked.

### Technical details

Timing request r5015 measures `tools/bench/uu.sh js-restructure2-native bench-js --workloads acorn-parse,react-ssr --builds node,ours-pgo`. The new RSS field is the build process high-water mark. The single compiler build per workload avoids attribution across compiler builds.

### Verification after the cutover

Commit `059beae` landed the shared arithmetic and the separate exit policies. [The expanded gate](../sources/js-ops2.txt) passed JS and workbench type checking plus 24 flow and 21 linking tests per mode, with no skipped linking case. The measured link runs took roughly a minute with checks off and just over three minutes with checks on. The estimate now reflects the observed total. Unlinked `55-flow.local.ts` before the distributed checkpoint.

## Step 5. Measure the cost of the complete native builds

Commit `94b68f2` adds peak process memory to the existing JS benchmark. The output from uu is now available. It covers the two large workloads in the acceptance criteria.

### Prompt Context

See [the implementation request](../../CTK-ROADMAP-001--composable-compilers-and-elixir/log/01-roadmap-diary.md#step-4-restart-the-implementation-on-the-merged-compiler). The aim here is to make artifact ownership explicit while preserving every supported input path.

### What I did

Requested `OUT=<ticket>/sources tools/bench/uu.sh js-restructure2-native bench-js --workloads acorn-parse,react-ssr --builds node,ours-pgo`. Preserved the machine-readable results, summary, cell table and timing state. Submitted the correctness checkpoint as r5020 with supersession disabled.

### Why

Generated size and compile resource use are distinct from steady-state throughput. The compiler runs in a host process that also holds source and profiling data.

### What worked

The [metrics gate](../sources/js-bench-metrics.txt) passed six checks and type checking. Timing request r5015 completed all three jobs and every result matched. Acorn took 319,108 ms to build with a 7,429,048 KiB peak and a 6,747,808 byte output. React SSR took 153,834 ms with a 3,837,316 KiB peak and a 2,979,104 byte output.

### What didn't work

The timing request spent much of its time queued. No timing job failed. The startup and React wall samples exceeded the benchmark's variability threshold.

### What I learned

Allocation alone accounted for 127,123 and 61,493 ms respectively. That makes phase attribution important when assessing the effect of the JS split.

### What was tricky to build

The tool identifies the working tree by `694604c+`. It had the subsequent lowering and metrics edits when uploaded. A process high-water mark cannot be attributed to one pass.

### What warrants a second pair of eyes

Inspect the CPU group and variation before comparing runtimes. Startup-corrected times were 1.86 and 3.29 times Node. This experiment compares engines on one snapshot and cannot establish a before/after speed change.

### What should be done in the future

Follow up on checkpoint r5020 and separate allocation cost from frontend cost in CTK-JS-APPS-010.

### Code review instructions

Open [the timing summary](../sources/js-restructure2-native.md) and compare with the accompanying JSON keys `buildPeakKiB` and `bytes`.

### Technical details

The existing tool ran three rounds on CPU 15 of uu with Node 22.23.5. The correctness checkpoint and the timing job have different coverage.

## Step 6. Check linking and optimized control flow against the integrated runtime

The implementation is merged. This entry records the final scoped review on the integrated code at 5490a1b and distinguishes the older distributed results.

### Prompt Context

Complete consolidation and keep the implementation record with the ticket.

### What I did

Read whole/session.ts with whole/optimize.ts and whole/link.ts. The optimizer mutates its private TJS clone. Linking is a separate demand.

### Why

Confirm that the boundary still works after the native instance and tail-transfer work.

### What worked

js/flow passed 24 cases and js/link passed 21 in each mode. On both hosts r5385 passed the ladder, 17 benchmark and 11 program comparisons per listed execution path, and 126 stress cases per host.

### What didn't work

The first job limit interrupted js/link, rtq/sources and rtq/collector. The scheduler retried all three successfully. The separate r5385 checkpoint failed in test/apps/c, jvm/jtreg and jvm/openjdk. Its JS rows are individually green.

### What I learned

Separate suites report separate observations. The earlier two-host JS receipts predate the host move.

### What was tricky to build

An old timeout does not establish a failure of any individual outstanding case. r5572 tracks the full x64 JS suite on the merged implementation.

### What warrants a second pair of eyes

Preserve the specialized IR across settings changes. Recheck getter effects and guard exits when moving transformations.

### What should be done in the future

Record the outstanding distributed outcomes in CTK-ROADMAP-001.

### Code review instructions

Read the integration review at commit 0c16328 alongside the new handoffs.txt and public-api.txt receipts in the roadmap sources.

### Technical details

Local test requests with base 1aa481b passed 73/73 on dc4eb52a2fdb24f4 and 60/60 on 7ab023d98d833f0e. The parent diary records both selections.
