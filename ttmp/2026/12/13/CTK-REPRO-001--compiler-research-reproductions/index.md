---
Title: Compiler research reproductions
Ticket: CTK-REPRO-001
Status: active
Topics:
    - tooling
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Which compiler abstractions survive a change of architecture?"
LastUpdated: 2026-12-13T20:42:52.793400362-05:00
WhatFor: "Design and evaluate the compiler reproduction."
WhenToUse: "Before implementing or reviewing this study."
---

# Compiler research reproductions

Which compiler abstractions survive a change of architecture?

Start with [Research program and coverage matrix](./design-doc/01-research-program-and-coverage-matrix.md). The five implementations and the cross-study replay are on `ctk-repro/integration`. The design matrix records the original hypotheses. The pinned table has 1,240 unique passing events from 1,106 enclosing forms. Six consecutive observations share form 1099.

[Published Obsidian report](https://github.com/go-go-golems/go-go-parc/blob/90501bc6a16725f6f066b49d1a600b4773c6a847/Projects/2026/12/13/PROJECT%20REPORT%20-%20CTK-REPRO-001%20-%20What%20five%20compilers%20reveal%20about%20intermediate%20representations.md)

## Review on main

The research baseline below predates the Scheme call planner in main `30aa102`. The integration branch preserves known operators at L3, checks table arity and atomic entries before inferring groundness and exposes filter coefficients through `set('kernel', next)`. See the [integration probe](scripts/08-integration.mjs), its [observations](sources/integration.json), the [new five-way replay](sources/replay-after-main.json) and [diary](log/02-implementation-diary.md).

For a fresh checkout, use the rebased design commit `8685bfe` for the original `532e962`, `3441224` for `47d9de7` and `f24b060` for `6b9ca84`. These commits apply the original changes on the updated base. Earlier measurements in the report and guides describe the original source revisions. The initial review fixes are at `6666080`.

The [focused Gate run](sources/review-focused.txt) passed all 25 items for the revised applications in 5 minutes 9 seconds. The [paired Scheme measurements](../CTK-NANOPASS-001--nanopass-scheme-compilation/sources/scheme-np-6666080.jsonl) cover both routes on the whole Chibi file. Checkpoint `r5697` requested all 70 demands reached by the workspace change. After main introduced a moving collector, `2b309e6` merged `d13863c` and applied `HeapOptions` consistently to both routes. The [new probe](sources/integration-gc.json) found 258 known targets and 8,629 Mid values on each route. The [new timing](../CTK-NANOPASS-001--nanopass-scheme-compilation/sources/scheme-np-2b309e6.jsonl) covers the changed heap. Gate replaced `r5697` with `r5753` on the combined source. [PR 115](https://github.com/go-go-golems/compiler-toolkit/pull/115) records the final distributed verdict.

## Original verification

[Checkpoint r5676](sources/gate-r5676.txt) passed **95 of 95 items** on tree `ea45db6930053cbb`. Gate ran 94 and credited one previous result. This was a focused checkpoint of the five applications and Gate. Both x64 and Arm64 passed 146 tests in each check mode. All six typechecks passed on x64. Gate reported 285 passes and five skips. The final Arm Scheme job waited 3,702.793 seconds and ran for 179.755 seconds. The [job ledger](sources/jobs.txt) separates those intervals. Use `npm run -s gate -- db "$(cat scripts/06-jobs.sql)"` with the ticket's script path from the repository root.

The [broad test r5606](sources/gate-r5606.txt) and [first focused checkpoint r5663](sources/gate-r5663.txt) cover the first implementation. The timed trial r5653 passed all four observations of the complete Chibi program. The compile differences were +724.0 and −245.0 ms. There is no reliable speed conclusion.

## Child tickets in reading order

1. [CTK-AUTOMATA-001 · Automata and deterministic execution](../CTK-AUTOMATA-001--automata-and-deterministic-execution/index.md)
2. [CTK-NANOPASS-001 · Nanopass Scheme compilation](../CTK-NANOPASS-001--nanopass-scheme-compilation/index.md)
3. [CTK-MK-001 · Hosted miniKanren optimization](../CTK-MK-001--hosted-minikanren-optimization/index.md)
4. [CTK-HALIDE-001 · Halide algorithm and schedule separation](../CTK-HALIDE-001--halide-algorithm-and-schedule-separation/index.md)
5. [CTK-EGRAPH-001 · Equality saturation and extraction](../CTK-EGRAPH-001--equality-saturation-and-extraction/index.md)

## Measured results

Read the [technical report](./reference/01-what-five-compilers-reveal-about-intermediate-representations.md) for the algorithms, assumptions, worked examples and decision on shared APIs. The [replay](scripts/04-replay.mjs) measures which computations run again. Compare its [recorded output](sources/replay.json) to the last column. Counts there exclude input assignments.

| Study | Reference and observation | Main finding | Computations after edit |
|---|---|---|---|
| Automata | Racket automata-lib, 378 answers | Four reachable subsets become three states for words ending in ab. Product search finds no disagreement. | Reordering the alphabet reruns three stages. |
| Scheme | Pinned Chibi program, 1,240 events for each route | L0 to L3 adds 29,907 expressions. Both routes produce 173,798 Mid values. | Invalidating L2 reruns L2 and L3. |
| miniKanren | Hosted Racket implementation, 14 complete answer multisets | A ground branch join eliminates all four occurs checks in the example. One open path retains two. | Editing the query reruns both plans. |
| Image sums | Four Halide 21 fixtures and direct sums | A 3 by 3 output costs 27, 15 or 21 producer calls. Peak scratch is 0, 15 or 12 elements respectively. | A schedule change reruns only planning. |
| Equality saturation | Rust egg 0.9.5, 17 expressions | Joint greedy rewriting ties both extractors at 57 nodes. | Changing the match budget reruns search and extraction. |

All five use the same stage graph. Keep labelled transitions, Scheme language checks, relational terms, image regions and equality classes local. The two possible shared facilities discussed in section 8 still lack a second independent implementation with matching semantics.

See the [delivery receipts](sources/remarkable.txt) for the six original design guides.

## Beyond the initial fixtures

The first broad test r5606 passed 183 items. The focused checkpoint r5663 passed 75. Additional workloads followed those runs. Use `6b9ca84` for their compiler sources, test counts and replay. See [the request query](scripts/06-jobs.sql) for shared jobs. The first two runs describe the baseline only.

| Study and revision | Second workload | Remaining limitation and next discriminating test |
|---|---|---|
| Automata, `0bd2c03` | Maximal-munch scanner, priority-preserving quotient, 3,244 generated expression trees and a 256-state suffix machine | Failed lookahead can be quadratic. Measure rereads on a long run whose longer alternative fails at the end. |
| Scheme, `5fe6d7b` | 27 effect triples, escaping sibling closures and two resumptions inside a call | The routes share lowering and the Mid engine. Compare native execution once the same observer is available. |
| miniKanren, `e9771a7` | Three reusable physical indexes and complete rosters for 7, 14 and 21 days | Finite enumeration materializes all answers. Define prefix order and test recursive fair search before offering streaming queries. |
| Halide, `78446f8` | Signed separable filters, six more external fixtures, 65,280 derivative outputs and rolling storage | Expression interpretation and two fixed stages. A producer used by two differently scheduled consumers would require new lifetime analysis. |
| E-graph, `41e4ecc` | 126 sparse bilinear forms under two cost models. Saturation improves on one-sided grouping in 18 cases. | Full rebuild scans, trusted equations and tree cost. Compare materialized operations for shared row and column values. |

## Working material

- [Implementation diary](log/02-implementation-diary.md)
- [Reading notes](sources/01-reading.md) and [probe output](sources/probe.txt)
- [Reproducible experiment](scripts/01-probe.mjs)
- [Research diary](log/01-research-diary.md)
- [Tasks](tasks.md) and [change history](changelog.md)
