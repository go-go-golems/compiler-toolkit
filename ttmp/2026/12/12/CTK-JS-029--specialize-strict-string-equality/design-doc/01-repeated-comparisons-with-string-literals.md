---
Title: Repeated comparisons with string literals
Ticket: CTK-JS-029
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
LastUpdated: 2026-12-12T13:02:59.238614778-05:00
WhatFor: ""
WhenToUse: ""
---

# Repeated comparisons with string literals

## Goal and domain

Compile JavaScript strict equality with a string literal and a profiled string operand. Use the existing speculative whole-program region. Keep the generic operation for unsupported comparisons, widened versions and failed sites. JavaScript compares strings by code units. Address equality is sufficient only for canonical objects. Image.string interns literal text, including the empty string root. Training records string kinds but cannot establish canonical representation.

## Design

Emit a check of the dynamic tagged operand before a profiled comparison. Exclude tagged small integers before loading a map. Accept the two internalized string maps. On failure resume before the comparison in the existing generic region so JavaScript values compare normally and earlier effects are preserved. In the success path compare the two tagged words. Reuse the checked value only for the same SSA definition when the original check dominates the use. A sibling branch can bypass a check and must establish its own proof.

The previous runtime-only experiment reduced the six-render instruction count by 8.60% but increased work for retryNode. It kept the outer calls and the tests on both operands. A per-site inline test would repeat the same load throughout a switch. The existing dominator analysis allows reuse without hoisting the first check above earlier effects.

## Validation

A focused native fixture will train with string comparisons, check that a single proof reaches multiple literal tests, then run with equal strings constructed at runtime, a different type and a path that bypasses an earlier comparison. Compare the four measured callers against CTK-JS-027 and the two individual PCs against CTK-JS-028. Use the same 200-render benchmark on uu against Node for the decision.
