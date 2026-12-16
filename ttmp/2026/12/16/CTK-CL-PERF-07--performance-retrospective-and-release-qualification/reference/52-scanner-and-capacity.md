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
RelatedFiles: []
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

[NativeHeap](../../../../../../apps/common-lisp/src/node-heap.ts) inherits allocation and compaction. It replaces the scan of the marking queue with a variant using [heap-scan.c](../../../../../../apps/common-lisp/src/world/heap-scan.c) for callback-free edges. Metadata callbacks still run in JS. It does not change the liveness rule, collector scheduling policy or Lisp execution engine. Call `scanner()` before restore in native-scanner arms and record that independent setup cost. Otherwise the first measured collection in a large heap might include compilation of the host addon while the default heap pays that cost during loading.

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

## Later

- Longer runs and additional sizes require a new blocked comparison with a larger request budget.
- A different collector architecture needs its own correctness proof for roots, barriers, weak references and object movement.
- Separate measurements are needed to attribute V8 pauses or time in allocator fast paths.
