---
Title: Resident memory ownership and control experiments
Ticket: CTK-CL-PERF-07
Status: active
Topics:
    - testing
    - tooling
DocType: reference
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/91-churn.mjs
      Note: Frozen workload and ownership tests
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-05--compact-lisp-storage-and-native-garbage-collection/sources/03-residency.tsv
      Note: Original release and retention evidence
ExternalSources: []
Summary: Matched release and retention experiments on the frozen Common Lisp implementation.
LastUpdated: 0001-01-01T00:00:00Z
WhatFor: Explain the resident memory gap in the CL-018 closure churn study.
WhenToUse: During retrospective memory attribution and release reporting.
---

# Resident memory ownership and control experiments

## Question and supported domain

After the PERF-05 run [r10636](../../CTK-CL-PERF-05--compact-lisp-storage-and-native-garbage-collection/sources/03-residency.tsv), the native x64 processes that had held 668 closures retained 27.44 and 31.55 MiB more resident memory after trim than processes that had held at most 43. Each process had the same 43 loaded windows at the measured endpoint, with equal live executable bytes. The retained heap capacity difference was 196,608 bytes. V8's physical heap counter differed by 2.50 and 1.50 MiB. The unexplained difference was almost entirely anonymous memory.

This retrospective concerns single-process Linux diagnostic runs with the frozen source at `e544e74`, CL-018's 797-edit workload, Node with explicit collection and the system glibc. The primary question concerns native x64. The VM and AArch64 are distinct controls. The claim concerns post-release memory under this workload. Nothing in this study measures elapsed performance, steady production memory of an arbitrary application or memory on a different engine.

## Control design

Read the [CL-018 worker](../../../15/CTK-CL-018--common-lisp-release-qualification/scripts/91-churn.mjs) first. It compiles a replacement, encodes the compiled file, decodes it, installs it and calls the current definition. An active function and any explicitly retained superseded functions must still run and mutate their individual cells after every measurement. Releasing a closure must retire its pool. Every checkpoint validates these properties and the host's window, stream and descriptor counts. The two schedules make the same edits. Holding a growing cohort causes **more calls through the retained definitions**. This is a deliberate difference in exposure and a possible source of temporary host allocation.

```text
43 definitions -> 43 replacements -> 668 replacements -> 43 replacements
                                        |                         |
                 release in each group or retain to peak          |
                                        |                         |
                           drain retained roots -> same active cohort
                                                                  |
                            Lisp GC -> JS turn -> V8 GC -> trim -> sample
```

The original `96-memory.mjs` trim reports observable RSS before and after one no-op and one `malloc_trim(0)`. Keep those measurements intact and append instrumentation at the endpoint. All additional actions happen in disposable test processes. Compare host counters with the same data at the same phase, never with a process peak or a different life-cycle event.

### Decisions and alternative explanations

1. Observe application counters, aggregate Linux resident pages, V8 spaces and glibc separately. The simpler total RSS comparison established the gap but could not separate retained code, allocator pages and JS runtime state. These counters overlap and must not be added.
2. Measure role and size distributions for this worker's mappings only. Counting mappings misses divergent residency inside two reservations with the same virtual size. Read only the worker's own accounting records and publish sums per category, never paths or addresses. Include the main heap, stack, CTK executable windows, other file mappings and anonymous mappings. Separate dirty private pages where supported. The runner must first prove the inputs are available.
3. Measure the observer's own disturbance. A full text parse in JS can allocate enough strings to touch additional V8 pages, especially at the retained peak. Prefer a bounded native streaming reader if the probe shows this risk. Records must preserve the original pre-observer endpoint.
4. Use a matched intervention after the initial observation. The simplest alternative is another ordinary forced GC. It can clear stale references but cannot distinguish a live-data effect from page retention. Depending on which category carries the difference, also test a narrowly selected JS heap sizing control or a host memory release action. Demonstrate a change in the intended counter before assigning a cause. A flag being accepted is insufficient.
5. Preserve a no-treatment control and compare two directions of order when repeating release and retention. Explicit checks-off and checks-on runs belong in separate rows. Compare counts above each fresh boot to avoid the known random seed width effect. No timing or RSS threshold is used for correctness.

### Candidate mechanisms

| Mechanism | Observation that would support it | Remaining limitation |
| --- | --- | --- |
| Extra reachable Lisp state | More live objects, active functions or unreleased code windows | Host-only JS data can still retain memory |
| Live V8 heap | Persistent increase in used bytes in a named space | Space capacity and resident pages are different quantities |
| V8 allocator or aging | Smaller RSS gap when reducing the implicated V8 space while keeping useful work fixed | A sizing intervention can also change promotion and collection schedules |
| glibc arenas | Parallel movement of arena counters and resident pages, or measurable additional return after trim | A zero trim response alone does not identify an allocator |
| Mappings from native code | Additional measured window pages at equal active counts | File-backed objects can also own private dirty data |
| Host work unrelated to current code | High anonymous RSS with small changes in the other counters | Report residual without attributing every page to a guessed owner |

### Later

- Per-allocation stack profiling requires a separate diagnostic build if process-level controls do not isolate an owner.
- Any production policy for JS heap sizing requires application throughput and pause measurements.
