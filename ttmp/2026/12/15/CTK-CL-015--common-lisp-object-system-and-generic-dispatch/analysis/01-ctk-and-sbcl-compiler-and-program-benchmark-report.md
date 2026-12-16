---
Title: CTK and SBCL compiler and program benchmark report
Ticket: CTK-CL-015
Status: active
Topics:
    - frontend
    - testing
DocType: analysis
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/scripts/47-compare.py
      Note: Compiler process and consumer harness
    - Path: repo://ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/scripts/48-compare.py
      Note: Paired aggregation
    - Path: repo://ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/sources/cl15-ctk-sbcl-two.jsonl
      Note: Observed rounds
ExternalSources: []
Summary: Compiler and program costs in four paired rounds on uu, with artifact and allocator scope.
LastUpdated: 2026-12-15T17:41:35.067562608-05:00
WhatFor: Establish a reproducible baseline before optimizing the execution pipeline.
WhenToUse: Read before judging compiler, VM, dispatch and native backend changes.
---

# Compiling and running the same thirteen programs in CTK and SBCL

**The largest measured cost is executing the compiled program.** On uu, CTK took 2.03 times as long as SBCL to compile and write the shared source after startup. Its JavaScript VM took 1,306 times as long to execute a steady item by geometric mean across the thirteen workloads. All checksums agreed with independent formulas in each of four paired rounds. The programs are small, regular operations with little I/O. The ratios describe those operations on this machine. Application throughput requires an application measurement.

## What was timed

Gate request `r7397` ran tree `6fdac05bb85fccbc` on uu, x86-64, on a reserved timing core. CTK used Node 24.18.0, the TypeScript workspace sources and two guarded method selections per generic. Both native attempt counters had to stay at zero. SBCL 2.1.11.debian compiled the same [Lisp definitions](../scripts/47-input.lisp) with default policy. The harness ran each compiler first twice. The four rounds give two observations at each order and permit reporting spread. They do not resolve small effects reliably.

| Median observation | CTK | SBCL |
|---|---:|---:|
| Create compiler process to READY | 650.25 ms | 10.25 ms |
| Compile, serialize and write | 42.66 ms | 20.99 ms |
| CPU spent on that operation | 40.82 ms | 20.85 ms |
| Recompile into the same file | 38.62 ms | 19.95 ms |
| Create consuming process to READY | 649.96 ms | 9.51 ms |
| Load and execute top-level definitions | 15.01 ms | 1.21 ms |
| First invocation of UNIFORM-KERNEL | 1.58 ms | 2.72 ms |
| Reload in an existing process | 7.64 ms | 0.92 ms |
| File size | 246,832 B | 19,586 B |
| Compiler peak resident set | 127.4 MiB | 39.5 MiB |
| Program peak resident set | 277.7 MiB | 88.1 MiB |

Startup includes the host, imports, session and worker protocol. The CTK compiler used 38.72 ms of CPU before serialization and encoded 1,457 bytecode instructions. It wrote a private V8 serialization of the file identity, units and literals. The receiver reconstructed a CompiledFile in a separate process. These are trusted temporary files for this experiment. SBCL wrote an ordinary FASL. The representations contain different metadata and have different portability requirements. File sizes measure the current experiment only. The first call is a single invocation on a fresh process. It includes initialization that subsequent calls can reuse.

## Steady program cost

One item represents one element of a 256-element batch spanning the unsigned byte domain. For vector work this includes a write and a read. List construction, reversal and reduction belong to the same batch. Each paired ratio is the median of within-round ratios. Dividing two column medians can give a different number. VM instructions count the CL interpreter's dispatches, including loop overhead and any called Lisp, excluding time inside host primitives.

| Kernel | Checksum per batch | CTK µs/item | SBCL ns/item | CTK / SBCL | CL instructions/item |
|---|---:|---:|---:|---:|---:|
| sum | 32640 | 7.51 | 3.74 | 1994× | 38.1 |
| integer | 32881 | 13.86 | 78.75 | 172× | 46.1 |
| closure | 2796160 | 12.75 | 6.21 | 2052× | 59.2 |
| list | 32640 | 10.38 | 14.97 | 690× | 38.2 |
| vector | 32640 | 19.44 | 2.93 | 6651× | 86.2 |
| hash | 32640 | 35.87 | 87.18 | 412× | 87.2 |
| transfer | -128 | 12.43 | 8.24 | 1508× | 55.1 |
| format | 658 | 29.51 | 117.81 | 250× | 46.1 |
| uniform | 768 | 26.98 | 14.20 | 1900× | 59.1 |
| alternating | 1152 | 36.33 | 17.57 | 2069× | 78.6 |
| eql | 1280 | 26.31 | 14.51 | 1814× | 63.6 |
| combination | 2048 | 54.74 | 15.13 | 3625× | 88.1 |
| new | 32640 | 51.20 | 20.71 | 2459× | 46.1 |

The geometric mean of the paired ratios is 1,305.56. The median is 1,900.08. The smallest and largest are 172.33 and 6,650.56. The lowest ratio comes from arithmetic above machine range. The largest comes from a specialized byte vector. The absolute CTK cost is highest for method combination. A good initial optimization target should have a large absolute cost and a frequent occurrence in the intended application.

## Allocation and garbage collection

The first pair of columns uses different accounting domains. CTK counts eight bytes per additional arena word in used plus reclaimed space. JavaScript arrays, Maps, closures, V8 objects and V8 collection time are outside these counters. SBCL reports Lisp bytes consed and internal GC time. The CPU fraction covers only the collector visible to each runtime. A zero in either column can reflect counter granularity. Use peak RSS above to examine process footprint and the per-engine counters below to localize changes within an engine.

| Kernel | CTK arena B/item | SBCL B/item | CTK GC CPU % | SBCL GC CPU % | CTK GC/million | SBCL GC/million |
|---|---:|---:|---:|---:|---:|---:|
| sum | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 |
| integer | 24.09 | 112.00 | 6.99 | 1.99 | 366.21 | 1.91 |
| closure | 0.19 | 0.19 | 0.00 | 0.00 | 0.00 | 0.00 |
| list | 24.00 | 16.00 | 3.33 | 1.27 | 183.11 | 0.24 |
| vector | 8.03 | 1.06 | 0.00 | 0.39 | 0.00 | 0.01 |
| hash | 56.66 | 113.74 | 4.15 | 1.85 | 488.28 | 1.91 |
| transfer | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 |
| format | 44.56 | 32.00 | 3.72 | 0.00 | 610.35 | 0.00 |
| uniform | 104.00 | 0.00 | 11.18 | 0.00 | 1831.05 | 0.00 |
| alternating | 164.00 | 0.00 | 13.50 | 0.00 | 2807.62 | 0.00 |
| eql | 108.00 | 0.00 | 12.12 | 0.00 | 1831.05 | 0.00 |
| combination | 248.00 | 0.00 | 11.47 | 0.00 | 4150.39 | 0.00 |
| new | 80.00 | 48.00 | 3.47 | 3.23 | 1220.70 | 0.83 |

## Separating implementation choices

A second experiment (`r7395`) varied only the CTK selection policy. It ran all six orderings of direct search, one retained selection and two retained selections. On 8,192 calls involving a reusable effective method the medians were 4,717.151, 270.472 and 264.424 ms. The median within-round speedup for the last policy versus direct was 17.888. The repeated body workload gained 1.020 times. For alternating classes the single-entry policy had no hits. With two entries there were 13,310 hits in 13,312 calls. Each edit workload still forced a new selection. The next measurement should distinguish reducing executed bytecodes from reducing the cost of method and primitive calls.

## Reproduction and evidence

- [Orchestrator](../scripts/47-compare.py), [CTK worker](../scripts/47-ctk.mjs), [SBCL worker](../scripts/47-sbcl.lisp) and [reducer](../scripts/48-compare.py).
- [Build and load](../sources/cl15-ctk-sbcl-two-phases.csv), [warm rebuild and reload](../sources/cl15-ctk-sbcl-two-repeat.csv), [execution with min, max, CPU and throughput](../sources/cl15-ctk-sbcl-two-execution.csv), [raw rounds](../sources/cl15-ctk-sbcl-two.jsonl), [CPU state](../sources/cl15-ctk-sbcl-two.state.txt) and [selection comparison](../sources/cl15-three-policies.csv).

The Python parent starts separate compiler, consumer and repeated-use processes. It measures wall time over a request and its response and collects child resource usage with `wait4`. It doubles the repetitions until the warm sample spans at least a hundred times the median protocol ping or a hundred one-millisecond clock ticks, whichever is greater. This aims for at most one percent contribution from either single measurement unit. It collects before taking the measured sample and rechecks the sum for every request. Time and size have no bearing on the correctness verdict.

From the repository root, use the Gate timing configuration with a fresh label and retrieve the raw results before reducing. The existing file can be reduced without access to uu.

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/96-paired-timing.ts && PATH="/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/sources tools/bench/uu.sh cl15-ctk-sbcl-two; npm run -s gate -- unlink 96-paired-timing.local.ts
python3 ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/scripts/48-compare.py cl15-ctk-sbcl-two
```

The command records this checkout's path and historical label. Choose a distinct label for a new measurement to preserve these observations. The [SBCL manual](https://www.sbcl.org/manual/#GC-Introspection-and-Tuning) describes the implementation-specific counters.
