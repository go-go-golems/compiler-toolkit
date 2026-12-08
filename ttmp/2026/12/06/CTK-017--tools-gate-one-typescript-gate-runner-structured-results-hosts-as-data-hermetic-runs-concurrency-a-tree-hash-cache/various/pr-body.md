CTK-017: `tools/gate`, one TypeScript gate runner for the whole repository. It answers "does this tree pass?" on the
laptop, uu (x86-64) and bling (AArch64) at once, from any worktree, with one command. Every runner writes structured
records. A missing record fails, and so does a count below its expectation. The gate replaces `tools/uu/gates.sh`,
`gates.expected` and `sync.sh` (deleted here), and the AArch64 suite scripts of CTK-012 and CTK-015. On the same tree
its counts equal the old scripts' (below).

```sh
npm run gate                      # quick: on the laptop, type-checks of what a change reaches, tests of what it changed
npm run gate -- affected          # the suites a change reaches, on their hosts
npm run gate -- full              # every suite on uu and bling: what a pull request needs
npm run gate -- full --md -       # … and a Markdown block for a diary or a pull request
npm run gate -- full --with realworld          # the real-world ladder too (opt-in, about 35 minutes on uu)
```

## What it is

`tools/gate` is a new workspace (`@go-go-golems/ctk-gate`); its README is the manual.

- **Suites are data** (`suites.ts`): each has a command, how it reports, its architectures, its width in cores, its
  expected minutes and its timeout. It also lists its workspaces, its data and **its expectations**, the minimum per
  record key, by architecture where they differ (they used to be `gates.expected`). The suites:

  | Suite | Hosts |
  |---|---|
  | each workspace's `npm test`, both checks modes, one record per mode | uu; apps/wasm's also bling |
  | the spec suites v1 and v2 on interp, native, native-checked, rv32, rv32-emu | native and native-checked also bling |
  | c-testsuite and GCC torture, one suite per engine | uu |
  | `tools/bench check` | uu and bling |
  | the real-world ladder, one suite per project, opt-in | uu |

- **Hosts are data** (`hosts.ts`): laptop, uu and bling, each with its cores and its slots.
- **Records:** every runner writes `ctk-records/1` records (`--json FILE`): `apps/wasm`'s spec runner, the corpus
  runners, `bench check` and the real-world harness. `npm test` reports through a `node:test` reporter that the gate
  injects. The gate never reads a count out of a log.
- **Verdicts:** a suite fails when its job:
  - exits non-zero, times out (its whole process group is killed), or never starts (missing data, node_modules or
    spec data);
  - writes no records, or lacks an expected key;
  - passes fewer than its minimum;
  - fails anything, except in the corpora, where the pass count is the gate.

  Skips are reported, never counted as passes.
- **Remote runs:**
  - a per-run copy of exactly the tree's files (rsync);
  - node_modules cached per lockfile hash;
  - the spec data checked by its sha256 and file counts;
  - one constant ssh command, with the plan sent as JSON on stdin (no shell strings);
  - every job in its own process group;
  - flock slots per host (uu 2, bling 1), so agents queue instead of overloading the machine.
- **Scheduling:** longest first, with EASY backfilling, within each host's cores (uu 12, bling 4, laptop 4). Each job
  runs under `taskset` on as many whole cores as it is wide, both SMT threads, so node:test's concurrency follows. The
  hosts run in parallel.
- **A lost host is reported as such:** `uu lost: the connection dropped (ssh exit 255) before the run ended; …`. The
  agent removes its copy whenever it exits, short of SIGKILL. Every agent reaps what a killed agent left behind: its
  processes, still running in their own groups, and its copy.

Also in this PR:
- CTK-008's corpus runners move into `apps/c/corpus/` (`git mv`).
- Every runner gains `--json` records.
- `apps/wasm`'s spec data check now verifies an existing extraction.
- `tools/bench/uu.sh` copies the worktree itself.
- AGENTS.md, the root README, `tools/uu/README.md` and apps/c's README now point to `npm run gate`.

## Parity

**On main's tree (618c13f; diary Step 5).** The old scripts ran on main itself: `tools/uu/gates.sh` on uu, and the
bling suite of CTK-012 and CTK-015. `npm run gate -- full` ran on this branch, whose compilers are main's. All 26
counts were equal:

| Host | Count | Old scripts | tools/gate |
|---|---|--:|--:|
| uu | npm test, every workspace, both checks modes (tools/gate left out) | 1249 passed, 0 failed | 1249 passed, 0 failed |
| uu | spec v1 / v2 on interp, native, native-checked, rv32 and rv32-emu (10 counts) | 18830 / 52811 each | 18830 / 52811 each |
| uu | c-testsuite on interp / native / rv32emu | 216 / 217 / 217 | 216 / 217 / 217 |
| uu | GCC torture on interp / native / rv32emu | 1455 / 1455 / 1455 | 1455 / 1455 / 1455 |
| uu | bench check, cells equal to clang's | 130 of 130 | 130 |
| bling | apps/wasm npm test, checks off / on | 257 / 257 | 257 / 257 |
| bling | spec a64 v1 / v2, native and native-checked (4 counts) | 18830 / 52811 each | 18830 / 52811 each |
| bling | bench check, cells equal to clang's | 130 of 130 | 130 |

The comparison is the ticket's `scripts/03-parity.ts`, run over the old logs and the new run's records.

**On the merged tree** (main, the gate and the coordinator's docs). `npm run gate -- full` on this PR's head (60a278a,
plus the diary and this file; run `gate-20261207-035922-df98`) gave "gate full: PASS: 26 jobs on uu, bling, 57 records,
508556 passed, 10970 skipped; 14 min 40 s". Every count is main's.

| Host | Count | Old scripts on this tree (stopped rerun) | tools/gate on this tree |
|---|---|--:|--:|
| uu | npm test, every workspace, both checks modes | 1280 passed, 0 failed | 1280 passed (1249 + tools/gate's 31), 0 failed |
| uu | spec v1 / v2 on interp, native, native-checked, rv32 and rv32-emu (10 counts) | 18830 / 52811 each | 18830 / 52811 each |
| uu | c-testsuite on interp / native / rv32emu | not rerun | 216 / 217 / 217 |
| uu | GCC torture on interp / native / rv32emu | not rerun | 1455 / 1455 / 1455 |
| uu | bench check, cells equal to clang's | 130 of 130 | 130 |
| bling | apps/wasm npm test, checks off / on | 257 / 257 | 257 / 257 |
| bling | spec a64 v1 / v2, native and native-checked (4 counts) | 18830 / 52811 each | 18830 / 52811 each |
| bling | bench check, cells equal to clang's | 130 of 130 | 130 |

The totals differ from Step 5's (508553 passed, 10969 skipped) only by tools/gate's own tests: 31 passed and 1 skipped
now, against 28 then. The skipped one reads git, and a gate's copy has no `.git`.

**The old scripts' rerun on the merged tree was stopped before its corpora**, by the coordinator, with the user's
agreement:
- the compilers on this tree are main's (618c13f), where all 26 counts were proven equal (above);
  `git diff --stat 618c13f 8151e48 -- apps packages` shows only:
  - the moved corpus runners;
  - the spec runner's records and data check;
  - the real-world harness's records;
  - apps/c's README and tsconfig;
- by then, every other count had come out equal on this tree (the table);
- main's `gates.sh` cannot run the corpora on this tree as it stands: it calls CTK-008's runners at their old paths
  under `ttmp/`, and this branch moved them. A rerun with main's runners put back at those paths was under way when it
  was stopped.

## Fault injection

Each fault makes the gate fail, with one message that says what happened. These are tested in
`tools/gate/test/faults.test.ts` and printed by the ticket's `scripts/04-fault-demo.ts`:
- a runner that dies;
- one that exits 0 without records;
- one that writes garbage records;
- a failing test, counted by the reporter;
- a count below expectation;
- a timeout, whose grandchild must die too;
- spec data missing in the runner;
- corpus data missing before the start;
- the spec data step failing;
- node_modules missing;
- an unreachable host;
- the driver going away (the agent stops its jobs and removes its copy);
- an agent killed outright (the host is reported lost, and its orphans and copy are reaped);
- a plan the agent cannot use (refused at once).

## Wall time of a full run

| Run | Wall time | uu at the time |
|---|--:|---|
| old: `gates.sh` on uu, then the bling suite (two commands, main's tree, Step 5) | 13 min 12 s + 3 min 47 s | |
| `npm run gate -- full`, uu and bling at once (Step 7) | 10 min 10 s | quiet; one hardware thread per core then |
| the same (Step 5) | 12 min 22 s | phase 3's `gates.sh` beside it, load average 24 |
| the same, on the merged tree (this PR's head) | 14 min 40 s | phase 3's runs beside it (a bench build, `gates.sh realworld`, a timed run), load average 20 to 27 |

bling finishes in under 3 minutes, so uu sets the time. Each job now runs on whole cores. A clean timing of that on a
quiet uu has not been taken yet: uu has rarely been quiet.

## Cache and selection

**Cache:** a suite that passed is reported as cached when three things are unchanged: the tree (its git tree hash,
uncommitted and untracked files included), the suite's definition, and the host's toolchain. The run takes seconds
then: 3 s on uu for the gate's own tests. In this PR the key is the whole tree, so any edit misses, a diary included.
Per-suite keys are the follow-up.

**Selection:**

| Tier | Runs |
|---|---|
| `full` | everything; a pull request is gated on it |
| `affected` | the suites whose workspaces a change reaches, on uu and bling |
| `quick` | on the laptop: type-checks of what a change reaches, plus the tests of the workspaces changed themselves |

A change reaches:
- its workspace, and every workspace that depends on it (the package.json dependencies);
- for a Markdown file in a workspace, only that workspace's tests;
- for a file in a ticket folder, the workspaces whose code names that folder (apps/query's README test runs a CTK-003
  script);
- for any other file outside the workspaces, everything (root package files included).

**Quick takes seconds only for a change confined to one small workspace.** Anything that reaches apps/c takes minutes:
its tests alone take about 4 minutes on the laptop. A change to root files, like this branch, reaches every workspace
(5 min 45 s for this branch on the laptop).

## Known gap

A gate run lives as long as its driver. When the driver dies, the agents stop their jobs. So long campaigns (Csmith,
timed benchmark runs) stay in their own scripts.

## Follow-up: `ctk-017/declared-inputs`

Not in this PR. The branch starts at c7d6541 (WIP) and has:
- **Done:**
  - apps/query's README checker moved into apps/query;
  - a checked rule that no workspace's code names a ticket folder (so `ttmp/` selects nothing);
  - simple rules for the root package.json, package-lock.json and .gitignore.
- **To do:**
  - per-suite declared inputs;
  - cache keys from those inputs;
  - each suite on uu and bling running in a hardlinked directory holding only its declared inputs.

## For phases 2 and 3, when they merge main

- **Run `npm run gate -- full`**, not the deleted `tools/uu/gates.sh`.
- **Phase 2:** port its round-trip spec engines into `tools/gate/suites.ts`, as `spec(...)` entries with their
  expectations.
- **Phase 3:**
  - keep its behaviour in the corpus runners, now `apps/c/corpus/{c-testsuite,gcc-torture,corpus}.ts` (moved by
    `git mv`, so merges follow the rename); keep their `--json` records;
  - raise its counts in `suites.ts`, or explain any count below main's: torture 1455 on each engine, c-testsuite
    216/217/217.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
