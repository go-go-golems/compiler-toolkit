# Changelog

## 2026-12-05

- Initial workspace created
- Port plan and survey (design/01); diary Step 1
- apps/typed: front end (tape writer) in TypeScript, the `typed` toolkit IR, lifter, projects, evaluator on
  `module.run`; the corpus copied in; every function of the corpus (467, Candela included) agrees with the
  workbench's evaluator at r0 (diary Step 2)
- apps/typed backend: tk.lower selection to `rv32`, linear-scan allocation, emission, image, the reference RV32
  interpreter, the CLI and the stage graph; every corpus project's image agrees with the evaluator at r0 (diary Step 3)
