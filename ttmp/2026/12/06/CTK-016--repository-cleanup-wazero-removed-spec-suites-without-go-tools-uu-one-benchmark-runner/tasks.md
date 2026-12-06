# Tasks

## TODO

### 1. wazero
- [x] apps/c: src/wazero.ts, tools/wazero-run (Go), its tests and engine options; the realworld harness's engine
- [x] apps/wasm/bench: bench/wazero (Go), run.ts's wazero engines and --simd handling, build.ts, README
- [x] CTK-008's corpus engine lists (11-13); remaining references in src and docs
- [x] Spec suites without Go: Option A, wazero v1.9.0's source archive pinned by sha256 (spec/data.ts, `npm run spec:fetch`), files identical to the Go module cache's (scripts/01)
- [x] CI: spec:fetch instead of go mod download

### 2. tools/uu
- [x] setup.sh, sync.sh, gates.sh, timed.sh, calib.c, gates.expected, README (the protocol)
- [x] Paths repo-relative or variables; CTK_THIRD_PARTY for the corpora; 27's sed patch dropped
- [x] Tested beside the live setup (env written to ~/ctk-uu/tools/env.test; the same timing lock)
- [ ] Run setup.sh for real once no branch needs Go on uu (other agents' 18-uu-gates.sh)

### 3. tools/bench
- [x] Read the five runners; design: workloads × builds × engines, rounds, one schema, Markdown and CSV
- [x] Kernels (13), ctk-c builds, real-world workloads; builds clang, clang-novec, gcc, ours*, +simd, ctkc*; engines host and p4model
- [x] uu.sh: build on the throughput CPUs, run under tools/uu/timed.sh, results back
- [x] Retire run.ts, native/bench.ts (bench:build), realworld time.ts and the `time` command; docs point at tools/bench
- [x] AArch64 on bling (~/ctk-arm64/cleanup): `bench.ts check`
- [ ] Reproduce CTK-013's uu-median table (diary)

### 4. Housekeeping
- [x] Close CTK-006, 007, 008, 009, 012, 013
- [ ] README counts against the gates (torture on rv32emu 1,453 → 1,455, …)

### Gates (tools/uu/gates.sh on uu)
- [ ] npm test; spec v1 18,830 and v2 52,811 on five engines; c-testsuite 216/217/217; torture 1,455 ×3; bench check
