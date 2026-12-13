---
Title: React SSR timing and native costs after child array initialization
Ticket: CTK-JS-048
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "The elapsed SSR gap and instruction attribution for the measured code."
LastUpdated: 2026-12-12T21:22:58.736535632-05:00
WhatFor: "Separate workload time from build cost and identify expensive paths."
WhenToUse: "When choosing the next SSR optimization."
---

# React SSR timing and native costs after child array initialization

## What was measured

Every process renders 200 React trees of 200 rows each using seed 12345. The measured program prints `51078 891038458`. Both native configurations use the same profile from two 50-row renders with seed 54321. Node 22.23.5 uses V8 12.4.254.21 with normal tiering. All three processes run on CPU 15 of uu, a Ryzen 9 3950X. These numbers describe a batch in a fresh process. They do not measure single-request latency in a long-running server.

The default profile-guided build is `ours-pgo`. The command-line label `ssr-iteration` selects iteration, dispatch, output, scan and string optimizations. The iteration selection also enables property construction. The compiler counted 34 iteration sites, six construction sites, three dispatch sites and one site each for scan, strings and output. The array change in [the design](01-filling-short-holey-arrays-without-skipping-inherited-setters.md) is part of the JS runtime in **both** native builds.

### How to read the measurements

The scheduler records three process wall times for each workload and another three for an empty program. The report uses [`jsRunTime`](../../../../../../tools/bench-js/render.ts) to subtract the corresponding empty-program median. For Node the inputs to this subtraction are measured inside the process and include program compilation and execution. For native code they are process wall times. Dividing by 200 amortizes setup over the renders. The build of each native program happens before timing.

Renderer peak resident set size comes from one separate execution per build using child resource usage. That quantity includes executable and runtime pages as well as heap memory. Each CTK compiler peak comes from the compiler's own high-water mark. The compile duration sums the instrumented compiler stages, excluding training, scheduling and upload.

| Build | Compiler stages | Compiler peak RSS | Renderer peak RSS |
|---|---:|---:|---:|
| Node | Included in run | Same process | 88.28 MiB |
| Default CTK PGO | 79.43 s | 4,032.82 MiB | 12.25 MiB |
| CTK SSR | 76.90 s | 4,387.03 MiB | 12.25 MiB |

The SSR build spends 28.87 s in register allocation, 15.20 s in whole-program compilation and 14.13 s in Mid optimization. These are measurements of build cost. They do not allocate any portion of the rendering time to a compiler pass.

## Elapsed result

[Request r4852](../sources/js048-remeasure-3.json) was the first three-round request in which all workload spreads were below the harness's 10% noise flag. Every checksum and every startup check passed. CPU 15 was at 3792–3794 MHz during the rounds. Activity on other CPUs in the reserved group peaked at 1.2%. The [rendered summary](../sources/js048-remeasure-3.md) and [CPU log](../sources/js048-remeasure-3.state.txt) accompany the raw data.

| Build | Process wall ms, in run order | Spread | Adjusted batch ms | ms/render | Relative to Node |
|---|---|---:|---:|---:|---:|
| Node | 391.440, 410.501, 390.212 | 5.18% | 350.377 | 1.752 | 1.000× |
| Default CTK PGO | 1309.616, 1306.796, 1310.720 | 0.30% | 1305.787 | 6.529 | 3.727× |
| CTK SSR | 746.849, 746.547, 747.117 | 0.08% | 743.728 | 3.719 | 2.123× |

For Node the median internal interval was 354.117 ms and the empty interval was 3.740 ms. The native startup deductions were 3.829 and 3.120 ms. The empty programs themselves have noisy wall times, with a range under 1 ms for each native build. A full process comparison gives 746.849 / 391.440 = 1.91×. The optional passes reduce adjusted time by 43.04% compared with the default build. The gap left against Node is 393.351 ms, or 1.967 ms per render.

### Sampling uncertainty

The ratio depends on the Node sample. The table preserves every request using this build. Spread is the wall-time range divided by its median. No sample was removed from a request.

| Request | Node adjusted ms | CTK SSR adjusted ms | Node spread | SSR spread | Highest other CPU activity in group |
|---|---:|---:|---:|---:|---:|
| [r4842](../sources/js048-ssr.json) | 415.95 | 743.62 | 11.29% | 0.71% | 0.8% |
| [r4846](../sources/js048-remeasure-1.json) | 349.60 | 750.01 | 10.46% | 12.89% | 29.7% |
| [r4849](../sources/js048-remeasure-2.json) | 388.06 | 747.01 | 16.51% | 0.75% | 2.3% |
| [r4852](../sources/js048-remeasure-3.json) | 350.38 | 743.73 | 5.18% | 0.08% | 1.2% |

As a sensitivity check, concatenate all twelve observations before taking each median and subtract the corresponding pooled empty-program median. Node takes 376.49 ms, ordinary PGO 1314.24 ms and CTK SSR 745.48 ms, giving 1.98×. **About twice Node's time** is a better summary than treating the second decimal place of one ratio as stable. The earlier CTK-JS-043 timing of 808.60 ms is 64.87 ms higher than the current accepted SSR median. The two builds differ by several tickets. To isolate the child store, compare its dynamic instruction counts against 049.
