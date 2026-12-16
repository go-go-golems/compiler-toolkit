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
RelatedFiles: []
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
