---
Title: Persistent native product implementation diary
Ticket: CTK-CL-PERF-06
Status: active
Topics:
    - backend
    - tooling
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-16T11:34:11.512256661-05:00
WhatFor: ""
WhenToUse: ""
---

# Persistent native product implementation diary

## Step 1: Locate a reusable, checked product

The grouped installation experiment completed at `ee9741a`. I took its eight-function application and looked at the cost of restoring it. The selected native link already has a complete program and frame widths. A hit there can eliminate backend work without storing a Lisp heap handle or loading an arbitrary native file from an application.

### Prompt Context

**User prompt (verbatim)**

> Then implement, you can use subagents when appropriate. All should commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
>
> After each milestone / significant work is done:
>  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>  Commit and push the bsidian vault when done (go-go-parc vault).

**Assistant interpretation** — Implement native code persistence with checked installation, tests of live Lisp behavior, a deployment comparison and a report for the coordinator to publish.

**Inferred user intent** — Reduce repeated compiler time for real applications while preserving caller control over compilation and the integrity of installed code.

### What I did

- Created `/tmp/ctk-perf06-products` on `ctk/cl-perf-06` from `ee9741a` and merged `1d883cc` for masked frame verification. The shared baseline is `c7b7d82`.
- Ran `npm install --offline --ignore-scripts --no-audit --no-fund` and `docmgr doc add --ticket CTK-CL-PERF-06 --doc-type log --title "Persistent native product implementation diary"`.
- Read the ticket design, implementation tasks, PERF-03 evidence, Run loader and descriptor checks, Mid serializer, Lisp artifact, image, platform filesystem and ASDF APIs. Revised the guide before implementing code.

### Why

The complete Mid in `WindowLink` captures resolved compiler decisions and object layout assumptions in instructions or prefix widths. A private target product can be independent of receiving-world mutable state.

### What worked

The previous installation policy already takes a first-class native link. The merged application and Run work needed no conflict resolution.

### What didn't work

No command failed during setup. Earlier whole-image keying would invalidate unrelated machine code on a single Lisp edit. The actual installation boundary gives a simpler product-local input.

### What I learned

The native loader already checks descriptor ABI and prefix width. It cannot establish executable provenance. Only a private trusted publication boundary can provide that property here.

### What was tricky to build

A key from Mid text alone omits target features and frame widths. A checksum alone cannot authorize running native instructions. The guide separates compiler identity, permission to publish and validation of the receiving program.

### What warrants a second pair of eyes

Review publication concurrency, the actual coverage of Mid serialization for the allowed instruction subset, and the decision to require an explicit deployment build contract.

### What should be done in the future

Probe the Linux descriptor and publication operations on both hosts, then implement the shared link. Add the ASDF provider change and matched fresh-process workload before making any latency claim.

### Code review instructions

Start at the [revised guide](../design-doc/01-restoring-a-compiled-lisp-application-without-rebuilding-its-native-code.md), then read [window-image.ts](../../../../../../packages/run/src/native/window-image.ts) and [the Mid encoder](../../../../../../packages/mid/src/serial.ts).

### Technical details

The PERF-04 stack option is off. Each integration with a new compiler or ABI uses a distinct deployment revision. No native library is distributed in the ticket.
