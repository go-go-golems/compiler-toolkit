# Tasks

## TODO

- [ ] Phase 0: benchmarks (freestanding C), build script (clang + rust-lld), wazero harness, native harness, results table
- [x] Phase 1: decoder, validator, SSA translation (block parameters), the `wasm` IR with eval, spec runner on the IR
  - [x] decoder and validator, refusals checked against `assert_malformed`/`assert_invalid` (7e9d8ef)
  - [x] the `wasm` IR with eval, translation to SSA (Braun et al.), runtime (6cafcc1)
  - [x] spec runner: all of v1, v2 without SIMD pass on the IR interpreter; `npm test` subset; CLI; README (3941a30)
  - [ ] (open) a text-format parser, for the text-format commands the runner skips (430 in v1, 602 in v2)
- [ ] Phase 2: x86-64 backend without optimization, runtime.c (guard region, traps), native spec runner, first table
- [ ] Phase 3: optimizer and backend quality, measured after each change; at or below wazero's geometric mean
- [ ] Phase 4: RV32 (i64 pairs, soft f64, bounds checks, C extension, P4 runtime)
