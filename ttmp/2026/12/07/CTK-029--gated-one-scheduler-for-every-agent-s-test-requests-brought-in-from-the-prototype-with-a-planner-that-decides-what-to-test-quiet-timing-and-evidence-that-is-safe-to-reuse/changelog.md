# Changelog

## 2026-12-07

- Initial workspace created
- Phase 1 (5b812c4, 23aa547): the prototype in as tools/gated; its catalogue generated from tools/gate/suites.ts; the 23 scenarios hold on it; test/tools/gated in the gate
- Phase 2 (a7b6c95): the planner (tools/gate/events.ts, tools/gated/src/plan.ts, `npm run gate -- plan EVENT`); the pull requests of 2026-12-07 as its tests; the phase-4c scenario; open question 1 decided (data)

- Phase 3 (772f65e): per-item records (ctk-records/2) in spec, the corpora, wasi-libc's tests, the real-world harness, bench check and the node:test reporter; listers (--list-items, Suite.list, tools/gate/items.ts); the gate sums the lines per key (772f65e)

- Phase 6 (ctk-029/inputs: 0f3b46f, 98e7bf5, 05fd47a, 6945442): ticket folders inert (refs.ts, check/ticket-references), root files precise (roots.ts, with the workspace list npm reads), declared inputs per suite (tools/gate/inputs.ts), one fingerprint for the gate and gated, enforced runs (`--enforce`: a sparse copy per job, traced; "read outside its inputs"), selection by declarations, and the reuse switch (SERVING now, REUSE = inputs + 5% audit at pr; 7-day expiry); scenarios audit and undeclared-input
