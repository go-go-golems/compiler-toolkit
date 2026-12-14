# Chibi R7RS-small coverage

CTK Scheme matches **727 of 1,240** reference assertions on Mid. The pinned [Chibi suite](https://github.com/ashinn/chibi-scheme/blob/3e5654a8226770679848c692fc14f228a8c57269/tests/r7rs-tests.scm) passed all 1,240 on Chibi. These totals measure this corpus. The [language standard](https://standards.scheme.org/) has no corresponding percentage score.

| R7RS section | Pass | Fail | Unsupported | Untested | Total |
|---|---:|---:|---:|---:|---:|
| 4.1 Primitive expression types | 27 | 0 | 0 | 0 | 27 |
| 4.2 Derived expression types | 62 | 9 | 3 | 0 | 74 |
| 4.3 Macros | 26 | 0 | 0 | 0 | 26 |
| 5 Program structure | 15 | 0 | 0 | 0 | 15 |
| 6.1 Equivalence Predicates | 25 | 0 | 0 | 0 | 25 |
| 6.2 Numbers | 158 | 6 | 59 | 0 | 223 |
| 6.3 Booleans | 18 | 0 | 0 | 0 | 18 |
| 6.4 Lists | 64 | 0 | 1 | 0 | 65 |
| 6.5 Symbols | 17 | 0 | 0 | 0 | 17 |
| 6.6 Characters | 79 | 0 | 0 | 0 | 79 |
| 6.7 Strings | 130 | 0 | 0 | 0 | 130 |
| 6.8 Vectors | 42 | 0 | 1 | 0 | 43 |
| 6.9 Bytevectors | 39 | 0 | 0 | 0 | 39 |
| 6.10 Control Features | 25 | 0 | 6 | 3 | 34 |
| 6.11 Exceptions | 0 | 0 | 30 | 0 | 30 |
| 6.12 Environments and evaluation | 0 | 0 | 4 | 0 | 4 |
| 6.13 Input and output | 0 | 0 | 378 | 0 | 378 |
| 6.14 System interface | 0 | 0 | 13 | 0 | 13 |
| **Total** | 727 | 15 | 495 | 3 | 1240 |

## Reading the results

Each row in [coverage.tsv](coverage.tsv) identifies the enclosing [source form](r7rs-tests.scm) by line number and the event within it, starting at one. For example, `1099.3` checks the value after changing a pair's tail to 4. [reference.txt](reference.txt) records Chibi's expected values in the same order. The 1,106 forms generate 1,240 events. Section 6.13 includes the read and numeric syntax subgroups.

- **Pass** means CTK produced the expected observable result. This includes all 27 previously selected cases.
- **Fail** means a mismatched result or unexpected runtime failure. Inspect the current failures below.
- **Unsupported** records a source diagnostic during CTK compilation, including unsupported syntax in test helpers. The first diagnostic may obscure later problems or reflect a compiler bug.
- **Untested** means an observation could not be verified. Lines 1667–1669 produce untyped traps for invalid `apply` calls. CTK cannot establish that a Scheme condition was raised.

| Source | Observation |
|---|---|
| [199](r7rs-tests.scm#L199), [916–917](r7rs-tests.scm#L916), [1044](r7rs-tests.scm#L1044) | Inexact quotients replace exact rational results. |
| [207–231](r7rs-tests.scm#L207), [834](r7rs-tests.scm#L834) | Large powers overflow before the root or comparison. |
| [1033](r7rs-tests.scm#L1033), [1045](r7rs-tests.scm#L1045) | Negative square root yields NaN. A negative exponent needs a denominator outside the integer range. |

## What the gate checks

The regular Scheme suite, in both checks modes, verifies the event list and the status of every case. A newly passing case also requires review. A green gate means the reviewed baseline holds. No Chibi installation or network access is needed for the regular suite.

[The index](cases.ts) isolates each assertion with its setup, preserving earlier calls within a group. The runner discards the expected expression. CTK reads vector literals directly. Bytevector comparisons normalize Chibi's hexadecimal bytes to decimal. It compiles the actual expression and compares its result with the independent Chibi record. [The comparator](survey.ts) retains the raw numeric tag for scalar exactness. For inexact expectations it uses Chibi's [relative or absolute tolerance](https://github.com/ashinn/chibi-scheme/blob/3e5654a8226770679848c692fc14f228a8c57269/lib/chibi/test.scm#L394) of `1e-5`. Compound results use CTK's printed representation, with a decimal point for nested integral doubles. The tests exercise isolated forms on Mid. They do not establish whole-library import behavior, Wasm or native conformance.

## Reproducing the measurement

From the repository root, use the [ticket configuration](../../../../ttmp/2026/12/13/CTK-SCHEME-004--run-the-complete-chibi-r7rs-suite-against-ctk-scheme/gate/74-chibi.ts) to regenerate the full report and verify the oracle. The reference job needs a C compiler, make and the checksum-verified Chibi source archive. A cold cache needs network access. The script runs the original suite, instruments a second copy with a reporter and compares the resulting event file with the committed fixture.

```sh
npm run gate -- link ttmp/2026/12/13/CTK-SCHEME-004--run-the-complete-chibi-r7rs-suite-against-ctk-scheme/gate
npm run gate -- test --here --base 0a52d74 --suites scheme/chibi-reference,scheme/chibi,test/apps/scheme,typecheck/apps/scheme
npm run gate -- unlink
```

In the `scheme/chibi` job log, `sed -n 's/^CASE //p'` extracts the TSV and `sed -n 's/^TABLE //p'` extracts the Markdown table. Review changes before updating either. Changing the [vendored source](r7rs-tests.scm) requires reviewing the line index and rerunning the reference capture. The [Chibi license](COPYING) accompanies the corpus.

## Historical audit of the initial 964 rejections at 3963806

The 964 assertions come from 837 outer forms. The first diagnostic is an unbound identifier in 700 cases (152 distinct spellings), an expected identifier in 234 and a different diagnostic in 30. An identifier may denote a missing library binding, unsupported syntax or a literal CTK tokenized as a name.

Section 6.13 includes 63 ordinary port operations, 94 read syntax assertions and 221 numeric syntax assertions. Of the latter, 220 hit the ellipsis in the two test helper macros before exercising any conversion. A separate `string->number` check at line 2465 hits an unbound procedure. Expanding the helpers would expose further dependencies on reading, writing, ports and numeric representation.
