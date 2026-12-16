---
Title: Common Lisp compiler diagnostics and phase effects
Ticket: CTK-CL-021
Status: active
Topics:
    - frontend
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Make compiler diagnostics useful to a Lisp build driver across nested compilations and file phases."
LastUpdated: 2026-12-16T03:25:03.111242985-05:00
WhatFor: "Maintain compilation results and recoverability across independent compiler calls."
WhenToUse: "Use when investigating a misleading warning, a failed compilation or an unexpected file effect."
---

# Common Lisp compiler diagnostics and phase effects

## Scope

Track the Lisp-visible contract for `COMPILE` and `COMPILE-FILE`, including locally handled conditions and nested invocations. Compare the existing behavior with SBCL before changing production code. Exercise a multi-file ASDF system, including a producer edit and a load into a new world.

## Reading order

1. [The implementation guide](./design-doc/01-compile-time-diagnostics-recovery-and-phase-effects-in-a-real-asdf-system.md) explains the model and tests.
2. [The diary](./log/01-compiler-diagnostics-and-phase-effects-diary.md) records the exact commands, failures and commits.
3. [The tasks](./tasks.md) track implementation and [the changelog](./changelog.md) records milestones.
4. [The checkpoint](./sources/06-checkpoint.txt) covers both architectures. [The observation counts](./sources/06-observations.txt) summarize the ten additional jobs and can be reproduced with [the counting script](./scripts/03-observations.sh).
