---
Title: Arithmetic design diary
Ticket: CTK-CL-014
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: ttmp/2026/12/15/CTK-CL-014--common-lisp-numeric-tower-and-arithmetic/design-doc/01-computing-with-exact-real-and-complex-numbers-in-a-live-lisp-runtime.md
      Note: "Reviewed design draft."
ExternalSources: []
Summary: "Record the initial design analysis and its review before implementation."
LastUpdated: 2026-12-15T10:07:55.32138106-05:00
WhatFor: "Extend exact arithmetic to mixed real and complex inputs while preserving identity, rounding, comparison and condition semantics."
WhenToUse: "Read before implementing CTK-CL-014 or revising its contracts."
---

# Arithmetic design diary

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

**Assistant interpretation** Extend exact arithmetic to mixed real and complex inputs while preserving identity, rounding, comparison and condition semantics.

**Inferred user intent** Keep the roadmap adaptable while giving an incoming implementer a concrete, source-backed starting point.

**Commit (code)** This step changes only the ticket guide and this diary.

### What I did

Read the reviewed CTK-CL-012 guide, the heap constructors and layouts, bytecode call conventions, exact arithmetic in `primitives.ts`, reader, printer and file relocation. Checked the LispWorks HyperSpec on contagion, exact comparison, rounding, canonicalization and mathematical branch cuts. Counted the numbers rows in the archived CTK-CL-006 inventory.

### Why

The Lisp VM already stores floating and complex values. The missing operation is choosing the appropriate arithmetic and comparison semantics for each use. A second boxed hierarchy would duplicate the heap.

### What worked

The existing direct rational conversion and float projection supply both directions. The CTK-CL-006 file contains 1,443 candidate numbers rows. I located both native and WebAssembly NumericLink fixtures.

### What didn't work

The first reference collection attempted to iterate an already formatted web result and reported `TypeError: r.content is not iterable`. I inspected the returned text and verified the linked CLHS pages individually. The inventory lookup `head -4 ttmp/2026/12/13/CTK-COVERAGE-001*/sources/*tsv` reported `zsh:1: no matches found: ttmp/2026/12/13/CTK-COVERAGE-001*/sources/*tsv`. The usable classification is the CTK-CL-006 `sources/inventory.tsv`.

### What I learned

The exact comparison between one tenth and the nearest binary64 value differs by two units after cross multiplication. Losing that difference in a comparator also makes a future numeric hash inconsistent.

### What was tricky to build

The proposed single-rounding plan must preserve the sign of zero even though canonical fractions discard it. A tiny displacement above a midpoint produces a one-single-spacing disagreement when routed through double.

### What warrants a second pair of eyes

I recorded these points on a full draft reread before revising it. This is an author's review.

- Comprehension gap. The draft uses Mid without defining why an incoming runtime developer must leave its guards intact. Show the actual caller lifecycle and identify the guarded intermediate representation.
- Technical correction. The phrase “all four stored component combinations” has no defined set. Replace it with explicit fixtures to avoid implying that mixed float formats survive canonical complex construction.

### What should be done in the future

Confirm the arithmetic conditions and type hooks in CTK-CL-013 and compare exact versus hardware-backed float rounding through Gate. Coordinate the fraction helpers with CTK-CL-014B.

### Code review instructions

Read `design-doc/01-computing-with-exact-real-and-complex-numbers-in-a-live-lisp-runtime.md`, then trace `Heap.complex`, `realValue`, `divide` and `Numeric.compile`. Check the decimal midpoint and the negative tie examples by hand.

### Technical details

The reference snapshot is `ca43b40`. The inventory command was `cut -f2 ttmp/2026/12/13/CTK-CL-006*/sources/inventory.tsv | sort | uniq -c`. The guide identifies proposed functions separately from current TypeScript implementation.

No code, tests or benchmark runs were part of this assignment. The coordinator owns activation, final revision, delivery and the implementation diary. The evidence plan in the guide applies to subsequent work.

### Revision and checks

Defined Mid, replaced the ambiguous component count with concrete inputs and showed the borrowed result, inspection and close sequence. Run `docmgr doctor --ticket CTK-CL-014 --stale-after 30` before committing this guide.

The scoped doctor check reported `All checks passed`.
