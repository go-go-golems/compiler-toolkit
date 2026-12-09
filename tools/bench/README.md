# tools/bench: the benchmark runner

One tool times everything this repository measures: **workloads × builds × engines**, in rounds, into one results
format (JSON, with Markdown tables and CSV rows beside it). Timed runs happen on uu's reserved CPU
([`tools/uu`](../uu)); the same tool checks that every build computes what clang's does, which is the benchmarks'
correctness gate.

```sh
node --conditions=ctk-source tools/bench/bench.ts check                       # every kernel build, one call each: checksums
tools/bench/uu.sh LABEL                                                       # a timed run on uu (a gated `timing` request); results back in tools/bench/out/results
tools/bench/uu.sh LABEL --workloads programs --rounds 5                        # the real-world workloads
tools/bench/uu.sh LABEL --workloads js --rounds 5                              # the JS kernels against node 22's tiers
node --conditions=ctk-source tools/bench/bench.ts check --workloads js         # every JS build once, at check n: node's output
node --conditions=ctk-source tools/bench/bench.ts run --engines p4model --jobs 8   # the P4 cycle model (deterministic, untimed)
node --conditions=ctk-source tools/bench/bench.ts report A.json B.json --csv all.csv   # several runs as one table
node --conditions=ctk-source tools/bench/bench.ts report A.json --js-csv js.csv       # the JS cells' run times and ratios
node --conditions=ctk-source tools/bench/bench.ts list                        # the workloads
```

The options are at the top of `bench.ts`. `npm test` here runs the unit tests and one small check end to end.

## Workloads

- **Kernels** (`--workloads kernels`, the default; or names: `fib`, `kernel/sieve`): apps/wasm/bench's thirteen C
  programs, each exporting `bench_run(n)` and returning a checksum (apps/wasm/bench/README.md: what each exercises, n,
  the build flags, the driver's contract).
- **Programs** (`--workloads programs`; or a project, `coremark`, or `zlib/zbench`): every program of
  apps/c/realworld whose manifest has a `workload` (CoreMark, the Embench programs, zlib's zbench): a command line,
  its input files and its check. Each run is a fresh process in a fresh directory, judged by the workload's check.
- **JS kernels** (`--workloads js`, or `js/fib`, `js/mandel`; CTK-JS-008, its design-doc/01): apps/js/bench's twelve
  JavaScript programs (recursion, int32 loops, `%`, doubles, strings built and searched, number↔string, closures,
  exceptions: what apps/js compiles whole today), each n repetitions of a fixed unit of work, printing a checksum; and
  `js/startup`, the empty program, which comes with any of them. A kernel's program is `const N = <n>;` and the file;
  `js.ts` holds each kernel's three sizes (n; the interpreter's smaller n; the check's n). Each size is captured under
  node v22.23.5 (apps/js's capture: node's output is the expected one) and compiled whole by apps/js. The sizes of the
  kernels that allocate are bounded by apps/js's arena (1 GiB, no collector before CTK-JS-005), not by node's time.

## Builds

| build | kernels | programs |
|---|---|---|
| `clang` | clang -O2, native (the baseline) | clang -O2, native |
| `clang-novec` | the same without auto-vectorization | |
| `gcc` | gcc -O2 with the same flags | gcc -O2 |
| `ours` | clang `--target=wasm32 -O2`, then our backend | clang `--target=wasm32 -O2` with ctk-c's C library, then our backend under apps/wasm's native WASI host |
| `ours-checked` | the same with explicit bounds checks | |
| `ours-novec` | `ours` without the loop vectorizer | |
| `ours+simd`, `ours-checked+simd` | clang's `-msimd128` module, then our backend | |
| `ctkc`, `ctkc-checked` | ctk-c (freestanding) to mid, then our backend | ctk-c to mid with its C library, then our backend |
| `ours-rt`, `ours-rt+simd`, `ctkc-rt` | `ours`, `ours+simd`, `ctkc` through the structurizer first (packages/backend/src/wasm: its gate): clang's modules round-tripped (Wasm → mid → Wasm), ctk-c's program emitted as Wasm (mid → Wasm) | |
| `--extra NAME=DIR` | prebuilt objects `DIR/<k>.so` (another tree's compiler: `bench.ts build --work DIR` there) | |

The JS kernels' builds (all by default; every node is v22.23.5, the one apps/js captures with, never the machine's):

| build | what runs a sample |
|---|---|
| `node` | node with all of V8's tiers: Ignition, Sparkplug, TurboFan (this node is built without Maglev, so `--max-opt=2` is `--max-opt=1`) |
| `node-sparkplug` | `node --max-opt=1`: Ignition and Sparkplug, V8's baseline compiler |
| `node-jitless` | `node --jitless`: Ignition only |
| `ours` | the whole program compiled by our native backend, run by apps/c's WASI host |
| `ours-wasm` | the whole program as Wasm, on node's Wasm engine (Liftoff, then TurboFan); its one import, `fd_write`, in JavaScript |
| `ign` | apps/js's ign interpreter in node, at the kernel's smaller n |

The node builds run the program as apps/js's capture does (`js/node-run.cjs`: compiled as a function's body, as node
compiles a module), so node runs the bytecode we compile.

The default kernel builds are all but `ours-novec`, `ctkc-checked` and the `-rt` ones; `check` runs them all. Native program builds
are of the real-world ladder's pinned releases only, in `$CTK_THIRD_PARTY/native/`.

## Engines

- **host** (default): this machine. A kernel's round is a fresh driver process (`apps/wasm/bench/driver/native.c`)
  that makes `--warmup` untimed calls and `--calls` timed ones (defaults 1 and 9); the round's sample is their median.
  A program's round is one run; the sample is its wall time. A JS kernel's round is one process; the sample is its
  wall time, and its runner's own measure of the program inside the process (node's compilation and run, Wasm's
  compilation, instantiation and run, the interpreter's run; none natively) goes into `detail.run_ns`. On an AArch64
  machine the same command measures our AArch64 backend (the host target): run it in that machine's copy of the
  repository.
- **p4model**: kernels on packages/rv32's emulator with the ESP32-P4 cycle model (the board's memory map), compiled
  by our RV32 backend at the P4 sizes of `apps/wasm/bench/p4.ts`, at n = P4 n / `--div` (default 8), after one call at
  n = 1. The sample is cycles. Deterministic, so one round is enough; it runs `--jobs` worker processes, and belongs
  on the throughput CPUs, not under `timed.sh`. Its reference checksum is clang -O2's natively at the same size and n.

## Rounds and statistics

A round runs every cell once: kernel by kernel (then program by program), each build in turn, so that a drift of the
machine touches every build alike. A cell's samples are its rounds; it reports their **median**, minimum, maximum and
**spread** ((max − min) / median), and is flagged **noisy** (`~` in the tables) when the spread exceeds 10 %. Use at
least 3 rounds (the default). Ratios are of medians, against `--baseline` (default `clang`), with geometric means over
the workloads. Under `tools/uu/timed.sh`, each round also records the timed CPU's effective clock before it
(`tools/uu/calib.c`) and how busy the other reserved CPUs were during it (interference): when two runs disagree, look
there first.

## Results

`bench.ts run` writes `FILE.json` (default `<work>/results/<date>-<host>[-label].json`), `FILE.md` and `FILE.csv`.
The JSON (`results.ts`, schema `ctk-bench/1`):

| field | what it holds |
|---|---|
| `label`, `started`, `finished`, `commit` | the run (`commit` from `CTK_COMMIT` or git, `+` when the tree had changes) |
| `machine`, `tools` | host, CPU, architecture, kernel, governor, load before and after; compiler versions |
| `config` | rounds, calls, warmup, baseline, and the workloads, builds and engines |
| `timing` | whether it ran under `timed.sh`, and on which CPU |
| `rounds[]` | each round's start, duration, clock (MHz) and interference (busy % per other reserved CPU) |
| `cells[]` | one per workload × build × engine: `unit` (ns or cycles), `n`, `samples`, `median`, `min`, `max`, `spread`, `noisy`, `checksum`, `expected`, `ok`, `error`, `detail` (init time, the last round's call times, instret and code bytes on the model) |

The CSV has one row per cell with its ratio to the baseline: the form the benchmark dashboard reads. With JS cells, the
Markdown has a JS section and `FILE.js.csv` is written (`report --js-csv` makes it from any results): the wall times,
the **run times** (a build's time inside the process, or natively its wall time, less the same of its `js/startup`;
the interpreter's scaled from its smaller n, marked `*`) and the run times' ratios to `node-sparkplug` and `node`, with
geometric means. `report` renders
any results files; given several, it puts their rounds together, so separate sessions combine into one table.

## History

This runner replaced five (CTK-016): apps/wasm/bench/run.ts with apps/wasm's `npm run bench:build`; CTK-008's
benchmark scripts (03, 05, 06, 20, 22); CTK-011's timing scripts (30, 31, 55, 61-63) and apps/c/realworld's `time`
step (time.ts); and CTK-013's comparison scripts (10-14). The ticket scripts stay in their tickets as history. What
they did that this does not: CTK-007/008's board runs on the ESP32-P4 itself (apps/wasm/p4), and CTK-011's QuickJS,
SQLite and Lua timings, which time workloads their manifests do not have yet (a `workload` in a manifest makes them
programs here).
