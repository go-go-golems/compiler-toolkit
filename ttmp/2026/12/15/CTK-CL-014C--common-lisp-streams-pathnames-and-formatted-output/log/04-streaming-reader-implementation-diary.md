---
Title: Streaming reader implementation diary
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
Summary: ""
LastUpdated: 2026-12-15T13:55:10.003292544-05:00
WhatFor: ""
WhenToUse: ""
---

# Streaming reader implementation diary

## Step 1 — Separate input transport from object parsing

The input determines which character comes next. The reader determines how many characters an object requires and how the current readtable interprets each one. Separating these responsibilities lets the same implementation read a complete source file and one form on a live stream.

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

**Assistant interpretation** Implement the reader component of the revised CTK-CL-014C design. The coordinator owns stream mechanics, Session wiring, the ANSI archive replay, checkpoint, report and upload. A parallel agent implements pathnames.

**Inferred user intent** Keep the compiler's source evidence and Lisp's dynamic reading semantics consistent across real streaming input, strings and compiler files.

### What I did

- Reviewed the uploaded guide at `5b8b69d`, the current reader, environment, macro evaluation, heap attachments and machine calls. Consulted [READ](https://www.lispworks.com/documentation/HyperSpec/Body/f_rd_rd.htm), [READ-FROM-STRING](https://www.lispworks.com/documentation/HyperSpec/Body/f_rd_fro.htm), [read suppression](https://www.lispworks.com/documentation/HyperSpec/Body/v_rd_sup.htm) and [syntax copying](https://www.lispworks.com/documentation/HyperSpec/Body/f_set_sy.htm).
- Established 22 SBCL observations before relying on whitespace, syntax-copy and dispatch details. Converted the parser from slices to scalar input, retained the existing label resolver and decimal rounding, and added explicit dynamic base, feature, suppression, pathname and evaluation hooks.
- Extended syntax tables with character classes, independent per-character dispatch maps and live Lisp function references. Reused the readtable record's existing heap attachment. Coordinated nonblocking trailing whitespace and host UTF-16 position lookup with Streams.

### Why

A host macro can consume additional characters directly via READ-CHAR. Counting only token bytes in the parser would misplace the next source form. The host source stream owns that offset. A copy of a dispatch table must preserve function identity while permitting independent edits.

### What worked

In tmux, `npm run -s gate -- test --here --base a428eb0 --no-supersede --suites cl/reader` passed on tree `8d98a75c9f17f738` for the reference probe (`652501-j2`). The same command on `d55f97ba587c6b32` passed all 13 existing reader tests and the reference probe (`df2293-j2`). See [10-reference.json](../sources/10-reference.json) and [10-cursor.txt](../sources/10-cursor.txt).

### What didn't work

- My initial command using the same Gate arguments failed with `gate: 59-reader.local.ts: suite cl/reader: reader/toolkit is not a workspace`. A broad text substitution in the ticket script changed both workspace paths. I restored `packages/toolkit` and `packages/mid` and reran the request.
- Two edit commands failed with `SyntaxError: missing ) after argument list` before changing any file. I split the long text replacements into shorter sections with explicit quoting.
- During inspection `cat ../../test/repl.test.ts` and `rg ... streams.ts` reported `No such file or directory`. The existing REPL is in `src/world/repl.ts` and the Streams implementation was still being written. The parser tests use the host cursor until integration.

### What I learned

SBCL consumes a trailing whitespace character even after a closing parenthesis in READ-FROM-STRING. The reference position for `"(a)  b"` is 4. A character stream can have a complete list without another input chunk, so checking for that optional whitespace must not ask an interactive source to block.

### What was tricky to build

READ suppression must consume spelling without interning a name or evaluating a read-time expression. A comment macro can return zero values, requiring another lookup for a delimiter before parsing the next object. The per-form label and padding budget survive such callbacks.

### What warrants a second pair of eyes

The first pass only establishes host-cursor and reference behavior. Recursive Lisp callbacks must preserve nonlocal transfers and retain copied functions across moving collection.

### What should be done in the future

Wire live source and Lisp stream readers through Reading and compare the full observations with SBCL. Check the recursive macro frame, the stream in a reader condition and copied callback liveness explicitly.

### Code review instructions

Start in `reader.ts` with `ReaderInput`, `object`, `atom` and `dispatch`. Then inspect the readtable's syntax copy and reference iterator, including its attachment in `readtables.ts`.

### Technical details

Each request uses `npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/gate/59-reader.ts` and `npm run -s gate -- unlink 59-reader.local.ts`. Only that link is removed. The reference forms are in [10-reader.mjs](../scripts/10-reader.mjs).
