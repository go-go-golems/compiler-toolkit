---
Title: Format plans and pretty printing diary
Ticket: CTK-CL-014C
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Investigate, implement and qualify FORMAT and the pretty-printer."
LastUpdated: 2026-12-15T13:55:03.324912111-05:00
WhatFor: "Record the control grammar and runtime decisions."
WhenToUse: "When extending printer controls or adjusting layout."
---

# Format plans and pretty printing diary

## Step 1 — Establish the control language and independent expectations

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


**Assistant interpretation** Implement the formatter, printer and pretty-printing part of CTK-CL-014C, using the shared Streams service.

**Inferred user intent** Treat FORMAT as a nontrivial compiler client and preserve the observable behavior of the running Lisp system.

### What I did

Read the revised guide at `5b8b69d`, inspected Output and Printer, and traced their entry points through Conditions, Machine and Session. Reviewed the Gate playbook, installed a temporary 57-format link, and used a tmux session for `npm run -s gate -- test --here --base a428eb0 --no-supersede --suites cl/format`. I collected expected outputs for 32 reviewed Lisp expressions as Unicode code points and removed the link.

### Why

Reading a reference string through its displayed representation would conflate string syntax with the characters emitted by the directive. The source uses a real SBCL program writing the codes in decimal. The comparison will decode each line to a JavaScript string.

### What worked

`b78b5068153a2dfe` passed with job `7cca7e-j2`. The control `~:@{~A~^ and ~A~:^; ~}` returned `A and B; CD and E` on the three sublists. The first escape on the singleton sublist skips the separator. The colon escape tests the outer sublist cursor. Linear breaks produced three lines for AA, BB, CC at a margin of eight. Fill breaks used two.

### What didn't work

First submission `3c711f36026fe7de`, `90cbf5-j2`, with the same command reported `no dispatch function defined for #\\!`. The driver had consumed the backslash before invoking SBCL. I used raw JavaScript string literals and fixed the comma after the comma character parameter. The evidence-copy helper initially targeted the preceding ticket, so `head -10 ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/sources/30-reference.txt` reported `No such file or directory`. Moved the new file to this ticket and changed the helper.

### What I learned

Symbol ABC is a potential numeric token in base 16 and SBCL protects it with vertical bars. A globe named by SBCL's implementation-specific character name should be compared by character identity, with an independent test of the literal callback value. Arithmetic padding and Roman notation have direct string controls.

### What was tricky to build

The runtime must let arbitrary functions write on the destination while delaying layout. The coordinator added a dynamically scoped Streams.withOutput contract that can intercept output from any writer. It enables one effectful execution per logical block.

### What warrants a second pair of eyes

Check whitespace after an escaped newline, the distinction between character and UTF-16 offsets, omitted parameters and nested escapes. Verify the binding of the printer flags in callback functions.

### What should be done in the future

Create the pure plan graph, exercise its source spans, then connect execution to the live streams, printer and callbacks.

### Code review instructions

Read `scripts/30-format.mjs` and `sources/30-reference.txt`. Install `gate/57-format.ts` by file for the command above and unlink just `57-format.local.ts` after each focused request.

### Technical details

The directive grammar comes from [CLHS formatted output](https://www.lispworks.com/documentation/HyperSpec/Body/22_c.htm). [Iteration](https://www.lispworks.com/documentation/HyperSpec/Body/22_cgd.htm) defines the four sources of arguments. [Escape upward](https://www.lispworks.com/documentation/HyperSpec/Body/22_cib.htm) defines the scope of each exit. [Named callbacks](https://www.lispworks.com/documentation/HyperSpec/Body/22_ced.htm) receive the stream, object, colon flag, at sign flag and parameters.
