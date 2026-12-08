# Tasks

## TODO

- [x] Survey the workbench's Q1 and the toolkit (diary Step 1)
- [x] Toolkit: as-patterns in rules, `tk.choose` per function (48c9bc0)
- [x] Parser, binder, logical IR with the reference evaluator
- [x] Rewrite passes R1–R9 on `tk.rules`; plans equal to the workbench's for all 40 queries
- [x] Cost model, join order (DPccp, greedy), operator choice, lowering with enforcers, executor
- [x] Strategy per query with `tk.choose` (estimate or counted work); choices equal to the workbench's
- [x] Differential tests: 100 random databases per schema, exhaustive small databases
- [x] CLI (`npm run q1`); its results equal the workbench CLI's for every schema
- [x] Language tests: source errors with positions, evaluator semantics, provenance, the CLI
- [x] `apps/query/README.md`
- [x] Toolkit tests under QuickJS
- [x] SPJ normal form as an analysis; join ordering keeps it (test)
- [x] README as a showcase: one query through every stage, generated output and excerpts (`scripts/03-readme-blocks.mjs`, e5e64d9)
- [x] Toolkit: `b.origin(...values)`; traces of rewritten and reordered operators reach the SQL (cef72a4)
- [ ] Decide whether the join planner's order-reaches refusal is reachable from Q1; test it or remove it
