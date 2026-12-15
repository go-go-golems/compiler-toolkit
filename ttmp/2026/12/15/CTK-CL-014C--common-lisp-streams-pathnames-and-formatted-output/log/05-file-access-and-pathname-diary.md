---
Title: File access and pathname diary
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
Summary: "Pathname semantics, translation and provider authority."
LastUpdated: 2026-12-15T13:55:35.123735597-05:00
WhatFor: "Review file operations through both providers."
WhenToUse: "Changing the runtime path or provider services."
---

# File access and pathname diary

## Step 1 — Check namestring and provider behavior

I read the uploaded entry revision and examined the ownership boundaries in the collector, compiled literal pool, stream interface, and MemFS.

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

**Assistant interpretation** Implement pathnames, translation, file operations and explicit providers alongside the coordinated stream and reader work.

**Inferred user intent** Make file operations usable as a foundation for system loading while keeping ambient host access out of the compiler.

### What I did

- Reviewed [MERGE-PATHNAMES](https://www.lispworks.com/documentation/HyperSpec/Body/f_merge_.htm), [TRANSLATE-PATHNAME](https://www.lispworks.com/documentation/HyperSpec/Body/f_tr_pn.htm), [LOGICAL-PATHNAME-TRANSLATIONS](https://www.lispworks.com/documentation/HyperSpec/Body/f_logica.htm), [OPEN](https://www.lispworks.com/documentation/HyperSpec/Body/f_open.htm), [CLOSE](https://www.lispworks.com/documentation/HyperSpec/Body/f_close.htm) and [EQUALP](https://www.lispworks.com/documentation/HyperSpec/Body/f_equalp.htm).
- Extended the initial Node probes with durable writes, link and rename publication, directory enumeration and no-follow metadata under an opened directory in a new temporary tree. Recorded thirteen SBCL packets with the working directory also confined to the test tree.
- Built pathname readers, namestrings, components, portable literals, structural comparisons and hashes. Wrote iterative component matching with star capture and a variable-length directory operator.

### Why

Two physical names with the same printed spelling can have different version components. Keeping a private serialized tuple behind the nominal Lisp record preserves that distinction and avoids embedding a live translation environment in the compiled unit. Decimal versions remain exact across worlds.

### What worked

The [reference run](../sources/20-sbcl.txt) on tree 59a8e87f62bcc90f passed. The [packets](../sources/20-sbcl-log.txt) included case-sensitive physical names under both EQUAL and EQUALP, and case conversion during logical translation. The [first implementation run](../sources/20-paths.txt) on c21a58483628657a passed two tests in each mode. These cover a 30-digit version, shared pathnames, noncanonical physical components, wildcard depth and replacement.

### What didn't work

The initial reference command was `npm run -s gate -- test --here --base a428eb0 --no-supersede --suites cl/files` with 58-files.ts linked. SBCL rejected the third argument NIL in PARSE-NAMESTRING. Its [log](../sources/20-probe-log.txt) includes `Constant NIL conflicts with its asserted type (OR STRING PATHNAME SYNONYM-STREAM FILE-STREAM).` I supplied *DEFAULT-PATHNAME-DEFAULTS* and resubmitted the same command. The host descriptor probe succeeded in both runs.

### What I learned

SBCL can return a nonempty tail of a list as the truth value of WILD-PATHNAME-P. Normalizing generalized booleans is necessary when checking this operation across runtimes.

### What was tricky to build

A recursive directory wildcard can legally consume no directories. Matching keeps the last such position and retries with a longer capture if the fixed suffix fails. Entity comparison uses a private record tag so unrelated records retain identity semantics.

### What warrants a second pair of eyes

Physical pathnames distinguish representation from provider coordinates. Validate whole path segments in the providers even after physical conversion. Linux [O_NOFOLLOW](https://man7.org/linux/man-pages/man2/open.2.html) applies only to the final segment. [rename](https://man7.org/linux/man-pages/man2/rename.2.html) changes directory entries directly.

### What should be done in the future

Install the shared OPEN policy, positioned files, provider boundary checks, directory enumeration and host-facing transfer tests. Coordinate the reader and printer once available.

### Code review instructions

Inspect pathnames.ts and path-pattern.ts first. Then check equality.ts, hashing.ts and unit.ts. Reproduce by linking gate/58-files.ts, running the command above inside tmux and unlinking only 58-files.ts.

### Technical details

The file's literal pool stores component data independent of World. Repeated references still use the existing UnitBuilder slot map. EQUALP on a physical pathname uses the same case-sensitive identity as EQUAL. The logical grammar normalizes names to uppercase during parsing.
