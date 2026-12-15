---
Title: Implementation diary
Ticket: CTK-CL-014A
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Represent ranked arrays and adjustable vectors, combine sequence operations and setters, and preserve identity and mutation under collection."
LastUpdated: 2026-12-15T10:04:13.93673375-05:00
WhatFor: "Represent ranked arrays and adjustable vectors, combine sequence operations and setters, and preserve identity and mutation under collection."
WhenToUse: "Read before planning or changing this subsystem."
---

# Implementation diary

## Step 1 — Resolve the representation and validate the external examples

At `7964fd9` the runtime recognizes direct vectors but can only address a single subscript. I revised the design before implementation to follow the existing heap tracing, class, file and callback protocols.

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

- Read Types.of, the unit graph, physical heap layouts and string length checks, then tied the limits to existing constraints.
- Added the Gate reference probe, captured twelve SBCL packets and recorded decisions on shape, type, empty elements and indexing.

### Why

An adjustable array must preserve identity across replacement of private storage. Treating a descriptor as an arbitrary class record would also expose it to class lookup and make it ineligible for the current file graph.

### What worked

Gate tree `2c9d73b0c4f34f23` passed the host fill probe and collected all twelve reference results. The leading example returned `(2 4 30 90 2 3)`.

### What didn't work

`npm run -s gate -- plan test --base 7964fd9` initially failed while preparing its temporary Git index.

```text
error: unable to create temporary file: Read-only file system
error: .gated-prepare.lock: failed to insert into database
error: unable to index file '.gated-prepare.lock'
fatal: adding files failed
```

Reran with Git metadata access. No app work had changed yet, so the explicit ticket suite was needed.

### What I learned

VECTOR-POP retains the old slot. EQUALP sees active lengths, while a vector type's length argument tests capacity. The NIL element specialization remains distinct.

### What was tricky to build

A cycle in contents is valid and must round-trip through the file graph. Following backing storage when printing would expose unrelated elements and can introduce apparent cycles.

### What warrants a second pair of eyes

Review the split between logical traversal and physical externalization, including rank-zero arrays and the empty type.

### What should be done in the future

Implement the storage, sequence and integration work. Classify the pinned corpus separately from reference examples.

### Code review instructions

Read the final decisions in the guide alongside `sources/array-reference.txt`. Compare the storage fields with `heap.ts::layouts`.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014A--common-lisp-arrays-and-sequences/gate/68-array-contract.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 7964fd9 --no-supersede --suites cl/array-reference; npm run -s gate -- unlink 68-array-contract.local.ts
```

Guide verification and delivery succeeded before coding. `docmgr doctor --ticket CTK-CL-014A --stale-after 30` passed. `remarquee upload bundle ttmp/2026/12/15/CTK-CL-014A--common-lisp-arrays-and-sequences/design-doc/01-sharing-array-storage-across-displaced-views-and-sequence-operations.md --name "CTK-CL-014A Arrays and sequences - live storage contract" --remote-dir "/ai/2026/12/15/Compiler-Toolkit/Common-Lisp" --latex-header-file ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/03-wrapping.tex --toc-depth 2 --non-interactive` reported `uploaded CTK-CL-014A Arrays and sequences - live storage contract.pdf -> /ai/2026/12/15/Compiler-Toolkit/Common-Lisp`.

## Step 2 — Separate value checks and compile the iteration forms used by fixtures

The preflight and initial guide landed in `e8df641`. The first implementation change, `cae1c94`, moved exact integer bounds and EQL into modules shared by the storage, type and sequence code. The ANSI inventory then exposed DOLIST as a dependency of ordinary fixtures.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Extended the design and reference probe with DOLIST and DOTIMES.
- Reused splitBody and Syntax for two drivers, each lowering to BLOCK, LET, TAGBODY, GO and SETQ. Bound the variable anew for each body and result.
- Tested empty, negative and positive counts, single input evaluation, user GO, captured bindings, dynamic restoration and zero or many result values.

### Why

Importing integer helpers through integers.ts pulled in string registration. A smaller dependency graph permits storage and lookup to share exact checks. Implementing these two iteration forms once in the compiler lets the fixtures use the original helper code.

### What worked

`npm run -s gate -- test --here --base 7964fd9 --no-supersede --suites typecheck/apps/common-lisp` passed on `d5cee37d0051d329`. The additional SBCL examples returned `(NIL (C A))`, `(0 3 NIL)` and `(2 7)`. Local Gate tree `b4b90bfb1dee80cb` passed seven programs in two execution paths with collection stress. The one Node test reported 396.152653 ms locally, a scheduling observation only.

### What didn't work

No failing evaluation in this step. The earlier plan would have required the fixture harness to compensate for missing iteration.

### What I learned

The nil result binding for DOLIST needs its own scope. DOTIMES must report the number of iterations, including zero for negative input.

### What was tricky to build

Keep private state outside the user binding. User GO resolves within an inner tagbody and RETURN crosses it to the outer NIL block. Preserve SPECIAL declarations on both bindings.

### What warrants a second pair of eyes

Review closure lifetime and the dynamic binding in the result form.

### What should be done in the future

Use the same operations in the original upstream helper code and recheck these forms alongside the aggregate app.

### Code review instructions

Inspect expand.ts::iteration and test/iteration.test.ts. Trace an empty DOLIST, a GO and an early RETURN on paper.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014A--common-lisp-arrays-and-sequences/gate/68-array-contract.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 7964fd9 --no-supersede --suites cl/array-reference; npm run -s gate -- unlink 68-array-contract.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014A--common-lisp-arrays-and-sequences/gate/69-array-integration.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 7964fd9 --no-supersede --suites cl/array-integration; npm run -s gate -- unlink 69-array-integration.local.ts
```
