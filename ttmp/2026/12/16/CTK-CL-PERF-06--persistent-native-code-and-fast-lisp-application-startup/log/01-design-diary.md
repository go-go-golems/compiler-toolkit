---
Title: Design diary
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
Summary: "Decisions, primary sources and publication checks for CTK-CL-PERF-06."
LastUpdated: 2026-12-16T10:25:11.489452425-05:00
WhatFor: "Record the work needed to reproduce and reassess this guide."
WhenToUse: "Before revising the design or starting implementation."
---

# Design diary

## Step 1: Separate reusable code and live installation

Followed the compiled-unit, saved-image and target loader paths. Defined separate product and receiving identities and a phased test for persistent reuse.

### Prompt Context

**User prompt (verbatim)**

> Ok, Create a new roadmap ticket thatn is about making the compiler performant, then design out milestones and how to group them into tickets (not too granular either).
>
> Then for each ticket, Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>  (well, detailed as far as you can design it out for now, you can revise the design docs once more has been implemented later on).

**Assistant interpretation**

Reuse trusted local machine code without confusing portable definitions, process addresses and live bindings.

**Inferred user intent**

Give a new contributor enough technical context to implement and challenge the proposal as evidence arrives.

### What I did

- Created the ticket, this log, [the guide](../../CTK-CL-PERF-06--persistent-native-code-and-fast-lisp-application-startup/design-doc/01-restoring-a-compiled-lisp-application-without-rebuilding-its-native-code.md) and [the implementation tasks](../tasks.md) with docmgr on `ctk/common-lisp-performance-roadmap`.
- Reviewed [image.ts](../../../../../../apps/common-lisp/src/world/image.ts), [unit.ts](../../../../../../apps/common-lisp/src/world/unit.ts), [artifact.ts](../../../../../../apps/common-lisp/src/world/artifact.ts), [window-image.ts](../../../../../../packages/run/src/native/window-image.ts), [window.c](../../../../../../packages/run/src/native/window.c), [systems.ts](../../../../../../apps/common-lisp/src/systems.ts).
- Related the primary implementation files and checked relative links. Sent the guide with the repository wrapping header to reMarkable Cloud.

### Why

A cache at NativeLink still pays for Mid construction. A full-artifact key is simpler than per-unit invalidation for the first experiment.

### What worked

The loader already isolates a published handle from its preparation graph. The portable loader checks pool and capture shape before installation.

### What didn't work

No failed guide publication. The historical limitations described in the guide remain separate from this design work.

### What I learned

Verification of a saved world and trust in an executable are distinct obligations.

### What was tricky to build

A checked portable file cannot confer trust on executable bytes. Rebinding, lifetime and immutable publication have to be explicit.

### What warrants a second pair of eyes

Verify trust assumptions, target compatibility, relocations, cross-process hits and edits while an old handle remains open.

### What should be done in the future

Trace a portable artifact through a trusted local build and a fresh receiving process. Revise the guide before implementing the affected interfaces.

### Code review instructions

Read the guide against the linked files. Run `docmgr doctor --ticket CTK-CL-PERF-06 --stale-after 30`.

### Technical details

The baseline is `ab414dc`. This step covers design and recorded evidence only. The upload confirmation refers to cloud delivery.

```text
remarquee upload bundle ttmp/2026/12/16/CTK-CL-PERF-06--persistent-native-code-and-fast-lisp-application-startup/design-doc/01-restoring-a-compiled-lisp-application-without-rebuilding-its-native-code.md --name "CTK-CL-PERF-06 Native artifacts and startup" --remote-dir "/ai/2026/12/16/Compiler-Toolkit/Common-Lisp/Performance" --latex-header-file ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/03-wrapping.tex --toc-depth 2 --non-interactive
OK: uploaded CTK-CL-PERF-06 Native artifacts and startup.pdf -> /ai/2026/12/16/Compiler-Toolkit/Common-Lisp/Performance
```
