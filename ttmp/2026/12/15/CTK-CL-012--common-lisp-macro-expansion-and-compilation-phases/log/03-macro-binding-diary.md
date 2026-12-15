---
Title: Macro binding diary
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
LastUpdated: 2026-12-15T06:43:16.804208249-05:00
WhatFor: ""
WhenToUse: ""
---

# Macro binding diary

## Step 1 — Identify the binding and template contracts

I reviewed the guide at ecb51dd. The user asked for industrial coverage. Matching a macro call binds syntax, and destructuring a runtime value binds data. Both can share one lexical binding translation.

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

**Assistant interpretation** Implement macro parameters, runtime destructuring and nested backquote as shared translation to source for the existing compiler.

**Inferred user intent** Preserve binding identity, evaluation order and observable control flow while exercising the common implementation.

### What I did

- Read the CTK-CL-012 guide and the reader, resolver, primitive, keyword and Syntax implementations. The reader distinguishes four marker symbols by CTK package identity.
- Reviewed the [macro lambda list grammar](https://www.lispworks.com/documentation/HyperSpec/Body/03_dd.htm), [destructuring grammar](https://www.lispworks.com/documentation/HyperSpec/Body/03_de.htm), [compiler macros](https://www.lispworks.com/documentation/HyperSpec/Body/m_define.htm) and [backquote rules](https://www.lispworks.com/documentation/HyperSpec/Body/02_df.htm).
- Probed `command -v sbcl`, which returned `/usr/bin/sbcl`. Created a ticket-local Gate suite and ran `npm run -s gate -- link ttmp/2026/12/15/CTK-CL-012--common-lisp-macro-expansion-and-compilation-phases/gate && npm run -s gate -- test --here --base 8345863 --no-supersede --suites cl/pattern-oracle; npm run -s gate -- unlink 84-pattern.local.ts` via tmux.

### Why

The syntax of two successive commas does not determine whether a splice inserts ordinary elements or expressions wrapped for a subsequent expansion. I asked a reference implementation to evaluate examples and inspected nine results.

### What worked

The probe passed Gate on tree `523628a848ce40a0`. See [the observations](../sources/pattern-sbcl.txt) and [Gate verdict](../sources/pattern-oracle-1.txt). The four nested-splice examples returned the same four elements, once in a vector. SBCL accepted nested whole and rest patterns.

### What didn't work

Two input forms printed diagnostics within the successful experiment. `(destructuring-bind (&whole w a &optional b &rest r) '(1 . 2) (list w a b r))` produced `invalid number of elements` with `at least 1 expected, but got an improper list`. A nested auxiliary name produced `&AUX parameter name is not a symbol: (B . C)`. The complete diagnostic text is in the observation file.

### What I learned

The active inner splice in `,,@xs` distributes delayed commas over each expression in XS. Simply retaining the surrounding marker around the entire list would change the next expansion.

### What was tricky to build

The ordinary and destructuring lambda lists have similar defaults but take different argument shapes. The resolver expects one lexical variable per ordinary parameter. Expanding the destructuring plan to LET* reuses its declaration handling and leaves the existing function ABI intact.

### What warrants a second pair of eyes

Check implicit block boundaries, improper tails and the lifetimes of all words during construction.

### What should be done in the future

Run macro and destructuring programs in the integrated live Session with collection stress enabled.

### Code review instructions

Start with `scripts/pattern-probe.lisp`. The experimental suite reports that SBCL completed the probes. It does not classify every captured response as conforming.

### Technical details

Local Gate job `9a8e3d-j2` used SBCL 2.2.9.debian. I removed the worktree link for `84-pattern.local.ts` after the probe.
