---
Title: Type algebra and lexical expansion diary
Ticket: CTK-CL-014B
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/condition-classes.ts
      Note: Complete instances for predicates
    - Path: repo://apps/common-lisp/src/world/type-operators.ts
      Note: Derived types and dispatch
    - Path: repo://apps/common-lisp/src/world/type-proof.ts
      Note: Containment decisions
    - Path: repo://apps/common-lisp/src/world/type-ranges.ts
      Note: Numeric boundaries
    - Path: repo://apps/common-lisp/src/world/types.ts
      Note: Normalization and condition ancestry
    - Path: repo://apps/common-lisp/test/types.test.ts
      Note: Stress and interval regressions
    - Path: repo://ttmp/2026/12/15/CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types/scripts/30-matrix.mjs
      Note: Generated proof matrix
ExternalSources: []
Summary: Implement type expansion, membership, representation-aware subtype proofs and dispatch.
LastUpdated: 2026-12-15T13:11:44.037824809-05:00
WhatFor: Record algorithm choices, Gate measurements and known limits.
WhenToUse: Read alongside the type implementation.
---

# Type algebra and lexical expansion diary

## Step 1 — Record the SBCL type reference

Implement type expansion, membership, representation-aware subtype proofs and dispatch. The implementation is based on the revised design at 983e309.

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

**Assistant interpretation** Build the type service portion of CTK-CL-014B alongside package and table changes.

**Inferred user intent** Preserve consistent semantics for interpreted operations, separately compiled forms and runtime checks with evidence for both definite and uncertain answers.

### What I did

- Inspected the activation guide, the VM callback protocol, condition classes, array upgrades and lexical destructuring.
- Read [DEFTYPE](https://www.lispworks.com/documentation/HyperSpec/Body/m_deftp.htm), [deftype lambda lists](https://www.lispworks.com/documentation/HyperSpec/Body/03_dh.htm), [TYPEP](https://www.lispworks.com/documentation/HyperSpec/Body/f_typep.htm), [SUBTYPEP](https://www.lispworks.com/documentation/HyperSpec/Body/f_subtpp.htm) and [the three type selection forms](https://www.lispworks.com/documentation/HyperSpec/Body/m_tpcase.htm).
- Registered the ticket's `cl/types` suite in `gate/66-types.ts` and ran an initial SBCL probe on 13 forms. Then added the machine-local type scope, DEFTYPE, SATISFIES and type dispatching macros. The parent agent connected `Types.enter` and `installTypes`.
- Moved TYPEP and TYPE-OF registration out of ConditionClasses and reran the suite with the first two regression tests.

### Why

The existing macro binder already handles supplied-p, nested patterns, declaration scope and the environment argument. Passing a definition kind lets the same generated binding select the DEFTYPE-specific default without a second binder. STORE-VALUE in CTYPECASE uses the place plan and retries through the existing restart stack.

### What worked

`npm run -s gate -- test --here --base df8f90a --no-supersede --suites cl/types` in tmux on tree `6bc3de7cf0d08325` produced `sources/30-probe.txt`. It confirmed omitted optional and keyword values are the symbol * and that explicit NIL stays NIL. On tree `6a7d88ad5e16835f` both new tests passed including fresh loading, redefinition, unwinding and correcting an array place exactly once. The 13 oracle rows are reference observations here. VM comparisons follow after the subtype implementation.

### What didn't work

- A first local edit request was rejected by the JavaScript parser with `SyntaxError: missing ) after argument list` due to an incorrectly quoted replacement string. No shell command ran. Replacing the nested quotes with a template string corrected the edit.
- `npm run -s gate -- test --here --base df8f90a --no-supersede --suites cl/types,typecheck/apps/common-lisp` via tmux passed cl/types but failed the app typecheck with `src/world/world.ts(297,9): error TS2722: Cannot invoke an object which is possibly 'undefined'.` Notified the package agent who owns the changed line. See `sources/30-typecheck.txt`.

### What I learned

SBCL excluded 0.1d0 from the open interval above 1/10. The stored value is 3602879701896397/36028797018963968. Its numerator times ten exceeds the denominator by two. Keep the existing mathematical comparison and explicitly check the difference.

### What was tricky to build

The type expander belongs to the symbol and can outlive the invocation that created it. The service must use the current machine each time, restoring the previous machine on a transfer. Expansion input, environment and output need roots until the consumer completes.

### What warrants a second pair of eyes

Review heap tracing across an expansion that itself calls TYPEP. The global environment is represented by NIL, while a lexical environment handle remains valid during its creating macro call.

### What should be done in the future

Implement a normalized type representation for exact subtype decisions, storage selection, coercion and condition aliases. Test generated relation matrices and the permitted uncertain families.

### Code review instructions

Read `type-operators.ts`, `pattern.ts::macroLambda` and `types.ts::enter`. Link only the 66 file, use the second command in tmux and unlink `66-types.local.ts`.

### Technical details

The type definition is an EVAL-WHEN over compile, load and execute situations. Its body installs an ordinary Lisp closure in the symbol's traced typeExpander cell and the docstring in its TYPE documentation cell. No compiler special form or environment cache is required.

## Step 2 — Normalize types and decide representation-aware containment

Membership and subtyping now consume the same temporary type tree. A type node may mention a symbol or member object held by a freshly computed DEFTYPE expansion. The normalization scope roots the expanded syntax until its observer returns. This lets a nested predicate allocate, throw or enter another TYPEP call. The controller restores the previous active machine on exit.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Decide the required named and structural relations and reserve uncertainty for the complex categories specified in the HyperSpec.

**Inferred user intent** Correctness must survive representation differences, alias redefinition and program-visible side effects.

**Commit (code)** `f019cc9` — feat(common-lisp): register scoped derived types and restartable type dispatch

### What I did

- Replaced scattered type predicates with normalized named, interval, product, array, Boolean, enumeration, predicate and signature nodes in `types.ts`.
- Added `type-ranges.ts`. It partitions real values into integers, ratios, single and double floats. An integer bound moves by one when open. A ratio excludes integer endpoints. Floating bounds are projected onto the destination format using `roundTo` and the exact rational comparison. When rounding crosses the boundary, the argument moves to the adjacent representable value.
- Added `type-proof.ts`. A subset query admits three answers. No proof runs a SATISFIES predicate. The implementation tests finite members only against a safe non-effectful type. Storage selection also uses proof so a derived bit type chooses exactly the same representation as an explicit bit type.
- Connected aliases to COERCE, condition instantiation, sequence result selection and array element upgrading. Constructors that can invoke Lisp keep inputs alive. Lambda coercion uses the existing evaluator on a FUNCTION form in the active machine.

### Why

The direct comparison of mathematical rational endpoints fails on sparse floating sets. The difference between a real interval containing an integer and the same endpoints restricted to ratios also matters. A signed or unsigned byte width may itself be a bignum. Its endpoints are stored symbolically to avoid shifting a 1 by an unbounded number of bits.

### What worked

- `npm run -s gate -- test --here --base df8f90a --no-supersede --suites cl/types,typecheck/apps/common-lisp` passed at `2f7f8eeb42f39efd` after the other contributor corrected the earlier world.ts diagnostic. The expanded suite passed at `4e18be1807e12e1e`, including six focused tests.
- The generated integer cases have 8 nondecreasing endpoint pairs over the selected inputs and 4 combinations of open and closed endpoints. The Cartesian product of the 32 specs yields 1,024 exact inclusion checks. Additional cases cover an integer width of 10²¹, one-ULP gaps around 1, the smallest subnormal boundary, user condition inheritance, broad and narrow element storage and fresh compiled loads.
- Twelve SBCL packets agree exactly. The thirteenth confirms the mixed rational and floating comparison difference described in Step 1. The driver asserts the exact arithmetic answer for that program and logs both packets.

### What didn't work

The independent SBCL packet for `(typep 0.1d0 '(real (1/10) *))` gave NIL, while the VM gave T. No test failed. The agreement count excludes that packet. Earlier direct storage logic for AND would have lost the disjointness of character and bit unless the proof detected an empty intersection. Preserved that check before requesting the expanded suite.

### What I learned

A type expander invoked via TYPEP in a macro needs the caller's exact environment handle. The test defines a local macro and asks a derived type for its presence through MACRO-FUNCTION. The same type selects INTEGER with the supplied environment and CHARACTER in the null lexical environment.

### What was tricky to build

At an exact power of two, the neighboring floating-point number closer to zero normally uses half the spacing of the next higher binade. At the subnormal transition that spacing stays fixed. The implementation uses the format's significand size and minimum exponent from `real.ts` for both cases. It never evaluates an arbitrary predicate for a subtype witness.

### What warrants a second pair of eyes

Inspect the disjointness and uncertainty rules around user conditions and predicates. Array result types compare upgraded element storage rather than nominal inheritance. An array of bit elements is not a general T vector even when each of its elements belongs to T.

### What should be done in the future

Check generated matrices across nominal and structural families, the upstream type rows, and type-of membership round trips for runtime services.

### Code review instructions

Start with `types.ts::parse`, `type-proof.ts::subset` and `type-ranges.ts::ranges`. Trace the inputs from `test/types.test.ts` and compare `sources/30-relations.txt`. Use the command under What worked with the ticket link active.

### Technical details

The type classification is private to the world. A scoped query may allocate normalized host nodes and root Lisp expansion forms. No normalized node outlives the query. See [TYPE-OF](https://www.lispworks.com/documentation/HyperSpec/Body/f_tp_of.htm), [UPGRADED-ARRAY-ELEMENT-TYPE](https://www.lispworks.com/documentation/HyperSpec/Body/f_upgr_1.htm), [UPGRADED-COMPLEX-PART-TYPE](https://www.lispworks.com/documentation/HyperSpec/Body/f_upgrad.htm) and [COERCE](https://www.lispworks.com/documentation/HyperSpec/Body/f_coerce.htm).

## Step 3 — Discriminate string families and exercise the subtype relation

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Check the relation across constructor combinations and investigate contradictions from independent ANSI tests.

**Inferred user intent** Make the representation choice explicit, compare with the external suite and correct every affected consumer.

**Commit (code)** `130c722` added representation-aware normalization and proof. `5a597c1` separated recognition of string families from construction and added tests for type-of and compiled closures.

### What I did

- Added `scripts/30-matrix.mjs`, executed from `scripts/30-types.mjs`. It builds a table for 102 mandatory and 15 restricted types, checks every mandatory pair for a definite answer, looks for counterexamples to positive answers among 51 live objects and composes every pair of positive edges. A SATISFIES predicate signals an error if the proof attempts to execute it.
- Investigated the coordinator's first differential run in `sources/40-first-summary.txt`. The types-and-classes partition had 415 matches, 15 disagreements and one missing binding. Nine failures used the unavailable TAC-3 class fixture. The six STRING and SIMPLE-STRING discrepancies were real.
- Updated `arrays.ts` and the type service to share `stringElements` and `isStringElement`. Array types carry a set of possible storage classes. Construction uses the first class. The parent and other agent are coordinating string I/O, equality and hashing.
- Added direct tests for type-of round trips, physical capacity, strings of element type NIL and implicit compiled function identity.

### Why

A rank-one NIL array has an element type that is a subtype of CHARACTER. It is a string under discrimination. The operation creating a STRING uses CHARACTER storage. BASE-STRING specifically names VECTOR of BASE-CHAR and this implementation identifies BASE-CHAR with CHARACTER. A NIL vector therefore belongs to STRING without belonging to BASE-STRING. BIT-VECTOR still requires BIT storage.

### What worked

Ran `npm run -s gate -- test --here --base df8f90a --no-supersede --suites cl/types,typecheck/apps/common-lisp` in tmux with the ticket's 66 link. The initial matrix passed on `5c7889c50fbd7111`. The corrected string run passed on `326cacaa2866ca2e`, job `865871-j3`, including typecheck and all eight focused application tests. Of 13,689 pairs, 1,681 yielded yes, 10,324 no, and 1,684 unknown. All 10,404 mandatory pairs were definite. The 16,235 composed positive chains had no definite negative endpoint. The arithmetic discrepancy from Step 1 was unchanged.

### What didn't work

The same command on `42eaf331cfb7ccf0`, job `9d28c5-j3`, failed with `AssertionError [ERR_ASSERTION]: simple-string`. The previous test expected `[ 'T', 'T' ]` for `(subtypep 'simple-string '(simple-array character 1))`. The revised answer `[ 'NIL', 'T' ]` reflects the NIL vector counterexample. I updated this expectation and tested both directions and explicit lengths. See `sources/30-string.txt` and `sources/30-string-fixed.txt`.

### What I learned

Three checks serve different purposes. A transitive closure check can detect inconsistent negative decisions. A membership witness can disprove a positive answer. The ANSI differential can reveal an incorrect rule shared by both membership and proof.

### What was tricky to build

The representation must retain the difference between an absent constraint, a singleton storage class, and a family of admissible storage classes. Reusing the same selection order for allocation keeps string results writable. It also preserves the information needed by SUBTYPEP and TYPEP.

### What warrants a second pair of eyes

Review predicate agreement on NIL vectors with a nonzero declared length and zero active elements. There is no valid element of type NIL. Classification must avoid reading any element.

### What should be done in the future

Rerun the integrated upstream partition after sibling changes. Track TAC-3 in the CLOS milestone.

### Code review instructions

Compare `sources/30-matrix.txt` and `sources/30-string-fixed.txt`. Trace `Types.arraySpec`, `arraySubset` and `sequences.ts::resultKind`. Link `gate/66-types.ts` before the command above and unlink `66-types.local.ts` after the verdict.

### Technical details

[STRING](https://www.lispworks.com/documentation/HyperSpec/Body/t_string.htm) and [SIMPLE-STRING](https://www.lispworks.com/documentation/HyperSpec/Body/t_smp_st.htm) distinguish construction and discrimination. [BASE-STRING](https://www.lispworks.com/documentation/HyperSpec/Body/t_base_s.htm) and [BIT-VECTOR](https://www.lispworks.com/documentation/HyperSpec/Body/t_bt_vec.htm) refer to specific array element types. The [BASE-CHAR](https://www.lispworks.com/documentation/HyperSpec/Body/t_base_c.htm) choice remains unchanged.

## Step 4 — Recheck complex parts and condition predicates against concrete objects

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Audit what a negative proof actually establishes. Check that a predicate always receives a live initialized argument.

**Inferred user intent** Preserve Lisp-visible behavior through allocation, user callbacks and slot construction. Identify cases where the reference does not implement the desired behavior.

**Commits** `c612a13` stored the first matrix experiment. `d32557e` guarded negative complex proofs and extended the matrix. `efae5a5` deferred condition predicates until the slots were initialized.

### What I did

- Added complex part restrictions containing integer zero, plus package, readtable and hash table objects and a DEFTYPE docstring round trip on a freshly loaded world. Extended the generated type table to 119 expressions and 54 witness values.
- Inspected the condition creation path. The previous selector allocated a candidate record with only its name. A SATISFIES predicate that asked for the slot identifying the failure saw an unbound slot. I reproduced this with an initialized class and a separate reference check on the same predicate.
- Replaced the synthetic record with a proof on the class name. Prefer the first class provably satisfying the request. Otherwise choose the first undecidable candidate, initialize it once, root it, and check its membership. The test retains the argument and compares its identity with the returned condition. A failing predicate leaves the actual condition available via TYPE-ERROR-DATUM.
- Reran `npm run -s gate -- test --here --base df8f90a --no-supersede --suites cl/types,typecheck/apps/common-lisp` in tmux for each experiment below. Removed `66-types.local.ts` after the final run.

### Why

A complex can have two rational components only when its imaginary part is nonzero. `(or (eql 0) single-float)` contains an exact zero, but it cannot yield an additional rational complex. Negative proofs that use only part-level witnesses can be wrong. Numeric bands already eliminate this case. The restricted expression now produces uncertainty when the negative inference would depend on inhabitation.

The condition constructor cannot safely run a user predicate on a fabricated record. In particular, evaluating initializers of every candidate would introduce side effects when another named candidate is already provably valid.

### What worked

The expanded matrix and typecheck passed on `a281df70d35b323a`, job `eccaa6-j3`. Final Gate tree `75624323e6bfdae7`, job `ae2691-j3`, passed typecheck and nine focused tests. The matrix had 14,161 pairs, with 1,709 yes, 10,514 no and 1,938 unknown. Every mandatory pair was definite. There were 16,500 composed positive chains. The final SBCL comparison had 13 exact matches out of 15. Both implementations accepted testing an already initialized condition for the compound type.

### What didn't work

- On `4df3c6dce4269a49`, job `8f3dd2-j3`, the test reader reported `Error: types.lisp:679: missing )`. I closed the new MAKE-HASH-TABLE expression and the surrounding forms correctly before rerunning.
- On `0b1a756fe571c2c5`, job `b44365-j3`, the condition experiment reported `AssertionError [ERR_ASSERTION]: Expected values to be strictly equal`. The VM returned `(UNBOUND-SLOT)` and SBCL returned `(SIMPLE-TYPE-ERROR)`. The revised VM returns `(7)`, the initialized value requested. The driver asserts that result and reports the disagreement. The other disagreement concerns the rational bound in Step 1. No disagreement counts as a reference match.

### What I learned

A negative answer about an individual component does not guarantee an instance of the enclosing type using the offending value. Conversely, a predicate on an instance can require information unavailable from its class.

### What was tricky to build

When a named candidate has an undecidable membership result, another alternative might have a definite positive answer. The selector must complete that search before invoking any initializer for the uncertain candidate. The stress test checks that a WARNING alternative leaves the predicate counter unchanged.

### What warrants a second pair of eyes

The constructor searches named candidates in the given AND and OR expression. When all remaining choices require predicates it tries the first and checks the initialized record. It does not try to construct further candidates after a rejecting predicate. More general search would need a policy for repeated constructor side effects.

### What should be done in the future

Revisit candidate selection with class objects in CTK-CL-015. Run integrated conformance and both host checkpoints under the coordinator.

### Code review instructions

Read `ConditionClasses.selectClass` and `ConditionClasses.make` in `condition-classes.ts`, then the MAKE-CONDITION stress test in `types.test.ts`. Compare `sources/30-condition.txt` with `sources/30-condition-fixed.txt`. The measured source of the complex test is `scripts/30-matrix.mjs`.

### Technical details

The [COMPLEX type](https://www.lispworks.com/documentation/HyperSpec/Body/t_comple.htm) specifies canonical rational representation. [SUBTYPEP](https://www.lispworks.com/documentation/HyperSpec/Body/f_subtpp.htm) permits an uncertain answer for a restricted part type involving OR or EQL. [MAKE-CONDITION](https://www.lispworks.com/documentation/HyperSpec/Body/f_mk_cnd.htm) specifies a subtype of CONDITION and a slot initialization list.
