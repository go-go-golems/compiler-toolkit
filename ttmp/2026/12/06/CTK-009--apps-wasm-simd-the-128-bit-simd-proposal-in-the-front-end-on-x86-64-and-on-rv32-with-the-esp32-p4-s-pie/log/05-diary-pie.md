---
Title: 'Diary: PIE'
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
LastUpdated: 2026-12-06T09:11:01.147242444-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: PIE

Phase S4 of CTK-009: the ESP32-P4's PIE (Espressif's 128-bit vector extension, `xesppie`) for apps/wasm's RV32
backend. A: what PIE does and costs, measured on the board; B: the useful subset in `packages/rv32` (encoder,
disassembler, emulator, cycle model); C: the decision, from those numbers, and the lowering if it pays off.

## Step 1: The task, what is already known about PIE, and the plan

I read the brief's documents and looked for what earlier work on this board already measured. Three facts change
the plan before any probe runs: ESP-IDF's lazy PIE context switch does not save q3 and swaps SAR with FFT_BIT_WIDTH on
restore; PIE's address operands are limited to 16 x registers; and gb-riscv32's PIE renderer measured about 2.5
cycles per PIE operation with no overlap with scalar work, which is a poor exchange rate against 1-cycle scalar
instructions for i32x4 lanes. The probe has to settle the rest (saturation, alignment, shifts, exact costs).

### Prompt Context
**User prompt (verbatim):** "Can we add SIMD support too? and PIE for rv32 esp32-p4?"
**Assistant interpretation:** (the coordinator's brief for S4) probe PIE on the board (semantics, CSRs, cycle costs);
teach `packages/rv32` the useful subset (encoder byte-identical to the IDF assembler, disassembler matching objdump,
emulator, cycle model); decide per Wasm SIMD op whether PIE beats S3's four-word split, estimate the 9 `-msimd128`
benchmarks, and implement the lowering only as far as the measurements justify.
**Inferred user intent:** speed for Wasm SIMD on the P4 if PIE can give it, and honest evidence if it cannot.
**Commit (code):** N/A

### What I did
- Worktree `compiler-toolkit-wt/pie`, branch `ctk-009/pie` at b0c4cbf; `npm ci` (rc 0).
- Read: CTK-009 `reference/01-simd-in-the-ir.md` ("RV32 (S3)", "What S4 can rely on"), the coordinator's diary Steps
  1-3, S3's diary Step 4; CTK-007 `reference/03-esp32-p4-hp-core-instruction-set-probe.md`, `isa_probe.{S,c}`,
  `exec.c`, scripts 40, 41, 72 and 92; `packages/rv32` (`isa.ts`, `decode.ts`, `emu.ts`, `cycles/model.ts`,
  `tools/gas-check.ts`, `test/corpus.ts`).
- ESP-IDF 5.4.2 `components/freertos/FreeRTOS-Kernel/portable/riscv/portasm.S`, `pie_save_regs` /
  `pie_restore_regs` (lines 261-325), and the same file in IDF 5.5.4.
- The mnemonics the IDF assembler knows: `strings riscv32-esp-elf-as | grep '^esp\.'` gives 360 names (vadd/vsub/
  vmul/vmin/vmax/vcmp for s8/u8/s16/u16/s32/u32, andq/orq/xorq/notq, vsl.32/vsr.s32/vsr.u32, vsld/vsrd, movi.N.a/.q,
  vldbc, vldext, vzip/vunzip, src.q, ...). A sample of 64 assembled with `-march=rv32imafc_zicsr_zifencei_xesppie`
  and disassembled: opcodes 0x3b, 0x5b and 0x5f; `esp.vld.128.ip q1,a0,-16` disassembles as `q1,a0,4080`.
- Earlier PIE work on this board: gb-riscv32 GBRV-001 `log/07-diary-pie-renderer.md` and its platform reference,
  section 7; ds-js-os tickets PICOCALC-TYPED-PIE, -PIE-LOOPS, -SIMD-LAB (they assume `esp.vsub.s16` saturates).

### Why
- The probe's design depends on how PIE is enabled (lazily, per task) and which registers survive a task switch.

### What worked
- N/A (reading)

### What didn't work
- N/A

### What I learned
- **IDF's PIE save/restore is incomplete** (5.4.2 and 5.5.4 alike): `pie_save_regs` stores q0, q1, q2, q4, q5, q6,
  q7 (no q3), and `pie_restore_regs` writes the saved low 4 bits (FFT_BIT_WIDTH) into SAR and the SAR bits into
  FFT_BIT_WIDTH. Both matter only when PIE ownership moves to another task on the same core and back (lazy saving);
  our core-1 worker is the only PIE user today. A compiler register class should still leave out q3, and code should
  set SAR right before each use rather than keep it live across calls.
- **Address registers:** PIE's loads and stores encode the address register in 4 bits: x8-x15 and x24-x31 only
  (GBRV-001's probe of the assembler). A lowering must put addresses in s0-s1, a0-a5, s8-s11 or t3-t6.
- **Earlier timings** (GBRV-001, from C loops, 16 ops in a row): andq, vcmp.eq.u8, vunzip.8, src.q.qup ~2.49 cycles
  each, dependent or not; vld.128 3.41; vldbc.16 3.33; vst.128 2.00; scalar instructions add to PIE time instead of
  overlapping. To be re-measured here with pure assembly loops.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- The IDF save/restore bugs: if another task on core 1 ever uses PIE, q3 and SAR of our code can change under it.

### What should be done in the future
- Report the q3/SAR bugs upstream (not in this phase's scope).

### Code review instructions
- `sed -n 255,330p ~/esp/esp-idf-5.4.2/components/freertos/FreeRTOS-Kernel/portable/riscv/portasm.S`

### Technical details
- Plan: (A) a `pie` firmware command that runs host-assembled code with a data buffer under a trap handler, on core
  1, with PIE enabled; host scripts 40+ (semantics with random and edge inputs; cycle microbenchmarks); (B) the
  subset in `packages/rv32`; (C) the decision from the measured costs and the benchmarks' dynamic op mix.

## Step 2: A `pie` probe command in the firmware, and the first board session

I added a firmware command that runs host-assembled PIE code on core 1 with a data buffer in and out, under the ISA
probe's trap handler, and a host script that collects raw results (semantics on random and edge inputs, alignment,
cycle loops) for offline analysis. One board session of about seven minutes gave everything needed: every PIE
operation probed issues at one per cycle, the same rate as a scalar ALU instruction; vector adds and subtracts all
saturate; loads ignore the low four address bits but stores do not. A second script replays every recorded case
through `packages/rv32`'s new PIE semantics (`src/pie.ts`): 177 probes, 0 with differences.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Part A: find out on the chip what PIE does and costs.
**Inferred user intent:** facts to decide on, not assumptions from other chips.
**Commit (code):** N/A yet

### What I did
- Firmware (`apps/wasm/p4/firmware/main/`): `pie_probe.c` (command `pie HEX DOFF DLEN [REPS [SLEN]]`), `pie_probe.S`
  (`pie_call` saves ra, sp, gp, tp, s0-s11; `pie_pad` restores them after a trap and returns 0xDEAD0000); `exec.c`
  exports its code page (`exec_page`); `p4.h` shares `isa_trap_t`/`isa_trap_entry` with `isa_probe.c`. On core 1 the
  job copies the blob into the page, writes back/invalidates the caches, executes `esp.zero.q q0` once so that
  ESP-IDF's lazy handler makes the worker task PIE's owner, masks interrupts, checks CSR 0x7F2 (PIE state) is on, and
  calls the code with mtvec = `isa_trap_entry`.
- Build: `bash ttmp/2026/12/05/CTK-007--*/scripts/72-r3-firmware.sh native` (rc 0, `p4wasm.bin binary size 0x61350`).
- Board session 09:22:46-09:30:01 (lease `ctk-009-pie`): `idf.py ... app-flash` ("Chip is ESP32-P4 (revision v1.3)",
  "Hash of data verified."); `40-pie-probe.ts smoke`, `mem`, `sem --cases 36`, `time`, then `line`, `mem --only
  'neg|odd'`, `time --only ...` (session-2 probes added while holding the lease). Raw records in the scratchpad,
  `s4/board1/{mem,mem2,sem,time,time2,line}.jsonl` (602 records).
- `scripts/41-pie-check.ts` replays each record through `pieExec` (new `packages/rv32/src/pie.ts`) and compares every
  q register, a2-a5, SAR, SAR_BYTES, CFG, FFT_BIT_WIDTH (sem) or the buffer, q registers and address register (mem).
- Encodings: a field probe (scratchpad `pie/fields/probe.mjs`) assembles operand variants with the IDF `as` and
  recovers each operand's bit positions.

### Why
- One generic runner keeps all probe logic on the host: no reflash per question, and the same bytes run on the
  board and (later) in the emulator.

### What worked
- `smoke`: PIE state 3 (dirty) in the probe; boot values SAR 0, SAR_BYTES 0, CFG 0x1, FFT_BIT_WIDTH 0, q1-q7 zero.
- `41-pie-check.ts mem.jsonl mem2.jsonl sem.jsonl`: `177 probes, 0 with differences` after six rounds of fixing my
  hypotheses (below).
- Timing (`time.txt`, L = 200 loop iterations of 16 copies, 4th call; empty loop 680 cycles): every PIE instruction
  probed, dependent or not, takes the same 3684 cycles as 16 `addi` per iteration, i.e. **1 cycle each**; scalar and
  PIE instructions do not dual-issue (`vadd + 1 addi` 2 cycles, `+ 4 addi` 5).

### What didn't work
- First field probe: `spawnSync .../riscv32-esp-elf-as ENOBUFS` (8192 candidate lines' errors exceed the default
  1 MB pipe buffer); fixed with `maxBuffer: 1 << 28`.
- First dry run of the probe script: `Error: illegal operands 'esp.movx.r.sar t2'`: `movx` and every PIE address
  operand take only x8-x15 and x24-x31; the probes use t4 instead. Same for `esp.vld.128.ip q2,s2,0` (s2 = x18).
- Hypotheses that the board refuted (each fixed in `pie.ts`): `vabs` saturates (it wraps: abs(-128) = -128);
  `vst.128` rounds the address down like `vld.128` (it does not); `vsl/vsr` with SAR >= 32 give 0 (they use SAR mod
  32); `vldbc.N.ip`'s increment is the assembler's immediate (the core adds field x N while `as` writes imm / 4 for
  every N); CFG keeps 2 bits (it keeps bits 0-1 and 4-8, mask 0x1f3).

### What I learned
- **Semantics** (all matched case for case): `vadd/vsub.{s,u}{8,16,32}` saturate, with no shift; `vmul.{s,u}{8,16}`
  = (a·b) >> SAR, saturated; `vmul.s16.s8xs8` / `vmul.s32.s16xs16 qlo, qhi, a, b` = the widened products of the low
  / high halves, >> SAR (Wasm's extmul, both halves at once); `vcmp.{eq,lt,gt}` give all-ones lanes; `vmin/vmax`
  exact; `vabs` wraps; `vsl.32/vsr.s32/vsr.u32` shift by SAR mod 32; `vsld.N/vsrd.N qd, qa, qn` shift each lane by
  the signed low 4/5/6 bits of qn's lane (left / right, arithmetic); `vsadds/vssubs` add a scalar's low lane bits with
  saturation; `vsat` clamps to [min, max] of two scalars; `vclamp.s16 k` to [-2^k, 2^k-1]; `vext` widens both halves;
  `vzip/vunzip` interleave / deinterleave {qb:qa}; `srci/slci.2q qy, qw, k` shift {qy:qw} by k+1 bytes;
  `src.q qd, qa, qb` = bytes SAR_BYTES.. of {qb:qa}; `movi.N.a` zero-extends a lane, `movi.N.q` replaces one.
- **Memory:** `vld.128`, `ld.128.usar` (which sets SAR_BYTES = addr & 15) and `vldext` ignore the low 4 address bits;
  `vld.l/h.64` the low 3; `vldbc.16/.32` the low 1/2. **Stores are exact at any address** (`vst.128`, `vst.l/h.64`),
  including across a 64-byte cache line, in PSRAM and internal RAM. No access trapped.
- **Costs:** 1 cycle per instruction; result latency 2 for `vmul*` (dependent chain 1.88/instr), PIE loads (load-use
  as scalar loads) and `movi.32.a` to a scalar consumer (including a store's data); a load after a store to the
  same 16 bytes pays 2 cycles (`vst + vld same` 4 cycles per pair, `sw x4 + vld same` 7 per 5), as the scalar model's
  storeLoadSame; 4 `movi.32.q` into one register then a use: 5 cycles, no stall.

### What was tricky to build
- Enabling PIE before masking interrupts: ESP-IDF turns PIE on only through its illegal-instruction handler; a task
  switch between that and the mask would turn it off again, so the runner re-checks the state CSR.

### What warrants a second pair of eyes
- GBRV-001 measured ~2.5 cycles per PIE operation from C loops; these pure-assembly loops give 1.0. The probe's loop
  is 16 copies + `addi`/`bnez`, the same for the scalar control rows, which also give 1.0.

### What should be done in the future
- Open: what CFG's bits do (every probe ran with CFG = 1); SAR 36-63 for `vsl/vsr` (tested 0-35).

### Code review instructions
- `apps/wasm/p4/firmware/main/pie_probe.c`, `pie_probe.S`; scripts `40-pie-probe.ts`, `41-pie-check.ts`;
  `packages/rv32/src/pie.ts`.
- Re-check offline: `node --conditions=ctk-source scripts/41-pie-check.ts .../s4/board1/{mem,mem2,sem}.jsonl`.

### Technical details
- Encoding facts from the field probe: x-register fields are 4 bits (x8-x15 -> 0-7, x24-x31 -> 8-15); q fields 3 bits;
  `vld.128.ip` imm -2048..2032 step 16 in 7 bits (bits 9, 20-23, 28-29... see `fields/out1.json`); `movi.32.a` lane
  in bits 18 and 22.

## Step 3: Does PIE pay off for Wasm SIMD? The op mix, the costs and the decision

With PIE's semantics and costs known, I measured what the 9 `-msimd128` benchmarks actually execute, costed every
executed SIMD op in both forms, and estimated the effect. A PIE lowering that keeps integer v128 values in q registers
would bring the SIMD builds from 1.020 to 0.990 of the scalar builds (geomean, optimistic: no PIE stalls counted); an
unreachable bound with free conversions is 0.938. The decision is not to build the lowering in S4; it is written in
the reference document `reference/02-pie-on-the-esp32-p4-semantics-and-costs-measured.md`, section 8.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Part C: decide per op whether PIE beats the split, estimate on the cycle model, and
implement only if the gain is real.
**Inferred user intent:** spend the lowering effort only where the numbers say it pays.
**Commit (code):** N/A (scripts and docs; committed with the probe, see Step 4)

### What I did
- `scripts/42-simd-opmix.ts` (new): runs `bench_run(n)` of each SIMD module on the interpreter with every `v128.*`
  op's eval wrapped by a counter, and the same call on the emulator with CycleModel(P4_V1). Commands:
  `node --conditions=ctk-source --stack-size=4000 42-simd-opmix.ts .../s3/bench --only fannkuch,crc32,quicksort --jobs 3 --out .../s4/opmix/a.json`
  and the same for `matmul,sieve,jacobi2d,nbody,sha256,chacha20` (`b.json`), n = P4 n / 64. Both printed
  `0 checksums differ between the interpreter and the emulator`.
- `scripts/43-split-costs.ts` (new): S3's instructions per SIMD op, from the test harness's one-function-per-op module
  compiled with `compileRv32Image` (619 functions).
- `scripts/44-pie-estimate.ts` (new): op mix × (split − PIE) with a cost table that must cover every executed op
  (it throws otherwise); estimates A (integer v128 in q, f64 stays split) and U (cheaper form per op, free moves).
- Reference document written (sections 1-9) and tasks.md's S4 section.

### Why
- S3's static counts (428 SIMD instructions) say nothing about where time goes; the dynamic mix does.

### What worked
- The op mix (excerpt): chacha20 runs 1855744 SIMD ops at n = 11 (extract_lane 346368, shl/shr_u/or 225280 each,
  add 205568, xor 197120, replace_lane 171776, word rotations 174592); sieve 8912903 (add, load32_zero and two
  extends 2097152 each); fannkuch 3743798 (extract_lane 988426, add/const/splat ~545000 each); matmul, nbody and most
  of jacobi2d are f64x2 (no PIE form).
- The estimate (`44-pie-estimate.ts .../s3/simd-bench/div8.json .../a.json .../b.json`):
  `geomean over 9, cycles relative to the scalar build: split 1.020, A 0.990, U 0.938`; per benchmark A saves
  11.67% (chacha20), 8.84% (sha256), 3.04% (sieve), 1.69% (fannkuch), -0.67% (jacobi2d), ~0 elsewhere.

### What didn't work
- N/A

### What I learned
- The ops that dominate the benchmarks (32-bit adds, lane extracts/replaces, splats, word-granular shuffles) are
  exactly the ones PIE is worse at: they are free or 4 instructions split, and PIE has no wrapping add (7
  instructions) and charges 1 cycle plus a stall per lane move.
- PIE's big wins (8/16-bit lane arithmetic, compares, min/max, extends, extmul, i16x8.mul: 20-60 split instructions
  to 1-3) are rare in these C benchmarks under clang's auto-vectorizer.

### What was tricky to build
- Costing "in context": the harness functions include ABI moves (a v128 result leaves in a0-a3), so extract/replace
  lanes and splats show 1-4 `mv` where inside a function they are renaming (0). The table uses the in-context costs
  and favours PIE where unsure (constants costed 4 split / 1 PIE, no PIE stalls).

### What warrants a second pair of eyes
- sieve's 3% comes from `i16x8.extend_low_i8x16_u` (split 20) after `v128.load32_zero`, where three lanes are zero
  and the split's real cost is probably lower; the estimate is optimistic there.

### What should be done in the future
- Revisit with a benchmark of 8/16-bit integer kernels (image filter, quantized dot products) before building a
  lowering; the per-op table in the reference says where PIE wins.

### Code review instructions
- Reference section 7-8; `scripts/44-pie-estimate.ts`'s cost table against `43-split-costs.ts` output and section 6.

### Technical details
- Raw data: scratchpad `s4/opmix/{a,b}.json`, `split-costs.txt`.

## Step 4: packages/rv32 learns the measured PIE subset

Part B: the 124 PIE instructions whose behaviour the board showed (everything `pie.ts` executes) are now encoded,
decoded, disassembled, emulated and costed by `packages/rv32`. The instruction table is not written by hand: a tool
derives every operand field from GNU as itself and checks 24 random operand sets per instruction against `as` and
`objdump`. Committed as 2b65b24's successor (Step 5 lists the gates and the commit).

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Part B: encoder byte-identical to IDF `as` with xesppie, disassembler matching objdump,
emulator with the measured semantics, cycle model with the measured costs; existing encodings and costs unchanged.
**Inferred user intent:** a machine layer that can carry PIE code once a lowering wants it, checked like the rest.
**Commit (code):** see Step 5

### What I did
- Which subset and why: the instructions a compiler of integer SIMD would emit and whose semantics the probe
  verified (moves and memory, lane arithmetic on six types, compares, multiplies incl. widening, saturating scalar
  ops, clamps, abs, bitwise, shifts, permutes; list in the README). Not the FFT, QACC/XACC accumulators or fused
  load-compute forms: unmeasured and not needed for Wasm semantics.
- `tools/pie-table.ts` (new): for each mnemonic and its operand kinds (q, x, i) it scans the immediates `as` accepts
  (-4096..4095), assembles one variant per operand bit to find where each bit lands, takes match = the all-zero form
  and mask = the non-operand bits, then checks 24 random samples per instruction (2976) against `as` and records
  word and objdump text in `test/fixtures/pie-gas.json`; writes `src/pie-ops.ts`. `--check` regenerates in memory and
  compares.
- `src/pie.ts`: `encodePie` (with as's operand checks: PIE registers, ranges, steps), `decodePie`, `formatPie`
  (objdump's text: negative immediates modulo the range, `q0,a2,4080`), `printPie`, `pieRegs` (sources and
  destinations for interlocks: x 0-31, q 32-39, latencies 2 for vmul*/loads/movi.*.a), `PIE_NAMES`, `PIE_OPCODES`.
- Wiring: `Inst.args` and `Fmt 'PIE'` (isa.ts); `form()` encodes PIE (rvc.ts); `decode32`/`format` (decode.ts);
  `printInst` (print.ts); `Machine({ pie: true })` executes PIE through `pieExec`, `lastAddr` = the access's start,
  loads/stores counted (emu.ts; without the option a PIE word stays an illegal instruction); `CycleModel`: K_PIE with
  all sources' interlocks, per-destination latencies, PIE loads/stores through the data cache, and a 16-byte
  store-to-load check that only applies when a PIE access is involved (cycles/model.ts).
- `test/pie.test.ts` (7 tests) and `test/fixtures/pie-board.json` (`scripts/45-pie-board-fixture.ts`: the first case
  of each of the 288 sem records and all 146 mem records). README: PIE section, checks table, limitations.

### Why
- Deriving the table from `as` makes a transcription error impossible to miss: the 2976 samples are checked against
  the toolchain and replayed in `npm test` without it.

### What worked
- `node --conditions=ctk-source tools/pie-table.ts`: `124 instructions, 2976 samples, 0 differ`; `--check`:
  `table and fixture up to date`.
- `node --conditions=ctk-source --test test/pie.test.ts`: `tests 7, pass 7`.
- `npm test` (root): apps/wasm `tests 232, pass 232, fail 0` in both modes; packages/rv32 `tests 35, pass 35`;
  `npm run test:dist -w packages/rv32`: `tests 35, pass 35`, rc 0.
- `tools/gas-check.ts --no-write`: `706324 lines against objdump -M no-aliases, 0 differ`; `256 units, 705948
  instructions ... 0 differ`.
- `05-rv32-images.ts images .../s3/bench/scalar`: identical to S3's `images-merge.txt` (`diff` empty).

### What didn't work
- `tools/pie-table.ts` first run: `Error: esp.vsadds.s32: the all-zero form does not assemble: esp.vsadds.s32 q0, q0, s0`:
  vsadds/vssubs exist for s8, u8, s16, u16 only; the list now has those four.
- First test run: `actual: 1604, expected: 1600` (the assembler pads the function) and `actual: 0.8749999999999997,
  expected: 1` for a dependent vmul chain: the loop's addi/bnez hide one of the eight stalls per iteration (7, not 8);
  then `actual: 6.999999999999997` (the model's cycles are float sums): the assertions round.

### What I learned
- objdump prints a negative PIE immediate as its value modulo the immediate's range (vld.128.ip -16 → 4080,
  vldbc.8.ip -4 → 1020, vld.l.64.ip -8 → 2040, vldext.s8.ip -16 → 240).
- `vldext.T.ip`'s immediate is only 4 bits (-128..112 step 16); `vldbc.N.ip`'s is 8 bits of 4 (-512..508).

### What was tricky to build
- Keeping scalar cycle counts bit-identical while adding a 16-byte store-to-load rule: the scalar path still compares
  words, and only a PIE store (`lastStoreWide`) or a PIE load uses 16-byte blocks; `test/cycles.test.ts`'s exact
  counters on every C fixture still pass.

### What warrants a second pair of eyes
- `CycleModel` charges a 16-byte access that crosses a 64-byte line as one cache access (rare; unmeasured).

### What should be done in the future
- If a PIE lowering comes: `Inst.args` is the emitter's interface; the register allocator must keep PIE address and
  scalar operands in x8-x15/x24-x31.

### Code review instructions
- `packages/rv32/src/pie.ts` (encoding section and `pieRegs`), `src/cycles/model.ts` (K_PIE), `tools/pie-table.ts`.
- `cd packages/rv32 && node --conditions=ctk-source --test test/pie.test.ts`; with the toolchain also
  `node --conditions=ctk-source tools/pie-table.ts --check`.

### Technical details
- Gate logs: scratchpad `s4/gates/{npm-test,rv32-dist,gas-check}.log`, `images-after.txt`.

## Step 5: Gates for the packages/rv32 commit, and where S4 stands

Every gate of the brief passed on the working tree with Step 4's changes, so the PIE support was committed. S4 ends
here: PIE is measured and documented, `packages/rv32` supports the measured subset, and the PIE lowering was decided
against with numbers (Step 3). The board lease was released at 09:30:01 and not taken again.

### Evidence and commits
- `npm test` (root): apps/wasm `tests 232, pass 232, fail 0` in both modes; packages/rv32 `tests 35, pass 35`;
  `npm run test:dist -w packages/rv32`: `tests 35, pass 35`.
- `scripts/04-spec-engines.sh .../s4/gates/spec`: interp, rv32, emu `v1: 18830 passed, 0 failed`, `v2: 52811 passed,
  0 failed`; native and checked `v1: 18830 passed`, `v2: 28133 passed, 0 failed` + `24678 unsupported` (as before).
- Scalar images (`05-rv32-images.ts images .../s3/bench/scalar`): `diff` with S3's `images-merge.txt` empty.
- `scripts/02-bench-checksums-fingerprint.sh .../s4/gates/bench-gate`: all 13 `ours ok … ours-checked ok`,
  `fingerprinted builds: 26`, `builds that throw: 0`; fingerprint `diff` with `s3/final/bench-gate`: empty.
- `scripts/07-simd-bench.ts .../s3/bench --div 8 --jobs 3`: `0 checksums differ`, geomean 1.020; every cycles,
  instret, checksum and code-bytes field equal to S3's `div8.json` (13 benchmarks).
- `scripts/06-v128-mutations.ts`: `0 mutations not caught by the unit tests (of 15)`.
- CTK-006 `scripts/26-compile-wasm-batch.ts --jobs 4 --backends rv32` over the corpus: `231 files`,
  `rv32: 231 ok, 0 throw`.
- `tools/gas-check.ts --no-write`: 0 differ (bytes and objdump text); `tools/pie-table.ts --check`: up to date.
- Commits: 2b65b24 (probe firmware, scripts 40/42-44, reference, decision); the packages/rv32 commit after this entry.

### Noteworthy decisions or failures
- The lowering is not built (Step 3); the follow-up line of S3's tasks is closed with that reference.

### Remaining requirements and next action
- Measured: PIE semantics (177 probes, 0 differences), costs (1 cycle/instr, latency 2 for vmul/loads/movi.a, store-
  to-load 2). Decided: no PIE lowering (estimate 0.990 vs split 1.020 of scalar, bound 0.938). Next, if wanted: a
  benchmark of 8/16-bit integer kernels to re-run `42-44` on before reconsidering; open questions in reference 02 §9.
