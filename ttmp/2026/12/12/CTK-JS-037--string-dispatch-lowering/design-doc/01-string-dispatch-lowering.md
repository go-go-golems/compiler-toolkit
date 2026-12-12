---
Title: String dispatch lowering
Ticket: CTK-JS-037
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
LastUpdated: 2026-12-12T13:51:55.228422577-05:00
WhatFor: ""
WhenToUse: ""
---

# String dispatch lowering

## Start with the observable operation

```js
switch (tag) { case "div": return 1; case "span": return 2; default: return 0 }
```

CTK-JS-029 removed generic equality calls from getChildFormatContext, leaving fourteen identity comparisons under one guard. A shorter worst path can still lose to a frequent early case. Exercise all hits, a miss, a freshly built equal string and an unchecked input.

## What a local IR means

An intermediate representation (IR) records a program as operations with inputs and results. The original JavaScript source contains both the work of interest and other observable operations. We extract a small region, meaning a connected part of the compiler graph with explicit inputs and outputs. A value in static single assignment form (SSA) has a single definition. The same variable name in source can refer to several different SSA values. Use the identity of the definition to connect operations.

The JavaScript compiler first imports bytecode into Ign, then assigns representations such as tagged JavaScript values in TJS. Mid is the machine-oriented graph used by the backend. CTK-JS-033 showed how `tk.ir` can express a smaller vocabulary inside the application. Each input parameter of the local graph stands for a value in the enclosing graph. Projection puts the selected operation or plan back at the original site. The local graph can then be discarded.

```text
Existing path
    check_internalized_string → string_identity → br → next literal test

Proposed semantic vocabulary (pseudocode)
    case(checked value, literal, destination) repeated in source order → dispatch plan with explicit miss edge

Selection
    extract eligible operations and preserve source locations
    validate graph structure and the domain conditions below
    select a cheaper implementation
    project the result at the same effect boundary
    otherwise keep the existing path
```

A verifier checks invariants, the conditions that must remain true for a transformation to be correct. `tk.std.verifySSA` can check graph structure. It cannot infer the following JavaScript-specific requirements from a machine type.

## Proof and fallback

Only reorder a chain whose intermediate blocks perform pure literal tests on the same checked SSA value. Reject secondary predecessors, carried values and duplicate literals unless the first match is explicitly preserved. The original string guard must still run. It handles equal strings with different storage. Use a balanced comparison plan over stable image identities and compare with existing linear branches.

A compile-time failure to establish eligibility leaves the original operation intact. A runtime guard tests facts that can change after compilation. Any slow path must observe the same effects in the same order. Retain roots for live tagged references across allocation. Preserve the source site so an investigation can recover the original bytecode offset.

## Implementation and evaluation

Start with apps/js/src/whole.ts checkedString and lowerWholeBody, src/image.ts Image.string, CTK-JS-029 sources/comparison.json. Use the existing application layer for domain semantics and the existing toolkit for graph construction. Do not add shared instructions solely for this experiment. Document any missing facility and the simplest way to address it locally.

The experimental API is `compileWhole(module, {profile, ssrExperiments: ["dispatch"]})`. Enable explicitly and measure separately from the sibling policies. The comparison input is the CTK-JS-023 pinned six-render program, the same profile and native host, with CTK-JS-033 enumeration enabled on both sides. Compare Node output, static selection, dynamic work where observable, and executable size. A benchmark checksum cannot establish safety on the counterexamples above. Use a focused test as well. Record a miss or a regression without silently expanding the domain.
