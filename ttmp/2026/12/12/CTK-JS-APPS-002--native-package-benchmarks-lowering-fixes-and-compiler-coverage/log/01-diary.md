---
Title: Diary
Ticket: CTK-JS-APPS-002
Status: active
Topics:
    - testing
    - tooling
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Follow up the four package probes at 027b2b3.
LastUpdated: 2026-12-12T23:01:17.158547217-05:00
WhatFor: Measure independent renderers and investigate language coverage.
WhenToUse: Replaying the application experiments.
---

# Diary

## Step 1 — Set the scope and prepare the workloads

I started on the existing package branch at `027b2b3`. A new ticket separates the original compatibility results from implementation and measurement.

### Prompt Context

**User requests, verbatim**

> Ok, do all 4

> Can we compile ourselves, btw?

The four items refer to the preceding recommendations for Mustache, Preact, Markdown-it and TypeScript. I interpret the additional question as asking which parts of the compiler we can already execute on CTK itself.

### What I did

Read the original receipts, the benchmark driver, the frontend, native lowering, runtime entry point and class helper. Created the design and four tasks using docmgr.

### Why

A successful host execution does not guarantee a native program can run. The workload source and backend used for each result matter.

### What worked

The previous ticket's isolated install and all five bundles were still present. `tools/bench-js` already has a native source build, a startup control and a checksummed timing protocol.

### What didn't work

No new run failed during planning. The original imported Preact listing omits the mapped arguments operation. Use the source path for the benchmark.

### What I learned

The source and V8 entry points can reach different programs even on exactly the same JavaScript.

### What was tricky to build

The benchmark's default PGO path trains on V8 listings. Use the same frontend for training and code generation.

### What warrants a second pair of eyes

Review checksum equality and benchmark input sizes before comparing ratios.

### What should be done in the future

Keep the ordinary application probe as an independent check of the measured workload.

### Code review instructions

Start with design document 01. Review the results together with the CTK-JS-APPS-001 inputs.

### Technical details

Commands run from the repository root. `T` names this ticket, `S=$T/scripts`, `P` is the preceding ticket's scripts directory. `W=$S/work` is ignored.

## Step 2 — Benchmark the Mustache workload

Measured Mustache against Node with a separate training input. The same driver structure will exercise Preact.

### Prompt Context

See Step 1.

### What I did

Bundled the application with the first ticket's pinned packages. The temporary patch adds two workload rows and chooses source compilation for PGO training and compilation. Ran `batch bash "$S/06-timing.sh" mustache apps002-mustache-1`.

### Why

The kernel input convention accepts a standalone bundle. This keeps the benchmark off the shared ladder and gives both native builds the same frontend.

### What worked

The esbuild stdin probe rendered 1. Job r4858 passed every checksum in three rounds on uu CPU 15. Startup-adjusted medians were 93.0 ms Node, 358 ms native and 326 ms PGO.

### What didn't work

The initial timing command failed with `gate: ssh to manuel@uu.local failed (exit 255): Bad local forwarding specification`. The generated socket name included the full ticket path. Retried with a 104-character socket path rooted at the worktree.

### What I learned

The PGO build took 3.50 times the Node execution time. Wall medians including startup were 123, 361 and 328 ms.

### What was tricky to build

The imported and source functions have different keys. Training must also use the source frontend.

### What warrants a second pair of eyes

Node and PGO startup controls were flagged noisy. The three workload cells had at most 1.36% spread.

### What should be done in the future

Exercise the independent Preact renderer with the same workload.

### Code review instructions

Inspect scripts 01–06 and `sources/apps002-mustache-1.md`. The JSON contains the per-round values.

### Technical details

N=200 and 200 rows match the existing React study. N=2 trains on the first parse and a cached render. Three rounds follow CTK-JS-048.

## Step 3 — Run Preact with a real zero-delay host queue

Mustache and the initial design landed at `11a071b`. The original Preact bundle now executes natively without a prefix or changes to its dependencies.

### Prompt Context

See Step 1.

### What I did

Added zero-delay scheduling to the standalone global object and GC-visible runtime state, drained by RunMain. Added one test with forced collections. Replayed the exact Preact receipt, then timed the catalogue.

### Why

A dummy function would lose callbacks. Positive-delay scheduling needs a separate host capability. The supported zero-delay subset suffices for the real scheduler fallback.

### What worked

`batch bash "$S/07-test.sh" --test-name-pattern zero-delay` passed. `batch bash "$S/08-replay.sh" preact` matched Node on the host and native for 54 functions. `batch bash "$S/06-timing.sh" preact-ssr apps002-preact-1` passed as r4861. Node, native, PGO medians after startup adjustment were 71.1, 331 and 311 ms.

### What didn't work

The original `uncaught ReferenceError: setTimeout is not defined` is gone. No new failures in this step.

### What I learned

The Preact and Mustache drivers produced the same total length and final hash, `2105490 533085786`. Preact's PGO runtime is 4.38 times Node's.

### What was tricky to build

Unlinking before invoking prevents the current job from being run again when the callback schedules work. The test checks both cancellation and nested insertion.

### What warrants a second pair of eyes

Review the explicit scope in apps/js/README.md. This is a finite zero-delay queue, with no waiting for future deadlines.

### What should be done in the future

Look into the native lowering of exception operands and classes.

### Code review instructions

Inspect `js.rtq`, `image.ts`, `builtins.ts` and `package-native.test.ts`. CPU and startup metadata are in the raw reports.

### Technical details

A failed source replay retains its stage and diagnostics in `work/sources`. Successful receipts are copied into the ticket.

## Step 4 — Make protected operations receive the handler inputs in time

Preact landed as `6e3adce`. The first Markdown-it blocker was a missing edge conversion. The next checkpoint isolates this repair from the base-class work.

### Prompt Context

See Step 1.

### What I did

Added a native test of two throws, then formed the handler edge before translating the protected operation. Its normal edge still uses the post-operation values.

### Why

The translator ends the block immediately after each protected operation. Native lowering may use the edge from inside the operation. Changing the production order fixes both the IR and the later lowering without a special case for increments.

### What worked

The regression now agrees with Node and verifies the heap at every collection. The Markdown-it host still matches and the compile now reaches a single refusal.

### What didn't work

`batch bash "$S/07-test.sh" --test-name-pattern handler` first failed with `Error: read: int32_to_float64 has no mid value` at whole.ts:1649. The same command passed after the fix. `batch bash "$S/08-replay.sh" markdown` then returned 1 with `f13@2 LdaConstant [0]: class_builder is not compiled yet`.

### What I learned

The edge has to be ready when the protected operation starts. An SSA check at its terminator alone cannot establish that.

### What was tricky to build

The failed call must observe 1.5, whereas the failed coercion observes the later 0.

### What warrants a second pair of eyes

The ordering relies on `translate.ts` emitting a protected operation and its catch terminator together.

### What should be done in the future

Implement the required base class subset.

### Code review instructions

See `whole.ts` region translation and the handler test.

### Technical details

The partial result is preserved in `sources/markdown.handler.json`.

## Step 5 — Implement native base classes

The exception fix landed as `1a75159`. The compiler now accepts all 297 functions of Markdown-it and emits a native executable.

### Prompt Context

See Step 1.

### What I did

Carried the class subset through the existing class-builder constant and IR. Implemented its native builder, class maps and construction protocol. Preserved strict method receivers. Checked host class features and a GC-stressed native class.

### Why

Using an ordinary constructor plus enumerable prototype assignments would change reflection and allow constructing a method.

### What worked

`node --conditions=ctk-source apps/js/src/cli.ts rtq check` passed. `batch bash "$S/07-test.sh" --test-name-pattern "base class"` passed. `batch npm run check -w apps/js` passed. `batch node --conditions=ctk-source --test --test-name-pattern class apps/js/test/language.test.ts` passed five cases.

### What didn't work

`batch bash "$S/08-replay.sh" markdown` now compiles without rejection. The executable printed `uncaught ReferenceError: Uint16Array is not defined` and exited zero. The runner caught the mismatch. The source search `for f in apps/js/src/{front/*.ts,source,program,listing,bytecodes,decode,verify}.ts` used a doubled suffix and reported `zsh:1: no matches found: apps/js/src/front/*.ts.ts`. Corrected the glob to `front/*`.

### What I learned

The entities package prepares two typed tables before starting the actual render.

### What was tricky to build

The constructor wrapper must receive new.target and pass a receiver environment to the source function. Methods need a non-constructible map.

### What warrants a second pair of eyes

Base methods use a positive eligibility test. Complex class definitions stay with the host builder.

### What should be done in the future

Study the typed tables separately. Measure compiler coverage first.

### Code review instructions

See `front/classes.ts`, `runtime/classes.rtq`, `builtins.ts` and the class test. `sources/markdown.classes.json` records the new limit.

### Technical details

An exploratory `batch bash "$S/09-run.sh" work/probe.mjs` successfully executed the bundled source compiler inside CTK. It compiled a two-function program. The 490,991-character bundle had one refusal, `new.target (at 363049)` in an accidentally imported host class helper.

## Step 6 — Rebuild the source frontend from within the host runtime

The native class work landed as `051e3e5`. The compiler can now run a complete JS frontend in its own host and compile that frontend again.

### Prompt Context

See Step 1.

### What I did

Separated the boolean branch check from bytecode verification. Ran `batch bash "$S/09-run.sh" 10-emit.mjs`, then `11-self.mjs` and `12-eligibility.mjs` through the same wrapper. Recorded the first native rejection for every affected function.

### Why

A small program would only show the compiler could start. The second generation must compile an independent package.

### What worked

TypeScript emitted 205,935 bytes from 200,307 input bytes. Both frontend generations translated 671 of 671 functions. The second compiled the 47-function Mustache program, which printed Node's text. `batch node --conditions=ctk-source --test apps/js/test/verify.test.ts` passed eight cases.

### What didn't work

The first trial refused new.target through a verifier-only dependency. The untyped native eligibility query still finds six class builders. Inspecting the corresponding class offsets identified four subclasses and two classes with getters.

### What I learned

The actual frontend has zero resumable functions.

### What was tricky to build

TypeScript preserves import suffixes. The esbuild loader parses the checked outputs as JS even though they retain .ts names. An ES2019 probe emitted a call to BigInt for `1n`. The function-parameter probe printed 42.

### What warrants a second pair of eyes

This uses esbuild and a host runtime. It establishes neither a standalone native bootstrap nor type checking.

### What should be done in the future

Prioritize inheritance and getters for a standalone frontend. Inspect typed views after those work.

### Code review instructions

Trace scripts 10–12. Compare `emission.json`, `self.json`, and `native-eligibility.json`.

### Technical details

The initial native query identified the common refusal. A second query recorded its addresses and class declarations.

## Step 7 — Distinguish native blockers from inactive library code

The hosted bootstrap landed as `97d2bae`. The next tickets address native execution.

### Prompt Context

See Step 1.

### What I did

Used an observing HostRuntime to count missing globals and method calls on the three inputs.

### Why

Node feature detection can select a different path from native. Count actual generator entries separately from resumable declarations.

### What worked

A minimal subclass observed Math and a second probe observed class A and generator g. `batch bash "$S/09-run.sh" 13-blockers.mjs` confirmed two Uint16Array reads in Markdown-it and one generator invocation in the TypeScript sample.

### What didn't work

An initial source search using `apps/js/src/{builtins,image,rtq/*.ts,ics}.ts` expanded the suffix twice and printed `zsh:1: no matches found: apps/js/src/rtq/*.ts.ts`. Corrected to `rtq/*`.

### What I learned

The six native frontend refusals are independent from the observed weak and typed storage requirements.

### What was tricky to build

The frontend compiled Mustache for the dynamic census. The TypeScript driver transpiled its original typed module.

### What warrants a second pair of eyes

The census is an observation of these inputs. Cold unsupported code can still prevent whole-program compilation.

### What should be done in the future

Continue the three native applications in separate tickets.

### Code review instructions

Read `sources/blockers.json` and compare the dataset sizes to the original probes.

### Technical details

The interpreter produces the expected text before the observer writes its results.
