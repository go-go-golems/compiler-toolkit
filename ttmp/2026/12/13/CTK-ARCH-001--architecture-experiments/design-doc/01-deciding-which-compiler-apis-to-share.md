---
Title: Deciding which compiler APIs to share
Ticket: CTK-ARCH-001
Status: active
Topics:
    - tooling
    - js
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/src/whole/link.ts
      Note: Lowering and module ownership
    - Path: repo://apps/typed/src/compiler.ts
      Note: Existing stage graph
    - Path: repo://packages/toolkit/src/lower.ts
      Note: Definition identity and mapping
    - Path: repo://ttmp/2026/12/13/CTK-ROADMAP-001--composable-compilers-and-elixir/sources/imports.txt
      Note: Observed closure and simulated cuts
ExternalSources: []
Summary: "Test proposed abstractions on existing compilers before expanding the public toolkit."
LastUpdated: 2026-12-13T10:32:07.88769615-05:00
WhatFor: "Test proposed abstractions on existing compilers before expanding the public toolkit."
WhenToUse: "Reproduce the import census and pin a small JS fixture plus the existing Acorn and React SSR workloads."
---

# Deciding which compiler APIs to share

[Roadmap](../../CTK-ROADMAP-001--composable-compilers-and-elixir/ROADMAP.md) · [Ticket](../index.md) · [Implementation tasks](../tasks.md)

## Question and scope

Which obligations recur across existing compilers, and which are peculiar to JS? Work on source accepted by the existing frontend, captured profiles that match it, the current Typed projects and the minimal term fixtures proposed by CTK-ELIXIR-001. Limit browser claims to paths actually bundled and exercised. Each experiment ends in a decision, a reproducible fixture and the names of the consumers that would change.

## Evidence already available

Run from repository root with workspace dependencies available.

```sh
node ttmp/2026/12/13/CTK-ROADMAP-001--composable-compilers-and-elixir/scripts/01-imports.mjs
```

The [recorded output](../../CTK-ROADMAP-001--composable-compilers-and-elixir/sources/imports.txt) counts static local imports after stripping types. The root touches 63 files and the browser entry 16. Narrow exports can already isolate a meaningful subset. Removing the two JS implementation imports from the RTQ checker model reduces 11 files to 3, yet two cycles survive. The probe ignores dynamic loading and tree shaking. Neither count predicts compile time.

## Experiment protocol

### A. How much lowering belongs in the toolkit?

Start at `whole.ts:1628`. Trace an integer addition, guarded unboxing and a named load with a miss. Record which values, blocks, locations, runtime calls and exits each case reads or creates. Use a typed function table extracted from the current code as the simplest candidate. Compare against composing cases with `tk.lower` and an explicit lowering context on the same fixtures. Inspect `packages/toolkit/src/lower.ts` for its definition identity check and phi handling.

Require the same prior getter effects, throw destinations, resume arguments and source attribution. Count language-specific parameters exposed by the shared layer and the files touched when adding the property case. If a generic context needs to know JS map or bailout policy, keep that portion in the app. Give 03 and 04 a worked example of the surviving API.

### B. What may a session retain?

Adapt the dependency declaration in `apps/typed/src/compiler.ts`. Request baseline output, change only the inlining policy, request output again, then another target. Record graph run deltas, live references to Ign, TJS and Mid, peak RSS, elapsed stage times and checksums. Compare a one-shot build with the same work under session reuse. The current JS engine caches optimized IR by input identity and clones for consuming targets. Exercise reversed request order to expose aliasing. A fresh build is the behavioral comparison. Keep session caching only where it avoids real work without leaking mutations. Give 05 the smallest useful ownership model.

### C. Can a user inspect the result?

Coordinate one prototype with 06. Feed a trusted JS function through the existing browser entry. Show bytecode, Ign and a computed result. Ask for documentation on a selected operation and the inlining parameter in a worker and in a CLI. Serialized output should preserve the signature, name and relevant source reference. Use a captured TJS fixture for the guard if the browser cannot build TJS yet. Record bundle inputs, bytes and unsupported Node references separately from the UI result.

### D. Is RTQ a language we can share?

Agree with 08 and 09 on a proper list and a tuple retaining its tail across an allocation. Let 09 own the actual comparative implementation. Record which checker or layout assumptions the sample violates. An early negative result is useful if it identifies the exact JS requirement. Do not make JS restructuring wait for this finding.

## Evidence format and exit

For each result record revision, command, gate or timing request, input identity, pipeline, target, observable result, measured costs, failed assumption and decision. Use ticket `scripts/` for reproductions and `sources/` for measurements. Run functional comparisons through the gate and timings through uu. Keep only the selected implementation for integration. Missing evidence leaves a decision explicitly open.

## Later

- A general benchmark dashboard would duplicate existing tools before we have a question they cannot answer.

## Review handoff

Publish independent decisions as evidence becomes available so one inconclusive experiment cannot block the rest. Follow the [validation and landing rules](../../CTK-ROADMAP-001--composable-compilers-and-elixir/ROADMAP.md#validation-and-landing) for the affected paths. Record the selected alternative, evidence and next action in the [diary](../log/01-design-diary.md).
