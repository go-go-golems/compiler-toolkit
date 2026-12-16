---
Title: Design diary
Ticket: CTK-CL-PERF-02
Status: active
Topics:
    - frontend
    - backend
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Decisions, primary sources and publication checks for CTK-CL-PERF-02."
LastUpdated: 2026-12-16T10:25:04.67599398-05:00
WhatFor: "Record the work needed to reproduce and reassess this guide."
WhenToUse: "Before revising the design or starting implementation."
---

# Design diary

## Step 1: Design the guarded call experiment

Compared the normal and helper loops with the graph, activation and window verifier. Wrote the proposed lookup, guard set, substitution and private-callee experiment.

### Prompt Context

**User prompt (verbatim)**

> Ok, Create a new roadmap ticket thatn is about making the compiler performant, then design out milestones and how to group them into tickets (not too granular either).
>
> Then for each ticket, Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>  (well, detailed as far as you can design it out for now, you can revise the design docs once more has been implemented later on).

**Assistant interpretation**

Remove repeated host transitions for arithmetic helpers whose live definitions can be proved and guarded.

**Inferred user intent**

Give a new contributor enough technical context to implement and challenge the proposal as evidence arrives.

### What I did

- Created the ticket, this log, [the guide](../../CTK-CL-PERF-02--native-calls-and-guarded-specialization-across-lisp-functions/design-doc/01-keeping-arithmetic-calls-in-native-code-across-live-definitions.md) and [the implementation tasks](../tasks.md) with docmgr on `ctk/common-lisp-performance-roadmap`.
- Reviewed [kernel.ts](../../../../../../apps/common-lisp/src/world/kernel.ts), [native-loop.ts](../../../../../../apps/common-lisp/src/world/native-loop.ts), [native-sites.ts](../../../../../../apps/common-lisp/src/world/native-sites.ts), [machine.ts](../../../../../../apps/common-lisp/src/world/machine.ts), [window-image.ts](../../../../../../packages/run/src/native/window-image.ts), [native-loop.test.ts](../../../../../../apps/common-lisp/test/native-loop.test.ts).
- Related the primary implementation files and checked relative links. Sent the guide with the repository wrapping header to reMarkable Cloud.

### Why

Current arithmetic recognition works inside the callee, but the outer program still crosses into native code 2,054 times per helper batch.

### What worked

A three-iteration example gives 19 before replacement, 21 through the new function and 5 from the saved old function on arguments 1 and 2.

### What didn't work

No failed guide publication. The historical limitations described in the guide remain separate from this design work.

### What I learned

The verifier prohibits unrestricted calls in a native window.

### What was tricky to build

A multiplication dependency introduced inside a helper must be observed even if the caller never names multiplication. A compiler that remembers only the name cannot identify a live closure.

### What warrants a second pair of eyes

Review source visibility versus image registration and whether an independently checked private leaf merits changing Run.

### What should be done in the future

Review the parked CL-024 evidence and reconcile the live binding interface with the merged branch. Revise the guide before implementing the affected interfaces.

### Code review instructions

Read the guide against the linked files. Run `docmgr doctor --ticket CTK-CL-PERF-02 --stale-after 30`.

### Technical details

The baseline is `ab414dc`. This step covers design and recorded evidence only. The upload confirmation refers to cloud delivery.

```text
remarquee upload bundle ttmp/2026/12/16/CTK-CL-PERF-02--native-calls-and-guarded-specialization-across-lisp-functions/design-doc/01-keeping-arithmetic-calls-in-native-code-across-live-definitions.md --name "CTK-CL-PERF-02 Guarded calls and specialization" --remote-dir "/ai/2026/12/16/Compiler-Toolkit/Common-Lisp/Performance" --latex-header-file ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/03-wrapping.tex --toc-depth 2 --non-interactive
OK: uploaded CTK-CL-PERF-02 Guarded calls and specialization.pdf -> /ai/2026/12/16/Compiler-Toolkit/Common-Lisp/Performance
```
