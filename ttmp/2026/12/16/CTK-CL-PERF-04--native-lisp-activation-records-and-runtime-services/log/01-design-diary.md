---
Title: Design diary
Ticket: CTK-CL-PERF-04
Status: active
Topics:
    - backend
    - frontend
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Decisions, primary sources and publication checks for CTK-CL-PERF-04."
LastUpdated: 2026-12-16T10:25:08.102762837-05:00
WhatFor: "Record the work needed to reproduce and reassess this guide."
WhenToUse: "Before revising the design or starting implementation."
---

# Design diary

## Step 1: Define the suspension and service protocol

Traced resume, transfer planning, frame publication, observation and machine dispatch. Designed a bounded segment with explicit caller state.

### Prompt Context

**User prompt (verbatim)**

> Ok, Create a new roadmap ticket thatn is about making the compiler performant, then design out milestones and how to group them into tickets (not too granular either).
>
> Then for each ticket, Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>  (well, detailed as far as you can design it out for now, you can revise the design docs once more has been implemented later on).

**Assistant interpretation**

Let generated callers and callees share a bounded execution stack and publish precise state at service exits.

**Inferred user intent**

Give a new contributor enough technical context to implement and challenge the proposal as evidence arrives.

### What I did

- Created the ticket, this log, [the guide](../../CTK-CL-PERF-04--native-lisp-activation-records-and-runtime-services/design-doc/01-calling-lisp-functions-and-resuming-the-runtime-from-native-frames.md) and [the implementation tasks](../tasks.md) with docmgr on `ctk/common-lisp-performance-roadmap`.
- Reviewed [backend.ts](../../../../../../apps/common-lisp/src/world/backend.ts), [machine.ts](../../../../../../apps/common-lisp/src/world/machine.ts), [native-abi.ts](../../../../../../apps/common-lisp/src/world/native-abi.ts), [native-frame.ts](../../../../../../apps/common-lisp/src/world/native-frame.ts), [window.c](../../../../../../packages/run/src/native/window.c), [native-machine.test.ts](../../../../../../apps/common-lisp/test/native-machine.test.ts).
- Related the primary implementation files and checked relative links. Sent the guide with the repository wrapping header to reMarkable Cloud.

### Why

A private pure loop can replay. A real callee can publish a store, transfer control or return a packet whose length was not statically known.

### What worked

The current request convention already identifies the state immediately before an operation. It supports an exact handoff at a verified point.

### What didn't work

No failed guide publication. The historical limitations described in the guide remain separate from this design work.

### What I learned

A packet with zero values needs distinct representation from a single NIL.

### What was tricky to build

A suspended caller has executed part of its call. Replaying its original instruction can execute the callee twice. Active debugger bindings also outlive ordinary dataflow demand.

### What warrants a second pair of eyes

Check each commit point, root enumeration during reentry and bounds proof for any indexed native access.

### What should be done in the future

Specify call, return, service and guard miss state including multiple values and roots. Revise the guide before implementing the affected interfaces.

### Code review instructions

Read the guide against the linked files. Run `docmgr doctor --ticket CTK-CL-PERF-04 --stale-after 30`.

### Technical details

The baseline is `ab414dc`. This step covers design and recorded evidence only. The upload confirmation refers to cloud delivery.

```text
remarquee upload bundle ttmp/2026/12/16/CTK-CL-PERF-04--native-lisp-activation-records-and-runtime-services/design-doc/01-calling-lisp-functions-and-resuming-the-runtime-from-native-frames.md --name "CTK-CL-PERF-04 Native frames and services" --remote-dir "/ai/2026/12/16/Compiler-Toolkit/Common-Lisp/Performance" --latex-header-file ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/03-wrapping.tex --toc-depth 2 --non-interactive
OK: uploaded CTK-CL-PERF-04 Native frames and services.pdf -> /ai/2026/12/16/Compiler-Toolkit/Common-Lisp/Performance
```
