---
Title: Designing and measuring a generational Lisp heap with reusable collector components
Ticket: CTK-CL-GC-01
Status: active
Topics:
    - testing
    - tooling
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/node-heap.ts
      Note: Uniform native scanner and host frontier
    - Path: repo://apps/common-lisp/src/world/heap-scan.c
      Note: Native strong edge traversal
    - Path: repo://apps/common-lisp/src/world/heap.ts
      Note: Root registrations, arena mutation, mark, slide and reservation logic
    - Path: repo://apps/common-lisp/src/world/machine.ts
      Note: Verified bytecode pool ownership and recurring name enumeration
    - Path: repo://packages/mid/src/trace.ts
      Note: Emitted moving reference updates for Scheme and Elixir
    - Path: repo://packages/toolkit/src/stages.ts
      Note: Demand graph for the runnable discovery plans
    - Path: repo://ttmp/2026/12/16/CTK-CL-GC-01--composable-garbage-collection-for-common-lisp-and-the-compiler-toolkit/scripts/01-study.mjs
      Note: Fluent discovery study over completed traces
    - Path: repo://ttmp/2026/12/16/CTK-CL-GC-01--composable-garbage-collection-for-common-lisp-and-the-compiler-toolkit/scripts/03-service.mjs
      Note: Checked restoration, request stream and edit
    - Path: repo://ttmp/2026/12/16/CTK-CL-GC-01--composable-garbage-collection-for-common-lisp-and-the-compiler-toolkit/scripts/05-pools.mjs
      Note: Controlled intervention on code pool metadata
    - Path: repo://ttmp/2026/12/16/CTK-CL-GC-01--composable-garbage-collection-for-common-lisp-and-the-compiler-toolkit/scripts/07-index.mjs
      Note: Reverse suffix deletion replay
    - Path: repo://ttmp/2026/12/16/CTK-CL-GC-01--composable-garbage-collection-for-common-lisp-and-the-compiler-toolkit/scripts/08-receipts.py
      Note: Reproduce timing tables and index checks
    - Path: repo://ttmp/2026/12/16/CTK-CL-GC-01--composable-garbage-collection-for-common-lisp-and-the-compiler-toolkit/scripts/11-api.ts
      Note: Type-checked proposed callers
ExternalSources: []
Summary: A collector plan language, an executable observation experiment and a design for a bounded nursery.
LastUpdated: 2026-12-16T13:51:43.304108263-05:00
WhatFor: Teach a new runtime engineer how to make a safe, measurable change to the Common Lisp heap.
WhenToUse: Read before modifying the heap, root providers, scanner or collector selection.
---

# Designing and measuring a generational Lisp heap with reusable collector components

**Recommendation.** Improve the full collector's access to stable bytecode references first. In two independently built images, preparing those references reduced the measured pause and p99 in every paired comparison. Next, prototype a nursery that can decline unsafe work. Only about two words in a thousand survived the measured steady intervals. The number of host references a nursery must account for is much larger than that figure suggests.

Sections 2–5 describe the actual runtime and executed experiments. Section 6 gives a proposed, type-checked interface. Sections 7–9 explain the algorithm, its proof obligations and the implementation order. Section 10 lists the files and reproduction commands. There is no young collector enabled in the application.

## 1. The question and the supported domain

When a Lisp request creates a list, the list may become unreachable before the next request. The package tables, functions and strings loaded from a saved image may survive thousands of requests. The current collector follows the entire reachable graph whenever the arena fills. If few newly allocated objects survive and old objects rarely acquire new children, a collector that visits only the newest part of the arena may reduce the cost of a pause. Both conditions require measurement.

The implementation target is one existing Common Lisp `World` with a single synchronous mutator. A mutator is the code that creates and changes objects between collections. The program can run on the VM, call generated code, restore or save a world, use weak references, attach host state and run with a finite word allowance. Collection starts only at the existing safe boundaries. A native helper may own a private initialization buffer. No collection can inspect that buffer in the middle of construction. The collector receives valid tagged words and registrations from this world. Imported images, native arrays, and embedding operations retain the existing validation at their boundaries.

The first experiment observes **completed full traces** in the Node host on graphs within the native scanner's index range. It measures which records survived and which references led to them. Its output is evidence for choosing the next experiment. An unobserved reference is never permission to omit a barrier.

### Reading order

1. Trace one allocation through the current heap. Establish exactly when a register, a temporary and a host field are live.
2. Learn the plan grammar from a minimal caller, an extension and a passive query.
3. Reproduce the observation experiment. Read a missed object as a correctness defect in the proposed discovery rule.
4. Implement a legal young cycle in stages, with full collection available at every unsupported boundary.
5. Compare against the simplest intervention, a larger initial arena, using the same program and the same memory budget.

## 2. What owns memory today

### 2.1 Four resources with different lifetimes

The Lisp heap is a `BigInt64Array` owned by `Heap`. The arena stores Lisp objects. Auxiliary typed arrays map object identities to storage. A JavaScript runtime such as V8 owns the JavaScript objects, arrays, closures and the backing storage of those views. A generated native executable owns code mappings and exchange buffers until its owner releases them. A saved core is a serialized representation of a reachable Lisp world. Each of these resources has its own lifetime.

| Resource | Allocation and release | Useful measurement |
|---|---|---|
| Lisp words | `Heap.make` or `construct` publishes an object. A collection removes dead words. | `describe().usedWords`, `capacityWords`, `reclaimedWords` and `movedWords` |
| Host data | The host retains typed arrays, maps, iterators and application records. | Host heap, buffer and external accounting together with process RSS |
| Executable code | The machine installs compiled units, releases dead units and closes the session. | `Session.describe().native` counts linked and released images and live code bytes |
| Saved image | The image writer traverses persistent state. Restore allocates a fresh world. | Image byte length, restoration time, restored reachability and the first verified result |

A difference of 100,000 used Lisp words means 800,000 bytes of occupied arena space. It says nothing by itself about the number of pages the process returned to the operating system. In particular, the current slide reduces the used length and may shrink indexing arrays while retaining the arena's capacity. A collector can reclaim almost everything allocated since the last cycle and leave resident memory nearly unchanged.

### 2.2 Words, slots and addresses

Start in [world/heap.ts](../../../../../../apps/common-lisp/src/world/heap.ts). A `Word` is a signed 64-bit quantity represented as a JavaScript `bigint`. The low bits distinguish values. Even words represent fixnums. A symbol has the low two bits `01`. The low nibble `1011` identifies a character. The remaining words with low bits `11` are heap handles. Always use the runtime's classifier because several numeric layouts contain untagged data.

A handle names an object for its lifetime. A slot is a dense ordinal in one heap. An offset is the starting word of a record in the arena. A hash bucket stores the slot plus one, with zero as the empty value. A bucket match requires the complete handle at the referenced header. The `starts` table includes a final sentinel, so the object at `i` occupies exactly `starts[i+1] - starts[i]` words. These measurements include the header.

```text
Word h ----> bucket[h] ----> slot i ----> starts[i]
                                |              |
                                v              v
                             types[i]       [h | field 0 | field 1]
                                |              ^                 ^
                                v              |                 |
                           strong[kind]   header word      last payload word
```

For example, consider two pairs, each occupying three words. Only the second pair B remains rooted. After a compacting collection, B occupies the first three words. Its handle is unchanged. Its slot changes from 1 to 0, and its offset changes from 3 to 0. A cache keyed by the old slot now refers to the wrong location. A handle stored by a caller still names B, provided that caller registered an appropriate root.

The object layout determines the set of outgoing strong edges. The `strong` array records the displacement from the header to the first strong field. Zero means no strong fields.

| Kind | Fields the scanner follows | Consequence |
|---|---|---|
| Pair, cell, general vector, array, record | The entire payload | A store of a young handle into an old object can create an incoming edge. |
| Closure | Everything after the code identifier | The first payload word is a fixnum. |
| Ratio, complex | Both constituents | Immutable after publication. Construction still needs live inputs. |
| Integer, float | None | Limb and floating-point bits can resemble handles. |
| String, bit vector, octet vector | None | Their typed elements contain no heap edges. |
| Weak | None during strong tracing | Resolve its referent after strong reachability is complete. |

### 2.3 One allocation from call to publication

`Heap.cons(a, b)` uses `allocate('pair', [a, b])`, checks the kind and fields, then calls `make`. There is a time interval when a and b exist but the new pair does not. If the allocation triggers collection in that interval, the arguments are roots. This also applies to a weak referent while constructing its container and to a repeated initial value when filling a vector.

```text
mutator                       heap                         scanner
   | cons(a,b)                  |                              |
   |--------------------------->| validate fields              |
   |                            | test stress, space, reserve  |
   |                            |--- if needed, protect a,b -->|
   |                            |<----- marks and owners ------|
   |                            | resolve weak, slide, retire  |
   |                            | recheck budget and capacity  |
   |                            | write header and payload     |
   |<-------- handle -----------| publish slot, end and bucket |
```

The production allocator checks its word budget and, during an outer session drive, the reservation for condition delivery. When a full arena has less free space than occupied space after a collection, its growth rule can double the capacity within the allowed limit. The rule is motivated by amortization. It leaves room for at least one live set of allocations between expensive full scans when the budget permits. Keep that decision in the allocator. A policy that collects a small suffix may leave substantial dead space in the old prefix. It must obtain a full result before claiming the budget is exhausted or growing on that basis.

`Heap.construct` gives a trusted, synchronous generated helper a private frame for consecutive pairs or cells. It declines if pressure requires the ordinary path. The heap assigns the handles, checks the returned headers and fields, and publishes the group only after validation. Initial fields of fresh records are young-source edges. Nothing in this protocol permits a generated helper to write directly to the payload of an existing mature object.

### 2.4 What is a root?

A root is a word the runtime must treat as directly live at a particular boundary. A host reference to a JavaScript bigint alone does not inform the Lisp collector. `heap.scope(keep => ...)` registers a temporary provider for the body of a synchronous operation. The result must reach its next owner before another Lisp allocation can collect it. `heap.roots(source)` registers a provider and returns the release function. `worldRoots` also participates in saving an image.

```js
const result = heap.scope(keep => {
  const first = keep(heap.cons(2n, 1n))     // (1)
  return heap.cons(4n, first)               // (2 1)
})
const release = heap.roots(() => [result])
try {
  heap.collect()
  heap.verify()
} finally {
  release()
}
```

The machine adds roots for active frames. Inspect `roots(f)` in [machine.ts](../../../../../../apps/common-lisp/src/world/machine.ts). It yields the pool, arguments, slots, value packets and saved control state. A nonlocal transfer may still need a pending packet. A call that leaves generated code must therefore publish more than the current function's arguments. The stack backend defines its saved layout in [native-stack.ts](../../../../../../apps/common-lisp/src/world/native-stack.ts). `publishStack` decodes pending calls. `Machine.adopt` makes the chain visible to the runtime before observation or allocation. A faster collector cannot remove the work of making these frames visible.

```text
                 persistent world  ----->  image mark
                        |
                        v
temporary scopes --> ordinary roots <-- active and suspended frames
                        ^                          |
                        |                          |
                 pending arguments            functions and pools
                        |                          |
                        +----> arena and attached host edges <---+
                                      |                         |
                                      +---- symbol metadata ----+
```

`Heap.attach(owner, edges, retire)` describes host state whose lifetime follows a Lisp owner. The full trace visits the provider only upon discovery of the owner. It may find an owner that is an immediate symbol, with no arena slot. `LispSymbol.acquire` and `release` in [world.ts](../../../../../../apps/common-lisp/src/world/world.ts) move symbol cell responsibility between the directly rooted world and a conditional provider. A newly uninterned name can remain reachable from running code. The provider registered for a program pool by `Machine.register` yields names embedded in verified bytecode.

The callback that retires an unreachable owner can have effects. For example, [streams.ts](../../../../../../apps/common-lisp/src/world/streams.ts) can enqueue a file cursor for cleanup. Calling all providers unconditionally can retain garbage, change callback behavior and postpone retirement. This is a programming contract that a generational design must address explicitly.

### 2.5 Marking, weak processing and sliding

The portable implementation and [NativeHeap](../../../../../../apps/common-lisp/src/node-heap.ts) implement the same full tracing semantics. `NativeHeap` specializes the traversal. Its C loop in [heap-scan.c](../../../../../../apps/common-lisp/src/world/heap-scan.c) advances through a queue of typed indices until the frontier requires a host callback. JavaScript processes that owner and resumes the loop. No pointer into a borrowed native view spans a JavaScript callback. The native implementation checks array types, bounds, queue extents and identity lookups. The portable implementation handles graphs outside the native queue's index domain.

```text
mark(roots, pending)
    create empty slot marks, owner set, queue and weak list
    discover roots and pending arguments
    for each item appended to the queue
        enumerate its host edges once, if it has a provider
        if it has a slot
            record the weak payload location when applicable
            discover the strong suffix using its actual layout
    return the marks, reachable owners and weak locations

compact(pending)
    result = mark(all ordinary roots, pending)
    resolve dead weak referents to the NIL word while old slots exist
    invalidate the last lookup hint
    slide marked records in allocation order
    publish new starts, types, count and lookup table
    retire unreachable metadata using the completed owner set
    publish used length, reclaimed words and collection count
```

Keep this ordering in `Heap.compact` when extracting the shared work. A saved image instead calls `imageLiveness()` on persistent providers. Its predicate retains identities across later slides. No slide, weak mutation or retirement occurs during that query. A conservative young result cannot answer it.

## 3. Which performance problem should collection solve?

A performance investigation needs a denominator. The percentage of execution time in the collector, the probability a request encounters it, and the latency of the worst observed request answer different questions. The following numbers are from isolated Gate timing requests on uu. The workers check replies and final state. Each service worker handles one request at a time, so these results say nothing about concurrent queueing.

### 3.1 The recurring call cost

The [boundary comparison](../../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/clperf07-boundary.tsv) in `r11047` keeps recursive depth fixed and changes the leaf. At depth 16 the native stack path returned a constant in 5.74 µs. Reading the car of a constant list took 84.86 µs. Neither case allocated Lisp words or triggered a Lisp collection. The second operation returned to the machine through 17 frames. The paired median increase was 79.17 µs.

Reading through a second primitive took 86.76 µs. Allocating a pair and reading it took 93.03 µs. In those paired trials the second change had a median cost of 6.26 µs and one sign reversal. It changes the primitive and its validation as well as allocation. The result does not isolate the allocator. Even a collector with zero cost would leave the nonallocating transition. Continue investigating the native service boundary separately.

### 3.2 Latency in a restored application

PERF-07 used an image of a Common Lisp service assembled with Alexandria, CL-PPCRE and ASDF. It reads an event file, matches log records and returns a summary. A PING control returns a previously checked answer through the same line protocol. Every deployment runs in a new process. The harness records each response, the index of each collection, the interval around `compact`, and a final forced collection followed by semantic checks. Reported values below are medians of four worker statistics per setting. Timing request `r11064` rotated four settings so that each occupied each launch position.

| Scanner and capacity | Cycles per 1,000 | Time in compact | Median pause, ms | p99, ms | Maximum, ms | Reports/s | Peak MiB |
|---|---:|---:|---:|---:|---:|---:|---:|
| Portable, automatic growth | 11 | 3.82% | 36.63 | 43.26 | 75.14 | 91.23 | 393.09 |
| Native, automatic growth | 11 | 3.98% | 37.17 | 43.60 | 74.09 | 91.66 | 395.51 |
| Portable, 524,288 words | 3 | 1.25% | 40.50 | 23.30 | 82.28 | 84.56 | 413.97 |
| Native, 524,288 words | 3 | 1.46% | 48.95 | 24.14 | 97.55 | 84.22 | 413.64 |

The larger arena is one doubling of the observed 262,144-word steady capacity. This follows the existing growth rule and supplies a simple baseline for a new collector. The public initialization option is `new Heap({ initialWords: 524288 })`. It changes the initial reservation, not a hard limit. The [worker results](../../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/52-workers.tsv), [aggregates](../../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/52-ranges.tsv) and [individual pauses](../../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/52-events.tsv) are available for review.

The nearest-rank p99 of 1,000 values is the 990th smallest. Only ten values can exceed it. With eleven collection-bearing responses, a collection frequently determines the percentile. With three, the statistic can omit every collection. It did so in all of the large-arena workers. The largest individual request still matters. Doubling capacity reduced frequency but increased each scanner's median maximum and storage cost in this comparison.

A distinct intervention in `r11086` called `collect()` after the checked primer. The default-capacity portable heap moved 39,053 words in this preparation. Its first service compaction fell from 51.72 to 35.29 ms. The median worker maximum fell from 73.84 to 55.75 ms, while elapsed time through preparation and 1,000 report replies rose from 11.895 to 12.650 s. With the larger arena the median maximum instead rose from 72.33 to 94.87 ms. The [charged comparison](../../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/53-ranges.tsv) includes the worker's preparation and REPORT block, excluding process launch, imports, PING and validation after service. These studies used independent images. Compare policies within a study.

**Decision.** Keep the existing default. A larger arena or an explicit early collection is the simplest alternative to changing the collector. Both can be useful when a deployment measures the desired tradeoff. Neither improved throughput, cost through service and worst observed latency consistently. The next experiment should reduce the work of an individual scan.

## 4. An executable language for testing discovery rules

### 4.1 Minimal caller

The following code runs in [scripts/01-study.mjs](../scripts/01-study.mjs) and its [probe](../scripts/00-probe.mjs). It is an analysis of actual heap traces. It does not decide which records the running heap releases.

```js
import { study, roots } from './01-study.mjs'

const baseline = study('young')
  .variant('direct', v => v.use(roots))
  .doc({ summary: 'Measure what direct roots can reach.' })

const analyze = baseline.build()
const result = analyze(trace)
result.direct.missing
```

`trace` is the detached record described in section 4.3. The variant includes young-to-young arena edges automatically. `roots` contributes young identities directly reached from current root providers and pending arguments. The analysis counts a missing record if the full mark retained it and the variant failed to discover it.

### 4.2 A fragment and passive inspection

```js
import { study, roots, stores, copies, side } from './01-study.mjs'

const writes = v => v.use(roots, stores, copies)
const p = study('coverage')
  .variant('direct', v => v.use(roots))
  .variant('scalar', v => v.use(roots, stores))
  .variant('arena', writes)
  .variant('observed', v => v.use(writes, side))

p.variants().get('observed').doc(({ params }) => ({
  summary: 'Use ' + params.sources.join(', '),
  detail: 'Conditional on the owners reached by the full mark.'
}))

const descriptions = p.variants().describe()
const help = p.variants().get('observed').help()
const inputs = p.variants().get('arena').sources().map(s => s.name)
const compare = p.build()
```

A fragment is an ordinary function over a variant. `use` composes sources by identity. The same named source can be shared by several variants. A second source with a conflicting definition cannot describe the same graph node. Registering a variant executes its declaration lambda once. `build()` snapshots the structure into one private `tk.graph`. Only `compare(trace)` supplies an input. A single input update invalidates the affected nodes. Adding another variant to the declaration does not mutate an earlier build.

```text
                     detached trace
                /         |        |      \
            roots      stores    copies   side
              |           |        |       |
direct   <----+           |        |       |
scalar   <----+-----------+        |       |
arena    <----+-----------+--------+       |
observed <----+-----------+--------+-------+

each variant also receives the young arena graph and the full live set
```

The second argument of `source(name, read)` runs when a new trace demands that source. The function returns a list of edge pairs. The shared node is computed once per trace, even when many variants demand it. The probe verifies this with a counter, a cycle and a second trace with its root removed. `describe` returns detached descriptions and does not run a source or evaluate contextual documentation. `help(selection)` alone resolves a contextual `doc` callback. The API reuses [Collection](../../../../../../packages/toolkit/src/collection.ts), [Documented](../../../../../../packages/toolkit/src/docs.ts) and [StageGraph](../../../../../../packages/toolkit/src/stages.ts). There is no new graph evaluator.

An array of analysis functions would have worked for a single rule. The graph earns its use here because direct, scalar, bulk and host-aware rules share the exact same root computation. The heap's mutable state stays outside the graph. Counters, roots and allocation cannot be cached as pure stage outputs.

### 4.3 Capture a trace without changing its meaning

The test subclass in [02-observe.mjs](../scripts/02-observe.mjs) uses internal JavaScript access to `compact`, `slot` and the protected native `scan`. The probe first establishes that those entry points exist in this checkout. This ticket code is outside the public compiler API. An eventual runtime component should receive an explicit internal observation point. It should have no access to private fields by string lookup.

A full slide keeps survivors in allocation order and appends new objects after them. Let `old` be the object count immediately after the previous full slide. Slots in `[0, old)` are old. Slots in `[old, count)` were allocated since then. Each successful `set` into the old prefix marks its destination holder in a set. A nonempty successful `copyStorage` into that prefix marks its destination in a second set. These are holder sets, so repeat writes require only one holder scan. They intentionally include writes that cannot introduce a pointer.

The native trace supplies the graph, including the kind table and host providers. The observation wrapper forwards each root and every iterator value to the normal traversal exactly once. It records young targets along the way. The production scan supplies the live set. Before any slide, the observer enumerates the layouts of the marked objects and constructs one detached record.

| Input | Contents | Why |
|---|---|---|
| `live` | Map from young slot to word length for each marked young record | Evaluate misses in both object and word units. |
| `fields` | Pairs of young source and target slots from strong fields | Compute transitive closure, including cycles. |
| `roots` | Pairs of null and young slot | Start discovery at a root. |
| `stores` and `copies` | Pairs of null and young slot from a marked dirty old holder | Model rescanning an old holder that was written. |
| `side` | A young parent or null, and a young target | Require the young parent to be discovered. Treat reached old or immediate providers as a source. |

Each identity is meaningful only in the captured graph. The runtime never looks up one of those old ordinals after the slide. The observer compares the number of objects, occupied words and reclaimed words with the heap after publication. Image queries do not create a collection event.

```text
coverage(trace, selected sources)
    edges = young strong edges plus the selected source arcs
    pending = targets whose predecessor is null
    reached = empty set
    while pending has an item
        remove a target
        if already reached, continue
        add target to reached
        enqueue its children from edges
    return the size and weight of live minus reached,
           and the number of extra targets
```

The observer uses the completed full mark to restrict old sources and to identify exactly which host callbacks ran. This is an oracle for identifying omissions. An independent young collector cannot know the same old reachability without tracing the old graph. Nor does this result estimate how much garbage an unreachable old holder might keep alive. Section 7 addresses that distinction.

## 5. What the traces establish

### 5.1 Controlled counterexamples

Use [02-controls.mjs](../scripts/02-controls.mjs) before the application. Four old objects require eight words. Nine young pairs and a two-word source vector require 29 more. The test assigns exactly 37 words so neither the test population nor the intermediate stores trigger a collection.

```text
old cell -------- set ---------> a
old vector ---- bulk copy -----> b
old owner ---- host metadata --> c
symbol ------- host metadata --> d
root --------------------------> e <----> f
                                  |
                              host metadata
                                  |
                                  v
                                  g
old weak ----- weak field -----> h        unreachable self-owner --> i
```

The source vector that supplied b becomes unreachable. Seven young records a through g must survive. The weak container remains allocated and its payload becomes NIL. The self-owner's callback must never be visited. A second version of the graph makes the scalar holder and symbol reachable only through the old provider. Releasing all roots must retire the remaining owners exactly once.

| Rule | Young records missed | Explanation |
|---|---:|---|
| Direct roots and young fields | 5 | Only e and f are reachable. |
| Also scalar stores | 4 | The old cell reaches a. |
| Also bulk writes | 3 | The old vector reaches b even though its source vector is dead. |
| Also observed host edges | 0 | The old owner, immediate symbol and young owner supply c, d and g. |

The control exposed a bug in the first observer. Its wrapper recorded edges but did not yield them to the scanner. The resulting mark lost c, d and g. The test's independent expected set caught this before collecting service evidence. A recorder changing both its input and its answer can otherwise appear internally consistent.

### 5.2 Service and edit

The [driver](../scripts/03-study.py) uses the same pinned sources, build worker and independent answer checks as PERF-01. It restores the VM service, verifies a primer and compares 1,000 reports. It then forces a full collection, changes the slow-request threshold from 400 to 200 ms while restoring the file's timestamp, checks that rules, parser and summary recompile, verifies the changed packet and performs a warm load that must compile nothing. A final collection and another report test continued usability. Gate `r11088` ran this sequence on each host. The study records counts only.

A complete interval runs from one full slide to the next. The first automatic cycle includes setup since the previous slide. The forced flush covers only the remaining part of the last interval. Exclude both when estimating steady survival. For a group of cycles, compute `sum(liveYoungWords) / sum(youngWords)`. Averaging per-cycle percentages would give a short interval the same weight as one that filled a large arena.

| Host and phase | Cycles | New objects | Survived | New words | Surviving words | Survival |
|---|---:|---:|---:|---:|---:|---:|
| uu, interior service | 10 | 190,457 | 234 | 1,386,005 | 2,865 | 0.2067% |
| bling, interior service | 10 | 190,913 | 272 | 1,385,548 | 3,299 | 0.2381% |
| uu, edit | 3 | 174,935 | 6,654 | 903,065 | 34,730 | 3.8458% |
| bling, edit | 3 | 175,111 | 6,514 | 903,263 | 33,774 | 3.7391% |
| uu, warm load | 2 | 144,478 | 6,101 | 753,672 | 31,800 | 4.2193% |
| bling, warm load | 2 | 144,747 | 6,092 | 754,129 | 32,287 | 4.2814% |

A phase labels the operation interrupted by a collection. The interval can begin in an earlier phase. These are intervals ending in that phase, not an allocation census of every instruction in it. The hosts used independent images and different Node versions. The table is reproducible from [03-study.tsv](../sources/03-study.tsv) with [04-audit.py](../scripts/04-audit.py).

Three results matter for the design.

- **Old scanning.** In each set of ten service intervals, marked old objects supplied 311,040 strong fields. Only 30 belonged to dirty old holders. This measures a possible reduction in field visits. It excludes the barrier work on 442,263 scalar writes on uu and 441,792 on bling.
- **Host edges.** The uu interval set invoked 89,969 providers and consumed 638,732 fields. Omitting host edges missed 32 young survivors on uu and 40 on bling. During the edited compilation on uu four immediate-owner edges contributed to a difference of eight reachable objects. A small number of incoming edges can lead to a whole subgraph.
- **Old death.** The warm-load intervals on uu reclaimed 33,643 old words. A collector that always retains old objects would accumulate this cost. The same ten interior service intervals lost only 2,679 old words. A policy must account for changes in workload.

The data justify attempting a generational experiment. They also suggest testing a less invasive explanation first. A repeated scan of the same code can consume substantial time even when allocation survival is small.

### 5.3 A full-collector intervention

`names(program)` in `machine.ts` yields binding names, function names, keyword names and references in individual bytecode instructions. It is a generator over the program structure. Its work recurs when a reachable pool is traced. A name repeated in hundreds of instructions has a single identity. Once the mark queue has discovered that identity, another occurrence cannot change reachability.

The [projection experiment](../scripts/05-pools.mjs) identifies pools through the machine's program map after restoring one image and running the checked primer. For each registered pool it evaluates the ordered distinct names once. It supplies those identities when the original owner is reached. The provider still participates in every full collection. It never remembers whether the symbol was live or interned on the preceding cycle.

```text
for each live installed code pool at a quiescent service boundary
    old = the registered name enumerator for that exact pool
    names = preserve first occurrence of each word from old()
    replace only this pool's enumerator with one returning names

at each later full collection
    discover a pool according to the normal root and layout rules
    for each name in its list
        resolve current identity and current attached state
```

The supported experiment is a stable program during a fixed request stream. The check build recomputes the old sequence and compares the ordered set every time the replacement is demanded. The timing build pays for preparing the lists and uses them directly. No other provider is changed. The harness checks report text, capture offsets, package and random state, live objects and words after forced collection, allocation work and collection positions. The latter two isolate this intervention. They are not requirements on a different collector.

Both campaigns built separate images. Each crossed two scanners with two name representations and rotated the four settings through all four positions. Every worker checked 1,000 reports and 1,000 PING replies. The [receipts](../sources/08-receipts.txt) identify the two images. Each preparation visited 1,629 pools and reduced 56,246 name occurrences to 25,712 stored words across those pools.

| Image and scanner | Median compact, ms | p99, ms | Maximum, ms | Setup increase, ms | Total compact saved, ms |
|---|---:|---:|---:|---:|---:|
| First, portable | 32.01 → 17.37 | 37.24 → 24.41 | 65.19 → 50.36 | 19.05 | 162.24 |
| First, native | 32.58 → 17.82 | 38.24 → 25.82 | 69.21 → 51.88 | 19.23 | 156.80 |
| Second, portable | 32.97 → 17.39 | 39.27 → 25.82 | 69.94 → 51.51 | 19.03 | 166.17 |
| Second, native | 33.93 → 18.76 | 40.32 → 26.54 | 69.72 → 52.87 | 19.39 | 166.31 |

The first three numeric columns compare medians of worker statistics. The last two are median within-rotation differences, so subtracting the displayed medians need not reproduce them. See the paired ranges for [r11101](../sources/06-pairs.tsv) and [r11106](../sources/06-repeat-pairs.tsv). The direct interval is the complete call to `Heap.compact`, including queue work, weak processing, movement and retirement. It does not isolate one C loop or one generator.

All sixteen pairs reduced total compaction time, p99 and maximum response latency. Twelve reduced the charged total through 1,000 replies. In the second portable group, the total ranged from an 878 ms improvement to a 231 ms regression within pairs. The second native group included an 895 ms regression. Peak RSS changed in both directions. No result here establishes a consistent process memory or total throughput improvement.

The [driver](../scripts/05-drive.py) prepares lists only for already installed programs. This is important. Preparing them for every transient form during compilation could move work to startup and retain additional host storage. The simplest exact production experiment is to make this an explicit choice for a stable code pool. Retain the original enumeration for mutable providers. Reclaim the prepared data with the pool. Measure the cost through build and installation before deciding when to enable it.

### 5.4 Which part of preparation matters?

The previous comparison changed both how the program was enumerated and how many names it returned. A third image in `r11122` separated these effects on the portable scanner. The new control materializes an ordinary array including duplicates. The last variant stores the distinct names in a `BigInt64Array`.

| Representation | Stored words | Preparation, ms | Compact total, ms | p99, ms | Maximum, ms |
|---|---:|---:|---:|---:|---:|
| Existing generator | No added table | 0.16 | 380.52 | 38.61 | 68.58 |
| Array with duplicates | 56,246 | 16.37 | 232.50 | 26.79 | 51.98 |
| Ordered distinct array | 25,712 | 19.88 | 212.91 | 25.36 | 49.82 |
| Packed distinct words | 25,712 | 22.74 | 213.31 | 25.81 | 52.48 |

Preparing the ordinary array saved a paired median 148.02 ms in `compact` across 1,000 responses. Removing duplicates saved another 20.25 ms, with all four pairs improving for that interval. The p99 benefit of removing duplicates alone reversed in two pairs. Packing the distinct words changed total compaction by +0.02 ms at the paired median, with two changes in each direction. These [matched results](../sources/10-pairs.tsv) support ordinary arrays. A stored word count is not a measurement of the memory cost of a JavaScript array.

For a stable service the preferred candidate is the ordered distinct array. It avoids repeated bytecode traversal, stores fewer references and needs no packed buffer protocol. A plain array with duplicates is the simpler control. A one-shot compiler may be better served by the original generator because it pays no preparation cost. The trial changes no default.

## 6. The proposed collector API

The next examples describe a design, not exports available in the current npm packages. They are also in [11-api.ts](../scripts/11-api.ts). Gate `r11124` type-checked the callers, including expected type errors for a mismatched scanner, conditional full fallback and asynchronous decision. That verifies the proposed type relationships only. The runnable API in section 4 already exercises fragments, contextual help, callback timing and reuse of a dependency graph. A collector responsible for memory reclamation has stricter requirements.

### 6.1 A small grammar

```text
plan       := one whole cycle, optionally one young cycle
cycle      := identity + domain + scanner + optional policy + documentation
domain     := whole arena | suffix since the last successful collection
scanner    := trusted algorithm for a particular domain and word representation
policy     := a synchronous decision on an eligible allocation event
fragment   := a function adding declarations to a plan or cycle
binding    := an immutable built plan applied to a new heap
```

A domain defines what can move, which inputs establish reachability and what work follows tracing. A scanner enumerates the appropriate closure. A policy chooses among legal domains. A heap owns the arena, registrations, write tracking, reservation and the act of committing a collection. The author can vary a scanner without gaining the ability to remove weak processing or reorder a storage check.

A minimal caller should be able to construct an ordinary full collector.

```ts
const full = (p: Plan) =>
  p.cycle('full', gc.whole, c => c.scan(portable.full))

const standard = gc.plan('standard')
  .use(full)
  .doc({ summary: 'Exact full tracing with stable handles.' })

const allocation = standard.build()
const world = new World(allocation.open())
const session = new Session(world)
```

For an experiment the author adds one fragment and substitutes a scanner at the appropriate handle. `gc.whole` and `gc.suffix` are library components, not strings a user must interpret. The strings in `get` are local identities chosen by this caller.

```ts
const nursery = (p: Plan) =>
  p.cycle('recent', gc.suffix, c => c
    .scan(portable.young)
    .when(pressure => pressure.reason === 'capacity')
    .doc(({ params }) => ({
      summary: 'Trace new objects with ' + params.scanner,
      detail: 'All survivors become mature after the slide.'
    })))

const mixed = gc.plan('service').use(full, nursery)
const fallback = mixed.cycles().get('full')
if (fallback.range === 'whole') fallback.scan(node.full)

const compiled = mixed.build()
const a = compiled.open()
const b = compiled.open()
```

The two heaps share a recipe. They do not share marks, providers, dirty sets, slot boundaries, counters or pressure history. The Node scanner is an optional host component. A portable host can assemble the same domain with a portable scanner. Keep compiled native helpers and their toolchain imports outside the portable module.

### 6.2 Inspection and the type boundary

```ts
mixed.cycles().describe()
mixed.cycles().filter(c => c.range === 'suffix').map(c => c.help())
mixed.cycles().get('recent').help({ stage: 'service' })
a.describe()
```

Reading a plan should answer which mechanisms it offers. Reading a heap should answer what actually ran, including counts by domain and reasons for full fallback. No inspection allocates a Lisp object, enumerates a provider, obtains a native executable, advances a policy or performs a collection. Help resolves only its documentation callback. A debugger can use these same handles for explanations and completion.

The following TypeScript sketch shows the intended public surface. The library constructs scanner and domain handles. Their implementation is private to the heap package. Use the existing generic `Documented` and `Collection` types. Descriptions are plain, detached results. They are appropriate for a UI or report, not an instruction language.

```ts
type Range = 'whole' | 'suffix'
type Summary = { name: string, range: Range, scanner: string }
type Pressure = Readonly<{
  reason: 'capacity' | 'reservation'
  requestedWords: number
  oldWords: number
  youngWords: number
  capacityWords: number
}>
interface Domain<R extends Range> { readonly range: R }
interface Scanner<R extends Range> extends Documented {
  readonly range: R
  readonly name: string
}
interface Cycle<R extends Range> extends Documented<Summary> {
  readonly name: string
  readonly range: R
  scan(engine: Scanner<R>): this
  when(this: Cycle<'suffix'>, decide: (p: Pressure) => boolean): this
  describe(): Summary
}
type AnyCycle = Cycle<'whole'> | Cycle<'suffix'>
interface Plan extends Documented {
  use(...parts: Array<(p: Plan) => void>): this
  cycle<R extends Range>(
    name: string, area: Domain<R>, define: (c: Cycle<R>) => void
  ): this
  cycles(): Collection<string, AnyCycle>
  build(): { open(settings?: HeapOptions): Heap }
}
```

This sketch omits the private brand carried by library-owned components. A matching string from a JSON file is insufficient authority to supply a scanner. The full cycle is unconditional. Install only trusted, synchronous definitions. The supported first design has one representation, one mandatory full cycle and at most one young cycle. Use separate plans for alternative scanners. A runtime policy can decline a permissible young cycle. It cannot authorize a cycle the heap considers unsafe.

| Point in time | Runs | May retain |
|---|---|---|
| `use`, `cycle` | Fragment or declaration callback, once per invocation | Configuration handles and documentation |
| `build` | Check domain and scanner compatibility, compile the decision and dependencies | Immutable recipe and trusted code |
| `open` | Allocate per-heap state and bind the recipe | Only this instance's mutable state |
| `set`, `copyStorage`, owner update | Perform the checked store and record its destination | Dirty holders until the next commit |
| Eligible pressure | Evaluate `when` on a bounded read-only summary | No arena view or borrowed index |
| Safepoint | Execute the selected trace, then the heap's ordered commit | Counters and the resulting heap |
| `describe` and `help` | Produce data, evaluating documentation only for `help` | Detached answers |

The type of `Pressure` describes the two sources of a request. In the first implementation the runtime routes reservation pressure directly to full collection. Only capacity pressure can reach the example predicate. Its purpose is to opt in whenever permitted. A deployment can refine it with a synchronous policy of its own. For example, a service can decline a young collection during an edit using a signal owned by that service. It must supply a separate bound policy for each independent signal. Do not close over a mutable counter and inadvertently share it between `a` and `b`.

At `build` check the declarations before constructing any heap. A plan without a whole cycle reports “a collector needs one whole cycle”. A suffix declared twice reports “only one suffix cycle is supported”. A scanner bound to the wrong domain reports “scanner and cycle cover different ranges”. This check matters for JavaScript callers without type checking. Keep dispatch internal to the heap. A callback gets no reference through which to mutate the mark queue.

```text
Plan declaration ──build──> immutable recipe ──open──> heap-local binding
     |                           |                            |
     +-- descriptions            +-- legal components         +-- mutator
                                                              |
                         full <── veto / policy <── pressure ──+
                           |             |
                           |             +-- eligible suffix
                           v                         v
                     full marking              young marking
                           |                         |
                           +--- heap publication ----+
```

**Why this shape?** A switch in `make` is the simplest way to select one of two algorithms. It is sufficient for an early private experiment. It loses the ability to bind a common full strategy to multiple experiments, inspect registrations without running code, or reject a full scanner used on a suffix before opening a session. Conversely, a free-form list of phases would permit meaningless sequences such as sliding before weak resolution. Use a small decision record for dispatch and direct heap operations for effects. Use `tk.graph` where evaluations actually share computed inputs, as the trace study does. No dependency scheduler belongs on the path of every store.

A proposal belongs in `apps/common-lisp` first. Reusing `tk.fragment` as a general runtime plugin mechanism would confuse an IR builder extension with the authority to reclaim memory. An ordinary function over a plan already supplies the useful part of that abstraction. The helper that currently chooses a JavaScript or C scan becomes a scanner binding during implementation. There should be one full publication path and no driver that emulates a previous heap.

## 7. Implementing a safe young collection

### 7.1 Select the smallest useful change of layout

Give each heap two additional boundaries, `oldCount` and `oldWords`. Immediately after a completed full collection, every survivor is old. All later allocations are young. A successful young collection slides the surviving young objects down to `oldWords` and promotes them all. Previously old objects remain in place. There is no second address format and no change to Lisp equality.

```text
After a full collection
[ old A ][ old B ] |                                 capacity
                   ^ oldWords

Before a young collection
[ old A ][ old B ] | [ dead C ][ live D ][ dead E ]
                   ^ oldWords

After a young collection
[ old A ][ old B ][ old D ] |                        capacity
                            ^ new oldWords
```

A separate semispace nursery is a natural alternative. It gives the evacuator a disjoint destination, but it also consumes reserved space and requires each handle lookup to identify its arena. The current order-preserving slide already supplies a contiguous suffix. Promote at its first survival to avoid maintaining ages, multiple survivor spaces and new cross-generation edges after a successful cycle. The measured rate of old death during reload is the cost to watch. A survivor space is worth another experiment if short-lived promoted objects repeatedly cause full collections.

### 7.2 The invariant a barrier must maintain

Write `O` for the mature prefix and `Y` for the newly allocated suffix. A minor collection retains every element of `O`. This includes objects no longer reachable from roots. Therefore it must preserve every outgoing strong reference from **all retained old records**, even when the source would fail a full mark. Otherwise a later verifier, callback or diagnostic can encounter a dangling handle.

The remembered set is the set of old holders that may have acquired a young reference. A write barrier is the code that updates that set when a mutation occurs. Use a set of slot indices for the first implementation. Old slots do not move within an interval. Each successful cycle promotes all survivors and starts a new interval with no young objects, so the set can start empty. New storage for a whole object is useful because `Heap.set` already resolves the destination. A card table, which records fixed-size regions of memory, is a better experiment if a few huge vectors make rescanning disproportionately expensive. No such size threshold is established here.

| Mutation or event | Required action | Reason |
|---|---|---|
| `Heap.set` on a strong field | After validation and the store, record an old destination in the same operation. | The path covers ordinary destructive updates. A conservative dirty holder avoids another lookup on each store. |
| `Heap.copyStorage` | Record the old destination of any nonempty general-vector copy, including overlapping ranges. | The method writes through `copyWithin`, bypassing `set`. |
| `make` and `filled` | Protect constructor inputs and publish a young record. | The source object is new. It cannot be an old holder. |
| `construct` | Retain the current no-collection window and publish all records as young. | An earlier record in the same batch is already young. |
| Symbol, table, class or stream modification | Update a heap-owned host-edge record, or block young collection while the provider is opaque. | Host state can change without an arena store. |
| Array growth, hash resize | Preserve ordinals, generation boundary and remembered entries. | Resizing copies storage and rebuilds the index in slot order. |
| Full collection | Reset the generation boundary, dirty sets and any per-cycle scratch only after successful publication. | Every live ordinal can change. |

```text
store(owner, i, word)
    resolve owner and validate i and word using the current layout
    assign the word
    if a nursery is enabled and owner belongs to O and i is strong
        dirty.add(owner.slot)

copy(from, source, to, target, length)
    validate kinds and ranges and perform the existing overlapping copy
    if nursery enabled, length positive, to is an old general vector
        dirty.add(to.slot)
```

Both hooks must run in the same synchronous operation as the effect. A hook in a Lisp primitive such as RPLACA is insufficient. The same slot can change through a debugger, the image reader or an embedding call. The full-only plan should allocate no dirty set.

### 7.3 Make the host's obligations explicit

The hardest edge is one an ordinary arena traversal cannot see. The first implementation should distinguish three cases at registration. These are internal capabilities of the owning subsystem. A workload configuration cannot assert that an arbitrary callback is safe.

1. **Stable identities.** A verified, immutable code pool can supply its precomputed list of names. A newly attached record contributes its current references immediately. Once all of those objects have been promoted, an unchanged old list cannot contain a newly allocated handle. A symbol can acquire new associated state, so the symbol registration itself is tracked independently.
2. **Published mutable identities.** A trusted component maintains a list of currently valid words as part of each update. A change to an old or immediate owner records that owner in the heap's host remembered set. A change to the references of a young owner updates the same owned list. The list is read only if that young owner is reached. These lists must describe the same references as full tracing. Do not maintain one root specification per scanner.
3. **Opaque or promptly retired state.** Keep the existing provider and full-trace behavior. A live registration whose outgoing references can change invisibly, or whose retirement has observable effects that cannot wait for a full collection, prevents a young cycle. Count such registrations at attach, detach and retirement. The pressure check then takes constant time.

The second category needs explicit infrastructure. Add a heap-owned registration handle at the implementation layer. Its `replace(words)` operation publishes a fresh vector of references and records its owner in one mutation. `release()` removes both the registration and any dirty entry. Use it first for an owner whose complete mutation paths have been audited. A read-only closure over a mutable JavaScript map does not qualify. Where an existing provider is the authority, migrate all writes for that owner in a single change or leave it opaque.

For the initial pilot classify all external `attach` registrations as opaque. Never call an arbitrary provider merely because its owner happens to be mature. Empty-edge internal cleanup entries may be deferred only after their owners have proved that postponement until a full collection is unobservable. File closure in `Streams.register` requires particular care. Make attached owners on young arena objects enumerable for retirement if their owner dies. Never read their edges as a root just because they are registered.

An immediate owner has no physical generation. Treat tracked immediate owners as retained until a full collection, consider their current published edges at registration and every update, and do full-trace retirement for them. Audit `LispSymbol.trace`, `acquire`, `release` and all `Cell` changes together. A reference from an immutable program name list to a symbol that was uninterned later must still preserve the symbol's current value. Re-evaluate symbol ownership on the full path. Never cache the result of `metadata.has(name)`.

Keep a **blocker count by registering subsystem** in the diagnostics. If the real service still always selects a full trace, identify the owners that prevent eligibility. Migrate only the next demonstrably useful category. This design can initially yield zero eligible young collections. The observation table in section 5 uses an oracle and gives no minimum number of legal cycles.

### 7.4 Determine when a suffix scan is sound

The public `collect()` remains exact. An image query always runs an independent mark on persistent roots. Verification, stress, pressure involving reserved words, an externally visible weak container, an opaque provider or a request requiring more space than an empty suffix offers all use the full procedure. Start with a count of allocated weak containers and conservatively block even when one might be unreachable. The full mark can remove it. This simple rule preserves weak clearing and avoids a second algorithm for deciding whether an old referent is actually dead.

For an eligible pressure event, first let the trusted policy decline. Snapshot the ordinary roots and the pending arguments exactly once before provisional marking. No external provider runs twice if an attempted young scan proves insufficient. Reuse that snapshot, in order, if a full trace is required. Do not retain those words as extra roots after the operation.

An active reservation by itself need not prevent the fast path. Check the same trigger as `Heap.make`, using the reservation phase and the size including the identity word. A request reaching the protected zone forces the full path even if the arena is also exhausted. Take the full path during delivery or rearming of a storage condition as well. For an ordinary armed reservation below the trigger, a sufficient early rejection is `oldWords + requestedWords > min(capacityWords, allowedWords)`. Even a completely dead young region could not fit the request under that bound. The existing allocator alone applies the refusal, rearming and growth rules.

```text
respondToPressure(request)
    if exact operation, unsafe host state, weak objects or budget pressure
        perform ordinary full trace and commit
    else if no suffix plan, no possible fit or policy declines
        perform ordinary full trace and commit
    else
        seed = snapshot registered roots and pending inputs once
        candidate = markYoung(seed)
        if candidate leaves too little free space
            discard scratch and use full mark from seed
        else
            commitSuffix(candidate)
    let the allocator apply its existing capacity and reservation checks
```

The simplest definition of too little space uses the current allocator's existing decision. Fall back if the prospective end exceeds the arena or allowance, or if the retained set would cause the current growth rule to expand the arena. A large dead prefix must not cause a premature growth decision. If the only reason for fallback is this conservative growth check, report it separately. Keep externally requested full pressure and provisional work distinct in the statistics. Never consume the condition-delivery allowance via a speculative cycle.

```text
markYoung(seed)
    allocate scratch for the suffix only
    discover(w)
        if w is a valid handle in Y and its relative slot is unmarked
            mark its relative slot and enqueue its absolute slot

    discover all seed words
    for each dirty old arena holder
        discover the words in its current strong suffix
    for each remembered mature or immediate host owner
        discover its current published words
    while the queue contains work
        take a marked young slot
        discover its tracked host references, if any
        discover its strong fields using the shared layout
    return marks and the exact retained size of the young subset
```

**Why is a young object safe to release?** Consider a strong path to any live young object. If it stays entirely in the young graph from a direct root, the queue discovers it by closure. Otherwise take the last edge entering the suffix from a mature or immediate source. That source either acquired the young reference after the last completed slide, or was registered after it. The applicable barrier or host publication records that source. The remaining path stays in the young graph. By induction its end is marked. A cycle requires no special treatment because discovery enqueues a slot at most once.

This proof permits extra retention through dead old holders. A full traversal remains the only way to reclaim their storage, establish exact image reachability and perform externally observable cleanup. In verification runs compare the full live set with the young result by inclusion. Require equality for the fully observable result after a forced full collection on equivalent inputs. Equality of the two intermediate sets would reject legitimate conservative retention.

Concretely, compare `(full live slots ∩ young slots) ⊆ candidate slots` before either slide, using disjoint scratch marks, the same root snapshot and stable published reference lists. For a diagnostic run commit only the full result. The candidate must never read the full mark. To check the post-slide behavior, run identical input in separate fresh workers and force a full collection at the same program boundary. Compare Lisp results, observable cleanup and object relationships, not incidental addresses.

### 7.5 Slide the suffix without rebuilding the old index

A work-saving mark is insufficient if `compact` clears every bucket and reinserts all old objects. The present implementation has a useful invariant. New records are appended. `rebuild` inserts handles in slot order. Lookups probe linearly from the hash position to the first free slot. No existing entry moves during a normal insertion.

Suppose the final insertion is removed. There can be no earlier key whose search depends on probing through its bucket, because that bucket was free when every earlier key was inserted. Clearing this final bucket restores the preceding table. Repeating this argument removes an arbitrary suffix in reverse order. It is essential to remove *all* recent keys before sliding survivors. Removing only dead keys in forward order can hide a live key behind a newly created hole.

```text
two keys whose home is the last bucket
index           0     1     2     3
after A then B [ B ] [   ] [   ] [ A ]
remove A first [ B ] [   ] [   ] [   ]  lookup B stops at 3
remove B first [   ] [   ] [   ] [ A ]  lookup A still succeeds
```

```text
commitSuffix(marks)
    invalidate the last-handle hint
    for i from count-1 down to oldCount
        clear bucket for header i using original offsets
    write = oldWords
    keep = oldCount
    for i from oldCount through count-1
        if i survived
            slide record i to write with overlap-safe copying
            set starts[keep] and types[keep]
            insert the existing identity with its new ordinal
            advance write and keep
    finalize the sentinel, counts and retired young metadata
    update used length, moved and reclaimed words without new allocations
    make all survivors mature and reset remembered sets
```

Reuse the internal index insertion logic. Calling the current `publish` unmodified would increase the mutator allocation count for every survivor. Preserve the current full procedure's accounting. A metadata array resize may still rebuild the whole table. Defer optional shrinkage to a full cycle so that the ordinary young path can skip the prefix.

[07-index.mjs](../scripts/07-index.mjs) tests the real `Heap.bucket` method. The wraparound control showed the false negative from forward deletion. The second experiment copied the arena, starts and buckets before each full slide, retained the entire old prefix in the copy, selected young survivors using the observed mark and validated every original key after suffix removal and reinsertion. `r11114` checked 844,641 outcomes on uu and 844,793 on bling over 18 cycles per host. The [receipt summary](../sources/08-receipts.txt) reports the counts. These are lookup checks across cycles, not counts of distinct objects.

This proves feasibility for the sampled indexes. The test copies the whole structure and checks all keys. It supplies no performance number for an in-place implementation. The proof depends on the current probing discipline. An index that reorders entries on insertion or interleaves arbitrary deletions needs its own deletion rule. The simplest fallback is a full rebuild. A separate young index would make discarding young keys easy but add a second lookup domain to normal reads.

## 8. Which components belong in the toolkit?

The [second edition of The Garbage Collection Handbook](https://gchandbook.org/editions.html) dates to 2023. The relevant engineering questions here are how to choose the region to collect, how to describe outgoing references, how the compiler exposes roots and who may move memory. [MMTk's plan interface](https://docs.mmtk.io/api/mmtk/plan/trait.Plan.html) provides a useful precedent for separating constraints, collection work and release. Its [generational introduction](https://docs.mmtk.io/tutorial/mygc/gencopy.html) motivates testing the survival distribution. The [V8 team's description of generational scavenging](https://v8.dev/blog/trash-talk) explains why incoming references from the old generation are additional roots. It describes a particular implementation of V8. It does not establish which V8 algorithm ran inside a particular Node process in our measurements.

### 8.1 Three existing clients

| Runtime | Identity and movement | Actual integration points |
|---|---|---|
| Common Lisp | Stable 64-bit handles. Payload records slide. | [Heap](../../../../../../apps/common-lisp/src/world/heap.ts), [Node scanner](../../../../../../apps/common-lisp/src/node-heap.ts), [saved images](../../../../../../apps/common-lisp/src/world/image.ts) |
| Scheme and Elixir | A moving collection updates tagged references in roots and fields. Scheme uses i64, Elixir i32. | [Scheme](../../../../../../apps/scheme/src/heap.ts), [Elixir](../../../../../../apps/elixir/src/mid/heap.ts), [Mid range emission](../../../../../../packages/mid/src/trace.ts) |
| JavaScript | The generated runtime copies objects and tracks tagged writes into image storage. | [RTQ binding](../../../../../../apps/js/src/rtq/gc.ts), [collector, barrier and verifier](../../../../../../apps/js/runtime/gc.rtq) |

In Scheme and Elixir `emitTraceRange` emits a loop over a fixed memory range. The caller supplies the emitted forwarding operation. Root slots have the shared `ROOT_SLOT_BYTES` stride. Payload fields advance by the tagged word width. The API already captures a useful common operation across two representations. A forwarder that returns an updated pointer is unnecessary for Common Lisp's stable handles.

For a Mid backend inspect [opt/gcroots.ts](../../../../../../packages/mid/src/opt/gcroots.ts). In precise mode `GC_ROOT` identifies values that carry roots. `keepCollectorsCalled` protects the relevant call boundaries from inlining. `keepGcRoots` arranges publication and use of relocated values. An interior address derived from a movable root cannot remain usable across a collecting call. This is a compiler liveness constraint. The Common Lisp activation protocol instead publishes typed words for a machine that owns suspended frames. Neither mechanism subsumes the other.

### 8.2 What to share and when

- **Reuse now.** Use `Documented`, `Collection` and the existing stage graph for experiment descriptions. Use the current Mid tracing helpers when emitting a copying collector. Reuse the service worker's clock and oracle.
- **Keep local.** Put the Lisp layout, symbol ownership, retirement, image, reservation and stable-index rules in Common Lisp. Upgrading a Scheme semispace does not need a Common Lisp symbol table.
- **Candidate for extraction.** A trace experiment can use detached object identities, explicit roots, strong references and edge classes independent of physical representation. Exercise it once against the Common Lisp holder set and once against the JavaScript dirty-card verifier. The JavaScript producer must correlate identities before and after forwarding. Extract the analysis only when those two producers can answer the same question without either client imitating the other's layout.
- **Do not erase differences.** A moving direct-reference collector must rewrite every live reference. A handle collector updates its index. A single callback that sometimes rewrites and sometimes ignores a word would hide this difference at precisely the boundary that requires proof.

### 8.3 Alternatives and decision criteria

| Candidate | Simplest useful alternative | Why or when to proceed |
|---|---|---|
| Prepared program references | Run the original generator at every full mark. | Keep the generator for ephemeral units. Experiment with stable units where repeated traces repay preparation. |
| Young suffix slide | Keep the current collector and change the initial capacity. | Capacity already changes collection frequency. The suffix aims to reduce individual pause work without requiring another arena. |
| Young semispace | Slide the suffix in place. | Compare when copying only survivors could avoid visiting enough dead records to repay space and index complexity. |
| Nonmoving mark and sweep | Keep dense sliding. | Stable handles already make movement local. Sweep would require allocation from holes, a fragmentation measure and a new index invariant. |
| Incremental marking | Shorten synchronous work first. | Incremental steps require a mutation invariant while marking is incomplete and a budget for each step. Measure remaining pause targets first. |
| Concurrent or parallel collection | Continue using one synchronous owner and the callback-free native scan. | Cross-thread ownership, handshakes, memory ordering and safe host callbacks demand runtime infrastructure the present synchronous binding lacks. |

This order tests increasingly invasive explanations. It does not rank all collectors for all applications. Select the simplest experiment that can answer the next question under the actual representation.

## 9. Implementation and review sequence

### 9.1 First change the cost of a full mark

1. In [machine.ts](../../../../../../apps/common-lisp/src/world/machine.ts) isolate the enumerator for the names of one installed, verified program. Use the program's existing ownership boundary. The cache holds words and belongs to the same pool. It cannot own the pool or become a global root.
2. Establish which installation paths provide immutable bytecode. Preserve the original source of truth for mutable or short-lived units. If a supported operation replaces a program, associate new storage with the new program before publication. Never reuse a table solely because a file path or function name matches.
3. Use the full scanner unchanged. Exercise uninterning, release of the final closure, restore, repeated edits and native image teardown. Compare total setup, CPU, RSS and pauses against direct enumeration on cold builds and running services.
4. If preparation wins only after repeated scans, bind it to deployments that actually reach that use count. The observed service is a single workload. Avoid a fixed global promotion or preparation threshold based on these medians.

### 9.2 Extract mechanisms and add the young path

| Order | Proposed source change | Evidence before proceeding |
|---|---|---|
| A | In `apps/common-lisp/src/world/heap.ts` separate root enumeration, strong traversal and publication without introducing a second full collector. Bind the existing native scan in `src/node-heap.ts`. | Same portable and native full-mark behavior, including failed provider and retry tests. |
| B | Introduce the small plan and bound pressure decision in a new `world/collector.ts`. Keep host modules out of portable imports. Export only adopted handles through `apps/common-lisp/src/index.ts`. | Type-check the section 6 callers and the impossible compositions. Count callback evaluations and create independent worlds from one plan. |
| C | Add boundary tracking and the two store hooks. Give internal metadata registrations explicit ownership and eligibility. | Run the existing full collector while recording shadow misses, untracked stores and blocker counts. Every omitted strong edge must be explained and repaired. |
| D | Introduce the suffix trace with an isolated mark buffer. Derive reachability from published references, never from a full mark. | In a diagnostic binding, compare the same immutable input against the production full trace, testing inclusion and retained edges. Include dead old holders. |
| E | Refactor slot insertion, implement reverse suffix removal and promote survivors. Keep the existing full path for exact requests. | Exercise wraparound, repeated slides, capacity changes, quota pressure, pending arguments and forced full collection. Verify membership and complete semantics. |
| F | Measure an opt-in plan with fallback diagnostics. | Report eligible, attempted, committed and full cycles separately. A plan with zero committed young cycles is a negative result. |

Do not build a native suffix scanner until the portable path establishes a benefit and its remaining cost is in traversal. At that point use a separate capability for relative slot marks and a bounded frontier. Do not pass a suffix-sized marks array to the existing whole-arena C ABI.

### 9.3 Correctness exercises for the intern

Start with the [heap tests](../../../../../../apps/common-lisp/test/heap.test.ts). They already enumerate directed graphs on three vertices, exercise long lists, constructor inputs, hard limits, recovery and interruptions. Extend existing cases by selecting an old subset, publishing it with a full collection, creating the remaining young vertices and installing the final edges through the public mutation paths. Three vertices suffice to express an old-to-young edge followed by a back edge or a second young child. They do not replace the long-list and realistic service checks.

- **Remembered sources.** Retain an old object with a single young child through scalar writes and separately through `copyStorage`. Overwrite, clear, copy overlapping ranges and mutate several slots of the same destination. Include a dead old holder whose child must remain valid until a full cycle.
- **Host ownership.** Use the seven-child example from section 5. Add a symbol that is interned, then uninterned while referenced from installed code. A provider with a visible retirement action must force the full path unless its exact semantics have been implemented.
- **Weakness and interruption.** Construct a weak container at the budget boundary. Verify that the input survives construction but a subsequent full collection can clear it. Exercise a provider that aborts a trace, then retry successfully without stale marks, lost dirty state or early retirement.
- **Compiler and runtime interaction.** Run [native stack tests](../../../../../../apps/common-lisp/test/native-stack.test.ts) and [native heap tests](../../../../../../apps/common-lisp/test/native-heap.test.ts) with frame publication, generated cell and pair construction, debugger access and deoptimization. Assert the relevant path counters as well as answers.
- **Image and resource behavior.** In [image.test.ts](../../../../../../apps/common-lisp/test/image.test.ts), save a world with temporary and persistent owners, restore it and check shared and circular identities. Exercise [storage-pressure.test.ts](../../../../../../apps/common-lisp/test/storage-pressure.test.ts) and [stream-file.test.ts](../../../../../../apps/common-lisp/test/stream-file.test.ts) with handlers, rearming and deferred host cleanup.
- **Qualification.** Use the existing register-by-name ANSI comparison and CL-PPCRE, Alexandria and event application jobs from PERF-07. Record every baseline failure and omission separately. Check both architectures. Compare values and observable effects, never generated machine bytes.

### 9.4 Measurement contract

Record each application phase independently. Include cold compilation, restoration, first verified reply, steady state, edit and warm reuse. Record elapsed and process CPU time, allocation words and count, free and used arena capacity, scans by domain, root and provider counts, dirty holders, fields visited, promotion, retained old words, index operations, and moved and reclaimed words. Measure time in complete collection, p50, p95, p99 and maximum response time, process peak RSS and host allocation counters. Record which response contained a collection. The latency of an entire marked response is an upper bound on time spent inside its collector.

Use fresh workers, fixed inputs, balanced order and at least the existing comparator in every study. Pin one image within a comparison and repeat on another image to assess layout sensitivity. The service's 1,000 replies leave ten ranks above empirical p99. They cannot resolve rarer tails reliably. Publish individual differences and reversals. Additional repetitions should be driven by uncertainty in the decision. Correctness is gated. Timing is a report and a basis for policy selection.

The incremental benefit of a nursery must be measured against the best supported full-only configuration on the same workload, including the cost of writing the remembered set when no collection occurs. If the full collector with prepared immutable references meets the latency target at lower complexity, stop there.

## 10. Where to read, run and verify the work

### 10.1 File and API map

All paths in the first table are relative to the repository root. Follow the named functions when line numbers move.

| File | Start here | Question it answers |
|---|---|---|
| [apps/common-lisp/src/world/heap.ts](../../../../../../apps/common-lisp/src/world/heap.ts) | `make`, `set`, `copyStorage`, `attach`, `compact`, `bucket` | When can a handle move, survive or become unreachable? |
| [apps/common-lisp/src/world/machine.ts](../../../../../../apps/common-lisp/src/world/machine.ts) | `names` and the code-pool registrations | Which identifiers does installed bytecode keep live? |
| [apps/common-lisp/src/node-heap.ts](../../../../../../apps/common-lisp/src/node-heap.ts) | Native heap binding | Which arrays cross the boundary and who finishes a mark? |
| [packages/toolkit/src/stages.ts](../../../../../../packages/toolkit/src/stages.ts) | `StageGraph`, returned by `tk.graph` | When does a new trace invalidate a shared input? |
| [collection.ts](../../../../../../packages/toolkit/src/collection.ts) and [docs.ts](../../../../../../packages/toolkit/src/docs.ts) | `Collection` and `Documented` | How do callers inspect named components or request contextual help? |
| [packages/mid/src/trace.ts](../../../../../../packages/mid/src/trace.ts) | `emitTraceRange` | Which assumptions differ in a runtime with a different reference representation? |
| [packages/toolkit/docs/api-design.md](../../../../../../packages/toolkit/docs/api-design.md) | The public API review | What must be visible at authoring, execution and inspection time? |

The ticket's scripts are deliberately outside the application. The observer accesses implementation fields in the source build to perform a controlled study. It is unsuitable as a runtime extension point. This table follows the dependencies of the evidence.

| Ticket files | Job |
|---|---|
| [00-probe](../scripts/00-probe.mjs), [01-study](../scripts/01-study.mjs) | Probe the installed toolkit and compile the source declarations into a dependency graph. |
| [02-controls](../scripts/02-controls.mjs), [02-observe](../scripts/02-observe.mjs) | Produce a graph with known omissions and capture the normal mark. |
| [03-service](../scripts/03-service.mjs), [03-study](../scripts/03-study.py), [04-audit](../scripts/04-audit.py) | Restore, run and edit the application. Read both hosts' logs and calculate phase totals. |
| [05-pools](../scripts/05-pools.mjs), [05-drive](../scripts/05-drive.py), [06-compare](../scripts/06-compare.py) | Vary only the enumeration of installed names. Pair runs by scanner and rotation. |
| [07-index](../scripts/07-index.mjs), [08-receipts](../scripts/08-receipts.py) | Exercise collisions and check every replayed lookup. Reconstruct the timing tables from the original records. |
| [09-storage](../scripts/09-storage.py), [10-storage](../scripts/10-storage.py) | Rotate four representations with the same portable scanner and separate the effects on preparation, pause and latency. |
| [11-api](../scripts/11-api.ts), [11-tsconfig](../scripts/11-tsconfig.json) | Type-check the proposed declarations and callers against the current packages without emitting runtime code. |

### 10.2 Start with the archived data

From the repository root, use the committed artifacts first. The commands below only read existing data. `cmp` compares tables from the same input, not generated code from two compilers.

```sh
ticket=ttmp/2026/12/16/CTK-CL-GC-01--composable-garbage-collection-for-common-lisp-and-the-compiler-toolkit
python3 -B "$ticket/scripts/04-audit.py" |
  cmp - "$ticket/sources/03-study.tsv"
python3 -B "$ticket/scripts/04-audit.py" 07-replay |
  cmp - "$ticket/sources/07-replay.tsv"
python3 -B "$ticket/scripts/08-receipts.py" |
  cmp - "$ticket/sources/08-receipts.txt"
```

Read [03-study.tsv](../sources/03-study.tsv) by phase. Divide surviving words by newly allocated words **within** the required phase. The first collection spans restoration and service. The final flush and edit have their own lifetimes. Do not silently add either to the steady sample. Read [10-workers.tsv](../sources/10-workers.tsv) to recover the individual workers behind the representation table. A worker's maximum is the largest observed response. A median of worker maxima is not a worst-case bound.

### 10.3 Reproduce on Gate

Use a workspace with its dependencies installed, the pinned data fetched by Gate, and no competing ticket overrides for the same workload. Read the [Gate user guide](../../../../../../tools/gate/docs/user-guide.md) and the [uu protocol](../../../../../../tools/uu/README.md) before submitting. The base below is the pre-study revision used in this branch. For a new implementation replace it with the revision your branch started from. Set `ticket` as above.

```sh
npm run -s gate -- link "$ticket/gate/84-age.ts"
npm run -s gate -- link "$ticket/gate/89-api.ts"
checks=cl/gc-probe,cl/gc-age,cl/gc-contract
npm run -s gate -- test --base dbf24a3 --no-supersede \
  --also "$checks" --suites "$checks"
npm run -s gate -- unlink 89-api.local.ts
npm run -s gate -- unlink 84-age.local.ts
```

The probe checks the observable heap hooks and the plan's callback timing. The age suite checks the service on x64 and arm64. The type contract runs on x64. The two timing studies use alternative definitions of the same `bench/timed` workload. Link exactly one of them at a time. Choose a fresh label for every timing. These commands illustrate one campaign of each kind.

```sh
npm run -s gate -- link "$ticket/gate/86-pools.ts"
checks=cl/gc-names,cl/service-heap,cl/service-prime
npm run -s gate -- test --base dbf24a3 --no-supersede \
  --also "$checks" --suites "$checks"
OUT="$PWD/$ticket/sources" tools/bench/uu.sh gc-pools-new-image
npm run -s gate -- unlink 86-pools.local.ts

npm run -s gate -- link "$ticket/gate/88-storage.ts"
npm run -s gate -- test --base dbf24a3 --no-supersede \
  --also cl/gc-storage --suites cl/gc-storage
OUT="$PWD/$ticket/sources" tools/bench/uu.sh gc-storage-new-image
npm run -s gate -- unlink 88-storage.local.ts
```

The [diary](../log/01-design-and-measurement-diary.md) records the actual route, labels, probes, corrections and per-request commands. For a new image run the appropriate reader over its new JSONL file, then repeat with `--pairs`. Keep the raw records with their own timing receipt. A changed count is a reason to inspect the source, image, phase and plan identities before attributing the difference to the collector.

### Later

- Implement the native suffix frontier only if the portable collector spends material time tracing young fields.
- Investigate a separate survivor generation if repeated promotion causes frequent expensive full cycles.
- Add weak processing on the young path only with an explicit liveness rule for old referents and prompt cleanup.
- Consider incremental or concurrent marking after measuring the remaining pauses and designing synchronization with generated code.
- Extract a shared production library when a second runtime can use the same capability and ownership rules.
