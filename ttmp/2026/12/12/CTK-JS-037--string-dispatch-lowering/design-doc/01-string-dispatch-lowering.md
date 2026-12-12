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
RelatedFiles:
    - Path: repo://apps/js/src/ssr-dispatch.ts
      Note: Extraction and emission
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

## Implemented graph and decision rule

`apps/js/src/ssr-dispatch.ts` builds an arm for each case. The arm consumes the same checked value, contains an integer image address and names the original exit by ordinal. A variadic choose node groups those arms. The enclosing compiler owns the actual control-flow edges. This avoids copying branch bodies into a local graph and preserves ordinary fallback behavior.

```text
checked subject -> arm(address=51, exit=0) ---+
                -> arm(address=11, exit=1) ---+-> choose -> return
                -> arm(address=91, exit=2) ---+
                -> arm(address=31, exit=3) ---+
```

An ordinal identifies a destination even after sorting by numeric address. These integers are tagged string identities assigned by `Image.string`, not character codes. A partition tests whether the subject is below the midpoint. The right partition includes the pivot. At a leaf compare equality and branch to the corresponding original case or the group's original miss edge. A string between two addresses misses. The addresses do not need to be contiguous.

For n distinct literals the maximum number of comparisons is `ceil(log2(n)) + 1`. Only select this when the bound is less than n. Two cases in the introductory example show the shape but remain linear. The six-case fixture crosses the derived threshold. Configurations heavily favoring the first case may lose.

Extraction refuses a repeated literal and any edge with arguments. Each bypassed block must have one predecessor and exactly a constant, one identity comparison and its branch. Single-use checks prevent those definitions from becoming unavailable to other blocks. The original checked subject still dominates the replacement. The first block retains all effects. The existing reachability pass removes the bypassed blocks.

Run `TK_CHECKS=1 node --conditions=ctk-source "$E/scripts/01-tree.mjs"` for the unsorted-address example. The ticket's `case.js` separates training from observation. The harness uses the hot-entry threshold in `apps/js/src/narrow.ts` and includes both noncanonical and nonstring cases after training.

The graph improves auditability of the case-to-destination relation. A plain list would implement this one algorithm more directly. A second lowering policy, such as ordering cases by observed frequency, could reuse the same region. The current emitter intentionally leaves application-specific logic out of Mid.
