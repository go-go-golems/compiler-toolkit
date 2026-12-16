---
Title: Allocating and tracing Lisp objects across the native runtime and its host
Ticket: CTK-CL-PERF-05
Status: active
Topics:
    - backend
    - frontend
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/node-heap.ts
      Note: Opt-in Node traversal
    - Path: repo://apps/common-lisp/src/world/heap-scan.c
      Note: Field and index validation
    - Path: repo://apps/common-lisp/src/world/heap.ts
      Note: Identity and layout
    - Path: repo://apps/common-lisp/src/world/image-arena.ts
      Note: Portable object relocation
    - Path: repo://apps/common-lisp/src/world/machine.ts
      Note: Roots during execution
    - Path: repo://apps/common-lisp/test/heap.test.ts
      Note: Tracing controls
    - Path: repo://apps/common-lisp/test/storage-pressure.test.ts
      Note: Recovery and failure paths
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/reference/90-sustained-execution-ownership-and-fault-recovery.md
      Note: Retention evidence
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-05--compact-lisp-storage-and-native-garbage-collection/reference/01-storage-experiment-controls-and-adoption-decision.md
      Note: Implementation results and measurements
ExternalSources: []
Summary: Control live storage and resident cost with compact metadata, bounded allocation and an exact collector.
LastUpdated: 2026-12-16T10:25:09.000319518-05:00
WhatFor: Allocating and tracing Lisp objects across the native runtime and its host
WhenToUse: Use with the frame maps from PERF-04 or to start the independent retention census.
---

# Allocating and tracing Lisp objects across the native runtime and its host

**CTK-CL-PERF-05** · Milestone C • memory · [Performance roadmap](../../CTK-CL-PERF-ROADMAP--common-lisp-performance-roadmap/design-doc/01-making-common-lisp-programs-fast-to-build-start-and-run.md)

**Implementation result.** [The experiment report](../reference/01-storage-experiment-controls-and-adoption-decision.md) contains controls, results and replay instructions. The compact portable heap is the default, and Node hosts may opt into native field scanning. The checked allocation leaf is an explicit internal experiment. The sections below identify what the compiler can rely on today.

## What does a large process mean?

A Lisp program can release every temporary object while its operating system process retains pages. A second program can retain a single closure that keeps a large compiled library alive. A third may spend most of its time allocating short-lived cons cells while displaying a small live set. Each needs a different change. This ticket starts by separating retention, reservation and allocation rate.

Scope includes all existing heap layouts, one synchronous world per Session, bytecode and native execution, host metadata, image save and restore, and the existing recoverable storage-pressure protocol. Introduce native allocation first for fixed-layout pairs and cells. All other kinds continue through the heap owner until their field checks and root rules are implemented. The collector must cover every kind, including mixed populations created by both paths.

### Evidence to reproduce

The [CL-018 sustained study](../../../../../../ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/reference/90-sustained-execution-ownership-and-fault-recovery.md) sampled repeated replacement and retained versus released objects. At matched release points the live object and word counts returned to the same values. The Lisp arena grew from 8,192 to 32,768 words in one cohort. That explains exactly 196,608 additional backing bytes. It cannot explain a change of tens of MiB.

In a separate matched study the native process retained about 26–30 MiB of extra resident memory after allocator trimming on both architectures. The attribution was unresolved. Trimming was a diagnostic intervention. It does not identify individual owners or establish an unbounded leak. The [r10529](../../../../../../ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/sources/r10529.tsv) combined peak of 203.7 MiB versus 146.7 MiB for VM belongs to another workload and measures a high-water mark. Do not subtract one study from another.

## Read the storage representation

[heap.ts](../../../../../../apps/common-lisp/src/world/heap.ts) represents a `Word` as a bigint. Immediate integers use an even tagged word. Objects have stable tagged handles. The handle serial is shared across heaps so an object from a different world cannot accidentally select a local allocation. A handle indexes metadata, including an offset into a `BigInt64Array`, the kind and the payload length.

```text
root providers      machine packets       host metadata edges
      |                    |                     |
      +--------------------+---------------------+
                           v
                  stable handle H
                           |
              table[H] = offset, kind, length
                           |
        arena ... [ H | field 0 | field 1 ] ...
                    ^       |         |
                  header  strong    strong        pair
                          raw id    strong ...    closure
                          weak                    weak object
```

A pair occupies three words including its handle. A closure skips its first payload word when tracing. Raw integer limbs, floating-point bits, characters and packed data must never be interpreted as references because their bit patterns resemble a handle. A weak referent needs protection during construction even though the resulting weak field is not strong. A host side table can be keyed by a symbol as well as an arena object.

### Practice with the current API

```ts
import { Heap } from '@go-go-golems/ctk-common-lisp'

const h = new Heap({ stress: true, verify: true })
const nil = 1n
const pair = h.scope(keep => {
  const label = keep(h.string('A'))
  return h.cons(label, nil)
})
const release = h.roots(() => [pair])
h.set(pair, 1, pair)
const live = h.collect()
const same = h.get(pair, 1) === pair
release()
const after = h.collect()
```

`scope` keeps a temporary through subsequent allocations. Register the returned word before another allocating operation. JavaScript holding the bigint is insufficient for Lisp liveness. With the explicit root the pair is cyclic and reachable. After release the cycle cannot keep itself alive. Compare `live.objects` and `after.objects`. `describe()` reports capacity and cumulative counters without performing a collection. See [the ownership tests](../../../../../../apps/common-lisp/test/heap.test.ts).

## Part I. Locate the owner before changing the representation

Run equal-input processes using [PERF-01](../../CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/design-doc/01-measuring-compiler-cost-execution-and-memory-on-matched-common-lisp-workloads.md). Compare a small population, a deliberately retained population and a released population with the same peak allocation work. Repeat installation under one name, rotation across names and repeated creation and closing of sessions. Keep the number and identity of definitions and artifact bytes in the record. Include the previous high-water workload so prior measurements remain comparable.

| Accounting domain | Record at each named point | Interpretation |
|---|---|---|
| Lisp | Objects, used words, capacity, allocated and moved words by kind | Logical retention and collector traffic |
| JavaScript | Live heap, physical heap, external bytes, backing stores | Host and metadata ownership |
| Code | Live pools, handles, mapped libraries and executable pages | Loading and retirement |
| Process | Current resident, proportional if available, anonymous and file-backed pages, peak | Memory visible to the OS |
| Work | Calls, stores, bytes allocated per operation, collection time and pauses | Cost per completed result |

Backing stores can appear in several counters. Do not sum overlapping categories. Match mapping identities across phases and label the residual unassigned. Record both an ordinary run and a separate diagnostic run with explicit collection at fixed release boundaries. Never include diagnostic trims or profiler snapshots in a timing claim. If retained compiler graphs dominate, fix the lease or closure that retains them before drawing a conclusion about GC.

## Part II. Replace expensive metadata experimentally

The simplest change is to preserve the existing arena and compact `Map<Word, Entry>` values into numeric columns. The first experiment used a handle-to-slot map plus typed offsets and kind bytes indexed by a dense local slot. Adjacent offsets supply the length. Maintain a live extent and allocation-order traversal. Derive widths from the supported word and length limits. Do not truncate a potentially larger offset to 32 bits. Compare memory at identical live counts and lookup costs on pair traversal.

A table addressed directly by global serial can grow with past allocations or unrelated worlds. Reject it. The second experiment replaced the map with numeric buckets and full-key comparisons. A slot remains allocated until collection. Rebuild the index once from survivors after deleting records. The [measured rotation](../sources/06-pair.tsv) shows the repeated peak benefit. Cross-world identity remains subject to direct tests. Keep side metadata sparse. Do not allocate an empty JS descriptor for every cons cell.

When moving compacted metadata, update each surviving handle's local slot and preserve its original identity. Reusing a local slot must not admit a stale handle. Continue walking objects in physical allocation order when sliding payloads. A hash iteration order that differs from physical order can overwrite an unread record.

## Part III. Give generated code a bounded allocation path

An ordinary compiler integration will need the precise frame maps from [PERF-04](../../CTK-CL-PERF-04--native-lisp-activation-records-and-runtime-services/design-doc/01-calling-lisp-functions-and-resuming-the-runtime-from-native-frames.md). The bounded leaf needs only Run's existing verified exchange window. Reusing it avoids introducing a second memory ABI or exposing a movable arena pointer. The TS owner reserves serials and descriptor space, then publishes after validation. This is the internal API implemented by [Heap](../../../../../../apps/common-lisp/src/world/heap.ts).

```ts
construct(kind: 'pair' | 'cell', count: number, frame: BigInt64Array,
          invoke: (frame: BigInt64Array) => void): Word | undefined
```

The supported input is a known positive number of complete fixed-layout records and a private frame large enough to contain them. The trusted synchronous producer writes every field. It cannot enter Lisp, suspend or rely on work being committed partway through the batch. The result is the last record's handle. A caller must establish ownership before the next operation that can allocate. An unavailable window returns `undefined` before invocation, leaving ordinary allocation in charge of pressure.

```text
if stress, space, reserve or rearm requires a heap service:
    decline before invoking the producer
reserve fresh serials and fill header lanes
invoke the linked leaf in the private frame
for every record in allocation order:
    compare the complete header with its assigned handle
    verify each reference is pre-existing or an exact earlier record
copy the validated range, publish each descriptor and advance the cursor
return the last handle
```

The frame never aliases the arena. No native pointer remains live through a service call. Serial numbers consumed before a producer failure are not reused. Preflight declines in stress mode, keeping service-path coverage for each allocation. The [working example](../scripts/04-native.mjs) constructs a list by loading the previous reserved header as the next tail. Its measured cold-start cost rules out enabling this automatically.

[The existing reservation](../../../../../../apps/common-lisp/src/world/heap.ts) distinguishes armed, delivering and eligible phases. An outer drive shares its allowance with nested work. A refusal may need memory to signal a Lisp condition. Preserve the delivery reserve and the current rearm test, including collection before refusal. Test exact-fit and just-over-limit requests with a handler that releases live data and one that does not.

## Part IV. Move tracing while retaining one liveness decision

Begin with the existing collector over compact metadata, then implement the native scan against the same layout description. Keep the host responsible for enumerating JS-owned roots and retirement callbacks. A frontier exchange lets a native scanner request edges for discovered metadata owners. Eagerly rooting the entire metadata table would retain dead cycles.

```text
seed work with active roots and protected allocation inputs
while pending words or pending host owners exist:
    visit each newly discovered identity once
    enqueue edges from reachable host metadata
    scan the strong suffix defined by its object kind
freeze membership after the shared queue drains
for each live weak object:
    clear a dead collectable referent according to current heap rules
slide survivors in physical order and update offsets
retire unreachable metadata once and update accounting
```

Use the same reachability routine with persistent world roots for [image writing](../../../../../../apps/common-lisp/src/world/image-arena.ts). Image liveness excludes transient session roots and must not free objects still used by the source Session. Host `attach(owner, edges, retire)` callbacks are synchronous and cannot allocate Lisp objects during collection. Preserve this constraint. Retire code leases only after the complete graph is known. The default mark uses TypeScript. [NativeHeap](../../../../../../apps/common-lisp/src/node-heap.ts) instead asks a [Node addon](../../../../../../apps/common-lisp/src/world/heap-scan.c) to advance the same logical traversal up to each metadata callback. The heap resumes in JS for all weak, relocation and finalizer decisions. Reuse the independent graph fixtures for both scanners.

## Acceptance evidence

- Check sharing, cycles crossing JS metadata, weak-only paths, immediate scalar bit patterns, cross-world handles, shifted overlapping records, closures, cleanup packets and saved-image identity.
- Extend [pressure tests](../../../../../../apps/common-lisp/test/storage-pressure.test.ts), [ownership tests](../../../../../../apps/common-lisp/test/ownership.test.ts), [image tests](../../../../../../apps/common-lisp/test/image.test.ts) and [native frame tests](../../../../../../apps/common-lisp/test/native-frame.test.ts). Force collection at every permitted service boundary with callbacks and pending results.
- Compare before and after each of metadata, allocation and tracing separately. Report elapsed work, pauses, live and peak bytes, bytes per live object, final releases and the unassigned residual on the same populations. A lower peak obtained by doing less work is invalid.
- Hand [PERF-06](../../CTK-CL-PERF-06--persistent-native-code-and-fast-lisp-application-startup/design-doc/01-restoring-a-compiled-lisp-application-without-rebuilding-its-native-code.md) a versioned description of layouts actually used by generated code. Hand [PERF-07](../../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/design-doc/01-making-a-performance-decision-for-the-shared-toolkit-and-common-lisp.md) the retained controls, all remaining unexplained memory and any reason to retain the current collector.

## Later

- A generational collector needs measured age distributions and a proven write barrier across all mutation paths.
- Concurrent collection needs a synchronization design for borrowed execution and host metadata.

## First implementation boundary, 16 December 2026

The first independent change starts at `9b64a50`. [The checked PERF-01 scalar run](../../CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/sources/r10529.tsv) and [the registry comparison](../../CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/sources/r10231-comparison.txt) identify the control implementation. Neither measures the cost of tracing a large cons population. Take fresh control measurements before modifying `Heap`. Native allocation depends on the precise suspended maps in PERF-04. This phase covers the stable handle index, the collector, live data attribution and release controls used by the existing VM and native deployments.

### Matched workload

Use [the CL-018 exposure](../../../15/CTK-CL-018--common-lisp-release-qualification/scripts/90-observe.mjs) to size a large heap. Scaling by 256 items per retained definition gives 668 × 256 = 171,008 live pairs in one chain. Interleave a dead pair before each live one. The arena starts with exactly enough capacity for both. Every survivor moves on collection. The witness is a list of known length and sum, with a single forward chain from the current head. Use the same three peak and release cycles as the prior repeated cohort. Each cycle has an allocation, sweep, read and release observation. Distinct diagnostic processes collect V8 and OS counters while the timed processes avoid explicit host GC. Reuse the full CL-018 retention and allocator comparison as a separate system control with its original edit order.

For end-to-end validation, compile an actual list constructor and reader once, then invoke it with the same 256 elements per call for the smaller 43-file active cohort in both deployments. Assert the returned sum, list length and actual native invocations. Rotate the three independent processes through every order position, using identical worker sources in the control and candidate timing requests. Report per-process variation and avoid claiming causality from fluctuations within that range.

### Representation experiment

Start by keeping full-key map lookup. Store each entry as a dense integer slot with a byte for its kind and an exactly representable word offset in a Float64Array. The length follows from subtracting adjacent start offsets and one header word. A final offset describes the end of the used region. Adjacent offsets stay valid through a forward compaction because each written start is at or below the current read slot and writes to the next slot happen only after advancing the read cursor. Update surviving key-to-slot mappings and invalidate discarded identities. Shrink empty metadata after a full release, then measure the cost when peaks recur.

```text
for each allocation in physical order:
    read both bounding offsets and the kind before writing
    if dead, remove its key and proceed
    if weak, inspect referent against completed liveness
    copy the words toward the front
    write survivor start, kind and key-to-slot association
set the sentinel offset to the final word count
```

Keep exact tracing over host metadata, temporary roots and persistent image roots. If the live-key set still dominates collection time, exploit dense slots for marks and a bounded work list. Resolve weak edges and dead side tables before moving slots if membership depends on a slot. A failed trace must not leave marks for the next collection. Verify a metadata cycle spanning a symbol and a pair, weak references in both allocation orders, callback failure, alternating worlds with unrelated serials, repeated empty and high-water populations and stable image snapshots. Compare intermediate results before adding another representation. New indexes must retain the existing field bounds, signed word validation and symbol identity rules.

Record independent effects on heap space, steady traversal, collection and generated requests. Keep changes with convincing value for the actual workloads. An unexplained residual in the native process remains visible even if the Lisp metadata gets smaller.

### Revised after the first measurement

The dense columns cut the median live V8 heap by 15.65 MiB at the allocated x64 sample and added 4.50 MiB of backing storage. Traversal still took longer in every matched order. The follow-up experiment replaces only the remaining full-key map with a local index. An empty bucket holds zero. Every nonempty bucket stores a slot plus one. Lookup stops at an empty bucket or an exact match of the full handle already in the corresponding arena header. Hash equality alone cannot establish identity. Sweep occurs only after marking, so rebuild the index once from remaining headers instead of deleting individual entries during the slide. Keep the operating load at most one half to leave at least one empty bucket per live slot and bound the mean unsuccessful search to two probes under independent uniform probing. Measure actual clustered patterns, since linear probing can exceed that estimate.

### Tracing revision after packed lookup

The packed pilot left one large temporary `Set<Word>` and made access to adjacent fields slower. Measure a single cached successful lookup, invalidated on any movement or deletion. The cached key is the complete word. The cache conveys no root. For tracing, mark dense slots directly, queue each reached slot once in discovery order and represent reached host-only owners separately. Identify reachable weak objects during traversal. Clear their dead referents before any descriptor motion. Materialize a separate immutable-by-identity snapshot only for `imageLiveness`, whose caller can outlive the current collection. Use fresh marks for each traversal, so a failed metadata callback cannot pollute a retry.

### Checked native construction and scanning experiment

The suspended-frame integration now has an agreed boundary. A synchronous native window ends before the machine performs any service, and the machine materializes all words and continuations first. Use the existing `NativeLink` with a private staging buffer. Reserve a homogeneous series of pairs or cells only when the complete range is available without collecting, growing the arena, rearming pressure or invoking a handler. Preserve the original machine path if the request exceeds available space. Reserve distinct handle identities before invoking generated code. Check the complete header sequence and all outgoing references before publishing the first descriptor. A generated field may refer to an earlier allocated word in this reserved series, or to a verified existing Lisp word. The staging area never includes a pointer to the arena.

The proposed native scanner takes a separate step. The TS heap supplies checked roots, an offset sentinel, kind ids, a generated first-strong table, the current buckets and bounded traversal scratch. It retains the ownership and retirement callbacks. Encode reachable metadata owners in the work queue at their normal discovery points. The native loop yields before dispatching an owner, so no pointer into native storage survives a JS callback. A resumed invocation checks extents again. All moved offsets, weak clearing, metadata retirement and pressure handling remain with one owner.

Use Run's existing Node addon builder as in `src/node-foreign.ts`. Keep this experiment outside the default host. Exercise malformed extents, unsuccessful full-key probes, repeated owners, callbacks with application roots and VM/native execution of a Lisp function creating a long reachable list. Compare with the TypeScript implementation in separate processes compiling the same source in matching order. Native adoption requires application evidence including module preparation and coverage costs.
