---
Title: Procedure specialization diary
Ticket: CTK-SCHEME-006
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T21:00:48.446440015-05:00
WhatFor: ""
WhenToUse: ""
---

# Procedure specialization diary

## Step 1. Measure the current procedure dispatcher

Baseline 5490a1b contains the full Chibi implementation and the original shared apply function.

### Prompt Context

“whats the procedure switch?”

“can this be compiled away?”

“yes, go ahead. make tickets or design docs if you think you need them.”

### What I did

Inspected Mid program construction, table entries, direct and indirect tail instructions, Scheme lowering and the SICP scripts. Added a ticket-only probe and timing configuration.

### Why

The dispatch loop protects tail recursion. Separate Mid procedures must preserve that behavior on the actual execution paths.

### What worked

`npm run -s gate -- test --here --base 5490a1b --suites scheme/calls` passed. 182196-j2 returned 42 through the indirect tail probe and checked 55 SICP results.

### What didn't work

The existing nativeInstance wrapper only accepts i32 and f64 across the host boundary. The timing measurement therefore uses the existing buildHost protocol used for SICP, which accepts a raw i64.

### What I learned

Across all programs the baseline has 487 switches and 3,695 procedure bodies. The arena cursor advances by 303,544 bytes.

### What was tricky to build

Distinguish a known target from a known environment. Closure identity can be observed by a procedure value comparison.

### What warrants a second pair of eyes

Review the use of recursive initialization and captured locations.

### What should be done in the future

Measure the identical workloads again after lowering changes.

### Code review instructions

Read the design beside apps/scheme/src/lower.ts and packages/run/test/tail.test.ts.

### Technical details

Ticket-only scripts use the pinned chapter loader from CTK-SICP-001. Native timing measures repeated invocations with each result checked.
