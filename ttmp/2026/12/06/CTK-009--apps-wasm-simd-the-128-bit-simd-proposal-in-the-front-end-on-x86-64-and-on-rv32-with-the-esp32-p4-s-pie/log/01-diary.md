---
Title: Diary
Ticket: CTK-009
Status: active
Topics:
    - compiler
    - webassembly
    - simd
    - rv32
    - esp32-p4
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-06T08:00:27.464661913-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

<!-- Log entries in reverse chronological order (newest first) -->

## 2026-12-06 - Entry Title

<!-- Log entry content -->

## 2026-12-06 - Entry Title

<!-- Previous log entry -->

## Step 1: The request, what PIE is on the P4, and the plan

The user asked for SIMD in the WebAssembly compiler, and for Espressif's PIE on the ESP32-P4 in the RV32 backend.
Before planning I checked two facts: that the P4 has PIE, and that ESP-IDF saves its registers across task switches.
The plan has four phases (S1 to S4), and S1 starts now.

### Prompt Context
**User prompt (verbatim):** "Can we add SIMD support too? and PIE for rv32 esp32-p4?"
**Assistant interpretation:** Implement WebAssembly's fixed-width 128-bit SIMD (part of Wasm 2.0) in apps/wasm: front
end and interpreter, the x86-64 backend, and the RV32 backend, using PIE where it fits.
**Inferred user intent:** Close the vectorization gap to native on x86-64 (matmul 1.60×, jacobi2d 1.92×), and
use the P4's vector unit.
**Commit (code):** N/A

### What I did
- **PIE on the P4.** CTK-007 `reference/03-…` records that ESP-IDF 5.4.2 compiles for
  `-march=rv32imafc_zicsr_zifencei_xesppie`, and the probe found the Xesploop hardware loops (part of `xesppie`).
  PIE's vector instructions have not been probed yet.
- **PIE across task switches.** ESP-IDF 5.4.2's FreeRTOS port treats PIE as a lazily saved coprocessor:
  - `components/soc/esp32p4/include/soc/soc_caps.h:181` sets `SOC_CPU_HAS_PIE 1`;
  - `components/freertos/FreeRTOS-Kernel/portable/riscv/portasm.S` has `pie_save_regs` and `pie_restore_regs`
    (`generate_coprocessor_routine pie, PIE_COPROC_IDX, …`, line 327);
  - interrupt entry disables PIE (`pie_disable`, line 512) and re-enables it on return (line 675).
  
  So code in a task, which is where our compiled code runs (a core-1 task), may use PIE; interrupt handlers may not.
- **Created** ticket CTK-009, branch `ctk-009/simd` from `ctk-006/wasm` (PR #5's head), worktree
  `compiler-toolkit-wt/simd`.

### Why
- The plan:
  - **S1, front end:** decode, validate, translate and interpret all of SIMD exactly; the 57 `simd_*` spec scripts
    pass on the interpreter.
  - **S2, x86-64:** v128 in xmm registers, which the float class already uses; SSE4.1 lowering; spec natively in both
    builds; the benchmarks also built with `-msimd128`, against vectorized native and wazero with SIMD on.
  - **S3, RV32 correctness:** v128 legalized to scalars, so spec SIMD passes on the RV32 emulator.
  - **S4, PIE:** probe PIE on the board (semantics, alignment, cycles); PIE in `packages/rv32` (encoder
    byte-identical to GNU as with `xesppie`, emulator, cycle model); integer lanes lowered to PIE.
- **Expectation on the P4,** an inference: PIE is integer-only according to Espressif's documentation, which the
  probe must confirm. The f64 benchmarks (matmul, nbody, jacobi2d) stay soft-float either way. Gains, if any, come
  from integer loops that clang vectorizes.

### What worked
- N/A (planning)

### What didn't work
- N/A

### What I learned
- ESP-IDF's coprocessor scheme covers PIE as it covers the FPU, which removes the main risk of using it from compiled code.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- Whether PIE has any floating-point lanes on the P4: to be settled by S4's probe, not assumed.

### What should be done in the future
- S2 waits for the allocator crash fix (CTK-006 `log/10-…`), because it adds a register class to the shared allocator.

### Code review instructions
- N/A

### Technical details
- N/A

## Step 2: S1 verified independently

S1 (the front end and the interpreter, diary `02-diary-front-end.md`) reported all 57 SIMD scripts passing on the interpreter. I reran
every gate it names on its last commit (7135dc5) and got the same numbers. Then I started S3 in parallel. S3 puts SIMD on RV32 and does
not touch the register allocator, which the crash fixer is still changing. S2 (x86-64) waits for that fix.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Verify S1's report, then continue with the next phases.
**Inferred user intent:** SIMD on x86-64 and on the P4.
**Commit (code):** 2dc76eb, 0aea5cf, 7135dc5 (S1's)

### What I did
- **The run:** in `compiler-toolkit-wt/simd` at 7135dc5, I ran `npm test`, then in apps/wasm `npm run -s spec`, `spec:native`,
  `spec:native -- --checked` and `spec:rv32`. The logs are in the scratchpad, `s1-verify/`.
- **The backends:** I read S1's diff to `apps/wasm/src/backend` and `src/rv32`:
  - `compile.ts` and `rv32/engine.ts` refuse SIMD modules with an `UnsupportedError`;
  - `legalize.ts` finds accesses through `accessWidth(v)` instead of the scalar load and store lists, so that v128 accesses also get
    a `mem.check`.
  
  Nothing else in the backends or the optimizer changed.

### Why
- Every report from an agent is checked before it is built on.

### What worked
- **`npm test`:** exit 0; apps/wasm 174/174 in both modes.

| run | v1 | v2 |
|---|---|---|
| interpreter | 18830 passed, 0 failed | 52811 passed, 0 failed, 1112 skipped |
| native | 18830 passed, 0 failed | 28133 passed, 0 failed; 24678 unsupported in 57 scripts |
| native, checked | 18830 passed, 0 failed | 28133 passed, 0 failed; 24678 unsupported in 57 scripts |
| RV32 legalization | 18830 passed, 0 failed | 28133 passed, 0 failed; 24678 unsupported in 57 scripts |

- **Reading the v2 counts:**
  - The interpreter's v2 count is the earlier 27343 plus 25468 commands from the SIMD scripts.
  - The other engines' extra 790 passes are invalid SIMD modules, which the front end refuses, and code-free `simd_const` modules.

### What didn't work
- N/A

### What I learned
- **Gaps in the spec suite.** S1's mutation script (`scripts/03-simd-mutations.ts`) found two wrong implementations that the suite
  cannot catch: `f64x2.nearest` implemented as `trunc`, and `extmul_high` implemented as `extmul_low`. Its operands give the same
  answer under both. Lowerings in S2 to S4 need their own tests on lanes that differ and on rounding ties.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- **Benchmark gate:** I did not rerun the benchmark checksums or the assembler fingerprint. S1 ran them, and its backend diff
  cannot change scalar code generation.

### What should be done in the future
- **S2:** after the allocator fix lands.
- **S3:** now, on its own branch `ctk-009/simd-rv32` with R5's RV32 backend merged in. It runs on the RV32 emulator.

### Code review instructions
- Start with `reference/01-simd-in-the-ir.md`, then `apps/wasm/src/simd.ts`.

### Technical details
- N/A

## Step 3: S3 verified; S2 started; S4 (PIE) set up

S3 (SIMD on RV32, diary `03-diary-rv32.md`) splits every v128 into four i32 words, in a new first stage of the RV32 legalization. All
of v2, SIMD included, passes on the RV32 legalization and on the RV32 emulator. I reran its gates on 8a27d47 and got its numbers. S2
(x86-64) started on `ctk-009/simd` after PR #5's crash fixes were merged into it (c7c751e). S4 (PIE) starts on `ctk-009/pie`, made
from this branch.

### Evidence and commits
- **S3's commits:** d5a2b35 (merge of `ctk-007/fix-backend-crashes`), df2b5f2 (the split, tests), 8a27d47 (docs, scripts 04–07,
  diary).
- **My run** (scratchpad `s3-verify/`):
  - `npm test`: apps/wasm 232/232 in both modes;
  - interpreter: v1 18830 and v2 52811 passed, 0 failed;
  - native: v1 18830 and v2 28133 passed, 0 failed; 24678 unsupported (SIMD, S2's part);
  - `spec:rv32` and `spec:rv32-emu`: v1 18830 and v2 52811 passed, 0 failed, nothing unsupported.
- **S3's other evidence:**
  - the 13 RV32 images are byte-identical to `ctk-007/fix-backend-crashes`;
  - the x86-64 fingerprint is unchanged;
  - 231/231 ctk-c library and c-testsuite modules compile on rv32;
  - its mutation script catches 15 of 15 wrong lowerings; the spec suite alone catches 10.

### Noteworthy decisions or failures
- **No speedup from the split:** clang's `-msimd128` benchmarks run correctly on the RV32 emulator, but the P4 model gives the 9
  modules with SIMD a geomean of 1.020× the scalar build's cycles. sha256 is at 1.161×, from lane moves. Speed has to come from PIE.
- **Diary numbering:** S2's diary on `ctk-009/simd` is numbered 04, because S3's on this branch is 03. S4's will be 05.

### Remaining requirements and next action
- **S4:** probe PIE on the board, add it to `packages/rv32`, then decide on the lowering from measured costs.
- **Later:** merge `ctk-009/simd-rv32` into `ctk-009/simd` once S2 is done.

## Step 4: S2 verified; x86-64 and RV32 SIMD merged; v2 52811 on all five engines

S2 (x86-64, diary `04-diary-x86-64.md`) lowers all 236 SIMD instructions to SSE4.1, with v128 in the float register class. A
function that holds a v128 gets 16-byte spill slots and gives up xmm14, so scalar code is unchanged. I reran its gates, then merged
S3's `ctk-009/simd-rv32` into this branch. The merged branch passes the whole spec suite, SIMD included, on every engine.

### Evidence and commits
- **S2's commits:** e02a2c6 (code, tests, docs, scripts 20–23), 81e3c23 (diary).
- **My run on 81e3c23** (scratchpad `s2-verify/`):
  - `npm test`: apps/wasm 187/187 in both modes;
  - interpreter, native and native `--checked`: v1 18830 and v2 52811 passed, 0 failed, nothing unsupported;
  - bench build with 13 `.simd.so` files per build; scalar quick checksums 13/13;
  - `scripts/22-simd-checksums.sh`: all 13 SIMD modules agree with native for ours+simd, ours-checked+simd and wazero-compiler+simd.
- **The merge of `ctk-009/simd-rv32`:**
  - **Conflicts:** `test/simd.test.ts`, where S2 tested "RV32 refuses, x86-64 compiles" and S3 tested "x86-64 refuses, RV32 runs"; now
    the test checks that both backends compile a SIMD module. Also `changelog.md`, `tasks.md` and `reference/01-simd-in-the-ir.md`,
    where I kept both sides: the "x86-64 (S2)" and "RV32 (S3)" sections and both RelatedFiles lists.
  - **Gates on the merge** (scratchpad `merge-verify/`): `npm test` 242/242 in both modes; interpreter, native, native
    `--checked`, rv32 and rv32-emu all at v1 18830 and v2 52811 passed, 0 failed.

### Noteworthy decisions or failures
- **Not timed yet:** S2 did not time anything, because three agents share the machine. The timed table (`bench/run.ts --simd`) waits for a quiet machine.
- **Cheap wins S2 found:**
  - keep loop-invariant `v128.const` values in registers; jacobi2d reloads its 0.2 splat every iteration;
  - fold loads into SSE operands;
  - let `opt/checks.ts` merge checks across SIMD loads.

### Remaining requirements and next action
- Run the timed table on a quiet machine. S4 (PIE, on `ctk-009/pie`, made from S3's branch) is running.
- A PR for CTK-009 once S4 has decided, stacked on #6 since it carries the RV32 backend.

## Step 5: S4 verified (PIE measured, no lowering) and merged; CTK-009 complete on one branch

S4 (diary `05-diary-pie.md`) probed PIE on the board, added 124 PIE instructions to `packages/rv32` (encoder,
disassembler, emulator and cycle model), and decided against a PIE lowering, with the numbers in `reference/02-pie-on-the-esp32-p4-semantics-and-costs-measured.md`
§8. I reran its gates and its board replay, read the decision, and merged `ctk-009/pie` into this branch (dbc8c86, no conflicts).

### Evidence and commits
- **S4's commits:** 2b65b24 (firmware `pie` command, scripts 40 and 42–44, reference, decision) and 9b2fbdd (packages/rv32 PIE, scripts 41 and
  45, fixtures, README).
- **My run on 9b2fbdd** (scratchpad `s4-verify/`):
  - `npm test` all workspaces with fail 0: apps/wasm 232/232 in both modes, rv32 35/35, and rv32 `test:dist` 35/35;
  - interpreter, rv32 and rv32-emu: v1 18830 and v2 52811 passed, 0 failed;
  - `41-pie-check.ts scratchpad/s4/board1/{mem,mem2,sem}.jsonl`: "177 probes, 0 with differences".
  - A first call without the record files printed "0 probes, 0 with differences". The script needs its inputs as arguments.
- **The decision**, from the dynamic op mix of the 9 `-msimd128` benchmarks times the measured costs:

  | | geomean over scalar |
  |---|---|
  | S3's split | 1.020 |
  | PIE for every integer v128, stalls not counted | 0.990 |
  | Unreachable bound, with the cheaper form per op and free moves | 0.938 |

  - Almost all of the gain is chacha20 (11.7%, about 5% once `movi.32.a` stalls are counted) and sha256 (8.8%).
  - Wasm's wrapping i32 add costs 7 PIE instructions, because PIE's add saturates. Lane moves and splats are free in the split.
- **The merge** (scratchpad `merge2-verify/`): `npm test` fail 0 everywhere, with apps/wasm at 242/242 in both modes; rv32 `test:dist`
  ok; native v2 52811 passed, 0 failed, nothing unsupported; rv32-emu v2 52811 passed, 0 failed.

### Noteworthy decisions or failures
- **I agree with stopping at the decision.** A lowering needs a q-register class in the shared allocator and 16-byte spills. It must keep
  SAR as global state and avoid q3 (ESP-IDF's context switch skips it, per GBRV-001's reading of the sources). All that for 3% on the
  geomean. It is worth reopening for 8/16-bit kernels (image and audio processing, quantized inference), measured with such a
  benchmark first.
- **The board's raw records live only in the scratchpad** (`s4/board1/*.jsonl`, 2.2 MB). The committed fixture
  `packages/rv32/test/fixtures/pie-board.json` holds the replayed subset that the tests use.

### Remaining requirements and next action
- **Timed table:** time the SIMD modules on x86-64 on a quiet machine (`bench/run.ts --simd`, three runs, combined by the minimum median).
- **Then** open a PR for CTK-009, stacked on #6.

## Step 6: x86-64 timing with the SIMD modules and ctk-c's modules: three runs combined

The ticket's x86-64 numbers so far came from single runs during development. This step timed all engines three times
on identical code: the scalar and `-msimd128` modules on our backend (normal and checked) and on wazero, and ctk-c's
modules of the same 13 benchmarks compiled by our backend. The runs were combined by the smallest median per cell.
SIMD makes our code 6.3% faster in the geometric mean (1.149 → 1.077 of native clang -O2). On the SIMD modules we
take 0.58 of wazero's time. ctk-c as the front end costs 11.6% against clang on x86-64; on the P4 it was 2.7%.

### Prompt Context
**User prompt (verbatim):** see Step 1; the dashboard request is quoted in CTK-011's diary ("extend the benchmark
artifact btw as you go (not the live demo one, the previous one)").
**Assistant interpretation:** Measure the merged SIMD work on x86-64 the way CTK-006 measured the scalar backend.
**Inferred user intent:** Durable numbers for the SIMD backends and for ctk-c on x86-64, for the dashboard and the report.
**Commit (code):** see the commit that adds this step.

### What I did
- `scripts/50-simd-timing.sh CTKC_DIR`: waits for a quiet machine, holds `~/.cache/ctk-timing.active`, builds, then
  three times `node apps/wasm/bench/run.ts --simd --no-build --extra ours=… --extra ours-checked=… --extra ctkc=…`.
  `CTKC_DIR` held ctk-c's modules (ctk-008/c at a5a90b5, before PR #7's review fixes) compiled by this branch's
  x86-64 backend. Runs started 10:08:32, 10:24:20 and 10:42:25; done 11:02:39; exit 0; every checksum agreed.
- `scripts/51-combine-simd.ts`: CTK-006's `12-combine-runs.ts` covers four fixed engines; this one combines every
  engine in the files and prints the pairwise ratios. Results in `apps/wasm/bench/results/2026-12-06-simd{,-2,-3}.{json,md}`.

### Why
- Three runs and the smallest median: an interfering process only ever makes a median slower.

### What worked
Geometric means relative to native clang -O2 (13 benchmarks):

| engine | gm |
|---|---:|
| native-novec | 1.136 |
| ours | 1.149 |
| ours+simd | 1.077 |
| ours-checked | 1.213 |
| ours-checked+simd | 1.139 |
| wazero-compiler | 2.187 |
| wazero-compiler+simd | 1.849 |
| ctkc (ctk-c → our backend) | 1.283 |

Pairwise: ours/native-novec 1.011; ours/wazero 0.525; ours-checked/ours 1.055; ours+simd/ours 0.937;
ours+simd/wazero+simd 0.583; ours-checked+simd/ours-checked 0.940; wazero+simd/wazero 0.845; ctkc/ours 1.116.

### What didn't work
- My mistake: run 3 overlapped my PR #7 gate run (CTK-008 `scripts/27-pr7-review-gates.sh`, started about 10:50
  without waiting for the timing flag). The load average at the end of run 3 was "3.76 5.38 3.89". Runs 1 and 2
  started at load 1.72 and 1.74 (other agents' work). The minimum-median combination keeps the faster runs. Cells
  where all three runs were disturbed would read slow, never fast.

### What I learned
- SIMD helps where clang vectorizes loops over arrays: matmul 1.64 → 0.92 (faster than native clang -O2, which also
  vectorizes, with SSE2 only), jacobi2d 2.10 → 1.70, nbody 1.17 → 1.01, sieve 1.16 → 1.06.
- It hurts on chacha20 (1.30 → 1.48) and sha256 (1.17 → 1.22). There clang's `-msimd128` output is mostly shuffles
  and lane moves around scalar rotates; wazero shows the same on chacha20 (1.97 → 2.15).
- ctk-c's large x86-64 losses are matmul (2.64 against ours 1.64) and jacobi2d (3.11 against 2.10): loop
  nests where clang's wasm arrives with strength-reduced, unrolled inner loops that our backend does not recreate.
  On the P4 those two cost far less.

### What was tricky to build
N/A

### What warrants a second pair of eyes
- The ctkc column is ctk-c before PR #7's review fixes. The fixes' gate compares ctk-c's 13 modules before and after.
  If they changed, the ctkc column needs a rerun.

### What should be done in the future
- chacha20 and sha256 with SIMD: look at our lowering of the shuffles and lane moves clang emits there.
- The dashboard (Data artifact 17c01e0e…): an x86-64 SIMD dataset and section (CSV from `51-combine-simd.ts --csv`).

### Code review instructions
- `node ttmp/2026/12/06/CTK-009--*/scripts/51-combine-simd.ts apps/wasm/bench/results/2026-12-06-simd.json apps/wasm/bench/results/2026-12-06-simd-2.json apps/wasm/bench/results/2026-12-06-simd-3.json`

### Technical details
- Machine: i7-1165G7, intel_pstate powersave/balance_performance, turbo on; clang 18.1.3, wazero v1.9.0, node v24.18.0.
