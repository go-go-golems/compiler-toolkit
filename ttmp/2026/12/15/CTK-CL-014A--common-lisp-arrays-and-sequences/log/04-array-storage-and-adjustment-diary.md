---
Title: Array storage and adjustment diary
Ticket: CTK-CL-014A
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/arrays.ts
      Note: Descriptor, indexing and adjustment contracts
    - Path: repo://apps/common-lisp/src/world/heap.ts
      Note: Arena fill and checked same-kind bulk copy
    - Path: repo://apps/common-lisp/test/arrays-storage.test.ts
      Note: Collector and storage invariants
    - Path: repo://apps/common-lisp/test/arrays.test.ts
      Note: Tuple model and observable Lisp checks
    - Path: repo://ttmp/2026/12/15/CTK-CL-014A--common-lisp-arrays-and-sequences/sources/10-bulk-log.txt
      Note: |-
        Enforced final focused Gate evidence
        Focused bulk-copy checks with tuple identity evidence
    - Path: repo://ttmp/2026/12/15/CTK-CL-014A--common-lisp-arrays-and-sequences/sources/10-gc-log.txt
      Note: Final focused checks including forced relocation and inactive fields
ExternalSources: []
Summary: Heap storage, adjustable array identity, shape and displacement validation under collection.
LastUpdated: 2026-12-15T12:34:00.888287529-05:00
WhatFor: Implement the shared array protocol and qualify bounds and adjustment.
WhenToUse: Review CTK-CL-014A storage and operator contracts.
---

# Array storage and adjustment diary

## Step 1 — Fix the physical and logical interface before introducing a new layout

I read the implementation revision e8df641 and checked the heap, unit graph, primitive registration and existing references against it. Array storage and sequence operations now have an agreed interface so both implementations can proceed independently.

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

**Assistant interpretation** Implement CTK-CL-014A array objects, Lisp constructors, accessors, setters, adjustment, fill pointers and stack operations on the existing collector.

**Inferred user intent** Add production semantics to the live Common Lisp compiler while retaining one composable representation with independently verifiable behavior.

### What I did

- Compared the [entry guide](../design-doc/) with heap.ts, unit.ts, keywords.ts, list.ts, types.ts, primitives.ts, place-primitives.ts and strings.ts. Reviewed [MAKE-ARRAY](https://www.lispworks.com/documentation/HyperSpec/Body/f_mk_ar.htm), [ADJUST-ARRAY](https://www.lispworks.com/documentation/HyperSpec/Body/f_adjust.htm), [VECTOR-PUSH](https://www.lispworks.com/documentation/HyperSpec/Body/f_vec_ps.htm), [VECTOR-POP](https://www.lispworks.com/documentation/HyperSpec/Body/f_vec_po.htm) and [FILL-POINTER](https://www.lispworks.com/documentation/HyperSpec/Body/f_fill_p.htm).
- Confirmed contracts for arrayInfo, rowMajorRef, rowMajorSet, makeArray, checkElement, arrayDimension and setFillPointer with sequence and registration implementers.
- Requested integerValue and integer classification in bounds.ts to avoid a cycle through integers.ts, strings.ts and arrays.ts.

### Why

The closed string implementation has a proven length ceiling. The live heap already fills directly in the arena and explicitly traces tagged fields. Generalizing that path avoids a second temporary equal to the array size, and a distinct traced descriptor allows the unit loader to distinguish data from a nominal class record.

### What worked

The entry [host and SBCL probe](../sources/array-reference.txt) on tree 2c9d73b0c4f34f23 confirmed tagged BigInt64Array fill identity and twelve reference observations. The previous heap tests already exercise stress collection and direct simple vector fields.

### What didn't work

No failures in this phase. A direct import of the integer module would have brought the future logical string implementation back into its own imports.

### What I learned

A displaced array must remember the immediate target. Changing the target's storage does not change the identity observed by ARRAY-DISPLACEMENT. The old array's fill pointer survives NIL in ADJUST-ARRAY. Supplying a non-NIL fill pointer on adjustment of an array lacking one signals an error.

### What was tricky to build

Initialization type and storage type have distinct uses. Check requested element types on supplied initial items. Physical writes validate only the upgraded specialization. Inactive vector elements are outside the sequence prefix but remain reachable through the array and collector.

### What warrants a second pair of eyes

Check rank-zero shape handling, the NIL element type, preallocation bounds, descriptor tracing and displacement through an adjusted target.

### What should be done in the future

Implement and verify the shared storage layer first. Then exercise the complete operator family with generated shapes, compiler tests and forced collections.

### Code review instructions

Start in heap.ts at layouts and make. Then review arrays.ts and the array tests. All execution uses Gate with baseline 7964fd9.

### Technical details

After the header, the descriptor stores a target, element code, flags, relative displacement offset, fill pointer or NIL and one fixnum per axis. All fields are Lisp words. The owner of private storage is the descriptor itself.

## Step 2 — Implement direct allocation and traced array descriptors

I generalized the bounded string fill path and introduced a traced array kind. I built the row-major API, constructors, adjustment logic, predicates and Lisp operation registrations around it. This first validation milestone exercises the storage operations directly, including collection at every allocation.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Keep existing direct vectors and express all remaining array layouts by a single traced descriptor.

**Inferred user intent** Obtain a data model shared by ordinary arrays, sequences, strings, compiled files, the type system and the collector.

### What I did

- Extended heap.ts with array, a firstStrong index of zero, storageLengthLimit and filled. Pending initial values now survive collection without a large temporary.
- Implemented arrays.ts metadata, logical access, shape validation, nested contents, displacement checks, coordinate retention, stack operations and registration. Added heaps with stress and verification enabled in arrays-storage.test.ts.
- Added [10-array-storage.mjs](../scripts/10-array-storage.mjs) and [70-array-storage.ts](../gate/70-array-storage.ts) for focused Gate experiments.

### Why

Retaining a logical target through the traced graph preserves storage sharing across adjustment. Following the current target chain just before each access avoids stale references to private storage. Direct arena fill makes an over-budget request fail before materializing a host-sized array.

### What worked

- The [probe](../sources/10-probe.txt) passed on tree 5a7116f86d8874a5. Its [job log](../sources/10-probe-log.txt) verifies bounded fill and the xorshift32 sequence used by the later tuple model. The SBCL observations distinguish retained fill pointers, adjustment of a displaced target, intersection copying and shape bounds.
- The first [storage run](../sources/10-storage.txt) passed on tree 11cd3a0d28b256ac. The [job log](../sources/10-storage-log.txt) shows 19 tests per mode with no failures. Five focused cases exercise the new layout and the remaining cases are the existing heap suite.

### What didn't work

No failures in the focused storage run. I found a static counterexample to a naive numeric product of decoded dimensions. A sufficiently large prefix can overflow to infinity even when the last dimension is zero. Multiplying that prefix by zero gives NaN in JavaScript. The metadata decoder explicitly resets at a zero axis and the constructor checks the exact bigint product.

### What I learned

A descriptor of an array specialized to NIL need not own even one physical element. Its shape, including the maximum representable vector dimension, fits in the ordinary descriptor. Access to any of those indices signals an error.

### What was tricky to build

Under forced collection the initial item for a general vector may be reachable only through the allocator's input at the time it checks capacity. Heap.make places exactly that item on the collector's temporary root list. The descriptor constructor keeps completed private storage alive when validating nested contents. Once linked, the collector follows both immediate displacement targets and inactive vector slots.

### What warrants a second pair of eyes

Review coordinate retention and typed setter errors with the final registry and the compiler's SETF expansion. The direct storage tests at this checkpoint do not exercise the VM.

### What should be done in the future

Run generated shape checks against an independent tuple model. Confirm the observed SBCL packet cases through Session once registration is integrated.

### Code review instructions

Run the following in tmux and wait for the verdict before removing the link. The same invocation produced the probe and the storage checks at their respective trees.

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014A--common-lisp-arrays-and-sequences/gate/70-array-storage.ts
npm run -s gate -- test --here --base 7964fd9 --no-supersede --suites cl/array-storage
npm run -s gate -- unlink 70-array-storage.ts
```

### Technical details

An array's total size is independent of its active vector length. Rank zero has total size one. A zero dimension makes the total zero regardless of other dimensions. Retaining an intersection during adjustment uses each shape's strides. The original descriptor is updated only for an adjustable input.

## Step 3 — Check adjustment against independent coordinate identities

I introduced a model keyed by whole coordinate tuples and compared the primitive results with it under collection before every allocation. The first combined run caught a test harness lifetime error in a separate bounds test. I repaired the caller's roots and enabled the same stress mode for every direct primitive fixture.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Demonstrate correct adjustment, observable Lisp packets and compiler integration beyond isolated storage.

**Inferred user intent** Provide a reproducible qualification workload and expose incorrect shape, aliasing, evaluation order and lifetime assumptions.

**Commit (code)** 2747378 — Implement traced Common Lisp arrays, displaced views and shape-preserving adjustment.

### What I did

- Added arrays.test.ts. Its model starts with the Cartesian product of zero through three for each axis of ranks zero through three. The cases include no axes, an empty axis, unit extent and two distinct larger extents. Three axes exercise two stride changes. Each source shape runs once with an adjustable descriptor and once without it. xorshift32 with seed 330 chooses the new extents and stored identities. The model takes its expected value by tuple lookup, independently of either implementation stride.
- Exercised a chain through adjustment, detachment, retargeting with and without a supplied offset and attempted cycles. Added direct shape, specialization and stack checks, compiled SETF evaluation under forced collection, and scalar string access beyond the active prefix.
- Added five SBCL packet comparisons to the ticket script. The matrix case now returns each cell separately, isolating storage from the printed array syntax.

### Why

A dimension product establishes total capacity but says nothing about which coordinates are retained. The model checks both storage order and each retained or initialized value. Preserving the nonadjustable source is checked independently.

### What worked

The [corrected run](../sources/10-roots.txt) on tree bdfe2797e670cb66 passed both cl/array-storage and typecheck/apps/common-lisp. The [enforced log](../sources/10-roots-log.txt) contains 25 tests per checks mode, including 14 existing heap tests. In each mode the model checked 170 transitions, 518 original writes and 482 destination reads. All five additional reference packets matched SBCL.

### What didn't work

The command below on tree dcf50df2dcd2d152 passed the app typecheck but failed the rank/axis test. The [job log](../sources/10-combined-log.txt) reports `AssertionError [ERR_ASSERTION]: The input did not match the regular expression /bounds/. Input:` followed by `'Error: unknown heap handle'` at arrays.test.ts:137. The stale word was the test's own array. Constructing the preceding type condition allocated a list. The test held the array only in a JavaScript local and had never registered it with the collector.

```sh
npm run -s gate -- test --here --base 7964fd9 --no-supersede --suites cl/array-storage,typecheck/apps/common-lisp
```

I changed the direct fixture to root each input packet, rooted the dimensions and array across calls and held the first of two nested strings while constructing the second. The same command then passed with stricter collection in all direct tests.

### What I learned

Collection can be triggered by construction of an expected-type list even on a failed index check. A direct caller must model both argument ownership and the lifetime of results across subsequent calls.

### What was tricky to build

The seed alone is insufficient to identify a failing transition without its position in the generator. Every tuple assertion includes the old shape, new shape and adjustability flag. The aggregate counts are in Gate diagnostics, separate from the five differential packets.

### What warrants a second pair of eyes

Review zero-size transitions, descriptor and source identity after adjustments, and earlier borrowed handles surviving later condition construction.

### What should be done in the future

Audit the allocation cost of resolving a view on repeated reads and retaining a whole row during adjustment. Keep the model unchanged when comparing implementations. The coordinator owns measurements on uu.

### Code review instructions

Read arrays.test.ts at tuples, the seeded adjustment test and the independent Session tests. Replay the command above with the scoped configuration from Step 2.

### Technical details

The direct checks use primitives(w), just as ordinary host registration does. Session.compile and Session.load additionally check multiple subscripts, rank zero, SETF temporaries and shared initial values in a fresh world.

## Step 4 — Remove per-descriptor shape allocation from the access loop

After the coordinator captured the baseline timing tree, I separated detached inspection from a single access. A row-major read checks the bounds along the current chain without allocating an ArrayInfo or dimensions list at each descriptor.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Preserve one metadata contract while reducing unnecessary work for individual accesses.

**Inferred user intent** Measure a concrete implementation alternative without weakening bounds or changing array identity.

**Commit (code)** ddf63f0 — Check array adjustment against a seeded coordinate model and SBCL observations.

### What I did

- Added descriptorSize(h,x,dimensions?). ArrayInfo passes its output array. Direct access requests only the product and can stop at the first zero.
- Switched to index from bounds.ts, shared with sequences. Added leading and trailing zero-axis regressions with 254 large neighboring extents.

### Why

The old path computed specialization, fill pointer, flags and shape for every descriptor of every access. The logical bound, immediate relative offset and next target suffice.

### What worked

Static inspection shows the access loop no longer constructs detached metadata. The coordinator captured timing tree 6ae54bdb2fbc745e before this change. Comparative evidence and final validation are pending.

### What didn't work

No new failure. The existing zero-after-overflow case forbids naive multiplication of every axis.

### What I learned

Access may stop at the first zero axis. Inspection must still report every remaining dimension. Both policies use the same descriptor reader.

### What was tricky to build

The NIL specialization has no backing vector. Access recognizes the terminal NIL target only after checking the current array's bound. Displaced chains still report their original immediate targets to callers.

### What warrants a second pair of eyes

Review the two modes of descriptorSize and their treatment of zero axes near the rank limit.

### What should be done in the future

Separate row retention into a checked bulk copy and run the unchanged tuple model.

### Code review instructions

Compare arrayInfo and access with 2747378. Repeat the Step 3 suite after the next milestone.

### Technical details

The pure logical operation keeps only handles and a numeric offset. No arena pointer survives an allocation.

## Step 5 — Retain contiguous last-axis spans through the heap

I replaced repeated element-by-element reads during adjustment with one resolution of the source displacement chain and one checked copy for each surviving final-axis span. The same tuple workload passed under stress. The accompanying storage tests cover direct bounds, overlap, offsets, Unicode scalars and reinitialization after detachment.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Improve adjustment work separately from read costs while preserving the same array API and element semantics.

**Inferred user intent** Compare implementation choices with reproducible workload identities and qualify actual language behavior separately from timing.

**Commit (code)** a05d2e1 — Resolve row-major bounds without allocating detached shape metadata.

### What I did

- Added Heap.copyStorage, which validates direct matching leaf kinds and source and destination spans before using the arena's existing copyWithin operation.
- Changed retain to follow a chain once and copy overlapping coordinate ranges by last-axis span. Rank zero copies one item. Zero-size intersections exit before traversing any axis.
- Added a chain of two displaced character arrays over a string. Adjustment from two rows of three to three rows of two preserves the first two items of each old row. A second adjustment replaces every value with fresh initial contents.

### Why

Retention runs without Lisp callbacks or allocations after creating its target. It can use the source's logical handle and offset for the whole operation. The heap alone knows physical arena locations, so its existing copy primitive can move the contents without exposing raw addresses to array users.

### What worked

[Gate tree 4891ec3f743f59a7](../sources/10-bulk.txt) passed the application typecheck and focused storage suite. Its [job log](../sources/10-bulk-log.txt) shows 27 passing tests per mode, the unchanged 170 tuple transitions, 518 writes and 482 reads, and five matching SBCL packets. The collector continues tracing all physical general-array slots.

### What didn't work

No failures on the optimized tree. Timings printed by ordinary tests are not performance evidence.

### What I learned

The direct copy needs an accumulated logical offset. Copying only from the intermediate view's offset would read the wrong initial characters in the two-target regression. The terminal heap operation enforces bounds for both leaves.

### What was tricky to build

Source and destination strides differ on every axis whose dimension changed. The recursive prefix traversal carries a separate index for each shape. Only the final contiguous span of the smaller width can be copied as a block.

### What warrants a second pair of eyes

Review the allocation-free copy interval, including callers that previously held an adjustable array only through displacement. The implementation assumes the guide's valid input domain, in which adjustment of a target preserves the bounds of remaining dependent views.

### What should be done in the future

The coordinator will compare the two isolated changes with the baseline using the scheduled uu timing job and check the full integrated application on both hosts.

### Code review instructions

Inspect heap.ts at copyStorage and arrays.ts at retain. The combined command from Step 3 exercises both new regressions with the tuple model and previously registered operators.

### Technical details

The arena's earlier compaction use already established overlapping copyWithin behavior. The new entry point restricts copying to vector, string and bit-vector storage and keeps headers, closure records and descriptor contents out of this route.

## Step 6 — Force relocation and verify release of old inactive references

I strengthened the storage tests so relocation is measured directly by the heap's moved-word counter. I also checked that shrinking an adjustable array can retain a self-reference and one inactive item while releasing another inactive item that was removed from the physical shape. These changes affect verification only.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Verify the collector and array retention contract after the optimized implementation.

**Inferred user intent** Ensure successful tests actually exercise the lifetime transition under discussion.

**Commit (code)** 3b8ca2c — Copy retained array rows through checked same-kind heap storage.

### What I did

- Allocated a temporary prefix before the leaves used for the copy test, released its root and checked that collection increased movedWords.
- Stored a self-reference and two conses in slots of a vector with fill pointer zero. Checked the dropped cons became unreachable and the retained cons stayed accessible after shrink, collection and a later adjustment using fill pointer T.
- Reviewed the first differential results with the registration agent. The initial unresolved array rows concern shared setup and NTH-VALUE. The final corpus classification belongs to the ticket's consolidated report.

### Why

A collection alone does not guarantee movement. A copy through unchanged addresses would fail to exercise relocation. The self-reference forces the retained graph to include the adjustable descriptor itself.

### What worked

The [focused Gate run](../sources/10-gc.txt) on tree fb653da4d72dbd57 passed the app typecheck and both checks modes. The [log](../sources/10-gc-log.txt) shows 28 passing tests per mode and all five SBCL packets matched. The tuple counts remained unchanged. The temporary 70-array-storage link was removed.

### What didn't work

No new failure. The earlier test called collect but all objects remained live, so the relocation precondition needed an explicit assertion.

### What I learned

The movedWords delta supplies an independent witness of compaction before copying. The test's separate alive checks distinguish preserving reachable aliases from retaining every old backing object.

### What was tricky to build

The direct test must release its temporary roots between primitive calls. Holding every argument in a permanent set would keep the dropped cons alive even if the array no longer referenced it.

### What warrants a second pair of eyes

Check the temporary roots in the direct fixture and compare them with the machine's argument lifetime at actual Lisp calls.

### What should be done in the future

Integrate any concrete remaining ANSI mismatches. The coordinator owns the timing results, full application verdict and final publication.

### Code review instructions

Replay the Step 3 Gate invocation. Inspect the two final stress cases in arrays.test.ts and arrays-storage.test.ts with the bulk-copy commit.

### Technical details

The collector owns movement and reference retirement. The logical array operations use only current handles, so no field address is cached across either adjustment or collection.
