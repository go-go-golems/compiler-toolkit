---
Title: A precise copying collector for compiled JavaScript
Ticket: CTK-JS-005
Status: active
Topics:
    - compiler
    - javascript
    - typescript
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: packages/mid/src/opt/gcroots.ts
      Note: The conservative-root pass (CTK-024) that this ticket gives a precise, reloading mode
    - Path: apps/c/test/gcroots.test.ts
      Note: The model for a test that fails without the pass
    - Path: apps/js/src/rtq/lib.ts
      Note: AllocateRaw and the globals top and limit, which the collector takes over
    - Path: packages/mid/src/opt/gvn.ts
      Note: Volatile loads are not forwarded or merged (the reload depends on it)
    - Path: packages/mid/src/opt/licm.ts
      Note: Volatile loads are not hoisted
ExternalSources: []
Summary: "CTK-JS-005's design: a Cheney copying collector written in rtq over two semispaces, a non-moving image whose pointers into the heap are found through a card table and a write barrier, precise roots kept on a root stack of tagged words by a precise mode of mid's gcroots pass (store before, reload after every collecting call, run before the optimizer), visitors and sizes generated from rtq's classes, a heap verifier, and a stress mode that collects at every allocation."
LastUpdated: 2026-12-08T23:15:00-05:00
WhatFor: "The design of CTK-JS-005, written before its code; it refines CTK-JS-002 design-doc/01 §3.6."
WhenToUse: "Before building or reviewing the collector, the root stack, the write barrier or the stress mode."
---

# A precise copying collector for compiled JavaScript

## 1. Purpose and the user's request

Until this ticket, compiled JavaScript allocates from a bump pointer and never frees (CTK-JS-003 §5.1: the heap grows by
`memory.grow` until it is full). This ticket adds a **garbage collector**: a part of the runtime that finds the objects
the program can still reach and reclaims the memory of the others. It is the roadmap's step 8 (milestone 1 guide
§1.3), "checked with: output with a collection forced at every allocation".

A collector is **precise** when it knows, for every word it examines, whether that word is a tagged value; a
*conservative* collector treats any word that looks like a pointer as one. A collector is **moving** when it may
relocate objects, and must then update every pointer to them. This one is precise and moving.

The user's request, 2026-12-08: "can we compile ign tough?", "exactly, lower ign into mid and then generate native
code / wasm", "how would you break this into tickets?", then "ok, create the tickets and their design docs, and then
send off agents to build them (and have them keep diaries and all)", and "we don't care about timing for any of this
work, only once significantly bigger packages start working". The algorithm is chosen for simplicity and for the
correctness test it permits, not for pause times or throughput; nothing here is measured.

This document refines the shared architecture (CTK-JS-002 design-doc/01) §3.6 ("Precise: mid's gcroots names the tagged
values live across a call; the collector (rtq) scans roots, the fixed objects and the heap by maps. CTK-JS-005 chooses the
algorithm and how roots are found on each target") and the tjs document's §8.4 ("Roots for a moving collector"). It
builds on CTK-JS-003's and CTK-JS-004's designs.

## 2. Where this starts

- **The heap** (CTK-JS-003 §5.1): linear memory with the roots at 16, the startup *image* from 4096 (strings, shared
  function infos, built-in objects, the global object: built at compile time, at fixed addresses, referred to by
  compiled code as constants), then the allocation space between the globals `top` and `limit`. Global 3,
  `gc_interval`, is declared and unused.
- **Classes** (CTK-JS-003, CTK-JS-004): every heap object is an instance of an rtq class whose layout rtq generates;
  variable-sized classes have a length field (strings, fixed arrays, dictionaries, byte arrays, property arrays).
- **Tagged values in globals**: `pending_exception` (CTK-JS-003 §5.7).
- **mid's `gcroots` pass** (`packages/mid/src/opt/gcroots.ts`, CTK-024): before each call that may reach a collector,
  it stores every value of type `ptr`, `i32` or `i64` that is live across the call into a slot area of the caller's
  frame on the shadow stack, with volatile stores, and never reloads them; it runs after the optimizer. It serves
  MicroPython's conservative, non-moving collector, which scans the shadow stack.
- **CTK-JS-004's `StoreTaggedField(object, offset, value)`**, the macro every store of a tagged field goes through, left
  empty for this ticket's write barrier.

## 3. Problem and evidence

Three facts of the code decide the design.

1. **WebAssembly cannot read its own stack.** A Wasm function's locals are not in linear memory, so a collector
   running in Wasm cannot find the tagged values that compiled code holds in locals. Natively, values live in machine
   registers and in spill slots of the native stack, whose layout only the register allocator knows, and the backends
   emit no stack maps. Every engine therefore needs the same answer: compiled code itself writes its live tagged values
   where the collector can read them, as `gcroots` does for MicroPython.
2. **A moving collector must update those copies and the code must use the updated ones.** `gcroots` stores and never
   reloads (its header: "The GC does not move objects, so the values are only copied out, never reloaded"), and it
   saves every `i32` and `i64`, so it cannot be precise: an `i64` that holds a double's bits or an integer would be
   "updated" as if it were a pointer.
3. **mid frames live in linear memory on every target** (`frame.enter` and `stack.slot` take space from the shadow
   stack, `__stack_pointer`, in the interpreter, in Wasm and natively), but they hold more than tagged values:
   CTK-JS-003's runtime and CTK-JS-002's calling convention may use frame slots for raw data, and nothing marks which words
   are tagged.

And a fourth, about the test: "a collection forced at every allocation" means a collection per allocation, so the
cost of one collection must be proportional to what is live, not to the size of the image.

## 4. Principles

1. **One mechanism on every engine.** Roots, barrier and collector are mid and rtq code; nothing depends on the
   target.
2. **Precision by construction.** The front ends (the tjs lowering, the rtq lowering) know which mid values are tagged
   (the rtq document §7, "Roots for the collector"; the tjs document §8.4); they say so, and the root pass saves only
   those. Every word the collector reads as a root is a tagged value or zero.
3. **The image does not move.** Compiled code embeds image addresses as constants; moving an image object would mean
   patching code. Only the allocation space moves.
4. **Everything the collector knows about a class is generated** from the rtq class declarations: its size and which
   of its fields are tagged.
5. **Every collection can be checked.** A heap verifier runs before and after collections in checked builds, and the
   stress mode makes every allocation a collection.

## 5. Interfaces

### 5.1 The algorithm: Cheney's copying collector

The allocation space is divided into two **semispaces** of equal size. Objects are allocated by bumping `top` in the
*current* semispace. A collection:

1. makes the other semispace *to-space* and the current one *from-space*;
2. **evacuates** each root: if the root points into from-space, the object is copied to the end of to-space (unless it
   was copied already) and the root is updated to the copy;
3. **scans** to-space from its start: for each copied object in turn, each of its tagged fields is evacuated the same
   way; copying appends to to-space, so the scan finishes when it reaches the end of what has been copied (C. J.
   Cheney, "A nonrecursive list compacting algorithm", CACM 1970);
4. sets `top` to the end of the copies and `limit` to the end of to-space, which becomes the current semispace.

**Forwarding.** When an object is copied, its map word in from-space is overwritten with the copy's tagged address plus
2. A map word is a tagged pointer (low two bits 01) and a Smi has its low 32 bits zero, so a word with low bits 11 is
recognizably a *forwarding address*, and evacuating a forwarded object returns the copy.

**Size and fields** come from generated code (principle 4): `SizeOf(o)` is the map's `instanceSize` or, for a
variable-sized class, the class's formula over its length field (`FixedArray`: 16 + 8·length; `SeqOneByteString`:
16 + length rounded up to 8; …); `VisitTaggedFields(o, visitor)` visits the class's tagged fields, its indexed tagged
fields, and for `JSObject` and subclasses every in-object slot up to `instanceSize`. Raw fields (a HeapNumber's value,
string characters, byte arrays, the i32 fields of maps and shared function infos) are never visited. rtq generates both
from each class declaration; a class whose layout changes changes its visitor in the same build.

**Growth.** The semispace size starts at 4 MiB. After a collection, when the copies fill more than half of to-space,
the next collection's to-space is a new region of twice the size, taken from the end of linear memory by
`memory.grow`, and both old regions are left unused (WebAssembly memory cannot shrink, and reusing them would need a
free-region list: open question 2). When `memory.grow` fails, the program aborts with CTK-JS-003's `out of memory`
message. Allocation itself is CTK-JS-003's: the inline fast path bumps `top` when the object fits below `limit`;
otherwise `AllocateRawSlow` collects and, if the request still does not fit, grows.

**Why copying** (alternatives in §6): it moves objects, which compacts the heap and keeps bump allocation; it touches
only live objects, so a collection at every allocation costs what is live; it needs no mark bits, free lists or
forwarding tables; and it is about two hundred lines of rtq. Its costs are memory (two semispaces) and copying large
long-lived objects at every collection, which a generational or mark-compact collector would avoid.

### 5.2 Roots

The **roots** are the tagged values outside the heap that the program can reach the heap from:

| Root | Where |
|---|---|
| tagged values live in compiled code across a call that may collect | the root stack (§5.3) |
| the arguments of calls in progress | the root stack (§5.3, CTK-JS-002's argument areas) |
| tagged globals | `pending_exception` (and any global a later ticket adds, listed in one table) |
| image objects that point into the heap | the dirty cards of the image (§5.4) |
| the roots region | never points into the heap: maps, oddballs, the empty string and array are immortal and immutable |

Pointers from the heap into the image or the roots are not followed: image objects are never freed.

### 5.3 The root stack and the precise mode of `gcroots`

**The root stack** is a region of linear memory, above the image and below the heap (1 MiB, open question 3), with a
global `root_sp` (global 4) and its limit (global 5). Every word in `[root_stack_base, root_sp)` is a tagged value or zero, so the collector
scans it as an array of roots, precisely, with no frame layouts to parse.

A function that holds tagged values across a collecting call reserves *n* words of it, *n* being the largest number of
tagged values live across any one of its collecting calls:

```
prologue:  base = global.get root_sp;  global.set root_sp, base + 8n
           (base + 8n > root_stack_limit: Abort("root stack overflow"))
each collecting call c with tagged values v₁…vₖ live across it:
           i64.store volatile base + 8i, vᵢ      (i = 0…k-1; words k…n-1 stored as 0)
           r = call …
           vᵢ' = i64.load volatile base + 8i     (and every use of vᵢ after c, on every path, uses vᵢ')
each ret:  global.set root_sp, base
```

Since CTK-JS-003's exceptions are ordinary returns, every way out of a function restores `root_sp`; a trap ends the
program and needs no unwinding.

*As built (phase A, 2026-12-08):* the prologue does not clear the area. Every collecting call writes all n words
(its k values, then zeros), and a collection happens only inside a collecting call, so no word of the area is read
before it is written; a `memory.fill` per call would buy nothing. The other ways out besides `ret` (`tail.call`,
`tail.call_indirect`, `exn.propagate`, which compiled JavaScript does not use) restore `root_sp` too.

**The pass.** `keepGcRoots` gains a precise mode in `packages/mid` (a toolkit package change, with its own tests):

```ts
keepGcRoots(ir, {
  mode: 'precise',
  /** the values that hold tagged values (default: the side table GC_ROOT, exported by packages/mid) */
  isRoot: (v: V) => boolean,
  /** the functions that may collect, by name; a call reaches one transitively (as today) */
  collectors: ['CollectGarbage'],
  /** the root stack by its globals; `overflow` names a function () → () called before the trap */
  rootStack: { sp: 4, limit: 5, overflow: 'RootStackOverflow' },
});
```

*As built (phase A):* `rootStack.limit` is a global index, and the overflow is a function the front end names (apps/js's
records the abort reason and reports it), followed by a trap the pass makes: the pass cannot build apps/js's `Abort`.
The set of roots is `isRoot`'s values **closed under block parameters and `select`**: a block parameter one of whose
incoming arguments is a root is a root, and so is a `select` of one. Front ends then mark only the values they make
(rtq's expressions, tjs's tagged values, function parameters); the block parameters mid's SSA builder makes for their
variables, and the joins of `Rt`'s labels, follow. Constants are never saved (they do not move, and are rematerialized).
A function parameter is a value like any other: a callee saves its own tagged parameters across its collecting calls.

What changes against the conservative mode:

| | conservative (today, CTK-024) | precise (this ticket) |
|---|---|---|
| values saved | every live `ptr`, `i32`, `i64` | only those `isRoot` accepts |
| where | a slot area in the frame (`frame.enter`, `stack.slot`) | the root stack |
| after the call | nothing | a volatile reload, and SSA repair: every use dominated by the call uses the reload; where paths with and without the reload meet, a block parameter (built with mid's `SsaBuilder`, treating each saved value as a variable defined at its definition and at each reload) |
| when it runs | last, after the optimizer | **first, right after lowering to mid and before the optimizer** |

Running first is what makes reloading safe against the optimizer. After the pass, no use after a collecting call
refers to a value defined before it: the reload is a new SSA value, so GVN cannot merge an address computed from the
old value with one computed from the new; volatile loads are neither forwarded from the volatile stores (`gvn.ts`
skips volatile accesses) nor hoisted (`licm.ts` likewise); and an inlined callee carries its own prologue, saves,
reloads and epilogue, so a caller's values saved around the original call stay on the root stack while the inlined
body runs. The one thing the pass cannot repair is an **untagged derived pointer** (an `i32` address computed from a
tagged value) live across a collecting call: after a move it points into from-space. The front ends never produce one
(rtq's checker forbids a `RawPtr` across an `allocates` call, the rtq document's open question answered here: yes, the
collector moves), and under `TK_CHECKS` the pass verifies it: any value live across a collecting call that is computed
from a root by `i32.wrap_i64`, `i32.add` or `i32.sub` and is not itself a root is an error naming the function and
value.

**The side table.** The tjs lowering marks every mid value that represents a tjs `tagged` value; the rtq lowering marks
every value of a tagged rtq type (the rtq document §7 planned this table). Library methods of `lib.ts` that return
tagged values mark them. The mark is a mid side table entry like `COLD` (CTK-038's design-doc/01 §2: side-table entries
are carried through clones and lowerings), read only by this pass.

**Arguments.** CTK-JS-002's calling convention passes arguments in a caller-allocated area. A callee may read that area
after a collection (to build a rest array or an `arguments` object, which allocate), so the area must be a root. This
design requires it to be **on the root stack**: the caller reserves the argument words in its own root-stack area and
the callee reads them there. If CTK-JS-002's area is a mid frame slot instead, the pass registers it by allocating it from
the root stack in its precise mode (§12, change 1).

### 5.4 The image: a card table and a write barrier

Image objects are mutable: the global object gains properties, built-in prototypes gain methods, transitions from image
maps lead to heap maps (CTK-JS-004), the string table's array is replaced when it grows. Their pointers into the heap are
roots, but scanning the whole image at every collection would make a collection cost the image's size, which the
stress mode cannot afford. The standard remedy is a **write barrier**: code run on every store of a tagged field that
records stores that may create a pointer from the image into the heap.

The image is divided into **cards** of 512 bytes; a byte array, the *card table* (outside the heap, one byte per card),
says which are dirty. `StoreTaggedField(o, offset, v)` (CTK-JS-004's macro) becomes:

```
store o + offset - 1, v
if (address(o) < image_end): card_table[(address(o) - image_start) >> 9] = 1
```

one comparison on stores into heap objects, which are the common case. The barrier does not test `v` (a Smi stored
into an image object dirties its card too; harmless).

At a collection, for each dirty card, every tagged field of every object that intersects the card is evacuated. The
image never changes shape after build, so the image builder emits a second table, the offset of the first object that
intersects each card, and the collector walks objects from there to the card's end. After the walk the card stays
dirty only if one of its fields still points into the heap.

Stores the barrier must see are those into objects that may be in the image: every store builtin goes through
`StoreTaggedField`; CTK-JS-003's inline stores into fresh objects (a closure's fields, a context's slots right after
allocation) do not need it, and the tjs op `store_field {barrier}` (the tjs document §4.3) records the difference.
The barrier is also the one a generational collector would need for old-to-young pointers, where the image plays the
old generation's part.

### 5.5 What may not happen during a collection

- **No raw pointer into the heap survives an allocation**, in rtq code or compiled code (§5.3).
- **Builtins that read a string's characters through a raw pointer do not allocate in between** (CTK-JS-006's
  regular-expression matcher reads the flattened subject this way and allocates its result only after matching).
- **No heap pointer is held by the host.** `console.log` builds its UTF-8 bytes in a scratch buffer outside the heap
  before `fd_write` (CTK-JS-003 §5.8).
- **Hash tables never hash an address.** CTK-JS-004 stores an object's identity hash in its `properties` field; CTK-JS-006's
  `Map` and `Set` use it.
- **HeapNumbers are immutable** (CTK-JS-004 §5.2), so copying one never splits an identity.

### 5.6 The heap verifier

`VerifyHeap()`, an rtq builtin, walks the roots region, the image and the current semispace object by object (by
`SizeOf`) and checks:

1. every object starts at an 8-byte boundary and its map word is a tagged pointer to a `Map` whose own map is the meta
   map;
2. every tagged field (by `VisitTaggedFields`) is a Smi or a pointer to the **start** of an object in the roots, the
   image or the current semispace (the walk first records object starts in a bitmap, one bit per 8 bytes);
3. no field points into from-space, and no word anywhere has the forwarding tag;
4. each class's invariants: CTK-JS-003's `VerifyString` and `VerifyDictionary`, CTK-JS-004's `VerifyObject`;
5. every image card holding a pointer into the heap is dirty;
6. every word of the root stack below `root_sp` is a Smi, zero, or a valid pointer by rule 2.

It runs before and after every collection when the module is built with `--verify-heap` (and always under
`TK_CHECKS=1`). After each collection the whole from-space is filled with a *zap* word, 0xFFFFFFF1 (a tagged pointer to
an address beyond linear memory's 1 GiB maximum), so that code still holding a pointer into from-space traps at its
first use instead of reading stale data.

### 5.7 The stress mode

`gc_interval` (global 3) is set at compile time (`--gc-interval N`; 0, the default, is off). When it is non-zero, every
allocation takes the slow path (`limit` is set to `top` after each allocation, so the inline fast path always fails),
and `AllocateRawSlow` counts allocations down from N, collecting when the count reaches zero. N = 1 is "a collection
forced at every allocation". The mode changes nothing else: the program's output must be the same.

What the stress mode catches: a tagged value not marked (stale after a move: reads the zap word and traps, or reads a
copied-over object), a missing reload, a derived pointer across a call, a store into the image without the barrier
(rule 5 of the verifier), a builtin that keeps a raw character pointer across an allocation, a class whose visitor
misses a field.

### 5.8 rtq and mid features used

rtq: the class declarations (sizes and visitors generated, a code generator this ticket adds to phase 3's layout
generator), `RawPtr` arithmetic inside the collector only, `memory.copy` for copying objects, `memory.fill` for zapping
and for clearing root-stack words, `memory.grow`. mid: volatile loads and stores, globals, the SSA builder, the side
table. No backend change.

### 5.9 As built (phases B to E, 2026-12-08)

What the code does where the sections above left a choice open, or where building it changed a detail. Files:
`apps/js/runtime/gc.rtq` (the algorithm), `apps/js/src/rtq/gc.ts` (layout, generated code, marks, the barrier, the root
pass), `packages/mid/src/opt/gcroots.ts` (the precise mode).

- **Where things are.** After the root stack, `finishGc` (at `RuntimeModule.finish`) lays out the card table (a byte per
  512 bytes of the image, `[LAYOUT.allocationStart, image end)`; the roots region below it is never written at run
  time), the first-object table (an i32 per card: the address of the last object starting at or before the card, a data
  segment computed from `Image.objects`), a 256-byte scratch area, then the two semispaces (4 MiB each by default). The
  runtime is lowered before the memory is laid out, so gc.rtq reads these addresses from a 32-byte **descriptor** at a
  fixed address in the free bytes after the roots (`gcDescriptor()`, 832 today), written as a data segment; it is zero
  in a module without a collector. The collector's mutable state is in globals 7 to 11: the current semispace and its
  end, the other semispace and its end, the stress mode's countdown.
- **Which modules collect.** A module with a root stack: whole programs (CTK-JS-003) and CTK-JS-002's program modules
  (mixed mode), which gain a 64 KiB root stack after their constants. The probes and rtq's tests have none; there
  `AllocateRawSlow` grows the one space at the end of memory, as before.
- **The allocator.** `Rt.allocate`'s fast path bumps `top` below `limit`; its cold path calls `AllocateRawSlow` (rtq),
  which counts the stress interval down, collects when the space is full, collects a second time when the first
  prepared a larger to-space, and aborts only if the request still does not fit. After a collection,
  `PrepareNextSpace` makes the next to-space at least the space's size, twice it when the copies fill more than half,
  and at least twice the live bytes plus the request (a large allocation); a to-space that small is a new region from
  `memory.grow`. A module whose memory cannot grow (mixed mode: 256 pages) keeps its two spaces.
- **Zapping** fills the old space with the byte 0xF1: each word is 0xF1F1F1F1F1F1F1F1, a tagged pointer (low bits 01)
  whose address is past the 1 GiB maximum, so a stale pointer traps at its first use (the design's 0xFFFFFFF1 as a
  `memory.fill` byte pattern).
- **The barrier** marks the card of the *field written*, not of the object (§5.4's pseudocode marked the object's
  card): the collector re-marks a card by the field's address when the field still points into the heap after
  evacuation, and the verifier's rule 5 checks the field's card, so all three agree on one address. The barrier is a
  function, `WriteBarrier(slot)`, which the rtq lowering calls after every store of a tagged field or element into an
  existing object (rtq's `o.f = v` and `a.objects[i] = v`); the stores that initialize a new object (`new`) have none.
  mid's inliner takes it into its callers.
- **New objects.** rtq's `new` of a class with tagged indexed elements (FixedArray, Context) fills the elements with Smi
  zero: the space it allocates from may have been zapped, and a collection between the `new` and the stores that
  initialize the elements would otherwise visit the zap words.
- **The root pass** runs on every module with a root stack in `compileWhole` and `lowerProgram`, before
  `removeDeadFunctions` and the optimizer (`keepRoots` in gc.ts); `CollectGarbage` is its collector, kept out of the
  inliner's reach. A boundary entry of mixed mode no longer resets `root_sp` itself (the pass's reservation comes first
  in the same function); the tier calls `#reset-roots` after a trap instead.
- **The verifier** records object starts in two bitmaps written into the free semispace (one for addresses below the
  image's end, one for the current space), walks the roots region by a generated list of root addresses, and checks
  rules 1, 2, 3, 5 and 6 (and the pending exception). Rule 4 (class invariants, added when CTK-JS-003's PR #46 merged)
  is a last walk, once rules 1 to 3 hold for every object, since invariants follow fields: `VerifyInvariants(o)` calls
  CTK-JS-003's `VerifyString` on a string and `VerifyDictionary` on a receiver's properties (CTK-JS-004's
  `VerifyObject` joins there). The verifier walks fields with the same generated visitors as the collector, so a class
  whose visitor misses a field is caught by the zap (its first use traps under stress), not by rules 2 and 3; rule 4
  sees it only where an invariant reads the field (a cons string's length is its halves'; test: gc.test.ts).
- **Stopping inside the collector.** CTK-JS-003's `ReportAbort` allocated when this was built (it built a string and a
  ByteArray), which a collection must not do; since PR #46 it writes image strings through `WriteRaw` and allocates
  nothing, but says only the reason, so the collector keeps its own messages, which carry numbers. The collector's aborts (a broken heap: reason 7; memory exhausted: reason 1) set `abort`
  and trap, after writing their message to standard error from image strings and digits gathered in the scratch area
  (`RawMessage`, only in modules with an image and WASI output).
- **The tagging.** The collector reads every tagged field as a 64-bit word: it supports the runtime's i64 tagging
  (heap.ts `TAGGING`) only. The i32 tagging still lowers gc.rtq (rtq's tests compile the runtime under both) and never
  collects.
- **Options.** `compileWhole(module, { gc })`, `lowerProgram(module, { gc })`, `compileProgram(module, { gc })` take
  `{ interval, verify, semispace }`; the CLI's `run` takes `--gc-interval N` and `--verify-heap`, with `--compiled`
  (mixed) or `--whole` (the program compiled whole, `--engine mid|wasm|native`). `verify` defaults to on under
  `TK_CHECKS`.

## 6. Alternatives considered

| Decision | Alternative | Why not |
|---|---|---|
| Cheney copying, two semispaces | mark-compact (Lisp 2: mark, compute forwarding addresses, update, slide) | three passes over the heap, mark bits and a forwarding field or table; no memory overhead and order-preserving, which do not matter yet |
| — | mark-sweep, non-moving, with free lists | no root updates needed, so `gcroots` could stay as it is; but allocation needs free lists (no bump pointer for the inline fast path), the heap fragments, and the next steps (generational collection, the optimizing tier's allocation folding) assume a moving young generation |
| — | generational (a copying young generation, a mark-compact old one) | the write barrier and card table of §5.4 are its first half; the second collector is a separate project, worth it when timing returns (CTK-JS-007 and after) |
| — | Bartlett's mostly-copying collector, conservative for the native stack | Wasm cannot scan its stack at all, so it does not remove the need for precise roots on Wasm; two mechanisms instead of one |
| A root stack | the frames' slot areas linked into a chain (LLVM's shadow-stack GC) | the same information with a header per frame to parse; the root stack is an array |
| — | stack maps from the native backends | none of the backends emits them; Wasm has no equivalent |
| `gcroots` before the optimizer, with reloads | after the optimizer, as today | the optimizer may extend the live range of derived pointers across calls (LICM, GVN), which a reload after the fact cannot repair |
| Card marking for the image | a store buffer of slot addresses | repeated stores to one slot (a counter in a global) fill a store buffer; a card is marked once |
| — | scanning the whole mutable image at each collection | a collection would cost the image's size, and the stress mode one such scan per allocation |

## 7. Invariants and tests

1. **The pass, in `packages/mid`** (`test/gcroots-precise.test.ts`): a mid program with a mock moving collector (a
   function that adds a constant to every word of the root stack and "moves" the objects of a toy heap accordingly)
   computes the right result with the precise pass and the wrong one without it, on mid's interpreter, Wasm and
   native code — the shape of apps/c's `gcroots.test.ts`, whose list program prints "roots missed" without the pass.
   Also: the SSA repair at a merge (a value reloaded on one path only), a value live across two calls, an inlined
   callee, and the derived-pointer check rejecting a crafted function.
   *As built:* on mid's interpreter (with and after `optimizeMid`); packages/mid cannot reach the backends, which
   depend on it, so Wasm and native code are covered by apps/js's stress runs of whole programs (§7.4), which run the
   pass's output on both. The guide of `packages/toolkit` has no section on mid's passes; `keepGcRoots` is documented
   by its module header (`packages/mid/src/opt/gcroots.ts`), which describes both modes.
2. **The verifier** catches each of six deliberately broken heaps (a dangling field, a forwarding word, a clean card
   with a heap pointer, a root-stack word that is not a valid pointer, a class with a missing visitor field, a string
   that breaks CTK-JS-003's invariant).
3. **The collector against the host**: an rtq test builds random object graphs (strings, cons strings, arrays,
   dictionaries, maps with transitions, image objects pointing into the heap) through `HeapView`, collects, and
   compares the reachable graph before and after (same shape, same values), with unreachable objects gone.
4. **Every compiled program under stress**: each program of the done-when list built with `--gc-interval 1
   --verify-heap` prints exactly its node output.
5. **apps/js's tests in both modes**, and `npm run gate -- test --base …` while working (a `checkpoint --base …` at the milestone); the stress runs become a column of the corpus
   suite and of CTK-JS-001's ladder suite, so that later tickets keep them green.

## 8. Phases, in build order

- **A. The precise pass.** `keepGcRoots({ mode: 'precise' })` in `packages/mid` with the root stack, reloads, SSA
  repair and the derived-pointer check; its tests (§7.1). The guide's section on `keepGcRoots` changes in the same
  commit (AGENTS.md: a changed public function changes the guide).
- **B. Marks.** The tjs and rtq lowerings mark tagged values; apps/js runs the pass (with no collector yet, it only
  costs stores and loads, and every program still prints the same).
- **C. Generated sizes and visitors; the verifier; zapping.** Run the verifier at the end of every corpus program under
  `TK_CHECKS` before any collector exists, which checks the generated visitors against the heap CTK-JS-003 and CTK-JS-004
  build.
- **D. The collector.** Semispaces, evacuation, scanning, growth; the card table, the image builder's first-object
  table, `StoreTaggedField`'s barrier; `pending_exception` as a root.
- **E. Stress.** `--gc-interval`, then every compiled program under `--gc-interval 1 --verify-heap`; each failure is a
  missing mark, barrier or reload, fixed where it is.

## 9. Done when

The index says: every compiled program gives node's output with a collection forced at every allocation. Made
concrete, at the time this ticket lands:

- Every corpus program that CTK-JS-003 and CTK-JS-004 compile whole (twenty-one; CTK-JS-004 §9) prints its node output built
  with `--gc-interval 1 --verify-heap`, on mid's interpreter, Wasm under node and native x86-64 (AArch64 in the gate).
- fast-deep-equal from CTK-JS-001's ladder, and every other ladder package that compiles at that time, does the same on
  Wasm and natively, and on mid's interpreter with the ladder suite's collection interval (an operational setting of
  the suite: mid's interpreter is the slowest engine, and the gate runs it with `--engines` only when asked, AGENTS.md).
- The stress column is part of the corpus and ladder gate suites, so CTK-JS-006's and CTK-JS-007's programs are held to it.
- The precise pass's tests pass in `packages/mid` in both modes, with `test:dist` and `test:quickjs` as the toolkit's
  rules require if any of it is in `packages/toolkit` (it is not planned to be).
- apps/js's tests pass in both modes; `npm run gate -- checkpoint --base <the commit the branch started from>` passes at the ticket's milestone (`npm run gate -- test --base …` while working, AGENTS.md), and the coordinator's `npm run gate -- pr` on the pull request's final tree.

## 10. Open questions

1. **The string table.** CTK-JS-003's string table of internalized strings is strong, so internalized strings are never
   freed. Making it weak (entries whose string was not reached by any other path are cleared after the scan) needs an
   ephemeral pass after Cheney's scan. Decided when a ladder package shows growth; until then, strong.
2. **Reusing abandoned semispaces** after growth: a free-region list in place of always taking new memory. Matters for
   long-running programs with a growing heap; not for the corpus or ladder.
3. **The root stack's size** (1 MiB here, 131,072 words) bounds recursion depth times live tagged values per frame. A
   deep recursion (React renders recursively) may need more; overflow aborts with a message, so the limit shows itself.
4. **Large objects** (long strings, big arrays) are copied at every collection. A large-object space (allocated
   separately, never moved, marked) is the usual remedy, worth it with timing.
5. **Weak references** (`WeakMap`, `WeakRef`, `FinalizationRegistry`) are not needed by the ladder (the census found
   none called); they need an ephemeron pass when they come.
6. **The roots region and the image are never collected.** A program that drops a built-in (`delete globalThis.Map`)
   keeps it alive; harmless.

## 11. What this ticket hands to the next ones

- To **CTK-JS-006**: the rules of §5.5 (no raw pointer across allocation, identity hashes, the matcher's no-allocation
  window), and the stress column every new builtin must pass.
- To **CTK-JS-007**: a moving heap under which inline-cache data (maps in feedback vectors) is updated like any other
  field — feedback vectors are ordinary heap or image objects with tagged fields; the write barrier, which every IC
  store of a map into an image-resident feedback vector must go through; and the root stack, whose cost per call is
  part of what timing will measure.

## 12. Changes proposed to the architecture

1. **CTK-JS-002's argument areas on the root stack.** The architecture (§3.3) puts the arguments "in a caller-allocated
   area of mid's frame". For a moving collector that area must be a root (§5.3). Proposed: it is allocated on the root
   stack. If CTK-JS-002 has already built it in a frame slot, this ticket moves it; the calling convention's signature
   does not change, only where the area is.
2. **One root mechanism on every target.** The brief and the architecture speak of roots "on Wasm (shadow stack) and
   native (mid's gcroots)"; the design uses the same mechanism, the precise `gcroots` over a root stack, on both,
   because mid's frames are in linear memory everywhere and no backend emits stack maps (§3).
3. **`gcroots` runs before the optimizer in precise mode**, against its current documentation ("Run it last"), for the
   reason in §5.3. The conservative mode keeps running last.
4. **rtq's open question "does the collector move objects?" is answered yes**, so rtq's checker must forbid `RawPtr`
   values live across `allocates` calls (the rtq document §11).
