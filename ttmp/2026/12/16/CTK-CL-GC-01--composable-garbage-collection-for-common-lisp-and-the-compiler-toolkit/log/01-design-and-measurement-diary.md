---
Title: Design and measurement diary
Ticket: CTK-CL-GC-01
Status: active
Topics:
    - testing
    - tooling
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Design evidence and decisions for CTK-CL-GC-01
LastUpdated: 2026-12-16T13:51:46.833668926-05:00
WhatFor: Record the work and its validation
WhenToUse: Before resuming implementation or interpreting the measurements
---

# Design and measurement diary

## Step 1: Establish the scope and the runtime contracts

I opened a dedicated ticket alongside the performance review. The engineering question is whether a new collector can reduce tail latency while preserving the behavior of old objects, host fields and pending allocation arguments.

The first decision was to keep changes to collection policy separate from the production heap until the new path has measured evidence. I selected the existing pinned service and a source edit to test how much a young collector could skip.

### Prompt Context

**User prompt (verbatim)**

> should we try different garbage collection architectures? the GC Handbook got a new release recently in 2025 I think, I think a lot of progress has been made. What kind of GC do we use?
>
> make a new docmgr ticket and Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>
>
> for the GC work.
>
> Is it possible to create an API that makes building / experiment / composing / reusing garbage collectors as elegant as say, our IR toolkit?
>
> remember our js api design guidelines:
>
> Create a JS API based on a fluent builder pattern around a core grammar of composable components that can be customized with lambdas (that can be run at build time, but also at runtime depending on the component / grammar), with an IR / DAG pattern, or a more direct one (say, mutations) if used for runtime stuff. You can use "fragments" to extend individual components methods / attributes.

**Assistant interpretation**

Design a small collector grammar and measure its assumptions against real Common Lisp heaps. Keep the experiment in the ticket and deliver a technical guide on reMarkable.

**Inferred user intent**

Determine how to compare and reuse sound collectors with explicit boundaries between plan construction, execution and inspection.

### What I did

- Read the heap, native scanner, C traversal and session restore paths, then the second clients in Scheme, Elixir and JavaScript.
- Read `packages/toolkit/docs/api-design.md`, `src/docs.ts` and `src/collection.ts`. A plan can use the existing passive handles and documentation mechanism.
- Checked the [edition history](https://gchandbook.org/editions.html) and the [MMTk generational guide](https://docs.mmtk.io/tutorial/mygc/gencopy.html) for background.
- Created the ticket with a plan for measurement, implementation and qualification.

### Why

A large cost in a small number of service requests and a large cost on every native transition call for different experiments. Changing the collector cannot remove a transition that runs without allocating.

### What worked

The tool created an index, design document and diary. `docmgr task check --help` confirmed stable IDs and grouped completion. `xkmd` is complete.

### What didn't work

The simple assumption that every old reference changes through `Heap.set` is contradicted by `copyStorage` and `attach`. No failed shell commands in this step.

### What I learned

The optional C traversal shares the root, weak, slide and retirement protocol. The host still invokes metadata providers and owns publication.

### What was tricky to build

A symbol is an immediate word and can own host edges. A weak payload is not a strong edge even if its bit pattern names a valid handle.

### What warrants a second pair of eyes

Review the role of bulk writes, side metadata and reuse of the implicit allocation-order boundary. A trace restricted to marked owners is a diagnostic, not an implementation of a minor collection.

### What should be done in the future

Add instrumented controls with a single incoming edge per child. Run the probe on both Gate workers and then measure a real application.

### Code review instructions

Start with `apps/common-lisp/src/world/heap.ts` and `apps/common-lisp/src/node-heap.ts`. Compare `apps/common-lisp/test/heap.test.ts` with the planned graph cases.

### Technical details

```sh
docmgr ticket create --ticket CTK-CL-GC-01 --title 'Composable garbage collection for Common Lisp and the compiler toolkit' --topics testing,tooling
docmgr doc add --ticket CTK-CL-GC-01 --doc-type design-doc --title 'Designing and measuring a generational Lisp heap with reusable collector components'
docmgr doc add --ticket CTK-CL-GC-01 --doc-type log --title 'Design and measurement diary'
docmgr task list --ticket CTK-CL-GC-01
docmgr task check --ticket CTK-CL-GC-01 --id xkmd
```

Baseline production revision `e544e74`. The ticket starts at `dbf24a3`.
