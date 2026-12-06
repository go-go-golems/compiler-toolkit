# Tasks

## TODO

- [ ] Phase 0: benchmarks (freestanding C), build script (clang + rust-lld), wazero harness, native harness, results table
- [x] Phase 1: decoder, validator, SSA translation (block parameters), the `wasm` IR with eval, spec runner on the IR
  - [x] decoder and validator, refusals checked against `assert_malformed`/`assert_invalid` (7e9d8ef)
  - [x] the `wasm` IR with eval, translation to SSA (Braun et al.), runtime (6cafcc1)
  - [x] spec runner: all of v1, v2 without SIMD pass on the IR interpreter; `npm test` subset; CLI; README (3941a30)
  - [ ] (open) a text-format parser, for the text-format commands the runner skips (430 in v1, 602 in v2)
- [x] Phase 2: x86-64 backend without optimization, runtime.c (guard region, traps), native spec runner, first table
  - [x] toolkit: `b.branch(kind, own, edges, attrs?)` for compare-and-branch terminators with edges (11f48e3)
  - [x] `mem.check` op and the bounds-check legalization, verified on the interpreter (57167a1)
  - [x] backend: common/ (allocator, edges, layout), x64/ (machine IR, selection, emission, module), runtime, host,
    native spec engine (123a158); the whole suite natively, plain and checked (a01080d)
  - [x] translator fix (removed trivial parameter's replacement removed too) found by the benchmarks (8bb7aad)
  - [x] spilled block parameters in their slots; `npm run bench:build` (c55ab27); first code-quality fixes (8091515)
  - [x] ABI reference doc (reference/02), README section, results file with `ours` and `ours-checked` (see diary 03)
  - [ ] (open) "uninitialized element N": native traps carry no index (elem:353, bulk:221 pass with another message)
- [ ] Phase 3: optimizer and backend quality, measured after each change; at or below wazero's geometric mean
  - [x] bounds checks on the wasm IR (opt/: merge, dominance, loop versioning with ranges), strict interpreter mode,
    `compileWasm({ verify, opt })`, memsize in r14 on x86-64 (diary 04, Step 2)
  - [x] range-based address folding in x86-64 selection (no-wrap `i32.add` offsets, scaled indices) (diary 04, Step 4)
  - [ ] (open) branch refinement in the range analysis (nbody's pair loop: a counter started from a guarded value)
  - [x] load folding into arithmetic (diary 04, Step 5)
  - [ ] loop-invariant code motion
  - [x] spilling: one slot for a loop parameter and its back-edge argument (diary 04, Step 7)
  - [ ] spilling: spill choice, live-range splitting
  - [x] back-edge copy blocks before the header; stored constants as immediates; unrolling of counted loops (diary 04, Steps 8-10)
  - [ ] (open) versioning of loops whose bound is another loop value (fannkuch, quicksort); nbody's remaining checks
  - [x] final table: ours 1.11x native (1.02x native-novec, 0.53x wazero), ours-checked 1.17x native
    (bench/results/2026-12-06-f; diary 04, Step 12)
- [ ] Phase 4: RV32 (i64 pairs, soft f64, bounds checks, C extension, P4 runtime)
