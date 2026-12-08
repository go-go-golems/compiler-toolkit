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
- [ ] Follow-up for S2/S3: the native spec host and the RV32 boundary need v128 arguments and results

## S3: RV32 by splitting v128 into scalar code (rv32 agent; diary log/03-diary-rv32.md)

- [x] Merge `ctk-007/fix-backend-crashes` (the RV32 backend); baselines of every gate on the merge
- [x] The v128 pass (`apps/wasm/src/rv32/v128.ts`): the first stage of RV32 legalization, only on modules with a v128; four i32 words per v128; lanes as i32/i64/f32/f64 for the later passes; `i64.split`/`i64.join`
- [x] The split engine (`split.ts`) with 4-word types: params, block params, select, calls, tuples, globals (`global.get_v128`/`set_v128`)
- [x] Memory: word accesses under the one `mem.check` of the full width; a store past the end writes nothing
- [x] The v128 ABI in `boundary.ts`, the selector (globals), `abi.ts` (16-byte globals), `module.ts` (0xfd0c initializers), `emu.ts`; written in `reference/01-simd-in-the-ir.md` and CTK-007 `reference/02-the-rv32-runtime-abi.md`
- [x] Refusals removed (`rv32/engine.ts`, `backend/rv32/compile.ts`); the exemption in `test/rv32-legalize.test.ts` replaced by the v128 pass's cases
- [x] Spec hosts: v128 arguments and results on the RV32 emulator engine, compared lane by lane (`v128Matches`)
- [x] Tests: `test/rv32-simd.test.ts` + `test/simd-harness.ts` (three-engine sweeps, extmul halves, nearest ties, trunc_sat out of range, large shifts, straddling store, ABI, globals); mutation check `scripts/06-v128-mutations.ts` (15 of 15 caught)
- [x] `-msimd128` benchmarks on the emulator: same checksums as scalar, SIMD counts and model cycles (`scripts/05-rv32-images.ts build`, `scripts/07-simd-bench.ts`)
- [x] Gates: npm test both modes; spec v1 18830 / v2 52811 on interp, rv32, emu; native and checked unchanged; images byte-identical; bench gate and fingerprint; corpus on rv32
- [ ] Follow-up: the P4 firmware's runtime (`wasmrt.c`) does not know the v128 type (exports with v128 parameters)
- [x] Follow-up for S4: PIE lowerings for the integer shapes — decided against for now (S4 reference 02, section 8)

## S4: PIE, Espressif's vector extension, on the ESP32-P4 (pie agent; diary log/05-diary-pie.md)

- [x] Firmware probe: `pie HEX DOFF DLEN [REPS [SLEN]]` runs host-assembled PIE code on core 1 under a trap handler (`apps/wasm/p4/firmware/main/pie_probe.c`, `.S`)
- [x] Probe collector and checker: `scripts/40-pie-probe.ts` (sem, mem, line, time), `scripts/41-pie-check.ts` (every case through `pieExec`)
- [x] Board session 1: semantics of 135 instruction variants, loads/stores at every offset, line-crossing stores, cycle costs; 177 probes, 0 differences from `packages/rv32/src/pie.ts`
- [x] Reference `reference/02-pie-on-the-esp32-p4-semantics-and-costs-measured.md`: tables per group, costs, open questions
- [x] Decision with numbers: dynamic op mix (`scripts/42-simd-opmix.ts`), split costs (`scripts/43-split-costs.ts`), estimate (`scripts/44-pie-estimate.ts`): geomean A 0.990 vs split 1.020 (of scalar), bound U 0.938; no PIE lowering in S4
- [x] `packages/rv32`: the measured PIE subset (124 instructions): encoder (byte-identical to `as` with xesppie, `tools/pie-table.ts`), disassembler (objdump text), emulator (`Machine({ pie: true })`), cycle model (measured costs), tests (`test/pie.test.ts`, board fixture) and README
- [ ] Open: CFG bits 4-8; vsl/vsr with SAR 36-63; IDF's q3/SAR save bugs in later IDF versions
