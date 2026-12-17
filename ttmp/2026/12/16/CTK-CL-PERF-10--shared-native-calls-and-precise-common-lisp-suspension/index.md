---
Title: Shared native calls and precise Common Lisp suspension
Ticket: CTK-CL-PERF-10
Status: complete
Topics:
    - testing
    - tooling
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/clperf07-boundary.tsv
      Note: Pre-change service contrasts
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-10--shared-native-calls-and-precise-common-lisp-suspension/design-doc/01-a-calling-convention-for-compiled-lisp-modules-and-precise-suspension.md
      Note: Design and implementation guide
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-10--shared-native-calls-and-precise-common-lisp-suspension/log/01-native-calling-convention-design-and-implementation-diary.md
      Note: Design and implementation diary
ExternalSources: []
Summary: A compact calling convention for selected host services and calls across independently compiled Lisp units.
LastUpdated: 2026-12-16T22:33:15.744294834-05:00
WhatFor: Track the design, runtime contracts and qualification evidence for native call continuation.
WhenToUse: When studying native invocation counts or a suspended caller at a service boundary.
---

# Shared native calls and precise Common Lisp suspension

## Objective

A generated function should be able to resume a waiting call after an admitted service or separately compiled callee without first constructing machine frames for every waiting caller. The machine remains responsible for observation, tracing and control transfer. Preserve the selected closure's identity, complete value packets, the owner's root set and the original cause of any condition.

## Start here

- [A calling convention for compiled Lisp modules and precise suspension](design-doc/01-a-calling-convention-for-compiled-lisp-modules-and-precise-suspension.md) introduces the source examples, the implemented calling convention, the generated return table, root publication and measured limits.
- [Design and implementation diary](log/01-native-calling-convention-design-and-implementation-diary.md) records the request, commands, evidence and decisions.
- [Pre-change analysis](scripts/01-depth.py) verifies the PERF-07 timing records and computes [paired contrasts](sources/01-depth.tsv). The first read at depth sixteen adds 79.17 microseconds relative to the matched recursive constant. A second read shows much less additional depth sensitivity.
- [Tasks](tasks.md) and [changelog](changelog.md) track implementation and qualification separately.

## Findings

On the opt-in native stack a call can return from a checked host operation or an independently bound Lisp closure. The compiler preserves the exact result packet, emits a verified continuation destination and keeps the caller’s live prefix available to a lazy root provider. A real collection or observable operation hands execution back to the ordinary machine.

- [Gate r11257](sources/clperf10-returns-integrated.tsv) reports the depth-16 `CAR` in 7.06 µs. The paired increase above the constant was 2.22 µs, compared with the historical 79.17 µs. SBCL needed 0.093 µs on the same controlled input. The native stack policy cost substantially more installation time and peak RSS than ordinary native execution.
- [Gate r11259](sources/clperf10-app-integrated.tsv) reports four rotations of the restored service. The stack policy won three and lost one. Its paired median advantage was 0.244 ms per report. The initial [deployment attempt](sources/clperf10-app.tsv) lost all four orders. [Site evidence](sources/09-work.txt) separates planned entries from useful work.
- [Native and WebAssembly tests](sources/11-exits.txt) cover calls, collection, tracing, lexical identity, faults, a captured exit, storage refusal and cleanup. Each check mode passed 75 cases per host. The [milestone checkpoint](sources/12-checkpoint.txt) passed all 407 scheduled items. Common Lisp passed 966 tests per mode on each host. Workbench passed 56 per mode on x86-64. The checkpoint also verified the paired workloads, SBCL comparison and restored service.
- The [analysis script](scripts/07-report.py) verifies the archived measurements. See sections 7 and 8 of the guide for reproduction commands and exact input domains.

## Scope

Use the opt-in native stack policy. Exercise both named definitions and actual function values, including anonymous closures. Keep canonical service admission with the machine. Maintain one checked reconstruction path at observable operations, allocation pressure and invalidation.

The branch `ctk/cl-perf-10` starts at `23216db`. The original experiments are [PERF-04](../CTK-CL-PERF-04--native-lisp-activation-records-and-runtime-services/index.md) and [PERF-07](../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/index.md). The guide also reports the first application census from PERF-08. Additional experiments belong in this ticket. Gate schedules correctness on uu and bling. Timings use the uu measurement runner.

## Project report

[Keeping suspended Common Lisp calls in generated code](reference/01-keeping-suspended-common-lisp-calls-in-generated-code.md) is available in full in go-go-parc at `0e1f587` under `Projects/2026/12/17/PROJECT REPORT - CTK-CL-PERF-10 - Keeping suspended Common Lisp calls in generated code.md`.

A single CAR at depth 64 now costs an additional 2.46 µs in the paired test. The combined service won three of four orders against ordinary native execution, with higher installation cost and peak memory. Keep the stack opt-in.
