# Tasks

- [x] Inventory: every benchmark and real-world workload, its latest ratios (native gcc/clang, clang→wasm32 on our backends, ctk-c), per backend (x86-64, arm64, rv32 cycle model); one table, reproducible from a script
- [x] Gap decomposition per benchmark: C front/middle end (ctk-c vs clang→wasm32, same backend), Wasm backend (clang→wasm32 on ours vs clang native), RV32 (ours vs clang rv32 on the cycle model)
- [x] Hot functions per workload (perf on uu, or the cycle model's per-function counts)
- [x] LLVM pass knockouts on uu: the time each -O2 pass is worth per benchmark
- [x] trace-repl captures of the hot functions (clang -O2): what the valuable passes did there
- [x] Our side of the same functions: ctk-c's IR and our backends' code; what is missing
- [x] Ranked recommendations: optimization, evidence, expected gain, cost, risk; cheap confirming experiments where possible
- [x] Report (design doc) and diary (the dashboard artifact is the coordinator's: `various/inventory.json` is its input)

## Follow-ups (from the design doc's ranked list)

- [ ] ctk-c: inlineCopy on by default (4-byte pieces on RV32, or apps/wasm inlining small constant `memory.copy`)
- [ ] ctk-c: structured lowering of reducible backward gotos (dispatch only for irreducible flow and setjmp)
- [ ] ctk-c: an inliner beyond small leaves (`static inline`, size budget)
- [ ] apps/wasm RV32: shared bounds-check slow paths (code size); `nativ.ts` non-constant starts
- [ ] ctk-c: loop rotation, unrolling, LFTR / SR with IV-reading conditions
- [ ] apps/wasm x86-64: address folding without wrap, `and $0xff` after `movzbl`, `cmp` with memory operands
