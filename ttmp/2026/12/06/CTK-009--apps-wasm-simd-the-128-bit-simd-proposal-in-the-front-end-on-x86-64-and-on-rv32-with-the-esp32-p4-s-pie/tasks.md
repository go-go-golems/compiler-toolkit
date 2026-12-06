# Tasks

## TODO

## S1: front end and interpreter (front-end agent; diary log/02-diary-front-end.md)

- [x] A v128 value in the IR: a frozen array of 16 bytes, little-endian lanes (`apps/wasm/src/simd.ts`)
- [x] Decoder: the 0xFD prefix and all 236 instructions, the v128 value type, the SIMD immediates (memarg, memarg and lane, lane, v128.const, shuffle)
- [x] Validator: every SIMD signature, lane indices ("invalid lane index"), alignment, v128.const in constant expressions
- [x] IR: 18 op kinds with attributes and an exact eval (`ir.ts`, fragment `wasm-simd`); written down in `reference/01-simd-in-the-ir.md`
- [x] Translator: each SIMD instruction to its family op; v128 locals start at zero
- [x] Bounds legalization covers the v128 loads and stores (`accessWidth`); `--legalize bounds`, `bounds,checks`, `unroll,bounds,checks` pass on the SIMD scripts
- [x] Spec runner: v128 arguments and results, lane-wise NaN classes; SIMD no longer out of scope; "unsupported" counted in a column of its own
- [x] x86-64 (`compileWasm`) and RV32 legalization (`compileRv32`) refuse SIMD modules with `UnsupportedError`
- [x] Tests: `test/simd.test.ts`; SIMD scripts in `test/spec.test.ts`; a SIMD script natively in `test/native.test.ts`
- [x] Gates: npm test (both modes); spec on the interpreter (v1 18830, v2 52811, 0 failed); native, checked and rv32 unchanged on non-SIMD scripts with SIMD unsupported; bench checksums ok, alloc fingerprint identical
- [ ] Follow-up for S2: `opt/checks.ts` could count SIMD loads among its `READS` (now barriers: correct, conservative)
- [ ] Follow-up for S2/S3: the native spec host and the RV32 boundary need v128 arguments and results
