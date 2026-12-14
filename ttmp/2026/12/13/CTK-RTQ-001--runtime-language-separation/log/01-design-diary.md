---
Title: Design diary
Ticket: CTK-RTQ-001
Status: active
Topics:
    - js
    - backend
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Separate RTQ checking from JS runtime bindings and decide whether a second heap justifies a shared language package."
LastUpdated: 2026-12-13T10:32:24.952326497-05:00
WhatFor: "Separate RTQ checking from JS runtime bindings and decide whether a second heap justifies a shared language package."
WhenToUse: "Resume the design and trace decisions to the source snapshot."
---

# Design diary

## Step 1 — Establish the initial scope

Separate RTQ checking from JS runtime bindings and decide whether a second heap justifies a shared language package. Use the import census and the cons and tuple fixtures from 08. Coordinate the term ABI with 10 and the builder with 07.

### Prompt context

> Ok, create the tickets, and then create a design doc for each ticket. Start with a top-level parent ticket that contains a detailed ROADMAP.md so that we have a full context file to refer to, especially as we flesh out the tickets after a compaction.

This ticket owns item 9 in the [parent roadmap](../../CTK-ROADMAP-001--composable-compilers-and-elixir/ROADMAP.md). The request covers design and planning.

### Evidence and decisions

I reviewed `apps/js/src/rtq/check.ts`, `apps/js/src/rtq/lib.ts`, `apps/js/src/rtq/classes.ts` at `39f7e27` and wrote the [design](../design-doc/01-testing-rtq-with-two-object-models.md). A negative extraction decision is complete when it identifies the required JS assumptions and leaves one supported runtime path per language.

### Remaining work

No implementation, compiler gate or commit yet. The [task list](../tasks.md) tracks the work. See the [parent diary](../../CTK-ROADMAP-001--composable-compilers-and-elixir/log/01-roadmap-diary.md) for workspace setup and validation.

## Step 2. Trace JS runtime initialization and separate storage declarations

I followed a JS compilation from the call to lower through the runtime source loader, class declarations, collector and emitters. This is the initial investigation and first edit, before testing. The baseline for the code is `4bb1148`. The cross-ticket review record is `a3477fb`.

### Prompt Context

See [the implementation request](../../CTK-ROADMAP-001--composable-compilers-and-elixir/log/01-roadmap-diary.md#step-4-restart-the-implementation-on-the-merged-compiler). The aim here is to make artifact ownership explicit while preserving every supported input path.. See also [the diary request](../../CTK-ROADMAP-001--composable-compilers-and-elixir/log/01-roadmap-diary.md#step-7-backfill-the-cross-ticket-commit-record).

### What I did

I examined `apps/js/src/lower.ts`, `rtq/classes.ts`, `check.ts`, `externs.ts`, `gc.ts`, `lib.ts` and `heap.ts`. I moved page size, abort reasons and global indices to `globals.ts`. Fixed root addresses, tags and map metadata now live in `representation.ts`. I changed the imports at the consumers and started storing computed layouts on class definitions.

### Why

The checker pulled in the emitter registry, which pulled in the heap, whose class accessors needed the checker. Separating the checker alone would still leave the module globals and fixed map tables on cyclic paths.

### What worked

Source inspection identified two separate caches of parsed and checked JS source files, in `lower.ts` and `rtq/classes.ts`. Both read from the same host interface. A single checked definition can serve the two clients.

### What didn't work

No command failed during inspection. The edits are intermediate. The class constructor and the new layout storage have to change together before type checking.

### What I learned

The previous cache key joined the tagging name and the class name. It had no place for the identity of the declaration. The collector also kept a process-wide list of class shapes.

### What was tricky to build

A method that takes a class name must resolve it in the same program the emitter is lowering. Otherwise a correct lookup can still be for the wrong class. The host heap also has a canonical JS runtime for fixed objects.

### What warrants a second pair of eyes

Review JS instance numbering, field offset and tag width under both taggings. A map field cannot transition on arbitrary objects.

### What should be done in the future

Inject the extern and map policies, reuse the checked result in the emitter and add independent definitions of the same name. Validate against the actual runtime files and the GC fixtures.

### Code review instructions

Start with `git diff -- apps/js/src/rtq/types.ts apps/js/src/rtq/classes.ts`. Compare the imports of the representation and globals modules to the original dependencies of the collector.

### Technical details

The previous JS implementation had a single source of throwing names separate from the binding functions. Binding the effect to the implementation will let the JS composition root supply it to the checker without importing any emitter in the checker.

## Step 3. Bind checking, allocation and scanning to one checked program

The JS checker now receives an explicit set of externs, their throw effects, map identities and a field assignment rule. The lowering takes the same bindings from the checked result. There is one checked copy of the JS library for host class lookup and compilation.

### Prompt Context

See Step 2. The user also asked “where are we in the big picture? when would be a good time to say, add an ebpf backend?” I recommended a separate experiment after the execution split, beginning with a Mid integer predicate. `packages/mid/src/ir.ts` documents the current 32-bit pointer assumption. A question about timing does not authorize a new backend implementation.

### What I did

Added `rtq/bindings.ts` and `checkWithCatalog`. Removed the global throwing-name set, annotated the Throw binding, and used actual Map membership to exclude inherited property names. Updated the JS and workbench paths via their existing entry points. Switched GC layout walking and extern offsets to definitions installed by `lower`. Reused the roadmap import census, replacing the removed whole.ts path with whole/link.ts and dropping the old simulation.

### Why

The checked result can carry the concrete JS functions while the checker requires only the throw metadata. This removes the import of JS code generation from the checker. A helper without a declared effect must still propagate a transitioning call.

### What worked

`npm run -s gate -- test --here --base 4bb1148 --suites rtq/bindings,typecheck/apps/js,typecheck/apps/workbench` passed all three items. Both new tests passed in both modes. The JS runtime import census found 117 files and no local runtime cycles. The checker reached three files, down from 11 in the initial census.

### What didn't work

No failure on the focused run. The larger `rtq/collector` group is still running. Node printed an experimental warning for stripTypeScriptTypes when running the source census. It completed successfully.

### What I learned

A plain object lookup had allowed the inherited name constructor to pass as a binding. The new test checks both a custom Read binding and a genuinely missing one. Another test alternates two Box declarations under both taggings and compares their tagged-field offsets.

### What was tricky to build

The type of the supplied catalog has to survive checking so the lowerer can invoke the emitter without a second registry lookup. The generic type parameter on `checkWithCatalog` captures that type. The checks for an extern and for an implicit class map now use the same map identity as their consumers.

### What warrants a second pair of eyes

The host fixed-object bootstrap still uses the canonical JS class catalog. Review the two taggings before using that bootstrap for a different heap.

### What should be done in the future

Split the implementation of the checker across declaration, statement, narrowing, expression and call-effect modules. Retest the resulting dependency graph.

### Code review instructions

Start in `apps/js/src/rtq/bindings.ts`. Follow `checkWithCatalog` into `lower.ts`. Read `test/rtq-bindings.test.ts` and rerun the focused command above after linking `gate/62-rtq.ts`.

### Technical details

The census used a temporary copy of `ttmp/2026/12/13/CTK-ROADMAP-001--composable-compilers-and-elixir/scripts/01-imports.mjs` in the RTQ scripts directory. I moved the updates into the existing roadmap tool to avoid maintaining two copies. See `sources/imports-before-split.txt` and `sources/rtq-bound.txt`.

## Step 4. Keep the failing visitor local to the collector test

Commit `96a187f` removed the global shape cache. A negative collector test had deliberately corrupted an entry in that cache. Its fault stopped reaching the emitted visitor. I moved shape installation to the module and changed the fixture to corrupt exactly one test module.

### Prompt Context

See Steps 2 and 3. The new priority is [CTK-EBPF-001](../../CTK-EBPF-001--compile-javascript-scheduling-policies-to-ebpf-for-sched-ext/index.md). Record this checkpoint before continuing there.

### What I did

Read the failure in job `014f54-j2` and the setup in `test/gc.test.ts`. Added `RuntimeModule.installClasses` and generate the array of shapes once for each lowering. The test passes a local subclass, removes the second field and asserts that its offset is the expected one.

### Why

Reinstating shared writable state would make one program's visitor depend on other compilations. The test can install a broken shape using exactly the same module hook that installs good shapes.

### What worked

`npm run -s gate -- test --here --base 4bb1148 --suites rtq/collector,rtq/bindings,typecheck/apps/js` passed. Each mode ran 68 collector and runtime cases and two catalog cases. The checks-on collector job took 190312.724108 ms. The sound visitor and the faulty visitor are exercised in one test.

### What didn't work

`npm run -s gate -- test --here --base 4bb1148 --suites rtq/collector` reported 67 passes and one failure with `AssertionError [ERR_ASSERTION]: second still points into the old space` at `test/gc.test.ts:430:10`. The first mode stopped the shell before the second. See `sources/rtq-gc.txt` and `sources/rtq-gc-repair.txt`.

### What I learned

The array that the test modified was freshly constructed for the test. The visitor independently computed a sound array. Counting cases from the run also corrected the suite minimum from the initial textual estimate to the 68 observed tests.

### What was tricky to build

A good visitor moves both fields, so this failure alone did not imply a broken collector. The test must keep the intended stale pointer and then observe poisoning and the independent consistency check.

### What warrants a second pair of eyes

Verify that installation precedes emission of every builtin that asks for offsets, including the verifier itself.

### What should be done in the future

Resume with the checker split and cons/tuple experiment after the new scheduler work. The cross-host JS stress runs on earlier commits do not cover the RTQ changes.

### Code review instructions

Review the module and `MissingSecond` in the fixture side by side, then inspect the two gate transcripts.

### Technical details

The compiled copy owns its visitor descriptions. Class field offsets remain cached by declaration and tagging. No fault flag is exposed to production code.

## Step 5. Split the checker and preserve the runtime declaration sequence

After `c48c9af`, I separated the checker by compiler operation. The module lifecycle now lives in `module.ts`, and the function emitter stays in `lib.ts`. The first local check passed. The larger fixture groups were interrupted before completing their second mode.

### Prompt Context

See Steps 2–3. The user asked to split large code files, continue with the implementation tickets and keep detailed investigation entries throughout.

### What I did

Moved declaration and type resolution, expressions, statements, scope, tests and narrowing, call checks and transitive effects into separate files. Moved the runtime module definition and interpreter context. Split the large numeric and regexp source files by algorithm. The workbench uses the same runtimeSources function during bundling.

### Why

Check and inference recurse through each other. The small checker object provides the recursive entries with the checker as receiver. Other functions take the state explicitly. Type imports preserve the acyclic implementation dependency graph.

### What worked

`npm run -s gate -- test --here --base 4bb1148 --suites rtq/bindings,typecheck/apps/js,typecheck/apps/workbench` passed all three. The census over 125 JS TypeScript files found no local import cycle. The checker reaches 10 files after decomposition, all on the language side. A source-order comparison against `git show HEAD:apps/js/runtime/regexp.rtq` and the corresponding conversions file found 1,339 and 1,430 nonblank non-comment lines respectively, in their original order.

### What didn't work

`npm run -s gate -- test --here --base 4bb1148 --suites typecheck/apps/js,typecheck/apps/workbench,rtq/bindings,rtq/collector,rtq/sources` and `npm run -s gate -- test --here --base 4bb1148 --suites rtq/sources,rtq/collector,rtq/bindings,typecheck/apps/js,typecheck/apps/workbench` both reported `could not be run: killed by SIGTERM (3 attempts)` for the two large groups. First modes in jobs 9c5aa2-j5 and j6 reported 23 and 68 passes. The second attempt used --test-concurrency=1. Both checks on bindings and both type checks passed. No complete verdict for the two larger groups yet.

### What I learned

The conversion algorithms are independent of the first regexp class declarations. The original base-first sort still works. Earlier declarations inside each group retain the same order after the source split.

### What was tricky to build

A free function named type conflicted with several locals. I named the resolution function resolveType. The forward references for expressions and statements require only the Checker type, so no module needs a runtime import of the driver.

### What warrants a second pair of eyes

Inspect the generated visitor and the source order at the point where the runtime's instance types are numbered. The next validation must finish both modes.

### What should be done in the future

Run the groups again after the other local ticket probes. Evaluate the direct Mid experiment and repeat the stress suite on the final source tree.

### Code review instructions

Start at `apps/js/src/rtq/check.ts`, then `declarations.ts` and `statements.ts`. Compare the two import censuses. Read `sources/rtq-rtq-final.txt` and `sources/rtq-serial.txt` as interrupted runs.

### Technical details

The main checker is now 190 lines. Each of the two runtime source splits is grouped alphabetically by filename so the base-first loader remains unmodified. The numeric files contain formatting, power functions and parsing, and the regexp files contain pattern construction, grammar and matching.

## Step 6. Move a live tuple across a call in both representations

I ran the same live graph through direct Mid and an RTQ builtin. The negative control omits exactly the root annotation.

### Prompt Context

See [the implementation request](../../CTK-ROADMAP-001--composable-compilers-and-elixir/log/01-roadmap-diary.md#step-4-restart-the-implementation-on-the-merged-compiler). The aim here is to make artifact ownership explicit while preserving every supported input path.

### What I did

After the source split in `2cd0b0f`, added the terms suite, RTQ body, host builder and raw results. Separated the fixture’s three allocations from the two live objects.

### Why

Determine whether a second language actually gains layout or tracing support from RTQ.

### What worked

The branch-based version passed all eight x64 cases. Both word widths distinguished all five values. Every marked result was `ok a8`.

### What didn't work

`npm run -s gate -- test --here --base 4bb1148 --suites rtq/terms` failed with `TypeError: b.trap_if is not a function` at line 62. Replaced the nonexistent helper with `b.br` and an explicit `b.unreachable()` block. Repeated the same command successfully.

### What I learned

The machine-word implementation still needs four host externs, including the one which attaches GC_ROOT. A separate RTQ package would leave the essential work in Mid.

### What was tricky to build

Poisoning old cells detects a stale reload. The unmarked control must trap explicitly before accessing an invalid pointer.

### What warrants a second pair of eyes

Check the exact two-cell mover. It uses the fixture shape and cannot collect arbitrary terms.

### What should be done in the future

Use direct Mid and implement forwarding for shared subgraphs in ELIXIR-002.

### Code review instructions

Read scripts/02-terms.mjs alongside scripts/02-terms.rtq. Link gate/62-rtq.ts through its directory and run the command above. Compare sources/terms.ndjson.

### Technical details

3 globals vs 13. At 32 bits the three allocations occupy 36 bytes, at 64 bits 72. On each marked run keepGcRoots reports one store and reload in an eight-byte slot. No throughput measurement.

## Step 7. Count the deliberately skipped regular-expression comparison

I separated a suite expectation problem from a compiler failure. The source test had always run its expensive Mid comparison only once.

### Prompt Context

See [the implementation request](../../CTK-ROADMAP-001--composable-compilers-and-elixir/log/01-roadmap-diary.md#step-4-restart-the-implementation-on-the-merged-compiler). The aim here is to make artifact ownership explicit while preserving every supported input path.

### What I did

Reviewed `apps/js/test/regexp.test.ts` and the logs from the integrated run. Adjusted the ticket expectation for this one suite in the checks-on mode. Retained the original minima everywhere else.

### Why

The source split must preserve native and Wasm behavior. The original suite already covers the same module on Mid with checks disabled.

### What worked

Both collector groups passed 68 tests and both bindings groups passed two. Term movement and both type checks passed. `npm run -s gate -- test --here --base 4bb1148 --suites rtq/sources` then passed 23 and 22 with the single documented skip.

### What didn't work

`npm run -s gate -- test --here --base 4bb1148 --suites rtq/sources,rtq/collector,rtq/bindings,rtq/terms,typecheck/apps/js,typecheck/apps/workbench` reported `rtq/sources/checks-on on laptop: 22 passed, expected at least 23, 1 skipped`. The runner had no failing cases. Job 553938-j6 identifies the existing Mid skip.

### What I learned

One shared count for both modes was incorrect. The branch in the test predates this change.

### What was tricky to build

Both test processes ran to completion once the local requests were serialized. Keep the signatures of each mode explicit.

### What warrants a second pair of eyes

Review the unchanged native, Wasm and interpreter coverage. The checks-on skip is specific to the Mid regexp case.

### What should be done in the future

Read r5162 when its remote jobs finish before closing the stress task.

### Code review instructions

Compare the source suite definition against MID_SKIP and the receipts in sources/rtq-integrated.txt and sources/rtq-counts.txt.

### Technical details

The representation comparison landed in 82d5fd8. Remote checkpoint r5162 selected the run, backend, JS and Wasm workspaces, type checks and stress/js-gc. Its tree predates the new language frontend implementations.

## Step 8. Verify the runtime boundary under collection

The implementation is merged. This entry records the final scoped review on the integrated code at 5490a1b and distinguishes the older distributed results.

### Prompt Context

Complete consolidation and keep the implementation record with the ticket.

### What I did

Compare the marked live reference and the unmarked control in the representation experiment. Review the collector hooks and the separate Elixir runtime.

### Why

Confirm that the boundary still works after the native instance and tail-transfer work.

### What worked

The term probe passed. Bindings passed twice per mode, collector tests passed 68 per mode, and source tests passed 23 and 22 with one deliberate skip. r5162 completed 656 items including 126 GC stress tests per host.

### What didn't work

The first job limit interrupted js/link, rtq/sources and rtq/collector. The scheduler retried all three successfully. The separate r5385 checkpoint failed in test/apps/c, jvm/jtreg and jvm/openjdk. Its JS rows are individually green.

### What I learned

Separate suites report separate observations. The earlier two-host JS receipts predate the host move.

### What was tricky to build

An old timeout does not establish a failure of any individual outstanding case. r5572 tracks the full x64 JS suite on the merged implementation.

### What warrants a second pair of eyes

A new runtime must identify references across allocating calls. Keep term layouts local until another runtime needs the same representation.

### What should be done in the future

Record the outstanding distributed outcomes in CTK-ROADMAP-001.

### Code review instructions

Read the integration review at commit 0c16328 alongside the new handoffs.txt and public-api.txt receipts in the roadmap sources.

### Technical details

Local test requests with base 1aa481b passed 73/73 on dc4eb52a2fdb24f4 and 60/60 on 7ab023d98d833f0e. The parent diary records both selections.
