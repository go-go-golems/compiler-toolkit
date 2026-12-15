---
Title: Implementation diary
Ticket: CTK-CL-RET1
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Reviewing the reader through execution"
LastUpdated: 2026-12-14T23:20:28.208094329-05:00
WhatFor: "Reviewing the reader through execution"
WhenToUse: "Read before planning or changing this subsystem."
---

# Implementation diary

Records the design, evidence and implementation decisions for CTK-CL-RET1.

## Step 1 — Select an allocation decision from a real caller

The initial execution replay now matches all 435 historical inputs, and 331 of 365 additional ones. A separate review can examine costs and ownership without attributing a new semantic feature to an optimization.

### Prompt Context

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

**Interpretation.** Review the runtime and compiler with an experiment and change code when evidence supports a simpler contract.

### What I did

Read core.ts, analyze.ts, bytecode.ts and machine.ts as a single contract. Compared `test/session.test.ts` with the 011 SBCL script and wrote the reviewed guide.

### Why

Every local function currently uses a cell. A nonrecursive FLET name cannot be reassigned and is already available by the time its body is evaluated.

### What worked

`remarquee upload bundle ttmp/2026/12/14/CTK-CL-RET1--review-lisp-runtime-and-compiler-boundaries/design-doc/01-reviewing-the-reader-through-execution.md --name "CTK-CL-RET1 Reviewing the live compiler and runtime" --remote-dir "/ai/2026/12/14/Compiler-Toolkit/Common-Lisp" --toc-depth 2 --non-interactive` returned OK. The first review now has its own guide, acceptance criteria and measurements to run.

### What didn't work

The phase has not yet measured an allocation reduction. The preceding sparse capture result cannot establish one.

### What I learned

The compiler distinguishes recursive function installation with RESERVE. The VM can use facts from that decision instead of inferring identity from the type of a value.

### What was tricky to build

A local function that escapes through another closure must stay reachable even with direct storage.

### What warrants a second pair of eyes

Compare the emitted representation for FLET and mutual LABELS. Check roots during left-to-right argument evaluation.

### What should be done in the future

Record counters before and after the proposed refactor and replay the oracle.

### Code review instructions

Start with the guide and 011/sources/vm-fixed-set.json.

### Technical details

A live graph inspects compilation only. Installing functions remains a runtime operation.
