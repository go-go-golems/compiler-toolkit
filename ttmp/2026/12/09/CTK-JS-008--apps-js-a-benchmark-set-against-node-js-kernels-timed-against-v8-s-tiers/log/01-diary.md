---
Title: Diary
Ticket: CTK-JS-008
Status: active
Topics:
    - compiler
    - javascript
    - benchmarks
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-09T00:57:57.037532103-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

The building agent's diary for CTK-JS-008 (design-doc/01 is the contract). Steps are chronological. Laptop numbers in
this diary are for sizing only (the laptop takes no timings); results are uu's and bling's timed runs.

## Step 1: The brief, the reading, measurements for sizing, and the design

### Prompt Context

**The user's request (verbatim, as the coordinator's brief quotes it):**

> The user asked: "can we measure performance between node and our compiled version ?" I proposed this plan, and the user said "ok":
> > A benchmark set of JS kernels, each printing a checksum (node's output is the correctness check); a `js` workload type in `tools/bench` with builds: `node --jitless` (Ignition only), `node --max-opt=1` (up to Sparkplug, V8's baseline compiler — the fair comparison, since ours speculates nothing and calls builtins), `node --max-opt=2` (up to Maglev), `node` (full, TurboFan), ours native (whole program), ours Wasm, and the ign interpreter only as the floor; one timed run on uu and one on bling (AArch64); results in the diary and the benchmark dashboard artifact. Kernels limited to what compiles whole today (numbers, strings, closures, exceptions — no arrays or objects until CTK-JS-004), growing later.
> Timing is approved for this ticket (it was not for the feature tickets, and still isn't for them).

**The coordinator's brief (summary):** worktree js-008, branch `ctk-js-008/bench` at baa5b07 (CTK-JS-003's head);
design doc before code; 8–12 kernels at ~0.5–2 s on full node with a tiny n for checks; decide what is timed
(startup); verify the V8 flags on node 22.23.5 (the node we capture with, not the laptop's node 24); a `js` workload
kind in tools/bench (README and tests in the same commit); timed runs only on uu (`tools/bench/uu.sh`) and bling (its
protocol), 5+ rounds, waited for in the foreground; results tables with ratios to `node --max-opt=1` and full node;
the dashboard artifact 17c01e0e… if the artifact tools are there; gates `test --base baa5b07` while working,
`checkpoint --base baa5b07` at the end; commits pushed, no PR.

### What I did

- Read AGENTS.md, tools/bench (README, bench.ts, kernels.ts, programs.ts, results.ts, stats.ts, uu.sh, its test),
  tools/uu/README.md, `.gate.d/50-campaigns.ts` (the timing family), `01-hosts.ts`, `35-suites-bench.ts`, apps/js's
  README, `src/{whole,engines,capture,cli,runtime}.ts`, `src/driver.cjs`, CTK-JS-003's design-doc/01 §5.9 and §13 and
  its coverage script, and CTK-015's `scripts/24-bling-bench-detached.sh` (CTK-012's bling protocol).
- Ran CTK-JS-003's coverage script on this tree: `19 programs compile whole; functions compiled 195, refused 45`,
  refused by `new_array 24, array_literal 4, to_object 4, argv 4, array_from 3, clone_object 2, regexp 2, instance_of
  1, define_own_keyed 1`.
- Checked V8's flags on node 22.23.5 (`~/.cache/ctk-js/node-v22.23.5-linux-x64/bin/node --v8-options`): `--max-opt`
  exists (0 ignition, 1 sparkplug, 2 maglev, 3 turbofan), `--maglev` defaults to off, and
  `node -p process.config.variables.v8_enable_maglev` prints `0`. A hot loop under `--trace-opt` shows only `target
  TURBOFAN` (with and without `--maglev`) and nothing at all under `--max-opt=2` or `--max-opt=2 --maglev`. So this
  node has no Maglev, and `--max-opt=2` = `--max-opt=1`: that build is left out (design §3, §5). (`--jitless` prints
  `Warning: disabling flag --expose_wasm due to conflicting flags`.)
- Drafted kernels in the scratchpad, compiled each whole through `capture` → `importProgram` → `translate` →
  `compileWhole`, emitted Wasm and a native `.so`, and ran them: all compiled with 0 refusals and printed node's
  output, except a `series` kernel using `toFixed`, which printed `uncaught TypeError: undefined is not a function`
  natively and in Wasm (no `Number.prototype.toFixed`); it now prints its sums by number→string.
- A first `collatz` over starts up to 10^6 never finished on node: trajectories pass 2^31, and `x >> 1` on such a
  double wraps. I killed it (`pkill -f "k/t.js"`, on the laptop: my own process) and limited the starts to 1..99999,
  whose trajectories stay below 2^31.
- Sized the kernels (laptop, `/usr/bin/time`): ours' maximum RSS grows with what a kernel allocates, since there is no
  collector (mandel 659 MB for 1000 rows; series 110 MB per 10^6 terms; closures 181 MB per 10^6; strbuild 52 MB per
  3000; numstr 33 MB per 3·10^5); the integer kernels stay at 2 MB. The ign interpreter, timed inside its process
  (`tools/bench/js/ign-run.ts`), runs fib's unit in 0.24 s and loop's in 6.5 µs: about 300–1400× full node.
- Running ign on `fib` at n = 1000 through `npm run js -- run` would have taken about 4 minutes; I stopped it
  (`pkill -f "out/fib-1000.js"`, laptop).
- Wrote design-doc/01 (kernels, builds, what is timed and why, where it plugs in, alternatives) and the ticket index.

### Why

- The arena (no collector until CTK-JS-005) bounds the allocating kernels' n, so node's time for them is short; that
  is why the in-process run time (startup excluded) is reported beside the wall time (design §6).
- Each kernel is n repetitions of a fixed unit, so ign can run at a thousandth of n and be scaled.

### What warrants a second pair of eyes

- Whether `vm.compileFunction` in `node-run.cjs` (as the capture's driver runs programs) is the right way to run the
  node builds: it is what makes node run the bytecode we compile, but it is not `node file.js`.

## Step 2: The JS workloads in tools/bench, the gate, the merge of main

### What I did

- `apps/js/bench/`: the twelve kernels of design §4 and `startup.js` (commit 876b65c).
- `tools/bench/js.ts`: the kernels' sizes (n, ign n, check n), the six builds, `buildJs` (a capture per size, then
  `compileWhole` once per size, the Wasm module after `optimizeMid`, the shared object by `compileNative`; always
  rebuilt), `runJs` (one process, its wall time by `process.hrtime`, the runner's `run_ns` from standard error).
  `tools/bench/js/`: `node-run.cjs` (as `src/driver.cjs` runs a program), `wasm-run.mjs` (node:wasi), `ign-run.ts`.
  apps/c's native runner (`@go-go-golems/ctk-c/run/native`: `buildWasiHost`, `compileNative`) is imported only in
  js.ts, so CTK-JS-009's move of it to apps/wasm is a one-line change there.
- `bench.ts`: `--workloads js` / `js/<kernel>` (the startup program comes with any), `jsBuilds`, the check items
  `<build>/js/<kernel>`, the JS cells in each round after the programs, `report --js-csv`, `FILE.js.csv` beside a run's
  results. The `GATED_ITEMS` filter now compares the part after the build (`ours/js/fib` would otherwise have matched
  the C kernel `fib`, which the old `endsWith('/fib')` test did).
- `results.ts`: JS cells only in a JS section (wall times; run times; ratios to `node-sparkplug` and `node` with
  geometric means), `jsRunTime`, `renderJsCsv`, and `combine` concatenating `detail.run_ns`.
- A first `bench.ts check --workloads js` (laptop): `check: 78 of 78 cells equal clang's results (13 workloads × 6
  builds)` (the message now says "their expected results (clang's; node's output for js)"). It showed the empty
  program's in-process time at about 5 ms on full node but about 11 ms under `--max-opt=1` and `--jitless`; so a run
  time is now each build's own measure less its own `js/startup` (design §6, refined there before the commit).
- One edit of results.ts deleted `renderCsv` by accident (my replacement ran to the end of the file); `tsc` caught it
  (`error TS2724: '"./results.ts"' has no exported member named 'renderCsv'`) and I restored it from HEAD.
- A laptop look at fib and mandel, 2 rounds (not a timing: the laptop was at load 8): fib's run time ours 1950 ms
  against node-sparkplug 2444 ms and node 735 ms; mandel's ours 1060 ms against 367 and 25 ms.
- Tests (tools/bench 4 → 7): the JS options and items, the JS renderings on made-up cells (run times less startups, the
  interpreter scaled, ratios, the CSV, `combine`), and `check --workloads js/fib` end to end on all six builds (skipped
  without node 22.23.5).
- The gate: `.gate.d/35-suites-bench.ts` gains `bench/js` (x64, arm64; 13 per build); tools/bench's suite expects 7
  and fetches `node-22.23.5`. I tried `fetch` on the timing family too: `gate: 50-campaigns.ts: timing bench/timed:
  unknown key \`fetch\``; reverted (the build step installs node 22 itself when it is missing, pinned).
- `npm run gate -- plan timing --arch arm64` plans an arm64 demand, but bling has no `timing` resource and the family's
  script is uu's (`tools/uu/timed.sh`, `~/ctk-uu/results`): bling's run uses `scripts/01-bling-bench-detached.sh`,
  CTK-015's script 24 with `--work` in the results directory, the JS CSV fetched, and node 22's Maglev flag recorded.
- **Gate r2448** (`npm run gate -- test --base baa5b07`, tree 8938988525410872): **PASS** after 8:41, 524 items:
  apps/js 301/301 on x64 and arm64, tools/bench 7, ladder/js interp 7 on both, `bench` 13 per build on both,
  `bench/js` `node 13, node-sparkplug 13, node-jitless 13, ours 13, ours-wasm 13, ign 13` on x64 (uu) and arm64
  (bling), and the type-checks.
- A first wait loop I set up used `pgrep -f "gate -- test …"` in its own condition, which matches itself; I stopped
  it and waited with `npm run gate -- wait r2448` instead.
- **Merged origin/main (71681a1, PR #46 merged)** at the coordinator's request (merge 290e45e, no conflicts): #46's
  review fixes in the runtime, `corpus/coercions.js`, apps/js expecting 306 tests, tools/gate's frozen scenarios. After
  it: `check: 78 of 78 cells equal their expected results` locally. Gates from now on use `--base 71681a1`.

### Commits

- f06e423 the ticket, design-doc/01, diary step 1
- 876b65c tools/bench: JS workloads (apps/js/bench, js.ts, runners, results, tests, README, .gate.d)
- 9496845 the bling protocol script
- 290e45e merge of origin/main

## Step 3: The first timed runs, and node:wasi crashing on one CPU

### What I did

- **uu, request r2471**: `tools/bench/uu.sh ctk-js-008-uu-1 --workloads js --rounds 5` (commit 290e45e), timed job
  j2472 on CPU 15 at 3790–3794 MHz, other reserved CPUs at most 1.4 % busy, 468 s; the gate's other work rose to 12
  cores during it (`at its end 12 cores of other work (j2477 test/apps/js; …)`), outside CPU 15's group. Exit 1.
- **bling**: `scripts/01-bling-bench-detached.sh start . js-008 ctk-js-008-bling-1 --workloads js --rounds 5`; the
  state file: `node22 v22.23.5, v8_enable_maglev=0; runner node v26.8.1`, CPU 7 (X925) at 3.9 GHz, governor
  performance, GPU lock free, load 0.47 before. Exit 1. (So node 22.23.5 has no Maglev on AArch64 either.)
- Both: `**6 cell(s) failed**: js/gcd ours-wasm host (exit SIGSEGV); js/mandel …; js/series …; js/strbuild …;
  js/numstr …; js/closures ours-wasm host (exit SIGSEGV)`: the six kernels whose memory grows. Intermittent: on bling
  series' Wasm cell passed rounds 1 and 2 and crashed in round 3.
- Reproduced on bling (on the A725 build cores, untimed), mandel at n = 900 under `node wasm-run.mjs`:
  - on four cores (`taskset -c 0-3`): 0 crashes in 72 runs across the default, `--liftoff-only`, `--no-liftoff`,
    `--no-wasm-tier-up`, `--single-threaded`, and node 26 (`0 0 0 …`);
  - on one core (`taskset -c 2`, 16 runs each): `none: 6 of 16 crashed`, `--single-threaded: 0 of 16`,
    `--single-threaded-gc: 0 of 16`, `--liftoff-only: 6 of 16`, `--no-liftoff: 13 of 16`, `--no-wasm-tier-up: 3 of 16`;
  - on one core with a runner whose `fd_write` is JavaScript instead of `node:wasi`: `own fd_write: 0 of 16 crashed`.
  So a race between node's C++ WASI and V8's concurrent GC after `memory.grow` (my reading of the evidence, not
  proven at the source): it needs one CPU, a growing memory and node:wasi, and goes away without any of them.
- The fix (commit d52fd32): `wasm-run.mjs` implements the one import a whole program has, `fd_write`, in JavaScript;
  V8's flags stay the defaults. Design §5 records the change. `check --builds ours-wasm` 13 of 13 locally; tests 7.
- The first runs' results stay in `sources/run1-wasi-crash/` (their other cells are valid but are superseded by the
  second runs on one commit).
- The benchmark dashboard: `get_artifact` and `list_files` on slug 17c01e0e-7fdd-41dc-bd3d-2604ae7c11d9 (and on its
  claude.ai link) answer `not found` from this session's artifact tools, and `list_artifacts` does not list it, so I
  cannot add the CSV; the JS CSVs are in `sources/` for the coordinator.

## Step 4: The second timed runs: results

### What ran

- **uu, request r2516** (timed job j2517): `tools/bench/uu.sh ctk-js-008-uu-2 --workloads js --rounds 5`, commit
  d52fd32; tools/uu/timed.sh on CPU 15, clock 3790–3796 MHz, the group's other CPUs at most 0.6 % busy; 516 s; every
  cell's result equal to node's output. The gate's other work (realworld jobs, 4 to 9 cores) ran outside CPU 15's group.
- **bling** (`scripts/01-bling-bench-detached.sh start . js-008 ctk-js-008-bling-2 --workloads js --rounds 5`, commit
  d52fd32): CPU 7 (Cortex-X925) at 3.9 GHz, governor performance, GPU lock free, load 0.66 before and 1.60 after;
  every cell correct. bling's report says "not a timed run" because that line looks for tools/uu/timed.sh; the bling
  protocol (lock, load, `taskset -c 7`) is in its state file.
- node 22.23.5 everywhere (`v8_enable_maglev=0` on AArch64 too). 5 rounds; each cell's median, min and max are in
  `sources/ctk-js-008-{uu,bling}-2.js.csv` (wall and inside-the-process times) and the JSON; both machines in one file:
  `sources/ctk-js-008-js.csv`.

### uu (AMD Ryzen 9 3950X, x86-64): run time, median ms


| workload | node | node-sparkplug | node-jitless | ours | ours-wasm | ign |
|---|---:|---:|---:|---:|---:|---:|
| js/fib | 338 | 1407 | 4157 | 1132 | 934 | 421491* |
| js/loop | 450 | 3034 | 4732 | 2593 | 4874 | 491796* |
| js/gcd | 543 | 772 | 1155 | 545 | 649 | 91238* |
| js/collatz | 245 | 1552 | 2862 | 1482 | 1249 | 314636* |
| js/primes | 1005 | 2145 | 5015 | 2048 | 1186 | 652303* |
| js/mandel | 17.5 | 220 | 327 | 733 | 2350 | 28495* |
| js/series | 24.4 | 264 | 422 | 750 | 2590 | 30966* |
| js/strbuild | 89.6 | 631 | 813 | 1078 | 2532 | 57823* |
| js/numstr | 770 | 2650 | 3382 | 3582 | 3304 | 182944* |
| js/closures | 41.2 | 355 | 673 | 598 | 1886 | 82845* |
| js/trycatch | 1767 | 1081 | 1073 | 172 | 202 | 55903* |
| js/strsearch | 276 | 285 | 288 | 1478 | 973 | 3385* |

### uu: run time relative to node-sparkplug (node --max-opt=1)


| workload | node | node-jitless | ours | ours-wasm | ign |
|---|---:|---:|---:|---:|---:|
| js/fib | 0.24 | 2.95 | 0.80 | 0.66 | 299.50 |
| js/loop | 0.15 | 1.56 | 0.85 | 1.61 | 162.08 |
| js/gcd | 0.70 | 1.50 | 0.71 | 0.84 | 118.21 |
| js/collatz | 0.16 | 1.84 | 0.96 | 0.80 | 202.76 |
| js/primes | 0.47 | 2.34 | 0.95 | 0.55 | 304.06 |
| js/mandel | 0.08 | 1.48 | 3.32 | 10.66 | 129.24 |
| js/series | 0.09 | 1.60 | 2.84 | 9.80 | 117.19 |
| js/strbuild | 0.14 | 1.29 | 1.71 | 4.01 | 91.61 |
| js/numstr | 0.29 | 1.28 | 1.35 | 1.25 | 69.03 |
| js/closures | 0.12 | 1.89 | 1.68 | 5.31 | 233.19 |
| js/trycatch | 1.63 | 0.99 | 0.16 | 0.19 | 51.69 |
| js/strsearch | 0.97 | 1.01 | 5.19 | 3.42 | 11.89 |
| **geometric mean** | **0.262** | **1.567** | **1.241** | **1.727** | **114.074** |

### uu: run time relative to node (all tiers)

| workload | node-sparkplug | node-jitless | ours | ours-wasm | ign |
|---|---:|---:|---:|---:|---:|
| js/fib | 4.17 | 12.31 | 3.35 | 2.77 | 1248.44 |
| js/loop | 6.74 | 10.51 | 5.76 | 10.83 | 1092.26 |
| js/gcd | 1.42 | 2.13 | 1.00 | 1.20 | 168.09 |
| js/collatz | 6.33 | 11.67 | 6.04 | 5.09 | 1282.57 |
| js/primes | 2.13 | 4.99 | 2.04 | 1.18 | 649.07 |
| js/mandel | 12.63 | 18.70 | 41.98 | 134.61 | 1632.01 |
| js/series | 10.81 | 17.26 | 30.70 | 106.00 | 1267.14 |
| js/strbuild | 7.04 | 9.07 | 12.03 | 28.25 | 645.02 |
| js/numstr | 3.44 | 4.39 | 4.65 | 4.29 | 237.59 |
| js/closures | 8.63 | 16.34 | 14.51 | 45.80 | 2011.87 |
| js/trycatch | 0.61 | 0.61 | 0.10 | 0.11 | 31.64 |
| js/strsearch | 1.03 | 1.04 | 5.35 | 3.52 | 12.26 |
| **geometric mean** | **3.822** | **5.991** | **4.744** | **6.602** | **435.993** |

### bling (NVIDIA GB10, Cortex-X925, AArch64): run time, median ms


| workload | node | node-sparkplug | node-jitless | ours | ours-wasm | ign |
|---|---:|---:|---:|---:|---:|---:|
| js/fib | 292 | 685 | 1885 | 710 | 876 | 208793* |
| js/loop | 294 | 1236 | 2491 | 1975 | 2093 | 248389* |
| js/gcd | 370 | 506 | 597 | 354 | 406 | 47348* |
| js/collatz | 110 | 699 | 1391 | 751 | 717 | 153579* |
| js/primes | 382 | 983 | 2436 | 1117 | 552 | 329881* |
| js/mandel | 11.7 | 92.0 | 169 | 400 | 966 | 15389* |
| js/series | 7.63 | 96.2 | 179 | 367 | 1088 | 14954* |
| js/strbuild | 48.6 | 214 | 359 | 524 | 1198 | 32952* |
| js/numstr | 289 | 873 | 1416 | 1560 | 1628 | 88326* |
| js/closures | 24.1 | 162 | 381 | 270 | 853 | 41623* |
| js/trycatch | 781 | 454 | 441 | 81.6 | 99.8 | 29992* |
| js/strsearch | 324 | 327 | 332 | 597 | 603 | 2084* |

### bling: run time relative to node-sparkplug


| workload | node | node-jitless | ours | ours-wasm | ign |
|---|---:|---:|---:|---:|---:|
| js/fib | 0.43 | 2.75 | 1.04 | 1.28 | 304.99 |
| js/loop | 0.24 | 2.02 | 1.60 | 1.69 | 201.02 |
| js/gcd | 0.73 | 1.18 | 0.70 | 0.80 | 93.65 |
| js/collatz | 0.16 | 1.99 | 1.07 | 1.02 | 219.59 |
| js/primes | 0.39 | 2.48 | 1.14 | 0.56 | 335.60 |
| js/mandel | 0.13 | 1.84 | 4.35 | 10.50 | 167.21 |
| js/series | 0.08 | 1.86 | 3.81 | 11.32 | 155.48 |
| js/strbuild | 0.23 | 1.68 | 2.45 | 5.59 | 153.86 |
| js/numstr | 0.33 | 1.62 | 1.79 | 1.86 | 101.15 |
| js/closures | 0.15 | 2.36 | 1.67 | 5.28 | 257.34 |
| js/trycatch | 1.72 | 0.97 | 0.18 | 0.22 | 66.02 |
| js/strsearch | 0.99 | 1.01 | 1.82 | 1.84 | 6.36 |
| **geometric mean** | **0.313** | **1.726** | **1.399** | **1.928** | **127.533** |

### bling: run time relative to node

| workload | node-sparkplug | node-jitless | ours | ours-wasm | ign |
|---|---:|---:|---:|---:|---:|
| js/fib | 2.34 | 6.45 | 2.43 | 3.00 | 714.38 |
| js/loop | 4.20 | 8.46 | 6.71 | 7.11 | 843.89 |
| js/gcd | 1.37 | 1.61 | 0.96 | 1.10 | 127.91 |
| js/collatz | 6.36 | 12.65 | 6.83 | 6.52 | 1397.03 |
| js/primes | 2.58 | 6.38 | 2.93 | 1.44 | 864.27 |
| js/mandel | 7.87 | 14.47 | 34.20 | 82.57 | 1315.24 |
| js/series | 12.60 | 23.43 | 48.06 | 142.60 | 1959.18 |
| js/strbuild | 4.41 | 7.39 | 10.79 | 24.64 | 677.97 |
| js/numstr | 3.02 | 4.89 | 5.39 | 5.63 | 305.20 |
| js/closures | 6.71 | 15.82 | 11.20 | 35.42 | 1727.42 |
| js/trycatch | 0.58 | 0.56 | 0.10 | 0.13 | 38.38 |
| js/strsearch | 1.01 | 1.02 | 1.84 | 1.86 | 6.43 |
| **geometric mean** | **3.198** | **5.518** | **4.474** | **6.167** | **407.836** |

### Startup (js/startup, wall time median ms)

| machine | node | node-sparkplug | node-jitless | ours | ours-wasm | ign |
|---|---:|---:|---:|---:|---:|---:|
| uu | 29.7~ | 35.5 | 35.2~ | 2.98~ | 33.6 | 573 |
| bling | 17.1 | 19.4 | 19.1 | 2.01 | 18.6~ | 383 |

(Wall times, with startup, are the first table of each `.md` in `sources/`.)

### What the numbers say

- **Against V8's baseline tier, ours is close.** Geometric means of the run time relative to `node --max-opt=1`:
  ours native **1.24** on uu and **1.40** on bling; ours Wasm 1.73 and 1.93; `--jitless` 1.57 and 1.73; full node
  0.26 and 0.31. On the integer and call kernels (fib, loop, gcd, collatz, primes) ours native is 0.70–0.96× Sparkplug
  on uu (0.70–1.60× on bling, where loop is 1.60×). That is the comparison the plan called fair: ours speculates
  nothing and calls a builtin for every generic operation, as Sparkplug calls V8's builtins (though V8's have Smi
  fast paths inline and feedback behind them).
- **Against full node (TurboFan), ours is 4.7× (uu) and 4.5× (bling) slower** in geometric mean, from 1.0× (gcd, whose
  products pass 2^31, so node computes in doubles there too, probably) to 42× (mandel). TurboFan speculates on the types it has seen and
  keeps int32s and doubles unboxed in registers; ours keeps every value tagged and every `+`, `*`, `<` is a call of an
  rtq builtin through the uniform convention.
- **The allocating kernels are where ours loses most** (mandel 3.3×, series 2.8×, strbuild 1.7×, closures 1.7×
  Sparkplug on uu; 12–42× full node). Every double result that is not a Smi is a new 16-byte HeapNumber; there is no
  unboxing, no escape analysis, and no collector, so the heap is an arena that grows by `memory.grow` and every new
  page is a page fault (mandel's 900 rows touch about 600 MB). TurboFan runs mandel in 17.5 ms with no allocation in
  the loop at all. These kernels' n is bounded by the arena (design §3), so node's times for them are short (8–90 ms).
- **Where ours wins: exceptions.** trycatch: ours 172 ms, Sparkplug 1081, full node 1767 (uu): 6× faster than
  Sparkplug and 10× faster than full node. A throw in ours returns the `exception` root to the caller, which branches
  to its handler; in V8 a throw goes through the runtime, unwinds the stack by its handler tables, and every 1024th
  unit builds a RangeError whose stack trace is captured. Full node is slower than Sparkplug here (1.63×): TurboFan's
  code for this function deoptimizes or is not used around the throw (not investigated).
- **Where ours loses on builtins: strings.** strsearch 5.2× Sparkplug on uu (1.8× on bling): `indexOf`, `includes`,
  `lastIndexOf` are simple loops in rtq (strmethods.rtq) against V8's optimized string search; node's three tiers are
  equal here (285 ms) because the time is all in V8's builtins. numstr (number↔string) is 1.35× Sparkplug.
- **Our Wasm on V8 against our native backend, the same module:** V8's Wasm compiler (Liftoff, then TurboFan) beats
  our native backend on fib (934 vs 1132 ms), collatz (1249 vs 1482) and primes (1186 vs 2048) on uu: a code-quality
  gap of our backend on call-heavy and `%`-heavy code, worth a look with the backend's tools. Ours wins on loop (2593
  vs 4874). On the allocating kernels our Wasm is 2.5–3.5× slower than our native code (mandel 2350 vs 733 ms):
  something in V8's handling of a memory that grows 1 MiB at a time (`memory.grow` per 16 pages, each a runtime call
  that also updates the instance) is a guess I have not checked.
- **Startup:** ours natively about 3 ms (uu) and 2 ms (bling), node 22 about 30 ms and 17–19 ms, the Wasm runner
  34 ms and 19 ms (node's bootstrap; compiling the ~110 KB module is part of the run time), the ign interpreter
  0.57 s and 0.38 s (importing the toolkit, translating).
- **The floor:** the ign interpreter, scaled from its n (about a thousandth), is 114× (uu) and 128× (bling) Sparkplug,
  about 430× full node.
- **A caveat on node's side:** every build runs pinned to one CPU (the timing protocol). node's background threads
  (TurboFan's concurrent compilation, the concurrent GC) then share the core with the main thread, which costs full
  node a little that it would not pay on an idle multicore machine; ours and `--jitless` have little or nothing in the
  background.
- uu's first run (r2471, commit 290e45e) and its second (r2516, d52fd32) agree within about 1 % on every cell that
  both have (e.g. fib ours 1131 / 1132 ms, node-sparkplug 1411 / 1407 ms).

### The dashboard

Not updated: the artifact tools of this session answer `not found` for slug 17c01e0e-7fdd-41dc-bd3d-2604ae7c11d9.
The CSV for it is `sources/ctk-js-008-js.csv` (156 rows: uu and bling, every cell; columns `host, arch, workload,
build, n, wall_ms, wall_min_ms, wall_max_ms, inside_ms, run_ms, run_scaled, startup_wall_ms,
run_ratio_to_node_sparkplug, run_ratio_to_node, noisy, ok`).

### What to add as CTK-JS-004..006 land

- CTK-JS-004 (arrays, objects with shapes): a sieve, n-body with objects, Richards, DeltaBlue, JSON round trips.
- CTK-JS-005 (the collector): grow the allocating kernels' n to 0.3–2 s of full node; the arena's page faults become
  collection costs.
- CTK-JS-006 (Math, regular expressions, the Number formatters): spectral norm and other `Math.sqrt`/`Math.imul`
  kernels, `toFixed`, a regexp kernel.
- When a node pin has Maglev, a `node-maglev` build (`--max-opt=2`) is one line in js.ts.

### The coordinator's notes during this step

- PR #47 (CTK-JS-009, branch ctk-js-009/wasi-runners) moves apps/c's WASI host and runners to apps/wasm: when main has
  it and I merge main, js.ts's one import `@go-go-golems/ctk-c/run/native` becomes `@go-go-golems/ctk-wasm/run/native`.
  Not merged here (the coordinator says when).

## Step 5: The checkpoint, tools/gate's plan tests, and `bench-js`

### What I did

- `npm run gate -- checkpoint --base 71681a1 --detach`: **r2557**, 525 items. It failed in `test/tools/gate` on uu:
  `12 failed (241 passed, 5 skipped)`, e.g. `actual: [ 'test/apps/js', 'typecheck/apps/js', 'ladder/js', 'bench/js' ],
  expected: [ 'test/apps/js', 'typecheck/apps/js', 'ladder/js' ]`. (r2448 had not run tools/gate's tests: before the
  merge of main, my change did not reach them.) I cancelled r2557 once the cause was known.
- Locally, with main's `.gate.d/10-suites-packages.ts`, `35-suites-bench.ts`, tools/bench's `package.json` and the
  lock file, tools/gate's tests all pass; with mine, 12 fail: plan.test.ts's expected plans of past pull requests
  (every plan with `bench` now also had `bench/js`), same-plans.test.ts's snapshot comparison (the families of
  tools/bench's workspace now read apps/js and its tests fetch node 22.23.5; `bench/js` is a new family), and
  `phase 4c's agents: … test and checkpoint take a fraction`: inline-a64's `test` picked 11 demands against `pr`'s 42,
  over the quarter it allows.
- Decision: the JS check does not run at `test`. Take patterns match a prefix up to a slash, so `bench` at `test`
  took `bench/js` too; the suite is now **`bench-js`**, and `.gate.d/90-events.ts`'s `checkpoint` row takes it
  (`reached`, required); `pr` takes what it reaches. At `test`, apps/js's own tests already compile whole programs on
  every engine. Design §7 records it.
- tools/gate's tests: plan.test.ts's checkpoint and pr expectations gain `bench-js`; same-plans.test.ts names a
  difference 8 (tools/bench's families read apps/js and fetch node 22.23.5; `bench-js` is added, as CTK-038's families
  were) and normalizes it. `node --test test/*.test.ts` in tools/gate: `pass 258`, `fail 0`.
- A side effect to know: tools/bench now depends on apps/js (package.json), so a change to apps/js reaches tools/bench's
  suites: the C kernels' `bench` check (1.6 min on each architecture) runs at `test` for an apps/js change, which it
  did not before. bench.ts imports js.ts, so the dependency is real.
- **Checkpoint r2637** (`npm run gate -- checkpoint --base 71681a1`, HEAD daeaff1, tree fbf5715def6aa560): **PASS**
  after 21:47, 525 items (159 run, 366 already proven): apps/js 306/306 on x64 and arm64, tools/bench 7, tools/gate
  253 (5 skipped), ladder/js 7 on both, `bench` 13 per build on both, `bench-js` `node 13, node-sparkplug 13,
  node-jitless 13, ours 13, ours-wasm 13, ign 13` on x64 (uu) and arm64 (bling), and every other reached workspace.

### Commits

- 876b65c, 9496845, 290e45e (merge of main), d52fd32 (the Wasm runner's fd_write), 6b84a67 (results), daeaff1
  (bench-js and tools/gate's tests), and this diary entry.

## Step 6: Main merged again; the JS workloads to a workspace of their own

### Prompt Context

**The coordinator (verbatim, the user's decision quoted in it):** "The user decided: "yes, move JS wokloads into their
own workspace." Please do this on ctk-js-008/bench, then bring it to a passing checkpoint (I open the PR and run `pr`):
1. Merge origin/main first … 2. Move the JS workloads into a new workspace … It depends on tools/bench … and on apps/js;
tools/bench must no longer depend on apps/js … Replace directly: no shims, no re-exports left behind. 3. The gate: the
`bench-js` suite moves to the new workspace … update tools/gate's recorded plans/same-plans for the new reach … Show in
the diary `npm run gate -- plan test` for an apps/js-only change (no `bench`) and for a tools/bench-only change (no
apps/js suites). 4. Re-run `check --workloads js` (78 of 78) and `npm run gate -- checkpoint --base <main>` … No new
timed runs needed."

### What I did

- `git merge origin/main` (b50fa0a: PR #47, CTK-JS-009, the WASI host and runners in apps/wasm; PR #48, CTK-JS-006, the
  regex engine): conflicts only in `tools/gate/test/plan.test.ts` and `same-plans.test.ts`, where main added
  CTK-JS-009's difference 8. I took main's versions in the merge (2b0b380) and redo my changes to them in the move,
  whose reach changes them again. Gates from now on use `--base b50fa0a`.
- design-doc/01 §11: the workspace `tools/bench-js`, what tools/bench exports for it (`runner.ts`, the header/tables
  split, `combine`'s per-round keys), timed runs through the one timing family with a `bench-js` first word, the gate.
- The move (4aada91): `git mv tools/bench/js.ts tools/bench/js tools/bench-js/`; tools/bench's bench.ts, results.ts,
  package.json, README and tests checked out from b50fa0a (main, without JS), then: `runner.ts` taken out of bench.ts
  (`startRound` → `Round`, `timing()`, `commit()`, `log`, `resultsFile`, `writeResults`), results.ts's
  `renderMarkdown` split into `renderHeader` + `renderTables` (`markdownTable`, `fmtValue` exported), `combine(all,
  { perRound })` joins the detail keys a caller names; package exports `./results`, `./stats`, `./runner`. tools/bench's
  tests: 4 of 4. New: tools/bench-js's `bench.ts` (own command line), `render.ts` (moved JS rendering), `uu.sh`,
  `package.json` (deps ctk-backend, ctk-bench, ctk-js, ctk-mid, ctk-wasm), tsconfig, README, tests (3 of 3). js.ts:
  `@go-go-golems/ctk-c/run/native` → `@go-go-golems/ctk-wasm/run/native`. Root workspaces + `tools/bench-js`;
  `npm install`.
- `node --conditions=ctk-source --stack-size=4000 tools/bench-js/bench.ts check`:
  `check: 78 of 78 cells print node's output (13 workloads × 6 builds)`. `bench.ts report
  tools/bench/out/results/ctk-js-008-uu-2.json --js-csv …`: geometric means vs node-sparkplug unchanged (0.262, 1.567,
  1.241, 1.727, 114.074) and the JS CSV identical (sorted diff) to `sources/ctk-js-008-uu-2.js.csv`.
- The gate (6509f76): test/tools/bench back to at(4), no fetch; test/tools/bench-js at(3) with node-22.23.5;
  bench-js runs `tools/bench-js/bench.ts check` on workspace tools/bench-js; the timing family's script takes a
  first word `bench-js` (one timing family only: `plan.ts` "a timed run needs one timing family"), workspaces both.
- tools/gate's tests then failed 12 (`node --test test/*.test.ts`: pass 246, fail 12): the recorded plans of #21–#27
  lacked `tc:tools/bench-js` (test) and `bench-js t:tools/bench-js` (checkpoint), same-plans saw the new families, and
  phase 4c's bound (`test picks <= pr / 4`) failed for inline-a64: 11 picks against pr's 43. I updated the expected
  strings by a script that refuses any change but those added tokens; the bound now counts test's picks without the
  type-checks (one 12-second job per reached workspace, which pr does not run); same-plans' difference 9. Then
  `npm test` in tools/gate: pass 258, fail 0.
- The ticket's bling script runs `tools/bench-js/bench.ts`.

### The reach (`npm run gate -- plan`)

An apps/js-only change, `plan test --changed apps/js/src/whole.ts` (no `bench`):

```
  changed: apps/js
  request 1: test worktree: 5 demands, 5 items, about 33 core-minutes; expected about 4 min on idle hosts (configured times)
    why: the tests of the workspaces it changed, checks off and on
    required    test/apps/js                            x64        1 item    4.0 min on 4  39317c839437feaa?
    required    test/apps/js                            arm64      1 item    4.0 min on 4  e61b73ced1c6fb7c?
    why: the type-check of every workspace the change reaches
    required    typecheck/tools/bench-js                x64        1 item       12 s on 1  dde94341779b4261?
    why: apps/js's package ladder (the measure of its progress): real npm packages against node, interpreted and compiled whole
    required    ladder/js                               x64        1 item       18 s on 1  180e4543a2c1967a?
    required    ladder/js                               arm64      1 item       18 s on 1  f3d6f4fb5d9f6529?
```

A tools/bench-only change, `plan test --changed tools/bench/results.ts` (no apps/js suite):

```
  changed: tools/bench
  request 1: test worktree: 4 demands, 4 items, about 7 core-minutes; expected about 2 min on idle hosts (configured times)
    why: the tests of the workspaces it changed, checks off and on
    required    test/tools/bench                        x64        1 item       18 s on 2  57a6fc578b7a2c96?
    why: the type-check of every workspace the change reaches
    required    typecheck/tools/bench-js                x64        1 item       12 s on 1  dde94341779b4261?
    why: for a compiler change: the spec suites natively and the benchmarks' checksums
    required    bench                                   x64        1 item    1.6 min on 2  2807f976229111d7?
    required    bench                                   arm64      1 item    1.6 min on 2  968530709f962ec8?
```

`plan checkpoint --changed …` (families and arches):

```
== checkpoint, changed apps/js/src/whole.ts
bench-js@arm64 bench-js@x64 ladder/js@arm64 ladder/js@x64 test/apps/js@arm64 test/apps/js@x64 test/tools/bench-js@x64 
== checkpoint, changed tools/bench/results.ts
bench@arm64 bench-js@arm64 bench-js@x64 bench@x64 test/tools/bench-js@x64 test/tools/bench@x64 
== checkpoint, changed tools/bench-js/js.ts
bench-js@arm64 bench-js@x64 test/tools/bench-js@x64 
```

A tools/bench change reaches bench-js (it runs on tools/bench's runner pieces); an apps/js change does not reach `bench`.

## Step 7: The gates on the moved workspace

Commits 4aada91 (the move), 6509f76 (the gate), bc6f459 (design §11 and this diary), pushed to
`ctk-js-008/bench`.

- `npm run gate -- test --base b50fa0a`: r2685, `PASS  test ctk-js-008/bench (r2685) on tree 6ab006f90501907a after
  9:35: 369 items, 369 run, 0 shared, 0 already proven`.
- `npm run gate -- checkpoint --base b50fa0a`: r2760, `PASS  checkpoint ctk-js-008/bench (r2760) on tree
  6ab006f90501907a after 17:39: 526 items, 169 run, 0 shared, 357 already proven`. Among them:

```
pass  test/apps/js @x64                    uu        checks-off 312, checks-on 311 (1 skipped)
pass  test/apps/js @arm64                  bling     checks-off 312, checks-on 311 (1 skipped)
pass  test/tools/bench @x64                uu        checks-off 4
pass  test/tools/bench-js @x64             uu        checks-off 3
pass  test/tools/gate @x64                 uu        checks-off 253 (5 skipped)
pass  bench-js @x64                        uu        node 13, node-sparkplug 13, node-jitless 13, ours 13, ours-wasm 13, ign 13
pass  bench-js @arm64                      bling     node 13, node-sparkplug 13, node-jitless 13, ours 13, ours-wasm 13, ign 13
```

No timed run (none asked for); the timed command is now `tools/bench-js/uu.sh LABEL [options…]`, not yet exercised
through gated (its script was checked by `bash -n` and the TIMED script's word dispatch by reading). The checkpoint is
wide because the root package.json and package-lock changed (a new workspace).

## Step 8: PR #51's review (the coordinator, 2026-12-09)

The user: "address #51 codex review issues". Main (4c4e716, PR #49) was merged first (d6b1476: only tools/gate's
recorded plans conflicted; each line takes both sides' additions). Codex had two findings, both real:

1. **A missing node was remembered** (`apps/js/src/capture.ts`): `captureNode()` cached `null`, so after
   `node22(true)` installed the pinned node, `capture()` still saw `null` and threw a `VersionError`: the first
   `build`/`run` on a fresh machine failed after a successful download. Now only a found node is cached. Test (in
   tools/bench-js): a child process with no `$CTK_JS_NODE` and empty `$HOME`/`$CTK_THIRD_PARTY` calls `captureNode()`,
   then gets `$CTK_JS_NODE` and calls it again. Before: `actual: [ null, null ]`; after: `[ null, <node 22.23.5> ]`.
2. **The interpreter was left unscaled without a `node` cell** (`tools/bench-js/render.ts` `jsRunTime`): the reference
   size came from the `node` build's cell only, so `--builds node-sparkplug,ign` compared ign's small n with
   Sparkplug's full n. The reference is now the largest n of the workload's other builds on the engine, else the kernel
   table's n. Test: node-sparkplug + ign, and ign alone. Before: `actual: { ns: 498000000, scaled: false }`, expected
   `{ ns: 49800000000, scaled: true }`; after: both pass.

tools/bench-js: 5/5 (was 3); `.gate.d` expects 5.
