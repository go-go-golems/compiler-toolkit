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
RelatedFiles: []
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
