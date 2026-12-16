---
Title: System loader design investigation
Ticket: CTK-CL-017
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/design-doc/01-loading-versioned-compiled-files-and-complete-lisp-systems.md
      Note: Reviewed guide
ExternalSources: []
Summary: Initial design review for CTK-CL-017
LastUpdated: 2026-12-15T10:07:30.304651612-05:00
WhatFor: Record evidence and revisions for the first guide.
WhenToUse: Consult when refreshing claims and planning the next investigation.
---

# System loader design investigation

## Step 1 — Separate artifact identity, loaded state and a restored image

CL-012 already loads Core into a fresh World. My design investigates which facts have to survive beyond a JS process and how the loader can execute ASDF's own operations. The proposed SAMPLE counter exposes the difference through an observable result.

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

**Assistant interpretation** Produce an initial systems guide for CL-017 and identify work to confirm after later runtime tickets. Use the toolkit's existing infrastructure where its semantics match.

**Inferred user intent** The compiler should build and reload actual applications across installations with explicit operational assumptions.

### What I did

- Created this document with `docmgr doc add --ticket CTK-CL-017 --doc-type log --title 'System loader design investigation'`.
- Read the roadmap, CL-012 phase guide, `world/unit.ts`, `world/session.ts`, `world/machine.ts`, `packages/mid/src/serial.ts`, phase and unit tests. Checked the proposed CL-014D load-time slots with that ticket's designer.
- Consulted file compilation, LOAD-TIME-VALUE and MAKE-LOAD-FORM references, ASDF's action and preparation rules, UIOP, the CL-PPCRE system file, SBCL's image documentation and the SQLite callback API. Links are next to the relevant claims.
- Wrote a draft specifying portable artifacts, image state and a declared native library boundary.

### Why

A source replay would execute macro definitions again. Dumping the live heap would include process-local identities. The existing file-local slots give a suitable basis for portable code, while restoring mutated state requires a separate image root graph.

### What worked

The existing CL-012 file visitor demonstrates graph reconstruction and checked relocation across units. The upstream CL-PPCRE definition confirmed its tests pull in another system. SQLite supplies a concrete synchronous callback that permits explicit cancellation.

### What didn't work

An attempted lookup of `https://raw.githubusercontent.com/edicl/cl-ppcre/master/cl-ppcre-test.asd` returned `Internal Error ()` through web.run. The primary `cl-ppcre.asd` defines both the main system and tests. Two purported external libffi manual pages were inaccessible. I used the authoritative Node-API and SQLite documents for a direct, declared callback implementation instead of depending on unverified helper behavior.

### What I learned

An artifact can be current for one compile configuration while the required definitions are absent from this World. The planner must distinguish action completion in a session from file identity on disk. A changed macro definition makes downstream compiled code stale even if its own source bytes are unchanged.

### What was tricky to build

LOAD-TIME-VALUE has an execution phase and an identity for each site. The graph must preserve aliases and repeated accesses while keeping different instantiations independent. The foreign wrapper must deliver any nonlocal transfer after the C library has stopped using its temporary arguments.

### What warrants a second pair of eyes

The author review found two comprehension problems. The diagram appeared to interleave compilation and loading across processes, and the API example loaded a test system without distinguishing test execution. Technical corrections are also needed. `Machine.unwind` already propagates a Crossing at its call boundary. The new wrapper can use it, provided the transfer packet stays rooted until C returns. Ordinary object parsing cannot detect repeated JSON keys after the parser has combined them. Use array records with arity validation. Rework the example to show separate phases and ownership.

### What should be done in the future

Reconcile load slots and class descriptors with CL-014D and CL-015. Verify callback exit behavior against CL-013 and RET5 before choosing the exact encoded schema. Pin every system and test dependency. The coordinator owns implementation, reMarkable delivery, ticket tracking and the post-implementation vault article. No application code, test runs or ticket state changes are part of this design pass.

### Code review instructions

Read the SAMPLE fixture, compare clean, repeated and edited builds and follow the first load slot through image save and restore. Trace one SQLite abort through the nested call boundary.

### Technical details

This draft uses `ca43b40` as a code reference. Workload outcomes are specified expectations for the future implementation.

After review I separated the diagram's phases, used positional wire records, corrected the Core verifier call, followed the existing Crossing path and made TEST-OP explicit. The upstream CL-PPCRE system delegates its test operation to CL-PPCRE/TEST. `docmgr doc relate --doc` linked six source references and this diary's guide. `docmgr doctor --ticket CTK-CL-017` returned `All checks passed`.
