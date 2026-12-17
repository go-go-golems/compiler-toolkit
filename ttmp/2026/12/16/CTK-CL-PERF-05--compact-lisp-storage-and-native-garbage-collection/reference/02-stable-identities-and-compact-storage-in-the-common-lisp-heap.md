---
Title: Stable identities and compact storage in the Common Lisp heap
Ticket: CTK-CL-PERF-05
Status: active
Topics:
    - backend
    - frontend
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: How stable handles, packed slots, tracing and compaction affect allocation, memory residency and Lisp execution.
LastUpdated: 2026-12-16T12:35:37.829967744-05:00
WhatFor: Explain the implementation and interpret the measured evidence
WhenToUse: During review or before using these results in another workload
---

# Stable identities and compact storage in the Common Lisp heap

A useful measurement of a Lisp heap has to answer several different questions. How many Lisp objects remain reachable after the workload? How much storage does the runtime reserve to represent them? How many bytes must a collection examine or move? How many pages does the operating system still charge to the process? The answers need different instruments. In this project a large reduction in host metadata and collection time coexists with very small changes in total time for a set of Lisp applications.

CTK-CL-PERF-05 replaced the object lookup and marking structures in the portable Common Lisp heap. It also tested two optional uses of native code. One scans object fields during a collection. The other constructs a group of objects through a checked native function. The experiments share the same representation and publication rules, so their costs can be compared without changing the identities seen by Lisp programs.

## Why a Lisp object needs a stable name

Consider a pair whose first field holds an integer and whose second field refers to another pair. A local variable, a global binding and a closure may all refer to the first pair. After the collector reclaims a preceding object it can move both live pairs toward the start of the storage array. Each reference must continue to identify the same logical pair. An equality test must not change its result simply because the collector moved storage.

The implementation represents a Lisp value by a signed 64-bit word. Some words contain immediate values. For example, the representation of a small integer is an even word. A heap reference contains an identity and a tag. The serial component advances across heaps in the process, so two distinct worlds do not allocate the same handle. A handle carries no arena address. Finding the current fields of an object is a lookup in its own heap.

The following program demonstrates the lifetime rule. A JavaScript variable containing a word is not automatically one of the Lisp collector's roots. The host explicitly supplies the live reference while it needs it.

```ts
import { Heap, World } from '@go-go-golems/ctk-common-lisp'

const heap = new Heap({ verify: true })
const world = new World(heap)
const pair = heap.cons(heap.integer(42n), world.nil)
const release = heap.roots(() => [pair])
try {
  heap.collect()
  const answer = heap.integerValue(heap.get(pair, 0))
  const live = heap.describe()
} finally {
  release()
}
```

The callback supplies the current set of externally held words when the heap traces roots. The returned function removes that source. `describe` reports current counts without collecting. The application can also use a world-owned retained reference or a scoped rooting helper when those better match the lifetime of the values.

### The lookup path

The backing arena holds object records in allocation order. The first word of a record contains its full handle. Payload words follow immediately. The descriptor for a live slot consists of its start offset and kind. An additional start offset at the end of the occupied range gives the boundary of the last record.

```text
starts          0        3        5          8
                │        │        │          │
arena           A  a  b  B  c     C  d  e    end
kind            pair     cell     pair
slot            0        1        2

fields in slot i = starts[i + 1] − starts[i] − 1
```

A hash table maps the stable handle to a dense slot. The hash combines the high and low parts of the identity. A nonempty bucket contains the slot index plus one, leaving zero available for an empty bucket. On a collision the lookup advances through consecutive buckets. It succeeds only if the full handle stored in the arena header equals the requested handle.

```text
find(word):
    i = bucket selected by the folded hash
    while buckets[i] is nonzero:
        slot = buckets[i] − 1
        if arena[starts[slot]] equals word:
            return slot
        i = the next bucket, wrapping at the end
    report an unknown handle
```

Using only a truncated key in the equality test would admit unrelated objects with matching hash bits. Reusing a physical slot as the public object identity would allow a stale reference to identify a different survivor. The header comparison handles both cases. An additional one-entry lookup hint accelerates repeated access to adjacent fields of the same object. It requires the full word and is invalidated before moving any object. It confers no extra lifetime on the last object accessed.

One alternative measured during development kept a JavaScript `Map` from full words to slot numbers while packing the descriptor columns. It reduced the number of host objects, but it still retained a second copy of every key. The implemented lookup uses the existing handle in the arena. Since dead records are discarded together during collection, it can rebuild the index from the surviving headers without maintaining deleted entries.

### Accounting for the metadata

For the populations in this experiment the descriptor storage comprises an eight-byte offset, a one-byte kind and two four-byte hash buckets per reserved slot. The table reserves at least two buckets for each available slot to leave room for unsuccessful searches. The nominal cost is seventeen bytes per slot, plus the end sentinel and the typed-array objects. An unusually large population can require a wider index. The following calculation concerns the measured representation.

At the allocated peak, 342,016 pairs occupied 1,026,048 arena words, including their headers. Each pair therefore cost 24 bytes in the arena. A descriptor capacity of 524,288 cost about 8.5 MiB, or 26.06 bytes per occupied object at that point. After half of the records died, the same reserved descriptor capacity cost 52.12 bytes per survivor. Even a compact representation has a meaningful distinction between cost per reserved slot and cost per live object.

Capacity grows by doubling. When the live count drops below a quarter of capacity, the index can shrink while retaining space for another doubling of that population. This gap avoids reallocating the index on each side of the same occupancy boundary. Full release in the experiment returned the large descriptor arrays while keeping the preallocated word arena available for the next cycle.

## Which words should the collector follow?

A precise collector needs an object layout. In `apps/common-lisp/src/world/heap.ts`, each kind describes the start of a suffix of strong reference fields, if it has one. A pair may contain two references. A closure begins with a code identifier and the reference suffix starts at its next field. Integer limbs and floating-point data contain raw words. Treating a numeric bit pattern as a reference would change liveness or attempt to look up an unrelated handle. A weak object can remain live without keeping its referent alive.

The heap also has a second source of edges. A host record can associate metadata, an edge provider and a retirement callback with an owner. One example is the runtime's knowledge of an installed program. Registering metadata alone does not imply that the owner must remain live. Once tracing encounters the owner, the provider supplies the additional Lisp values that are reachable through it. Even an immediate value with no arena slot can own metadata.

The collection has a specific order.

```text
take the roots of this traversal and arguments of a pending allocation
mark each discovered slot or metadata owner once
while the work queue has an item:
    visit host-provided edges of that owner
    visit the strong suffix of an arena record, if any
    remember reached weak records
clear weak references to unreachable objects using the old slot map
invalidate the one-entry access hint
slide live objects in allocation order and write their new descriptors
rebuild the handle index
retire metadata which was not reached
```

The mark bits and queue are private to one traversal. An exception from a provider cannot leave partial marks in another traversal. Weak references are decided before changing slot numbers. When a live object moves, its destination starts at or before its old offset. Processing objects in allocation order therefore preserves the unread portion of the source. The record still contains its original handle, so the new index can reconstruct the lookup without rewriting all references.

There is also a distinction between the roots of a live computation and the roots of a saved image. A live collection must preserve temporary references owned by the host and all active machine frames. A saved image must preserve the persistent graph and omit temporary references which have no role in the restored application. `imageLiveness` performs a separate traversal from the intended roots. It does not compact the running world or retire the host's temporary objects.

These rules interact with [[Projects/2026/12/16/PROJECT REPORT - CTK-CL-PERF-04 - Compiling recursive Lisp calls with precise runtime reentry|CTK-CL-PERF-04]]. A generated segment can encounter a service in a deeply nested call. Its older activations may hold the last references to arguments. The machine publishes the entire suspended chain before it runs a service which can collect. Both marker implementations see the same roots.

## Separating object traffic from application time

The first experiment deliberately maximizes relocation. It uses 668 as the size of the earlier release workload's retained definition population and 256 as the established input width. Their product is 171,008. For each live pair the driver first allocates a discarded pair. This creates 342,016 objects. On collection, every survivor must move. A successful traversal checks the chain length, the integer sum and the terminating NIL. A final collection drops all of them.

```text
before collection      dead A   live B   dead C   live D
after collection       live B   live D
after final release    no pairs
```

A survivor occupies three words, so one such compaction moves 513,024 words. Three complete peaks must move 1,539,072 words. These counts check the intended work independently of timing. Keeping all the dead objects at the end of the arena instead would exercise reclamation with almost no copying.

The memory observations in `r10719` used explicit host collection at sample points. Each figure in the table is a median in MiB. Array backing store, the used V8 heap and the resident set have different meanings. The resident set includes host code and other pages as well as the storage represented by the first two columns.

| Host | Heap | V8 used MiB | Array backing MiB | RSS MiB | RSS after full release MiB |
| --- | --- | ---: | ---: | ---: | ---: |
| x64 | Original | 54.270 | 7.966 | 210.160 | 197.441 |
| x64 | Compact | 16.790 | 16.466 | 154.023 | 137.590 |
| arm64 | Original | 54.089 | 7.966 | 205.828 | 198.246 |
| arm64 | Compact | 16.588 | 16.466 | 141.863 | 144.895 |

On x86-64 the live V8 heap was about 37.5 MiB smaller while array storage grew by 8.5 MiB. The resident set fell by about 56.1 MiB at the allocated point. This combination is consistent with moving the descriptors into contiguous storage and eliminating many independently managed host objects. Adding or subtracting the reported categories cannot by itself explain every page of RSS.

The timing request `r10722` disabled explicit V8 collection. It ran the original and compact implementations next to one another in both orders and rotated the workload positions. The control used a digest-checked copy of the former implementation from `9b64a50` in a temporary experiment. The production tree contains a single portable heap implementation.

| Measured window | Original ms | Compact ms | Paired ratio |
| --- | ---: | ---: | ---: |
| Allocate 342,016 pairs | 273.603 | 162.240 | 0.601 |
| Compact to 171,008 | 234.872 | 48.067 | 0.209 |
| Traverse the survivors | 50.032 | 28.774 | 0.595 |
| Release all | 39.215 | 0.382 | 0.010 |
| All three complete cycles | 1,863.657 | 696.958 | 0.374 |
| Lisp, VM | 314.986 | 319.594 | 1.011 |
| Lisp, native execution | 469.956 | 451.139 | 0.965 |

The paired ratio is the median of candidate time divided by control time within an order. It need not equal the ratio of the two column medians. The first four rows describe individual intervals. The three-cycle row measures the repeated workload. Its elapsed time fell by about 63 percent. Traversal had appeared slower in an earlier separate run. It improved in every position in the matched request. The earlier host record showed activity on a neighboring processor. That may have contributed to the discrepancy, but the paired experiment does not isolate its cause.

The final rows run actual Lisp code which constructs and reads lists. Their much smaller changes illustrate a general limitation of timing the collector in isolation. The full application also spends time on reading, calls, compilation, binding and execution outside a collection.

### Eight programs with different allocation behavior

The larger workload uses the eight definitions from CTK-CL-016. The programs exercise numeric calls, mutable closures during cleanup, generic dispatch, parsing and evaluating expressions, exact rational arithmetic, nonlocal exits, octet arrays and default parameters. Each fresh process prepares the definitions, warms the cases on 16 items and executes them on 256. The checks include independent numeric answers and release of the installed code.

The following measurements come from the first matched run, `r10737`. The total column includes setup, compilation, load, warmup and the eight execution intervals. Imports, process launch, explicit endpoint collections, verification and shutdown are outside that sum.

| Deployment | Collector | Eight cases ms | Paired execution ratio | Total ms | Paired total ratio |
| --- | --- | ---: | ---: | ---: | ---: |
| VM | Original | 401.913 | 1.000 | 730.232 | 1.000 |
| VM | Compact | 391.924 | 0.984 | 725.350 | 0.999 |
| VM | Node scanner | 387.035 | 0.973 | 810.843 | 1.110 |
| Native | Original | 536.257 | 1.000 | 2,332.065 | 1.000 |
| Native | Compact | 548.849 | 1.001 | 2,340.947 | 1.008 |
| Native | Node scanner | 550.739 | 1.027 | 2,424.753 | 1.040 |

The median paired total ratio was 0.999 for compact storage with VM execution and 1.008 with native execution. These results are close to parity. Individual short intervals varied enough to change the direction of a result. In the first run the native byte-array case had a ratio of 1.581 in an interval of only 9 to 16 ms with no Lisp collections. In the repeat, `r10776`, it measured 0.996. Native warmup was slower in both trials, by 15.5 percent and 5.4 percent respectively. The evidence supports keeping the compact representation for its storage and large-population behavior. It does not establish generally faster execution of these eight programs.

## Identifying which allocations matter

An allocation census from warmup through the final explicit collection gives a useful constraint on the next experiment. The same program may allocate many words but retain very few across collections.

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

The total traffic was 624,784 bytes in Lisp arena words. Only 587 to 649 words moved, depending on the starting population. In each process the endpoint returned to the loaded live-word count. This is a very different relocation workload from the interleaved pair sequence. A change limited to pairs and cells can address at most 24.3 percent of the allocated words here before considering whether those allocations can actually be combined. Closures alone account for 47.2 percent.

The visitor allocated 7,168 closures, 3,584 records and 768 pairs. Its use of generic methods raised the possibility that some temporary lexical functions are never called. A follow-up experiment in CTK-CL-PERF-07 removed selected closure creations after lexical resolution and checked the resulting bytecode. On this workload, closure creation fell to 1,792 and total allocations fell from 11,520 to 6,144. Collections fell from ten to five. The sampled closures did not survive, so their removal reduced traffic without demonstrating a reduction in long-lived state.

The debugger provided the counterexample. One lexical function named `ONLY-DEBUG` appeared in the original stopped frame and was absent after the transformation. The stopped instruction also moved from position six to four. Equal application answers and fewer allocations were insufficient to justify changing the default compiler. The implementation remains an experiment in the ticket. A sounder optimization would need to preserve the language tools' observation of lexical functions and their environments.

## A native scanner with a portable owner

The portable implementation is the default. A Node application can choose a different scanner while leaving the execution backend independent.

```ts
import { Session, World, native } from '@go-go-golems/ctk-common-lisp'
import { NativeHeap } from '@go-go-golems/ctk-common-lisp/node-heap'
import { nativeWindow } from '@go-go-golems/ctk-run/window'

const heap = new NativeHeap({ verify: true })
const session = new Session(new World(heap))
try {
  session.use(native(nativeWindow))
  session.evaluate('(defparameter *items* (list 2 3 5))')
  const collected = heap.collect()
  const observed = session.describe().heap
} finally {
  session.close()
}
```

The native path changes the part of marking that walks reference fields. The JavaScript heap still owns roots, metadata callbacks, clearing of weak references, motion and retirement. A native function borrows a well-defined set of typed arrays for each scan interval. It must finish before the runtime invokes an edge provider. The Node adapter marks watched slots for owners with providers and appends host-only owners to the traversal's set of indices. The C loop can then process ordinary records until the next owner requires a callback.

```text
seed the queue from the same root providers
while the queue is nonempty:
    if the next entry has no provider:
        scan ordinary fields in C until an owner is pending
    otherwise:
        return to the host and visit that owner's edges
        allow the normal scanner to visit its remaining fields
give the resulting marks and weak positions to the common compactor
```

The C scanner checks the supplied ranges and resolves candidate references by the full handle. Native scratch uses unsigned 32-bit indices. A representation that requires a wider bucket or a larger queue continues through the portable marker. A second collector with its own object representation, release ordering and root protocol would make these semantic comparisons substantially harder.

Request `r10691` forced repeated collections in fresh processes. The standalone test kept 171,008 pairs live for three sweeps. The two application tests created a list of 11,008 pairs, retained it for 43 collections and checked its sum and length. Releasing the head had to recover exactly 11,008 objects and 33,024 words.

| Interval | Compact TypeScript ms | Native scan ms | Paired ratio |
| --- | ---: | ---: | ---: |
| Standalone three sweeps | 107.843 | 27.279 | 0.253 |
| VM application, 43 collections | 169.832 | 96.381 | 0.568 |
| Native application, 43 collections | 172.714 | 93.149 | 0.539 |
| VM application, all timed intervals | 741.368 | 859.646 | 1.160 |
| Native application, all timed intervals | 1,333.460 | 1,261.895 | 0.947 |

Repeated marking improved substantially. Preparing the native scanner added a median 84 to 91 ms, depending on the process. There were only two opposite orders per application deployment in this test. For the eight-program workload, setup-inclusive time was worse with the native scanner in both modes. Selecting it explicitly is justified for a host that can demonstrate enough repeated marking to recover preparation cost.

## Constructing objects from generated code

A separate experiment asks whether a compiler can construct a batch of pairs in a checked Mid function. The heap remains responsible for identities. The generated function receives a private array containing the reserved handles. It writes fields in that array. It has no pointer to the heap's internal arena.

For a pair, the record is `[handle, car, cdr]`. For a cell, the record is `[handle, value]`. The experiment builds 256 pairs in a batch. The record area therefore holds 768 words, followed by an input tail. Each pair may refer to an already published value or to an earlier valid record in the same batch. This is sufficient to construct a list in one direction.

```text
Heap.construct
    check capacity and the current pressure reservation
    decline if the operation would have to collect or grow the word arena
    write the reserved identities into the private frame
    invoke the checked generated function
    verify every header and field, including earlier-record references
    copy the batch into the arena and publish the descriptors
    return the final handle
```

The check before publication matters because later objects can depend on earlier provisional words. Publishing an early record while the rest of the batch remains unchecked would expose a partially constructed result to the surrounding world. Ordinary allocation remains responsible for recovery when the whole operation cannot be admitted. The caller must preserve the returned handle in the roots before another allocating operation can run.

In the actual Mid experiment, 668 invocations built the checked 171,008-pair chain. Median construction improved from 101.565 to 90.526 ms. Preparing the generated implementation took 190.806 ms at the median. Total timed intervals increased from 253.320 to 415.810 ms. This result gives a reason to keep the construction contract available for experiments and leave ordinary Lisp allocation unchanged. **The production compiler does not yet emit this batch operation for Lisp source.** A future lowering must prove the relevant construction sequence has no intervening observable operation and can safely fall back before beginning the sequence.

## Why release and process residency can disagree

The edit workload asks a different question. One process releases obsolete definitions early. A second holds as many as 668 old closures before dropping them. Each process applies 797 edits. At the final measurement both have the same change from their own boot state, 129 objects occupying 387 words. Accounting relative to each fresh world avoids attributing small differences in initial population to the edits.

On x86-64 the native endpoints each held 43 code windows amounting to about 0.565 MiB of live library bytes. Arena capacities differed by 196,608 bytes. A disposable diagnostic worker collected host statistics, sampled the Linux memory counters, exercised an observation control and called `malloc_trim(0)`. The comparison below uses the readings after this call.

| Compact heap, x64 native | Checks off | Checks on |
| --- | ---: | ---: |
| Release RSS after trim, MiB | 277.54 | 281.57 |
| Retain RSS after trim, MiB | 304.97 | 313.13 |
| Difference, MiB | 27.44 | 31.55 |
| Anonymous difference, MiB | 27.43 | 31.68 |
| Physical V8 heap difference, MiB | 2.50 | 1.50 |
| Allocator in-use difference, MiB | 0.78 | 0.76 |

The increase was concentrated in anonymous resident pages. These quantities overlap. Treating the V8 physical size, allocator in-use size and anonymous RSS as disjoint components would double count part of the process. With the original heap the observed differences after trimming were 26.02 and 27.82 MiB. The AArch64 differences for the compact heap ranged from −3.14 to 6.05 MiB. The persistent x86-64 difference therefore merits investigation independently of the change to descriptors.

A second control ran 2,219 edits in the same process. With native execution and toolkit checks off, the after-trim sequence was 274.20, 306.03, 306.48 and 306.73 MiB. Most of the increase occurred at the first peak. Three subsequent measurements with small deltas are insufficient to establish a long-term bound. The original experiments identify neither a growing live Lisp population nor a unique owner for the additional pages. The ticket's later residency study treats the ownership question separately.

## Applying and reproducing the result

For the default synchronous runtime, the compact heap keeps stable references, reduces host object metadata and improves the repeated large-population experiment. For a particular application, use the measurement most closely related to its storage problem.

- To investigate pressure on the Lisp arena, record allocated, live, reclaimed and moved words together with capacity and the current root set.
- To decide whether to select the native scanner, compare the number and duration of collections with the cost of preparing it in a fresh process.
- To evaluate generated construction, include compilation, transfer, validation and any fallback at the available-space boundary.
- To investigate process retention, compare equal live sets across repeated peaks, including library ownership and the host's separate memory categories.

Read `apps/common-lisp/src/world/heap.ts` for the reference layout, lookup, construction and collection order. The host adapter is `apps/common-lisp/src/node-heap.ts` and the field loop is `apps/common-lisp/src/world/heap-scan.c`. The executable checks are in `apps/common-lisp/test/heap.test.ts`, `native-heap.test.ts` and `storage-pressure.test.ts`. The scoped checkpoint `r10757` passed 411 items, including 881 Common Lisp tests per architecture and checks setting at that stage of the work.

The following commands reproduce the seven evidence tables from the saved inputs. They read the existing artifacts and do not time the local machine.

```sh
cd ttmp/2026/12/16/CTK-CL-PERF-05--compact-lisp-storage-and-native-garbage-collection
python3 -B scripts/02-results.py stock:r10548 columns:r10566 sparse:r10610 marks:r10621
python3 -B scripts/02-results.py --pair perf05-pair
python3 -B scripts/03-residency.py r10557 r10636
python3 -B scripts/05-native-results.py
python3 -B scripts/07-programs.py
python3 -B scripts/07-programs.py perf05-programs-b
python3 -B scripts/10-census.py r10802
```

Within the ticket, `scripts/04-native.mjs` constructs the Mid experiment, `scripts/06-paired.sh` prepares a matched comparison with the former heap and `scripts/10-census.mjs` collects allocation counts by kind. The subsequent joint application in CTK-CL-PERF-07 adds another check. A fresh ASDF receiver selected the native scanner, reused both existing libraries, reentered compiled code under the debugger and collected before invoking the restart. This demonstrates that the implementation choices remain composable in that receiver. The joint check records behavior and counts only.
