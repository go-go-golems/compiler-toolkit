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
RelatedFiles: []
ExternalSources: []
Summary: "Give compilers one Mid program artifact and move common execution services out of the Wasm frontend."
LastUpdated: 2026-12-13T10:32:21.87305418-05:00
WhatFor: "Give compilers one Mid program artifact and move common execution services out of the Wasm frontend."
WhenToUse: "Resume the design and trace decisions to the source snapshot."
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
