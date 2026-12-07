# Tasks

## D1 — sources and reference
- [ ] Manifest `apps/c/realworld/doom/manifest.json` with the two pinned archives (doomgeneric e257a09, Freedoom 0.13.0); fetched by the harness
- [ ] Headless platform layer `doomgeneric_ctk_headless.c` (frame hash per frame, running digest, deterministic clock, -ctkframes, -ctkdump, -ctkrealclock)
- [ ] gcc -O2 reference build and runs (ticket script), outputs in various/
- [ ] Check that Freedoom's demos play on this engine (frames dumped and looked at); else record our own demo
- [ ] Pin the oracle (digest lines, timedemo line) in the manifest

## D2 — ctk-c builds Doom correctly (rung 12)
- [ ] ctk-c compiles all engine sources (compile errors fixed in ctk-c or libc, not in Doom)
- [ ] libc gaps filled with tests
- [ ] Runs on interp (shorter part if needed, reason recorded), native, rv32emu
- [ ] Runs as Wasm (ctk-c's module, structurized) on V8
- [ ] UB found with UBError, confirmed with UBSan, flags with evidence in the manifest
- [ ] Frame digests equal the reference's on every engine

## D3 — browser
- [ ] Playable layer `doomgeneric_ctk.c` with the ctk_dg imports, doom_start/doom_tick exports
- [ ] src/wasi-host.ts split from wasi.ts (node-free host for the page)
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
