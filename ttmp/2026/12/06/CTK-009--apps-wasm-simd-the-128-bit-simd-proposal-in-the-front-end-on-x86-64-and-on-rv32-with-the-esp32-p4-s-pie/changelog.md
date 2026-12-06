# Changelog

## 2026-12-06

- Initial workspace created

## 2026-12-06 (S1, front end)

- SIMD in apps/wasm's front end and interpreter: decoder, validator, 18 IR op kinds with exact eval, translator,
  spec runner with v128 values; all 57 `simd_*` scripts pass on the interpreter (v2 52811 passed, 0 failed).
- The x86-64 backend and RV32 legalization refuse SIMD modules (`UnsupportedError`), counted as "unsupported".
- Reference document `reference/01-simd-in-the-ir.md`; scripts 01-03.

## 2026-12-06 (S2, x86-64)

- WebAssembly SIMD on apps/wasm's x86-64 backend: v128 in xmm registers, an SSE4.1 lowering of all 236 instructions
  (`backend/x64/simd.ts`), v128 in the runtime ABI (globals, stack arguments, results, array entries) and in the
  native spec host. The spec suite passes natively in both builds: v1 18830, v2 52811 passed, 0 failed, 0 unsupported.
  Code for modules without SIMD is unchanged byte for byte.
- Benchmarks also built with `-msimd128` (`<name>.simd.wasm`), compiled in both builds, checksums equal to native and
  wazero; `bench/run.ts --simd`.
- `test/simd-x64.test.ts`; scripts 20-23; reference section "x86-64 (S2)"; CTK-006 ABI document section "v128 values".

## 2026-12-06 (S3, RV32)

- SIMD on the RV32 backend by splitting every v128 into four i32 words (`apps/wasm/src/rv32/v128.ts`, the first stage
  of RV32 legalization, only on modules with a v128); lanes become scalar i32/i64/f32/f64 ops for the existing passes.
- The v128 ABI (four consecutive i32 places, 16-byte globals, 0xfd0c initializers) in `boundary.ts`, the selector,
  `abi.ts`, `module.ts` and the emulator runtime; the RV32 emulator spec host compares v128 results lane by lane.
- Both RV32 engines pass v2 52811, 0 failed, nothing unsupported; non-SIMD images byte-identical.
- Tests `test/rv32-simd.test.ts`, `test/simd-harness.ts`; scripts 04-07.

## 2026-12-06

Closed by CTK-016 (repository cleanup, 2026-12-06): the work is merged (PR #9). Open items in tasks.md stay as ideas for later tickets.
