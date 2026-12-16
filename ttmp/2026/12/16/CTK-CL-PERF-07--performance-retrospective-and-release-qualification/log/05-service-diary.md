---
Title: Service diary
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
Summary: Daily protocol, controls and evidence for steady application latency.
LastUpdated: 2026-12-16T13:19:16.420963826-05:00
WhatFor: Reconstruct the sustained service experiment and its limits.
WhenToUse: Before repeating this comparison or attributing latency to GC.
---

# Service diary

## Step 1: Design a matched warm service comparison

The previous process studies include setup. To answer a question about recurring service, I traced the image entry to the real file reader and checked the independently maintained SBCL source setup. Both can return the same ordered report, including the rejected line.

### Prompt Context

**User prompt (verbatim)**

> is it the GC / allocation?

**Resumed implementation brief (verbatim)**

> Then implement, you can use subagents when appropriate. All should commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
>
> After each milestone / significant work is done:
>  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>  Commit and push the bsidian vault when done (go-go-parc vault).

**Assistant interpretation** — Measure recurring application requests and distinguish allocation pressure, observed collection overlap and the cost that remains. The coordinator handles publication.

**Inferred user intent** — Base the next performance decision on end-to-end data.

### What I did

- Switched the separate worktree `/tmp/ctk-perf07-closures` to new branch `ctk/cl-perf-07-service` from `2bae4e0`. Created this diary and a reference via `docmgr doc add`, renumbering for independent work.
- Studied the PERF-01 producer and oracle, CL-017 reference, process accounting, CTK session instrumentation and PERF-07 comparison harness.
- Designed a single-client warm workload with controlled ordering, cached reply calibration, heap collection marks and lifetime resource counters.

### Why

A microbenchmark would lose the scanner and library calls. A startup total would include work that doesn't recur on each request.

### What worked

The existing saved entry opens the file on every call. The source reference prints the corresponding two-value result.

### What didn't work

No setup failures. The existing application trial has only two unmodified calls per worker, insufficient for a distribution.

### What I learned

The two duration fields are mean and median. The independently checked malformed line matters as much as the service rows.

### What was tricky to build

The warm timing boundary must exclude compilation and restore. Lifetime peak RSS still includes both, and a counter change between replies may include bookkeeping.

### What warrants a second pair of eyes

Review whether cached responses have equal output bytes and collector instrumentation, whether both native selections actually run, and whether each file is a fresh copy.

### What should be done in the future

Probe the installed reference implementation on uu, then validate the worker protocol in Gate.

### Code review instructions

Read the [service design](../reference/50-measuring-sustained-event-report-service.md) against `03-events.mjs`, `03-events.py` and `26-reference.lisp`.

### Technical details

A four-way balanced crossover gives 16 independent workers. Each worker supplies 1,000 report observations and 1,000 cached controls, with two of each in correctness mode.

## Step 2: Connect the image producer and reference application

**Commit (design)** — `beb57f1`. I added a ticket-local Gate configuration, counter probe, worker processes, protocol driver and timing launcher. All worker calls are under Gate. The design stays independent of startup policy and avoids changing any application or toolkit source.

### Prompt Context

**User prompt (verbatim)** — See Step 1.

**Assistant interpretation** — Use the real pinned application on both sides and keep evidence of exactly which path ran.

**Inferred user intent** — Make the comparison repeatable and quantify recurring allocation and collection.

### What I did

- Ran `npm run -s gate -- link ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/gate/82-service.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 2bae4e0 --suites cl/service-probe` in tmux, then `ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r11045 cl/service-probe@x64 --tail 10`.
- Added `50-drive.py`. The existing producer runs in `check` mode even in a timing campaign. The workers receive their own verified copies and an identical response contract.
- Used `50-ctk.mjs` for VM, on-entry and grouped on-install policies. Recorded selected files at grouping time, installed and final native link counts, heap counters and zero-based collection indices.
- Loaded the installed CL-017 `check.lisp` inside `50-sbcl.lisp`. Required SBCL 2.1.11.debian and ASDF 3.3.7.3. Used the existing CL-015 after-GC hook approach and a point stack reading.
- Submitted `ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 2bae4e0 --suites cl/service,cl/service-sbcl` in tmux. This is an isolated ticket probe, with `TK_CHECKS=1` on CTK.

### Why

The SBCL control-stack reader is implementation-specific. The probe established its availability before the driver used it. A digest validates the full sequence on offline replay. Each individual reply must first pass an exact byte comparison online.

### What worked

Gate r11045 passed. On uu it reported `SBCL 2.1.11.debian stack SB-KERNEL::CONTROL-STACK-USAGE usage 4288 dynamic 25682208 bytes 25682208 hooks 0`. The SBCL arm of r11049 passed, including both commands, version pinning and two responses per block.

### What didn't work

No protocol failure on the reference arm. CTK checks were still running as I recorded the probe.

### What I learned

The installed implementation exposes current stack bytes in a private SB-KERNEL symbol. This point sample cannot establish the high water mark during an inner scan. The CTK maximum activation depth uses a different unit.

### What was tricky to build

A snapshot command itself can allocate. A mark belongs to the next observed counter change, which can include a command boundary. The audit requires at least as many observed collections as marked indices and allows multiple collections in one interval.

### What warrants a second pair of eyes

Check that the total block clock includes digest updates while the per-request clock excludes them, and that all REPORT commands reach the image entry.

### What should be done in the future

Complete CTK checks, run the timing request on uu and audit worker distributions.

### Code review instructions

Start with `schedule`, `command_lines` and `verify` in `scripts/50-drive.py`. Inspect `50-ctk.mjs` and `50-sbcl.lisp` side by side. The [probe output](../sources/50-probe-uu.txt) identifies the installed counter API.

### Technical details

The scheduling estimate uses the prior [repeat measurements](../sources/clperf07-events.tsv). At 72.18 ms per call, 12,000 CTK calls would take 866 seconds. The configured 17 minutes adds time for the producer, restores, reference service and control blocks. This estimate does not set a latency acceptance criterion.

## Step 3: Validate both hosts and prepare the offline reader

**Commit (workers and protocol)** — `a02cbd7`. Gate r11049 passed all three requested items in 1 minute 56 seconds. I retained the verdict and all three job logs. I submitted the measured campaign from the committed worker code and kept the replay code independent of the worker executables.

### Prompt Context

**User prompt (verbatim)** — See Step 1.

**Assistant interpretation** — Compare complete request distributions and control blocks per independent worker.

**Inferred user intent** — Learn how often the implementation collects, and whether expensive responses persist outside those events.

### What I did

- Collected `ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r11049 cl/service@x64 --tail 35`, the corresponding `cl/service@arm64` and `cl/service-sbcl@x64` logs. The direct Gate logs are in `sources/50-first-*.txt`.
- Submitted `PATH="/tmp/ctk-perf07-closures/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/tmp/ctk-perf07-closures/ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources tools/bench/uu.sh clperf07-service` via tmux, request r11054. The timing tree includes untracked check receipts. All worker, producer and configuration sources are at `a02cbd7`.
- Added `51-summary.py`. It audits the crossover and data identity before computing one record per worker and command. It can also print across-worker ranges for each metric. Recorded both the worker APIs and commands in the reference.

### Why

Pooling the 4,000 requests per engine would hide differences in worker startup state, time and order. The worker is the replication unit. Splitting each worker block into two equal halves permits an additional check for drift.

### What worked

Both CTK hosts selected 15 initialization units grouped into four links, compared with eight links under on-entry. Each native worker made 602 invocations over the two checked reports. All mappings were released. SBCL returned the same complete answer. No timing clock was used to summarize those observations.

### What didn't work

An exploratory search `rg -n 'random.*median|median.*random|alexandria:median' apps/common-lisp ttmp/2026/12/{15,16}/*PERF* -g '*.md' | head -12` gave `zsh:1: no matches found: ttmp/2026/12/15/*PERF*`. Repeating with the two date directories and no ticket glob found no documented cause of the counter difference below. I left the cause unassigned.

### What I learned

The pair of reports allocated 434 objects on uu and 414 on bling. Each host had an independently built image and a different Node version. Each host's policies agreed exactly with each other. The measured experiment uses one shared image identity for the CTK workers.

### What was tricky to build

Counter semantics differ. `instructions` counts VM dispatch steps, and `native.invocations` counts entries into generated code. Neither indicates CPU instructions. The reader preserves the units and reports both counters separately.

### What warrants a second pair of eyes

Check the crossover columns, ordered predecessor balance, units and offline digest verification. Ensure the marked median is absent when no collection was observed.

### What should be done in the future

Read the returned timing archive, compare REPORT with its PING control and inspect overlap with collections.

### Code review instructions

Read [the verdict](../sources/50-first.txt), [worker reader](../scripts/51-summary.py) and [the implementation guide](../reference/50-measuring-sustained-event-report-service.md). The host logs include all before and after statistics.

### Technical details

The controlled request initially queued at rank zero behind an existing timed run and nine active work cores. `ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate explain r11054` distinguished wait time from execution. No other request was cancelled.

## Step 4: Separate tail observations from typical request cost

**Commit (reader and checks)** — `148148f`. The measured application campaign completed successfully on uu. The four rotations provided 16,000 exact real replies and 16,000 cached replies. The eleven highest-latency CTK reports in each worker aligned exactly with eleven collection marks.

### Prompt Context

**User prompt (verbatim)** — See Step 1.

**Assistant interpretation** — Explain how collection overlaps the observed distribution without assigning it the entire cost of a request.

**Inferred user intent** — Choose the next intervention with evidence.

### What I did

- Collected the `r11054` receipt, host state and all 17 JSONL records. The actual timing job took 310 seconds, with 10 minutes 27 seconds from submission to completion including the queue.
- Ran `python3 -B ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/51-summary.py ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/clperf07-service.jsonl` and `python3 -B ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/51-summary.py ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/clperf07-service.jsonl --ranges` offline. Added explicit p99 mark, maximum unmarked time and capacity columns and regenerated both tables. Removed the local Gate configuration with `npm run -s gate -- unlink 82-service.local.ts`.
- Reviewed all marked indices and sorted ranks. Recorded the observed medians, p95, p99, maxima, PING, drift, link size, allocations and limits in the reference.

### Why

A single outlying value could distort a mean. The marked indices explain which observations determine the p99 rank and how much of the total block response time falls inside those requests.

### What worked

The independent reader accepted the ordering, versions, oracle digests, image, counters and command schedule. All 12 CTK workers showed exactly the same eleven collection indices. The ten slowest and the nearest-rank p99 were all marked. The VM median across unmarked worker medians was 14.243 ms, while SBCL's overall median was 58.33 µs.

### What didn't work

There were no timing or replay failures. An early `ls ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/ | grep clperf07-service` returned no match before the job completed. Gate returned both files on completion. The hypothesis that these collections alone explain typical latency lacks support. Whole marked reports occupied only 4.40–4.89% of each worker's summed response time.

### What I learned

The application selections reduced VM dispatches by about 6.15% with 301 native invocations per report. Both had a higher median than the VM in all four rotations. Grouping reduced linked code bytes but left request counts unchanged. Readiness did not imply stationary latency.

### What was tricky to build

Each CTK worker had only eleven marked reports. That is enough to put one precisely at nearest-rank p99, but the shared image makes observations correlated. A mark records a change in a counter and cannot measure a pause duration.

### What warrants a second pair of eyes

Check the complete response time share calculation and the distinction between median worker summaries and absolute maxima. Compare marked rank with the unmarked maxima in the worker table.

### What should be done in the future

Measure collector duration directly and assess capacity as a controlled variable.

### Code review instructions

Use the [raw observations](../sources/clperf07-service.jsonl), [timing receipt](../sources/50-time.txt), [worker table](../sources/50-workers.tsv) and [ranges](../sources/50-ranges.tsv).

### Technical details

There are no clock fields in check blocks. The source producer uses `trial=check` in the measured file too. For each measured worker the controller has a `latency_ns` array of 1,000 values per command. The p99 is the 990th smallest and the maximum is the 1,000th.

## Step 5: Design a scanner and capacity comparison

**Commit (sustained baseline)** — `2bc74b2`. The application data justified a direct test of collector duration, entry frequency and memory. The coordinator requested an isolated follow-up on the same branch.

### Prompt Context

**User prompts (verbatim)**

> what does "reconstructing the suspended lisp calls" mean?

> should we try different garbage collection architectures? the GC Handbook got a new release recently in 2025 I think, I think a lot of progress has been made. What kind of GC do we use?

**Assistant interpretation** — The coordinator handles the conceptual answer. Test two existing scanner choices and two capacities on the warm application, keeping the execution engine fixed.

**Inferred user intent** — Determine whether measured collector behavior warrants a new architecture.

### What I did

- Read `heap.ts`, `node-heap.ts`, PERF-05's scanner setup, CL-016's compaction wrapper and the existing `restore` world injection example.
- Created a [second design](../reference/52-scanner-and-capacity.md) with `docmgr doc add` before implementing the new experiment. Defined the timer boundary, liveness controls, comparison units and limits.

### Why

At eleven collections per 1,000 reports the baseline p99 is precisely on a collection. Changing frequency independently of scanner cost should distinguish rank effects from shorter pauses.

### What worked

The VM can restore into an explicit World with either heap. The existing service controller already handles both command orders and exact replies.

### What didn't work

`rg -n 'compact|collect|constructor|initialWords|maxWords|arena|capacity' apps/common-lisp/src/world/{heap,node-heap}.ts` reported `rg: apps/common-lisp/src/world/node-heap.ts: No such file or directory (os error 2)`. `cat apps/common-lisp/src/world/node-heap.ts` likewise reported `cat: apps/common-lisp/src/world/node-heap.ts: No such file or directory`. Searching `rg -n 'class NativeHeap|interface NativeHeap' apps/common-lisp` located the Node adapter at `apps/common-lisp/src/node-heap.ts`.

### What I learned

NativeHeap replaces only the scan implementation. The allocator's growth copy is separate from compaction, so its time is outside the wrapper.

### What was tricky to build

The native scanner builds its addon lazily. The larger heap might defer this into measured work. Calling `scanner()` before restore measures setup separately for both native arms.

### What warrants a second pair of eyes

Review timing boundaries, the independent state check after forced collection and selection of 524,288 words.

### What should be done in the future

Probe interception, run checked requests on both hosts and submit a separate timing campaign.

### Code review instructions

Follow `Heap.make` into `compact` and `mark`, then inspect the overridable `scan` implementation in `NativeHeap`.

### Technical details

One extra doubling beyond the 262,144-word finale gives 524,288 eight-byte words. This changes starting capacity and leaves policy defaults untouched.

## Step 6: Instrument the two scanners and the actual application

**Commit (controlled design)** — `08d70cf`. Instrumentation lives in a separate VM worker. The baseline controller, ordering, response protocol and earlier raw archive remain unchanged.

### Prompt Context

**User prompt (verbatim)** — See Step 5.

**Assistant interpretation** — Measure time inside compaction while holding application work constant.

**Inferred user intent** — Compare existing, deployable interventions before considering larger changes.

### What I did

- Submitted `npm run -s gate -- link ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/gate/83-service-heap.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 2bae4e0 --suites cl/service-scan-probe`. Gate r11058 passed both hosts. On uu one forced collection entered the compaction wrapper once in each heap and the native scan wrapper only for NativeHeap.
- Added `52-ctk.mjs`, `52-drive.py` and `52-time.sh`. Reused `schedule`, `command_lines`, `verify` and `emit` from the baseline via `runpy`. Because the baseline's executable path is fixed, this worker has a short separate process launcher with the same `wait4` accounting. I left the measured baseline unmodified.
- Added clock-free accounting for correctness mode and submitted `ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 2bae4e0 --suites cl/service-heap`. Each variant checks the forced collection, exact post-collection report, independent offsets oracle, package, random state and live counts.

### Why

The scanner addon can compile lazily. Its separate preparation phase keeps compilation outside the per-collection timer. A second mark stream from the independent collection counter catches missing wrapper calls.

### What worked

The [probe verdict](../sources/52-probe.txt) covers x86-64 and AArch64. The [uu log](../sources/52-probe-uu.txt) records the intercepted counts and capacity.

### What didn't work

A premature `tail -5 ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/52-probe-uu.txt` reported `tail: cannot open 'ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/52-probe-uu.txt' for reading: No such file or directory` while the asynchronous Gate log request was still starting. Waiting for `ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r11058 cl/service-scan-probe@x64 --tail 60` produced the file.

### What I learned

The initial World alone had zero payload words in the probe. The full scanner proof must come from restored application graphs and nonempty forced collections.

### What was tricky to build

The baseline protocol has two STATS commands between blocks. The first returns the previous block's intervals and the second establishes the next block's zero index. A final forced collection belongs exclusively to validation.

### What warrants a second pair of eyes

Check that the timer surrounds only the original `compact` call and that both variants retain equal post-collection state. Check timestamps are absent when `trial=check`.

### What should be done in the future

Inspect the application checks, then run the full crossover on uu.

### Code review instructions

Review `52-ctk.mjs` from `setup` to `boundary`. In `52-drive.py` follow `verify` into the baseline's worker checks and back to the state and work invariants.

### Technical details

The direct timer is a worker wall interval. Parent request latency is a separate clock difference. The two durations can be compared because they refer to the same request and are measured on the same host. No cross-process subtraction of timestamps is used.

## Step 7: Compare the four heap policies at fixed application work

**Commit (instrumented comparison)** — `de9cb0b`. All application checks passed and the controlled run produced 112 measured compactions. Presizing made collections less frequent, but the median, throughput and median worker maximum all worsened.

### Prompt Context

**User prompt (verbatim)** — See Step 5.

**Assistant interpretation** — Separate the impact on empirical tail ranks from individual pause duration and overall throughput.

**Inferred user intent** — Establish what the current collector costs before replacing it.

### What I did

- Collected the r11061 checks and submitted `PATH="/tmp/ctk-perf07-closures/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/tmp/ctk-perf07-closures/ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources tools/bench/uu.sh clperf07-service-heap`. Gate r11064 used CPU 11 on uu for 260 seconds.
- Ran `python3 -B ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/52-summary.py ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/clperf07-service-heap.jsonl` with no flag, `--events` and `--ranges`. Added first and worst compaction indices and worst response index to the worker view. Regenerated all three views.
- Removed the local link using `npm run -s gate -- unlink 83-service-heap.local.ts`. Kept raw observations, host state, check logs and the report in the ticket.

### Why

A low p99 can reflect fewer pauses rather than shorter ones. The direct intervals pair each pause with its caller response and observed heap state.

### What worked

Both hosts agreed across heap choices within their own images. Every measured block had identical tagged allocation count, allocated words, VM steps and calls. The final forced collection yielded 14,353 objects and 123,350 words in each measured worker. Scan entry counts matched selected implementations and all state oracles passed.

### What didn't work

No measurement failure. The hoped-for overall benefit from a larger starting arena did not materialize. The C scanner did not yield a clear compaction duration advantage. Review of `image.ts:181` corrected the initial concern that lazy addon preparation might enter the first REPORT. Image restoration itself always collects. The independent setup phase remains necessary to separate addon cost from restore.

### What I learned

Compaction accounted for approximately 3.82–3.98% of summed caller response times at default capacity and 1.25–1.46% at the larger capacity, comparing medians across workers. All 16 workers' first REPORT-block collection was their longest and coincided with their slowest response. The shared input and image limit the independence of those observations.

### What was tricky to build

The timing slot and image differ from r11054. Conclusions compare the four arms within r11064. Peak RSS includes post-block verification. Point readings and actual arena capacities remain separate.

### What warrants a second pair of eyes

Review the 112 intervals against the counter marks and absolute rank positions. Inspect the first slide and later moved-word counts before recommending changes.

### What should be done in the future

Measure whether explicitly collecting after the primer can move the large relocation into preparation while reducing maximum response time at acceptable charged cost.

### Code review instructions

Read the [comparison](../reference/52-scanner-and-capacity.md), [intervals](../sources/52-events.tsv), [worker summaries](../sources/52-workers.tsv) and [ranges](../sources/52-ranges.tsv). Recompute all tables with [52-summary.py](../scripts/52-summary.py).

### Technical details

The first marked index was 3 at default capacity and 262 at 524,288 words. The first collection moved 39,245 or 39,272 words respectively, with many fewer moved on subsequent collections. The aggregate compaction timer cannot assign a duration exclusively to relocation.

## Step 8: Specify a charged preparation control

**Commit (capacity comparison)** — `0f33549`. The first REPORT compaction dominated the observed maxima in all 16 workers. The coordinator requested a direct intervention after the checked primer to test whether moving that relocation earlier helps.

### Prompt Context

**User prompt (verbatim)** — See Step 5.

**Assistant interpretation** — Keep the VM and portable scanner fixed, varying only one explicit post-primer collection and the two prior starting capacities.

**Inferred user intent** — Learn whether the existing collector can meet service needs through preparation alone.

### What I did

Created a [third experiment design](../reference/53-moving-the-first-collection-before-service.md) before changing any worker. Kept the balanced schedule and established an accounting boundary that charges the intervention once.

### Why

An explicit collection calls `compact` directly. It can move the first relocation out of service, but it will not trigger allocator growth. Testing both capacities distinguishes those two mechanisms.

### What worked

The first STATS request provides a precise intervention point after checked responses and before either measured block. The baseline pipe controller can remain unchanged.

### What didn't work

No setup error. A comparison built from the previous campaign's automatic rows would confound the new intervention with image identity and processor slot. Both conditions must run together.

### What I learned

The most interesting result is whether the maximum follows first movement, even after charging for preparation and checking the work.

### What was tricky to build

PING leads in two of four workers per condition. Placing the intervention immediately before REPORT would change when the worker was ready. The first STATS command is shared by all orders.

### What warrants a second pair of eyes

Review phase overlap and the distinct final forced collection, which must never count toward service or preparation.

### What should be done in the future

Share the existing instrumented worker between the prior campaign and this control, rerun both check configurations and audit both archives.

### Code review instructions

Read the previous compaction table and the charged time formula together.

### Technical details

The full comparison uses the existing 16-worker crossover with two cases per capacity and two capacities per case.

## Step 9: Share the instrumented worker and charge the primer

**Commit (intervention design)** — `d7d270b`. The extra comparison reuses the previous balanced runner and instrumented worker. The intervention occurs on receipt of the first statistics command, after readiness validation. It has its own elapsed interval inside a longer preparation measurement.

### Prompt Context

**User prompt (verbatim)** — See Step 5.

**Assistant interpretation** — Make the intervention explicit, matched and auditable, preserving the earlier campaign's replay.

**Inferred user intent** — Decide whether preparation is a viable operational latency choice.

### What I did

- Shared the heap campaign's four-arm mapping, worker dispatch, Gate configuration and summary reader between 52 and 53. No changes to the original 50 pipe timing loop.
- Added `53-drive.py` checks for one and only one intervention, a matching before/after pair, no native scan calls, unchanged controls and timing disabled in checks.
- Submitted `npm run -s gate -- link ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/gate/85-service-prime.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 2bae4e0 --suites cl/service-heap,cl/service-prime` to verify both the scanner comparison and the preparation comparison on each host.
- Replayed `python3 -B ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/52-summary.py ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/clperf07-service-heap.jsonl` with the three prior output modes. Offline comparisons with `52-workers.tsv`, `52-events.tsv` and `52-ranges.tsv` matched all previously recorded tables.

### Why

Reusing the executable and controller isolates the single extra collection. A second copy of the protocol would introduce an avoidable source of measurement drift.

### What worked

Gate planned all four configurations across the two hosts. The extended replay functions preserved the reported values for the previous experiment.

### What didn't work

Static review caught that the previous range reader expected both command types. This report has one row per REPORT and an attached PING median. I added a guard for the absent PING group before running the new reader and replayed the previous ranges again.

### What I learned

The preparation stopwatch can be independent of the process launcher, excluding imports and directory copying while charging the checked replies, restore and intervention.

### What was tricky to build

The explicit collection also appears in the first boundary's interval list. It must never enter the first measured block's automatic collection count. The independent before and after snapshots enforce that separation.

### What warrants a second pair of eyes

Review the automatic arm's identical no-op branch and the use of the first snapshot rather than first REPORT position for the intervention.

### What should be done in the future

Compare charged time and maxima against the movement and collection counts in each matched rotation.

### Code review instructions

Read `52-ctk.mjs` around the STATS branch and `53-drive.py` around `verify_preparation`. The reader is `53-summary.py`.

### Technical details

Preparation starts at worker code after module imports. The caller clock measures only the REPORT block. The charged sum intentionally omits the separate PING calibration block, before and after statistics commands and final forced validation.

## Step 10: Reconcile the charged intervention

**Commit (shared harness and explicit intervention)** — `4cd6823`. Gate r11078 passed the original scanner and new preparation checks on uu and bling. Gate r11086 ran all 16 measured workers. The intervention changed the first relocation but did not yield a uniform improvement in response maxima or charged time.

### Prompt Context

**User prompt (verbatim)** — See Step 5.

**Assistant interpretation** — Evaluate measured, charged outcomes and resist inferring mechanism from moved words alone.

**Inferred user intent** — Choose a practical next step without prematurely changing heap policy.

### What I did

- Collected the [four check verdicts](../sources/53-first.txt) and raw host logs. Submitted `PATH="/tmp/ctk-perf07-closures/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/tmp/ctk-perf07-closures/ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources tools/bench/uu.sh clperf07-service-prime` via tmux. The timing job used CPU 15 for 248 seconds.
- Replayed `python3 -B ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/53-summary.py ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/clperf07-service-prime.jsonl` with default worker, `--events` and `--ranges` modes. Examined all per-worker response maxima, compaction indices and preparation charges.
- Removed the local link with `npm run -s gate -- unlink 85-service-prime.local.ts`. Stored all receipts and tables with the [analysis](../reference/53-moving-the-first-collection-before-service.md).

### Why

The 52 study showed that the first compaction was the largest pause in every worker. An intervention with the same automatic collection count and much less first movement is a stronger test of that explanation.

### What worked

All 16 measured workers agreed on real application state probes, tagged allocations, allocated words, VM dispatches and calls. The immediate collection moved 39,053 words. The first automatic collection then moved only 99 or 267 words depending on capacity. It occurred two requests later.

### What didn't work

No Gate or reader failure. The movement-only explanation failed in large workers. The first compact became shorter but the associated maximum became larger in all four rotations. Only 39.1–41.0% of the slowest large primed request was inside the measured collector.

### What I learned

At default capacity the median worker maximum fell from 73.84 to 55.75 ms but the charged median through 1,000 reports rose from 11.895 to 12.650 seconds. At larger capacity those directions reversed. No general policy follows from these measurements.

### What was tricky to build

The intervention is already in preparation and never added again. The paired service block excludes the independent PING block. The short correctness images differed in movement and must not be pooled with the timing image.

### What warrants a second pair of eyes

Review the post-primer state, charged sums and the unmeasured portions of the first large primed response. Do not label that unmeasured time as V8 collection.

### What should be done in the future

Instrument allocator and runtime phases before pursuing a new collector architecture based on these maxima. Repeat on independent image builds to study movement sensitivity.

### Code review instructions

Read [the raw campaign](../sources/clperf07-service-prime.jsonl), [worker evidence](../sources/53-workers.tsv) and [compaction intervals](../sources/53-events.tsv). The report gives commands for all three views.

### Technical details

The prior and current reader revisions share the same earlier observations. The new report separates per-worker medians, largest observations and the exact first collection's words moved. The pre-service charge does not include Node launch or imports.
