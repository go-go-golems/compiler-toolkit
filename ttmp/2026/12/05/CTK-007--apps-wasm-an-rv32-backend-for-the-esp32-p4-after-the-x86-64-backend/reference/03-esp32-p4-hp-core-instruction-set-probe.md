---
Title: 'ESP32-P4 HP core: instruction set probe'
Ticket: CTK-007
Status: active
Topics:
    - compiler
    - wasm
    - riscv
DocType: reference
Intent: long-term
Owners: []
RelatedFiles:
    - Path: apps/wasm/p4/firmware/main/isa_probe.S
      Note: the probes, emitted with .insn, and the trap handler
    - Path: apps/wasm/p4/firmware/main/isa_probe.c
      Note: the probe table, expected results, the mtvec swap
    - Path: apps/wasm/p4/host/p4.ts
      Note: '`isa` command: runs the probe and prints the table'
ExternalSources: []
Summary: "Which RISC-V extensions the ESP32-P4's HP cores execute (measured on the PicoCalc's rev v1.3 chip): Zcb, Zcmp, Zcmt's CSR, A and the Espressif hardware loops yes; Zba, Zbb, Zbs, Zbc, Zbkb, Zicond, Zfa, Zfhmin no."
LastUpdated: 2026-12-05T22:03:12.677324137-05:00
WhatFor: "Choosing the instructions the RV32 backend may select for the P4 (CTK-007 design section 2, risk 'The ISA')."
WhenToUse: "Before adding an instruction-selection rule that uses an extension beyond rv32imafc."
---

# ESP32-P4 HP core: instruction set probe

## Goal

The RV32 backend (CTK-007) needs to know which instructions the ESP32-P4's high-performance cores execute, beyond
what ESP-IDF 5.4.2 compiles for (`-march=rv32imafc_zicsr_zifencei_xesppie`). This document records what a probe on
the board found, instruction by instruction, with the check of each result, so that selection rules can be gated on
facts.

## Context

- **Board:** the PicoCalc's ESP32-P4 (Waveshare ESP32-P4-WIFI6 core), chip revision v1.3, 360 MHz, both HP cores.
- **Firmware:** `apps/wasm/p4/firmware` (p4wasm), built `v0.2.0-13-g9862ad3-dirty`, ELF sha256 `431e5df90…`, on
  2026-12-05; ESP-IDF v5.4.2. The raw results are the `#JSON` lines of the `isa` console command (diary 04, Step 3).
- **Method.** Each probe is a small leaf function in `isa_probe.S` whose probed instruction is emitted with `.insn` and
  its machine encoding, so the firmware's `-march` does not matter. The encodings come from the IDF assembler with all
  extensions enabled (ticket `scripts/40-isa-probe-encodings.sh`) and are checked by disassembling the probe object
  (`scripts/41-isa-probe-verify.sh`); `cm.mva01s`/`cm.mvsa01`, `sext.b`/`sext.h`/`zext.h` (32-bit forms) and
  `fcvt.s.h` were hand-encoded and checked the same way.
- **Catching illegal instructions.** `isa_probe.c` masks interrupts on the probing core (`mstatus.MIE = 0`), points
  `mtvec` at a 64-byte-aligned handler in IRAM (on the P4's CLIC an exception jumps to `mtvec[31:6] << 6`), calls the
  probe, then restores `mtvec` and `MIE`. The handler records `mcause`, `mtval` and `mepc` and resumes at a landing
  pad that returns `0xDEAD0000` (restoring `sp`, `ra`, `s0`, `s1` for the probes that move the stack). So the whole
  probe runs in one boot, without ESP-IDF's panic handler. The FPU is enabled for the task first (ESP-IDF enables it
  lazily on the first F instruction), and `mstatus.FS` was 3 (dirty) during every probe, so a trapping F instruction
  is genuinely unknown to the core.
- Every trap was `mcause = 0x30000002`: exception code 2 (illegal instruction; the high bits are the CLIC's
  `mpp`/`mpil` fields), with `mtval` = the instruction's bits and `mepc` = the probed instruction's address. Both
  cores gave identical results.

## Quick Reference

| Extension | On the P4 | Probes (all with a checked result) | What it means for the backend |
|---|---|---|---|
| Zba (`sh1add`, `sh2add`, `sh3add`) | **no**, illegal | 3 | address arithmetic stays `slli` + `add` |
| Zbb (`andn`, `orn`, `xnor`, `clz`, `ctz`, `cpop`, `min[u]`, `max[u]`, `sext.b/h`, `zext.h`, `rol`, `ror`, `rori`, `orc.b`, `rev8`) | **no**, illegal | 18 | `i32.clz`/`ctz`/`popcnt` and rotates need sequences or helpers; Wasm's `i32.rotl` is 3-4 instructions; `extend8_s`/`extend16_s` are two shifts (or `c.sext.b`/`c.sext.h`, below) |
| Zbs (`bclr[i]`, `bext[i]`, `binv[i]`, `bset[i]`) | **no**, illegal | 8 | — |
| Zbc (`clmul`, `clmulh`, `clmulr`) | **no**, illegal | 3 | — |
| Zbkb (`pack`, `packh`, `brev8`, `zip`, `unzip`) | **no**, illegal | 5 | — |
| Zicond (`czero.eqz`, `czero.nez`) | **no**, illegal | 2 | `select` is a branch or the `neg`/`and` sequence |
| **Zcb** (`c.zext.b`, `c.sext.b`, `c.zext.h`, `c.sext.h`, `c.not`, `c.mul`, `c.lbu`, `c.lhu`, `c.lh`, `c.sb`, `c.sh`) | **yes**, all correct | 11 | 16-bit forms of byte/halfword loads and stores, `mul`, `not`, and the sign/zero extensions (`c.sext.b`/`c.sext.h` give `i32.extend8_s`/`extend16_s` in one 16-bit instruction even without Zbb) |
| **Zcmp** (`cm.push`, `cm.pop`, `cm.popret`, `cm.mva01s`, `cm.mvsa01`) | **yes**, all correct | 4 | prologues and epilogues in one 16-bit instruction each: `cm.push {ra,s0-s1},-32` saved and `cm.popret` restored `ra`, `s0`, `s1` and `sp` and returned |
| Zcmt (`jvt` CSR 0x017) | the CSR reads (0) | 1 (CSR only) | `cm.jt`/`cm.jalt` were not executed; the CSR's presence suggests Zcmt, unverified |
| Zfa (`fli.s`, `fminm.s`, `fmaxm.s`, `fround.s`, `froundnx.s`, `fleq.s`, `fltq.s`) | **no**, illegal | 9 | Wasm `f32.min`/`max` need the NaN fixup, and `floor`/`ceil`/`trunc`/`nearest` the `fcvt` round trip (design section 4.4) |
| Zfhmin (`fcvt.s.h`) | **no**, illegal | 1 | — |
| A (`amoadd.w`) | yes (in IDF's `-march`) | 1 | sanity check |
| Zicntr | `cycle`, `time`, `instret` all read in machine mode | 3 | |
| Espressif hardware loops (Xesploop, in IDF's `xesppie`) | **yes**, all four forms correct | 11 | see below |

Machine CSRs: `misa = 0x40901125` (RV32; A, C, F, I, M, U, X — no B), `mvendorid = 0x612` (Espressif),
`marchid = 0x80000003`, `mimpid = 1`.

**Hardware loops.** The six loop CSRs (0x7C6–0x7CB: `LOOP0_START`, `LOOP0_END`, `LOOP0_COUNT`, `LOOP1_*`) read as 0
in a task, and `HWLP_STATE` (0x7F1) reads 2 (clean: ESP-IDF's FreeRTOS port enables the unit for tasks and disables it
in ISRs). Four ways of setting up loop 0 all ran the body the requested number of times, and `LOOP0_COUNT` read 0
afterwards:

| Setup | Encoding (opcode 0b0101011) | Body runs | Expected |
|---|---|---:|---:|
| `esp.lp.setupi 0, 10, end` (count from an immediate) | `0x00a2502b` (count in [31:20], offset/2 in [19:15], funct3 5) | 10 | 10 |
| `esp.lp.setup 0, a1, end` with `a1 = 7` (count from a register) | `0x0045c02b` (offset/2 in [31:20], rs1, funct3 4) | 7 | 7 |
| `esp.lp.starti 0, start`; `esp.lp.endi 0, end`; `esp.lp.counti 0, 5` | `0x0060002b`, `0x0060102b`, `0x0050302b` | 5 | 5 |
| `csrw 0x7c6, start`; `csrw 0x7c7, end`; `csrw 0x7c8, 4` | standard CSR writes | 4 | 4 |

The loop body runs from the instruction after the setup (or `start`) to the instruction at `end`, inclusive; the
offsets are relative to the setup instruction. Bit 7 selects loop 0 or 1.

**Cost.** 1000 iterations of a two-instruction body took **2008 cycles** with `esp.lp.setup` (2.0 cycles per
iteration: zero overhead) and **4009 cycles** with the same body plus `addi` and a taken `bnez` (4.0 per iteration).
A hardware loop saves the counter update and the branch, two cycles per iteration on a short body.

## Usage Examples

```sh
source ~/esp/esp-idf-5.4.2/export.sh
idf.py -C apps/wasm/p4/firmware -B apps/wasm/p4/firmware/build build
tools/board-lock.sh acquire <role>        # gb-riscv32's lease script
idf.py -C apps/wasm/p4/firmware -B apps/wasm/p4/firmware/build -p /dev/serial/by-id/usb-1a86_USB_Single_Serial_5B61091051-if00 app-flash
node apps/wasm/p4/host/p4.ts isa --out isa.jsonl   # a table on stdout, the raw JSON lines in isa.jsonl
```

To probe another instruction: add its encoding to `scripts/40-isa-probe-encodings.sh`, a `P32`/`P16` line (or a
small function) to `isa_probe.S`, and a row with its operands and expected result to `probes[]` in `isa_probe.c`.

Consequences for the RV32 backend's target description (CTK-007 design section 2):

- Select from `rv32imafc` + **Zcb** + **Zcmp** (+ Zicsr, Zifencei). The `-march` for host-side assembly checks is
  `rv32imafc_zicsr_zifencei_zcb_zcmp`.
- Zcmp makes frames cheap in code size: `cm.push`/`cm.popret` replace the `addi sp` + `sw`/`lw` sequences of a
  prologue/epilogue. Their speed against the expanded sequence is still to be measured.
- No bit-manipulation extension: `i32.clz`, `i32.ctz`, `i32.popcnt`, rotates and `i64` versions of them are
  sequences or calls (the design's section 4.3 table already assumes this).
- No Zfa: the `f32.min`/`max` and rounding fixups of section 4.4 are needed as designed.
- Hardware loops work in tasks and cost nothing per iteration; a phase R4 candidate for counted inner loops, with the
  IDF state bug (`SOC_CPU_HAS_HWLOOP_STATE_BUG`) to respect if compiled code can be preempted inside a loop.

## Related

- CTK-007 design doc, sections 2 ("The target") and 10 ("Risks": the ISA).
- Diary `log/04-diary-p4-bring-up-and-baselines.md`, Steps 2–3.
- ESP-IDF 5.4.2: `components/riscv/include/riscv/csr_hwlp.h`, `components/riscv/vectors.S` (lazy coprocessor
  enabling), `components/freertos/FreeRTOS-Kernel/portable/riscv/portasm.S` (HWLP state per task).
