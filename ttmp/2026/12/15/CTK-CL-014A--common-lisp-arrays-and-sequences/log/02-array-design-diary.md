---
Title: Array design diary
Ticket: CTK-CL-014A
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: ttmp/2026/12/15/CTK-CL-014A--common-lisp-arrays-and-sequences/design-doc/01-sharing-array-storage-across-displaced-views-and-sequence-operations.md
      Note: "Reviewed design draft."
ExternalSources: []
Summary: "Record the initial design analysis and its review before implementation."
LastUpdated: 2026-12-15T10:07:56.533451715-05:00
WhatFor: "Design ranked and adjustable arrays, shared storage, fill pointers, generalized assignment and sequence callbacks in the live Lisp world."
WhenToUse: "Read before implementing CTK-CL-014A or revising its contracts."
---

# Array design diary

## Step 1 — Trace the current runtime and scope the change

I prepared an initial design after CTK-CL-012. The coordinator requested documentation only and will revisit the guide against the intervening work before implementation.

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

**Assistant interpretation** Design ranked and adjustable arrays, shared storage, fill pointers, generalized assignment and sequence callbacks in the live Lisp world.

**Inferred user intent** Keep the roadmap adaptable while giving an incoming implementer a concrete, source-backed starting point.

**Commit (code)** This step changes only the ticket guide and this diary.

### What I did

Read CTK-CL-012 and followed SETF into `place-primitives.ts`, `Heap.set`, existing sequence readers, strings, Lisp callbacks and file relocation. Checked CLHS array construction, specialization, rank limits, adjustment, displacement, overlapping replacement, fill pointers, reduction and mapping. Compared the proposed storage accessors with CTK-CL-014C.

### Why

A vector's capacity and active elements are both observable. Array adjustment must retain references from displaced views even when it allocates fresh storage.

### What worked

Existing traced records and checked leaf layouts support the proposed representation. The shared keyword parser and ordinary SETF function identities already handle the call protocol. The archived inventory contains 1,356 array rows and 3,287 sequence rows.

### What didn't work

Some speculative HyperSpec suffixes yielded `Internal Error ()` in the web tool. The checked page for vector push operations is `f_vec_ps.htm`. Reopening `f_adjust.htm` separately recovered the displacement cases missing from the truncated batch.

### What I learned

The two coordinate systems differ during ordinary mutation. MAP-INTO deliberately uses the destination capacity while reading active input lengths. Repeated snapshots of the ultimate storage word would be stale after adjustment.

### What was tricky to build

A change from a two-by-three array to a two-by-two array keeps old row-major positions 0, 1, 3 and 4. The tempting flat copy is wrong at two positions. This is a worked counterexample on paper.

### What warrants a second pair of eyes

I recorded these points on a full draft reread before revising it. This is an author's review.

- Comprehension gap. Explain why the private storage vector and a displaced target are different, and show how an ordinary sequence operation allocates the requested result type.
- Technical correction. Use row-major indices instead of row indices. State which element range bit operators use. Clarify that the opening form constructs its arrays at runtime, so compiled literals require a separate fixture.

### What should be done in the future

Confirm the record classifier introduced by CTK-CL-013 and the type-upgrading decision shared with CTK-CL-014B. Coordinate API changes with the stream author before implementation.

### Code review instructions

Open the design from this ticket and trace both reads and writes in `primitives.ts`, `strings.ts`, `places.ts` and `place-primitives.ts`. Verify the dimension-zero, overlap and callback examples against the cited CLHS pages.

### Technical details

Baseline `ca43b40`. Inventory command `cut -f2 ttmp/2026/12/13/CTK-CL-006*/sources/inventory.tsv | sort | uniq -c`. The record layout and helper signatures are proposals.

No code, tests or benchmark runs were part of this assignment. The coordinator owns activation, final revision, delivery and the implementation diary. The evidence plan in the guide applies to subsequent work.

### Revision and checks

Clarified public displacement inspection, sequence result construction, bitwise bounds and literal relocation. Used the scoped doctor check before committing.

The scoped doctor check reported `All checks passed`.
