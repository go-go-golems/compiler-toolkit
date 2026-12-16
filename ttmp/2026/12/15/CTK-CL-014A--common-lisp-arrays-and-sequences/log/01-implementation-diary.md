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

## Step 3 — Give every consumer the same array semantics and compile the remaining fixture forms

The first iteration expansion landed in `b89f93a`. The storage and sequence implementations arrived in `2747378` and `b488e50`. Integration in `13e2d1f` replaced the flat registrations. The reviewed upstream forms in `4f49eb3` subsequently needed two more ordinary macros.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Made Types.arrayType the common parser for allocation targets and membership. Preserved exact ranks and fixed dimensions. Added element upgrading and separated the empty type from both specializations.
- Replaced flat readers, writers and string checks throughout the live world, including condition reports, name lookup, integer parsing and bounded output. Reused the integer BOOLE operations for all eleven bit-array operators.
- Added #nA reading with a bound on label-driven expansion, iterative printing, active-length equality and array slots in compiled file graphs. Added unit tests for inactive cycles, separate loads and three linked views.
- Registered two host closure bodies once, with CONSTANTLY and COMPLEMENT captures in traced heap slots. Added CASE by binding the key once and selecting ordered EQL or MEMBER clauses. Used existing multiple-value collection and NTH for NTH-VALUE.

### Why

The first ANSI attempt matched 3,155 expressions. The SIGNALS-ERROR helper needed CASE, accounting for 485 setup misses. VECTOR-PUSH-EXTEND.23 also needed NTH-VALUE. A fixture rewrite would have skipped the compiler behavior under review.

### What worked

`13e2d1f` integrates each ordinary procedure once. The 55-test suite and typecheck passed on `bcf4283ba324aa55`. All 15 earlier SBCL packets matched immediate evaluation and a separate session loading a compiled file under forced collection on `7356da820f81c7bf`. Gate r6995 ran 149 items on `f52e95ca17cf046f` with 387 passes in each mode on each host. See `sources/array-replay.jsonl`.

### What didn't work

`npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014A--common-lisp-arrays-and-sequences/gate/69-array-integration.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 7964fd9 --no-supersede --suites cl/array-integration,typecheck/apps/common-lisp; npm run -s gate -- unlink 69-array-integration.local.ts` passed 26 tests while typechecking reported the following errors in the unfinished sequence family.

```text
src/world/sequences.ts(4,10): error TS6133: 'eql' is declared but its value is never read.
src/world/sequences.ts(5,10): error TS6133: 'fault' is declared but its value is never read.
src/world/sequences.ts(201,10): error TS6133: 'merge' is declared but its value is never read.
src/world/sequences.ts(219,9): error TS6133: 'number' is declared but its value is never read.
```

`npm run -s gate -- test --here --base 7964fd9 --no-supersede --suites test/apps/common-lisp,typecheck/apps/common-lisp` next found `Error: unknown heap handle` in `test/arrays.test.ts:137:10` in both modes instead of the expected bounds check. The test held a borrowed word across an allocating assertion. The storage diary records the fixture fix in `ddf63f0`. A complete rerun passed.

### What I learned

A collector must follow the backing store even when the printer and equality ignore it. The file builder can preserve every slot using the existing shell protocol. A human-readable literal has no way to specify spare storage or multiple views.

### What was tricky to build

The source labels in #nA are graph edges. A small occurrence tree can repeat a row until an enormous rectangular backing store is requested. Bound expansion before allocation and let the common initializer check each branch. Keep lexical CASE keys literal even when they are symbols and distinguish NIL as an empty set from (NIL) as a matching key.

### What warrants a second pair of eyes

Review the in-memory literal type and displacement ownership, the shared logical text helper and the capture lifetime in Machine.binder. Verify that no Lisp data is retained in the code table.

### What should be done in the future

Address the upstream cases with actual #P syntax in CTK-CL-014C and support arbitrary SATISFIES predicates in CTK-CL-014B. Follow the reference replay with a checkpoint on the final implementation.

### Code review instructions

Start with `arrays.ts` and `types.ts`. Read the public behavior examples in `test/array-integration.test.ts` and then trace a compiled array with a self-reference through `unit.ts`. The separate agent diaries cover storage, sequence algorithms and the original expression ledger.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014A--common-lisp-arrays-and-sequences/gate/69-array-integration.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 7964fd9 --no-supersede --suites cl/array-integration,typecheck/apps/common-lisp; npm run -s gate -- unlink 69-array-integration.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014A--common-lisp-arrays-and-sequences/gate/68-array-contract.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 7964fd9 --no-supersede --suites cl/array-reference; npm run -s gate -- unlink 68-array-contract.local.ts
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 7964fd9 --no-supersede --suites test/apps/common-lisp,typecheck/apps/common-lisp
```

## Step 4 — Measure storage resolution and eliminate repeated heap traversals

After the fixture macros in `934c3f8`, I reviewed the timing data taken on both sides of the two storage changes `a05d2e1` and `3b8ca2c`. Both timings ran on uu CPU 15. The combined treatment avoids constructing a detached metadata object per access and uses checked span copying for rows whose storage is compatible.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Used exactly 1,024 pushes, the standard minimum exclusive dimension limit, and the same number of scans to collect 1,048,576 observations in each read case. Checked identical capacities and arithmetic sums and calculated the retained elements at every growth point.
- Reused the RET3 schedule with one warm-up and two pairs in opposite orders. Saved full output, host state, Gate verdict and independent report script.
- Reworked printer repetition detection to visit one array element at a time. Added a closed-form length check and construction for zero-product shapes before repeating a huge prefix.

### Why

Fixed growth by one is permitted as an explicit extension request. Comparing it to the default measures the benefit of spare capacity. A repeated view read measures the cost retained when ownership remains observable. A rank-two array of shape (very-large 0) can consume almost no heap while requesting an unrepresentable printed string.

### What worked

Gate r6991 on `6ae54bdb2fbc745e` and r6993 on `5dc4f96293ac708a` passed with zero competing scheduled work in the timing group. Across the combined implementation change, medians fell from 492.55 to 33.24 ms for one-slot growth, 3.82 to 2.39 ms for geometric growth, 770.63 to 422.17 ms for owner reads and 2,181.17 to 988.13 ms for reads through two views. The geometric ranges overlap. Both growth schedules produced checksum 523,776 and final capacity 1,024. The retained element counts were 523,776 and 1,023.

### What didn't work

The first follow-up command `npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014A--common-lisp-arrays-and-sequences/gate/91-array-timing.ts && PATH="/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/15/CTK-CL-014A--common-lisp-arrays-and-sequences/sources tools/bench/uu.sh cl-arrays-bulk; npm run -s gate -- unlink 91-array-timing.local.ts` failed before submission with `gate: ssh to manuel@uu.local failed (exit 255): ssh: connect to host 100.126.28.113 port 22: Connection timed out`. Tailscale probes to both hosts timed out. The first automated approval check for the dashboard probe also timed out. The subsequent probe reported HTTP 000, and the earlier tunnel's pane had exited. Reopened the requested dashboard in tmux, verified HTTP 200 and both API hosts, and submitted the timing request again with a distinct label.

### What I learned

The read cases have separate, non-overlapping ranges across the two implementations. View resolution is still a material part of access time. The timing records compare the combined implementation. They do not isolate the speedup from each change.

### What was tricky to build

Commit labels with a trailing plus in the timing results identify dirty trees. Use the submitted content hashes and raw records to disambiguate. The live and active counts differ in the read cases. Only the reads themselves are in those intervals.

### What warrants a second pair of eyes

Check that the second view was retained at the end of setup, and that geometric growth really doubles positive capacities. The empty output calculation is length = 2 for the innermost empty branch followed by 1 + dimension × (child length + 1) outward.

### What should be done in the future

Reconsider the read cursor in the stream and library work. Any optimization that retains a backing address across a Lisp callback would need a lifetime guarantee.

### Code review instructions

Read scripts/03-measure.mjs, then reproduce the CSV using scripts/04-timing-report.py. Compare the array read path in `2747378` with `3b8ca2c`. Review the new large shape control in test/array-integration.test.ts.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014A--common-lisp-arrays-and-sequences/gate/91-array-timing.ts && PATH="/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/15/CTK-CL-014A--common-lisp-arrays-and-sequences/sources tools/bench/uu.sh cl-arrays-baseline; npm run -s gate -- unlink 91-array-timing.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014A--common-lisp-arrays-and-sequences/gate/91-array-timing.ts && PATH="/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/15/CTK-CL-014A--common-lisp-arrays-and-sequences/sources tools/bench/uu.sh cl-arrays-bulk-retry; npm run -s gate -- unlink 91-array-timing.local.ts
python3 ttmp/2026/12/15/CTK-CL-014A--common-lisp-arrays-and-sequences/scripts/04-timing-report.py
```

## Step 5 — Qualify the complete execution paths and publish the results

I compared the combined observations with the per-agent runs and the registered identities. After a final readtable correction I repeated the two-host application tests, uploaded the measured guide and published the article. The tests establish the documented scope. They leave 964 array or sequence registrations without a match.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Replayed the combined archive and focused probes, then ran the two-host checkpoint and reviewed the readtable representation.
- Added the missing built-in A inspection case, its test and the verified README example in `9e52217`. The archive registration ledger is `1627661`.
- Published `Projects/2026/12/15/PROJECT REPORT - CTK-CL-014A - Array identity and sequence operations in a Common Lisp compiler.md` to go-go-parc main in `95e45ac` and refreshed the ticket index and measured guide.

### Why

A dispatch form that reads properly should also appear in a readtable description. A fixture expansion can improve coverage but requires an explicit account of which code ran.

### What worked

Request r6999 passed 21 items. Request r7021 passed 166, including 391 tests per checks mode on each Lisp host and 56 per Workbench mode on uu. The sixteenth example passed local Gate. Request r7027 passed 149 items after the metadata change. The archive contributed 3,581 distinct additional observations, bringing the union to 5,756. The measured guide upload and the scoped vault push both succeeded.

### What didn't work

Readtable.describe lacked A although reading worked. I found the discrepancy by inspection. The archive runner found three #P dependencies and a reference timeout on COPY-SEQ.19. See the exact bounded reference diagnostic in `sources/30-nil-fault.txt` and Step 2 of the archive diary. No timed-out case is included in the differential count.

### What I learned

The combined request checks whether independently successful feature changes remain compatible. Iteration and name resolution also matter to storage tests, so the recorded helpers are part of the evidence.

### What was tricky to build

The archive contains 98 matches already present in earlier counts. The reviewed registrations need stable names across helper changes. Keeping the comparison ledger separate from the total prevents double counting.

### What warrants a second pair of eyes

Review comparison ordering in MERGE, the collector roots of projected keys, and the 38 helper-specialized registrations. The timing experiment bundles two changes. It cannot isolate either effect on its own.

### What should be done in the future

Revisit #P with streams in CL-014C. Re-run the original iteration helpers with LOOP in CL-014D. CL-014B must hash equal active contents consistently across representations.

### Code review instructions

Read `reference/01-reviewing-and-replaying-registered-array-and-sequence-expressions.md` and `sources/30-summary.txt`, then inspect `sources/a14-reference-all.txt`, `sources/a14-checkpoint.txt` and `sources/a14-readtable.txt`. The readtable edit and its test are in `git show 9e52217`.

### Technical details

```sh
bash ttmp/2026/12/15/CTK-CL-014A--common-lisp-arrays-and-sequences/scripts/05-replay.sh
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate checkpoint --base 7964fd9 --no-supersede
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014A--common-lisp-arrays-and-sequences/gate/68-array-contract.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 7964fd9 --no-supersede --suites cl/array-reference; npm run -s gate -- unlink 68-array-contract.local.ts
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 7964fd9 --no-supersede --suites test/apps/common-lisp,typecheck/apps/common-lisp
remarquee upload bundle ttmp/2026/12/15/CTK-CL-014A--common-lisp-arrays-and-sequences/design-doc/01-sharing-array-storage-across-displaced-views-and-sequence-operations.md --name "CTK-CL-014A Arrays and sequences - implementation and measured results" --remote-dir "/ai/2026/12/15/Compiler-Toolkit/Common-Lisp" --latex-header-file ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/03-wrapping.tex --toc-depth 2 --non-interactive
```

Trees in that order were `ca96db5030a5426a`, `5b56c31e3ebff830`, `47aa6cffb7a4689f` and `f27cd92db663b67d`. The remote scheduler reported server code `b24aba9e4bbc` and client code `f00d4eacdefd`. The server was left in place.
