# Changelog

## 2026-12-08

- Initial workspace created

## 2026-12-08

Analysis, design and implementation guide (design-doc/01): the 2026-12-08 timeline of r1379, r1381, r1407, r1454 reconstructed from uu's server log, job directories and gated's saved state; eleven findings with causes at file:line (among them one not in the original report: bench.ts run --no-build rebuilds every program on the reserved CPU, 5.9 min per run); the design D1-D9 with APIs, pseudocode and tests; the expected gain; seven phases. Evidence scripts 01-02 in scripts/.

### Related Files

- /home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/timing-design/ttmp/2026/12/08/CTK-036--timed-runs-that-answer-fast-build-in-parallel-outside-the-timed-core-paired-a-b-on-one-core-early-stopping-itemized-timing-scaled-timeouts-and-the-memory-heavy-rule-recalibrated/design-doc/01-timed-runs-that-answer-fast-analysis-design-and-implementation-guide.md — The guide

## 2026-12-08

r1454 ended at 21:14:58 after 56.8 min, `FAIL` (one cell: `micropython/micropython ours host (trap: wasm trap: unreachable)`, a run-time trap on the branch, printed in round 1 of both attempts). The guide's open numbers are filled from j1456's end.json, the results file and gated's saved state: build 5.9 min, program rebuild 6.1 min, 5 rounds in 24.8 min; timing held 113.3 min across both requests; 2 h 10 min from the first submission to both numbers; 1,280 gate core-minutes idle during timed jobs; the forecast at j1456's start said 11.2 min left, 36.2 min were. §6.2's timeline redrawn by scripts/03; F7, F10 and D8 gain the r1454 trap (a `wrong` cell under D8, not `not-runnable`). scripts/01 fixed (a loop variable shadowed the scheduler state).

### Related Files

- /home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/timing-design/ttmp/2026/12/08/CTK-036--timed-runs-that-answer-fast-build-in-parallel-outside-the-timed-core-paired-a-b-on-one-core-early-stopping-itemized-timing-scaled-timeouts-and-the-memory-heavy-rule-recalibrated/design-doc/01-timed-runs-that-answer-fast-analysis-design-and-implementation-guide.md — r1454's end filled in
