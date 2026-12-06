# Tasks

## TODO

- [x] Setup: bling workspace (`~/ctk-arm64`), npm ci, Go module cache, `scripts/01-bling.sh`; identity reference
- [x] A1 scalar backend `src/backend/a64/` (target, abi, ir, select, emit, module), runtime/host on aarch64, `--a64` (0f5bacb)
- [x] A2 spec `--a64` plain and checked on bling: v1 18830, v2 52811 passed, 0 failed (as x86-64)
- [x] A2 `npm test -w apps/wasm` on bling (native tests on the host's target: 247/247 both modes) and locally
- [x] A2 bench checksums on bling (`scripts/03-bench-checksums.sh`, scalar and SIMD); one-command suite `scripts/05-suite.sh`
- [x] A2 GCC torture, judged: ctk-c's corpus (3370 modules) compiled and assembled for AArch64, both builds, all ok (`scripts/07-compile-corpus-a64.ts`); running it needs ctk-c's harness on bling (not cheap, not done)
- [x] A3 measurements: gcc/clang -O2, wazero arm64, ours; ours/native per benchmark and geomean (baseline 1.27, wazero 2.10)
- [x] A3 fix the largest losses: kbase addressing, hoisting, bic/ror (7240ab4): 1.27 → 1.15
- [ ] A3 later: nbody (unprovable 32-bit adds before loads), sha256 (byte swaps as `rev`), signed-range addressing (`sxtw`)
- [x] A4 SIMD on NEON (`simd.ts`), v128 spec, SIMD tests
- [x] A4 `--simd` timings (ours+simd 1.14× native; chacha20's SIMD module is 3× on both engines)
- [ ] A5 (stretch) ctk-c output on AArch64: compiles and assembles (A2's corpus); not run
- [x] Reference document "The AArch64 backend" (`reference/01-the-aarch64-backend.md`)
