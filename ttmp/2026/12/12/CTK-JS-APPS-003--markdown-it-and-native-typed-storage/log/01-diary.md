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

## Step 2 — Give unsigned views shared storage

The initial designs landed in `5def073`. I followed the two entity tables to their constructors and then followed URI encoding to its hexadecimal conversion.

### Prompt Context

See Step 1.

### What I did

Added managed buffers and unsigned views to the runtime class layout and builtin image. Routed indexed access and key enumeration to typed storage. Reused the existing byte loads, stores and word conversions. Added a forced-collection comparison and a replay script.

### Why

Markdown-it decodes code units. The CTK frontend also hashes bytes in place, with an overlapping view and big-endian output.

### What worked

`node --conditions=ctk-source apps/js/src/cli.ts rtq check` accepted the runtime. `batch bash "$A/07-test.sh" --test-name-pattern typed` passed with collection and verification at every allocation.

### What didn't work

`batch bash "$S/01-replay.sh" markdown` compiled all 297 functions but exited 1. The executable exited 134 with `ctk-js: abort: a feature this build does not support yet` and `wasm trap: unreachable`. See `sources/markdown.buffers.json`. Inspection commands also included `cat "$A/../sources/markdown.source.json"` and `rg ... apps/js/src/host.ts` with `No such file or directory`. The earlier receipt has a stage suffix and HostRuntime lives in `runtime.ts`. A search using `apps/js/src/{whole,rtq/*.ts}.ts` failed with `zsh:1: no matches found: apps/js/src/rtq/*.ts.ts`. Repeated the search under src directly.

### What I learned

Enumerating uncovered functions hid argument-dependent gaps. Number.prototype.toString exists but aborted on a radix other than 10. Both URI caches request 16 at markdown.js lines 319 and 401.

### What was tricky to build

Validate the relative offset and element count before multiplying and snapshot overlapping .set reads. Nested views must keep the original buffer reachable after evacuation.

### What warrants a second pair of eyes

Inspect the bounds at NewView and WordOffset and the distinction between a missing own element and undefined.

### What should be done in the future

Replay the original source after adding integer conversion for radices 2 through 36.

### Code review instructions

Read runtime/buffers.rtq beside elements.rtq, then the package-native comparison.

### Technical details

The typed subset supports fixed buffers, ordinary array-like inputs, unsigned widths 1, 2 and 4, and DataView unsigned 32-bit operations. The VM already uses little-endian word helpers.

## Step 3 — Verify the full render

The second run matched Node.

### Prompt Context

See Step 1.

### What I did

Ran the unmodified bundle with the checked URI format conversion.

### Why

An exit status alone missed the earlier uncaught exception.

### What worked

`batch bash "$S/01-replay.sh" markdown` matched both outputs with zero rejections. `batch npm run check -w apps/js` exited 0.

### What didn't work

No new failures.

### What I learned

The decimal-only implementation was the remaining abort on this path.

### What was tricky to build

Keep the input digest identical across replays.

### What warrants a second pair of eyes

Nondecimal input domain and typed index bounds.

### What should be done in the future

Continue with APPS-004.

### Code review instructions

Compare the two JSON receipts.

### Technical details

The signature check covers the original 253,361 bytes.
