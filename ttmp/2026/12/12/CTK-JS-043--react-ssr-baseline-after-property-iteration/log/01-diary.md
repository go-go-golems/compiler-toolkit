---
Title: Diary
Ticket: CTK-JS-043
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-12T19:26:25.264509515-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## Step 1 — Set up the merged-tree measurement

The two pull requests have landed. I used compiler-toolkit `91b6357` as the base of `ctk-js-043/react-ssr-baseline`. This measurement compares Node, the normal profiled native compiler and that same compiler with the five selected passes from CTK-JS-042. I kept the harness changes in the ticket.

### Prompt Context

**User prompt (verbatim)** “ok, let's establish the new baseline”

**Assistant interpretation** Measure the 200-render workload on the reserved machine and report the cost to build and run it.

**Inferred user intent** Find out how far the merged renderer remains from Node and distinguish the default compiler from optional optimizations before choosing another change.

### What I did

- Checked the merged revision, JS-041 timing evidence and JS-042 driver. Read the JS benchmark, the timing protocol and gate guide chapters 1 and 8.
- Created CTK-JS-043 with docmgr. Updated the benchmark temporarily to select `iteration`, `dispatch`, `output`, `scan` and `strings`. The normal PGO build remains available alongside it.
- Kept the standard JS capture and training step. Each native compilation reads the same listing, source and profile in its own worker with the benchmark's Node arguments. Stored selection counts, input digests and worker peak RSS alongside the existing stage times.
- Added a separate render before the timed rounds for each configuration. A fresh Python parent runs the usual command, checks its output via the harness and reports the child's Linux peak RSS. Timing still calls the original runner directly.

### Why

Reusing the JS-040 timing patch would request two deleted selectors. Compiling twice in the original worker would make its second memory high-water mark include the first build. An aggregate scheduler RSS sample also includes the harness.

### What worked

`node --conditions=ctk-source tools/bench-js/bench.ts items --workloads react-ssr --builds node,ours-pgo,ssr-iteration --rounds 3` returned just `js/react-ssr`. A probe of `jsCommand` returned different paths ending in `.pgo.so` and `.iteration.pgo.so`. A Python subprocess probe of Node returned 45,216 KiB via child resource usage and 42,656 KiB from within Node before exit. The parent sees the child's full lifetime. The patch round trip left no edits under tools.

### What didn't work

`ls .gate.d/*local* 2>/dev/null` printed `zsh:1: no matches found: .gate.d/*local*`. No local script is necessary. `git switch -c ctk-js-043/react-ssr-baseline` created the branch but reported `error: Unable to create '/home/manuel/code/wesen/go-go-golems/compiler-toolkit/.git/worktrees/js-023-v8-compare/HEAD.lock': Read-only file system` and `fatal: unable to update HEAD`. Confirmed that the branch existed and switched to it with approved access. Review of the initial patch caught an over-escaped newline expression before running.

### What I learned

The old prose confused rounds, renders and rows. The profile tag `N2-R50-SEED54321` means two renders with 50 rows per page. The timed tag `N200-R200-SEED12345` means 200 renders with 200 rows. See the loops over R and N in tools/bench-js/programs/react-ssr.driver.js.

### What was tricky to build

The request uploads a temporary worktree diff. The runner has to see the same build names and file paths at build, timing and report time. A shell exit trap reverses just the ticket patch after the request.

### What warrants a second pair of eyes

Check that both compiler records share source and profile digests and that the selected build really rewrote iteration regions. The old measurements were taken in another request.

### What should be done in the future

Run the comparison and verify each renderer and startup cell.

### Code review instructions

Start with scripts/02-timing.sh and scripts/01-baseline.patch. Compare jsCommand in tools/bench-js/js.ts with runJs and the startup subtraction in tools/bench-js/render.ts.

### Technical details

Three rounds match the prior scheduled baseline and the benchmark default. Memory is one process observation per configuration. The compiler's peak covers the Node worker, including imports and decoding. It excludes the training driver and compiler subprocesses such as cc.

## Step 2 — Submit one timing request

The scheduler accepted the instrumented benchmark as `r4774` for tree `7fe25317b5dd3169`. The only timed workload is React SSR. Both phases come from this request.

### Prompt Context

See Step 1. **Commit (code)** `225b874` — CTK-JS-043: isolate compiler and renderer memory for the merged SSR baseline.

### What I did

Ran `batch bash ttmp/2026/12/12/CTK-JS-043--react-ssr-baseline-after-property-iteration/scripts/02-timing.sh js043-baseline`. While the build ran, I checked all four prior timing records from CTK-JS-040 and 041 and corrected the training description in the three reports that cited those settings.

### Why

The old result is a comparison point for the new guarded configuration. Accurate input sizes matter for interpreting a profile. The underlying measurements and raw evidence are unchanged.

### What worked

The scheduler listed exactly `js/react-ssr`. The checkout uploaded at `225b874` plus the temporary benchmark patch. The original JS-040 and JS-041 records all say `train_n: 2` and `N2-R50-SEED54321`.

### What didn't work

`git add -- "$T"` with T set to this ticket reported `fatal: Unable to create '/home/manuel/code/wesen/go-go-golems/compiler-toolkit/.git/worktrees/js-023-v8-compare/index.lock': Read-only file system`. I requested permission and the authorized retry staged and committed the setup. No index workaround.

### What I learned

The training dimensions match the old result even though the former prose said otherwise.

### What was tricky to build

Startup is a separate program with no profile. It must still run under each build name so that the standard timing adjustment has a matching reference.

### What warrants a second pair of eyes

The temporary patch only supports the three configurations in this request. The memory run checks its stdout separately and is excluded from the three timing rounds.

### What should be done in the future

Check the sample spread before comparing this run with JS-041.

### Code review instructions

Read scripts/03-review.ts alongside tools/bench-js/render.ts. It uses the existing calculation for each adjusted time.

### Technical details

The scheduler includes both build and measure jobs. The benchmark stores readProfile's serialized profile digest and the source digest in each native compile record.

### Scheduling notes for Step 2

`npm run -s gate -- explain r4774` showed a wait for build memory, then a running build. The scheduler's estimate rose after the build exceeded its prediction. `npm run -s gate -- log r4774 bench/timed:build --tail 18` reported no failed item with an outcome. The database showed j4775 running and j4776 queued. `npm run -s gate -- log r4774 --job j4775 --tail 16` exited 2 with `gate: j4775 is not a job of r4774: log shows the jobs whose outcomes r4774 has (none yet)`. The log command requires an outcome. The hosts view still showed the job consuming a core at 250 seconds. Kept the original request.

## Step 3 — Reject the first timing and retain its build

Request `r4774` passed the build and timed jobs in 13:01. All six cells passed the output checks. The scheduler's spread flags and per-round interference make the elapsed-time comparison unsuitable for a baseline.

### Prompt Context

See Step 1. The comparison needs representative execution times.

### What I did

Read `js043-baseline.json` and the state file. Ran `node --conditions=ctk-source "$T/scripts/03-review.ts" "$T/sources/js043-baseline.json"` with T set to CTK-JS-043. Examined the scheduler's report of the completed build with `npm run -s gate -- log r4774 --job j4775 --tail 12`. Checked how `tools/bench/timing.sh` locates an existing build. Wrote scripts/04-reuse.patch and scripts/05-remeasure.sh to request the same timing item with the original work directory. The wrapper leaves the scheduler, CPU selection, timing runner and result handling intact.

### Why

The normal benchmark classifies a spread above 10% as noisy. Every renderer in this run exceeded that threshold. The critical comparison must keep exactly the same training profile, object files and memory records while allowing the elapsed times to be measured again. Recompiling on this busy machine would add work and introduce another variable.

### What worked

j4775 recorded one profile for 73 functions in 5,070 ms. The two native compiles together with their setup took 227,771 ms. The source and profile digests match. The optional configuration selected 34 iteration regions, three dispatches and one each of the remaining three passes. All three memory samples completed and the JS benchmark edits were reversed.

### What didn't work

`batch bash "$T/scripts/02-timing.sh" js043-baseline` returned success. The recorded wall spreads were 38.36% for Node, 46.46% for standard PGO and 20.29% for the optional configuration. CPU 29 was 48.4% busy during the third round in CPU 15's reserved group. The 1.871 ratio is unreliable. Kept the raw files with the original label and stripped trailing blanks in the state file only.

### What I learned

The scheduler's verdict covers successful execution and output. It records interference, and the report marks noisy results. Neither condition prevents the job from returning zero.

### What was tricky to build

The previous build directory outlives its request for a short time. The repeated measurement uses it read-only, with a distinct result label and one ordinary timing slot. The saved file `renderer-peak.json` is written last during the build and is checked before scheduling execution.

### What warrants a second pair of eyes

A repeated run must identify the original build and avoid reporting its compiler or memory measurements twice. Inspect both per-round interference and timing spread.

### What should be done in the future

Select a quieter measurement for the baseline. Do not combine noisy and quiet rounds.

### Code review instructions

Review the first records in sources and the reproduction commands in the report. The cached-build shortcut only applies to this one server directory. Independent reproduction starts with scripts/02-timing.sh.

### Technical details

j4776 measured all three renderers and their empty programs in three successive rounds on CPU 15. Clock readings of 3,787–3,790 MHz did not indicate how busy the surrounding cores were.

## Step 4 — Establish the baseline from r4779

The second request measured the exact binaries of r4774. Its workload spreads were below the repository's noise flag and other CPUs in the reserved group reached at most 1.1% activity per round. I saved it separately and used it for the baseline.

### Prompt Context

**User prompt (verbatim)** “try again i think cores are free now”

**Assistant interpretation** Repeat the timing now that a timing slot may be available.

**Inferred user intent** Get a reliable comparison with Node without repeating compilation.

**Commit (code)** `4de5ac8` — CTK-JS-043: record build costs, flag noisy timings and correct training dimensions.

### What I did

Ran `batch bash ttmp/2026/12/12/CTK-JS-043--react-ssr-baseline-after-property-iteration/scripts/05-remeasure.sh 1`. The scheduler recorded `PASS  timing timing/js043-remeasure-1 (r4779) on tree 567f2e92b7ce2046 after 0:14: 2 items, 2 run, 0 shared, 0 already proven`. The first job validated the saved build path and j4781 ran the benchmark. Compared the paired JSON files field by field for compile records, peak memory measurements, build names and checksums. Used the repository's jsRunTime on the accepted results and the older r4717 results.

### Why

Only the noisy elapsed times needed replacing. Using a new label retained the rejected run and its diagnostics. Referring to the existing work directory kept both binary files, the Node input, training profile and startup programs fixed.

### What worked

All six workload and startup cells matched their expected output. The three adjusted medians were 385.209 ms for Node, 1,383.273 ms for standard PGO and 808.598 ms for the experimental configuration. The ordinary and optional compiler data were identical to their corresponding records in the first run. `git diff --exit-code -- tools` confirmed reversal of the temporary changes.

### What didn't work

No execution failures. The empty startup wall measurements remain noisy. The report records the size of each subtraction. The compilation numbers were measured under throughput load during r4774.

### What I learned

The merged optional build takes 2.099 times Node's adjusted time here. The older ratio also reflects a faster Node measurement in r4717. The two native policies in r4779 form a better comparison for their combined effect.

### What was tricky to build

The reuse wrapper must keep the old directory for inputs and the fresh label for outputs. It is for this particular cached build only. The report includes a durable fresh-build command.

### What warrants a second pair of eyes

The configured native variant enables all five selectors together. Assigning the entire 41.54% time reduction to iteration would overstate its measured effect.

### What should be done in the future

Use the accepted baseline for the next hotspot study. No further timing, profiling, gate verdict or compiler change was needed here.

### Code review instructions

Run `node --conditions=ctk-source "$T/scripts/03-review.ts" "$T/sources/js043-remeasure-1.json"` with T set to this ticket. Review the adjusted values and the build records in the report.

### Technical details

The measurements used Node v22.23.5 and CPU 15 of uu. The host reported 3,790–3,794 MHz during the accepted rounds. The initial tree was `7fe25317b5dd3169`, the timing repeat was `567f2e92b7ce2046`. Compiler sources in both match merged `91b6357`. No production benchmark or compiler file is part of the final diff.
