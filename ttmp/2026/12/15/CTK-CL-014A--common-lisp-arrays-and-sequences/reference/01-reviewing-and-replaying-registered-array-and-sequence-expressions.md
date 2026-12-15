---
Title: Reviewing and replaying registered array and sequence expressions
Ticket: CTK-CL-014A
Status: active
Topics:
    - frontend
    - testing
DocType: reference
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/12/13/CTK-CL-004--inventory-the-complete-common-lisp-ansi-registry/scripts/02-register.lisp
      Note: Source verification and SBCL observations
    - Path: repo://ttmp/2026/12/14/CTK-CL-011--common-lisp-execution-and-interactive-evaluation/scripts/04-differential.mjs
      Note: Registration API and VM word encoding
    - Path: repo://ttmp/2026/12/15/CTK-CL-014A--common-lisp-arrays-and-sequences/scripts/30-ansi-sequences.mjs
      Note: Compares approved forms and runs independent controls
    - Path: repo://ttmp/2026/12/15/CTK-CL-014A--common-lisp-arrays-and-sequences/scripts/30-reference.lisp
      Note: SBCL driver and macro-expansion proof
    - Path: repo://ttmp/2026/12/15/CTK-CL-014A--common-lisp-arrays-and-sequences/scripts/30-reviewed.tsv
      Note: Decision ledger for all 4643 registered names
    - Path: repo://ttmp/2026/12/15/CTK-CL-014A--common-lisp-arrays-and-sequences/sources/30-nil-fault.txt
      Note: Bounded reference timeout backtrace
    - Path: repo://ttmp/2026/12/15/CTK-CL-014A--common-lisp-arrays-and-sequences/sources/30-outside.tsv
      Note: First dependencies of omitted registrations
    - Path: repo://ttmp/2026/12/15/CTK-CL-014A--common-lisp-arrays-and-sequences/sources/30-results.tsv
      Note: SBCL and VM result packets
ExternalSources: []
Summary: Qualification of registered array and sequence expressions in the persistent VM.
LastUpdated: 2026-12-15T12:33:56.116501229-05:00
WhatFor: Record source review, comparisons and failures during CTK-CL-014A.
WhenToUse: Read before replaying this ticket or extending the reviewed set.
---

# Reviewing and replaying registered array and sequence expressions

## What the experiment establishes

The pinned ANSI registry includes 1,356 tests in the arrays chapter and 3,287 in sequences. Each registration has a stable name and an expected sequence of Common Lisp values. A registration can exist even if its original expression is unavailable to the reader. A comparison further requires a verified expression, a working reference evaluation and an independently executable VM program.

The local x64 [Gate request](../sources/30-type-probe.txt) passed on submitted tree `7214d80a929b70bf` in 24 seconds. It observed **3,679 complete matches**, **three explicitly tracked pathname reader failures** and no other VM failures among the approved 3,682 SBCL results. The [summary](../sources/30-summary.txt) also records the separate control tests. Compilation and execution took place while other contributors were working in the checkout. The recorded tree identifies the request. Time includes fetching, setup, reference evaluation, execution and reporting. It is unsuitable for arithmetic or array performance comparisons.

| Chapter | Registered | Verified original | SBCL compared | Matched | Earlier matches included | New matches |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Arrays | 1,356 | 1,244 | 1,031 | 1,031 | 41 | 990 |
| Sequences | 3,287 | 3,158 | 2,651 | 2,648 | 57 | 2,591 |
| **Total** | **4,643** | **4,402** | **3,682** | **3,679** | **98** | **3,581** |

The previous evidence comprises the [CL-011 execution records](../../CTK-CL-013--common-lisp-conditions-restarts-and-debugger/sources/ansi-vm-cl011.tsv), [CL-013 condition records](../../CTK-CL-013--common-lisp-conditions-restarts-and-debugger/sources/ansi-vm-cl013.tsv) and [CL-014 numeric records](../../CTK-CL-014--common-lisp-numeric-tower-and-arithmetic/sources/numbers-results.tsv). The runner joins them by name and compares the recorded values for duplicates. Their union contains 2,175 distinct identities. All 98 names in these two chapters appeared again and returned the earlier packets. The union after this ticket has **5,756 distinct observed identities**. The local request re-executed the 98 overlapping cases. The coordinator subsequently reran all four comparison suites together on uu. Request `r6999` passed on tree `ca96db5030a5426a`, with all 21 items executed across the full request.

Use the following files together.

- The [review ledger](../scripts/30-reviewed.tsv) assigns each registered name an execution decision or first blocking dependency. Its SHA-256 is `ccaec09e858af173dbd13961f13bc141213c60850e188e463f23fb3c9ecad994`.
- The [comparison table](../sources/30-results.tsv) includes all 3,682 expected packets and every VM observation or precise failure. A JSON null in the VM column means there is no packet. An empty JSON array would mean the Lisp expression returned zero values.
- The [omission table](../sources/30-outside.tsv) includes 961 names outside the comparison, including the reference timeout. Its original source column distinguishes generated or unlocated registrations and unverifiable literals from verified originals. A helper name reflects a syntactic mention in the earlier inventory.
- The [driver](../scripts/30-reference.lisp), [runner](../scripts/30-ansi-sequences.mjs) and [Gate suite](../gate/72-ansi-sequences.ts) reproduce the work. The [diary](../log/03-array-and-sequence-differential-diary.md) records the intermediate failures and commits.

## From a registered form to a result packet

For SETF-AREF.3 in the pinned archive's `arrays/aref.lsp`, the body allocates an array and returns two results.

```lisp
(let ((a (make-array '(2 3) :initial-element 'a)))
  (values (setf (aref a 0 1) 'z) a))
```

The first result is the value assigned to the place. The second is the array after the write. In row-major order, the rightmost subscript varies fastest. Index `(0, 1)` therefore denotes slot one in the six-element storage. The expected packet is `["Z","#A[2,3](A,Z,A,A,A,A)"]`. Returning only the first result would miss the shape, the destination and the mutation. Returning a flattened list would lose rank.

```text
reviewed name + archived chapter + registered expected values
                          |
       verified expression and original source text
         /                                    \
SBCL evaluates registered form          new Session, required helpers
   check all values with RT             read original expression
   encode reference packet              expand, resolve, compile, execute
         |                              encode borrowed result words
         +----------------+--------------------+
                          |
                 same arity and tokens
                          |
               record name and both packets
```

The original forms come from revision `b9536e286dcff1c221c8aa8aa235e45d1cfc4b4b`, with archive SHA-256 `751860c5cc616b4868b94fd8288cbb168347e061cff747504355d03fe36635c9`. The [coverage loader](../../../13/CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites/scripts/registry.lisp) registers the harness. The [CL-004 scanner](../../../13/CTK-CL-004--inventory-the-complete-common-lisp-ansi-registry/scripts/02-register.lisp) reads candidate expressions with read-time evaluation disabled and compares their printed forms to the corresponding registered tests. The [CL-006 inventory](../../../13/CTK-CL-006--compile-common-lisp-strings-and-characters/sources/inventory.tsv) supplies the chapter, pending state, literal verification status and file of origin.

The reviewed domain consists of finite deterministic computations drawn from this pinned source. The approval pass checked expression shapes, operators, auxiliary definitions, quoted callback names, EVAL arguments, explicit sizes and error paths. Registration alone never authorizes a body. In particular, a lexical variable named S1 or S2 can look like a harness function to a syntactic inventory. A quoted designator such as EVENDIGITP can represent a callback without being the head of any form. The runner has a closed helper list for the selected expressions. It is unsuitable for accepting arbitrary user input or discovering dependencies of general Lisp programs.

```text
names = union of earlier tables, requiring agreement on duplicate packets
approve only digest-checked names whose review entry says execute
for each approved registration:
    require verified original text at the archived file
    run reference using the upstream helpers and expected packet
    if previously matched, require the earlier packet again
    make an independent Session
    install the reviewed helper definitions for this case
    evaluate the original expression and encode every borrowed Word
    close the session
    if the packets match, add the name to the matched set
    otherwise record the phase, exact identity and diagnostic
require all approved identities to have been attempted
fail on every unapproved omission or disagreement
```

The SBCL driver uses safety 3 and the original regression framework predicate `rt::equalp-with-case` in `rt.lsp` lines 197–233 for these chapters. It compares conses recursively, compares vectors over visible lengths, and checks other arrays by dimensions and row-major elements. It does not case-fold characters. Fresh containers in the two evaluations need not share object identity. When identity matters, the test itself checks EQ, EQL or another specified predicate inside the expression. The VM encodes its own result and compares against the already verified SBCL packet. The older comparison drivers retain their existing expectation rules.

## Interpreting the observations

The shared [CL-011 observer](../../../14/CTK-CL-011--common-lisp-execution-and-interactive-evaluation/scripts/04-differential.mjs) reads the logical metadata with `arrayInfo(heap, word)`. Its `dimensions` field describes the shape. For a rank-one array with a fill pointer, use `fillPointer` as the visible length. For every other array use `totalSize`. `rowMajorRef(heap, word, i)` follows displacement through the current storage and returns a borrowed Lisp word. These operations live in [arrays.ts](../../../../../../apps/common-lisp/src/world/arrays.ts). A returned handle belongs to the [Session](../../../../../../apps/common-lisp/src/world/session.ts). The observer finishes before another evaluation or close can release those roots.

| Case | Token or packet | Significance |
| --- | --- | --- |
| SETF-AREF.7 | `["0","#A[2,3](1,0,1,1,1,1)"]` | The assigned bit and the modified rank-two array are both visible. |
| ADJUST-ARRAY.20 | `#A[](X)` | A displaced rank-zero array adjusted to rank zero still has one element. |
| COPY-SEQ.5 | `#(A,B,C)` | The source has four slots with an active prefix of three. The test also checks fresh simple-vector identity. |
| CONCATENATE.32 | `#N0` | A vector of the empty element type has no readable values. The token retains the visible length. |
| LENGTH.LIST.3 | `200000` | The original expression constructs a finite 200,000-element list and queries its length. |
| LENGTH.ARRAY.2 | `100001` | The observed length is independent of the array's unspecified initial values. |
| Observer probe | `#A[2,0,0]()` | The shape survives an empty middle dimension. |
| Observer probe | `#S97.98` | The active characters are a and b. The storage also contains c and d. |

Bit vectors use a binary prefix such as `#*0101`. Ranked arrays use their dimensions and visible contents, with specialization checked by the Lisp predicates where requested. The format captures values consumed by these tests, omitting storage addresses, inactive slots, flags and shared backing handles. It expects finite acyclic result graphs. Tests of aliasing should inspect writes and reference identity before returning. A wire packet alone cannot prove displacement relations.

For a result with N visible elements, encoding traverses those N elements and their nested values. Indexed access may traverse a chain of displaced views. With maximum depth D, the storage lookup cost can scale with N times D, apart from metadata and element encoding. A new session per reviewed name costs additional initialization time but prevents earlier mutations and declarations from leaking across tests. The timing work for view growth and allocation belongs to the ticket's separate benchmark.

## Fixture decisions and discriminating experiments

The table records the installed fixture names per observation. 2,207 entries use no additional fixture. The rest call one or more definitions loaded from the archive. Counts for individual helper families overlap. A helper installed for one case is absent from the next case unless selected again.

### Type list computed by a macro

The upstream `DO-SPECIAL-INTEGER-VECTORS` macro in `auxiliary/ansi-aux.lsp` lines 1104–1122 constructs the same list of 64 type specifiers every time it expands. It requests unsigned widths 1 through 32, signed widths 2 through 32 and INTEGER. The expansion computes this constant using LOOP, a library facility scheduled later. At run time there are four nested DOLIST forms varying fill pointer, adjustability, type and displacement.

The simplest initial experiment omitted these 38 identities. The expanded experiment staged only the type-list calculation. The SBCL process invokes MACROEXPAND-1 on the original macro, locates the quoted type list at the DOLIST binding, checks its complete ordered equality with [30-types.lisp](../scripts/30-types.lisp), and checks for end of file. Only then can the VM runner use this literal in the same helper definition. The macro's runtime loops and the actual test body remain unchanged. There is no claim of compiler support for LOOP from this specialization.

```text
reference process                         VM helper installation
macroexpand original form
          |
extract quoted type expression
          |
check equality with 30-types.lisp ------> substitute this literal in helper
                                           |
                                  expand the original test form
                                           |
                           2 fill states × 2 adjustment states
                         × 64 requested types × 2 displacement states
```

There are 512 combinations for each of 38 registered cases, or 19,456 combinations across the set. The helper checks whether each requested type contains the input values. For an incompatible type it constructs a suitable integer interval instead. Different requests may therefore use the same actual storage. The measurement counts combinations exercised, without claiming 64 physical layouts.

Consider MAP-INTO.SPECIALIZED-VECTOR.4 in `sequences/map-into.lsp`. For each configuration it maps IDENTITY from a second vector into the test vector. It checks that the returned word is EQ to the destination and that the resulting contents satisfy EQUALP. The packet is one NIL after all assertions succeed. ELT.ERROR.4 runs two bounds checks per combination through EVAL, one at -1 and one at the active length. Both require TYPE-ERROR. These examples explain why an empty-looking result can reflect many assertions.

The 79 DO-SPECIAL-STRINGS cases use the ordinary archive macro. Its four Boolean choices are fill pointer, adjustability, base character selection and displacement. That gives 16 configurations per test. It depends on DOLIST, brought forward as a real compiler expansion in [expand.ts](../../../../../../apps/common-lisp/src/world/expand.ts). The stored code-point representation may coincide for the two character types.

### Conditions, helper setup and permissive assertions

The first VM request on `ae2e14f952b5b206` [matched 3,155 cases](../sources/30-first-findings.txt). No produced result packet disagreed with SBCL. The failures were concentrated in three operations.

- Compiling the original SIGNALS-ERROR macro failed 485 setups before the target expression could run. Its CASE expression required actual compiler support. The seven SIGNALS-TYPE-ERROR cases were already operational.
- VECTOR-PUSH-EXTEND.23 called NTH-VALUE and could not proceed until that macro was available.
- Three keyword tests supplied the pathname literal `#p"*"` as the true value of :ALLOW-OTHER-KEYS. The reader reported `unknown dispatch #p`.

Implementing CASE and NTH-VALUE restored 486 observations. The specialized vector experiment added another 38. The complete set reached 3,679 matches. The only tracked reader limits are COUNT.ALLOW-OTHER-KEYS.2, COUNT-IF.ALLOW-OTHER-KEYS.2 and COUNT-IF-NOT.KEYWORDS.2. Each original body is retried and its SBCL packet is `["2"]`. The suite recognizes the specific missing dispatch only on those three identities. A changed diagnostic, setup failure or disagreeing result fails the request. A correct result enters the matched set.

The full set uses the original SIGNALS-ERROR definition for 486 names and SIGNALS-TYPE-ERROR for seven. The VM creates a REGRESSION-TEST package and sets `*COMPILE-TESTS*` to NIL, selecting the archive's EVAL mode. The only specialization needed by these condition macros is PRINTABLE-P. The archive uses WITH-STANDARD-IO-SYNTAX and unescaped output with WRITE-TO-STRING. The fixture uses PRINC-TO-STRING and checks that printing succeeded with a string result. This establishes unescaped printability for the tested conditions, leaving the standard I/O binding behavior for the stream ticket.

For TYPE-ERROR, SIGNALS-ERROR checks the datum against the expected type. SIGNALS-TYPE-ERROR additionally requires that the datum matches the object being tested. Both can reject a wrong condition. An unrelated JavaScript error cannot satisfy the comparison. The validity of the expected-type check is limited by the current type service. In particular the type of a vector with a fill pointer includes a SATISFIES predicate, which was outside the general type algebra on the submitted tree.

The original VECTOR-PUSH-ERROR-TEST and VECTOR-PUSH-EXTEND-ERROR-TEST each catch any ERROR. The ordinary upstream run preserves those broad checks. Independent VM witnesses apply the same 26 input pairs to copied vectors, catch TYPE-ERROR specifically, require the copied destination as the datum, check that the datum falls outside the expected type and directly call ARRAY-HAS-FILL-POINTER-P on the offending vector. A normal return or a different condition fails the witness. These additional checks contribute zero new ANSI identities.

### An actual reference failure

COPY-SEQ.19 in `sequences/copy-seq.lsp` has the upstream note `:nil-vectors-are-strings`. Its expression is `(copy-seq (make-array '(0) :element-type nil))`. The first run stopped advancing. A second submission reported each active identity before calling EVAL, localizing the failure to COPY-SEQ.19. I verified the two working directories and terminated the affected SBCL children. The completed [diagnostic](../sources/30-nil-fault.txt) bounded individual calls and captured a timeout inside `SB-KERNEL:VECTOR-SUBSEQ*`. The stack precedes packet encoding. The earlier [trace](../sources/30-trace-end.txt) shows why the interrupted requests had no complete registration file.

Five seconds was the observed time for the entire initial source-registration request. The reference uses this interval as a conservative upper bound on any single expression in the selected finite set. A timeout stops that comparison. The unresponsive expression has its own ledger entry. The VM-only witness verifies the exact original text and requires an empty NIL vector, encoded as `#N0`, under the adopted array policy. This witness succeeded. There is no pair of packets for this name, so it contributes no differential match. The separate empty NIL-vector concatenation cases both compared successfully.

## Remaining registrations

The ledger records one primary dependency for each entry outside the SBCL comparison. Multiple requirements can be present in the same expression. An omitted name has no failing VM verdict unless an independent diagnostic is recorded.

| Dependency | Arrays | Sequences | Interpretation |
| --- | ---: | ---: | --- |
| Source verification | 112 | 129 | 240 generated or unlocated entries and the unverifiable literal VECTOR-PUSH-EXTEND.28 |
| LOOP in a body | 53 | 408 | Original iteration syntax, including tests whose supporting code also needs other facilities |
| Constructor helper | 84 | 0 | MAKE-ARRAY-WITH-CHECKS uses class objects, subtype checks, type families and iteration |
| Class or type facilities | 49 | 14 | FIND-CLASS, CLASS-OF or SUBTYPEP |
| Universe fixtures | 14 | 30 | Traversal of shared heterogeneous fixture collections |
| Other iterating helpers | 0 | 33 | Array equality, integer collections, subsequences and displaced fixtures |
| Reader and streams | 3 | 21 | READ-FROM-STRING in an expression or callback |
| Random bit trials | 10 | 0 | Generated operands and iteration require a reproducible random-state policy |
| Reference timeout | 0 | 1 | COPY-SEQ.19 |
| **Total** | **325** | **636** | **961 outside the comparison** |

Together these 961 names and the three attempted pathname-reader cases account for every registration without a complete match. The total is 964. The omitted tests are concentrated in iteration, helper dependencies and source recovery. These are substantive gaps in evidence. A passed request establishes the reviewed contract and leaves those other registrations open.

## Reproduction

Use a tmux session from the repository root and coordinate worktree-local links with anyone else using the checkout. The invocation below assumes both links are available. The preceding Gate data rule obtains the pinned archive. The executing x64 host supplies SBCL.

```sh
coverage=ttmp/2026/12/13/CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites
ticket=ttmp/2026/12/15/CTK-CL-014A--common-lisp-arrays-and-sequences
npm run -s gate -- link "$coverage/gate/74-inventory.ts"
npm run -s gate -- link "$ticket/gate/72-ansi-sequences.ts"
npm run -s gate -- test --here --base 7964fd9 --no-supersede --suites cl/ansi-sequences
npm run -s gate -- unlink 72-ansi-sequences.local.ts
npm run -s gate -- unlink 74-inventory.local.ts
```

The local qualification log for job 78e40c-j2 produced the archived [summary](../sources/30-summary.txt). To refresh all observations with a new completed Gate job, run `sh "$ticket/scripts/30-results.sh" /path/to/job/log`. This postprocessing step rewrites the comparison and omission tables and checks that their names are unique and cover both registered counts. It never evaluates a Lisp form.

When a new implementation enables a dependency, inspect the affected original bodies and their auxiliary code. Change the manifest and digest together. Evaluate the exact forms against SBCL first, then the VM. Compare the previous identity set and result packets before interpreting any new totals. Keep generated stress cases, direct witnesses and additional runtime configurations separate from the upstream counts.

## Later

- Revisit the three pathname cases and READ-FROM-STRING callbacks with the stream and pathname work in CTK-CL-014C.
- Enable class-object tests and more precise type predicates as the type algebra and object model become available.
- Replace the constant staging fixture with ordinary LOOP expansion when CTK-CL-014D makes that possible. Retain the upstream type-list check as a regression.
- Review random-state handling and work limits before admitting generated bit and search workloads.
- Trace generated names through the upstream macros and verify the unlocated source separately.
- Reassess COPY-SEQ.19 with a bounded probe on another SBCL version before adding it to the matched set.
