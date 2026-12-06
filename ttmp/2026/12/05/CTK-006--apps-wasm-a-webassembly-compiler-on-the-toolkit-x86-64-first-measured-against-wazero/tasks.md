# Tasks

## TODO

- [ ] Phase 0: benchmarks (freestanding C), build script (clang + rust-lld), wazero harness, native harness, results table
- [ ] Phase 1: decoder, validator, SSA translation (block parameters), the `wasm` IR with eval, spec runner on the IR
- [ ] Phase 2: x86-64 backend without optimization, runtime.c (guard region, traps), native spec runner, first table
- [ ] Phase 3: optimizer and backend quality, measured after each change; at or below wazero's geometric mean
- [ ] Phase 4: RV32 (i64 pairs, soft f64, bounds checks, C extension, P4 runtime)
