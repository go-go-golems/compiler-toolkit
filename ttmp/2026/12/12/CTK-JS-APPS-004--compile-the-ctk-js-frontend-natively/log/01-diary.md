---
Title: Diary
Ticket: CTK-JS-APPS-004
Status: active
Topics:
    - testing
    - tooling
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Native CTK JS frontend.
LastUpdated: 2026-12-12T23:26:05.77247204-05:00
WhatFor: Application coverage on the native JS runtime.
WhenToUse: Replaying the native workloads.
---

# Diary

## Step 1 — Define the native workload

Compile the actual bundled source frontend to native code. Have it compile the Mustache bundle and verify bytecode with the host compiler. Try the frontend bundle itself as an input once the smaller application works.

### Prompt Context

**User requests, verbatim**

> Ok, so what ticket(s) would you make (just one if it's reasonably sized tasks) to address all these blockers so we can run markdownit, typescript, and ourselves natively?

> Ok, create 3 tickets and corresponding design doc (you don't ned to write them out in full, if you think you'll be able et amend them later with better information). Then implement and commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

### What I did

Created the ticket and design from APPS-002 at `18641fb`.

### Why

Use the emitted frontend from APPS-002. Six native class factories currently fail. Extend class handling for getters, inheritance and super as required by the compiler. Test fresh identities, constructor returns and receiver binding. Account for typed views, weak keys and builtins as observed. Replacing the class definitions by hand would no longer test the original code.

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

Run the frontend as a native program with independent checks of its compiled results.

### Code review instructions

Start with the design and follow the linked evidence.

### Technical details

Commands run from the repository root. `S` denotes this ticket's scripts, `A` the APPS-002 scripts, `P` the APPS-001 scripts. Use batch for heavy commands.
