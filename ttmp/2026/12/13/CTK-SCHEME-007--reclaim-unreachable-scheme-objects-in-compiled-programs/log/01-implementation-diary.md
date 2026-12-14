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

## Step 3. Measure memory, compare programs and submit the checkpoint

Implementation commit `7e27d67` includes the bounded heap, root-stack protocol, port IDs and permanent regression tests. The final focused suite combined the restored scan policy with a stronger bounded-spelling test. The full workspace request started earlier on the same collector before the copied-counter reset and additional tests.

### Prompt Context

Continue the Scheme runtime and garbage collection request from Step 1. The parent coordinator owns the pull request, checkpoint follow-up and vault publication.

### What I did

Linked `78-scheme-heap.local.ts` and `72-sicp.local.ts`. Ran `npm run -s gate -- test --here --base 30aa102 --suites scheme/heap,typecheck/apps/scheme,scheme/sicp`. Saved the per-example rows and compared the whole-file observation against CTK-SCHEME-006. Removed both links with `npm run -s gate -- unlink`. Wrote the textbook report and related the implementation files using docmgr.

### Why

Stress validates movement. The corpus measurements cover actual call graphs and raw memory use. The former Chibi run provides a consistent baseline because it used the same completed program and the same measurement boundary.

### What worked

Local tree `16790acc72531cc6` passed all three focused demands. The SICP log contains 55 program records and five summaries. The compiled factorial result was 720 in every engine. The 256-name stress case passed within 4,096 active bytes. Both Chibi whole-file observations reported 1,240 events, 4,927 procedures and 524,288 bytes.

### What didn't work

An evidence search using `rg 'size|bytes|procedures: 4927|events: 1240' ttmp/2026/12/13/CTK-SCHEME-00{5,6}*/{log,sources,analysis} --glob '*.md' --glob '*.txt'` stopped at `zsh:1: no matches found: ttmp/2026/12/13/CTK-SCHEME-005*/analysis`. Searching the two ticket roots directly located `CTK-SCHEME-006*/sources/chibi.txt`. No failure in the restored focused suite.

### What I learned

With the earlier 8,388,608-byte whole-file footprint, the new measurement represents a 93.75% reduction in linear memory. The pressure run used one 65,536-byte page containing the image, roots, live heap and scratch space.

### What was tricky to build

Local requests each identify themselves as r1. The tree, suite and local job directories distinguish the first workspace run (`31b181-j2`), the deliberate failure (`1b6cfe-j2`), the final focused heap request (`32feaa-j4`) and SICP comparison (`32feaa-j3`).

### What warrants a second pair of eyes

Review the distinction between occupied bytes and reserved linear capacity. Host port state is retained for the life of its instance. All work between polls must fit in the remaining heap.

### What should be done in the future

Review checkpoint `r5740` before recording its verdict. The coordinator will publish the project report and merge the branch.

### Code review instructions

Read `sources/finalheap.txt` alongside `sources/sicp.jsonl`. Compare `sources/pressure.txt` to the lower bound in `apps/scheme/test/heap.test.ts`. The report has the worked example and a forwarding trace.

### Technical details

`npm run -s gate -- plan checkpoint --base origin/main` reached the Scheme tests on both architectures and the x64 typecheck. `npm run -s gate -- checkpoint --base origin/main --suites test/apps/scheme,typecheck/apps/scheme --no-supersede --detach` submitted `r5740` for tree `28ce8c435e946479`. This narrowed application-only request has 29 items. `docmgr doctor --ticket CTK-SCHEME-007 --stale-after 30` passed.

The earlier workspace request on tree `28cef000210b3daf` finished successfully. The [local verdict](../sources/first.txt) reports 82 tests with checks off, 82 with checks on, the typecheck and SICP. The [Chibi extract](../sources/chibi.txt) shows the two complete whole-file executions and all isolated groups. The separate [final focused run](../sources/finalheap.txt) includes the seven new tests. The combined suite is the subject of `r5740`.
