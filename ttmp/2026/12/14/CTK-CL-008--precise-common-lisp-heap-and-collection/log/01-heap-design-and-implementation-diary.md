---
Title: Heap design and implementation diary
Ticket: CTK-CL-008
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Stable handles, typed layouts, precision and lifetime in a Common Lisp world."
LastUpdated: 2026-12-14T23:20:11.771779895-05:00
WhatFor: "Implement and validate CTK-CL-008."
WhenToUse: "When integrating heap consumers or reviewing collection behavior."
---

# Heap design and implementation diary

## Step 1: Agree on a precise heap boundary

I compared the existing application runtimes and discussed the consumer API with the world, reader and compiler authors. The reader needs arbitrary integers and float payloads immediately. The collector must therefore distinguish raw storage from graph edges before the first generated program uses it.

### Prompt Context

**User prompt (verbatim)**

> ok, create an umbrella docmgr ticket that keeps track of the overall roadmap (and allows us to adjust it down the line), and then create the tickets you have here (or at least enough to be reasonably certain they are the right ones), and Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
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

**Assistant interpretation** — Own CTK-CL-008, coordinate the runtime contract and provide design and experimental evidence to the project lead for the report and delivery.

**Inferred user intent** — Use an actual Common Lisp implementation to identify good toolkit boundaries.

### What I did

- Examined `atoms.ts`, the Scheme heap, JS verification, Mid roots and `Documented`.
- Created the guide and diary with `docmgr doc add`. Reviewed draft 1 in `sources/guide-review.txt` and revised the guide to include measurable counters, ordering, numerical conversion and root publication.

### Why

- Explicit scopes make liveness visible in host code. Stable handles allow movement without rewriting JavaScript locals.

### What worked

- A Node probe of an overlapping `BigInt64Array.copyWithin(0,1)` on three words produced `[2n, 3n, 3n]`. Reading a shared float view of `4607182418800017408n` produced `1`.

### What didn't work

- No design-blocking failures. The initial proposal lacked numeric kinds needed by the reader. These are now part of the contract.

### What I learned

- Rooting allocation arguments handles only the values already passed. Earlier arguments can die while JavaScript evaluates later arguments.

### What was tricky to build

- A closure's first field is a tagged fixnum with a different meaning from its captures. A raw numeric limb can accidentally look like a handle. Both motivate a precise field policy.

### What warrants a second pair of eyes

- Verify that every consumer publishes results before another allocation. Root callbacks must be synchronous and side-effect free.

### What should be done in the future

- Implement and test the graph protocol, scalar constructors and schedule comparison in the next steps.

### Code review instructions

- Read chapters 2–4 of the guide. Walk the two diagrams from the registered root to both live objects.

### Technical details

- Stable handles use 59 serial bits and four tag bits. Signed i64 storage preserves the existing immediate encodings. Generated linear memory remains outside this ticket.
