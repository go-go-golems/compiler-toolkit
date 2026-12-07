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
- [ ] Playable layer `doomgeneric_ctk.c` with the ctk_dg imports, doom_start/doom_tick exports
- [x] src/wasi-host.ts split from wasi.ts (node-free host for the page), jsImports
- [ ] Page + node static server (127.0.0.1, types stripped)
- [ ] Playwright: screenshot, keys change state, ~35 tics/s

## D4 — native
- [ ] wasi-host.c hook for extra imports; ctkc-doom with SDL2
- [ ] Dummy-driver automated test
- [ ] Documented command for the user

## D5 — PicoCalc
- [ ] Firmware: ctk_dg (LCD, keyboard, clock), WASI file calls on SD
- [ ] WAD on SD; image loaded; frames on the LCD; keys move the player
- [ ] fps measured on the board

## Timing (reported)
- [ ] Timedemo fps: native x86-64 (ctk-c vs gcc, uu), P4, browser

## Final
- [ ] Full gate once on the final tree
