---
Title: Moving the first collection before service
Ticket: CTK-CL-PERF-07
Status: active
Topics:
    - testing
    - tooling
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Compare one explicit collection after readiness checks with demand-driven compaction.
LastUpdated: 2026-12-16T14:02:56.648050953-05:00
WhatFor: Measure whether moving relocation earlier can improve the maximum at equal work.
WhenToUse: Before trading preparation latency for lower service tails.
---

# Moving the first collection before service

## What is being tested?

In [the capacity experiment](52-scanner-and-capacity.md), each worker's first collection inside the REPORT block incurred its longest collector interval and coincided with its slowest report. That collection moved about 39,000 words. Later collections typically moved hundreds. Is the movement avoidable during service, and does moving it earlier reduce the worst response enough to justify the preparation cost?

Supported inputs are the same verified PERF-01 application image and event file, CTK's VM with the portable JS scanner, one closed-loop client and private fresh processes on the Gate hosts. We compare the full current collector at two initial capacities. The experiment does not introduce a collector, alter any production policy, or test arbitrary application startup hooks.

## Controlled change

| Variant | Initial words | After checked primer and before either measured block |
|---|---:|---|
| auto | Default | No explicit collection |
| prime | Default | One `heap.collect()` |
| auto-large | 524,288 | No explicit collection |
| prime-large | 524,288 | One `heap.collect()` |

`Heap.collect()` enters `compact([])` and returns heap statistics. [Heap.make](../../../../../../apps/common-lisp/src/world/heap.ts) separately controls growth on allocation failure. An explicit collection can make space and move objects without growing the arena. A later allocation can still trigger a second collection and subsequent growth. The smallest experiment would compare just the two default arms. The second capacity separates this interaction from relocation and costs one more matched pair in the existing four-way design. Use 524,288 words because it is the one further doubling chosen in the previous experiment.

```text
worker start after imports
    restore + first real report to populate cached answer
    READY → checked PING → checked REPORT
    receive first STATS
    ├─ auto    capture heap counts
    └─ prime   capture heap counts → collect once → capture interval
    record preparation elapsed, return first block snapshot
    run PING and REPORT in balanced order
    forced collection and semantic checks after both blocks
```

The control enters the same first snapshot at the same point. Install the hook there so the baseline controller checks both responses before it starts. Performing it when the image loads is simpler but misses allocations from the first two real calls. Performing it just before REPORT would move the intervention past PING in half the workers.

## Measurements

Use the existing balanced crossover in [50-drive.py](../scripts/50-drive.py), the verified image deployment and compaction wrapper from [52-drive.py](../scripts/52-drive.py) and [52-ctk.mjs](../scripts/52-ctk.mjs). The first snapshot contains the pre-intervention heap, elapsed preparation time and, when requested, the interval and separate wall cost of the explicit collection. All timing reads are disabled for checks. Each correctness worker verifies two requests per command. Each measured block contains 1,000 requests for the same one-in-a-thousand rank resolution as the prior study.

```text
preparation = worker wall time after imports through checked primer and intervention
charged time through 1000 = preparation + caller elapsed for 1000 checked REPORTs
first relocation = first REPORT compaction.after.movedWords - before.movedWords
```

The charged sum includes image restore and the explicit collection if requested. It excludes Node launch, module imports, diagnostic snapshots, the separate PING block and final validation. It is a sum of nonoverlapping phases, not a process lifetime. Collection time is already included in its corresponding phase and must not be added twice.

Record every measured request and compaction, median, p95, nearest-rank p99, maximum, throughput, first and worst collection indices, words moved, RSS, pre-service charge and charged total. Verify prepared and automatic workers have the same scanner, application replies, sequence digest, VM steps and calls, allocated words and object count. Verify the same post-collection live set, package and random state, report and regex capture offsets. A reduction in moved words without a lower maximum would falsify the simple explanation that the first slide determines the worst service cost.

## Later

- A production readiness API requires independent clients and a definition of acceptable startup versus service latency.
- Separating marking, movement, reclamation and metadata cost requires internal phase timers and perturbation controls.
