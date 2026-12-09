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
