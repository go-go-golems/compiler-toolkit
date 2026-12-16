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
RelatedFiles: []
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
| sbcl | Installed SBCL, recorded version, pinned ASDF 3.3.7.3 and application dependencies | Independent implementation of the same file and output contract |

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

Capture cumulative Lisp heap counters before and after each block. Mark response indices for which the CTK heap collection counter advanced or an SBCL after-GC hook ran since the previous response. Inspect how many of the ten largest observations have such a mark and compare the distribution with unmarked requests. Record the stack, native links, word traffic, live heap and process memory where the implementation exposes them. PING exercises the same instrumentation. The probe will establish the available SBCL stack counter before use.

These marks are temporal associations. They cannot measure time spent in the collector. Bookkeeping may allocate. A mark can include a collection between commands, and CTK's tagged heap cannot see V8 collection. CTK allocation counts and SBCL bytes consed have different units. No inferred pause time, V8 attribution or causal claim follows from these counters. A request without a marked collection can still pay for allocation.

## Later

- Separate V8 tracing needs a matched instrumentation study because collector callbacks themselves perturb latency.
- Concurrent clients need an explicit arrival model and queueing telemetry.
- Larger varied input files need new checked application oracles and separate controls for filesystem state.
