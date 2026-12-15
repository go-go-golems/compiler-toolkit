---
Title: Hash table identity and storage diary
Ticket: CTK-CL-014B
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Traced hash tables, cyclic comparison and portable structural hashes."
LastUpdated: 2026-12-15T13:15:57.737293238-05:00
WhatFor: "Review equality, tracing, rehashing, iteration and distribution."
WhenToUse: "Implementing or verifying CTK-CL-014B hash tables."
---

# Hash table identity and storage diary

## Step 1 — Check the activation contract and choose test-specific key representations

I read the implementation revision 983e309 against the existing heap, equal comparison, exact number key and VM registration API. I inspected the shared package iterator expansion because both iterators need a captured state and a lexical macro.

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

**Assistant interpretation** Implement strong tables over live Lisp objects, the four standard tests, cycle-aware equality and stable SXHASH. Use the existing registration, macro and heap mechanisms.

**Inferred user intent** Exercise the reusable runtime with structural collections whose behavior can be tested across compilation, mutation and garbage collection.

### What I did

- Reviewed [MAKE-HASH-TABLE](https://www.lispworks.com/documentation/HyperSpec/Body/f_mk_has.htm), [GETHASH](https://www.lispworks.com/documentation/HyperSpec/Body/f_gethas.htm), [EQUALP](https://www.lispworks.com/documentation/HyperSpec/Body/f_equalp.htm), [SXHASH](https://www.lispworks.com/documentation/HyperSpec/Body/f_sxhash.htm), [MAPHASH](https://www.lispworks.com/documentation/HyperSpec/Body/f_maphas.htm) and [WITH-HASH-TABLE-ITERATOR](https://www.lispworks.com/documentation/HyperSpec/Body/m_w_hash.htm).
- Created a dedicated [probe](../scripts/20-hash.mjs) and [Gate configuration](../gate/65-hash.ts). Checked unsigned 64-bit arithmetic against the FNV-1a test vector for hello and obtained ten SBCL observations.
- Changed equal to take World, with the coordinator updating the sole production caller. Requested Syntax.iterator for the lexical macro expansion shared with the package subsystem.
- Implemented hash-tables.ts, table-storage.ts, hashing.ts and the table worklist additions in equality.ts. Integrated through the coordinator's machine and macro registrations.

### Why

A table contains a symbol test, count, growth and threshold controls and a bucket vector. Each private entry vector stores the key, value, next entry and cached nonnegative fixnum hash. Every stored reference is a traced Lisp word. Nothing in a process-wide host map can keep a dropped table alive. An EQUALP comparison of tables requires distinct tests for the keys and the values. The identity of an unrelated record must remain distinct even when its fields happen to contain similar words.

### What worked

The [probe](../sources/20-probe.txt) on tree 1589b5edb1bb71f3 confirmed the integer recurrence and [reference packets](../sources/20-probe-log.txt). After integrating the installers, [tree 7a24e6309e0149ae](../sources/20-integrated.txt) passed the application typecheck. The [job log](../sources/20-integrated-log.txt) shows ten matching packets. They cover stored NIL, key conversion, the optional default in SETF, the iterator's final one-value packet, current-entry mutation and order-independent EQUALP.

### What didn't work

The first permitted tmux invocation below was rejected after an approval timeout. The tool reported `The automatic permission approval review did not finish before its deadline. Do not assume the action is unsafe based on the timeout alone. You may retry once, or ask the user for guidance or explicit approval.` Retrying the identical request once started the job.

```sh
tmux new-session -d -s cl014bhashprobe 'npm run -s gate -- test --here --base df8f90a --no-supersede --suites cl/hash-tables > ttmp/2026/12/15/CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types/sources/20-probe.txt 2>&1'
```

### What I learned

The active stack of structural traversal and the cache of completed nodes serve different purposes. A shared acyclic node contributes its complete hash at every occurrence. An active edge marks a structural cycle. A single conservative result for such cycles preserves equality for graphs with different periods.

### What was tricky to build

A candidate table key can itself be an EQUALP table or a cycle. Comparison uses a tentative checkpoint in the existing iterative worklist. If an entry with the same hash fails to match, the traversal discards its tentative pairs before trying the next entry. Values then compare using EQUALP independently of the key test. The MAPHASH cursor advances before machine.call and stores its next node in the traced state, so removal of the current entry need not preserve the removed link.

### What warrants a second pair of eyes

Review typed numeric zero signs and format tags, cross-world symbol hashing, collision rollback, the lifetime of an unpublished node during growth and the effect of a zero rehash hint.

### What should be done in the future

Exercise GC stress, cyclic and shared inputs, poor hash distributions, injected collisions, deep table keys and comparison against a reference map. The coordinator owns time measurements and cross-host checkpoints.

### Code review instructions

Review table-storage.ts first. Then read the mutation path in hash-tables.ts, the structural walk in hashing.ts and finally the paired worklist in equality.ts. With a cleanly scoped ticket link, run the following through tmux.

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types/gate/65-hash.ts
npm run -s gate -- test --here --base df8f90a --no-supersede --suites cl/hash-tables,typecheck/apps/common-lisp
npm run -s gate -- unlink 65-hash.ts
```

### Technical details

The ordered mixer uses the [FNV-1a recurrence](https://www.rfc-editor.org/rfc/rfc9923.html) over words or UTF-16 units followed by [MurmurHash3 fmix64](https://github.com/aappleby/smhasher/blob/master/src/MurmurHash3.cpp). The output is reduced to the nonnegative signed 63-bit fixnum range. An empty size hint starts with one bucket. The default growth doubles when full. Integer growth adds a specified number of buckets. Crossing the requested occupancy or reaching capacity triggers at most one resize. A zero threshold is crossed at the first insertion and never causes an unconditional exponential retry.

## Step 2 — Exercise the graph and storage invariants under collection

I added focused tests through the VM and directly through the equality service. The coordinator's archive replay and the type agent's revised string predicate required a further change for vectors of element type NIL.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Exercise value identity, mutation, compiled iteration, cyclic structures, stack usage and load behavior under the application test modes.

**Inferred user intent** Find defects early in the reusable storage and equality mechanisms.

**Commit (code)** 157a8e8 — Implement traced Common Lisp hash tables and cycle-aware structural hashing.

### What I did

- Added a cross-product for EQ, EQL, EQUAL and EQUALP against exact numbers, signed zeros, float formats, symbols, strings and pairs. Included 1/10 versus binary64 0.1 and a floating complex number with zero imaginary part.
- Compared active displaced bits with a packed vector. Compared rank-two arrays of different physical element kinds and equivalent elements. Adopted isStringElement for EQUAL and hashing so a zero-length NIL vector compares and hashes like an empty string. Inaccessible positive-length contents still signal on access.
- Enabled collection and verification on allocation in the liveness, collision rollback, iterator, growth, array and cross-world fixtures. Traced owner edges through replacement, removal, clearing and a table containing itself.
- Used all standard CL symbols for bucket observations. Each insertion is checked by lookup, replacement, removal and a second lookup. Measured structural keys made with a fresh cons during lookup.

### Why

Changes in array specialization must preserve the hash contract. A host-side table of values could pass lookups and leak keys. Checking the heap after each owner loses its edge tests both retention and release.

### What worked

The [Gate request](../sources/20-stress.txt) on tree 5ede5547c42b7932 passed the app typecheck and cl/hash-tables. The [job](../sources/20-stress-log.txt) matched ten SBCL observations and passed ten tests under each check mode. Both modes produced these results on the complete set of 978 standard names.

| Keys | Initial hint | Growth | Resizes | Buckets | Occupied | Longest chain |
|---|---:|---|---:|---:|---:|---:|
| Symbol | 0 | ×2 | 10 | 1024 | 637 | 5 |
| Symbol | 978 | ×2 | 0 | 978 | 611 | 6 |
| Pair | 978 | ×2 | 0 | 978 | 633 | 5 |
| Pair | 0 | +978 | 1 | 979 | 626 | 4 |

### What didn't work

Preallocating 978 buckets removed ten growth operations for symbol keys. It did not improve every measure. Occupied buckets fell from 637 to 611 and the longest chain grew from five to six. The experiment changes final bucket count too, so it cannot isolate a timing effect. No test command in this step failed.

### What I learned

A rank-one array with NIL element type can be a string even though no value can inhabit a cell. The active length controls traversal. With a fill pointer of zero, hashing such a vector does not attempt a read.

### What was tricky to build

The collision rollback fixture deliberately makes two failed comparisons share a subpair. A stale pair from the first rejected candidate would incorrectly admit the second one. Another fixture uses four different circular lists and exercises head, interior and tail deletion in one chain.

### What warrants a second pair of eyes

Check that array hashing and EQUAL continue to share the same string-element predicate when more character storage kinds arrive.

### What should be done in the future

Complete the generated trace comparison and nested table-key path. Capture any further findings in a final step.

### Code review instructions

Repeat the commands in Step 1. Inspect hash-tables.test.ts alongside each branch of the structural equality worklist. The raw log includes the two check-mode labels.

### Technical details

A binary DAG with 64 levels has more occurrences in its unfolded tree than a 64-bit counter represents. The 65,536-cell list exercises deep traversal independently. Neither case requires a recursive host call per pair.
