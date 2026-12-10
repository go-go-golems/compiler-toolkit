---
Title: Unboxed doubles in object fields and array elements, and string fast paths
Ticket: CTK-JS-015
Status: active
Topics:
    - compiler
    - javascript
    - performance
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - apps/js/runtime/maps.rtq
    - apps/js/runtime/elements.rtq
    - apps/js/runtime/ics.rtq
    - apps/js/runtime/strings.rtq
    - apps/js/runtime/strmethods.rtq
    - apps/js/runtime/conversions.rtq
    - apps/js/runtime/generic.rtq
    - apps/js/runtime/gc.rtq
    - apps/js/src/ics.ts
    - apps/js/src/whole.ts
    - apps/js/src/rtq/gc.ts
    - apps/js/src/builtins.ts
ExternalSources: []
Summary: "The design for CTK-JS-015, before any code: double fields as object-owned HeapNumber boxes written in place (V8 12.4's representation), generalized in place, with inline-cache entries cleared on generalization; V8's six fast elements kinds with a FixedDoubleArray and the hole NaN; calls of known built-ins made direct (Math.sqrt, String.fromCharCode, String, Number, parseInt, String.prototype's search methods); one-byte search loops; string + without GenericAdd's slow path and a flatten that copies leaves; number-to-string without hardware division. Evidence from our compiled code and from V8 (trace-repl), seven phases with estimated effects, and the questions for the user."
LastUpdated: 2026-12-10T12:00:00-05:00
WhatFor: "Deciding and then building CTK-JS-015."
WhenToUse: "Before changing apps/js's field or elements representation, its string search, concatenation or number-to-string, or its calls of built-ins."
---

# Unboxed doubles in object fields and array elements, and string fast paths

## How to read this document

§1 says what the ticket is for. §2 is the evidence: what our compiled code does today in each target kernel, what V8
does, and where the time goes. §3 to §6 are the four designs (field representations, elements kinds, calls of
built-ins, strings), each with its decision and the alternatives considered. §7 gives the invariants and the tests, §8
the phases in build order with estimated effects, §9 what reaches outside apps/js, §10 the risks and the questions for
the user. Decisions are numbered D1 to D9 and collected in §10.2.

Every measured fact names the command that produced it; the commands and their outputs are in the diary
(`log/01-diary.md`) and in `sources/`. Numbers marked *estimate* are not measurements.

## 1. Purpose

CTK-JS-007's after-timing on uu (`ttmp/2026/12/08/CTK-JS-007--…/sources/timing/ctk-js-007-uu-after.md`, run time)
left these kernels furthest from V8:

| kernel | ours-pgo ÷ node | ours-pgo per unit | node per unit | the unit |
|---|---:|---:|---:|---|
| sched | 17.71 | 154 ns | 8.7 ns | one scheduler step |
| nbody | 16.11 | 1601 ns | 99 ns | one time step of five bodies |
| strbuild | 6.69 | 19.9 µs | 3.0 µs | a 200-character string built and hashed |
| strsearch | 4.81 | 13.3 µs | 2.8 µs | a slice, then indexOf, includes, startsWith, lastIndexOf |
| arrays | 3.63 | 30.0 µs | 8.3 µs | a sieve of 1000 and prefix sums over 1000 doubles |
| numstr | 2.89 | 1.11 µs | 383 ns | an integer and a double to strings and back |

(Per unit: the table's run time divided by the kernel's n in `tools/bench-js/js.ts`.)

The request: unboxed doubles in object fields and array elements (CTK-JS-012's decision D5, deferred by CTK-JS-007
§5.9 to a ticket of its own), and string fast paths. The build follows once the user approves this design.

Two findings change the request's premises, and the design follows the evidence:

- **sched allocates nothing per step** (§2.1). Its gap is calls: a polymorphic `t.run(this)` through `CallFunction`
  and five JavaScript calls per step. This ticket does not address it (Q7).
- **Concatenation already makes cons strings** (`runtime/strings.rtq:141`, with V8's `ConsString::kMinLength` of 13),
  and number-to-string is already Ryu (`runtime/conversions.rtq:1-5`). The costs of strbuild and numstr are elsewhere:
  - calls of built-ins through `CallFunction`;
  - GenericAdd's slow path for strings;
  - a flatten that recurses per node and dispatches per character;
  - 64-bit hardware divisions in the digit loops (§2.4, §2.5).

## 2. Evidence

### 2.1 Allocation per unit

`scripts/01-alloc-count.ts` measures the bytes a kernel allocates:

- it compiles the kernel whole, as `run --whole` does, with the collector on;
- it exports the bump pointer and runs the program as Wasm with a 768 MiB semispace, so nothing collects;
- it prints the bytes allocated.

Each kernel ran at N = 100 and at N = 200, with and without a profile from a training run at N = 100. The difference
over 100 units is the allocation per unit (`sources/01-alloc-counts.txt`):

| kernel | bytes per unit, no profile | bytes per unit, profile | in 16-byte HeapNumbers (profile) |
|---|---:|---:|---:|
| nbody | 2240 | 1520 | 95 |
| arrays | 19 992 | 15 992 | 999.5 |
| strbuild | 12 562 | 6528 | (cons strings, §2.4) |
| numstr | 90.2 | 90.2 | (three strings and a double, §2.5) |
| strsearch | 48 | 48 | (two short strings, §2.5) |
| sched | 0 | 0 | — |

nbody's 95 HeapNumbers per step:

- 75 are doubles stored into fields: 10 pairs × 6 velocity stores, plus 5 bodies × 3 position stores (CTK-JS-007
  §5.9's count);
- 20 come from `Math.sqrt(d2)`, 2 per pair: `d2` is boxed to be passed through `CallFunction`, and the result is a
  new HeapNumber (§2.2).

arrays' 999.5 are the non-integral doubles stored into `xs` (an integral one is a Smi).

### 2.2 nbody

**Ours.** The training profile (`npm run js -- profile nbody.js`) narrows every field load to `number`
(`load get_named .x on m10 … -> smi|heapnumber`) and every arithmetic result to a double. The optimized mid of
`advance#direct` is in `sources/03-ours-excerpts.txt` (`npm run js -- mid nbody.js advance --whole -O --profile …`).
A store such as `a.vx -= dx * b.mass * mag` does three things:

1. `float64_to_tagged` of the f64 result: an int32 test, then a 16-byte bump allocation. The allocation is `global.get`
   of top, a compare with the limit, and `AllocateRawSlow` on the cold path. Then the HeapNumber map (89) and the
   value are stored.
2. The store IC (`src/ics.ts:132`): a Smi test, a map load, a compare with the entry's map, a handler load and decode,
   the store of the pointer, and `call WriteBarrier` (still a call in the optimized mid).
3. A field load is the load IC followed by `untag_float64`: a Smi test, a HeapNumber map test, `f64.load`.

`Math.sqrt(d2)` boxes `d2`, pushes it on the root stack and calls `CallFunction`. The result is a new HeapNumber. The
profile names the target (`call Math.sqrt x1000 -> heapnumber`), but nothing turns a known built-in into a direct
call.

**V8.** `scripts/02-v8-evidence.sh` captures the kernels with trace-repl under node 22.23.5
(`sources/02-v8-evidence.txt`). TurboFan compiled `advance`. Its graph after `V8.TFEarlyOptimization` has `75
LoadField, 38 Float64Mul, 18 StoreField, 16 Float64Add, 12 Float64Sub, 6 CheckMaps, 2 Float64Sqrt` and no `Allocate`.

- Each double field load is two loads: `LoadField[+24]` (the field's HeapNumber box), then `LoadField[+8]` (its
  value).
- Each store is `LoadField[+off]`, then `StoreField[+8]`: the new value is written into the existing box.

The map log shows how the fields became doubles:

1. Body's first object (the sun, all fields `0`) made a chain of seven maps with Smi fields.
2. The second object's `this.x = 4.84` deprecated all seven maps (`Deprecate@2` × 7), and V8 built a new chain of
   seven.
3. `CheckMaps[TryMigrateInstance, …]` in `advance` migrates the sun's object, still on a deprecated map, when the
   object is first touched.

V8's sources at 12.4.254.21 say the same (fetched; quotes in the diary):

- `flag-definitions.h:849` has `unbox_double_arrays` and no `unbox_double_fields`: double fields are not unboxed in
  the object.
- `src/ic/accessor-assembler.cc` has three relevant paths:
  - a store into an existing double field does `StoreHeapNumberValue(heap_number, double_value)` on the box loaded from
    the field;
  - a transitioning store that adds a double field does `AllocateHeapNumberWithValue(double_value)` first;
  - the load IC reads the box's value and returns `AllocateHeapNumberWithValue(…)`, a copy.
- `src/objects/property-details.h`, `Representation::MightCauseMapDeprecation`: "Boxed double to tagged transition is
  always done in-place", and "None to double and smi to double representation changes require deprecation, because
  doubles might require box allocation".

**Where the time goes (ours).**

- 95 allocations per step at about 8 ns each are about 760 ns of the step's 1601 ns. (8 ns is CTK-JS-007 §3.2's
  measured cost of a HeapNumber with the 16 MiB heap, on the laptop.)
- Each allocation also saves the values live across its cold `AllocateRawSlow` call to the root stack.
- The rest is IC compares and handler decoding on every access, and the `WriteBarrier` calls. V8 has 6 `CheckMaps`
  in all of `advance`.

### 2.3 arrays

**Ours.**

- `sums` stores `(i + r) * 0.5` and the prefix sums into `xs`. Every non-integral result is boxed before the keyed
  store (`src/ics.ts:235`), which stores a tagged value and calls `WriteBarrier`: 999.5 HeapNumbers per unit.
- `sieve`'s stores of `0` and `1` also call `WriteBarrier`, although a Smi is never a pointer.
- Our arrays have three elements kinds, packed, holey and dictionary (`src/rtq/heap.ts:101`), all of them tagged.

**V8.**

- TurboFan's `sieve` has `LoadElement` and `StoreElement[…, kRepTaggedSigned|kTypeInt32, NoWriteBarrier]`: Smi
  elements, with no barrier.
- `sums` has `LoadElement` and `StoreElement[…, kRepFloat64|kTypeNumber, NoWriteBarrier]`: double elements, the f64
  itself in the array. It has no `Allocate`.
- The keyed slots' feedback is monomorphic.

### 2.4 strbuild

**Ours.** Per character, `build` does a global load IC (`String`), a load IC (`fromCharCode`), int32 arithmetic,
`CallFunction(String.fromCharCode)` with the argument on the root stack, and `GenericAdd(s, c)`
(`sources/03-ours-excerpts.txt`: `build#direct` calls GenericAdd and CallFunction).

- GenericAdd's string case is its deferred slow label (`runtime/generic.rtq:133`): `ToPrimitive` of both operands, two
  `ToString` calls, then `StringAdd`. From the 13th character on, `StringAdd` allocates a 32-byte `ConsOneByteString`.
- The 6528 bytes per string (§2.1) are exactly that: 188 cons strings, twelve short sequential copies and the flat
  copy.
- `hash` flattens the string once (`Flatten`, `runtime/strings.rtq:106`). `WriteToFlat` recurses on the shorter half,
  which here is a one-character leaf, so a left-deep chain of 188 nodes costs 188 calls.
- It copies each character through `SeqSetChar(SeqCharAt(…))`: two typeswitches per character
  (`runtime/strings.rtq:66`).

**V8.** TurboFan's `build` has `StringFromSingleCharCode` and `StringConcat` (two each, because the loop is peeled),
and `Int32MulHigh` for `% 26` (a division by a constant done by multiplication). It makes no call.

### 2.5 strsearch and numstr

**strsearch, ours.** `FlatIndexOf` (`runtime/strmethods.rtq:19`) compares character by character with `SeqCharAt`,
which is a typeswitch on each string's map at every character.

- Its x86-64 inner loop reloads both maps and both instance types for every character compared: about 25
  instructions per position (`npm run js -- asm strsearch.js StringPrototypeIndexOf --whole`,
  `sources/03-ours-excerpts.txt`).
- A unit scans about 6000 positions: indexOf finds the slice at `r % 3900`, and `includes` of `w + 'q'` scans all
  4000.
- Each of the six method calls goes through `CallFunction`.

**strsearch, V8.**

- At N = 2500, `run` never left the interpreter (its tier events end at `run first-execution`): the time is in V8's
  builtins. node and node-sparkplug take the same time on uu (276 and 285 ms).
- `src/strings/string-search.h` at 12.4 picks a search by pattern length:
  - a one-character pattern uses `memchr`;
  - a pattern shorter than `kBMMinPatternLength` (7) uses a linear search, which finds the first character with
    `memchr` and compares the rest;
  - a longer pattern starts linear, then switches to Boyer-Moore-Horspool and then Boyer-Moore when a `badness`
    counter says the linear search is losing.

**numstr, ours.**

- Per unit there are three calls through `CallFunction` (`String(i * 37)`, `parseInt(a, 10)`, `Number(b)`), and
  `GenericAdd('', i / 8)` goes through its slow label.
- Number-to-string is Ryu (`runtime/conversions.rtq:121`). Its digit removal divides 64-bit values by 10 three to
  six times per removed digit (`conversions.rtq:206-240`). `WriteDecimalDigits` divides once and takes a remainder
  once per digit.
- mid strength-reduces division only by powers of two (`packages/mid/src/opt/simplify.ts:433-450`), so these are
  hardware divisions. The x86-64 of `Float64ToString` has 37 `div` instructions, that of `Int32ToString` 2
  (`npm run js -- asm numstr.js F --whole`).

**numstr, V8.** TurboFan's `run` has one `NumberToString` node and one `StringToNumber` node (the calls of `String`
and `Number`, lowered), and `digits` inlined with `StringCharCodeAt`. V8's `DoubleToCString`
(`src/numbers/conversions.cc`) takes an int32 fast path, else calls `DoubleToAscii(…, DTOA_SHORTEST, …)`, which tries
`FastDtoa` and falls back to `BignumDtoa` (`src/base/numbers/dtoa.cc`).

### 2.6 What follows

| kernel | cost to remove | where |
|---|---|---|
| nbody | 75 allocations per step for field stores | §3, double fields |
| nbody | `Math.sqrt` through `CallFunction`, 20 allocations per step | §5, known built-ins |
| arrays | 999.5 allocations per unit; barriers on Smi stores | §4, elements kinds |
| strbuild | `CallFunction(String.fromCharCode)` and GenericAdd's slow path per character; a flatten by calls with per-character dispatch | §5, §6.2 |
| strsearch | a typeswitch per character; six calls through `CallFunction` per unit | §6.1, §5 |
| numstr | three built-ins through `CallFunction`; GenericAdd's slow path; hardware divisions | §5, §6.2, §6.3 |

## 3. Field representations

### 3.1 Today

- A map's descriptor array lists `(key, details, value)` triples (`runtime/maps.rtq:5-10`). The details hold the
  attributes (bits 0-2), the kind (bit 3), the location (bit 4) and the field index (bits 8-23).
- A field is a tagged word, in-object or in the PropertyArray (`LoadField`, `StoreField`, `maps.rtq:128-146`).
- A double stored into a field is a HeapNumber, immutable and shareable.
- The collector visits every in-object word of a JSObject, up to its map's `instanceSize`, as tagged
  (`src/rtq/gc.ts:343`).

### 3.2 Design: a double field is a slot that owns its box

**Representations.** There are two, in a new details bit 5 (`DOUBLE`, value 32):

- **Tagged** (bit clear): the slot holds any value, as today.
- **Double** (bit set): the slot holds a Smi, or a HeapNumber that no other reference reaches (an *owned box*).

There is no Smi representation and no None representation.

- A field gets its representation when it is added (`AddDataProperty`, `maps.rtq:278`, and the IC's additions):
  Double when the first value is a number, Tagged otherwise.
- Image maps' fields are Tagged: the image builder makes no Double field.

**Stores** into a Double field go through one macro, `StoreDoubleField`, used by `StoreField` and the IC handlers:

```text
store a number v into a Double slot:
  the slot holds a box b        → b.value = Float64(v)               (in place: no allocation, no barrier)
  the slot holds a Smi, v a Smi → slot = v
  the slot holds a Smi, v not   → slot = new HeapNumber(Float64(v))  (a fresh box, never v itself)
store a non-number into a Double slot:
  generalize the field to Tagged (§3.3), then store as Tagged
```

A Smi stored into a slot that holds a box is written into the box, so a field that alternates keeps its box.

**Loads** from a Double slot never hand out the box:

- a Smi is the value;
- a box is read. Where the value is needed tagged, the load returns `Float64ToNumber(b.value)`: a Smi when the value
  is one, else a **new** HeapNumber (the copy V8's load IC makes, §2.2). Where it is needed as a double, the load
  returns the f64 itself.

**The invariant.** A box is reached only from its slot. This holds as long as every read of a field goes through these
loads. The reads today are few:

- `LoadField` (`maps.rtq:128`), `objects.rtq:350`, and the IC handlers (`runtime/ics.rtq:229`, `src/ics.ts:51`).
- Normalization to dictionary mode moves the box into the dictionary. That is safe: the object loses the slot, and a
  dictionary value is never written in place.
- Literals do not clone boilerplate fields: `runtime/js.rtq:161` defines properties one by one.
- No runtime path copies an object's words wholesale.

**Why the slot may hold a Smi.** It makes the change from "only Smis so far" to "a double" happen in place.

- The slot needs no box until a non-Smi number arrives, so a field of integers never allocates one.
- V8 has a Smi representation and deprecates the map on Smi → Double: in nbody, seven maps are deprecated and objects
  migrated on access (§2.2).
- Here the same change is one store that allocates one box. No map changes.

### 3.3 Generalization: Double → Tagged, in place

The only representation change is Double → Tagged. It happens when a non-number is stored into a Double field, or when
the field is reconfigured (its attributes or its kind change). Existing objects do not change: a Smi or a box is a
valid Tagged value. Two things change:

1. **Every map that has the field.** The double bit is cleared in the descriptor arrays of:
   - the field's owner, the map that added it, found by following the back pointers (V8's `FindFieldOwner`);
   - every map reachable from the owner by transitions, elements-kind transitions included;
   - the receiver's own map, for prototype maps, which have no back pointer (`maps.rtq:241`).
2. **The inline caches.** Every entry whose handler has the double bit (§3.4) is cleared, by a scan of the program's
   feedback vector. The vector is one image FixedArray; its address goes into a new RuntimeState slot. A cleared entry
   misses once and is refilled with a Tagged handler.

After step 1, the boxes left in slots are ordinary immutable HeapNumbers: Tagged loads hand them out, and Tagged stores
replace them. Nothing writes into them again: every runtime writer checks the double bit, and every IC entry that could
was cleared in step 2.

Generalization is rare: it happens when a numeric field later holds `null`, a string or an object. It costs a walk of
the field's transition subtree and a scan of the vector.

### 3.4 Inline caches and the guarded code

**Handler bit 32, double** (`runtime/ics.rtq`, `src/ics.ts:20`), means the entry's field is Double.

- `UpdateLoadIC` and the store miss handler set it from the descriptor.
- An addition's entry has it when the target map's new field is Double.

**Loads** (`lowerNamedLoad`, `src/ics.ts:51`) get a result representation, `named_load {rep}`:

| rep | own Tagged field | own or holder Double field | miss |
|---|---|---|---|
| `tagged` (no profile, or a result not narrowed) | the slot | a Smi: the slot; a box: `Float64ToNumber(value)` (may allocate) | `LoadICMiss` |
| `float64` (the profile narrowed the result to `number`) | the slot, then `untag_float64`; if it fails, bail out after the op with the tagged result (CTK-JS-012 §5.9) | a Smi: converted; a box: `f64.load` at offset 7 | `LoadICMiss`, then `untag_float64` as for a Tagged field |

The `float64` path keeps nbody's loads free of allocation and of the HeapNumber map test, because the entry guarantees
that the slot holds a Smi or a box. The miss handler's own hit test (`LoadICHit`, `ics.rtq:229`) copies, as in the
`tagged` row.

**Stores** (`lowerNamedStore`, `src/ics.ts:132`) take the value in its representation, `named_store {vrep}`
(`tagged` or `float64`):

| entry | value `float64` | value `tagged` |
|---|---|---|
| own Tagged field | box it (`float64_to_tagged`, on this path only), store, barrier | as today |
| own Double field, slot holds a box | `f64.store` into the box | a Smi or a HeapNumber: its f64 into the box; else miss |
| own Double field, slot holds a Smi | int32-valued and not -0: store the Smi; else miss (the handler allocates the box) | a Smi: store; else miss |
| addition, new field Double | int32-valued and not -0: the Smi; else a fresh box allocated inline, then the map, then the slot | a Smi: store; a HeapNumber: a fresh box with its value; else miss |

- Allocation comes before the map store, as V8 orders it ("Allocate mutable heap number before extending properties
  backing store", `accessor-assembler.cc`). If the allocation collects, the object is still a valid object of its old
  map.
- A store into a box needs no write barrier, because an f64 is not a pointer.
- It needs no epoch compare either: generalization clears the entry instead (§3.3).

**What the profile decides** (`accessPlan`, `src/whole.ts:178`) is unchanged, except that the kinds mask gains
`double`:

- a load site whose profile saw HeapNumber results inlines the double paths;
- a store site whose stored value is `float64` in T1 inlines them;
- without a profile, every site inlines them.

The profile format does not change.

**tjs.** `named_load` and `keyed_load` gain a result representation; `named_store` and `keyed_store` gain a value
representation (`src/tjs.ts:298-305`). `speculateWhole` sets them from T1:

- a narrowed load's guard moves inside the load's lowering;
- a narrowed value is passed unboxed to the store, and boxed only on the paths that need a tagged value (CTK-JS-012
  §5.7's box sinking, applied to stores).

### 3.5 The collector and the heap verifier

**Collector.** Nothing changes.

- A box is an ordinary HeapNumber, and the visitor still treats every in-object word as tagged.
- A copying collection preserves the reference graph, so a box stays reached from one slot.
- An address derived from a slot (the box, then its value) is used at once by a load or a store, with no call in
  between, so CTK-JS-005's derived-pointer rule holds.

**Verifier** (`runtime/gc.rtq`, `maps.rtq:420`, `maps.rtq:476`). Under `--verify-heap` and `TK_CHECKS` it checks:

- `VerifyMap`: the double bit is only on field descriptors, and a map with a back pointer has its parent's
  representation for every descriptor it inherits (generalization is complete).
- `VerifyObject`: every Double slot of a fast-mode object holds a Smi or a HeapNumber.
- A new rule, **one reference per box**:
  - a first pass marks every box (a HeapNumber in a Double slot) in a bitmap;
  - a second pass counts references to marked objects over every tagged slot of the heap, the image, the root stack
    and the pending exception;
  - a second reference to a box fails.

  This is the invariant §3.2 depends on, and the one a missed copy breaks. It costs two passes over the heap, in
  verify mode only.

### 3.6 Alternatives considered

| alternative | why not |
|---|---|
| **Raw f64 in the object** (V8 before 2020): the double in the slot, and a layout bitmap per map that tells the collector which words are raw | Double → Tagged can no longer happen in place, because a raw f64 is not a tagged value. Every object of the map must be rewritten, which needs deprecated maps and lazy migration on every access path (V8's `TryMigrateInstance`). The visitor of every JSObject reads the bitmap. It saves one dependent load per access. V8 12.4 itself keeps boxes (`unbox_double_fields` is gone). |
| **Doubles in a separate raw area of the object** (tagged words, then raw words, with the map giving the split) | the same migration problem on Double → Tagged, and field indices no longer follow addition order |
| **V8's representations (None, Smi, Double, HeapObject, Tagged) with map deprecation** | deprecation and migration exist only for Smi → Double, and §3.2's slot that may hold a Smi makes that change in place |
| **A map-epoch bump on generalization, checked by double store handlers** (the request's suggestion) | an epoch load and compare on every double store; the scan of §3.3 costs nothing on the hot path and happens only on generalization |
| **Loads hand out the box when the value is used at once** ("borrowed" boxes, to avoid the copy in code without a profile) | a generic operation that reads the box may first run JavaScript (`valueOf` of its other operand) that writes the field in place, and then read the new value. Q2 measures what the copy costs instead. |

### 3.7 As built (phase 1)

The build changed four things in this section's design; the principles stand.

- **No new tjs attributes.** `named_load {rep}` and `named_store {vrep}` (§3.4) would make the load's guard part of the
  load: a narrowed load's bailout state takes the op's own tagged value, so the state and the op would refer to each
  other. Instead `whole.ts`'s mid lowering fuses what speculateWhole already makes:
  - a `named_load` followed by its `untag_float64` guard (with only the guard's `bailout_state` between them) is lowered
    as one: a Double entry's word goes to the f64 join directly (a Smi converted, a box read at offset 7), every other
    path gives its tagged value to the guard as before (`lowerNamedLoad(…, float64)`, `src/ics.ts`);
  - a `float64_to_tagged` whose every use is a `named_store`'s value is not lowered; the store takes the double
    (`StoredValue`, `{ f64 }`) and boxes it only on the paths that need a tagged value (a Tagged field, the miss).
- *(Phase 2 sent the box to the miss handler instead; the timing restored `CopyDoubleBox`, §4.5.)* **A tagged load of a Double field calls `CopyDoubleBox`**, a runtime builtin that is never inlined (with the miss
  handlers, `IC_MISS_HANDLERS`), instead of an inline `Float64ToNumber`: unprofiled code (React) has a test and a call
  per load site instead of an inline allocation.
- *(Superseded in phase 2, §4.5: sites have a `double` kind, set from the profile.)* **No `double` bit in a site's kinds.** Every site handles Double entries; the handler bit decides at run time.
- **Runtime API** (`maps.rtq`): `LoadField(o, details)` copies; `StoreField(o, e, v)` takes the descriptor and
  generalizes; `LoadFieldWord`/`StoreFieldWord` are the raw word accessors, for code that keeps the box in its slot or
  drops it. `CopyAddField` takes the representation. A prototype map gets descriptors of its own
  (`MakePrototypeMap`): generalizing a field of a prototype map (no back pointer) must not change the map it was
  copied from, whose transitions it does not reach. `AddDataProperty` clears the slots of a PropertyArray it replaces,
  so that no stale array references a box.
- **Rule 7** (one reference per box) runs after a collection only (phase 1 of `VerifyHeap`), when the space holds no
  garbage; its two bitmaps follow the start bitmaps in the other space. The program's feedback vector is RuntimeState
  slot 3 (`STATE.feedbackVector`).

> **D1.** A Double field's slot holds a Smi or a box it owns. Stores write into the box; loads copy or unbox. Double →
> Tagged happens in place: the field's transition subtree is updated and the double IC entries are cleared.

## 4. Elements kinds

### 4.1 The kinds

V8's six fast kinds, numbered as V8 numbers them (`src/objects/elements-kind.h`), in bitField2's bits 0-3, and
dictionary after them:

| kind | value | store | elements are |
|---|---:|---|---|
| PACKED_SMI | 0 | FixedArray | Smis |
| HOLEY_SMI | 1 | FixedArray | Smis and the_hole |
| PACKED | 2 | FixedArray | any values |
| HOLEY | 3 | FixedArray | any values and the_hole |
| PACKED_DOUBLE | 4 | FixedDoubleArray | f64 |
| HOLEY_DOUBLE | 5 | FixedDoubleArray | f64 and the hole NaN |
| DICTIONARY | 6 | NumberDictionary | as today |

With this numbering, `kind ≤ 3` means a FixedArray, `kind & 1` means holey among the fast kinds, and `kind` 4 or 5
means a FixedDoubleArray.

**Transitions** go only towards more general kinds, as in V8's `IsMoreGeneralElementsKindTransition`
(`elements-kind.cc`): SMI → DOUBLE → tagged, packed → holey, and any kind → DICTIONARY. Today's numbers (0 packed,
1 holey, 2 dictionary) change everywhere they are named:

- `src/rtq/heap.ts:101`;
- `maps.rtq:45-53`, and `TransitionElementsKind` (`maps.rtq:269`), whose `<` test becomes the table;
- `src/ics.ts:213`;
- the image's array maps (`src/builtins.ts:589`).

**Why six and not fewer.**

- A double kind is the point of the change.
- A starting kind is needed that can still become either double or tagged, because transitions only generalize: that
  is SMI.
- SMI shares the FixedArray store with the tagged kinds, so no reader changes for it; only stores check the value.
- Packed and holey exist today.

The smaller set considered, one "number" kind (start every array as DOUBLE, with integers as f64), turns every
integer array into f64s that tagged readers must convert back, and an array of objects that starts empty would begin as
DOUBLE (Q3).

**FixedDoubleArray.** `class FixedDoubleArray extends FixedArrayBase { values[length]: float64; }` goes into
`runtime/base.rtq`.

- rtq's class declarations already give the collector the size formula and a visitor that skips an untagged indexed
  field (`src/rtq/gc.ts:257`), as for ByteArray.
- An empty array of a double kind keeps the empty FixedArray as its store, as V8 does. Readers test the length first.

**The hole NaN** is V8's bit pattern, `0xFFF7FFFF_FFF7FFFF` (`kHoleNanUpper32` and `kHoleNanLower32`,
`src/common/globals.h`), compared as an i64.

- Every store of a NaN into a FixedDoubleArray stores the canonical quiet NaN instead, as V8's `FixedDoubleArray::set`
  does (`fixed-array-inl.h`).
- Wasm may propagate NaN payloads, so without this a computed NaN could equal the hole.
- It costs one compare per double store.

### 4.2 Stores and transitions

| kind | a Smi | another number | a non-number |
|---|---|---|---|
| SMI | store, no barrier | → DOUBLE: allocate a FixedDoubleArray of the same capacity, Smis to f64, holes to the hole NaN; then store | → tagged: the map only (the same FixedArray) |
| DOUBLE | its f64 | its f64 (NaN canonical) | → tagged: allocate a FixedArray, each f64 through `Float64ToNumber` (which allocates the non-integral ones), the hole NaN to the_hole |
| tagged | as today | as today | as today |

A transition that allocates does so first. Then the map and the store change together, with no allocation between them,
so the heap verifier (which runs at every collection under `--verify-heap`) always sees a consistent array.

**Which arrays start SMI.** `AllocateJSArray` (`elements.rtq:507`) gains the kind to start with. The sites that build
arrays from a program's values pass SMI:

- `[]` and array literals (`JSAllocateArrayLiteral`, `runtime/js.rtq:182`). `whole.ts:415` picks the kind at compile
  time: DOUBLE for a literal of number constants with a non-integral one, tagged for one with a non-number constant,
  else SMI.
- `new Array(n)` (HOLEY_SMI), `Array.of`, `Array.from`, spread, and the arrays `Array.prototype`'s methods create
  (arrays.rtq's 5 sites, iterate.rtq's 7);
- `JSON.parse` (json.rtq's 7).

The other sites keep the tagged kinds:

- the runtime's internal lists, which are read as FixedArrays (`keys.rtq:165`, `inspect.rtq:79`);
- arrays whose elements are strings (`Object.keys`, the regular-expression results).

Q4 is about this split.

### 4.3 Readers

Every reader of elements goes through two macros:

- `FastElementAt(o, i): Object` returns an element as a tagged value: a FixedDoubleArray's f64 through
  `Float64ToNumber`, and the hole NaN as the_hole;
- `FastElementStore` stores one, by §4.2's table.

Few readers use the store directly, because `Array.prototype`'s algorithms already go through `GetElement` and
`SetElement`. The direct ones to change:

- `elements.rtq`: 38 lines use the store as a FixedArray;
- `keys.rtq`: 8 (own index keys, for-in);
- `inspect.rtq`: 3 (internal lists);
- `js.rtq`: 3 (literal elements);
- `objectlib.rtq`: `CreateListFromArrayLike`, and the length test at :563;
- the heap verifier's elements rule (`maps.rtq:476`).

push, pop, shift, unshift, splice, slice, concat, sort, reverse, fill, indexOf, includes, join, spread, `Array.from`'s
array fast path (`iterate.rtq:180`), JSON and inspect all read and write through these macros. includes finds `NaN` in a
double array by SameValueZero on f64. The corpus program `elementkinds.js` (§7) calls each method on each kind.

### 4.4 Compiled keyed access

`elementAccess`, `lowerKeyedLoad` and `lowerKeyedStore` (`src/ics.ts:202-252`) keep their structural test:

- the receiver is a JSObject of a fast kind;
- the index is below the store's length;
- the element is not a hole.

They then dispatch on the kind. As in CTK-JS-007, they keep no entries. With the load's result representation and the
store's value representation (§3.4):

| | kinds 0-3 (FixedArray) | kinds 4-5 (FixedDoubleArray) |
|---|---|---|
| load → `tagged` | the word; the_hole misses | the f64; the hole NaN misses; `Float64ToNumber` |
| load → `float64` | the word, then `untag_float64` (bail after the op) | the f64 |
| load → `int32` | kinds 0-1: `SmiUntag`, no check; kinds 2-3: `untag_int32` | `checked_float64_to_int32` |
| store a `tagged` value | kinds 0-1: a Smi, stored with no barrier, else miss; kinds 2-3: as today, with the barrier skipped when the value is statically a Smi | a Smi or a HeapNumber: its f64; else miss |
| store a `float64` value | kinds 0-1: int32-valued and not -0, as a Smi, else miss (the runtime goes to DOUBLE); kinds 2-3: boxed, with the barrier | canonical NaN, `f64.store` |
| store an `int32` value | a Smi, no barrier | `f64.convert_i32_s`, store |

A miss calls `JSGetKeyed` or `JSSetKeyed` as today, so a miss never sends the rest of the function into the generic
region.

- With a profile, a site inlines the kinds that its T1 types make useful: for a `float64` result, the double path
  first.
- Without a profile, it inlines both paths.

The profile's keyed records (`src/profile.ts:620`) need no new field: result kinds and the value's T1 type select the
paths, and the kind is tested at run time.

### 4.5 As built (phase 2)

- **Runtime API** (`elements.rtq`): `FastCapacity`, `FastElementAt` (a double as a Number, the hole NaN as the_hole),
  `FastElementIsHole`, `FastElementClear`, `FastElementStore` (the transitions of §4.2), `GrowFastElements`,
  `ElementsToDouble` and `ElementsToTagged` (the store allocated first, then the map and the store together).
  `AllocateJSArray(capacity, length, kind)` takes a kind; a packed array's slots below its length are 0, 0.0 or
  undefined until stored, so that it is valid at every allocation. `TransitionElementsKind` joins kinds in the lattice
  (`GeneralElementsKind`) and changes only the map.
- **The image** has an array map per kind (`ArrayMaps`, a FixedArray indexed by kind, replacing the `PackedArrayMap`
  and `HoleyArrayMap` externs), each with transitions to every more general kind; `FixedDoubleArray` is a root map.
- **Which arrays start Smi** (Q4): the arrays the runtime makes from a program's values (`[]`, literals without a
  non-number constant, `new Array(n)`, the arrays of `Array.prototype`'s methods, `Array.of`, `Array.from`, spread, rest
  parameters, `Object.values`/`entries` and their pairs, JSON.parse); the runtime's internal lists (keys, inspect's and
  JSON.stringify's lists, the regular-expression results) are tagged. Every reader of a list goes through `ListAt`,
  which is `FastElementAt`, so a list of any kind reads correctly.
- **Compiled keyed access** (`src/ics.ts`): `elementsOf` tests the receiver and the bound and gives the kind;
  `lowerKeyedLoad` dispatches FixedArray / FixedDoubleArray and, fused with its `untag_float64` guard (as named loads,
  §3.7), gives the f64 of a double element without a box; `lowerKeyedStore` takes a `StoredValue` (`{ tagged }`,
  `{ f64 }`, or `{ smi }` for an int32 or a Smi constant: no write barrier) and stores into a Smi kind with no barrier,
  a double kind with the NaN canonical, a tagged kind with the barrier unless the value is a Smi.
- **Which sites inline the double paths (a change of §4.4 and §3.4, made for size):** inlining every path at every site
  grew the React rung's mid by 38% (457 861 values to 631 331 before the optimizer) and its native compile from 59 s to
  123 s. The double paths are now inline only at a site of the `double` IC kind (`IC_KINDS.double`, set when the
  site's profile saw a HeapNumber loaded or stored) or for a narrowed double; elsewhere a Double field's box, a double
  element and a double stored are the miss handler's, and only a Smi in a Double field is inline. A tagged load tests
  the Double bit once and reads such a field in a cold block of its own (a box goes to LoadICHit, which copies it:
  `CopyDoubleBox` is gone). A narrowed double stored at a site that saw no HeapNumber is boxed once before the site.
  A stored value known not to be a number (`{ other }`: a string, oddball, closure or fresh object) takes no Double
  field's or double element's path at all. An array literal with a computed element is tagged, so the literal's
  element stores (`JSStoreLiteralElement`) never change the kind and never allocate: a call that may collect makes the
  values live across it spill to the root stack, which had grown React's module function by a third. The rung after:
  503 849 values (+10%), 457 502 after the optimizer (+9%), compileNative 59.2 s (diary, step 6).
- **Revised after the first timing (diary, step 12):** the policy above made code without a profile slow (nbody ours
  19.6 → 58.2 × node on uu: every Double field's box went through the miss handler) and made every integer field's load
  take the cold block (props, sched +10 to 20 %). Now: a tagged load reads the word on one path (a `select` of the base)
  and tests `double && !smi` once, copying a box in a cold block by `CopyDoubleBox` (a call); a named store handles an
  own Double field inline at every site, the profile deciding only an addition's new box; keyed sites inline the double
  paths without a profile, and with one where it saw HeapNumbers. React's rung: 534 078 values (+16.6 %), 486 611 after
  the optimizer (+15.7 %).
- **A found bug, fixed:** `Object.freeze` of an array left its `length` writable (`SetIntegrityLevel` made only data
  properties read-only; the native accessor `length` keeps its writability in the same bit). Failing before the
  change, as elementkinds.js showed (`Object.isFrozen` false).

> **D2.** V8's six fast kinds, with a FixedDoubleArray and V8's hole NaN, NaN canonicalized on store, and transitions
> only towards more general kinds. Arrays built from a program's values start SMI; the runtime's internal lists stay
> tagged.

## 5. Calls of known built-ins

CTK-JS-007 made one call direct: `s.charCodeAt(i)` compares its callee with `String.prototype.charCodeAt`'s
JSFunction, an image constant, and does the work inline (`src/ics.ts:254`, `src/whole.ts:217`, `:627`, `:849`). This
design generalizes that into a table:

- A call qualifies when its callee is a named load of the key from its receiver (a method) or from a global
  (`Math.sqrt`, `String`).
- The call compares the callee with the built-in's JSFunction. If they are equal, it calls the built-in's work
  directly, with its arguments as values: no argument area on the root stack, no `CallFunction`. Otherwise it is
  `CallFunction` as today.
- No profile is needed, since the compare is the guard. With a profile, a site that never saw the built-in does not get
  the test.

| call | direct form | kernels |
|---|---|---|
| `Math.sqrt(x)` | `f64.sqrt` on the unboxed argument | nbody (20 fewer allocations and 10 fewer calls per step) |
| `String.fromCharCode(c)` | `StringFromCharCode(ToUint16(c))`, inline for c < 256 (the single-character table) | strbuild |
| `String(x)` | `NumberToString` for a number, `ToString` otherwise (not with `new`) | numstr |
| `Number(x)` | `ToNumber` (not with `new`) | numstr |
| `parseInt(s, r)` | `ParseInt` with the radix | numstr |
| `s.indexOf`, `includes`, `startsWith`, `lastIndexOf` | §6.1's one-byte search, called with the receiver and arguments | strsearch |
| `s.slice(a, b)`, `s.charAt(i)` | `SubString`, the single-character table | strsearch |

The list is what the kernels show. Other built-ins join it when a kernel or a ladder rung shows them (Q8).

> **D3.** Known built-ins are called directly behind a callee compare, generalizing CTK-JS-007's `charCodeAt`: the
> eleven above, and no more in this ticket.

### 5.1 As built (phase 3)

- **The table** is `src/known.ts`: per built-in the key its callee is loaded by (a method of the receiver, or a
  global), the builtin whose JSFunction the callee is compared with, its name in a profile's call targets, the runtime
  builtin doing the work (`…Direct`: the method's body with its arguments as values; the JS-callable builtin now calls
  it with `GetArgument`), whether the work takes the receiver, its arity, and the argument counts a call may have
  (`String()` is "", not `String(undefined)`; `String.fromCharCode` of exactly one code).
- **One op**, `known_call(callee, receiver, ...args) { work }`. The work's arguments are padded with undefined and cut
  to its arity at the lowering; the call path passes the call's own arguments, so `arguments.length` is unchanged for
  any other callee.
- **Math.sqrt** only of an argument of a Number type (passed unboxed: converting another value could run user code
  before the callee is known). Followed by its `untag_float64` guard, it is fused as a narrowed load is (§3.7): the
  square root goes to the guard's result without a box. nbody: 0 bytes allocated per step with its profile (320
  before, phase 1).
- **The profile** only removes: a site whose profile saw call targets, none of them the built-in, keeps the plain call.
- The callee compares (`charCodeAt`'s included) use `IcContext.functionOf(builtin)`, which replaces the `charCodeAt`
  field.

## 6. Strings

### 6.1 Search: one dispatch, then one-byte loops

`FlatIndexOf`, `FlatLastIndexOf`, `startsWith` and `endsWith` (`runtime/strmethods.rtq:19-60`, `:126-170`) dispatch
once on the two strings' widths, outside the loop:

- **one-byte subject, one-byte pattern** (the common case): scan `chars` for the pattern's first byte, then compare the
  rest. A one-character pattern is the scan alone.
- **two-byte pattern, one-byte subject**: -1 at once. Invariant 1 (`strings.rtq:1-3`) says a one-byte string has no
  code unit above 0xFF, so it cannot contain a pattern that does.
- **the two other width pairs**: the same loop over `uint16` or mixed loads.

This is V8's linear search (`string-search.h`: the first character, then the rest) without `memchr`, which neither Wasm
nor our native backends can call.

- The scan is a byte loop. A word-at-a-time scan (eight bytes per i64 load, with the "has a zero byte" test) is a later
  step, if the timing shows that the byte loop is the cost (Q6).
- Boyer-Moore-Horspool for patterns of 7 or more characters (V8's switch) is not added: the kernels' patterns have 1, 4
  and 5 characters (Q6).

**Alternatives.**

- Boyer-Moore-Horspool for every pattern: building a table on each call costs more than it saves for short patterns.
  V8's comment on `kBMMinPatternLength` says "the skip length of Boyer-Moore is too short to compensate for the
  algorithmic overhead".
- SIMD: mid has Wasm's v128 operations, but a 16-byte scan needs them on every backend, RV32 included. Not for this
  ticket.

### 6.2 String `+` and flattening

**Decision: keep cons strings** (V8's ropes, already built: `ConsOneByteString`, `ConsMinLength` 13, `strings.rtq:15`,
`:141`), and remove the overhead around them:

1. **GenericAdd's string cases come before its slow label** (`generic.rtq:133`): string + string goes to `StringAdd`;
   string + number and number + string go to `StringAdd` with `NumberToString`. There are no `ToPrimitive` and no
   `ToString` calls. This helps code without a profile too.
2. **`string_add`**, used when the add slot's profile saw only strings (`binary add string -> string`):
   - an inline test that both operands are strings (an instance-type range);
   - when the sum of the lengths is at least 13 and both are one-byte, a 32-byte `ConsOneByteString` allocated inline
     (map, hash 0, length, first, second);
   - otherwise a direct call of `StringAdd`, and GenericAdd for anything that is not two strings.

   A wrong profile costs the test, never a bailout.
3. **Flatten by leaves** (`WriteToFlat`, `strings.rtq:66`):
   - when the shorter half is a sequential string, copy it in place instead of recursing;
   - copy a one-byte leaf into a one-byte sink with `MemoryCopy`;
   - dispatch on the two widths once per leaf, not once per character.

   A left-deep chain is then a loop over its spine, with one block copy per node.

**Alternatives.**

- A string builder (append into a growing buffer, flatten on the first read) needs to know that the string is not read
  between appends. `s += c` in a loop does not show that without escape analysis, and cons strings already make `+`
  O(1).
- Rebalancing ropes: flattening once, in place (the cons keeps the flat string), already bounds the cost.

**As built (phase 5).** GenericAdd's typeswitch has the string cases (string + string, string + number, number +
string) before its slow label. `string_add` (tjs) is chosen when the add slot's profile saw only strings as results and
a string among the operands; its lowering (`lowerStringAdd`, ics.ts) tests both operands for strings, then for one-byte,
and allocates the 32-byte ConsOneByteString inline when neither side is empty and the sum is from 13 to the longest
string; other strings call StringAdd, anything else GenericAdd. `WriteToFlat` takes both halves of a cons string from
one typeswitch, copies a sequential shorter half in place, and copies a sequential leaf with `MemoryCopy` when the
widths agree (the chars of both widths are at offset 16), widening one code unit at a time otherwise.

### 6.3 Number to string

**Decision: keep Ryu, and remove the hardware divisions.**

- In Ryu's digit removal and in `WriteDecimalDigits` (`conversions.rtq:121-262`), replace `x / 10` and `x % 10` on
  uint64 with `Div10(x) = UMulHigh64(x, 0xCCCCCCCCCCCCCCCD) >> 3` and `x - 10 * Div10(x)`. This is exact for every
  uint64 (checked on 2 million random values and 2^64 - 1, diary step 6), and it is the form Ryu's reference
  implementation uses where division is slow. `UMulHigh64` exists (`conversions.rtq:32`, four 32 × 32 products).
- `Int32ToString` writes two digits per step, with the quotient by 100 as `(x × 0x51EB851F) >> 37` in uint64
  arithmetic. This is exact for every uint32 (checked on 50 million random values and the boundaries, diary step 6).
  *Changed at the build (phase 6):* the two digits of the remainder r < 100 come from `t = (r × 205) >> 11` (exact for
  r < 1029) and `r - 10t`, not from a 200-byte "00".."99" table: one multiply and a shift per pair, and no new image
  object, extern and root for a table.
- `'' + x` and `String(x)` reach `NumberToString` directly (§5, §6.2).

**Alternatives.**

- V8's Grisu3 with a bignum fallback (`dtoa.cc`): Ryu is exact without a fallback, and it is already built and tested
  against node.
- Dragonbox or Schubfach: possibly faster than Ryu, but a rewrite of something correct for an unmeasured gain.
- A number-string cache (a table of recent conversions): numstr converts distinct numbers.
- Division by a constant in mid's optimizer: §9, Q5.

> **D4.** Cons strings stay. GenericAdd gets string fast cases, `string_add` makes an inline cons from the profile, and
> flattening copies leaves in blocks.
>
> **D5.** Search uses one-byte loops with a first-byte scan, and no Boyer-Moore yet.
>
> **D6.** Ryu stays. Its divisions by 10, and Int32ToString's, become multiplications.

## 7. Invariants and tests

The user's rule (2026-12-10): "minimal testing during development, just enough to move forward, and bigger testing load
at the end". The playbook's tiers (`tools/gate/docs/playbook-feature-tests.md`) apply as follows:

- tier 0 locally while building;
- one narrowed checkpoint at the end, on x86-64.

The user's update during the build (2026-12-10): "minimize test burden … things will be tested in full at integration
timie, and tests really should be focused on the work at hand … we can break any backwards compatibility that would
make the design more elegant / streamlined / composable / consistent". It dropped the `test` request after phase 2 and
the AArch64 checkpoint; every compatibility break the build makes is listed in §12.

### 7.1 Invariants

1. **Output.** Every corpus program, ladder rung and kernel prints node's output:
   - on mid, Wasm and native;
   - with the caches on and off (`--no-ics`);
   - under the collector's stress mode;
   - with wrong profiles (`adversarialProfile`, `src/profile.ts:265`: `smi`, `heapnumber`, `seed:N`).
2. **One reference per box** (§3.5), and a Double slot holds a Smi or a HeapNumber.
3. **Representations agree** along transitions (§3.5).
4. **Elements are as the kind says.**
   - A FixedDoubleArray is the store exactly for kinds 4-5 with a non-empty store.
   - A packed double array has no hole NaN below its length.
   - An array has only holes past its length.
   - Kinds 0-1 hold only Smis or holes.
5. **No NaN but the canonical one** is in a FixedDoubleArray, besides the hole.
6. **Compiled-code properties**, read from the optimized mid without running anything (as `test/numbers-code.test.ts`
   does):
   - nbody's `advance`, with its profile, has no allocation and no `CallFunction` outside cold blocks;
   - arrays' `sums` has no allocation outside cold blocks;
   - strbuild's `build` has no `CallFunction`.

### 7.2 New corpus programs (captured under node 22.23.5 only)

- `fieldreps.js`:
  - a field that holds a Smi and then a double, in place;
  - Double → Tagged with IC entries filled before it (loads, stores, additions, holder loads from a prototype's double
    field) and used after it;
  - aliasing: after `const t = a.x; a.x += 1;`, `t` is unchanged; after `b.y = a.x; a.x = 2.5;`, `b.y` is unchanged;
  - `-0`, `NaN` and `Infinity` in double fields;
  - objects with double fields normalized to dictionary mode, frozen, spread, copied by `Object.assign`, printed by
    `JSON.stringify` and `console.log`;
  - constructors whose first object has integer fields (nbody's case).
- `elementkinds.js`:
  - every transition of §4.2, and holes;
  - `NaN` and `-0` stored and searched for (`indexOf` against `includes`);
  - each method of §4.3 on each kind;
  - `length` set down and up, and `delete`;
  - holes read through `Array.prototype`;
  - literals of each kind, and `new Array(n)`.
- `strfast.js`:
  - the search methods on one- and two-byte subjects and patterns, with empty patterns and `from` past either end;
  - cons strings, and `+=` chains with a two-byte character in the middle;
  - number-to-string at 0, -0, ±2^31, 1e21, 1e-7, 5e-324, `Number.MAX_VALUE`, 0.1 + 0.2, and integers of each digit
    count.

New corpus programs change the counts of the tests that enumerate the corpus (`tjs.test.ts`, and `test/generic.ts`'s
`COVERAGE` and `COVERAGE_SHARES`); those are updated with the programs. Each new program joins a `whole-*` share, so
that no file takes more than 90 s on uu.

### 7.3 Property tests (cheap, seeded, tier 0)

- rtq builtins against node, with `test/rtq-builtins.test.ts`'s harness and `CTK_JS_RTQ_SEED`:
  - `FlatIndexOf` and its siblings on random strings;
  - `Int32ToString` and `Float64ToString` on random and boundary doubles;
  - `StringAdd` then `Flatten` on random trees;
  - random sequences of element stores and reads on each kind, against a JavaScript model.
- The tier-0 inner loop of each phase: these files, and the phase's corpus program on one engine with checks on and
  off, then with `--gc-interval 1 --verify-heap`.

### 7.4 One planted fault

Once (playbook §4.4): `LoadField` returns the box instead of a copy. Both `fieldreps.js`'s aliasing case and the
one-reference rule must fail. The command and the failure go into the diary, and the fault is reverted.

## 8. Phases

The branch starts from `ctk-js-007/objects` (PR #59, f421376), which is not merged yet; it is rebased on main once it
is. Each phase ends with its tier-0 tests and a commit.

The expected effects are *estimates*, from §2's counts and CTK-JS-007's measured cost of a HeapNumber (about 8 ns).
They are not measurements.

| | phase | what | expected effect (*estimate*) |
|---|---|---|---|
| 0 | baseline | the timing before the first code change, on uu and bling (`tools/bench-js/uu.sh LABEL --rounds 5 --builds node,node-sparkplug,ours,ours-pgo,ours-wasm,ours-pgo-wasm`, and CTK-JS-008's bling script) | — |
| 1 | double fields | §3: the details bit, `StoreDoubleField`, loads that copy, generalization and the vector scan, handler bit 32, `named_load {rep}` and `named_store {vrep}`, the verifier rules, `fieldreps.js` | nbody ours-pgo: 75 of 95 allocations per step removed, about 600 of 1601 ns (≈ 10× node, from 16×). nbody ours (no profile): more allocation, Q2 |
| 2 | elements kinds | §4: the seven kinds, FixedDoubleArray, transitions, readers, compiled keyed paths, the verifier, `elementkinds.js`; then one `test` request | arrays ours-pgo: 999.5 allocations per unit removed, about 8 of 30 µs, and no barrier calls in the sieve (≈ 2.5× node, from 3.6×) |
| 3 | known built-ins | §5's table | nbody: 20 fewer allocations and 10 fewer calls per step (≈ 7-8× node after phases 1 and 3); strbuild and numstr: one to three fewer calls per unit |
| 4 | search | §6.1 | strsearch: the inner loop goes from about 25 instructions per position to about 5; 13.3 µs → 4-6 µs per unit (≈ 1.5-2× node) |
| 5 | concatenation | §6.2 | strbuild, with phase 3: 19.9 → 8-10 µs per string (≈ 3× node) |
| 6 | number to string | §6.3 | numstr, with phase 3: 1.11 → 0.6-0.8 µs per unit (≈ 2× node) |
| 7 | the end | the timing after, on uu and bling; the narrowed checkpoint on x86-64 and AArch64; GitHub Actions; the diary's tables; a pull request description | sched and props unchanged (not this ticket's) |

Phases 1 and 2 come first because they change the object model, the largest risk. Phase 3 is small and helps three
kernels. Phases 4 to 6 are independent of each other.

**Done when:**

- every corpus program, ladder rung and benchmark kernel prints node's output on mid, Wasm and native, with the caches
  on and off, under the stress mode, and with wrong profiles;
- the narrowed checkpoint passes on x86-64 and AArch64 (`npm run gate -- plan checkpoint --base origin/main`, then
  `checkpoint --suites <reached>`), and GitHub Actions is green on the head;
- the timing before and after is in `sources/timing/` for uu and bling, and each kernel's change is explained from the
  compiled code. A slowdown, such as Q2's, is a finding to explain.

## 9. What reaches outside apps/js

The recommended design needs nothing outside apps/js:

- an f64 load or store at an address derived from a tagged value is what `untag_float64` and `float64_to_tagged`
  already emit (`f64.load` and `f64.store` with an offset, on every backend);
- a FixedDoubleArray element is `rt.element(…, 8)` with an f64 type, as a ByteArray's element is with u8;
- `f64.sqrt` is a mid op (`packages/mid/src/opcodes.ts`);
- the hole test is an i64 compare of the element's bits.

Optional toolkit work would each be a commit of its own with its own test, and would bring the real-world C suites into
the checkpoint (AGENTS.md):

- **Division by a constant** in mid's simplifier (`simplify.ts:433`), by multiplication. For i64 it needs a high
  multiply op (x86-64 `mul`, AArch64 `umulh`, emulated on Wasm and RV32). C would gain from it too. §6.3 does the same
  in rtq instead (Q5).
- **Alias classes** (CTK-JS-012 §6). With them, the map checks of one receiver in a loop could be made once, as V8
  makes 6 `CheckMaps` in all of nbody's `advance`. This ticket does not need them; they are the next gap after it.

## 10. Risks and questions

### 10.1 Questions for the user

| | question | recommendation |
|---|---|---|
| Q1 | Should double fields be owned boxes written in place (V8 12.4), or raw f64 in the object with layout bitmaps and map migration (V8 before 2020)? | boxes (D1): no collector change, generalization in place, and V8's present choice |
| Q2 | Code compiled **without** a profile copies a double on every load of a double field, while its stores no longer allocate. (V8's baseline IC does the same: `AllocateHeapNumberWithValue` in its load handler.) nbody without a profile loads about three times as often as it stores, so its allocations may rise. Accept this, or keep double fields off in programs compiled without a profile (an image flag)? | accept it and measure the `ours` column: a second runtime mode would double what must be tested |
| Q3 | Six fast elements kinds (SMI, DOUBLE, tagged; each packed or holey), or one number kind instead of SMI and DOUBLE? | six (D2): V8's lattice, and SMI costs the readers nothing |
| Q4 | Arrays built from a program's values start SMI; the runtime's internal lists and its arrays of strings stay tagged. Should the rest of the runtime's builders start SMI too? | not now: their elements are strings, and they would become tagged at once |
| Q5 | Divisions by 10 and 100 as multiplications in rtq now (D6), or a division-by-constant pass in mid (a toolkit change that C would gain from, and that brings the real-world C suites into the checkpoint)? | rtq now, and the mid pass as a toolkit ticket of its own |
| Q6 | Word-at-a-time or SIMD scans, and Boyer-Moore-Horspool for patterns of 7 or more characters? | not in this ticket; after phase 4's timing, if the scan is the cost |
| Q7 | sched (17.7×) is calls, not doubles: a polymorphic `t.run(this)` through `CallFunction` and five calls per step. props (24.9×) is the allocation of objects, which TurboFan removes. Leave both out of this ticket? | yes: a ticket for polymorphic direct calls and inlining (sched, closures), and one for allocation sinking of objects (props) |
| Q8 | Only the eleven known built-ins of §5? | yes; others when a kernel or a rung shows them |
| Q9 | Should generalization clear the double IC entries by scanning the feedback vector, rather than double store handlers checking an epoch? | the scan (D1): it costs nothing on the hot path |

### 10.2 Decisions

| | decision | § |
|---|---|---|
| D1 | double fields: a Smi or an owned box; in-place stores; copying loads; Double → Tagged in place; double IC entries cleared by a scan | 3 |
| D2 | V8's six fast elements kinds, a FixedDoubleArray, V8's hole NaN, the canonical NaN on store | 4 |
| D3 | eleven known built-ins called directly behind a callee compare | 5 |
| D4 | cons strings kept; GenericAdd's string cases; `string_add`; flattening by leaves | 6.2 |
| D5 | one-byte search with a first-byte scan | 6.1 |
| D6 | Ryu kept; divisions by constants as multiplications in rtq | 6.3 |
| D7 | no toolkit change | 9 |
| D8 | no profile format change: T1 types and result kinds choose the paths, and kinds are tested at run time | 3.4, 4.4 |
| D9 | tests: tier 0 per phase and one narrowed checkpoint at the end, on x86-64 (the user's update of 2026-12-10 dropped the `test` request after phase 2 and the AArch64 checkpoint) | 7 |

### 10.3 Risks

- **A box that escapes**, through a read path that hands out the box, makes two values change together. The result is
  a wrong output, not a crash, and possibly far from the cause. Mitigations:
  - the few read paths (§3.2) go through one macro;
  - the one-reference rule (§3.5) runs at every collection under `--verify-heap`;
  - `fieldreps.js` has the aliasing cases;
  - the planted fault (§7.4) shows that the rule catches an escape.
- **Generalization misses a map** (a map with the field outside the walked subtree), and a later store writes into a
  box that a Tagged load has handed out. Mitigations: `VerifyMap`'s agreement rule, and the receiver's own map is
  always included.
- **Code size at keyed sites**: without a profile, every keyed access gets two inline paths. CTK-JS-007 measured what
  inline code costs on React: its native compile went from 20 s to 507 s when the miss handlers were inlined. The
  ladder's React rung's mid size and native compile time are compared before and after phase 2. If they grow by more
  than a few percent, sites without a profile inline only the FixedArray path.
- **The hole NaN on every engine.** NaN canonicalization on store must cover the runtime's stores (rtq) and the compiled
  ones (`ics.ts`). Invariant 5 checks the stores that the corpus makes.
- **The estimates.** The 8 ns HeapNumber is a laptop measurement and a mean. nbody's remaining gap after phases 1 and 3
  is the map compare on every access (§9's alias classes), which this ticket does not touch.

## 11. References

- Evidence: `sources/01-alloc-counts.txt` (from `scripts/01-alloc-count.ts`), `sources/02-v8-evidence.txt` (from
  `scripts/02-v8-evidence.sh`), `sources/03-ours-excerpts.txt`, and the diary, `log/01-diary.md`.
- apps/js: `runtime/maps.rtq`, `runtime/elements.rtq`, `runtime/ics.rtq`, `runtime/strings.rtq`,
  `runtime/strmethods.rtq`, `runtime/conversions.rtq`, `runtime/generic.rtq`, `runtime/gc.rtq`, `runtime/base.rtq`;
  `src/ics.ts`, `src/whole.ts` (`accessPlan`, the `charCodeAt` call), `src/tjs.ts`, `src/rtq/gc.ts`,
  `src/rtq/heap.ts`, `src/profile.ts`, `src/builtins.ts`.
- Tickets: CTK-JS-012 design-doc/01 §5.4-§5.9 and §10.1 (D3, D5); CTK-JS-007 design-doc/01 (§5, and §5.9's D5);
  CTK-JS-004's object model; CTK-JS-005's collector; CTK-JS-014's guarded code.
- V8 12.4.254.21: `src/flags/flag-definitions.h` (the local copy in `~/.cache/ctk-js/v8-12.4.254.21/`),
  `src/objects/property-details.h`, `src/ic/accessor-assembler.cc`, `src/objects/elements-kind.{h,cc}`,
  `src/common/globals.h`, `src/objects/fixed-array-inl.h`, `src/strings/string-search.h`, `src/objects/string.h`,
  `src/numbers/conversions.cc`, `src/base/numbers/dtoa.cc`.
- Ryu: Ulf Adams, "Ryū: fast float-to-string conversion", PLDI 2018.

## 12. Compatibility breaks made by the build

The user allowed any break that makes the design more consistent (2026-12-10). The build records each here.

- **Phase 1, `maps.rtq`:** `LoadField(o, f)` and `StoreField(o, f, v)` (a field index) became `LoadField(o, details)`
  and `StoreField(o, e, v)` (a descriptor), which respect the representation; the raw word accessors are
  `LoadFieldWord`/`StoreFieldWord`. `CopyAddField` takes a representation. The details word has bit 5. No shim keeps
  the old signatures.
- **Phase 1, the image:** RuntimeState has a fourth slot (the feedback vector); `STATE.length` is 4.
- **Phase 2, elements kinds:** the kinds are renumbered (V8's numbers: 0 packed Smi … 5 holey double, 6 dictionary;
  `ELEMENTS_KIND` in `src/rtq/heap.ts`). `AllocateJSArray`'s third argument is a kind, not `holey: bool`;
  `JSAllocateArrayLiteral(n, kind)` likewise. The externs `PackedArrayMap`/`HoleyArrayMap` are replaced by `ArrayMaps`.
  The root maps gain `FixedDoubleArray`, which moves the roots after it. `JSStoreLiteralElement` no longer changes a
  literal's kind (the compiler's kind fits every element); the runtime's `[key, value]` pairs are tagged arrays.
  `keyed_load`/`keyed_store` have a `doubles` attribute; `IC_KINDS` has `double`.
- **Phase 3, known built-ins:** `IcContext.charCodeAt` is replaced by `IcContext.functionOf(builtin)`. The String
  methods, `String.fromCharCode`, `String`, `Number` and `parseInt` have a `…Direct` builtin with value arguments,
  which their JS-callable builtins call.

