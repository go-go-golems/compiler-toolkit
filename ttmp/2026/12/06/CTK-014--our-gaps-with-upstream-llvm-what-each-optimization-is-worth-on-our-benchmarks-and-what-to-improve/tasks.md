# Tasks

- [ ] Inventory: every benchmark and real-world workload, its latest ratios (native gcc/clang, clang→wasm32 on our backends, ctk-c), per backend (x86-64, arm64, rv32 cycle model); one table, reproducible from a script
- [ ] Gap decomposition per benchmark: C front/middle end (ctk-c vs clang→wasm32, same backend), Wasm backend (clang→wasm32 on ours vs clang native), RV32 (ours vs clang rv32 on the cycle model)
- [ ] Hot functions per workload (perf on uu, or the cycle model's per-function counts)
- [ ] LLVM pass knockouts on uu: the time each -O2 pass is worth per benchmark
- [ ] trace-repl captures of the hot functions (clang -O2): what the valuable passes did there
- [ ] Our side of the same functions: ctk-c's IR and our backends' code; what is missing
- [ ] Ranked recommendations: optimization, evidence, expected gain, cost, risk; cheap confirming experiments where possible
- [ ] Report (design doc) and diary; dashboard artifact updated with the inventory
