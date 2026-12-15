---
Title: Implementation diary
Ticket: CTK-CL-RET3
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Review live expansion, lexical analysis, dynamic unwind and source provenance. Measure retention in an interactive session and remove unwarranted duplication at the toolkit boundary."
LastUpdated: 2026-12-15T10:03:56.161540224-05:00
WhatFor: "Review live expansion, lexical analysis, dynamic unwind and source provenance. Measure retention in an interactive session and remove unwarranted duplication at the toolkit boundary."
WhenToUse: "Read before planning or changing this subsystem."
---

# Implementation diary

## Step 1 — Establish the ownership experiment after the recovery implementation

The preceding ticket introduced real handler and restart scopes and a host debugger. Measurements on the final local revision showed stable Lisp object counts after repeated execution. The design now asks whether compiling new forms has the same property and whether a cached graph has correct roots while stages are evaluated separately.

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

**Assistant interpretation** Continue the industrial Common Lisp roadmap in measured, independently reviewed increments.

**Inferred user intent** Produce a usable compiler and a reusable toolkit, preserving evidence that a new contributor can independently evaluate.

### What I did

- Traced the application from Reader.read through expansion, resolution, bytecode, a linked literal pool and the copied file graph.
- Compared the proposed measurement to the actual CL-013 and RET1 probes. Located the independent Scheme expansion scopes in `apps/scheme/src/expand.ts`.
- Revised the proposed checks to include generated names between dependent graph stages and the case where an imported symbol loses its home package. Read the toolkit's existing passive inspection and invocation counters.
- Created the intern guide and `sources/guide-review.txt`, related seven sources, ran `docmgr doctor --ticket CTK-CL-RET3 --stale-after 30` and published the guide before modifying compiler code for this ticket.

### Why

A symbol printed at a debugger stop or returned by a macro must survive even when it has no direct binding in a package. The collector cannot infer those owners from host references to bigint values.

### What worked

The preceding measured service was committed in `764d206` and `3166060`. A clean doctor report and the remote directory listing confirm that the design is available. The upload returned `OK: uploaded CTK-CL-RET3 Reviewing compiler and runtime after recovery.pdf -> /ai/2026/12/15/Compiler-Toolkit/Common-Lisp`.

### What didn't work

The first file lookup assumed `packages/toolkit/src/graph.ts`. `rg -n 'get\(|describe\(|revision|class Graph' packages/toolkit/src/graph.ts` reported `rg: packages/toolkit/src/graph.ts: IO error for operation on packages/toolkit/src/graph.ts: No such file or directory (os error 2)`. Searching for the StageGraph declaration located `packages/toolkit/src/stages.ts`.

### What I learned

The current graph already knows when a computation ran and when a producer invalidated a dependent. A compiler macro can also return its input unchanged. The current observer records accepted expansions. Use separate observations for those two questions.

### What was tricky to build

A package can own a symbol with a different or absent home. A code pool can own words stored only in debugging metadata. Those cases cannot be tested by running a closed numeric program once.

### What warrants a second pair of eyes

Review the scope assumptions in the design. In particular, check whether a separately consumed graph remains usable while its source occurrence is live.

### What should be done in the future

Measure first. A new heap extension earns its place only if the direct alternatives do not cover real escaping references.

### Code review instructions

Read the guide's ownership table, the live symbol and cell maps in `world.ts`, `Heap.compact` and the local variables captured by the Scheme expander. Follow the `exercise` comparison in the preceding ticket's `scripts/02-probe.mjs`.

### Technical details

```sh
remarquee upload bundle ttmp/2026/12/15/CTK-CL-RET3--review-lisp-expansion-control-and-toolkit-boundaries/design-doc/01-reviewing-the-compiler-and-runtime-after-recovery-became-programmable.md --name "CTK-CL-RET3 Reviewing compiler and runtime after recovery" --remote-dir "/ai/2026/12/15/Compiler-Toolkit/Common-Lisp" --latex-header-file ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/03-wrapping.tex --toc-depth 2 --non-interactive
```

The final CL-013 ledger establishes 311 Common Lisp and 56 Workbench tests per mode on x64 as well as 1,666 reviewed test identities. All future comparisons must report the two original cohorts separately.
