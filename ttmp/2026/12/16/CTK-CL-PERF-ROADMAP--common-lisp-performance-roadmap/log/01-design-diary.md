---
Title: Design diary
Ticket: CTK-CL-PERF-ROADMAP
Status: active
Topics:
    - frontend
    - backend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Decisions, primary sources and publication checks for CTK-CL-PERF-ROADMAP."
LastUpdated: 2026-12-16T10:24:57.495868117-05:00
WhatFor: "Record the work needed to reproduce and reassess this guide."
WhenToUse: "Before revising the design or starting implementation."
---

# Design diary

## Step 1: Design the performance program

Grouped seven decisions into four milestones. Used the merged tree and frozen receipts to distinguish what already runs from the work needed to improve it.

### Prompt Context

**User prompt (verbatim)**

> Ok, Create a new roadmap ticket thatn is about making the compiler performant, then design out milestones and how to group them into tickets (not too granular either).
>
> Then for each ticket, Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>  (well, detailed as far as you can design it out for now, you can revise the design docs once more has been implemented later on).

**Assistant interpretation**

Separate startup, throughput and memory decisions using the system merged in PR 126.

**Inferred user intent**

Give a new contributor enough technical context to implement and challenge the proposal as evidence arrives.

### What I did

- Created the ticket, this log, [the guide](../../CTK-CL-PERF-ROADMAP--common-lisp-performance-roadmap/design-doc/01-making-common-lisp-programs-fast-to-build-start-and-run.md) and [the implementation tasks](../tasks.md) with docmgr on `ctk/common-lisp-performance-roadmap`.
- Reviewed [session.ts](../../../../../../apps/common-lisp/src/world/session.ts), [native.ts](../../../../../../apps/common-lisp/src/world/native.ts), [machine.ts](../../../../../../apps/common-lisp/src/world/machine.ts), [api-design.md](../../../../../../packages/toolkit/docs/api-design.md), [01-payback.tsv](../../../../../../ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/sources/01-payback.tsv).
- Related the primary implementation files and checked relative links. Sent the guide with the repository wrapping header to reMarkable Cloud.

### Why

The same arithmetic changes cost by orders of magnitude across a live function boundary. A plan to speed up arithmetic alone would miss the host transitions, installation time and memory costs.

### What worked

The staged split allows two independent pilots after a shared baseline. The frame map is the interface between calls and storage. A rejected experiment can still define that interface.

### What didn't work

Initial discovery with `ls -d ttmp/2026/12/16/*PERF*` returned `zsh:1: no matches found: ttmp/2026/12/16/*PERF*`. There were no preexisting performance tickets under that pattern. A lookup of `packages/mid/src/opt/*plan*` also matched no paths. Searching for `class MidPlan` found `opt/pipeline.ts`.

### What I learned

The load-only crossover depends on the operation mix and input size.

### What was tricky to build

The parked CL-024 prototype is outside the merged tree. Its role is prior evidence for the calls pilot. The roadmap absorbs its review without changing the old ticket.

### What warrants a second pair of eyes

Check the work split after the ASDF replay. Resolve whether control of library lifetime belongs in Run or in the program pool.

### What should be done in the future

Establish one auditable cost and correctness baseline with PERF-01. Revise the guide before implementing the affected interfaces.

### Code review instructions

Read the guide against the linked files. Run `docmgr doctor --ticket CTK-CL-PERF-ROADMAP --stale-after 30`.

### Technical details

The baseline is `ab414dc`. This step covers design and recorded evidence only. The upload confirmation refers to cloud delivery.

```text
remarquee upload bundle ttmp/2026/12/16/CTK-CL-PERF-ROADMAP--common-lisp-performance-roadmap/design-doc/01-making-common-lisp-programs-fast-to-build-start-and-run.md --name "CTK-CL-PERF-ROADMAP Roadmap and engineering decisions" --remote-dir "/ai/2026/12/16/Compiler-Toolkit/Common-Lisp/Performance" --latex-header-file ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/03-wrapping.tex --toc-depth 2 --non-interactive
OK: uploaded CTK-CL-PERF-ROADMAP Roadmap and engineering decisions.pdf -> /ai/2026/12/16/Compiler-Toolkit/Common-Lisp/Performance
```
