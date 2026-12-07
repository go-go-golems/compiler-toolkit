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
- [ ] Prove parity: same counts as gates.sh and bling's suite on the same tree; faults fail with clear messages
- [ ] Switch-over after CTK-015 phases 2 and 3 merge: delete tools/uu/{gates.sh,gates.expected,sync.sh}; update AGENTS.md, tools/uu/README.md, READMEs
