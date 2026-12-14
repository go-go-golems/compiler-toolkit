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

## Working material

- [Implementation diary](log/02-implementation-diary.md)
- [Reading notes](sources/01-reading.md) and [probe output](sources/probe.txt)
- [Reproducible experiment](scripts/01-probe.mjs)
- [Research diary](log/01-research-diary.md)
- [Tasks](tasks.md) and [change history](changelog.md)
