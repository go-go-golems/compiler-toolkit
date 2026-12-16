---
Title: Release decision, candidate matrix and reproducible evidence
Ticket: CTK-CL-018
Status: active
Topics:
    - frontend
    - testing
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Compare an immutable source candidate against the original RT observations, SBCL, system builds and recovery evidence."
LastUpdated: 2026-12-16T03:17:31.64395313-05:00
WhatFor: "Separate supported development uses from performance, deployment and standards claims."
WhenToUse: "When selecting a build, repeating qualification or reviewing an outstanding failure."
---

# Release decision, candidate matrix and reproducible evidence

## Decision under review

The candidate is `d088918a254fc931baa020c2e86ef64f15f714a1`. Consider it for a private source distribution running trusted, synchronous applications on Linux x86-64 and AArch64. The VM is the default. The general native backend remains opt-in. Do not advertise full ANSI conformance, unattended recovery from all resource limits, compatibility with arbitrary systems, arbitrary input isolation or performance parity with SBCL. The recorded qualification is not authorization to publish a package.

The [source object list](../sources/15-candidate.txt) records the repository objects, including the Common Lisp application, toolkit, Mid, both host targets, Run and the lockfile. A Gate tree contains the selected configuration and the submitting checkout. Gate tree identifiers for separate experiments therefore differ even with the same compiler sources. To check a later report against the frozen inputs, compare the relevant paths directly.

```sh
git diff --exit-code d088918 43f2844 -- apps packages tools .gate.d package.json package-lock.json
git ls-tree d088918 -- apps/common-lisp packages/run packages/mid packages/backend packages/toolkit
```

Subsequent changes to the compiler require another qualification decision. The new entry-scheduling experiment in CTK-CL-RET6 and the heap-pressure work in CTK-CL-019 are outside this candidate.

## Read the evidence in this order

1. Begin with the [coverage map](91-the-language-coverage-map-and-implementation-choices.md). It identifies the 26 HyperSpec chapters, the disjoint test groups, the binding inventory and the implementation choices that affect comparability.
2. Inspect the [candidate checkpoint](../sources/cl18-checkpoint.txt) and [historical replay](../sources/cl18-historical.txt). Request r8849 executed all 391 planned items, including 797 tests in each Common Lisp checks mode on each architecture. Request r8856 has 155 successful items. It ran 135 and reused 20 previously proven results. Neither count is a number of ANSI tests.
3. Reconstruct each ordered run from its raw Gate receipt. The [reference study](70-measuring-the-complete-pinned-rt-suite-on-sbcl.md) distinguishes the tests that SBCL registers, enables, completes and matches. Use the same distinctions for CTK.
4. Read the [printer investigation](85-qualifying-composite-streams-and-the-common-lisp-printer.md), the [installation and rollback procedure](08-building-and-qualifying-an-offline-common-lisp-source-installation.md) and the [fault and residency study](90-sustained-execution-ownership-and-fault-recovery.md). A successful test of a small expression cannot establish any of these operational properties.

### Verify the registry outside the Lisp implementation

The registration source is SBCL's [ansi-test tree at b9536e2](https://github.com/sbcl/ansi-test/tree/b9536e286dcff1c221c8aa8aa235e45d1cfc4b4b). The [bootstrap](../scripts/02-registry.mjs) loads the complete original system into a fresh CTK world. It retains actual RT symbols. The [runner](../scripts/03-run.mjs) calls RT on each enabled identity in order, captures the answer and compares the final pending list against the discrepancies observed during the run. A fixed initial random state makes comparisons within CTK reproducible. It does not require that SBCL consume the same random sequence.

```text
906 original files   ->  CTK world and RT registry      SBCL ordered and stock drivers
                              |                                    |
                       START for each name                    SBCL identities
                       RESULT and chapter summary                   |
                              |                                    |
                       packed Gate log tail                         |
                              |                                    |
                       independent replay  ----------------> join by identity
                              |
                   discrepancies, omissions, link scope and counts
```

The Gate job succeeds when the observation process satisfies its integrity checks. Its success alone does not imply every Lisp expression satisfied RT. The receipt contains a gzip-compressed transcript and a SHA-256 digest. The [reader](../scripts/03-ledger.py) validates the complete ordered name sequence against the earlier inventory, checks the position of the CTK-only case, counts the chapter totals and checks the digest of all result rows. The [matrix script](../scripts/15-matrix.py) regenerates the TSV projections from those receipts and joins on the normalized name. Only the mode without profile arguments publishes a complete matrix.

The [negative controls](../scripts/15-receipt.py) operate on temporary copies of a completed receipt. Its last progress line alone, a duplicate envelope, a changed digest, a missing end marker, two exchanged observations, a duplicate observation, a changed seed and a changed row digest all failed verification. The unmodified transcript completed. The edited transcripts carry recomputed outer checksums where needed to isolate the inner checks. See the [Gate record](../sources/15-receipt-check.txt). The checksum establishes integrity relative to the recorded digest. It is not a signature identifying the worker.

A previous native attempt `ff57e826a92fd64e` ended at `CHARACTER.2` after 16,381 completed observations. Its [incomplete metadata](../sources/11-native.incomplete.txt) and [21 prior discrepancies](../sources/11-native.incomplete.json) explain earlier fixes. The first escaped condition was an ordinary host error in character coercion. It is absent from the candidate's earlier focused checks. Do not fill the unexecuted suffix with a passing result from another tree.

### Understand the denominators

- The two implementations share 21,829 registrations. Eighty-two generated names are joined through their original character input. CTK registers the additional `DISASSEMBLE.ERROR.3` from a conditional source arm.
- The driver omits `LOAD-PATHNAME.1` and `LOAD-TRUENAME.1`. CTK therefore executes 21,828 of its 21,830 registrations. SBCL also disables four `OPEN` cases for a feature of its file version implementation, leaving 21,823 eligible.
- The [SBCL ledger](../sources/71-ledger.txt) contains 21,677 matches, 145 mismatches and one bounded interruption of `COPY-SEQ.19`. The ordered and stock drivers have the same per-identity classifications. The working comparison of completed outcomes consequently contains 21,822 identities. Keep the interrupted case explicit even where CTK completes it.
- In the [first complete CTK run](../sources/15-vm-arm64.txt) all 21,677 reference matches also matched CTK. Another 135 cases disagreed with RT on SBCL and matched on CTK. The interrupted case, the four additionally enabled cases and the single extra registration also matched CTK. The [identity join](../sources/15-vm-arm64.join.txt) makes the arithmetic explicit.

### Classify the ten observations

An implementation producing the same result as another implementation can still have a defect. Start with the expression, its actual values and the relevant language rule. Preserve all ten original observations in the [unmodified result diagnostics](../sources/15-vm-arm64.json).

| Identity | Observed result | Disposition for this candidate |
|---|---|---|
| `LOOP.1.40` to `LOOP.1.43` | The four indices in `FINALLY` were 6, 5, −1 and 0. The archived expectations were 5, 4, 0 and 1. | CTK and SBCL report the first failing step. Keep the current limit test and document the difference under the [arithmetic iteration clause](https://www.lispworks.com/documentation/HyperSpec/Body/06_abaa.htm). |
| `FORMAT.F.5`, `FORMAT.F.8`, `FORMAT.F.45` and `FORMATTER.F.45` | The printed fields omit a trailing zero that would exceed the supplied width. | Both implementations agree on the resulting values. Retain the field-width decision and its tests. |
| `FORMAT.E.6` | The zero fractional digit fits in the field. RT expects a space where the implementations retain the digit. | The report contains the same actual packet on the reference implementation. Preserve that evidence separately from numeric rounding. |
| `FORMAT.E.26` | Randomly chosen single-precision arguments occur on the opposite side of a rounding midpoint from their simplified rational approximations. | Compare fixed input bits against their exact stored fractions. Do not transfer the SBCL report for different random arguments to CTK. |

The [fixed input replay](../sources/88-coeff-release-log.txt) uses eleven arguments through three independent execution configurations, including the two additional arguments from the seeded profile. For `14065371 × 2^-116` the output coefficient is 1693057. For `14357874 × 2^-115` it is 3456532. Each corresponding rational approximation rounds one unit higher. The VM, generated CTK code and SBCL agree on the two exact inputs. The [printer report](85-qualifying-composite-streams-and-the-common-lisp-printer.md) derives the comparison and distinguishes decimal digit selection from field padding. Neither this extra experiment nor agreement with SBCL converts an upstream mismatch to a passing RT case.

## Compare production costs using the same application

The system includes an ASDF loader and a three-component application. The cold worker installs the loader and protocol, compiles and loads all three files and calls the counter. It saves a world after returning 41 and 42. A fresh receiving worker reopens the saved world and must produce 43 and 44. A separate warm worker starts from the compiled products, performs a no-change check, edits the provider and obtains 42 and 44. That edit invalidates exactly the provider and its consumer. The steady-state driver advances the same mutable state through every calibration call. The [summary program](../../CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/47-summary.py) recomputes all expected sums.

Request [r9062](../sources/cl18-systems.txt) rotated the four alternatives through every order position on uu. It emitted [923 records](../sources/cl18-systems.jsonl) from 48 fresh processes on CPU 15. The [host log](../sources/cl18-systems.state.txt) reports 3,795 MHz at the start and 3,793 MHz at the end. Node was v24.18.0 and the reference was SBCL 2.1.11.debian. See [the summary](../sources/16-summary.txt) for ranges, CPU, allocations, fault counts and artifacts. Values below are medians.

| Execution | Cold through first answer, ms | Restored through first answer, ms | Warm load, ms | Provider edit, ms | Restored batch, ns/call | Restored peak, KiB |
|---|---:|---:|---:|---:|---:|---:|
| CTK VM | 22,068.147 | 1,851.562 | 464.304 | 365.815 | 31,833.145 | 309,298 |
| CTK eager native | 133,112.115 | 60,857.811 | 1,250.486 | 963.968 | 51,952.903 | 1,445,120 |
| CTK selected sources | 24,215.410 | 2,838.860 | 710.157 | 567.984 | 45,809.655 | 327,484 |
| SBCL | 1,363.615 | 5.400 | 69.768 | 4.846 | 7.647 | 31,488 |

Cold and restored times include worker readiness through the checked answer. Warm load and edit times refer to individual operations. The batch figure is elapsed time divided by the number of mutations in a calibrated Lisp loop. It includes the loop's own control and call work. It is not the time for a single arithmetic machine instruction, an isolated boundary crossing or a standalone compiler pass. Large differences in this small workload do not predict the same ratio on every application.

The CTK application products occupied 4,901 bytes with 8,117 bytes of cache data. SBCL wrote 2,527 bytes. The saved CTK world occupied about 4.55 MB, compared with 43,173,488 bytes for the SBCL core. These formats perform different amounts of reconstruction. A smaller saved file is a poor predictor of startup latency. By the restored steady phase eager native had linked 1,054 units and 16,426,576 bytes. The selected-source worker had linked 11 and 160,880 bytes. The VM had none. Choosing application sources improves startup relative to eager native, yet even this policy takes longer than the VM for this counter. Keep the VM default and evaluate compilation on actual program entry separately.

The timing record identifies `43f2844+`. Its production directories are identical to `d088918`. The plus sign records working-tree changes including ticket scripts and observations. The Gate tree is `b56f7fdc4a14889c`. Timings are evidence of a workload on a host. The correctness decision depends on checksums and action sets, never a particular duration.

### Reproduce the cost calculation

From the repository root, run the summary on the preserved rows. To obtain a new timing use a new label and the same [measurement definition](../../CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/71-system-bench.ts). Select the timing service on uu. For local experimentation use a Gate correctness request without worker clocks.

```sh
system=ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration
release=ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification
python3 "$system/scripts/47-summary.py" "$release/sources/cl18-systems.jsonl"
npm run -s gate -- link "$system/gate/71-system-bench.ts"
OUT="$PWD/$release/sources" tools/bench/uu.sh cl18-system-recheck
npm run -s gate -- unlink 71-system-bench.local.ts
```


## Deployment and fault results for the frozen compiler

The [deployment run](../sources/cl18-deploy.txt), r8998, ran 49 items. It covered clean source installations, Node 22, independent artifact construction, receipt in a different process, upgrade scenarios, the ASDF resume path, a restored database query, host binding changes and real SQLite. Use the [installation procedure](08-building-and-qualifying-an-offline-common-lisp-source-installation.md) to reproduce the exact platform requirements. These are trusted application deployments. The ability to decode a file and execute its initialization forms implies the authority to run the application. The artifact version being tested here is the CL-018 version.

The [durability run](../sources/cl18-durability.txt), r9085, executed 16 items across two architectures. Each host ran a single-definition and cohort replacement workload on both engines, and separate faults in recovery, load, native work and SQLite. All 16 passed. See the [ownership study](90-sustained-execution-ownership-and-fault-recovery.md) for what a passing workload means. In particular, the study documents a reproducible limit of the bounded allocator on this candidate. A positive test for the explicitly signalled Lisp condition does not establish that a real allocation refusal reaches that handler. CTK-CL-019 addresses this distinction on a separate branch.

### External stream clients

The [stream application run](../sources/cl18-flexi.txt), r9102, executed 15 items. It includes the Gray stream portability package, Flexi Streams and the file conversion study. Check the [independent receipt](../sources/13-coverage.txt) for the scope of the last part. Eleven partitions on x64 cover 51 source cases. The target sets differ by partition. Their Cartesian products total 459 source and target pairs. Each pair was checked in eight ways, producing 3,672 verified answers.

Multiplying 51 by a single destination count would give the wrong denominator. The Kafka partition alone contributed nine sources multiplied by nine targets and eight checks, or 648 answers. Each of the Unicode demo partitions contributed three times fifteen times eight, or 360. The [receipt auditor](../scripts/13-obligations.mjs) joins the individual results before comparing their totals. These tests supplement the file receiver, image restorer and character microtests. The file conversion partition counts are specific to the archived x64 requests.

## Complete language run

[Request r8844](../sources/cl18-profiles.txt) ran the four ordered workers from scratch on tree `89e9fb8c1e428066`. The verdict arrived after 177 minutes and 26 seconds. The two dimensions here are processor and deployment. See the [matrix](../sources/15-matrix.txt), [96 chapter records](../sources/15-chapters.tsv) and [153 names that need a qualification or a reference note](../sources/15-exceptions.tsv). Each of the 24 file groups is represented once in each worker. The language map treats those groups separately from the 26 chapters of the specification.

| Profile | Runtime version | Matched | Disagreed | Peak KiB | Cases entering generated code |
| --- | --- | ---: | ---: | ---: | ---: |
| [VM x64](../sources/15-vm-x64.txt) | Node 24.18.0 | 21,818 | 10 | 3,085,864 | 0 |
| [VM arm64](../sources/15-vm-arm64.txt) | Node 26.8.1 | 21,818 | 10 | 2,910,512 | 0 |
| [Native x64](../sources/15-native-x64.txt) | Node 24.18.0 | 21,818 | 10 | 3,850,908 | 21,795 |
| [Native arm64](../sources/15-native-arm64.txt) | Node 26.8.1 | 21,818 | 10 | 3,154,528 | 21,795 |

The four workers agreed on the status of every name and all ten diagnostics. The sum of active executions is 87,312. The number of distinct executed identities is 21,828. Every SBCL match also matched on CTK. All ten CTK mismatches occur among SBCL's 145 mismatches. The [fixed-argument study](85-qualifying-composite-streams-and-the-common-lisp-printer.md) is necessary to compare decimal rounding even after establishing this agreement.

### Interpreting native coverage

At each call to the original RT test, [the driver](../scripts/03-run.mjs) samples two different counters. A native entry selects a frame for the native implementation. A native invocation actually enters generated computation. Some instructions can immediately delegate to the runtime. A case may also complete entirely in a part of the system installed before selecting the backend. This pair of counters indicates the extent of execution during the observed case, without attributing every entry to the user's arithmetic.

On each native worker, 21,817 cases had a native entry and 21,795 had a native invocation. Of the 33 cases with no generated invocation, 11 had no entry and the other 22 had an entry. The [scope table](../sources/15-native-scope.tsv) identifies every such case. Both native workers linked 54,396 program pools and released 54,113 by the last chapter observation. The remaining 283 accounted for 4,897,152 live bytes on x64 and 19,322,424 on arm64. These are live executable bytes at that observation. The much larger process peaks include the language implementation, compiler, runtime and application data.

There is exactly one cross-host difference in the per-case invocation count. [GET-UNIVERSAL-TIME.3](https://github.com/sbcl/ansi-test/blob/b9536e286dcff1c221c8aa8aa235e45d1cfc4b4b/environment/get-universal-time.lsp) repeatedly samples the clock until a whole-second value changes. At each iteration it checks monotonicity. The two native workers made 38,104 and 300,952 invocations while executing this case. The difference of 262,848 exactly accounts for the difference between the aggregate totals of 79,318,786 and 79,581,634. How many iterations elapse depends on the initial fraction of the second and the execution rate. A language test must accept both correct observations. The comparison has no value as a speed measurement.

### Rebuild the tables from the archived receipts

From the repository root run the following projection. The script first reads each raw Gate response, checks the request, worker, source registry, ordering and digests, and regenerates the per-case data. The first command writes the chapter, exception and invocation tables back under the ticket. The second command demonstrates the explicit request and folder form used for comparisons with a later candidate.

```sh
ticket=ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification
python3 "$ticket/scripts/15-matrix.py"
python3 "$ticket/scripts/15-matrix.py" --receipts r8844 "$ticket/sources"
```

Keep new raw logs in a different directory. Within that directory use `15-vm-x64.gate.txt`, `15-vm-arm64.gate.txt` and the corresponding `native` names. A partial comparison accepts individual profile names after the options and explicitly withholds the complete matrix. The CL-018 SBCL reference stays fixed across repetitions, as do the original registry and name joins.
