---
Title: Design diary
Ticket: CTK-MID-001
Status: active
Topics:
    - backend
    - tooling
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://packages/mid/src/program.ts
      Note: Shared declarations and aliases
    - Path: repo://packages/run/README.md
      Note: Execution entry points and optimization ownership
    - Path: repo://packages/run/test/run.test.ts
      Note: Command and instance semantics
ExternalSources: []
Summary: Give compilers one Mid program artifact and move common execution services out of the Wasm frontend.
LastUpdated: 2026-12-13T10:32:21.87305418-05:00
WhatFor: Give compilers one Mid program artifact and move common execution services out of the Wasm frontend.
WhenToUse: Resume the design and trace decisions to the source snapshot.
---

# Design diary

## Step 1 — Establish the initial scope

Give compilers one Mid program artifact and move common execution services out of the Wasm frontend. Follow one imported function and one exported function from RuntimeModule.finish through removeDeadFunctions and compileNative.

### Prompt context

> Ok, create the tickets, and then create a design doc for each ticket. Start with a top-level parent ticket that contains a detailed ROADMAP.md so that we have a full context file to refer to, especially as we flesh out the tickets after a compaction.

This ticket owns item 7 in the [parent roadmap](../../CTK-ROADMAP-001--composable-compilers-and-elixir/ROADMAP.md). The request covers design and planning.

### Evidence and decisions

I reviewed `apps/wasm/src/runtime.ts`, `apps/wasm/src/run/native.ts`, `apps/js/src/rtq/lib.ts` at `39f7e27` and wrote the [design](../design-doc/01-building-and-running-mid-programs-across-frontends.md). Check index consistency after renumbering, host isolation and browser-safe imports across C, Wasm, JS, QuickJS and tooling.

### Remaining work

No implementation, compiler gate or commit yet. The [task list](../tasks.md) tracks the work. See the [parent diary](../../CTK-ROADMAP-001--composable-compilers-and-elixir/log/01-roadmap-diary.md) for workspace setup and validation.

## Step 2. Unify declarations and test renumbering with two frontends

The implementation starts at `f249808`. The merged compiler already paired a module description with executable SSA in the Wasm runtime. A JS image had its own builder and conflict between two meanings of module. C produced the same sections separately.

### Prompt Context

See [the implementation request](../../CTK-ROADMAP-001--composable-compilers-and-elixir/log/01-roadmap-diary.md#step-4-restart-the-implementation-on-the-merged-compiler). The aim here is to make artifact ownership explicit while preserving every supported input path.

### What I did

Moved MidProgram into packages/mid. Added the declaration builder, function signature interning and describeModule. C retains its symbol indices and table base. JS runtime builtins supply Rt, a subclass of MidControl. The CLI, workbench, stream compiler, tests and benchmarks now use module, runtime and feedback explicitly.

### Why

An import consumes a function index without creating a body. Reconstructing the description in each frontend left the consumer responsible for two ranges of indices.

### What worked

The new import, unused function, direct callee, table-only identity and exported caller retained the result 42 after removal and serialization, in both check modes. In an isolated worktree at `1aa481b`, `npm run -s gate -- test --here --base 1aa481b^1 --suites task/program-js` passed 35 tests in each mode.

### What didn't work

`npm run -s gate -- test --here --base f249808 --suites typecheck/packages/mid,typecheck/apps/c,typecheck/apps/js,typecheck/apps/workbench,typecheck/apps/wasm,typecheck/tools/bench-js` exposed `error TS2724: '"../runtime.ts"' has no exported member named 'Compiled'. Did you mean 'compile'?` and `test/rtq-harness.ts(228,30): error TS2339: Property 'sig' does not exist on type 'WasmModule'.` Updated the imports and retained the runtime separately in the probe harness.

`npm run -s gate -- test --here --base f249808 --suites typecheck/packages/mid,typecheck/apps/js,test/packages/mid,task/program-c,task/program-js` passed 24 of 26 items. The native read failed with `ctk-js: heap verifier: broken rule 4 at address 9288` and `wasm trap: unreachable`. The C job was interrupted and retried, then reported `Error: no wasi-libc-wasi-sdk-34 in /home/manuel/code/wesen/go-go-golems/_third_party/wasi-libc-wasi-sdk-34`. Added the WASI_LIBC data declaration, pointed the gate at staged data, and investigated the SSA change under CTK-STD-001.

### What I learned

A matching JS profile describes feedback sites. A Mid profile describes counters stored at runtime. Both can be attached to a single program.

### What was tricky to build

The streaming compiler asks for a description before emitting all its bodies. Finalization still checks the names supplied by the emitter. C uses internal names and debug names that can differ for duplicate statics.

### What warrants a second pair of eyes

Review dead function removal with both the JS image and C's null table slot, and review the type assigned to a pointer at the ABI boundary.

### What should be done in the future

Move instantiation, the WASI host, the native tools and sources to the execution workspace.

### Code review instructions

Read packages/mid/README.md and the new test in opt.test.ts first. Compare apps/c/src/lower/program.ts and apps/js/src/rtq/lib.ts next.

### Technical details

The gate files and both red and green snapshots live in this ticket. The executable probe for the SSA failure is in packages/toolkit/test/blocks.test.ts.

The combined verification with the SSA repair (`328a7b1`) passed all 43 items. After interning pointer signatures by their external representation, `mid-final-declarations.txt` records 29 further passing items. Both check modes ran all 91 Mid tests. All seven typechecks passed.

## Step 3. Separate translation, linking, instance state and command execution

Construction landed in `32d68ef`. The next step was to remove the need to import the Wasm compiler in order to execute a JS or C artifact. The old native compiler accepted two kinds of input. The caller that owns Wasm translation now makes the exception assumption.

### Prompt Context

See [the implementation request](../../CTK-ROADMAP-001--composable-compilers-and-elixir/log/01-roadmap-diary.md#step-4-restart-the-implementation-on-the-merged-compiler). The aim here is to make artifact ownership explicit while preserving every supported input path.

### What I did

Created @go-go-golems/ctk-run with separate interpreter, web, WASI, profile and native entry points. Moved host sources, compiler and linker invocation and process management with it. Unified WebAssembly command execution between C and JS. Migrated QJS cache keys, Doom, the native compiler script, worker imports, C and JS tests, benchmark tooling, workspace manifests and npm lockfile. Removed the old runner exports from apps/wasm.

### Why

The frontend is the only layer that can choose translation assumptions for Wasm bytes. The target emitter should operate on a prepared program. The JS whole-program cache retains an optimized copy, C chooses optimization during compilation and the benchmark driver measures optimization explicitly.

### What worked

`npm install --offline --ignore-scripts --no-audit --no-fund` added the local workspace. The source-condition import probe returned `function` for instantiate. The eight initial workspace typechecks passed. `CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- test --here --base 32d68ef --suites test/packages/run,typecheck/packages/run,task/program-c,task/program-js,test/tools/gate` passed five items including three runner tests, 33 C and 35 JS cases per mode. The event did not initially select the gate's own tests. Regenerated the fixture with `npm run -w tools/gate plans:update` after unlinking the ticket suites, checked the input changes and ran the gate's tests in the next snapshot.

### What didn't work

`CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- test --here --base 32d68ef --suites test/tools/gate,test/apps/wasm,test/packages/run,typecheck/packages/run,typecheck/packages/backend,typecheck/apps/wasm,typecheck/apps/c,typecheck/apps/js,typecheck/apps/qjs,typecheck/apps/workbench,typecheck/tools/bench,typecheck/tools/bench-js` passed nine typechecks and the planner tests but failed the Wasm suite with `Error: no spec test data in /tmp/ctk-arch-workbench-data/wasm-spectest-wazero-1.9.0/v1: run \`npm run spec:fetch -w apps/wasm\` (or set CTK_SPEC_DIR)`. The v2 directory was missing too. `CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run spec:fetch -w apps/wasm` verified the pinned SHA-256 and installed 3,103 v1 and 6,052 v2 files.

### What I learned

The C real-world runner and JS engines had separate implementations of WASI through the host's WebAssembly API. Both use the same runner now. The output helper also serves the C RV32 host. Native builds and Wasm generation use distinct clones because both target pipelines edit their input.

### What was tricky to build

Node's Latin-1 conversion preserves bytes in the range 128–159. The web platform's decoder for that encoding maps through Windows-1252. A byte test covers 128 and a UTF-8 code point split across two vectors. Profile counters and instance globals test the two different lifetime rules.

### What warrants a second pair of eyes

Review importsThrow in apps/c/realworld/run.ts, tools/bench/kernels.ts and apps/wasm/test/imports-throw.test.ts. Review which files the gate assigns to each suite in tools/gate/test/fixtures/plans.json.

### What should be done in the future

Verify the final workbench smoke, repeated build footprint, and distributed native suites.

### Code review instructions

Read packages/run/README.md and test/run.test.ts. Then inspect apps/js/src/engines.ts, packages/backend/src/wasm/pipeline.ts and packages/run/src/run/native.ts. The C sources were relocated with their headers.

### Technical details

`CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- test --here --base 32d68ef --suites test/tools/gate,test/apps/wasm,test/packages/run,typecheck/packages/run,typecheck/packages/backend,typecheck/apps/wasm,typecheck/apps/c,typecheck/apps/js,typecheck/apps/qjs,typecheck/apps/workbench,typecheck/tools/bench,typecheck/tools/bench-js,test/packages/backend,test/apps/workbench` is the expanded local verification. The browser and memory experiment is in scripts/01-hosts.mjs. The original bundle resolved 67 inputs for /web and 68 for /interp. The profiler now takes its reader from the existing Mid profile subpath.

The Chromium workbench smoke passed for both served and file pages. The browser input audit (`usage-before.jsonl` and `usage-after.jsonl`) found that importing readProfile through @go-go-golems/ctk-mid/profile reduced /web's input count from 67 to 4, saving one byte of minified output. The workbench worker used four inputs and 18,201 bytes. No frontend or native execution source entered the audited graphs. The repeated Wasm, native, native and Wasm requests all printed 42. The post-GC heap went from 408,296,880 to 414,045,760 bytes, while the process high-water mark reached 902,704 KiB. This measures one source in one process and cannot establish long-term retention.

### Verification after commit

Commit `4bb1148` contains the execution split. The expanded repeat in `sources/mid-hosts-final.txt` passed 134 of 134 items in 8:45, including 290 Wasm, 29 backend, three runner and 44 workbench cases per mode. `sources/mid-profile.txt` records the focused 11-item pass including the host experiment after the profile import change. I committed the technical report to go-go-parc as `8f71528` and checked the remote main hash. The distributed checkpoint `npm run -s gate -- checkpoint --base 38fb680 --no-supersede` is running as `r5095`. Keep the cross-host task open pending that verdict.

## Step 4. Discover native tail entries from selected Mid instructions

The [Scheme experiment](../../CTK-SCHEME-001--research-a-scheme-frontend-for-compiler-toolkit/index.md) exposed an error in the native calling convention for programs built directly with Mid. A call that should have returned 104 produced 4. When the callee was private, a new focused test crashed the execution host instead. The repair belongs in the native backends because every frontend can construct this IR without Wasm source.

### Prompt Context

See the Scheme ticket diary for the request to investigate a port. See the implementation request in the roadmap diary Step 4 for the shared program and execution work. Commit `1463e2a` preserves the initial failing Scheme run and a diagnostic control.

### What I did

Read the direct and indirect tail lowering in both selectors, module descriptors and the streaming entry point. Wrote `packages/run/test/tail.test.ts` with an ordinary caller, a forwarding function and a private target. Added `packages/backend/src/common/entries.ts` to record the callers requiring wrappers, each referenced target and each adapter symbol while selecting the actual instructions. The finalizer merges exports, start function and initializer references. Both assemblers and the module descriptor consume the same entry set.

### Why

A frontend that builds Mid directly supplies empty decoded code bodies. Reading those bodies for return_call was sufficient only for some Wasm translations. Fabricating a second body with marker instructions would make each frontend maintain two sources of truth. The selection hooks cover x64, streamed x64 and AArch64 without retaining IR between streaming batches.

### What worked

`npm run -s gate -- test --here --base 2cd0b0f --suites test/packages/run,typecheck/packages/run,test/packages/backend,typecheck/packages/backend` passed 24 items with the initial direct regression. After adding the indirect table case, `npm run -s gate -- test --here --base 2cd0b0f --suites test/packages/run,typecheck/packages/run` passed five items, with five execution tests per mode. Both direct and indirect cases return 0x68 on native x64 and streamed x64. The caller's addition now runs.

### What didn't work

Before the repair `npm run -s gate -- test --here --base 2cd0b0f --suites test/packages/run,typecheck/packages/run` failed in both modes. Job `726fc1-j2` recorded `signal: 'SIGSEGV'` and `Command failed: /home/manuel/.cache/ctk-gate/gated/jobs/726fc1-j2/tmp/ctk-tail-dHaTDA/ctkw-host` for checks off. The Scheme baseline had mismatched Guile on 7 of 16 inputs. Adding only the two decoded tail markers restored 16 of 16 on that diagnostic tree.

### What I learned

A host entry can drain a pending transfer even when an internal caller's continuation is missing. An exported target can mask the need to register an internal entry. The combination of a private target and an ordinary caller with observable work exposes both omissions.

### What was tricky to build

The x64 stream emits a function before all functions have arrived. Its own selected tail operations determine whether it needs a wrapper at that point. Array entries and the complete descriptor can be emitted later after the final initializers arrive.

### What warrants a second pair of eyes

Review tail imports and indirect signature selection on AArch64. Local native execution covers x64. The old checkpoint r5095 predates this repair.

### What should be done in the future

Repeat the Scheme differential and queue the cross-host checks after removing the local experiment links. Track that result separately from the earlier checkpoint.

### Code review instructions

Read `common/entries.ts` with both `select.ts` changes. Then follow the finish calls through `x64/module.ts` and `a64/module.ts`. Inspect the red, repaired and indirect logs in `sources/mid-tail-*.txt`.

### Technical details

The normal compiler and the stream each create a fresh NativeEntries. It retains numbers and signatures, never pointers to source functions. A module initializer still comes from the module description. An executable ref.func comes from the selector.

### Verification after the repair

The isolated PR is based on `047cf46`. It includes the direct and indirect tail regression from `94542b6`. The minimum in each mode is now five in packages/run as measured in [the two-mode test](../sources/mid-tail-both.txt). The obsolete local function `edgesOf` was deleted here because its last use was replaced by shared liveness. This keeps the unused declaration out of the shared PR as well as the later eBPF tree. The integrated branch also verified 16 Scheme calls per lowering against Guile on x64 after this repair.

Commit `94542b6` is the native change. The Scheme checkpoint preserved in `26ab355` reran both strategies against Guile on x64 with checks off and on. All sixteen results now agree in each strategy. The closed group also agrees in Wasm. See [the strict checkpoint](../../CTK-SCHEME-001--research-a-scheme-frontend-for-compiler-toolkit/sources/checkpoint.txt). The older distributed request r5095 excludes the repair. The integrated request recorded in [RTQ sources](../../CTK-RTQ-001--runtime-language-separation/sources/rtq-native-checkpoint.txt) includes both architecture jobs for packages/run.

## Step 5. Decode the remaining WASI test output

The comparison in the loop covering two execution clients still used the earlier text contract. Both now return bytes.

### Prompt Context

Continue post-merge validation of the runtime cutover.

### What I did

Used outputText with the same latin1 policy as the neighboring tests. Extended the ticket’s C group by the five tests in wasi-fs.test.ts.

### Why

The reference describes printed text. A strict equality comparison between a Uint8Array and a string cannot validate that output.

### What worked

`CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- test --here --base 1a6f87b --suites task/program-c,test/tools/gate,typecheck/tools/gate` passed all 31 items. The C subset passed 38 per checks mode.

### What didn't work

`npm run -s gate -- log r5385 test/apps/c@x64` showed `the in-memory file system refuses paths that leave it (interpreter and RV32 emulator): Expected values to be strictly equal:` for both modes. r5095 also flagged it.

### What I learned

One loop called multiple execution engines via a local variable, which made the missed conversion less apparent.

### What was tricky to build

Preserve the error expectations and directory assertions while decoding only at the observation site.

### What warrants a second pair of eyes

The change concerns the test consumer. Runtime checks are unchanged.

### What should be done in the future

Check the broader result in r5544 for any other stale callers.

### Code review instructions

Compare apps/c/test/wasi-fs.test.ts with the adjacent native assertion. The local receipt is sources/mid-wasi-repair.txt.

### Technical details

This validation repair shares a PR with the JVM worker fix in `2214ba4`.

## Step 6. Exercise program construction from three clients

The implementation is merged. This entry records the final scoped review on the integrated code at 5490a1b and distinguishes the older distributed results.

### Prompt Context

Complete consolidation and keep the implementation record with the ticket.

### What I did

Follow the prepared Mid program into the runtime, the browser and the native host. The C client and JS client exercise separate entry points.

### Why

Confirm that the boundary still works after the native instance and tail-transfer work.

### What worked

Mid passed 93 cases per mode, run passed five, and task/hosts succeeded. The program clients passed 38 C and 35 JS cases per mode.

### What didn't work

The first job limit interrupted js/link, rtq/sources and rtq/collector. The scheduler retried all three successfully. The separate r5385 checkpoint failed in test/apps/c, jvm/jtreg and jvm/openjdk. Its JS rows are individually green.

### What I learned

Separate suites report separate observations. The earlier two-host JS receipts predate the host move.

### What was tricky to build

An old timeout does not establish a failure of any individual outstanding case. r5572 tracks the full x64 JS suite on the merged implementation.

### What warrants a second pair of eyes

When changing the host protocol, compare traps and repeated calls in addition to returned scalars.

### What should be done in the future

Record the outstanding distributed outcomes in CTK-ROADMAP-001.

### Code review instructions

Read the integration review at commit 0c16328 alongside the new handoffs.txt and public-api.txt receipts in the roadmap sources.

### Technical details

Local test requests with base 1aa481b passed 73/73 on dc4eb52a2fdb24f4 and 60/60 on 7ab023d98d833f0e. The parent diary records both selections.
