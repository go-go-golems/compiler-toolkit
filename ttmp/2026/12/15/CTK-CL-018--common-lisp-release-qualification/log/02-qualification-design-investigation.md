---
Title: Qualification design investigation
Ticket: CTK-CL-018
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/design-doc/01-qualifying-a-long-running-common-lisp-compiler-and-runtime.md
      Note: Reviewed guide
ExternalSources: []
Summary: Initial design review for CTK-CL-018
LastUpdated: 2026-12-15T10:07:32.608525178-05:00
WhatFor: Record evidence and revisions for the first guide.
WhenToUse: Consult when refreshing claims and planning the next investigation.
---

# Qualification design investigation

## Step 1 — Separate the release statement from historical suite counts

This design follows SETF-AREF.4 through two identity ledgers and shows what else is required for a supported release. The central question is whether the reported results support the specific platform and language claims.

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

**Assistant interpretation** Define the qualification process now, then refresh it against actual runtime and host evidence when implementation reaches this ticket.

**Inferred user intent** Publish an honest release decision with traceable obligations, real workloads, reliability evidence and reproducible failures.

### What I did

- Created the reservation log via `docmgr doc add --ticket CTK-CL-018 --doc-type log --title 'Qualification design investigation'`.
- Read the roadmap, CL-012 guide and archived differential results, the CL-004 registration script, the CL-006 inventory, the CTK-COVERAGE-001 archive pin, the CL-011 comparison code and the Gate item schema.
- Looked up the HyperSpec conformance rules, the public SBCL ANSI test repository and the definition of reproducible builds. The links are adjacent to the claims in the guide.
- Compared the 800 saved outcomes in CL-011 and CL-012 by checking aligned names, then counting pairs of old and new outcomes. This used the committed TSV artifacts only.

### Why

A count-only criterion would accept an equal number of new passes and regressions. A clause-level requirement can also span several cases and configurations. The candidate needs an expected manifest defined independently of observed successes.

### What worked

The saved names matched in order. Of the 800 rows, 766 matched in both runs. Twenty-four compiler refusals and ten missing-function rows became matches. Distinct from these observations, the CL-006 registry records 21,829 names. The draft retains each denominator.

### What didn't work

The first projected filename search `rg -n 'identifier|manifest|pin|revision|hash|ansi' ttmp/2026/12/14/CTK-CL-011*/scripts/*{ts,mjs}` reported `zsh:1: no matches found: ttmp/2026/12/14/CTK-CL-011*/scripts/*ts`. I listed the directory and read the actual `04-differential.mjs`. No test requests were made during the design pass.

### What I learned

Gate's exit-based wrapper can correctly pass one item covering hundreds of reviewed expressions. Its success count alone does not document the identities or provide a profile-level qualification record.

### What was tricky to build

A pin can change the expression under an existing name. A candidate may run the body in bytecode after declining native execution. The manifest must capture the digest and execution proof in addition to an upstream name.

### What warrants a second pair of eyes

On author review the guide's first use of VM and a result packet needed definitions. A release reviewer would also need a concrete row showing how to mark an unproven platform. The phrase “ten missing functions” conflated occurrences with unique functions. The historical 24 translations need to stay explicitly separate from registry execution.

### What should be done in the future

Replay the exact cases on the candidate, include the CL-013 condition cohort and refresh dependencies through CL-017. The coordinator owns implementation, reMarkable delivery, ticket tracking and the post-implementation vault article. No application code, test runs or ticket state changes are part of this design pass.

### Code review instructions

Inspect the historical rows and the identity join before reviewing the release decision. Confirm the test mechanism is independent of the expected manifest and the supported platform matrix.

### Technical details

To reproduce the static comparison, read the `name` and `outcome` columns of both `sources/vm-fixed-set.tsv` files, assert a one-to-one name join and group by ordered outcome pairs. The historical records do not claim present-day conformance.

After review I added the omitted platform example, clarified result packets and corrected the missing-function count to refer to cases. `docmgr doc relate --doc` linked six source references and the diary's guide. `docmgr doctor --ticket CTK-CL-018` returned `All checks passed`.
