# Changelog

## 2026-12-10

- Initial workspace created

## 2026-12-10

- Design doc written (design-doc/01): ten candidate real programs (nine run compiled today; react-ssr fails), the
  native compile's superlinear passes measured on React and a synthetic function, and a linear replacement per cause.
  Scripts 01–10 and programs/ in scripts/, evidence in sources/, the diary in log/01-diary.md.

## 2026-12-10

- The user's answers to §8: "design questions: go with your recommendations". Q1–Q8 decided as the design recommends
  (DeltaBlue downloaded only; one native build function with `optimizeMid`; `uses` unordered in toolkit 0.3.0; cold
  miss paths out of line a separate ticket; no allocator size threshold unless P5 needs one; a `bench-js-programs`
  suite; react-ssr fixed before it joins; collections reported for the allocating programs). The build starts
  (log/02-build-diary.md).
- The user, on testing and compatibility: "minimize test burden in both subagents. things will be tested in full at
  integration timie, and tests really should be focused on the work at hand to make progress quickly. btw we can break
  any backwards compatibility that would make the design more elegant / streamlined / composable / consistent". The
  build's final verdict is one narrowed checkpoint (x86-64, the reached suites with a few real-world C suites); full
  testing is the coordinator's at integration.

## 2026-12-10 (build)

- P0/P1 (1cef6c6, 343a064): programs in tools/bench-js (11 with react-ssr), the Octane fetch, `bench.ts compile-time`,
  allocate and emit timed apart; one native build function (`buildNative`) with mid's optimizer.
- react-ssr fixed (3eab16e): Number.prototype.toFixed was missing in compiled code; added to the runtime, with a corpus
  case.
- P2 (dd08546, 60098f0): toolkit 0.3.0 — use removal O(1) (`uses` unordered), preds kept as edges change (in edge order),
  cfgRevision only for control-flow changes, Lengauer-Tarjan dominators with O(1) dominates, linear loop nest,
  addBlock's name counts.
- P3/P4: legalize-mid and gcroots worklists; allocator R1–R9; T5 position search from a hint, `Value.next`; Q8's
  collection counter.
- Measurement (P5/P6): compile time on uu before → after: synthetic k=1024 with ICs 473 s → 13 s, crypto 162 s →
  28 s, React 71 s → 27 s; run time unchanged in the geometric means (programs, ours 13.13 → 12.72 × node).
- Profile recorder: `mapPath` cached for objects of more than 256 own keys (navier-stokes training: > 30 min → 31 s).
- AArch64 (fa885e3): conditional branches out of range relaxed over `b` (semver-many's profiled build did not
  assemble).
- Corpus coverage counts updated for tofixed.js (8884438). Final checkpoint r3552 PASS; CI green.
