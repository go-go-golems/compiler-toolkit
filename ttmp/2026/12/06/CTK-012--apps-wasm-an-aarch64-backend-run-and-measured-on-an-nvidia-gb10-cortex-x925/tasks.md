# Tasks

## TODO

- [x] Setup: bling workspace (`~/ctk-arm64`), npm ci, Go module cache, `scripts/01-bling.sh`; identity reference
- [x] A1 scalar backend `src/backend/a64/` (target, abi, ir, select, emit, module), runtime/host on aarch64, `--a64` (0f5bacb)
- [x] A2 spec `--a64` plain and checked on bling: v1 18830, v2 52811 passed, 0 failed (as x86-64)
- [x] A2 `npm test -w apps/wasm` on bling (native tests on the host's target: 247/247 both modes) and locally
- [x] A2 bench checksums on bling (`scripts/03-bench-checksums.sh`, scalar and SIMD); one-command suite `scripts/05-suite.sh`
- [ ] A2 GCC torture: judged in the diary
- [ ] A3 measurements: gcc/clang -O2, wazero arm64, ours; ours/native per benchmark and geomean (run 1: 1.27, wazero 2.10)
- [ ] A3 fix the largest losses (jacobi2d, matmul, crc32, sieve, sha256, nbody)
- [x] A4 SIMD on NEON (`simd.ts`), v128 spec, SIMD tests
- [ ] A4 `--simd` timings
- [ ] A5 (stretch) ctk-c output on AArch64
- [ ] Reference document "The AArch64 backend"
