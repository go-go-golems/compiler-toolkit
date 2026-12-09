# Changelog

## 2026-12-08

- Initial workspace created

## 2026-12-08

Design document 01 (the object model and a first library) and the design diary written

## 2026-12-09

- Maps, fast properties, transitions, elements and arrays in compiled code (fc53034); design §13 changes 1-8
- Merged origin/main (PR #46, 71681a1) (c77fac2)
- The inspector (node 22.23.5's util.inspect in rtq), the Object and Array library, iteration over arrays and strings,
  RegExp and Date objects (62a1ad8); design §13 changes 9-11
- Corpus programs inspect.js, order.js, maps.js; VerifyObject and a randomized object-model test; every corpus program
  compiles whole; fast-deep-equal runs compiled whole on mid, Wasm and native
- Math merged from the helper's branch; ArrayIterate cast fix; whole-program tests on Wasm alone under TK_CHECKS
- The ladder records each compiled column as its own gate item; ladder/js allows the compiled columns' known failures
- Checkpoint r2681 passes (apps/js 340 tests in both modes on x64 and arm64; ladder interp 7, compiled 1 each)

## 2026-12-09 (integration)

- Merged the collector branch (PR #49 with main's #47, #48) (9371132) and main again (#51, #53) (2b2d114)
- RegExp objects on CTK-JS-006's engine (runtime/regexp-object.rtq): patterns compiled when made, exec and test;
  corpus regexps.js; ms and picomatch print node's output compiled (ladder/js 3 rungs per engine)
- The collector over the object model: write barrier in StoreTaggedField, VerifyMap/VerifyObject in the verifier's
  rule 4, objects valid at every allocation; stress/js-gc 88 programs × engines pass on x64 and arm64
- PR #50's review: inherited elements, array length against non-configurable elements, read-only length; corpus
  indexed.js; V8's texts for failed assignments and deletes, in compiled code and the interpreter
- whole.test.ts drops each program after use (it ran out of its 4 GB heap); tools/bench-js's Wasm runner gives
  clock_time_get; gate sizes from r2930's jobs; the lowered-runtime cache not done (diary step 10)
