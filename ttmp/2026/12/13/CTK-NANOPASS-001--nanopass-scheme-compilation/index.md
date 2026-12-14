---
Title: Nanopass Scheme compilation
Ticket: CTK-NANOPASS-001
Status: active
Topics:
    - tooling
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Can the production Scheme front end support small, separately checkable transformations?"
LastUpdated: 2026-12-13T20:43:33.671811797-05:00
WhatFor: "Design and evaluate the compiler reproduction."
WhenToUse: "Before implementing or reviewing this study."
---

# Nanopass Scheme compilation

Can the production Scheme front end support small, separately checkable transformations?

Start with [Building a Scheme compiler in small passes](./design-doc/01-building-a-scheme-compiler-in-small-passes.md). The optional compiler route is implemented in `apps/scheme` at `4c567b6`. The new Gate tests and timing family are in `bd4c984`. See the [implementation diary](log/02-implementation-diary.md) for validation outcomes and the distinction between the tested corpus and broader Scheme conformance.

## With the copying collector on main

Commit `2b309e6` passes `HeapOptions` through the common emitter. The same bounded tail-allocation scenario now covers both compiler routes in `apps/scheme/test/heap.test.ts`. Gate timing `r5761` on uu repeated the earlier protocol. See the [raw data](sources/scheme-np-2b309e6.jsonl) and [CPU state](sources/scheme-np-2b309e6.state.txt).

| Order | Direct compile (ms) | Checked compile (ms) | Direct invoke and observe (ms) | Checked invoke and observe (ms) |
| --- | ---: | ---: | ---: | ---: |
| Direct first | 7923.9 | 8494.1 | 22658.9 | 23867.7 |
| Checked first | 7866.5 | 8265.1 | 21669.7 | 21995.6 |

Both routes passed 1,240 observations in each run. The checked path took an extra 570.1 and 398.6 ms to compile and 1208.8 and 325.9 ms to invoke and observe. The latter difference reversed direction since the earlier trial. Each route produced 392,389 Mid values and ended with 524,288 bytes of linear memory, down from 8,388,608 bytes before the collector landed. Linear memory size does not measure the live data or total process memory. The increased Mid size and runtime affect both routes. The timing experiment does not isolate the cost of root handling or copying.

## Review after the Scheme call planner landed

The original proposal froze every operator and operand. At `9e689f1` the checked route preserves operator reads proven stable by `planCalls`. Computed operators and mutable bindings are still evaluated before the arguments. See `apps/scheme/test/engines.test.ts` for a re-entry check on Mid, Wasm and native. The historical counts below use the earlier lowerer.

Gate timing `r5738` ran direct, checked, checked and direct in separate processes on uu. See the [observations](sources/scheme-np-6666080.jsonl) and [CPU state](sources/scheme-np-6666080.state.txt). The `+` in the revision records the local Gate timing link and documentation edits. All four runs observed 1,240 events, 4,927 procedures and 240,538 Mid values. The checked route grew from 51,366 expressions at L0 to 81,113 at L3.

| Order | Direct compile (ms) | Checked compile (ms) | Direct invoke and observe (ms) | Checked invoke and observe (ms) |
| --- | ---: | ---: | ---: | ---: |
| Direct first | 3862.5 | 4597.8 | 16203.4 | 14646.0 |
| Checked first | 3151.8 | 4313.4 | 16110.8 | 14823.6 |

The checked route took 735.3 and 1161.6 ms longer to compile, including language checks and an extra call analysis. The observation intervals were 1557.3 and 1287.2 ms shorter. These pairs balance order. They cannot isolate the contribution of any one pass or establish a stable execution advantage. Fixture preparation and instantiation are outside the intervals.

## Reproduction

Use `compileNanopass(source,file?,modules?,heap?)` as described in the [Scheme README](../../../../../apps/scheme/README.md). The production `compile` entry point remains the control. For the worktree that started at the common research base, run

```sh
npm run -s gate -- test --base 30aa102 --suites test/apps/scheme,typecheck/apps/scheme
```

Three grammatical restrictions are applied in order. Removing nested sequences did not change the full Chibi expression count. Naming 43 predicates introduced 43 groups and 43 reads. Naming operators and operands introduced 8,937 groups and 20,884 reads. These changes imply an increase of 29,907 expression occurrences. The unchanged count of Mid values is an observation about this program. It is not a requirement for future versions.

| Stage | Expressions | Bindings |
|---|---:|---:|
| L0 | 50,996 | 16,796 |
| L1 | 50,996 | 16,796 |
| L2 | 51,082 | 16,839 |
| L3 | 80,903 | 37,723 |

## Results on both architectures

[Gate request r5597](sources/chibi-results.txt) passed all 25 selected items on tree `6ed9ad87ba8c37f1`. On uu (x64) and bling (arm64), each mode passed all 80 Scheme tests. The TypeScript check passed on uu. Each whole-file run, using either route, observed the 1,240 expected events in order, compiled 4,927 procedures, counted 173,798 Mid values and finished with an 8,388,608-byte linear memory. This covers the pinned Chibi test file under the repository’s harness. It does not establish equivalence for every Scheme program.

## Where the current evidence stops

Three additional tests in `5fe6d7b` raise the expected suite count to 83 per mode. The first builds a single closed program containing all 27 combinations of three argument positions with three operations per position. Each position can read a shared cell, change it while replacing the callee or increment it through a closure. A host state model predicts every returned argument and the final value. The other tests retain an escaping closure across updates to an independent activation and resume a continuation twice in the middle of an argument list. The r5597 count above predates these tests. A subsequent local x64 Gate run on integrated tree `053911d93f0bb04b` passed all 83 tests in both modes and the typecheck.

Three deliberate limits matter for interpreting the results.

- **Grammar checks.** Each stage retains the existing Core union. The verifier checks lexical identity, scope and stage grammar at pass boundaries. It cannot prove that a pass preserves meaning or ensure that later code never mutates a checked tree.
- **Execution coverage.** The full pinned corpus runs through Mid on both host architectures. Both routes share the same reader, expander, lowerer and host. Existing independent reference outcomes and explicit expected results can expose many errors, but the comparison cannot cover all programs. Separate runs of the experimental route through Wasm and native code generation would test further assumptions.
- **Cost.** Expression occurrences, bindings and Mid values quantify structural changes. The final linear memory capacity does not measure peak compiler memory. A memory profile and more timed samples are needed for large workload or performance claims.

## Observed cost on uu

Gate timing request r5653 ran job j5654 on x64 CPU 15 with Node v24.18.0. The timed command lasted 83 seconds. The full Gate request took 52:07 including scheduling. The label `bd4c984+` identifies the compiler and tests plus working tree changes to ticket material, with Gate tree `8ec93cc969c9c614`. The following table rounds the [raw measurements](sources/scheme-np-bd4c984.jsonl) to 0.1 ms.

| Pair | Order | Route | Compile to Mid (ms) | Invoke with observation (ms) |
|---|---|---|---:|---:|
| 1 | first | Direct | 2,586.6 | 16,927.2 |
| 1 | second | Nanopass | 3,310.6 | 16,540.9 |
| 2 | first | Nanopass | 2,938.0 | 15,415.6 |
| 2 | second | Direct | 3,183.0 | 19,040.3 |

Each sample used a fresh Node process. The first interval includes reading Scheme source text into forms, expansion, any optional passes and Mid generation. The second includes invoking `main` and immediately judging every observation. Process launch, loading the fixture from disk, instantiating the VM and collecting stage counts are outside both intervals. All four runs verified all 1,240 observations.

Subtracting the direct interval from its paired Nanopass interval gives +724.0 ms then −245.0 ms for compilation. Execution with observation changed by −386.3 ms and −3,624.7 ms. The [calibration record](sources/scheme-np-bd4c984.state.txt) shows a clock change from 3,796 to 3,759 MHz and 3.5–10.4 percent activity on the other logical CPUs in the same L3 group. Twelve cores of other work were charged on uu. The direction of the compile difference changed between pairs. Two samples per route under these conditions leave the speed effect unresolved, even though both observed execution intervals favored the checked route.

## Repeating the measurement on uu

The [timing family](gate/55-nanopass.ts) selects the same pinned input and oracle for both implementations. Use a new label for each run. Once linked, this configuration changes the timing command in this worktree. Unlink it before running other benchmark families.

```sh
ticket=ttmp/2026/12/13/CTK-NANOPASS-001--nanopass-scheme-compilation
npm run -s gate -- link "$ticket/gate"
OUT="$ticket/sources" tools/bench/uu.sh scheme-np-bd4c984
npm run -s gate -- unlink
```

The [launcher](scripts/02-measure.sh) alternates which implementation runs first in a pair. The [observer](scripts/03-measure.mjs) records the source-to-Mid interval and the separate invocation including reference comparisons. Two pairs balance the order, but they cannot estimate a stable distribution or resolve small differences. Report every sample and inspect the calibration state file.

## Expanded checkpoint

[Gate r5676](../CTK-REPRO-001--compiler-research-reproductions/sources/gate-r5676.txt) passed 83 tests per mode on both x64 and Arm64 for this application and the x64 typecheck. Earlier verdicts in this ticket refer to the indicated historical revisions.

## Parent research program

[CTK-REPRO-001 · Compiler research reproductions](../CTK-REPRO-001--compiler-research-reproductions/index.md)

## Working material

- [Reading notes](sources/01-reading.md) and [probe output](sources/probe.txt)
- [Reproducible experiment](scripts/01-probe.mjs)
- [Captured whole-program observations](sources/chibi-results.txt)
- [Research diary](log/01-research-diary.md)
- [Tasks](tasks.md) and [change history](changelog.md)
