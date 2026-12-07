---
Title: 'Diary: Doom on ctk-c'
Ticket: CTK-019
Status: active
Topics:
    - c-compiler
    - realworld
    - wasm
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-07T00:02:54.55790038-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: Doom on ctk-c

## Step 1: The brief, the code around it, the downloads pinned, and the plan

The coordinator gave me CTK-019 in the worktree `compiler-toolkit-wt/doom`, branch `ctk-019/doom`, from
`ctk-015/p3-c-to-mid` at 37eb0e8 plus the ticket commit b67018b. The goal is Doom (doomgeneric + Freedoom) built by
ctk-c: first proven correct with per-frame hashes of a timedemo against a gcc reference (rung 12 of CTK-011's ladder),
then playable in a browser, natively with SDL2, and on the PicoCalc. This step is reading, pinning the two downloads,
and writing the design doc (`design-doc/01-doom-on-ctk-c-the-plan.md`) before any code.

docmgr named the diary `01-diary-doom-on-ctk-c.md`; I renamed it to the brief's `01-diary-doom.md`.

### Prompt Context
**User prompt (verbatim):** "if i wanted to build a real doom that I can play, instead of just hashed timedemo, what
would you need? linker? real libc? is there a libc we could compile?" — and then: "and also start doom in another"
(start this work in its own worktree and agent, in parallel with CTK-018). Both quoted from the coordinator's brief,
which relays them.
**Assistant interpretation:** Build doomgeneric with ctk-c against ctk-c's own libc, with platform layers of ours; prove
the build with frame hashes of a Freedoom timedemo on every engine against gcc -O2; then make it playable on three
hosts (browser, native SDL2, PicoCalc), all through one import module `ctk_dg`.
**Inferred user intent:** A real, playable Doom compiled by the project's own C compiler, which doubles as the
ladder's first real-time, framebuffer program and shows the RV32 backend drawing on the board.
**Commit (code):** N/A (reading; the design doc is committed with this step)

### What I did
- Read AGENTS.md, apps/c/README.md, the real-world harness (`realworld.ts`, `manifest.ts`, `fetch.ts`, `build.ts`,
  `run.ts`), the coremark and lua manifests, CTK-011's plan (rung 12: "a timedemo's frame checksums against the
  reference build's"), `src/wasi.ts`, `src/native.ts`, `src/rv32emu.ts`, `native/wasi-host.c` (import lookup and
  main), `libc/src/crt1.c`, the P4 firmware's `wasmrt.c` header and `host/wasi.ts`, and gb-riscv32's PicoCalc
  drivers' headers (`lcd.h`, `kbd.h`, `sdcard.h`; `tools/gbrv.py put` uploads to the SD card at 6 Mbaud).
- Tools: gcc 13.3.0, clang 18.1.3, node v24.18.0, SDL2 2.30.0 (`pkg-config --modversion sdl2`), rust toolchains
  with rust-lld. `gcc -m32` does not link (no 32-bit multilib: `cannot find Scrt1.o`), so the gcc reference is LP64.
- Pinned the downloads (into the scratchpad first, then the harness's cache):
  - `git ls-remote https://github.com/ozkl/doomgeneric.git HEAD` → `e257a09527062bfb986b6e5e0780839b6cbd5b71`
    (2026-10-11, "Merge pull request #39 from yughias/compile-mingw"); its archive's sha256
    `26f8f60daa6c6e4d3c01e5eac9fb700d592dede803d13ac848154ff356b2a2e7`.
  - `gh api repos/freedoom/freedoom/releases/latest` → v0.13.0 (2024-01-29); `freedoom-0.13.0.zip` sha256
    `3f9b264f3e3ce503b4fb7f6bdcb1f419d93c7b546f4df3e874dd878db9688f59`, equal to the line in the release's signed
    `freedoom-0.13.0-CHECKSUM`.
- Extracted both into new empty directories and read doomgeneric's Makefile (`SRC_DOOM`), `doomgeneric.h/.c`,
  `doomgeneric_sdl.c`, `i_video.c` (`I_FinishUpdate`), `i_timer.c`, `i_system.c` (`I_Error`, `ZenityErrorBox`,
  zone size), `d_main.c` (`D_Display`'s wipe loop, `doomgeneric_Tick`), `g_game.c` (`G_DoPlayDemo`, `G_TimeDemo`,
  `G_CheckDemoStatus`).
- Listed the WADs' demo lumps with a script of mine (`python3 -I`, outside the extraction).

### Why
The plan has to fix three contracts before code: what the oracle hashes (and how the clock is made deterministic),
the import ABI the three hosts share, and how a browser drives a program whose `main` loops forever.

### What worked
- Freedoom's demos are vanilla v1.9 demos (first byte 109), which `G_DoPlayDemo` accepts:
  `freedoom2.wad` DEMO1: `[109, 2, 1, 3, 0, 0, 0, 0, 0, 1, 0, 0, 0]` (skill 2, MAP03, one player), 10670 bytes
  (≈2,664 tics); DEMO3 MAP22, one player, 11183 bytes; `freedoom1.wad` DEMO1 E1M6, one player, 28482 bytes
  (≈7,117 tics); DEMO2-4 of freedoom1 have three players in game (co-op recordings).

### What didn't work
- `gcc -m32 m32.c -o m32`: `/usr/bin/ld: cannot find Scrt1.o: No such file or directory` (and crti.o, -lgcc): no
  32-bit reference build on the laptop. The gcc reference is LP64; Chocolate Doom's code is meant to be 64-bit clean,
  and the clang wasm32 reference (ILP32, our library) is there too.

### What I learned
- doomgeneric's `D_DoomLoop` returns after setup; the platform's `main` calls `doomgeneric_Tick` in its own loop. A
  browser can therefore drive Doom tick by tick from exported functions, without JSPI.
- A timedemo ends with `I_Error("timed %i gametics in %i realtics (%f fps)")`, i.e. stderr and `exit(-1)`.
- `I_Error` calls `ZenityErrorBox` (`system("zenity --help …")`) unless `-nogui` is given: every run passes `-nogui`.
- `freedoom1.wad` is 28.8 MB and `freedoom2.wad` 28.8 MB: on the PicoCalc the WAD must come from the SD card.
- `I_GetTime` treats a clock reading of 0 as "no base yet", so the deterministic clock starts at 1000 ms.

### What was tricky to build
N/A (no code yet)

### What warrants a second pair of eyes
- The frame hash (FNV-1a over 32-bit pixel values) is weak against several compensating differences, but every
  single-pixel difference changes it (each step is a bijection of the state); the running digest is printed every
  100 frames, so a short run is checked against a prefix of the full run.

### What should be done in the future
- N/A

### Code review instructions
- Read `design-doc/01-doom-on-ctk-c-the-plan.md`.

### Technical details
- Archives in `$CTK_THIRD_PARTY/archives/` (default `../_third_party` beside the worktree):
  `doomgeneric-e257a09.tar.gz`, `freedoom-0.13.0.zip`.
