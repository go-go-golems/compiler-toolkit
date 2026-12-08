---
Title: 'PIE on the ESP32-P4: semantics and costs, measured'
Ticket: CTK-009
Status: active
Topics:
    - compiler
    - webassembly
    - simd
    - rv32
    - esp32-p4
DocType: reference
Intent: long-term
Owners: []
RelatedFiles:
    - Path: apps/wasm/p4/firmware/main/pie_probe.c
      Note: the `pie` command that runs the probes on core 1
    - Path: packages/rv32/src/pie.ts
      Note: PIE semantics as measured here; every probe case replays through it
    - Path: ttmp/2026/12/06/CTK-009--apps-wasm-simd-the-128-bit-simd-proposal-in-the-front-end-on-x86-64-and-on-rv32-with-the-esp32-p4-s-pie/scripts/40-pie-probe.ts
      Note: the probe collector (sem, mem, line, time)
    - Path: ttmp/2026/12/06/CTK-009--apps-wasm-simd-the-128-bit-simd-proposal-in-the-front-end-on-x86-64-and-on-rv32-with-the-esp32-p4-s-pie/scripts/44-pie-estimate.ts
      Note: the decision's estimate
ExternalSources: []
Summary: "What the ESP32-P4's PIE instructions do and cost, measured on the PicoCalc's chip (v1.3), and the decision whether apps/wasm's RV32 backend should lower Wasm SIMD to PIE: not now (geomean 0.990 of scalar at best on the 9 -msimd128 benchmarks, against 1.020 for S3's split)."
LastUpdated: 2026-12-06T10:30:00-05:00
WhatFor: "Writing or reviewing code that emits PIE; deciding whether a PIE lowering is worth it."
WhenToUse: "Before emitting any esp.* instruction, modelling its cost, or reopening the PIE lowering decision."
---

# PIE on the ESP32-P4: semantics and costs, measured

PIE (Espressif's 128-bit SIMD extension, `xesppie` in the IDF toolchain) adds eight 128-bit registers q0-q7, a few
control registers and about 360 `esp.*` instructions. This document records what the subset that matters for
WebAssembly SIMD does and costs on the PicoCalc's ESP32-P4 (chip revision v1.3, HP core at 360 MHz), measured with a
probe that runs host-assembled code on core 1, and from these facts decides whether apps/wasm's RV32 backend should
lower Wasm SIMD to PIE. Everything here was measured on 2026-12-06 unless marked as prior knowledge.

## 1. How it was measured

- Firmware: `apps/wasm/p4/firmware/main/pie_probe.c` + `pie_probe.S` add the console command
  `pie HEX DOFF DLEN [REPS [SLEN]]`: the code and its input are copied to exec.c's PSRAM code page, the caches are
  synchronized, PIE is enabled for the worker task on core 1 (ESP-IDF enables it lazily: the first `esp.*`
  instruction of a task traps and the handler makes the task PIE's owner), interrupts are masked, mtvec points at the
  ISA probe's trap handler, and the code is called REPS times with `a0` = data (PSRAM), `a1` = a 1 KiB internal-RAM
  buffer, `a2` = repetition. The reply is JSON: result, trap (mcause, mtval, mepc offset), PIE state CSR 0x7F2 before
  and after, mcycle per call, the data and SRAM bytes.
- Host: `scripts/40-pie-probe.ts` assembles every probe with `riscv32-esp-elf-as -march=rv32imafc_zicsr_zifencei_xesppie`
  and collects JSON lines:
  - `sem`: per instruction 36 cases (random lanes and edge values: 0, ±1, lane min/max, 0x80…, SAR 0-63); the probe
    loads q0-q3 and a2-a5, runs the instruction, and stores q0-q3, a2-a5, SAR, SAR_BYTES, CFG, FFT_BIT_WIDTH.
  - `mem`: loads and stores at offsets 0-15 (and ±16, 2032, register increments) in PSRAM and internal RAM, from a
    64-byte buffer of known bytes (0x40 + i, or 0xb0 + i for sign extension).
  - `line`: 16-byte and 8-byte stores across a 64-byte cache line, PSRAM and internal RAM.
  - `time`: a loop of L = 200 iterations of 16 copies of a body (8 or 4 copies for longer bodies), 4 calls, the
    minimum of calls 2-4, minus an empty loop; one copy's cycles are printed as `per body`.
- Check: `scripts/41-pie-check.ts` replays every recorded case through `pieExec` (packages/rv32 `src/pie.ts`) and
  compares every output byte. Final result over the sem and mem records:

```
$ node --conditions=ctk-source scripts/41-pie-check.ts s4/board1/mem.jsonl s4/board1/mem2.jsonl s4/board1/sem.jsonl
...
177 probes, 0 with differences
```

Board session: lease `ctk-009-pie` 09:22:46-09:30:01; `idf.py ... app-flash` ("Chip is ESP32-P4 (revision v1.3)",
"Hash of data verified."); firmware `v0.2.0-209-gb0c4cbf-dirty`. The `smoke` probe returned 0x55 with PIE state 3
(dirty) before and after, 1393 cycles.

## 2. Registers and operands

| item | measured |
|---|---|
| q0-q7 | 128 bits each, little-endian lanes (lane 0 = bytes 0..w-1). |
| SAR (`movx.r/w.sar`) | 6 bits (a write keeps `x & 63`); 0 in the worker task at start. |
| SAR_BYTES (`movx.r/w.sar.bytes`) | 4 bits; 0 at start; also set by `ld.128.usar.*` (= address & 15). |
| CFG (`movx.r/w.cfg`) | a write keeps `x & 0x1f3` (bits 0-1 and 4-8); 1 at start. What the bits control: open. |
| FFT_BIT_WIDTH | 4 bits; 0 at start. |
| PIE state CSR 0x7F2 | 0 off, 1 initial, 2 clean, 3 dirty; 3 inside the probe. |
| x operands of PIE | every address register and every x operand of `movx`, `movi.*.a`, `movi.*.q`, `vsadds`, `vsat` is a 4-bit field: only x8-x15 and x24-x31 (s0, s1, a0-a5, s8-s11, t3-t6). `as` rejects the others: `Error: illegal operands 'esp.movx.r.sar t2'`. |

Prior knowledge (GBRV-001, from the ESP-IDF 5.4.2 and 5.5.4 sources, not re-measured): ESP-IDF's PIE context
save/restore (`pie_save_regs`/`pie_restore_regs`) skips q3, and the restore swaps SAR and FFT_BIT_WIDTH. Code that may
be preempted by another task that uses PIE on the same core must not keep a live value in q3 and must set SAR before
each use. Interrupt entry turns PIE off (an ISR cannot use it without enabling it).

## 3. Memory instructions

All results below match `pieExec` byte for byte; no access trapped at any offset, in PSRAM or internal RAM.

| instruction | address used | effect |
|---|---|---|
| `vld.128.ip/xp q, r, imm/rx` | `r & ~15` | 16 bytes; then `r += imm` (-2048..2032, step 16) or `r += rx`. **Unaligned addresses are rounded down, silently.** |
| `ld.128.usar.ip/xp q, r, …` | `r & ~15` | as vld.128, and SAR_BYTES = `r & 15` (for `src.q`). |
| `vst.128.ip/xp q, r, …` | `r` exactly | **16 bytes at any address**, also across a 64-byte line (offsets 49, 56, 60, 63 in both memories). |
| `vld.l.64.ip / vld.h.64.ip` | `r & ~7` | 8 bytes into the low / high half; the other half is kept. |
| `vst.l.64.ip / vst.h.64.ip` | `r` exactly | 8 bytes from the low / high half, at any address (offsets 1, 3, 7, 9, 15, 57, 60, 63). |
| `vldbc.8/16/32.ip q, r, imm` | `r`, `r & ~1`, `r & ~3` | broadcast one lane. **The increment is `field × N` for vldbc.N**, while `as` encodes imm / 4 for every N: `esp.vldbc.8.ip q0, a2, 4` adds 1 to a2. |
| `vldext.{s8,u8,s16,u16}.ip qa, qb, r, imm` | `r & ~15` | 16 bytes widened: the low half's lanes to qa, the high half's to qb, sign- or zero-extended (checked with bytes 0xb0-0xef). |

Sixteen bytes at an unaligned address: `ld.128.usar.ip qa, r, 16; vld.128.ip qb, r, -16; src.q qd, qa, qb` (the
probe `ld.128.usar.ip/16+src.q` checks the pattern at offsets 0, 1, 5, 15).

## 4. Arithmetic, logic, compares

Types T: s8, u8, s16, u16, s32, u32 (lane width and signedness). SAR is the shift amount register.

| instruction | semantics (per lane) | wraps or saturates |
|---|---|---|
| `vadd.T qd, qa, qb` / `vsub.T` | a ± b | **saturates** to T's range, every T; SAR has no effect |
| `vmin.T` / `vmax.T` | min / max | exact |
| `vmul.{s8,u8,s16,u16} qd, qa, qb` | floor(a·b / 2^SAR) | saturates to T's range |
| `vmul.s16.s8xs8 qlo, qhi, qa, qb` / `vmul.s32.s16xs16` | the widened products of the low half's lanes to qlo, the high half's to qhi, each `>> SAR` (arithmetic) | exact at SAR 0: Wasm's extmul_low and extmul_high at once |
| `vcmp.{eq,lt,gt}.T qd, qa, qb` | all ones if true, else 0 | - |
| `vabs.{8,16,32}` | \|a\| | wraps: abs(-128) = -128 (Wasm's abs) |
| `andq/orq/xorq qd, qa, qb`, `notq qd, qa` | bitwise | - |
| `zero.q q` | 0 | - |
| `vsadds.T / vssubs.T qd, qa, rx` | a ± (rx's low lane bits, as T) | saturates |
| `vsat.T qd, qa, rlo, rhi` | clamp to [min(lo,hi), max(lo,hi)] of the scalars as T | - |
| `vclamp.s16 qd, qa, k` | clamp to [-2^k, 2^k - 1] | - |
| `vext.{s8,u8,s16,u16} qlo, qhi, qa` | the low half's lanes widened to qlo, the high half's to qhi | - |

**There is no wrapping add or subtract.** Wasm's `i8x16.add`, `i16x8.add`, `i32x4.add` and the subs wrap; on PIE each
takes about seven instructions (unsigned saturating add, the saturating difference with ~a, a compare for the carry
lanes, two corrections, an or). There is no 32-bit lane multiply (`vmul` exists for 8- and 16-bit lanes and as the
widening forms).

## 5. Shifts, permutes, lane moves

| instruction | semantics |
|---|---|
| `vsl.32 / vsr.s32 / vsr.u32 qd, qa` | shift every 32-bit lane by `SAR & 31` (SAR 32-35 shift by 0-3; 36-63 not tested) |
| `vsld.{8,16,32} qd, qa, qn` | shift each lane by the signed count in qn's lane (its low 4/5/6 bits): positive left, negative arithmetic right |
| `vsrd.{8,16,32}` | the same with the count negated |
| `src.q qd, qa, qb` | bytes SAR_BYTES..SAR_BYTES+15 of the 32 bytes {qb:qa} |
| `srci.2q qy, qw, k` / `slci.2q` | the 32 bytes {qy:qw} shifted right / left by k+1 bytes, zeros in; both registers written |
| `vzip.{8,16,32} qa, qb` | interleave: qa = a0 b0 a1 b1 … (the low halves), qb = the high halves interleaved |
| `vunzip.{8,16,32} qa, qb` | qa = the even lanes of {qb:qa}, qb = the odd lanes |
| `movi.{8,16,32}.a q, rd, lane` | rd = the lane, zero-extended |
| `movi.{8,16,32}.q q, rs, lane` | the lane = rs's low bits; the other lanes kept |
| `movx.r/w.{sar,sar.bytes,cfg,fft.bit.width}` | read / write the control registers (widths in section 2) |

## 6. Costs

From `40-pie-probe.ts time` (two runs, the same numbers to within a few cycles). Empty loop 680 cycles; 16 `addi` per
iteration 3684 cycles, which prints as 0.94 per instruction once the loop overhead overlaps: read 0.94 as 1 cycle,
1.88 as 2.

| body (per copy) | cycles per copy | reading |
|---|---|---|
| any one of vadd, vsub, vmin, vmax, vcmp, andq/orq/xorq/notq, vabs, vsl, vsr, vsld, vext, vzip, vunzip, src.q, srci.2q, zero.q, vsadds, vsat, movi.*.a, movi.*.q, movx.w.sar, vld.128, vst.128, vld.l.64, vldbc, vldext, ld.128.usar; independent or as a dependent chain | 0.94 | **1 cycle each**, the issue rate of `addi` |
| vmul.s8 / s16 / u16, vmul.s32.s16xs16, dependent chain | 1.88 | result latency 2 for multiplies |
| vcmp + andq using it; movx.w.sar.bytes + src.q; movi.32.q ×4 + vadd using it | 1.88; 1.88; 4.75 | no stall |
| vld + vadd using it; vldbc.32 + vadd using it; usar + vld + src.q | 2.94; 2.88; 3.75 | PIE load-to-use latency 2 (1 stall), like `lw` |
| movi.32.a + `add` using it; movi.32.a + `sw` of it | 2.94; 2.88 | q-to-x move latency 2 |
| vadd + 1 / 2 / 4 `addi`; vadd + `lw`; vadd + `mul`; 8 × (vadd, addi) | 1.94 / 2.94 / 4.94; 1.94; 1.94; 1.88 | **no dual issue**: a PIE instruction takes an issue slot like any other |
| vst + vld of the same 16 bytes; vst + `lw` of it; 4 `sw` + vld of them | 3.88; 3.88; 6.75 | store-to-load stall of 2, both directions |
| vst + vld elsewhere; 4 `sw` + vld elsewhere | 1.88; 4.76 | no stall |
| vld.128.ip +16 over a buffer | 1.00 | streaming from L1 |

GBRV-001 measured about 2.5 cycles per PIE operation in C loops; in assembly, as here, PIE issues one instruction per
cycle. What PIE buys is width (16 bytes per instruction), not a second pipeline.

## 7. Wasm SIMD on PIE, op by op

The split (S3) keeps a v128 as four i32 values in x registers; lane extracts, replaces, splats and word-granular
shuffles are register renaming there. A PIE lowering would keep integer v128 values in q registers. Costs in cycles on
the hot path, without bounds checks (the same in both); split = S3's instructions (`scripts/43-split-costs.ts`, ABI
moves removed); PIE = the sequence at 1 cycle per instruction, no stall counted (optimistic for PIE).

| Wasm op | split | PIE | PIE sequence / remark |
|---|---|---|---|
| i32x4.add / sub | 4 | 7 | PIE adds saturate: notq; vadd.u32; vcmp.gt.u32; vsub.u32; vssubs.u32; vsub.u32; orq |
| i32x4.mul | 4 | 16 | no 32-bit lane multiply: lanes out, 4 `mul`, lanes in |
| i32x4.extract_lane / replace_lane | 0 | 1 (+1 stall when used next) | movi.32.a / movi.32.q |
| i32x4.splat | 0 | 2 | zero.q; vsadds.s32 |
| v128.load | 4 | 3 (+1) | ld.128.usar.ip; vld.128.ip; src.q (Wasm addresses may be unaligned; vld rounds down) |
| v128.store | 4 | 1 | vst.128 (exact at any address) |
| v128.and / or / xor | 4 | 1 | andq / orq / xorq |
| v128.bitselect | 12 | 3 | xorq; andq; xorq |
| i32x4.eq / gt_u / le_u | 12 / 8 / 12 | 1 / 1 / 2 | vcmp (+ notq) |
| i32x4.shl / shr_u (scalar count) | 4 | 2 | movx.w.sar; vsl.32 / vsr.u32 (SAR & 31 is Wasm's count mod 32) |
| i16x8.extend_low_i8x16_u / i32x4.extend_low_i16x8_u | 20 / 6 | 1 | vext.u8 / vext.u16 |
| i8x16.load_lane / load_splat | 4 / 2 | 2 / 1 | lbu; movi.8.q / vldbc.8 |
| word-granular i8x16.shuffle (rotations, windows) | 0 | 2 | movx.w.sar.bytes; src.q |
| i8x16/i16x8 add, sub (wrapping) | 26 | 7 | as i32x4.add, on 8/16-bit lanes |
| i16x8.mul | 55 | 2 | vmul.s32.s16xs16 (SAR 0); vunzip.16 |
| extmul_low/high, dot | 59 | 1-3 | vmul.s32.s16xs16 / vmul.s16.s8xs8 |
| min/max, add_sat/sub_sat, abs | 16+ | 1 | vmin/vmax, vadd/vsub, vabs |
| f32x4, f64x2 | - | - | PIE has no floating point: these stay split |

PIE wins clearly on 8- and 16-bit lane arithmetic, compares, min/max, bitwise ops, extends and stores; it loses on
the 32-bit adds and subtracts, 32-bit multiplies, lane moves and splats, which the split gets for free or nearly so.

## 8. The decision

The dynamic op mix of the 9 benchmarks that have SIMD instructions (`scripts/42-simd-opmix.ts`: the SIMD
instructions executed by `bench_run(n)`, counted on the interpreter; split cycles on the emulator with
CycleModel(P4_V1); the checksums of both engines equal) times the costs above (`scripts/44-pie-estimate.ts`), scaled to
S3's n (07-simd-bench.ts, P4 n / 8):

- **A**, integer v128 values in q registers: every integer op takes its PIE form, f64x2 ops and the loads, stores
  and splats of the three f64 benchmarks stay split; lane moves are costed, calls are not.
- **U**, an upper bound: every op takes the cheaper form and moving a value between the forms is free.

| benchmark | SIMD ops executed | A saving | U saving | split / scalar | A / scalar | U / scalar |
|---|---|---|---|---|---|---|
| matmul | 2225760 | 0.00% | 0.69% | 0.988 | 0.988 | 0.981 |
| sieve | 8912903 | 3.04% | 3.81% | 1.005 | 0.974 | 0.966 |
| jacobi2d | 180330 | -0.67% | 0.74% | 1.008 | 1.015 | 1.001 |
| nbody | 24917 | 0.00% | 0.15% | 0.996 | 0.996 | 0.995 |
| fannkuch | 3743798 | 1.69% | 5.18% | 1.068 | 1.050 | 1.013 |
| sha256 | 245924 | 8.84% | 10.71% | 1.161 | 1.058 | 1.037 |
| chacha20 | 1855744 | 11.67% | 40.61% | 0.996 | 0.880 | 0.591 |
| crc32 | 2945 | 0.31% | 0.31% | 1.000 | 0.997 | 0.997 |
| quicksort | 32772 | 0.34% | 0.92% | 0.969 | 0.966 | 0.960 |
| **geomean** | | | | **1.020** | **0.990** | **0.938** |

**Decision: no PIE lowering in S4.** On these benchmarks a PIE lowering would bring the `-msimd128` builds from
1.020 to about 0.990 of the scalar builds (geomean), and that with every PIE stall left out: one stall per
`movi.32.a` that feeds the next instruction (346368 extract_lanes in chacha20's mix) takes chacha20's saving from
11.7% to about 5%. Even the unreachable bound U is 0.938. Nearly all of A's saving is two kernels (chacha20's rotates
and xors, sha256's byte loads and extends; sieve's 3% is its extends after a `load32_zero`, where the split's real
cost is likely below the 20 instructions of a full extend because three lanes are known zero). The 32-bit adds, lane
moves and splats that dominate the rest are cheaper split. Against that stands a change to the shared register
allocator (a q register class, 16-byte spill slots), address operands restricted to 16 x registers, SAR and SAR_BYTES
as global state between instructions, q3 unusable while ESP-IDF's context switch skips it, and a seven-instruction
emulation of every wrapping add. The numbers do not justify it.

What would change the decision: code whose hot loops are 8/16-bit integer arithmetic, compares, min/max, saturating
ops, extends/narrows and dot products (image and audio kernels, quantized inference), where PIE replaces 20-60 split
instructions with 1-3; measured with a benchmark of that kind first. A lowering could then start with a cost-based
choice per web of v128 values (q only where the web's ops gain more than its lane moves cost), keep f32x4/f64x2
split, and avoid q3.

## 9. Open questions

- What CFG's bits 4-8 control (every probe ran with CFG = 1).
- `vsl/vsr` with SAR 36-63 (tested 0-35).
- Whether ESP-IDF's q3/SAR save bugs are fixed in a later IDF than 5.5.4.
- The FFT and accumulator (QACC/XACC) instructions and the fused load/compute forms (`esp.vadd.s32.ld.incp` and
  similar): not probed (not needed for Wasm SIMD's semantics).
