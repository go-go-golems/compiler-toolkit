# Changelog

## 2026-12-07

- Initial workspace created
- Phase 1 (5b812c4, 23aa547): the prototype in as tools/gated; its catalogue generated from tools/gate/suites.ts; the 23 scenarios hold on it; test/tools/gated in the gate
- Phase 2 (a7b6c95): the planner (tools/gate/events.ts, tools/gated/src/plan.ts, `npm run gate -- plan EVENT`); the pull requests of 2026-12-07 as its tests; the phase-4c scenario; open question 1 decided (data)

- Phase 3 (772f65e): per-item records (ctk-records/2) in spec, the corpora, wasi-libc's tests, the real-world harness, bench check and the node:test reporter; listers (--list-items, Suite.list, tools/gate/items.ts); the gate sums the lines per key (772f65e)
- Phase 4 (7d90234, e9a76be, e5ed373, c8e2f79, 8e4519e; branch ctk-029/server): host capacity, runners' outcomes and the integrate weight in the core; one agent per job (tools/gate/job.ts), an executor per host (hostd.ts), the server's driver (remote.ts, snapshot persistence), deploy.ts, `npm run gate -- EVENT` as the client with suites.ts verdicts; AGENTS.md: agents send test/checkpoint, the coordinator pr/integrate; live on uu and bling: a test request, a preemption, a lost host, agreement with --local on one tree (37 of 37 records)
- Phase 5: the timing cap (quietCores, memory-heavy suites, neighbours recorded); tools/bench/uu.sh submits timing requests; scripts/02-quiet-calibration.sh: no effect of 4 or 12 cores of gate work on the reserved CPU, so uu's quietCores is 12 (open question 3 answered)

- Phase 6 (ctk-029/inputs: 0f3b46f, 98e7bf5, 05fd47a, 6945442): ticket folders inert (refs.ts, check/ticket-references), root files precise (roots.ts, with the workspace list npm reads), declared inputs per suite (tools/gate/inputs.ts), one fingerprint for the gate and gated, enforced runs (`--enforce`: a sparse copy per job, traced; "read outside its inputs"), selection by declarations, and the reuse switch (SERVING now, REUSE = inputs + 5% audit at pr; 7-day expiry); scenarios audit and undeclared-input
- Integration (log/05): phases 4-5 and 6 merged with main (PR #27); the switch wired and on: every suite's job enforced through gated's executor (job.ts), the hosts' toolchains to the planner, REUSE on the server, evidence kept 7 days with the jobs whose lines it needs, fingerprints covering the suite's definition and the job harness (ctk-inputs/3); bling's executor started by uu over ssh (restricted key); fixes found by the gate (readTraces stack overflow, a cancelled request's wait, refs.ts's stale NAMES entry). The PR's gate through gated, enforced: r62, 54 of 55 demands, 5,958 items in 21:48, no read outside any suite's inputs; the one failure (ticket-references) fixed and rerun with the suites its fix reaches (r122 PASS)
