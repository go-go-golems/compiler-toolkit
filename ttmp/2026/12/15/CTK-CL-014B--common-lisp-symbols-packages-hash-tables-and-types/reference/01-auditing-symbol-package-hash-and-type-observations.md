---
Title: Auditing symbol package hash and type observations
Ticket: CTK-CL-014B
Status: active
Topics:
    - frontend
    - testing
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Evidence, provenance and replay for 1,954 reviewed original expressions in four chapters."
LastUpdated: 2026-12-15T13:38:51.027973782-05:00
WhatFor: "Separate direct comparisons from upstream-only results, fixture changes and pending work."
WhenToUse: "Before extending qualification to another chapter or interpreting the total."
---

# Auditing symbol package hash and type observations

## What the number means

The four chapters account for 2,429 of the 21,829 registered tests. This audit checks a fixed set of original bodies on the live bytecode machine. A body earns a paired observation when the external Lisp agrees with the archive's expected values and the VM returns the same number of values in the same order with matching encoded contents. This is a differential run. Passing it does not establish conformance for all argument types, side effects, compilation modes or helper implementations.

| Chapter | Registrations | Verified source | Executed here | SBCL paired | Already counted | New paired |
|---|---:|---:|---:|---:|---:|---:|
| Symbols | 1,145 | 1,145 | 1,113 | 1,112 | 40 | 1,072 |
| Packages | 500 | 338 | 305 | 304 | 4 | 300 |
| Hash tables | 158 | 158 | 118 | 117 | 0 | 117 |
| Types and classes | 626 | 552 | 418 | 414 | 7 | 407 |
| Total | 2,429 | 2,193 | 1,954 | 1,947 | 51 | 1,896 |

Together with the 5,756 distinct earlier observations through CL-014A the union contains **7,652 distinct paired matches**. This is 35.1% of the pinned registry by registration count. In particular, 978 tests check whether a name is exported from COMMON-LISP and has a suitable property list. An implementation may pass such a test before its function is callable. Do not use this fraction as an estimate of completed compiler work.

### Reading one row

Look up `LIST-ALL-PACKAGES.2` in [the execution ledger](../sources/40-results.tsv). Its fixture list contains the package definitions and helper functions required before evaluation. The body checks inclusion of the CL, CL-USER, KEYWORD, A, REGRESSION-TEST, CL-TEST and B packages. Only setting up REGRESSION-TEST when installing a printing helper had once returned NIL here. This was an error in the preparation of the VM session. Changing SUBSETP to skip missing packages would have concealed it.

`history` records `prior`, `new` or `upstream-only`. The latter seven identities use [the archive's own declared expectations](../sources/40-upstream-only.tsv) and no comparison credit. Two separate issues occur.

- MAKE-SYMBOL.11, INTERN.3 and SXHASH.8 use a length-zero vector of NIL element type. The two SBCL builds reject it as a string or disagree on the required observation. The VM accepts it and treats its visible string as empty. The [string type definition](https://www.lispworks.com/documentation/HyperSpec/Body/t_string.htm) covers vectors whose actual element type is a subtype of CHARACTER. The [earlier array probe](../sources/array-string-recheck.jsonl) now records this difference explicitly.
- SUBTYPEP.MEMBER.17 and .18 and SUBTYPEP.EQL.1 and .2 construct pairs of copied strings or lists. The values may have identical contents while representing different identities. The VM's disjointness answers match the declared results. The reference checker reports mismatches.

The current CL-004 wire representation for a reference failure carries the printed expected values for these simple packets. The review grants exceptions by exact identity. If an additional case lacks an SBCL result, the suite fails and the new case requires investigation. A future result containing arbitrary strings or spaces inside compound symbol names needs a length-delimited packet representation.

## Preparation and limits

[40-reviewed.tsv](../scripts/40-reviewed.tsv) is a complete ordered disposition map. Both the archive and the manifest have pinned digests. A successful parse alone never admits a new test for execution. The [deferred ledger](../sources/40-outside.tsv) accounts for the other 475 registrations.

| First dependency | Count | Follow-up |
|---|---:|---|
| Generated or unlocated form | 234 | Reconstruct the generating environment and record provenance |
| Unverified literal | 2 | Relate the exact source form to the registered test |
| LOOP syntax | 143 | Load the CL-014D implementation |
| Class or structure definitions | 50 | Reconstruct the hierarchy in CL-015, including TAC-3 |
| Full set of specimen objects | 31 | Supply the original type and symbol universe |
| Iteration helper | 13 | Install the complete auxiliary definitions |
| Pathname object | 1 | Execute after CL-014C |
| Random type generator plus LOOP | 1 | Preserve generator and random state in CL-014D |

The numbers describe the first dependency only. A source-generator repair may uncover another requirement. For example, all seventeen TAC-3 bodies mention named class types. Eight matched by accident when those classes were absent. These successes have been removed from the eligible set along with the nine disagreements.

Each body runs in a fresh world. The runner sets up CL-TEST and REGRESSION-TEST. The package cases receive eight original package specifications and selected upstream helpers. The helper selector is visible in `40-ansi-identity.mjs`. Of the 1,954 bodies, 124 need no listed helper. The other 1,830 use at least one fixture. Three substitutions deserve explicit review.

1. The check for each of the 978 standard names uses the archive predicate and walks the entire property list. TAGBODY takes the place of the LOOP control clauses. An isolated negative control checks a missing export and then injects a private indicator followed by two visible ones. The output has to preserve the visible indicators in order.
2. The 163 forms requiring the printable-object helper use the existing unescaped printer on the VM. Full formatted output and pretty layout remain separate tests. This specialization does not verify the whole upstream auxiliary library.
3. Thirteen cases use the first unused import fixture name. The reference driver verifies the original generator returned `ITP-1`. Fresh VM sessions have no such package.

SBCL evaluates the registered body with its prepared environment. The VM reads the independently captured original source. The observer distinguishes no values from one NIL, uses the printer for qualified symbols, encodes character codes for strings and preserves the exact binary significand, exponent, sign and precision of floating values. A count of registrations says nothing about the size of a single packet.

## Reproduction

Run from the repository root. [05-replay.sh](../scripts/05-replay.sh) checks that a link is free before it creates one. Its cleanup removes only links acquired by this invocation. The script uses the scoped Gate client from the roadmap ticket. Request `r7033` ran 28 combined items, including earlier archive batches and the current identity studies. The [local summary](../sources/40-summary.txt) and the [tail of the remote log](../sources/40-uu-summary.txt) agree on the current batch.

```sh
ticket=ttmp/2026/12/15/CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types
bash "$ticket/scripts/05-replay.sh"
```

For a new catalog, link the inventory and the 62 script in an unused worktree. Issue `test --base df8f90a --no-supersede --suites cl/identity-catalog` through Gate. To rerun just the selected cases use `cl/ansi-identity`. Preserve the corresponding raw job logs. The following steps read completed log files. They perform no Lisp evaluation.

```sh
python3 "$ticket/scripts/40-review.py" /path/to/raw-catalog-log
git diff -- "$ticket/scripts/40-reviewed.tsv"
python3 "$ticket/scripts/40-results.py" /path/to/raw-identity-log
```

The postprocessor checks uniqueness, registration coverage, exact VM and reference packets, the permitted origin of each expected result and completion of the negative control. Review proposed manifest changes before updating its digest. A fresh digest is an authorization decision about executable Lisp source.

## Further evidence

- [Integrated observation packets](../sources/40-integrated.jsonl) compare initialization through evaluation with cross-world file loading under allocation stress.
- [The sizing experiment](../sources/03-hash-lifecycle.csv) compares 32 timed table lifecycles on uu. Pre-sizing eliminated ten resizes without demonstrating a reliable wall-clock advantage.
- [The implementation guide](../design-doc/01-implementing-package-identity-hashing-and-type-relations.md) covers representation, algorithms and boundaries. The diaries for package visibility, type proof and table ownership record independent tests that earn no extra registration count.
