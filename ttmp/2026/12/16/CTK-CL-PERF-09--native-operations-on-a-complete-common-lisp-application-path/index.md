---
Title: Native operations on a complete Common Lisp application path
Ticket: CTK-CL-PERF-09
Status: active
Topics:
    - testing
    - tooling
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/examples/event-report/parser.lisp
      Note: Application code consuming regular expression captures
    - Path: repo://apps/common-lisp/src/world/native.ts
      Note: Compiler stages and native binding
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-09--native-operations-on-a-complete-common-lisp-application-path/design-doc/01-keeping-common-lisp-reads-and-calls-in-generated-code.md
      Note: Intern guide and implementation plan
ExternalSources: []
Summary: "Measure and reduce the cost of ordinary Lisp operations that force a return from generated code."
LastUpdated: 2026-12-16T15:13:48.442974059-05:00
WhatFor: "Guide one application-level optimization through attribution, implementation and measurement."
WhenToUse: "Use when reviewing CTK-CL-PERF-09 or tracing a primitive guard through the native backend."
---

# Native operations on a complete Common Lisp application path

## Overview

Explain which operations make a native application return to the machine and test whether a guarded implementation can remove the measured cost. Follow one complete event-report request from CL-PPCRE capture values through summarization. Keep a recursive leaf experiment as a control for the cost of publishing nested calls.

The baseline comes from CTK-CL-PERF-07. The PERF-08 census selects character relations and checked simple string and vector reads in CL-PPCRE. This ticket owns operation semantics, guards, transfers and generated expressions. CTK-CL-PERF-10 owns continuation handling. CTK-CL-PERF-11 owns library compilation policy.

## Reading order

1. Read [Keeping common Lisp reads and calls in generated code](design-doc/01-keeping-common-lisp-reads-and-calls-in-generated-code.md) for the design and experiments.
2. Follow the [task list](tasks.md) and [implementation diary](log/01-native-operation-design-and-implementation-diary.md).
3. Review the [change log](changelog.md) together with the compiler commits and Gate receipts.

## Completion criteria

- Attribute expensive ordinary calls to actual execution sites and select a sound domain.
- Verify the proposed optimization and the original service path on both machine targets.
- Contrast isolated work and clean application timings, including failure costs and unaffected requests.
- Document what changes, what remains optional and which assumptions require a new profile.
