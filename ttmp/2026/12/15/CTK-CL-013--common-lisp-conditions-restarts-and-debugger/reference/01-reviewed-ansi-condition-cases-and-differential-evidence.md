---
Title: Reviewed ANSI condition cases and differential evidence
Ticket: CTK-CL-013
Status: active
Topics:
    - frontend
    - testing
DocType: reference
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/conditions.ts
      Note: Fix for extra arguments on an existing warning instance
    - Path: repo://ttmp/2026/12/14/CTK-CL-011--common-lisp-execution-and-interactive-evaluation/scripts/04-differential.mjs
      Note: Shared source registration and ordered result observation
    - Path: repo://ttmp/2026/12/15/CTK-CL-013--common-lisp-conditions-restarts-and-debugger/gate/87-ansi-recovery.ts
      Note: Local correctness suite and dependencies
    - Path: repo://ttmp/2026/12/15/CTK-CL-013--common-lisp-conditions-restarts-and-debugger/scripts/03-ansi-helper.lisp
      Note: Scoped SIGNALS-ERROR implementation for the VM
    - Path: repo://ttmp/2026/12/15/CTK-CL-013--common-lisp-conditions-restarts-and-debugger/scripts/03-ansi-recovery.mjs
      Note: Authorizes source identities and checks complete packets
    - Path: repo://ttmp/2026/12/15/CTK-CL-013--common-lisp-conditions-restarts-and-debugger/scripts/03-ansi-reference.lisp
      Note: Isolates debugger hooks for SBCL and declares safety
    - Path: repo://ttmp/2026/12/15/CTK-CL-013--common-lisp-conditions-restarts-and-debugger/scripts/03-ansi-reviewed.tsv
      Note: Exact names admitted by review
    - Path: repo://ttmp/2026/12/15/CTK-CL-013--common-lisp-conditions-restarts-and-debugger/sources/ansi-combined.txt
      Note: Combined verdict with prior 800 execution cases
    - Path: repo://ttmp/2026/12/15/CTK-CL-013--common-lisp-conditions-restarts-and-debugger/sources/ansi-vm-cl013.tsv
      Note: Recorded result and setup per approved identity
ExternalSources: []
Summary: All 866 reviewed recovery cases matched SBCL after the VM correction for WARN.14, with 800 prior matches preserved.
LastUpdated: 2026-12-15T10:20:23.520646623-05:00
WhatFor: Separate registered and original source coverage from success on a reviewed finite set.
WhenToUse: Reproduce the Gate comparison or audit the authority and limitations of the Lisp helper.
---

# Reviewed ANSI condition cases and differential evidence

## Result and supported domain

Gate tree `15d9405c5f107f26` on x64 compared all **866 reviewed Common Lisp originals** with SBCL. Every ordered return packet agreed. Six controls checked the VM helper independently. The same request reran all **800 earlier execution cases**, also with complete agreement. There is no overlap between these two sets. The [verdict](../sources/ansi-combined.txt) took 14 seconds of wall time including reference processing. This is a correctness observation. A runtime performance comparison would require a scheduled timing request.

The scope is the intersection of an explicit [review manifest](../scripts/03-ansi-reviewed.tsv), literal test bodies verified against the pinned registry, and the supported observations of CTK-CL-004. Inputs are trusted finite source expressions. They use local memory, bounded evaluation, known definitions, and where needed string output and a Lisp debugger hook that transfers control without human input. Return packets contain symbols, integers, characters, strings and finite cons trees representable by the existing observer. Condition objects and restarts are inspected *within Lisp*. The host compares what the program returns. It never equates textual exception messages.

The key result of the experiment was a discrepancy in `WARN.14`. The first complete VM comparison matched 865 of 866. The 866th case required a runtime change. The same manifest passed after the change. The [job excerpts](../sources/ansi-negative.txt) separate this discrepancy from the preceding reference and setup problems.

## How to read the coverage numbers

An upstream registry entry names a test. Loading the upstream harness also generates entries whose body cannot be identified as a literal form in a source file. The registration pass reads the pinned definitions and registers all entries. Only approved original expressions reach the observation step. A generated test, a literal with an unverified body, and an unreviewed original all count as untested here.

| Population | Registered | Verified original source | Compared | Matched |
| --- | ---: | ---: | ---: | ---: |
| Conditions chapter | 673 | 300 | 258 | 258 |
| Mentions SIGNALS-ERROR | 2,801 | 2,296 | 632 | 632 |
| In both sets | 24 | 24 | 24 | 24 |
| Union | 3,450 | 2,572 | 866 | 866 |

The [baseline](../sources/baseline.txt) comes from 21,829 registrations. In the union, 872 are generated or unlocated and six are unverified literals. Of 2,572 located originals, 1,706 remain outside the reviewed list. A case such as `WARN.14` belongs to both populations. Counting it once yields 258 condition cases plus 608 other cases. This experiment cannot establish general ANSI conformance, library completeness, full interactive debugger behavior, or backend equivalence.

### Original expressions by source chapter

Each line counts identities in the union. The denominator in the first column of numbers excludes generated and unverified tests. One can reconstruct the table by joining the [inventory](../../../13/CTK-CL-006--compile-common-lisp-strings-and-characters/sources/inventory.tsv) with the manifest on the first column. Select pending original entries whose chapter is conditions or whose comma-separated mentions include the complete token SIGNALS-ERROR. Group on chapter.

| Chapter | Located | Compared | Outside review |
| --- | ---: | ---: | ---: |
| arrays | 104 | 17 | 87 |
| characters | 37 | 36 | 1 |
| conditions | 300 | 258 | 42 |
| cons | 546 | 213 | 333 |
| data-and-control-flow | 165 | 41 | 124 |
| environment | 28 | 0 | 28 |
| eval-and-compile | 40 | 8 | 32 |
| files | 15 | 0 | 15 |
| hash-tables | 25 | 0 | 25 |
| iteration | 43 | 0 | 43 |
| numbers | 234 | 90 | 144 |
| objects | 101 | 0 | 101 |
| packages | 67 | 4 | 63 |
| pathnames | 47 | 0 | 47 |
| printer | 62 | 4 | 58 |
| reader | 41 | 0 | 41 |
| sequences | 381 | 23 | 358 |
| streams | 117 | 12 | 105 |
| strings | 135 | 126 | 9 |
| structures | 15 | 0 | 15 |
| symbols | 41 | 27 | 14 |
| system-construction | 6 | 0 | 6 |
| types-and-classes | 22 | 7 | 15 |
| **Total** | **2,572** | **866** | **1,706** |

Review examined the error demanded, the operation, materialized arguments, callbacks and any required setup. For repeated unary and binary operations the review grouped identical argument shapes across named operators. For condition definitions it inspected declarations, inheritance, counter bindings and report functions. The selection is intentionally static. Adding an operator to the VM does not implicitly authorize previously unread test code.

- The 213 cons cases include 96 typed failures for repeated CAR/CDR selectors with two to four steps. Different quoted dotted trees force failure at different traversal positions. The suite also covers list-length, append, mapping with callbacks, membership, association, list indexing and property-list behavior.
- Other reviewed families include fixed arity violations, missing callback arguments, unsupported keyword arguments, duplicate `:allow-other-keys`, invalid sequence indices, wrong argument counts for character and string operations, empty argument lists and named calls to special operators. Cases that require a missing library operation were excluded during review. A call to an unavailable implementation could otherwise fail at a different point than the test intends.
- Of 42 remaining condition originals, ten involve FORMATTER, nine use LOOP, nine require the FROB-SIMPLE-ERROR or FROB-SIMPLE-WARNING helpers without FORMATTER, four require EXPAND-IN-CURRENT-ENV, one uses SIGNALS-TYPE-ERROR, five inspect restart sequences with FIND, POSITION or REMOVE, and four require FIND-CLASS, SUBTYPEP or generic function introspection. This grouping uses the first relevant dependency in each body.
- The remaining 1,664 originals outside the chapter cover a broader range of helpers and operations. Unreviewed cases include stream and filesystem effects, system operations, loops, class and structure setup, sequence and hash-table machinery, unsupported macro function calls and callback options. No claim is made about their expected result on this VM.

## From registry entry to evidence

The archive revision is `b9536e286dcff1c221c8aa8aa235e45d1cfc4b4b`. Its SHA-256 is `751860c5cc616b4868b94fd8288cbb168347e061cff747504355d03fe36635c9`. The acquisition job belongs to CTK-COVERAGE-001. CTK-CL-004 supplies [02-register.lisp](../../../13/CTK-CL-004--inventory-the-complete-common-lisp-ansi-registry/scripts/02-register.lisp), which finds the original body and checks the form against the registered form. CTK-CL-011 supplies [registry and observe](../../../14/CTK-CL-011--common-lisp-execution-and-interactive-evaluation/scripts/04-differential.mjs). The reader is reusable because it accepts a distinct set of authorized names on each invocation. Sharing those functions avoids implementing a second source scanner or a second serialization convention.

```text
pinned archive + verified inventory + reviewed names
                 |
                 +---- SBCL registration, verified source
                 |            |
                 |            +--- eval upstream form with original helpers
                 |            +--- compare packet to rt::vals
                 |            +--- ctk-value for each returned value
                 |
                 +---- fresh VM Session per name
                              |
                              +--- load reviewed setup forms
                              +--- evaluate original source, preserving order
                              +--- observe each returned word before closing
                                             |
                    compare full packet and require every approved identity
```

The [new runner](../scripts/03-ansi-recovery.mjs) verifies the file digest and the exact 866 approved names before authorizing execution. The controller checks an empty observation for unapproved rows, one observation for each approved name and all required packet elements. A different success cannot replace a missing identity.

```text
ordinary = approved names except four debugger entries
ordinary_rows = register_and_observe(ordinary, ordinary_batch_policy)
hook_rows = register_and_observe(four debugger entries, isolated_hook_policy)
for each registration index:
    require identical names in the two registration tables
    require the nonparticipating table to have an empty observation
    choose the entry from the authorized table
    if approved:
        load only the setup dependencies for this identity in a new Session
        evaluate the verified source substring
        compare the ordered packet to the checked SBCL packet
        close the Session
require exactly the approved identities and no differences
```

### Reference policy

The initial reference trial failed at `INVOKE-DEBUGGER.1`. SBCL's noninteractive batch hook ran before the test's dynamic CL hook. The [reference driver](../scripts/03-ansi-reference.lisp) now evaluates the four explicit debugger entry tests in a separate process. It binds SBCL's implementation hook to NIL dynamically so the program's own CL hook can receive control. Stdin is closed and the process is bounded by the Gate suite timeout. The other 862 keep the noninteractive hook. Changing the test expressions would have invalidated their source identity.

A second trial failed before any VM comparison. On `ELT.14` the helper received a normal return at an invalid list index and returned NIL followed by NIL. The registered expectation was T. Running the driver with `(declaim (optimize (safety 3)))` made the entire reference cohort pass, including that case. The declaration matches the safety policy requested by the upstream macro's default compilation branch. The reference driver uses the original helper and validates every result against the test's own expectation. See [the reference packets](../sources/ansi-reference.tsv). The special token `[]` denotes zero values.

### VM evaluation and setup

[Session.evaluate](../../../../../../apps/common-lisp/src/world/session.ts) reads and executes source in a persistent world. Each identity receives a new Session to prevent test definitions or assignments from affecting a later result. Inside that session, fixture definitions must persist until the test finishes. The packet contains Lisp words borrowed from the current session. Observe them before evaluating another form or closing the session.

For 55 slot and report cases, upstream `DEFINE-CONDITION-WITH-TESTS` combines a class declaration with test registration. The VM installs its declaration using DEFINE-CONDITION and the original class name, superclasses, slots and options. Loading the entire test-generating macro would execute unrelated registration machinery. The extractor uses the reviewed formatting of the pinned file. It installs required parent declarations, report functions and special counters. Where needed, the runner evaluates the original NOTNOT, NOTNOT-MV, EQT, EQLT and named handler definitions. See the setup column in the [result ledger](../sources/ansi-vm-cl013.tsv). Its first implementation exposed two fixture bugs. The named report for condition 17 must be defined before its class, and the declarations for 26b, 26c and 26 occupy adjacent lines.

The [specialized VM helper](../scripts/03-ansi-helper.lisp) covers only the reviewed non-inline EVAL invocations. It binds a warning handler and a handler for the requested condition type. The typed handler verifies TYPEP on the condition and then checks the additional evidence required by the original helper.

| Requested type | Count | Required observation |
| --- | ---: | --- |
| PROGRAM-ERROR | 477 | The call signals a matching program error. |
| TYPE-ERROR | 150 | The actual condition datum does not satisfy its reported expected type. |
| UNDEFINED-FUNCTION | 3 | CELL-ERROR-NAME is the requested symbol by EQ. |
| CONTROL-ERROR | 2 | An unavailable applicable restart results in a matching control error. |
| Direct condition behaviors | 234 | The original packet agrees without SIGNALS-ERROR. |

The handler also requires successful non-escaped printing via PRINC-TO-STRING. This specializes the upstream printable predicate for fresh sessions with no custom print settings. The helper uses a fresh block exit and executes the quoted form via EVAL. Ordinary completion returns NIL followed by all returned values. A mismatched class propagates to an enclosing handler. An uncaught execution failure is recorded separately from a packet disagreement. The helper checks the upstream relationship between datum and expected type. It does not infer a unique correct type designator or prove that every failing argument was identified exactly.

Six independent controls exercise an inconsistent datum and type, a consistent pair that must fail validation, matched and mismatched cell names, a different condition family caught outside the helper, and an ordinary two-value result. These checks are excluded from the ANSI counts.

## Diagnosing the warning failure

The test supplies an existing condition and additional arguments.

```lisp
(signals-error
 (warn (make-condition 'simple-warning) :format-control "Foo")
 type-error)
```

The first complete replay produced `["NIL","NIL"]`. The first NIL came from the helper's ordinary-completion branch. The second came from the ordinary WARN return. The runtime accepted additional arguments when it already had a complete condition object. The coordinator fixed [condition construction](../../../../../../apps/common-lisp/src/world/conditions.ts) in the worktree following `764d206`, measured on tree `15d9405c5f107f26`. The additional arguments now become the datum of a TYPE-ERROR with NULL as the expected type for this case. CERROR has separate use for continuation arguments. The same test now returns `["T"]`.

Other entries demonstrate why comparing the first value alone would be insufficient. RESTART-BIND.3 returns six symbols. CONDITION-20-SLOTS.2 returns `["T","X","11","0","11"]` and checks which defaults actually ran. INVOKE-DEBUGGER.1 returns GOOD when the hook observes its own dynamic binding and the condition identity correctly.

## Reproduction

Run from the repository root in a tmux session after coordinating local links. The [suite definition](../gate/87-ansi-recovery.ts) schedules a correctness test on x64. The following reproduces the recorded combined selection using the ticket's branch base.

```sh
coverage=ttmp/2026/12/13/CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites
prior=ttmp/2026/12/14/CTK-CL-011--common-lisp-execution-and-interactive-evaluation
ticket=ttmp/2026/12/15/CTK-CL-013--common-lisp-conditions-restarts-and-debugger
npm run -s gate -- link "$coverage/gate/74-inventory.ts"
npm run -s gate -- link "$prior/gate/79-vm-oracle.ts"
npm run -s gate -- link "$ticket/gate/87-ansi-recovery.ts"
npm run -s gate -- test --here --base c94d12a --no-supersede --suites cl/ansi-recovery,cl/vm-oracle
npm run -s gate -- unlink 79-vm-oracle.local.ts
npm run -s gate -- unlink 87-ansi-recovery.local.ts
npm run -s gate -- unlink 74-inventory.local.ts
```

The saved [summary](../sources/ansi-summary.txt) records the independent counts. The [prior VM packets](../sources/ansi-vm-cl011.tsv) and recovery ledger came from the same Gate request. The [extractor](../scripts/04-extract-ansi.sh) takes the paths to the completed CL-011 and CL-013 job logs in that order. The old `newlyMatched` field in CL-011 compares to its first historical 766-case floor. Those improvements predate this ticket.

## Later

- Review additional source identities as the missing helpers and libraries become available. Unreviewed tests have no outcome here.
- Exercise additional condition-specific evidence for streams, files and reader errors when those objects have runtime representations.
- Compare precise offending arguments where upstream predicates only prove incompatibility. Keep those extra checks separate from the original test results.
- Use the coordinator's app suites for live tracing, memory pressure and restart interaction. This replay measures one batch configuration.
