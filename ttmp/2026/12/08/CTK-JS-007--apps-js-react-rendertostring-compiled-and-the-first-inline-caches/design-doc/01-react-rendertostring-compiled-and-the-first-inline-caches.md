---
Title: Objects and properties at V8's speed - inline caches, map-checked access from profiles, and what React needs
Ticket: CTK-JS-007
Status: active
Topics:
    - compiler
    - javascript
    - typescript
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: apps/js/runtime/ics.rtq
      Note: The miss handlers, entries, handlers and the prototype epoch (§5.2-§5.5)
    - Path: apps/js/src/ics.ts
      Note: The inline sequences of the cache ops in mid (§5.2-§5.7)
    - Path: apps/js/src/whole.ts
      Note: accessPlan (§5.6), the cache ops in tjs, the feedback vector in compileWhole
    - Path: apps/js/corpus/shapes.js
      Note: The caches' invalidation cases (§7)
    - Path: apps/js/bench/props.js
      Note: The object kernels added for this ticket (props, sched, nbody, arrays; §3.2)
    - Path: ttmp/2026/12/08/CTK-JS-007--apps-js-react-rendertostring-compiled-and-the-first-inline-caches/sources/census/README.md
      Note: The census of the seven probes (library calls, syntax run, bytecodes used), the evidence of §3
    - Path: ttmp/2026/12/08/CTK-JS-007--apps-js-react-rendertostring-compiled-and-the-first-inline-caches/scripts/03-bytecodes-used.sh
      Note: Which bytecodes a probe's run functions use, and which apps/js's translator lacks
    - Path: apps/js/src/ir.ts
      Note: The slot attribute on every ign op with feedback, which the feedback vectors index
    - Path: tools/bench/README.md
      Note: The benchmark runner and its protocol, which timing returns through
ExternalSources: []
Summary: "CTK-JS-007 as rebuilt on 2026-12-10, after React runs compiled (CTK-JS-011) and profiles and guarded code exist (CTK-JS-014): property access through inline caches whose entries live in one feedback vector per program, the profile choosing each site's entries and kinds (S6), a prototype epoch with marked objects for prototype and dictionary holders, global loads through the global dictionary's slots, inline elements and length, charCodeAt inline; decisions D4 (learned entries, not image-constant maps) and D5 (deferred, measured); the plan, the measurements and what is left."
LastUpdated: 2026-12-10T02:00:00-05:00
WhatFor: "The design of CTK-JS-007 as built (2026-12-10); its first version (2026-12-08, React compiled and the first inline caches) is summarized in §13."
WhenToUse: "Before changing how compiled code reads or writes properties, elements, globals or string characters, or the runtime's shape changes (runtime/ics.rtq's epoch)."
---

# Objects and properties at V8's speed: inline caches, map-checked access from profiles, and what React needs

This document was rewritten on 2026-12-10, when the ticket was rebuilt. Its first version (2026-12-08) planned React's
`renderToString` compiled and the first inline caches; React now runs compiled (CTK-JS-011), and profiles with guarded
code exist (CTK-JS-014). §13 says what of the first version still holds.

## 1. Purpose and the user's request

After CTK-JS-013 and CTK-JS-014, compiled numeric code is at V8's level (uu: ours-pgo ÷ node 1.148; bling 0.996). The
gap is objects, properties, strings and closures. This ticket makes property access fast: CTK-JS-012's S6
(map-specialized access from profiles) and S8 (elements kinds, decision D5), with the inline caches the first version
designed for code compiled without a profile, then string and closure fast paths as far as time allows.

The coordinator's brief (2026-12-09), with the user's direction on testing (2026-12-10): "minimal testing during
development, just enough to move forward, and bigger testing load at the end." The brief's order: update this design,
shape-specialized access from profiles, inline caches for unprofiled code, elements kinds, then string and closure fast
paths; measure first, then build; one baseline timing before the first code change and one after the last.

## 2. Where this starts

- **Whole programs** compile every function through tjs to mid; every property access is a call of a generic builtin
  (`GetProperty`, `JSSetNamed`, `JSDefineOwn`, `JSGetKeyed`, `JSSetKeyed`, `LoadGlobal`), which scans the receiver's
  map's descriptors, walks the prototype chain, and for dictionary-mode objects (the global object, every built-in
  object, acorn's prototypes) probes a hash table.
- **The object model** (CTK-JS-004): maps with descriptor arrays, transitions, in-object and out-of-object fields
  (field f < n in-object at `instanceSize - 8(n - f)`, else slot `f - n + 1` of the PropertyArray), dictionary mode,
  `PrototypeInfo` with an unused `validityCell`, elements packed, holey or dictionary (no Smi or double kinds).
- **The collector** (CTK-JS-005) moves heap objects, maps included; image objects never move, and stores into them
  take the write barrier so that the collector updates their pointers into the heap.
- **Profiles** (CTK-JS-014) record, per load and store slot, the receivers as map paths (host objects' keys), the
  holders (`own`, a prototype's name, `absent`), a constant a load always gave, megamorphic sites; per keyed slot the
  key kinds, holes and out-of-bounds. Guarded code narrows values a profile proves and bails out to a cold generic
  region of the same function.
- **React** (the ladder's top rung) runs compiled on mid, Wasm and native with node's output (CTK-JS-011).

## 3. Problem and evidence

### 3.1 What the kernels show

The twelve CTK-JS-008 kernels have no property-heavy code; four were added (`apps/js/bench`, each printing a checksum
checked against node): `props` (fields of literals and of `new Point`, one site seeing both), `sched` (a Richards-like
scheduler: constructors, methods on prototypes, `Object.create` inheritance, linked packets), `nbody` (double fields
updated in place) and `arrays` (a sieve over small integers, prefix sums over doubles). The baseline (bling, before
any change; `sources/timing/ctk-js-007-bling-before.md`), ours ÷ node: props 79.2, sched 72.5, nbody 83.1, arrays 8.9,
strbuild 8.6, numstr 5.3, closures 6.6 (4.4 with a profile), strsearch 1.9. Node's TurboFan inlines and escape-analyses
props' objects away; Sparkplug (V8's baseline with inline caches) is 3.6× to 4× faster than ours on them.

### 3.2 Where the time goes, measured

Micro-programs (laptop, 2M iterations, native, `scratch time.ts`, ms; before → with caches → with caches and a profile):

| what | before | caches | + profile |
|---|---:|---:|---:|
| two field loads of one object | 84 | 40 | 15 |
| a method call through a prototype | 145 | 64 | 39 |
| an object literal of three properties | 303 | 187 → 75 (definitions cached, §5.4) | 75 |
| `new Point(x, y)` | 226 | 84 | 81 |
| `{}` alone | 87 | 35 with a 16 MiB first heap (§5.8) | |

A load through `GetProperty` costs a call, a descriptor scan and root-stack traffic around the call; a cache hit is a
map compare and a load. What remains after the caches is allocation (an object about 17 ns, a HeapNumber about 8 ns
with the 16 MiB heap) and, on nbody, a new HeapNumber for every double stored into a field (§5.9, D5).

## 4. Principles

1. **One mechanism for profiled and unprofiled code.** A site's compiled code compares the receiver's map with entries
   filled at run time; the profile decides how many entries a site has and which kinds of access its code handles,
   not which map it expects (D4).
2. **A miss is local.** A map that no entry holds calls the miss handler, which does the generic access, updates the
   entries, and returns to the same compiled code: a miss never sends the rest of the function into the generic
   region (§6).
3. **A cache never changes what a program computes.** Every entry is checked before it is used; entries that depend
   on more than the receiver's map are checked against the prototype epoch, which every shape change of an object an
   entry relies on increments.
4. **Small where unused.** Megamorphic sites and sites a profiled training run never reached stay a call of the
   generic builtin. Code without a profile gets four entries per site, the first tested inline for an own field: the
   miss handlers test every entry before they look anything up (§5.1), so the other maps and the holders cost a call
   but no lookup. Measured: with one entry, the polymorphic sites of props and sched missed on every other access (uu:
   props 74× node unprofiled, 24× with a profile); with four inline and every kind, React's mid grew six times (the
   miss handlers were inlined into every site) and its native compile went from 20 s to 507 s (laptop).

## 5. Interfaces (as built)

### 5.1 The feedback vector

One image FixedArray per program (`compileWhole`), four words per entry: the receiver's **map**, the **handler** (a
Smi), the **holder** word (an object, a map, or a constant) and the **epoch** the entry was made at (a Smi). A site
owns `entries` consecutive entries (1 to 4); global loads own one. An empty entry's map word is Smi 0. The vector is in
the image, so it never moves and compiled code addresses an entry as a constant; the maps it holds move with the
collector, which updates them through the write barrier of the miss handler's stores (rtq stores into a FixedArray
take it). The vector holds maps strongly (V8's are weak; open question 3).

Handler bits (runtime/ics.rtq): 1 the value is in the base's properties store (PropertyArray or NameDictionary); 2 the
base is the holder word, not the receiver; 4 the value is the holder word (a constant: `undefined` for a property found
nowhere); 8 an addition (the holder word is the map after it); 16 the receiver must be the holder (a dictionary-mode
receiver: its map does not identify it). Bits 8 and up: the field's byte offset in the base or its store.

A site's compiled code tests its first `inline` entries (§5.6); the miss handlers (`LoadICMiss`, `StoreICMiss`,
`DefineICMiss`, never inlined) first test all of the site's entries and apply a matching one (`LoadICHit`,
`StoreICHit`), and only then look the property up and fill an entry.

### 5.2 The prototype epoch and marked objects

RuntimeState slot 2 holds the **prototype epoch** (a Smi, starting at 1). An entry with bit 2, 4 or 8 is valid while
the epoch equals its own. The objects such an entry relies on (the holder, every object between the receiver and the
holder, a dictionary-mode receiver) are **marked** by the miss handler before it reads the epoch (`MarkPrototype`: a
fast-mode object gets a prototype map of its own, V8's OptimizeAsPrototype; a dictionary-mode object's own map gets the
prototype-map bit; an object with a root map cannot be marked, and the entry is not made). `ShapeChanged(o)`, called
before every shape change of a receiver (a property added, deleted or reconfigured, a dictionary entry added or
removed, the map replaced by `setPrototypeOf` or `preventExtensions`, normalization), increments the epoch when `o` is
marked or is the global object. Values are read from the holder when the entry is used, so writing a property's value
changes no shape and invalidates nothing.

This replaces both the first version's global epoch on every prototype change and V8's validity cells per chain: a
change of an object no entry relies on costs nothing, and the check is one compare. CTK-JS-004's `validityCell` stays
unused.

### 5.3 Loads (`named_load`)

Inline, per entry: Smi check, map compare; an own field (no epoch: the map fixes the layout) in-object or through the
property array; a holder's field or dictionary slot, or a constant, behind the epoch compare. A load of `length` first
tests for a string (its length, a Smi) and an array (its `length` field), since an array's `length` is a native
accessor no entry caches. The miss handler `LoadICMiss` fills an entry (`UpdateLoadIC`, which calls no JavaScript) and
returns `GetProperty`'s result.

### 5.4 Stores and definitions (`named_store`)

Entries for an own writable data field (stored with the write barrier) and for an **addition** in-object: the map
before, the map after (the transition the generic store made), the new field's offset; compiled code stores the map and
the field. An assignment's addition is valid while the epoch holds (no prototype gained a setter or a read-only
property of the key; the chain is marked); a definition (object literals, `define_own`) consults no prototype and
needs no epoch. Definitions also cache an own plain data field (attributes 0): a literal whose value is computed is
defined twice (the boilerplate's `undefined`, then the value), and without that entry every second definition missed.
Stores into marked or dictionary-mode receivers are not cached.

### 5.5 Globals (`global_load`)

One entry: the global object's own data property's dictionary slot, valid while the epoch holds (the global object
counts as marked: adding, deleting or reconfiguring a global, or the dictionary growing, increments the epoch; writing a
global's value does not). This is the first version's property cell without a new object kind: the slot is the cell.
Global stores stay generic (no kernel writes globals in a loop).

### 5.6 What the profile decides (S6: `accessPlan`)

| profile of the site | compiled |
|---|---|
| no profile for the program | four entries, the first inline: loads an own field inline, the rest (other maps, holders, constants) from the miss handler's test of the entries; stores own fields and additions |
| profiled program, the site never ran, or megamorphic | the generic builtin call alone |
| k receiver maps (plus 2 entries for strings) | min(4, k) entries |
| holders `own` / a prototype / `absent` | own fields and holders / holders / constants |
| `length` on strings only | the string test alone |
| loads with result kinds | as before (CTK-JS-014): the result guarded and narrowed after the load |

What the brief asked and what was built instead: map guards against maps known at compile time, at offsets known at
compile time, with failed guards resuming in the generic region. Built: map compares against entries learned at the
first miss, offsets in the entry, misses handled locally. D4 says why; §6 the trade-offs.

### 5.7 Elements, `length` and characters

- `keyed_load`, `keyed_store` (no entries): an int32 or Smi index, a JSObject whose map's elements kind is packed or
  holey, the index below the elements store's length (the elements past an array's length are holes), a load that is
  not a hole, or a store over an element that is there. Anything else calls `JSGetKeyed`/`JSSetKeyed`. An index the
  static types prove int32 is passed unboxed.
- `char_code_at` (a call `s.charCodeAt(i)` whose callee is a load of `charCodeAt` from its receiver): when the callee is
  `String.prototype.charCodeAt`'s JSFunction (an image constant), `s` a sequential string or a flattened cons string
  and `i` in range, the code unit inline; else the call.

### 5.8 The runtime around it

`StringFromCharCode` returns the image's string for a code unit below 256 (V8's single character string table). The
heap's first space is 16 MiB (4 before): collections were a third of an allocation's cost in allocation-heavy loops.
`{}` and object literals of at most four properties allocate inline when the caches are on (`empty_object`: the `{}`
map is an image constant, the object's instance size known at compile time, its slots Smi 0), as AllocateEmptyObject
does, without the call. `new F(...)` with the caches on tests F inline (a JSFunction, a constructor, not a builtin,
new.target F, its initial map made): the receiver is allocated inline from the initial map and F called through
CallFunction; anything else, the first `new` of F included, calls Construct.

### 5.9 Decisions

> **D4 (decided here): expected maps are learned into per-site entries at run time, not built into the image.** The
> profile's map paths name host objects' keys: they do not say how many in-object slots our root map has (a literal of
> more than four properties, a constructor's `expectedProperties`), nor which class lays the object out (a Map, a
> RegExp, an arguments object), so a compile-time offset would need our runtime's rules re-derived from the path; and
> most profiled maps are made at run time (constructors' initial maps, transitions from `{}`), which D4's first form
> already gave map cells. A cell filled at the first miss needs no path matching at all and serves code compiled
> without a profile too. Its cost against an image constant is one load of the entry's map word (and of its handler),
> which hits the cache; measured, a monomorphic load is a map load, a compare and a field load.

> **D5 (decided here): Smi and double elements kinds and double field representations are deferred to a ticket of
> their own.** Measured: after the caches, nbody's remaining cost is a HeapNumber allocated for each double stored
> into a field (75 per step), and arrays' prefix sums one per element stored. Both need a representation that is not
> a tagged word: double fields need a field representation in the descriptors (with generalization when a non-number
> is stored, and mutable boxes or unboxed slots the collector skips); double elements need a FixedDoubleArray that every
> elements builtin (elements.rtq, arrays.rtq, keys, inspect, JSON) handles. That is CTK-JS-004's object model changed
> throughout, larger than this ticket's remaining scope; the kernels to measure it with now exist.

## 6. Alternatives considered

| decision | alternative | why not |
|---|---|---|
| entries learned at run time (D4) | maps built into the image from profiled paths | paths do not fix our layouts; run-time maps need cells anyway; no use without a profile |
| a local miss | a failed map guard bails out to the generic region (CTK-JS-014's mechanism) | a load's result is tagged whatever the map, so nothing after the load depends on the guard; a bailout would run the rest of the function generically for one unexpected map, and a learned entry is empty until its first miss. A bailout pays when later code relies on the check (map checks hoisted or removed): that needs alias classes in mid (CTK-JS-012 §6), not built |
| one vector per program | one per shared function info (the first version) | the same layout and cost; a program-wide vector is one image object and its entries are numbered at compile time |
| an epoch with marked objects | V8's validity cells per prototype chain; the first version's global epoch on any prototype change | one compare per check, and a change to an object nothing relies on costs nothing |
| holder values read at use | constants cached in the entry | writing a method or a constant into a prototype would have to invalidate; reading costs one load |
| inline elements without entries | keyed caches with maps | the fast path's test is structural (instance type, elements kind, bounds, hole) and needs no state |

## 7. Invariants and tests

1. **Caches change nothing.** Every corpus program prints node's output with and without the caches (`--no-ics`), on
   mid, Wasm and native, under the collector's stress mode, and with wrong profiles (CTK-JS-014's adversarial ones).
2. **Invalidation.** `corpus/shapes.js` runs one site each in a loop while what it cached changes: a prototype's
   property written, deleted, shadowed by `Object.prototype`'s and by an own property, the prototype replaced;
   dictionary-mode receivers (two at one site); a global deleted and defined again; an addition cached before a setter
   appears on the prototype; stores into an object frozen afterwards; holes read through `Array.prototype`; `length` of
   strings, arrays, objects and functions; `charCodeAt` on flat and cons strings, past the end and through another
   callee.
3. **The heap verifier** checks the vector like any image object (its maps are live, its cards dirty).
4. **The kernels** print node's checksums on every build (bench-js check, 17 workloads).

## 8. The plan, and what was built

| step | | status |
|---|---|---|
| 1 | this design updated; D4 and D5 | done |
| 2 | S6: sites shaped by the profile (§5.6), polymorphic up to 4, prototype holders with the epoch, additions, `length` inline | built as §5; a miss is local (§6) |
| 3 | caches for unprofiled code: loads, stores, definitions, globals | built (§5.3-§5.5); global stores generic |
| 4 | S8 elements kinds | inline fast elements (§5.7); Smi and double kinds deferred (D5) |
| 5 | strings and closures | `charCodeAt` inline, the one-character string table, a 16 MiB first heap; the rest left (§10) |

### 8.1 Measurement

CTK-JS-008's protocol: `tools/bench-js/uu.sh LABEL --rounds 5 --builds node,node-sparkplug,ours,ours-pgo,ours-wasm,ours-pgo-wasm`
on uu, and CTK-JS-008's `01-bling-bench-detached.sh` on bling; one run before the first code change (commit a08c6ed,
the kernels only), one after the last. Results in `sources/timing/`; the tables in the diary and the pull request.

## 9. Done when

- every corpus program, ladder rung and kernel prints node's output on mid, Wasm and native, under the stress mode and
  with wrong profiles, with the caches on (the default);
- the narrowed checkpoint passes on x86-64 and AArch64;
- the before and after timings are in `sources/timing/`, each change explained from the compiled code.

## 10. Open questions and what is left

1. **Allocation.** `{}`, small literals and `new F` allocate inline (§5.8); literals of more than four properties still
   call `JSAllocateObjectLiteral`. `new F` calls F's code through CallFunction (its arguments on the root stack): with F
   known (statically or from the profile) it could be a direct call, and F inlined, then escape analysis.
2. **D5** (§5.9): double fields and Smi/double elements, as their own ticket.
3. **Weak maps in the vector**: maps a vector holds stay alive (V8 holds them weakly); measured heap growth is nil on
   the kernels, and it needs CTK-JS-005's ephemeron pass.
4. **Map checks hoisted and removed** need alias classes in mid (CTK-JS-012 §6); with them a failed check could bail
   out (§6) and the checks of one receiver in a loop could be made once.
5. **Misses counted (S7)**: the entries already record what a site saw; a training build that dumps them would give
   profiles of our own maps (CTK-JS-012 D2's training builds).
6. **Strings and closures**: `String.fromCharCode` and other built-ins called through `CallFunction`, `GenericAdd` of
   two strings, number-to-string, string building and searching (strsearch is rtq's `indexOf`), closures' allocation
   and calls (escape analysis) are not done.

## 11. What this ticket hands on

The feedback vector's layout and the miss handlers, the epoch and marking rule every later shape-dependent cache uses,
`--no-ics` for comparisons, four object kernels, and D5's measurements.

## 12. Changes proposed to the architecture

1. Every shape change of a receiver calls `ShapeChanged` first (runtime/ics.rtq); a new runtime path that changes a
   map, a dictionary's keys or attributes, or a prototype must call it too.
2. The first version's property cells for the global object are not needed: the global dictionary's slot is the cell
   (§5.5).

## 13. The first version (2026-12-08), in short

It planned React compiled (done by CTK-JS-011), feedback vectors per shared function info (built as one per program),
monomorphic loads inline with the rest in the miss handler (built with up to four entries inline), a global prototype
epoch (built as an epoch over marked objects), property cells for globals (§5.5), stores on measurement (built), the
inline-cache statistics `--ic-stats` (not built) and timing with `--ics`/`--no-ics` builds (`--no-ics` built as a
compile option; the timed builds are CTK-JS-008's).
