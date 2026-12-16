---
Title: Residency diary
Ticket: CTK-CL-PERF-07
Status: active
Topics:
    - testing
    - tooling
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/gate/79-residency.ts
      Note: Named diagnostic Gate requests
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/40-save.sh
      Note: Archive the measured worker's Gate records
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/41-read.py
      Note: Validate matched pressure and reuse runs
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/41-checkpoint.txt
      Note: Final scoped Gate verdict
ExternalSources: []
Summary: Observing the host-side resident memory that survives a temporary peak.
LastUpdated: 2026-12-16T13:31:40-05:00
WhatFor: Explain the resident memory gap in the CL-018 closure churn study.
WhenToUse: During retrospective memory attribution and release reporting.
---

# Residency diary

## Step 1: Define a finite matched experiment on the frozen implementation

I created a separate branch at the implementation freeze. The original release and retention probes make the same edits but call different numbers of old closures. The first question is which resident pages differ once each process has exactly the same number of active definitions. This experiment does not change any production code.

### Prompt Context

**User prompt (verbatim)**

> Then implement, you can use subagents when appropriate. All should commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
>
> After each milestone / significant work is done:
>  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>  Commit and push the bsidian vault when done (go-go-parc vault).

**Assistant interpretation** Close the attribution gap left by PERF-05 or state precisely which mechanisms remain untested. The coordinator owns the vault post and publication.

**Inferred user intent** Tie a performance decision to repeatable evidence without introducing an unqualified runtime change.

### What I did

- Created the worktree with `git worktree add -b ctk/cl-perf-07-residency /tmp/ctk-perf07-residency e544e74`. Prepared the workspace with `npm install --offline --ignore-scripts --no-audit --no-fund`.
- Reviewed the frozen experiment in CL-018, the two-host r10636 counter table and the PERF-07 scope. Recorded the supported host domain, controls and alternatives in [the design](../reference/40-resident-memory-ownership-and-control-experiments.md) before implementation.

### Why

The original post-trim difference of 27–32 MiB was almost all anonymous pages. V8 reported an increase too small to explain them directly, and the Lisp arena answered for only 196,608 bytes of extra capacity.

### What worked

The isolated worktree resolved the same 40 npm packages offline. The original scripts and inputs are present without copying release artifacts or changing the application.

### What didn't work

No failed experiment yet. The earlier RSS and virtual space totals do not say which pages the kernel actually kept resident.

### What I learned

The release and retain drivers have identical edit and program counts. Repeated calls through older retained definitions make the number of temporary executions larger in the retain population. Match each schedule independently across interventions.

### What was tricky to build

Measuring the host's own memory can perturb its allocator. Preserve each original endpoint before taking a more detailed sample, and measure observer overhead on the real host.

### What warrants a second pair of eyes

Check the distinction between committed virtual bytes, used JS bytes, RSS and anonymous resident memory in all interpretations.

### What should be done in the future

Probe the host features through Gate, inspect the measurements and choose the smallest useful intervention supported by the data.

### Code review instructions

Start with the design and the existing CL-018 scripts it links. Confirm that the branch contains only its own ticket files.

### Technical details

The named branch base is `e544e74`. All verdict requests will use that base and explicit diagnostic suites only. The initial document paths use reserved agent-specific numbers because the shared ticket is also being written by other agents.

## Step 2: Establish what can be measured with low observer cost

The probe checks the worker-specific V8 and Linux accounting APIs before they are used for analysis. A JS read of the full text already increased measured RSS in the very small probe. The next probe therefore reads one mapping at a time and returns only totals.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Preserve the original endpoint and measure the cost and sensitivity of a targeted observation.

**Inferred user intent** Avoid mistaking the observer's memory for the application's footprint.

**Commit (design)** `e9ae0c7` — matched controls and ownership questions.

### What I did

- Linked `ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/gate/79-residency.ts` in this worktree only. Sent `ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base e544e74 --no-supersede --also cl/rss-probe --suites cl/rss-probe`. Request r10951 passed on x64 and arm64. Retrieved the demand logs with `gate log r10951 cl/rss-probe@x64 --tail 200` and the corresponding arm64 command.
- The script reads only this process's `smaps` and `smaps_rollup` aggregates. It checks every expected field count, observes V8 space and code statistics and tries the one-MiB semi-space setting. The redirected output probe checks that the existing measurement driver can be observed without modifying an archived script.
- Added a second probe with Run's existing Node addon builder for a streaming aggregate, using `ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base e544e74 --no-supersede --also cl/rss-pages --suites cl/rss-pages` (r10980). This requests a no-op reading and a known 32 MiB private allocation, the upper end of the historical size difference.

### Why

A JS full-text parse touches host pages and temporarily allocates strings of the mapping table's size. At a large retained peak the measurement can bias its own outcome. A streaming reader returns fixed-width categories and keeps all addresses and paths out of the results.

### What worked

Both hosts exposed all expected fields. A one-MiB semi-space limit changed the reported total V8 limit from 4 GiB plus 192 MiB on x64 or plus 96 MiB on arm64 to plus 3 MiB on either host. The first returned calibration, on arm64, matched the kernel rollup and measured zero RSS difference on its repeat reading. A touched 32 MiB buffer added 33,558,528 resident bytes. That is the expected size plus one 4 KiB page. Its direct glibc mapping delta was identical.

### What didn't work

Neither minimal process exposed a V8-named anonymous mapping. The 120 x64 and 131–132 arm64 records in the startup processes increased measured RSS by 648–680 KiB during the full text read. A new JS measurement at the application's high water would have been a confound.

### What I learned

The two hosts have distinct Node versions and heap limits. Use within-host treatments before making any inter-host comparison. The first reading in the matched cohort is the original trim, followed immediately by the streaming reader. Only two passive readings and an additional forced GC take place before the worker validates live operations.

### What was tricky to build

The native probe needs Run's existing private Node addon builder but should not inherit the application's trace or allocator internals. A single private Float64Array with checked extent holds the results. It is beyond portable-toolkit scope, so it lives in the ticket beside the release program driver.

### What warrants a second pair of eyes

Review the C mapping classifier and verify that it only bins process-level memory observations. Check the first, repeated and post-GC reading offsets against the original `RESIDENCY` measurement.

### What should be done in the future

Retrieve both calibration logs and compare paired scenarios. Test an alternative cause if the first intervention moves neither anonymous RSS nor its distribution.

### Code review instructions

Read [the host probe](../scripts/40-probe.mjs), [the mapping reader](../scripts/40-pages.c) and [the JavaScript helper](../scripts/40-pages.mjs). Each gate is requested by name with `--also` and `--suites`.

### Technical details

The calibration and measurements use no elapsed-time counters. The scoped `cl/rss-vm` and `cl/rss-native` suites run the original 797-edit worker under both default and small semi-space settings. The [outer module](../scripts/40-churn.mjs) checks final counter equality and restores the original console sink after the archived driver completes.

## Step 3: Reconstruct the historical endpoints and isolate JS allocator behavior

The original retained schedule in r10636 reduced JS heap usage by about 32 MiB as the retained closures were drained. Its post-release total RSS stayed close to the peak. I reproduced a similar transition before any Lisp program ran and chose the allocation size from that observation.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Separate Linux accounting from V8's own counters and test whether an unrelated allocation can reuse the pages.

**Inferred user intent** Avoid a production heap change based on a misleading reading of host memory.

**Commit (instrumentation)** `98afe62` — streaming memory and allocator observations of the archived workload.

### What I did

The following Gate requests used `ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate` from this worktree, in separate tmux sessions. Logs for each demand came from `bash ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/40-save.sh REQUEST STAGE SUITE@ARCH …`. Stage is 40 or 41. Pass just the part of a suite name following `cl/rss-`.

```sh
gate test --base e544e74 --no-supersede --also cl/rss-vm,cl/rss-native --suites cl/rss-vm,cl/rss-native
gate test --base e544e74 --no-supersede --also cl/rss-js --suites cl/rss-js
gate test --base e544e74 --no-supersede --also cl/rss-trace --suites cl/rss-trace
gate test --base e544e74 --no-supersede --also cl/rss-pressure --suites cl/rss-pressure
```

- Recovered the historical phase series with `python3 scripts/40-history.py >sources/40-history.tsv`, using only existing PERF-05 logs. The active cohort remains 43 functions. During the retained peak the 668 extra closures correspond to 711 active-plus-retained functions and exactly that many native windows.
- Submitted r10983 for both backends. Changed the table to report live code bytes as a measurement. The ownership checks require the live window and program counts, not a compiler-specific amount of machine code.
- Added the JS-only experiment r10988, summarized by `python3 scripts/41-js.py r10988 >sources/41-js.tsv`. Added r10996 for a filtered diagnostic probe. Only recognized allocation labels and counts can enter the returned records, never unfiltered V8 traces.
- Extended the wrapper with an optional endpoint hook for ordinary and last-resort collections, with and without a controlled JS allocation. The original CL-018 and PERF-05 files are unchanged.

### Why

The historical equality of Lisp counters made it important to see if memory outside Lisp could reproduce the gap. Extra glibc capacity, actual JS objects and reusable V8 pages all need separate evidence.

### What worked

- The x64 r10980 control added exactly 33,558,528 RSS bytes for the touched 32 MiB plus a page, matching glibc direct allocation growth. The empty reading matched the kernel's rollup. The first and second readings differed by five pages on x64 and none on arm64.
- r10988 passed on both hosts. Keeping 4,096 arrays of 1,024 doubles through a GC increased used old space from 8.00 to 40.23 MiB on x64. Two ordinary collections after release left just 8.01 MiB there. RSS remained at 145.44 MiB. The last-resort request reduced RSS to 90.71 MiB, including a 50.67 MiB decline in anonymous writable 256–511 KiB extents.
- The arm64 JS-only worker reproduced this behavior with a different Node version. Glibc arena and directly mapped sizes did not change during either synthetic experiment.

### What didn't work

These were inspection issues. None were application failures.

- `tail -7 ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/40-{pages,compare}.txt` gave `tail: option used in invalid context -- 7`. Used `tail -n 7`.
- `zcat sources/41-js-r10988-arm64.txt.gz | cut -c1-230 | tail -13` while its transfer was in progress gave `gzip: sources/41-js-r10988-arm64.txt.gz: unexpected end of file`. The finished artifact passed decompression and all row checks.
- From the ticket root `grep -n 'phases\|sample\|checkpoint\|console.log\|release\|run\|gc\|trim' ../../../15/CTK-CL-018*/scripts/91-churn.mjs` gave `zsh:1: no matches found: ../../../15/CTK-CL-018*/scripts/91-churn.mjs`. The path from the ticket root begins with `../../15`. `ls -lh sources/*r10996*` before transfer similarly gave `zsh:1: no matches found: sources/*r10996*`.
- `cat sources/40-history.tsv | head -n 7` produced the seven requested lines and `cat: write error: Broken pipe`. Read small sections directly with `head`.

### What I learned

An observed decline in V8 physical bytes under ordinary GC can coexist with no decline in Linux RSS. Requesting last-resort collection also changes new space and large objects. A total before-and-after difference alone would overestimate its relevance to retention.

### What was tricky to build

To distinguish available JS capacity from changes in total live memory, the application needs both a branch that goes directly to the pressure request and a separate one that first grows the calibrated allocation. Both branches must return to CL-018's validation of active closures and close cleanly.

### What warrants a second pair of eyes

Review the gap between schedules at matched phases. Avoid interpreting all of a worker's RSS decline as bytes attributable to old closures.

### What should be done in the future

Verify all archived rows, compare fresh workers with the historical endpoints and inspect any direct pool metric the runtime supplies.

### Code review instructions

Read [the JS-only control](../scripts/41-probe.mjs), [the V8 counter probe](../scripts/41-trace.mjs) and [the application follow-up](../scripts/41-pressure.mjs) after the main wrapper.

### Technical details

The x64 worker uses Node v24.18.0 and arm64 uses v26.8.1. The JS-only growth happens after initializing the measurement addon. It includes neither Lisp execution nor any CTK executable-window churn. Each raw worker sample reports bytes. Derived tables use MiB.

## Step 4: Locate the resident classes and measure V8's page reuse directly

The small semi-space setting produced the intended physical reduction. The gap between native schedules actually widened. I used that result to narrow the interpretation, then confirmed a direct V8 pool counter with synchronized synthetic observations.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Separate the absolute process cost of a V8 configuration from the extra cost of having reached the retained peak.

**Inferred user intent** Report measurements that help prioritize compiler and runtime work.

### What I did

- Retrieved the complete r10983 logs and ran `python3 scripts/40-read.py r10983 >sources/40-compare.tsv`. The script checks worker identity, packet arithmetic, window and program populations, final release, cross-schedule normalized Lisp counts, and the mapping sums against the emitted totals.
- Used the r10996 x64 counter names to filter GC events in a separate parent process. `gate test --base e544e74 --no-supersede --also cl/rss-pool-js --suites cl/rss-pool-js` returned r11004. The arm64 worker used its own advertised `--no-memory-pool` treatment. Archived the [JS control](../sources/41-pool-js.tsv) with `python3 scripts/41-js.py r11004 pool-js >sources/41-pool-js.tsv`.
- Added an assertion to require fresh x64 event counters for each subsequent marker. Submitted `gate test --base e544e74 --no-supersede --also cl/rss-pool --suites cl/rss-pool` as r11007 after both hosts passed the short control. The separate untraced pressure and reuse experiment is r10999.
- Changed `40-save.sh` to write each transfer to its own partial output and check the gzip stream before the final rename. This prevents reading the partial file encountered in Step 3.

### Why

Each worker's resident total contains the common cost of running Node. The difference between workers after the same number of edits isolates the influence of the retention schedule under that configuration. Young-generation occupancy can be a significant part of the former without explaining the latter.

### What worked

The 16 r10983 workers passed. All ended the live stage with 387 additional Lisp words and 129 additional objects. The native x64 gap was 27.14 MiB immediately after trim. The first streaming sample placed 25.39 MiB of additional RSS in anonymous writable mappings. The V8 physical figure was 1.25 MiB lower for retention. Reducing both native workers' reported physical new space from 128 to 2 MiB lowered the absolute resident figures but left a 45.26 MiB gap. The x64 VM gap, by contrast, declined from 26.21 to 5.62 MiB.

The x64 r11004 order check found zero pooled chunks with the arrays live, 138 just after release, 139 after an ordinary repeat and zero after the explicit request. Physical old space fell from 43.75 to 9.25 MiB on release. The 34.50 MiB decrease is consistent with 138 chunks at about 256 KiB each.

### What didn't work

The advertised arm64 disabling flag was accepted but the 32 MiB release still showed 146.02 MiB RSS after another ordinary collection. The flag name is insufficient evidence that the relevant mechanism was disabled. The verbose probe did not supply useful pooled counts on either runtime. Only the x64 name-value trace supplied the observed triple.

### What I learned

V8's physical heap accounts for a different population of pages than the process's total resident set. The released chunks can remain resident while leaving a named space. The x64 synthetic case places the pool growth immediately after release.

### What was tricky to build

V8 writes many fields. The streaming monitor uses the child stdout arrangement already used by Gate. It retains only the pool counts, their ordinal and parsed workload records. Separate workers keep that filtering cost out of the process whose mappings we measure.

### What warrants a second pair of eyes

Check the pairing of markers with the immediately preceding collection, and the exact distinction between virtual extent sizes and resident bytes. Compaction and page pooling can move in the same run.

### What should be done in the future

Compare the native monitoring endpoint with r10999 and assess the residual gap. Ensure scope stays limited to a diagnostic ticket.

### Code review instructions

Read [the matched replay checker](../scripts/40-read.py) and [the streaming monitor](../scripts/41-pool.mjs) alongside [the design and initial findings](../reference/40-resident-memory-ownership-and-control-experiments.md).

### Technical details

All experiments use Gate's native host configuration. The VM label refers to the application's bytecode execution choice inside a Node process. The instrumentation adds no Gate interpreter or RV32 emulator request.

## Step 5: Check the application under collection pressure and correct a confounded reuse experiment

The two independent native x64 pairs both lost approximately 27 MiB of their *between-schedule* gap under a stronger collection. On the x64 traced worker I could account for this component with extra local chunks observed immediately before the treatment. The default reuse experiment did not separate the two schedules because a large young generation absorbed the extra load in both workers.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Identify what the V8 intervention changed in the application, then repeat the reuse experiment with the confound bounded by construction.

**Inferred user intent** Determine whether the first observed difference signals a persistent leak or capacity that the host can reuse and release.

**Commit (paired observations and controls)** `9cb4172` — initial worker comparisons, synthetic probes and pressure instrumentation.

### What I did

- Archived the passing 797-edit application pairs from r10999 and r11007. Ran `python3 scripts/41-read.py r10999 r11007` to compare old-space used bytes, young-space physical capacity, resident classes, glibc totals and observed x64 local pool counts. Added `rw12` as a separate column once the residual in that class was visible.
- Rechecked the collection event order in the x64 raw logs with `zgrep -h ' | CHUNKS' sources/41-pool-r11007-x64.txt.gz`.
- Recorded the confound and follow-up in the design before adding a bounded reuse worker. Supplied the same semi-space setting already demonstrated in r10983. This time, mark the before-growth observation, live arrays and dropped arrays as well as the ordinary and pressure controls.
- Sent the bounded measurement and the scoped checkpoint from this worktree. These are the complete verdict commands.

```sh
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base e544e74 --no-supersede --also cl/rss-bounded --suites cl/rss-bounded
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate checkpoint --base e544e74 --no-supersede --also cl/rss-probe,cl/rss-pages,cl/rss-js,cl/rss-trace,cl/rss-pool-js,cl/rss-pressure,cl/rss-pool,cl/rss-bounded,cl/rss-vm,cl/rss-native --suites cl/rss-probe,cl/rss-pages,cl/rss-js,cl/rss-trace,cl/rss-pool-js,cl/rss-pressure,cl/rss-pool,cl/rss-bounded,cl/rss-vm,cl/rss-native
```

### Why

The effect of the last-resort request cannot be ascribed to a single operation. It shrinks other heap spaces even when there are no extra retained closures. The relevant comparison subtracts the simultaneous changes in both workers to remove that common contribution. The follow-up asks whether JS can actually reuse the pages.

### What worked

r10999 and r11007 both passed on x64 and arm64. x64 ordinary GC left +27.59 MiB in the untraced pair despite the same reported V8 physical heap size. Last resort left only +0.07 MiB. In the traced pair, V8 reported 221 and 111 local chunks at the same GC event number and zero in both workers after the pressure request. Its estimated 27.50 MiB capacity difference agrees with the observed 26.98 MiB change in the RSS gap. The 6.50 MiB residual in this pair came chiefly from 4–8 MiB anonymous writable extents and the main process heap. The analysis leaves the ownership of those pages open.

### What didn't work

- The default x64 32 MiB reuse experiment raised old-space use by 32.22 MiB but simultaneously cut physical new space by 32.48 MiB in both workers. The difference in RSS growth was only 0.24 MiB. That exposure is inconclusive. The new controlled measurement r11018 and checkpoint r11021 are separate requests.
- While checking link syntax, `rg 'unlink 79-' ../../../../../../tools/gate/docs/user-guide.md` from the ticket directory emitted `rg: ../../../../../../tools/gate/docs/user-guide.md: IO error for operation on ../../../../../../tools/gate/docs/user-guide.md: No such file or directory (os error 2)`. Checked the CLI from the repository root and read `tools/gate/load.ts` to confirm that an individual numbered file and its own local link are supported.

### What I learned

The traced pair starts with more variability in larger mappings, before the pressure request. Assigning its entire initial RSS gap to pooled pages would overstate what the counter explains.

### What was tricky to build

A default control, a pressure-only intervention and a reuse challenge answer different questions. To retain the original endpoint, all new observations happen synchronously before the live validation calls. The JS array references cross a collection and are used afterward. V8 can discard neither the observed payload nor the original active closures before the appropriate measurement.

### What warrants a second pair of eyes

Check that the reported extra counts are local, that the 256 KiB scale is explicitly empirical and that no amount of resident memory is used as a pass criterion.

### What should be done in the future

Read the bounded-space results and repeat the original pairs from the final scoped checkpoint when those items run afresh. Keep any negative result in the final decision.

### Code review instructions

Compare the [application controls](../scripts/41-pressure.mjs) with [the original nested hook](../scripts/40-churn.mjs), then inspect the multiple-stage assertions in [the archive reader](../scripts/41-read.py).

### Technical details

The `pressureEffect` row subtracts the final RSS after pressure from the ordinary reading. The `growth` row subtracts the pre-growth reading from the live-array reading. Each `delta` subtracts release from retention, so a negative growth delta means the retained worker touched fewer additional resident pages.

## Step 6: Demonstrate pooled-page reuse and repeat the measurements on the final diagnostic tree

I recovered two accepted Gate requests after their monitoring connections closed. The bounded experiment showed direct reuse of the V8 chunk pool in the live application. The checkpoint gave fresh comparative runs. Those independently repeated the main pressure result and also showed that semi-space size did not reliably predict the native schedule gap.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Recover all results without a duplicate submission. State exactly which pools and worker configurations support the attribution.

**Inferred user intent** Put a quantitative, reproducible explanation into the performance retrospective and avoid recommending an unmeasured production tradeoff.

**Commit (direct x64 tracing and bounded challenge)** `6c435cd` — collect the direct counts and expose the cap in the reuse treatment.

### What I did

- Resumed both clients using `ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate wait r11018` and `ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate wait r11021`. The earlier worker jobs continued on the server. Kept the wait output with each original submission log.
- Read both complete r11018 worker logs and generated `sources/41-comparison.tsv` using `python3 scripts/41-read.py r10999 r11007 r11018`.
- Retrieved fresh x64 pressure, pool, VM and native checkpoint observations with `bash ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/40-save.sh r11021 41 pressure@x64 pool@x64` and `bash ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/40-save.sh r11021 40 native@x64 vm@x64`. Read the x64 baseline with `python3 scripts/40-read.py r11021 x64` during the arm64 jobs.
- Linked the diagnostic documents to the scripts and archives via `docmgr doc relate --doc`. Checked ticket metadata with `docmgr doctor --ticket CTK-CL-PERF-07 --stale-after 30`.

### Why

A synchronous collection can trigger several independent reductions. Seeing the V8 pool shrink as an allocation becomes live and return to its earlier size as those objects are released is stronger evidence of available capacity than a single before-and-after RSS figure. The repeat discovers whether the initial pairing was unusual.

### What worked

The x64 bounded experiment consumed 129 pooled chunks in the early worker and 127 in the worker that had retained to peak. Neither worker required an increase in RSS at the live-array observation. After release and one ordinary repeat they had their starting counts again. A final pressure request emptied both. The independently repeated default worker had 220 local chunks compared with 112. The measured reduction in the gap was 27.04 MiB, matching the approximate capacity difference of 27 MiB.

### What didn't work

- Both verdict commands recorded in Step 5 printed `gate: the connection closed` after submission. The two `wait` commands recovered the existing requests. No replacement job was requested.
- `cat ../../../14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate | head -n 60` from the ticket root emitted `cat: ../../../14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate: No such file or directory`. Inspected the actual route with `head -n 26 ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate` from the repository root.
- The capped x64 native schedule gap was 45.26 MiB in r10983 and 0.73 MiB in r11021. The cap did lower both absolute figures consistently. I revised the report to distinguish these observations and withdrew a directional conclusion about the capped gap.

### What I learned

Even at a fixed application endpoint, the old-space capacity and population of pooled chunks depend on earlier allocation behavior. The x64 ordinary and pressure measurements repeated more closely at default heap sizing. The arm64 runtime's response to the same 32 MiB exposure is different enough to require a separate explanation.

### What was tricky to build

The bounded early-release worker already had enough available chunks to satisfy 32 MiB. This confirms reuse but does not quantify a unique advantage for the initially larger pool. Each step is labeled by its treatment so a repeated GC observation cannot be mistaken for an ordinary unmodified endpoint.

### What warrants a second pair of eyes

Review the x64 fresh counts and the exact before-and-after pressure readings against the raw logs. Check that both of the observed residual classes are included before concluding how much of the gap has been explained.

### What should be done in the future

If the application needs a particular RSS budget, measure latency, new allocations, process high water and the post-idle trajectory under realistic repeats before choosing any host policy. None of these diagnostics changes the default process settings.

### Code review instructions

Start at [the findings](../reference/40-resident-memory-ownership-and-control-experiments.md#what-the-native-application-shows). Check the direct population changes in [the comparison table](../sources/41-comparison.tsv), then review the original Gate logs with each request ID and host in its filename.

### Technical details

The fresh x64 checkpoint jobs are j11032 for the pressure and reuse workers, j11034 for direct pool observations, j11036 for the VM and j11038 for native. These are additional observations. The source implementation remains the same as `e544e74`.

The [checkpoint verdict](../sources/41-checkpoint.txt) on tree `ed9cbbd331b5373a` passed all 20 host items (18 run, two shared). The repeat archive includes j11033 for arm64 pressure, j11053 for arm64 pool, j11037 for the VM and j11044 for native. I ran `gzip -t sources/{40,41}-*.gz`, `python3 scripts/40-read.py r11021 > sources/40-repeat.tsv` and `python3 scripts/41-read.py r11021 r11021 > sources/41-repeat.tsv` from the ticket, and removed this worktree's own link with `npm run -s gate -- unlink 79-residency.local.ts`. The repeat native arm64 trim gap was 14.44 MiB and the separate pressure pair ended with a 7.87 MiB residual. These differences are reported in the guide. The closing evidence commit can be located with `git log --oneline -- ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/41-repeat.tsv`.
