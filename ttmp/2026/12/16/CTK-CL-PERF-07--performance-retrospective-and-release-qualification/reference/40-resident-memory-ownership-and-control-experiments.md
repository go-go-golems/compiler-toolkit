---
Title: Resident memory ownership and control experiments
Ticket: CTK-CL-PERF-07
Status: active
Topics:
    - testing
    - tooling
DocType: reference
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/91-churn.mjs
      Note: Frozen workload and ownership tests
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-05--compact-lisp-storage-and-native-garbage-collection/sources/03-residency.tsv
      Note: Original release and retention evidence
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/40-churn.mjs
      Note: Replay and observe the frozen application driver
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/40-pages.c
      Note: Aggregate Linux mapping accounting and glibc use
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/41-pool.mjs
      Note: Isolate GC counters from V8 diagnostic output
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/41-pressure.mjs
      Note: Controls for reuse and requested collection
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/40-compare.tsv
      Note: Native and VM measurements with two semi-space limits
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/40-repeat.tsv
      Note: Repeated VM and native configuration pairs
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/41-comparison.tsv
      Note: Pressure, direct chunk and bounded reuse comparisons
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/41-repeat.tsv
      Note: Repeated pressure and direct chunk pairs
ExternalSources: []
Summary: Matched release and retention experiments on the frozen Common Lisp implementation.
LastUpdated: 2026-12-16T13:31:40-05:00
WhatFor: Explain the resident memory gap in the CL-018 closure churn study.
WhenToUse: During retrospective memory attribution and release reporting.
---

# Resident memory ownership and control experiments

**Finding.** The native x64 session that reached 668 retained closures kept roughly 27 MiB of extra reusable V8 memory after their release. An independently measured V8 local chunk count, the Linux private resident-page classes and a collection intervention all support that attribution. These are matched measurements at one workload endpoint. Use the [native controls](#what-the-native-application-shows) for the evidence and residuals.

## Question and supported domain

After the PERF-05 run [r10636](../../CTK-CL-PERF-05--compact-lisp-storage-and-native-garbage-collection/sources/03-residency.tsv), the native x64 processes that had held 668 closures retained 27.44 and 31.55 MiB more resident memory after trim than processes that had held at most 43. Each process had the same 43 loaded windows at the measured endpoint, with equal live executable bytes. The retained heap capacity difference was 196,608 bytes. V8's physical heap counter differed by 2.50 and 1.50 MiB. The unexplained difference was almost entirely anonymous memory.

This retrospective concerns single-process Linux diagnostic runs with the frozen source at `e544e74`, CL-018's 797-edit workload, Node with explicit collection and the system glibc. The primary question concerns native x64. The VM and AArch64 are distinct controls. The claim concerns post-release memory under this workload. Nothing in this study measures elapsed performance, steady production memory of an arbitrary application or memory on a different engine.

## Which memory is being counted?

A native Common Lisp worker is still a Node process. Lisp code can execute in a linked executable window while the compiler, program registry and host runtime use JavaScript objects. The Lisp heap has its own word store, so a count of live Lisp words excludes host objects created to compile or track programs. As a result there are several independent questions about lifetime.

```text
Session and World     which definitions, calls and explicitly retained roots remain?
       |
       +-- Lisp heap       -> live objects and words, backing-store capacity
       +-- native programs -> linked vs retired windows, executable bytes
       +-- host JS data    -> V8 used bytes within active spaces
                                     |
                        collection and page management
                                     |
                           reusable local chunks

Linux reports resident pages across these and all other process mappings.
glibc reports allocation and arena accounting for the allocations it manages.
```

Resident set size (RSS) is the number of bytes that Linux currently counts as resident for the process. A virtual reservation can have many fewer resident pages than its size. A page can also remain resident when the objects it held are no longer reachable. The current study compares single processes in the same host configuration. Summing RSS across several processes would count shared pages repeatedly. `smaps`, V8 physical heap statistics, glibc and the Lisp counters describe overlapping views. This is why the analysis compares changes in each view separately.

## Control design

Read the [CL-018 worker](../../../15/CTK-CL-018--common-lisp-release-qualification/scripts/91-churn.mjs) first. It compiles a replacement, encodes the compiled file, decodes it, installs it and calls the current definition. An active function and any explicitly retained superseded functions must still run and mutate their individual cells after every measurement. Releasing a closure must retire its pool. Every checkpoint validates these properties and the host's window, stream and descriptor counts. The two schedules make the same edits. Holding a growing cohort causes **more calls through the retained definitions**. This is a deliberate difference in exposure and a possible source of temporary host allocation.

```text
43 definitions -> 43 replacements -> 668 replacements -> 43 replacements
                                        |                         |
                 release in each group or retain to peak          |
                                        |                         |
                           drain retained roots -> same active cohort
                                                                  |
                            Lisp GC -> JS turn -> V8 GC -> trim -> sample
```

The original [`96-memory.mjs`](../../../15/CTK-CL-018--common-lisp-release-qualification/scripts/96-memory.mjs) trim reports observable RSS before and after one no-op and one `malloc_trim(0)`. Keep those measurements intact and append instrumentation at the endpoint. All additional actions happen in disposable test processes. Compare host counters with the same data at the same phase, never with a process peak or a different life-cycle event.

### Decisions and alternative explanations

1. Observe application counters, aggregate Linux resident pages, V8 spaces and glibc separately. The simpler total RSS comparison established the gap but could not separate retained code, allocator pages and JS runtime state. These counters overlap and must not be added.
2. Measure role and size distributions for this worker's mappings only. Counting mappings misses divergent residency inside two reservations with the same virtual size. Read only the worker's own accounting records and publish sums per category, never paths or addresses. Include the main heap, stack, CTK executable windows, other file mappings and anonymous mappings. Separate dirty private pages where supported. The runner must first prove the inputs are available.
3. Measure the observer's own disturbance. A full text parse in JS can allocate enough strings to touch additional V8 pages, especially at the retained peak. Prefer a bounded native streaming reader if the probe shows this risk. Records must preserve the original pre-observer endpoint.
4. Use a matched intervention after the initial observation. The simplest alternative is another ordinary forced GC. It can clear stale references but cannot distinguish a live-data effect from page retention. Depending on which category carries the difference, also test a narrowly selected JS heap sizing control or a host memory release action. Demonstrate a change in the intended counter before assigning a cause. A flag being accepted is insufficient.
5. Preserve a no-treatment control and compare two directions of order when repeating release and retention. Explicit checks-off and checks-on runs belong in separate rows. Compare counts above each fresh boot to avoid the known random seed width effect. No timing or RSS threshold is used for correctness.

### Candidate mechanisms

| Mechanism | Observation that would support it | Remaining limitation |
| --- | --- | --- |
| Extra reachable Lisp state | More live objects, active functions or unreleased code windows | Host-only JS data can still retain memory |
| Live V8 heap | Persistent increase in used bytes in a named space | Space capacity and resident pages are different quantities |
| V8 allocator or aging | Smaller RSS gap when reducing the implicated V8 space while keeping useful work fixed | A sizing intervention can also change promotion and collection schedules |
| glibc arenas | Parallel movement of arena counters and resident pages, or measurable additional return after trim | A zero trim response alone does not identify an allocator |
| Mappings from native code | Additional measured window pages at equal active counts | File-backed objects can also own private dirty data |
| Host work unrelated to current code | High anonymous RSS with small changes in the other counters | Report residual without attributing every page to a guessed owner |

### Later

- Per-allocation stack profiling requires a separate diagnostic build if process-level controls do not isolate an owner.
- Any production policy for JS heap sizing requires application throughput and pause measurements.

## First intervention and measurements

[The x64 capability probe](../sources/40-probe-r10951-x64.txt) observed the expected per-space V8 counters and all required kernel accounting fields. [The arm64 probe](../sources/40-probe-r10951-arm64.txt) observed the same fields. Neither exposed V8-named anonymous regions. The default V8 heap limit was 4 GiB plus 192 MiB on x64 and 4 GiB plus 96 MiB on arm64. Starting a separate process with `--max-semi-space-size=1` changed both limits to 4 GiB plus 3 MiB. One MiB is the smallest positive whole-MiB test setting. It makes a large directional intervention visible without guessing a desirable production limit.

The worker reads the [original churn program](../../../15/CTK-CL-018--common-lisp-release-qualification/scripts/91-churn.mjs) as a module. The [outer driver](../scripts/40-churn.mjs) forwards its logs, records endpoint identity and takes three samples immediately after the old allocation probe. The first is the detailed reading of interest. A second immediate reading estimates observer disturbance. A third follows another synchronous V8 collection. No workload roots are removed between these observations. The original worker subsequently verifies and calls all active definitions, closes the session and checks executable-window retirement.

Each host runs the bytecode and native workers. Inside one Gate job each backend starts separate processes in the following order. The semantic counters are derived from the archived runs, including one validation call per current and retained definition after the relevant sampling point.

| Position | V8 policy | Root lifetime | Required mutation packets |
| ---: | --- | --- | ---: |
| 1 | Default | Early release | 3,142 |
| 2 | Default | Retain to peak | 13,162 |
| 3 | One MiB semi-space | Retain to peak | 13,162 |
| 4 | One MiB semi-space | Early release | 3,142 |

### What a row means

[The C observer](../scripts/40-pages.c) streams `/proc/self/smaps` one record at a time. It emits no addresses or paths. A fixed array receives totals for the main heap, stack, compiled windows, remaining file paths, executable anonymous mappings, the remaining mappings and private anonymous writable mappings. The last group is split by the binary order of virtual mapping length. Bin `rw-k` represents lengths of at least 2ᵏ KiB and less than 2ᵏ⁺¹ KiB. The bins are exhaustive over a 64-bit mapping size. They describe location and access, not allocator identity. In particular, a writable anonymous region might contain V8 pages or a secondary allocation arena. A separate total over the kernel's `Anonymous` field retains anonymous pages attributed to file-labelled mappings.

[The JS reader](../scripts/40-pages.mjs) obtains V8 space size, occupied bytes and reported physical bytes, plus aggregate code, external and V8 malloc counters. The native observer separately reads glibc arena bytes, in-use and free bytes, direct-mapping size and block count via `mallinfo2`. The observer deliberately exports bytes in every size field. [The analysis reader](../scripts/40-read.py) converts bytes to MiB after checking raw units, initial and end populations and semantic counters. It calculates

```text
release_gap(policy) = retained_after_trim(policy) - early_after_trim(policy)
change_in_gap       = release_gap(small) - release_gap(default)
```

A negative change indicates a reduction in the observed gap. It does not establish that the two configurations had the same compilation cost, number of V8 collections or memory pressure during work. Paired OS and runtime counters show where to look next.

## A second, independent control

The archived x64 native retained worker in r10636 reported 56.3 MiB of JS heap in use at 668 held closures and 24.4 MiB at the final 43 definitions. Its JS heap-in-use drop was close to the unexplained RSS difference. That observation suggests a direct shape comparison. Does growing and releasing only ordinary JS data, with no Lisp execution or executable-window churn, leave the same kind of resident pages?

First calibrate a short-lived process with an intended 32 MiB of JS double elements, matching the measured drop to the nearest whole MiB. Use small arrays so the named large-object space remains an explicit negative control. A 1,024-element array has an 8 KiB payload, one thirty-second of the 256 KiB code-space extent observed by the host probe. Verify actual growth using the reported V8 space counters. Retain the arrays through one full collection, release them, observe another full collection and a repeated collection, then probe a request for a synchronous last-resort collection. Do not infer support for this option solely from a call returning. Read the selected host runtime's relevant memory-management flag names for a possible more direct treatment. This is a diagnostic process, independent of the release worker.

### Which V8 measure can disambiguate retained pages?

The JS-only control, r10988, held approximately 32 MiB more heap in use. On x64, releasing the arrays returned the used-byte counter to baseline, yet 60.39 MiB remained resident in anonymous writable extents of 256–511 KiB after two ordinary collections. A synchronous last-resort request dropped those extents to 9.72 MiB. A collection of that kind changes several V8 policies at once. By itself, the resulting reduction does not identify the mechanism.

The next choice is to observe a direct allocation-pool counter in a short, filtered V8 diagnostic. The simpler alternative of relying on JS heap statistics misses a significant fraction of memory in r10988. First try a verbose collection trace in a synthetic child and keep only known pool counters from its output. If available, collect counts around the same forced collections and compare them with Linux accounting. Otherwise compare ordinary and last-resort collections in the application and give a narrower conclusion. The two Node versions offered different flags in r10988, so do not assume a control works on both.

## Application treatment and matched reuse

Use the successful r10988 JS growth control to test whether the extra residence is *available to JS*. This is more selective than only asking V8 for a last-resort collection, because a broad collection can also release unreachable metadata in unrelated spaces. Repeat the native endpoint at each schedule with two distinct follow-ups in fresh workers. Keep the Node defaults under which r10636 was first observed.

- **Collection.** Reverse the original order, retaining first and releasing second. Use one more ordinary full collection as a control, then a synchronous major last-resort request. Compare the endpoint, ordinary and final gaps. Do not add any synthetic allocation before the final reading.
- **Reuse.** Release first and retain second. Grow the same 32 MiB of JS arrays as in r10988. Keep them reachable through an ordinary full GC. Check the edge values of every array after sampling to show that V8 cannot eliminate them. Release all arrays and observe two ordinary GCs, followed by one last-resort request. A smaller RSS increase after retention at equal growth in used old space establishes that this allocation can use pages already resident in that process. A smaller RSS gap *only* after unrelated reclamation would be weaker evidence. Track new space, glibc, live code and JS heap in parallel.

```text
ordinary = RSS(retain after ordinary GC) - RSS(release after ordinary GC)
pressure = RSS(retain after last resort) - RSS(release after last resort)
effect   = ordinary - pressure

new_residency(schedule) = RSS(schedule with live JS arrays) - RSS(schedule before arrays)
reuse                   = new_residency(release) - new_residency(retain)
```

An extra pair of fresh workers avoids changing the original memory exposure before the pressure intervention. The VM is already present as a control in r10983. The primary question here concerns the native process. These are memory controls only. They do not measure the latency or frequency of collection.

### Direct runtime evidence

The r10996 probe found x64 `pool_local_chunks`, `pool_shared_chunks` and `pool_total_chunks` counters in `--trace-gc-nvp`. The JS-only x64 child reported total counts of 145, 147, 0 and 0 over its final four collections. The same names did not occur in the arm64 run. The arm64 Node runtime instead advertised `--memory-pool`. First check a short JS run for ordering of x64 diagnostic markers and for support of the arm64 disabling flag. If successful, send a matching native workload. Use counts as counts. A 256 KiB address-space extent does not prove the amount of RSS for one V8 chunk.

Each x64 forced-collection sample will have a marker in the child's output, immediately after collection. A separate parent process streams stdout and keeps the latest three counters and their collection ordinal at each marker. Only accepted JSON records and numeric counters can enter the archive. Keep a separate untraced application run to show what changes under instrumentation. The simpler alternative of taking the last GC count for the whole process would read the closed session and could not be matched to the live measurement.

## Findings from the first intervention

[The complete r10983 table](../sources/40-compare.tsv) contains 16 fresh workers divided among four Gate demands. The first two numeric columns below are absolute process RSS immediately after the glibc trim. Each gap subtracts early release from retention to peak. All values are MiB.

| Host and execution | Default early | Default retained | Gap | One-MiB early | One-MiB retained | Gap |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| x64 native | 279.64 | 306.78 | 27.14 | 152.99 | 198.25 | 45.26 |
| x64 VM | 149.15 | 175.36 | 26.21 | 110.39 | 116.01 | 5.62 |
| arm64 native | 181.90 | 208.10 | 26.20 | 135.61 | 168.30 | 32.70 |
| arm64 VM | 140.92 | 157.36 | 16.44 | 107.75 | 117.29 | 9.55 |

Both x64 native workers had 128 MiB in V8's reported `new_space.physical`. Both workers with smaller semi-spaces had 2 MiB there. The intervention substantially lowered the common cost of both native schedules. In r10983 the native schedule gap increased. The identical young-generation sizes within the two default workers rule out a larger *current* young generation as that pair's primary explanation. The repeat below shows substantial variability with the cap. On the x64 VM, in contrast, the default young-generation physical gap was 19.46 MiB and vanished under the same intervention. VM policy and native policy require separate evidence.

In the default x64 native pair, the first streaming capture observed a 27.13 MiB RSS difference. The gap in the `rw-8` size class happened to have the same value. Other classes had nonzero changes that cancelled. Across all sizes, writable anonymous mappings account for 25.39 MiB more resident pages, and the main heap mapping contributes another 1.31 MiB. Resident anonymous pages and private dirty pages each rose by 27.20 MiB. No swap, anonymous huge pages or lazy-free pages were observed at that endpoint. Used JS heap increased only 0.16 MiB and V8 physical heap **fell** 1.25 MiB. Glibc arenas grew 2.07 MiB and its direct allocations were unchanged. Allocator totals measure capacity and overlap Linux page accounting. They cannot be subtracted as if every byte were resident.

All workers had exactly 387 added Lisp words, 129 added objects and 74 programs. The native workers retained 43 windows, the VM workers zero. No worker left a program or a live code byte after closure. The observer's initial change from the original post-trim reading was at most 24 KiB and its immediate repeat changed RSS by at most 8 KiB across this run. Another ordinary GC left a 27.16 MiB gap in the default native x64 pair.

The [standalone JS study](../sources/41-js.tsv) supplies a separate negative control for any Lisp-only explanation. A 32 MiB double payload grew x64 V8 old-space use from 8.00 to 40.23 MiB. After the second ordinary collection the same space occupied only 8.01 MiB of used storage, with 9.25 MiB reported as physical. Yet Linux still counted 60.39 MiB in `rw-8`, and process RSS was 145.44 MiB versus 145.43 MiB with the arrays live. The last-resort request reduced `rw-8` to 9.72 MiB. Part of the reduction in **total** RSS reflects the young generation and large objects. Use the differential application treatments to separate the cost associated with temporary retention.

## Reproducing the measurements

The [pressure and reuse evidence](../sources/41-comparison.tsv) can be read from the archive on any development machine with Python 3. Everything involving application execution must use the repository's scheduler. The following commands run from this ticket's directory and process **completed** logs only.

```sh
python3 scripts/40-history.py
python3 scripts/40-read.py r10983
python3 scripts/41-js.py r10988
python3 scripts/41-js.py r11004 pool-js
python3 scripts/41-read.py r10999 r11007 r11018
python3 scripts/40-read.py r11021
python3 scripts/41-read.py r11021 r11021
```

For fresh workloads, link only [the supplied numbered configuration](../gate/79-residency.ts) in a dedicated worktree. Set the base to the source being compared. Using `--also` together with `--suites` enrolls and restricts each request to the named diagnostic. The commands here use the branch base of this study, which contains its production implementation.

```sh
# From the repository root
ticket=ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification
gate=ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate
npm run -s gate -- link "$ticket/gate/79-residency.ts"
suites=cl/rss-pressure,cl/rss-pool,cl/rss-bounded
"$gate" test --base e544e74 --no-supersede --also "$suites" --suites "$suites"
# Supply the completed request ID in place of REQUEST.
bash "$ticket/scripts/40-save.sh" REQUEST 41 pressure@x64 pressure@arm64 pool@x64 pool@arm64 bounded@x64 bounded@arm64
npm run -s gate -- unlink 79-residency.local.ts
```

| Entry point | Inputs and outputs | Responsibility |
| --- | --- | --- |
| `40-probe.mjs` | Default or one-MiB process | Verify the worker's Linux and V8 observations before introducing the reader |
| `40-pages.mjs::sample()` | No arguments → `{total, groups, libc, spaces, heap}` | Call the ticket's streaming Node-API helper. Each named V8 space has `[size, used, physical]` in bytes. |
| `40-churn.mjs` | `backend cohort scale policy` → `PAGES` and `MATCHED` records | Run the original driver and validate the application before and after the intervention |
| `41-pressure.mjs::followup(policy)` | `pressure`, `reuse`, `pool` or `bounded` → readings by stage | Perform a synchronous diagnostic after the existing endpoint while the application is still live |
| `41-pool.mjs` | `probe`, or `release` or `retain` followed by `pool` or `bounded` → filtered child output | Keep the V8 trace outside the application. Require fresh x64 counters at each marked observation. |
| `40-read.py::profile` | Archived events for one worker | Match executable ownership and calls to the live and retained roots, and check summed mapping categories |
| `41-read.py::compare` | Request, suite and host → matched measurements | Subtract early release from retention at each stage, then compare the stage changes |

Separate jobs measure the two application backends. The request pairs below use a fresh process per schedule and per policy. The only additional library is a temporary, locally built diagnostic addon. It uses the existing Run package's `buildNodeAddon` helper and is removed from the host filesystem after loading. It does not create a new Common Lisp runtime API.

## Follow-up after r10999

The default JS allocation produced an unexpected negative result on x64. Keeping 32 MiB of JS elements alive increased old-space use by 32.22 MiB but V8 simultaneously reduced young-generation physical capacity by 32.48 MiB in **both** workers. Neither needed to increase RSS appreciably. The ordinary endpoint RSS response therefore says little about the extra capacity available only in the worker that retained to peak.

Use the one-MiB semi-space control already demonstrated by r10983. With only 2 MiB of active physical young space, the worker cannot absorb another 32 MiB of old-space occupancy just by transferring young pages. Measure old and young space as before. On x64 observe direct counts before growth, with live arrays, after release, after a repeated ordinary GC and after pressure. On arm64 use just the sizing control. The earlier disabling-flag attempt did not establish a mechanism there. Compare the **within-worker** change in resident bytes as well as the count of pooled chunks before and after the allocation. This experiment asks whether the controlled allocation consumes reusable pages under the specified cap. It cannot prove a production performance benefit or establish exact physical ownership of every page under Node defaults.

## What the native application shows

The new evidence points to a V8-local pool of reusable memory as the dominant source of x64 post-release residence. The measured difference in added live Lisp words above each worker's boot was zero. The useful counter for this diagnosis was the number of local chunks detached from active V8 spaces and available for reuse. The data do not justify assigning every resident page to a specific allocator.

### Compare two live sessions before closing either

The r10999 pair uses the streaming Linux observer with V8 GC tracing off. The traced pair r11007 runs the same native endpoint through a separate trace-filtering parent process and reverses the order of the two schedules. Each request uses a fresh process for each schedule. Rows with the same request ID measure those same two processes at the stated stages. Units are MiB except for chunk counts.

| x64 observation | Early release | Retained to peak | Retained minus early |
| --- | ---: | ---: | ---: |
| r10999 ordinary GC, process RSS | 277.74 | 305.33 | +27.59 |
| r10999 ordinary GC, reported V8 physical | 159.01 | 159.01 | 0.00 |
| r10999 last resort, process RSS | 116.86 | 116.92 | +0.07 |
| r11007 ordinary GC, process RSS | 275.22 | 308.70 | +33.48 |
| r11007 ordinary GC, reported V8 physical | 159.76 | 159.01 | −0.75 |
| r11007 ordinary GC, local chunks | 111 | 221 | +110 |
| r11007 last resort, local chunks | 0 | 0 | 0 |
| r11007 last resort, process RSS | 113.73 | 120.23 | +6.50 |

Both x64 traces had reached the 229th counted event before the ordinary reading, and the 231st after the stronger request. All observed chunks at those markers were local. The reported shared count was zero. The [synchronized JS probe](../sources/41-pool-js.tsv) provides an empirical scale for the change. The 138 newly pooled chunks coincided with a 34.4961 MiB decrease in old-space physical bytes after the JS arrays were discarded. That is approximately 256 KiB per chunk in that observation. Multiplying the extra 110 chunks in the live application by this scale gives about 27.5 MiB. This is an estimate of pooled capacity, not an assertion that every chunk is fully resident.

The comparison of changes checks that estimate independently. In r10999, the stronger GC reduced the difference between schedules by **27.52 MiB**. The used JS heap gap remained 0.047 MiB. The glibc arena gap remained 2.20 MiB. The pressure request lowered physical new space from 128 to 0.26 MiB in both workers. That common decline accounts for most of the absolute saving in each process but none of the differential. In r11007, reducing both local counts to zero shrank the RSS gap by **26.98 MiB**. RSS in the 256–511 KiB mapping class alone moved from a gap of +27.12 to −0.17 MiB. The estimate from the trace, the Linux observation and the untraced treatment agree on the size of the dominant component.

### What remains unexplained

In the traced pair, the remaining 6.50 MiB came mainly from 4–8 MiB private writable extents (`rw-12`, +5.37 MiB) and the main process heap mapping (+1.18 MiB). Those classes already differed by +5.48 and +1.18 MiB before the stronger collection. In the untraced pair their final differences were −0.95 and +1.02 MiB respectively. Naming these locations does not establish their allocator or a cause for their variance. Each initial comparison has only one pair. The design cannot isolate a tracing effect from normal process variation. The two results should not be combined into a universal residual.

The arm64 untraced pressure comparison moved from a +29.93 MiB gap to −3.32 MiB. The worker using `--no-memory-pool` still showed +33.43 MiB after ordinary GC and +0.54 MiB after the stronger request. The accepted option also failed to eliminate retained pages in the short JS control. We have evidence of sensitivity to V8 collection on that host. We do not have the local chunk counter evidence obtained from Node v24 on x64.

### Can the process actually reuse those chunks?

The bounded r11018 control measured the live application with a one-MiB semi-space limit. The table uses x64 events. `Before` is the post-trim stage after a further ordinary GC, just before constructing the JS arrays. `Released` follows dropping the arrays and a repeated ordinary GC.

| Stage | Early chunks | Retained chunks | Early RSS (MiB) | Retained RSS (MiB) |
| --- | ---: | ---: | ---: | ---: |
| Before growth | 145 | 185 | 156.37 | 168.64 |
| Arrays live | 16 | 58 | 155.83 | 167.39 |
| Released | 145 | 185 | 155.84 | 167.42 |
| After pressure request | 0 | 0 | 111.84 | 113.04 |

Keeping the arrays alive increased old-space used bytes by 32.22 MiB in each process. Physical young space moved by less than 0.74 MiB. The pool lost 129 and 127 chunks respectively, then returned to its initial size after release. Total physical V8 heap grew by 30.75 and 31.23 MiB. Neither worker needed more resident memory at that observation. These measurements directly demonstrate pool reuse while the original 43 native definitions remain live.

The early worker already had 145 pooled chunks, enough for the controlled growth. This experiment therefore cannot quantify the benefit of the extra 40 in the other worker. The cap and tracing also affect absolute pool sizes and GC behavior. Compare changes within this one treatment, and avoid transferring its absolute capacity to the default configuration. On arm64, the bounded application grew RSS by 17.48 and 18.27 MiB. The direction is consistent with partial reuse, but that runtime supplied no corresponding local counter.

### Replication on the final tree

Four additional x64 Gate jobs in r11021 repeated the original VM and native comparisons and the separate native pressure and pool studies. The schedules and diagnostic stages are identical to the corresponding initial jobs. Gate groups the measurements by the execution request, so `41-read.py r11021 r11021` reads the pressure suite first and the pool suite second.

| x64 job | Ordinary RSS gap | Gap after stronger request | Change in gap | Extra local chunks before | Extra after |
| --- | ---: | ---: | ---: | ---: | ---: |
| r10999 without trace | 27.59 | 0.07 | 27.52 | — | — |
| r11021 without trace | 30.55 | 5.16 | 25.40 | — | — |
| r11007 with trace | 33.48 | 6.50 | 26.98 | 110 | 0 |
| r11021 with trace | 30.49 | 3.45 | 27.04 | 108 | 0 |

All changes are computed before rounding. RSS gaps and changes are MiB. The repeat traced workers had 112 and 220 local chunks at the ordinary observation. Their count difference implies about 27.00 MiB at the empirical chunk scale. The independently observed reduction was 27.04 MiB. The repeat untraced residual was larger than the initial untraced residual. Its 4–8 MiB anonymous extents differed by +4.11 MiB and its main heap by +1.06 MiB after the stronger request. Unassigned residence varies even without tracing.

The sizing policy did **not** have a reproducible directional effect on the native schedule gap. The repeat x64 after-trim gap was 30.20 MiB at defaults and 0.73 MiB with the small semi-space. In r10983 the corresponding gaps were 27.14 and 45.26 MiB. Both experiments showed lower absolute residency with the cap. Their divergence is a reason to study allocation and timing across repeated fresh processes before any production policy decision.

The [repeated VM and native table](../sources/40-repeat.tsv) also shows the spread on arm64. In that run the native trim gap at defaults was 14.44 MiB. The [separate pressure jobs](../sources/41-repeat.tsv) moved from +30.66 to +7.87 MiB at defaults and from +14.90 to +0.28 MiB under the advertised pool switch. The variability and absence of a direct counter make any numerical x64-to-arm64 extrapolation unreliable.

## Decision and limits

Leave production GC policy unchanged. The evidence supports attributing roughly 27 MiB of the observed x64 native difference at this endpoint to resident pages available through V8's local pool. It does not establish that every retained byte is reusable, that there is no leak under any other workload, or that forcing a collection is a good latency tradeoff. The common cost of 128 MiB of reported physical new space is a separate optimization question. Linux mapping categories explain where to look for the remaining variability. They do not assign an owner to the 4–8 MiB extents.

For future qualification, preserve these distinctions.

- **Semantic checks** cover live and released Lisp state, callable definitions, ownership of programs, code windows, streams and final shutdown. They remain mandatory even under pressure.
- **Memory observations** should include ordinary, post-trim and explicitly treated states as separate rows. An idle process, a live process after collection and a closed session answer different questions. Distinguish total process cost from the extra residence of an earlier peak.
- **Performance decisions** need separate scheduler-routed throughput and pause measurements. This diagnostic used no timing requests. Neither RSS nor code size is a correctness threshold.

The [scoped checkpoint r11021](../sources/41-checkpoint.txt) passed all 20 host items across ten diagnostic suites, with 18 executed and two shared. Every new executable file is local to this ticket. Original CL-018 and PERF-05 scripts, evidence and production compiler sources are unchanged.
