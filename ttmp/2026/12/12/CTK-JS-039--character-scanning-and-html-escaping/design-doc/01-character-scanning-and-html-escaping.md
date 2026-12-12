---
Title: Character scanning and HTML escaping
Ticket: CTK-JS-039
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
LastUpdated: 2026-12-12T13:51:56.890023224-05:00
WhatFor: ""
WhenToUse: ""
---

# Character scanning and HTML escaping

## Start with the observable operation

```js
const match = /["'&<>]/.exec(text)
```

There were 8,445 calls from escapeTextForBrowser to CallFunction. A scalar first-match scan avoids backtracking stack setup. Replacing the entire escaper would require proving coercion and mutable JavaScript calls. Check all five symbols, no match, a surrogate pair, nonzero flags and a different pattern.

## What a local IR means

An intermediate representation (IR) records a program as operations with inputs and results. The original JavaScript source contains both the work of interest and other observable operations. We extract a small region, meaning a connected part of the compiler graph with explicit inputs and outputs. A value in static single assignment form (SSA) has a single definition. The same variable name in source can refer to several different SSA values. Use the identity of the definition to connect operations.

The JavaScript compiler first imports bytecode into Ign, then assigns representations such as tagged JavaScript values in TJS. Mid is the machine-oriented graph used by the backend. CTK-JS-033 showed how `tk.ir` can express a smaller vocabulary inside the application. Each input parameter of the local graph stands for a value in the enclosing graph. Projection puts the selected operation or plan back at the original site. The local graph can then be discarded.

```text
Existing path
    RegExpBuiltinExec → RegExpExecRaw → RegExpMatchAt

Proposed semantic vocabulary (pseudocode)
    search(pattern, subject, start) → guarded first_of(five UTF-16 code units) → match bounds or null

Selection
    extract eligible operations and preserve source locations
    validate graph structure and the domain conditions below
    select a cheaper implementation
    project the result at the same effect boundary
    otherwise keep the existing path
```

A verifier checks invariants, the conditions that must remain true for a transformation to be correct. `tk.std.verifySSA` can check graph structure. It cannot infer the following JavaScript-specific requirements from a machine type.

## Proof and fallback

Specialize the raw matcher only for the exact flag-free character class used by React. A match beginning at i returns [i,i+1] in the runtime register format. Preserve lastIndex handling, custom exec, conversion, HTML substitution and escaping order outside the region. The first unsupported pattern uses the original matcher.

A compile-time failure to establish eligibility leaves the original operation intact. A runtime guard tests facts that can change after compilation. Any slow path must observe the same effects in the same order. Retain roots for live tagged references across allocation. Preserve the source site so an investigation can recover the original bytecode offset.

## Implementation and evaluation

Start with apps/js/runtime/regexp-object.rtq RegExpBuiltinExec, runtime/regexp.rtq RegExpExecRaw, runtime/strings.rtq SeqCharAt, pinned react-ssr6.js lines 805–839. Use the existing application layer for domain semantics and the existing toolkit for graph construction. Do not add shared instructions solely for this experiment. Document any missing facility and the simplest way to address it locally.

The experimental API is `compileWhole(module, {profile, ssrExperiments: ["scan"]})`. Enable explicitly and measure separately from the sibling policies. The comparison input is the CTK-JS-023 pinned six-render program, the same profile and native host, with CTK-JS-033 enumeration enabled on both sides. Compare Node output, static selection, dynamic work where observable, and executable size. A benchmark checksum cannot establish safety on the counterexamples above. Use a focused test as well. Record a miss or a regression without silently expanding the domain.
