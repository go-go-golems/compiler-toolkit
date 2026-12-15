---
Title: Structure layout and constructor implementation diary
Ticket: CTK-CL-014D
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Implement nominal and sequence-backed structures and prove compilation, printing and identity under collection."
LastUpdated: 2026-12-15T15:05:08.682089507-05:00
WhatFor: "Explain how declarations produce runtime layouts, closures, functions and literal references."
WhenToUse: "When reviewing structure tests, generated functions or adoption of structure identities in CLOS."
---

# Structure layout and constructor implementation diary

## Step 1 — Check constructor semantics against the existing compiler

The review began on completed CL-014C and the implementation follows the revised guide uploaded at `2a9c0c6`. A structure definition produces a type, a layout, code and sometimes a literal accepted by a later reader. The experiment separates those observations.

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

**Assistant interpretation** Implement the DEFSTRUCT portion of the revised library ticket. The coordinator owns integration, the pinned archive comparison, complete checkpoint, measurement and publishing.

**Inferred user intent** Supply structures a program can use with ordinary compilation, mixed representations, GC and a fresh destination for compiled files.

### What I did

- Audited `Session.process`, `UnitBuilder.capture`, `Types`, `Printer.emit` and the resolver's ordinary lambda lists. Consulted [DEFSTRUCT](https://www.lispworks.com/documentation/HyperSpec/Body/m_defstr.htm), [BOA](https://www.lispworks.com/documentation/HyperSpec/Body/03_df.htm), [Sharpsign S](https://www.lispworks.com/documentation/HyperSpec/Body/02_dhm.htm), [printing](https://www.lispworks.com/documentation/HyperSpec/Body/22_acl.htm) and [EQUALP](https://www.lispworks.com/documentation/HyperSpec/Body/f_equalp.htm).
- Counted 1,394 registrations under structures in the CL-006 inventory. Of these, 115 have literal original forms, split 15/28/64/8 across four files. The other 1,279 generated or unlocated entries require an audit of actual forms and definitions by the archive owner.
- Added [20-structures.mjs](../scripts/20-structures.mjs) and a Gate suite. In tmux ran `npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/gate/53-structures.ts`, `npm run -s gate -- test --here --base 6ee5053 --no-supersede --suites cl/struct`, then `npm run -s gate -- unlink 53-structures.local.ts`. Repeat these three commands for each focused trial below.

### Why

The compiler needs the layout before loading the file. Simply running all generated DEFUN forms in the compiler would install public functions in the wrong phase. Separate the private constructor used for literals from publication of public bindings.

### What worked

Job `208cc4-j2` on tree `2a4ac01f6ab7636d` established 24 reference packets, including BOA defaults, shallow copying a subclass, inherited markers, circular literal identity, custom printers and EQUALP keys. See [20-reference.json](../sources/20-reference.json).

### What didn't work

The first SBCL probe, job `bb84f2-j2`, failed with `Unhandled SB-INT:BUG` and `Leftover args: (#<SB-C::LVAR 1 {1001A7E5B3}>)` during SB-C::EMIT-INITS for the BOA allocator. The first form used an uninitialized `&aux g` instead of `(g nil)`. Explicit NIL lets this reference compile. Keep the uninitialized case as a direct side-effect test of the VM.

### What I learned

A name in a BOA explicit key is matched by bound variable. The reference returned 9 for E when passed :OTHER 9. An inherited marker remains present when the child adds another marker after its own padding.

### What was tricky to build

A portable packet must describe or compare identities in Lisp before crossing the runtime boundary. Raw printed host structures cannot distinguish copying from sharing.

### What warrants a second pair of eyes

Verify separation of compile-time visibility and public installation, preservation of typed representation and GC safety across reader callbacks.

### What should be done in the future

Implement and exercise declaration lowering, storage, field protocols and graph traversal, then add compiled literals after the load-time work.

### Code review instructions

Inspect the paired forms in source order. Their definitions deliberately feed later forms in one Lisp image.

### Technical details

The implementation shares ordinary lexical lambda processing and source macro machinery. All comparison forms are hand-reviewed. The paired forms are independent of the archived ANSI case denominator.

## Step 2 — Share constructor, binding and storage operations

The initial evidence is in `530f434`. This step implemented declaration expansion and target-world registration.

### Prompt Context

**User prompt (verbatim)** (see Step 1)

**Assistant interpretation** Use the ordinary lambda compiler for keyword and by-order-of-arguments constructors. Make the same definitions work when relocated into another image.

**Inferred user intent** Make the primitive representation reusable for future class dispatch.

### What I did

- Added `structure-macros.ts`, which emits ordinary Lisp functions and private installation calls. The EVAL-WHEN form establishes metadata and a private keyword constructor before publishing public bindings. A literal can use that closure before its public name exists.
- Added `structures.ts` and a world-owned registry. The nominal record carries a name, a class identity and fields. A typed object reuses list or specialized array storage. Explicit registry roots keep names, type specs, printers, constructor and default closures live.
- Added five test groups and requested the Step 1 command with `--suites cl/struct,typecheck/apps/common-lisp` in tmux.

### Why

The ordinary lambda resolver already implements sequential defaults, supplied-p parameters, &REST and keyword argument validation. The BOA lowering only has to select the right slot variable and omitted default. Reusing the normal closure allocator avoids one permanent host procedure per generated accessor.

### What worked

The first core trial passed on tree `fecdee8b4351334a`. Job `e68251-j2` passed type checking. Job `e68251-j3` passed all five groups including stress collection, the bare &AUX case, inherited narrower slot types, markers, specialized storage and copiers. [20-core.txt](../sources/20-core.txt) records the verdict.

### What didn't work

No new failing trial in this step. The script still just collected the SBCL reference and ran the direct tests. Packet comparison requires the graph operations below.

### What I learned

A lexical definition nested in LET captures outer variables both in default closures and generated functions. Calling a default through the machine also observes current dynamic special bindings.

### What was tricky to build

A typed child's named marker must not displace the parent's fields. Sequence offsets include the complete parent width before child padding and marker. Nominal writers check the actual child slot type, even through a parent accessor.

### What warrants a second pair of eyes

The compiler generates full functions for accessors and performs parent membership checks. Review inherited read-only behavior and qualifier handling in a package different from the structure name's home.

### What should be done in the future

Exercise printer callbacks and cyclic values under collection, and compare all reference packets individually.

### Code review instructions

Follow `structureDefinition` → `Structures.install` → `CTK:MAKE-STRUCTURE`. Compare `Structures.access` with the array primitive's checked element path.

### Technical details

Neither typed representation adds its name to `Types`. The existing `Types.define` and `Types.of` already handle the nominal tag and its ancestry.

## Step 3 — Preserve nominal identity through input, output, hash keys and file relocation

Core registration landed in `e4d5d0a`. This step handles instances crossing the same boundaries as the existing Lisp data graph.

### Prompt Context

**User prompt (verbatim)** (see Step 1)

**Assistant interpretation** Preserve standard constructor invocation, shared labels, nominal equality, custom output and fresh-world loading.

**Inferred user intent** Support actual reusable libraries whose data and field accessors survive compilation.

### What I did

- Reused the session's reader invocation to apply the public or private keyword constructor. Extended label patching only over the data prefix's successors. Handled structure labels, inherited or reset printer methods, depth and reentrant printing in the active stream graph.
- Extended the work lists in `equality.ts` and `hashing.ts`. EQUALP tests matching nominal class identity and recursively compares fields. The existing hash cycle fallback is also used for structural keys.
- Added compiled-file capture of ancestry, owners, names, read-only flags, declared types and data references. The loader validates shape before allocating the instance. It checks type syntax after filling pending references, since type names may be lists.
- Reused Step 2's tmux and Gate command for both trials. Added direct phase, graph and relocation tests. The paired comparison now requires exact agreement on every result packet.

### Why

A constructor replay during loading would repeat effects and could not represent a cycle through the newly allocated instance. A target class word is available after the preceding declaration, and existing literal IDs suffice to preserve cycles.

### What worked

Job `63c68c-j3` matched the 24 SBCL packets plus the five core groups on tree `fc521a5d15864823`. Job `ccb3b9-j3` on `3bcddb4d4feb8439` matched the packets again and passed all eleven groups after adding relocation tests. Both requests passed type checking. Compare [the VM observations](../sources/20-actual.json) with [the reference](../sources/20-reference.json).

### What didn't work

No failures in these Gate trials. The negative tests rejected changed layout, parent and declared slot type, use of #S for a BOA-only constructor, and unreadable output under *PRINT-READABLY*.

### What I learned

An ordinary same-file #S forms an instance in the compilation world even when FBOUNDP reports no constructor there. The destination loads that value with a zero initializer count. Loading the same file again creates a separate literal graph.

### What was tricky to build

The reader uses a cell as a pending label. A declaration such as `(or null ring)` must check the resolved instance, since the pending cell is a private reader object. EQUALP allows equal unfoldings of cycles with different lengths, so the structural hash must omit cycle length.

### What warrants a second pair of eyes

Review graph traversal during output callbacks. The default structure printer descends through ordered data fields, while custom callbacks can write any subset of those fields.

### What should be done in the future

Audit the generated ANSI structure family independently of the literal bodies the coordinator is testing.

### Code review instructions

Trace `#1=#S(node :next #1#)` through `Reader.standardDispatch`, `finishLabels`, `UnitBuilder.capture`, the pending shell loop in `CompiledFile.instantiate` and `Printer.labels`.

### Technical details

For arrays, vectors and conses the pending offset is zero. Nominal records start two words later to preserve both their type tag and target class identity.
