---
Title: Qualify the combined Common Lisp compiler and runtime
Ticket: CTK-CL-023
Status: active
Topics:
    - frontend
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Joint qualification of compilation, execution, bounded storage, transport and deployment
LastUpdated: 2026-12-16T04:49:08.970898556-05:00
WhatFor: Establish the evidence for the combined Common Lisp application
WhenToUse: Before changing activation, recovery or compiler behavior and before making release claims
---

# Qualify the combined Common Lisp compiler and runtime

## Objective

Make one deployment decision for the compiler that results from combining CL-019, CL-020, CL-021, CL-022 and the RET6 and RET7 reviews. The comparator is the independently qualified CL-018 compiler. Inspect the [design and implementation guide](design-doc/01-validating-deployment-and-language-behavior-after-compiler-and-runtime-integration.md), [implementation diary](log/01-implementation-diary.md), [tasks](tasks.md) and [changes](changelog.md).

The central question is whether code read and built under a live condition system can be reloaded into a bounded session, obtain a native target at first use, complete an optimized numeric loop and continue to produce the same Lisp observations after recovery and redefinition. The [frozen comparison](../../15/CTK-CL-018--common-lisp-release-qualification/reference/92-release-decision-candidate-matrix-and-reproducible-evidence.md) supplies the application and language baselines.
