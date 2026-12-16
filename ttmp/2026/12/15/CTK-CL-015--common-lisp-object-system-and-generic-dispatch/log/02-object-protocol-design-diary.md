---
Title: Object protocol design diary
Ticket: CTK-CL-015
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "I designed class storage, dispatch and redefinition for a live Lisp world."
LastUpdated: 2026-12-15T10:07:33.689299422-05:00
WhatFor: "Document design evidence, review and open dependencies."
WhenToUse: "Read before refreshing the guide for implementation."
---

# Object protocol design diary

## Step 1 — Prepare and review the initial guide

I designed class storage, dispatch and redefinition for a live Lisp world. The guide records proposed interfaces separately from the current runtime at ca43b40.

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

**Assistant interpretation** Extend the roadmap into standard classes and method combination, including interactions with the earlier condition, stream and bootstrap tickets.

**Inferred user intent** Preserve user-visible behavior across redefinition and use a direct implementation as the reference for measured optimization.

### What I did

I created this log through `docmgr doc add --ticket CTK-CL-015 --doc-type log --title 'Object protocol design diary'`. I inspected `Machine.invoke`, the definition cells, closure allocation, EQL comparison and literal capture. I checked the HyperSpec sections linked in the guide and the CL-013 design for the nominal condition registry. The preceding source-library milestone is 4f80b8b.

### Why

A design specialized to one receiver cannot distinguish methods selected by multiple arguments or particular EQL values. The guide uses a two-argument example and carries its instance through a class revision.

### What worked

Reading `sed -n '170,234p;435,500p' apps/common-lisp/src/world/machine.ts` established that the machine can redirect a host call into a closure and preserve its packet. A hand trace selected CORRECTED/NUMBER before READING/NUMBER and produced 25 and :MS. Replacing the number with :RAW selected a different method. The class-only cache test with :OTHER exposed a false hit before implementation.

### What didn't work

A guessed HyperSpec path `07_ffe.htm` returned `is not accessible via this tool`. I used the verified sections 7.6.6.2 and 7.6.6.4 and DEFINE-METHOD-COMBINATION. A class-only cache key failed the hand trace, so the guide includes the identity of matching EQL specializers.

### What I learned

The language's precedence tie rule selects according to the rightmost already chosen direct subclass. A lexical next-method function may outlive the immediate activation. Both affect representation independently of speed.

### What was tricky to build

Obsolete layouts must preserve old values long enough for update hooks without permanently retaining changed methods or classes. The proposal uses explicit layout identities and separate invocation state. Generic keyword checks and individual method binding must agree even when one method accepts an extra keyword.

### What warrants a second pair of eyes

Review the recursive class bootstrap, changes from shared to local slots, validity of aliases, behavior after several unobserved revisions and the root lifetime of an escaped next-method closure.

### What should be done in the future

Refresh `world.types`, condition descriptors and DEFSTRUCT layouts after earlier implementations. Implement direct lookup and compare cached plans only after conformance checks.

### Code review instructions

Trace the two calls and the redefinition manually, then check the precedence tie and method order table. The [review note](../sources/design-review.md) records gaps identified before revision. I revised the example, slot operations, method flow and cache identity, then reconciled them with the test plan.

### Technical details

I related the guide to six source files with `docmgr doc relate --doc` and selected `docmgr doctor --ticket CTK-CL-015 --stale-after 30` for validation. The hand trace evaluates the design. It is not an execution measurement.
