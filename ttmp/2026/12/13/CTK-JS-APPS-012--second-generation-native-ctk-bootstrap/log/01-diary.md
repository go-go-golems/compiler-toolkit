---
Title: Diary
Ticket: CTK-JS-APPS-012
Status: active
Topics:
    - js
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Use one native compiler to build its successor, then compare independent applications with Node."
LastUpdated: 2026-12-13T13:53:50.317709466-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## Step 1 — Define what proves a second generation

I traced the difference between compiling a normal application and emitting a compiler that must read source itself. The design defines a separate observable result for each generation.

### Prompt Context

**User request (verbatim)**

> ok, create the three tickets and write design docs, and add to ROADMAP. Then open a PR.

**Follow-up (verbatim)**

> i merged your branch btw. at the end,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>  Commit and push the bsidian vault when done (go-go-parc vault).

The requested deliverable is a planning PR and a published project report. Implementation remains open.

### What I did

I compared build.mjs, entry.js, the native shell wrapper, wholeRuntime and the APPS-009 driver. I checked how the WASI host exposes program arguments.

### Why

A fresh application comparison demonstrates code generation. Self-compilation additionally requires the produced compiler to accept another input and perform code generation.

### What worked

The host already exposes args_sizes_get and args_get. The native build already records compiler identity and creates a complete bundle.

### What didn't work

No failure in this design step. The shared branch setup is documented in APPS-010, Step 1.

### What I learned

The seed includes the input reader. The streaming target receives only GC options today. The compiler-target choice needs propagation, including through the successor.

### What was tricky to build

Source code bytes, executable identity and application output play different roles. The plan keeps the input fixed while allowing the binaries to differ.

### What warrants a second pair of eyes

Verify the separation between compiler-only input and normal application globals. Check memory bounds after laying out the actual successor image.

### What should be done in the future

Build the seed once and make the fresh-script test the first executable milestone before the application matrix.

### Code review instructions

Read the build and wrapper scripts before the new settings proposal, then inspect the completion marker and artifact directory rules.

### Technical details

The current seed uses two 1,008 MiB regions. Sizing the successor requires checking image and collector metadata first. No new compiler was built for this plan.

## Step 2 — Review the proposal against the merged implementation

Commit 407ced9 added the three designs on top of the merge of PR #89. The combined project report lives in APPS-012, design-doc/02.

### Prompt Context

See Step 1 for both requests. This checkpoint covers the planning documents and their supporting evidence.

### Evidence and commits

- `docmgr doctor --ticket CTK-JS-APPS-012` passed. A local link check covered 74 paths and anchors across the original planning change.
- All 21 source links in the combined report resolved at the pinned revision. The report distinguishes the existing seed from the proposed C2.

### Noteworthy decisions or failures

The planning PR targets main directly because PR #89 merged while I was writing. No implementation, suite or timing claims are part of this change.

### Remaining requirements and next action

Freeze the compiler bundle and establish compiler-target runtime settings for both generations. The open tasks describe the remaining implementation.
