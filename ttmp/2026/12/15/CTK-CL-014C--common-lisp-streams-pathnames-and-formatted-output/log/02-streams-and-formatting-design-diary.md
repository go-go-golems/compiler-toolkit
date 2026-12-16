---
Title: Streams and formatting design diary
Ticket: CTK-CL-014C
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "I traced the transition from whole-string I/O to reusable Lisp streams."
LastUpdated: 2026-12-15T10:07:28.244773664-05:00
WhatFor: "Document design evidence, review and open dependencies."
WhenToUse: "Read before refreshing the guide for implementation."
---

# Streams and formatting design diary

## Step 1 — Prepare and review the initial guide

I traced the transition from whole-string I/O to reusable Lisp streams. The guide records proposed interfaces separately from the current runtime at ca43b40.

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

**Assistant interpretation** Prepare the initial stream, pathname, file and formatted output guide while the preceding runtime work continues.

**Inferred user intent** Ensure a newcomer can implement real resource lifetimes and debugger output without duplicating the compiler's reader and printer.

### What I did

I read the CL-012 design and its implementation, then inspected the cursor, readtable, printer, heap, session and machine. I created this log with `docmgr doc add --ticket CTK-CL-014C --doc-type log --title 'Streams and formatting design diary'`. The type and condition owners confirmed the planned stream bootstrap, adjusted arrays and nominal record types. I checked the linked HyperSpec sections for line and sequence boundaries, file opening and closing, pathname merging and FORMAT.

### Why

A one-off file reader would disconnect reader macro callbacks from Lisp I/O. I investigated how many assumptions about complete host strings the existing parser makes and proposed one shared cursor.

### What worked

`git show ca43b40:apps/common-lisp/src/world/reader.ts | grep -c 'this\.text'` returned 7. The parser's direct string uses include dispatch digits and token starts. The existing callback and temporary rooting interfaces provide the starting point for live stream operations.

### What didn't work

Opening `https://www.lispworks.com/documentation/HyperSpec/Body/f_rd_rd_.htm` through the web tool returned `is not accessible via this tool`. The verified READ page is `f_rd_rd.htm`. I removed guessed links and used only verified pages.

### What I learned

Lisp string indices, UTF-16 source spans and external byte positions require separate counters. A two-line example also shows that EOF after a partial line has a meaningful secondary value.

### What was tricky to build

The debugger requires a usable output stream before the complete library exists. CL-013 will establish that minimal service. The guide extends it into one stream protocol, using the existing heap lifetime and call rules.

### What warrants a second pair of eyes

Review the physical provider's permitted operations and the distinction between supersession and in-place updates. Inspect the dynamic context during restart interaction and reader callbacks.

### What should be done in the future

Recheck `world.types`, array accessors and numeric formatting after their owning changes land. Refresh the provider policy, then implement and gather evidence through Gate.

### Code review instructions

Follow the first trace through resource cleanup and the FORMAT iteration example. The [review notes](../sources/design-review.md) record the technical corrections and reader gaps identified before revision. I revised the opening, output policy, binary representation and pathname operations, then reviewed the affected passages together.

### Technical details

I related the guide to the five primary source files via `docmgr doc relate --doc` and selected `docmgr doctor --ticket CTK-CL-014C --stale-after 30` as its validation. This is a documentation milestone. The Lisp examples are proposed observations, with no code tests run.
