# tools/bench-js: the JS benchmarks against node

apps/js's JavaScript kernels and real programs, compiled whole by apps/js, timed against node v22.23.5 at V8's tiers
(CTK-JS-008, its design-doc/01; the real programs and the compile-time command are CTK-JS-016's, its design-doc/01). It is tools/bench's kind of runner — workloads × builds in rounds, one results format, the same timing
context on uu — in a workspace of its own, so that apps/js reaches only these benchmarks and the C compilers only
tools/bench's. It uses tools/bench's results format, statistics and runner pieces (`@go-go-golems/ctk-bench/results`,
`/stats`, `/runner`).

```sh
node --conditions=ctk-source tools/bench-js/bench.ts check                   # every build once, at check n: node's output
tools/bench-js/uu.sh LABEL --rounds 5                                         # a timed run on uu (a gated `timing` request)
node --conditions=ctk-source tools/bench-js/bench.ts run --workloads fib,mandel --rounds 2   # a look, here (not a timing)
node --conditions=ctk-source tools/bench-js/bench.ts report A.json B.json --js-csv js.csv    # several runs as one report
node --conditions=ctk-source tools/bench-js/bench.ts list                    # the workloads and their kinds
node --conditions=ctk-source tools/bench-js/bench.ts train                   # the training runs' profiles (out/js/*.profile.*)
node --conditions=ctk-source tools/bench-js/bench.ts check --workloads programs   # the real programs only (`kernels`: the kernels)
node --conditions=ctk-source tools/bench-js/bench.ts compile-time --rungs react --ics both --synthetic 64,128,256,512
tools/bench-js/uu.sh LABEL compile-time --rungs react --ics both              # the same, timed on uu's timing CPU
```

The options are at the top of `bench.ts`. `npm test` here runs the unit tests and one kernel on every build end to end
(when node 22.23.5 is there: `npm run node22 -w apps/js`).

## Workloads

apps/js/bench's sixteen programs (recursion, int32 loops, `%`, doubles, strings built and searched, number↔string,
closures, exceptions, and since CTK-JS-007 object fields, methods on prototypes, double fields and array elements), each n repetitions of a fixed unit of work, printing a
checksum; and `js/startup`, the empty program, which comes with any of them. A kernel's program is `const N = <n>;`
and the file; `js.ts` holds each kernel's four sizes (n; the interpreter's smaller n; the check's n; the training
run's n, CTK-JS-014). Each size is
captured under node v22.23.5 (apps/js's capture: node's output is the expected one) and compiled whole by apps/js. The
sizes of the kernels that allocate are bounded by apps/js's arena (1 GiB, no collector before CTK-JS-005), not by
node's time. In the results a workload is `js/<kernel>`; a check item is `<build>/<kernel>`.

## Real programs (CTK-JS-016)

Ten programs, chosen where V8's inline caches, collector and speculation matter (CTK-JS-016 design-doc/01 §2, §3): five
Octane benchmarks (richards, deltablue, navier-stokes, splay, crypto) from a pinned commit, downloaded by
`programs/octane.ts` into the third-party directory and checked by sha256 (never committed: DeltaBlue is GPL-2.0), and
programs over apps/js's ladder's pinned packages: acorn parsing its own 245 KB `dist/acorn.js`, semver, picomatch and
cookie over generated inputs, and React's `renderToString` of a product page (react-ssr, once it runs compiled).
`programs.ts` makes each one file: an Octane benchmark is its constants, `programs/octane-shim.js` (the benchmark
registry, a deterministic `Math.random` from `SEED`, an `alert` that throws), the downloaded file, its
`programs/<name>.check.js` and `programs/octane-run.js`; a package program is `programs/<name>.driver.js` bundled with the
ladder's packages by esbuild. A program's constants (`N`, and `K`, `R`, `SEED`, `INPUT`: a file under the ladder's
node_modules whose text it is) are put before it; its sizes are js.ts's table, and its training run has an input of
its own (a smaller N, another seed or file), never the timed one. In the reports, kernels and programs each have their
own geometric mean.

## Compile time

`build`, `run` and `check` build each workload in a node process of its own, with an 8 GB heap (js.ts's
`BUILD_HEAP_MB`; node's default, about 4 GB, is less than a real program's profiled native build has needed), `--jobs
N` of them at once (default 1; the gate's suites pass their grant). Within a process, a compile keeps only what its
builds read: the functions, optimized once in place, and the shell.

Each compiled build's compile is recorded when it is built (`<build file>.compile.json`): `compileWhole`, then
`optimizeMid` and the backend's stages (legalize … select, allocate, emit) and `cc`, the binary's bytes and the build process peak RSS in KiB. The peak includes earlier builds of the same workload in that process. Select one compiler build to measure it in isolation. `run`
puts it in the cell's `detail.compile` and a table of the report. `bench.ts compile-time` measures the native compile in
detail (compile-time.ts): per stage, and per toolkit pass, allocation and emission on every function against the
function's size, with each pass's slope of log(ms) on log(values) (1 linear, 2 quadratic); `--synthetic K,…` is one
function of k statements of property loads and stores, the controlled growth curve.

## Builds

All of them by default; every node is v22.23.5, the one apps/js captures with, never the machine's:

| build | what runs a sample |
|---|---|
| `node` | node with all of V8's tiers: Ignition, Sparkplug, TurboFan (this node is built without Maglev, so `--max-opt=2` is `--max-opt=1`) |
| `node-sparkplug` | `node --max-opt=1`: Ignition and Sparkplug, V8's baseline compiler |
| `node-jitless` | `node --jitless`: Ignition only |
| `ours` | the whole program compiled by our native backend (ctk-run's `compileNative`: mid's optimizer, then the backend, as `runWhole` builds it), run by ctk-run's WASI host |
| `ours-wasm` | the whole program as Wasm (ctk-backend's `wasmBinary`), on node's Wasm engine (Liftoff, then TurboFan); its imports, `fd_write` and `clock_time_get`, in JavaScript |
| `ign` | apps/js's ign interpreter in node, at the kernel's smaller n |
| `ours-pgo` | `ours`, compiled with the profile of a training run (below) |
| `ours-pgo-wasm` | `ours-wasm`, compiled with the same profile |
| `ours-pgo-no-osr` | `ours-pgo` without OSR versions (CTK-JS-022: a bailout goes on generically to the end of its invocation); named explicitly, not among the default builds, for an A/B in one timing request |

**Training** (CTK-JS-014, CTK-JS-012 design-doc/01 §7.2): the profiled builds are compiled with the profile of a
training run: the kernel at its **train n**, a size of its own (never the timed n: a self-trained build is at best an
upper bound), run on apps/js's ign interpreter with a recorder, its output checked against node's. The profile is
`out/js/<kernel>-<train>.profile.json` (`ctk-js-profile/1`) with a text form beside it (`.profile.txt`); `bench.ts
train` makes them alone. `--train-n N` trains every kernel selected at N instead: series' (k + 1) * (k + 1) leaves int32
at k + 1 = 46341, so `--workloads series --train-n 40000` measures what a training run too small costs. A profiled
cell's `detail.train_n` is the size it was trained at.

The node builds run the program as apps/js's capture does (`js/node-run.cjs`: compiled as a function's body, as node
compiles a module), so node runs the bytecode we compile.

## What is timed

A round is one process per cell; the sample is its wall time, and the runner's own measure of the program inside the
process (node's compilation and run, Wasm's compilation, instantiation and run, the interpreter's run; none natively)
goes into `detail.run_ns`. A **run time** is a build's time inside the process (natively its wall time) less the same
of its `js/startup`; the interpreter's is scaled from its smaller n (marked `*`).

## Results

`run` writes tools/bench's `FILE.json` (schema `ctk-bench/1`), `FILE.md` (tools/bench's header, then the wall times,
the run times, and the run times' ratios to `node-sparkplug` and `node` with geometric means), `FILE.csv` (tools/bench's
rows, ratios to `node`) and `FILE.js.csv`, the form the benchmark dashboard takes: per cell the wall time, the time
inside the process, the run time, the build's startup, the run time's ratios to `node-sparkplug` and `node`.

## Timed runs

uu: `tools/bench-js/uu.sh LABEL [options…]`, a gated `timing` request. gated has one timing family
(`.gate.d/50-campaigns.ts`); its script runs this runner when its first argument is `bench-js` (uu.sh puts it there):
`bench.ts build`, then `bench.ts run --no-build` under tools/uu/timed.sh on a reserved CPU. The results come back to
`tools/bench-js/out/results` (the JS CSV: `report LABEL.json --js-csv`). bling (AArch64): CTK-JS-008's
`scripts/01-bling-bench-detached.sh`, the CTK-012 protocol.
