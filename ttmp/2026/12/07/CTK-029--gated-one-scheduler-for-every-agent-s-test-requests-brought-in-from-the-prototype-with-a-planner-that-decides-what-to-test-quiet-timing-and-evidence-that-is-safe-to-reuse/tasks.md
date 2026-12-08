# Tasks

- [x] Phase 1: bring the prototype in as tools/gated (tests and scenarios in CI); a catalogue generated from tools/gate/suites.ts; a scenario of the phase 4c day of 2026-12-07 under both policies
- [x] Phase 2: the planner as a library (`npm run gate -- plan EVENT`); the PRs of 2026-12-07 as test cases
- [x] Phase 3: per-item records (ctk-records/2) in spec, the corpora, the real-world harness and bench; build-once ordering
- [ ] Phase 4: the server on uu, the remote executor through tools/gate/agent.ts, `npm run gate` as its client; agreement with today's gate on three trees; the old driver deleted a week later
- [ ] Phase 5: quiet timing (a cap on co-scheduled work, memory-heavy jobs excluded, load recorded with each timed result); calibrate quietCores on uu; tools/bench/uu.sh submits timing requests
- [ ] Phase 6: declared inputs per family, enforced by sparse work directories (finish ctk-017/declared-inputs); then evidence reuse and sharing across trees, with a 5% audit on pr and a 7-day expiry
- [ ] Phase 7 (design-doc/02): one self-contained package (tools/gate + tools/gated, no imports from the repository); the .gate.d/ loader (numbered .js/.ts, .local symlinks git-ignored); `gate link`, `unlink`, `config`; the configuration sent with each request and part of fingerprints; this repository's setup moved into .gate.d/ (Csmith a declared campaign); same plans before and after; the legacy in-process runner removed; a toy repository's end-to-end test
- [ ] Decide the open questions in design-doc/01 §10 (1 decided in phase 2: data, tools/gate/events.ts)
