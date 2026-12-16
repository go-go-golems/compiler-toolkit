---
Title: Native memory snapshot diary
Ticket: CTK-CL-RET5
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://packages/run/src/native/host.c
      Note: Native process memory and export lookup
    - Path: repo://packages/run/src/native/instance.ts
      Note: Long-lived synchronous host client
    - Path: repo://ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/scripts/20-memory-probe.mjs
      Note: Design probe of decoder and growth behavior
ExternalSources: []
Summary: Implement and measure bounded reads from a persistent native instance.
LastUpdated: 2026-12-15T21:54:15.114525462-05:00
WhatFor: Reproduce the exact rational result and review transport checks.
WhenToUse: When changing the native host or consuming memory from a compiled result.
---

# Native memory snapshot diary


## Step 1 — Locate ownership and measure the rational result footprint

I used the new review worktree at `eb52f45`. I traced a scalar result through the same compiler and host a caller would use, then instrumented the WebAssembly decoder for the valid byte ranges. This gives a useful observation before selecting an encoding.

### Prompt Context

**User prompt (verbatim)**

> ok, the goal is to create an industrial-grade lisp compiler. continue following the roadmap and for whatever tickets ahead of you Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>
> As you then go trough the tickets and work (in parallel subagents or serially), before you start a ticket, make sure to flesh out the design document in full with all the gained new knowledge, and then start working on them, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
>
> After each ticket is done,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>
> Do add some "retrospective" tickets in there that are used to assess and refactor and tighten up things and take a step back, to stay in line with building a powerful reusable toolkit, using common lisp as a pressure point to make the thing coherent, elegant, reusable, consistent, around a set of sound core components.
>
> Leverage the fact that we can so easily define IRs and compiler passes and different approaches to be bold and not hesitate to run experiments and try different avenues.
>
>  Commit and push the bsidian vault when done (go-go-parc vault).

**Assistant interpretation** — add the smallest Run operation that lets a Scheme caller observe graph-valued results. Keep the distinct Common Lisp activation contract intact.

**Inferred user intent** — verify real clients, keeping the reusable component independent of their language-specific encodings.

### What I did

- Read the ticket guide and compared `nativeInstance`, `nativeWindow`, Scheme's `decode`, `ctkw_export` and the allocation and growth code in `runtime.c`.
- Registered `gate/68-snapshot.ts` for `cl/review-snapshot` and ran `scripts/20-memory-probe.mjs` through the local Gate.
- Probed the Node hex reader, a Mid memory that grows from zero to one page and the two Scheme compiler routes. Saved the raw [job](../sources/20-probe.txt) and [verdict](../sources/20-preflight.txt).

### Why

The long-lived process already retains globals and a linear memory per instance. The alternative of borrowing a Lisp scratch image cannot preserve this module's state. A result checksum alone cannot exercise a graph decoder.

### What worked

Local `r1` passed on tree `2524fc000ac511fb`. Both routes returned a valid native scalar, and WebAssembly yielded the expected text. Memory growth returned the old size zero, then −1 at the declared maximum.

### What didn't work

No development command failed. The assertion for a truncated WebAssembly prefix intentionally observed `RangeError`. Piping a directory listing to `head` displayed `ls: write error: Broken pipe` after finding the job directory. This did not affect the Gate job.

### What I learned

The decoder read 224 distinct bytes in [66,120, 68,208), a span of 2,088 bytes. The smallest absolute prefix is 68,208 bytes for this layout. A full read uses 131,072 bytes. Native and WebAssembly both returned the word 68,195 here. Only the decoded result is a correctness requirement.

### What was tricky to build

The probe of `Buffer.write(str, 'hex')` wrote one byte for `ŦŦ`. Checking the count alone is insufficient. Explicitly require ASCII hexadecimal and exact length. Use fresh unpooled backing storage so a reader cannot reach unrelated bytes through `DataView.buffer`.

### What warrants a second pair of eyes

Verify the complete range against the live extent in the native host, including zero-length reads and the exclusive end. Check that a later call cannot mutate a previous copy.

### What should be done in the future

Add `snapshot(offset, length): DataView` to `NativeInstance`, then test actual decoded output, growth, corrupted replies and isolation on both native hosts.

### Code review instructions

Compare the output with `apps/scheme/src/values.ts` and inspect the size update in `packages/run/src/native/runtime.c`. The local command exercised x64 only.

### Technical details

```sh
docmgr doc add --ticket CTK-CL-RET5 --doc-type log --title "Native memory snapshot diary"
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/gate/68-snapshot.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base eb52f45 --no-supersede --suites cl/review-snapshot
```
