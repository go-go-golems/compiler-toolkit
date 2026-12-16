---
Title: Measuring compiler cost, execution and memory on matched Common Lisp workloads
Ticket: CTK-CL-PERF-01
Status: active
Topics:
    - testing
    - tooling
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/71-system-bench.ts
      Note: Integrated system timing
    - Path: repo://ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/scripts/03-paired.py
      Note: Recorded worker rotation
    - Path: repo://ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/scripts/04-summary.py
      Note: Independent answers and counters
    - Path: repo://ttmp/2026/12/16/CTK-CL-023--qualify-the-combined-common-lisp-compiler-and-runtime/scripts/02-compare.py
      Note: Registry comparison
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/scripts/01-payback.py
      Note: Offline matched analysis
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/sources/r10231-comparison.txt
      Note: Profile identities
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/sources/r10529.jsonl
      Note: Recorded workers
ExternalSources: []
Summary: Explain a slow request by matching phase, code path, host and object ownership to the same input.
LastUpdated: 2026-12-16T10:25:02.203017949-05:00
WhatFor: Measuring compiler cost, execution and memory on matched Common Lisp workloads
WhenToUse: Begin here before changing runtime or compiler policy.
---

# Measuring compiler cost, execution and memory on matched Common Lisp workloads

**CTK-CL-PERF-01** · Milestone A · [Performance roadmap](../../CTK-CL-PERF-ROADMAP--common-lisp-performance-roadmap/design-doc/01-making-common-lisp-programs-fast-to-build-start-and-run.md)

## What counts as a comparable run

A compiler benchmark needs a result, an amount of work and a measurement boundary. A function returning the wrong integer quickly supplies no evidence. A function that first triggers compilation and subsequently runs quickly supplies two useful observations. Combining them without a call count makes the evidence hard to apply.

The first deliverable is a checked baseline on the merged implementation for the following domain.

- Run the existing finite CL-022 scalar programs over their recorded sizes in fresh workers. Keep the source bytes and arithmetic answers fixed across configurations.
- Build, install and exercise the pinned ASDF fixture from CL-017. ASDF resolves Lisp systems and their components. Separate an initial source load from restoration of an already populated image.
- Reserve an independent application, the pinned CL-PPCRE regular expression workload, for validation. Freeze its corpus, patterns and expected match offsets before selecting a policy. Use the existing integration driver for semantics and add a measured worker around the same calls.
- Measure the supported x86-64 process on uu. Evaluate correctness on uu and AArch64 bling with the VM and native deployments inside the application. SBCL is the reference on uu.

The historical scalar input is already available here. A new combined system timing, the held-out run and driver changes are open implementation tasks.

## The route from a file to a sample

```text
compiler process
  start -> bootstrap -> compile source -> write portable file -> close
                                            |
                               same artifact digest
                                            v
program process
  start -> bootstrap -> load -> first call -> repeated calls -> close
                          |          |             |
                        links     late links    result digest
                          +----------+-------------+
                                      |
separate profile process -> stage and pass events
                                      |
                     offline join by workload and variant
```

[Session.compile and load](../../../../../../apps/common-lisp/src/world/session.ts) separate compilation of a portable program from installation. During load, pool installation can cause native lowering, optimization, assembly and dynamic loading. [EntryPlan](../../../../../../apps/common-lisp/src/world/backend.ts) can defer that work until a selected call. An artifact-only build comparison misses that entire cost. Include the process wall interval observed by the parent in addition to child phase stamps. A nested bootstrap interval belongs to startup and cannot be added again.

The [CL-022 worker controller](../../../../../../ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/scripts/03-paired.py) rotates six program variants through all order positions. VM, ordinary, combined, on-entry, baseline plan and SBCL each see each position once. Two builder processes per rotation alternate order. Six times eight workers plus four separate profiler workers yields 52 workers and 928 records. The rotation controls order, it does not establish independence among calls within a process. With a different number of variants construct a new complete rotation.

### Reproduce the historical analysis

From this ticket directory, these are offline commands. The script resolves the original validator relative to its own path.

```sh
python3 scripts/01-payback.py
python3 ../CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/scripts/04-summary.py sources/r10529.jsonl
python3 ../CTK-CL-023--qualify-the-combined-common-lisp-compiler-and-runtime/scripts/02-compare.py r10231 --directory sources/r10231
```

- [Raw rows](../../../../../../ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/sources/r10529.jsonl), [host state](../../../../../../ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/sources/r10529.state.txt) and [checked summary](../../../../../../ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/sources/r10529.tsv) describe `cl023-regions`, revision label `7fdf658+`, Node 24.18.0 and SBCL 2.1.11.debian. Preserve the plus sign. The request used a working snapshot. The merge and its source commit share a tree. A clean rebuild still needs its own identity.
- [The independent auditor](../../../../../../ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/scripts/04-summary.py) verifies source, coverage, worker order, checksums and path counters. The [added script](../../../../../../ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/scripts/01-payback.py) reuses the audited rows and prints [one line per case](../../../../../../ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/sources/01-payback.tsv). This avoids maintaining a second parser.
- [The conformance join](../../../../../../ttmp/2026/12/16/CTK-CL-023--qualify-the-combined-common-lisp-compiler-and-runtime/scripts/02-compare.py) reconstructs the four packed receipts for r10231 and compares them by test name to r8844. [The result](../../../../../../ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/sources/r10231-comparison.txt) records zero identity or diagnostic changes. Native invocation counts changed for 97 names per native host. A counter difference by itself is not a semantic regression.

### Interpret one row by hand

For the combined helper loop with n = 256, steady wall time was 6,825.84 microseconds and the VM took 5,897.74 at the median. The combined program reported 257 function entries, 2,830 regions, 2,054 target invocations and 256 kernel hits per call. [The transfer planner](../../../../../../apps/common-lisp/src/world/native-transfer.ts) can answer an immediate request before target invocation. The three counts describe different actions. Dividing time by kernel hits does not give the time spent inside the kernel.

The portable file measured 24,576 bytes. Combined loading created nine links reporting 132,080 bytes. Those are different products. The first is transportable Core data and the second measures native library files. Neither is the size of resident executable pages.

## The proposed evidence model

Extend the existing worker records in this ticket's `scripts/`. Keep source and output data under `sources/`. Use a normalized offline table only when the existing JSONL auditor cannot express a join. No persistent measurement service is needed.

| Grain | Keys and values | Use |
|---|---|---|
| Request | Gate id, revision, snapshot, workload digest, host, tool versions, CPU state | Establish provenance |
| Worker | Mode, role, engine, order, policy identity, artifact digest | Pair builds and runs |
| Phase | Sequence, parent phase, wall and CPU intervals, first-use flag | Recover exclusive and end-to-end cost |
| Case | Input, count, answer digest, first and batch intervals | Compare equivalent results |
| Mechanism | Entries, regions, invokes, misses, word transfers, links and bytes | Identify the path used |
| Memory observation | Phase, current resident bytes, high-water mark, live words, backing capacity, V8 and mappings | Locate retained cost |

Keep per-call quantities separate from totals. A missing metric remains unavailable. Report each worker's answer and interleaving before reducing. A compiler profiler changes execution and may retain extra data. Group it by the same program and deployment identity and use it for attribution only.

```text
for each expected order and worker role:
    require the recorded source, build and answer identities
    enumerate the mathematical reference using independent arithmetic
    compare every first answer and repeated checksum
    inspect path expectations for this named configuration
    for each completed batch:
        per_call = batch_elapsed / completed_calls
        emit one sample with order and engine
for each pair in the same order:
    compute candidate minus control before summarizing
    print raw differences, median, extrema and direction changes
```

The old validator expects one helper kernel hit per iteration. A successful fusion can remove those calls. Preserve the old audit for the old data. In the new audit, separate the mathematical invariant from a variant-specific mechanism check. Require explicit proof that a proposed path ran and that forced misses used the fallback.

### An experiment completed during planning

Let D be combined minus VM load time, expressed in microseconds. Let S be VM minus combined steady time per call. For the recorded positive D, the smallest load-only payback count is `ceil(D / S)` if S is positive. For a workload with inline fraction p, a first-order model uses `p S_inline + (1-p) S_helper`. It assumes unchanged marginal costs. We used both endpoints and the balanced case to expose sensitivity without assuming a production mix.

| Matched input | Orders with positive savings | Payback across those orders |
|---|---:|---:|
| Inline, 1 | 6 of 6 | 43,078–49,391 |
| Inline, 16 | 6 of 6 | 4,528–5,009 |
| Inline, 256 | 6 of 6 | 253–322 |
| Helper, 256 | 0 of 6 | None |
| Simplex, 256 | 6 of 6 | 4–5 |
| Equal inline/helper mix, 256 | 6 of 6 | 649–1,190 equivalent calls |

The inline share needed for positive steady savings varied from above 14.73% to above 31.53% by order. Test a real interleaving with its actual first invocation and late compilation. Compare prediction with total time. Do not infer a production cutoff from this estimate. A ratio of independent medians would hide the order effects.

## Build the next baseline

1. **Reconcile the evidence.** In r10293 the x64 `cl/format` case 9 ended with CTK lowercase åø and SBCL uppercase ÅØ. Inspect [the original driver](../../../../../../ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/scripts/30-format.mjs) and [FORMAT tests](../../../../../../apps/common-lisp/test/format.test.ts). Check the lexical and formatting policies separately. Assert the common ASCII part, check the exact documented CTK result, retain the full SBCL difference by case identity and execute the field checks independently. If the intended formatting contract requires uppercase, fix it and record that decision. Removing the case or accepting arbitrary differences loses evidence.
2. **Bind inputs.** Start from [the scalar Gate declaration](../../../../../../ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/scripts/../gate/53-paired.ts) and [system declaration](../../../../../../ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/71-system-bench.ts). They both replace `bench/timed`. Link only one timing definition per worktree at a time. Add explicit input globs, tools, fetch dependencies and result paths for the new scripts. Use the existing Gate fetch for the pinned tree.
3. **Verify before timing.** Follow [the Gate workflow](../../../../../../tools/gate/docs/user-guide.md). From the repository root run the sequence below for each independent configuration. Use a real branch start and unique labels. Preserve the identifier returned by each request.

```sh
npm run gate -- link <ticket-gate-directory>
npm run gate -- plan test --base <branch-start>
npm run gate -- test --base <branch-start>
tools/bench/uu.sh <unique-label>
npm run gate -- unlink
```

4. **Measure the application.** Run source bootstrap, saved-system restore, first application request, repeat system use, edit one provider, rebuild dependents and close. Save result digests and link deltas across each boundary. Compare the same requests with eager and deferred installations. A prerequisite check such as r10236 cannot substitute for these timings.
5. **Explain memory.** Sample equivalent restored, warmed, released and closed populations in separate diagnostic runs. Use [the pressure study](../../../../../../ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/reference/90-sustained-execution-ownership-and-fault-recovery.md) to separate current resident memory from a process peak. Pass the raw observations to [PERF-05](../../CTK-CL-PERF-05--compact-lisp-storage-and-native-garbage-collection/design-doc/01-allocating-and-tracing-lisp-objects-across-the-native-runtime-and-its-host.md).

## Review and handoff

Publish the declared matrix and every missing cell. A complete record includes the artifact used by each worker, workload answer, direct measurements, path observations, material uncertainty and reproduction instructions. Repeat a balanced rotation when the proposed policy changes across orders. If observed variation still changes the choice, document an unresolved choice. Give [PERF-02](../../CTK-CL-PERF-02--native-calls-and-guarded-specialization-across-lisp-functions/design-doc/01-keeping-arithmetic-calls-in-native-code-across-live-definitions.md) the helper trace and [PERF-03](../../CTK-CL-PERF-03--compiler-throughput-and-native-compilation-units/design-doc/01-choosing-when-and-how-much-common-lisp-code-to-compile.md) the phase table. Keep the held-out results sealed until the proposals are fixed.

## Later

- Production traffic weighting requires a real trace with defined collection permission.
- Additional statistical estimators need more independent process samples than this historical rotation provides.

## Implementation checkpoint at 9b64a50

The existing [character functions](../../../../../../apps/common-lisp/src/world/characters.ts) assign case to ASCII pairs. [FORMAT](../../../../../../apps/common-lisp/src/world/format.ts) uses this same mapping for `~:@(`. Keep the complete mixed-case form as a named case. Assert both expected strings explicitly, add an ASCII-only portable control with the same directives, and keep field checks independent of the differential failure count.

The application control is the repository's [event report](../../../../../../apps/common-lisp/examples/event-report/). Its CL-PPCRE scanner extracts service, status and duration from six lines and rejects the third line. The program groups accepted requests and uses Alexandria statistics. Keep the exact seven lines and the macro edit from [CL-017](../../../15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/26-application.mjs). At 400 ms one API request is slow. Lowering the cutoff to 200 ms must make that two without changing the other statistics. An independent scan checks capture offsets. Execute the first and repeated reports on the same installed world, then edit a provider, check recompilation and run the report again. Compare the VM with the existing application-only on-entry selector. Use two worker orders so each occupies each position. Record one shared image digest per pair. Separate time inside the application from wall time through the initial response and cost of the edit. Preserve exact answers from the pinned SBCL control.

Use the existing CL-022 generator for scalar controls and RET6 for the complete source and restored ASDF trace. Treat `9b64a50` as the new reference for both. Their audits are different because they exercise different protocols. Join their outputs by explicit provenance, keeping per-call units, per-worker high water and per-process startup separate. New ticket scripts will add application measurements and a cross-study index. The historical scalar model applies only to the arithmetic controls. Use observed direction and transfer counts to check its applicability to the service workload.

## Implementation findings from the completed baseline

The three [request identities](../sources/04-requests.tsv) now anchor 130 workers and 1,953 phase records. The [project report](../reference/01-measuring-the-cost-of-compiling-and-running-common-lisp-programs.md) gives the implementation, source navigation, complete decision criteria and results. The implementation uses the existing workload-specific auditors in [04-index.py](../scripts/04-index.py) and emits tab-separated tables. A single untyped collection of raw counters would conflate per-phase changes with cumulative snapshots. A new database service would add deployment cost without helping to audit these immutable streams.

The first-entry score on its own was inadequate. In the six-policy ASDF experiment the unrestricted policy reduced median restored time through the first answer from 45.38 s to 1.86 s compared with eager compilation. A subsequent ASDF request cost 9.02 s. The held-out event-report application had no immediate benefit from first-entry compilation. The next evaluations must preserve warm use and invalidation in the measurements.
