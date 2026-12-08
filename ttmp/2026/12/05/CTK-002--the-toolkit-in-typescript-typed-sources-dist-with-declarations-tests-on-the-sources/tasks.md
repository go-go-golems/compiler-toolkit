# Tasks

## Done

- [x] Monorepo: the toolkit in `packages/toolkit`, `apps/` for applications (Step 2)
- [x] The sources in TypeScript, with `src/types.ts`; the same JavaScript once stripped (Step 3)
- [x] Tests and scripts in TypeScript; `test/types.test.ts` (Step 4)
- [x] `dist/` build with declarations; tests type-checked against them and run on them (Step 4)
- [x] QuickJS check on the stripped sources (Step 4)
- [x] CI and publish workflows; README, guide section 17, AGENTS.md, design.md note (Step 4)
- [x] gb-riscv32 golden check on the packed 0.2.0: 1,728 regions equal (Step 4)

## TODO

- [ ] Publish 0.2.0: tag `v0.2.0`, run publish-npm (dry run, then real) — the user's decision
- [ ] Applications, each its own ticket: `apps/query`, then `apps/tensor`, then `apps/typed`
