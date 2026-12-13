---
Title: Enumeration and indexed access
Ticket: CTK-JS-035
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/runtime/ssr-indexed.rtq
      Note: Guard and fallback
    - Path: repo://apps/js/src/ssr-indexed.ts
      Note: Local dependency slice and projection
    - Path: repo://ttmp/2026/12/12/CTK-JS-035--enumeration-and-indexed-access/scripts/01-indexed.mjs
      Note: Graph and attribution probe
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-12T13:51:53.541225757-05:00
WhatFor: ""
WhenToUse: ""
---

# Enumeration and indexed access

## Start with the observable operation

```js
for (const k in props) use(props[k])
```

The 030 edges table charges 13,542 JSGetKeyed calls to pushStartGenericElement and 12,024 to exports.createElement. The competing solution is the existing generic read. Check fallback under deletion, a getter and a changed prototype.

## What a local IR means

An intermediate representation (IR) records a program as operations with inputs and results. The original JavaScript source contains both the work of interest and other observable operations. We extract a small region, meaning a connected part of the compiler graph with explicit inputs and outputs. A value in static single assignment form (SSA) has a single definition. The same variable name in source can refer to several different SSA values. Use the identity of the definition to connect operations.

The JavaScript compiler first imports bytecode into Ign, then assigns representations such as tagged JavaScript values in TJS. Mid is the machine-oriented graph used by the backend. CTK-JS-033 showed how `tk.ir` can express a smaller vocabulary inside the application. Each input parameter of the local graph stands for a value in the enclosing graph. Projection puts the selected operation or plan back at the original site. The local graph can then be discarded.

```text
Existing path
    ForInNext(o,i,keys) → key; JSGetKeyed(o,key) → value

Proposed semantic vocabulary (pseudocode)
    next(receiver, position, list) → key; read(receiver, key) → value; checked_read(receiver, key, position) → value

Selection
    extract eligible operations and preserve source locations
    validate graph structure and the domain conditions below
    select a cheaper implementation
    project the result at the same effect boundary
    otherwise keep the existing path
```

A verifier checks invariants, the conditions that must remain true for a transformation to be correct. `tk.std.verifySSA` can check graph structure. It cannot infer the following JavaScript-specific requirements from a machine type.

## Proof and fallback

The position is a candidate descriptor number. Re-read the current map at the read. Require a matching descriptor name and an own data field. Use the existing representation-aware field loader. Hidden names, inherited names, numeric keys and deleted or redefined properties can break the correspondence. Fall back to one ordinary keyed read on every miss. Never move the read across a call.

A compile-time failure to establish eligibility leaves the original operation intact. A runtime guard tests facts that can change after compilation. Any slow path must observe the same effects in the same order. Retain roots for live tagged references across allocation. Preserve the source site so an investigation can recover the original bytecode offset.

## Implementation and evaluation

Start with apps/js/runtime/keys.rtq ForInNext, runtime/objects.rtq GetProperty, src/whole.ts get_keyed. Use the existing application layer for domain semantics and the existing toolkit for graph construction. Do not add shared instructions solely for this experiment. Document any missing facility and the simplest way to address it locally.

The experimental API is `compileWhole(module, {profile, ssrExperiments: ["indexed"]})`. Enable explicitly and measure separately from the sibling policies. The comparison input is the CTK-JS-023 pinned six-render program, the same profile and native host, with CTK-JS-033 enumeration enabled on both sides. Compare Node output, static selection, dynamic work where observable, and executable size. A benchmark checksum cannot establish safety on the counterexamples above. Use a focused test as well. Record a miss or a regression without silently expanding the domain.

## The actual dependency graph

A direct identifier match on the receiver would miss a common case. In the archived CTK-JS-027 `exports.createElement` TJS stage, an excerpt of the instructions for `config[propName]` reads as follows. The offsets are bytecode offsets, and the numbers prefixed by % are compiler values in this particular graph.

```text
 34   %36 = runtime_call ToObject %6
      %37 = runtime_call ForInEnumerate %36
 48   %51 = runtime_call ForInNext %36, %10, %37
      ... hasOwnProperty.call and reserved-name checks ...
107   %66 = runtime_call JSGetKeyed %6, %51
```

`%6` is the original configuration argument. `%36` wraps it for enumeration. For an object the wrapper operation returns the same object (`runtime/values.rtq:183–192`). For a primitive, use the original argument on the slow path. `%10` is the current iteration position. `%37` is the list of names, which CTK-JS-033 may produce with `SSREnumerate`. The optimization depends on `ForInNext` and works with either list producer.

The rule in `apps/js/src/ssr-indexed.ts` is `read(o, key@next(o, i, list))`. A repeated pattern variable demands identical SSA values. The binding `key@` captures the result of the next operation, so projecting the rule need not run it twice. A different receiver becomes a separate parameter. The local rule will then leave the read alone.

```text
Enclosing graph                      Temporary graph
ForInNext(holder, i, keys)           k = next(o, i, list)
           |                               |
           | calls and branches            |
           v                               v
JSGetKeyed(receiver, key)            read(o, k)
                                            |
                                     checked_read(o, k, i)
                                            |
Replace only this read  <-------------------+
SSRGetEnumerated(receiver, key, i)
```

The small graph contains dependencies, not the entire execution sequence. Earlier calls retain their locations and effects. The project-specific check requires a single next, a checked read using its original receiver, name and position, and return of that read. SSA verification alone can accept a well-formed graph in which the wrong index is passed.

## Why the fast read works

`apps/js/runtime/ssr-indexed.rtq` accepts an object and a small integer position. Reject dictionary properties and out-of-range positions. Read `DescriptorKey` and require identity with the current key, then require a data field. The descriptor's field number can differ from the descriptor position. `LoadField` decodes the actual location, including out-of-object storage, and copies a mutable double box as required by `runtime/maps.rtq:219–252`. All other paths call `JSGetKeyed` once. Deletion can uncover an inherited property. Redefinition can install a getter. Neither case justifies returning the old value.

The pass accepts `runtime_call JSGetKeyed` and two-operand, non-bailing `keyed_load` with a direct `ForInNext` result. In the archived `pushStartGenericElement` graph, the read at offset 66 instead has a bailout state. The compiler's load elimination treats this read as neutral (`apps/js/src/maps.ts:117`). Introducing an arbitrary getter on the miss path would break that premise. The generic copy receives a block argument. Tracing block arguments through resumes is outside this experiment.

## Focused evidence and framework lessons

Run `TK_CHECKS=1 node --conditions=ctk-source "$T/scripts/01-indexed.mjs"` with T set to the 035 ticket directory. It checks both positive shapes, a different receiver, idempotence, the original location and origin. `node "$T/scripts/case.js"` prints the differential oracle. In particular, deletion reveals `a=8` and the new getter produces `a=3` exactly once.

The pattern matcher already handles identity constraints, and the local operations have typed builders. The weaker part is the boundary into TJS. Its dynamically installed operations are not all visible in the inferred operation union. The local pass must still inspect builtin strings, the bailout contract and source locations. A project-local typed accessor for reading constraints on existing TJS operations would help both this selector and the earlier 033 enumeration pass. A new Mid instruction would not restore the relationship lost at that boundary.
