# Changelog

## 2026-12-06

- Initial workspace created

## 2026-12-07

- D1+D2 (9f51c4b): Doom is rung 12; the headless oracle (gcc -O2, frames from undefined memory excluded by an
  instrumented build); all eight Freedoom demos equal gcc's on native and V8; -fwrapv, -fwrapv-pointer, exit hooks.
  Harness: stderrContains, the v8 engine, src/wasi-host.ts.
- D3 (b0fa6af): the playable layer (ctk_dg imports), the browser page and its server; Playwright-checked.
- D4 (939b312): ctkc-doom, the native host with SDL2 (weak hooks in wasi-host.c); dummy-driver test.
- D5 (59492b4, 926d599): the PicoCalc firmware (p4wasm -D P4_DOOM=1: WASI files on the SD card, ctk_dg, the counter,
  async push, the gcc reference); 8-bit frames with a palette; measurements (diary Step 11).
- af9a75d: merged ctk-015/p4a-passes at b6ffacb (the optimizer); the rung still equals gcc; affected gate PASS.
