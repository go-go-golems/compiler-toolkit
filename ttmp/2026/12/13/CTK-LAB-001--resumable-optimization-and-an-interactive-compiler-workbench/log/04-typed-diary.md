---
Title: Typed compiler laboratory implementation diary
Ticket: CTK-LAB-001
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/typed/src/compiler.ts
      Note: Compilation graph and optimizer checkpoints
ExternalSources: []
Summary: "Typed replay, decisions, allocation and source-to-RV32 inspection."
LastUpdated: 2026-12-13T23:31:00-05:00
WhatFor: "Review the compiler and browser changes for Typed."
WhenToUse: "Following the Typed laboratory implementation."
---

# Typed compiler laboratory implementation diary

## Step 1. Separate directory access from the compiler

I joined the shared ctk-lab/experiments worktree at d13863c. My scope is the Typed compiler, its browser adapter and the workbench build path.

### Prompt Context

Verbatim scope

> 2. Resumable optimizer toolkit. Extend the existing compilation graph with pass-level checkpoints, configurable replay, IR snapshots, invalidation and comparisons. Integrate it into the workbench with JS and Typed as initial clients.
> 3. Workbench as a compiler laboratory. Add interactive pass experimentation, allocation profiles, optimization explanations and source-to-native navigation across languages.

See the [coordinator's full request](02-implementing-resumable-optimization.md).

### What I did

Read the design and original probe. Inspected the pass and stage graph, browser and worker protocol, allocator, selector and image layout. Moved readProject to read-project.ts, changed all CLI, tests and probe imports, and exposed the package browser entry. Updated the workbench dependency and lockfile with `npm install --package-lock-only --ignore-scripts --no-audit --no-fund --offline`.

### Why

projectFrom compiles an in-memory collection of files. Importing Node filesystem APIs from that module would prevent the worker from bundling it.

### What worked

`CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- test --here --base d13863c --suites test/apps/typed,typecheck/apps/typed --no-supersede` passed tree cc911901a3f9f4cc with all 35 Typed tests and type checking.

### What didn't work

`cat apps/typed/src/{index,compile,project}.ts` reported `No such file or directory` for the first two files. The graph is compiler.ts and the original package had no browser entry. A lookup for packages/toolkit/src/replay.ts before the coordinator wrote it likewise reported no file.

### What I learned

The existing tk.lower already records the selected values’ Typed origins and lift.ts already emits file, line and column. The missing native connection begins at emission.

### What was tricky to build

The existing O1 plan uses two occurrences of fold. Disabling one must retain the identity of the other.

### What warrants a second pair of eyes

Review compiled graph ownership, clone metadata and any values contained in worker responses.

### What should be done in the future

Record allocation rows and actual emitter origins, instrument decisions, wire replay and expose the examples.

### Code review instructions

Inspect the project.ts split, read-project.ts and /browser export. No changes to the existing Node command surface are needed.

### Technical details

Other agents own the shared replay executor and workbench shell. I use scoped commits and unique evidence paths throughout.

## Step 2. Preserve RV32 identity through final layout

The browser-safe split landed in 4747724. The next boundary is emission, where virtual instructions become physical instructions.

### Prompt Context

Same request as step 1. This step serves allocation profiles and source-to-native navigation.

### What I did

Used MInsn.covers for the actual selected values on inspected words, including branch fusion and direct local assignments. Recorded frame setup and return as synthetic roles. Both parts of a relaxed conditional retain their source. The final assembler records word positions and branch targets. The listing callback emits line indices after inserting headings and blank lines. Factored allocationRows from the existing CLI display.

### Why

Multiple statements print the same ref. Resolving a string ref would connect different stores and branches. Live values stay inside the compiler and can be converted to workbench IDs there.

### What worked

`CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- test --here --base d13863c --suites test/apps/typed,typecheck/apps/typed --no-supersede` passed 37 tests plus type checking on tree bd95a6d583e3b568. The new tests check image agreement, interval data, destination addresses and both relaxed words. See sources/typed-origins.txt.

### What didn't work

The first editing script stopped before execution with `ReferenceError: lines is not defined` from nested interpolation. I used explicit placeholders for TypeScript source. A lookup of packages/toolkit/src/graph.ts reported `No such file or directory`. The implementation is stages.ts.

### What I learned

The allocator uses physical locations for locals and temporaries, and emits no independent instruction for a fused comparison.

### What was tricky to build

The assembler changes both the branch and the address of its target during relaxation. I attached target offsets after this step.

### What warrants a second pair of eyes

Ensure every worker response erases references to live IR before posting to a page.

### What should be done in the future

Use the occurrence-aware owner for graph execution and connect pass-local facts.

### Code review instructions

Inspect emit.ts, image.ts, index.ts and inspect.test.ts in apps/typed. The emitter records additional information only with inspect enabled.

### Technical details

The special test arranges a displacement of 4096 bytes. A signed 13-bit displacement aligned to 2 bytes can reach at most +4094.

## Step 3. Replay named pipelines and record the proof at the rewrite

Emission and allocator inspection landed in d18f3dd. The first replay client is now attached to the existing Typed stage graph.

### Prompt Context

Same request as step 1. This step concerns pass-level checkpoints and optimizer explanations.

### What I did

Both optimize and compiler use one toolkit owner. Its input is the stage graph’s r0. Assign slots by index and pass name before filtering. The browser captures every prefix, while ordinary compilation keeps zero checkpoints. Observe the fold replacement and the strength range test before changing their values. Always release the per-module decision listener in finally.

### Why

Repeated names make name-only removal ambiguous. A pipeline-only change must invalidate the optimized module and machine code while preserving r0. Explanations need the actual use-site bounds.

### What worked

`CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- test --here --base d13863c --suites test/apps/typed,typecheck/apps/typed --no-supersede` passed tree 7513f5a56888064c with 39 tests and type checking. Disabling 4:fold reused four steps and executed simplify, dce and cfg. The replay agreed with r0 and a fresh edit, without inconclusive evaluator cases. Strength recorded both retained and rewritten sites. programAgrees rejected the deliberately broken pipeline. Receipt in sources/typed-graph.txt.

### What didn't work

`rg ... packages/toolkit/src/doc.ts` reported `No such file or directory`. The parameter builder is in docs.ts. No test failed in this step.

### What I learned

The third argument of a rule replacement is the matched value, available before it is erased. Capturing its operands here gives the actual fold facts.

### What was tricky to build

The shared pass definitions operate on cloned modules. The listener belongs to the module on which each occurrence runs and never holds an entire graph.

### What warrants a second pair of eyes

Check that the branch which skips an unsafe rewrite records the range and retains the original division.

### What should be done in the future

Serialize snapshots and decisions into the shared worker protocol. Verify a fresh build and source edit for all three projects.

### Code review instructions

Read pipelines.ts from resolvePlan onward, then compiler.ts and replay.test.ts. In basic.ts the reporting logic is next to the legality predicate.

### Technical details

After the gate I simplified pipeline resolution and capture flow. The next run includes these edits.

## Step 4. Catch stale analysis reads with a real browser consumer

Pass replay landed in a608b7d and the shared guide, example reader and fresh-runner extraction landed in bd9ab7d. I connected the Typed graph to the same shell as JS and validated the real worker boundary.

### Prompt Context

Same request as step 1. The coordinator requested default checkpoint retention on a reusable graph, with no retention for one-shot compilation.

### What I did

Added a Typed adapter and desktop browser entry. Packaged constants, strength and regalloc-lab with the original source and manifest and a short current guide. Used the shared worker, trace, occurrence, experiment, parameter, guide, runner and allocation interfaces. Added a local gate definition and four tests. Exercised both toolkit checks modes. Shared the existing speed substitution algorithm between subst and subst-mem and deleted the second implementation. Capture all analysis decisions before mutation in reaching definitions, dead-code elimination, range reduction, bounds checks and substitution.

### Why

The normal Typed suite currently runs checks off. A worker loaded under checks on is a second consumer. It detected reads of old analysis objects after graph changes. The earlier speed implementation already collects a substitution plan, so it works for both pure and memory-reading substitutions.

### What worked

`CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- test --here --base d13863c --suites typecheck/apps/workbench,task/typed-lab,test/apps/typed,typecheck/apps/typed --no-supersede` passed tree 05c880a76e047a83 with 40 Typed tests, both type checks and four adapter tests in each mode. The coordinator’s requested graph-only test shows that moving from O1 to O2 reuses the full O1 prefix with no snapshot callback. The ordinary CLI and optimize pass keep:0. Chromium loaded the page and the second fold comparison worked, as recorded separately by the workbench agent in sources/ui-typed.log.

### What didn't work

`CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- test --here --base d13863c --suites typecheck/apps/workbench,test/apps/typed,typecheck/apps/typed --no-supersede` failed on tree b760dc4be75bcc18. `src/typed/compiler.ts(68,11): error TS2322`. Error stats inferred `{ lines?: undefined; files?: undefined; functions?: undefined; }`, incompatible with `Record<string, number>`. An explicit Promise<CompileSummary> fixed the inference. `CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- test --here --base d13863c --suites typecheck/apps/workbench,task/typed-lab --no-supersede` then failed on tree 7703e4c604fb20f3. Checks off passed all four cases, checks on passed one. The first failure was `TkError: typed.reaching of poly is from revision 0, and poly is now at revision 2: call poly.get(typed.reaching) again`. The same issue appeared in meter. I moved analysis reads before the first mutation. A search for speed-analysis.ts reported no file. The analyses are in analyses.ts and speed-guards.ts.

### What I learned

Typed already included a two-phase substitution implementation used by speed. Before this change the O2 variant duplicated most of the algorithm while continuing to query stale liveness between blocks.

### What was tricky to build

For constant propagation, the reaching definition identities are fixed at pass entry but their operands can become constants during the pass. Capture definition identities first and read their operands during rewrite. For nested division, record which values to reduce and read their current operands at rewrite time.

### What warrants a second pair of eyes

Review the intentionally separate worker lifetime of Run. It receives only source files and evaluates a deterministic case for each function. It does not execute the RV32 binary. The compiler remains live for pass edits.

### What should be done in the future

Finish all named pipeline checks on strength and regalloc-lab. Leave broader integration to the coordinator.

### Code review instructions

Check apps/typed/src/passes for two-phase planning and test/replay.test.ts for default reuse. In apps/workbench/test/typed.test.ts trace the client round trip to the worker and look for value IDs that join a real source location to machine code.

### Technical details

The local command `npm run -s gate -- link ttmp/2026/12/13/CTK-LAB-001--resumable-optimization-and-an-interactive-compiler-workbench/gate/82-typed.ts` registers task/typed-lab independently of C third-party archives. Raw receipts are in sources/typed-{adapter,worker,deferrals}.txt.

## Step 5. Verify named plans, serialized worker boundaries and the standalone page

The graph default and analysis fixes landed in 6ce394c. The browser path, settings, corpus examples and worker regression tests landed in 3d361a9.

### Prompt Context

Same request as step 1. Complete the Typed client on the shared experiment worktree and report results to the coordinator.

### What I did

Exercised every pipeline offered by the worker on both strength and regalloc-lab. Added a settings form to choose trace functions or reset the project pipeline. Used the manifest and exact compiler inputs plus trace selection as the session key. Confirmed the actual Chromium comparison screenshot and the browser gate receipt. Unlinked just my ticket definition with `npm run -s gate -- unlink 82-typed.local.ts`.

### Why

The register pressure example suggests trying speed. The test should exercise the offered choices, including plans containing no passes. Changes to source or trace selection must create a fresh owner.

### What worked

`CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- test --here --base d13863c --suites typecheck/apps/workbench,task/typed-lab --no-supersede` passed tree 0b3b51ce02750f30. `CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- test --here --base d13863c --suites typecheck/apps/workbench,task/typed-lab,test/apps/typed,typecheck/apps/typed --no-supersede` passed tree 80851a001fe944e4, all ten selected items. The configured Typed suite passed 40 checks-off tests. The browser adapter passed four tests per mode, including the actual bundle and WorkerClient round trip. Both workspace type checks passed. The test receipts are sources/typed-options.txt and sources/typed-final-rerun.txt.

### What didn't work

The preceding `CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- test --here --base d13863c --suites typecheck/apps/workbench,task/typed-lab,test/apps/typed,typecheck/apps/typed --no-supersede` on c7ecabf82e585226 passed the Typed checks and worker tests but failed workbench type checking. `test/pipeline.test.ts(155,17): error TS18048: 'allocations' is possibly 'undefined'.` Further errors mentioned variant.allocations at lines 159 and 161 and a possibly undefined object at 163. The coordinator updated the JS test and I repeated the same command successfully. See sources/typed-final.txt. A diary edit failed on a quoting error, `SyntaxError: Invalid or unexpected token`, fixed by changing the string delimiters.

### What I learned

The browser result can retain all observed prefix decisions and frozen origins without returning any executable IR. Disabling the second fold removes its decisions and leaves the previously captured run intact.

### What was tricky to build

Selecting r0 produces no pass steps. The adapter captures the initial snapshot, discards the synthetic output step and reports no optimization runs.

### What warrants a second pair of eyes

The inspection graph stores per-pass clones. Large modules may need a different retention policy. This iteration covers one recent pipeline per project session and at most the shared trace function limit.

### What should be done in the future

The coordinator owns full integration, the distributed gate, publication and PR. Further languages can use the same replay owner and worker views.

### Code review instructions

Build with `npm run build -w apps/workbench -- --typed`. Open apps/workbench/dist/workbench-typed.html, select Lab, then the second fold. Pin, disable and inspect the four reused steps. Compare the strength proofs for meter and signed and the call-crossing intervals for accum.

### Technical details

Scoped commit sequence 4747724, d18f3dd, a608b7d, bd9ab7d, 6ce394c, 3d361a9. The worker uses `tk.param` choices and pass help, the shared source and code navigation contract, and the same guide and disposable runner helper as JS.
