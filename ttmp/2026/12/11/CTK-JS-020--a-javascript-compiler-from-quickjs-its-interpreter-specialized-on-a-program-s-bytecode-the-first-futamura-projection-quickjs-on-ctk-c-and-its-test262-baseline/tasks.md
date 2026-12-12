# Tasks

## TODO
- [x] Phase A: apps/qjs workspace, QuickJS manifest + patch (empty annotations), qjs-main.c, bytecode decoder, interp engine, corpus and test262 baselines (guide 11.1) <!-- t:v7ww -->
- [x] Phase B: images, js_call_bytecode, catch table, binding, integer/control-flow subset specialized; needs CTK-045 + R0/R5/R11 (guide 11.2) <!-- t:4v7b -->
- [ ] Phase C: proven callee folding for const bindings; needs R8 (guide 11.3) <!-- t:x196 -->
- [ ] Phase D: the opcodes left (catch, iteration, captured locals), test262 through spec (guide 11.4) <!-- t:x619 -->
- [x] Gate setup in .gate.d (47-qjs.ts, TESTS), unlinked; the test run is the integration's, with every open ticket <!-- t:b05l -->
- [ ] Design only: build-time heap snapshot (guide 8.3, 11.5) <!-- t:1otg -->
