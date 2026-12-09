---
Title: 'A benchmark set against node: JS kernels, V8''s tiers, and what is timed'
Ticket: CTK-JS-008
Status: active
Topics:
    - compiler
    - javascript
    - benchmarks
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - tools/bench/js.ts
    - tools/bench/js/node-run.cjs
    - tools/bench/js/wasm-run.mjs
    - tools/bench/js/ign-run.ts
    - apps/js/bench
ExternalSources: []
Summary: "JavaScript kernels compiled whole by apps/js, timed against node 22.23.5 at each of V8's tiers, as a `js` workload kind of tools/bench."
LastUpdated: 2026-12-09T01:10:00-05:00
WhatFor: "What the JS benchmark measures, how, and why it is shaped this way"
WhenToUse: "Before changing the JS kernels, their builds or how they are timed; when reading their results"
---

# A benchmark set against node: JS kernels, V8's tiers, and what is timed

## 1. Purpose and the request

The user asked: "can we measure performance between node and our compiled version ?" The coordinator proposed, and
the user accepted ("ok"):

> A benchmark set of JS kernels, each printing a checksum (node's output is the correctness check); a `js` workload
> type in `tools/bench` with builds: `node --jitless` (Ignition only), `node --max-opt=1` (up to Sparkplug, V8's
> baseline compiler — the fair comparison, since ours speculates nothing and calls builtins), `node --max-opt=2` (up to
> Maglev), `node` (full, TurboFan), ours native (whole program), ours Wasm, and the ign interpreter only as the floor;
> one timed run on uu and one on bling (AArch64); results in the diary and the benchmark dashboard artifact. Kernels
> limited to what compiles whole today (numbers, strings, closures, exceptions — no arrays or objects until
> CTK-JS-004), growing later.

Timing is approved for this ticket only; the feature tickets (CTK-JS-001..007) still take no timings.

What it is for: a number for how far apps/js's whole-program compiler (CTK-JS-003: ign → tjs with the
speculate-nothing policy → mid, every generic op a call of an rtq builtin) is from V8, tier by tier, and a set that
grows with the compiler as CTK-JS-004..006 land.

## 2. Where this starts

- `tools/bench` (CTK-016) times workloads × builds × engines in rounds into one results format (`results.ts`, schema
  `ctk-bench/1`): kernels (C, `bench_run(n)` in a driver process) and programs (apps/c/realworld: one process per run,
  judged by a check). `bench.ts check` is the benchmarks' correctness gate (`.gate.d/35-suites-bench.ts`).
- apps/js compiles a *whole program* (`compileWhole`, `src/whole.ts`) from the listing node 22.23.5 prints for it
  (`capture`, `src/capture.ts`, which runs the program under that node with `--print-bytecode`): every function, the
  rtq runtime and the heap image in one mid module with `_start`, a WASI command. `runWhole` (`src/engines.ts`) runs it
  on mid's interpreter, on WebAssembly in the calling process, or natively (the module compiled to a shared object by
  the native backend, run by apps/c's WASI host `ctkc-wasi`).
- A capture runs the program, so the program and its input are one: a compiled whole program has no argv, environment
  or clock (only `fd_write` is imported). The size of a run is a constant in the source.

## 3. Evidence gathered before the design (laptop, i7-1165G7; for sizing only, not results)

- **V8's flags on node 22.23.5** (`--v8-options`): `--max-opt` exists ("0 == ignition/interpreter, 1 ==
  sparkplug/baseline, 2 == maglev, 3 == turbofan"); `--jitless`, `--sparkplug` (default on), `--turbofan`, `--maglev`
  (**default off**). `process.config.variables.v8_enable_maglev` is `0`: this node is **built without Maglev**. A hot
  loop traced with `--trace-opt` goes to TurboFan (`target TURBOFAN`, also OSR) under default flags and under
  `--maglev`; under `--max-opt=2` and `--max-opt=2 --maglev` nothing is optimized. So `--max-opt=2` is the same
  configuration as `--max-opt=1` on this node, and the proposed `node --max-opt=2` build is left out (§5).
  `--jitless` also disables WebAssembly ("disabling flag --expose_wasm").
- **What compiles whole**: CTK-JS-003's coverage script (`scripts/04-whole-coverage.ts` there) on this tree: 19 corpus
  programs compile whole; the refusals are arrays (`new_array`, `array_literal`, `array_from`), `to_object`, `argv`
  (`arguments`), `clone_object`, `regexp`, `instance_of`, `define_own_keyed`. The built-in objects are the global
  object, `console`, `Object`, `Function`, `String`, `Number` (with `parseInt`, `parseFloat`, the constants),
  `Boolean`, the errors and String.prototype's methods; **no `Math`** (CTK-JS-006 adds it) and **no
  `Number.prototype.toFixed`** (a draft `series` kernel printing with `toFixed` printed `uncaught TypeError: undefined
  is not a function` natively and in Wasm, where node printed the sums).
- **Every kernel of §4 compiled whole** (0 functions refused) and printed node's output on native and Wasm at small n.
- **The arena**: there is no collector yet (CTK-JS-005); the heap grows by `memory.grow` up to 1 GiB (`MAX_PAGES` =
  16384 in whole.ts) and is never reclaimed. Every double that is not a Smi is a 16-byte HeapNumber, every string and
  closure a heap object. Measured (`/usr/bin/time` maximum RSS, ours native): mandel 659 MB for 1000 rows of 256
  points, series 110 MB per million terms, closures 181 MB per million units, strbuild 52 MB per 3000 strings, numstr
  33 MB per 300 000 units; the integer kernels 2 MB. So **the size of an allocating kernel is bounded by ours' arena,
  not by node's time**: at n where ours stays under about 600 MB, full node runs those kernels in 20–100 ms.
- **Startup** (one empty program, `console.log(0)`): node 22.23.5 about 40–60 ms of wall time; the Wasm runner (node,
  node:wasi, a 110 KB module) about 50–90 ms; ours native about 3 ms (ctkc-wasi, `dlopen` of a 160 KB object, the
  image's data segments).
- **The ign interpreter** (apps/js's own, on host values) is about 300–1400× slower than full node per unit of work
  (fib: 0.24 s a call of fib(20..23); loop: 6.5 µs a step), so it runs at a reduced n.

## 4. The kernels

Twelve programs in `apps/js/bench/<name>.js`, plus `startup`. Each defines `run(n)` and ends with
`console.log(run(N))`; the benchmark writes the program it captures and runs as `const N = <n>;` followed by the file.
Each does **n repetitions of a fixed unit of work** (the unit varies with the repetition's index so nothing is
loop-invariant), so its time is linear in n: that is what lets the interpreter run at a smaller n and be scaled (§6).
The printed line is the checksum.

| kernel | what it exercises | unit | allocates in ours |
|---|---|---|---|
| `fib` | recursion, calls through the function table | one fib(20..23) | no |
| `loop` | int32 arithmetic: xorshift32, masks, adds | one step | no |
| `gcd` | `%`, a while loop, a call per pair | one gcd of two numbers below 10^6 | little (products past 2^31) |
| `collatz` | branches, `>>`, 3x+1, Smi range | one trajectory (starts 1..99999) | no |
| `primes` | trial division, `%`, nested loops | one odd number above 10^6 tested | no |
| `mandel` | double arithmetic | one row of 256 points, ≤ 50 iterations each | yes: HeapNumbers |
| `series` | double division and sums, number→string at the end | one term of three series | yes: HeapNumbers |
| `strbuild` | `+=` one character at a time (cons strings), `charCodeAt` | one 200-character string, hashed | yes: strings |
| `numstr` | number→string (integers and doubles), `parseInt`, `Number` | two numbers formatted and parsed | yes: strings |
| `closures` | closures making and calling closures, a context slot | two closures made and called | yes: closures, contexts |
| `trycatch` | try/catch/finally, `throw` of a number, an Error every 1024 | one guarded call | little |
| `strsearch` | `slice`, `indexOf`, `includes`, `startsWith`, `lastIndexOf` | one 4-character search in 4000 | little |
| `startup` | nothing: `console.log(N)` with N = 0 | — | — |

Each kernel has three sizes (in `tools/bench/js.ts`): **n**, the timed size, chosen so that full node takes about
0.3–2 s, or for the allocating kernels so that ours stays under about 600 MB (§3); **ign n**, about a thousandth of n,
so that the interpreter takes one to two seconds; and **check n**, a few units, for `bench.ts check` and the gate.

**Left out, and why** (they come back when they compile whole): anything on arrays or objects with shapes (a sieve,
n-body, Richards, DeltaBlue, JSON) until CTK-JS-004; anything with `Math` (`Math.sqrt`, `Math.imul`, spectral norm)
until CTK-JS-006 adds it; `toFixed` and the other Number.prototype formatters; regular expressions (CTK-JS-006).

## 5. The builds

All node builds are **node v22.23.5** (V8 12.4.254.21), the node whose bytecode apps/js compiles, found as captures
find it (`captureNode()`: `$CTK_JS_NODE`, the third-party directory's, `~/.cache/ctk-js`'s) and installed by
`installNode22` (apps/js/tools/node22.ts, pinned sha256) when missing. Never the machine's own node.

| build | what runs | V8 tiers |
|---|---|---|
| `node` | `node node-run.cjs P.js` | Ignition → Sparkplug → TurboFan (no Maglev in this build of node) |
| `node-sparkplug` | `node --max-opt=1 node-run.cjs P.js` | Ignition → Sparkplug: the fair comparison (non-speculating, calls builtins) |
| `node-jitless` | `node --jitless node-run.cjs P.js` | Ignition only |
| `ours` | `ctkc-wasi P.so program` | the whole program, compiled by our native backend (x86-64 or AArch64) |
| `ours-wasm` | `node wasm-run.mjs P.wasm` | the whole program as Wasm (mid's optimizer, then the Wasm emitter), on node 22.23.5's Wasm engine with its default tiering: Liftoff first, then TurboFan for hot functions (dynamic tiering) |
| `ign` | `node --conditions=ctk-source ign-run.ts P.listing P.js` | apps/js's ign interpreter, in node 22.23.5, at ign n |

`node --max-opt=2` is not a build: on this node it is `--max-opt=1` (§3). If a later node pin has Maglev, it is one
line in `js.ts`.

- `node-run.cjs` runs the program as the capture's driver does (`src/driver.cjs`): `vm.compileFunction(source, [])`
  called with an undefined receiver, so node runs exactly the bytecode we compile (top-level declarations as locals of
  the program's function), and an uncaught exception prints `uncaught <value>` as in the capture.
- `ours` is what `runWhole`'s native engine runs, without the test harness: `compileNative` (the native backend runs
  mid's optimizer) to a shared object, run by apps/c's `ctkc-wasi`.
- `ours-wasm` is `runWhole`'s Wasm path as a file: `optimizeMid` on a copy, `emitModule`, `encode`. *Changed after the
  first timed runs:* it ran with node's own WASI (`node:wasi`, preview1); pinned to one CPU, as timed runs are, node
  22.23.5 then crashed (SIGSEGV) in about a third of the runs of every module whose memory grows, on uu and bling
  alike (diary step 3: 6 of 16 runs; 0 of 16 with `--single-threaded-gc`). A whole program imports only `fd_write`,
  so the runner implements it in JavaScript (called a few times per run: nothing measurable), and the crash is gone (0
  of 16). V8's flags stay the defaults.
- The build step (`bench.ts build`) captures each kernel at each size it needs, compiles it whole and writes
  `<work>/js/<kernel>-<n>.{js,listing,stdout,wasm,so}`; the run (`--no-build` under timed.sh) only runs them.

## 6. What is timed

Each sample is **one process**, spawned and waited for: its **wall time** (spawn to exit) is the cell's sample, as for
the program workloads. Each runner but the native one also reports on standard error `run_ns`, the time **inside the
process** of the program alone:

- node builds: compiling and running the program (`vm.compileFunction` to its return), without node's bootstrap;
- `ours-wasm`: compiling, instantiating and running the module, without node's bootstrap;
- `ign`: the interpreter's run (`runMain`), without importing the toolkit and translating the listing;
- `ours`: no clock inside.

A build's **run time** of a kernel is its measure (the median of the in-process times, or natively of the wall times)
less the same measure of the build's `js/startup`, the empty program. Natively that removes process start, `dlopen`
and the image (about 3 ms); inside node it removes the first `console.log`, which under `--max-opt=1` and
`--jitless` costs about 11 ms against 5 ms under the default flags (node's code cache for its internal modules is
not used under other V8 flags, it seems; measured on the laptop with `bench.ts check`, 2026-12-09). *Refined while
building:* the first form subtracted the startup only natively.

The run times go into the cell's `detail.run_ns` (one per round). The Markdown report gets a JS section with three
tables: the wall-time medians (raw, what a user waits), the **run-time** medians (startup excluded), and the ratios of
run times to `node-sparkplug` and to `node`, with their geometric means. `ign`'s run time is scaled by n / ign n and
marked `*` (valid because each kernel is n repetitions of a fixed unit; strsearch's one-time 4000-character text is a
small constant that the scaling multiplies too).

Why both: startup is a property of the host (node's bootstrap, about 40–60 ms; the Wasm runner's, more), not of the
compiler, and the allocating kernels are short on node because of ours' arena (§3), so startup would otherwise be most
of node's number for them. Wall time stays the cell's sample so that every build is measured the same way and the
existing tables, `combine` and the noisy flag work unchanged.

**Correctness:** a capture writes node's own output at that size (`<kernel>-<n>.stdout`); every cell's output (the
`node` builds' included) must equal it in every round, or the cell fails. A cell's `n` is the size it ran at.

## 7. Where it plugs in

- `tools/bench/js.ts`: the kernels (name, n, ign n, check n), the builds, `buildJs` and `runJs`, and the JS section of
  the Markdown and the JS CSV. `tools/bench/js/`: the three runners.
- `bench.ts`: `--workloads js` (or `js/<kernel>`; `fib` alone stays the C kernel), `--builds` takes the JS builds;
  `kernels` remains the default, so the existing `bench` suite and runs are unchanged. A round runs the JS workloads
  after the C kernels and programs, kernel by kernel, build after build. `check` items are `<build>/js/<kernel>`.
- `results.ts`: the format is unchanged (`detail` already holds engine-specific numbers); the JS section and
  `report --js-csv FILE` (columns: workload, build, n, wall and run medians, min and max of run, startup, ratios to
  `node-sparkplug` and `node`, ok) come from js.ts.
- The gate: a suite `bench-js` (`bench.ts check --workloads js`, x64 and arm64, fetching node 22.23.5) gates the
  checksums from `checkpoint` on (*changed while building:* first named `bench/js`, which the `test` event's `bench`
  pattern also took; tools/gate's plan tests hold `test` to a quarter of `pr`'s demands, and at `test` apps/js's own
  tests already compile whole programs on every engine); tools/bench's own tests get unit tests of the JS options, items and rendering, and one end-to-end check
  of a kernel at check n on every build when node 22.23.5 is there.
- Timed runs: `tools/bench/uu.sh LABEL --workloads js --rounds 5` (uu, a gated `timing` request); on bling, CTK-012's
  protocol (copy, `~/ctk-arm64/.timing.lock`, load below 1.5, no GPU lock, `taskset -c 7` on an X925), through gated if
  it routes arm64 timing, else the ticket's script. Results under `tools/bench/out/results` and the ticket's
  `sources/`.

## 8. Alternatives considered

- **Time inside the program for every build.** Ours has no clock (no `clock_time_get` import); adding one for the
  benchmark changes the program. The native startup is about 3 ms, so wall less startup is as good there.
- **Startup as each kernel at n = 0.** A different capture: functions that never run get no bytecode, so the module
  differs; the empty program is simpler and the difference is below a millisecond.
- **Pass n at run time** (argv, environment). Compiled programs read neither; the capture would also run another
  program than the one timed. A constant per size and a capture per size is the honest form.
- **A larger arena for the benchmark** (raise `MAX_PAGES`). That would time a program the compiler does not produce;
  the arena is a real limit of today's compiler and is reported as such.
- **`node --max-opt=2`** as a build: identical to `--max-opt=1` on this node (§3).

## 9. Done when

- The kernels compile whole and every build prints node's output at check n (`bench.ts check --workloads js`), in the
  gate on x64 and arm64.
- One timed run on uu (5 rounds) and one on bling, results in the diary (tables: kernel × build, median wall and run
  times, ratios to `node-sparkplug` and `node`) and in the benchmark dashboard.
- tools/bench's README and tests cover the `js` workloads.

## 10. Open questions

1. Should `ours-wasm` also be timed with Liftoff only (`--liftoff-only`) or TurboFan only (`--no-liftoff`)? The
   default (dynamic tiering) is what a user gets; the others would show how much of Wasm's time is its tiers.
2. When CTK-JS-005's collector lands, the allocating kernels' n should grow to full node's 0.3–2 s, and the arena's
   page-fault cost (part of ours' time today) changes into collection cost.

## 11. Changes made while building: the JS workloads in a workspace of their own (2026-12-09)

*Supersedes §7's "Where it plugs in" and the `--workloads js` of tools/bench.* The user decided: "yes, move JS
wokloads into their own workspace." Why: with the JS workloads inside tools/bench, tools/bench depended on apps/js,
so every apps/js change reached the C kernels' `bench` check, and every change to the C side's compilers reached the
JS workloads through tools/bench as a whole. Each should reach only its own.

**The workspace:** `tools/bench-js`, package `@go-go-golems/ctk-bench-js` (private). It holds the JS workloads' code:

- `js.ts` (the kernels' sizes, the builds, `buildJs`, `runJs`, as before), `js/` (the three runners);
- `render.ts`: the JS section of the Markdown (wall times, run times, ratios) and the JS CSV, with `jsRunTime`;
- `bench.ts`: its own command line, the same shape as tools/bench's: `build`, `run`, `check` (`--list-items`),
  `report FILE.json… [--md] [--csv] [--js-csv]`, `list`; selection `--workloads LIST` (default all, `js/<kernel>` or
  `<kernel>`; `startup` comes with any), `--builds`, `--work` (default tools/bench-js/out), `--rounds`, `--label`,
  `--out`, `--no-build`. A run writes FILE.json, .md, .csv and .js.csv. Workload names stay `js/<kernel>` in the
  results (the format and the dashboard's CSV are unchanged); check items become `<build>/<kernel>` (`ours-wasm/fib`).
- `test/`: its tests (options, items, renderings, and fib on every build end to end).

It depends on tools/bench (`@go-go-golems/ctk-bench`) and apps/js. **tools/bench depends on neither apps/js nor
tools/bench-js** again.

**What tools/bench exports for it** (one place, no copies): `results.ts` (the format, `machineInfo`, `withSummary`,
`combine`, and the Markdown split into `renderHeader` and `renderTables`, so a runner can put its own tables under the
common header), `stats.ts`, and a new `runner.ts`: what a runner of rounds needs from the timing context (the clock
before each round and the interference of the other reserved CPUs, under tools/uu/timed.sh), the commit, a log, and
the writing of a run's files. `combine` concatenates the per-round detail keys a caller names (`run_ns` for the JS
cells) instead of knowing them. tools/bench keeps no JS code, option or rendering.

**Timed runs:** gated has exactly one timing family (`plan.ts` refuses more), so `bench/timed` runs either runner: its
script takes an optional first word, `bench-js`, which selects `tools/bench-js/bench.ts` instead of
`tools/bench/bench.ts` (the same `build`, then `run --no-build` under timed.sh); its workspaces are both. The
command: **`tools/bench-js/uu.sh LABEL [options…]`** (it calls `tools/bench/uu.sh LABEL bench-js …`, results back in
`tools/bench-js/out/results`). bling: the ticket's script with `tools/bench-js/bench.ts`.

**The gate:** `bench-js` runs `tools/bench-js/bench.ts check` (workspace tools/bench-js, still from `checkpoint` on);
`test/tools/bench-js` is its tests (fetching node 22.23.5); tools/bench's test suite is back to its four tests and no
fetch.

Alternatives: a plugin interface in tools/bench (`--plugin PATH`, workload kinds registered at run time) would keep one
command line, but tools/bench would load code it does not declare, and the gate's reach is by declared dependencies;
two runners that share their library are simpler. A second timing family is not possible without changing the gate.
