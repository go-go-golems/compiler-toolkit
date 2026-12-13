---
Title: Specializing JavaScript property construction during object iteration
Ticket: CTK-JS-047
Status: complete
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/12/12/CTK-JS-047--model-javascript-object-construction-and-lifetime/log/01-diary.md
      Note: Decisions and verification
    - Path: repo://ttmp/2026/12/12/CTK-JS-047--model-javascript-object-construction-and-lifetime/sources/count.json
      Note: Committed native measurement
ExternalSources: []
Summary: JavaScript-local construction analysis connects a proven iteration read to a separately guarded destination store.
LastUpdated: 2026-12-12T20:41:11.784698693-05:00
WhatFor: Explain object identity, copied properties, cache key validation, prototype effects and native measurements.
WhenToUse: When reviewing a construction, property-copy or partial escape optimization.
---

# Specializing JavaScript property construction during object iteration

A loop that copies JavaScript properties makes two separate decisions at each iteration. It reads a value using the layout of one object. It then writes a value using the layout and prototype chain of another. Optimizing the first operation leaves a substantial amount of work in the second.

In the React server rendering benchmark, the earlier iteration pass specialized 360,800 property reads. Every corresponding assignment still called the general keyed-store routine. CTK-JS-047 added a JavaScript-local construction graph and a checked destination cache. It also selected existing named-store operations for later assignments to the same object. Together these changes reduced the program's executed instruction count by **201,259,098, or 2.48%**, relative to CTK-JS-046.

This article describes the compiler's handling of private and observable objects, the conditions under which a store can reuse an earlier transition, and what the measured reduction establishes. The same design question recurs in other compilers whenever one high-level operation contains two independent sources of dynamic behavior.

## 1. Why a field position cannot be copied

The essential operation in `exports.createElement` occurs at bundle line 342. The original has additional conditions for reserved React keys. The following abbreviated function preserves the dependency of interest.

```js
function copy(config, child) {
  const props = {}
  for (const name in config) {
    if (Object.prototype.hasOwnProperty.call(config, name) && name !== 'key')
      props[name] = config[name]
  }
  props.children = child
  return props
}
```

A map in CTK describes how an object is laid out. A descriptor associates a property name with its attributes, representation and location. An object can change maps when a new property is added. An edge from the old map to the new map is called a **transition**. Multiple objects that acquire the same properties in the same order can reuse transitions.

Take an input whose property order is `key`, `item`, `title`. The filter drops the first key. The following positions are illustrative descriptor positions. The physical byte offset also depends on the map and the amount of in-object storage.

```text
source config                    destination props
  position 0  key    → skipped
  position 1  item   ─────────→  position 0  item
  position 2  title  ─────────→  position 1  title
               later addition →  position 2  children
```

Even if a compiler knows where to load `item` in `config`, it must independently establish the location where `props` can store it. A second invocation could copy `title` first. In both invocations the first assignment starts with the same empty destination map. A cache checking only that map could apply the transition for the wrong property.

Ordinary assignment also has an observable effect beyond choosing storage. A setter inherited by `props` can run instead of creating an own data property. It can retain the receiver, change other properties or throw. The destination may become visible during construction.

## 2. What the existing optimizer already knows

The JS compiler uses a typed intermediate representation called TJS. Operations in a TJS function are connected by explicit arguments and control-flow edges. Each value has one definition, a property known as static single assignment or SSA. Equality of SSA operands gives a compiler a precise way to recognize when two operations consume the same evaluated key.

Three established facilities are important here.

1. `virtual.ts` can remove a private allocation when it proves the object has only supported uses and consistent fields at control-flow joins. It tracks field values separately. If a speculative check fails, the resume code can construct a real object from those values.
2. The earlier props pass recognized an uninterrupted private construction prefix. It could remove a repeated placeholder definition when the final value was already available, or forward the last field value to a read. It preserved property order.
3. `iteration.ts` models a property enumeration snapshot, key position, ownership and field access. When applicable, the typed graph contains `iteration_load` with a key and the evidence for a source field read. The source pass owns its fallback and guard behavior.

The first two optimizations are about the lifetime of an object and when its fields may be observed. The third concerns a different object from which a value is obtained. The new construction graph connects these facts at the level where their JavaScript meaning remains explicit.

## 3. The local construction IR

The new `apps/js/src/construction.ts` supersedes the earlier `ssr-props.ts`. It uses the toolkit's IR definition, rewrite rules, origin tracking and SSA verifier. It needs no additional opcode in shared Mid. A local graph only represents the dependencies under consideration. The original TJS function continues to define which path executes, which operations may throw, which values remain live and where a bailout can resume.

| Local operation | Meaning in the analysis |
|---|---|
| `fresh` | Start with a newly created object. |
| `define(state, value, key)` | Advance a private sequence of own data definitions. |
| `read(state, key)` | Read an already defined field in a private prefix. |
| `materialize(state)` | Represent the point at which real object identity is required. |
| `indexed(key, value)` | Identify the evaluated key and value of the source iteration load. |
| `assign(object, key, value)` | Represent an ordinary assignment, including possible setter effects. |
| `copy(object, key, value)` | Mark a same-key assignment eligible for destination specialization. |

An **escape** occurs when the analysis cannot keep an object's identity private. A call that receives the object can retain it, and a store of the object into another reachable object can make it observable. The shared `constructionUse` classification recognizes private named definitions, ordinary assignments, named reads and resume state. Other uses conservatively count as escapes for the virtual-object analysis. `virtual.ts` still performs its own checks for whole-function eligibility, control-flow consistency and safe additions.

Materialization means providing a real object with the correct fields, order and identity. For an already-real destination, the construction graph's `materialize` node records that requirement. It does not allocate another instance. The current implementation keeps the actual allocation and each assignment at its original TJS position. It does not attempt to postpone arbitrary allocations until a branch publishes the object.

This division allows the frontend to represent both private definitions and observable assignments without conflating their effects. For a private literal prefix, a read can sometimes be replaced by a previously stored value. For a materialized receiver, a specialization must still perform the assignment or reproduce its complete observable behavior.

## 4. Finding the assignment safely

In the CTK-JS-044 capture, the destination of the copy is `%16 = empty_object`. The source operation at offset 107 produces a value using the key that reaches the assignment at offset 111. The later assignments at 144 and 201 set a known name, `children`.

```text
source snapshot → next key k ──┬──→ iteration_load(source, k, proof) → value
                               │                                      │
new object → real destination ─┴───────────→ assign(destination, k, value)
                                                                    │
                                              select checked copy ←─┘
```

The compiler runs `selectConstruction` after `selectIteration` under the existing iteration option when inline caches are enabled. The two analyses are separately counted. The private literal-prefix selection is still independently available through the props option. The new compiled copy path is not enabled by ordinary PGO alone.

A candidate starts at a TJS `empty_object`. The pass inspects its users for direct assignments whose result is unused and whose continuation permits a returning call. Each candidate receives a parameter for the source value and a parameter for each distinct key definition. Reusing a parameter for the same SSA key makes the equality constraint explicit.

```text
assign(real, k, indexed(k, v))  →  copy(real, k, v)
```

A key used only for loading cannot authorize a different destination key. The graph rule requires both key operands to be identical. The compiler verifies SSA and checks the correspondence back to the original store before applying the replacement. The replacement is a TJS `construction_store` at the same location. Values are already evaluated. Neither the key expression nor the source getter needs to run again.

For an object with a selected copy, the pass also considers later direct assignments with literal names. It emits `named_store` with ordinary assignment semantics for supported keys. The existing named inline cache can handle own fields, additions and double representations. The special property `__proto__` and numeric names stay outside this named conversion.

## 5. How a dynamic destination cache works

An inline cache is a record of the conditions and action that made an earlier property operation succeed. A named store has a compile-time key. For a computed store the key is part of the dynamic evidence. Here the receiver's current map and the selected name jointly identify a candidate transition.

The feedback vector already represents a store entry with four words.

| Word | Evidence |
|---:|---|
| 0 | Receiver map before the property was added |
| 1 | Store handler encoding offset, transition and numeric representation |
| 2 | Target map after the addition |
| 3 | Prototype epoch for the validated addition |

The **prototype epoch** is a version used by the existing runtime to invalidate assumptions when a marked prototype changes. The dynamic cache can recover the key from the final descriptor of a validated addition's target map. This avoids extending the common vector format. The policy is limited to transitions that add a writable, ordinary field in the object's available storage.

The runtime helper `ConstructionStore` receives the actual receiver, key, value, vector, base index and entry count. It admits internalized strings, for which identity represents a canonical string. Other keys use the established general keyed operation. The essential steps are as follows.

```text
slot = base + (stringHash(key) & (entryCount - 1))
target = vector[slot].target
if target is a map and lastDescriptor(target).key == key:
    if StoreICHit(receiver, value, vector, slot, 1, false):
        return undefined
return UpdateStoreIC(receiver, key, value, vector, slot, 1, transitionOnly)
```

A matching hash finds a candidate. The descriptor check proves key identity. `StoreICHit` independently verifies the actual receiver map, the prototype epoch for the transition, and whether the value fits the field representation. A double field needs numeric storage. If a boxed number must be allocated, the existing store handler does that before changing the receiver's map.

The miss path is particularly important. The named-store entry point `StoreICMiss` begins by trying a map-based lookup, valid when the key is fixed. Calling that entry point after a dynamic key mismatch could reuse an entry for another name. The implementation factors the shared update logic into `UpdateStoreIC`. A dynamic collision enters that update directly.

The update performs the ordinary assignment. Only a suitable result verified by `TransitionHandler`, `MarkChain` and `ChainAllowsAddition` can populate the cache. An inherited setter could itself add a field to the receiver. Seeing that the field exists afterward does not establish that the next assignment may skip the setter. The prototype check remains necessary.

## 6. Capacity and collisions

The table size is a performance decision. Correct behavior must survive collisions. The runtime indexes a power-of-two table by low hash bits. Counting a static sample of ten names from `tools/bench-js/programs/react-ssr.driver.js` gives the following distribution using the hash in `apps/js/runtime/strings.rtq`.

| Slots per dynamic site | Distinct occupied slots | Vector storage at four 8-byte words per slot |
|---:|---:|---:|
| 4 | 4 | 128 bytes |
| 8 | 7 | 256 bytes |
| 16 | 9 | 512 bytes |
| 32 | 9 | 1,024 bytes |

Sixteen slots distinguish nine names, and doubling that table does not separate `tags` and `title`. Both select slot 8 at width sixteen. This particular collision is in the focused regression. The explicit `COPY_SLOTS` constant is independent of the four receiver entries used at ordinary named sites. The sample counts occupied slots, not hit rates. A single name can also be applied to several different receiver maps.

## 7. Correctness evidence

The test in `apps/js/test/construction.test.ts` uses a small copy function and a destination assignment with a constant name. It inspects the optimized TJS to establish that the new operation actually occurs and that the destination key is the key of the source iteration read. The program is executed natively and compared with Node.

The inputs vary property order, filtered names, numeric keys, and numeric and string values. Two names collide in the table. A source getter counts reads. The program installs an inherited destination setter, publishes the receiver through the setter, throws on one assignment, and then removes the setter. The output includes the read count, setter count and observed object identity. These are observables that a simple comparison of final field values could overlook.

The neighboring enumeration test also passed for named and indexed inheritance changes. TypeScript checking passed for the JS workspace. These are focused checks. A full conformance or release verdict has not been requested for this local series.

## 8. Costs in the renderer

The comparison uses a snapshot of the JS frontend at each commit. The 200-render input and training profile have the same digests as CTK-JS-044. The measured workload has 200 product rows, seed 12345 and 200 renders. Training used two renders of 50 rows with seed 54321. The native programs and Node 22.23.5 produced `51078 891038458`. Callgrind counts executed instruction references, abbreviated Ir.

The frontend reported six static assignment selections. This count includes compiled copies. A static selection can execute any number of times. The direct calls at the original sites give a separate view of what ran.

| Site in `exports.createElement` | CTK-JS-046 | CTK-JS-047 |
|---|---|---|
| 107, read source | 360,800 `LoadField` and 40,000 `JSGetKeyed` | Same |
| 111, write property | 400,800 `JSSetKeyed` | 360,800 `ConstructionStore` and 40,000 `JSSetKeyed` |
| 144, one child | 251,000 `JSSetNamed` | 40,201 `StoreICMiss` |
| 201, several children | 80,400 `JSSetNamed` | 80,201 `StoreICMiss` |
| 186, write child array | 280,800 `JSSetKeyed` | Same |

The two calls at 111 cost a combined 266,933,941 inclusive Ir after the change, compared with 293,781,334 before. The computed-key helper reduction was 26,847,393 Ir. There are still 40,000 ordinary stores in the general path. The 360,800 construction calls do not tell us how many checks hit inside the helper.

The named assignments account for a larger difference in direct helper traffic. The original calls at 144 and 201 cost 204,353,487 inclusive Ir. The remaining `StoreICMiss` calls at those sites cost 16,743,889 Ir. The name of the helper can be misleading. It can find a cached entry after the compiled first-entry check. Some necessary work also moved into the caller. Subtracting helper costs alone therefore overstates the reduction attributable to the named operations.

The child array at 186 is a separate problem. Ordinary assignment into holes can encounter inherited indexed setters. Neither a copied props key nor the fresh literal proof of CTK-JS-045 authorizes treating that assignment as a plain literal initialization.

| Snapshot | Total Ir | Reduction from preceding snapshot |
|---|---:|---:|
| CTK-JS-044, measured reference | 8,443,798,867 | — |
| CTK-JS-045, packed literals | 8,217,079,667 | 2.69% |
| CTK-JS-046, integer loop parameters | 8,131,401,067 | 1.04% |
| CTK-JS-047, guarded construction | 7,930,141,969 | 2.48% |

The net reduction across the series is **513,656,898 instructions, or 6.08%**. This is a comparison of whole native programs, including the host. Direct-call counts and inclusive costs explain where to investigate. They cannot separately establish how much wall time a transformation saves. The evidence also does not isolate independent speedups for the dynamic and named parts of the construction pass.

## 9. Design boundaries and reproduction

The implementation lives on `ctk-js-045/ssr-construction` in `/home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/js-023-v8-compare`. Commit `311a698` is the measured compiler. Commit `40b079f` gives the same sixteen-slot choice a separate constant and records the complete static key sample. The earlier nine-name tally omitted `items` from the outer page arguments.

- `apps/js/src/construction.ts` defines the local object graph, use classification, private prefix simplification and assignment projection.
- `apps/js/src/virtual.ts` owns escape analysis across control flow and reconstruction at bailout. `iteration.ts` supplies keyed reads. `tjs.ts` declares the new effectful store.
- `apps/js/src/whole.ts` selects the dependent pass, assigns vector entries and emits the runtime call. `apps/js/src/ics.ts` contains the existing named store lowering.
- `apps/js/runtime/ics.rtq` defines `ConstructionStore`, `StoreICHit`, `UpdateStoreIC` and the transition checks. `objects.rtq` contains the ordinary assignment path.
- `ttmp/2026/12/12/CTK-JS-047--model-javascript-object-construction-and-lifetime/sources` contains `count.json` and `key-slots.tsv`. Compare the same source offsets in the preceding ticket's count file.

With the CTK-JS-044 inputs available, these commands reproduce the isolated count and the focused native check from the repository root.

```bash
A=ttmp/2026/12/12/CTK-JS-045--initialize-fresh-packed-array-literals-directly
C=ttmp/2026/12/12/CTK-JS-047--model-javascript-object-construction-and-lifetime
batch bash "$A/scripts/01-count.sh" 311a698 "$C"
batch node --conditions=ctk-source --test apps/js/test/construction.test.ts
```

The main architectural result is that a local graph can express a useful relationship between two specialized JS operations while leaving control flow and exceptions in TJS. The long-term question is whether more objects can stay virtual until a specific escape. Answering it requires evidence about publication, control-flow joins and recovery. This implementation specializes the assignments that still need to operate on real objects.
