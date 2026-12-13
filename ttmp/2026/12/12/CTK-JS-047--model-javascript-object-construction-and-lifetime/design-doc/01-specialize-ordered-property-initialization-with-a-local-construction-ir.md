---
Title: Specialize ordered property initialization with a local construction IR
Ticket: CTK-JS-047
Status: complete
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/runtime/ics.rtq
      Note: Prototype and field checks
    - Path: repo://apps/js/src/construction.ts
      Note: Private prefixes and checked dynamic copies
    - Path: repo://apps/js/src/iteration.ts
      Note: Source-side key identity
    - Path: repo://apps/js/src/virtual.ts
      Note: Existing object lifetime proof
    - Path: repo://apps/js/src/whole.ts
      Note: Selection and feedback vector allocation
    - Path: repo://apps/js/test/construction.test.ts
      Note: Focused test for copied names and effects
ExternalSources: []
Summary: Use a JS-local construction graph to distinguish virtual, fresh and observable objects and select checked assignments during property iteration.
LastUpdated: 2026-12-12T20:24:57.438851459-05:00
WhatFor: Optimize the destination half of the property-copy loop measured in CTK-JS-044.
WhenToUse: While changing construction, inline caches, virtual objects or iteration.
---

# Specialize ordered property initialization with a local construction IR

## 1. Problem and decision

React creates an element by copying selected properties into a fresh object. In the measured bundle, line 342 of `exports.createElement` reads `config[propName]` and assigns it to `props[propName]`. A later branch assigns `props.children`. In CTK-JS-044 the read at bytecode 107 used `LoadField` 360,800 times. The destination at 111 still used `JSSetKeyed` for every one of its 400,800 executions. At 144 and 201 there were another 331,400 calls to `JSSetNamed`. [The joined trace](../../CTK-JS-044--profile-the-remaining-react-ssr-gap-against-node/sources/exports.createElement.json) and [all call origins](../../CTK-JS-044--profile-the-remaining-react-ssr-gap-against-node/sources/sites.tsv) attribute 293,781,334 and 204,353,487 inclusive instruction references respectively. Their total is 5.90% of CTK's recorded instructions. It includes necessary work and sites in generic code.

The proposal is to use a local object-construction graph to recognize the destination of an iteration copy and later named assignments to that same object. Keep a real object whenever identity can be observed. At each selected store, cache the transition of the **destination** under the actual key. A transition is a change from the map describing an object's current layout to the map that includes one more field.

The source and destination can have different keys, key order, field offsets and representations. A skipped React key alone can change every subsequent destination offset. Applying the source's descriptor to the destination would be incorrect.

## 2. Placement in the compiler

An IR is a set of operations with operands and effects. A local IR in this project extracts just enough relationships from the JavaScript graph to answer a narrower question. TJS, the typed JavaScript IR, owns control flow, exceptions and the state required to resume execution after speculation fails. Mid already has all necessary memory and call operations.

```text
Ign → TJS → inline calls → virtual objects → split accesses → eliminate repeated loads
             ↓                   ↓
        expose uses        keep real on escape
                                    ↓
       iteration graph → source read by field position
                                    ↓
       construction graph → destination assignment checked by map and key
                                    ↓
       TJS named_store / construction_store → Mid → native
```

[virtual.ts](../../../../../../apps/js/src/virtual.ts) already replaces a nonescaping object with a value per field. On a bailout it reconstructs an object from those values in the correct order. That analysis owns the control-flow proof that all incoming paths have a consistent ordered shape. [ssr-props.ts at the baseline](https://github.com/go-go-golems/compiler-toolkit/blob/91b6357/apps/js/src/ssr-props.ts) already models a straight-line prefix of literal definitions. Consolidate its local graph and the classification of object uses in `construction.ts`. Leave the hard control-flow analysis and rebuilding of virtual objects in `virtual.ts`.

### Lifetime and effect boundaries

The decision to materialize determines when a JavaScript object must exist in memory. A definition that cannot run JavaScript and an ordinary assignment have different observable effects. A prototype setter on an assignment can obtain `this`, retain it, throw, or change prototype state. Even when a copy does not explicitly return its destination, such assignments must operate on a real object unless a separate guard establishes safety.

| Use of the allocated value | Representation decision |
|---|---|
| Own literal definition or known field read | Eligible for existing virtual-object analysis or simplification of an unobserved prefix |
| Bailout state | Preserve the existing reconstruction decision in `virtual.ts` |
| Computed copy with the same source and destination key | Materialize, leave the original assignment in place and select a checked transition candidate |
| Named assignment to the same destination | Reuse the ordinary named store cache, including its prototype checks |
| Object passed to other code, returned, used as a value or merged | Require identity and end private-object assumptions |

The graph describes dependency and lifetime. Its order must never be taken as the order of mutually exclusive arms or iterations. Only literal simplifications inside the original one-block prefix can combine definitions. The checked stores remain at the corresponding source sites. This preserves assignment order even when the object is already visible outside its creator.

## 3. Supported input and selection

A candidate starts at a TJS `empty_object`. Require an actual `JSSetKeyed(object, key, value)` whose value is the result of a property read at **the same SSA key**. In the selected build the read is an `iteration_load`. An SSA value means one specific definition in this function. An equivalent-looking string or a source-level variable name is insufficient. The destination must be the original allocation value. Generic resume parameters without that direct relationship stay on their existing path. Named assignments must be `JSSetNamed` with a constant string to that same allocation. Preserve special keys in their ordinary path. Replacements require an unused result and a site that already allows arbitrary returning JavaScript. Retain all other operators and operand evaluation. Array-index writes into holes in `Array(childrenLength)` at offset 186 are outside this domain.

The recorded graph contains these bindings.

```text
%16  = empty_object
%51  = IterationNext(source, index, snapshot)
%520 = iteration_load(config, %51, proof)
JSSetKeyed(%16, %51, %520)
JSSetNamed(%16, "children", child)
```

The local graph gives the allocation a state, names the source read's key as an input, and classifies uses. Select a dynamic store only if the graph ties the copied key and value to the original assignment. Verify the graph before applying edits. Use the toolkit's origin metadata and keep the original source locations. [iteration.ts](../../../../../../apps/js/src/iteration.ts) supplies the read and retains its own fallback when a getter or changed map invalidates the field proof. The copy cannot rely on the source still having its former layout after a read.

## 4. Executing the stores

An inline cache records how a previous property operation was performed. [The existing runtime](../../../../../../apps/js/runtime/ics.rtq) represents each store entry by the old receiver map, a compact handler encoding the offset and representation, a target map for additions, and a prototype epoch. The epoch changes when a marked prototype changes shape. Named caches know the key statically. When a single site sees many keys a match on the old map alone is unsound. Many additions begin with an empty object.

Use the same four-word entry and include **key equality** in the dynamic hit test. For a transition, the last own descriptor in the target map contains the exact internalized key. That is the additional evidence needed here. Restrict the dynamic cache to transitions. Ordinary overwrites and out-of-object additions stay in the runtime. The existing representation checks, epoch checks, allocation of a private double box and clearing of double entries on generalization still apply. The feedback vector holds tagged values that the collector can trace.

```text
if key cannot use identity comparison:
    perform ordinary keyed assignment
otherwise:
    select a candidate entry using the string hash
    if receiver map matches and cached addition's descriptor key is identical:
        try the normal store hit including prototype epoch and value checks
        on success return
    perform the assignment once
    if old and new maps describe a plain in-object addition for this key:
        validate the prototype chain and record a transition entry
```

A collision is a miss. Recheck the key before invoking any existing helper that assumes a statically known property. Reuse `TransitionHandler`, `MarkChain`, `ChainAllowsAddition` and `SetICEntry`. Never retain raw addresses across allocation. On an inherited setter or a throwing read, preserve exactly the original effect, including whether control reaches the next assignment. Named sites can directly reuse TJS `named_store` and [lowerNamedStore](../../../../../../apps/js/src/ics.ts#L183) with ordinary assignment semantics.

The existing per-site polymorphism bound is four in whole.ts. The [static key sample](../sources/key-slots.tsv) includes the nine names in the row and component code plus the outer Page argument `items`. Using the runtime's `ComputeHashField` gives four distinct buckets with four slots, seven with eight, nine with sixteen and nine with thirty-two. Choose sixteen for a keyed site. The mask in the runtime requires a power of two. The larger table did not separate `tags` and `title`. Four words per entry at eight bytes per word give 512 bytes per site. Keep the named sites at the existing bound. This spacing concerns hit rate only, never correctness. Report actual outcomes and costs before making any broader default.

## 5. Alternatives and evidence

Simply re-enabling named caches would address the two fixed names but miss the larger dynamic store. Generalizing the ordinary keyed store everywhere would add work to array operations and unknown object shapes. A bounded pass selected after iteration limits that surface. Preallocating a final map would require proving the key sequence, order of the initializers and observability of every intermediate state. This workload skips some source keys and can invoke user code. Current iteration evidence makes an individual guarded assignment a better first step.

Keep `props` useful independently for unobserved literal prefixes. The existing iteration selection can invoke construction after source recognition, with a distinct count for the new selections. No selector inspects a React function name. Reuse the JS frontend's representation of operations and the runtime's existing barriers. This change needs no shared Mid extension.

### Validation

- Compare one native program with Node. Exercise repeated copies into fresh objects, differing first keys, a skipped key, inherited setters and their removal, getters, a numeric key, and different value representations. Inspect the resulting TJS operators to ensure an optimized path is tested.
- Match the CTK-JS-044 200-render workload and profile with earlier tickets in the same branch included. Judge the incremental effect against the result immediately before this ticket. Check the output and the selected sites. Separate the behavior of the generic resume copies. Report cumulative and incremental numbers separately.
- Review `virtual.ts`'s original eligibility proof, runtime invalidation and every use of the original assignment's exception path. An optimization whose source expression is evaluated twice is wrong even if ordinary checksums still match.

### Later

- Consider partial escape through branches once a measured opportunity justifies changing the virtual-object control-flow proof.
- Measure whether hot string-key collisions justify another cache organization before changing the common IC layout.
