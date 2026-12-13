---
Title: JS UI application readiness in PatchOS
Ticket: CTK-JS-ASYNC-001
Status: active
Topics:
    - js
    - backend
DocType: reference
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/src/browser.ts
      Note: Browser API shipped in PR 86
    - Path: repo://apps/js/src/runtime.ts
      Note: Host call path
    - Path: repo://apps/js/test/browser.test.ts
      Note: Bundle execution regression test
    - Path: repo://packages/backend/src/wasm/pipeline.ts
      Note: Optional Wasm instruction contributor table
ExternalSources: []
Summary: Current capabilities, outstanding work and acceptance walkthrough for trusted JSX windows.
LastUpdated: 2026-12-12T19:33:09.802106201-05:00
WhatFor: Separate CTK implementation from PatchOS integration and tooling.
WhenToUse: When choosing the next implementation milestone or testing an application.
---

# JS UI application readiness in PatchOS

## Scope

The target is a self-contained PatchOS application written as JSX function components. It can keep local React state, handle input, use granted services, survive a package save and restore, and expose its running code in the inspector. These applications run as trusted code in the desktop's React realm.

This inventory compares [PatchOS at 6ecc332](https://github.com/wesen/2026-12-13--pulse-ir/tree/6ecc33260492dace2b6a0a4ef8ad2da437fd3ed0/workbench) with [CTK after PR #86](https://github.com/go-go-golems/compiler-toolkit/pull/86). Paths beginning with `workbench/` belong to PatchOS. Only the compiler, runtime and observation work in section 2 belongs to this CTK ticket.

## What already works

| Layer | Evidence | Current boundary |
| --- | --- | --- |
| Authoring | `workbench/workstation/sdk.ts` exposes `app().react(window, jsx)`. App Studio can edit JSX. | One published component per mounted session. |
| Compilation | `workbench/workstation/jsx.ts` strips JSX in a worker and checks CTK refusals. | The current source generator refuses async functions. Handlers use Promise chains. |
| Program delivery | `workbench/bytecode.ts` encodes `ctk-js/1`. `runtime.ts` recompiles imported JSX for comparison. `desktop.ts` checks the bound executable on mount. | The instruction table comes from the pinned compiler. Rebuilding a package can be necessary when that changes. |
| Rendering | `workbench/workstation/ReactSession.tsx` translates to ign and exposes React and selected globals. `publish` provides a real React component. | React handles rendering and hooks. CTK executes component and handler functions in the host interpreter. |
| OS access | `os.call`, `os.watch`, `os.program` and `os.Scope` connect applications to services and resources. | Each call currently creates a new action root. Service grants do not isolate code sharing the React realm. |
| Lifecycle | A window owns an abort controller and watch cleanup functions. `main.tsx` has a per-window render error boundary. | A render boundary does not report every asynchronous handler failure. |
| Inspection | `ui.inspect` exposes the program, ign listing and call counts. `apps/Live.tsx` connects calls to functions and bytecode to JSX. Kernel records show senders and recipients. | Call counts measure invocations. There is no suspended activation to inspect yet. |

## Recommended delivery order

### 1. Adopt the merged browser interface in PatchOS

- [ ] Advance the submodule from `3d99208` to a revision containing `1769a75`. Link the private `@go-go-golems/ctk-js` workspace and resolve its dependencies in a clean install.
- [ ] Use `@go-go-golems/ctk-js/browser` in the compiler worker, bytecode reader and React session. In `workbench/pulse/src/ctk.mjs` pass `{ keepOrigins: true }` to the inspection build's `emitModule`.
- [ ] Remove the source overrides, scratch patch and obsolete build dependencies together. Check that offline builds still display the Mid contributor for an emitted multiply.

[CTK-BROWSER-001](https://github.com/go-go-golems/compiler-toolkit/blob/1769a75e0ba120ed53399d6f9d4626f006cda748/ttmp/2026/12/12/CTK-BROWSER-001--portable-javascript-function-keys-and-wasm-instruction-origins-for-patchos/log/01-implementation-diary.md) records a successful temporary consumer build. The tracked PatchOS checkout still uses its older pin and both hooks.

### 2. Implement async functions in CTK

- [ ] Accept async functions and arrows, including bodies without awaits. Verify suspension and resumption in the bytecode and preserve source positions.
- [ ] Save live execution state per invocation. Restore closures, temporaries, parameters and the correct exception path. Use native host Promise scheduling, including rejection and cleanup through finally.
- [ ] Expose enter, suspend, resume and leave with activation identity and bytecode location through the browser entry. Keep call counts per invocation. Prevent synchronous optimized tiers from selecting these functions.

Keep existing Promise chains usable while writing new handlers. Transpiling await into callbacks would obscure precisely the control flow we want to inspect. The [implementation guide](../design-doc/01-compiling-async-functions-and-await-for-the-ctk-javascript-host-runtime.md) details the compiler work.

### 3. Connect async execution to the UI server

- [ ] Bind a user action to one root across awaits and nested calls. Each request retains its own ID, actual sender and recipient. Keep the existing grant checks and chain budget.
- [ ] Set up session ownership before executing the root. Stop subscriptions and abort supported work on close. Discard obsolete results after replacement or a newer action. Keep effect cleanup synchronous.
- [ ] Report rejected handlers with the window, function and source location. Preserve render error handling. Connect a suspended activation to JSX, bytecode, ign and the associated request records.
- [ ] Refresh inspector data on suspension and resumption even when no state changes. Release activation metadata when the body leaves.

### 4. Make applications practical to author and ship

- [ ] Document the supported globals and OS methods, including how to declare required grants. Expose a small set of shared components and theme tokens for repeated controls in Inventory and Studio. Ordinary JSX and hooks already cover basic layout.
- [ ] Show compile refusals, runtime faults and rejected calls in App Studio with source navigation. Rebuild and relaunch an edited app without losing the last working package.
- [ ] Check an exported application on a fresh desktop. Explain compiler-version mismatches and offer a rebuild from embedded JSX. Keep executable checks, approval and resource limits in the import path.

## Acceptance walkthrough

1. Open two Counters. Increment one, inspect its click handler, and verify the other window's state is independent.
2. Load Inventory. Pause the file lookup and select the suspended source line. Resume it and observe `resolve` and `readText` as distinct requests sharing a root. Reject the second call, verify the catch and cleanup, then close while a second load is pending. No stale UI update or watch should survive.
3. In Synth Studio start Play and then Stop. Complete the earlier request last. The latest transport choice still owns the status. The audio worker keeps rendering through the existing Wasm path.
4. Export and restore an app, then relaunch it with a denied service grant. Inspect the failed request and source location without disrupting other windows.

## Later

- Isolate execution before accepting untrusted packages. In-process grants alone cannot enforce that boundary.
- Add module resolution and packaged dependencies when applications need multiple source files or external components.
- Extend the language for concrete examples requiring classes, generators or async iteration.
- Add timings or a native JS execution tier only after measuring real UI bottlenecks. React does not require Wasm execution of its component functions.
