---
Title: Implementation diary
Ticket: CTK-CL-013
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Preserve live VM state at signaling, support condition handlers and associated restarts, and expose source-aware recovery to interactive and batch clients."
LastUpdated: 2026-12-15T10:02:22.012842233-05:00
WhatFor: "Preserve live VM state at signaling, support condition handlers and associated restarts, and expose source-aware recovery to interactive and batch clients."
WhenToUse: "Read before planning or changing this subsystem."
---

# Implementation diary

## Step 1 — Measure the missing semantics and select a recovery protocol

The expansion milestone `b7dd4f7` and stronger replay `ca43b40` are the new starting point. `c94d12a` links this ticket to the roadmap. The ticket files and work lists are in `0c0205a`.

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

- Created the ticket and its initial guide with `docmgr ticket create-ticket --ticket CTK-CL-013 --title 'Common Lisp conditions restarts and debugger' --topics frontend,testing && docmgr doc add --ticket CTK-CL-013 --doc-type design-doc --title 'Signaling conditions and recovering with restarts in a live Lisp machine' && docmgr doc add --ticket CTK-CL-013 --doc-type log --title 'Implementation diary'`. Added tasks in dependency order.
- Ran `python3 ttmp/2026/12/15/CTK-CL-013--common-lisp-conditions-restarts-and-debugger/scripts/01-baseline.py` to compare earlier registration metadata with the reviewed replay. No source evaluation in this count.
- Ran `npm run -s gate -- link ttmp/2026/12/15/CTK-CL-013--common-lisp-conditions-restarts-and-debugger/gate && npm run -s gate -- test --here --base 8345863 --no-supersede --suites cl/recovery; npm run -s gate -- unlink 86-conditions.local.ts` and extracted the SBCL observations and the four negative VM checks into sources/probe.txt.
- Reviewed the HyperSpec provisions for dynamic handler groups, associated restarts, signaling, PROGV and debugger invocation. Revised the guide from sources/guide-review.txt. Related the measured results and source files with docmgr and ran docmgr doctor.
- Uploaded with `remarquee upload bundle ttmp/2026/12/15/CTK-CL-013--common-lisp-conditions-restarts-and-debugger/design-doc/01-signaling-conditions-and-recovering-with-restarts-in-a-live-lisp-machine.md --name "CTK-CL-013 Conditions restarts and debugger" --remote-dir "/ai/2026/12/15/Compiler-Toolkit/Common-Lisp" --latex-header-file ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/03-wrapping.tex --toc-depth 2 --non-interactive`.

### Why

The 800 expressions from CL-012 establish the existing execution behavior. None exercises the conditions chapter or the SIGNALS-ERROR helper. This implementation needs its own positive and negative observations.

### What worked

Tree `3d83cadd6b8b429d` passed the SBCL and Node probes. The handler ran before cleanup, cleanup before the recovery clause, and recovery returned 12 and 13. The synchronous UTF-8 reader returned two lines in order. The doctor reported all checks passed and the upload returned OK.

### What didn't work

The four parent-probed operations on the baseline reported `unbound function HANDLER-CASE`, `unbound function FIND-RESTART`, `unbound function MAKE-CONDITION` and `unbound function SIGNAL` with source positions. `sed -n 1,104p apps/common-lisp/scripts/repl.ts` reported `sed: can\x27t read apps/common-lisp/scripts/repl.ts: No such file or directory`. The npm script points to src/repl.ts. `ls docs/*api*` returned `zsh:1: no matches found: docs/*api*`. The API reference is packages/toolkit/docs/api-design.md.

### What I learned

Of the 673 condition entries and 2,801 helper mentions, only 24 overlap. Counting both sets as independent would overstate the target.

### What was tricky to build

Machine.target currently marks abandoned destinations even if it never finds a matching target. A missing tag should signal a recoverable CONTROL-ERROR with the handler block still active.

### What warrants a second pair of eyes

Check handler invisibility and the semantics of a returning restart. Check heap reachability during callbacks initiated from a fault.

### What should be done in the future

Implement dynamic bindings and fault delivery, condition representation and the interactive client, then compare selected source bodies against SBCL.

### Code review instructions

Read the trial and expected trace in scripts/02-probe.lisp before reviewing the guide.

### Technical details

One host callback is sufficient for a handler invocation. Existing Lisp dynamic binding regions can store the groups without one extra host call per establishment.
