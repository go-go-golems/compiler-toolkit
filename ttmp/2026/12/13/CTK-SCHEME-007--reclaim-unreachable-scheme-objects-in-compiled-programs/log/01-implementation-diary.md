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

## Step 2. Compile copying collection and force relocation

The implementation follows the design in `11cef68`. Both compiled code and host constructors allocate typed records. The root pass runs on the finished Mid IR. Scheme procedure boundaries are the only safepoints, so host callbacks can still build linked graphs from partially initialized objects.

### Prompt Context

Same request as Step 1. The parent asked for pressure under an explicit limit, live captures, cyclic objects and ports.

### What I did

Created `apps/scheme/src/heap.ts` for memory limits, allocation, graph tracing, copy-back, poisoning and counters. Updated `lower.ts` to tag lexical cells and scan fixed plus stack roots. Described each payload at allocation in numbers, text, vectors and the host datum reader. Changed port identity to a persistent fixnum. Added heap and engine tests.

### Why

The source payload layout is part of the host reader and decoder. Prefixing one word allowed all existing field offsets to stay valid. Forwarding before scanning children preserves cycles. The original text head is a weak index and must be rebuilt.

### What worked

`npm run -s gate -- test --here --base 30aa102 --suites scheme/heap,typecheck/apps/scheme` passed 12 focused tests and typechecking. `sources/pressure.txt` records 1,024 collections, 98,208 reclaimed bytes and 328 bytes copied on the last pass for each of two invocations. The first full workspace run completed the SICP check and the checks-off Chibi test with 1,240 observations in 524,288 bytes.

### What didn't work

`npm run -s gate -- plan test --base 30aa102 --suites test/apps/scheme,typecheck/apps/scheme,scheme/sicp` required worktree git write access. The sandbox returned `error: unable to create temporary file: Read-only file system`. The authorized repeat passed. For the fault experiment I changed `INDEXED = WORD` to `INDEXED = -1` and ran `npm run -s gate -- test --here --base 30aa102 --suites scheme/heap`. The enforced snapshot had the planted fault. Five tests failed including `AssertionError [ERR_ASSERTION]: Expected values to be strictly equal: false !== true` in the cyclic vector case. Restored the declaration immediately. See `sources/fault.txt` and `sources/fault-extract.txt`.

### What I learned

CTK-SCHEME-006 recorded 8,388,608 bytes for the same whole Chibi program. This implementation used one sixteenth of that linear memory. The measurements exclude host objects.

### What was tricky to build

Do not reset the stack pointer in main after Mid has reserved the entry frame. Clear only the fixed roots, reset counters and preserve the current frame. The intern routine rolls back a duplicate by subtracting the new header from the payload address.

### What warrants a second pair of eyes

Check scan offsets, tag preservation for mutable strings and extended kinds, and the difference between final and temporary addresses in `forward`. Check `__copied` reset when an invocation has no collection.

### What should be done in the future

Recheck the bounded spellings test with 256 generated names and rerun the SICP comparison. Submit the workspace checkpoint for both architectures.

### Code review instructions

Read `heap.ts` first. Trace a pair from `reserve` in `lower.ts` to `forward` and its child scan. Compare atomic numbers and untraced text against data with fields. The fault test reproduces by making indexed objects atomic.

### Technical details

Tier-one runs used ticket link `78-scheme-heap.local.ts` alongside the existing `72-sicp.local.ts`. Each was submitted from tmux with `npm run -s gate -- test --here --base 30aa102` and an explicit suite list. First full request used `test/apps/scheme,typecheck/apps/scheme,scheme/sicp`. The final focused request uses `scheme/heap,typecheck/apps/scheme,scheme/sicp`.
