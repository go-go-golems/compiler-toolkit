---
Title: Sequence operations and callback order diary
Ticket: CTK-CL-014A
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Compare sequence results and callback order against SBCL and implement the operators over shared storage."
LastUpdated: 2026-12-15T12:34:15.359965789-05:00
WhatFor: "Record algorithm choices, Gate measurements and known limits."
WhenToUse: "Read alongside the sequence implementation."
---

# Sequence operations and callback order diary

## Step 1 — Record the SBCL sequence reference

Compare sequence results and callback order against SBCL and implement the operators over shared storage. The implementation is based on the revised design at e8df641.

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

**Assistant interpretation** Implement the sequence portion of CTK-CL-014A against the same machine and storage as array operations.

**Inferred user intent** Industrial Common Lisp requires dependable sequence semantics and evidence for callback order under mutation and collection.

### What I did

- Read the revised guide, the list traversal, type, keyword, VM and array interfaces, and the HyperSpec sequence entries linked in the guide.
- Registered `gate/71-sequences.ts` for the named suite `cl/sequences` and ran `scripts/20-sequences.mjs` in a local Gate job with SBCL. Unlinked only the 71 script.

### Why

A final value can mask evaluation-order defects. The reference includes a reduction whose combining function records its arguments while the key function records each visit.

### What worked

Gate tree `a4bfdd522590478c` passed. Job `d717a2-j2` produced 15 packets in `sources/20-sbcl.txt`. SBCL returned `-2` for right reduction of 1, 2, 3 by subtraction with seed 4 and showed each key immediately followed by its corresponding call. A singleton applied KEY once.

### What didn't work

The initial file check `tail -12 ttmp/2026/12/15/CTK-CL-014A--common-lisp-arrays-and-sequences/sources/20-gate-sbcl.txt` reported `No such file or directory`. The link existed but the request had not been run. Running it through tmux produced both files. No reference form failed.

### What I learned

Empty rightward search returns the end of the selected range. With a fill pointer of 0, MAP-INTO still wrote two slots and published a length of 2.

### What was tricky to build

MERGE may consume its input lists. The oracle allocates them at execution time, keeping the literal key-value pairs read-only.

### What warrants a second pair of eyes

The comparison should avoid using SBCL-specific numbers of calls for sorting. Its result order is observable, whereas exact comparator scheduling is implementation-dependent.

### What should be done in the future

Run these same forms through a Session under forced collection and add focused tests for overlapping views and nonlocal exits.

### Code review instructions

Read `scripts/20-sequences.mjs` next to `sources/20-sbcl.txt`. Link `gate/71-sequences.ts` with the Gate CLI. In tmux run `npm run -s gate -- test --here --base 7964fd9 --no-supersede --suites cl/sequences` and unlink `71-sequences.local.ts`.

### Technical details

The SBCL process receives the forms on standard input with initialization files disabled. MULTIPLE-VALUE-LIST snapshots the entire packet in a single printed line. The registry of Gate suites is private to the ticket link.
