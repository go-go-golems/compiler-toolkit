---
Title: Measure and reduce native compiler work per function and during finalization
Ticket: CTK-JS-APPS-010
Status: active
Topics:
    - js
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/src/whole.ts
      Note: Streaming control flow and final image
    - Path: repo://packages/backend/src/x64/module.ts
      Note: Allocation and emission statistics
    - Path: repo://packages/toolkit/src/instrument.ts
      Note: Existing stage hooks
    - Path: repo://tools/bench-js/compile-time.ts
      Note: Existing per-function measurements
ExternalSources: []
Summary: Find where the native compiler spends time, reduce the measured cost, and validate on TypeScript.
LastUpdated: 2026-12-13T13:53:47.406051096-05:00
WhatFor: ""
WhenToUse: ""
---

# Measure and reduce native compiler work per function and during finalization

## Question and workload

Which operations dominate the cost of compiling a large JavaScript program with native CTK, and which change reduces that cost while preserving the program's behavior? The input domain is trusted, closed UTF-8 scripts accepted by the Linux x86-64 [native driver](../../../../../../apps/js/tools/native-compiler/README.md). Use the generic streaming compiler without training. The work includes the optimization and its validation.

Two intervals from [APPS-009](../../CTK-JS-APPS-009--general-purpose-native-ctk-js-compiler-for-real-world-benchmarks/design-doc/03-compiling-unseen-javascript-with-a-native-ctk-compiler.md#diagnosing-a-long-interval-without-output) need separate explanations.

| Interval | Observed | Unknown |
|---|---|---|
| Compiling TypeScript 5.9.3 `checkGrammarModifiers` | No file growth for over four minutes, then 936,407 bytes of assembly for one function | Which pass occupied the interval and whether it repeated work |
| After the final source label | 22,043 emitted bodies plus 17 rejected resumable functions account for all 22,060 declarations. The operator stopped the job before completion | Whether time went into constructing the image, GC tables, runtime graphs, backend or final output |

Elapsed time on a shared host establishes the symptom. The stopped run supplies no baseline for a completed compile. The [Markdown-it replay](../../CTK-JS-APPS-009--general-purpose-native-ctk-js-compiler-for-real-world-benchmarks/sources/09-observe.json) under Node found allocation and selection on many stacks, but it sampled a different engine and input. Do not choose an allocator rewrite on that evidence alone.

## Which program is running?

```text
CPU sample in compiler.so  -> symbol __ctkw_fN -> compiler names.json
                       time + process
                               |
stage interval in compiler -> input function ID -> source location
                               |
                               +-> graph size, allocation rounds, GC delta
```

A sample in the compiler's `allocate` tells us who executed. The stage interval tells us which input paid for it. A sample in the linked application answers a third question about runtime speed. Keep these identities separate in reports. Use the input digest, compiler digest and per-run process identity when joining records. Symbol numbers change when runtime imports or declarations change.

## Instrument the existing path

1. In `apps/js/tools/native-compiler/entry.js` wrap reading, parsing, outlining and bytecode generation in named `tk.stage` calls. In `apps/js/src/whole.ts` bracket runtime setup, declaration, translation, generic TJS, Mid construction, root placement and backend submission. Emit a declaration mapping once per function using the actual module index, function ID and available source location. Include synthetic helper IDs. A lowering refusal still owns an index. Reconstructing names by counting completed bodies fails as soon as one is skipped.
2. Mark `finishImage`, `RuntimeModule.finish` (including `finishGc` and `describe`), runtime root placement, the final `writer.emit` and `writer.finish` separately. Clear the current source ID before beginning shared work. Tag runtime functions by their own names. Otherwise the last source function gets billed for the entire runtime.
3. Reuse `tk.instrument` before and after hooks from `packages/toolkit/src/instrument.ts`. Existing legalization, selection and dead-code passes already emit events. Handwritten code needs explicit boundaries. In `packages/backend/src/x64/module.ts` delimit allocation, slot coalescing, text generation and output. At the point where streaming discards the stats, deliver the existing scalar fields to the observer. Both `tools/bench-js/compile-time.ts` and the streaming path need the same names for values, rounds, spills, slots and moves. Avoid a second measurement implementation.
4. Keep the default build quiet. In the diagnostic build stream entry and completion records to stderr with a distinct prefix. Use the same observer for filtered detail and aggregate totals. A function filter affects reporting only. Assembly and its completion marker stay on stdout. Keep only active scalar records and aggregates in the compiler. Pass events hold targets and results which would otherwise retain whole graphs.

Proposed observer logic, with the structures below describing fields rather than a new trace format, follows.

```text
before(event)
    copy run, sequence, parent, phase, function ID, input size
    record entry time and collection count
    publish start before running the operation
after(event)
    match the active entry
    publish elapsed and self time, output size, GC delta and allocator stats
    discard entry
```

Use toolkit `ms` and `self` for completed pass accounting. Sum self times for nested work. Keep an unmatched start as an incomplete observation. It cannot identify an infinite loop. A progress message after a function returns would miss both intervals under investigation.

## Collect evidence and make a decision

The existing JS clock can fall back to `Date.now()`. It cannot be assumed to share a clock with perf. For a time join, use the host's WASI `clock_time_get` monotonic clock at boundaries and the same clock for samples. Probe the pairing on a known stage. If the time domains cannot be aligned, report independent profiles without claiming per-input attribution. Use the compiler symbol table and APPS-009 `names.json` from that exact binary. Reuse CTK-JS-028's native attribution facilities for symbolized samples. A new trace-repl viewer is unnecessary.

`CollectGarbage` in `apps/js/runtime/gc.rtq` increments `GcCount`. Expose a read-only snapshot to the diagnostic compiler through the existing runtime globals. Record the most recent post-collection used bytes at the space swap if needed. A GC count or RSS alone cannot measure live JS objects. Do not force a collection for observation. Count collections once at the enclosing interval when aggregating. A pause can occur inside any phase.

### Work in increasing order of cost

- **Verify attribution.** Start with a tiny forward call and one refused nested function. Verify balanced nesting on success, proper labeling of runtime work and immediate visibility of an unfinished entry. Compare default and observed output behavior. Measure observer overhead on the same source before interpreting a cost difference.
- **Reduce the large body.** Use [the existing lookup](../../CTK-JS-APPS-009--general-purpose-native-ctk-js-compiler-for-real-world-benchmarks/scripts/09-labels.mjs) on the pinned bundle. The original label 7320 is evidence only for the original build. Preserve the checker inside its lexical environment or check the reduced case against the original graph and call counts. Track block and value counts before and after legalization and selection. If allocation dominates, inspect rounds, spill growth and liveness. If selection dominates, count visits per input value. Preserve a focused regression for the operation that grows disproportionately.
- **Reduce finalization.** Use the ordinary compiler on scripts declaring cheap functions and literal constants. Vary declaration count with constant volume held steady, then vary distinct constants at fixed body count. Compare the recorded phase costs and counts with the full application. If one table construction repeatedly scans prior entries, index it at its owner. If copying dominates, inspect retained objects before changing heap policy. These are hypotheses.
- **Implement and compare.** Change the smallest owning pass or runtime operation supported by both a profile and a reduced case. Record the same workload, revision, heap layout, observer setting, stage costs, instructions or samples and output evidence before and after. Include regressions. If the measurement rejects a proposed fix, drop the change and record the negative result.

## Completion criteria

Run one integrated TypeScript check when the reduced measurements predict useful progress. Reuse [the package harness](../../CTK-JS-APPS-009--general-purpose-native-ctk-js-compiler-for-real-world-benchmarks/scripts/02-programs.mjs) with the same input digest and Node reference. Require complete assembly, link, execution and matching diagnostics and output to claim success. If execution enters a rejected function, give APPS-011 the exact body and invocation and leave the application result open. Treat source emission, successful finalization and end-to-end application execution as separate outcomes.

Publish the stage evidence and measured optimization, including a check on a smaller registered program. Heavy local experiments use `batch` serially. Controlled timing follows the repository measurement protocol. Do not infer a speedup from an interrupted run.

## Later

- Consider a direct baseline emitter only if several measured graph passes remain unavoidably expensive.
- Add interactive trace-repl views once the collected events establish a concrete navigation need.
