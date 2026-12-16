---
Title: Reviewing input and output conformance and reader measurements
Ticket: CTK-CL-014C
Status: active
Topics:
    - frontend
    - testing
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Provenance, packet checks, residuals and timed comparisons of five sources for the same Reader."
LastUpdated: 2026-12-15T14:33:40.260526484-05:00
WhatFor: "Check the scope of the I/O implementation and reproduce the measurements."
WhenToUse: "Before changing the reader, printer, files, or selection of upstream tests."
---

# Reviewing input and output conformance and reader measurements

## Interpreting the evidence

The [selected programs](../scripts/40-reviewed.tsv) exercise the live bytecode implementation. There are five I/O chapters in the pinned suite. The execution count includes a case only when the registrar found its literal name, matched the body against the registered form, found the test pending and found its ID in the reviewed manifest. The host reference and the toolkit both evaluate the original body. The [summary](../sources/40-summary.txt) distinguishes an independent SBCL comparison from a comparison against the expected result supplied by the test author.

| Chapter | Registered | Verified original | Executed | SBCL comparison | Earlier overlap | New paired |
|---|---:|---:|---:|---:|---:|---:|
| Streams | 803 | 546 | 484 | 479 | 12 | 467 |
| Pathnames | 214 | 214 | 136 | 136 | 0 | 136 |
| Files | 87 | 87 | 77 | 77 | 0 | 77 |
| Reader | 674 | 165 | 146 | 146 | 0 | 146 |
| Printer | 2,398 | 801 | 341 | 338 | 4 | 334 |
| Total | 4,176 | 1,813 | 1,184 | 1,176 | 16 | 1,160 |

All 1,184 results agreed with the suite on the completed local run. Starting with the 7,652 distinct paired observations through CL-014B, the union now contains **8,812** of **21,829** registrations. A paired observation can exercise several language features or just one property of a symbol. A count of registrations and a count of implemented operations answer different questions.

The [ledger](../sources/40-results.tsv) retains actual and expected packets. History is `prior` if a previous release already counted the case, `new` if this is its first successful pairing, or `upstream-only` if SBCL could not establish a result for this case on the review machine. For example, `FILE-POSITION.4` observes the initial position, the first character and whether the position then increased. A returned character is encoded by its scalar value. The transaction includes more information than the final printed value.

### Contents and representation

The reference package RT compares the length and contents of vectors recursively. It does not require identical element storage. Here an empty string and an empty array of element type NIL can have different wire representations (`#S` and `#N0`). The comparison implements that one content equivalence and records it on each affected row. Both raw observations remain visible. `WRITE-STRING.2`, `WRITE-LINE.2`, `MAKE-STRING-OUTPUT-STREAM.11` and `WITH-OUTPUT-TO-STRING.9` exercised it. The stream tests independently require the NIL element type and check the identity of the original object returned by WRITE-STRING and WRITE-LINE.

The eight upstream-only cases on the review host use zero-length or NIL-element strings. They are WRITE-STRING.2, WRITE-LINE.2, MAKE-STRING-INPUT-STREAM.10, MAKE-STRING-OUTPUT-STREAM.12, WITH-INPUT-FROM-STRING.10, PRINT.STRING.NIL.1, PRINT.STRING.NIL.2 and PPRINT-LOGICAL-BLOCK.7. The driver allows a reference failure only for a named case. Each must still pass its upstream expected packet. A successful SBCL execution on another version can produce a different split, which is why the ledger keeps both identities and provenance.

### Selection and remaining work

The [selector](../scripts/40-select.py) classifies all 4,176 identities. Starting with the 1,813 verified original bodies, exclude two disabled tests, 546 using LOOP, 57 requiring a larger harness universe, nine randomized families, six needing class objects, three structure tests, one compiler API case and five absolute or traversal-related directory error expressions. The other 2,363 registrations lack verified source. These include two further disabled entries. The table gives the first applicable reason for each identity. The selector is a review aid. Execution still requires the reviewed file and its matching SHA-256 in the runner.

The five directory exclusions avoid unbounded host enumeration outside the archive's test directory. Provider tests independently check root escape, symbolic links, conflicting publication, logical host translation, rename and destructive side effects in disposable stores. A future replay should use an isolated host filesystem for the remaining original expressions.

### Fixture ownership

1. CL-011's `registry` checks the archive digest, unpacks into a fresh directory, and copies the bytes in its own `sandbox/` before running tests. CL-004's `ctk-observe` dynamically binds the working directory during evaluation. It leaves the registrar and its artifacts at the root of the disposable unpacking.
2. Each toolkit observation starts with a separate Session and a CL-TEST package. The pathname, stream and file contexts receive a separate MemFS image with those same bytes. They use a rooted physical pathname and the CLTEST and CLTESTROOT translations. The stream contexts need the scratch directory created in the earlier file chapter. The test of directory creation starts without it.
3. Helpers come from the verified archive. The runtime supplies the actual PRINTABLE-P, including WITH-STANDARD-IO-SYNTAX and WRITE-TO-STRING. The driver sets the harness compilation switch to NIL, so the evaluator sees the error check. The fixture for *PATHNAMES* uses MAPCAN over the original quoted constructors in place of the helper's LOOP APPEND. The runner checks the number of constructors against the sixteen forms in that definition. No selected test body is rewritten.
4. The host keeps each reference execution bounded under the earlier CL-004 policy. The toolkit driver always closes the Session and reports the execution stage on a discrepancy.

## Timed input experiment

[The workload](../scripts/03-measure.mjs) uses all 978 standard names. Each name is followed by a supplementary Unicode scalar. A string enclosing all these names precedes the 978 individual strings. Thus each path reads 979 forms spanning 34,279 bytes and produces the same 29,389-unit sum of source ranges. Every individual value and each start and end offset are asserted. Opening and closing the descriptors are outside the measured interval. The interval includes constructing the occurrences, decoding and checking them. Both files and text traverse the same Reader grammar.

| Input | Calls to read | First median ms | Shared cursor median ms | Second sample range ms |
|---|---:|---:|---:|---:|
| Direct text | 0 | 13.002 | 13.283 | 12.303–16.667 |
| Session source | 0 | 16.892 | 15.020 | 13.248–22.691 |
| One byte per read | 34,280 | 59.863 | 60.877 | 59.690–62.191 |
| Default scalar-sized buffer | 8,571 | 28.821 | 28.965 | 28.445–32.836 |
| Filesystem block | 10 | 17.530 | 17.204 | 16.879–17.699 |

The [first timing](../sources/cl-streams-03.csv) is request r7072. The [second](../sources/cl-streams-03-shared.csv) is r7074 on the same timing CPU. Each table entry uses four warm samples, alternating forward and reverse order in two pairs as in CL-014A and CL-014B. The one-byte case forces the maximum number of partial reads. Four bytes is the greatest UTF-8 scalar width. The last size comes from the actual descriptor. Both state files show the remaining CPUs of its group idle. The runs are descriptive. Relative to the scalar-sized buffer, the final block-sized path reduced median elapsed time by about 41%. The two session ranges overlap. The duration evidence alone cannot establish a stable speedup from the direct cursor.

The inspection phase forces a collection after each of the first two forms. In the session and file cases the live arena above baseline fell from 13,229 words to 21. A stream record accounts for two words relative to the direct text path. These are traced arena words. The host retains the input text or the current file block separately. At a block boundary the highest byte read can be ahead of the committed position by one block plus the leading bytes of an incomplete scalar. The largest distance was 4,099 bytes. The provider buffer itself occupied 4,096 bytes.

## Reproduction

Use the repository root and run long jobs in tmux. The script assumes the Gate hosts and SSH client described by the parent ticket. The replay owns the temporary links it creates. Choose fresh names for timing outputs.

```sh
ticket=ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output
bash "$ticket/scripts/05-replay.sh"
npm run -s gate -- link "$ticket/gate/93-streams-timing.ts"
tools/bench/uu.sh cl-streams-review
npm run -s gate -- unlink 93-streams-timing.local.ts
```

For a local review run under Gate, link CTK-COVERAGE-001's 74-inventory.ts first and this ticket's 55-ansi-io.ts second. The `cl/io-catalog` suite runs the registrar without authorizing a body. Pass its job log to `scripts/40-select.py` to rebuild the proposed manifest in a separate worktree. Review file access, helper calls and the diff before changing the digest. Run `cl/ansi-io` and pass its job log to `scripts/41-evidence.py` for the checked TSV. Unlink just those two local files. The compiler repository does not store the upstream bodies.

## Later

- CL-014D can requalify the LOOP and DEFSTRUCT cohorts using the real bootstrap library.
- CL-015 can supply CLASS-OF and FIND-CLASS for the six file-error cases.
- CL-018 can report generated-case provenance, an isolated directory test environment and the complete residual inventory separately.
