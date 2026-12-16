---
Title: Exact numeric observations and reviewed ANSI matrix
Ticket: CTK-CL-014
Status: active
Topics:
    - frontend
    - testing
DocType: reference
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/12/13/CTK-CL-004--inventory-the-complete-common-lisp-ansi-registry/scripts/02-register.lisp
      Note: Original source check and SBCL observation
    - Path: repo://ttmp/2026/12/14/CTK-CL-011--common-lisp-execution-and-interactive-evaluation/scripts/04-differential.mjs
      Note: Encodes finite numerical words for exact comparison
    - Path: repo://ttmp/2026/12/15/CTK-CL-014--common-lisp-numeric-tower-and-arithmetic/gate/80-numbers.ts
      Note: Correctness configuration
    - Path: repo://ttmp/2026/12/15/CTK-CL-014--common-lisp-numeric-tower-and-arithmetic/scripts/30-epsilon.lisp
      Note: Reviewed floating EPSILON specialization
    - Path: repo://ttmp/2026/12/15/CTK-CL-014--common-lisp-numeric-tower-and-arithmetic/scripts/30-numbers.mjs
      Note: Authorization, fixture setup and comparison
    - Path: repo://ttmp/2026/12/15/CTK-CL-014--common-lisp-numeric-tower-and-arithmetic/scripts/30-reference.lisp
      Note: Reference arithmetic policy and signed wire probes
    - Path: repo://ttmp/2026/12/15/CTK-CL-014--common-lisp-numeric-tower-and-arithmetic/scripts/30-results.sh
      Note: Extracts comparison and dependency tables from a completed job
    - Path: repo://ttmp/2026/12/15/CTK-CL-014--common-lisp-numeric-tower-and-arithmetic/scripts/30-reviewed.tsv
      Note: Reviewed additions to prior evidence
    - Path: repo://ttmp/2026/12/15/CTK-CL-014--common-lisp-numeric-tower-and-arithmetic/sources/ansi-qualified.txt
      Note: Combined x64 qualification verdict
    - Path: repo://ttmp/2026/12/15/CTK-CL-014--common-lisp-numeric-tower-and-arithmetic/sources/numbers-outside.tsv
      Note: 780 excluded registrations and first dependencies
    - Path: repo://ttmp/2026/12/15/CTK-CL-014--common-lisp-numeric-tower-and-arithmetic/sources/numbers-results.tsv
      Note: 663 exact VM and SBCL observations
    - Path: repo://ttmp/2026/12/15/CTK-CL-014--common-lisp-numeric-tower-and-arithmetic/sources/numbers-summary.txt
      Note: Wire and condition controls
ExternalSources: []
Summary: Reviewing the ANSI numbers chapter with exact finite numeric tokens, source identities and condition controls.
LastUpdated: 2026-12-15T11:32:43.502763628-05:00
WhatFor: Explain the scope, source dependencies and behavior checked by the numeric differential suite.
WhenToUse: Audit an observation or reproduce the archived comparison through Gate.
---

# Exact numeric observations and reviewed ANSI matrix

## What is being compared

An ANSI test entry combines a name, an expression and an ordered sequence of expected Common Lisp values. The name identifies an observation even if two tests use identical expressions. In this experiment the Common Lisp VM evaluates original source. A separate SBCL process evaluates the corresponding registered form, with the original upstream test helpers, and verifies the results against the expected values. Both consumers then encode every result in a representation that preserves the distinctions required by the test.

The domain is the approved finite expressions in the pinned numbers chapter and the explicit supplemental controls below. Inputs are reviewed and trusted. The runner does not evaluate arbitrary uploaded text. It compares integers, reduced rational numbers, finite binary32 and binary64 floats, complex numbers, symbols, characters, strings, simple vectors and finite lists. Condition objects are inspected in Lisp. Unrecognized objects cannot satisfy a packet comparison by raising a host exception.

The application aliases short floats to single and long floats to double. A returned packet with single 1 and one with double 1 therefore differ. The predicates under test sometimes permit more than one result representation. For those cases the expression itself makes the choice and the observer compares the resulting truth value. A raw numeric return is checked exactly.

## Inventory and authorization

The [CL-006 inventory](../../../13/CTK-CL-006--compile-common-lisp-strings-and-characters/sources/inventory.tsv) has 1,443 entries from the numbers chapter. There are 1,437 verified original expressions. The six remaining names, UPGRADED-COMPLEX-PART-TYPE.1 through .6, lack direct verified source. The first step in this investigation joined the inventory to the [CL-011 packets](../../CTK-CL-013--common-lisp-conditions-restarts-and-debugger/sources/ansi-vm-cl011.tsv) and [CL-013 packets](../../CTK-CL-013--common-lisp-conditions-restarts-and-debugger/sources/ansi-vm-cl013.tsv). Those files contribute 64 and 90 disjoint numeric names. The Gate baseline on tree `e6fd723b397dd642` regenerated their SBCL packets and compared all 154 to the archived VM values before changing the wire format.

The [new manifest](../scripts/30-reviewed.tsv) is a strict addition. Names are unique and disjoint from the old tests. Restricting approval to a published manifest makes the selected domain reviewable even as the runtime gains more procedures.

| Group | New identities | Behavior observed |
| --- | ---: | --- |
| Ordinary | 263 | Direct values and predicate helpers, including complex arithmetic, comparisons, multiple values and generalized places |
| Arity | 103 | A PROGRAM-ERROR from a reviewed direct call |
| Overflow | 8 | Floating overflow while evaluating EXP and EXPT |
| Underflow | 8 | Floating underflow below the destination range |
| Integer parsing | 26 | Value and index, radix, bounds, argument order and keyword precedence |
| Parsing errors | 15 | Three argument errors and twelve parse errors |
| Angles | 42 | COERCE, PHASE and trigonometry, including signed imaginary zero |
| Macro expansion | 31 | The original lexical environment helper, including generalized places |
| Division helper | 7 | The original zero-value result, supplemented with independent signaling checks |
| MAPCAR | 3 | Applying EXP or LOG over a fixed finite input and observing list elements |
| Complex identity | 1 | The mixed =T and EQLT helper case CIS.1 |
| Upgrade arity | 2 | Both wrong argument count cases for UPGRADED-COMPLEX-PART-TYPE |
| **Total new** | **509** | **Prior results are counted separately.** |

### Why some registrations remain outside the comparison

Registration alone executes the pinned test harness definitions and collects the suite. Only an explicitly approved test body may be evaluated as a test. Original source text is located by the [CL-004 scanner](../../../13/CTK-CL-004--inventory-the-complete-common-lisp-ansi-registry/scripts/02-register.lisp). It reads each candidate without read-time evaluation and checks the body against the corresponding registered form. A verified literal can still depend on a later language feature or an unsupported setup. The runner records one blocking dependency per omitted identity. The dependency is a review aid. It does not prove the absence of other dependencies.

| First dependency | Identities | Evidence |
| --- | ---: | --- |
| LOOP in the expression | 590 | The registered expression contains a LOOP form, including generated iteration over shared numeric fixtures |
| Universe helpers | 67 | CHECK-TYPE-ERROR and CHECK-TYPE-PREDICATE traverse upstream sample universes |
| Random arithmetic helpers | 44 | Rounding helpers and random rational comparison depend on LOOP and generated inputs |
| Random state library | 20 | Operations and definitions deferred to CTK-CL-014D |
| Sequence functions | 18 | SOME, NOTEVERY, EVERY, removal and concatenation |
| Comparison helpers | 12 | Iteration over the upstream numeric sets, including nested pair traversal |
| Array machinery | 8 | Adjustable arrays, fill pointers, displacement or other array constructors |
| Binary search helpers | 8 | FLOAT-BINARY-SEARCH contains an iterative search |
| Lisp COMPILE | 5 | Compiling a lambda form inside Lisp |
| Class objects | 2 | FIND-CLASS applied to ARITHMETIC-ERROR |
| No verified source | 6 | Generated or unlocated registrations |
| **Total outside** | **780** | **774 located plus six unlocated.** |

The review inspected expression shapes and their supporting functions. For example, `FLOOR.1` looks like a direct function call, but `auxiliary/floor-aux.lsp` runs a thousand random trials. The comparison predicates in `auxiliary/numbers-aux.lsp` traverse pairs from the suite's numeric collections. Rewriting these algorithms as hand-selected examples would lose the identity of the original test. A separate generated test can exercise arithmetic invariants without claiming an upstream registration.

## Reproduction architecture

```text
CTK-COVERAGE-001 pinned tarball             CL-006 inventory
                 |                                |
                 |             old packets + reviewed name manifest
                 |                                |
                 +---------- registry.read(approved)
                                      |
                     source match + upstream expectation
                                      |
                 +--------------------+---------------------+
                 |                                          |
        SBCL evaluates registered form           VM evaluates raw source
        Original upstream helpers                Reviewed local setup
                 |                                          |
          ctk-value on each result               observe(session, words)
                 |                                          |
                 +---- require identical ordered packets ---+
```

The [runner](../scripts/30-numbers.mjs) imports `registry` and `observe` from [CTK-CL-011](../../../14/CTK-CL-011--common-lisp-execution-and-interactive-evaluation/scripts/04-differential.mjs). It checks the digest of both the archive and the reviewed identity manifest. The archive revision is `b9536e286dcff1c221c8aa8aa235e45d1cfc4b4b`, SHA-256 `751860c5cc616b4868b94fd8288cbb168347e061cff747504355d03fe36635c9`. The prior packets remain additional assertions. Each new identity runs in a fresh [Session](../../../../../../apps/common-lisp/src/world/session.ts). Helper definitions installed in that session persist until evaluation completes, but the next test starts with an independent World. Consume all borrowed words before closing or evaluating the next form.

```text
for each approved identity:
    verify the registered expression matches the original text
    let reference = observe SBCL values after checking the upstream expectation
    for a prior identity also require reference == saved VM values
    create a session and install only the required reviewed definitions
    let result = evaluate original body
    let actual = encode each returned word
    require actual.length == reference.length
    require actual[i] == reference[i] at each position
    close the session
require the observed identities to equal the approved set
```

The reader, expansion and code generation all execute in this VM path. An observation or setup error counts as a failure. The VM never reconstructs a result from SBCL's printed representation.

## Exact numerical observation

For a finite nonzero float, choose its precision in significant bits, its sign, a positive odd integer significand and a signed exponent of two. The mathematical value is `sign × significand × 2^exponent`. For zero the exponent and significand are both zero and the sign remains observable. For the two supported formats this representation determines the IEEE value exactly, including representable subnormals. The absence of NaN and infinity follows from the supported finite domain. SBCL uses INTEGER-DECODE-FLOAT. JavaScript inspects the sign, biased exponent and fraction bits using DataView. Normal numbers include an implicit leading one. Both implementations divide out factors of two from nonzero significands, increasing the exponent accordingly. This prevents a harmless difference in normalization from obscuring a numerical discrepancy.

| Observation | Token or packet | Meaning |
| --- | --- | --- |
| Single negative zero | `F24:-1:0:0` | Its sign is distinct from positive zero |
| Double 1.5 | `F53:1:3:-1` | Three times two to the power −1 |
| Smallest positive single | `F24:1:1:-149` | One quantum at the subnormal boundary |
| Smallest positive double | `F53:1:1:-1074` | The corresponding double boundary |
| EXPT.16 | `["#C(-1/24,23/108)"]` | One complex value with two exact fractions |
| ROUND.21 | `["2","-1/2"]` | Two results, an even quotient and negative remainder |
| INCF.ORDER.2 | `["18","3","1","2","3","#(18,2,3,4)"]` | Return value, argument side effects and mutated vector |
| /.ERROR.4 | `[]` | No values, distinguishable from one NIL |

The earlier observer uses EQUAL against the registered expectations. The six vector-returning tests produce new objects. A fresh vector cannot be EQ to its separately read expected vector. For two simple vectors use the upstream `rt::equalp-with-case` at `rt.lsp` lines 197–233 to check length, contents and EQL leaves. The old comparison still applies to all ordinary packet elements. Strings retain the prior code-point encoding.

The cost per fixed-width value is bounded by its precision. Removing factors of two takes at most one iteration per significand bit. For a list or vector the encoder visits each returned element. Large integers add the cost of conversion to decimal. The observer supports finite acyclic results and is not a general graph serializer. An independent comparison of speed would need scheduled timing on the benchmark host.

## Helper scope and weaknesses

The archive is the source of NOTNOT, NOTNOT-MV, EQLT, =T and EXPAND-IN-CURRENT-ENV. The latter calls MACROEXPAND with the active lexical environment. Six tests invoke NOTNOT through a quoted function name inside MAPCAR. Merely recording operator names would miss this dependency.

The [specialized EPSILON helper](../scripts/30-epsilon.lisp) implements the selected real floating cases with TYPEP. The original EPSILON uses ETYPECASE over a broader domain. The original active APPROX= at `auxiliary/ansi-aux.lsp` line 1139 divides absolute error by the larger of one and the magnitude of its first operand, then compares to its chosen epsilon. An older definition in a comment at line 1132 has a different tolerance. The runner selects the active function by its complete lambda list. These angular assertions establish the original predicate result. They are insufficient for a claim of correctly rounded transcendental results on arbitrary arguments.

The original `CIS.1` uses a short-circuit OR. Its first predicate asks whether the result equals one numerically. The alternative contains a one-argument call of the two-argument EQLT helper. The test body remains unchanged. Correct execution returns at the first predicate.

The VM uses the [reviewed recovery macro](../../CTK-CL-013--common-lisp-conditions-restarts-and-debugger/scripts/03-ansi-helper.lisp) for non-inline SIGNALS-ERROR calls. Each case requires its requested condition family. A generic thrown exception cannot satisfy this predicate.

The upstream `auxiliary/division-aux.lsp` returns zero values both on ordinary completion and after catching DIVISION-BY-ZERO. Seven unchanged upstream observations therefore need an independent check. Under heap stress and verification the supplementary program applies / to the same operands, plus a ratio, a double and a complex numerator with a zero divisor. It requires the correct condition type, the original operator and operand list, and completed UNWIND-PROTECT cleanup. Valid division must return the sentinel :MISSED and a type error must take a distinct :WRONG path. These are independent checks and contribute no additional ANSI names.


## Reference and early implementation failures

The first expanded SBCL reference stopped at EXP.ERROR.8 on tree `4fd160c16b2689b8`. The source chooses an argument for which EXP is below the minimum positive single float. The helper expects FLOATING-POINT-UNDERFLOW. In a fresh batch process the trap list contained OVERFLOW, INVALID and DIVIDE-BY-ZERO. A Gate probe confirmed that adding UNDERFLOW, retaining the other traps, let all 660 initial reference cases agree with their registered expectations on tree `541d77e99549581a`. The [driver](../scripts/30-reference.lisp) makes that setting explicit in its child process. It also preserves the safety declaration from the recovery comparison. The result establishes agreement under these conditions. Another implementation or another floating-point policy can yield different observations.

The early VM run on tree `1f4feab6d88f2bb4` took place after the integer and parsing changes and before the floating and complex kernels were installed in the machine. It passed all prior numeric names, the 26 normal integer parsing identities and the 15 parsing failure tests. In total 356 of the initial 660 observations matched. The other 304 comprised 300 execution errors and four failed observations. Four explicit floating division cases returned a condition record from the upstream helper when the old rational-only arithmetic rejected the argument. That object has no readable numeric token. Its attempted encoding failed. The [ledger](../sources/ansi-partial.tsv) preserves the distinction between missing values and a valid packet containing NIL.

The final review added three more bodies. CIS.1 uses two helpers in the same expression and the other two check the arity of UPGRADED-COMPLEX-PART-TYPE. The expanded manifest keeps every original identity from the first cohort. See the [initial packet list](../sources/ansi-reference-660.tsv) and [experiment excerpts](../sources/ansi-experiments.txt).

The next [run](../sources/ansi-registration.txt), on tree `2960cacb1d44f57f`, produced 621 matches and [42 missing bindings](../sources/ansi-registration-gaps.tsv). Forty angle tests reached COERCE and the two newly reviewed arity tests reached UPGRADED-COMPLEX-PART-TYPE. The operator and missing function diagnostics correctly failed the job. Registering these operations in the application resolved the outstanding cases without changing the selected expressions.

## Qualification result

Gate evaluated all three suites on the same local x64 tree, `7e1e43766b4a15e3`. The [submission](../sources/ansi-qualified.txt) records the three executed jobs and a 19-second wall interval for this request. Concurrent work changed the checkout during execution, so the submitted tree identifies the evidence. The wall interval includes setup and orchestration. Use a separate scheduled measurement for performance comparisons.

| Suite | Matched | Incremental identity count |
| --- | ---: | ---: |
| cl/vm-oracle | 800 of 800 | 800 |
| cl/ansi-recovery | 866 of 866 | 866 |
| cl/numbers | 663 of 663 | 509 |
| **Combined** | **2,329 successful comparisons** | **2,175 distinct identities** |

The [older suite summaries](../sources/ansi-previous.txt) include all six condition controls. The [numeric summary](../sources/numbers-summary.txt) shows identical SBCL and VM wire examples, the direct division witnesses and both negative controls. The [comparison table](../sources/numbers-results.tsv) records identity, review group, installed helpers, outcome, diagnostics, expected result packet and actual result packet. The [excluded table](../sources/numbers-outside.tsv) retains the source file, origin, known helper names and first dependency for every remaining registration. The two tables together contain 1,443 distinct numbers chapter names.

A useful first review is to locate ROUND.21, EXPT.16 and INCF.ORDER.2 in the comparison table and reconstruct the packets shown above. Then inspect the division helper and its independent witnesses. Finally, choose an exclusion such as FLOOR.1 and follow the helper definition to see why a direct call can require code from another chapter.

## Reproduce the comparison

From the repository root use a tmux session and coordinate local configuration links with other work in the checkout. The pinned archive is fetched by the existing CTK-COVERAGE-001 rule. This invocation uses Gate with the local x64 host. The inventory revision fixes the Lisp test sources. The executing host supplies the SBCL executable.

```sh
coverage=ttmp/2026/12/13/CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites
numbers=ttmp/2026/12/15/CTK-CL-014--common-lisp-numeric-tower-and-arithmetic
npm run -s gate -- link "$coverage/gate/74-inventory.ts"
npm run -s gate -- link "$numbers/gate/80-numbers.ts"
npm run -s gate -- link ttmp/2026/12/14/CTK-CL-011--common-lisp-execution-and-interactive-evaluation/gate/79-vm-oracle.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-013--common-lisp-conditions-restarts-and-debugger/gate/87-ansi-recovery.ts
npm run -s gate -- test --here --base 9619b91 --no-supersede --suites cl/numbers,cl/vm-oracle,cl/ansi-recovery
npm run -s gate -- unlink 79-vm-oracle.local.ts
npm run -s gate -- unlink 87-ansi-recovery.local.ts
npm run -s gate -- unlink 80-numbers.local.ts
npm run -s gate -- unlink 74-inventory.local.ts
```

The [Gate configuration](../gate/80-numbers.ts) declares the source, workspace, helper, inventory and observer dependencies. The [result extractor](../scripts/30-results.sh) consumes the completed cl/numbers job log as its only argument. It writes the compared and omitted tables in the ticket and checks their union for duplicates and missing names. It never evaluates Lisp. Use a completed request, since a stopped job has an incomplete inventory.

When adding identities, use the verified source and fixture definitions from the same archive revision. Check the ordinary success path, whether callbacks or macros can transfer control, the expected packet shape and which behavior the helper can actually detect. Update the manifest and its digest together. The current SHA-256 is `2f5991856a3213eca031bb8cd89560be612d3e729dbe6ed14b84e426fa0223e6`. Run the new selection together with the earlier cases. Treat any change in a previously observed identity as a finding.


## Later

- Revisit iteration and random test fixtures once LOOP and reproducible random states are available. Keep the original algorithms and account for each helper's workload.
- Add array, sequence, class and in-language compilation cases alongside the corresponding implementations and review each test's setup.
- Recover the six unlocated entries by tracing the source-generation macros and checking the reconstructed bodies against the registration data.
- Reuse the original ETYPECASE and SIGNALS-ERROR implementations when the dependencies they require exist in the VM. Keep the same independent control cases.
- Qualify additional numerical accuracy claims with independent bounds or high-precision results. Agreement on APPROX= alone establishes only the selected assertions.
