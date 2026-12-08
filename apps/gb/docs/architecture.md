# Architecture

gb-riscv32 has two halves that meet in a file. On the host, a compiler turns a Game Boy ROM's hot code into RV32
machine code and writes it as a **code image**. On the PicoCalc, an emulator runs the game; its dispatcher calls
compiled code where the image has it and interprets everything else. Both halves share one emulator core
(`runtime/`), so the host can produce the reference behaviour the board must reproduce.

## The runtime (`runtime/`, C)

`gb_t` (`gb.h`) is the whole machine: CPU registers, memory map (256-byte pages, NULL where an access needs the slow
path), PPU, sound unit, timers, statistics. The CPU interpreter (`gb_interp.c`) runs one SM83 instruction at a time;
its cases are generated from the instruction table (`compiler/sm83/sm83.ts` → `runtime/gen/interp_ops.inc`,
`make gen`). The PPU (`gb_ppu.c`, renderers in `ppu_span*.c`, the PIE SIMD one on the P4) and the sound unit
(`gb_apu.c`) are caught up lazily, at events.

The **dispatcher** (`gb_run.c`) decides what runs next:

```
loop:  events due → service them;  halted → skip to the next event;  interrupt pending → dispatch it
       horizon = min(next event, end of the frame's time budget)
       block = lookup(bank, pc)                  (a direct-mapped cache in gb_t, then the bank's sorted table)
       if block and cyc + block.maxcyc <= horizon:   pc = block.fn(g, block.entry)
       else:                                          interpret up to the next control transfer
```

A compiled **region** is one function `uint16_t fn(gb_t *g, unsigned entry)` that holds a group of blocks: `entry`
says which block to start at, and it returns the PC where it stopped. Inside, it jumps from block to block as long as
each next block fits before the horizon, keeps the registers in host registers, and stores them back to `gb_t` when
it leaves. A region therefore never runs past an event, so timers, interrupts and the PPU see exactly the same cycle
counts as under the interpreter. Memory accesses that the page tables cannot satisfy go through `gb_read_slow` and
`gb_write_slow`, the only runtime functions compiled code calls.

The program a dispatcher runs is a `gb_program`: per ROM bank, a table of `gb_block_ent` (pc, maxcyc, entry, fn)
sorted by pc. On the board it is built from a code image.

## The compiler (`compiler/`, TypeScript)

One region at a time (`compile.ts`):

| stage | modules | what happens |
|---|---|---|
| records | `frontend/discover.ts`, `regions.ts`, `records.ts` | from the ROM and the training profiles: the code that ran, cut into blocks (at most 48 instructions), grouped into regions (at most 32 blocks) by heat and flow; a region is a list `[bank, pc, instructions]` |
| build | `frontend/module.ts`, `sem.ts`, `build.ts` | the region as HIR: an entry switch, each block's instructions from the SM83 specification (`sm83/spec.ts`) through the specializer (`sem/specialize.ts`), horizon checks before direct jumps, the exit storing the registers |
| optimise | `hir/passes.ts`, `hir/cleanup.ts` | the O2 list (SSA, inlining, folding, GVN, DCE, CFG simplification, promotion of `gb_t` fields to values, dead stores, LICM, …), then our clean-ups (jump threading, flag bit tricks, sinking) |
| backend | `rv32/select.ts`, `regalloc.ts`, `mclean.ts`, `backend.ts` | instruction selection into a machine IR over virtual registers, linear-scan allocation with liveness (`rv32/liveness.ts`) and estimated block frequencies (`rv32/freq.ts`), machine clean-ups and block layout |
| encode | `rv32/encode.ts`, `rv32/rvc.ts` | RV32IMC bytes exactly as GNU `as` and `ld` would make them from the same assembly (branch relaxation, call relaxation, compressed forms), plus the relocations a code image needs |

The IRs, passes and graph algorithms run on `@go-go-golems/compiler-toolkit` (`tk.ir`, `tk.pass`, `tk.std`). The
IR's operations, the SM83 specification and the specializer come from the book workspace "One Machine, Many
Targets" (`NOTICE`). The compiler is deterministic: `tests/golden/` holds every region's size and CRC for three games,
and any change to the machine code is a deliberate, recorded change.

`image.ts` compiles every region of a game and writes the code image (`docs/image-format.md`). `tools/gbrv.ts` is
the command line around it.

## Code images

A code image is position independent except for a list of relocations, so the board can place it wherever its code
cache is mapped. It records the `gb_t` layout it was compiled for as an **ABI string**; the runtime formats the same
string from the same list (`runtime/gb_abi.h`), and the loader refuses an image whose string differs, naming the first
field that does. It also records the ROM's CRC. A refused or missing image means the game is interpreted, never that
wrong code runs. See `docs/image-format.md`.

## The firmware (`firmware/`, ESP-IDF)

Tasks: `emu` on core 1 runs the machine, paced to 59.73 frames/s and executes console commands between frames; on
core 0, `snd` makes and plays the samples from a log of the frame's sound register writes, `lcd` draws the newest
frame at 2x, `kbd` polls the keyboard, `console` reads command lines from UART0 (and runs `sd` and `recv`, the SD
card's commands, itself).

The **image engine** (`main/image.c`) owns the code cache: 2 MB of PSRAM mapped a second time at an address the
memory protection lets the CPU execute. When a game loads, it reads `<card>/gbrv/<rom crc32>/images/<name>.gbimg`,
checks it (`runtime/gb_image.c`), relocates it into the cache, writes back the data caches and invalidates the
instruction caches, and builds the `gb_program`. Battery saves live beside it, in `<card>/gbrv/<rom crc32>/save.sav`.

The ROMs are embedded in the firmware at build time from the ROM directory (`tools/roms.ts`, passed as `GBRV_ROMS` by
`tools/fw-build.sh`; the `games.json` entries in `GBRV_GAMES`). They are never in git.

## Checks

| what | how |
|---|---|
| the interpreter | `make cpu-test`: every opcode against the SM83 specification, 1,462,272 vectors |
| the PIE renderer | `make pie-test`: on the host, its operations emulated, against `ppu_span_words` on random spans |
| the compiler | `npm test` (a synthetic program compiles and encodes; ROM0 remapping); `npm run golden` (the synthetic program's and all regions of the games' machine code against pinned tables: a diagnostic) |
| images and the loader | `npm run image-check`, `npm test` (relocation kinds, refusals) |
| the firmware's layout | a static assert per `gb_abi.h` entry against `compiler/gb-layout-rv32.json` |
| the board | `tools/gbrv.py compare GAME FRAMES compiled`: frame hashes and cycle counts against the host's interpreter |
