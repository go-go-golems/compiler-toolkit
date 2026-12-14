---
Title: Building language runtimes with precise roots and explicit layouts
Ticket: CTK-RUNTIME-001
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/cons.ts
      Note: Bounded value allocation
    - Path: repo://apps/elixir/src/mid/heap.ts
      Note: Alternating semispaces
    - Path: repo://apps/js/src/rtq/gc.ts
      Note: Separate JS runtime client
    - Path: repo://apps/scheme/src/heap.ts
      Note: Copy and compact
    - Path: repo://packages/mid/src/opt/gcroots.ts
      Note: Precise root insertion
    - Path: repo://packages/mid/src/trace.ts
      Note: Fixed range emitter and precise slot size
    - Path: repo://packages/mid/test/gcroots-precise.test.ts
      Note: Root rewriting tests
ExternalSources: []
Summary: Share precise root and runtime construction mechanisms between Scheme and Elixir while preserving language-specific object layouts.
LastUpdated: 2026-12-14T11:11:56.783570642-05:00
WhatFor: Analysis, design and implementation guide for CTK-RUNTIME-001.
WhenToUse: Before changing the implementation and when reviewing the resulting migration.
---

# Building language runtimes with precise roots and explicit layouts

**CTK-RUNTIME-001 · CTK-ARCH-003 · Design baseline 6e5cf36**

## 1. Why runtime construction is compiler work

A function stores a pointer to a pair, calls another function that allocates memory, then reads the pair. Allocation can trigger garbage collection. If the collector moves the pair, the old pointer may still have the correct type and point into valid memory while referring to the wrong bytes. Correctness requires cooperation between the compiler that knows which values are live, the runtime that knows what an object contains, and the host that presents the result.

This ticket covers code emitted into compiled programs as well as the TypeScript that generates it. A TypeScript loop over object descriptors runs while compiling. A loop constructed with a Mid builder runs later inside the target program. When you move code into a helper, first decide which of these two operations it performs.

**Scope.** Examine the existing tagged-value runtimes, memory32 layouts, collection points and host boundaries for Scheme, sequential Elixir, Common Lisp and JavaScript. Implement shared facilities in at least Scheme and Elixir. Their moving heaps are the first concrete clients. Preserve their existing allocation, overflow, lifetime and stress behavior. Common Lisp and JavaScript constrain the design through comparison. Adopt additional helpers there only after proving the same contract.

## 2. Terms and responsibilities

A **tag** is a bit pattern used to distinguish values. An immediate such as a small integer fits in its representation. A reference identifies separately allocated storage. An object header describes how to interpret that storage. Some fields are themselves tagged values. Others, such as a code index or a limb of a large integer, are raw data.

A **root** is a live reference from outside the heap graph that may keep objects alive. The compiler must find relevant values live across a collecting call. The runtime must also enumerate roots in language-owned storage. A **forwarding record** tells the collector where it already moved an object. Recording that fact before traversing its children preserves sharing and allows cycles.

```text
compile time
    frontend -> emit runtime functions + user functions
                     |
          classify calls and live roots
                     |
           insert stores and reloads
                     |
             verify and compile

execution time
 caller saves live value v in a root slot
                 |
           collecting call
                 |
      update slots and reachable fields
                 |
 caller reloads v' and uses its new location
```

Read `packages/mid/src/program.ts` for `ProgramBuilder`, which assigns function indices and signatures. `packages/mid/src/control.ts` provides `MidControl` and typed labels for emitting structured control transfers. The host helpers in `packages/run` launch or instantiate programs. Heap algorithms belong with generated code, even if a host also needs to encode or decode words.

## 3. Compare actual layouts before extracting code

### Elixir

In `apps/elixir/src/mid/layout.ts` a word holds four bytes. The header combines a kind with payload length. Even kinds leave a bit for forwarding. A tagged pointer identifies an object whose first word is its header. The heap constructor in `apps/elixir/src/mid/heap.ts` reserves the first memory page for roots and two equal regions called semispaces. Live objects move from the active region to the other region.

```text
before    | roots | occupied A ... | empty B       |
after     | roots | old A          | copied B ...  |

closure   | header | code index | captured terms... |
scan                              ^ start here
```

`$forward` checks the tag. For a new object it copies the header and payload and records the new tagged reference at the original address. If another reference points to the same old object, forwarding returns the recorded destination. `$collect` visits roots and walks newly copied objects. It must read the evolving destination top as it advances because scanning a parent can copy another child.

A closure begins with a raw code index. Skip it and scan captures. Positive and negative large integer payloads contain digits, so the scanner skips them. Treating those words as references could turn an ordinary number into a memory address. Inspect the tag and length arithmetic as one unit. The layout and the scanner are two parts of the same language contract.

### Scheme

`apps/scheme/src/values.ts` uses eight-byte tagged words. The payload address follows a header containing size and scanning information. `apps/scheme/src/heap.ts` distinguishes traced fields, indexed payloads, untraced data and text. The collector visits fixed cells as well as stack roots. It copies live objects to temporary space beyond the old allocation frontier and computes their final addresses in the compacted heap.

```text
before   | fixed + roots | old heap | copy area    |
during   | updated roots | old heap | live copies  |
after    | updated roots | live     | free ...     |

temporary copy address and final object address differ
```

A zero size records an already forwarded object. The collector updates references to final addresses and then moves the compact contents back. Surviving text rebuilds the weak spelling chain so unreachable spellings do not stay alive merely through that chain. The allocator checks the remaining bytes before combining payload size and header. Keep the overflow checks and memory growth policy in any migration.

### Common Lisp and JavaScript

`apps/common-lisp/src/cons.ts` provides `reserve`. Cells and text share a per-invocation frontier with checked growth. `apps/common-lisp/src/index.ts` places literals beyond a reserved first page. A decoder can use a memory view to copy the result while preserving shared tails. This lifetime makes an arena appropriate today. Adding a moving collector purely to share code would change the proof required of every stored reference.

`apps/js/src/rtq/gc.ts` already calls precise root insertion with its own root globals and collector policy. Check how calls to the runtime are identified and how the overflow routine is supplied. An extracted helper must not assume that all programs have one statically named collector or that all represented values use Scheme's tag tests.

## 4. Start from the existing precise-root pass

`packages/mid/src/opt/gcroots.ts` contains `GC_ROOT`, `keepCollectorsCalled` and `keepGcRoots`. The pass already has the following extension points.

| Option or result | Meaning |
|---|---|
| `mode: 'precise'` | Save live tagged roots and reload them after a potentially collecting call |
| `collectors` | Names used to find calls that can reach collection |
| `isRoot` | Language-defined classification of values. The default uses the marker table |
| `rootStack` | Globals holding top and limit, plus an optional overflow routine |
| `GcRootsStats` | Stores, reloads, zeroed words, affected calls and functions, and maximum bytes in one root area |

Scheme classifies its i64 words at the lowering boundary. Elixir marks its tagged values and identifies `$alloc`. The root pass uses liveness across calls and repairs subsequent uses. A tail transfer releases the departing frame, while a suspended caller above it can still own roots. Coordinate reachability and inliner tests with CTK-CORE-001.

Conservative root storage is insufficient for a moving collector because the pointer in the executing function must be updated. Retain the precise mode and its existing position in each frontend. Review this decision with CTK-MID-002 before moving any optimization across that point.

### Worked example of a generated traversal

Mid's precise root stack uses eight-byte slots even for Elixir's four-byte values. Elixir loads a four-byte word from each slot, then advances eight bytes. Its object fields usually advance four. Scheme loads eight-byte words and advances eight in its traced ranges. Confusing the width of a value with the distance between consecutive slots is a concrete source of incorrect scanning.

The shared `emitTraceRange` helper **emits** a range loop over tagged locations. Its caller selects a word type, slot layout and a callback that emits forwarding operations. The helper generates both memory accesses with the same width. The following pseudocode shows the resulting control flow.

```text
emitTraceRange(control, start, end, stride, access):
    jump loop(start)
    bind loop(cursor)
    if unsigned(cursor) >= unsigned(end): jump done
    old = access.load(cursor)
    moved = access.forward(old)
    access.store(cursor, moved)
    jump loop(cursor + stride)
    bind done
```

Use this only for a fixed end throughout the walk and for validated aligned ranges whose increment fits the address space. For Elixir roots call it with the root-slot stride. For Scheme call it for the fixed and root region with its existing start. The end of the copied-object queue grows during tracing. A fixed-end helper cannot implement that outer loop. Keep the queue scan local unless a later design explicitly models that behavior.

### Implemented API and review exercise

The function in `packages/mid/src/trace.ts` takes an existing `MidControl`, two i32 values and a description of the walk. In the Elixir collector the invocation is

```ts
emitTraceRange(c, c.i(0), c.get(G.sp), {
  slots: 'roots',
  type: 'i32',
  forward: x => c.call('$forward', x)
})
```

This call immediately appends Mid blocks to the current body. The callback runs once while constructing the body. The generated `$forward` call runs once per root during collection. In Scheme the callback emits `b.call(x, { func: forward, ty: 'i64' })`. The code-generation test can instead emit an increment which provides a precise visit count. A second implementation in each runtime would duplicate control flow. A deferred loop builder would add a configuration lifetime to an operation with one immediate effect. This helper keeps `MidControl` responsible for labels, typed edges, loop sealing and subsequent construction.

| Selection | Load and store | Step |
|---|---|---|
| `roots`, `i32` | four bytes | `ROOT_SLOT_BYTES` |
| `fields`, `i32` | four bytes | four bytes |
| `roots`, `i64` | eight bytes | `ROOT_SLOT_BYTES` |
| `fields`, `i64` | eight bytes | eight bytes |

The root pass imports the same eight-byte constant for reservation, initialization, stores, reloads and statistics. A narrow root update leaves its upper bytes untouched. The helper opens the loop header, emits the backedge, seals the header and leaves the builder at the range exit. It assumes an aligned, fixed, nonwrapping memory32 interval whose contents are all tagged values of the specified type.

Use the enclosing compiler graph to configure policy or inspect help before emitting code. For example, in `@go-go-golems/ctk-elixir/mid` a tool can label a heap policy with `g.stageNamed('heap').doc({ summary: 'Move terms on every allocation.' })`, then select it with `g.set('heap', { stress: true }).get('mid')`. Reading `stage.help()` has no effects on the collector. For a callback whose response depends on the selected procedure, use `stage.doc(({ fn }) => ({ summary: fn ? 'Roots for ' + fn : 'Precise roots' }))`. These metadata callbacks operate independently of the forwarding callback.

As a small check, two contiguous Elixir root slots beginning at zero have payload addresses zero and eight. Stepping by four visits padding at four and twelve as if they were terms. A load width of eight at a four-byte field would consume part of the next field. A fixture with distinct live objects in both slots plus raw padding distinguishes these mistakes.

## 5. What to share and where

The implemented solution keeps the shared traversal in Mid. Only Scheme and Elixir currently request this operation. The runtime helpers use existing workspace imports, and no new package is necessary. The general API review criteria are in [the toolkit API design guide](../../../../../../packages/toolkit/docs/api-design.md).

- **Layouts and allocation.** Compare Scheme's checked end and memory growth with Common Lisp's checked frontier. A shared emitted page-count operation is plausible. Scheme's optional growth policy and Common Lisp's exact growth differ. Keep them local unless the shared calculation has a measurable benefit. Do not weaken bounds validation at memory or host boundaries.
- **Root and field traversal.** Implement the range helper in the lowest existing shared layer that owns generated Mid control and memory operations. Keep the root-slot size derived from the Mid contract. If exporting a named constant avoids a second copy of that rule, expose it there. Prefer a focused Mid module over a new workspace for one helper.
- **Runtime functions and linkage.** Reuse `mid.program`, `importFunction`, `declare` and `define`. Declare referenced functions and imports in valid order before emitting bodies. Repeated name-to-index registries would duplicate the builder. Each app owns its exported symbols, call signatures and failure representation.
- **Closures and host exchange.** Elixir captures lexical bindings with a code ID. Scheme can represent mutable cells and continuations. Common Lisp exposes a sequence of values and specials. Keep their packing rules with their runtimes. A host receives a language observation, never a heap address portable between instances.

If the two moving runtimes justify a coherent family of reusable emitters beyond Mid control helpers, evaluate an optional private runtime workspace depending on Mid and the toolkit. Include its package manifest, root workspace discovery, lockfile, TypeScript configuration, workspace imports, tests and Gate input mapping. Keep the dependency direction from runtime emitters to Mid. Host execution is already served by `packages/run`. Record the rejected alternative if a separate workspace merely relocates two functions.

## 6. Implementation sequence and acceptance

1. Trace one value in each client from construction through a collecting call and host observation. Record value width, header address, scanned fields, root stride, lifetime and call convention. Include a large integer and a closure. Record the conformance baseline before edits.
2. Extract the range operation with both real callers. Compare generated behavior with the existing root pass tests in `packages/mid/test/gcroots-precise.test.ts`. Remove the displaced loops. Keep the forwarding implementations separate.
3. In `apps/scheme/test/heap.test.ts` exercise two references to one mutable cell, a cycle, suspended callers, weak spelling retention and repeated entry. In `apps/elixir/test/heap.test.ts` and `apps/elixir/test/mid.test.ts` exercise captured environments, exact integers, bounded live data and repeated allocations. Check stress collection really occurred and the shadow stack returns to its required level.
4. Verify heap exhaustion and growth at the existing boundaries. Preserve host validation, including fresh memory views after growth where needed. Compare against language results and target fixtures. Record peak live bytes, successful collections and allocation counts separately from elapsed time.
5. Request Gate tests and a checkpoint from the branch base. Shared Mid work needs the corresponding full integration coverage. Use isolated uu measurements to compare ordinary and stress modes independently. Publish the chosen helper contracts and the reasons other pieces stayed local.

CTK-SCHEME-007 recorded 4,096 transient pair allocations in a 512-byte active heap, with 1,024 collections and 98,208 reclaimed bytes per invocation in its pressure fixture. These are historical observations for that exact program. A different valid collection policy can change the counts. The decisive observations are the returned result, live sharing, repeated execution and respect for the configured capacity.

## 7. Evidence after adoption

The [isolated pressure run](../../CTK-LANG-001--migrate-scheme-elixir-and-common-lisp/sources/ctk-lang-001.jsonl) measured 4,096 iterations per invocation. With ordinary Scheme collection, both generated programs collected 1,024 times and reclaimed 98,208 bytes. With forced movement both collected 4,097 times and reclaimed 98,280 bytes. The 328 copied bytes describe only the final copy. The collector does not export a peak counter.

Elixir's unspecialized walk allocated 12,288 objects, reached 60 occupied bytes normally and 12 under stress, and returned with root top zero in every case. This particular loop holds no live heap object across collection. The separate shared-tail test asserts three moves and retained identity. The full set of [application tests](../../CTK-LANG-001--migrate-scheme-elixir-and-common-lisp/sources/apps.txt) passed on both CPU architectures and both checks modes. [The implementation diary](../log/02-language-runtime-implementation-diary.md) separates the runtime tests from the independent typecheck.

### Later

- A single tagged object representation would require an interoperability use case and migration of the host ABI.
- Concurrent and generational collection require different barriers and execution assumptions.
- A Common Lisp moving collector belongs to a separate language need for longer-lived objects.
