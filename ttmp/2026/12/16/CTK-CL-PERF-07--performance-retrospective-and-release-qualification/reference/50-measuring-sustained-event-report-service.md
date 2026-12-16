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

## Later

- Separate V8 tracing needs a matched instrumentation study because collector callbacks themselves perturb latency.
- Concurrent clients need an explicit arrival model and queueing telemetry.
- Larger varied input files need new checked application oracles and separate controls for filesystem state.
