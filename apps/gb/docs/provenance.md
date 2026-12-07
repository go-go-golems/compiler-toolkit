# Provenance

Every part of this app (the repository go-go-golems/gb-riscv32 until CTK-022) was developed and measured in the lab,
[wesen/2026-12-04--gb-riscv32](https://github.com/wesen/2026-12-04--gb-riscv32), under docmgr tickets
(`ttmp/2026/12/04/GBRV-0xx--*`) whose designs and diaries explain why things are as they are. This repository was
made from the lab at commit 714a976 (ticket GBRV-012 here). Each source file names its origin in its header
("From: …").

| here | from | lab ticket |
|---|---|---|
| `runtime/` (CPU, PPU, dispatcher), `host/`, `compiler/sm83/sm83.ts`, `gen-interp.ts` | `runtime/`, `host/`, `recomp/sm83.js`, `recomp/gen-interp.js` | GBRV-001: compile Metroid II and Super Mario Land to RV32 on a serial-connected ESP32-P4 |
| `tests/cpu/` (the interpreter against the book's specification as oracle) | `tests/cpu/` (lab commit 2b13b8a) | GBRV-001 |
| `tests/pie/pie_check.c` | GBRV-001's `scripts/08-pie-span-host-check.c` | GBRV-001 |
| `compiler/frontend/discover.ts`, `regions.ts` | `recomp/discover.js`, `recomp/regions.js` | GBRV-002: region-based compilation (training heat and flow, groups of blocks) |
| `compiler/frontend/module.ts`, `sem.ts` | `hir/ours/module.js`, `sem.js` | GBRV-004: our own compiler (our regions as Host IR) |
| `compiler/frontend/records.ts` | `hir/p4/records.js`, `hir/p4/compile.js` | GBRV-004 Stage 3 |
| `compiler/rv32/encode.ts`, `rvc.ts` | `hir/p4/encode.js`, `rvc.js` | GBRV-006: a self-contained compiler, our encoder instead of `as`/`ld` |
| `compiler/frontend/build.ts`, `compiler/hir/{hir,passes,cleanup}.ts`, `compiler/rv32/{mir,select,regalloc,mclean,backend}.ts`, `compiler/compile.ts` | `hir/tk/` | GBRV-011: the compiler on the toolkit, a stage-by-stage port with byte-identical machine code |
| `runtime/gb_apu.c`, `firmware/main/sound.c`, `snd0.c` | the same files | GBRV-005 (sound), GBRV-008 (sound on core 0) |
| `runtime/ppu_span_pie.c` (the PIE SIMD renderer) | the same file | GBRV-001 |
| `firmware/main/sdcard.c` (saves, `recv`) | the same file | GBRV-010: SD card storage |
| the code cache in `firmware/main/image.c` | `firmware/main/p4jit.c` | GBRV-004 Stage 3 (design doc 03 §6) |
| code images, `runtime/gb_image.c`, `gb_abi.h`, `compiler/image.ts`, the image engine | new here | GBRV-012 (designed in GBRV-006 §3.3, made relocatable here) |

## The book

"One Machine, Many Targets" is a book workspace the lab carried as upstream reference code
(`imports/one-machine-many-targets/book`, last imported in lab commit 85003ee, ISC licence: `NOTICE`). Ported here as
our own modules:

| here | the book's |
|---|---|
| `compiler/hir/ir.ts`, `text.ts` | `lib/hir/ir.js`, `text.js` (the Host IR and its text form) |
| `compiler/rv32/isa.ts`, `freq.ts` | `lib/hir/rv32/isa.js`, `freq.js` |
| `compiler/rv32/machine.ts`, `liveness.ts` | parts of `lib/hir/rv32/select.js` and `lib/hir/flow.js` |
| the O2 list in `compiler/hir/passes.ts` | `lib/hir/passes.js` |
| `compiler/sem/core.ts`, `specialize.ts`, `compiler/sm83/spec.ts` | `lib/sem/core.js`, `specialize.js`, `lib/sm83/spec.js` |
| `runtime/ppu_span.c`, `ppu_span.h` (vendored: the renderers of Chapter 12, from the reference to `words`) | `lib/ppu/span.c` |
| `runtime/gb_apu.c`, `gb_apu.h` (forked: Chapter 14's sound unit and its four stages; the changes are listed in its header) | `lib/apu/apu.c` |
| the PPU's timing model in `runtime/gb_ppu.c` (our C) | `lib/gb/full.js` (Chapter 12) |

The book's vendored graph library (irwb) is not used: liveness, loops and dominators come from the toolkit
(`tk.std.dataflow`, `loops`, `dominators`), with byte-identical results on every region.

## The toolkit

[`@go-go-golems/compiler-toolkit`](https://github.com/go-go-golems/compiler-toolkit) (npm, MIT) was split out of the
compiler workbench (IRWB-143) for this compiler; version 0.1.0's sources are identical to the copy the lab vendored.
Since CTK-022 the app uses the toolkit of the compiler-toolkit monorepo's workspace (`packages/toolkit`, 0.2.0 at the
move, its TypeScript sources through the `ctk-source` condition); every region of the three games compiled to the same
machine code on it as on 0.1.0 (`npm run golden`: 1,728 regions, 0 differ).

## What was left in the lab

The gcc-compiled C regions and engine, the book's own backend and engines (`book`, `bookc`), the Stage 0/1 engines
(`oursc`, `ours`) and Stage 2 chaining as assembler text, compiling on the P4 under QuickJS, the cycle cost model
(GBRV-003) and its calibration firmware, and the integration study with ds-js-os (GBRV-009). The lab is tagged
`lab-final` once the board reproduces it from this repository.
