# Changelog

## 2026-12-05

- Initial workspace created
- Toolkit: as-patterns in rules and `tk.choose` per function (48c9bc0)
- `apps/query`: the whole Q1 pipeline on the toolkit; all 40 corpus queries equal the workbench's plans, choices and
  results (`scripts/02-reference-outputs.mjs` writes the fixtures)
- `apps/query`: CLI, language tests and README; the toolkit tests pass under QuickJS
- `apps/query`: the SPJ normal form as a toolkit analysis and a test oracle for join ordering
