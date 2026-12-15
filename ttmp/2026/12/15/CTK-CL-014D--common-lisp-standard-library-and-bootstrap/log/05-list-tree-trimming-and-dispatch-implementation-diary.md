---
Title: List tree trimming and dispatch implementation diary
Ticket: CTK-CL-014D
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/lib/lists.lisp
      Note: List suffixes, tail membership, copying and mutation
    - Path: repo://apps/common-lisp/lib/trees.lisp
      Note: Occurrence traversal and replacement protocol
    - Path: repo://apps/common-lisp/src/world/list-sets.ts
      Note: Leaf comparison and GC roots
    - Path: repo://apps/common-lisp/src/world/pattern.ts
      Note: Runtime destructuring shape conditions
    - Path: repo://apps/common-lisp/src/world/places.ts
      Note: Generalized assignment and DEFSETF forwarding
    - Path: repo://apps/common-lisp/src/world/strings.ts
      Note: Directional scalar trimming
    - Path: repo://apps/common-lisp/src/world/type-operators.ts
      Note: Shared dispatch and correctable place expansion
    - Path: repo://apps/common-lisp/test/library-lists.test.ts
      Note: Installed behavior and deep stress tests
    - Path: repo://apps/common-lisp/test/places.test.ts
      Note: Result, reflection and documentation regressions
    - Path: repo://ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/scripts/30-library.mjs
      Note: Direct linking and SBCL differential comparison
    - Path: repo://ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/scripts/31-cons.mjs
      Note: Original cons and strings chapter fixtures
    - Path: repo://ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/scripts/32-places.mjs
      Note: Reviewed assignment and writer declaration loading
ExternalSources: []
Summary: Implement ordinary list and tree algorithms, text trimming and key dispatch.
LastUpdated: 2026-12-15T15:05:19.444473699-05:00
WhatFor: ""
WhenToUse: ""
---

# List tree trimming and dispatch implementation diary

## Step 1 — Establish the list contract and measure stack depth

I audited the list owners, the phase boundaries and missing cells before changing code. The initial guide had already been revised and uploaded at 2a9c0c6. I measured the behavior of supplied tests, dotted tails and deep recursion to choose representations for the implementation.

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

**Assistant interpretation** Complete the missing ordinary library functions and key dispatch using the existing compiler, selection and generalized-place services.

**Inferred user intent** Make the bootstrap demonstrate the ordinary language and validate its ability to express substantial programs.

### What I did

- Reviewed lists, selection, ordinary and type dispatch, machine bindings, and the previous archive inventory. The cons family has 1,882 registrations, 1,638 identified originals and 343 originals in files concerning the missing or partial list/tree operations.
- Linked gate/54-list-library.ts inside tmux, ran `npm run -s gate -- test --here --base 6ee5053 --no-supersede --suites cl/list-library-probe`, then unlinked that file.
- Moved TREE-EQUAL into list-sets.ts beside other operations with user predicates. It walks matching shapes and passes leaves to the shared comparison service. Added a callback test including non-local exit.

### Why

EQUAL can return immediately when two words are identical. TREE-EQUAL with a user predicate must compare identical leaves and repeated occurrences. Its dedicated worklist also avoids recursion and keeps pending words in the VM's root set while callbacks run.

### What worked

The [verdict](../sources/30-probe.txt) on b5114bc9170a914c and [job log](../sources/30-probe-log.txt) show that an inherited function name is installed correctly by DEFUN, including in a relocated unit using a supplied-p argument. SBCL produced (C (A B . C) (A B . C)) for LAST, BUTLAST and NBUTLAST with count zero on a dotted list. SUBLIS on 3 with ((2 . HIT)) and < produced 3, consistent with the test direction in upstream cons/sublis.lsp.

### What didn't work

The same probe intentionally exhausted direct recursion on a skewed object tree. At depth 65536 the log records `Maximum call stack size exceeded` under Gate's Node stack setting. This is the depth of the first failing doubling step, not an exact stack limit. No acceptance test has run yet.

### What I learned

`SUBLIS` passes the projected tree node first, so ASSOC is directly reusable. The keyed selection comparison that projects both arguments would be wrong.

### What was tricky to build

Shared conses require repeated user tests. The pending stack is registered for exactly one call. A finally block releases it on ordinary return or control transfer.

### What warrants a second pair of eyes

Check that ordinary EQUAL and EQUALP retain pathname and structure semantics. No user predicate runs during those traversals.

### What should be done in the future

Compile both library modules, check full result packets and use the measured depth to exercise the explicit traversal.

### Code review instructions

Read scripts/30-library-probe.mjs, then the TREE-EQUAL branch in list-sets.ts and library-lists.test.ts.

### Technical details

References include [LAST](https://www.lispworks.com/documentation/HyperSpec/Body/f_last.htm), [BUTLAST](https://www.lispworks.com/documentation/HyperSpec/Body/f_butlas.htm), [TREE-EQUAL](https://www.lispworks.com/documentation/HyperSpec/Body/f_tree_e.htm) and [SUBLIS](https://www.lispworks.com/documentation/HyperSpec/Body/f_sublis.htm).

## Step 2 — Compile the list and tree modules through the ordinary language

Both source modules now live in the package CTK.LIBRARY. They define seventeen public functions on inherited COMMON-LISP symbols and five implementation helpers. The explicit linker check matched all 53 SBCL result packets, including tests for TREE-EQUAL from 9e87430.

### Prompt Context

See Step 1. The goal is substantive library behavior implemented in the language the project compiles.

**Commit (code)** 9e87430 — Compare TREE-EQUAL leaves through the active predicate and trace pending work.

### What I did

- Added split-tail, scan-prefix, and the nine list operations in lib/lists.lisp. The distance between two cursors determines how much to retain. NBUTLAST can cut the selected link without modifying a shorter input.
- Added rewrite-tree and eight public replacements in lib/trees.lisp. The traversal stores a pending parent while descending into the car. It saves the replacement and a NIL marker before descending into the cdr.
- Compiled both sources using the real loader. Closed the compiler session and collected its heap before instantiating the files in another session. Compared complete result packets with a separate SBCL script.

### Why

The recursive definition is shorter but runs into the call-depth problem demonstrated in Step 1. The stack encoding needs one unambiguous marker. Its other possible top value is a parent cons, so NIL suffices even when the replacement itself is NIL. A matched entry holds the new value in its cdr. ASSOC already produces this representation.

### What worked

With gate/54-list-library.ts linked, `npm run -s gate -- test --here --base 6ee5053 --no-supersede --suites cl/list-library` passed on tree fde86b955163bbe6. The [log](../sources/30-sources-log.txt) shows 12 units each for lists and trees with 98 and 63 literal records respectively. The TREE-EQUAL collection test passed. See the [verdict](../sources/30-sources.txt).

### What didn't work

No failures during this step. The earlier probe corrected two candidate assumptions about dotted tails and predicate order before coding.

### What I learned

A very large N requires no conversion to a host number. Stop advancing the leading cursor as soon as it reaches an atom.

### What was tricky to build

The destructive traversal waits until both children are available before updating the parent. Non-destructive replacement preserves an untouched parent by identity, including SUBLIS with no matches. A replacement at a matching root suppresses all recursive work in that subtree.

### What warrants a second pair of eyes

Review behavior of cuts on dotted tails at zero and at the number of conses. Distinguish comparison order in SUBST from the projection in SUBLIS. The shared worklist traverses trees by occurrence.

### What should be done in the future

Exercise the installed library under stress collection, test skewed trees and transfers, and finish trimming and key dispatch.

### Code review instructions

Follow lib/lists.lisp and lib/trees.lisp from their private helpers to the public functions. The command above runs scripts/30-library.mjs with the declared inputs.

### Technical details

The cross-product includes empty, proper and dotted lists at cut boundaries of zero, interior, exact length and beyond length, including 2^100. Equality of printed packets checks results, with separate tests for shared storage required to establish identity.

## Step 3 — Exercise the installed library and correctable dispatch

I extended the existing type-dispatch expander to accept literal keys, sharing the generalized-place plan and STORE-VALUE restart with CTYPECASE. I also implemented character-bag trimming and checked the installed Lisp modules in ordinary sessions. All 212 independent comparisons and ten focused tests passed.

### Prompt Context

See Step 1. The specific target is a composable implementation with observable effects, data sharing and clear evidence.

**Commit (code)** 5486666 — Compile list and tree operations in Lisp with explicit traversal state.

### What I did

- Used one clause normalization in type-operators.ts. A key selector contributes zero or more keys to a MEMBER test. A type clause contributes one type to OR. The failed choice receives the entire expected type and the actual datum.
- Implemented STRING-TRIM, STRING-LEFT-TRIM and STRING-RIGHT-TRIM in strings.ts. The common sequence reader handles bag displacement and fill pointers. The string view uses scalar indices even for character and symbol designators. Reused spelling from package-macros.ts in primitive registration, removing duplicate string conversion and preserving Lisp diagnostics for invalid designators.
- Added installed-session tests for the measured depth, callback effects, list and alist identity, cycle hits, type failures, trimming and case correction. Used a private KernelSession in the separate differential experiment to avoid having definitions available in a compiler or target before the tested sources are loaded.
- Added all 147 trees over NIL, 1 and 2 with at most two levels of conses. These cover both child positions and nested simultaneous replacements. Checked three trimming operations with three bags, two ECASE selections and an array-element CCASE repair against SBCL.

### Why

The place protocol already evaluates address forms once, records readers and writers and supplies STORE-VALUE to the handler. A separate CCASE implementation would duplicate the most error-prone part of CTYPECASE. The array view and existing sequence implementation already agree on active length.

### What worked

The initial [integrated run](../sources/30-integrated-log.txt) passed nine tests. The final [verdict](../sources/30-corpus.txt) on tree 669dc23ff94dd91c and [job output](../sources/30-corpus-log.txt) report 212 packet matches and ten tests with zero failures. The skewed tree at depth 65,536 survived both substitution and comparison. The correctable place logged one address computation, one read, two writes for two STORE-VALUE calls, and both values returned by the successful clause.

### What didn't work

No failures in these Gate requests. During test review I noticed that returning a mutable root twice would show the final state twice. I changed the intermediate observation to COPY-TREE so the test verifies both states independently.

### What I learned

The focused installed-session tests establish behavior that printed packet comparisons alone cannot check. They distinguish identity from a fresh equal tail, and a missing selection from the literal NIL key.

### What was tricky to build

A failed key selection must flatten list designators in the original clause order. A type selector such as (OR INTEGER STRING) must stay intact. Preserving the selector category until the test and expected type are both constructed avoids changing compound type semantics.

### What warrants a second pair of eyes

The stack test uses the regular heap so the collector does not have to trace a growing tree after each individual allocation. The other tests enable collection and verification on allocations. TAILP handles a circular input when its argument is an actual tail. The implementation assumes a finite spine for a miss. Tree substitution operates on finite trees by occurrence. This run does not qualify arbitrary cyclic graphs.

### What should be done in the future

The coordinator owns the cumulative archive comparison, both type-check modes and the two-host checkpoint. No laptop benchmark was taken.

### Code review instructions

Read the case expansion and place bindings alongside the CCASE fixture, then follow the trimming input and bag through the two views. Reproduce the final command in tmux from the repository root.

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/gate/54-list-library.ts
npm run -s gate -- test --here --base 6ee5053 --no-supersede --suites cl/list-library
npm run -s gate -- unlink 54-list-library.ts
```

### Technical details

The finite generator has three atoms and 3 × 3 depth-one cons pairs. Its depth-two domain contains 3 + (3 + 9)² = 147 trees. This gives 53 initial cases plus 147 tree packets plus 12 text and dispatch packets. The tests are independent of the cumulative ANSI registration count. See [CASE, CCASE and ECASE](https://www.lispworks.com/documentation/HyperSpec/Body/m_case_.htm), [STRING-TRIM](https://www.lispworks.com/documentation/HyperSpec/Body/f_stg_tr.htm) and the circular-input notes for [TAILP and LDIFF](https://www.lispworks.com/documentation/HyperSpec/Body/f_ldiffc.htm).

## Step 4 — Review original ANSI cons and string cases

I reviewed the two candidate chapters against the pinned archive and the inert catalog in the coordinator's Gate job b3d8e5-j2. The selection proposes 2,080 executions, including all 522 previously compared cases in these chapters. This is a static selection count. The shared replay will determine the number of successful comparisons.

### Prompt Context

See Step 1. The coordinator requested a chapter-specific selector and ordered fixture installer using the common replay protocol.

**Commit (code)** 8f32621 — Share correctable key dispatch, trim scalar strings and qualify installed list behavior.

### What I did

- Checked pending/original identity, tags, printed operators, helper mentions, raw forms, explicit package references and prior observations against the pinned sources. Examined helper dependencies and cross-checked the definitions they call.
- Added scripts/31-cons.mjs. It exports extraSources, select and setup. The shared driver owns the registry, sandbox, previous result packets and final ledger.
- Confirmed that the only direct EVAL constructs a bounded LIST-LENGTH type check from local data. The FORMAT calls report test failures. There are no selected host file operations. The generated registrations and chapter load files are outside the selected originals.
- Traced APPEND.6 to the upstream minimum of 2,048 and CALL-ARGUMENTS-LIMIT, and STRING.14 to the minimum of 65,536 and CHAR-CODE-LIMIT. SHUFFLE uses deterministic recursive splitting.

### Why

The original fixture *MINI-UNIVERSE* takes the first object of seventeen collections including method objects obtained through FIND-METHOD on a user-defined generic function. Substituting a smaller pool would change the test. The ten random checks include independent generators and fresh random state. They do not establish a matched workload across hosts.

### What worked

| Chapter | Originals | Prior included | New candidates | Universe dependency | Random workload |
|---|---:|---:|---:|---:|---:|
| cons | 1,638 | 300 | 1,285 | 45 | 8 |
| strings | 501 | 222 | 273 | 4 | 2 |

The extra files are named explicitly. Only reviewed definitions are requested, including the actual DEFSTRUCT scaffold and its recursive construction and validation functions. No archived test is copied into the repository.

### What didn't work

Two exploratory text searches used incorrect regular expressions. In a Python read-only archive scan, `re.search('(?:#\\.|#[:+-]|[ (]eval\\s|normally|random|shuffle|intersection-12|#\\\\Nul|cons-test-24-var|defmacro )',l,re.I)` was transcribed with a single effective regex backslash before N, leading to `re.PatternError: missing { at position 68`. Removing the unused character-name branch fixed the query. A separate search of the catalog with `re.search('(SEQUENCEP|CHECK-TYPE-ERROR.*\\\\(QUOTE \\\\()|MEMBER-IF.4|MEMBER-IF-NOT.4|DEFTEST|#\\\\.)',p)` produced `re.PatternError: unbalanced parenthesis at position 80`. Direct lookup of SEQUENCEP and the two named tests removed the ambiguity. No Lisp code ran during those scans.

### What I learned

STRING.15 uses RANDOM even though its identity does not mention randomness. INTERSECTION.12 and NINTERSECTION.12 obtain their generators through helpers. SHUFFLE's name alone would have caused an unnecessary exclusion.

### What was tricky to build

The CHECK-SCAFFOLD-COPY definition contains a blank line between documentation and implementation, so splitting the archive on blank lines truncates it. The installer uses the next top-level form boundary for this definition and the DEFSTRUCT. Recursive dependencies are installed once before their users.

### What warrants a second pair of eyes

The :nil-vectors-are-strings note applies to several string subtype cases. Keep reference differences visible while checking the implementation's actual character storage policy.

### What should be done in the future

Run the shared comparison. Reconsider the universe fixture when CL-015 supplies user-defined generic functions and methods. A future controlled random experiment requires equivalent input generation.

### Code review instructions

Start with scripts/31-cons.mjs and the coordinator's scripts/40-ansi-standard.mjs. Compare the input and prior counts against the CL-006 inventory and CTK-CL-014C union.

### Technical details

The inert catalog fields identify original source, chapter, identity, helper names and history. SELECT is called only for original pending forms of these two chapters. SETUP requests the transitive closure of the named fixture dependencies. S1 and S2 in string comparisons are local variables, not helper definitions.

## Step 5 — Distinguish archive expectations from live reference matches

The first coordinator replay processed all 2,080 selected cases. The VM agreed with all upstream expectations under the existing RT vector comparison. The held-out reference exception check then failed at STRING.8. I checked the identities, exact raw packets and original metadata for every reference deviation before reporting them.

### Prompt Context

See Step 1. The coordinator requested review of the shared Gate run and diagnosis of remaining chapter failures.

**Commit (code)** 6743c66 — Review original cons and string registrations and install their ordered helper dependencies.

### What I did

- Audited Gate job b7285e-j3 from the [combined request](../sources/d14-pair2.txt) on 9e53c987e9c098c0. The [review extract](../sources/30-cons-review.txt) contains its exact command, affected identities, group counts, seven packet differences and final failure.
- Compared every unavailable reference identity against the pinned registration. All 33 carry the :nil-vectors-are-strings note. Sent the list and counts to the owner of the reference ledger.

### Why

The standard defines STRING as the union over character subtypes. That includes NIL. An implementation that accepts CHARACTER and NIL arrays can still distinguish BASE-STRING, which denotes an array over BASE-CHAR. Modifying the VM to match this reference discrepancy would conflict with the reviewed type policy and the registration's expected answer.

### What worked

All 1,585 cons cases matched both the independent SBCL run and the archive. The strings split into 462 raw live matches and 33 archive-only comparisons. Across the chapters this adds 1,525 live observations to 8,812 previous identities, yielding 10,337 before other new chapters are included.

### What didn't work

The command in the review extract exited 1 after printing the full comparison summary. The exact diagnostic was `AssertionError [ERR_ASSERTION]: STRING.8`. The shared runner checks every unavailable identity against a reviewed exception list. The coordinator owns the updated list and next combined run. I did not change any VM operation or comparison rule for this failure.

### What I learned

Seven of the 33 archive-only rows differ at the raw representation level. The expected token #S and the observed #N0 both have zero elements. The pre-existing comparison treats them as equal by contents. They occur in STRING.10, the three destructive casing functions and the three trims. The remaining 26 have identical raw packets.

### What was tricky to build

Unavailability is independent of the VM's verdict. A matching archived answer cannot create a live comparison when SBCL rejected the fixture or disagreed with its expected result.

### What warrants a second pair of eyes

Confirm the 33 names stay outside the live union and all seven representation differences are preserved in the shared ledger.

### What should be done in the future

Use the coordinator's combined rerun as final gate evidence. No local link remains from the list-library checks.

### Code review instructions

Read the review extract, compare the definitions in scripts/31-cons.mjs with the shared fixture driver, and review the notes in the pinned strings chapter.

### Technical details

[STRING](https://www.lispworks.com/documentation/HyperSpec/Body/t_string.htm) and [SIMPLE-STRING](https://www.lispworks.com/documentation/HyperSpec/Body/t_smp_st.htm) describe the union. [BASE-STRING](https://www.lispworks.com/documentation/HyperSpec/Body/t_base_s.htm), [SIMPLE-BASE-STRING](https://www.lispworks.com/documentation/HyperSpec/Body/t_smp_ba.htm) and [BASE-CHAR](https://www.lispworks.com/documentation/HyperSpec/Body/t_base_c.htm) distinguish the storage-specific cases.

## Step 6 — Separate assignment inputs, returned values and reflective lookup

The coordinator's first broad control run exposed three independent semantics issues and a group of malformed-name diagnostics. I reconstructed the failures from job 50ed6c-j3 and checked the standards and earlier observations. The local place and ordinary library tests now pass with typechecking.

### Prompt Context

See Step 1. The coordinator assigned the residual place, key dispatch and function-name failures after the list replay.

**Commit (code)** db34987 — Record the ANSI list and string replay and audit NIL-vector reference differences.

### What I did

- Changed SHIFTF's saved result to a single old primary value, preserving full packets for transfers into other places. Changed only the old-result portion of the previous CL-012 test. It now separately checks the two destination values and padding.
- Handled an empty MULTIPLE-VALUE-SETQ target list by evaluating the producing form once in single-value context. Left SETF on an empty VALUES location returning zero values.
- Treated an early T in TYPECASE as the universal type. Only a final T or OTHERWISE denotes the default clause.
- Used splitBody to collect declarations and documentation in long DEFSETF and forwarded the optional string from both forms to DEFINE-SETF-EXPANDER.
- Changed functionName to validate the complete (SETF symbol) shape without unpacking an arbitrary list. Checked its users in the compiler, condition definitions, expander and callbacks. A malformed name now signals TYPE-ERROR with the original datum and a recognizable expected type.
- Implemented reflection on macros and special operators in FDEFINITION and SYMBOL-FUNCTION, independently of ordinary function dispatch.

### Why

The [SHIFTF definition](https://www.lispworks.com/documentation/HyperSpec/Body/m_shiftf.htm) gives one old value as result. Multiple stores affect what a place accepts. The [cleanup proposal](https://www.lispworks.com/documentation/HyperSpec/Issues/iss309_w.htm) explains that distinction for input values. An earlier [CL-012 SBCL observation](../../CTK-CL-012--common-lisp-macro-expansion-and-compilation-phases/sources/places-sbcl-b.txt) preserved extra returned values. The current test follows the single-result specification and the original SHIFTF.7 expectation, retaining the observed SBCL divergence explicitly.

### What worked

With only gate/54-list-library.ts linked, `npm run -s gate -- test --here --base 6ee5053 --no-supersede --suites cl/list-library,typecheck/apps/common-lisp` passed both items on 10af640931f082a0. The [job log](../sources/30-place-log.txt) shows 28 passing tests and 212 matching SBCL packets. The additional place checks include malformed dotted names, macro and special binding reflection and lexical state changes in the no-destination branch. See the [verdict](../sources/30-place.txt).

### What didn't work

The coordinator's [initial command and exact failing observations](../sources/30-place-before.txt) include `default type clause must be last`, `expected a function name`, discarded right-hand values and an extra old value in SHIFTF.7. SBCL itself logged `reference-error (A,NIL) 3 1 SIMPLE-ERROR SBCL mismatch SHIFTF.7`. The upstream-only assertion belongs to the shared runner. The focused SBCL packet set does not claim an independent match on SHIFTF.7.

### What I learned

[Multiple-value assignment](https://www.lispworks.com/documentation/HyperSpec/Body/m_mult_2.htm) and a [VALUES place](https://www.lispworks.com/documentation/HyperSpec/Body/05_abc.htm) have distinct result rules when the receiver list is empty.

### What was tricky to build

Unpacking a dotted name would attribute its error to a suffix. Inspecting exactly the required pair and final NIL gives an accurate original datum even for a malformed dotted or circular name. Syntax allocation for the expected type uses a temporary root scope.

### What warrants a second pair of eyes

The chosen implementation-dependent results for [FDEFINITION](https://www.lispworks.com/documentation/HyperSpec/Body/f_fdefin.htm) and [SYMBOL-FUNCTION](https://www.lispworks.com/documentation/HyperSpec/Body/f_symb_1.htm) are the current macro expander and the special operator symbol. Ordinary calls still resolve through Machine.fn and reject those names when they lack an ordinary function definition.

### What should be done in the future

Confirm [DEFSETF documentation](https://www.lispworks.com/documentation/HyperSpec/Body/m_defset.htm) with the coordinator's updated macro metadata writer and recheck the combined replay.

### Code review instructions

Compare exchange and assignment in places.ts with the place tests, then follow callbacks.ts to syntax.ts for name and binding behavior. The shared type dispatch is in type-operators.ts.

### Technical details

The location-read order is unchanged. SHIFTF saves the first read in PROG1. Each remaining packet is captured through the receiving place's ordinary store bindings before any writer runs. ROTATEF keeps its original transfer logic.

## Step 7 — Verify linked macro documentation and runtime destructuring diagnostics

The coordinator added documentation to compiled macro functions in 5517d3a. I switched DEFSETF and DEFTYPE to the declaration scanner's shared doc field, then tested documentation lookup in a separately linked world. A second change makes execution-time pattern shape failures visible to Lisp handlers. All focused tests and typechecking passed.

### Prompt Context

See Step 1. The follow-up review asked for real syntax metadata after linking, runtime pattern conditions and upstream fixture setup.

**Commit (code)** 9557d67 — Correct place result arity and distinguish reflection from function dispatch.

### What I did

- Updated two consumers of splitBody. Added a compiled-file regression for both DEFSETF forms, declarations preceding documentation, and lookup on a DEFINE-MODIFY-MACRO symbol and its expander function.
- Changed PATTERN-HEAD and PATTERN-END to call the existing fault service when runtime data fails a pattern. Tested both errors under active handlers before any body effect.
- Reviewed six upstream setup files and wrote scripts/32-places.mjs for the central driver. The declarations installed in each isolated fixture come directly from the pinned sources.

### Why

Splitting the declaration prefix once handles documentation consistently across ordinary and generated macros. An invalid data shape arises inside the active Lisp evaluation, where the caller may handle PROGRAM-ERROR. Throwing an untyped host exception previously bypassed that handler.

### What worked

The [focused request](../sources/30-docs.txt) with `npm run -s gate -- test --here --base 6ee5053 --no-supersede --suites cl/list-library,typecheck/apps/common-lisp` on a024662712180a49 passed typechecking and all 40 tests. The [log](../sources/30-docs-log.txt) also confirms the same 212 SBCL packet matches. The test disposes the compiler, collects its world, then loads writers into a target with stress collection and verification enabled.

### What didn't work

In the earlier broad control command from Step 6, DESTRUCTURING-BIND.ERROR.10 reported `data-and-control-flow/destructuring-bind.lsp#DESTRUCTURING-BIND.ERROR.10:2: <eval>:0: destructuring expected the end of the list` as a host failure. The new condition test catches this mismatch and verifies that the body remains unexecuted. The new archive installer was prepared after the focused run and requires the shared driver for its own qualification.

### What I learned

A short DEFSETF already supplies a documentation argument. A long form can include declarations before the documentation. Trimming the first form alone loses that string. The shared body scanner now extracts both in one traversal.

### What was tricky to build

The archival fixtures bind ordinary functions, macros and explicit writers under related names. A macro can expand into another macro. A writer can capture a lexical binding surrounding its definition. Select the relevant declarations in source order and preserve the enclosing LET. Three writer definitions have a reporting wrapper. Loading their single DEFUN directly exposes a setup failure to the runner.

### What warrants a second pair of eyes

Review the installer selections against pinned data-and-control-flow/places.lsp, defsetf.lsp, define-setf-expander.lsp, function.lsp, functionp.lsp and fboundp.lsp. The selection depends on the pin's source formatting.

### What should be done in the future

Read the next cl/ansi-control diagnostics from the shared runner. The coordinator owns registration selection and the cumulative ledger.

### Code review instructions

Start with test/places.test.ts and test/pattern.test.ts. Trace declaration processing through places.ts, environment.ts and pattern.ts. Then inspect scripts/32-places.mjs.

### Technical details

The pattern primitives detect missing elements and unexpected tails. Syntax-time malformed-pattern checks remain in the expander. Both runtime failures use the same condition path as other argument checks.

## Step 8 — Close the assignment fixture review

The shared control replay confirmed all 24 registrations using the place fixture installer. The previously identified malformed-name, key dispatch, destructuring and multiple-value assignment cases also matched. These findings close the work assigned here. The coordinator retains responsibility for unrelated control and compiler cases.

### Prompt Context

See Step 1. The final milestone verifies that the changes survive the shared isolated-fixture protocol.

**Commit (code)** d9e6198 — Preserve SETF docstrings through linking and signal destructuring mismatches to Lisp handlers.

### What I did

Reviewed the [focused extract of ebbd68-j2](../sources/30-place-after.txt) including its exact command, installed fixture names and history markers. Compared the rows to the failures from Step 6.

### Why

A successful direct application test does not demonstrate that the original declarations are installed before an archive body executes. The shared run exercises their actual dependency order.

### What worked

All four accessor macro or expander tests, eleven DEFSETF registrations, five DEFINE-SETF-EXPANDER registrations and four FBOUNDP, FUNCTION and FUNCTIONP fixtures matched.

### What didn't work

The overall shared job still failed its aggregate assertion. Its summary recorded 1,626 matches from 1,662 reviewed cases. The remaining 36 are outside this assignment. The coordinator owns that diagnosis and final Gate verdict.

### What I learned

SHIFTF.7 and DESTRUCTURING-BIND.ERROR.10 both agree with the archived expectations and are explicitly marked upstream-only. They do not add live reference observations.

### What was tricky to build

The setup must retain the interaction between a writer and an ordinary macro on the same name. The fixture log records separate names for the distinct 7, 7a and 7b declarations.

### What warrants a second pair of eyes

Review the shared ledger for the two upstream-only cases before combining counts with earlier chapters.

### What should be done in the future

The coordinator will finish the remaining fixtures and run the combined gate.

### Code review instructions

Compare the before and after extracts in sources/30-place-before.txt and sources/30-place-after.txt, then trace the requested fixture names in scripts/32-places.mjs.

### Technical details

The extract contains observation metadata and no copied archive test bodies. The full ledger remains under the coordinator's control.
