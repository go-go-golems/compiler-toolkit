---
Title: Implementation diary
Ticket: CTK-CL-014
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Unify exact and inexact arithmetic, float formats and complex operations. Test coercion, rounding and mathematical functions against a reference."
LastUpdated: 2026-12-15T10:04:04.502339702-05:00
WhatFor: "Unify exact and inexact arithmetic, float formats and complex operations. Test coercion, rounding and mathematical functions against a reference."
WhenToUse: "Read before planning or changing this subsystem."
---

# Implementation diary

## Step 1 — Resolve the numeric interfaces against the live machine

The original guide predates programmable handling and collection of symbol records. I revised the guide using the current checked machine at `9619b91`, completed the review and uploaded the full implementation edition before beginning changes.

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

**Assistant interpretation** Continue the industrial Common Lisp roadmap in measured, independently reviewed increments.

**Inferred user intent** Produce a usable compiler and a reusable toolkit, preserving evidence that a new contributor can independently evaluate.

### What I did

- Inspected `primitives.ts`, `heap.ts`, `world.ts`, `reader.ts`, `types.ts`, `places.ts`, `conditions.ts` and `faults.ts`. The exact-only addition expectation must change. Both field place expanders already exist.
- Requested a read-only review of kernel boundaries and a separate review of archived test identities and helpers. Confirmed the wire format at `CTK-CL-004/scripts/02-register.lisp`.
- Documented the one-round arithmetic policy, signed zeros, condition construction, module interfaces, integer fields and constants, reference comparison and build order. Checked the numeric sections of the HyperSpec linked in the guide.

### Why

Using one fraction projection for equality, binary conversion and interval tests avoids three definitions of the same mathematical value. The state of an arithmetic exception must include the original Lisp operator and operand list.

### What worked

`docmgr doctor --ticket CTK-CL-014 --stale-after 30` passed. `remarquee upload bundle ttmp/2026/12/15/CTK-CL-014--common-lisp-numeric-tower-and-arithmetic/design-doc/01-computing-with-exact-real-and-complex-numbers-in-a-live-lisp-runtime.md --name "CTK-CL-014 Numeric tower - implementation contract after RET3" --remote-dir "/ai/2026/12/15/Compiler-Toolkit/Common-Lisp" --latex-header-file ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/03-wrapping.tex --toc-depth 2 --non-interactive` returned `OK: uploaded CTK-CL-014 Numeric tower - implementation contract after RET3.pdf`.

### What didn't work

The inherited working implementation rejects a float operand to + and the current ctk-value wire has no float or ratio encoding. Seven upstream helpers can return the expected empty packet when no division-by-zero handler runs. These are pre-existing limitations identified by inspection.

### What I learned

The numeric chapter has 1,437 located originals and six generated or unresolved rows. Prior work covers 154 originals. The reviewed candidate list has no pass claims until the actual programs are replayed.

### What was tricky to build

A self-valued symbol and a named numeric constant have different ownership. The cold bootstrap must publish a numeric object across the next allocation. The existing pointer-free constant case is insufficient.

### What warrants a second pair of eyes

Review the exact rounding midpoint, signed zero at both sides of a complex cut, the input contract for each kernel and the original operator and operands observed by a handler.

### What should be done in the future

Implement pure real and complex operations and the independent reference bridge in parallel. Install them through Registration and exercise loaded units, native fallback, arithmetic faults and forced collection.

### Code review instructions

Start at the guide's implementation contract after the recovery and ownership reviews. Compare each section with the linked runtime files and `sources/guide-review.txt`.

### Technical details

The Gate base is `9619b91`. Use measured references for precision. Every ad hoc execution goes through a ticket Gate configuration. Remote runs use the scoped route described in the parent ticket.
