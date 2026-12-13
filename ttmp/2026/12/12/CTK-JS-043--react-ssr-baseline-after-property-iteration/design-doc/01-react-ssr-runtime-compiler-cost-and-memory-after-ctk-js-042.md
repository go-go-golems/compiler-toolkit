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
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-12T19:26:26.415345562-05:00
WhatFor: ""
WhenToUse: ""
---

# React SSR runtime, compiler cost and memory after CTK-JS-042

The measurement uses the merged compiler at `91b6357` with a ticket-local benchmark patch. See the [diary](../log/01-diary.md) for the setup.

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
node --conditions=ctk-source "$T/scripts/03-review.ts" "$T/sources/js043-baseline.json"
batch bash "$T/scripts/02-timing.sh" js043-repeat
```
