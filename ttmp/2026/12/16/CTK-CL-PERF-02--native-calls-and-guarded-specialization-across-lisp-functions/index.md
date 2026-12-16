---
Title: Native calls and guarded specialization across Lisp functions
Ticket: CTK-CL-PERF-02
Status: active
Topics:
    - frontend
    - backend
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-02--native-calls-and-guarded-specialization-across-lisp-functions/design-doc/01-keeping-arithmetic-calls-in-native-code-across-live-definitions.md
      Note: Design and implementation guide
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-ROADMAP--common-lisp-performance-roadmap/design-doc/01-making-common-lisp-programs-fast-to-build-start-and-run.md
      Note: Project roadmap
ExternalSources: []
Summary: Remove repeated host transitions for arithmetic helpers whose live definitions can be proved and guarded.
LastUpdated: 2026-12-16T10:25:03.070959829-05:00
WhatFor: Native calls and guarded specialization across Lisp functions
WhenToUse: Start with observed interprocedural calls and stop at the first unsupported effect.
---

# Native calls and guarded specialization across Lisp functions

**CTK-CL-PERF-02** · Milestone B • execution

Remove repeated host transitions for arithmetic helpers whose live definitions can be proved and guarded. Start with observed interprocedural calls and stop at the first unsupported effect.

Read the [analysis and implementation guide](../CTK-CL-PERF-02--native-calls-and-guarded-specialization-across-lisp-functions/design-doc/01-keeping-arithmetic-calls-in-native-code-across-live-definitions.md) first. The guide is published. The implementation tasks are tracked separately.

## Dependencies

[Performance roadmap](../CTK-CL-PERF-ROADMAP--common-lisp-performance-roadmap/design-doc/01-making-common-lisp-programs-fast-to-build-start-and-run.md)

- [CTK-CL-PERF-01 · Common Lisp performance measurement and workload attribution](../CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/design-doc/01-measuring-compiler-cost-execution-and-memory-on-matched-common-lisp-workloads.md)

## Working records

- [Implementation checklist](tasks.md)
- [Design diary](log/01-design-diary.md)
- [Guarded call implementation diary](log/02-guarded-call-implementation-diary.md)
- [RET8 ownership decision, experiments and results](reference/01-ret8-review-of-arithmetic-helper-boundaries-costs-and-qualification.md)
- [Changelog](changelog.md)

## Reader copy

`CTK-CL-PERF-02 Guarded calls and specialization.pdf -> /ai/2026/12/16/Compiler-Toolkit/Common-Lisp/Performance`
