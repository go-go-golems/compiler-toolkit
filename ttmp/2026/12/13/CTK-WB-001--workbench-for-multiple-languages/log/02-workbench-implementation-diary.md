---
Title: Workbench implementation diary
Ticket: CTK-WB-001
Status: active
Topics:
    - tooling
    - js
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/workbench/build/smoke.ts
      Note: Browser workflows
    - Path: repo://apps/workbench/src/js/compiler.ts
      Note: Source mapping, verification and host artifact
    - Path: repo://packages/workbench/src/page/app.ts
      Note: Worker lifecycle and invalidation
    - Path: repo://packages/workbench/src/trace.ts
      Note: Shared toolkit trace and printer
ExternalSources: []
Summary: The C and JS workbenches share toolkit traces and execution controls.
LastUpdated: 2026-12-13T10:47:15.147295405-05:00
WhatFor: Track worker, shell and browser changes for CTK-WB-001.
WhenToUse: Resume implementation after the API grammar is available.
---

# Workbench implementation diary

## 2026-12-13 — JavaScript in the existing shell

### Request

> Ok, then start the 3 tickets for now, and we'll see where we are once we are finished. You can use agents if you think it can be parallelized

I own CTK-WB-001 in this parallel effort, starting at `39f7e27`. I changed neither the JS compiler nor the comparison worktree. The coordinator owns the root lockfile and combined checkpoint. No commits made.

### Findings and choices

- The workbench already carries the dock, project overlays, editor, Blob workers, transport and CSP from the previous experiments. The direct alternative of copying the earlier site DSL would couple the new frontend to a second dock and lifecycle. I used ordinary dock views and the existing worker client. The new Diagnostics panel links located problems directly to Source. Per-instruction notes put compiler-resolved signatures and highlights in Output. Both worked with ordinary functions. No need for a reactive cell or fragment system here.
- A Node probe of `@go-go-golems/ctk-js/browser` under `--conditions=ctk-source` showed `main@0` as an Ign origin and a sparse offset map on each function. Wrapping the result module of translation in `tk.stage` produced trace steps for both `main` and `twice`. The compiler worker now resolves positions per function and file, carrying the last marked position within each function. An unmapped instruction gets no link. The module API reports some errors without a filename. We keep the error and avoid guessing the offending file.
- A standalone JS page reuses the shell, works from a file and avoids requiring the C cache. Packing one JS worker bundle and creating independent workers from it avoids shipping two copies of the compiler. Run clones the bytecode, translates into a fresh host or creates a module session. Stop terminates only the runner. These pages assume trusted programs.
- The common printer, tracer and provenance lookup moved to `@go-go-golems/ctk-workbench/trace`. Elixir also consumes the printer. The C page supplies its own settings, template and blank-project defaults and keeps existing IndexedDB overlays. A separate database and layout namespace isolate JS. The shell now asks the runner which target to execute. C continues to request Wasm even when looking at assembly.
- Pinning retains only one snapshot. The previous alternative of retaining a full prior compilation would keep large C traces alive. The comparison uses the existing line diff. Selection and late replies are tied to the compiler graph. The JS source mode control chooses function-body, script or module compilation. Help on bytecode instructions uses real operand and implicit accumulator information from the compiler worker.

### Verification

The first unprivileged `npm run gate -- plan test --base 39f7e27` failed while snapshotting. The relevant error was `error: unable to create temporary file: Read-only file system` followed by `fatal: updating files failed`. The approved rerun produced the workbench test and typecheck plan.

- `npm run gate -- test --base 39f7e27 --here --suites test/packages/workbench,typecheck/apps/workbench` passed on `ce3ac5b1284584f3` and `d9e371fa48c2a45d` during the split. See [first run](../sources/local-first.log) and [JS run](../sources/local-js.log).
- `npm run gate -- link ttmp/2026/12/13/CTK-WB-001--workbench-for-multiple-languages/gate` links the JS adapter suite and the coordinator's Chromium suites for this checkout.
- `npm run gate -- test --base 39f7e27 --here --suites task/workbench-js,test/packages/workbench,typecheck/apps/workbench,typecheck/packages/workbench` passed on `9a04546cbecf09ce`. Four JS tests, 14 shell tests in each mode and both type checks passed. [Local gate output](../sources/local-adapter.log).
- The initial browser smoke reached Stop and stalled on navigation to the same URL and hash. The test now visits `about:blank` first so Chromium performs a fresh page load. The coordinator's `browser/js` suite then passed on `2bd5168a7150c7bd`. Later smoke additions check compiler cancellation, saving source mode, resetting a C project and running while viewing assembly.

### Later

- CTK-API-001 owns the shared parameter and documentation grammar. Use it for generated controls and docs after it exists. Today's mode control and instruction annotations are direct integrations.
- Browser TJS work needs a portable RTQ source pack and separation of Node recording from profile reading. Current JS execution uses Ign only.
- An Elixir panel can follow when a second use for the current direct view functions is known.

## 2026-12-13 — Combined validation

- The [combined test request r4866](../../CTK-ARCH-001--architecture-experiments/sources/combined.txt) passed on `4bdeec55372c13b7` with 20 app tests and 14 shell tests in both modes, alongside the two workbench type checks. Updated `.gate.d/10-suites-packages.ts` to use those observed minima. The four JS tests now run in the ordinary app suite. `npm run gate -- unlink 51-workbench.local.ts` removed the temporary JS-only suite link.
- The coordinator's first `npm run gate -- test --base 39f7e27 --here --suites browser/c` attempt reported `could not be run: killed by SIGTERM (3 attempts)` during concurrent local requests. [Gate report](../../CTK-ARCH-001--architecture-experiments/sources/browserC1.txt). We serialized the local reruns.
- `git diff --check -- apps/workbench packages/workbench .gate.d/10-suites-packages.ts` reported no whitespace errors. `docmgr doctor --ticket CTK-WB-001` reported all checks passed.

### Final Chromium evidence

The coordinator ran `browser/js` on tree `b9a916111074becc` and `browser/c` on `908a10cf916ad81d`. Both exercised HTTP and file URLs. The local gate script declares the Chromium and download dependency as unenforced. Sizes and memory are observations, without acceptance thresholds.

| Page | HTML size | Largest renderer peak RSS via HTTP | Largest renderer peak RSS from disk |
| --- | ---: | ---: | ---: |
| [JavaScript](../sources/browser-js.log) | 332,397 bytes | 159 MiB | 159 MiB |
| [C](../sources/browser-c.log) | 6,063 KiB standard, 19,678 KiB full, 1,548 KiB core | 1,643 MiB | 2,096 MiB |

Chromium reports high-water memory per renderer. These are the largest readings during the complete workflows, including SQLite and Doom for C. They do not measure the incremental cost of one pinned snapshot.

JavaScript checked both 42 results, source lookup, instruction signatures, Ign lineage, pin and diff, stale selection clearing, changing parse mode, syntax diagnostics, cancellation, stopping an infinite loop, and reloading an edit. C verified the existing examples, SQLite, Doom, profiling, running while viewing assembly, project reset and persistence. All checks passed. The original four tasks are checked for this integration. The ticket stays active for the later CTK-API-001 generated controls.

## Combined checkpoint

After updating the planner fixture the coordinator's [r4894](../../CTK-ARCH-001--architecture-experiments/sources/checkpoint2.txt) confirmed 20 app and 14 shell tests in each mode and both typechecks. The first attempt and fix are in the [roadmap diary](../../CTK-ROADMAP-001--composable-compilers-and-elixir/log/01-roadmap-diary.md#step-3-first-parallel-implementation).


## Follow-up. Inspect the JS path to RV32

> how can i use the workbench to see how JS makes it through the various IRs and optimization passes all the way to native code? (say, riscv32). is that something we can do /

The page exposes bytecode and Ign. I am checking whether the existing frontend, optimizer, shared tracer and RV32 emitter can produce a single trace for Twice, outside the browser. This is a ticket experiment at `39f7e27`. No emulator or hardware is involved.


### Result

I linked `gate/52-js-rv32.ts` with `npm run -s gate -- link ttmp/2026/12/13/CTK-WB-001--workbench-for-multiple-languages/gate/52-js-rv32.ts`. The first `npm run -s gate -- test --here --base 39f7e27 --suites task/js-rv32` [failed](../sources/rv32-1.txt) with `TypeError: Cannot read properties of undefined (reading 'instrs')`. The bytecode map key is not the display id. Looking up the function by its `id` fixed it. The [second run](../sources/rv32-2.txt) passed on `4f826da196b51d23`. I removed the local link with `npm run -s gate -- unlink 52-js-rv32.local.ts`.

The [probe](../scripts/01-js-rv32.mjs) reads the existing Twice project, records a trusted profile, lowers the whole program, traces the direct entry via the shared workbench Tracer and calls `compileRv32Mid` with SSA verification. The resulting 756,604-byte image contains 269 emitted functions. I piped the successful job log through [the HTML formatter](../scripts/02-read-trace.py) to make the [read-only walkthrough](../sources/twice-rv32.html). Its 15 snapshots each contain a highlighted addition. The title `user` comes from the instrumented pass name. No production or compiler changes. No commit. Browser compilation would still need the runtime sources and profile support, or import of offline captures.

## Step 2. Generate the settings and compare a hot call in the worker

The initial multi-language workbench predated the parameter builder. With `1bbcbdd` and `3d121ea` available, it can now expose the real JS optimizer. This step also exercises the ability to change a parameter without repeating all previous compiler stages.

### Prompt Context

See [the implementation request](../../CTK-ROADMAP-001--composable-compilers-and-elixir/log/01-roadmap-diary.md#step-4-restart-the-implementation-on-the-merged-compiler). The aim here is to make artifact ownership explicit while preserving every supported input path.

### What I did

Added the source-mode choice and optimizer descriptors at bundle time. Added resolved line help to the shared printer and follow panel. Serialized validated settings and help in capture format 2. The adapter retains the previous program, Ign graph and summary only for the same entry, mode, text and trace selection. A profile requires an explicit request. A new TJS trace runs after binding the current settings. Added the documented hot-call example.

### Why

The browser should not need a copy of the compiler in the page just to render labels. TJS before each pass is also where a user can observe which call survived.

### What worked

The preliminary run with staged data passed 42 workbench tests per mode. Chromium subsequently exercised the generated controls, profile reuse, cold-code policy and operation help from both a file and an HTTP server.

### What didn't work

`npm run -s gate -- test --here --base 3d121ea --suites typecheck/apps/workbench,typecheck/packages/workbench,test/apps/workbench` first reported `no x64 host has data:wasi-libc-wasi-sdk-34, data:sqlite-3.54.1, data:doom-e257a09-freedoom-0.13.0`. Used `CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data`. The first Chromium check reported `FAIL served: generated controls reuse feedback, omit the disabled pass and display operation help` and the same failure for file. Twice executes once, below HOT. Switched to a separate workload. `CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- test --here --base 3d121ea --suites test/apps/workbench,typecheck/apps/workbench,typecheck/packages/workbench,browser/js` then failed at `assert.ok(variant.some(s => s.stage === 'tjs.inline' && !s.changed))`.

### What I learned

Even a rejected inline can remove a temporary resume state. Inspect the actual call in the post-pass snapshot. Inlining and simplification share a pass.

### What was tricky to build

The graph's instrument wraps the first snapshot as optimized. The presentation names that initial snapshot speculate. The linker output can be removed from the graph before Mid changes it. Only target legalization then needs a clone.

### What warrants a second pair of eyes

Review the options retained by the project and the fields accepted by decodeCapture. Training is a transient opt-in. Executable bytecode and native payloads remain outside JSON.

### What should be done in the future

Check both real call forms and the follow-up gate after changing the expectation.

### Code review instructions

Open Inline a hot call in Settings. Profile, pin the inliner output in sum, then change the budget to zero and profile again. Check the call and the reuse profile stage.

### Technical details

See sources/wb-graph.txt, wb-graph-data.txt and wb-choices.txt. Existing workbench guidance and the catalog index link the exercise.

## Step 3. Compare the hot call and its generic continuation separately

Committed worker and page integration as `513f672`. The inliner can leave the generic fallback call intact.

### Prompt Context

See [the implementation request](../../CTK-ROADMAP-001--composable-compilers-and-elixir/log/01-roadmap-diary.md#step-4-restart-the-implementation-on-the-merged-compiler). The aim here is to make artifact ownership explicit while preserving every supported input path.

### What I did

Changed the example and the regression to follow the direct call that carries the hot marker. Added a focused gate suite, checked the two worker requests and refreshed the browser verdict.

### Why

Following either direct call indiscriminately makes the default and restricted pipelines appear identical.

### What worked

[The final workbench gate](../sources/wb-final.txt) passed all 31 selected items. The shared package passed 28 cases and the application passed 44, each with checks off and on. Both type checks and Chromium's served and file sessions passed.

### What didn't work

`CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- test --here --base 3d121ea --suites test/apps/workbench,typecheck/apps/workbench,typecheck/packages/workbench` failed at `assert.ok(!callsTwice(afterInline(base)))`. I had included a generic call. The next [focused check](../sources/wb-hot.txt) passed all three trace checks in each mode and had a separate type error in the first STD test. That error is fixed and documented in CTK-STD-001 Step 2.

### What I learned

The profile identifies an eligible call site. The same source call can also be present in a different region that implements recovery.

### What was tricky to build

The test must select the snapshot before an unchanged pass if the pass emitted no new snapshot.

### What warrants a second pair of eyes

Profile once should be explicit on each request. Verify a source edit drops the earlier function and any cached target results.

### What should be done in the future

Keep the three review branches separate from later shared SSA work.

### Code review instructions

Start with hot-call/README.md, then follow test/pipeline.test.ts through compiler.ts and pipeline.ts.

### Technical details

The final local run also exercised the toolkit's new SSA policy in the working tree. Run the isolated branch checkpoint before merge.

### Independent branch verification

The [isolated gate](../sources/wb-isolated.txt) on the exact head `9fbd6b1` passed all 31 items including Chromium, with 28 shared and 44 application tests per mode. [PR #94](https://github.com/go-go-golems/compiler-toolkit/pull/94) records this separate run. Published *Following a JavaScript call through two optimizer configurations* to go-go-parc and verified `e541449`.
