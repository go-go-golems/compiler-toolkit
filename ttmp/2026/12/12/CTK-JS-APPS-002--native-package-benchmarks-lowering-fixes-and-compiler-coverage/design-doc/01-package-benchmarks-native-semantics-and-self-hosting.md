---
Title: Package benchmarks, native semantics and self-hosting
Ticket: CTK-JS-APPS-002
Status: active
Topics:
    - testing
    - tooling
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Follow up the four package probes at 027b2b3.
LastUpdated: 2026-12-12T23:01:17.675989767-05:00
WhatFor: Measure independent renderers and investigate language coverage.
WhenToUse: Replaying the application experiments.
---

# Native package benchmarks, lowering fixes and self-hosting

## Goals and evidence

Use CTK-JS-APPS-001's package versions and Node 22.23.5 oracle. This investigation covers synchronous server-side renders, the Markdown-it document in the first ticket, and in-memory compiler work. Keep application experiments opt-in. Keep compiler changes general within the feature subset exercised. All compiler execution uses the current workspace sources.

1. **Mustache and Preact.** Use two independent drivers with the same catalogue size as the React benchmark. Render a changing page with two prop shapes, conditional markup and escaping. Mustache uses its regular cache after the first render. Accumulate lengths across renders and hash the final result as in `tools/bench-js/programs/react-ssr.driver.js`. Use the existing runner's Node, startup and native cells on uu. Separate wall time from compile time. A one-render process would mostly measure launching Node.
2. **Scheduler.** Synchronous Preact reads the host fallback at initialization. Check the original bundle with no modifications. A timer stub that ignores a call would silently lose work. Test the observable order for deferred callbacks if the runtime exposes them.
3. **Handler operands.** In a protected block, every conversion supplying the handler must be available at the first operation that can transfer to it. Preserve coercion order. Exercise the two throwing sites in the CTK-JS-APPS-001 reduction and compare with Node. The library uses a base class with a public constructor and ordinary prototype methods. Preserve its receiver and descriptors. Leave complex class semantics on the existing host route if native lowering cannot support them. Recheck the original application to find any remaining runtime issues.
4. **Compiler coverage.** Run the real JavaScript distribution of TypeScript on CTK files. Compare the emitted code. Separately bundle the CTK source frontend for execution inside CTK and exercise it on JavaScript. These experiments distinguish source transformation, running a compiler, and a complete native bootstrap. Compiling a single synthetic snippet alone would leave the user's self-hosting question open.

## Validation

Use direct, focused source and native comparisons at each integration boundary. Record failures under sources. Use `batch` for builds, captures and timing submissions, one at a time. The benchmark adapter stays in this ticket so the default gated workload list remains unchanged.

## Scheduler decision

The standalone runtime runs a single main function. Preact selects a scheduling function eagerly and does not schedule any work for the tested synchronous tree. In the standalone zero-delay subset, `setTimeout(fn)` or `setTimeout(fn, 0, ...args)` returns an opaque handle and enqueues a job. The callback runs after main returns, in insertion order, with the handle as the receiver. `clearTimeout` marks a pending callback as cancelled. This is enough for the actual fallback used by Preact. Waiting for future deadlines and running a full event loop would broaden the host contract substantially.

A circular linked list lives in slot 5 of the image's runtime state. Its tail points at the next job. The collector follows ordinary FixedArray slots, including the closure, argument array and handle. Unlink the job before invoking JavaScript so reentrant scheduling can append to an empty or nonempty queue. Synchronous programs create no timer jobs. The browser host continues to supply its own globals.

## Exception and class lowering

The source translator terminates each protected operation with a branch to the handler or a continuation. The handler receives the pre-operation state. Translating that edge first makes the necessary conversions available to every throw inside an operation. The normal edge follows the operation since it may depend on the result. Emitting a conversion only at the final terminator produced an invalid lowering for Punycode's counter update.

The existing class normalization creates a builder, registers the source closures and obtains a constructor. The frontend now records whether the definition is a base class containing only ordinary public methods with identifier keys. It clears eligibility for references that need the extended class protocol. Richer definitions keep the host implementation. A global rewrite to assignments on the prototype would make methods enumerable and constructible.

The standalone builder makes a new constructor for each class evaluation. Its context contains the optional source constructor body. The existing construction path allocates the receiver and handles object returns. The body sees the same receiver and new-target environment as the host builder. Ordinary methods have a callable map without a constructor bit or prototype property. The constructor has a read-only prototype. Class tests exercise both explicit and implicit constructors, method names, receivers, reflection and forced collection.

## Can CTK compile itself?

**The JS source-to-bytecode frontend can compile itself on the CTK host.** The native system cannot yet bootstrap the compiler. This claim covers the frontend from `apps/js/src/front/generate.ts` through bytecode assembly and verification. The outer driver supplies translation to ign, the host runtime, host globals, filesystem access and an entry callback.

```text
TypeScript 5.9.3 inside CTK HostRuntime
    ↓ transpileModule on ten local TypeScript files
205,935 bytes of emitted JavaScript, equal to Node 22.23.5
    ↓ esbuild with Acorn and @noble/hashes, target ES2019
363,004-byte frontend bundle B
    ↓ Node-hosted CTK compileSource(B)
671 functions → translate → HostRuntime → compiler F1
    ↓ F1(B)
671 functions → translate → HostRuntime → compiler F2
    ↓ F2(original Mustache bundle)
47 functions → translate → HostRuntime → exact Node output
```

1. [10-emit.mjs](../scripts/10-emit.mjs) bundles TypeScript with its filesystem adapter disabled. The compiler's 21,749 functions run on the host. Each local module is supplied as text, independently transpiled to ES2022 modules and checked against the same transpiler under Node. There were no diagnostics. The [emission record](../sources/emission.json) lists the ten files and their output hashes.
2. [11-self.mjs](../scripts/11-self.mjs) uses esbuild's JavaScript loader for these files and verifies their hashes. It lowers remaining modern syntax, including BigInt literals. Each generation has zero refusals and zero translation skips. The ordered function keys also agreed. The functional check is the [rebuilt frontend's Mustache result](../sources/self.json).
3. [12-eligibility.mjs](../scripts/12-eligibility.mjs) runs a separate untyped whole-program pass. [Six rejected class factories](../sources/native-eligibility.json) block native compilation. DecodeError and FrontEndError extend Error. SHA2_32B and _SHA256 extend other hash classes. Label and Assembler have getters. This bundle has no resumable functions. Its hash library uses Uint8Array, Uint32Array and DataView. These are source dependencies to investigate once the six rejections are gone.

Separating `booleanBranchProblems` into `verify-ign.ts` removes an accidental dependency from bytecode verification to the entire interpreter. The original probe pulled the host class helper into the frontend bundle and refused its ordinary function's `new.target`. The new boundary preserves both verifiers and the public exports. Ignoring the refused function would leave the dependency in place.

This is a hosted frontend bootstrap. Type checking, running the TypeScript CLI, rebuilding Mid or the native compiler inside CTK, and eliminating the outer JS host remain open. The TypeScript distribution itself still has 18 resumable functions in the original probe, separately from the six native blockers above.

## Measurements and replay

The workloads use 200 renders of 200 records with alternating shapes and a changing title. Mustache reuses its template cache. Both produced `2105490 533085786`, the sum of page lengths and the final page hash. Medians in ms over three rounds on uu, CPU 15. The runner subtracts the startup control, using the in-process clock for Node and wall time for native. The PGO build trained on two renders. No optional React passes were enabled.

| Program | Node | Source native | Source PGO | PGO / Node | Wall medians including startup, same order |
|---|---:|---:|---:|---:|---|
| [Mustache](../sources/apps002-mustache-1.md) | 93.0 | 358 | 326 | 3.50× | 123, 361, 328 |
| [Preact](../sources/apps002-preact-1.md) | 71.1 | 331 | 311 | 4.38× | 101, 334, 314 |

Mustache was measured at the driver checkpoint before timers. Preact includes the timer change, before subsequent compiler changes. Some startup samples were noisy. No workload cell was flagged. [Markdown-it](../sources/markdown.classes.json) reaches native execution and reads a missing Uint16Array global. The real Preact bundle [matches](../sources/preact.source.json).

From the repository root use the APPS-001 package install and Node references. Give timing commands fresh labels. `06-timing.sh` temporarily installs the benchmark table and bundle, then removes its changes. The other scripts record compiler coverage.

```bash
S=ttmp/2026/12/12/CTK-JS-APPS-002--native-package-benchmarks-lowering-fixes-and-compiler-coverage/scripts
batch bash "$S/06-timing.sh" mustache apps002-mustache-1
batch bash "$S/06-timing.sh" preact-ssr apps002-preact-1
batch bash "$S/07-test.sh"
batch bash "$S/08-replay.sh" preact
batch bash "$S/08-replay.sh" markdown
batch bash "$S/09-run.sh" 10-emit.mjs
batch bash "$S/09-run.sh" 11-self.mjs
batch bash "$S/09-run.sh" 12-eligibility.mjs
batch bash "$S/09-run.sh" 13-blockers.mjs
```

[Observed dependencies](../sources/blockers.json) distinguish cold functions from runtime needs. A host lookup inside a feature test does not prove the native code needs that feature. The TypeScript sample entered one generator out of 18 resumable functions. Preact's captured function `_` used `CreateMappedArguments` at offset 17. Its source reads arguments.length and slices the children, without mutating parameters. The frontend emits unmapped arguments for this read-only use. General mapped arguments and recovery of V8's printed class boilerplates need separate importer work.
