# Changelog

## 2026-12-10

- Initial workspace created

- Design doc written (design-doc/01): evidence scripts 01–04, React's compile without zero stores measured on the
  laptop, toFixed found already implemented (3eab16e); three build tracks.

## 2026-12-11

- **Track A (PR #64, cf50f6d):** mid's precise root pass zeroes a reservation once at entry instead of before every
  collecting call (D1 as built, 4b15a13, after the high-water-mark version 9b1f79f kept garbage alive) and keeps one
  home word per root with no redundant saves (D2); `i64.mulh_u`/`i64.mulh_s` in mid, the interpreter and every backend
  (D8); division by constants as multiplication in simplify, rtq's Div10/UMulHigh64 gone (D9); the emitters push a
  function's lines one at a time. React (caches on): mid values 534 750 → 460 001, `.so` 3.89 → 3.01 MB. Checkpoint
  r3812 PASS (narrowed). Diary log/02.
- **Track B (PR #62, f3f2a6d):** `splitBranches` turns branches on and/or/select of compares into branch chains before
  native selection on x86-64, AArch64 and RV32 (D10); AArch64 redoes an integer compare at its branch. nbody ours-pgo
  ÷ node 12.41 → 9.14 on uu. Checkpoint r3585 (narrowed; only main's known bench-js-programs out of memory). Diary
  log/03.
- **Track C (PR #66, 58956e6):** own-field sites without the holder path (D5), dispatch on up to four profiled call
  targets (D3), inlining of hot calls in tjs with V8's bytecode limits (D4; for Wasm not into callers entered rarely,
  `tierUpOnEntry`), `new F` called directly (D6), virtual objects (D7), ConvertReceiver inline. uu kernels ours-pgo
  geometric mean 0.950; props 0.75, nbody 0.75, closures 0.73, sched 0.89. Narrowed checkpoint r3785 + r3821 PASS.
  Diaries log/04, log/05.
- **CTK-JS-016's programs-oom (PR #65, e990cb2):** tools/bench-js builds each workload in a process of its own with an
  8 GB heap, `--jobs N`; bench-js and bench-js-programs elastic. Fixes main's bench-js-programs out of memory.
- **V8 comparison** (branch `ctk-js-017/v8-compare`, analysis/01, log/06): TurboFan against ours on sched, props and
  nbody; the remaining gap is the property access (inline-cache probes), not allocation or calls.
- **Integration (PR #67, main 874cfa6):** the four parts merged in the order #65, #62, #64, #66. Full `integrate`
  r3883 PASS (7186 items, x86-64 and AArch64, the twelve real-world C programs; 145 known failures). Timing before
  80a7cd2 → after 874cfa6: JS kernels ours-pgo 0.901 on uu, 0.958 on bling; real programs ours 0.979, ours-pgo 1.031,
  ours-pgo-wasm 1.332 (acorn-parse's profiled builds 2.4×, unexplained); C 0.988/0.991; React's compile values 0.85,
  `.so` 0.77. Q4 (HOT_CALL removed) as PR #68. log/07, the comment on PR #67.
