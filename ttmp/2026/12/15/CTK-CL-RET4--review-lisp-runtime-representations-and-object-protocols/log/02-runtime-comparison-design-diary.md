---
Title: Runtime comparison design diary
Ticket: CTK-CL-RET4
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "I traced two collectors and estimated the per-instance cost of two representations."
LastUpdated: 2026-12-15T10:32:34.9229258-05:00
WhatFor: "Document design evidence, review and open dependencies."
WhenToUse: "Read before refreshing the guide for implementation."
---

# Runtime comparison design diary

## Step 1 — Prepare and review the initial guide

I traced two collectors and estimated the per-instance cost of two representations. The guide records proposed interfaces separately from the current runtime at aa14f52.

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

**Assistant interpretation** Prepare the runtime retrospective using current clients and future class and library requirements.

**Inferred user intent** Identify real simplifications and reusable checks while leaving unsettled choices open for measurement.

### What I did

- Ran `docmgr doc add --ticket CTK-CL-RET4 --doc-type log --title 'Runtime comparison design diary'`.
- Compared `Heap.compact` and `heapRuntime`, the existing graph tests, `ConditionClasses.make` and the proposed CL-015 layout. Traced the strong field ranges for three common objects and calculated slot counts including headers.
- Rechecked RET1 movement and allocation figures. Wrote `design-doc/01`, read the full draft, recorded `sources/design-review.md` and revised root ownership, examples, poll observation and decision criteria. Linked seven files using `docmgr doc relate`.

### Why

A storage abstraction has to preserve both reachability and post-collection identity. Comparing only pairs hides disagreement on vector metadata and weak handling.

### What worked

The existing exhaustive graph fixture has a language-independent expected mask. It can exercise both clients with separate assertions for reclamation.

### What didn't work

A fixed payload offset for both vector representations would skip the first Lisp element or include Scheme metadata. This is a source-level counterexample. No failed commands or new code executions in this design step.

### What I learned

Per-object names can use fewer arena words than an additional vector on small records. A debugger also needs to inspect stale descriptions without triggering migration.

### What was tricky to build

A graph builder can accidentally keep discarded vertices live. The Scheme test plan releases that frame before a helper polls and brackets collection with observations.

### What warrants a second pair of eyes

Check the effective slot and generic cache baseline again once CL-015 is implemented. Validate post-callback storage refresh and invalidation under active invocations.

### What should be done in the future

Refresh this design before implementation, run the paired experiments through Gate, and record which representations survived and why.

### Code review instructions

Read `sources/design-review.md`, compare the table against `apps/scheme/src/vectors.ts` and `apps/common-lisp/src/world/heap.ts` and run `docmgr doctor --ticket CTK-CL-RET4 --stale-after 30`.

### Technical details

The graph fixture contains `2^9 × 2^3` inputs. The current condition record uses `2 + 2n` arena words for n local slots. A proposed separate vector uses `5 + n` before per-class metadata. Runtime qualification is pending the prerequisites.
