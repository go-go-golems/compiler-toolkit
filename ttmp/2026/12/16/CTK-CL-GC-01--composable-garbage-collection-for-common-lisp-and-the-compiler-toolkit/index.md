---
Title: Composable garbage collection for Common Lisp and the compiler toolkit
Ticket: CTK-CL-GC-01
Status: active
Topics:
    - testing
    - tooling
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/node-heap.ts
      Note: Uniform native scanner and host frontier
    - Path: repo://apps/common-lisp/src/world/heap-scan.c
      Note: Native strong edge traversal
    - Path: repo://apps/common-lisp/src/world/heap.ts
      Note: Root registrations, arena mutation, mark, slide and reservation logic
    - Path: repo://apps/common-lisp/src/world/machine.ts
      Note: Verified bytecode pool ownership and recurring name enumeration
    - Path: repo://packages/mid/src/trace.ts
      Note: Emitted moving reference updates for Scheme and Elixir
    - Path: repo://packages/toolkit/src/stages.ts
      Note: Demand graph for the runnable discovery plans
    - Path: repo://ttmp/2026/12/16/CTK-CL-GC-01--composable-garbage-collection-for-common-lisp-and-the-compiler-toolkit/scripts/01-study.mjs
      Note: Fluent discovery study over completed traces
    - Path: repo://ttmp/2026/12/16/CTK-CL-GC-01--composable-garbage-collection-for-common-lisp-and-the-compiler-toolkit/scripts/03-service.mjs
      Note: Checked restoration, request stream and edit
    - Path: repo://ttmp/2026/12/16/CTK-CL-GC-01--composable-garbage-collection-for-common-lisp-and-the-compiler-toolkit/scripts/05-pools.mjs
      Note: Controlled intervention on code pool metadata
    - Path: repo://ttmp/2026/12/16/CTK-CL-GC-01--composable-garbage-collection-for-common-lisp-and-the-compiler-toolkit/scripts/07-index.mjs
      Note: Reverse suffix deletion replay
    - Path: repo://ttmp/2026/12/16/CTK-CL-GC-01--composable-garbage-collection-for-common-lisp-and-the-compiler-toolkit/scripts/08-receipts.py
      Note: Reproduce timing tables and index checks
    - Path: repo://ttmp/2026/12/16/CTK-CL-GC-01--composable-garbage-collection-for-common-lisp-and-the-compiler-toolkit/scripts/11-api.ts
      Note: Type-checked proposed callers
ExternalSources: []
Summary: Evaluate a fluent collector design on real Lisp graphs and specify the next implementation.
LastUpdated: 2026-12-16T13:51:39.735730725-05:00
WhatFor: Separate reusable collection mechanisms from heap authority and deployment policy.
WhenToUse: Before changing an allocator, writing a barrier, or interpreting latency measurements.
---

# Composable garbage collection for Common Lisp and the compiler toolkit

A collection can dominate a single request even when it accounts for a small fraction of a service run. This investigation asks how much work a young collection could avoid, which edges it would have to preserve, and how to express competing plans with the same runtime contract.

- Start with the [design and implementation guide](design-doc/01-designing-and-measuring-a-generational-lisp-heap-with-reusable-collector-components.md).
- Follow the [design diary](log/01-design-and-measurement-diary.md) for decisions, commands and results.
- The [qualification ticket](../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/index.md) supplies the paired service and heap experiments.
- The [work list](tasks.md) separates this investigation from changing the production collector. See the [change history](changelog.md) for the order of work.

The production baseline is the dense, single-generation sliding heap at `e544e74`. Any experimental collector must respect the same stable word identities, exact roots, image semantics and allocation limits.

## Decision and evidence

Prepare an owned list of stable program names before considering a nursery. A repeated full-mark experiment improved both scanners' pause times in every matched pair. A third comparison attributed most of the gain to eliminating repeated traversal of instructions. Arm64 and x64 observations also exhibit very low survival during service, with missed identities under an arena-only barrier. The host ownership problem is part of the collector design.

- [Archived trace totals](sources/03-study.tsv) and [timing and index receipts](sources/08-receipts.txt) identify the observations and the separate replay.
- [Runnable study builder](scripts/01-study.mjs) and [proposed caller contract](scripts/11-api.ts) have different jobs. Only the former runs against real traces.
- [reMarkable delivery](sources/12-reader.txt) records the guide in `/ai/2026/12/16/Compiler-Toolkit/Common-Lisp`.
- [Why a Lisp collector scans installed programs](reference/01-why-a-lisp-collector-scans-installed-programs.md) is the project report. Its go-go-parc edition is `Projects/2026/12/16/PROJECT REPORT - CTK-CL-GC-01 - Why a Lisp collector scans installed programs.md`, commit `1607010`.

The investigation and guide are complete. The remaining tasks describe implementation and qualification work. No default has changed.
