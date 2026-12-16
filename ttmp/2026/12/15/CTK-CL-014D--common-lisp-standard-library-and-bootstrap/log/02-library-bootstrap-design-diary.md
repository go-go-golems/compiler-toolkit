---
Title: Library bootstrap design diary
Ticket: CTK-CL-014D
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "I designed the startup sequence and source implementation of the library."
LastUpdated: 2026-12-15T10:07:30.726585553-05:00
WhatFor: "Document design evidence, review and open dependencies."
WhenToUse: "Read before refreshing the guide for implementation."
---

# Library bootstrap design diary

## Step 1 — Prepare and review the initial guide

I designed the startup sequence and source implementation of the library. The guide records proposed interfaces separately from the current runtime at ca43b40.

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

**Assistant interpretation** Draft a staged bootstrap that uses the working expander, file loader and VM. Cover real control forms, LOOP, standard lists and structures with reviewed examples.

**Inferred user intent** Make the Lisp implementation a substantial consumer of its own compiler and distinguish inventory from supported behavior.

### What I did

I created this log via `docmgr doc add --ticket CTK-CL-014D --doc-type log --title 'Library bootstrap design diary'`. I inspected the static names, startup sequence, compilation phases and existing primitive and callback definitions at ca43b40. I checked the linked HyperSpec grammar and special operator descriptions. The previous scoped guide milestone was f8fef64 for CTK-CL-014C.

### Why

A count of exported symbols or a list of successful expression tests cannot show which callable definitions are available in a new world. I separated those measurements and mapped the gaps to a new role ledger.

### What worked

Both `git show ca43b40:apps/common-lisp/src/world/names.ts | sed -n '4,$p' | sed '$d' | wc -w` and counting distinct lines after splitting the same text returned 978 names. The CL-012 oracle summary reported 800 matched observations. I followed SCAN through three iterations by hand and compared simultaneous and sequential updates in DO and DO*.

### What didn't work

A direct request for `https://www.lispworks.com/documentation/HyperSpec/Body/f_union_.htm` returned `is not accessible via this tool`. The verified UNION and NUNION page is `f_unionc.htm`. Static name counting could not establish installed definitions, so the guide schedules per-role checks for implementation.

### What I learned

LOAD-TIME-VALUE needs per-load mutable identity and an explicit timing policy. The current relocation algorithm treats bigint leaves as literal references. It cannot encode a source heap pointer for a computed object. CL-017's guide owner agreed to coordinate persisted initialization sites and structure descriptors.

### What was tricky to build

An earlier DEFUN in a compiled file can be absent when later macros execute. The bootstrap must use normal EVAL-WHEN processing during compilation, with load-time definitions for users who later compile their own source.

### What warrants a second pair of eyes

Review the defining package of library helpers, ordering of nested initializer sites and simultaneous FOR groups. Check the CL-013 owner’s PROGV work before changing machine dynamic scope.

### What should be done in the future

Before coding, refresh the symbol ledger after CL-014C. Add the source manifest and compare source compilation with in-process reuse through Gate. Verify the structure and initialization metadata with CL-015 and CL-017.

### Code review instructions

Trace the example from SCAN to the proposed LOOP plan and compare fresh-world loading with `Session.process`. The [review note](../sources/design-review.md) identified missing package and timing explanations. I revised the helper example, load policy, loop trace and literal schema, then reconciled the affected passages.

### Technical details

I linked six primary files with `docmgr doc relate --doc` and selected `docmgr doctor --ticket CTK-CL-014D --stale-after 30` for validation. This is a design milestone. No code tests or timing measurements were requested or run.
