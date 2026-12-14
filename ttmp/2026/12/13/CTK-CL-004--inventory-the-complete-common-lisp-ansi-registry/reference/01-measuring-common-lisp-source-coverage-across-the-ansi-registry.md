---
Title: Measuring Common Lisp source coverage across the ANSI registry
Ticket: CTK-CL-004
Status: active
Topics:
    - testing
    - backend
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "How a pinned test registry distinguishes source verification, reader coverage and harness dependencies."
LastUpdated: 2026-12-13T21:13:27.339086772-05:00
WhatFor: "Compare implementation priorities."
WhenToUse: "Reviewing or extending CTK-CL-004."
---

# Measuring Common Lisp source coverage across the ANSI registry

A language test measures several systems at once. A Lisp reader must recognize the source. The test harness must register and prepare the expression. The implementation must assign meaning to the form and produce a result that an observer can compare. These requirements explain the difference between the **21,829 named entries** in the pinned ANSI suite and the **146 verified expressions** in the CTK Common Lisp compiler at commit `f180a1d`. The other 21,683 entries each have a recorded compiler refusal.

The question for a compiler developer is which missing capability to implement next. This chapter develops an answer from a reproducible inventory of individual expressions. It uses the source compiler in `apps/common-lisp`, SBCL and the shared CTK Mid executor. The result measures expression coverage against one suite revision. It cannot certify an implementation of the ANSI standard.

## Defining the population

A declaration in a source file and a registered test are different units. A macro can generate an entire family of tests. Conversely, reader conditionals can hide a declaration on a particular implementation. Counting occurrences of `DEFTEST` would give the wrong denominator. CTK-COVERAGE-001 already records the count obtained by loading [revision b9536e2](https://github.com/sbcl/ansi-test/tree/b9536e286dcff1c221c8aa8aa235e45d1cfc4b4b) into SBCL. The inventory reuses that loader and its chapter assignments. It checks the archive digest before loading the trusted registration code.

SBCL registered 21,823 pending names, four disabled names and two names omitted by the suite driver. For each registry record the collector attempts to find a line beginning with a literal declaration. It reads the name and expression with read-time evaluation disabled. It accepts the source span only when the name, chapter and printed expression agree with the registered entry. A simple string search would confuse comments, nested expressions and optional metadata. Using the Lisp reader also provides the end position of the expression.

| Source evidence | Entries | Compiler input |
| --- | ---: | --- |
| Matched literal declaration | 17,015 | Original expression text |
| Literal candidate without proof of agreement | 22 | Printed registered form |
| Generated or unlocated | 4,792 | Printed registered form |

The latter two groups measure acceptance of registered syntax only. A generated expression may contain an implementation-specific object or a printed name that never appeared in the file. This distinction matters most in chapters such as structures, where only 115 of 1,394 names have matched literal expressions. Future changes to source recovery can move a name between groups without changing the compiler.

## Establishing a positive result

Each expression goes through `compileSource`, including the 4,814 printed forms. The compiler reads, resolves, lowers to Mid and verifies the resulting program. The source for CATCH.11 includes its upstream function definition. Every other acceptance in this measurement needs only the original expression. A new successful compilation becomes a comparison gap until the name has an independent review.

The execution boundary is explicit. The archive is trusted at its pinned digest and executes initialization during registration. The observer evaluates only reviewed expressions, currently the 127 in the earlier CTK-CL-003 result plus 19 inspected after the first full probe. It checks the full value sequence from SBCL against the suite's own expectations. The CTK runner then instantiates the compiled Mid program and decodes the result count and payload. Comparing sequences preserves the distinction between zero values, one NIL value and several values. This check includes symbol identities as names and signed integers represented as BigInt in the host.

A deliberately corrupted SETQ.1 expectation demonstrated the distinction between a successful compilation and a verified result. Mid returned one NIL value. Replacing the expected value with 42 caused the gate to reject the job. After removing the fault the narrowed inventory checkpoint passed. The 146 comparisons span 138 data and control flow expressions, six numeric expressions and two miscellaneous expressions. None required a translated test body. Other targets and ANSI harness behavior remain separate verification problems.

## Separating syntax from test infrastructure

A compiler exposes one error first. A missing reader token can prevent discovery of a missing function in the same expression. The collector therefore keeps both the first reported blocker and a second set of syntactic observations made on SBCL's registered form. It recognizes calls to test helpers, records operator families and treats a quoted list as data. It visits each cons at most once so that circular test data cannot cause an unbounded traversal. A syntactic observation is a clue. Binding lists and macro arguments can resemble calls.

The first experiment with helper signatures asked whether a body could compile if the resolver recognized its helper names. For eligible originals with unresolved calls, the probe adds declarations matching the observed argument counts. It discards the resulting program. This removes a name-resolution obstacle without supplying any actual helper behavior. The experiment found 299 such bodies, including 71 for which SUBTYPEP* was the only identified helper. A function that really implements that helper still needs type semantics.

| Mutually exclusive outcome | Names |
| --- | ---: |
| Reader rejection with helper evidence | 6,727 |
| Reader rejection without helper evidence | 6,196 |
| Other language rejection with helper evidence after the signature experiment | 4,708 |
| Other language rejection without helper evidence | 3,753 |
| Accepted only with discarded helper signatures | 299 |
| Accepted but awaiting comparison | 0 |
| Verified original expression | 146 |

Reader failures account for 12,923 names. Of these, 5,385 first encounter string syntax and 3,287 encounter a dispatch marker, often the syntax for a function designator. Another 2,583 rejections occur at the restriction on literal atoms. These figures identify where work stops today. They cannot predict the number of complete comparisons a single reader improvement will add.

## Selecting the next compiler change

Restrict attention to the rejected original expressions. For each syntactic family, count the expressions that contain the family, then count the expressions that exhibit no other tracked family. The first column overlaps. The second column excludes the interactions that were detectable by the collector.

| Family | Occurs in an original | Only recorded family |
| --- | ---: | ---: |
| Harness | 9,150 | 1,173 |
| List data and operations | 7,432 | 372 |
| Procedures | 4,724 | 156 |
| Strings and characters | 4,371 | 348 |
| Iteration | 3,315 | 287 |
| Arrays | 2,852 | 192 |

The highest apparent opportunity is the harness. Its most frequent helper, SIGNALS-ERROR, occurs in 2,801 blocked entries across all origins. Implementing it requires including condition behavior in the observation protocol. A signature substitution would manufacture a success. In contrast, immutable cons cells add a concrete language capability used in source literals, argument construction and returned values. Lists have the largest single-family count among these language features. CTK-CL-005 should implement those cells, preserve identity and evaluation order, add structural observations, then repeat this measurement. The 372 cases are a selection aid. The observed change in verified names must come from a fresh run.

## Reproducing the measurement

Use the source and ticket files at `f180a1d`. Run the commands in a tmux session with the gate data cache available, Node and SBCL installed. The linked CTK-COVERAGE-001 configuration supplies the existing archive fetch. The second link adds only this inventory suite.

```sh
npm run -s gate -- link ttmp/2026/12/13/CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites/gate
npm run -s gate -- link ttmp/2026/12/13/CTK-CL-004--inventory-the-complete-common-lisp-ansi-registry/gate
CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- checkpoint --here --base 5490a1b --suites cl/coverage --no-supersede
python3 ttmp/2026/12/13/CTK-CL-004--inventory-the-complete-common-lisp-ansi-registry/scripts/04-save.py PATH_TO_CL_COVERAGE_JOB_LOG OUTPUT_DIRECTORY
npm run -s gate -- unlink
```

The saved [per-name table](file:///home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/13/CTK-CL-004--inventory-the-complete-common-lisp-ansi-registry/sources/inventory.tsv) retains chapter, registration state, origin, matched path, status, first blocker, classification, helper names and hints. The [summary](file:///home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/13/CTK-CL-004--inventory-the-complete-common-lisp-ansi-registry/sources/summary.json) contains the chapter counts and all category frequencies. Compare runs by joining on name and examining transitions into and out of the verified group. Keep unreviewed compile successes separate until an independent observation is available.
