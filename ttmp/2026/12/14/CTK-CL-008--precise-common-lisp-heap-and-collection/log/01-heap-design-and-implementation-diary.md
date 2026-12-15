---
Title: Heap design and implementation diary
Ticket: CTK-CL-008
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Stable handles, typed layouts, precision and lifetime in a Common Lisp world."
LastUpdated: 2026-12-14T23:20:11.771779895-05:00
WhatFor: "Implement and validate CTK-CL-008."
WhenToUse: "When integrating heap consumers or reviewing collection behavior."
---

# Heap design and implementation diary

## Step 1: Agree on a precise heap boundary

I compared the existing application runtimes and discussed the consumer API with the world, reader and compiler authors. The reader needs arbitrary integers and float payloads immediately. The collector must therefore distinguish raw storage from graph edges before the first generated program uses it.

### Prompt Context

**User prompt (verbatim)**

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

**Assistant interpretation** — Own CTK-CL-008, coordinate the runtime contract and provide design and experimental evidence to the project lead for the report and delivery.

**Inferred user intent** — Use an actual Common Lisp implementation to identify good toolkit boundaries.

**Commit (design)** — `22c264b` — “docs(common-lisp): design stable references and precise heap collection (CTK-CL-008)”

### What I did

- Examined `atoms.ts`, the Scheme heap, JS verification, Mid roots and `Documented`.
- Created the guide and diary with `docmgr doc add`. Reviewed draft 1 in `sources/guide-review.txt` and revised the guide to include measurable counters, ordering, numerical conversion and root publication.

### Why

- Explicit scopes make liveness visible in host code. Stable handles allow movement without rewriting JavaScript locals.

### What worked

- A Node probe of an overlapping `BigInt64Array.copyWithin(0,1)` on three words produced `[2n, 3n, 3n]`. Reading a shared float view of `4607182418800017408n` produced `1`.
- `docmgr doctor --ticket CTK-CL-008 --stale-after 30` reported “All checks passed”. A second Node probe deleted the current item while visiting both entries of a Map, preserved the sign of `(-3n) >> 64n` and rounded `Math.fround(16777217)` to 16777216.

### What didn't work

- The initial proposal lacked numeric kinds needed by the reader. These are now part of the contract.
- `git diff --cached --check -- "$d"` with `d` the ticket directory reported `01-precise-collection-and-stable-references-in-a-persistent-lisp-world.md:229: new blank line at EOF.`, `index.md:27: new blank line at EOF.` and `01-heap-design-and-implementation-diary.md:85: new blank line at EOF.` I stripped the extra newline from each and reran the check successfully.

### What I learned

- Rooting allocation arguments handles only the values already passed. Earlier arguments can die while JavaScript evaluates later arguments.

### What was tricky to build

- A closure's first field is a tagged fixnum with a different meaning from its captures. A raw numeric limb can accidentally look like a handle. Both motivate a precise field policy.

### What warrants a second pair of eyes

- Verify that every consumer publishes results before another allocation. Root callbacks must be synchronous and side-effect free.

### What should be done in the future

- Implement and test the graph protocol, scalar constructors and schedule comparison in the next steps.

### Code review instructions

- Read chapters 2–4 of the guide. Walk the two diagrams from the registered root to both live objects.

### Technical details

- Stable handles use 59 serial bits and four tag bits. Signed i64 storage preserves the existing immediate encodings. Generated linear memory remains outside this ticket.

## Step 2: Implement relocation and detect an intentionally broken weak reference

The arena keeps object handles in headers and the table in allocation order. A Set holds both the mark queue and the distinct set of live objects. The scan ends after processing all newly added handles. Weak clearing occurs during the slide, after strong reachability is known.

### Prompt Context

**User prompt** — See step 1.

**Assistant interpretation** — Implement the storage foundation used by several tickets, then exercise failure modes.

**Inferred user intent** — Make collection behavior observable and independently testable.

### What I did

- Added `Heap` with registration, dynamic scopes, signed words, variable layouts, indexed access, strings, bits, bounded growth, in-place packing and verification.
- Added five tests covering movement, lifetime, weak reachability, budgets and sequence elements.
- The coordinator confirmed upload to `/ai/2026/12/14/Compiler-Toolkit/Common-Lisp/CTK-CL-008 Precise collection.pdf`.
- Disabled weak clearing by adding `false &&` to the conditional and requested `npm run -s gate -- test --here --base 6c90fb0 --suites test/apps/common-lisp,typecheck/apps/common-lisp --no-supersede` via tmux. Restored clearing after submission.

### Why

- Referring to a dead object through a weak cell must never let a stale handle escape. A deliberately broken branch demonstrates whether the checks actually detect it.

### What worked

- A Node probe starting with `new Set([1])` appended the integers through four while visiting each one. The result was `[1, 2, 3, 4]`. This allows a single Set to implement tracing.
- Both checks modes rejected the planted fault. See `sources/weak-fault.txt`.

### What didn't work

- `npm run -s gate -- plan test --base 6c90fb0` initially failed during the temporary Git index step with `error: unable to create temporary file: Read-only file system`. Rerunning with permission for temporary Git metadata succeeded.
- The deliberately broken gate run `r1` on `41fda0a7b59b09e5` reported `weak reachability is decided only after all strong paths are traversed: unknown heap handle`. The stack in job `460b4a-j2` reached `Heap.verify` after the move. The typecheck in job `460b4a-j3` also saw unfinished parallel work, e.g. `src/world/resolve.ts(2,28): error TS2307: Cannot find module './world.ts' or its corresponding type declarations.`

### What I learned

- The weak mutation defect failed during verification before the explicit assertion. The invariant check found an invalid edge within a live object.

### What was tricky to build

- A weak referent is a temporary root at allocation time. Its weak status begins once the object exists. Distinguishing the two avoids a dangling field on creation under stress.

### What warrants a second pair of eyes

- Check that only live entries retain order while deleting dead entries. Re-inserting a live handle would violate the ordering invariant.

### What should be done in the future

- Add canonical numeric values and graph experiments. Rerun the gate with the weak branch restored and all consumers present.

### Code review instructions

- Read `Heap.compact` and the first three tests. The diagram in the guide is implemented with exactly seven arena words in the first test.

### Technical details

- Verification reads the arena before and after movement. Public inspection copies counters without enumerating roots.

## Step 3: Store exact and floating-point values without false references

The reader now has integer, ratio, float and complex constructors. They use the same arena as mutable fields. Two tagged words form a ratio or complex number. Integer limbs and binary64 bits are untraced. This distinction matters when an encoded number happens to contain a valid handle bit pattern.

### Prompt Context

**User prompt** — See step 1.

**Assistant interpretation** — Complete explicit scalar layout and conversion support.

**Inferred user intent** — Support real reader inputs with predictable numeric and identity semantics.

**Previous commit** — `2b1a32d` — “feat(common-lisp): add a compacting heap with stable handles and precise roots”.

### What I did

- Added signed limb decomposition, canonical reduction of ratios, precision-preserving float access and conversion to common complex component formats. Excluded raw layouts from tracing, including the temporary allocation argument set.
- Tested 36 integer boundary cases, a handle collision inside a bignum, large rational components, zero reduction, signed zero, subnormal rounding, ties and a double-rounding counterexample.
- Ran `npm run -s gate -- test --here --base 6c90fb0 --suites test/apps/common-lisp,typecheck/apps/common-lisp --no-supersede` via tmux.

### Why

- The Scheme parser in `apps/scheme/src/numeric-syntax.ts` reduces ratios but returns host-level data and uses number division for inexact syntax. This Lisp heap needs tagged and rooted results with direct rounding to the selected format. Kept the short Euclidean loop local to the allocation path.

### What worked

- Local gate `r1` on `defd6c868c39aca7` passed all 19 items. The application ran 137 tests per mode and passed its typecheck. See `sources/numeric.txt`. Job `852200-j2` measured `heap.test.ts` at 746.231273 ms and 976.544269 ms for nine tests in the two modes. These are test durations, not benchmark measurements.

### What didn't work

- No failing assertions after restoration of weak clearing. The simpler two-step rounding approach would lose the bit above the binary32 midpoint in `(2^100 + 2^76 + 1) / 2^100`. The test checks the correct upper neighbor directly.

### What I learned

- Rounding the integer quotient in the target format handles both very large ratio components and the subnormal interval. No host-number conversion is needed before the significand fits.

### What was tricky to build

- Keep the imaginary input across conversion of the real part. Keep the converted real part across any subsequent imaginary allocation. The raw tagged arguments of the final complex allocation then protect both.

### What warrants a second pair of eyes

- Check the bit-length exponent estimate and the minimum binary32 and binary64 shifts. These follow from the fraction widths and least subnormal powers of two.

### What should be done in the future

- Compare collection frequencies and complete the graph test set.

### Code review instructions

- Review `rounded` and `complex` alongside the last numeric test. Review `integerValue` together with the collision test.

### Technical details

- The highest limb carries the sign. Every lower limb is converted through `BigInt.asUintN(64, limb)` before combining it with the signed prefix.

## Step 4: Establish reachability and compare three collection schedules

A fully enumerated graph test checks the collector against a fixed-length transitive closure rather than another implementation of the same marking loop. The schedule experiment independently checks every resulting list element. Counters expose the extra work a small arena can cause even when the program allocates exactly the same objects.

### Prompt Context

**User prompt** — See step 1.

**Assistant interpretation** — Use a controlled experiment to separate correctness from relocation cost.

**Inferred user intent** — Give a later architecture review measurements and failure cases it can reuse.

**Previous commit** — `0779149` — “feat(common-lisp): represent exact and floating-point numbers in the managed heap”.

### What I did

- Added a direct check of registered roots to `verify`. Automatic checks visit providers once while collecting and verify the arena independently before and after.
- Covered all 512 directed graphs on three vertices with each of eight root sets, a chain covering every unsigned 16-bit value and three schedules for a table-to-list conversion. Added a regression case demonstrating an unprotected temporary becoming stale.
- Ran `npm run -s gate -- test --here --base 6c90fb0 --suites test/apps/common-lisp,typecheck/apps/common-lisp --no-supersede` via tmux. Preserved the verdict in `sources/graphs.txt` and extracted the two heap runs from local job `863cfd-j2` to `sources/heap-evidence.txt`.

### Why

- Three vertices suffice for a simple path with an intermediate vertex. Two expansions of each root mask compute exact reachability. Exhaustion covers all shapes within this bound with reproducible graph and root indices.

### What worked

- Local `r1` on `34e937443f4e7e08` passed all 21 requested x64 items. Both modes ran 155 Common Lisp tests, including 13 heap tests, and the application typecheck passed. The file took 837.038271 ms with checks off and 1109.293691 ms with checks on. No timing benchmark ran.
- All 4,096 cases matched, and tracing the 65,536-element list avoided recursive calls. `docmgr doctor --ticket CTK-CL-008 --stale-after 30` also passed.

### What didn't work

- No failing checks in this run. The experiment rules out using stress as the default policy for this workload. It moved 212.5 times as many words as deferring collection and reclaimed exactly the same amount.

### What I learned

- With initial capacity 1,280 words the conversion collected once and moved 768 words. Reducing capacity to the final live size of 768 words caused 13 collections and 8,690 moved words. Stress with the same cap collected 513 times and moved 163,200 words. These counts agree between modes.

### What was tricky to build

- Dropping one two-word cell immediately before allocating each three-word pair changes the live storage by one word. Under stress the remaining cells and previously allocated pairs move on every deletion. The sum over i from 0 through 255 of `2 × (255 − i) + 3 × i` is 163,200 words.

### What warrants a second pair of eyes

- The graph test is exhaustive within its stated domain. It does not model generated frames. The schedule comparison measures arena movement only, excluding mark and table work.

### What should be done in the future

- The coordinator owns the final integrated checkpoint and delivery. Generated frame integration needs its own test at collecting calls.

### Code review instructions

- Compare the byte table test with the `defer`, `bounded` and `stress` diagnostics in `sources/heap-evidence.txt`. The test asserts values and retained words without fixing a future collector's relocation count.

### Technical details

- The narrowed gate used x64 only. The gate omitted arm64 and unrelated toolkit changes on this shared working tree.

## Step 5: Let the VM retire external metadata without retaining its key

The VM needs a way to recognize when its last closure has released the vector containing the code's constants. The existing lookup reports unknown handles as errors. Added `alive` to query table membership without side effects. A host map can now discard entries after a collection without exposing private table storage.

### Prompt Context

**User prompt** — See step 1.

**Assistant interpretation** — Incorporate the new VM ownership constraint while keeping the heap independent of specific compiler objects.

**Inferred user intent** — Validate runtime composability under real consumer requirements.

**Previous commit** — `f51e274` — “test(common-lisp): exhaust three-vertex heaps and compare collection schedules”.

### What I did

- Revised the design with the VM use case and added a method and test. Two closures refer to one vector containing a literal. The test removes each closure root in turn.
- Ran `npm run -s gate -- test --here --base 6c90fb0 --suites test/apps/common-lisp,typecheck/apps/common-lisp --no-supersede` via tmux.

### Why

- Registering the host code map as a permanent root would leak every vector key. An allocated handle query lets the VM clean its own map.

### What worked

- Local `r1` on `be590646c7d5ec2f` passed 21 requested x64 items, 158 tests in each mode and application typechecking. All 14 heap tests passed in job `f6414a-j2`, with file durations 765.729895 ms and 1821.179559 ms. See `sources/metadata.txt`.

### What didn't work

- No failures in this step.

### What I learned

- A passive membership check distinguishes allocated handles from immediates and stale handles without independently tracing the graph.

### What was tricky to build

- The name `alive` refers to allocation membership. Garbage present before collection still returns true. The test checks both sides of this boundary explicitly.

### What warrants a second pair of eyes

- Active VM frames must independently publish their code vectors. An inactive host map alone cannot keep constants live.

### What should be done in the future

- Reproduce the same ownership transition through full VM execution in its integration ticket.

### Code review instructions

- Compare the metadata subsection in the guide with the final heap test and the `alive` table query.

### Technical details

- The query performs one map membership operation, never invokes providers, and never causes collection.

## Step 6: Explain the evidence in the project report

I prepared the Obsidian article “Collecting a Persistent Common Lisp Heap” for the coordinator to publish in the vault. It follows one pair through the arena and generalizes from the storage trace to root ownership, exact numerical conversion, weak clearing, external metadata and measured collection schedules.

### Prompt Context

**User prompt** — See step 1.

**Assistant interpretation** — Supply the coordinator with an article, a second reading and verifiable results for the shared vault commit.

**Inferred user intent** — Leave an explanation a new compiler author can use when implementing a runtime.

**Previous commit** — `9a67f59` — “feat(common-lisp): expose passive handle membership for VM metadata cleanup”.

### What I did

- Read the vault and textbook skills and the article exemplar. Wrote the draft under the ticket's `sources` for handoff, recorded a second reading in `sources/article-review.txt`, and revised terminology, math and examples.
- Sent the coordinator the article and verification references. The vault receives the permanent copy.

### Why

- The report explains the specific circumstances in which a tight arena forces repeated moves. The resource tradeoff is visible in word counts without making assumptions about elapsed time.

### What worked

- The article's example reproduces the first heap test. The exact counters and planted fault diagnostic are independently available in this ticket.

### What didn't work

- No additional failures during report preparation.

### What I learned

- The storage trace is easier to follow when it includes the actual field lookup after compaction. The revision shows the header skip explicitly.

### What was tricky to build

- The report separates host handles from generated byte addresses and distinguishes a tested VM ownership pattern from the VM implementation.

### What warrants a second pair of eyes

- The coordinator should align cross-ticket links and integration status with the final project report set.

### What should be done in the future

- The coordinator owns publication and the integrated checkpoint.

### Code review instructions

- Review the article alongside `sources/heap-evidence.txt`, `sources/metadata.txt` and `apps/common-lisp/test/heap.test.ts`.

### Technical details

- The final heap code commit is `9a67f59`. This step changes only the diary and article review record.
