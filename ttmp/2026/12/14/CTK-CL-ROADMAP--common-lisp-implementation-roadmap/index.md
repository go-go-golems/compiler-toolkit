---
Title: Common Lisp implementation roadmap
Ticket: CTK-CL-ROADMAP
Status: active
Topics:
    - frontend
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Engineering an interactive Common Lisp implementation"
LastUpdated: 2026-12-14T23:19:02.985584401-05:00
WhatFor: "Engineering an interactive Common Lisp implementation"
WhenToUse: "Read before planning or changing this subsystem."
---

# Common Lisp implementation roadmap

[Design and implementation guide](design-doc/01-engineering-an-interactive-common-lisp-implementation.md) · [Work list](tasks.md) · [Diary](log/01-implementation-diary.md) · [Changes](changelog.md)

## Current sequence

The baseline is `6c90fb0`. The first integration target is a captured, mutable counter retained across compilation and collection. Changes in direction belong here and in the decision history below.

| Owner | Work | Dependency |
|---|---|---|
| [CTK-CL-007](../CTK-CL-007--persistent-common-lisp-world-and-definition-cells/index.md) | Symbol identity, namespaces and definitions | Heap contract |
| [CTK-CL-008](../CTK-CL-008--precise-common-lisp-heap-and-collection/index.md) | Stable handles, collection, roots | Word representation |
| [CTK-CL-009](../CTK-CL-009--common-lisp-reader-and-printer/index.md) | Read and print objects with source occurrences | 007 and 008 |
| [CTK-CL-010](../CTK-CL-010--common-lisp-semantic-compiler/index.md) | Binding analysis and closure plans | 009 |
| [CTK-CL-011](../CTK-CL-011--common-lisp-execution-and-interactive-evaluation/index.md) | Executable bytecode and persistent interactive session | 007 through 010 |
| [CTK-CL-RET1](../CTK-CL-RET1--review-lisp-runtime-and-compiler-boundaries/index.md) | Reconsider the boundary across those clients | Live workload |
| [CTK-CL-RET2](../CTK-CL-RET2--review-lisp-optimization-and-toolkit-reuse/index.md) | First numeric specialization and shared native scalar interface | Live VM and closed compiler |
| CL-012 to CL-015 | Macros and compilation phases, conditions, libraries and CLOS | RET1 |
| CL-016 | Native Lisp optimizations | Semantic evidence |
| Follow-up review | Reassess full native calls and roots after CL-016 | CL-016 |
| CL-017 to CL-018 | File and system integration, release qualification | Full native review |

## Decision history

- 2026-12-14. Opened the first five engineering tickets and two reviews. The later identifiers reserve work, with detailed scope chosen from measurements at each review. Adjust assignments here when knowledge changes. Preserve superseded decisions and point to their replacements.
- [Baseline blocker census](sources/priority.txt) · [Reproduction](scripts/01-priorities.py)
- 2026-12-15. CTK-CL-007 through 011 passed r6834. The 800-expression replay matched 766, with 34 unsupported names. RET1 saved a cell in direct and escaping FLET, passed r6840 and retained all prior matches. The existing closed Lisp tests bypass the public native wrapper for i64. Bring the first reuse review forward while two consumers are available. RET2 now evaluates the exact scalar boundary with guarded numeric code. Revisit native allocation and stack interfaces after 016.
