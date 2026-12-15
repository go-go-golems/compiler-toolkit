---
Title: Implementation diary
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
Summary: "Complete the library layer with Lisp source, iteration and binding macros, list and tree algorithms and a reproducible bootstrap."
LastUpdated: 2026-12-15T10:04:48.733289752-05:00
WhatFor: "Complete the library layer with Lisp source, iteration and binding macros, list and tree algorithms and a reproducible bootstrap."
WhenToUse: "Read before planning or changing this subsystem."
---

# Implementation diary

## Step 1 — Measure the public roles and prove the bootstrap order before implementation

Started on the completed CTK-CL-014C tree `6ee5053`. The paired registry has 8,812 distinct observations of 21,829 names. The next implementation changes startup, so I measured what a session actually exposes before selecting the library's responsibilities. Three independent reviews examined current list and control operations, LOOP, and structures.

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

Wrote the reference host probe, the cell inventory for all 978 external names and a two-module compilation experiment. Revised the guide with those findings, actual file boundaries, load-time phases and acceptance criteria. Rechecked the CLHS entries for COMPILE, LOAD-TIME-VALUE, the LOOP grammar, BOA lambda lists and DEFSTRUCT. Ran docmgr doctor. Uploaded the 7,799-word revised guide to the requested device folder before changing production code.

### Why

The initial design predates the library built during CL-014A/B/C. Several planned functions are already provided. A deliberate division of the missing work avoids duplicate implementations.

### What worked

Tree `66d94945d07d8fe0` observed 554 of 636 reference function cells, 60 of 91 macro cells and 25 special operator names. SBCL reported the two distinct DO swap results and the expected LOAD-TIME-VALUE identity and packet. The two-module probe on `044658d2c608229e` retained 17 extra words after collecting either world. Redefinition produced the result change 6 to 4 independently. The registrar outputs are in sources/01-before.tsv and the module measurements in sources/02-module.txt. Remarquee returned `OK: uploaded CTK-CL-014D Library, structures, LOOP and bootstrap - revised implementation guide.pdf -> /ai/2026/12/15/Compiler-Toolkit/Common-Lisp`.

### What didn't work

The initial module test failed in job `941689-j2` with `Error: helpers.lisp:20: unbound function DEFUN`. It used `(in-package #:ctk)`. The existing package does not use COMMON-LISP. I added `(defpackage #:ctk.library (:use #:cl))` and selected that package. The second run used the same command. A first role catalog omitted the derived COMPILED-FUNCTION type. I added it and recorded context-dependent names separately.

### What I learned

AND executed correctly even though both FBOUNDP and MACRO-FUNCTION returned NIL. SPECIAL-OPERATOR-P returned T for LOAD-TIME-VALUE even though the resolver still needs its phase boundary. Installation, recognition and correct execution are different measurements.

### What was tricky to build

An ordinary function in a file is available to the following compilation only after loading the file or asking for compile-time execution. An expansion helper must refer to the intended package in the compiler and in each target.

### What warrants a second pair of eyes

The counts include host choices for setters and locally available macros. Review those before interpreting a gap as missing standard semantics.

### What should be done in the future

Implement the library layer, load-time operations and the separate LOOP, structure and algorithm work. Replay earlier comparisons before attributing new progress.

### Code review instructions

Start at the new design review in the guide. Match scripts/01-roles.lisp to the cell rows and inspect the namespace transition in scripts/02-module.mjs.

### Technical details

Both iterations of each probe used the same suite command. These are the data extraction and publication commands.

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/gate/51-library.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 6ee5053 --no-supersede --suites cl/library-roles; npm run -s gate -- unlink 51-library.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/gate/51-library.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 6ee5053 --no-supersede --suites cl/module-probe; npm run -s gate -- unlink 51-library.local.ts
```

```sh
printf 'name\trole\tstate\tinstalled\n' > ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/sources/01-before.tsv; grep '^CELL' /home/manuel/.cache/ctk-gate/gated/local-jobs/a99c0e-j2/log |cut -f2- >> ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/sources/01-before.tsv; grep -E '^(REFERENCE|COMPILE|DO|DO[*]|LOOP|ROLES|ABSENT|PROBE) ' /home/manuel/.cache/ctk-gate/gated/local-jobs/a99c0e-j2/log > ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/sources/01-before.txt; grep -E '^(SOURCE|UNIT|LINK) ' /home/manuel/.cache/ctk-gate/gated/local-jobs/04172d-j2/log > ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/sources/02-module.txt
remarquee upload bundle ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/design-doc/01-building-a-common-lisp-library-in-the-language-it-serves.md --name "CTK-CL-014D Library, structures, LOOP and bootstrap - revised implementation guide" --remote-dir "/ai/2026/12/15/Compiler-Toolkit/Common-Lisp" --latex-header-file ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/03-wrapping.tex --toc-depth 2 --non-interactive
```
