---
Title: React SSR runtime, compiler cost and memory after CTK-JS-042
Ticket: CTK-JS-043
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://tools/bench-js/programs/react-ssr.driver.js
      Note: Input dimensions and checksum
    - Path: repo://tools/bench-js/render.ts
      Note: Repository startup adjustment
    - Path: repo://ttmp/2026/12/12/CTK-JS-043--react-ssr-baseline-after-property-iteration/scripts/01-baseline.patch
      Note: Temporary benchmark selection and isolated peak memory measurement
    - Path: repo://ttmp/2026/12/12/CTK-JS-043--react-ssr-baseline-after-property-iteration/sources/js043-baseline.json
      Note: Build and memory evidence, noisy initial timing
    - Path: repo://ttmp/2026/12/12/CTK-JS-043--react-ssr-baseline-after-property-iteration/sources/js043-remeasure-1.json
      Note: Accepted timing comparison
ExternalSources: []
Summary: The optional CTK build took 808.598 ms for 200 renders against 385.209 ms for Node.
LastUpdated: 2026-12-12T19:26:26.415345562-05:00
WhatFor: Quantify the remaining runtime gap on the merged compiler with its build and memory costs.
WhenToUse: Before choosing or evaluating the next React SSR optimization.
---

# React SSR runtime, compiler cost and memory after CTK-JS-042

## Baseline

For 200 renders, the merged compiler with the five selected SSR passes took **808.598 ms** after startup adjustment. Node took **385.209 ms**. The optional build consumed **2.099 times Node's time**, leaving 423.389 ms per batch, or 2.117 ms per render. Enabling the passes reduced elapsed time by 574.675 ms (41.54%) relative to the ordinary profiled compiler in the same run.

| Configuration | Wall median, ms | Adjusted median, ms | Adjusted ms per render | Relative to Node | Renderer peak RSS, MiB |
|---|---:|---:|---:|---:|---:|
| Node 22.23.5 | 432.331 | 385.209 | 1.926 | 1.000× | 88.20 |
| CTK, ordinary profile-guided build | 1,386.844 | 1,383.273 | 6.916 | 3.591× | 12.25 |
| CTK, profile and five optional SSR passes | 811.609 | 808.598 | 4.043 | 2.099× | 12.25 |

Use [r4779, the timing repeat](../sources/js043-remeasure-1.json) for future comparisons. The [summary](../sources/js043-remeasure-1.md) and [CPU state](../sources/js043-remeasure-1.state.txt) accompany the raw samples. Both CTK builds used the compiler merged at `91b6357`. The benchmark patch is stored in `225b874`. It added measurement and build selection code only. All three configurations printed `51078 891038458` on every render batch. All startup outputs matched as well.

### Why the second request is the baseline

Both requests used the same binaries on the same Ryzen 9 3950X on `uu`, CPU 15, with Node 22.23.5 and V8 12.4.254.21. Request `r4774` built the programs once. The [first run](../sources/js043-baseline.json) passed its checks but other CPUs in the reserved group reached 48.4% activity during a round. All three workload spreads exceeded the benchmark's 10% noise threshold. Its apparent 1.871× gap is excluded.

In `r4779` the group peaked at 1.1% activity and the timing CPU ran at 3,790–3,794 MHz. Each row below shows process wall times in execution order. The spread divides the difference between maximum and minimum by the median.

| Build | First, ms | Second, ms | Third, ms | Spread |
|---|---:|---:|---:|---:|
| Node | 454.478 | 432.331 | 418.494 | 8.3% |
| Ordinary PGO | 1,382.073 | 1,386.844 | 1,404.986 | 1.7% |
| SSR passes | 811.609 | 811.066 | 819.443 | 1.0% |

The startup cells still exceeded the spread threshold. The actual subtractions were 4.157 ms for Node's internal timer and 3.571 and 3.011 ms respectively for the two native processes. The Node workload had the largest spread. Use a same-request Node reference when comparing future variants.

### Reading the prior result

[CTK-JS-041 request r4717](../../CTK-JS-041--profile-and-optimize-the-guarded-react-ssr-renderer/sources/timing/js041-after.json) measured 979.089 ms in the preceding guarded configuration and 311.094 ms in Node. The present CTK median is 17.41% lower, while Node's median is 23.82% higher. The ratio moved from 3.147× to 2.099× for both reasons. Separate host loads and requests prevent assigning that entire change to CTK-JS-042. Its earlier 14.99% reduction measured six-render instruction counts, a separate quantity.

## Build cost

| Metric | Ordinary PGO | Optional SSR passes |
|---|---:|---:|
| Recorded compilation stages, seconds | 102.521 | 109.206 |
| Of which register allocation, seconds | 39.181 | 39.575 |
| Compiler process peak RSS, GiB | 4.006 | 4.043 |
| Native shared object, bytes | 2,897,056 | 2,910,032 |

The original build job `j4775` ran on busy throughput cores. The shared training run recorded 73 functions in 5.070 s. Compiler timings above come from one build per policy. They are useful for budgeting this run, but the difference from the previous ticket's 34.192 s cannot establish a compiler regression. Register allocation was the largest single stage in both builds. The repeated run reused the compile records and memory observations from `r4774`.

Source and profile SHA-256 digests match across builds. The selected compiler recorded 34 iteration regions, three dispatches, one string chain, one output transformation and one scan. The default build's selection record is empty. These counts describe compiler decisions, independent of their dynamic execution counts.

## What the comparison measures

The three builds process the same product page with React's server renderer. Node uses the full V8 configuration supplied by the benchmark. The `ours-pgo` build uses CTK's standard profile-guided native compiler, including the inherited method cache from CTK-JS-042. The `ssr-iteration` build enables `iteration`, `dispatch`, `output`, `scan` and `strings` on top of the same profiled compiler. The difference between the two CTK builds measures the combined optional configuration. It cannot isolate the contribution of iteration alone.

The benchmark records the training executions in the Ignition-style interpreter. It then compiles the timed program against that profile. The timed executable does not run the training step. The relevant inputs are defined in `tools/bench-js/js.ts` at the React SSR workload and in `tools/bench-js/programs/react-ssr.driver.js:28–33`.

| Phase | Renders per process (N) | Product rows per page (R) | Seed |
|---|---:|---:|---:|
| Profile | 2 | 50 | 54321 |
| Measurement | 200 | 200 | 12345 |

The driver prints the last page's length and FNV-1a hash. The runner compares those values to Node's captured stdout on every round. This checks the benchmark output. It is not a JavaScript conformance test.

### Time and memory

Each round starts a new process for each program and build. Wall time includes startup. The adjusted time in `tools/bench-js/render.ts` uses the median of three samples and subtracts the corresponding median for an empty program. For Node, the samples are internal times including compilation and execution (`tools/bench-js/js/node-run.cjs`). For native CTK, they are process wall times. The per-render number divides the adjusted time by 200. It averages the entire workload, including initial work, and does not measure steady-state request latency.

Compilation is a single observation per CTK build on throughput cores. It sums the recorded stages, including Mid optimization, native generation, register allocation and linking. Capture, profile recording and process setup are outside that sum. Each build reads the same source, listing and profile in a fresh process. Its peak resident set includes Node and the compiler's IR. Training and subprocesses such as the system C compiler are excluded.

During the build phase a separate invocation of each renderer provides one process peak RSS sample through Linux child resource accounting. Node includes V8 and its compilation. Native CTK includes the WASI host and runtime. These values count resident pages, including shared pages. They do not measure JS heap size or reserved address space. Each sample uses the same command and checksum as the timed program. No memory wrapper or profiler runs in the timed rounds.

## Reproduction

Run from the repository root. The first command reads the saved results without submitting work. The second runs a fresh comparison with a new label. The patch is specific to these three builds and this workload. It is reversed when the runner exits.

```bash
T=ttmp/2026/12/12/CTK-JS-043--react-ssr-baseline-after-property-iteration
node --conditions=ctk-source "$T/scripts/03-review.ts" "$T/sources/js043-remeasure-1.json"
batch bash "$T/scripts/02-timing.sh" js043-repeat
```

The original fresh run used `batch bash "$T/scripts/02-timing.sh" js043-baseline`. The repeat used `batch bash "$T/scripts/05-remeasure.sh" 1`. It read the existing build directory from request `r4774` with a [temporary path change](../scripts/04-reuse.patch). That path expires on the host. The fresh-build command above is the durable reproduction path.

## Later

- Profile the merged optional configuration to rank the remaining 423 ms per batch by measured cost.
- Use an isolated compiler timing run before attributing compilation differences to a particular pass.
