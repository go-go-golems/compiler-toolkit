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

The baseline is `6c90fb0`. The live counter now survives collection and redefinition. Try `npm run -s repl -w apps/common-lisp < apps/common-lisp/examples/counter.lisp` from the repository root. See the [application guide](../../../../../apps/common-lisp/README.md) and [execution ledger](../CTK-CL-011--common-lisp-execution-and-interactive-evaluation/sources/vm-fixed-set.tsv).

The first five implementation tickets and two reviews define the initial milestone. CL-012 through CL-018 are reservations. Before opening the next set, use the blockers below to confirm its dependencies. Keep this ticket active and update the sequence as evidence changes.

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

- 2026-12-15. RET2 unified signed i64 transport for the closed and live clients. The [experiment](../CTK-CL-RET2--review-lisp-optimization-and-toolkit-reuse/sources/ablation-summary.txt) showed a held-out failure to optimize with two passes. Leave the numeric backend optional, with the standard Mid plan. Redefinition, guard failure and cleanup remain the VM's responsibility.

## Decision for the next implementation ticket

Develop expansion and compilation phases in CL-012. Reproduce the 24 compiler refusals and ten missing procedures before drafting its guide. The declaration and place cases give immediate tests. A macro returning a closure must work across separate interactive submissions and in a sequence compiled for a fresh world. Keep the later file format and system loader separate from this semantics experiment. If macro evaluation requires nonlocal signaling or debugger facilities, move the necessary part of CL-013 forward and record the dependency here.

## Reading the evidence

- [Registry replay](../CTK-CL-009--common-lisp-reader-and-printer/sources/registry.json) measures graph reconstruction and distinguishes original source from other inputs.
- [Execution replay](../CTK-CL-011--common-lisp-execution-and-interactive-evaluation/sources/vm-guard.json) checks selected original bodies. The case set includes the 435 prior successes.
- [Storage](../CTK-CL-RET1--review-lisp-runtime-and-compiler-boundaries/sources/after.txt) measures allocations, moves and live code pools under two collection policies.
- [Specialization](../CTK-CL-RET2--review-lisp-optimization-and-toolkit-reuse/sources/ablation.txt) compares generated expressions against SBCL. These do not count toward ANSI suite coverage.

## Reading copy

The [verified delivery list](sources/remarkable.txt) includes the eight guides and later editions. Use **CTK-CL Common Lisp - First milestone and complete design guides** in `/ai/2026/12/14/Compiler-Toolkit` for the latest reviewed set in one 53-page volume. Earlier separate files remain in same-named Common-Lisp folders. To regenerate the volume, run `scripts/02-volume.py` with a fresh staging directory, then use `remarquee upload bundle` on those Markdown files with `--toc-depth 2` and `--latex-header-file` pointing to `scripts/03-wrapping.tex`.
