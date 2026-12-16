---
Title: Identity and types design diary
Ticket: CTK-CL-014B
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: ttmp/2026/12/15/CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types/design-doc/01-implementing-package-identity-hashing-and-type-relations.md
      Note: "Reviewed design draft."
ExternalSources: []
Summary: "Record the initial design analysis and its review before implementation."
LastUpdated: 2026-12-15T10:07:57.673217685-05:00
WhatFor: "Unify package identity and dynamic lookup, traced hash tables and type relations across the compiler and runtime."
WhenToUse: "Read before implementing CTK-CL-014B or revising its contracts."
---

# Identity and types design diary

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

**Assistant interpretation** Unify package identity and dynamic lookup, traced hash tables and type relations across the compiler and runtime.

**Inferred user intent** Keep the roadmap adaptable while giving an incoming implementer a concrete, source-backed starting point.

**Commit (code)** This step changes only the ticket guide and this diary.

### What I did

Traced symbol and package lookup, dynamic binding, compiled-file relocation, mutable definitions, equality and host call registration. Read the preceding condition and array contracts. Checked CLHS package phase behavior, table operations, SXHASH and subtype certainty.

### Why

The same symbol can be accessible in more than one package and a dynamically interned name can differ from a quoted symbol. Hashing, type membership and file loading need a consistent account of identity.

### What worked

The existing package graph, file loader, machine calls and equality walk provide useful extension points. The archived symbol, package, hash and type chapter counts are 1,145, 500, 158 and 626.

### What didn't work

Several guessed reference suffixes returned `Internal Error ()`, including `m_defpac.htm`. The verified DEFPACKAGE page is `m_defpkg.htm`. The focused reread supplied the exact four-phase order.

### What I learned

The second result of SUBTYPEP has strict obligations for basic forms. An internally decomposed alias must retain the source form's certainty obligations.

### What was tricky to build

The same procedure evaluated in two dynamic package bindings has a different final value. Verified this by tracing the two intern operations against the package graph on paper.

### What warrants a second pair of eyes

I recorded these points on a full draft reread before revising it. This is an author's review.

- Comprehension gap. Explain what happens to the fourth result when the caller dynamically binds *PACKAGE* to MEASURES. Distinguish the presence bit from the stored NIL in the same example.
- Technical correction. The first draft expected a true final EQ from COMMON-LISP-USER. It must be false in a fresh user package. Align the proposed TypeScript names with the now agreed CTK-CL-013 `of` and `matches` signatures.

### What should be done in the future

Verify the realized condition/type API, package locking policy, table growth behavior and library bootstrap dependencies before coding.

### Code review instructions

Read the opening form, then review `session.ts` interleaving, `world.ts` package status, `unit.ts` linking and `primitives.ts` equality. Check the CLHS subtype certainty and table mutation references.

### Technical details

Source baseline `ca43b40`. Inventory command `cut -f2 ttmp/2026/12/13/CTK-CL-006*/sources/inventory.tsv | sort | uniq -c`. The table representation and extension signatures are proposals.

No code, tests or benchmark runs were part of this assignment. The coordinator owns activation, final revision, delivery and the implementation diary. The evidence plan in the guide applies to subsequent work.

### Revision and checks

Corrected the dynamic lookup outcome, added the second call and reconciled the type interface names with CTK-CL-013. Checked both files with the ticket-scoped doctor command.

The scoped doctor check reported `All checks passed`.
