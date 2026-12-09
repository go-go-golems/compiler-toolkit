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
