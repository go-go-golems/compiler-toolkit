---
Title: Storage experiment controls and adoption decision
Ticket: CTK-CL-PERF-05
Status: active
Topics:
    - backend
    - frontend
DocType: reference
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/node-heap.ts
      Note: Node traversal and ownership boundaries
    - Path: repo://apps/common-lisp/src/world/heap-scan.c
      Note: Checked field scan
    - Path: repo://apps/common-lisp/src/world/heap.ts
      Note: Stable slots and publication
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-05--compact-lisp-storage-and-native-garbage-collection/scripts/06-paired.sh
      Note: Matched controls
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-05--compact-lisp-storage-and-native-garbage-collection/sources/09-checkpoint.txt
      Note: Gate verdict
ExternalSources: []
Summary: The compact portable heap, optional native scanner and checked constructor evaluated on matched populations and live Common Lisp programs.
LastUpdated: 2026-12-16T11:30:09.440258877-05:00
WhatFor: Decide which storage strategy to use and reproduce allocation, retention and collection evidence.
WhenToUse: Before changing collector policy or attributing process memory to Lisp objects.
---

# Storage experiment controls and adoption decision

## Decision

Use the compact TypeScript heap by default. Offer the native scanner to Node hosts through an explicit choice of heap. Keep native construction restricted to generated leaves that use the checked protocol. No ordinary Lisp compiler path emits those leaves yet.

This decision covers the synchronous world described in the [implementation guide](../design-doc/01-allocating-and-tracing-lisp-objects-across-the-native-runtime-and-its-host.md). The experiments used Linux x64 with Node v24.18.0 and Linux arm64 with Node v26.8.1. Timings come only from the x64 timing lane. Linux memory observations are separate diagnostics. Ratios below are medians of paired candidate/control samples. They can differ from the ratio of the displayed medians.

**The main result is a reduction in metadata and collector time under a large live population.** Application time changed much less, and some programs ran slower. The short native constructor experiment lost elapsed time overall. Neither collector explains all the resident memory differences in repeated edit sessions.

## What changed in a live world

Each reference-sized payload field is a signed 64-bit word. The arena contains a handle followed by the fields of one object. A process-wide serial generates distinct identities across heaps. Each heap initially has no object slots and one end sentinel. New slots follow the physical allocation order. For occupied slot `i`, the payload length is `starts[i+1] - starts[i] - 1`.

```text
stable handle
    |
    | fold high and low halves, multiply, choose bucket
    v
bucket = slot + 1  --------->  starts[slot]  ----->  header == handle ?
    |                                                   |          |
    | empty ends search                                yes         no
    v                                                   |          |
 unknown handle                               read kind and extent  next bucket
```

The bucket table has twice the reserved slot count. The implementation stores a byte per kind, an eight-byte word offset per slot plus an end sentinel, and two four-byte buckets per slot for the measured populations. The nominal cost is **17 bytes per reserved slot**, plus the sentinel and typed-array objects. A wider index preserves exact slot numbers above the unsigned 32-bit range. Rebuilding from survivors avoids tombstones and releases table storage after a sufficiently large drop. Dropping below one quarter of capacity permits shrinking to twice the survivors while leaving another doubling of room.

In the measured peak, 342,016 pairs occupy 1,026,048 Lisp words. That is 7.828125 MiB of arena payload including headers. The slot arrays have capacity 524,288. Their approximately 8.5 MiB of backing storage costs 26.06 bytes per occupied object. A pair costs another 24 bytes for the header and fields. At half survival the same metadata capacity costs 52.12 bytes per surviving object. The complete release frees the large descriptors and retains the original preallocated arena for the next peak.

The simple alternative was to keep a `Map<Word, number>` with dense columns. This was measured independently. The map preserved a second full key per object. Replacing it eliminated most metadata on the V8 heap. Every lookup still checks the complete header. See the [serial prototypes](../sources/02-results.tsv).

### Ordered marking and compaction

The [heap](../../../../../../apps/common-lisp/src/world/heap.ts) owns temporary roots, persistent world roots, allocation arguments and host metadata. A provider supplies additional Lisp edges for a reachable owner. Simply registering a provider does not keep its owner alive.

```text
visit machine, world, retained and allocation roots
while work remains:
    take the oldest discovered identity
    if it owns host metadata, visit the provider's edges
    if it occupies the arena, visit its layout's strong suffix
    remember reached weak records without following their referents
clear dead weak references using the old slots
slide survivors downward in order and update starts and kinds
rebuild the index when membership changed
retire host metadata whose owners were not reached
```

A marker records one byte per slot and queues each identity once. The portable queue holds slot numbers and host-only owner words. Slid objects retain their original headers. Each traversal has fresh marks. A provider exception during marking leaves no old marks in the next traversal. An image operation instead starts at persistent roots and collects identities into a snapshot, without moving objects or retiring metadata. This allows temporary references to stay valid in the live world while excluding them from the image.

The single-slot access hint is an optimization for adjacent field reads. A hit requires the exact word. It owns no roots, and compaction invalidates it before touching object positions.

## Matched measurements

### Allocation and reclamation

The benchmark takes CL-018's observed 668 retained definitions and the 256-element width from the existing scalar suite. A chain of 171,008 live pairs is interleaved with one discarded pair before each live one. All survivors must move. The driver checks allocation totals, exact words, length, arithmetic sum, final NIL and cumulative moved words. Three peaks in a process demand 1,539,072 moved words. The separate Lisp worker performs 43 compiled invocations of a 256-element list constructor and reader, and verifies native invocation mode.

[Gate r10719](../sources/06-pair.txt) ran both diagnostic heaps on both hosts. The table reports medians at the allocated sample after explicit V8 collection. MiB denotes 1,048,576 bytes. V8 and array backing measure different storage. RSS also includes executable mappings and other resident pages.

| Host | Heap | V8 used MiB | Array backing MiB | RSS MiB | RSS after full release MiB |
| --- | --- | ---: | ---: | ---: | ---: |
| x64 | Original | 54.270 | 7.966 | 210.160 | 197.441 |
| x64 | Compact | 16.790 | 16.466 | 154.023 | 137.590 |
| arm64 | Original | 54.089 | 7.966 | 205.828 | 198.246 |
| arm64 | Compact | 16.588 | 16.466 | 141.863 | 144.895 |

[Gate r10722](../sources/06-pair.tsv) used the same worker with explicit V8 collection disabled. It rotated three workloads through every order position, running the two heaps adjacently in each direction at every position. The initial control was extracted from `9b64a50` and verified against its SHA-256. No earlier heap implementation ships in this branch.

| Measured window | Original ms | Compact ms | Paired ratio |
| --- | ---: | ---: | ---: |
| Allocate 342,016 pairs | 273.603 | 162.240 | 0.601 |
| Compact to 171,008 | 234.872 | 48.067 | 0.209 |
| Traverse the survivors | 50.032 | 28.774 | 0.595 |
| Release all | 39.215 | 0.382 | 0.010 |
| All three complete cycles | 1,863.657 | 696.958 | 0.374 |
| Lisp, VM | 314.986 | 319.594 | 1.011 |
| Lisp, native execution | 469.956 | 451.139 | 0.965 |

The earlier separate [portable mark run](../sources/perf05-marks.state.txt) had reported slower traversal. A neighboring CPU in that group was busy 24.5 percent. The [matched run](../sources/perf05-pair.state.txt) measured at most 1.1 percent on its neighbors. Every matched traversal favored the new version. The design relies on the same-request comparison. These observations do not isolate the cause of the earlier slowdown.

### Actual Lisp computations

The [programs](../../../15/CTK-CL-016--general-common-lisp-native-compilation/scripts/40-program.lisp) exercise numeric calls, closure mutation under cleanup, generic method dispatch, a recursive expression parser and evaluator, wide rational arithmetic, nonlocal exits, octet arrays and parameter defaults. Each new process compiles and loads all definitions, warms each with 16 elements and runs each with all 256 byte values as its input size. The worker checks all eight arithmetic results independently, final code lease release and the selected deployment. Every measured suite made 20,572 Lisp allocations and 16 collections.

Quiet [run r10737](../sources/07-programs.tsv) used three rotations per engine. Each timing column sums the corresponding phase intervals within one process before computing the median. Total includes setup, compilation, load, warmup and the eight calls. Imports, process launch, explicit endpoint collections, verification and shutdown are outside that sum.

| Deployment | Collector | Eight cases ms | Paired execution ratio | Total ms | Paired total ratio |
| --- | --- | ---: | ---: | ---: | ---: |
| VM | Original | 401.913 | 1.000 | 730.232 | 1.000 |
| VM | Compact | 391.924 | 0.984 | 725.350 | 0.999 |
| VM | Node scanner | 387.035 | 0.973 | 810.843 | 1.110 |
| Native | Original | 536.257 | 1.000 | 2,332.065 | 1.000 |
| Native | Compact | 548.849 | 1.001 | 2,340.947 | 1.008 |
| Native | Node scanner | 550.739 | 1.027 | 2,424.753 | 1.040 |

On the compact heap the VM visitor improved by 12.2 percent while the VM parser slowed by 7.8 percent. The native visitor slowed by 6.3 percent. The native byte-array test had a ratio of 1.581 in a window of only 9–16 ms with no collections. A [repeat r10776](../sources/09-repeat.tsv) changed the latter three ratios to 0.798, 0.910 and 0.996. The native warmup interval increased in both runs, by 15.5 and 5.4 percent. A few positions do not establish a stable throughput effect. The [repeat](../sources/perf05-programs-b.state.txt) had neighbors up to 8.9 percent busy against [0.6 percent](../sources/perf05-programs.state.txt) in the first run. Report the two separately.

### Which objects were allocated

A separate [non-timed census r10802](../sources/10-census.tsv) tracked each successful allocation through the final explicit collection of the same eight functions. It recorded full handle identities in an observation table without registering any Lisp root. After every collection it checked the count of survivors, the words reclaimed and the words that had to move because a preceding object had died. The [probe](../scripts/10-census.mjs) reconciles these observations with the public collector counters. The same allocation totals appeared in all eight combinations of host, heap and executor.

| Kind | Objects | Words allocated and reclaimed |
| --- | ---: | ---: |
| Closure | 8,705 | 36,868 |
| Record | 3,584 | 17,920 |
| Pair | 5,122 | 15,366 |
| Cell | 1,793 | 3,586 |
| Integer | 769 | 2,307 |
| Ratio | 598 | 1,794 |
| Octet vector | 1 | 257 |
| **Total** | **20,572** | **78,098** |

These counts cost 624,784 bytes of Lisp arena traffic for allocation. Depending on the initial population, only 587 to 649 words moved. Each endpoint returned to its own loaded live-word total. Pair and cell construction addresses about 24.3 percent of the allocated words in this suite even before proving that any particular allocation is eligible. Closures account for 47.2 percent.

The visitor alone allocated 7,168 closures, 3,584 records and 768 pairs, a total of 48,896 words. The parser allocated 4,352 pairs, 1,792 cells and 1,536 closures, a total of 24,832 words. A useful next comparison would isolate generic dispatch and identify which temporary closures have observable identity, capture mutable state or survive the call. The census establishes the allocation volume. It does not prove that a compiler may omit these allocations.

## Separating the two native experiments

### Field scanning in a Node process

The Node-specific [scanner owner](../../../../../../apps/common-lisp/src/node-heap.ts) supplies a protected traversal method on `NativeHeap`. A heap receives the same `HeapOptions` in both cases. A normal `new Session()` selects the portable heap. A Node caller can choose the other independently of how compiled functions execute.

```ts
import { Session, World, native } from '@go-go-golems/ctk-common-lisp'
import { NativeHeap } from '@go-go-golems/ctk-common-lisp/node-heap'
import { nativeWindow } from '@go-go-golems/ctk-run/window'

const session = new Session(new World(new NativeHeap({ verify: true })))
try {
  session.use(native(nativeWindow))  // omit for bytecode
  session.evaluate('(defparameter *items* (list 2 3 5))')
  const live = session.world.heap.collect()
  const passive = session.world.heap.describe()
} finally {
  session.close()
}
```

The [C loop](../../../../../../apps/common-lisp/src/world/heap-scan.c) uses Run's Node addon builder once per process on demand. The operating domain is an exclusive synchronous call on an immutable-for-the-call graph, with private typed arrays, generated layout metadata and a frontier of at most 2³²−1 identities. The heap uses the portable path when the slot or frontier representation needs more width. The addon checks array kind, byte length, detached or shared backing, mutable aliasing, bounds, cursor validity and every probed index before use. It holds neither a JS callback nor an arena address after the call.

The JS scanner maps host-only words into a sorted suffix of the queue's identity space. An arena slot with attached metadata has a watch byte. The C field loop yields before processing such a slot. JS traverses the provider, clears that watch and resumes at the same queue position. A host-only owner is fully consumed in JS. The arena slot then contributes strong fields from the same first-strong table as the portable traversal. Both paths return a slot bitmap, owner identities and weak locations, followed by **one shared** publication step.

[Run r10691](../sources/05-native-results.tsv) isolates forced collection intervals. The standalone case keeps 171,008 pairs alive for three sweeps. Each application case actually compiles, creates and retains an 11,008-pair list, then collects it 43 times. A separate Lisp function returns the arithmetic sum and item count. Releasing the retained head must reclaim exactly 11,008 objects and 33,024 words and restore the baseline live count.

| Interval | Compact TypeScript ms | Native scan ms | Paired ratio |
| --- | ---: | ---: | ---: |
| Standalone three sweeps | 107.843 | 27.279 | 0.253 |
| VM application, 43 collections | 169.832 | 96.381 | 0.568 |
| Native application, 43 collections | 172.714 | 93.149 | 0.539 |
| VM application, all timed intervals | 741.368 | 859.646 | 1.160 |
| Native application, all timed intervals | 1,333.460 | 1,261.895 | 0.947 |

Building the native scanner took median 84–91 ms across these process types. The application intervals have only two opposite-order positions per deployment. The independent CL-016 run showed setup-inclusive losses with both executors. This is enough to justify an opt-in scanner for programs with heavy repeated marking. There is no automatic switch.

### Checked construction with generated Mid code

A [real Mid function](../scripts/04-native.mjs) builds 256 pairs at a time. A private exchange frame holds 768 record words and one input tail. Each iteration writes an even tagged integer and the exact earlier handle as its tail. The first uses the input tail. Application code supplies no raw address to generated code.

```text
input: frame[768] is an already allocated list or NIL
heap reserves 256 fresh serials and writes frame[3i]
linked window writes frame[3i+1] and frame[3i+2]
heap checks all headers, exact pre-existing words and backward edges
heap copies 768 words, publishes all descriptors and returns frame[765]
caller publishes the returned handle in its roots before the next allocation
```

The generated leaf runs 668 times and builds a checked 171,008-pair list. Median construction fell from 101.565 to 90.526 ms. Median compilation cost 190.806 ms. Total timed intervals rose from 253.320 to 415.810 ms. Keeping the ordinary allocation path is simpler than guessing a hotness threshold or automatically generating a leaf. No regular Lisp allocation opcode or compiler lowering changed. Any future lowering must prove the entire batch has no observable intermediate effect, crosses no safepoint and has an ordinary continuation before the first allocation.

The transient leaf contract is version 1 for this experiment. A pair occupies `[identity, car, cdr]` and a cell occupies `[identity, value]` in a private signed 64-bit word frame. The current compiler writes no such layout into installed files. Image restoration continues to bind handles by logical identity through the existing image machinery. Persist neither the arena offsets nor this experimental window as a durable artifact ABI.

## What remains resident after a peak

[CL-018 retention](../sources/03-residency.tsv) holds the **edit workload** fixed across the original and compact heaps. Each fresh process applies 797 edits. One run releases early. The other retains up to 668 closures before release. Each fixed endpoint holds 129 extra Lisp objects using 387 words over that process's own boot. There can be a small difference in boot words between fresh sessions. Comparing every endpoint to its own baseline and checking that the base-to-end change agrees across both processes avoids treating that difference as a retained object.

The collector saw the same numbers of programs and useful objects. Each x64 native endpoint owned 43 executable windows with 0.565 MiB of live code. The difference in arena capacity was 196,608 bytes. The Linux probe uses `/proc/self/smaps_rollup`, V8 statistics and `mallinfo2`. It takes an initial reading, calls the observer's no-op branch, samples again, calls `malloc_trim(0)` in this disposable diagnostic process and samples once more.

| Compact heap, x64 native | Checks off | Checks on |
| --- | ---: | ---: |
| Release RSS after trim, MiB | 277.54 | 281.57 |
| Retain RSS after trim, MiB | 304.97 | 313.13 |
| Difference, MiB | 27.44 | 31.55 |
| Anonymous difference, MiB | 27.43 | 31.68 |
| Physical V8 heap difference, MiB | 2.50 | 1.50 |
| Allocator in-use difference, MiB | 0.78 | 0.76 |

The original heap showed post-trim differences of 26.02 and 27.82 MiB. The compact heap's arm64 differences ranged from −3.14 to 6.05 MiB. These counters overlap, and some represent allocator capacity rather than resident pages. Do not sum them to claim a complete explanation. On x64 nearly all of the net difference was anonymous memory. Its owner remains unresolved. The collector did not accumulate additional Lisp objects at the endpoints.

The repeat control performs 2,219 edits in a single x64 process. After trim, the native sequence with checks off was 274.20, 306.03, 306.48 and 306.73 MiB from the initial checkpoint through the three peaks. With checks on it was 281.50, 313.42, 315.21 and 315.50 MiB. The VM sequence with checks off was 132.17, 173.43, 183.02 and 183.29 MiB. These measurements show an initially large increase followed by smaller increases. Three peaks cannot establish a long-term bound.

## Behavioral qualification

[Checkpoint r10757](../sources/09-checkpoint.txt) ran without ticket-specific Gate links. It passed all 411 planned items in 5 minutes 9 seconds. Both hosts passed 881 Common Lisp tests per checks setting. Workbench passed 56 tests per setting on x64. The Gate suite reported 287 checks-off tests with five skipped. Both typechecks passed. This is the branch checkpoint. Integration and release qualification remain separate decisions.

- [Graph and boundary tests](../sources/r10713-heap-native-x64.txt) compare each collector with the mathematically reachable subset for every directed graph on three vertices and every root subset. Three vertices are sufficient to distinguish a two-hop path through a separate intermediate object. They also cover deep chains, false folded hashes, raw integer limbs, movement in either weak allocation order and a failed provider followed by retry.
- [Recovery](../sources/r10742-heap-recovery-x64.txt) replays the CL-018 debugger and handler cases across VM and native execution, with both tool checking modes on both architectures. It runs 43 rounds of three debugger outcomes, then 43 failed allocations each followed by successful work and a final handled storage condition.
- [Native service interruption](../sources/r10742-heap-interruption-x64.txt) forces collection and verification while observing all 25 service kinds. Specialized execution observed 2,868 boundaries and the unspecialized policy observed 3,104. Each completed 43 interrupted cleanups. The checks compare returned values, exact store counts and recovery behavior.
- A saved image uses stable word identities. Arena slots, hash indexes and temporary marks never appear in saved programs. Low-level tests preserve the image reachability predicate across sliding and retirement.

## Replay

From the repository root in an isolated worktree with no other ticket links, substitute fresh labels for new timing requests. Each shell wrapper links its own suite and removes generated inputs on exit. The timing request follows only a passing diagnostic. The recovery wrapper links the original and adapted CL-018 suites together.

```sh
ticket=ttmp/2026/12/16/CTK-CL-PERF-05--compact-lisp-storage-and-native-garbage-collection
bash "$ticket/scripts/06-paired.sh" perf05-pair
bash "$ticket/scripts/06-paired.sh" perf05-programs programs
bash "$ticket/scripts/08-recovery.sh"
```

The existing records can be read offline from the ticket directory. The paired diagnostic reader uses the committed r10719 logs for the memory columns. New measurements need the corresponding diagnostic demand logs under `sources/`.

```sh
python3 scripts/02-results.py stock:r10548 columns:r10566 sparse:r10610 marks:r10621
python3 scripts/02-results.py --pair perf05-pair
python3 scripts/03-residency.py r10557 r10636
python3 scripts/05-native-results.py
python3 scripts/07-programs.py
python3 scripts/07-programs.py perf05-programs-b
python3 scripts/10-census.py r10802
```

### Later

- Identify the anonymous private pages behind the warm retained-session residual with mapping-level attribution.
- Profile the native warmup loss with repeated calls to separate JS tiering and first-use compiler costs.
- Revisit compiler-emitted allocation groups only for a proven profitable shape with precise suspension and publication rules.
