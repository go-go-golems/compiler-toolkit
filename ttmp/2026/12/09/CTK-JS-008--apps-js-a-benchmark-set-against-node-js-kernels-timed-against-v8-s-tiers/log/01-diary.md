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
