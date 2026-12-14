---
Title: Native tail transfer investigation diary
Ticket: CTK-RUN-001
Status: active
Topics:
    - backend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T22:17:27.525538512-05:00
WhatFor: ""
WhenToUse: ""
---

# Native tail transfer investigation diary

## Step 1. Locate a regression below the Scheme arena

The optimizer preserves the language tests and reduces allocation and module size. Cross-function transfers on native x64 cost substantially more than the original dispatcher for three of the four timed programs.

### Prompt Context

“yes, go ahead. make tickets or design docs if you think you need them.”

### What I did

Created a shared runtime follow-up after the interleaved benchmark. Traced the native entry wrapper, argument marshalling, allocation, root scanning and trap cleanup.

### Why

Ordinary calls are fast on the finite examples. Replacing proper tails that way can exhaust the stack, so the appropriate unit of investigation is the runtime transfer protocol.

### What worked

The independent profiler and rotating three-variant measurement both worked. The compiler program made 6,079 transfers and changed from 487.06 to 126.59 microseconds under the diagnostic control.

### What didn't work

The production compiler was 157.1% slower than the original compiler on that example. The control changes several costs, so attributing the whole difference to allocation is unsupported.

### What I learned

The Scheme cursor excludes tail requests allocated in the C runtime. A shrinking cursor and slower execution are compatible.

### What was tricky to build

The active request and the pending request can overlap, and nested host invocations have their own saved state.

### What warrants a second pair of eyes

Review every proposed owner across siglongjmp, ordinary re-entry, multi-word values and root scanning.

### What should be done in the future

Collect request size and concurrency observations before changing allocation policy. No shared runtime changes have landed in this ticket.

### Code review instructions

Read CTK-SCHEME-006 sources/scm-paired.jsonl and transfers.jsonl, then packages/run/src/native/runtime.c.

### Technical details

The timing request was r5694. The untimed profile came from the scheme/calls job e7417a-j2. The design explicitly separates the measured effect from the proposed storage experiment.
