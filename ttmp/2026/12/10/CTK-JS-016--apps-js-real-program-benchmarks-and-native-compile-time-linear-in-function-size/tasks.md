# Tasks

## TODO

- [x] Design doc: the real-program set, reporting, compile-time evidence and design (design-doc/01)
- [x] User's answers to the design's open questions (§8): "design questions: go with your recommendations" (2026-12-10) — Q1 DeltaBlue as downloaded data only, raytrace/earley-boyer out; Q2 one native build function with `optimizeMid`; Q3 `uses` unordered, toolkit 0.3.0; Q4 out-of-line miss paths a separate ticket; Q5 a size threshold only if P5 needs it; Q6 a suite `bench-js-programs` of its own; Q7 react-ssr bisected and fixed first, nine programs until then; Q8 collections per run for splay, deltablue, react-ssr, acorn-parse
- [x] P0 measurement tools in tools/bench-js (`bench.ts compile-time`), allocate and emit as separate stages
- [x] P1 the real-program set in tools/bench-js, the Octane fetch (`g.fetch`), the programs' check suite; react-ssr's compiled failure fixed first
- [x] P2 toolkit: preds cache, dominators (children, O(1) dominates), loops, O(1) use removal, addBlock's name set
- [x] P3 mid: simplify, gvn, legalize-mid, gcroots without whole-function scans
- [x] P4 register allocator: R1–R9 (R9 found in the build: adjacency without a set of pairs)
- [x] P5 the curves again (sources/compile-time/before-after.md); T5 done; the size threshold not needed (Q5, follow-up)
- [x] Q8 collections per run: gc_count exported, the Wasm runner prints it, the report's table
- [x] P6 timed runs on uu (r3481, r3485) and bling (js016-before, js016-after), compile-time table (r3407, r3411)
