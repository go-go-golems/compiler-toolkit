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
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/structure-macros.ts
      Note: Compiler lowering
    - Path: repo://apps/common-lisp/src/world/structures.ts
      Note: Nominal and typed storage
    - Path: repo://apps/common-lisp/src/world/unit.ts
      Note: Relocation and cycle handling
    - Path: repo://apps/common-lisp/test/structures.test.ts
      Note: Direct regression groups
    - Path: repo://ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/scripts/21-generated.mjs
      Note: Generated-form comparison runner
ExternalSources: []
Summary: Implement nominal and sequence-backed structures and prove compilation, printing and identity under collection.
LastUpdated: 2026-12-15T15:05:08.682089507-05:00
WhatFor: Explain how declarations produce runtime layouts, closures, functions and literal references.
WhenToUse: When reviewing structure tests, generated functions or adoption of structure identities in CLOS.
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

## Step 4 — Verify generated test provenance and repair shared operand syntax

The graph work landed as `ec571c9`. The coordinator requested a separate qualification of all 1,279 structure registrations whose bodies the historical literal-source scanner could not locate.

### Prompt Context

**User prompt (verbatim)** (see Step 1)

**Assistant interpretation** Prove each generated test's identity, body and input, measure actual packet agreement and keep reference-only results distinct.

**Inferred user intent** Treat gaps in the test harness and defects in the compiler as separate findings.

### What I did

- Read the pinned archive's `structures/structure-00.lsp` producer and all 66 invocation inputs in `structures/structures-02.lsp`. Reviewed the DEF-MACRO-TEST invocation at the end of `structures/structures-03.lsp` and its producer in `auxiliary/ansi-aux.lsp`. Checked the collector setup from CTK-CL-004 and CL-011. Saved names only, no upstream source.
- Used the unmodified registry in empty approval mode. After registration the separate [21-reference.lisp](../scripts/21-reference.lisp) driver loads an explicit pending-ID manifest, recomputes each reviewed macro expansion, checks its declaration, generated ID, circle-aware printed body and expected values against the registered test, then calls the original `ctk-observe`. The sole #. in a producer argument is restricted to the exact (ASH 1 32) expression, recognized without general EVAL. The whole source archive hash is checked by CL-011 before extraction. [21-generated.mjs](../scripts/21-generated.mjs) also checks the four file digests.
- Passed each declaration and its checks as one reader object to keep shared uninterned symbols identical. Evaluated the actual helper definitions, including SIGNALS-ERROR, PRINTABLE-P and SUBTYPEP*. Set the usual *COMPILE-TESTS* switch to NIL as in the registrar. Used the registered packets for exact comparisons with CL-011's observer.
- Added real class identity lookup to `Types`, including the [structure class hierarchy](https://www.lispworks.com/documentation/HyperSpec/Body/t_stu_cl.htm). The nominal descriptor stores the same word returned by [FIND-CLASS](https://www.lispworks.com/documentation/HyperSpec/Body/f_find_c.htm) and CLASS-OF. Type normalization maps a registered identity back to its type name. Typed representations retain sequence identity. Other class families and class-name rebinding belong to CL-015. Reused the existing string designator helper in expansion and reading.
- Extended the lazy source occurrence path to repeated reader labels and explicit proper list suffixes. Quoted cyclic data remains opaque to the compiler.

### Why

SETF and function calls on the generated forms exercise real reader graph sharing. Serializing each expression separately would break #: symbol identity in the uninterned name case. Replacing class words by symbols in the harness would bypass 176 class-dependent tests. Replacing *UNIVERSE* with a sample would change 93 inputs.

### What worked

The probe on tree `af2bd128e803e19f` in job `9ae707-j2` verified all 1,279 identities and reference packets at 67 sites. SBCL's registration step emits `caught 1 fatal ERROR condition` from its upstream load process and two warnings (NIL slot and re-registering a readtable case). Its complete registry count and all approved generated assertions passed. The successful VM trial on `97390eeb4c663d77` passed type checking, the 24 hand-written paired packets, 13 test groups and 1,186 paired generated tests in `d5efdf-j2` through `d5efdf-j4`. There were zero divergent generated observations in that final trial. The matched set includes 361 tests with ERROR in their ID, 176 involving direct class objects and 88 using LOOP over the disjointness list. Those subsets overlap.

### What didn't work

Initial VM job `cebf6b-j4` on `b22c0bcecc4a1684` returned `227 !== 0` after 959 matches. The first failure was `STRUCT-TEST-03/ERROR.3`, `structures/structures-02.lsp@2892:1799: expected list syntax`. All 227 failed in four generated families. ERROR.3 and ERROR.4 each accounted for 62. The copier tests numbered 9 and 20 accounted for 61 and 42. An occurrence of a previously read list through #n# carried the correct heap word with no syntax children. Resolving that word lazily made all 227 pass with the same source and printer configuration.

### What I learned

Tests 3 and 4, respectively 49 and 44 names, iterate over *UNIVERSE*. In the pinned `universe.lsp`, lines 425–505, this list includes implementation streams, a compiled generic function, an actual method found through three integer class specializers, and a fresh random state. The VM cannot reproduce all of those fixtures yet. Their reference packets are verified, their VM values remain null, and all 93 stay outside the paired denominator.

### What was tricky to build

The tests deliberately mix keyword names, uninterned slot names, constant symbols, dynamically special fields, package-specific accessors and typed vectors. The ordinary constructor uses fresh parameters and the BOA lowering preserves the original bindings. The two sources of names must stay distinct when the same declaration is printed with shared objects.

### What warrants a second pair of eyes

The declaration and tests are one generated group with explicit source offsets. Check that registration and expansion stay in identical order and that only the 93 universe cases are reference-only. A later class registry should extend the current `Types` mapping and add rebinding and nonstructure class semantics.

### What should be done in the future

Replay the 93 remaining bodies against the actual fixture after CL-015 and CL-017 supply their dependencies. The separate 115 literal originals are owned by the coordinator.

### Code review instructions

Start with [21-results.tsv](../sources/21-results.tsv). The fixtures column gives archive file and byte position. The detail column hashes the independently confirmed printed body. Match each case to [21-approved.txt](../scripts/21-approved.txt). Inspect the three requests [probe](../sources/21-probe.txt), [initial VM](../sources/21-vm.txt) and [final replay](../sources/21-labels.txt).

### Technical details

Ran the following commands in tmux from the repository root. The registration-only probe used just `--suites cl/struct-generated` before the VM path was added. The next two used the full command below. I restored the inventory link after the final run for the coordinator's next request and transferred unlink ownership.

```sh
npm run -s gate -- link ttmp/2026/12/13/CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites/gate/74-inventory.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/gate/53-structures.ts
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 6ee5053 --no-supersede --suites cl/struct-generated,cl/struct,typecheck/apps/common-lisp
npm run -s gate -- unlink 53-structures.local.ts
npm run -s gate -- unlink 74-inventory.local.ts
awk -f ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/scripts/21-save.awk /home/manuel/.cache/ctk-gate/gated/local-jobs/d5efdf-j4/log > ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/sources/21-results.tsv
```

## Step 5 — Qualify the four original structure files

The generated suite and shared-list repair landed in `5b2bd30`. The 115 literal registrations still needed producers for their setup code and placement in the shared harness.

### Prompt Context

**User prompt (verbatim)** (see Step 1)

**Assistant interpretation** Select all supported original forms with their exact inputs and helpers. Keep producer registrations disjoint from the literal group.

**Inferred user intent** Validate the entire chapter to the limit of the current runtime.

### What I did

Reviewed the CL-014D inert registry catalog, all four pinned files and their helpers. Added [22-originals.mjs](../scripts/22-originals.mjs). Original test code remains unchanged. The module selects definitions and applies the actual DEFSTRUCT* and SBT-SLOTS helpers. Original programs built on DEFSTRUCT-WITH-TESTS need its declaration and name-list effects. For those fixtures, projected the 66 reviewed calls to the declaration forms emitted by the macro, leaving test registration to the independent suite. The disjointness fixture uses PUSHNEW of all 41 nominal base names, including a fresh uninterned symbol. The one reviewed read-time constant from Step 4 is represented by its exact integer so this setup does not enable arbitrary evaluation.

I added a direct regression and modified BOA lowering to carry omitted slot ordinals. The [BOA rules](https://www.lispworks.com/documentation/HyperSpec/Body/03_df.htm) defer a slot type obligation if a bare &AUX variable suppresses initialization. Constructors leave the allocator's blank in those slots and a subsequent SETF checks its type.

### Why

STRUCTURE-BOA-TEST-11/1 declares an integer slot but suppresses initialization. Treating omission as an explicit NIL would produce a type error before the test could assign the integer. Typed vectors also have representation-specific blank values.

### What worked

On tree `1ee32513565ce645` the coordinator's [combined request](../sources/d14-st1.txt) passed all four suites. Jobs `5e81e7-j2` through `5e81e7-j5` cover type checking, 13 direct groups plus 24 SBCL pairs, 1,186 generated pairs and 113 original pairs. The two disjoint paired sets total 1,299 out of 1,394. The original cells are included in the coordinator's combined ledger.

### What didn't work

STRUCTURE-1-3 and STRUCTURE-1-4 require the same unavailable *UNIVERSE* fixture as 93 generated forms. All 95 remain unpaired. The initial SBCL failure in Step 1 did not prevent the upstream guarded BOA test from executing.

### What I learned

A test's textual provenance does not imply that it has no dependency on another file's generated declaration. Preserving the macro's declaration return value also preserves symbol identity in the disjointness list.

### What was tricky to build

The first 66 producers can create many additional registrations. The literal runner reproduces just the declaration effects in a fresh session per test, and the generated runner verifies the registrations separately.

### What warrants a second pair of eyes

The set of 41 base names excludes included or sequence-backed declarations. Verify that order and excluded declarations whenever updating the archive pin.

### What should be done in the future

Extend the same qualification after the full universe fixture is available.

### Code review instructions

Compare the helper names and packet columns for the literal and generated files, and the direct bare-AUX regression.

### Technical details

The coordinator ran this exact sequence in tmux.

```sh
npm run -s gate -- link ttmp/2026/12/13/CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites/gate/74-inventory.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/gate/61-library-ansi.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/gate/53-structures.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 6ee5053 --no-supersede --suites cl/ansi-more,cl/struct,cl/struct-generated,typecheck/apps/common-lisp; npm run -s gate -- unlink 53-structures.local.ts; npm run -s gate -- unlink 61-library-ansi.local.ts; npm run -s gate -- unlink 74-inventory.local.ts
```

## Step 6 — Recover the pinned name sets for evaluation and control tests

The original structures selector and BOA correction landed in `4c4f4a8`. The coordinator then requested fixture support in the same runner for the control cases that referenced upstream name sets.

### Prompt Context

**User prompt (verbatim)** (see Step 1)

**Assistant interpretation** Locate the exact upstream declarations of each unbound list, load its prerequisites in order, then run the original bodies. Keep checks requiring a complete macro inventory separate until the standard macro set exists.

**Inferred user intent** Tests of lexical scope must use the whole permitted domain. A smaller fixture drawn from the functions installed so far would conceal name collisions.

### What I did

Matched failures in job `50ed6c-j3` against the unchanged catalog from `b3d8e5-j2`. Read all 22 affected bodies and inspected the three source files supplied by the pinned archive. Added [23-names.mjs](../scripts/23-names.mjs) to supply declarations to the existing runner. The loader reads only reviewed spans of DEFPARAMETER forms. Dependency discovery follows references within those selected spans, and the existing helper queue evaluates the definitions in each case's fresh Session.

### Why

The upstream complement lists derive from all 978 names. The variable tests remove constants and variable names. The function tests remove functions, accessors, macros, local functions, local macros, special operators and generic functions, plus the specified exceptions. The original Lisp forms use SET-DIFFERENCE, REDUCE and UNION. Hand-computing a complement in JavaScript would remove these checks. Constructing lists from the current runtime would couple the test input to the result.

MACRO-FUNCTION.1 through .3 require every global standard macro, including WITH-ACCESSORS and WITH-SLOTS. These three are `full-implementation`. The others either check a chapter's own operations or inspect the behavior of names independently of their global function binding. FUNCTION.4 and FUNCTIONP.4 retrieve the definition of all fbound symbols including special operators and macros before filtering categories. The coordinator's `9557d67` supplies that distinction in callbacks.ts.

### What worked

All 19 active fixtures loaded on tree `593fda8266a03b03`. The 15 lexical and namespace checks matched SBCL. The four chapter checks produced actionable lists of absent definitions.

### What didn't work

The [initial control run](../sources/d14-ctrl1.txt) logged 22 name-list failures, including `eval-and-compile/eval-and-compile.lsp#EVAL-AND-COMPILE-FNS:23: unbound variable *EVAL-AND-COMPILE-FNS*`. The [second control run](../sources/d14-ctrl2.txt) exited 1, with 1,535 of 1,662 selected cases matching at this development point. Within the 19-case subset, all four discrepancies returned a nonempty list in place of NIL.

| Case | Missing definitions at f199e2-j2 |
| --- | --- |
| EVAL-AND-COMPILE-FNS | COMPILE |
| EVAL-AND-COMPILE-MACROS | LAMBDA |
| DCF-FUNS | FUNCTION-LAMBDA-EXPRESSION |
| DCF-MACROS | DEFUN DEFPARAMETER DEFVAR AND COND OR PROG1 PROG2 |

### What I learned

A name can resolve at compile time and still lack its required reflective macro binding. The archive exercises both behaviors independently.

### What was tricky to build

The tables in cl-symbol-names.lsp include expressions spanning blank lines and conditionally read forms. Fixed source ranges retain the definitions as Lisp, including the original CLISP feature test. An assertion checks declaration shape and uniqueness before evaluation.

### What warrants a second pair of eyes

When changing the archive pin, inspect the ranges before accepting another manifest. Keep the three deferred macro probes in the catalog so their activation can be reviewed during CLOS integration.

### What should be done in the future

Rerun the four chapter checks after the coordinator installs COMPILE, FUNCTION-LAMBDA-EXPRESSION and the macro bindings.

### Code review instructions

Compare the helper list on FLET.51 with the definition of *CL-NON-FUNCTION-MACRO-SPECIAL-OPERATOR-SYMBOLS*. Inspect the chapter probes for missing names. No body or expected packet changed.

### Technical details

The coordinator ran Gate with the same 74-inventory and 61-library-ansi links as Step 5. These commands reproduce the test selection and the comparison between the two logs.

```sh
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 6ee5053 --no-supersede --suites cl/ansi-control,cl/ansi-io-loop,cl/ansi-iteration
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 6ee5053 --no-supersede --suites cl/ansi-control
awk -F'\t' 'NR==FNR{if($1=="RESULT" && $7~/unbound variable \*(CL|DCF|EVAL-AND-COMPILE)-/) t[$2]=1;next} ($1=="RESULT" && $2 in t){print $2,$6,$7,substr($9,0,450)}' /home/manuel/.cache/ctk-gate/gated/local-jobs/50ed6c-j3/log /home/manuel/.cache/ctk-gate/gated/local-jobs/f199e2-j2/log
```
