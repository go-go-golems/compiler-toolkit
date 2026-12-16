---
Title: Precise collection and stable references in a persistent Lisp world
Ticket: CTK-CL-008
Status: active
Topics:
    - frontend
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/atoms.ts
      Note: Word encoding and legacy image
    - Path: repo://apps/scheme/src/heap.ts
      Note: Comparison with generated collector
    - Path: repo://packages/mid/src/opt/gcroots.ts
      Note: Generated frame roots
ExternalSources: []
Summary: A host heap with stable handles, explicit roots, typed fields and moving collection.
LastUpdated: 2026-12-14T23:20:11.088952523-05:00
WhatFor: Implement and verify heap semantics for a persistent Common Lisp world.
WhenToUse: When adding layouts, publishing roots or diagnosing stale references.
---

# Precise collection and stable references in a persistent Lisp world

## 1. What must survive a call?

A Lisp program creates a list during one evaluation, binds it to a variable and mutates its tail in a later evaluation. Both evaluations must refer to the same pair. An image that resets its allocation cursor between calls can reuse the pair's storage before the second call. Keeping every allocation forever works on short examples but makes temporary reader and compiler graphs permanent.

This ticket gives a Common Lisp world a managed heap. A **word** is a signed 64-bit value represented by a TypeScript `bigint`. Some words carry their whole value. Other words identify objects with fields in an array owned by the heap. Collection recovers storage for objects the program can no longer reach. The program communicates reachability through roots, which are live words held outside that array. The collector uses the declared meaning of each field to decide which words to follow. This is what “precise” means here.

The supported domain is one synchronously executing world per heap, with finite object graphs, cycles and sharing, memory within host typed-array limits, signed words and symbols issued by that world. Host code uses handles from one heap only. Temporary roots are synchronous. Root providers enumerate already held words without allocating or mutating the heap. Concurrency, external serialization and generated code that dereferences these handles are outside this ticket. Persistent means that a world survives successive operations in memory.

### Existing implementations and integration points

Inspect these files at `6c90fb0` before reading the proposed code. They distinguish the compiler, its target runtime and the host executing the compiler.

| Source | What to inspect | Consequence for this ticket |
| --- | --- | --- |
| `apps/common-lisp/src/atoms.ts` | `Atoms.integer`, `intern`, `literal`, `image`, `decoder` | Preserve immediate encodings. A pair in the generated image contains a tagged byte address tied to one linear memory. |
| `apps/common-lisp/src/index.ts` and `cons.ts` | Image initialization, allocation and generated field loads | The persistent host runtime needs explicit ownership. Never pass a host handle to an address-based load. |
| `apps/scheme/src/heap.ts` | Root ranges and copying collection emitted into Mid | Copying works when the runtime can rewrite all roots. A TypeScript local holding a bigint cannot be rewritten by the heap. |
| `apps/js/runtime/gc.rtq` and `apps/js/src/rtq/gc.ts` | Heap verification and root traversal | Stress collection and checking object boundaries make root errors reproducible. The JS runtime layout serves a different language. |
| `packages/mid/src/opt/gcroots.ts` and `packages/mid/test/gcroots-precise.test.ts` | Live roots across collecting calls | Generated frames need their own publication protocol. Mid's liveness analysis cannot enumerate host locals. |
| `packages/toolkit/src/docs.ts` | `Documented` | Reuse help and callback semantics. This mutable runtime needs direct operations rather than a new compiler builder. |

The new implementation lives in `apps/common-lisp/src/world/heap.ts` and its evidence in `apps/common-lisp/test/heap.test.ts`. Keep layouts local until another application actually needs a host heap with this ownership model. CTK-CL-008 supplies the storage, the world supplies symbol meanings and global roots, and reader and compiler passes own their temporary roots.

## 2. Identity and layout

A handle identifies an object for as long as the object lives. The handle table stores the object's current offset, field count and kind. A single flat `BigInt64Array` holds each object's handle followed by its payload. The header gives the collector an independent check of the table and charges empty vectors one word. A JavaScript object per Lisp object with all fields in JavaScript arrays would remove explicit packing, but then we could neither enforce a Lisp word budget nor exercise relocation.

```text
registered root
  └─ H2  ── table[H2] = { kind = pair, offset = 2, length = 2 }
             │
arena index  0     1     2    3   4      5    6
before     [ H1 | 42  ][ H2 | H3 | H2 ][ H3 | #\A ]
              dead      car ───┘   │     string
                         ▲         │
                         └─────────┘ cdr is H2

after      [ H2 | H3 | H2 ][ H3 | #\A ]
offsets      0               3
```

The pair's car refers to a string. Its cdr refers to itself. After collection both handles and both fields retain the same values. Only table offsets change. The handle indirection costs a lookup per object access. Direct offsets would require a way to patch every alias at every collection, including temporary values captured by TypeScript closures.

### Word encodings

Decode in the order below. Check the low bits before interpreting a payload. Never classify a pointer solely by its numerical range.

| Test | Meaning | Payload |
| --- | --- | --- |
| `(word & 1n) === 0n` | Fixnum | Arithmetic right shift one gives a signed 63-bit integer. |
| `(word & 3n) === 1n` | Symbol | World identifier. `NIL = 1n`, `T = 5n`. |
| Low nibble `11n` | Character | Unicode scalar shifted by four. |
| Low nibble `3n` or `7n` | Pair or string handle | Positive allocation serial shifted by four with the tag added. |
| Low nibble `15n` | Other heap handle | Table metadata determines the kind. |

Allocation serials increase across heap instances sharing the module. Four tag bits and a clear sign bit leave 59 serial bits. Never reusing a serial prevents a stale reference from resolving to a newly allocated object, even when the allocator reuses the exact same offset. An invalid handle is detected during table lookup and reports “unknown heap handle”. The symbol table belongs to the world, so the heap alone cannot prove ownership of a symbol.

### Fields and tracing

| Kind | Layout in payload words | Strong edges |
| --- | --- | --- |
| `pair` | Car, cdr | Both |
| `cell` | Current value | One |
| `vector`, `record` | Indexed words, length may be zero | All |
| `closure` | Encoded fixnum code identifier, then captures | Captures only |
| `weak` | One referent | None. Clear a dead referent to NIL after marking. |
| `string` | One tagged character per Unicode scalar | None |
| `bit-vector` | One encoded fixnum per bit | None |
| `integer` | Signed integer in little-endian 64-bit limbs | None |
| `float` | Bit representation of a JS number and declared format | None |
| `ratio`, `complex` | Two number words | Both |

A two-word rational may own two multiword integers. The mark loop must visit those integers. In contrast, raw bits inside a limb may equal a live handle exactly and still must never retain that object. Use a single layout definition to drive the collector and verifier. Start with unpacked bits to keep indexed mutation and verification straightforward. Packed bits change the relationship between logical length and physical size and should be justified by measured space pressure.

## 3. How a caller keeps data alive

```text
reader temporary         registered constant table
keep(name)                         │
keep(suffix)                       │
cons(name, suffix) ── publish ──► "author" ─► pair
scope exits                        │           ├─► name
                                   │           └─► suffix
                        detach or delete
                                   │
                         next collection frees
                         otherwise unused graph
```

The key distinction is between identity and liveness. Stable handles eliminate pointer adjustments. They do not tell the collector that a value will be needed later. A root provider gives the collector a fresh view of external words at each collection. A temporary scope holds intermediate words while building a graph. Allocation additionally protects its own arguments before it requests space.

```ts
const heap = new Heap({ stress: true, verify: true })
const nil = 1n
const pair = heap.cons(heap.integer(17n), nil)
heap.set(pair, 1, pair)
heap.scope(keep => {
  keep(pair)
  heap.collect()
  if (heap.get(pair, 1) !== pair) throw Error("lost cycle")
})
heap.collect() // no registered root remains
```

A real consumer needs roots across function returns. For example, a reader can publish its result to a table of constants held by compiled forms.

```ts
const constants = new Map<string, Word>()
const detach = heap.roots(() => constants.values())
heap.scope(keep => {
  const name = keep(heap.string("Ada"))
  const suffix = keep(heap.string("Lovelace"))
  constants.set("author", heap.cons(name, suffix))
})
heap.collect()
const snapshot = heap.describe()
const instructions = heap.help()
detach()
```

The first string must be protected before constructing the second. In `heap.cons(heap.string("A"), heap.string("B"))` the second allocation happens before `cons` has received any arguments. The first string can disappear. Scope exit releases temporary roots even if the callback throws. A returned word must be published or protected before the next allocation. Recomputing root sets by recursively traversing all host structures would incorrectly retain caches and stale temporaries.

| Public method | Runtime contract |
| --- | --- |
| `new Heap({ initialWords?, maxWords?, stress?, verify? })` | Set initial capacity and optional upper bound in arena words. Stress requests collection before every allocation. Verification enables structural checks. |
| `roots(() => Iterable<Word>): () => void` | Register a current root provider and return a function removing that registration. |
| `scope<T>(body: (keep: (w: Word) => Word) => T): T` | Hold words until the synchronous body finishes. Nest scopes to release short-lived data early. |
| `allocate(kind, fields): Word` | Create pair, cell, vector, record, closure or weak object. Use a placeholder such as NIL for cyclic fields, then patch with `set`. |
| `cons(car, cdr): Word` | Allocate a pair. |
| `kind(w)`, `length(w)`, `get(w, i)`, `set(w, i, value)` | Inspect a word or address a zero-based field. Mutation returns the heap. Numeric objects are immutable. Raw limbs and float payloads are private. Access closure code as the tagged fixnum at index zero. |
| `collect()`, `verify()` | Reclaim unreachable objects and return statistics, or verify structural invariants without collection. |
| `alive(w): boolean` | Query whether this heap currently owns an allocated handle. Immediate words and collected handles return false. Unreachable objects remain allocated until collection. |
| `describe()`, `doc(spec)`, `help(selection?)` | Read a statistics snapshot without invoking providers, attach static or contextual documentation, or request help. |

Read `objects`, `usedWords` and `capacityWords` as current counts. Used space includes uncollected garbage. Read `allocations`, `collections`, `reclaimedWords` and `movedWords` as cumulative counters. In the diagram in chapter 2 a collection changes used space from seven to five words, increments reclaimed space by two and adds five moved words. Moving data when growing the arena is separate from relocation during collection.

### When metadata lives outside the arena

The bytecode VM can store code in a host map indexed by a Lisp vector handle. All closures sharing the code trace that vector through a capture. The map must stay outside the root providers. Including its keys would keep every compiled function alive indefinitely. After a collection, test each key with `alive` and erase entries for reclaimed vectors. A lookup that throws for an unknown handle would turn ordinary cleanup into exception handling. The direct table query has no callbacks or collection effects.

```ts
if (heap.describe().collections !== lastCollection) {
  for (const key of code.keys()) if (!heap.alive(key)) code.delete(key)
  lastCollection = heap.describe().collections
}
```

Objects needed by code, including literal constants, must be reachable through the vector itself or separately published while running. An ordinary JavaScript map is invisible to the collector.

### Numeric and text constructors

The reader submits a decoded integer to `integer(bigint)`. Values from −2^62 through 2^62−1 fit a fixnum. Larger values are decomposed into the shortest signed two's-complement sequence of 64-bit words. `integerValue(word)` reads either representation. Using one host bigint as an external payload would conceal limb memory from the heap budget.

`ratio(n, d)` takes bigint components and a nonzero denominator, moves the sign to the numerator and divides both parts by their greatest common divisor. Return a canonical integer if the denominator reduces to one. Root the encoded numerator before encoding the denominator. `get(ratio, 0)` reads the numerator.

`float(x, format)` accepts a finite number representable in the requested `'single'` or `'double'` format. Round single precision on entry. `floatValue(w)` reads the value and `floatFormat(w)` reads its precision. `complex(real, imag)` takes rational or floating-point words. Rational components with zero imaginary part reduce to the real value. Floating components require both parts in the widest participating floating format. The supported conversion domain includes finite ratios with large components, so avoid converting both components to infinity before division. Determine the binary exponent from the integer magnitudes, divide at the target significand precision, and use the remainder to round to nearest with ties to even. Scale the rounded integer by a power of two.

`character(s)` takes one Unicode scalar and `characterValue(w)` reverses the encoding. `string(s)` and `text(w)` convert between JavaScript text and mutable character sequences. Index in Unicode scalars, so a supplementary character occupies one element. `bits("101")` creates three mutable bits accessed as encoded zero or one. Indexed stores check the target's layout before writing.

## 4. Implementing collection

A collection consists of tracing, deciding weak reachability, then compacting. Explicit worklists avoid host recursion through linked lists. A synchronous stop during collection keeps writes from interleaving with traversal. A semispace collector like Scheme's would be simpler for forwarding addresses, but stable handles remove the need for forwarding and allow overlapping moves in a single arena.

```text
collect(extra):
    mark each word from registered providers, scopes and extra
    while there are newly marked objects:
        take one
        mark each field declared strong by its layout
    for every marked weak object:
        replace an unmarked heap referent with NIL
    write = 0
    for each object in increasing allocation order:
        if unmarked: remove its handle
        else:
            move header and payload to write
            update table offset
            write += 1 + payload length
    used = write
```

Marking a scalar does nothing. Mark a handle when scheduling it so two paths and a cycle enqueue the same object once. A weak object may itself be a referent. Testing weak edges during the first visit would incorrectly clear one pointing to a target discovered later. During compaction the write cursor can never exceed the source cursor since the only change in preceding data is deletion. Iterate the handle table in JavaScript Map insertion order. Allocate only at the end, remove dead entries and update offsets on the existing survivors, preserving the order without sorting. Overlapping ranges are safe with `copyWithin`. The local runtime probe moved `[1n, 2n, 3n]` to `[2n, 3n, 3n]` and reinterpreted the binary64 word `4607182418800017408n` as `1`.

```text
allocate(kind, payload):
    require valid fields for this layout
    need = 1 + payload length
    if stress or used + need exceeds capacity:
        collect(protect new tagged arguments, including a weak target)
    if used + need exceeds budget: report "heap word limit exceeded"
    if used + need exceeds capacity:
        grow to at least used + need, doubling within the budget
    reserve a fresh serial
    append header and payload
    publish table entry
    return handle
```

Growth must accommodate a single object larger than the previous capacity. Doubling bounds total copying for repeated small growth by a geometric sum, less than twice the final capacity. The budget covers the active arena's word count. Table entries, a temporary replacement array during growth, mark state and the JavaScript root providers also occupy host memory.

For R root words, N allocated objects, F strongly scanned fields and M moved words, a collection costs expected O(R + N + F + M) with map and set lookups. Auxiliary work grows with reachable objects. Verification adds a separate scan over allocated records and fields. Stress runs may have quadratic total cost when every operation grows the live set. Measure counts separately from correctness.

## 5. Validation and implementation sequence

1. Encode immediates and handles and implement table lookup, indexed mutation and the temporary-root protocol. Verify the identity of a cyclic pair after deleting a predecessor.
2. Add allocation pressure, collection, weak references and accounting. Verify header consistency, exact boundaries, layout constraints and resolvable tagged fields. A missing root is detectable when later used, but a structurally consistent heap cannot tell that a host variable has become stale.
3. Add numeric, string and bit constructors. Force collection between numerator and denominator and between conversions of complex components. Check reductions and decoded values. A raw limb equal to a handle must leave the corresponding unreachable object dead.
4. Compare two allocation schedules on a fixed workload, using collection counts, retained words and moved words. Check reachability against a graph description constructed before allocation. Cover empty graphs, cycles, multiple paths, mutable edges, scoped exits, disconnection and cross-heap handles.
5. Run the application suites through the repository gate and record results and limitations in the diary. From the repository root, inspect `npm run gate -- plan test --base 6c90fb0`. The coordinator runs the integrated checkpoint.

### Later

- **Generated frames.** Design a safepoint bridge only when a compiler can actually call this heap across a generated frame.
- **Image persistence.** Serial numbers and callback roots are local to the executing world. Saving images requires a separately designed external format.
- **Generational collection.** Add a write barrier only if measured collection work warrants a young generation.
- **Packed bits and specialized arrays.** Revisit the layout when a workload can quantify savings against the extra addressing logic.
