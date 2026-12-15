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
RelatedFiles: []
ExternalSources: []
Summary: "Heap storage, adjustable array identity, shape and displacement validation under collection."
LastUpdated: 2026-12-15T12:34:00.888287529-05:00
WhatFor: "Implement the shared array protocol and qualify bounds and adjustment."
WhenToUse: "Review CTK-CL-014A storage and operator contracts."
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
