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
RelatedFiles:
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/gate/85-service-prime.ts
      Note: Joint Gate checks and preparation timing
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/52-ctk.mjs
      Note: First snapshot collection and timing boundary
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/53-drive.py
      Note: Explicit preparation verification
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/53-summary.py
      Note: Service charge and compaction replay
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

## Implementation and reproduction

[53-drive.py](../scripts/53-drive.py) provides the new four-arm schedule to the existing heap runner. The runner calls the same PERF-01 producer, creates fresh image copies, starts one worker per copy, uses the unchanged [50 pipe client](../scripts/50-drive.py) and reconciles the state and work invariants. The preparation check additionally requires exactly one extra collection at the first snapshot in the prime arms and an unchanged heap in auto arms. Every worker must have zero native scanner calls.

[52-ctk.mjs](../scripts/52-ctk.mjs) starts its local monotonic preparation clock after imports and records the end on the first STATS command. At that point the controller has verified the bytes returned for both PING and REPORT. The worker captures the pre-intervention heap and times a single call to `h.collect()` for primed workers. The automatic workers sample the same clock pair with no call. The intervention is the last interval of `blocks[0].before.intervals` for the primed variants. The matching before/after counters are `blocks[0].before.preparation.before` and `blocks[0].before.heap`. For an automatic worker the latter two must be identical.

[53-summary.py](../scripts/53-summary.py) imports the shared heap reader. It computes service distributions, adds charged phase timing and maps each explicit or automatic collection to its actual moved and reclaimed words. Read the individual REPORT intervals separately from the initial snapshot. The first mark is at a zero-based request index. If PING came first, the primer's measurements are still attached to the first block's initial snapshot.

[Gate r11078](../sources/53-first.txt) checked both the existing scanner experiment and the new control on each host. The [uu](../sources/53-check-uu.txt) and [bling](../sources/53-check-bling.txt) correctness workers returned matching outputs and final state within each host's image. The explicit primer moved only 93 words in uu's image and 39,057 in bling's. This is an important limit on explanations based on movement alone. Image and runtime version differ between the hosts. These unclocked observations cannot establish a causal effect of architecture.

The following commands assume the usual Gate route and no other linked ticket configuration. The 85 script imports the 83 configuration. Link only 85 for this experiment. Choose a fresh timing label when collecting new observations.

```sh
ticket=ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification
route=ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet
npm run -s gate -- link "$ticket/gate/85-service-prime.ts"
"$route/gate" test --base 2bae4e0 --suites cl/service-heap,cl/service-prime
PATH="$(pwd)/$route:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" \
  OUT="$(pwd)/$ticket/sources" tools/bench/uu.sh clperf07-service-prime
npm run -s gate -- unlink 85-service-prime.local.ts
python3 -B "$ticket/scripts/53-summary.py" "$ticket/sources/clperf07-service-prime.jsonl"
python3 -B "$ticket/scripts/53-summary.py" "$ticket/sources/clperf07-service-prime.jsonl" --events
python3 -B "$ticket/scripts/53-summary.py" "$ticket/sources/clperf07-service-prime.jsonl" --ranges
```

## Result and decision

**The extra collection shifted almost all first relocation into preparation at both capacities. At the default size it reduced the worst response in every rotation but increased time through 1,000 reports in every rotation. At the larger size the worst response increased in every rotation.** Movement by itself cannot explain these maxima. Do not add unconditional post-primer collection to the service.

[Gate r11086](../sources/53-time.txt) measured tree `20ed9ded92514234` from `4cd6823+` with a local timing receipt. [CPU 15 on uu](../sources/clperf07-service-prime.state.txt) ran the job in 248 seconds. The [raw archive](../sources/clperf07-service-prime.jsonl) contains a checked producer and 16 workers from one image, SHA-256 `1d5368d0985f2801a543e63eaa9ee1edfffcfd2adf2a888da82cab038820f367`. This is an independent build. Compare conditions within this crossover. The earlier results serve as motivation only.

Across all 16 workers the 1,000 real reports per worker required exactly 209,000 tagged allocations, 1,518,535 words, 25,097,926 VM dispatches and 3,618,480 calls. Every response, every offset check, the current package and the random state agreed. All final forced collections yielded 14,352 objects in 123,347 words. The controls performed no native Lisp work and no native scans.

### Where the first movement went

| Condition | Extra collection ms | Extra words moved | First service GC index | First service words moved | First service GC ms | Service GC count |
|---|---:|---:|---:|---:|---:|---:|
| Default, auto | — | 0 | 3 | 39,219 | 51.72 | 11 |
| Default, prime | 46.61 | 39,053 | 5 | 99 | 35.29 | 11 |
| Large, auto | — | 0 | 262 | 39,271 | 61.66 | 3 |
| Large, prime | 72.59 | 39,053 | 264 | 267 | 38.34 | 3 |

The time columns are medians of four workers. All four workers per condition agreed on indices, moved words and counts. Explicit collection reclaimed 2,945 words from 126,292 in use. Default free space increased from 4,780 to 7,725 words. Large free space increased from 397,996 to 400,941 words. Both first service collections moved two requests later, measured from index zero. Both configurations still collected as often *during service*. Including the extra intervention gives 12 instead of 11 and four instead of three. These counts exclude image restoration and the final forced validation.

### Caller and charged measurements

The [worker table](../sources/53-workers.tsv) includes each rotation's preparation, checked service block, charged sum and compaction evidence. The [ranges](../sources/53-ranges.tsv) use a median over independent workers for each statistic. In particular the max column below is a median over four worker maxima.

| Condition | Median ms | p95 ms | p99 ms | Worker max ms | Reports/s | Lifetime peak MiB |
|---|---:|---:|---:|---:|---:|---:|
| Default, auto | 9.014 | 16.736 | 39.909 | 73.840 | 97.79 | 390.84 |
| Default, prime | 9.816 | 17.269 | 41.221 | 55.752 | 91.34 | 400.14 |
| Large, auto | 9.752 | 16.134 | 22.959 | 72.333 | 93.38 | 412.42 |
| Large, prime | 9.268 | 16.677 | 21.505 | 94.874 | 97.15 | 406.80 |

| Condition | Preparation s | 1,000 reports s | Charged through 1,000 s | Largest observed report ms |
|---|---:|---:|---:|---:|
| Default, auto | 1.673 | 10.226 | 11.895 | 84.267 |
| Default, prime | 1.689 | 10.948 | 12.650 | 56.499 |
| Large, auto | 1.657 | 10.709 | 12.374 | 73.268 |
| Large, prime | 1.663 | 10.294 | 11.930 | 98.029 |

The charged column takes the median of the per-worker sums. Separate medians need not add to it. Default priming increased the charged total in all four rotations. Large priming reduced it in three of four. Median PING round trips ranged from 23.83 to 24.38 µs across conditions. The control times are separate from the service costs.

### Why a shorter first compaction can accompany a slower request

The [automatic collection intervals](../sources/53-events.tsv) contain 112 REPORT events. For all four large primed workers the first marked request at index 264 was the slowest response. The longest compaction came later at index 528. At index 264 the compaction measured only 39.1–41.0% of that response. In rotation zero it took 39.25 ms inside a 98.03 ms response. The matching unprimed worker recorded 62.22 ms of compaction inside a 72.75 ms response at index 262.

A substantial interval lies outside the measured collector call in the primed case. The experiment cannot divide that time between ordinary computation, allocator work outside `compact`, V8 activity, runtime compilation, scheduling or other effects. The changed request index is also a changed execution point. The evidence supports direct measurement of those phases before assigning a cause. It does not justify prescribing a startup collection for unrelated applications.

With only four fresh workers per condition, the observed direction across rotations matters more than decimal differences in one column. The goals also differ. A default-size operator with a hard maximum response objective would need independent repetition on representative images before considering this exchange of throughput for worst-case latency. The 93-word versus 39,057-word preparation contrast between the two check images makes that follow-up especially important.

## Later

- A production readiness API requires independent clients and a definition of acceptable startup versus service latency.
- Separating marking, movement, reclamation and metadata cost requires internal phase timers and perturbation controls.
