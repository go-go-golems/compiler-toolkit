# Changelog

## 2026-12-06

- Initial workspace created

## 2026-12-06 (S1, front end)

- SIMD in apps/wasm's front end and interpreter: decoder, validator, 18 IR op kinds with exact eval, translator,
  spec runner with v128 values; all 57 `simd_*` scripts pass on the interpreter (v2 52811 passed, 0 failed).
- The x86-64 backend and RV32 legalization refuse SIMD modules (`UnsupportedError`), counted as "unsupported".
- Reference document `reference/01-simd-in-the-ir.md`; scripts 01-03.
