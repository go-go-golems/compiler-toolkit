# Tasks

- [x] Records: `--json` (or direct record output) for spec/main.ts, the corpus runners, tools/bench check, the real-world harness; a node:test reporter for npm test (both checks modes, per workspace)
- [x] Move CTK-008's c-testsuite and GCC torture runners (scripts 12, 13) into the repository (git mv), the ticket copies left as history
- [x] tools/gate workspace: suites.ts, hosts.ts (laptop, uu, bling), expectations (today's gates.expected), records, verdicts
- [x] Remote execution: per-run copies, npm ci keyed by lockfile hash, spec data by sha256, a JSON plan over stdin to agent.ts, process groups
- [x] Scheduler: jobs packed within each host's budget, hosts in parallel, a per-host lock or queue across agents
- [x] Tree-hash cache (worktree tree incl. untracked + suite definition + toolchain versions); --no-cache
- [x] Tiers: quick, affected (workspace graph, conservative), full
- [x] Output: summary table, run JSON, --md block; exit status
- [x] Tests: unit tests, fault injection with fake runners, an end-to-end quick run
- [x] Prove parity: same counts as gates.sh and bling's suite on the same tree; faults fail with clear messages
- [ ] Switch-over after CTK-015 phases 2 and 3 merge: delete tools/uu/{gates.sh,gates.expected,sync.sh}; update AGENTS.md, tools/uu/README.md, READMEs
  - [ ] Merge origin/main; keep phase 3's behaviour in the corpus runners (apps/c/corpus/) and the CTK-011 fuzz scripts
  - [ ] Expectations to the merged tree's counts (on mid3 the agent saw c-testsuite 217/218/218 and torture 1454/1454/1449; phase 3 must explain any drop below 1455 before it merges)
  - [ ] Re-prove parity with gates.sh and the bling suite on the merged tree
  - [ ] Delete tools/uu/gates.sh, gates.expected, sync.sh
  - [ ] tools/bench/uu.sh gets its own rsync (it uses sync.sh today)
  - [ ] AGENTS.md "Where" line, tools/uu/README.md, the root README, apps/c/README; pointers to the gate in CTK-012's and CTK-015's suite scripts
  - [ ] A clean full timing with whole cores per job on a quiet uu (the design's ~7 min target is still open)
