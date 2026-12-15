---
Title: Reader and printer implementation diary
Ticket: CTK-CL-009
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-14T23:21:00.702515535-05:00
WhatFor: ""
WhenToUse: ""
---

# Reader and printer implementation diary

## Step 1 — Trace symbol identity from source to a persistent world

The earlier compiler delays interning until resolution. I traced how that works, counted historical blockers and negotiated a read result that both the compiler and the heap can use. This diary covers CTK-CL-009 only.

### Prompt Context

User request verbatim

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

### What I did

- Probed `docmgr status --summary-only` and `node --version`. docmgr resolved the repository ttmp root, Node reported v24.18.0.
- Read the two readers and the Scheme writer, followed the current compiler through `resolve.ts` into `Atoms.literal`, checked the inventory format and created the design and diary through docmgr.
- Agreed with the coordinator, compiler and heap owners on reader lifetimes, exact-case package APIs, character and numeric constructors and the location of the default readtable.

### Why

The compiler needs the exact use site even when multiple name occurrences refer to the same symbol. Reading a package declaration can affect the next read. This determines where token interpretation must happen.

### What worked

`sh ttmp/2026/12/14/CTK-CL-009--common-lisp-reader-and-printer/scripts/01-blockers.sh` counted 7,429 of 21,829 rows, including 3,720 with a mixed dispatch/function blocker. The historical counts are in `sources/baseline.txt`.

### What didn't work

`ls apps/common-lisp/scripts` reported `ls: cannot access 'apps/common-lisp/scripts': No such file or directory`. Earlier measurement tooling lives in tickets. The web lookup for `https://www.lispworks.com/documentation/HyperSpec/Body/f_rdtable.htm` returned `Internal Error`. The linked reader algorithm and macro character pages were available.

### What I learned

Scheme already splits scanning and rendering into passes. Its memory tags, case rules, escapes and lexical keys differ from this world. The CTK documentation base class supports dynamic help without new infrastructure.

### What was tricky to build

The read result has two shapes. A source reference must end at a token even if the heap object it references points back to itself. A heap cycle cannot justify a cycle in a compiler source walk.

### What warrants a second pair of eyes

Check occurrences after collection and after numeric canonicalization. A retained occurrence may mention an input number no longer reachable from the canonical result.

### What should be done in the future

Measure actual topology after a read and a second read of the printed text. Distinguish this evidence from executing any ANSI test body.

### Code review instructions

Start at `apps/common-lisp/src/read.ts` and `resolve.ts`, then review the two diagrams and the root contract in the guide. Replay the blocker summary directly against CTK-CL-006.

### Technical details

Base `6c90fb0`. New application tests must use Gate. The coordinator owns the upload, final integrated checkpoint and vault publication.

The initial `docmgr doctor --ticket CTK-CL-009 --stale-after 30` reported `frontmatter delimiters '---' not found` for `various/design-review.md`. I moved the plain review evidence to `sources/design-review.txt`. The initial `ls apps/common-lisp/src/world` returned `ls: cannot access 'apps/common-lisp/src/world': No such file or directory`. Runtime files are still in preparation.
