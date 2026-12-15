---
Title: Implementation diary
Ticket: CTK-CL-010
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
LastUpdated: 2026-12-14T23:21:01.940325374-05:00
WhatFor: ""
WhenToUse: ""
---

# Implementation diary

## Step 1: Fix the interface with reader and virtual machine

The starting point is 6c90fb0. The single-package compiler turns source into forms for a Mid calling convention. The persistent world needs one compilation per top-level form and lexical addresses that survive return. I took ownership of the transformation between occurrences and executable plans.

### Prompt Context

**User prompt (verbatim):**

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

**Assistant interpretation:** Deliver the front-end ticket, coordinate VM consumption, and supply evidence for the coordinator's report and uploads.

**Inferred user intent:** Establish Common Lisp semantics explicitly enough that more than one backend can consume them.

### What I did

- Read `apps/common-lisp/src/resolve.ts`, `apps/hm/src/closures.ts`, `apps/scheme/src/core.ts` and toolkit stage graph examples.
- Used `docmgr doc add` and `docmgr task add` on CTK-CL-010. Shared `scripts/core-contract.ts` with CTK-CL-011 before either compiler or VM work.
- Checked the Common Lisp HyperSpec sections linked in the guide.

### Why

A captured lexical variable and a dynamic variable require different access even when source names match. Binding IDs avoid repeated symbol resolution during evaluation.

### What worked

The reader exposes occurrences and the VM can use one namespace of numeric binding IDs. A representative graph already exists in `apps/hm/src/index.ts` and `apps/hm/test/runtime.test.ts` demonstrates the extension and inspection operations.

### What didn't work

`ls apps/common-lisp/src/world` recorded `ls: cannot access 'apps/common-lisp/src/world': No such file or directory` before the implementation directories existed. `git diff --cached --check -- ttmp/2026/12/14/CTK-CL-010--common-lisp-semantic-compiler` reported `new blank line at EOF.` in the guide, index, diary and review notes. Removed the trailing empty lines. The first proposed signature took a heap. The VM designer confirmed that the compiler also needs the world's special declarations, so the draft now specifies a world.

### What I learned

The reader keeps only the current occurrence rooted. The lifetime contract must accompany the graph API.

### What was tricky to build

Program entry and nested lambdas need the same owner convention. Using lambda zero for the top-level form eliminates a separate scope representation.

### What warrants a second pair of eyes

Check special declarations in default expressions and lexical control transfers through a closure.

### What should be done in the future

Run the VM against these plans under collection stress. Document any API changes at the transition to execution.

### Code review instructions

Read the guide, then compare `scripts/core-contract.ts` with the CTK-CL-011 consumer. Review a closure whose parameter default captures an outer binding.

### Technical details

Word is a bigint. Lexical binding and lambda indices are numbers in separate arrays. A global SETQ can therefore carry a Word target without allocating a lexical binding.
