---
Title: Design diary
Ticket: CTK-CL-PERF-05
Status: active
Topics:
    - backend
    - frontend
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Decisions, primary sources and publication checks for CTK-CL-PERF-05."
LastUpdated: 2026-12-16T10:25:09.806078367-05:00
WhatFor: "Record the work needed to reproduce and reassess this guide."
WhenToUse: "Before revising the design or starting implementation."
---

# Design diary

## Step 1: Scope ownership, allocation and collection

Read the arena and metadata implementation, image traversal and sustained release controls. Designed an owner census before a compact index and bounded allocation experiment.

### Prompt Context

**User prompt (verbatim)**

> Ok, Create a new roadmap ticket thatn is about making the compiler performant, then design out milestones and how to group them into tickets (not too granular either).
>
> Then for each ticket, Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>  (well, detailed as far as you can design it out for now, you can revise the design docs once more has been implemented later on).

**Assistant interpretation**

Control live storage and resident cost with compact metadata, bounded allocation and an exact collector.

**Inferred user intent**

Give a new contributor enough technical context to implement and challenge the proposal as evidence arrives.

### What I did

- Created the ticket, this log, [the guide](../../CTK-CL-PERF-05--compact-lisp-storage-and-native-garbage-collection/design-doc/01-allocating-and-tracing-lisp-objects-across-the-native-runtime-and-its-host.md) and [the implementation tasks](../tasks.md) with docmgr on `ctk/common-lisp-performance-roadmap`.
- Reviewed [heap.ts](../../../../../../apps/common-lisp/src/world/heap.ts), [machine.ts](../../../../../../apps/common-lisp/src/world/machine.ts), [image-arena.ts](../../../../../../apps/common-lisp/src/world/image-arena.ts), [heap.test.ts](../../../../../../apps/common-lisp/test/heap.test.ts), [storage-pressure.test.ts](../../../../../../apps/common-lisp/test/storage-pressure.test.ts), [reference/90-sustained-execution-ownership-and-fault-recovery.md](../../../../../../ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/reference/90-sustained-execution-ownership-and-fault-recovery.md).
- Related the primary implementation files and checked relative links. Sent the guide with the repository wrapping header to reMarkable Cloud.

### Why

Earlier equal live sets left a substantial unassigned resident difference. Assuming it is all Lisp heap would bias the work.

### What worked

The recorded arena capacity difference explains 196,608 bytes. Host metadata and weak references have visible, testable traversal rules.

### What didn't work

No failed guide publication. The historical limitations described in the guide remain separate from this design work.

### What I learned

Persistent image traversal and ordinary collection use different root sets.

### What was tricky to build

A sparse global handle space cannot directly size a dense per-world table. Weak construction, transfer packets and recovery allocations require temporary protection.

### What warrants a second pair of eyes

Review exact root maps, reserve delivery and who owns a partially used allocation range at service exit.

### What should be done in the future

Attribute Lisp, V8, mappings and allocator retention across identical live sets. Revise the guide before implementing the affected interfaces.

### Code review instructions

Read the guide against the linked files. Run `docmgr doctor --ticket CTK-CL-PERF-05 --stale-after 30`.

### Technical details

The baseline is `ab414dc`. This step covers design and recorded evidence only. The upload confirmation refers to cloud delivery.

```text
remarquee upload bundle ttmp/2026/12/16/CTK-CL-PERF-05--compact-lisp-storage-and-native-garbage-collection/design-doc/01-allocating-and-tracing-lisp-objects-across-the-native-runtime-and-its-host.md --name "CTK-CL-PERF-05 Heap layout and collection" --remote-dir "/ai/2026/12/16/Compiler-Toolkit/Common-Lisp/Performance" --latex-header-file ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/03-wrapping.tex --toc-depth 2 --non-interactive
OK: uploaded CTK-CL-PERF-05 Heap layout and collection.pdf -> /ai/2026/12/16/Compiler-Toolkit/Common-Lisp/Performance
```
