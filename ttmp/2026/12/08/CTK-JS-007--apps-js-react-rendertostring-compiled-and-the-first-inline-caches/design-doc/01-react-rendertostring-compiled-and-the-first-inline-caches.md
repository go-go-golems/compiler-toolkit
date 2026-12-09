---
Title: React renderToString compiled, and the first inline caches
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
    - Path: ttmp/2026/12/08/CTK-JS-007--apps-js-react-rendertostring-compiled-and-the-first-inline-caches/sources/census/README.md
      Note: The census of the seven probes (library calls, syntax run, bytecodes used), the evidence of §3
    - Path: ttmp/2026/12/08/CTK-JS-007--apps-js-react-rendertostring-compiled-and-the-first-inline-caches/scripts/03-bytecodes-used.sh
      Note: Which bytecodes a probe's run functions use, and which apps/js's translator lacks
    - Path: apps/js/src/ir.ts
      Note: The slot attribute on every ign op with feedback, which the feedback vectors index
    - Path: tools/bench/README.md
      Note: The benchmark runner and its protocol, which timing returns through
ExternalSources: []
Summary: "CTK-JS-007's design: what React 19's renderToString still needs after CTK-JS-003 to CTK-JS-006 (from a census of its library calls, run syntax and bytecodes: nothing in the library, four bytecodes CTK-JS-001 translates, and integration), feedback vectors per function in the image, data-driven inline caches for named loads (monomorphic, polymorphic, megamorphic, with a prototype epoch) and for global loads (property cells), and the timing protocol that returns with this ticket."
LastUpdated: 2026-12-09T00:45:00-05:00
WhatFor: "The design of CTK-JS-007, written before its code; it refines CTK-JS-002 design-doc/01 §5 (CTK-JS-007's row) and the tjs document's step 9."
WhenToUse: "Before building or reviewing the React rung compiled, feedback vectors, inline caches, or the first timing of compiled JavaScript."
---

# React renderToString compiled, and the first inline caches

## 1. Purpose and the user's request

This ticket ends the sequence CTK-JS-001 to CTK-JS-007 with its largest program: React 19's server renderer,
`renderToString`, compiled whole and run natively with node's output. It then starts the roadmap's step 9 ("feedback
and inline caches", the milestone 1 guide §1.3) with its first part: **feedback vectors** (per-function arrays of what
each operation has seen) and **inline caches** (fast paths in compiled code that reuse a previous lookup's result when
the object has the same map). And timing comes back.

The user's request, 2026-12-08: "can we compile ign tough?", "exactly, lower ign into mid and then generate native
code / wasm", "how would you break this into tickets?", then "ok, create the tickets and their design docs, and then
send off agents to build them (and have them keep diaries and all)", and "we don't care about timing for any of this
work, only once significantly bigger packages start working". React is the significantly bigger package: its bundle is
346 KB and its render runs 74 compiled functions over Maps, Sets, symbols, regular expressions and ropes. So this
ticket is where timing returns, against the ign interpreter and node (the ticket's index), and where the first speed
work (inline caches) is justified by measurement.

This document refines the shared architecture (CTK-JS-002 design-doc/01) §5 (CTK-JS-007's row: "what React's
`renderToString` still needs; the first inline caches"; done when "React `renderToString` runs compiled, natively,
with node's output") and §3.2 ("Mixing the two … is step 9's policy … not part of these tickets except where CTK-JS-007
starts inline caches"). It builds on the designs of CTK-JS-003 to CTK-JS-006.

## 2. Where this starts

After CTK-JS-006: whole programs compiled (CTK-JS-003), the object model in V8's shape with maps, descriptors, field indices
and dictionary mode (CTK-JS-004), a moving collector with a stress mode (CTK-JS-005), regular expressions, JSON, Map, Set,
Symbol and iteration (CTK-JS-006); ms, cookie, semver, picomatch and acorn compiled natively with node's output. Every
property access in compiled code is a call of a generic builtin (`GetProperty`, CTK-JS-003 §5.10), which in fast mode
scans the receiver map's descriptors linearly (CTK-JS-004 §5.2). ign keeps, on every op that V8 gives a feedback slot,
the slot's number in the attribute `slot` (`src/ir.ts`: "Nothing reads it yet; the optimizing tier will find the
recorded types by it"). CTK-JS-004's `PrototypeInfo` has an unused `validityCell`. CTK-JS-001's ladder has React as its top
rung, running on the ign interpreter with node's output.

## 3. Problem and evidence

### 3.1 What React's render still needs, after CTK-JS-003 to CTK-JS-006

Three surveys of the React probe (`react.js` among CTK-JS-001's probes: two components, a list of two items,
`renderToString`), each kept with its script (`sources/census/README.md`):

**Library calls** (`scripts/01-library-census.cjs`, node 24.18.0; calls made from the program): every function React
calls is already in a ticket's design. (Counts regenerated after the review of PR #41 found the census's caller
filter looked at its own wrapper's frame, so node's own calls were counted too: `toString` 7, three `call`s and one
`bind` were node's.)

| Calls (count) | Ticket |
|---|---|
| `String.prototype.charCodeAt` 39, `slice` 5, `indexOf` 1; `Function.prototype.call` 14; `Object.prototype.hasOwnProperty` 16; `Error()` 2; `console.log` 1 | CTK-JS-003 |
| `Array.prototype.push` 22, `splice` 5, `map` 1; `Array.isArray` 3; `Array()` 2; `Math.clz32` 16; `Object.assign` 2, `freeze` 2, `defineProperty` 2; `Function.prototype.bind` 1; `String.prototype.split` 1 (a string separator) | CTK-JS-004 |
| `Symbol.for` 45; `Map` 9 made, `set` 82, `get` 6, `forEach` 2; `Set` 8 made, `add` 72, `clear` 10, `forEach` 11, `delete` 1; `RegExp.prototype.exec` 11, `test` 2, `RegExp()` 1; `Array.prototype[Symbol.iterator]` 2 | CTK-JS-006 |

**Syntax run** (`scripts/02-executed-syntax.cjs` over V8's block coverage): of react-dom-server-legacy's 184 functions,
50 run; their run blocks contain `try` 7, `finally` 3 (CTK-JS-003), `switch` 9, template literals 10, `new` 19 (CTK-JS-004),
`in` 6, `delete` 1, for-in 1 (CTK-JS-004), regular-expression literals 11 (CTK-JS-006), no class, generator, `async` function,
spread or for-of. The rope matters: the renderer's destination is `push(chunk) { null !== chunk && (result +=
chunk); }` (react-dom-server-legacy.node.production.js line 6661, run 30 times by the probe).

**Bytecodes** (`scripts/03-bytecodes-used.sh`, node 22.23.5, `sources/census/bytecodes-used.txt`): the bundle's
functions that node compiled while running the probe are 74, using 121 distinct bytecodes (wide forms merged). All but
four are translated today; the four are `CreateCatchContext` (17), `SetPendingMessage` (35), `CreateArrayLiteral` (9)
and `ReThrow` (9), all in CTK-JS-001's scope (catch contexts, handler tables, array literals). Beside them, CTK-JS-001's
literal boilerplates (`CreateObjectLiteral` 59). The most frequent bytecode is `GetNamedProperty` (1348 static
occurrences), then `SetNamedProperty` (426), `DefineNamedOwnProperty` (188) and `LdaGlobal` (159).

So React's render needs **no library function outside CTK-JS-003 to CTK-JS-006 and no bytecode outside CTK-JS-001**. What this
ticket does for React is integration, of a kind the earlier tickets did not meet: a program whose run functions
contain 357 `CreateClosure` instructions (each a function literal with its own shared function info) while 74
functions have IR (the others become CTK-JS-003's stubs: a call of one is a visible error, not a wrong result), whose
module initialization builds large tables (React's attribute and tag tables, Maps and Sets of
strings), and whose render allocates and recurses through the collector under stress. React programs other than the
probe may need more (`useId` formats with `toString(32)` at line 3430, not run by the probe: CTK-JS-006 §5.7); those are
taken as the ladder's React drivers show them.

### 3.2 Why inline caches, and which

Under the baseline policy, `o.x` is a call of `GetProperty`, which loads the map, scans its descriptors comparing keys,
decodes the details and loads the field: tens of instructions and a call for each of React's 1348 named loads, where a
cache that remembers "for this map, the field is at offset k" needs a compare and a load. V8's baseline tier (Sparkplug)
and its interpreter both rely on such caches. Named loads are the most frequent operation (above) and global loads
(`LdaGlobal`, 159) the next kind that the lookup structure makes slow (the global object is a dictionary, CTK-JS-003).
They are the two caches this ticket builds; stores are designed (§5.6) and built if the measurement of §5.8 shows
them worth it.

## 4. Principles

1. **Inline caches are data, not code.** Our code is compiled ahead of time; nothing generates code at run time
   (step 11 of the roadmap). An inline cache is therefore a fixed sequence in the compiled code that reads a
   *feedback slot* and either takes the cached path or calls a miss builtin that updates the slot. This is how V8's
   interpreter and Sparkplug use their caches (data handlers in feedback vectors).
2. **A cache never changes what a program computes.** Every fast path checks its condition (the receiver's map, the
   prototype epoch, the cell's validity) before using the cached result, and falls back to the generic builtin. The
   gates are unchanged: correct output on every engine, under the collector's stress mode.
3. **Feedback is V8's shape** (slots indexed by ign's `slot`, states uninitialized, monomorphic, polymorphic,
   megamorphic), because step 9's speculation policy and step 10's optimizing compiler read it.
4. **Timing is reported, not gated**, measured with the repository's protocol (tools/bench, uu's reserved CPU),
   recorded in the diary; a slowdown is a finding to explain (AGENTS.md).

## 5. Interfaces

### 5.1 React compiled whole

The React rung of CTK-JS-001's ladder (the bundle of react.production.js, react-dom-server-legacy.node.production.js and
the driver) is compiled whole by `run --engine native|wasm|mid` (CTK-JS-003 §5.9). The work, in order:

1. **Translation**: every function with IR translates to tjs (after CTK-JS-001's four bytecodes and literals); `--stats`
   lists any refusal.
2. **Module initialization**: the bundle's module functions (react, react-dom, react-dom-server-legacy) run at startup, building their tables. Every builtin they
   call is in CTK-JS-003 to CTK-JS-006; a missing one is an `Abort` naming it (CTK-JS-003 §5.8) or a `TypeError` from calling
   `undefined`, both visible.
3. **The render** under `--gc-interval 1 --verify-heap` (CTK-JS-005), on every engine.
4. **Scale**: the module has the runtime of four tickets merged in (CTK-JS-003 §5.9). If mid's optimizer or the Wasm
   module grows past what the gate tolerates, the remedy is removing unreachable runtime builtins before
   optimization (mid's `removeDeadFunctions`, which apps/c already uses), not a separate runtime module.

### 5.2 Feedback vectors

A **feedback vector** holds the feedback slots of one function. V8 gives each closure-creation site one (through a
feedback cell on the function); here each **shared function info** has one, allocated in the image at compile time,
since an ign function has one closure site:

```
class SharedFunctionInfo { …; feedback: FeedbackVector | Undefined; }    // CTK-JS-003's SFI, one field more
class FeedbackVector extends FixedArray {}
// objects[2·s] and objects[2·s + 1]: the two words of slot s (ign's `slot` numbers, which are V8's)
```

Two words per slot, as V8's `FeedbackVector` lays out its IC slots: *feedback* and *extra*. Slot kinds come from the
op: `get_named` a load slot, `global_get` a global-load slot, `set_named` and `define_own` store slots, the others are
left uninitialized until step 9 uses them. The vector's address is an image constant, so compiled code reaches a slot
with no load. Stores into a vector go through CTK-JS-005's write barrier (the vector is in the image, the maps it holds
may be in the heap and move: the collector updates the slots like any other image field).

### 5.3 The named-load cache

**States of a load slot** (feedback, extra):

| State | feedback | extra |
|---|---|---|
| uninitialized | `the_hole` | `the_hole` |
| monomorphic | a map | its handler |
| polymorphic (2 to 4 maps) | a FixedArray of (map, handler) pairs | `the_hole` |
| megamorphic | the root symbol `megamorphic_symbol` | `the_hole` |

**Handlers.** A handler says how to load the property from an object of that map. It is a Smi (a *data handler*, V8's
`LoadHandler` encoding, simplified) or a `LoadHandler` object for lookups that go through the prototype chain:

| Smi handler: bits 0–2 kind | bits 3– |
|---|---|
| 0: in-object field | byte offset in the object |
| 1: out-of-object field | index in the property array |
| 2: native accessor (CTK-JS-004's `AccessorInfo` id) | the id |
| 3: not found (the result is `undefined`) | — |
| 4: slow (use the generic builtin; a dictionary-mode receiver, an `AccessorPair`, an interceptor-like case) | — |

```
class LoadHandler extends HeapObject { smiHandler: Smi; holder: JSObject; epoch: Smi; }   // @8, @16, @24
// the property was found on `holder`, a prototype; valid while the global prototype epoch equals `epoch`
```

**The prototype epoch.** A global counter (an i32 global) that every shape change of an object whose map has the
prototype-map bit (CTK-JS-004 §5.4) increments: adding, deleting or reconfiguring a property, changing its prototype, and
any store into a dictionary-mode prototype (whose map does not change). A cached prototype-chain lookup is valid while
the epoch is unchanged and the receiver's map is the cached map (the map fixes the receiver's own properties and its
prototype). V8 invalidates more precisely, with a validity cell per prototype chain (CTK-JS-004's unused `validityCell`);
a global epoch invalidates every prototype cache whenever any prototype changes, which happens mostly during module
initialization (React's prototypes are built once). The cell is the refinement if timing shows epoch churn.

**The fast path** compiled for `load_named {key, slot}` on receiver `o` (mid, after lowering):

```
if o is a heap object:
  m  = load o.map
  fb = load vector[2·slot]                        // an image address + constant offset
  if m == fb:
    h = load vector[2·slot + 1]
    if h is a Smi with kind 0:  r = load o + (h >> 3) - 1                   → done
    if h is a Smi with kind 1:  r = load o.properties.objects[h >> 3]       → done
r = call LoadIC_Miss(o, key, vector, slot)        // cold; the generic lookup, then the state update
```

Only the monomorphic field cases are inline; every other state and handler goes through `LoadIC_Miss`'s rtq code,
which handles polymorphic arrays, prototype handlers, accessors and the megamorphic cache before doing the generic
lookup. This keeps the compiled sequence short and the logic in one rtq builtin.

**LoadIC_Miss** (rtq): looks the property up generically (CTK-JS-004's `GetProperty`), computes the handler for the
receiver's map (a field, a native accessor, not found on a chain of fast-mode maps, a prototype holder with the
current epoch, or slow), and moves the slot uninitialized → monomorphic → polymorphic (up to 4) → megamorphic. A
deprecated map (CTK-JS-004 §5.1) is never cached.

**The megamorphic cache** is V8's *stub cache*: one global table of 1024 (map, name, handler) entries in the image,
indexed by a hash of the map's address and the name's hash. Hashing an address is acceptable here only because the
table is **cleared after every collection** (CTK-JS-005 moves maps): a rule CTK-JS-005's collector carries out through an
after-collection hook this ticket adds.

### 5.4 The global-load cache and property cells

The global object is a dictionary (CTK-JS-003 §5.5). This ticket makes its values **property cells**, as V8's global
object does: each global property's dictionary value is a `PropertyCell` holding the value, and deleting the property
or making it an accessor stores `the_hole` in the cell (V8's invalidation) before removing the entry.

```
class PropertyCell extends HeapObject { value: Object; name: Name; }   // @8, @16
```

A global-load slot holds the cell (feedback) once the name has been found. The fast path is: load the slot; if it is a
`PropertyCell`, load its value; if that is not `the_hole`, done; else call `LoadGlobalIC_Miss`. The miss looks the name
up (CTK-JS-003's `LoadGlobal`: dictionary, then `Object.prototype`, then `ReferenceError`), and caches the cell when the
property is an own data property of the global object. Global stores (`global_set`) go through the cell too, so a
cached cell always holds the current value.

### 5.5 tjs and the lowering

`load_named` and `load_global` carry ign's `slot`. A compile option, `--ics` (on by default once this ticket lands;
`--no-ics` gives CTK-JS-004's calls), selects the cached lowering, so the two can be compared on the same program (§5.8).
Nothing else in tjs changes: the caches are part of a generic op's lowering, not new speculation (that is step 9's
policy, which reads the same vectors).

### 5.6 Stores (designed, built if measured)

A store slot caches (map before, handler) where the handler is a field store into an existing field (map unchanged)
or a **transitioning store** (map before → map after, the new field's index, and whether the property array must
grow, which is not cached). The fast path checks the receiver's map, stores the value (through `StoreTaggedField`'s
barrier), and for a transition stores the new map. `define_own` in object literals uses the same slots (V8's
`DefineNamedOwnProperty` feedback). Built in phase E only if §5.8's measurement shows `SetProperty` among the largest
costs of the React render after the load caches.

### 5.7 Inline-cache statistics

`--ic-stats` builds count, per slot, the fast-path hits and the misses (two i32 counters per slot in a side array),
and dump at exit the vector states (how many slots uninitialized, monomorphic, polymorphic, megamorphic) and the hit
rate. They explain timing results; they are not a gate.

### 5.8 Timing returns

The protocol is the repository's (AGENTS.md, tools/bench/README.md): timed runs only through `tools/bench/uu.sh` on
uu's reserved CPU (and AArch64 on bling, at most 4 cores), never on the laptop; the median of several rounds, each a
fresh process. tools/bench gains a **js workload family**: for each ladder rung (React first, then the other
packages), a bench driver that runs the package's work K times after one untimed run (React: rendering a list of 1000
items K times) and prints a checksum of its output, which the runner checks against node's. The builds:

| Build | What runs |
|---|---|
| `node` | node 22.23.5 with its JIT (the speed reference) |
| `node-jitless` | node 22.23.5 `--jitless` (V8's Ignition interpreter alone: the interpreter reference node has) |
| `ign` | apps/js's ign interpreter on the host's values (CTK-038) |
| `ctkjs-wasm`, `ctkjs-wasm-noic` | the whole program compiled to Wasm, on node, with and without inline caches |
| `ctkjs-native`, `ctkjs-native-noic` | compiled natively (x86-64 on uu, AArch64 on bling), with and without |

Reported: time per iteration for each build, compile time of the compiled builds, code size (Wasm bytes, the shared
object's text), heap growth (the collector's statistics: collections, bytes copied), and the inline-cache statistics of
§5.7. The first results go into the diary and the benchmark results CSV (tools/bench's `report`); a slowdown of the
`ics` builds against the `noic` ones is a finding to explain, not a failure.

## 6. Alternatives considered

| Decision | Alternative | Why not |
|---|---|---|
| Data-driven caches with a fixed fast path | V8's code-generating ICs of the past (a stub per map, patched into the call site) | there is no run-time code generation (step 11); V8 itself moved to data handlers for the interpreter and baseline tiers |
| One vector per SFI | one per closure-creation site through a feedback cell (V8) | an ign function has one creation site; the cell is the place to add if closures of one function should differ |
| A global prototype epoch | V8's validity cells per prototype chain | simpler and correct; coarser invalidation, measurable with §5.7's statistics |
| Monomorphic field loads inline, the rest in the miss builtin | inline polymorphic dispatch | longer compiled code for each of a program's thousands of loads; polymorphism is decided at step 9 by speculation anyway |
| Stub cache cleared after each collection | hashing maps by a stored hash field | a hash field in every map for a cache that a collection empties cheaply; clearing is V8's behaviour for its stub cache too |
| Property cells for the global object only | cells for every dictionary-mode object | global loads are the frequent case (`LdaGlobal` 159 in React); other dictionaries are slow by design |
| Stores designed, built on measurement | stores built unconditionally | the ticket's index names loads; the measurement decides the next cache |

## 7. Invariants and tests

1. **Caches change nothing**: every corpus program and ladder package prints the same output with `--ics` and
   `--no-ics`, on every engine, and under `--gc-interval 1 --verify-heap` (maps move under the caches).
2. **State transitions**: an rtq test drives one load slot through every state with objects of 1, 2, 4 and 5 maps,
   a prototype change between two loads (the epoch), a property deleted from a prototype (the not-found handler must
   miss), a dictionary-mode receiver (slow), a global deleted and re-added (the cell), and checks each result and
   state against the generic lookup.
3. **The heap verifier** (CTK-JS-005) checks feedback vectors: every map in a slot is a live map, every handler
   well-formed, the stub cache empty after a collection.
4. **React**: the React rung's output on every engine, natively on x86-64 and AArch64 in the gate.

## 8. Phases, in build order

- **A. React compiled whole**, without caches (§5.1): the done-when's first half.
- **B. Feedback vectors and the timing harness**: vectors in the image, `--ic-stats` plumbing, the js workload family
  of tools/bench; a first timed run of all builds without caches, as the baseline.
- **C. The named-load cache**: states, handlers, `LoadIC_Miss`, the epoch, the stub cache and its clearing. Timed run.
- **D. The global-load cache**: property cells, `LoadGlobalIC_Miss`. Timed run.
- **E. Stores**, if phase D's measurement shows `SetProperty` among the largest costs.

## 9. Done when

The index says: React renderToString runs compiled, natively, with node's output. Made concrete:

- the React rung of CTK-JS-001's ladder, compiled whole, prints node's output natively on x86-64 (and AArch64 in the
  gate), on Wasm under node, and under `--gc-interval 1 --verify-heap` on both (mid's interpreter at the ladder
  suite's interval);
- the named-load and global-load caches are built, on by default, with the tests of §7 passing in both modes and every
  corpus program and ladder package unchanged in output;
- the timing protocol of §5.8 has run on uu (and bling for AArch64) for the React rung and the other ladder packages,
  with and without caches, and its results are in the diary and the bench results, with each slowdown explained;
- apps/js's tests pass in both modes; `npm run gate -- pr` (the coordinator's event, AGENTS.md) passes once on the pull request's final tree.

## 10. Open questions

1. **Which caches next.** The measurement of §5.8 decides between stores (§5.6), keyed loads (`GetKeyedProperty`, 120
   static occurrences in React: element loads by Smi index on arrays are the candidate), call-target feedback (for
   step 9's inlining) and binary-operation feedback (for step 9's speculation).
2. **Feedback per SFI versus per closure** (§6): revisit when step 9 speculates on feedback, since closures of one
   function created in different contexts would then share speculation.
3. **Weak maps in feedback.** V8 holds maps weakly in feedback so that caches do not keep dead maps alive; here they are
   strong. Measured by heap growth in §5.8; weakness needs CTK-JS-005's ephemeron pass (its open question 5).
4. **Bigger React programs**: the probe renders two items. A ladder driver that renders a realistic page (hooks,
   context, `useId`, many elements) will find what the probe does not; this ticket adds one to the ladder once the
   probe passes, and its gaps are this ticket's open list.
5. **What the baseline costs against node `--jitless`** is the first question timing answers: whether compiled
   baseline code is faster than V8's own interpreter on the same bytecode, which tells how much of the remaining gap
   is the absence of speculation (step 9 and 10) rather than the baseline's generic calls.

## 11. What this ticket hands on

To step 9 (the speculation policy, tjs §5.2): feedback vectors with load and global states, the slot layout every
other slot kind will use, the `--ics`/`--no-ics` comparison, the timing harness for compiled JavaScript, and the first
measurements of where compiled code spends its time.

## 12. Changes proposed to the architecture

1. **The global object's values become property cells** in this ticket (CTK-JS-003 built it as a plain dictionary). A
   change of representation inside the global object only; `LoadGlobal` and `StoreGlobal` keep their interfaces.
2. **Feedback vectors hang off shared function infos**, not off closures as in V8 (§6).
