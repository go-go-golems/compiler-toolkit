---
Title: Reviewing object layouts and library boundaries across compiler clients
Ticket: CTK-CL-RET4
Status: active
Topics:
    - frontend
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/condition-classes.ts
      Note: Per-condition slots
    - Path: repo://apps/common-lisp/src/world/heap.ts
      Note: Stable handle and strong ranges
    - Path: repo://apps/common-lisp/test/heap.test.ts
      Note: Reachability fixture
    - Path: repo://apps/js/src/maps.ts
      Note: Alias and invalidation counterexample
    - Path: repo://apps/scheme/src/heap.ts
      Note: Copying and forwarding
    - Path: repo://apps/scheme/test/heap.test.ts
      Note: Collector stress workloads
    - Path: repo://packages/mid/src/trace.ts
      Note: Existing shared trace range
ExternalSources: []
Summary: Compare record layout costs, identity across updates, dispatch dependencies and root retention in Common Lisp and Scheme.
LastUpdated: 2026-12-15T10:05:11.822504514-05:00
WhatFor: Prepare a reviewed design for the Common Lisp implementation roadmap.
WhenToUse: Before starting implementation, recheck the proposed interfaces against the preceding tickets.
---

# Reviewing object layouts and library boundaries across compiler clients

## What this review must decide

A Lisp condition can outlive the handler that received it. A method can still be executing after another call changes its generic function. An older instance can be reachable only through a displaced vector. Each case requires the runtime to answer two separate questions. Which object does this reference denote? Which description of the object's fields and behavior applies at this instant?

CTK-CL-RET4 follows the [class implementation](../../CTK-CL-015--common-lisp-object-system-and-generic-dispatch/design-doc/01-implementing-classes-generic-functions-and-method-combination.md). The review must deliver a tested answer to each question below.

- Can ordinary instances and condition objects use one description of effective slots, including the distinction between an unbound slot and a slot holding NIL?
- How much do the description and the dispatch plan cost to build, retain, update and use?
- Does the Scheme compiler require the same storage operation? What can both clients verify using the same evidence?
- Which implementations or caches can we remove?

This is an initial design. Source observations refer to `aa14f52`. CL-014 through CL-015 are plans at this revision. Before implementation, read each completed ticket's measurements, replace proposed paths with actual symbols and reproduce the corresponding fixtures on a pinned parent commit. If the class implementation has already removed a duplicate, use its pre-change commit for comparison. Preserve one production path.

### Supported domain

Study reachable graphs of values constructed by the live Common Lisp session, including standard objects, conditions, DEFSTRUCT objects, arrays, hash tables, streams and closures supplied by CL-013 through CL-015. Include multiple worlds, aliasing within a world, collection during a callback, legal class changes and method replacement. For Scheme use its existing tagged pairs, vectors, closures, cells and weakly interned spellings. Match graph operations and observations where the two languages agree. Neither language has to accept the other's data format. Native stack publication belongs to RET5.

## How a reference survives collection

A root is a reference that can be read after collection even though it lives outside the collected objects. A strong field is a field whose target must survive whenever the enclosing object survives. Start with roots and repeatedly follow strong fields until no more identities are found. This determines liveness. Relocating live objects is a separate operation.

```text
Common Lisp, apps/common-lisp/src/world/heap.ts

 registered roots + fields of a pending allocation
            |
          Word ----> table entry ----> arena offset ----> fields
                         |                                  |
                  update offset on slide              mark each handle

Scheme, apps/scheme/src/heap.ts

 fixed cells + published caller roots
            |
        tagged address ----> header and payload ----> strong fields
             ^                                           |
             +----- store the forwarded addresses -------+
```

Common Lisp uses a stable Word for the lifetime of the object. `Heap.compact` updates offsets while sliding objects. A TypeScript map containing a Word does not register it with the heap. `heap.scope(keep => ...)` protects temporary words across allocation. `heap.roots(source)` registers longer lived values and returns the release function. Every live external table needs an owner and an end to its registration.

A minimal ownership test for one previously constructed value uses the existing host API. Ensure there are no other owners if testing reclamation.

```ts
const release = heap.roots(() => [value])
const held = heap.collect()
release()
const dropped = heap.collect()
```

Compare `held.objects` with `dropped.objects` and check identity while the root is registered. `heap.describe()` alone reads the counters without forcing a collection. When a scanner visits a strong field it still decodes the tag. An immediate integer in that field has no children.

Scheme emits the collector itself as Mid. `heapRuntime` copies an object once and installs a forwarding address before scanning its children. This ordering preserves cycles. `packages/mid/src/trace.ts` already implements `emitTraceRange` for aligned memory32 ranges, with a callback that emits forwarding and a store of the updated value. Calling this builder from a host-side mark loop would require changing the runtime architecture.

### First experiment, translate three layouts

I traced the existing allocation and scanning expressions by hand. The table gives offsets from the first payload word. Each implementation uses eight-byte words and one header word for these examples. Counts exclude host-side tables.

| Object with the stated payload | Common Lisp `layouts` and `compact` | Scheme `lower.ts`, `vectors.ts` and `heap.ts` |
|---|---|---|
| Pair | 3 words total, scan payload from word 0 | 24 bytes total, `FIELDS` starts at byte 0 |
| Closure with two captures | 4 words total, skip code at word 0 | 32 bytes total, `INDEXED` skips 8 bytes |
| Vector of two references | 3 words total, length in the table, scan both words | 32 bytes total, skip first payload word containing length |

The first two translate directly. The vector does not. A request to scan all three Scheme vector payload words as references would include metadata. A rule to skip word zero in both collectors would omit the first Lisp element. The negative cases differ further. A Lisp weak reference clears a dead target after marking. Scheme `TEXT` reconstructs an intern chain when a spelling survives. A single boolean indicating an untraced payload cannot describe both actions.

The simplest common description is a start index and field count for **strong edges**. Both runtimes already calculate these locally. The most useful first reuse experiment is a common set of graph observations. Avoid adding a general heap API merely to convert word indices to byte offsets.

## Experiment A. A shared reachability fixture

Start with `apps/common-lisp/test/heap.test.ts`, “all directed graphs on three vertices”. Three vertices are enough for a path through a distinct intermediate vertex. Each of nine possible directed edges is either present or absent. Each vertex can also be a root. This gives `2^9 × 2^3 = 4096` cases, including self-loops, no roots and disconnected cycles. A shortest path needs at most two edges.

```text
for each graph and root subset:
    expected = expand(expand(roots))     # expansion includes its input
    create three vectors with three initially empty elements
    for each edge i -> j:
        put the same object j at element j of vector i
    keep only the selected roots across collection
    traverse from retained roots, recording each vertex once
    compare reached vertices, repeated references and cycles
```

For example, choose index zero as the only root and edges `0 → 2`, `2 → 0` and `1 → 1`. With bit zero on the right, `001` expands to `101` and stays there. The first two vertices on the cycle must refer back to the same root, while the self-cycle at index one is unreachable.

Give vertices observable identities by their root or destination index. If two paths reach the same index, they must arrive at identical objects. If they reach distinct indices, the objects must be distinct. Use `EQ` and `eq?` within their own languages. The runner compares masks and equality results across clients. It never transports a pointer between heaps.

For Lisp retain the existing precise check of object counts after `Heap.collect()`. For Scheme compile a parameterized fixture once where practical. Use the caller suspension and bounded heap examples in `apps/scheme/test/heap.test.ts`. Construct the graph in a function that returns only the selected roots, leave that frame, then enter a helper that polls under stress. The existing test reads `__collections` after `main`. For this experiment record it immediately before and after the helper via ticket instrumentation. Require an increase within that interval. A previous collection during graph construction proves nothing about survival after the frame is gone. Distinguish observational reachability from reclamation. A traversal from the roots cannot detect leaked unreachable objects. Repeat an unreachable cycle workload under a heap budget below total allocation but above the measured live set and check `__reclaimed`. Report `__copied` as bytes copied at the last collection. An extra collection can change that number.

Keep the generator in the ticket's `scripts/` first. The simplest alternative is to copy the three lines of mask arithmetic into each suite. Promote a fixture into shared test support only if both clients actually consume the same evolving cases and expected observations. Keep stress controls and heap-specific assertions in the applications. Include the existing Scheme weak spelling test and the Lisp raw integer limb that resembles a handle as independent controls.

## Experiment B. Effective slots and the cost of sharing

An effective slot combines the declarations of one name along the class precedence order. Its description states where the value lives, which instance arguments supply it and which default expression and constraints apply. A local slot belongs to one instance. A shared slot belongs to a defining class. Reading a shared slot through two subclasses must observe the same cell when both inherit it unchanged.

At the source baseline `ConditionClasses.make` in `apps/common-lisp/src/world/condition-classes.ts` gathers inherited declarations, evaluates defaults through `Machine.call` and writes `[type, name, value, ...]` for local slots. `Types.define` and `Types.precedence` in `types.ts` maintain nominal relationships. CL-015 proposes a class identity, revision-specific layout and separate local storage. Recheck the relationship between the class identity and its current name association before using the type registry as a dispatch key.

Try this concrete comparison. For `n` local slots the current condition has `2 + 2n` arena words, including its header. A candidate instance record holding class, layout and value-vector references plus a vector using a private unbound marker has `5 + n` words. For three slots the totals tie at eight. For one slot the candidate costs two more words. For eight it saves five before paying for the shared description. This arithmetic is a design estimate. Count actual allocations, retained metadata and host tables. The common layout can lose on the many small conditions constructed by error handling.

```text
class identity ---> current description ----> name to local index or shared cell
     ^                       |
     |                  initializers and constraints
 instance ---> creation description
     |
     +-------> local vector, including explicit unbound entries
```

Prototype the smallest shared operation inside the Lisp runtime. Resolve a slot using an effective description and actual instance storage. Keep signaling, reporting, legal update rules and method invocation with their respective owners. The following signatures describe a proposed internal experiment, subject to the CL-015 implementation.

```ts
type Location = { local: number } | { shared: Word }
function locate(layout: Layout, slot: Word): Location | undefined
function readSlot(instance: Word, slot: Word): Word
```

`locate` is passive. It can be used by a debugger to display an offset without running an initializer. An ordinary read must first obtain current storage. If updating an obsolete instance can invoke Lisp, root the instance and all required old values, apply the update protocol, then obtain the actual description again. Resolve the location after that callback. A missing location, a present unbound marker and NIL have different meanings. Use the actual slot protocol to process them. Test callback reentry and migration across more than one revision.

Compare two commits holding initialization behavior constant. First measure per-object names. Then try a shared immutable description with offsets and run the same cases. If tiny conditions regress, consider sharing effective declarations while leaving values inline. A structure declared with list or vector storage must still satisfy its [library representation](../../CTK-CL-014D--common-lisp-standard-library-and-bootstrap/design-doc/01-building-a-common-lisp-library-in-the-language-it-serves.md). A displaced string must still follow its base after adjustment. Neither needs ordinary object migration merely to participate in type tests.

## Experiment C. Dispatch while definitions change

A dispatch plan records the applicable methods and their order so a later call can skip searching. Removing a plan from the cache stops new calls from finding it. An active call can still need the old plan to invoke its next method.

Measure direct search against the CL-015 guarded plan on fresh sessions. Include a homogeneous receiver, alternating subclasses, repeated edits and an independent holdout combining a type change with a reentrant callback. Use an EQL specializer for `:RAW` and a fallback for other symbols. `:RAW` and `:OTHER` have the same class. Alternating them detects a cache that records only classes.

1. Install an around method which logs entry, calls the next method, and returns both values. Record the order of before, primary and after methods.
2. Warm the dispatch site, then replace a method between completed calls. Repeat with a superclass layout change and a still-live old instance. Compare all values, side effects and shared slot contents with direct search.
3. Hold an active plan live across collection during a callback. Check its captured arguments and lexical continuation. After completing the call and removing the last reference, measure whether the old plan and method captures are collectible.
4. Check a second world defining the same printed names. Record invalidations, direct method comparisons, cache hits, misses and retained entries by workload.

Use one world generation for invalidation first. A dependency index may help when unrelated edits invalidate hot sites. Require a trace demonstrating that loss before adding the index. Compare with `apps/js/src/maps.ts`, where field facts depend on object identity, offset and representation, and an unknown call can discard facts. That pass reasons about compiler paths and aliasing. Lisp dispatch guards evaluate current runtime identities, applicable EQL tests and definition revisions. The useful common question is which effect invalidates a previous observation. A shared cache implementation would require a second client with the same answer.

## Qualification and delivery

Write a row for each case with `revision, client, fixture, policy, phase, outcome, allocations, liveWords, copiedBytes, invalidations, elapsed`. Leave unavailable columns empty and state units. Lisp moved words and Scheme copied bytes describe different operations. Neither includes all host allocations. Treat semantic mismatches and stale roots as blockers. Where a cache improves warm calls and increases live memory, measure its footprint during repeated edits and after release. Prefer direct search if growth persists with a fixed set of live definitions or warm gains fall within run variation.

Use the [earlier storage study](../../../14/CTK-CL-RET1--review-lisp-runtime-and-compiler-boundaries/sources/after.txt) to calibrate expectations. A direct FLET eliminated one allocation while moved words remained zero. Escaping FLET eliminated one allocation and movement fell from eleven words to nine against [the baseline](../../../14/CTK-CL-RET1--review-lisp-runtime-and-compiler-boundaries/sources/before.txt). Neither observation measures elapsed time.

- Save each driver under `scripts/` and Gate definitions under `gate/`. Record commit, case, compiler path, heap policy, root owners, observed values and counters in `sources/`. Measure allocation deltas separately from retained object counts after explicit collection. Record release of temporary callbacks, open streams, package entries and dispatch plans at their actual ownership boundaries.
- Run `npm run gate -- test --base <start>` in tmux. Follow `tools/gate/docs/playbook-feature-tests.md` for the ticket suite. Recheck existing condition, class, library and Scheme heap tests, the pinned ANSI selection and applicable Scheme conformance suites. Compare specified Lisp outcomes with the preceding SBCL fixtures. No comparison depends on emitted byte identity.
- Use `tools/bench/uu.sh LABEL …` for timing. Pair before and after with equal startup and warmup treatment. Publish raw repetitions and spread, separating definition, first access, steady dispatch, invalidation and collection. Keep stress timing separate from ordinary runs.
- Delete losing implementations. If a truly shared operation emerges, put it in the existing owning package with both callers and tests. Review any public API against `packages/toolkit/docs/api-design.md` and update its manual. Run the reached checkpoint on both hosts. Publish a decision table giving the evidence, surviving owner and removed paths for each experiment. Amend the roadmap with unresolved costs.

## Later

- RET5 covers publication of live references at generated calls and return boundaries.
- CL-017 covers portable definitions and instance reconstruction across files.
- General metaobject extensions require a separate public protocol decision.
