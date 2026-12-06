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
- [ ] Follow-up for S2/S3: the native spec host and the RV32 boundary need v128 arguments and results (the native spec host: done in S2)

## S2: x86-64 (x86-64 agent; diary log/04-diary-x86-64.md)

- [x] v128 in xmm registers (allocator class `x`); xmm14 a second scratch in functions with v128 values only
- [x] Selection: 18 IR kinds to `vop`/`vload`/`vstore`; shuffle canonicalization; constant shift counts; float lane 0 as a copy
- [x] The lowering table `backend/x64/simd.ts`: all 236 instructions on SSE4.1, keyed by `simdName`
- [x] v128 loads and stores of every kind with the guard region (default) and `mem.check` at full width (checked)
- [x] v128 through block parameters, `select`, locals, calls (registers and stack), multi-value results, `call_indirect`, globals (defined, imported, exported), spills (16-byte slots in functions with v128 only)
- [x] Runtime ABI: v128 globals (pointer slots, 16 aligned bytes), the descriptor's v128.const (op 0xfd), array-entry slots, SysV entries; CTK-006 `reference/02` section "v128 values"
- [x] Native spec host: v128 arguments and results (32 hex digits; NaN classes lane by lane as `v128Matches`)
- [x] Refusal removed from `backend/compile.ts`; RV32 still refuses
- [x] Tests: `test/simd-x64.test.ts` (every instruction against the interpreter in both builds, shifts, lanes, shuffle plans, memory, ABI, scalar code untouched); native SIMD scripts in `test/native.test.ts`; mutation check `scripts/20-x64-simd-mutations.ts` (34 of 34 caught)
- [x] Benchmarks: `<name>.simd.wasm` (`-msimd128`), `ours*/<name>.simd.so`; checksums against native and wazero (`scripts/22-simd-checksums.sh`); SIMD census and inner loops (`scripts/23-simd-census.ts`); `bench/run.ts --simd` (wazero-compiler+simd, NAME+simd)
- [x] Reference `reference/01-simd-in-the-ir.md` section "x86-64 (S2)": registers, ABI, lowering table, what AVX would buy
- [x] Gates (`scripts/21-s2-gates.sh`): spec native and checked v1 18830, v2 52811, 0 failed, 0 unsupported; interpreter and rv32 unchanged; scalar fingerprint identical; corpus all ok
- [ ] Not done: AVX/AVX2/AVX-512 rules behind an option (written down, not implemented); `opt/checks.ts` READS for SIMD loads (S1 follow-up above); folding aligned constants into SSE memory operands and hoisting `v128.const` out of loops
