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
RelatedFiles: []
ExternalSources: []
Summary: Observing the host-side resident memory that survives a temporary peak.
LastUpdated: 2026-12-16T12:38:30-05:00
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
