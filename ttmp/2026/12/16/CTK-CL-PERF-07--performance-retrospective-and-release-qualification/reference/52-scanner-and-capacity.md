---
Title: Scanner and capacity
Ticket: CTK-CL-PERF-07
Status: active
Topics:
    - testing
    - tooling
DocType: reference
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/gate/83-service-heap.ts
      Note: Gate correctness and controlled timing
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/52-ctk.mjs
      Note: Compaction and scanner instrumentation
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/52-drive.py
      Note: VM heap comparison and work invariants
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/52-summary.py
      Note: Matched worker and individual pause replay
ExternalSources: []
Summary: Four-way comparison of event-report heap scanner and starting capacity.
LastUpdated: 2026-12-16T13:48:37.148264501-05:00
WhatFor: Distinguish time spent inside compaction from the rest of each marked response.
WhenToUse: Before changing Lisp heap policy for latency or memory.
---

# Scanner and capacity

## Why run a second experiment?

In the [service baseline](50-measuring-sustained-event-report-service.md), each CTK worker collected eleven times over 1,000 REPORT commands. All eleven corresponding requests ranked as the slowest in their blocks. A collection count cannot reveal its duration. The next experiment measures time inside the existing collector and changes two factors independently, using the same application, input, response oracle and VM execution.

The supported domain is one fresh restored VM per worker, a trusted private copy of the pinned event-report image, a single in-flight request over pipes, and the two existing heap implementations on the Gate hosts. The timing campaign runs on uu only. It describes this application under these capacities. It cannot establish a general heap default or compare arbitrary Lisp implementations.

## What the compiler and runtime do

[Heap.make](../../../../../../apps/common-lisp/src/world/heap.ts) reserves a word for the stable handle and stores the fields after it. A word occupies eight bytes in a `BigInt64Array`. A full arena can trigger `compact`. The collector marks exactly the registered roots, construction arguments and reachable edges, updates weak references, compacts live payloads in place, maintains slot metadata and retires side-table owners. Handles survive movement. The allocator can subsequently grow the arena and copy the live prefix. The growth copy is **outside** the timed `compact` call.

[NativeHeap](../../../../../../apps/common-lisp/src/node-heap.ts) inherits allocation and compaction. It replaces the scan of the marking queue with a variant using [heap-scan.c](../../../../../../apps/common-lisp/src/world/heap-scan.c) for callback-free edges. Metadata callbacks still run in JS. It does not change the liveness rule, collector scheduling policy or Lisp execution engine. Call `scanner()` before restore in native-scanner arms and record that independent setup cost. [restoreImage](../../../../../../apps/common-lisp/src/world/image.ts) explicitly collects and verifies after decoding the image. Even a heap that never fills during restore will therefore enter its scanner. Eager preparation separates addon compilation from that mandatory restore cost.

```text
REPORT → Session.start() → allocations → Heap.make()
                                            │ full
                                            ▼
                            ┌── timed Heap.compact ──┐
                            │ JS or native scan      │
                            │ weak processing        │
                            │ move and retire        │
                            └────────────────────────┘
                                            │
                            grow if necessary, allocate, resume
                                            │
                                 print and flush answer
```

## Factorial design

| Label | Heap class | Initial words | Interpretation |
|---|---|---:|---|
| js | Heap | default | Existing policy |
| c | NativeHeap | default | Isolate scanner at the default size |
| js-large | Heap | 524,288 | Isolate initial capacity under JS scanning |
| c-large | NativeHeap | 524,288 | Check for an interaction |

The baseline ended with 262,144 words of capacity. One more allocator doubling is 524,288 words, or 4 MiB of arena capacity. This is a controlled change to `initialWords` only. No forced change to the maximum, growth policy or metadata sizing. The simplest alternative is comparing only js and c. That would vary cost per scan but leave pressure unchanged. A second size can move p99 below the frequency of collections while rare pauses remain expensive. A full size sweep would require more experiments than this first question.

Use the baseline's balanced schedule and cached control, mapping its four positions to the four heap configurations. Run two REPORT and two PING checks per worker, then 1,000 per block in the full crossover for the same p99 resolution. Each group of four starts from copies of the same producer. No native Lisp code is installed.

## Measurement and checks

```text
prepare and verify one PERF-01 source image
for each worker in crossover
    prepare scanner if applicable
    heap = HeapClass({ initialWords })
    observe compact and native scan dispatch
    session = restore(bytes, configureSystems, undefined, new World(heap))
    cache one real result, verify both commands
    for each block
        snapshot heap, process and execution counters
        exchange checked lines through the baseline controller
        attach each compact interval to its zero-based request index
        snapshot counters
    force a full collection outside the block and verify the arena
    compare live counts and semantic checks across arms
    close, release and account lifetime resources
```

Use the CL-016 `41-ctk.mjs` wrapper around `heap.compact`. Timing mode records monotonic wall time inside each call. The worker process does not read clocks in correctness mode. Keep the original per-response collection count checks so the two instruments can be reconciled. Count entry into the native scan implementation and verify dispatch even when no automatic collection occurred in a short check. A small Gate probe must validate the interception before using it in the full experiment.

- Verify every response byte and its sequence digest. Confirm zero native Lisp invocations and links. Check aggregate work using tagged allocation count, words allocated, VM instructions and calls. Compute allocated words as the change in `usedWords + reclaimedWords`. Counts must be compared within a shared image.
- After timed work, call `collect()`, `verify()` and the real application again. Compare live object and word counts and the resulting report. Check the scanner's capture offsets against the independent PERF-01 token oracle. These are explicit observations of application state. They do not prove equivalence of all Lisp state.
- Preserve startup phases, RSS, V8 heap and array buffer readings, arena capacity and free words. Report lifetime peak RSS separately because the forced validation also runs in the process. Compare resource readings within the same phase.
- Attribute collector wall time separately from total round-trip latency. A timer around `compact` includes root traversal, movement, host callbacks and any overlapping V8 pauses or preemption. It excludes arena growth and normal allocation fast paths. The simplest external mark count cannot distinguish short from long collections.
- Compare empirical p99, maximum, per-mark durations and total collector fraction as well as median throughput. Moving collections below one percent of requests can lower p99 without improving the worst response. A cached reply gives the transport control. No subtraction of independent quantiles.

## Reproducing the experiment

The initial [instrumentation probe](../sources/52-probe.txt) passed on both hosts in r11058. A forced collection passed through the wrapper once on each heap, and [only NativeHeap invoked the scanner hook](../sources/52-probe-uu.txt). A separate [application check](../sources/52-first.txt), r11061, used `TK_CHECKS=1` on [uu](../sources/52-check-uu.txt) and [bling](../sources/52-check-bling.txt) with two responses per block. After validation's full collection, all four workers in the uu image agreed on 14,353 objects and 123,350 live words. The bling image gave 14,352 objects and 123,351 words across its four workers. Both host checks compared full reports, regex offsets, current package and saved random-state counter within their own image.

Run the following through the normal Gate route, with a clean local Gate configuration and a new timing label when repeating the campaign. The last three commands replay the original observations without starting a workload.

```sh
ticket=ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification
route=ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet
npm run -s gate -- link "$ticket/gate/83-service-heap.ts"
"$route/gate" test --base 2bae4e0 --suites cl/service-scan-probe,cl/service-heap
PATH="$(pwd)/$route:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" \
  OUT="$(pwd)/$ticket/sources" tools/bench/uu.sh clperf07-service-heap
npm run -s gate -- unlink 83-service-heap.local.ts
python3 -B "$ticket/scripts/52-summary.py" "$ticket/sources/clperf07-service-heap.jsonl"
python3 -B "$ticket/scripts/52-summary.py" "$ticket/sources/clperf07-service-heap.jsonl" --events
python3 -B "$ticket/scripts/52-summary.py" "$ticket/sources/clperf07-service-heap.jsonl" --ranges
```

### Implementation and record format

- [52-drive.py](../scripts/52-drive.py) imports `50-drive.py` via `runpy`. It keeps the PERF-01 producer and exact oracle, the original schedule, the entire baseline pipe client, the host timing boundary and the worker verifier. The original launcher fixes the CTK executable name. A short dedicated launcher selects the instrumented worker and uses the same `wait4` accounting. This leaves the baseline executable and controller unchanged.
- [52-ctk.mjs](../scripts/52-ctk.mjs) constructs the selected heap, forwards `compact(args)` exactly once and preserves any in-flight roots. It stores an interval with the response index plus heap snapshots before and after. The timer excludes both snapshots and the allocation of that interval record. The client still observes the full instrumented request. The native scan counter increments only during compaction, excluding unrelated reachability queries.
- The worker's `ready.phase` contains separate monotonic nanoseconds for addon preparation where applicable, heap construction, file read plus World construction and image restoration, then the first real report. Their sum excludes Node process startup, imports, protocol setup and delivery. `ready.setup.intervals` contains compactions through that first report. Their time is already included in the corresponding phases.
- Each `blocks[].after.intervals` list contains the compactions inside the block. Match `index` against the zero-based `latency_ns` array. The reader verifies every interval lies within its request's wall duration and that the set of indices agrees with the independent counter changes. `closed.forced` records the distinct collection after the last block. No setup or forced interval enters the block's latency distribution.
- [52-summary.py](../scripts/52-summary.py) uses the [baseline statistics](../scripts/51-summary.py) for ranks and collection marks. It adds observed compaction duration, allocation, RSS and heap metrics, with a second view for individual GC events. `service_peak_mib` is the process high water through a block's end and includes startup. `peak_mib` includes final validation too. `rss_after_mib` is the point sample at block end.

## Results

**Starting with four MiB of arena capacity moved the collection frequency below one percent of reports. That reduced p99 and made the median, throughput and median worker maximum worse.** The scanner substitution alone did not reduce the median time spent in compaction. Neither change warrants a new default on this evidence.

[Gate r11064](../sources/52-time.txt) ran tree `ca616400dde18175` from commit `de9cb0b+` with an untracked correctness receipt. The [timing slot](../sources/clperf07-service-heap.state.txt) was CPU 11 on uu for 260 seconds. The [archive](../sources/clperf07-service-heap.jsonl) contains one unclocked producer, 16 measured workers, 16,000 REPORT responses and 16,000 cached controls. All used one application image with SHA-256 `3d0ff9ec4e29b276ac46e6cc94b6cc75c768a8b1864abaac9ae192f085639313`. The earlier r11054 used a different processor slot and image and lacked the direct timing instrumentation. Compare the four configurations **within r11064**. The two runs do not form a before-and-after speed measurement.

### Caller latency and work

Each value below is the median of four worker statistics unless labeled otherwise. The [per-worker table](../sources/52-workers.tsv) and [ranges](../sources/52-ranges.tsv) preserve the replication units. The maximum column uses the median of per-worker maxima, not the largest value pooled across all reports.

| Configuration | Median ms | p95 ms | p99 ms | Worker max ms | Reports/s | PING median µs |
|---|---:|---:|---:|---:|---:|---:|
| JS default | 9.792 | 17.313 | 43.256 | 75.140 | 91.23 | 24.73 |
| C default | 9.386 | 17.371 | 43.600 | 74.088 | 91.66 | 24.52 |
| JS large | 10.845 | 17.222 | 23.299 | 82.276 | 84.56 | 24.25 |
| C large | 11.001 | 17.712 | 24.143 | 97.555 | 84.22 | 24.13 |

The maximum individual response was 83.09 ms for JS default, 88.42 ms for C default, 87.52 ms for JS large and 108.38 ms for C large. For each scanner, switching to the larger arena raised median response latency and lowered throughput in all four rotations. PING does no Lisp work and observed zero compactions. Each REPORT block across all 16 workers performed exactly the same aggregate work under the measured counters.

- 25,102,230 VM dispatches and 3,618,866 calls, with no native Lisp links or invocations.
- 208,669 tagged allocations occupying 1,517,538 words, including headers.
- 14,353 live objects occupying 123,350 words immediately after the final forced collection.
- Identical post-collection report, offsets, current package and random-state counter.

The shared workload constrains what changed. It does not identify the cost of constructing or accessing any individual object.

### Direct compaction timing

| Configuration | Compactions / 1,000 | Median compact ms | Worker max compact ms | Total compact ms | Share of response time |
|---|---:|---:|---:|---:|---:|
| JS default | 11 | 36.633 | 53.205 | 421.745 | 3.817% |
| C default | 11 | 37.169 | 52.136 | 429.836 | 3.977% |
| JS large | 3 | 40.503 | 69.024 | 146.536 | 1.248% |
| C large | 3 | 48.953 | 84.856 | 169.858 | 1.459% |

The share for a worker is `sum(compact duration) / sum(caller latency)` over REPORT. It uses actual nested wall intervals. The measure includes everything inside `compact`, including other runtime activity that overlaps it. Even the highest measured share was 4.05%. This explains why a long individual pause can matter to latency without dominating total service time.

All sixteen workers had their longest collection and their slowest response on the first collection of the REPORT block. The [112 intervals](../sources/52-events.tsv) show how capacity separated the marked requests. These are zero-based indices.

```text
default     3  94  186  277  368  460  551  642  733  825  916
large     262 526  790
```

Default workers had a mark at rank 990 and on the ten observations above it. Large workers had three marks among the ten slowest observations and none at rank 990. The p99 change is therefore sensitive to crossing the rank boundary. It cannot be used to infer shorter pauses.

For a concrete example, the C large worker in rotation zero spent 93.969 ms inside compaction during its 108.384 ms response at index 262. That first collection moved 39,272 words and reclaimed 400,710. Its later collections moved 328 and 312 words. In the default worker the first collection moved 39,245 words but reclaimed only 7,531. These observations identify a large first relocation. The timer does not isolate moving from marking, weak processing or metadata rebuilding.

### Capacity and process memory

| Configuration | REPORT-start free words | REPORT-end free words | End RSS MiB | End array buffers MiB | Lifetime peak MiB |
|---|---:|---:|---:|---:|---:|
| JS default | 4,806 | 11,871 | 391.84 | 14.89 | 393.09 |
| C default | 4,806 | 11,871 | 393.79 | 14.91 | 395.51 |
| JS large | 398,022 | 82,605 | 412.22 | 26.20 | 413.97 |
| C large | 398,022 | 82,605 | 411.39 | 26.50 | 413.64 |

Both sizes started with 126,266 used words. The default arena grew from 131,072 to 262,144 words. The large arena remained at 524,288 words. They ended with 250,273 and 441,683 used words respectively, but converged to the same live set after collection. Free words are immediately available capacity, excluding any space recoverable through collection.

The larger final arena accounts for two extra MiB of addressable word storage. Median process peaks were about 18–21 MiB higher. The aggregate array buffer reading includes auxiliary typed arrays, the arena and other Node buffers. It is not an attribution by owner. The figures do not establish a leak or explain the whole RSS increase.

### Setup costs and decision

| Configuration | Setup collections | Scanner build ms | Restore ms | First report ms | Sum of setup phases ms |
|---|---:|---:|---:|---:|---:|
| JS default | 18 | — | 1,597.8 | 100.8 | 1,698.7 |
| C default | 18 | 86.6 | 1,612.6 | 98.4 | 1,799.8 |
| JS large | 1 | — | 1,530.0 | 82.0 | 1,610.1 |
| C large | 1 | 86.1 | 1,522.6 | 85.4 | 1,694.5 |

The final column takes a median over per-worker sums that include heap construction. Independent medians of phase durations need not sum to the same value. The large start avoided most setup collections. Its one remaining collection is expected at image restore. Both C scanner configurations paid for a fresh addon build in every new process.

Keep automatic sizing as the control for this service. The scanner option remains useful for separate experiments, but the observed throughput and compaction differences do not support promoting it for this workload. The strongest follow-up is to measure the first collection's mark, relocation and metadata phases separately, then test whether paying an explicit preparation cost before readiness can reduce worst-case latency at equal work. Report the extra setup expense and sustained throughput alongside the new tail.

## Later

- Longer runs and additional sizes require a new blocked comparison with a larger request budget.
- A different collector architecture needs its own correctness proof for roots, barriers, weak references and object movement.
- Separate measurements are needed to attribute V8 pauses or time in allocator fast paths.
