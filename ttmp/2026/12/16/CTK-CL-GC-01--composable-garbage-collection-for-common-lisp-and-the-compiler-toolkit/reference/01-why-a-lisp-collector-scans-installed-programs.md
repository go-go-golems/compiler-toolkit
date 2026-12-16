---
Title: Why a Lisp collector scans installed programs
Ticket: CTK-CL-GC-01
Status: active
Topics:
    - testing
    - tooling
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Following heap roots through verified code and measuring how reference preparation changes full collection pauses
LastUpdated: 2026-12-16T14:54:42.417600915-05:00
WhatFor: Explain the implementation and interpret the measured evidence
WhenToUse: During review or before using these results in another workload
---

# Why a Lisp collector scans installed programs

A running Common Lisp program contains information that cannot be recovered from the contents of its Lisp heap alone. Consider a compiled function that names a variable, calls another function by name and accepts a keyword parameter. Each name has an identity that must remain usable as long as the compiled function is live. Some of those names occur only in the host representation of verified code. The collector must find them.

In the restored event-reporting application, 1,629 installed programs contributed 56,246 occurrences of such names. Preparing a list of names per program reduced a typical full collection from about 33 milliseconds to about 18 milliseconds. The program produced the same reports. The heap still performed a full mark and slide, and the collection positions were unchanged. A second independently constructed image reproduced the direction for both implementations of the scanner.

This result arose while designing a different collector. A proposal to collect young objects requires a precise account of every reference that enters the young region. Describing those references revealed a repeated cost in the existing collector. This chapter develops the argument connecting that design exercise to the measurement.

## The reference relation of a compiled program

A **root** is a reference supplied directly to a collection. Common Lisp roots include the persistent world, execution state and temporary values awaiting publication. An **edge** is a reference supplied by another object. Retaining the source of a strong edge requires retaining its destination. A set of roots and a rule for following edges determine the least set of reachable objects.

The implementation in `apps/common-lisp/src/world/heap.ts` stores a signed 64-bit identity followed by each object's payload. A hash table maps the identity to a dense slot. A second table maps the slot to an offset in the arena. This distinction permits the runtime to move a live record while preserving a handle already held by a caller. The table lookup must still be valid after the move.

Object layout tells the scanner which fields it may follow. A pair has two strong payload words. An integer may contain machine words whose bit patterns happen to match valid handles. Those words describe a number. The integer layout instructs the scanner to skip them. A weak referent is handled after the strong reachability computation. An ordinary vector of literals follows all of its payload words.

A code pool is such a vector. In `apps/common-lisp/src/world/machine.ts`, `Machine.register` checks that the pool length agrees with the verified program's literal count. It joins the pool to the program and to its compiled unit. It also performs an essential operation.

```ts
heap.attach(pool, () => names(program))
```

The first argument is the owner. The second supplies words when traversal reaches that owner. The heap must discover the pool through a live path before consulting its registration. Treating every registered program as a root would give a discarded program an independent reason to stay alive.

```text
execution root
    |
    v
live closure ───────> code pool ───────> literal vector elements
                         |
                         | host registration
                         v
                 names of installed code
                         |
                         v
                  current symbol state ──> a Lisp value
```

A name can matter even after it leaves its package. An uninterned symbol may continue to appear in the bindings of a live compiled function. A symbol can also acquire a new value between two collections. Preserving the name requires the collector to consult the symbol's **current** registration. Reusing an earlier traversal's decision about the symbol would be unsound.

There are therefore two distinct operations that one might wish to reuse.

1. Determine which symbol identities the instructions of an unchanged program mention.
2. Determine which values those identities retain at this instant.

An unchanged installed program allows reuse of the first result. Any change to a symbol's binding can invalidate the second. This distinction identifies a narrow intervention with an enforceable ownership rule.

## Where a full collection spends time

The portable collector discovers each new slot once. It follows the layout of each reached object and consults the registered providers of reached owners. An owner need not occupy a slot. The scanner also tracks visited identities whose state resides in the host. It resolves weak references after strong traversal, relocates the surviving records and retires discarded owners. The C implementation accelerates traversal of the arena and returns work that requires the host. Both implementations retain the same obligation to visit the provider for a live pool.

The name provider iterates over lexical bindings and functions. It yields function names and keyword names, walks instruction sequences and checks operands such as named calls and assignments. An instruction without an embedded name still costs an iteration. If the same name occurs frequently, its repeated occurrences require repeated enumeration even though the scanner can suppress repeated discovery.

Let `I` denote the number of instructions inspected across reached programs, `N` the occurrences of names emitted and `D` the sum of the distinct names in each program. The sum is local to each owner. Two live programs mentioning the same symbol each contribute one element to `D`. Removing the symbol from either list on the strength of the other's existence would introduce a lifetime dependency between programs.

```text
original    for every full mark, read programs and emit N names
list        at preparation, read programs once
            for every full mark, read N stored names
distinct    at preparation, read programs and deduplicate per owner
            for every full mark, read D stored names
```

The original operation depends on `I` as well as `N`. The second still processes all occurrences. The third reduces that work by `N − D`. Varying one of these properties at a time distinguishes repeated traversal, repeated occurrence handling and the representation of an individual word.

## A controlled service measurement

The service restores a world containing Alexandria, CL-PPCRE and an application that reads and classifies events. A worker executes a checked primer. Each measured REPORT command then runs the application and verifies its answer. A separate PING block returns the existing answer without entering the report computation. This control shows how much latency the protocol itself can introduce. The driver also checks capture offsets, state and the live counts after a final forced collection.

The workload is a fixed sequence of requests to an unchanged program. The experiment in `CTK-CL-GC-01/scripts/05-pools.mjs` obtains the registered programs after the primer. For each live owner it materializes a sequence of words and installs a provider that returns those words. The ordered distinct version preserves the first occurrence of each identity. A diagnostic build compares its result with a new evaluation of the original provider on every demand. This check would perform the original work, so the timing build omits it.

The intervention does not memoize arbitrary callbacks. It excludes unrelated host owners and records with retirement actions. Neither the presence of a registration nor a successful prior trace establishes that a host callback is immutable. A source-level experiment can make the assumption explicit for a fixed run. A production implementation must establish it at the point where a verified program is installed.

Each campaign created an image and restored it in fresh workers. Four settings crossed the portable and C scanners with original and prepared name enumeration. A rotation placed each setting in each position. Pairing workers within the same rotation and scanner produced eight comparisons per image. Each worker processed 1,000 reports and 1,000 PING commands. All elapsed measurements came from Gate's timing service on uu. The arm64 host supplied separate correctness and graph observations.

| Image | Scanner | Median collection in ms | p99 response in ms | Paired total collection saving in ms |
|---|---|---:|---:|---:|
| A | Portable | 32.01 → 17.37 | 37.24 → 24.41 | 162.24 |
| A | C | 32.58 → 17.82 | 38.24 → 25.82 | 156.80 |
| B | Portable | 32.97 → 17.39 | 39.27 → 25.82 | 166.17 |
| B | C | 33.93 → 18.76 | 40.32 → 26.54 | 166.31 |

The measured collection interval surrounds the complete call to `Heap.compact`. It includes the mark, work involving host records and the slide. For each worker the driver calculated the median of those intervals and the empirical p99 of its response times. The table gives the medians of these worker statistics. The last column is computed differently. It subtracts total collection time within each matched pair before taking the median. A difference between two rounded columns cannot reproduce this number.

All sixteen paired comparisons reduced total collection time, the median collection, p99 response and the worker maximum. Preparation added about 19 milliseconds. Twelve of the sixteen pairs improved the wider interval charging setup and service. The others illustrate the distinction between a repeatable pause reduction and a general throughput result. Compilation and the first execution had already occurred when the experiment prepared the names. A program run just once might never recover the cost.

The workload also limits what a percentile can establish. In a block of 1,000 reports, ten ranks lie above the empirical 99th percentile. A small change to collection frequency can move that percentile across the boundary between ordinary requests and requests containing a collection. Measuring each collection and recording the affected request positions make a change of duration distinguishable from a change of frequency.

## Separating the cost of the generator from the number of names

The first campaign changed two properties at once. A third image provided a way to isolate their effects. The scanner was fixed to the portable version and each of four storage strategies was run in every position.

| Enumeration | Stored entries | Preparation in ms | Sum of collections in ms | p99 in ms |
|---|---:|---:|---:|---:|
| Revisit verified instructions | No table | 0.16 | 380.52 | 38.61 |
| Read an ordinary array of occurrences | 56,246 | 16.37 | 232.50 | 26.79 |
| Read an ordered distinct array | 25,712 | 19.88 | 212.91 | 25.36 |
| Read packed distinct 64-bit words | 25,712 | 22.74 | 213.31 | 25.81 |

The first change retained duplicates. It reduced total time in collection by a paired median of 148.02 milliseconds, with a saving in each comparison. Removing duplicates saved another 20.25 milliseconds in that interval. Its effect on p99 reversed in two pairs. Packing the distinct names into a `BigInt64Array` produced two increases and two decreases in total collection time. The paired median change was an increase of 0.02 milliseconds.

Eliminating repeated traversal accounts for most of the observed gain. A decomposition based solely on the number of references would have assigned excessive importance to duplication. The packed representation did not improve collection consistently. Entry counts alone also cannot establish resident memory savings. A JavaScript array and a typed array have different allocation and lifetime costs in the host runtime. The original collector already uses typed storage for the Lisp arena.

For the supported fixed service, an ordinary list of distinct names is a good next candidate. It has simple enumeration and stores fewer entries than a list of all occurrences. The deployment decision still requires a test that begins at program installation, includes transient compilation units and follows the retirement of old code across edits.

## Why a young collector still has more work to do

A generational design divides the heap after a completed collection. All surviving records form the old prefix. Allocation appends a young suffix. A young collection retains the entire prefix, discovers reachable young records and promotes all young survivors. Under this policy, no record in the prefix could have contained a handle to a newly allocated object at the time the previous collection ended. A later store can introduce such a reference.

A **write barrier** records information about this store. A **remembered set** holds the information until it is consumed. One conservative choice is to record the identity of the old destination on each relevant store, then examine its current strong fields at the next collection. Repeated stores to the same destination require only one entry. This rule must cover bulk copies as well as scalar writes.

The age study instrumented full marks while preserving their normal behavior. It recorded new records, the set marked by the full collector, writes to old objects and edges discovered in host providers. Every quantity in the next table is a sum over ten complete intervals between collections within the service. The first collection straddled restoration and service. It was counted separately.

| Quantity | x64 | arm64 |
|---|---:|---:|
| Young records | 190,457 | 190,913 |
| Live young records | 234 | 272 |
| New words | 1,386,005 | 1,385,548 |
| Live young words | 2,865 | 3,299 |
| Young word survival | 0.2067% | 0.2381% |
| Strong fields in reached old records | 311,040 | 311,040 |
| Strong fields in reached dirty old records | 30 | 30 |
| Store observations | 442,263 | 441,792 |
| Young records missed by arena tracking | 32 | 40 |

There is substantial opportunity to avoid visiting the old prefix. There is also an important cost on the other side of that calculation. Hundreds of thousands of writes would encounter the barrier. The collector would have to distinguish host references from ordinary fields. The x64 trace included 89,969 provider visits and 638,732 yielded words in the same intervals. Repeating that traversal for every young collection could preserve much of the old expense.

The low survival fraction is specific to the request phase. In the x64 edit phase 34,730 of 903,065 newly allocated words survived, or about 3.85 percent. Restored programs change, and new functions acquire owners. A workload that edits continually can experience a different balance between mutation cost, survival and full collection frequency.

### Measuring the incompleteness of a discovery rule

The experiment expresses each proposed discovery rule as a composition of edge sources. The design follows the compiler toolkit's separation of declaration, evaluation and inspection.

```js
import { study, roots, stores, copies, side } from './01-study.mjs'

const arena = v => v.use(roots, stores, copies)
const plan = study('reachable young records')
  .variant('arena', arena)
  .variant('observed', v => v.use(arena, side))

plan.variants().get('observed').doc(({ params }) => ({
  summary: 'Include ' + params.sources.join(', ')
}))

const declarations = plan.variants().describe()
const analyze = plan.build()
const counts = analyze(trace)
```

Here `trace` is one detached observation. A declaration callback runs while adding a variant. The compiled dependency graph evaluates a source on demand for a new trace. Both variants can reuse the same source node. Describing the variants executes neither a trace nor a collection. Calling `help()` explicitly requests the contextual explanation.

Each variant computes reachability among the young records given its selected inputs. A full mark supplies the independently observed live answers for comparison. The `side` source is a valuable diagnostic precisely because its inputs include the host owners visited by the full collector. Adding it accounted for the missing records. It cannot be used directly to implement a faster collection. Computing its input that way would require doing the full mark first.

A controlled example makes the issue concrete. Let an old program retain a symbol and let the symbol acquire a new young value. No store to the payload of the program's literal vector need occur. A collector using an ordinary remembered set alone has no indication of this value. A second example is a young host owner reached by traversing another young object's fields. Its outgoing edges may be considered only when it is reached. Treating all registrations as roots would keep unrelated owners alive.

These examples require explicit ownership of the host references. Stable names can be published at installation. A mutable owner must publish its current reference list whenever it changes. If an external registration can change invisibly or requires observable prompt retirement, the first design falls back to full collection. That rule may leave a particular application with no eligible young collections. Counting vetoes by subsystem is necessary to tell whether additional work will help.

### Independently checking the object index

The object table uses linear probing. A lookup starts at a hash bucket and continues until it finds the requested identity or an empty bucket. Deleting an entry in the middle of a collision sequence can cause an existing key to appear absent. A successful mark alone does not establish a safe slide.

The proposed policy can exploit the current insertion order. A completed full collection creates the old index. Later insertions append young slots. Removing **all** young entries in reverse insertion order preserves the probe sequence for every earlier entry. A surviving young record can then be inserted again under its original identity and new slot after relocation. This reasoning relies on the current table's insertion discipline.

The replay copied the actual pre-slide structure, kept the entire old prefix and reinserted the observed surviving suffix. It checked every original key, including keys that should now be absent. Across eighteen collections per host this exercised 844,641 lookup outcomes on x64 and 844,793 on arm64. A constructed wraparound collision demonstrated the lookup failure under forward deletion. The replay supplies a correctness check for an index operation. Copying and checking the entire structure gives no evidence of the speed of an in-place collector.

## What belongs in the collector API

A reusable plan should represent the choices that an author can safely vary. A whole-heap cycle provides the mandatory exact operation. An optional suffix cycle provides a second domain. Each domain accepts an appropriate scanner. A synchronous predicate may decline eligible work. The heap still decides whether a collection is safe, preserves constructor arguments, controls reservations, processes weak state and commits movement.

This division leads to two forms of composition. The observation study uses a graph because its variants share data dependencies. In the proposed runtime, a built plan is a fixed recipe. Opening it creates a heap with its own registrations, dirty sets, marks and counters. Recording a write is a direct mutation by the heap. Scheduling a graph evaluation at every store would add work where the study already recorded hundreds of thousands of events. Type-checked examples of the proposed contract are in `scripts/11-api.ts`. Only the analysis builder runs today.

The distinction also determines what can be shared with other compilers. A moving collector emitted for Scheme or Elixir updates tagged references in memory. Common Lisp keeps its references stable and repairs an index. The two implementations can use the same documentation and inspection conventions, and they can compare reachability studies. Their commit operations have different obligations.

## Reproducing the result and choosing the next experiment

The compiler repository stores the study in `ttmp/2026/12/16/CTK-CL-GC-01--composable-garbage-collection-for-common-lisp-and-the-compiler-toolkit/`. The guide includes the Gate commands and the complete allocation and tracing protocols. The important records are as follows.

- `scripts/04-audit.py` reconstructs the phase totals from the two observed service runs. The full-trace observation is Gate `r11088`.
- `scripts/06-compare.py` reconstructs worker and paired statistics for `r11101` and `r11106`. `scripts/10-storage.py` does the same for the representation comparison `r11122`.
- `scripts/08-receipts.py` rechecks the raw timing records, timing receipts and replay counts from `r11114`. `r11119` checked the storage alternatives on both architectures. `r11124` checked the proposed API at compile time.
- The heap representation and scanner are developed in [[Projects/2026/12/16/PROJECT REPORT - CTK-CL-PERF-05 - Stable identities and compact storage in the Common Lisp heap|CTK-CL-PERF-05]]. The broader compiler and service measurements appear in [[Projects/2026/12/16/PROJECT REPORT - CTK-CL-PERF-07 - Where a compiled Common Lisp program spends its time|CTK-CL-PERF-07]].

The immediate engineering task is to establish a lifetime rule for prepared names. Install a program, remove its package entry, change the retained symbol, replace the program and release its last closure. Check identity and value while live, then verify retirement. Repeat this sequence through image restore and native teardown. Measure the added work from cold build through the first response and during long service.

If that implementation still leaves unacceptable pauses, compare the proposed nursery against the improved full collector. Count both successful and rejected young attempts. Measure the additional work imposed on writes in intervals without a collection. A comparison against the slower original baseline would obscure how much benefit the new collector itself provides.
