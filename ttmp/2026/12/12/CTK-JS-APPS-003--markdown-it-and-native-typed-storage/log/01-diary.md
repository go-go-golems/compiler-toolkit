---
Title: Diary
Ticket: CTK-JS-APPS-003
Status: active
Topics:
    - testing
    - tooling
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Native Markdown-it and typed storage.
LastUpdated: 2026-12-12T23:26:03.879536684-05:00
WhatFor: Application coverage on the native JS runtime.
WhenToUse: Replaying the native workloads.
---

# Diary

## Step 1 — Define the native workload

The APPS-001 Markdown-it document must render the same HTML as Node. The entities dependency constructs two Uint16Array lookup tables from code units. The frontend hash implementation also needs Uint8Array, Uint32Array and DataView.

### Prompt Context

**User requests, verbatim**

> Ok, so what ticket(s) would you make (just one if it's reasonably sized tasks) to address all these blockers so we can run markdownit, typescript, and ourselves natively?

> Ok, create 3 tickets and corresponding design doc (you don't ned to write them out in full, if you think you'll be able et amend them later with better information). Then implement and commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

### What I did

Created the ticket and design from APPS-002 at `18641fb`.

### Why

Use one backing store with byte offsets and fixed bounds in the JS runtime. Share storage across subarrays and DataView. Preserve unsigned conversions, endianness and collection safety. A JavaScript array substitute would have different wrapping and aliasing. Verify with a small native program and the document.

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

Exercise the typed storage and render the original Markdown-it document.

### Code review instructions

Start with the design and follow the linked evidence.

### Technical details

Commands run from the repository root. `S` denotes this ticket's scripts, `A` the APPS-002 scripts, `P` the APPS-001 scripts. Use batch for heavy commands.
