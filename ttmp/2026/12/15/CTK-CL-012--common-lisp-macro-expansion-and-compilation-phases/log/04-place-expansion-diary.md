---
Title: Place expansion diary
Ticket: CTK-CL-012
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
LastUpdated: 2026-12-15T06:43:36.011027079-05:00
WhatFor: ""
WhenToUse: ""
---

# Place expansion diary

## Step 1 — Select the representation

CTK-CL-012 covers macro expansion and compilation phases. My part of the ticket implements generalized assignment in the compiler's live Common Lisp world. The approved design and request are in commit ecb51dd.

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

**Assistant interpretation** Implement the common assignment protocol and its associated accessors while the coordinator integrates the resolver and compilation phases.

**Inferred user intent** Require observable language behavior from a coherent compiler, including custom user-defined places and assignment macros.

### What I did

- Created this log via `docmgr doc add --ticket CTK-CL-012 --doc-type log --title 'Place expansion diary'`.
- Read the guide and inspected `world/resolve.ts`, `world/primitives.ts`, `world/syntax.ts`, `world/callbacks.ts`, `world/world.ts` and `lists.ts`.
- Checked [evaluation order](https://www.lispworks.com/documentation/HyperSpec/Body/05_aaa.htm), [delayed reads](https://www.lispworks.com/documentation/HyperSpec/Body/05_ac.htm), [VALUES nesting](https://www.lispworks.com/documentation/HyperSpec/Body/05_abc.htm), [macro fallback](https://www.lispworks.com/documentation/HyperSpec/Body/05_abg.htm), [DEFSETF](https://www.lispworks.com/documentation/HyperSpec/Body/m_defset.htm) and [DEFINE-MODIFY-MACRO](https://www.lispworks.com/documentation/HyperSpec/Body/m_defi_2.htm).

### Why

Keeping an independent primitive map would duplicate Registration's arity checks. We agreed to use its install hook, expose compound function names through the existing World, and compile each assignment from a plan containing the five components of GET-SETF-EXPANSION. The simpler alternative of extending the resolver's direct SET-CHAR rewrite cannot represent evaluation of one location followed by multiple writes or a Lisp-defined expander.

### What worked

The docmgr command created log/04. Existing code and tests exercise the syntax builder's underlying list APIs and the VM's multiple-value and dynamic-call support. The CLHS lookup confirmed computed keys are legal in long DEFSETF, requiring the ordinary runtime argument binder.

### What didn't work

The initial CLHS lookup via web.run inspected `r.content` and reported `TypeError: r.content is not iterable`. A one-page probe for m_defset.htm showed that this binding returns text directly. I read the text and verified the remaining pages.

### What I learned

A SETF expander has priority over an ordinary macro definition for the same name. After one step of macro expansion check for another expander, preserving local masking.

### What was tricky to build

For a multi-place VALUES, each child receives one primary value. A child's additional store variables must be bound to NIL. For SHIFTF and ROTATEF each receiver takes the previous packet through multiple-value binding.

### What warrants a second pair of eyes

Inspect variable capture in generated forms, delayed access when a later expression mutates the place and liveness under forced collection.

### What should be done in the future

Implement the protocol first. Then register builtins, test mixed user and built-in places through the Session and check the ticket's compatibility corpus with the coordinator.

### Code review instructions

Compare the approved guide's “Generalized assignment as a protocol” section with the old SETF, INCF and POP branches in `world/resolve.ts` at 8345863.

### Technical details

Scope covers the Session's supported data representations, including one-dimensional vectors, bit vectors, strings and conses. The coordinator owns resolver, wiring, guide, article and cross-host verdict.
