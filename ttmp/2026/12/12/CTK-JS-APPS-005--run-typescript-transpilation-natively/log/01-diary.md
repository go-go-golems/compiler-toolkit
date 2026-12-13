---
Title: Diary
Ticket: CTK-JS-APPS-005
Status: active
Topics:
    - testing
    - tooling
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Native TypeScript transpilation.
LastUpdated: 2026-12-12T23:26:07.618460358-05:00
WhatFor: Application coverage on the native JS runtime.
WhenToUse: Replaying the native workloads.
---

# Diary

## Step 1 — Define the native workload

Run the pinned 5.9.3 JavaScript compiler on the APPS-001 typed catalogue. Compare all emitted bytes and diagnostic codes with the existing Node oracle. Exclude file IO and project checking.

### Prompt Context

**User requests, verbatim**

> Ok, so what ticket(s) would you make (just one if it's reasonably sized tasks) to address all these blockers so we can run markdownit, typescript, and ourselves natively?

> Ok, create 3 tickets and corresponding design doc (you don't ned to write them out in full, if you think you'll be able et amend them later with better information). Then implement and commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

### What I did

Created the ticket and design from APPS-002 at `18641fb`.

### Why

Measure which of 21,748 functions execute. The host entered mapIterator once and visited 48 class definitions. Check native reachability and memory usage before lowering the whole compiler. Use existing runtime iteration and closure support. If compiling only exercised functions, keep the missing-code trap and disclose the restriction. A precomputed result or external compiler would bypass the workload.

### What worked

The APPS-002 host probes supplied executable inputs and reference values.

### What didn't work

The original native attempt is documented in APPS-002. The first failing stage is the starting point.

### What I learned

Separate the first native refusal from missing runtime APIs.

### What was tricky to build

Avoid carrying host facilities into the native execution as hidden dependencies.

### What warrants a second pair of eyes

Review coverage limits against the application input.

### What should be done in the future

Compile and execute the TypeScript workload natively and compare the output to Node.

### Code review instructions

Start with the design and follow the linked evidence.

### Technical details

Commands run from the repository root. `S` denotes this ticket's scripts, `A` the APPS-002 scripts, `P` the APPS-001 scripts. Use batch for heavy commands.
