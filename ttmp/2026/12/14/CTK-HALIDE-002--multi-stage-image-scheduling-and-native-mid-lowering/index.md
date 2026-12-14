---
Title: Multi-stage image scheduling and native Mid lowering
Ticket: CTK-HALIDE-002
Status: active
Topics:
    - tooling
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Shared image producers, memory bounds and native CPU lowering"
LastUpdated: 2026-12-14T00:38:01.658618127-05:00
WhatFor: "Understand and validate image scheduling"
WhenToUse: "When modifying an image stage or its execution order"
---

# Multi-stage image scheduling and native Mid lowering

Study how a compiler can share a filtered image between consumers, infer the union of their input rectangles and run the selected schedule on a native CPU.

Start with the [intern guide](design-doc/01-compiling-a-shared-image-pipeline-to-native-code.md). For implementation evidence read the [diary](log/01-image-compiler-implementation-diary.md), [tasks](tasks.md) and [change history](changelog.md).

- [Baseline probe](scripts/01-baseline.mjs) and [measured work and storage](sources/baseline.txt)
- [Earlier study](../../13/CTK-HALIDE-001--halide-algorithm-and-schedule-separation/index.md)
- [Application](../../../../../apps/halide/README.md)

## Implementation evidence

The checked image graph, plan and executor landed in `c05bfef`. Native execution uses the [WASI transfer and integration work](log/02-native-execution-and-integration-diary.md) and the Mid lowering in `e30404b` with corrections in `9abdcf6` and `9aec376`. The public README shows a complete native session.

The [Halide 21 generator](scripts/02-pipelines.py) realizes each independent CPU program and writes a [fixture](../../../../../apps/halide/test/pipelines.json) with logical definitions and input bytes. The 227 comparisons include all eight materialization subsets on each graph, all strip heights through one beyond the image height, root and rolling, plus explicit inline. Native checks exercise representative loop shapes separately.

The [work probe](scripts/03-work.mjs) records [stage counts, scratch bytes and emitted values](sources/work.json). On the 5 × 7 directional output, sharing P through a rolling window and inlining B and D took 30 scratch bytes and 45 evaluations of P. Root needed 300 bytes for the same work. Inlining all stages took 175 evaluations of P. These are logical counts and exclude host transfers.

[Focused Gate request r6007](sources/gate-r6007.txt) passed all 13 items on the implementation at `9aec376`. The typecheck ran on x64. Both x64 and Arm64 passed 16 tests with checks enabled and 16 with checks disabled. The coordinator records combined branch validation separately.

## Full-frame and search measurements

Read the [integration diary](log/02-native-execution-and-integration-diary.md) for assumptions, time intervals and the two failed checks. The [first trial](sources/depth-c6b8b2c.jsonl) with its [CPU state](sources/depth-c6b8b2c.state.txt) preceded a TypeScript narrowing fix. The [second trial](sources/depth-a6cc069.jsonl) and [CPU state](sources/depth-a6cc069.state.txt) cover the final implementation. Both include the [recursive logic study](https://github.com/go-go-golems/compiler-toolkit/blob/f48f4ddd5672d47182155bae7dd2fdad8cf210c2/ttmp/2026/12/14/CTK-MK-002--fair-recursive-search-and-specialization-in-minikanren/index.md).

For the 640 × 480 directional filter the two passes visit schedules in opposite orders. Each run starts the host, transfers the image, calls the compiled filter and copies the typed result. The reference comparison is outside the interval. Each output matched all 307,200 scheduled result pixels.

| Placement | Scratch bytes | Mid values | First run (ms) | Second run (ms) |
|---|---:|---:|---:|---:|
| Inline all | 0 | 202 | 14.66 | 10.65 |
| Root | 2,460,160 | 259 | 12.25 | 15.35 |
| Rolling | 7,680 | 446 | 16.67 | 19.93 |
| Rolling P only | 3,840 | 330 | 15.93 | 18.43 |

Rolling P keeps three rows of 640 unsigned 16-bit pixels. It uses about 0.16% of root scratch and avoids recomputing P. Both rolling choices took longer than root in these runs. The generated loops use remainder operations to address a ring, and host startup and copying are included. These measurements cannot assign a separate cost to those operations. Inlining recomputes shared reads and uses no intermediate buffer. The table reports explicit scratch only, excluding the input, output, process memory and page padding.

The paired timing scripts and ticket checker require CTK-MK-002 as well. The Halide compiler and its tests run independently. Reproduce both applications from the integrated tree with an isolated timing reservation on uu. Use a new label for a new experiment. [The timing configuration](gate/55-depth.ts) invokes [the launcher](scripts/21-paired.sh) and [image script](scripts/20-timing.mjs).

```sh
ticket=ttmp/2026/12/14/CTK-HALIDE-002--multi-stage-image-scheduling-and-native-mid-lowering
npm run -s gate -- link "$ticket/gate"
OUT="$ticket/sources" tools/bench/uu.sh depth-repeat
npm run -s gate -- unlink
```

The [ticket checker](scripts/22-verify.py) runs from the repository root with Python, PyYAML and docmgr. It checks local references, frontmatter, fenced blocks, order reversal and digests for both studies.

## Combined verification

[Checkpoint r6013](sources/gate-r6013.txt) passed all 942 items across 68 demands in 44 minutes 32 seconds. The scheduler ran 929 items and reused 13. Both x64 and Arm64 ran 16 Halide and 50 miniKanren tests per check mode, with no skips in either application. The x64 typechecks passed. Gate also ran its own updated planner tests. The branch is `ctk-depth/integration`, based on `2543d3b`. Implementation and Gate configuration match `a6cc069`.
