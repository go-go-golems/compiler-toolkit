---
Title: Persistent native code and fast Lisp application startup
Ticket: CTK-CL-PERF-06
Status: complete
Topics:
    - backend
    - tooling
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-06--persistent-native-code-and-fast-lisp-application-startup/design-doc/01-restoring-a-compiled-lisp-application-without-rebuilding-its-native-code.md
      Note: Design and implementation guide
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-ROADMAP--common-lisp-performance-roadmap/design-doc/01-making-common-lisp-programs-fast-to-build-start-and-run.md
      Note: Project roadmap
ExternalSources: []
Summary: Reuse trusted local machine code without confusing portable definitions, process addresses and live bindings.
LastUpdated: 2026-12-16T12:48:08.083332636-05:00
WhatFor: Persistent native code and fast Lisp application startup
WhenToUse: Use once compilation costs and the native interface are specified.
---

# Persistent native code and fast Lisp application startup

**CTK-CL-PERF-06** · Milestone C • deployment

Reuse trusted local machine code without confusing portable definitions, process addresses and live bindings. Use once compilation costs and the native interface are specified.

Read the [analysis and implementation guide](../CTK-CL-PERF-06--persistent-native-code-and-fast-lisp-application-startup/design-doc/01-restoring-a-compiled-lisp-application-without-rebuilding-its-native-code.md) first. The [measured deployment study](reference/01-reusing-checked-native-code-across-fresh-common-lisp-deployments.md) covers installation, disk costs, live provider changes and worker startup.

## Dependencies

[Performance roadmap](../CTK-CL-PERF-ROADMAP--common-lisp-performance-roadmap/design-doc/01-making-common-lisp-programs-fast-to-build-start-and-run.md)

- [CTK-CL-PERF-03 · Compiler throughput and native compilation units](../CTK-CL-PERF-03--compiler-throughput-and-native-compilation-units/design-doc/01-choosing-when-and-how-much-common-lisp-code-to-compile.md)
- [CTK-CL-PERF-04 · Native Lisp activation records and runtime services](../CTK-CL-PERF-04--native-lisp-activation-records-and-runtime-services/design-doc/01-calling-lisp-functions-and-resuming-the-runtime-from-native-frames.md)
- [CTK-CL-PERF-05 · Compact Lisp storage and native garbage collection](../CTK-CL-PERF-05--compact-lisp-storage-and-native-garbage-collection/design-doc/01-allocating-and-tracing-lisp-objects-across-the-native-runtime-and-its-host.md)

## Working records

- [Deployment report](reference/01-reusing-checked-native-code-across-fresh-common-lisp-deployments.md)
- [Implementation checklist](tasks.md)
- [Design diary](log/01-design-diary.md)
- [Implementation diary](log/02-persistent-native-product-implementation-diary.md)
- [Changelog](changelog.md)

## Reader copy

The [implementation edition](../CTK-CL-PERF-ROADMAP--common-lisp-performance-roadmap/sources/implementation-6.txt) includes the final guide and the project report in the `Implementation` folder below the original.

`CTK-CL-PERF-06 Native artifacts and startup.pdf -> /ai/2026/12/16/Compiler-Toolkit/Common-Lisp/Performance`

## Project report

[Reusing native code across fresh Lisp processes](reference/02-reusing-native-code-across-fresh-lisp-processes.md) is available in full in go-go-parc at `88eb82f` under `Projects/2026/12/16/PROJECT REPORT - CTK-CL-PERF-06 - Reusing native code across fresh Lisp processes.md`.

The deployed key binds a checked Run input to the build. Reuse helped both selected workloads against uncached native installation. The VM still reached the first answer sooner, so the store remains opt-in.
