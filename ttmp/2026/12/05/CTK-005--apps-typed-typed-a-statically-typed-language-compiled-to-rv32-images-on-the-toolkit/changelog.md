# Changelog

## 2026-12-05

- Initial workspace created
- Port plan and survey (design/01); diary Step 1
- apps/typed: front end (tape writer) in TypeScript, the `typed` toolkit IR, lifter, projects, evaluator on
  `module.run`; the corpus copied in; every function of the corpus (467, Candela included) agrees with the
  workbench's evaluator at r0 (diary Step 2)
- apps/typed backend: tk.lower selection to `rv32`, linear-scan allocation, emission, image, the reference RV32
  interpreter, the CLI and the stage graph; every corpus project's image agrees with the evaluator at r0 (diary Step 3)
- apps/typed passes: analyses (liveness, reaching, ranges, SSA view) as tk.analysis values; O1/O2 passes (fold and
  simplify as tk.rules); speed's passes and the by-name passes (two forks, diaries log/02 and log/03); pipelines r0
  O0 O1 O2 O2+ speed loops checks broken; CLI --stages, --ssa, --regs, --fn, pass lists; every corpus project agrees
  under r0, O2 and speed, Candela and chess-search included (diary Step 4)
