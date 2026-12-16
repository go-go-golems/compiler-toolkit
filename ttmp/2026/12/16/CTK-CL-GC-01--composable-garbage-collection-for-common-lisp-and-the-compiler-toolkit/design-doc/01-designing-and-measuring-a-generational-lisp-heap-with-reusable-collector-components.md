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
RelatedFiles: []
ExternalSources: []
Summary: A collector plan language, an executable observation experiment and a design for a bounded nursery.
LastUpdated: 2026-12-16T13:51:43.304108263-05:00
WhatFor: Teach a new runtime engineer how to make a safe, measurable change to the Common Lisp heap.
WhenToUse: Read before modifying the heap, root providers, scanner or collector selection.
---

# Designing and measuring a generational Lisp heap with reusable collector components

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

## 6. The proposed collector API

The next examples describe a design, not exports available in the current npm packages. The runnable API in section 4 already exercises fragments, contextual help, callback timing and reuse of a dependency graph. A collector responsible for memory reclamation has stricter requirements.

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
