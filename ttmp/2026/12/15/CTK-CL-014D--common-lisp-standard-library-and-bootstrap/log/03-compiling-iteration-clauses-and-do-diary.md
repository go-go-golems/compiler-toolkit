---
Title: Compiling iteration clauses and DO diary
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
Summary: "Build and qualify the LOOP graph and DO expansions."
LastUpdated: 2026-12-15T15:04:59.508401088-05:00
WhatFor: ""
WhenToUse: ""
---

# Compiling iteration clauses and DO diary


## Step 1 — Establish the observable order of iteration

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


**Assistant interpretation** Implement CL-014D iteration after the revised guide in `2a9c0c6` was reviewed and uploaded.

**Inferred user intent** Use LOOP as a realistic independent compiler client. Retain evidence about the value of a plan and its cost relative to ordinary DO.

### What I did

Reviewed the full updated CL-014D guide and the earlier control, iterator and reference implementations. Read `expand.ts`, `syntax.ts`, `package-macros.ts`, `hash-tables.ts` and `test/iteration.test.ts`. Probed SBCL via a dedicated Gate suite using 35 programs. The input forms and the full result packets reside in `scripts/10-loop.mjs` and `sources/10-probe.txt`.

### Why

A single traversal of the original clauses must distinguish forms evaluated before the loop from forms evaluated in a binding group on every iteration. Counting the number of completed iterations alone can hide extra evaluations.

### What worked

Ran `npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/gate/52-loop.ts`, then `npm run -s gate -- test --here --base 6ee5053 --no-supersede --suites cl/loop` in tmux, and `npm run -s gate -- unlink 52-loop.local.ts`. Tree `8e54c3938602440d` passed in job `898dc2-j2`. Source initialization and the arithmetic bound preceded INITIALLY. An assignment driver preceding the arithmetic limit ran three times for two body executions. On an empty arithmetic range a subsequent assignment driver did not run.

### What didn't work

The copy helper initially referenced the previous ticket. `head -32 ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/sources/10-probe.txt` failed with `No such file or directory`. Moved the new evidence to this ticket and restored the previous ticket's original file from its unchanged index. Verified that the previous ticket has no diff for that file and corrected the helper.

### What I learned

A zero-value exit appears as NIL in MULTIPLE-VALUE-LIST. A loop returning NIL has packet (NIL). Keeping the packet intact is required for a valid reference comparison.

### What was tricky to build

The macro must retain variable identity while recognizing grammar words by name regardless of their home package. `Syntax.name` tests CL identity, so only the new grammar uses direct symbol names. Fresh labels are expansion-owned.

### What warrants a second pair of eyes

Review the timing of parallel and sequential drivers, finalization and early returns. Confirm both branches of conditional grouping and compound types in destructured patterns.

### What should be done in the future

Implement a graph for clause parsing, validation and lowering. Test passive plan inspection, compilation into a separate world, dynamic references and packet results. Measure work by counting events with no laptop timing.

### Code review instructions

Read the grammar at [LOOP](https://www.lispworks.com/documentation/HyperSpec/Body/m_loop.htm), [expansion order](https://www.lispworks.com/documentation/HyperSpec/Body/06_aad.htm) and [DO and DO*](https://www.lispworks.com/documentation/HyperSpec/Body/m_do_do.htm). Compare the last rows of `sources/10-probe.txt`.

### Technical details

The reference executes each form with EVAL, wraps its results in a list and captures a single line with pretty printing disabled. This avoids comparing incidental line breaks. DOLIST and DOTIMES already have expansions with stress and independent load tests, so they remain in place.
