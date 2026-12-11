# tools/bench: the benchmark runner

One tool times everything this repository measures: **workloads × builds × engines**, in rounds, into one results
format (JSON, with Markdown tables and CSV rows beside it). Timed runs happen on uu's reserved CPU
([`tools/uu`](../uu)); the same tool checks that every build computes what clang's does, which is the benchmarks'
correctness gate.

```sh
node --conditions=ctk-source tools/bench/bench.ts check                       # every kernel build, one call each: checksums
tools/bench/uu.sh LABEL                                                       # a timed run on uu (a gated `timing` request, its workloads spread over the timing slots); results back in tools/bench/out/results
tools/bench/uu.sh LABEL --workloads programs --rounds 5                        # the real-world workloads
node --conditions=ctk-source tools/bench/bench.ts run --engines p4model --jobs 8   # the P4 cycle model (deterministic, untimed)
node --conditions=ctk-source tools/bench/bench.ts report A.json B.json --csv all.csv   # several runs as one table
node --conditions=ctk-source tools/bench/bench.ts list                        # the workloads
node --conditions=ctk-source tools/bench/bench.ts items --workloads programs   # a timed run's items: kernels, program projects
```

A timed run on uu (CTK-043, `tools/bench/timing.sh`, `tools/uu/README.md`) builds once, on the gate's cores, then
measures each item, a kernel or a program project with all its builds and rounds, as a job of its own on one of uu's
timing slots, from that build (`run --no-build`, which takes programs as `build` left them too); the items' results are
merged with `report --parts`.

The options are at the top of `bench.ts`. `npm test` here runs the unit tests and one small check end to end.

The JS benchmarks against node (apps/js's kernels at V8's tiers) are a runner of their own,
[`tools/bench-js`](../bench-js), on this one's pieces, which the package exports: `results.ts` (the format, its
renderings, `combine`), `stats.ts`, and `runner.ts` (the timing context of each round, the commit, the log, a run's
files).

## Workloads

- **Kernels** (`--workloads kernels`, the default; or names: `fib`, `kernel/sieve`): apps/wasm/bench's thirteen C
  programs, each exporting `bench_run(n)` and returning a checksum (apps/wasm/bench/README.md: what each exercises, n,
  the build flags, the driver's contract).
- **Programs** (`--workloads programs`; or a project, `coremark`, or `zlib/zbench`): every program of
  apps/c/realworld whose manifest has a `workload` (CoreMark, the Embench programs, zlib's zbench): a command line,
  its input files and its check. Each run is a fresh process in a fresh directory, judged by the workload's check.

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

The default kernel builds are all but `ours-novec`, `ctkc-checked` and the `-rt` ones; `check` runs them all. Native program builds
are of the real-world ladder's pinned releases only, in `$CTK_THIRD_PARTY/native/`.

## Engines

- **host** (default): this machine. A kernel's round is a fresh driver process (`apps/wasm/bench/driver/native.c`)
  that makes `--warmup` untimed calls and `--calls` timed ones (defaults 1 and 9); the round's sample is their median.
  A program's round is one run; the sample is its wall time. On an AArch64 machine the same command measures our
  AArch64 backend (the host target): run it in that machine's copy of the repository.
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
| `timing` | whether it ran under `timed.sh`, and on which CPU; a run merged from parts: `cpus`, every part's CPU, and `cpu` only when they are one |
| `rounds[]` | each round's start, duration, clock (MHz) and interference (busy % per other reserved CPU); merged from parts: each part's rounds, with its `cpu` and `workloads` |
| `cells[]` | one per workload × build × engine: `unit` (ns or cycles), `n`, `samples`, `median`, `min`, `max`, `spread`, `noisy`, `checksum`, `expected`, `ok`, `error`, `detail` (init time, the last round's call times, instret and code bytes on the model); merged from parts: `cpu`, the timing CPU it ran on (null when its samples come from parts on several) |

The CSV has one row per cell with its ratio to the baseline: the form the benchmark dashboard reads. `report` renders
any results files; given several, it puts their rounds together, so separate sessions combine into one table. With
`--parts` the files are the parts of one run, its workloads measured apart (a timed run's items): their cells go
together, the rounds stay the run's, and `--out FILE.json` writes the merge.

## History

This runner replaced five (CTK-016): apps/wasm/bench/run.ts with apps/wasm's `npm run bench:build`; CTK-008's
benchmark scripts (03, 05, 06, 20, 22); CTK-011's timing scripts (30, 31, 55, 61-63) and apps/c/realworld's `time`
step (time.ts); and CTK-013's comparison scripts (10-14). The ticket scripts stay in their tickets as history. What
they did that this does not: CTK-007/008's board runs on the ESP32-P4 itself (apps/wasm/p4), and CTK-011's QuickJS,
SQLite and Lua timings, which time workloads their manifests do not have yet (a `workload` in a manifest makes them
programs here).
