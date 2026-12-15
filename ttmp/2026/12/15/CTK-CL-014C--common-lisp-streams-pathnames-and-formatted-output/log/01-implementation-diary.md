---
Title: Implementation diary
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
Summary: "Model stream identity, character and binary operations, reading and printing, pathname transformations and formatted output."
LastUpdated: 2026-12-15T10:04:37.692507956-05:00
WhatFor: "Model stream identity, character and binary operations, reading and printing, pathname transformations and formatted output."
WhenToUse: "Read before planning or changing this subsystem."
---

# Implementation diary

## Step 1 — Recheck the stream design against the working library

Before implementation I traced active input, output and ownership at `a428eb0`. The implementation guide now includes a contract for each service, file authority decisions and an executable baseline. I uploaded the revised guide to the reMarkable folder.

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

Reviewed CL-013 Conditions, Restarts and Output, the compiler and REPL loops, CL-014A array storage, CL-014B heap attachments and the C and WASI file implementations. Collected a static five-chapter inventory and ran 19 SBCL observations plus Node provider probes via Gate. Read the relevant standard chapters and the Linux descriptor documentation. See the references in the guide.

### Why

The original proposal predates runtime definitions. A second syntax parser or separate debugger buffer would make the same stream behave differently according to which part of the compiler invoked it. The existing WASI MemFS already has file entries and directory operations.

### What worked

Local tree `4ee57fdeac91860c`, job `578859-j2`, passed. The probe preserved a four-byte character in MemFS, rejected a malformed UTF-8 suffix in a fatal decoder, created and read a child of a directory descriptor and observed ELOOP at a symlink. The Lisp examples include the index interval, dynamic readtable callback and echo replay. The reviewed document has about 6,500 words. Remarquee reported `OK: uploaded CTK-CL-014C Streams, pathnames and formatted output - revised implementation guide.pdf -> /ai/2026/12/15/Compiler-Toolkit/Common-Lisp`.

### What didn't work

No Gate failure in this stage. An initial path guess, `head -30 packages/run/src/wasi.ts`, returned `head: cannot open 'packages/run/src/wasi.ts' for reading: No such file or directory`. The export map in `packages/run/package.json` points to `src/run/wasi-host.ts`.

### What I learned

Ordinary READ consumed exactly one separator after 12. Its preserving variant retained it. READ-LINE returned a missing-newline flag on both the last unterminated line and the subsequent explicit end value. The fill-pointer variant of the string output macro preserved both body values.

### What was tricky to build

The Node filesystem interface resolves names. A lexical prefix check would miss an intermediate symlink. The provider must limit each path component at the operation and own its directory descriptors. I measured the availability of the required calls before selecting that implementation.

### What warrants a second pair of eyes

Check the ownership contract for the provider, lifecycle of dynamic reader callbacks, integration with host reader diagnostics and the controls that qualify original sources separately from generated forms.

### What should be done in the future

Implement the services against this common interface. Recheck I/O errors while execution is stopped inside a handler. Run both native hosts and replay earlier chapters.

### Code review instructions

Read the implementation review at the end of the design guide, then compare `sources/01-sbcl.jsonl` to `scripts/01-probe.mjs`. Use `sources/00-inventory.tsv` as the fixed target for registration accounting.

### Technical details

```sh
python3 ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/scripts/00-inventory.py ttmp/2026/12/13/CTK-CL-006--compile-common-lisp-strings-and-characters/sources/inventory.tsv
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/gate/60-stream-reference.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base a428eb0 --no-supersede --suites cl/stream-reference; npm run -s gate -- unlink 60-stream-reference.local.ts
remarquee upload bundle ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/design-doc/01-building-lisp-stream-protocols-and-portable-file-operations.md --name "CTK-CL-014C Streams, pathnames and formatted output - revised implementation guide" --remote-dir "/ai/2026/12/15/Compiler-Toolkit/Common-Lisp" --latex-header-file ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/03-wrapping.tex --toc-depth 2 --non-interactive
```
