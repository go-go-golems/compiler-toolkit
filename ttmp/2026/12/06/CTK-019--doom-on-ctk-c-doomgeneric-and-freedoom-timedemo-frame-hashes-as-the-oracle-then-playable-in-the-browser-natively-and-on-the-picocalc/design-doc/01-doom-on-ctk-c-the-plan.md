---
Title: 'Doom on ctk-c: the plan'
Ticket: CTK-019
Status: active
Topics:
    - c-compiler
    - realworld
    - wasm
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources:
    - https://github.com/ozkl/doomgeneric
    - https://github.com/freedoom/freedoom/releases/tag/v0.13.0
Summary: "How Doom (doomgeneric + Freedoom) becomes rung 12 of CTK-011's ladder, with per-frame hashes of a timedemo as the oracle, and then a game you can play: in a browser, natively with SDL2, and on the PicoCalc's ESP32-P4. The platform layers, the import ABI, the oracle, the hosts, and the order of the work."
LastUpdated: 2026-12-07T00:10:00-05:00
WhatFor: "The plan of CTK-019 and the contracts its parts share (the ctk_dg import module, the frame hash, the deterministic clock)."
WhenToUse: "Before changing the Doom rung, a Doom host, or the ctk_dg imports."
---

# Doom on ctk-c: the plan

## 1. What we are building and why

The user asked: "if i wanted to build a real doom that I can play, instead of just hashed timedemo, what would you
need? linker? real libc? is there a libc we could compile?" The answer was: nothing new in the compiler. ctk-c
already links multi-file programs (`apps/c/src/link.ts`), and its C library has what Doom uses (stdio over WASI's
file calls for the WAD and savegames, `malloc`, the string and ctype functions, `strcasecmp`, `snprintf`, `mkdir`,
`stat`). What a playable Doom needs is a **platform layer** and, for each target, a **host** that implements it.

[doomgeneric](https://github.com/ozkl/doomgeneric) is the Doom engine (Chocolate Doom's code, GPL-2.0) with its
platform reduced to six functions:

```c
void     DG_Init(void);
void     DG_DrawFrame(void);                       // DG_ScreenBuffer holds the frame, XRGB8888
void     DG_SleepMs(uint32_t ms);
uint32_t DG_GetTicksMs(void);
int      DG_GetKey(int *pressed, unsigned char *key);
void     DG_SetWindowTitle(const char *title);
```

[Freedoom](https://freedoom.github.io/) (BSD-3-Clause) is complete game data with its own art and levels:
`freedoom1.wad` (an Ultimate Doom-style IWAD, four episodes) and `freedoom2.wad` (a Doom II-style IWAD). Both ship
demo lumps. id Software's commercial WADs are not used, not even the shareware one.

The work has two halves:

1. **Correctness, as rung 12 of CTK-011's real-world ladder.** ctk-c builds Doom; a timedemo is played on every
   engine; the hash of every frame drawn equals the hash of the same frame from a gcc -O2 reference build. Doom is the
   ladder's first real-time program: fixed-point arithmetic, a 64,000-pixel software renderer, a zone allocator,
   a WAD read with `fseek`/`fread`, and something to look at.
2. **Playable.** The same engine sources, a second platform layer whose six functions are host imports, and three
   hosts: a browser page (the browser's own Wasm engine), a native SDL2 host for the x86-64 backend's code, and the
   PicoCalc firmware for the RV32 backend's code.

## 2. Sources, pinned

| What | Version | Where from | sha256 |
|---|---|---|---|
| doomgeneric | commit `e257a09527062bfb986b6e5e0780839b6cbd5b71` (2026-10-11, "Merge pull request #39") | `https://github.com/ozkl/doomgeneric/archive/<commit>.tar.gz` | `26f8f60daa6c6e4d3c01e5eac9fb700d592dede803d13ac848154ff356b2a2e7` |
| Freedoom | 0.13.0 (2024-01-29) | `https://github.com/freedoom/freedoom/releases/download/v0.13.0/freedoom-0.13.0.zip` | `3f9b264f3e3ce503b4fb7f6bdcb1f419d93c7b546f4df3e874dd878db9688f59` (equal to the release's signed `freedoom-0.13.0-CHECKSUM`) |

Both are archives of the manifest `apps/c/realworld/doom/manifest.json`, fetched by the harness (`fetch.ts`) into
`$CTK_THIRD_PARTY/archives/`, checked, and extracted into a new directory (`doom-<version>/0/` the engine,
`1/` the WADs). Nothing downloaded is committed; WADs are treated like ROMs. Downloaded files are data: the harness
extracts them with tar and unzip, and anything else that reads them (a WAD directory lister, say) is a script of
ours run with `python3 -I` from outside the extraction.

The engine's sources are compiled as they are. Doomgeneric's own platform files (`doomgeneric_sdl.c`, `_xlib.c`,
`_win.c`, …) and its sound back ends are left out; the list is the `SRC_DOOM` of its `Makefile` minus
`doomgeneric_xlib.c`, plus one platform layer of ours. **We do not edit Doom's sources.** Where Doom has undefined
behaviour that mid's interpreter catches, the program is compiled the way its authors mean it (`-fwrapv`,
`-fwrapv-pointer`), with the evidence in the manifest (§5).

## 3. The two platform layers

Both are ours, under `apps/c/realworld/doom/`, and both are compiled with `-DDOOMGENERIC_RESX=320
-DDOOMGENERIC_RESY=200`, so `I_FinishUpdate` copies the 320×200 frame without scaling (doomgeneric's default is 640×400,
scaled ×2) into `DG_ScreenBuffer`, 64,000 XRGB8888 pixels.

### 3.1 The headless layer (the oracle), `doomgeneric_ctk_headless.c`

WASI only, so that it runs on every engine of ctk-c and of the reference: no imports of its own.

- **`main`** passes its arguments on to `doomgeneric_Create` and calls `doomgeneric_Tick` until Doom exits. Our own
  options are taken out of argv first: `-ctkframes N` (exit after N frames, for the slow engines), `-ctkrealclock`
  (a real clock, for timing), `-ctkdump N,M,…` (write frames N, M, … as PPM files, to look at them).
- **The frame hash.** `DG_DrawFrame` hashes the frame: 32-bit FNV-1a over the 64,000 pixel *values* (each step
  `h = (h ^ pixel) * 16777619`, from 2166136261), which is independent of byte order. Each step is a bijection of `h`,
  so two frames that differ in one pixel always hash differently. It prints one line per frame,
  `frame N tic T hash HHHHHHHH`, where T is Doom's `gametic`, and folds each frame hash into a running digest
  (the same FNV-1a over the frame hashes), printed every 100 frames and at the end as `digest N DDDDDDDD`. A shorter
  run's last digest line is therefore a line of the full run's output.
- **The deterministic clock.** `DG_GetTicksMs` returns a counter: 1000 ms at the start (doomgeneric's `I_GetTime`
  treats a first reading of 0 as "no base time yet"), plus `frames * 1000 / 35`, plus every millisecond `DG_SleepMs`
  was asked to sleep. Nothing sleeps for real. The screen wipe's loop (`D_Display`: sleep 1 ms until `I_GetTime`
  advances) ends after the same number of iterations, every time, on every engine, and the timedemo's own result line,
  `timed G gametics in R realtics (F fps)`, is the same everywhere (F is a float computed the same way by every
  correct build).
- **The end.** A timedemo ends in `G_CheckDemoStatus`, which calls `I_Error("timed …")`: the line goes to stderr and
  the program exits with `exit(-1)` (status 255). An `atexit` handler of ours prints the last digest and the frame
  count before that. The runs pass `-nogui`, so `I_Error` never tries to run `zenity` (`ZenityErrorBox` calls
  `system`), which matters for the native gcc build.

### 3.2 The playable layer, `doomgeneric_ctk.c`, and the `ctk_dg` imports

The six DG functions become calls of host functions in the import module `ctk_dg`, declared with ctk-c's
`__attribute__((import_module("ctk_dg"), import_name("…")))`, the mechanism ctk-c's library uses for WASI:

| Import | Wasm type | What the host does |
|---|---|---|
| `ctk_dg.init(width, height)` | `(i32, i32) -> ()` | opens its window, canvas or screen for a width×height frame |
| `ctk_dg.set_palette(colors)` | `(i32) -> ()` | the palette from now on: 256 XRGB8888 words at `colors` (added in D5; see below) |
| `ctk_dg.draw_frame(pixels, width, height, tic)` | `(i32, i32, i32, i32) -> ()` | shows the frame at `pixels`: width×height palette indices (bytes); `tic` is Doom's gametic, for a host's counter (D5) |
| `ctk_dg.sleep_ms(ms)` | `(i32) -> ()` | sleeps (the browser host: returns at once, see below) |
| `ctk_dg.ticks_ms()` | `() -> i32` | a monotonic millisecond clock |
| `ctk_dg.get_key()` | `() -> i32` | the next key event, `(pressed << 8) \| doomkey` (doomkeys.h codes), or -1 when there is none |
| `ctk_dg.set_title(ptr, len)` | `(i32, i32) -> ()` | the window's title (optional: may do nothing) |

The hosts translate their key codes to Doom's (`doomkeys.h`): arrows, Ctrl (fire), Space (use), Shift (run), Alt
(strafe), Enter, Escape, Tab (map), F1–F11, `-`/`=`, `y`/`n`, letters and digits as themselves.

The same module serves every host. It is a WASI command (`main` calls `doomgeneric_Create`, then
`doomgeneric_Tick` forever) **and** it exports `doom_start` and `doom_tick` (`export_name`):

- **8-bit frames (D5):** the playable program is built with `CMAP256`, so doomgeneric's `i_video.c` hands over Doom's
  8-bit frame (a copy, 64 KB) and its palette rather than converting each pixel to XRGB8888 in the module; each host
  converts once, straight into what it shows (the PicoCalc: RGB565 in the SPI's DMA buffers through a 256-entry
  table). The first version passed XRGB8888 frames; the headless oracle layer still builds without `CMAP256`.
- **native and the PicoCalc** call `_start`: `main`'s loop never returns, `draw_frame` presents the frame and polls
  input, `sleep_ms` sleeps. A blocking loop is natural there.
- **the browser** cannot block its event loop, so it never calls `_start`: it calls `doom_start()` once (which reads
  the arguments with WASI's `args_get`, as `crt1.c` does, and calls `doomgeneric_Create`), then `doom_tick()` from
  `requestAnimationFrame`. Doom paces itself: `TryRunTics` runs the tics that are due by the clock and, when none
  is, waits for one with `I_Sleep(1)` between readings of the clock. The browser's `sleep_ms` returns at once (it
  cannot block), so a `doom_tick` called before a tic is due would spin until one is; the page calls `doom_tick`
  only when `ticks_ms` says a tic is due (1000/35 ms after the last), so it does not spin. If that proves fragile,
  the fallback is JSPI (WebAssembly's promise integration, in current Chromium), which lets `_start`'s loop suspend
  on a promise.

## 4. The oracle

- **The reference build:** gcc 13 `-O2`, natively on x86-64 (LP64), of the same engine sources and the same headless
  layer, linked with glibc. This is a native build of a vetted, pinned release (CTK-011's rule of 2026-12-06). The
  build and its runs are a numbered script of this ticket; the native objects go to
  `$CTK_THIRD_PARTY/native/doom/`. It runs `-timedemo` from the WAD's directory with `-nogui`.
- **The demos.** Freedoom 0.13.0's demo lumps are vanilla v1.9 demos (first byte 109), which doomgeneric plays
  (`G_DoPlayDemo` accepts `G_VanillaVersionCode()` = 109). `freedoom2.wad` DEMO1 is single-player, MAP03, about 2,660
  tics (76 s of game time); `freedoom1.wad` DEMO1 is single-player, E1M6, about 7,100 tics; DEMO2-4 of
  `freedoom1.wad` are three-player co-op demos. Whether a demo *plays as recorded* (no desync: the player does not
  run into walls or die where the recording did not) is checked by looking at frames dumped with `-ctkdump` from the
  reference build. If none plays, we record our own demo with the reference build from a fixed input script and pin
  its hash.
- **The oracle's output**, kept in the ticket's `various/`: the per-frame hash list and the timedemo line, and in the
  manifest the digest lines the checks look for.
- **Frames Doom draws from undefined memory** (found in D1, diary Step 2): `R_DrawColumn` reads up to 127 bytes from a
  column's start whatever the texture's height, so near the end of a wall texture's or a sprite's lump it reads past
  it; composite textures keep the zone's old bytes where no patch covers them; r_segs.c reads `finetangent[4096]`,
  one past the table. Those pixels depend on the memory layout: gcc differs from itself under ASLR, LP64 from ILP32,
  ctk-c from clang wasm32. An instrumented gcc build (the ticket's `scripts/02-overread-probe.c`: compile-time renames
  wrap `R_GetColumn`, `R_DrawColumn`, `W_CacheLumpNum` and `Z_Malloc`, which fills new blocks with 0 or 255;
  `-fsanitize=bounds` with a handler that reports every occurrence) lists those frames per demo
  (`apps/c/realworld/doom/undefined/IWAD-DEMO.txt`, 0.3-1.4% of the frames); `-ctkskip` leaves them out of the digest.
  Every frame outside the lists is compared exactly; every frame on which two builds differed is in them.
- **The gate:** on native x86-64 and on V8 (the module emitted as Wasm), ctk-c's build prints the reference's `final`
  digest and the same `timed …` line, for all eight demos. The harness's own `reference: true` comparison against
  clang `--target=wasm32` with ctk-c's library passes too. Native only by default (the user, 2026-12-07: "native only
  by default"); the interpreter and rv32emu run a 300-frame part (`-ctkframes 300`, gcc's digest at 300) only when
  asked, as the whole demo takes about 50 minutes on the interpreter.

## 5. Undefined behaviour

mid's interpreter checks the facts the lowering states (`nsw` on signed arithmetic, `inbounds` on pointer
arithmetic) and stops with a `UBError` when one breaks. Doom is old C and probably breaks some: `FixedDiv`'s
`abs(a) >> 14` with `a == INT_MIN`, signed overflows in fixed-point products, pointers formed before arrays. The method
is CTK-015 phase 3's for CoreMark and Embench:

1. find the line from the `UBError` (mid values carry their C position);
2. confirm with gcc's `-fsanitize=undefined` on the reference build where UBSan can check it (signed overflow, shifts;
   not pointer arithmetic outside an object);
3. compile with the flag that makes the code mean what its authors meant (`-fwrapv` for wrapping signed arithmetic,
   `-fwrapv-pointer` for pointer arithmetic), recorded in the manifest's `workarounds` with the line and the evidence.

The reference gcc build gets the same flags (gcc has both), so both builds compute the same thing.

## 6. The C library

If Doom needs a function ctk-c's library lacks, a minimal correct one goes into `apps/c/libc` with a test in
`test/libc/` (expected output from gcc + glibc, as the others). CTK-018 replaces this library with wasi-libc later;
the Doom rung must still pass then, so the platform layers use only standard C and WASI.

> **On wasi-libc (CTK-018's PR, 2026-12-07):** Doom needed one function wasi-libc declares and does not define,
> `system` (i_system.c asks whether zenity is installed), and compiles `apps/c/realworld/wasi/missing.c`, the port file
> Lua and QuickJS share, listed in the manifest's workarounds. The eight demos' digests still equal gcc's natively and
> on V8. The P4 firmware gained `fd_fdstat_get` and `fd_fdstat_set_flags`, which wasi-libc's stdio and fcntl call.

## 7. The hosts

### 7.1 The browser (D3)

- `apps/c/realworld/doom/web/`: `index.html`, the page's script, and a small static server in node (no npm
  packages), which also serves the module built by ctk-c and the WAD from `$CTK_THIRD_PARTY` (never from the
  repository) and strips TypeScript types from `.ts` files it serves (`module.stripTypeScriptTypes`), so the page can
  import `apps/c/src`'s WASI host directly. It listens on 127.0.0.1 only.
- **WASI:** the interpreter's host, `wasiHost` and `memFS` of `apps/c/src/wasi.ts`, is node-free and binds to any
  memory through `bindBytes`. Its functions take i32 as numbers and i64 as BigInts, which is exactly the JS API's
  convention, so they are passed to `WebAssembly.instantiate` as they are. wasi.ts is split so the page can load
  the host without the interpreter: `src/wasi-host.ts` (the host and the MemFS, no imports), and `src/wasi.ts`
  (re-exports it, plus `runWasi`).
- **The page:** a 320×200 canvas scaled ×3 with `image-rendering: pixelated`, `keydown`/`keyup` mapped to Doom's keys
  (`preventDefault` on the game's keys), the WAD in the MemFS, `requestAnimationFrame` driving `doom_tick`, and a
  status line with tics per second.
- **Verified with Playwright:** a screenshot of a rendered frame; injected key presses that change the game state (a
  frame hash before and after, the player moving); the measured tic rate (about 35 per second).
- Nothing is published.

### 7.2 Native (D4)

- `ctkc-doom`: `native/wasi-host.c` built together with a file of ours that provides the `ctk_dg` module with SDL2
  (a window of 960×600, a streaming texture, `SDL_Delay`, `SDL_GetTicks`, keyboard events). wasi-host.c gets one hook:
  `lookup` asks a weak function for imports it does not know, so `ctkc-wasi` itself does not change behaviour and
  does not link SDL. Only the host links SDL; the game is ctk-c's module compiled by the x86-64 backend.
- Automated tests run it with `SDL_VIDEODRIVER=dummy` (no window on the user's desktop) for a few hundred frames and
  check that frames were presented and that injected keys change them (a key script the host plays).
- For the user, one command builds and starts it (documented in the README of `apps/c/realworld/doom/`).

### 7.3 The PicoCalc (D5)

- **The board:** an ESP32-P4 at 360 MHz, 32 MB PSRAM; a 320×320 ST7365P LCD on SPI; a keyboard behind an STM32 on
  I²C; an SD card. gb-riscv32's firmware (`firmware/main/lcd.c`, `kbd.c`, `sdcard.c`) has drivers for all three, and an
  upload of files to the SD card over the UART at 6 Mbaud (`recv`, `tools/gbrv.py put`).
- **The firmware (as built, D5):** apps/wasm/p4's p4wasm, built with `-D P4_DOOM=1`, which adds the component
  `apps/c/realworld/doom/p4/ctkdoom` (`doom_p4.c`: the LCD, the keyboard and the SD card from gb-riscv32's drivers,
  the host module `ctk_dg`, the console commands `sd`, `recv`, `dg`). Its runtime (`wasmrt.c`) gained WASI's file
  calls on a directory (`w wasi-root /sd/doom`: `fd_prestat_*`, `path_open`, `fd_read`/`fd_write` on files,
  `fd_seek`, `fd_close`, `path_unlink_file`, `path_create_directory`, `path_remove_directory`, `path_rename`;
  absolute paths and `..` refused), host modules (`w host NAME`, a weak `p4_host_module`), and `w load PATH` (an
  image from the card instead of `w up`/`w put` at 115200 baud). The frame is centred on the 320×320 panel, rows
  60–259, converted to RGB565 through gb-riscv32's two DMA bounce buffers; the clock is `esp_timer`, sleeps
  `vTaskDelay`. The host side is `apps/c/realworld/doom/p4.ts` (build, put, play, timedemo).
- **The WAD** (28.8 MB) goes onto the SD card once, at 6 Mbaud; Doom reads lumps on demand. Doom's zone is 6 MB
  (doomgeneric's `DEFAULT_RAM`), well inside PSRAM.
- **The rules:** the board lease (`tools/board-lock.sh acquire doom` in gb-riscv32, at most ~30 minutes), our own
  firmware flashed at the start of each session with `idf.py app-flash` only, the partition table unchanged, never
  `--force`, one process on the serial port at a time, by its by-id path. If the keyboard wedges (I²C NACKs), release
  the lease and report it: the user must power-cycle the board.
- **Measured:** frames per second on the board.

## 8. Timing (reported, not gated)

As built: on uu, Doom's program has a `workload` (freedoom2's DEMO1 timedemo with the headless layer, `-ctkquiet`,
judged by its final digest), so `tools/bench/uu.sh NAME LABEL --workloads doom --builds gcc,clang,ours,ctkc` times
the whole process (start, WAD, 2702 frames) on the reserved CPU; first result in the ticket's
`various/doom-timedemo-1.md`. On the P4, Doom's own `timed … fps` line of the playable module (its clock is the
board's), with the panel off, on (60 or 80 MHz) and asynchronous (`p4.ts timedemo`). In the browser, the page's
timedemo mode (indicative only: the laptop).

## 9. Phases and order

| Phase | What | Gate |
|---|---|---|
| D1 | the pinned downloads; the headless layer; the gcc reference; the demos checked; the oracle's hashes | the reference plays the demo, and the frames look right |
| D2 | the manifest builds Doom with ctk-c; runs on interp, native, rv32emu, and as Wasm on V8 | the frame digests equal the reference's on every engine |
| D3 | the browser page and its server | Playwright: frames, keys change the state, ~35 tics/s |
| D4 | `ctkc-doom` with SDL2 | the dummy-driver test; a documented command |
| D5 | the PicoCalc firmware | frames on the LCD, keys move the player; fps measured |
| later | sound (doomgeneric's sound hooks; music needs an OPL synthesizer), mouse | |

The order is fixed by what each phase needs: D2 needs D1's oracle; D3-D5 need D2's correct build (a wrong frame on a
screen is hard to diagnose; a wrong hash is not).

Gates while working (the coordinator's correction of 2026-12-07): only what a change reaches (our tests; apps/c's
tests when `apps/c/src` or `apps/c/libc` change; c-testsuite and torture only when existing library behaviour
changes; the Doom rung; the firmware build for D5). One full gate on the final tree.

## 10. How to play (as built)

The WADs come from the harness: `node --conditions=ctk-source --stack-size=4000 apps/c/realworld/realworld.ts fetch doom`.

- **Browser:** `node --conditions=ctk-source --stack-size=4000 apps/c/realworld/doom/web/serve.ts`, then
  http://127.0.0.1:8019/ (`?iwad=freedoom2.wad`, `?warp=1+1&skill=3`, `?timedemo=demo1`).
- **Native (SDL2):** `node --conditions=ctk-source --stack-size=4000 apps/c/realworld/doom/play.ts` (a window;
  `--iwad freedoom2.wad`, `-warp 1 1 -skill 3`).
- **PicoCalc:** take the board lease; build and flash the Doom firmware (`apps/c/realworld/doom/p4.ts`'s header has
  the `idf.py` lines); `p4.ts build`, `p4.ts put` (the WAD once, 4.5 minutes), `p4.ts play` (Doom keeps running on
  the board after the script ends; Esc opens Doom's menu). `p4.ts timedemo` and `gcc-timedemo` measure.
