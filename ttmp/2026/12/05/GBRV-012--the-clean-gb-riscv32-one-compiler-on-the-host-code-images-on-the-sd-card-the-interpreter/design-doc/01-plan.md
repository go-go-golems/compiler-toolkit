---
Title: Plan
Ticket: GBRV-012
Status: active
Topics:
    - gameboy
    - riscv
    - esp32-p4
    - compiler
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Plan for the clean gb-riscv32: what is kept from the lab, the layout, the code image and its loader, how each part is checked against the lab, and the phases."
LastUpdated: 2026-12-05T15:15:39.791303198-05:00
WhatFor: ""
WhenToUse: ""
---

# The clean gb-riscv32: plan

## 1. Goal

One clean version of the lab's work (`wesen/2026-12-04--gb-riscv32`, "the lab"): Game Boy games compiled to RV32
machine code and run on the PicoCalc's ESP32-P4. The user's decisions:

- a fresh repository, `go-go-golems/gb-riscv32`; the lab's tickets stay in the lab;
- the toolkit is its own package, `@go-go-golems/compiler-toolkit` (published, 0.1.0);
- "compiler is too slow for P4": no compiling on the device (all of SML took 65 minutes under QuickJS, lab GBRV-006
  §3.6). The compiler runs on the host only; its output reaches the P4 as a file.

The product is therefore:

1. **the interpreter**, which already runs every game at full speed (lab GBRV-004 §13: 0.6-1.1 ms of a 16.7 ms frame);
2. **one compiler**, the lab's toolkit compiler (lab GBRV-011), run on the host;
3. **code images** on the SD card, one per game, and a loader in the firmware that runs them.

## 2. What is kept from the lab, and what is not

| Lab part | Here | Why |
|---|---|---|
| `runtime/` (CPU, PPU, APU, dispatcher), `recomp/sm83.js` and `gen-interp.js` | kept | the emulator |
| `host/main.c` and the profiling build | kept | training runs and reference hash lists |
| `recomp/discover.js`, `regions.js` | kept | the compiler's front end |
| `hir/tk/*`, `hir/ours/module.js`, `sem.js`, `hir/rv32/select.js`, `hir/p4/encode.js`, `rvc.js`, `hir/asm.js` layout | kept, as ES modules | the compiler, GBRV-011's toolkit version |
| the book's `lib/hir` IR and text, `rv32` ISA, select helpers, freq, flow; `lib/sem`; `lib/sm83/spec.js` (about 2,800 lines) | **ported in** as our modules (ISC, see NOTICE) | the compiler and the CPU test oracle need them; the book is not a dependency |
| the book's vendored irwb (10,035 lines) | dropped | used only for natural loops, which the toolkit has (`tk.std.graph`) |
| `recomp/emit.js`, gcc C regions (engine `gcc`) | dropped | a second compiler; 1-4% faster than `ours` on the board, irrelevant at 30x real time |
| engines `book`, `bookc`, `oursc`, the book's backend path, `hir/c32.js`, `cflat.js`, `gbx.c` | dropped | research comparisons |
| `hir/ours/asm.js`, `chain.js` (Stage 2 as assembler text), GNU `as` and `ld` | dropped | the encoder replaces the tools; Stage 2 at machine level is a follow-up (§8) |
| on-device compiling: `hir/p4/device.js`, `bundle.js`, `shims.js`, QuickJS in the firmware, `p4jit.c`'s JS half | dropped | the user's decision |
| `p4jit.c`'s code cache (executable PSRAM alias, cache sync, table insertion) | kept, in the image loader | the loader needs exactly that |
| firmware devices: LCD, keyboard, sound (GBRV-005/008), SD card and battery saves (GBRV-010), console | kept | the product |
| cost model (`costmodel/`), calibration (`calibrate.c`), PIE experiments, `cal`/`pie` commands | dropped | lab instruments |
| `tools/gbrv.py`, `board-lock.sh` | kept | board access |
| `tests/cpu` (SM83 vectors against the spec) | kept | runs without a ROM, so in CI |

## 3. Layout

```
compiler/        ES modules, node >= 22, depends on @go-go-golems/compiler-toolkit
  sm83/          the decoder table (from recomp/sm83.js), the spec and sem (from the book)
  frontend/      discovery, blocks, regions, records; a region as toolkit HIR
  hir/           the HIR ops, the O2 passes, the cleanups
  rv32/          ISA, selection, allocation, machine cleanups, encoder (RVC, relaxation), layout
  image/         the code image writer
  cli.js         `gbrv` on the host: profile, records, compile, image
runtime/         C: the emulator core, the dispatcher, the image loader's portable half (parse, check, relocate)
host/            C: the x86 emulator (play, hash lists, profiles)
firmware/        ESP-IDF: devices, console, the image engine
tools/           gbrv.py (board console, image upload), board-lock.sh
tests/           cpu vectors, compiler unit tests, the golden tables
docs/            architecture, the image format, provenance (which lab ticket each part comes from)
```

## 4. The code image

Lab GBRV-006 §3.3 designed an image encoded for a fixed `link_base`. Here the image is relocatable instead, so the
loader can put it wherever the PSRAM alias is mapped. The format is specified in `runtime/gb_image.h`; in short:

- each region is encoded alone at a nominal base (`0x4a000000`; the encoder does not model code within 256 KiB of
  address 0, so not at 0) with the runtime's functions 160 MB away, so no call of the runtime is relaxed and the
  layout cannot depend on the address (the encoder reports `baseFree`, and the writer refuses code that is not);
- the encoder lists every place whose bits depend on the address. Four kinds: a call (`auipc`+`jalr`) of runtime
  function *s*; a `lui` (`%hi`) and an `addi` or load (`%lo`) of an address in the image (a jump table's, a
  function's); a 32-bit word holding an address in the image (a jump table's entries). In the file those bits are
  zero; everything else (branches, jumps, calls inside the code) is relative;
- regions follow each other at 4-aligned offsets; a block table (bank, pc, maxcyc, entry, region), sorted by bank and
  pc, becomes the runtime's `gb_bank_blocks` at load.

Header: magic, format version, sizes and offsets, a CRC-32 of the rest, flags (RVC), the ROM's CRC-32 and bank count,
the **ABI string** and an info string. The ABI string is the `gb_t` offsets and constants the code bakes in and the
runtime functions it calls, `a=0;b=1;…;ent_fn=8;syms=gb_read_slow,gb_write_slow`, from one list in
`runtime/gb_abi.h`: the runtime formats it (`gbi_abi`), `tools/gb-layout.mjs` asks the RV32 compiler for the values
(`compiler/gb-layout-rv32.json`, the compiler's `L`), and the loader compares the two strings, naming the first entry
that differs. The info string (game, region count, compiler version with a hash of `compiler/`, toolkit version) is for
people. The loader refuses any mismatch, and the game runs on the interpreter.

On the SD card an image lives at `gbrv/<ROM CRC-32>/images/<game>.gbimg`, beside the lab's `save.sav` and `game.txt`
(`gbrv image GAME --sd MOUNT` writes it there).

**Host check of the loader:** the C loader (`runtime/gb_image.c`, built on the host as `tests/image/image_tool.c`)
places an image at three bases; each region must equal the region encoded directly at base + its offset, and the block
tables must point every block at its region's function. On the synthetic program in `npm test` (every relocation
kind, with and without RVC, and each refusal), and on the three games in `npm run image-check`.

## 5. How each part is checked

| Part | Check | Against |
|---|---|---|
| compiler | per region of three games: machine code CRC, norvc and rvc (1,728 regions) | golden tables made with the lab's compiler (`tests/golden/`, CRCs only, no ROM bytes) |
| front end | records (blocks per region) hash | the lab's `records.js` on the same profiles |
| host emulator, profiles | 8,000-frame hash lists; profile files byte-identical | the lab's host build |
| runtime semantics | `cpu-test` | the spec |
| image | loader on the host: relocated bytes equal direct encoding at that base | the encoder |
| board | image engine's hash lists equal the host interpreter's; stale and corrupt images refused; µs per frame | host; the lab's `p4`/`ours` engines |

The lab stays the oracle: scripts take its path in `GBRV_LAB` and run its code read-only.

## 6. Phases and commit points

1. **Skeleton:** repository, AGENTS.md, licence and notice, ticket and diary.
2. **Golden tables** from the lab (`tools/golden-from-lab.mjs`).
3. **Runtime and host emulator:** C sources, build, `cpu-test`; hash lists and profiles equal to the lab's.
4. **Compiler:** the front end and the toolkit compiler as ES modules on the published toolkit; book pieces owned;
   irwb replaced; the golden check passes on all regions, norvc and rvc.
5. **Image:** writer, relocations, the loader's portable half in C, the host loader check, `gbrv image`.
6. **Firmware:** the lab's firmware without the dropped engines and QuickJS; the image engine; `images`, `image use`;
   builds.
7. **Docs and CI:** README, architecture, image format, provenance; GitHub Actions for everything without a ROM;
   publish the repository.
8. **Board** (needs the PicoCalc connected): hash lists per game, refusal tests, timing against the lab.

## 7. Out of scope

Compiling on the P4; gcc regions; the book's engines; the cost model; ds-js-os integration (lab GBRV-009).

## 8. Follow-ups

- **Stage 2 at the machine level** (chaining between regions, the entry routine; lab GBRV-004 design-doc/02). On the
  board Stage 2 beat gcc by 4.6-7.7%, where Stage 1 was 3.7% slower than gcc on SML (lab GBRV-004 §13.2, GBRV-006
  §1). The first thing to add once the image path works.
- **Binary upload over the serial link** (`recv`, lab GBRV-006 §3.5); until then images go onto the card in a reader
  or over the existing console.
