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
LastUpdated: 2026-12-16T12:38:30-05:00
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

## First intervention and measurements

[The x64 capability probe](../sources/40-probe-r10951-x64.txt) observed the expected per-space V8 counters and all required kernel accounting fields. [The arm64 probe](../sources/40-probe-r10951-arm64.txt) observed the same fields. Neither exposed V8-named anonymous regions. The default V8 heap limit was 4 GiB plus 192 MiB on x64 and 4 GiB plus 96 MiB on arm64. Starting a separate process with `--max-semi-space-size=1` changed both limits to 4 GiB plus 3 MiB. One MiB is the smallest positive whole-MiB test setting. It makes a large directional intervention visible without guessing a desirable production limit.

The worker reads the [original churn program](../../../15/CTK-CL-018--common-lisp-release-qualification/scripts/91-churn.mjs) as a module. The [outer driver](../scripts/40-churn.mjs) forwards its logs, records endpoint identity and takes three samples immediately after the old allocation probe. The first is the detailed reading of interest. A second immediate reading estimates observer disturbance. A third follows another synchronous V8 collection. No workload roots are removed between these observations. The original worker subsequently verifies and calls all active definitions, closes the session and checks executable-window retirement.

Each host runs the bytecode and native workers. Inside one Gate job each backend starts separate processes in the following order. The semantic counters are derived from the archived runs, including one validation call per current and retained definition after the relevant sampling point.

| Position | V8 policy | Root lifetime | Required mutation packets |
| ---: | --- | --- | ---: |
| 1 | Default | Early release | 3,142 |
| 2 | Default | Retain to peak | 13,162 |
| 3 | One MiB semi-space | Retain to peak | 13,162 |
| 4 | One MiB semi-space | Early release | 3,142 |

### What a row means

[The C observer](../scripts/40-pages.c) streams `/proc/self/smaps` one record at a time. It emits no addresses or paths. A fixed array receives totals for the main heap, stack, compiled windows, remaining file paths, executable anonymous mappings, the remaining mappings and private anonymous writable mappings. The last group is split by the binary order of virtual mapping length. Bin `rw-k` represents lengths of at least 2ᵏ KiB and less than 2ᵏ⁺¹ KiB. The bins are exhaustive over a 64-bit mapping size. They describe location and access, not allocator identity. In particular, a writable anonymous region might contain V8 pages or a secondary allocation arena. A separate total over the kernel's `Anonymous` field retains anonymous pages attributed to file-labelled mappings.

[The JS reader](../scripts/40-pages.mjs) obtains V8 space size, occupied bytes and reported physical bytes, plus aggregate code, external and V8 malloc counters. The native observer separately reads glibc arena bytes, in-use and free bytes, direct-mapping size and block count via `mallinfo2`. The observer deliberately exports bytes in every size field. [The analysis reader](../scripts/40-read.py) converts bytes to MiB after checking raw units, initial and end populations and semantic counters. It calculates

```text
release_gap(policy) = retained_after_trim(policy) - early_after_trim(policy)
change_in_gap       = release_gap(small) - release_gap(default)
```

A negative change indicates a reduction in the observed gap. It does not establish that the two configurations had the same compilation cost, number of V8 collections or memory pressure during work. Paired OS and runtime counters show where to look next.
