# Changelog

## 2026-12-09

- Initial workspace created

- design-doc/01 written before code: twelve JS kernels, node 22.23.5's tiers (no Maglev in that node), ours native
  and Wasm, the ign interpreter; wall time and the run time inside the process, less each build's startup program
- tools/bench `--workloads js` (js.ts, js/ runners, the JS section and CSV), a gate suite bench/js, tools/bench 7 tests;
  gate r2448 PASS
- merged origin/main (71681a1, PR #46)
- node:wasi crashed node 22 on one CPU with growing memories (first timed runs r2471 and bling-1); the Wasm runner now
  implements fd_write
- timed runs: uu r2516 and bling ctk-js-008-bling-2 (commit d52fd32), every cell correct; results in the diary step 4
  and sources/
- 2026-12-09: main merged (b50fa0a). The JS workloads moved to their own workspace, tools/bench-js (4aada91): its own
  bench.ts, render.ts, uu.sh, tests (3); tools/bench exports runner.ts, renderHeader/renderTables and combine's
  perRound, and no longer depends on apps/js (4 tests). Gate (6509f76): bench-js and test/tools/bench-js on
  tools/bench-js; the one timing family runs tools/bench-js with a `bench-js` first argument; recorded plans updated.
