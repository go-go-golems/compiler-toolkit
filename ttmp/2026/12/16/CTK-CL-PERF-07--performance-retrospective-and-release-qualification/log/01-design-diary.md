---
Title: Design diary
Ticket: CTK-CL-PERF-07
Status: active
Topics:
    - testing
    - tooling
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Decisions, primary sources and publication checks for CTK-CL-PERF-07."
LastUpdated: 2026-12-16T10:25:13.169369002-05:00
WhatFor: "Record the work needed to reproduce and reassess this guide."
WhenToUse: "Before revising the design or starting implementation."
---

# Design diary

## Step 1: Specify the integrated review

Combined release evidence, Gate policy and API ownership into one retrospective. Distinguished the four historic conformance profiles from the separate driver discrepancy.

### Prompt Context

**User prompt (verbatim)**

> Ok, Create a new roadmap ticket thatn is about making the compiler performant, then design out milestones and how to group them into tickets (not too granular either).
>
> Then for each ticket, Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>  (well, detailed as far as you can design it out for now, you can revise the design docs once more has been implemented later on).

**Assistant interpretation**

Integrate the two development tracks, reassess shared abstractions and select supported deployment policies.

**Inferred user intent**

Give a new contributor enough technical context to implement and challenge the proposal as evidence arrives.

### What I did

- Created the ticket, this log, [the guide](../../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/design-doc/01-making-a-performance-decision-for-the-shared-toolkit-and-common-lisp.md) and [the implementation tasks](../tasks.md) with docmgr on `ctk/common-lisp-performance-roadmap`.
- Reviewed [02-compare.py](../../../../../../ttmp/2026/12/16/CTK-CL-023--qualify-the-combined-common-lisp-compiler-and-runtime/scripts/02-compare.py), [tools/gate/docs/user-guide.md](../../../../../../tools/gate/docs/user-guide.md), [api-design.md](../../../../../../packages/toolkit/docs/api-design.md), [systems.ts](../../../../../../apps/common-lisp/src/systems.ts), [apps/scheme/src/lower.ts](../../../../../../apps/scheme/src/lower.ts), [r10231-comparison.txt](../../../../../../ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/sources/r10231-comparison.txt).
- Related the primary implementation files and checked relative links. Sent the guide with the repository wrapping header to reMarkable Cloud.

### Why

Passing totals can mask a newly failing case and an unrelated fix. A speedup can also depend on moving cost to another operation.

### What worked

The comparison by name allows path counts to change while preserving every recorded disposition and diagnostic.

### What didn't work

No failed guide publication. The historical limitations described in the guide remain separate from this design work.

### What I learned

The application VM and optional Gate engines are different test dimensions.

### What was tricky to build

A past full PR request prevented by a server mismatch does not cover the next integrated candidate. Distinct workloads can justify distinct policies.

### What warrants a second pair of eyes

Review a concrete second caller before generalizing shared facilities. Keep raw discrepancies, held-out data and unresolved measurements visible.

### What should be done in the future

Freeze candidate inputs, baseline, held-out workloads, engine choices and supported targets. Revise the guide before implementing the affected interfaces.

### Code review instructions

Read the guide against the linked files. Run `docmgr doctor --ticket CTK-CL-PERF-07 --stale-after 30`.

### Technical details

The baseline is `ab414dc`. This step covers design and recorded evidence only. The upload confirmation refers to cloud delivery.

```text
remarquee upload bundle ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/design-doc/01-making-a-performance-decision-for-the-shared-toolkit-and-common-lisp.md --name "CTK-CL-PERF-07 Architecture review and qualification" --remote-dir "/ai/2026/12/16/Compiler-Toolkit/Common-Lisp/Performance" --latex-header-file ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/03-wrapping.tex --toc-depth 2 --non-interactive
OK: uploaded CTK-CL-PERF-07 Architecture review and qualification.pdf -> /ai/2026/12/16/Compiler-Toolkit/Common-Lisp/Performance
```
