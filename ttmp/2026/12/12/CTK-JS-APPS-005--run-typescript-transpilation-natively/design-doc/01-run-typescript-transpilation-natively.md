---
Title: Run TypeScript transpilation natively
Ticket: CTK-JS-APPS-005
Status: active
Topics:
    - testing
    - tooling
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Native TypeScript transpilation.
LastUpdated: 2026-12-12T23:26:06.75214469-05:00
WhatFor: Application coverage on the native JS runtime.
WhenToUse: Replaying the native workloads.
---

# Native TypeScript transpilation

## Workload and acceptance

Run the pinned 5.9.3 JavaScript compiler on the APPS-001 typed catalogue. Compare all emitted bytes and diagnostic codes with the existing Node oracle. Exclude file IO and project checking.

## Initial approach

Measure which of 21,748 functions execute. The host entered mapIterator once and visited 48 class definitions. Check native reachability and memory usage before lowering the whole compiler. Use existing runtime iteration and closure support. If compiling only exercised functions, keep the missing-code trap and disclose the restriction. A precomputed result or external compiler would bypass the workload.

The previous observations are in CTK-JS-APPS-002, `sources/blockers.json`. Reuse the pinned inputs and compilation APIs. Record native results separately from any host diagnostics.

## Measured input and decisions

The source is the original 10,364,987-byte TypeScript 5.9.3 bundle and its fixed catalogue transpilation. The driver prints the JavaScript and diagnostic codes. The digest, Node version and complete reference text live in APPS-001 `sources/typescript.node.json`. This input exercises in-memory transpilation. The TypeScript command line, file system, language service, separate projects and full type checking remain outside this experiment.

The host invocation census in `sources/entered.json` contains 1,655 distinct function IDs out of 21,748. It records the refusals *before* the new operations were implemented. The host enters 16 complex class factories, a function containing the tagged sites and one generator. Every public class factory now uses the APPS-004 protocol. The two tags lower to per-site cache cells. TypeScript also reads trimLeft, which now shares its identity with trimStart.

### The generator

At line 2516 of the bundle, the generator iterates the first argument and yields the second argument called on each element. The frontend checks the entire syntax including identifier binding, parameter list and loop declaration. The name of the generator is irrelevant. The original bytecode remains executable by the host. A native uniform entry creates the suspended cursor. Its source, cached next method and mapper are GC-visible fields.

```text
start -> executing -> suspended at yield -> executing
                 |                           |
                 +-------> completed <-------+
```

A first next obtains the iterator and its next method. A later next continues at the loop header. A throwing callback closes the iterator and preserves the exception. Early return closes the iterator when suspended in the loop. Mapping into an array eagerly would call the mapper before the first next. General generator frames require persistence of arbitrary live registers and handler state. This particular loop only needs the cursor above.

### Building a fixed-input executable

`translate(program, ids)` translates the selected bodies and records names and parameter counts for the other declarations. Whole-program compilation emits the ordinary closure metadata and a stopping stub for each referenced omitted declaration. A new entry in native code would therefore invalidate the run. Training contributes no output or computed JavaScript values. The default call without a set still translates every function.

The image builder indexes functions once. Previously a single creation of a shared function description scanned all functions for the name, searched for a TJS body and reconstructed the module-wide list of context writes for the property count. `src/layout.ts` now prepares the lookup once for the module. This preserves the constructor's own-property calculation, including forwarded calls.

### Memory methodology

`scripts/03-memory.sh` launches the pinned JavaScript under Node and the compiled shared object under the native WASI host in separate processes. The maximum RSS in KiB includes the process, loaded code, touched data and allocator overhead. AOT construction and the training pass occur outside those processes. The wrapper compares each stdout with the complete Node reference before publishing numbers. A process high-water mark does not tell us live JavaScript heap, allocation rate or time spent in GC.
