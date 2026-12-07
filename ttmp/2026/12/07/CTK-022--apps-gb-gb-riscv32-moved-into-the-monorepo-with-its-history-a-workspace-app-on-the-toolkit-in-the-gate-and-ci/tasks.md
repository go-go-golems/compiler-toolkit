# Tasks

## Done

- [x] Ticket, design doc, diary
- [x] gb-riscv32's 11 commits under apps/gb (filter-repo rewrite, merge c3b6aad); GBRV-012 to the root ttmp/
- [x] Workspace app on the workspace toolkit; 0.1.0 → 0.2.0 (4fac303)
- [x] ROMs outside git: tools/roms.mjs; laptop and uu copies; skips without them
- [x] Gate suites and CI jobs (75685ad)

## Open

- [x] The board: firmware + images, app-flash, sml and metroid2 compiled (and sml interpreted) agree with the host
- [x] `npm run gate -- full` on the final tree: PASS (run gb-app-20261207-145503-53ab)

## Later (design doc, "Later")

- [ ] One P4 platform component shared by apps/gb, apps/wasm/p4 and Doom's P4 builds
- [ ] gb on mid: SM83 regions lowered to mid, the shared optimizer and packages/rv32's backend
- [ ] A host-side behavioural gate for compiled code (images on the RV32 emulator against the interpreter)
- [x] apps/gb in TypeScript (GBRV-013 merged, 5986abe), with a real `npm run check` (tsc)
- [ ] The user's call: archive go-go-golems/gb-riscv32 or point its README here
