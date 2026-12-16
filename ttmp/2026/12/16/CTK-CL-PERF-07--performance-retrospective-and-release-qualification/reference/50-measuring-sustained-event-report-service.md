---
Title: Measuring sustained event report service
Ticket: CTK-CL-PERF-07
Status: active
Topics:
    - testing
    - tooling
DocType: reference
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/gate/82-service.ts
      Note: Isolated service checks and uu timing
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/50-ctk.mjs
      Note: Image service and activation counters
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/50-drive.py
      Note: Fresh worker schedule and exact oracle
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/50-sbcl.lisp
      Note: Pinned reference worker and GC hooks
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/51-summary.py
      Note: Distribution and collection replay
ExternalSources: []
Summary: Matched request distributions over ASDF, CL-PPCRE and Alexandria on CTK and SBCL.
LastUpdated: 2026-12-16T13:19:19.449299772-05:00
WhatFor: Separate recurring service work from bootstrap and check collection overlap.
WhenToUse: When interpreting warm single-client throughput and latency.
---

# Measuring sustained event report service

## The question and the supported workload

Does the application spend its time in garbage collection, or does it remain expensive between collections? A process elapsed time includes image loading, compilation and exit. It cannot isolate the recurring work. This experiment uses one client and one fresh worker, one request at a time after verified readiness. Its domain is the checked-in seven-line [event file](../../../../../../apps/common-lisp/examples/event-report/events.txt), its application and the three dependency trees from the CL-017 pinned manifest. It measures this file in a warm filesystem cache. No concurrency, arbitrary client data, cold IO or open-loop arrivals enter this design.

Each REPORT invokes `WITH-OPEN-FILE`, the real `EVENT-REPORT:SUMMARIZE`, including the CL-PPCRE scanner, and printing of both values. The expected answer comes from `report(1)` in [PERF-01](../../CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/scripts/03-events.py). For each service in order it contains the request count, error count, slow count, mean duration and median duration in milliseconds. The second list contains rejected line numbers. The complete wire response is one ASCII line with a terminating newline.

```text
((("api" 3 1 1 300 249) ("ledger" 2 1 1 510 510) ("worker" 1 0 0 12 12)) (3))
```

## The two sides of the pipe

```text
           CL-017 pinned archives + checked-in event application
                 ┌──────────────────┴────────────────────┐
        PERF-01 prepare + observe                 CL-017 reference()
        verify_row + app.core SHA                 check.lisp + ASDF
                 └──────────────────┬────────────────────┘
                             fresh private copy
                     CTK restore or SBCL source load
                                   │
       client    <──── READY + checked response ────   worker
                 ──── REPORT or PING ──────────────>
       clock     <──── complete response line ──────   repeat
                 ──── STATS outside each block ────>
                            close + wait4
```

The Python driver imports the PERF-01 workload via `runpy`. It calls `prepare(root,pinned)`, `observe(...,'build',...)` and `verify_row` once, verifies source and manifest hashes and checks the private copy of `app.core` at each CTK boundary. The SBCL reference uses [20-reference.mjs](../../../15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/20-reference.mjs) with `26-reference.lisp` and the same source trees. The process loads the generated `check.lisp`. This already forces a reference application load. Each worker proves the result before a measured block. Bootstrap paths differ, so we exclude them from request latency and throughput. Peak RSS from `wait4` still spans the whole process.

| Worker | Installation at image restore | Reason for including it |
|---|---|---|
| vm | Session default | Cost without a native compiler |
| entry | `onEntry(native(nativeWindow)).when(e => e.id !== 0 && e.file.startsWith('/event-report/'))` | Same selected functions as PERF-01 |
| group | `onInstall(native(nativeWindow)).when(e => e.file.startsWith('/event-report/')).groupBy(e => e.file)` | Eager preparation in application-file groups |
| sbcl | SBCL 2.1.11.debian, pinned ASDF 3.3.7.3 and application dependencies | Independent implementation of the same file and output contract |

Native invocations must advance for actual requests on the two selected CTK policies and stay still on cached replies. Both retain the dependency code in the VM. Selection and install timing differ. Comparing them cannot isolate grouping alone. Each session must release all linked code at shutdown.

## Trial design

The simplest comparison would put all VM samples first, then all native and reference samples. That would tie each implementation to one point in host time. Use one balanced four-row crossover instead. Number the engines `vm,entry,group,sbcl` starting at zero. Add each rotation to `0,1,3,2` modulo four. Each implementation occupies each position once and each ordered predecessor pair appears once within rows. Alternate block order by position so each implementation runs PING first in two workers.

```text
for rotation in 0..3
    for position, engine in balanced_order(rotation)
        start fresh copy and check READY, PING and REPORT exactly
        for block in [PING, REPORT] or its reverse
            snapshot counters
            begin block clock
            repeat 1000 times
                start request clock
                write one command and flush
                read through newline
                stop request clock
                verify all bytes against the oracle
            end block clock
            snapshot counters
        stop worker and collect process resource usage
```

The correctness run executes each engine once, checks two replies of each kind to exercise repeatability and reads no latency clock. The timing run uses 1,000 requests of each kind per measured process for 0.1 percentile point rank resolution, including ten observations beyond the nearest-rank p99. Keep the original ordered values and report median, nearest-rank p95 and p99, maximum and total requests per block second by worker. A block includes client validation. A request ends before validation. With only four workers per engine and temporally correlated requests, an empirical p99 describes these samples only.

PING returns the same previously computed bytes and traverses the same pipe, command loop and counter sampling. It gives context for scheduling and dispatch cost. We do not subtract it. A one-way in-process call would omit exactly those costs. A separate SBCL startup comparison belongs in the cold-start study.

## Collection attribution and limits

Capture cumulative Lisp heap counters before and after each block. Mark response indices for which the CTK heap collection counter advanced or an SBCL after-GC hook ran since the previous response. Inspect how many of the ten largest observations have such a mark and compare the distribution with unmarked requests. Record the stack, native links, word traffic, live heap and process memory where the implementation exposes them. PING exercises the same instrumentation. The [uu probe](../sources/50-probe-uu.txt) established that the installed SBCL 2.1.11.debian exposes `SB-KERNEL::CONTROL-STACK-USAGE`. This counter is internal to that version and sampled outside request handling. It cannot give a peak.

These marks are temporal associations. They cannot measure time spent in the collector. Bookkeeping may allocate. A mark can include a collection between commands, and CTK's tagged heap cannot see V8 collection. CTK allocation counts and SBCL bytes consed have different units. No inferred pause time, V8 attribution or causal claim follows from these counters. A request without a marked collection can still pay for allocation.

## Reading the implementation

Follow the files in execution order. A worker is one process serving both kinds of requests against a single loaded application.

1. [82-service.ts](../gate/82-service.ts) imports the CL-017 data recipe. Gate requests the pinned archives and supplies the source directory. [50-time.sh](../scripts/50-time.sh) delegates affinity and host state capture to the standard `tools/uu/timed.sh`.
2. [50-drive.py](../scripts/50-drive.py) imports the original producer with `runpy.run_path`. `run` prepares a single image. The producer record carries `trial=check` because it does no timing even in the measured file. Every worker has a fresh directory. The controller verifies file hashes before and after each worker and reads the complete response including the newline.
3. [50-ctk.mjs](../scripts/50-ctk.mjs) configures `systems(...).sources(...).artifacts(...)` inside the image restore callback, binds the chosen compiler and calls `resume()`. Calling `s.start()` invokes the saved `PERF-REPORT` definition, which wraps both returns of `summarize` in one list. `printer(s.world).print(...)` prints that list. `session.describe()` takes snapshots outside both clocks. Only `heap.describe().collections` is read for each response.
4. [50-reference.mjs](../scripts/50-reference.mjs) invokes the original CL-017 source preparation and checks its full `REPORT` output through Python. [50-sbcl.lisp](../scripts/50-sbcl.lisp) uses the same registry in private copies and calls the same Lisp function via [summary.lisp](../../../../../../apps/common-lisp/examples/event-report/summary.lisp). `SB-EXT:*AFTER-GC-HOOKS*` increments a counter. `SB-EXT:GET-BYTES-CONSED` reports cumulative bytes, including bookkeeping.
5. [51-summary.py](../scripts/51-summary.py) verifies the full ordering, worker versions, command counts, digests, heap marks, link and image invariants before computing distributions from the ordered samples. The replay reads the producer and oracle but never executes a worker.

### Reading a measurement record

| Field | Meaning |
|---|---|
| `rotation,position,engine` | Worker identity within the crossover |
| `ready` | Engine version and, on CTK, links at restore before the first report and grouping evidence |
| `blocks[].latency_ns` | Ordered caller observations for either REPORT or PING |
| `blocks[].elapsed_ns` | Block wall time, including response validation and updating the SHA-256 digest |
| `blocks[].before,after` | Cumulative counters and point measurements at each block boundary |
| `blocks[].after.marks` | Zero-based response indices whose observed collection count changed |
| `lifetime.peak_rss_kib` | Linux process peak over load, requests and shutdown |
| `closed` | CTK mapping release evidence, empty for SBCL |

Each block uses a fresh set of indices. `STATS` returns and clears the indices accumulated since the previous snapshot. Read `after.marks` to describe the measured block. The first `before.marks` can include readiness. A mark does not encode how many collections occurred. Use the difference between `after.heap.collections` and `before.heap.collections` for that. The marked time percentage is the sum of complete response times at marked indices divided by the sum for the block. It includes application computation during those same requests.

The per-worker table uses microseconds for request statistics. The range table reports the median, minimum and maximum *across worker summaries* and gives the number of workers that contributed. For example, a block with no collections has no marked median. It contributes zero marks, and no value for the marked median. Splitting each ordered block into equal halves is a descriptive check for drift. No observations are discarded for warm-up after readiness.

### Reproduction

Run from the repository root in a separate worktree with installed workspaces, the normal Gate route and no other ticket configuration. The timing job reserves its CPU through the repository wrapper. The commands below set the route only for that invocation.

```sh
ticket=ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification
route=ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet
npm run -s gate -- link "$ticket/gate/82-service.ts"
"$route/gate" test --base 2bae4e0 --suites cl/service-probe,cl/service,cl/service-sbcl
PATH="$(pwd)/$route:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" \
  OUT="$(pwd)/$ticket/sources" tools/bench/uu.sh clperf07-service
npm run -s gate -- unlink 82-service.local.ts
python3 -B "$ticket/scripts/51-summary.py" "$ticket/sources/clperf07-service.jsonl"
python3 -B "$ticket/scripts/51-summary.py" "$ticket/sources/clperf07-service.jsonl" --ranges
```

Use a fresh timing label for another run so that the original observations survive. The last two commands can be run independently on saved data.

## Checks before timing

[Gate r11049](../sources/50-first.txt) ran all three checks from the branch based on `2bae4e0`. Each check required the exact reply to PING and REPORT at readiness and twice more per command. The worker records show which paths executed.

| Worker log | Runtime | Two REPORT allocations across CTK policies | On-entry links | Grouped links |
|---|---|---:|---:|---:|
| [uu](../sources/50-first-uu.txt) | Node v24.18.0, x86-64 | 434 | 8 | 4 |
| [bling](../sources/50-first-bling.txt) | Node v26.8.1, AArch64 | 414 | 8 | 4 |
| [uu reference](../sources/50-first-sbcl.txt) | SBCL 2.1.11.debian | Different counter units | — | — |

Each image was independently built on its host. Allocation totals matched **within** a host for all three CTK policies and differed between images. The check cannot isolate a host, runtime version or image-state effect. The timed CTK comparison shares a single producer and verifies the SHA-256 of each image copy.

On both hosts the grouped installer selected 15 units in four files. Each of the two native policies made 602 native invocations over the pair of reports and released every mapping. In [machine.ts](../../../../../../apps/common-lisp/src/world/machine.ts), `native.invocations` counts invocations of Native code from the dispatcher. The `instructions` count advances on VM dispatches. Neither is a processor instruction counter. Matching results, group selection and execution are checked independently. No latency estimates come from this run.

## Measured result

**The eleven slowest reports in every CTK worker were exactly the eleven reports marked for tagged-heap collection. Typical latency remained high between collections.** In each VM worker the median unmarked report still took between 14.03 and 14.52 ms. Across the SBCL workers median report latency ranged from 56.74 to 59.57 µs. The typical difference cannot be assigned to the time spent inside those eleven CTK collections. Allocating, initializing and accessing objects can still cost time throughout the workload. V8 collection remains unobserved here.

[Gate r11054](../sources/50-time.txt) ran tree `d984a5b730703dfa` from `a02cbd7+`. The additional worktree files were check receipts. The [host record](../sources/clperf07-service.state.txt) shows 310 seconds on CPU 15 on uu, including bootstrap, worker creation and shutdown. The job used the timing slot while other suites ran on other CPU groups. The archived [17 records](../sources/clperf07-service.jsonl) contain an unclocked producer and the 16 measured workers. Node v24.18.0 restored identical private CTK image copies, SHA-256 `9f93cd295f2f6fb62667453dbd6e5ba13243b4739d34f9f76a48265083d6cdd9`. The SBCL workers loaded the same pinned source application. All 16,000 REPORT and 16,000 PING responses passed the exact oracle, in addition to readiness checks.

### Caller-observed service

Each cell except the largest observed time is the median of four **worker statistics**. The [worker table](../sources/50-workers.tsv) contains each independently computed median, p95, p99, maximum and throughput with its memory, execution and collection counters. The [ranges](../sources/50-ranges.tsv) give minimum, median and maximum across workers. The use of four processes per engine describes one crossover. It does not support production tail guarantees.

| Engine | Median ms | p95 ms | p99 ms | Largest observed ms | Reports/s | Lifetime peak MiB |
|---|---:|---:|---:|---:|---:|---:|
| VM | 14.299 | 24.087 | 55.326 | 104.179 | 63.21 | 394.60 |
| On entry | 15.426 | 26.151 | 55.320 | 99.890 | 59.05 | 407.78 |
| Grouped install | 16.042 | 26.788 | 58.078 | 110.039 | 56.01 | 410.97 |
| SBCL | 0.05833 | 0.07118 | 0.07767 | 0.24647 | 16,296.44 | 158.71 |

The ratio of the VM and SBCL median-of-medians is approximately 245. The reference's setup includes a source compiler, so its peak RSS cannot be treated as memory required for one request. The two native configurations had a higher median latency than the VM in all four rotations. On-entry had the lower median of the two in three rotations and grouped install in one. This crossover does not establish a general ranking of preparation strategies.

| Cached reply | Median µs | p95 µs | p99 µs | Largest observed µs | Replies/s |
|---|---:|---:|---:|---:|---:|
| VM | 27.02 | 36.17 | 149.10 | 2,390.71 | 31,054 |
| On entry | 26.23 | 31.85 | 144.28 | 2,413.05 | 33,862 |
| Grouped install | 26.40 | 31.83 | 142.35 | 2,385.91 | 33,147 |
| SBCL | 9.85 | 11.26 | 14.12 | 59.44 | 92,408 |

The control is material to interpreting a 58 µs SBCL report. Cached Node medians also depended on block order. When PING came first the medians spanned 29.25–30.83 µs. When it followed REPORT they spanned 21.66–24.79 µs. The control measures the whole cached path. Subtracting its median from the report median would not produce a measurement of application CPU cost.

### Where collections appear

Each CTK REPORT block recorded 208,758 tagged allocations and eleven collections. Every CTK worker marked exactly the following response indices, starting at zero.

```text
3  94  185  277  368  459  550  641  733  824  916
```

The nearest-rank p99 is observation 990 after sorting 1,000 latencies. That observation and all ten above it had marks in every CTK worker. The alignment is reproducible for the shared image and input. Treating the 132 events as independent trials would overstate the evidence. Neither SBCL REPORT nor any PING block recorded an observed Lisp collection.

| CTK policy | Median marked ms | Median unmarked ms | Worst unmarked ms | Range of response time in marked requests |
|---|---:|---:|---:|---:|
| VM | 64.931 | 14.243 | 46.419 | 4.47–4.89% |
| On entry | 67.074 | 15.375 | 52.886 | 4.40–4.52% |
| Grouped install | 69.423 | 15.982 | 42.301 | 4.42–4.65% |

The percentages include the normal processing done in each marked request. A reduction confined to the observed response time of those requests has little scope to change total throughput, even though a large part of the empirical tail is concentrated there. A change in allocation behavior could also affect other requests. The current experiment gives no estimate of that effect.

Each CTK REPORT block started at 126,369 used words with capacity 131,072 and ended at 250,581 with capacity 262,144. It reclaimed 1,393,632 words and moved 41,888 words. Used words include objects that might die in the next collection. Growth between two snapshots does not establish a leak. SBCL reported approximately 12,320 bytes consed per report. That value cannot be divided by CTK's object count to estimate a relative allocation cost. CTK's maximum recorded activation depth was 40. The SBCL worker's point sample in the command loop was 4,312 stack bytes.

### What the selected compiler changed

| CTK policy | VM dispatches/report | Calls/report | Native invocations/report | Words in/out per report | Links | Live code bytes |
|---|---:|---:|---:|---:|---:|---:|
| VM | 25,098.893 | 3,618.536 | 0 | 0 / 0 | 0 | 0 |
| On entry | 23,555.893 | 3,599.536 | 301 | 577 / 714 | 8 | 118,880 |
| Grouped install | 23,555.893 | 3,599.536 | 301 | 577 / 714 | 4 | 86,424 |

Both selective policies removed 1,543 VM dispatches per report, about 6.15%, while adding 301 native invocations. Grouping reduced linked code and did not change the observed request work counters. The large residual VM instruction count is a reason to examine library execution and service transitions before expanding the native selection. It does not attribute instruction cost to any specific function.

**Readiness is weaker than stable performance.** Across workers the median VM latency in the first half of the block was 15.59 ms and in the second half 13.02 ms. The analogous pairs were 16.89 and 14.29 ms for on-entry, 17.13 and 14.94 ms for grouped install and 60.06 and 57.36 µs for SBCL. All twelve CTK workers improved in their second halves. This experiment deliberately retains those observations. It measures service from checked readiness over a finite 1,000 requests.

### Decision

Keep the VM as a control for this application. Retain grouped preparation as an option when linked bytes and code ownership matter. These measurements do not support switching the service to either selected native configuration for higher throughput. Separate the next latency experiment into an investigation of collection-associated tail cost and an investigation of recurring work in the 989 unmarked reports per CTK worker.

## Later

- Separate V8 tracing needs a matched instrumentation study because collector callbacks themselves perturb latency.
- Concurrent clients need an explicit arrival model and queueing telemetry.
- Larger varied input files need new checked application oracles and separate controls for filesystem state.
