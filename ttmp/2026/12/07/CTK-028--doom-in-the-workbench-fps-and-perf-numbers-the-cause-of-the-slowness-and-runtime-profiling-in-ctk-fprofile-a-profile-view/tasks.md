# Tasks

## Done
- [x] Measure Doom in the workbench (fps, tics, ms/frame split, gaps): Step 2
- [x] The cause (melts blocking the page thread) and the fix (Doom on the runner worker), the perf overlay, the in-page timedemo: Step 3
- [x] Comparison: the standalone page with ctk-c and clang wasm32, native ctk-c, uu's timed native builds: Steps 3, 8
- [x] The Wasm name section checked in V8's profiler: Step 4
- [x] -fprofile (calls, blocks, time) in mid, on interp, V8, rv32emu and native; the CLI and the profile file: Step 5
- [x] The Profile view, Settings, snapshots: Step 6
- [x] Native symbols (C names) for perf, callgrind and gdb: Step 7
- [x] workbench-core.html (the coordinator's addition): Step 8
- [x] Tests, smoke, Csmith (with and without -fprofile), the affected gate (43 of 53 suites): Step 8

## TODO (follow-ups)
- [ ] DWARF `.debug_line` in the native backends
- [ ] A cycle profile from packages/rv32's P4 model
- [ ] CTK-019's standalone page: the same worker to stop melt freezes
- [ ] Wrap profileMid as a CTK-027 toolkit pass
