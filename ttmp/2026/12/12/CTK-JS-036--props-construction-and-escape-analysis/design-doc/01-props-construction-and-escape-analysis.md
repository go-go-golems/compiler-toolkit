---
Title: Props construction and escape analysis
Ticket: CTK-JS-036
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/src/ssr-props.ts
      Note: Build and project fresh definition prefixes
    - Path: repo://apps/js/src/virtual.ts
      Note: Whole-object escape policy
    - Path: repo://ttmp/2026/12/12/CTK-JS-036--props-construction-and-escape-analysis/scripts/01-probe.mjs
      Note: Graph-level evidence and counterexamples
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-12T13:51:54.395383192-05:00
WhatFor: ""
WhenToUse: ""
---

# Props construction and escape analysis

## Start with the observable operation

```js
const p = {}; p.id = id; p.title = title; return p.id
```

The renderer builds a fresh props object and passes it to ReactElement. This is a real escape unless subsequent uses are understood. Compare the local proof with the existing virtualizer. A narrow success on a fixture and no eligible production site is useful evidence.

## What a local IR means

An intermediate representation (IR) records a program as operations with inputs and results. The original JavaScript source contains both the work of interest and other observable operations. We extract a small region, meaning a connected part of the compiler graph with explicit inputs and outputs. A value in static single assignment form (SSA) has a single definition. The same variable name in source can refer to several different SSA values. Use the identity of the definition to connect operations.

The JavaScript compiler first imports bytecode into Ign, then assigns representations such as tagged JavaScript values in TJS. Mid is the machine-oriented graph used by the backend. CTK-JS-033 showed how `tk.ir` can express a smaller vocabulary inside the application. Each input parameter of the local graph stands for a value in the enclosing graph. Projection puts the selected operation or plan back at the original site. The local graph can then be discarded.

```text
Existing path
    empty_object → stores → loads or escape

Proposed semantic vocabulary (pseudocode)
    create → put(key,value) → get(key) → expose; a local field environment can forward proven reads

Selection
    extract eligible operations and preserve source locations
    validate graph structure and the domain conditions below
    select a cheaper implementation
    project the result at the same effect boundary
    otherwise keep the existing path
```

A verifier checks invariants, the conditions that must remain true for a transformation to be correct. `tk.std.verifySSA` can check graph structure. It cannot infer the following JavaScript-specific requirements from a machine type.

## Proof and fallback

An escape means code outside the region can observe identity or modify the object. Stop the proof at unknown uses, aliasing, calls, control merges and relevant bailout states. A write may trigger an inherited setter. Preserve observable stores and only use properties proven to be own data, for example literal definitions. Test redefinition, a setter and an escaping object.

A compile-time failure to establish eligibility leaves the original operation intact. A runtime guard tests facts that can change after compilation. Any slow path must observe the same effects in the same order. Retain roots for live tagged references across allocation. Preserve the source site so an investigation can recover the original bytecode offset.

## Implementation and evaluation

Start with apps/js/src/virtual.ts virtualizeAll, src/maps.ts eliminateAllLoads, pinned react-ssr6.js lines 338–354. Use the existing application layer for domain semantics and the existing toolkit for graph construction. Do not add shared instructions solely for this experiment. Document any missing facility and the simplest way to address it locally.

The experimental API is `compileWhole(module, {profile, ssrExperiments: ["props"]})`. Enable explicitly and measure separately from the sibling policies. The comparison input is the CTK-JS-023 pinned six-render program, the same profile and native host, with CTK-JS-033 enumeration enabled on both sides. Compare Node output, static selection, dynamic work where observable, and executable size. A benchmark checksum cannot establish safety on the counterexamples above. Use a focused test as well. Record a miss or a regression without silently expanding the domain.

## Implemented boundary and reasons

The opening assignment example is deliberately ineligible. An inherited setter may run during assignment. A JavaScript object literal defines own data properties. This distinction gives us a useful smaller region. In the focused fixture, a function builds a literal and returns the object along with a property read.

```js
const p = {id: value, title: "Tea", color: value};
const id = p.id;
return [id, p];
```

The usual virtualizer in `apps/js/src/virtual.ts` replaces nonescaping objects with field values. Passing `p` to an array store makes its identity observable. This experiment leaves the allocation real, and reasons about its private construction before that store.

`whole.ts` lowers computed literal fields using temporary definitions of `undefined`. These establish the insertion order of the names before the runtime values are known. The next definitions supply the actual values. When a value is already available earlier, the compiler can merge the two stores at the first position.

```text
local graph                external operands
p0 = fresh
p1 = define(p0, "id",    a0)    a0 = undefined
p2 = define(p1, "title", a1)    a1 = "Tea"
p3 = define(p2, "color", a2)    a2 = undefined
p4 = define(p3, "id",    a3)    a3 = value
p5 = define(p4, "color", a4)    a4 = value
r  = read(p5, "id")

projected TJS
p = empty_object
define p.id    = value
define p.title = "Tea"
define p.color = value
use value in place of r
```

The states p0 through p5 describe a single receiver at successive program points. Each parameter identifies one original store operand. They are symbolic, so no heap objects are allocated by the local IR. The graph is transient and `tk.std.verifySSA` checks its structure. The selector walks the local definitions in program order, keeps the most recent surviving store per key and applies edits to the parent TJS graph. The state chain describes order. The scan, one-block restriction and receiver checks establish the domain proof.

- Keep only `empty_object` followed by ordinary literal definitions and the three literal constant kinds. Stop at the first unknown operation, including calls, branches, bailout states or an ordinary assignment. Exclude numeric indices and `__proto__`.
- Merge only if the previous source was the undefined oddball and the replacement already dominates the first store. A same-block value must precede the original store. If it came from outside this block, its original valid use later in this straight block already requires dominance.
- The optional first read may be replaced with the latest stored value only when that key has been defined, no bailout argument is present and the receiver is still private. The pass never reads from an unknown prototype. Projection uses the existing definition and its location.

Early replacement can produce a different internal field representation. The generated code still uses the existing definition handler and cache machinery. A compiler assuming that every map remains identical across this rewrite would require additional checks. A local pass matching these instructions directly without extracting a graph could implement the same algorithm. The small IR gives an inspectable vocabulary and ordering, but no independent proof of getter safety. Existing `virtual.ts` remains responsible for materializing nonescaping objects at deoptimization points.

## Reproduction

From the compiler root, with T set to this ticket directory, run the small graph probe and Node oracle.

```sh
TK_CHECKS=1 node --conditions=ctk-source "$T/scripts/01-probe.mjs"
node "$T/scripts/case.js"
```

The graph probe changed five operations across the fixture. The function `build` went from five named stores and one named read to three stores, no named read and one retained allocation. The assignment function was identical. The reads after mutation and redefinition were still present. A second application selected zero operations.

Node printed the following.

```text
red Tea red id,title,color
changed
3 undefined 7
getter
```

Reproduction of the native experiment is coordinated under CTK-JS-035. A static reduction in the fixture cannot establish how often this shape occurs in the renderer.
