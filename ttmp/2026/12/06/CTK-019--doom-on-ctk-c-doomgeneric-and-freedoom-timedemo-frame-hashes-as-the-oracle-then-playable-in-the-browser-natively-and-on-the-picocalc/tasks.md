# Tasks

## D1 — sources and reference
- [x] Manifest `apps/c/realworld/doom/manifest.json` with the two pinned archives (doomgeneric e257a09, Freedoom 0.13.0); fetched by the harness
- [x] Headless platform layer `doomgeneric_ctk_headless.c` (frame hash per frame, running digest, deterministic clock, -ctkframes, -ctkdump, -ctkrealclock)
- [x] gcc -O2 reference build and runs (ticket script), outputs in various/
- [x] Check that Freedoom's demos play on this engine (frames dumped and looked at); else record our own demo
- [x] Pin the oracle (digest lines, timedemo line) in the manifest

## D2 — ctk-c builds Doom correctly (rung 12)
- [x] ctk-c compiles all engine sources (compile errors fixed in ctk-c or libc, not in Doom)
- [x] libc gaps filled with tests (none: Doom needed nothing ctk-c's library lacks)
- [x] Runs natively (eight demos); interp/rv32emu only on request (the user: "native only by default"), a 300-frame run defined
- [x] Runs as Wasm (ctk-c's module, structurized) on V8 (a v8 engine in the harness)
- [x] UB found with UBError, confirmed with UBSan, flags with evidence in the manifest
- [x] Frame digests equal the reference's on every engine

## D3 — browser
- [x] Playable layer `doomgeneric_ctk.c` with the ctk_dg imports, doom_start/doom_tick exports
- [x] src/wasi-host.ts split from wasi.ts (node-free host for the page), jsImports
- [x] Page + node static server (127.0.0.1, types stripped)
- [x] Playwright: screenshot, keys change state, ~35 tics/s

## D4 — native
- [x] wasi-host.c hook for extra imports; ctkc-doom with SDL2
- [x] Dummy-driver automated test
- [x] Documented command for the user

## D5 — PicoCalc
- [x] Firmware: ctk_dg (LCD, keyboard, clock), WASI file calls on SD
- [x] WAD on SD; image loaded; frames on the LCD (keys: the firmware maps them; the user played; no scripted key test on the board)
- [x] fps measured on the board

## Timing (reported)
- [x] Timedemo fps: native x86-64 (ctk-c vs gcc, uu), P4, browser

## Final
- [x] Full gate once on the final tree (6f43e55: PASS, 37 jobs)

## On wasi-libc (CTK-018's PR, ctk-018/libc-doom)
- [x] Doom's port layer on wasi-libc (`system` from realworld/wasi/missing.c); digests equal gcc's natively and on V8
- [x] Browser, SDL2 and the P4 firmware (fd_fdstat_get, fd_fdstat_set_flags) on wasi-libc; board 53.90 fps async
