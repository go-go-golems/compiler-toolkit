---
Title: Implementation diary
Ticket: CTK-SCHEME-007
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
LastUpdated: 2026-12-13T23:13:31.869860807-05:00
WhatFor: ""
WhenToUse: ""
---

# Implementation diary


## Step 1. Choose roots and safepoints

The allocator in `30aa102` could grow on every call but could not reuse a discarded closure. A Scheme host reader holds raw words in local containers during nested allocations. The boundary between Scheme procedures gives the collector a precise suspension point.

### Prompt Context

User (verbatim)

> also In parallel, continue Common Lisp with strings and characters, and Scheme with runtime and garbage collection work. Keep JVM lower priority.

### What I did

Created `ctk-scheme/gc` at `30aa102` in `/tmp/ctk-scheme-gc`, installed workspace dependencies, created the ticket with docmgr and linked the original SICP comparison.

### Why

The compilation work and its gate configuration need an independent worktree.

### What worked

`npm install --offline --no-audit --no-fund` added 32 packages. `npm run -s gate -- link ttmp/2026/12/13/CTK-SICP-001*/gate` installed the local link.

### What didn't work

No failed probes in this step. Source inspection showed why simply calling a moving collector from the old allocator would be unsafe.

### What I learned

Mid's precise pass already handles direct and indirect tails. Elixir's 32-bit tags and JS's concrete runtime layouts do not describe Scheme values.

### What was tricky to build

Raw mutable cells, intern links, static continuation cells and the address-keyed port table all need separate treatment.

### What warrants a second pair of eyes

Check that every Scheme word spanning an entry poll is tagged and that all fixed root cells are initialized on reentry.

### What should be done in the future

Implement forwarding and deliberately break tracing once to confirm detection.

### Code review instructions

Compare `packages/mid/src/opt/gcroots.ts` with `apps/scheme/src/lower.ts`, `objects.ts` and `ports.ts`. See the ticket design.

### Technical details

Use one word of metadata per object and a contiguous scan of roots and copied objects. The extra scratch area can never exceed the occupied heap.
