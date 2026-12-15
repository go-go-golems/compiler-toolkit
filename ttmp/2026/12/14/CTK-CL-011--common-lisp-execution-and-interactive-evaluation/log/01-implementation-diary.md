---
Title: Implementation diary
Ticket: CTK-CL-011
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Executing Lisp bytecode with a persistent runtime"
LastUpdated: 2026-12-14T23:20:26.832560049-05:00
WhatFor: "Executing Lisp bytecode with a persistent runtime"
WhenToUse: "Read before planning or changing this subsystem."
---

# Implementation diary

Records the design, evidence and implementation decisions for CTK-CL-011.

## Step 1 — Measure a persistent program and specify how the machine will execute it

The cross-ticket contracts have become concrete. Captures are binding IDs in a stable order. Special reads use symbol words. The collector traces every closure field after its fixnum code ID.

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

**Interpretation.** Connect verified Core to an interactive system and measure redefinition, precise lifetime and control behavior.

### What I did

Read world/{heap,core,analyze,resolve}.ts and recorded `sbcl --noinform --disable-debugger --script ttmp/2026/12/14/CTK-CL-011--common-lisp-execution-and-interactive-evaluation/scripts/01-session.lisp` in sources/session.txt. Reviewed the executable plan against the transfer rules and the heap owner added alive for pruning metadata.

### Why

The closure must outlive compilation and its creator. A transfer may be replaced by another transfer during cleanup.

### What worked

SBCL printed 11, (16 5), (2 9), (1 2), 2. This gives independent observations for both cases. docmgr doctor passed.

### What didn't work

No reference run failed. A stack depth check alone cannot prove dynamically selected transfers correct.

### What I learned

Use an indexed literal vector shared by each program and its closures. Metadata does not need to pin vectors.

### What was tricky to build

The protected result is an ordered sequence. A pending sequence must stay rooted even when cleanup makes other calls.

### What warrants a second pair of eyes

Verify unwinding through several activations and dynamic binding restoration on an error.

### What should be done in the future

Implement bytecode, primitive dispatch, frame execution and top-level session.

### Code review instructions

Read the guide and run scripts/01-session.lisp, then inspect the live types in world/core.ts.

### Technical details

Initial delivery command `remarquee upload bundle ttmp/2026/12/14/CTK-CL-011--common-lisp-execution-and-interactive-evaluation/design-doc/01-executing-lisp-bytecode-with-a-persistent-runtime.md --name "CTK-CL-011 Bytecode and interactive execution" --remote-dir "/ai/2026/12/14/Compiler-Toolkit/Common-Lisp" --toc-depth 2 --non-interactive`.
