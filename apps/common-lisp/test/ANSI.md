# Common Lisp language coverage

## Ordered executions of the original tests

The [CL-018 qualification](../../../ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/reference/92-release-decision-candidate-matrix-and-reproducible-evidence.md) records the release candidate at `d088918`. The runner loads the original RT registry in a fresh Lisp world and calls each active test in order. The four profiles are the VM and native deployments on Linux x86-64 and AArch64. All four matched 21,818 of 21,828 executed tests. They agreed by identity and reported the same ten differences.

- CTK registers 21,830 names and the driver omits `LOAD-PATHNAME.1` and `LOAD-TRUENAME.1`. SBCL shares 21,829 registrations with CTK, disables four additional cases and has one interrupted execution.
- The [unmodified failures](../../../ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/15-vm-x64.json) include four final loop indices, five field-width cases and a randomized exponential-format case. The [printer study](../../../ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/reference/85-qualifying-composite-streams-and-the-common-lisp-printer.md) compares fixed arguments and exact fractions.
- Each native profile made a generated invocation during 21,795 cases. The [native scope table](../../../ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/15-native-scope.tsv) lists all 33 cases without one and the single case with a time-dependent call count.
- The [reproduction procedure](../../../ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/reference/92-release-decision-candidate-matrix-and-reproducible-evidence.md#rebuild-the-tables-from-the-archived-receipts) regenerates all tables from the four receipts. Test coverage is specific to the identified compiler. The earlier selections below answer narrower historical questions and do not increase these totals.

## Historical calling convention tests

The [offline tests](ansi.test.ts) execute 24 independently expressed [typed forms](ansi.ts) with CTK's Mid interpreter. Their inputs and expected sequences correspond to named tests by Paul Dietz in [SBCL's ANSI test tree](https://github.com/sbcl/ansi-test/tree/b9536e286dcff1c221c8aa8aa235e45d1cfc4b4b/data-and-control-flow) at `b9536e286dcff1c221c8aa8aa235e45d1cfc4b4b`. The [suite README](https://github.com/sbcl/ansi-test/blob/b9536e286dcff1c221c8aa8aa235e45d1cfc4b4b/README) describes the conformance project. The [Common-Lisp.net survey](https://www.common-lisp.net/implementations/) shows how implementations report results.

| File at that revision | Case suffixes | ABI observation |
|---|---|---|
| [values.lsp](https://github.com/sbcl/ansi-test/blob/b9536e286dcff1c221c8aa8aa235e45d1cfc4b4b/data-and-control-flow/values.lsp) | 0, 1, 2, 3, 4, 10, 15, 19 | Count and order through nineteen results |
| [if.lsp](https://github.com/sbcl/ansi-test/blob/b9536e286dcff1c221c8aa8aa235e45d1cfc4b4b/data-and-control-flow/if.lsp) | 1, 2, 3, 5, 6, 7 | Selected branch forwards the complete sequence |
| [catch.lsp](https://github.com/sbcl/ansi-test/blob/b9536e286dcff1c221c8aa8aa235e45d1cfc4b4b/data-and-control-flow/catch.lsp) | 3, 4, 5, 7, 8, 11 | Fallthrough, escaping zero or multiple results, and a transfer from a named callee |
| [progn.lsp](https://github.com/sbcl/ansi-test/blob/b9536e286dcff1c221c8aa8aa235e45d1cfc4b4b/data-and-control-flow/progn.lsp) | 5, 6 | Earlier results discarded |
| [multiple-value-prog1.lsp](https://github.com/sbcl/ansi-test/blob/b9536e286dcff1c221c8aa8aa235e45d1cfc4b4b/data-and-control-flow/multiple-value-prog1.lsp) | 4, 5 | First result sequence preserved during later effects |

## Translation limits

Every case asserts the entire result array. The empty array and the single integer zero are observably different. The original bodies execute under SBCL in the separate source audit. CTK gets resolved forms. These earlier offline translations bypass the source reader. The direct comparison below exercises it.

- Symbol payloads `A B C D E GOOD BAD` receive distinct integers −1 through −7 in that order. The cases never perform operations on those objects. The tag becomes a single matching keyword.
- Literal truth values in `IF` become integer equality tests with the corresponding outcome. Branch selection is covered. Lisp truth and object representation are outside the test.
- Bodies are grouped into binary sequences. For the one-form `PROGN` and `MULTIPLE-VALUE-PROG1` cases an extra empty `VALUES` supplies an effect-free prefix or suffix. These translations cannot establish one-form syntax support.
- Case `multiple-value-prog1.5` uses two isolated special cells for the uncaptured local counters. The increments become addition and assignment. This tests saved values during mutation. It cannot distinguish lexical from dynamic binding.
- `catch.11` retains a separate called function. The cases requiring macros, implicit `NIL` results, cons mutation, tag bodies and condition handling were excluded.

## Provenance and replay

The selected files identify Paul Dietz as author. Neither their headers nor the pinned README gives a redistribution license for these tests. [The notice on the RT harness](https://github.com/sbcl/ansi-test/blob/b9536e286dcff1c221c8aa8aa235e45d1cfc4b4b/rt.lsp) applies to that file. The repository contains no upstream Lisp source or RT harness. The optional [ticket audit](../../../ttmp/2026/12/13/CTK-CL-002--cross-function-common-lisp-values-and-exits/design-doc/01-a-common-lisp-calling-convention-for-values-and-transfers.md#ansi-control-tests) fetches the five pinned files into the gate's third-party cache and checks SHA-256 before evaluating the selected original bodies with SBCL. The regular app tests are offline.

## Direct source comparison

CTK-CL-003 checks **127 original expressions** from 265 top-level `deftest` forms in 20 reviewed control files at the same pin. The 127 include every one of the 24 earlier translations. The denominator for the complete registered suite is 21,829. Read [the ticket's evidence](../../../ttmp/2026/12/13/CTK-CL-003--compile-common-lisp-source-and-lexical-bindings/sources/ansi-output.txt) for every observed sequence. No upstream source is distributed here.

The [selection](../../../ttmp/2026/12/13/CTK-CL-003--compile-common-lisp-source-and-lexical-bindings/scripts/01-ansi.mjs) names each reviewed case. The script checks the archive digest before extraction. SBCL executes those bodies with read-time evaluation disabled and verifies their complete output against the original expected values. CTK's reader independently consumes the original text of each matching expression plus the explicitly named helper for `catch.11`. The comparison distinguishes empty results, NIL, negative numbers, keywords and symbols. Exclusions include aggregate data, macro environments, uninterned symbols, condition tests and tagbody.

From the repository root, on a system with SBCL and the gate's third-party cache available, replay with

```sh
npm run -s gate -- link ttmp/2026/12/13/CTK-COVERAGE-001*/gate
npm run -s gate -- link ttmp/2026/12/13/CTK-CL-003*/gate
npm run -s gate -- test --here --base origin/main --suites cl/source --no-supersede
npm run -s gate -- unlink 75-ansi-source.local.ts
npm run -s gate -- unlink 74-inventory.local.ts
```

## Initial static compilation inventory

The [full inventory](../../../ttmp/2026/12/13/CTK-CL-004--inventory-the-complete-common-lisp-ansi-registry/index.md) accounts for all 21,829 registered names. After [list support](../../../ttmp/2026/12/13/CTK-CL-005--compile-quoted-lists-and-cons-cells-in-common-lisp/index.md), the compiler verified 232 original expressions plus 17 with specialized helpers. [Text support](../../../ttmp/2026/12/13/CTK-CL-006--compile-common-lisp-strings-and-characters/index.md) raises those counts to 408 and 27 respectively. One accepted printed form lacks literal evidence. The earlier static compiler declined the remaining 21,393 names in that experiment. Do not add the historic selections to these counts.

Reproduce the measurement in a tmux session using the same third-party cache as above.

```sh
npm run -s gate -- link ttmp/2026/12/13/CTK-COVERAGE-001*/gate
npm run -s gate -- link ttmp/2026/12/13/CTK-CL-004*/gate
npm run -s gate -- checkpoint --here --base 30aa102 --suites cl/coverage,test/apps/common-lisp,typecheck/apps/common-lisp --no-supersede
npm run -s gate -- unlink 76-ansi.local.ts
npm run -s gate -- unlink 74-inventory.local.ts
npm run -s gate -- unlink 76-test262.local.ts
```

The gate reads reviewed names explicitly. A newly compilable source expression requires an independent source review before it can run. The table distinguishes specialized predicate helpers from the ordinary source results, including the upstream CATCH.11 function.

## Interactive bytecode and I/O

CL-014C's [review](../../../ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/reference/01-reviewing-input-and-output-conformance-and-reader-measurements.md) counts the union of distinct paired comparisons for the interactive implementation separately from the earlier closed compiler. The total through CL-014C was 8,812 of 21,829 registered names. Among 1,184 selected I/O programs, 1,176 were paired with SBCL on the review host, 16 of those had earlier matches, and eight could be compared only with the original expected result. The [ledger](../../../ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/sources/40-results.tsv) preserves both observations and the provenance of each case. Use [the combined replay](../../../ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/scripts/05-replay.sh) for this milestone.

## Library and object layouts

The CL-014D [matrix](../../../ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/sources/40-coverage.tsv) counts each registry name once across the interactive implementation's reviewed runs. The [original forms](../../../ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/sources/40-results.tsv) contribute 4,001 new three-way matches with the registered answer and SBCL. Another 2,164 matches repeat earlier results. Among the 62 without a confirming reference, 54 agree with the registered expectation, seven disagree with it in the same way as SBCL, and one fails the same assertion in both implementations.

The independent [generated structure ledger](../../../ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/sources/21-results.tsv) contributes 1,186 additional matches. The union reaches **13,999 of 21,829** registered names. This includes 978 symbol presence checks. It measures selection and agreement on the stated fixtures. It does not establish full ANSI support. The earliest translated examples, supplemental VM tests and the earlier closed compiler belong to different counts.

Use the ticket's [Gate replay](../../../ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/scripts/05-replay.sh) from the repository root for the cumulative suites. It expects the same private test hosts as the repository Gate. The [guide](../../../ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/design-doc/01-building-a-common-lisp-library-in-the-language-it-serves.md) explains local review, direct and generated cases, the role inventory and known differences.

## System and host observations

The [CL-015 ledger](../../../ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/sources/42-coverage.tsv) reached 15,040 distinct names. Its documentation sweep still encountered an unavailable function. In CL-017 the full [environment group](../../../ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/39c-results.txt) ran 209 cases twice. The two APROPOS arity cases document a difference from SBCL. A [separate workload](../../../ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/50-results.txt) loaded 77 original system-construction cases and ten file-date cases using RT and a private filesystem. All 87 matched the archive on both VM and native with checks on and off. SBCL matched 84. The upstream driver omits two loader variables, and `COMPILE-FILE.2` differs on a style warning.

The [identity join](../../../ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/51-ledger.py) removes 66 overlapping cases from these 296 names. The [historical union](../../../ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/51-coverage.tsv) stands at 15,270 out of 21,829. It establishes a history of matching observations. No single revision or architecture can inherit that result without a replay.
