---
Title: Sequence operations and callback order diary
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
Summary: "Compare sequence results and callback order against SBCL and implement the operators over shared storage."
LastUpdated: 2026-12-15T12:34:15.359965789-05:00
WhatFor: "Record algorithm choices, Gate measurements and known limits."
WhenToUse: "Read alongside the sequence implementation."
---

# Sequence operations and callback order diary

## Step 1 — Record the SBCL sequence reference

Compare sequence results and callback order against SBCL and implement the operators over shared storage. The implementation is based on the revised design at e8df641.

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

**Assistant interpretation** Implement the sequence portion of CTK-CL-014A against the same machine and storage as array operations.

**Inferred user intent** Industrial Common Lisp requires dependable sequence semantics and evidence for callback order under mutation and collection.

### What I did

- Read the revised guide, the list traversal, type, keyword, VM and array interfaces, and the HyperSpec sequence entries linked in the guide.
- Registered `gate/71-sequences.ts` for the named suite `cl/sequences` and ran `scripts/20-sequences.mjs` in a local Gate job with SBCL. Unlinked only the 71 script.

### Why

A final value can mask evaluation-order defects. The reference includes a reduction whose combining function records its arguments while the key function records each visit.

### What worked

Gate tree `a4bfdd522590478c` passed. Job `d717a2-j2` produced 15 packets in `sources/20-sbcl.txt`. SBCL returned `-2` for right reduction of 1, 2, 3 by subtraction with seed 4 and showed each key immediately followed by its corresponding call. A singleton applied KEY once.

### What didn't work

The initial file check `tail -12 ttmp/2026/12/15/CTK-CL-014A--common-lisp-arrays-and-sequences/sources/20-gate-sbcl.txt` reported `No such file or directory`. The link existed but the request had not been run. Running it through tmux produced both files. No reference form failed.

### What I learned

Empty rightward search returns the end of the selected range. With a fill pointer of 0, MAP-INTO still wrote two slots and published a length of 2.

### What was tricky to build

MERGE may consume its input lists. The oracle allocates them at execution time, keeping the literal key-value pairs read-only.

### What warrants a second pair of eyes

The comparison should avoid using SBCL-specific numbers of calls for sorting. Its result order is observable, whereas exact comparator scheduling is implementation-dependent.

### What should be done in the future

Run these same forms through a Session under forced collection and add focused tests for overlapping views and nonlocal exits.

### Code review instructions

Read `scripts/20-sequences.mjs` next to `sources/20-sbcl.txt`. Link `gate/71-sequences.ts` with the Gate CLI. In tmux run `npm run -s gate -- test --here --base 7964fd9 --no-supersede --suites cl/sequences` and unlink `71-sequences.local.ts`.

### Technical details

The SBCL process receives the forms on standard input with initialization files disabled. MULTIPLE-VALUE-LIST snapshots the entire packet in a single printed line. The registry of Gate suites is private to the ticket link.

## Step 2 — Implement traversal, construction and Lisp callbacks

A sequence view holds either a checked list spine or a logical vector owner. Each primitive has a single path for all three vector storage classes and for lists. Lisp calls run in the current control machine, which owns dynamic bindings, multiple values and transfers.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Build the registered sequence procedures and the shared coercion path.

**Inferred user intent** Reuse existing Lisp semantics under GC and avoid duplicated implementations for list, array and string operations.

**Commit (reference)** `fd3cc14` — test(common-lisp): capture SBCL sequence direction and callback probes

### What I did

- Added `world/sequences.ts` using `spine`, `arrayInfo`, the logical array accessors, `parseKeywords`, `eql`, `w.types.arrayType`, `indexFault` and `machine.call`. The parent agent registered the three exported entry points and removed prior implementations.
- Added checking for fixed result lengths, amount and direction of removal, alternate predicates and keys. Both sorting operators and MERGE use the same stable choice between two ordered inputs.
- Extended the SBCL driver with an actual Session, then included five repository tests via the ticket suite.

### Why

A forward overwrite can corrupt a source that shares backing storage even when identities differ. REPLACE takes a snapshot of the shorter range. Reads and writes between the snapshot and its publication do not allocate Lisp storage. For callbacks, root the partially built result and retain only the live reduction accumulator during projection.

### What worked

- `npm run -s gate -- test --here --base 7964fd9 --no-supersede --suites cl/sequences,typecheck/apps/common-lisp` passed at `25779375db6e5973` with 15 comparisons, then at `b646376ad4774a9c` with the five additional tests. Both requests ran through tmux.
- `sources/20-basic.txt` records exact packets from both engines. The tests also distinguish displaced aliases, inactive vector slots, proper-list validation, exact result type, callback primary value and short circuiting.

### What didn't work

No mismatch or typecheck failure in either request.

### What I learned

A single owner handle suffices across potential adjustment. Even for two different array views, the same row-major operations handle both scalar and general vector slots. A projected key must stay rooted over a second key callback.

### What was tricky to build

MAP-INTO alone needs capacity for the destination while it honors active lengths for every source. A seed of NIL participates in a reduction as a real seed. Internal absence uses undefined. The accumulator root is released by a finally block even on an outward transfer.

### What warrants a second pair of eyes

The view method for destructive filtering can shorten a fill pointer, unlink list cells or allocate a new shorter fixed array. More tests are needed for each shape and for masked test arguments.

### What should be done in the future

Exercise all directional edit variants, tie order, callback projections and nonlocal exits. Check the independent ANSI extraction for valid counterexamples.

### Code review instructions

Start with `sequence`, `build` and `result`. Trace a callback through `installSequenceCalls` into the current Machine. Check the finite-list rejection in `test/sequences.test.ts` and the call/operand interleaving in `sources/20-basic.txt`. Use the command under What worked after linking the ticket suite.

### Technical details

Indexing the spine is linear. Merging is linear, stable sorting uses bottom-up merges with linear scratch space. The straightforward nested scans for SEARCH and duplicate matching permit arbitrary Lisp predicates including keys that allocate. Worst-case comparisons are the product of search range sizes and quadratic for pairwise duplicate matching. The semantic references are [REDUCE](https://www.lispworks.com/documentation/HyperSpec/Body/f_reduce.htm) and [REMOVE-DUPLICATES](https://www.lispworks.com/documentation/HyperSpec/Body/f_rm_dup.htm).
