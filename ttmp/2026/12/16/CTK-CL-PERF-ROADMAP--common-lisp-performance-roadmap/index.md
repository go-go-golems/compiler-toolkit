---
Title: Common Lisp performance roadmap
Ticket: CTK-CL-PERF-ROADMAP
Status: active
Topics:
    - frontend
    - backend
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/design-doc/01-measuring-compiler-cost-execution-and-memory-on-matched-common-lisp-workloads.md
      Note: First milestone
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-ROADMAP--common-lisp-performance-roadmap/design-doc/01-making-common-lisp-programs-fast-to-build-start-and-run.md
      Note: Design and implementation guide
ExternalSources: []
Summary: Separate startup, throughput and memory decisions using the system merged in PR 126.
LastUpdated: 2026-12-16T10:24:55.796627419-05:00
WhatFor: Common Lisp performance roadmap
WhenToUse: Use this first to choose a workstream or revise the plan after new measurements.
---

# Common Lisp performance roadmap

**CTK-CL-PERF-ROADMAP** · Milestones A through H

Separate startup, throughput and memory decisions using the system merged in PR 126. Use this first to choose a workstream or revise the plan after new measurements.

Read the [analysis and implementation guide](../CTK-CL-PERF-ROADMAP--common-lisp-performance-roadmap/design-doc/01-making-common-lisp-programs-fast-to-build-start-and-run.md) first.

## Workstreams

- [CTK-CL-PERF-01 · Common Lisp performance measurement and workload attribution](../CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/design-doc/01-measuring-compiler-cost-execution-and-memory-on-matched-common-lisp-workloads.md)
- [CTK-CL-PERF-02 · Native calls and guarded specialization across Lisp functions](../CTK-CL-PERF-02--native-calls-and-guarded-specialization-across-lisp-functions/design-doc/01-keeping-arithmetic-calls-in-native-code-across-live-definitions.md)
- [CTK-CL-PERF-03 · Compiler throughput and native compilation units](../CTK-CL-PERF-03--compiler-throughput-and-native-compilation-units/design-doc/01-choosing-when-and-how-much-common-lisp-code-to-compile.md)
- [CTK-CL-PERF-04 · Native Lisp activation records and runtime services](../CTK-CL-PERF-04--native-lisp-activation-records-and-runtime-services/design-doc/01-calling-lisp-functions-and-resuming-the-runtime-from-native-frames.md)
- [CTK-CL-PERF-05 · Compact Lisp storage and native garbage collection](../CTK-CL-PERF-05--compact-lisp-storage-and-native-garbage-collection/design-doc/01-allocating-and-tracing-lisp-objects-across-the-native-runtime-and-its-host.md)
- [CTK-CL-PERF-06 · Persistent native code and fast Lisp application startup](../CTK-CL-PERF-06--persistent-native-code-and-fast-lisp-application-startup/design-doc/01-restoring-a-compiled-lisp-application-without-rebuilding-its-native-code.md)
- [CTK-CL-PERF-07 · Performance retrospective and release qualification](../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/design-doc/01-making-a-performance-decision-for-the-shared-toolkit-and-common-lisp.md)

- [CTK-CL-PERF-08 · Attributing the Common Lisp performance gap with SBCL](../CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/design-doc/01-finding-time-and-work-in-compiled-lisp-services-before-choosing-an-optimization.md)
- [CTK-CL-PERF-09 · Native operations on a complete Common Lisp application path](../CTK-CL-PERF-09--native-operations-on-a-complete-common-lisp-application-path/design-doc/01-keeping-common-lisp-reads-and-calls-in-generated-code.md)
- [CTK-CL-PERF-10 · Shared native calls and precise Common Lisp suspension](../CTK-CL-PERF-10--shared-native-calls-and-precise-common-lisp-suspension/design-doc/01-a-calling-convention-for-compiled-lisp-modules-and-precise-suspension.md)
- [CTK-CL-PERF-11 · Profile guided specialization and reuse of Lisp library code](../CTK-CL-PERF-11--profile-guided-specialization-and-reuse-of-lisp-library-code/design-doc/01-specializing-and-caching-hot-library-programs-using-measured-evidence.md)
- [CTK-CL-PERF-12 · Requalifying Common Lisp performance across applications](../CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/design-doc/01-checking-the-compiler-against-sbcl-on-a-second-application-and-reviewing-the-toolkit.md)

## Measured results and reports

The project reports describe the measurements and the scope of each decision. Each implementation edition on reMarkable contains the revised guide followed by its report. The original design-only editions remain available.

| Ticket | Project report | go-go-parc | Reader receipt |
|---|---|---|---|
| CTK-CL-PERF-01 | [Measuring the cost of compiling and running Common Lisp programs](../CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/reference/01-measuring-the-cost-of-compiling-and-running-common-lisp-programs.md) | `9d32224` | [Delivered](sources/implementation-1.txt) |
| CTK-CL-PERF-02 | [Compiling calls across live Common Lisp function bindings](../CTK-CL-PERF-02--native-calls-and-guarded-specialization-across-lisp-functions/reference/02-compiling-calls-across-live-common-lisp-function-bindings.md) | `eda7ca4` | [Delivered](sources/implementation-2.txt) |
| CTK-CL-PERF-03 | [Grouping native code without merging Lisp object lifetimes](../CTK-CL-PERF-03--compiler-throughput-and-native-compilation-units/reference/02-grouping-native-code-without-merging-lisp-object-lifetimes.md) | `fc16e57` | [Delivered](sources/implementation-3.txt) |
| CTK-CL-PERF-04 | [Compiling recursive Lisp calls with precise runtime reentry](../CTK-CL-PERF-04--native-lisp-activation-records-and-runtime-services/reference/01-compiling-recursive-lisp-calls-with-precise-runtime-reentry.md) | `51548b9` | [Delivered](sources/implementation-4.txt) |
| CTK-CL-PERF-05 | [Stable identities and compact storage in the Common Lisp heap](../CTK-CL-PERF-05--compact-lisp-storage-and-native-garbage-collection/reference/02-stable-identities-and-compact-storage-in-the-common-lisp-heap.md) | `f9d0d23` | [Delivered](sources/implementation-5.txt) |
| CTK-CL-PERF-06 | [Reusing native code across fresh Lisp processes](../CTK-CL-PERF-06--persistent-native-code-and-fast-lisp-application-startup/reference/02-reusing-native-code-across-fresh-lisp-processes.md) | `88eb82f` | [Delivered](sources/implementation-6.txt) |
| CTK-CL-PERF-07 | [Where a compiled Common Lisp program spends its time](../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/reference/41-where-a-compiled-common-lisp-program-spends-its-time.md) | `db5de83` | [Delivered](sources/implementation-7.txt) |
| CTK-CL-PERF-08 | [Why compiling the busiest Lisp code slowed a service down](../CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/reference/01-why-compiling-the-busiest-lisp-code-slowed-a-service-down.md) | `a7db86b` | [Delivered](sources/implementation-8.txt) |
| CTK-CL-PERF-09 | [Guarded character operations in a native Common Lisp compiler](../CTK-CL-PERF-09--native-operations-on-a-complete-common-lisp-application-path/reference/01-guarded-character-operations-in-a-native-common-lisp-compiler.md) | `4d86c16` | [Delivered](sources/implementation-9.txt) |
| CTK-CL-PERF-10 | [Keeping suspended Common Lisp calls in generated code](../CTK-CL-PERF-10--shared-native-calls-and-precise-common-lisp-suspension/reference/01-keeping-suspended-common-lisp-calls-in-generated-code.md) | `0e1f587` | [Delivered](sources/implementation-10.txt) |
| CTK-CL-PERF-11 | [Choosing which Lisp programs to compile from recorded execution](../CTK-CL-PERF-11--profile-guided-specialization-and-reuse-of-lisp-library-code/reference/01-choosing-which-lisp-programs-to-compile-from-recorded-execution.md) | `c29979a` | [Delivered](sources/implementation-11.txt) |

## Working records

- [Implementation checklist](tasks.md)
- [Design diary](log/01-design-diary.md)
- [Integration diary](log/02-integration-diary.md)
- [Changelog](changelog.md)

## Reader copy

`CTK-CL-PERF-ROADMAP Roadmap and engineering decisions.pdf -> /ai/2026/12/16/Compiler-Toolkit/Common-Lisp/Performance`
