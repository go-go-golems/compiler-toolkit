---
Title: Common Lisp semantic compiler
Ticket: CTK-CL-010
Status: active
Topics:
    - frontend
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-14T23:19:03.29225131-05:00
WhatFor: ""
WhenToUse: ""
---

# Common Lisp semantic compiler

Compile a live Common Lisp reader occurrence to a backend-independent program with explicit binding identities, ordinary lambda lists, multiple-value demand, nonlocal control and checked closure captures. CTK-CL-007, CTK-CL-008 and CTK-CL-009 supply the input. CTK-CL-011 consumes the result.

- [Implementation guide](design-doc/01-compiling-common-lisp-forms-to-lexical-identities-and-closure-plans.md)
- [Contract shared with the VM](scripts/core-contract.ts)
- [Review notes](reference/01-compiler-design-review-notes.md)
- [Investigation diary](log/01-implementation-diary.md)
- [Tasks](tasks.md) and [changes](changelog.md)
