---
Title: Design diary
Ticket: CTK-CL-PERF-03
Status: active
Topics:
    - frontend
    - backend
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Decisions, primary sources and publication checks for CTK-CL-PERF-03."
LastUpdated: 2026-12-16T10:25:06.360062724-05:00
WhatFor: "Record the work needed to reproduce and reassess this guide."
WhenToUse: "Before revising the design or starting implementation."
---

# Design diary

## Step 1: Separate compiler preparation from activation

Traced pending decisions, the Mid schedule, pass timing and window assembly. Compared the earlier saved-application and cold-system results.

### Prompt Context

**User prompt (verbatim)**

> Ok, Create a new roadmap ticket thatn is about making the compiler performant, then design out milestones and how to group them into tickets (not too granular either).
>
> Then for each ticket, Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>  (well, detailed as far as you can design it out for now, you can revise the design docs once more has been implemented later on).

**Assistant interpretation**

Cut unnecessary preparation by measuring entry demand, transformation costs and shared object construction.

**Inferred user intent**

Give a new contributor enough technical context to implement and challenge the proposal as evidence arrives.

### What I did

- Created the ticket, this log, [the guide](../../CTK-CL-PERF-03--compiler-throughput-and-native-compilation-units/design-doc/01-choosing-when-and-how-much-common-lisp-code-to-compile.md) and [the implementation tasks](../tasks.md) with docmgr on `ctk/common-lisp-performance-roadmap`.
- Reviewed [backend.ts](../../../../../../apps/common-lisp/src/world/backend.ts), [machine.ts](../../../../../../apps/common-lisp/src/world/machine.ts), [packages/mid/src/opt/pipeline.ts](../../../../../../packages/mid/src/opt/pipeline.ts), [optimization-studies.md](../../../../../../packages/toolkit/docs/optimization-studies.md), [window-image.ts](../../../../../../packages/run/src/native/window-image.ts), [entry.test.ts](../../../../../../apps/common-lisp/test/entry.test.ts).
- Related the primary implementation files and checked relative links. Sent the guide with the repository wrapping header to reMarkable Cloud.

### Why

Moving cost onto first use can make a subsequent request unexpectedly slow. Raw load latency alone rewards deferral.

### What worked

The old on-entry system paid 13.615 seconds on repeated ASDF. The new scalar profile points to emission and assembly as well as optional passes.

### What didn't work

No failed guide publication. The historical limitations described in the guide remain separate from this design work.

### What I learned

A new schedule edit can be isolated with the existing Mid replay owner.

### What was tricky to build

The entry counter is per pool. An initializer is entry zero. A pass reporting no modifications can be a required verification step.

### What warrants a second pair of eyes

Check lease lifetime, conditional schedule edits and whether the workload classification generalizes beyond the training fixture.

### What should be done in the future

Trace bootstrap, form graph and target preparation costs for a real source load and a saved application. Revise the guide before implementing the affected interfaces.

### Code review instructions

Read the guide against the linked files. Run `docmgr doctor --ticket CTK-CL-PERF-03 --stale-after 30`.

### Technical details

The baseline is `ab414dc`. This step covers design and recorded evidence only. The upload confirmation refers to cloud delivery.

```text
remarquee upload bundle ttmp/2026/12/16/CTK-CL-PERF-03--compiler-throughput-and-native-compilation-units/design-doc/01-choosing-when-and-how-much-common-lisp-code-to-compile.md --name "CTK-CL-PERF-03 Compilation policy and throughput" --remote-dir "/ai/2026/12/16/Compiler-Toolkit/Common-Lisp/Performance" --latex-header-file ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/03-wrapping.tex --toc-depth 2 --non-interactive
OK: uploaded CTK-CL-PERF-03 Compilation policy and throughput.pdf -> /ai/2026/12/16/Compiler-Toolkit/Common-Lisp/Performance
```
