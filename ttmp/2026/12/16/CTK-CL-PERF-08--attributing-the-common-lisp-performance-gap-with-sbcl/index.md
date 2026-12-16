---
Title: Attributing the Common Lisp performance gap with SBCL
Ticket: CTK-CL-PERF-08
Status: active
Topics:
    - testing
    - tooling
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/backend.ts
      Note: Program and installation policy predicates
    - Path: repo://apps/common-lisp/src/world/image.ts
      Note: Image order and installation boundary
    - Path: repo://apps/common-lisp/src/world/machine.ts
      Note: Dispatch and host operation accounting
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/50-ctk.mjs
      Note: Restored event-report service
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/50-drive.py
      Note: Independent command and answer checks
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/scripts/00-probe.mjs
      Note: First successful diagnostic boundary
ExternalSources: []
Summary: Explain the measured SBCL gap by following actual work in the restored Lisp application.
LastUpdated: 2026-12-16T15:14:08.93888797-05:00
WhatFor: Attributing the Common Lisp performance gap with SBCL
WhenToUse: Use before changing native code selection or proposing a runtime fast path.
---

# Attributing the Common Lisp performance gap with SBCL

**CTK-CL-PERF-08** · Milestone E · [Common Lisp performance roadmap](../CTK-CL-PERF-ROADMAP--common-lisp-performance-roadmap/index.md)

Explain the measured SBCL gap by following actual work in the restored Lisp application. Use before changing native code selection or proposing a runtime fast path.

Start with the [design and implementation guide](design-doc/01-finding-time-and-work-in-compiled-lisp-services-before-choosing-an-optimization.md). The [task list](tasks.md), [engineering diary](log/01-measurement-and-implementation-diary.md) and [changelog](changelog.md) record the experiments, decisions and revisions.

## Related work

- [CTK-CL-PERF-01 · Common Lisp performance measurement and workload attribution](../CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/index.md)
- [CTK-CL-PERF-07 · Performance retrospective and release qualification](../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/index.md)

## Reader edition

The [upload receipt](../CTK-CL-PERF-ROADMAP--common-lisp-performance-roadmap/sources/reader-next-8.txt) confirms `CTK-CL-PERF-08 Measuring the application gap.pdf` in `/ai/2026/12/16/Compiler-Toolkit/Common-Lisp/Performance`.
