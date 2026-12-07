# Tasks

## Done

- [x] Ticket, design doc, diary (da8c581)
- [x] Phase 1: feasibility in headless Chromium (design §11)
- [x] Observe hooks in ctk-c, mid's optimizer and the backends; apps/c exports map (579bcaa)
- [x] Phase 2: packages/workbench (a606b5a)
- [x] Phase 3: apps/workbench: adapter, browser C library, projects, views, runners (a606b5a)
- [x] Phase 4: `workbench.html` and `workbench-full.html`; smoke-tested served and from file:// (a606b5a)
- [x] Unit tests in both checks modes; both workspaces in tools/gate/suites.ts

## TODO

- [ ] A precompiled output per built-in project, so Doom can run before it is compiled
- [ ] Per-unit recompiles (keep the units an edit did not touch)
- [ ] Lineage for the backends' IRs (x86-64, AArch64, RV32 machine IR), not only mid's
- [x] workbench-core.html (about 1.5 MB): the examples built in, SQLite and Doom fetched from beside the page or dropped onto it when opened, like the WAD (the user: a follow-up). CTK-028: `build.ts --core` writes it with the compiler, libc and the examples only; SQLite and Doom are left out (loading their sources into it from beside the page is not done)
