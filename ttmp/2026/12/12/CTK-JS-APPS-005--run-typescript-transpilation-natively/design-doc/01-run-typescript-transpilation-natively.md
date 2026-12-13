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

## Reproduction

Use the original APPS-001 workspace with its pinned TypeScript JS bundle. Set `P` to the APPS-001 scripts directory and `S` to this ticket's scripts directory. The input hash is checked before the build. The first command repeats the hosted discovery and asserts the archived IDs. The other commands can use the archive directly.

```sh
batch bash "$P/00-run.sh" "../../$(basename "$(dirname "$S")")/scripts/01-entered.mjs" "$P"
batch bash "$S/02-build.sh"
batch bash "$S/03-memory.sh"
batch bash "$S/04-heap.sh"
```

The build uses the source frontend, static type selection and generic property accesses. The initial attempt ran the Node compiler out of heap at 8 GiB with inline caches enabled. The measured builds disable those caches, use the existing in-place compileToSo API, omit optional backend optimizations, and allow a larger compiler heap within the same batch budget. Only the executable is measured against the pinned Node binary. The outer process running the CTK compiler reports its own peak separately, including frontend, Mid and backend processing. It excludes the peak of any child process such as the assembler.

The diagnostic run requires the Linux x86-64 ABI, symbols in the shared object and the matching native WASI host. In `scripts/04-heap.gdb` the second argument of AllocateContext gives the requested slot count. The debugger records globals from `apps/js/src/rtq/lib.ts:40`. Each heap row contains the collection counter, allocation top, start and limit of the current semispace, start and limit of the other semispace. The first and last rows describe startup and completion. Intermediate observations occur on collector entry or memory growth. Subtracting the current start from the allocation top gives occupied bytes including anything allocated since the last collection. These snapshots and the RSS measurements are separate runs.

## Why context size matters

A closure can refer to a binding after the enclosing function returns. CTK keeps captured bindings in a heap context so that every closure that captures the same binding can observe updates to it. A context has two reserved slots followed by bindings assigned in `apps/js/src/front/scopes.ts:563–569`. A noncaptured local can remain in a register.

Before the correction, the source generator kept a scope kind but dropped its count. Translation set the count for every block and catch to -1. The native compiler used the largest context slot referenced anywhere in the selected program as a conservative bound. A small closure could then require an allocation as large as the compiler's initialization scope. The initial trace showed 2,747 calls to AllocateContext, 11,623,036 slots, and a largest allocation of 5,144 slots. The eight-byte slots alone accounted for 88.7 MiB of cumulative payload, excluding headers.

The collector copies live objects between two memory regions. `apps/js/runtime/gc.rtq:276` prepares a larger region when the survivors and allocation request need more space. Earlier regions are left unused. Repeated growth can leave many touched pages resident. At the ninth collection, the trace shows 63.97 MiB of occupied memory immediately before collection and about the same amount copied. The run ended with 97.45 MiB occupied in a 128 MiB space. A second 256 MiB space had been prepared. Reserved address space, occupied bytes, cumulative allocation requests and resident pages measure different things.

The correction in `c3f72d4` preserves `s.slots - 2` at `apps/js/src/front/generate.ts:199`. Translation reads operand zero for a block and operand one for a catch via `scopeSlots` in `apps/js/src/translate.ts:164`. The existing `ctx_new` lowering at `apps/js/src/whole.ts:957` adds the header slots once. The previous conservative bound still handles scope constants imported without counts. Recomputing the size by scanning accesses would require cross-function reasoning for captured variables. The source allocator already has the exact answer.

## Results on Linux x86-64

Both builds ran the same pinned TypeScript 5.9.3 source, with 1,655 selected functions accepted, zero rejections and 14,379 referenced declarations whose bodies were omitted. Both emitted the same 150 bytes as Node v22.23.5, including `[]` for diagnostic codes. The native library occupied 7,975,864 bytes in each build. Each RSS figure is one fresh-process high-water measurement per variant. The debugger runs measured allocations separately.

| Metric | Before exact sizes | After exact sizes |
| --- | ---: | ---: |
| Node peak process RSS | 99.37 MiB | 99.37 MiB |
| Native peak process RSS | 324.63 MiB | 44.13 MiB |
| Native context allocations | 2,747 | 2,747 |
| Native slots requested, including headers in the slot array | 11,623,036 | 19,801 |
| Largest single context in slots | 5,144 | 5,144 |
| Native collections | 9 | 4 |
| Occupied bytes at program exit | 97.45 MiB | 8.80 MiB |
| CTK build process peak RSS | 10.47 GiB | 10.11 GiB |

Passing the binding count reduced native peak RSS by 86.4%. On this input the resulting executable used 55.6% less peak RSS than Node. The number of contexts and the largest legitimate context stayed fixed. The aggregate payload fell from 88.7 MiB to 154.7 KiB. The fourth collection now copied about 7.12 MiB into a 16 MiB region. The program finished without growing again. Repeated copying and the touched pages of earlier regions explain why the process high-water change can exceed the payload reduction.

One can attribute the before/after difference to the CTK change on this input. The remaining comparison across engines includes different launchers, code loading and compilation strategies. The native measurement starts from an already built fixed-input library. Node reads the JS bundle and performs its own compilation during the process. This does not establish a V8 live heap size, a general memory ratio or a runtime speed difference.

The separate CTK build footprint remains a significant cost. The final driver recorded 1,004 MiB RSS on entry to translation, 1,214 MiB on entry to whole-program lowering, 5,692 MiB after lowering and 7,462 MiB at allocation and emission. The AOT compiler materializes graphs for the selected program and runtime together. The peak cannot be assigned to a single pass from these boundary measurements.

The paired receipts are `sources/before-native.json` and `sources/native.json`, `sources/before-memory.tsv` and `sources/memory.tsv`, and `sources/before-heap.txt` and `sources/heap.txt`. Reproduce the baseline from `f44a291` and the corrected run from `c3f72d4`.

## Later

- Measure live compiler IR by stage to decide whether to release earlier graphs or compile groups of functions separately.
- Extend the native generator implementation beyond the single mapped loop, including arbitrary suspension and the complete generator prototype protocol.
- Exercise project and file system APIs with a separate input and its own training and reference runs.
- Expand the existing Test262 runner with built-in feature directories and record failures per execution stage. The current language selection samples native execution.
