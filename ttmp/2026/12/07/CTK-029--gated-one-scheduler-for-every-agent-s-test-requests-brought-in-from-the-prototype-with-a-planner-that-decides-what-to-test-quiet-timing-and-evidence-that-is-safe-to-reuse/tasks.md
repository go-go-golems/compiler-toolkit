# Tasks

- [x] Phase 1: bring the prototype in as tools/gated (tests and scenarios in CI); a catalogue generated from tools/gate/suites.ts; a scenario of the phase 4c day of 2026-12-07 under both policies
- [x] Phase 2: the planner as a library (`npm run gate -- plan EVENT`); the PRs of 2026-12-07 as test cases
- [x] Phase 3: per-item records (ctk-records/2) in spec, the corpora, the real-world harness and bench; build-once ordering
- [ ] Phase 4: the server on uu, the remote executor through tools/gate/agent.ts, `npm run gate` as its client; agreement with today's gate on three trees; the old driver deleted a week later
- [ ] Phase 5: quiet timing (a cap on co-scheduled work, memory-heavy jobs excluded, load recorded with each timed result); calibrate quietCores on uu; tools/bench/uu.sh submits timing requests
- [x] Phase 6: declared inputs per family, enforced by sparse work directories (finish ctk-017/declared-inputs); then evidence reuse and sharing across trees, with a 5% audit on pr and a 7-day expiry (ctk-029/inputs; reuse ready and off: SERVING, switch to REUSE; the check of every suite in enforced form is the PR's gate, `npm run gate -- full --enforce`)
- [ ] Decide the open questions in design-doc/01 §10 (1 decided in phase 2: data, tools/gate/events.ts)
