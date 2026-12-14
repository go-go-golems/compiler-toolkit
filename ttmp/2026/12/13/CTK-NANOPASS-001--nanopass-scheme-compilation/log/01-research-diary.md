---
Title: Research diary
Ticket: CTK-NANOPASS-001
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Can the production Scheme front end support small, separately checkable transformations?"
LastUpdated: 2026-12-13T20:43:34.856884281-05:00
WhatFor: "Design and evaluate the compiler reproduction."
WhenToUse: "Before implementing or reviewing this study."
---

# Research diary

## Step 1 — Locate the existing boundary

Can the production Scheme front end support small, separately checkable transformations? I opened this design ticket against the merged workspace and treated that question as the criterion for choosing an experiment.

### Prompt Context

**User prompt (verbatim)**

> Ok, create a research parent ticket with all that and the matrix, and then 5 tickets for the 5 examples you chose, with for each; Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.

**Follow-up (verbatim)**

> rebase on main also if you haven't because we have a full chibi scheme coverage passing scheme compiler in there

**Assistant interpretation** Write an implementable research design and deliver it for reading.

**Inferred user intent** Determine where the existing toolkit supports a compiler technique and where it would need new concepts.

### What I did

- Ran `docmgr status --summary-only` and created CTK-NANOPASS-001 with a design document and this log.
- Ran `git fetch origin main` and `git rev-list --left-right --count HEAD...origin/main`. Both counts were zero at `5490a1b`. No rebase was necessary.

### Why

The checked-in Scheme workspace already compiles the pinned Chibi suite. A comparison against a superseded compiler would obscure what each experiment adds.

### What worked

`node --conditions=ctk-source` resolved the public toolkit package. A graph with one constant node returned 2. The Racket installation reports 8.10. `raco pkg show automata-lib nanopass hosted-minikanren` listed none of the three packages.

### What didn't work

A public surface probe printed `function undefined` for `typeof tk.ir,typeof tk.stageGraph`. `packages/toolkit/src/index.ts:59` exposes `tk.graph`. The constant-node probe used that spelling.

### What I learned

Stage dependencies can connect arbitrary typed values. A compiler stage need not be a pass over a toolkit function.

### What was tricky to build

Distinguishing a checked-in conformance result from evidence for the proposed algorithm requires separate denominators.

### What warrants a second pair of eyes

Review the proposed observation and the independence of the comparison implementation before accepting an experimental result.

### What should be done in the future

Follow the guide's implementation sequence. This ticket remains open for those changes.

### Code review instructions

Read the design, then the probe and the measured output in `sources/`. Compare the public symbols with `packages/toolkit/src/index.ts`.

### Technical details

All examples are research records against `5490a1b`. No changes to production sources, suite configuration or dependency manifests are part of this step.

## Step 2 — Check the design with a concrete observation

The sample expanded to 58 procedures. Procedure 0 captured x directly and %wide-+ through a cell. The result isolates one design assumption before implementation.

### Prompt Context

See Step 1 for the original scope. The design should teach the mechanism and provide an independent way to evaluate it.

### What I did

Ran `node --conditions=ctk-source ttmp/2026/12/13/CTK-NANOPASS-001--nanopass-scheme-compilation/scripts/01-probe.mjs` from the repository root. Saved the output and wrote `sources/01-reading.md` from the primary references.

### Why

Can the production Scheme front end support small, separately checkable transformations? A small controlled input makes this question inspectable before a full compiler exists.

### What worked

The script produced `sources/probe.txt` under Node 24.18.0. The manual distinguishes an input grammar from a successor grammar obtained by adding and removing productions. See also the public compiler example in tests/compiler.rkt.

### What didn't work

No probe execution failed. The script does not establish end-to-end correctness of a proposed compiler.

### What I learned

The original infrastructure paper motivates small changes per language. The proposed implementation makes the differences explicit as checked refinements of existing Core.

### What was tricky to build

Capturing only source names misses the library procedure. Preserve actual binding identity and free-set order.

### What warrants a second pair of eyes

Compare both pipelines on the complete Chibi fixture and measure stage costs.

### What should be done in the future

Implement the exhaustive Core traversal and scope verifier. Keep the implementation tasks open until measured.

### Code review instructions

Check the public API references in the guide and the files listed in its RelatedFiles metadata. Compare the example's result with `sources/probe.txt`.

### Technical details

The source baseline is `5490a1b`. The research probes are descriptive and were not submitted as repository test suites.
