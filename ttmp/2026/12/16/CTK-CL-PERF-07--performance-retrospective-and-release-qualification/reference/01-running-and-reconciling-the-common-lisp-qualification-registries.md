---
Title: Running and reconciling the Common Lisp qualification registries
Ticket: CTK-CL-PERF-07
Status: active
Topics:
    - testing
    - tooling
DocType: reference
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/03-run.mjs
      Note: One RT loop, ordinary CLI and per-case sample hook
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/01-stack.mjs
      Note: Experimental deployment
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/02-compare.py
      Note: Matrix and scope checker
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/05-capture.sh
      Note: Capture and preserve the completed Gate logs
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/02-smoke.txt
      Note: Focused deployment evidence
ExternalSources: []
Summary: Run the four required measurements of RT outcomes and optionally measure native stack coverage by case.
LastUpdated: 2026-12-16T11:46:14.138560865-05:00
WhatFor: Preserve independent named evidence for the integrated candidate.
WhenToUse: Once the candidate compiler and runtime are committed and ready for long qualification jobs.
---

# Running and reconciling the Common Lisp qualification registries

## What the evidence means

Start with the four ordinary profiles. They run one upstream regression registry on two architectures, with either the application VM or `native(nativeWindow)` enabled for execution. The registered tests are Common Lisp programs. The RT library calls a test, checks its returned values against its own expectations and leaves unsuccessful tests pending. The [worker](../../../15/CTK-CL-018--common-lisp-release-qualification/scripts/03-run.mjs) invokes RT's `DO-TEST` once per eligible name. It checks the final pending set, then publishes a compressed transcript.

A Gate pass for this suite establishes a completed observation. Qualification also requires a disposition for each name. A successful answer records RT's verdict. Failure records include the original, expected and observed values as text. No successful value packet was recorded independently in the old harness, so this comparison can establish agreement with RT for those answers but cannot reconstruct their printed values.

| Observation | How to interpret it |
|---|---|
| Same ordered names, statuses and failure reports | Behavior agrees with the two measured controls for these cases. |
| Same totals, different names or diagnostic content | Inspect each changed case. Matching totals do not establish parity. |
| Fewer failures | Check the actual answer and confirm that the test still ran. |
| Failed or missing worker, changed seed or archive, truncated transcript | Withhold the matrix. Retain the raw diagnostics. |
| Different native entry or invocation counts alone | Report path coverage separately. Eligibility and execution cost can change. |

Registration and loading happen in the application VM. The deployment changes after registration. A native entry records selection of generated code. A generated invocation can be avoided when a selected function requests an immediate machine operation. A private native segment can run without admitting a nested call. These are distinct measurements. The ticket leaves the default deployment unchanged.

## Expected historical projection

The comparison reconstructs [r8844](../../../15/CTK-CL-018--common-lisp-release-qualification/sources/15-matrix.txt) and [r10231](../../CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/sources/r10231-comparison.txt) from packed receipts. Both cover 24 chapter groups per profile. Each of the four controls has the following projection.

- Of 21,830 registered names, 21,829 match the pinned SBCL inventory. `DISASSEMBLE.ERROR.3` is present only on the CTK side. The loader reconciles 82 generated character name spellings.
- `LOAD-PATHNAME.1` and `LOAD-TRUENAME.1` are the two omissions made by the suite driver. Their rows must remain visible. RT executes the other 21,828 names.
- There are 21,818 successes and ten failures. The iteration cases are `LOOP.1.40`, `LOOP.1.41`, `LOOP.1.42` and `LOOP.1.43`. The printer cases are `FORMAT.F.5`, `FORMAT.F.8`, `FORMAT.F.45`, `FORMATTER.F.45`, `FORMAT.E.6` and `FORMAT.E.26`.
- The two historical runs have identical failures, including diagnostic payloads. Native invocation counts changed on 97 cases per architecture. In r10231, 21,817 cases selected native entries and 21,795 invoked native code on each architecture.

See the [original case review](../../../15/CTK-CL-018--common-lisp-release-qualification/reference/92-release-decision-candidate-matrix-and-reproducible-evidence.md) for the LOOP and FORMAT disagreements. These counts describe evidence. A candidate must earn its own observations.

## Launch from a clean integrated worktree

Use a dedicated worktree on the final commit. Install its workspace dependencies, and confirm that no other local Gate overlays are linked. Keep source and suite inputs identical between requests. Gate includes local links in its snapshot, so the request trees will differ. Record both snapshot hashes, the underlying Git commit, the deployment and job metadata. If the working copy changes beyond those links, investigate that difference before making a paired claim.

The commands below use the [private network client](../../../14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/01-usage.md). Set `base` to the actual start of the integrated branch. The roadmap work started at `9b64a50`. The preparation worktree used `1895ff6`, which already included PERF-02.

```sh
ticket=ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification
release=ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification
gate=ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate
base=9b64a50
git status --short
git rev-parse HEAD

npm run -s gate -- link "$release/gate/52-observe.ts"
npm run -s gate -- plan test --base "$base" --also cl/rt-vm,cl/rt-native --suites cl/rt-vm,cl/rt-native
"$gate" test --base "$base" --no-supersede --detach --also cl/rt-vm,cl/rt-native --suites cl/rt-vm,cl/rt-native
npm run -s gate -- unlink 52-observe.local.ts
```

The plan should have four items. Save the printed request identifier as `ordinary`. The detached request runs to completion on the server. A subsequent unlink affects only future submissions. These narrow observation jobs leave the separate project checkpoint and integration obligations in force.

### Optional stack configuration

[The alternative file](../gate/stack/73-stack.ts) loads the original suite and changes its native entry point. Do not link it together with `52-observe.ts`. This is an independent two-item request, so it can be deferred until the ordinary profiles are complete. Keep the new request identifier as `stack`.

```sh
npm run -s gate -- link "$ticket/gate/stack/73-stack.ts"
npm run -s gate -- plan test --base "$base" --also cl/rt-native --suites cl/rt-native
"$gate" test --base "$base" --no-supersede --detach --also cl/rt-native --suites cl/rt-native
npm run -s gate -- unlink 73-stack.local.ts
```

[The stack deployment](../scripts/01-stack.mjs) uses `native(nativeWindow).stack(65536 / BigInt64Array.BYTES_PER_ELEMENT)`. The inherited Gate name is `cl/rt-native`. Request identifiers, input fingerprints and the recorded sample fields distinguish this run from the ordinary one. The verifier checks that the ordinary profiles have no such fields and the optional run carries the right budget and one ordered sample per executed name.

## Capture and reconcile

Use the actual request identifiers returned by the commands above. No full candidate requests were submitted during tooling preparation. Keep the wait client in tmux when a request is still running. Collect from a successful request while its job logs remain available.

```sh
"$gate" wait "$ordinary"
bash "$ticket/scripts/05-capture.sh" "$gate" "$ordinary"
python3 -B "$ticket/scripts/02-compare.py" "$ordinary" > "$ticket/sources/$ordinary/comparison.txt"
```

When the optional run is available, add the second identifier. The ordinary-only review remains available for comparison.

```sh
"$gate" wait "$stack"
bash "$ticket/scripts/05-capture.sh" "$gate" "$stack" stack
python3 -B "$ticket/scripts/02-compare.py" "$ordinary" --stack "$stack" > "$ticket/sources/$stack/comparison.txt"
```

Use ordinary Python assertion semantics, as required by the inherited readers. Inspect the exit status and the complete comparison file. [The collection script](../scripts/05-capture.sh) downloads the request summary and the final two lines of each job. A line beginning `LEDGER-GZIP` includes the entire compressed transcript. [The comparator](../scripts/02-compare.py) uses [CL-023's projector](../../CTK-CL-023--qualify-the-combined-common-lisp-compiler-and-runtime/scripts/02-compare.py), which runs [CL-018's matrix reader](../../../15/CTK-CL-018--common-lisp-release-qualification/scripts/15-matrix.py) and [ordered ledger](../../../15/CTK-CL-018--common-lisp-release-qualification/scripts/03-ledger.py). No trust is placed in a precomputed result table.

```text
for each raw log:
    require the request, host, architecture, suite and successful job header
    decompress the transcript and verify its hash
    check archive digest, random seed, registry and expected active sequence
    verify START / RESULT pairs, original status digest and chapter totals
    require a matching deployment and any requested stack measurements
for each pair of historical and candidate matrices:
    compare the same ordered names within each shared profile
    compare status and full failure payload within and across profiles
    report changed invocation counts separately
```

Receipt validation can stop before the comparison when an identity or signature is wrong. Examine the first failed assertion and the corresponding packed record. A profile interruption may leave a last `START` without `RESULT`. Use `"$gate" log "$ordinary" cl/rt-native@arm64 --tail 30` to inspect such a failure. Do not combine partial logs across workers. For a semantic change, find `REVIEW` lines in the comparison, read the name in the two JSON reports and compare the first differing packet or diagnostic. A case may appear in multiple pairwise joins. The reported count totals observations across joins.

### Outputs

- The ordinary request directory contains four `15-*.gate.txt` captures, status, failure reports and comparison. `15-exceptions.tsv` lists exceptions including SBCL-only discrepancies. The old result had 153 rows, of which only ten were failed CTK cases. `15-native-scope.tsv` lists cases with a zero or unequal invocation count. `15-chapters.tsv` includes chapter totals and cumulative worker peaks.
- The optional directory contains the two native captures and reports, plus `stack.tsv`. With the historical denominator it has 43,656 data rows. Filter `runs > 0` to find tests entering a private segment, `calls > 0` to find nested generated calls and `full > 0` to find capacity exits. `published` counts frames handed back to the machine and `peak_so_far` is a running maximum.
- Recreate a full per-name table when needed with `python3 -B "$release/scripts/15-matrix.py" --receipts "$ordinary" "$ticket/sources/$ordinary"`. This also prints the independent SBCL comparison. Check the underlying tool versions if the profile metadata changes across revisions.

## What has been exercised

[The focused run r10771](../sources/02-smoke.txt) took 2 minutes 6 seconds on the development snapshot `fac1239dc13c4b99`. Each deployment loaded the complete registry in a fresh process and then executed `system-construction`, the smallest complete chapter. This chapter has both excluded pathname tests, so a subset that drops omissions would fail the comparison.

| Deployment | Outcomes per host | Cases selecting native entries | Cases invoking native code | Segment runs | Nested calls |
|---|---|---:|---:|---:|---:|
| Application VM | 75 pass and 2 omitted | 0 | 0 | No instrumentation | No instrumentation |
| Ordinary native | 75 pass and 2 omitted | 75 | 72 | No instrumentation | No instrumentation |
| Native with 8,192 stack words | 75 pass and 2 omitted | 75 | 72 | 0 | 0 |

[uu](../sources/02-x64.txt) used Node v24.18.0. [bling](../sources/02-arm64.txt) used v26.8.1. The lines containing `all expected 21828` come from rereading the archived evidence for comparison. Each new process executed 75 active cases. **None of these chapter tests exercised the private stack.** The independent [recursive probe](../scripts/03-probe.mjs) ran before the registry in a separate process. Its single recursive call produced one segment, one nested call, one published frame and a peak depth of two on each host. It demonstrates that the instrumentation can observe the path.

The [initial evidence review](../sources/03-x64.txt) ran the prior receipt and identity controls plus new profile and omission checks. It rejected a swapped pair that preserved the aggregate pass count, changed error text, an incorrect seed, an incomplete transcript, the wrong request and mislabelled deployment. A counter-only change remained acceptable. [The focused checkpoint r10790](../sources/06-checkpoint.txt) passed all three items on the merged tooling snapshot `5c15a6dc36b34b14` in 93 seconds, with [additional checks](../sources/06-x64.txt) for missing or reordered samples and wrong stack budget. This does not qualify the full candidate.

Reproduce the small checks without linking a full observation suite.

```sh
npm run -s gate -- link "$ticket/gate/72-registry.ts"
"$gate" checkpoint --base "$base" --no-supersede --also cl/registry-proof,cl/registry-sample --suites cl/registry-proof,cl/registry-sample
npm run -s gate -- unlink 72-registry.local.ts
```

## Scheduling and interpretation

The [ordinary dry plan](../sources/04-plan.txt) assigns 134 minutes to each VM worker and 212 to each native worker, 692 core-minutes for 87,312 eligible evaluations. [The optional plan](../sources/05-plan.txt) adds 424 core-minutes for 43,656 more. Each host has its own queue and the four ordinary workers can overlap. The [r8844 observation](../../../15/CTK-CL-018--common-lisp-release-qualification/sources/cl18-profiles.txt) finished in 177 minutes 26 seconds. The [r10231 verdict](../sources/07-r10231-status.txt) arrived after 136.5 minutes. These are scheduling references, not benchmarks. No full stack duration is available. The optional profile inherits the ordinary scheduling allowance.

Prioritize the ordinary four. The extra native run can establish that enabling stack planning preserves the wider registry, but much of the registry is already loaded before installation. If the optional case table shows no nested calls, describe only the enabled deployment's behavior. Dedicated PERF-04 recursive and service-boundary tests remain necessary for exercising frame publication. Profile coverage, high-water storage and runtime costs are measurements. No performance or generated code threshold is part of the language comparison.
