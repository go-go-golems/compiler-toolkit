# Tasks

## TODO
- [x] Design doc: boundary, public API, importers, the wasm/ decision <!-- t:3kez -->
- [x] Move backend/{x64,a64,rv32,common,wasm,abi.ts,compile.ts}, src/rv32 (legalization) and encode.ts into packages/backend with git mv <!-- t:d3a2 -->
- [x] Update importers: apps/wasm, apps/c, tools/bench; delete index-rv32.ts and the ./rv32 subpath (no shims) <!-- t:joev -->
- [x] Package setup: package.json, tsconfig (ctk-source), tsconfig.src.json, npm test in both modes, tests moved <!-- t:x2mr -->
- [x] tools/gate/suites.ts: packages/backend 10/10, apps/wasm minimum lowered by 10 <!-- t:z5x8 -->
- [x] Diagnostic: output hashes before/after the move on spec modules (scripts/01) <!-- t:7ypy -->
- [x] npm run gate -- affected --base 8bd378d <!-- t:uyl2 -->
- [x] npm run gate -- full on the final tree <!-- t:k87t -->
