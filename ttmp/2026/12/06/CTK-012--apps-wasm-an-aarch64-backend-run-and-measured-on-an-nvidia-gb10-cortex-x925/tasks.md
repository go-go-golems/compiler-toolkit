# Tasks

## TODO

- [x] Setup: bling workspace (`~/ctk-arm64`), npm ci, Go module cache, `scripts/01-bling.sh`; identity reference
- [ ] A1 scalar backend `src/backend/a64/` (target, abi, ir, select, emit, module), runtime/host on aarch64, `--a64`
- [ ] A2 spec `--a64` plain and checked on bling (target: v1 18830, v2 52811 passed as x86-64)
- [ ] A2 `npm test -w apps/wasm` on bling (native tests on the host's target) and locally
- [ ] A2 bench checksums on bling; one-command suite script
- [ ] A3 measurements: gcc/clang -O2, wazero arm64, ours; ours/native per benchmark and geomean; fix losses
- [ ] A4 SIMD on NEON (`simd.ts`), v128 spec, SIMD tests, `--simd` timings
- [ ] A5 (stretch) ctk-c output on AArch64
- [ ] Reference document "The AArch64 backend"
