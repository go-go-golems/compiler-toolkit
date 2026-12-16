---
Title: Shared native calls and precise Common Lisp suspension
Ticket: CTK-CL-PERF-10
Status: active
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
LastUpdated: 2026-12-16T15:13:58.592096251-05:00
WhatFor: Track the design, runtime contracts and qualification evidence for native call continuation.
WhenToUse: When studying native invocation counts or a suspended caller at a service boundary.
---

# Shared native calls and precise Common Lisp suspension

## Objective

A generated function should be able to resume a waiting call after an admitted service or separately compiled callee without first constructing machine frames for every waiting caller. The machine remains responsible for observation, tracing and control transfer. Preserve the selected closure's identity, complete value packets, the owner's root set and the original cause of any condition.

## Start here

- [A calling convention for compiled Lisp modules and precise suspension](design-doc/01-a-calling-convention-for-compiled-lisp-modules-and-precise-suspension.md) introduces the source examples, the current implementation and the proposed entry and return protocol.
- [Design and implementation diary](log/01-native-calling-convention-design-and-implementation-diary.md) records the request, commands, evidence and decisions.
- [Pre-change analysis](scripts/01-depth.py) verifies the PERF-07 timing records and computes [paired contrasts](sources/01-depth.tsv). The first read at depth sixteen adds 79.17 microseconds relative to the matched recursive constant. A second read shows much less additional depth sensitivity.
- [Tasks](tasks.md) and [changelog](changelog.md) track implementation and qualification separately.

## Scope

Use the opt-in native stack policy. Exercise both named definitions and actual function values, including anonymous closures. Keep canonical service admission with the machine. Maintain one checked reconstruction path at observable operations, allocation pressure and invalidation.

The branch `ctk/cl-perf-10` starts at `23216db`. The original experiments are [PERF-04](../CTK-CL-PERF-04--native-lisp-activation-records-and-runtime-services/index.md) and [PERF-07](../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/index.md). The guide also reports the first application census from PERF-08. Additional experiments belong in this ticket. Gate schedules correctness on uu and bling. Timings use the uu measurement runner.
