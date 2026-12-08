# Tasks

- [x] Phase 1: bring the prototype in as tools/gated (tests and scenarios in CI); a catalogue generated from tools/gate/suites.ts; a scenario of the phase 4c day of 2026-12-07 under both policies
- [x] Phase 2: the planner as a library (`npm run gate -- plan EVENT`); the PRs of 2026-12-07 as test cases
- [x] Phase 3: per-item records (ctk-records/2) in spec, the corpora, the real-world harness and bench; build-once ordering
- [x] Phase 4: the server on uu, the remote executor through tools/gate/agent.ts, `npm run gate` as its client (branch `ctk-029/server`; live checks and agreement on one tree in log/03, Steps 4-5)
  - [ ] Agreement with the old driver on two more trees (a backend change, an apps/c change)
  - [ ] Delete the old driver (`npm run gate -- --local`, gate.ts's main, the per-run copies): moved into phase 7 (the user, 2026-12-08: "wait for the gate runner to land, remove the legacy one")
  - [x] bling's executor without the laptop (integration, log/05 Step 3): uu's server starts it over ssh with uu's key `~/.ssh/id_ed25519_gated` (chosen for bling.local by a `Host bling.local` block at the top of uu's `~/.ssh/config`), which bling accepts only `from="192.168.0.200",restrict` (no forwarding, no pty: the executor needs only stdin and stdout); `server attach HOST` stays for a host the server cannot reach
  - [ ] Keep the results of jobs that ended while their host was lost, when its executor comes back (not small: the scheduler needs late results for an ended job, the executor must not forget such jobs on hello, and under enforcement the end's trace verdict decides; log/05 Step 3)
- [x] Phase 5: quiet timing (a cap on co-scheduled work, memory-heavy jobs excluded, load recorded with each timed result); calibrate quietCores on uu (12: log/03, Step 6); tools/bench/uu.sh submits timing requests
- [x] Phase 6: declared inputs per family, enforced by sparse work directories (finish ctk-017/declared-inputs); then evidence reuse and sharing across trees, with a 5% audit on pr and a 7-day expiry (ctk-029/inputs; the check of every suite in enforced form is the PR's gate)
  - [x] The switch (integration, log/05 Step 3): every suite's job enforced through gated's executor (tools/gate/job.ts), the hosts' toolchains to the planner, the server on REUSE, evidence kept (with the jobs whose lines it needs) for 7 days, fingerprints that include the suite's definition and tools/gate's harness
  - [x] The PR's one gate through gated, enforced (log/05 Steps 4-5)
- [ ] Phase 7 (design-doc/02): one self-contained package (tools/gate + tools/gated, no imports from the repository); the .gate.d/ loader (numbered .js/.ts, .local symlinks git-ignored); `gate link`, `unlink`, `config`; the configuration sent with each request and part of fingerprints; this repository's setup moved into .gate.d/ (Csmith a declared campaign); same plans before and after; the legacy in-process runner removed; a toy repository's end-to-end test
- [ ] Decide the open questions in design-doc/01 §10 (1 decided in phase 2: data, tools/gate/events.ts)
