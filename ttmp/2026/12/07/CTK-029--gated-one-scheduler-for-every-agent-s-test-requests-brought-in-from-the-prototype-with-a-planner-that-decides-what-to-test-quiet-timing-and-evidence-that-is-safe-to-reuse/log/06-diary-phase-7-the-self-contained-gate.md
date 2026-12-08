---
Title: 'Diary: phase 7, the self-contained gate'
Ticket: CTK-029
Status: active
Topics:
    - tooling
    - testing
    - ci
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-07T20:44:44.68790214-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: phase 7, the self-contained gate

CTK-029's last phase (design-doc/02): `tools/gate` and `tools/gated` become one self-contained tool configured by
numbered `.gate.d/` scripts, with a worktree's own scripts linked in as git-ignored `.local` symlinks; this repository's
facts move into `.gate.d/`; the legacy in-process runner goes. Worktree `compiler-toolkit-wt/gated-a`, branch
`ctk-029/gated` from 90bc440. All of CTK-029 is one PR, opened by the coordinator after this report.

## Step 1: Reading, the decisions, and the plans before the move

I read design-doc/02 (phase 7), the main design's "As built" notes, diary 05 (the switch, `ctk-inputs/3`, r62) and all
of tools/gate and tools/gated. Before changing anything I wrote down what the planner decides today, so that the move can
be checked against it: every family of the catalogue with its resolved inputs, and every event's requests for the
pull requests of 2026-12-07 and phase 6's single changed files.

### Prompt Context
**User prompt (verbatim):** (relayed by the coordinator)
- "yes ultimately i will want to make them a self contained tool. They should be able to load testing scripts from .gate.d/...js , and also .gate.d/worktrees/XXX/...js (so that worktree specific tests can be added) so that it's easy to configure the setup for a specific repository."
- "actually, make it so that the worktree specific overrides are symlinked as ....local.js (which is git ignored), and order of the files 01-... 02-... determines loadnig order. repeat back . they can be js or ts, really"
- "the symlink is not committed, and usually the files will be in a ttmp/... within the worktree, and thus kept in git, but "disabled" when merging back. gate link is nice."
- "ok, can we update ctk-029 then to overhaul that"
- "you decidewhat's best. Impement, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)"
- Earlier: "we just need one PR for all of CTK-029 once it's all done", and "let's wait for the gate runner to land, remove the legacy one, then use the new gate runner to do 4".

**Assistant interpretation:** implement design-doc/02 §2-§8 with the three decisions of §9 as made (the package stays
at `tools/gate`, `tools/gated` merged into it; `gate link` takes any file inside the worktree; at `pr` and `integrate`
the planner refuses a configuration with a `.local` file); move this repository's facts into `.gate.d/`; send the
configuration with each request; remove the old driver; test narrowly; run the final tree's `pr` once through gated.
**Inferred user intent:** a gate another repository could adopt by writing its own `.gate.d/`, and per-worktree test
setups that travel with a ticket without ever reaching main's gate by accident.
**Commit (code):** see Step 2 (this step's fixture is committed with it).

### What I did
- Read the code that holds repository facts, and where it reaches the core:
  - `tools/gate/suites.ts` (420 lines: the suites, reading `apps/c/realworld/*/manifest.json` at load), `hosts.ts`,
    `events.ts`;
  - `inputs.ts`: `LIB` (per-workspace exclusions: apps/c without `corpus/`, apps/wasm without its results and
    firmware) and `dataPins` (reads `apps/c/libc/fetch.ts`, `apps/wasm/src/spec/data.ts`, the real-world manifests);
  - `select.ts`: `ON_REQUEST = ['interp', 'rv32emu']`, and `ttmp/` as the folder that reaches nothing;
  - `tools/gated/src/catalogue.ts`: imports `SUITES`; the four `PROPOSED` families (csmith, bench/timed,
    corpus/torture-build, p4/spec) hard-coded; `plan.ts` names Csmith and `bench/timed`;
  - `job.ts` imports `SUITES` (the job finds its suite in the tree's suites.ts) and runs
    `node apps/wasm/src/spec/data.ts` for a suite with `specData`; `items.ts` imports `SUITES`;
  - `cli.ts`: the timed run's script (`tools/bench/bench.ts`, `tools/uu/timed.sh`, `~/ctk-uu/results`);
  - `deploy.ts`, `hostd.ts`, `server.ts`: `HOSTS`, `GATED` (uu, bling, the socket path), `. ~/ctk-uu/env`, and the
    job's path `TREE/tools/gate/agent.ts`;
  - `remote.ts`: `POLICY` (an event's `preemptible` after listing), and `!family.startsWith('test/')`.
- CI (`.github/workflows/test.yml`) never calls the gate: it runs `npm test` in every workspace. So "CI goes through the
  same planner and executor" has nothing to change there beyond the merged workspace's tests.
- Wrote `tools/gated/test/plan-snapshot.ts`: a snapshot of what the planner decides, depending on no gate module (the
  caller passes the families and a plan function), so the same code runs on the old and the new planner. Each distinct
  demand is stored once and plans name demands by index.
- Wrote `scripts/06-plans-before-phase7.ts` and ran it on 90bc440:
  `node ttmp/2026/12/07/CTK-029--*/scripts/06-plans-before-phase7.ts tools/gated/test/fixtures/plans-phase7.json` →
  `126 families, 180 distinct demands, 133 plans (19 cases × 7 events) → tools/gated/test/fixtures/plans-phase7.json`
  (372,862 bytes). The first version wrote every demand in full, indented: 2,197,864 bytes; deduplicated, a sixth.

### Why
- "Nothing about what runs may change" needs a record of what ran before the code that produced it is gone.
- The fingerprint's stub (`family|variant|arch`) keeps the comparison about selection and definitions: the real
  fingerprint's harness part changes with the move in any case (Step 2).

### What worked
- No plan of the 133 throws (`plans.filter(p => p.error)` is empty); `#27`'s `pr` is 55 demands plus one Csmith request.

### What didn't work
- N/A

### What I learned
- **The harness changes, so every fingerprint changes.** `ctk-inputs/3`'s harness is the git ids of
  `HARNESS_FILES` (`agent`, `enforce`, `hosts`, `inputs`, `items`, `job`, `lock`, `prepare`, `proc`, `reap`,
  `records`, `reporter`, `roots`, `schedule`, `select`, `types`, `verdict`). Phase 7 must change `job.ts` (it imports
  `SUITES`), remove `hosts.ts`, and take `LIB`, `dataPins`, `ON_REQUEST` and `ttmp/` out of `inputs.ts` and
  `select.ts`. A job's code changes, so reruns are correct: r62's evidence will not be reused by the final `pr`, and
  that run is then also the check that the moved setup runs every suite as before. I will not bend the harness to keep
  it.
- The executor runs the job code of the tree under test (`TREE/tools/gate/agent.ts --job`), so the configuration must
  reach the job some other way than the tree's `.gate.d/`: the job file will carry the suite as the client resolved it.

### What was tricky to build
- A snapshot both planners can produce: the plan module's API will change, so the snapshot takes plain shapes.

### What warrants a second pair of eyes
- N/A

### What should be done in the future
- N/A

### Code review instructions
- `tools/gated/test/plan-snapshot.ts`, `scripts/06-plans-before-phase7.ts`.

### Technical details
- The cases: the nine pull-request cases of `prs-2026-12-07.json` (#21, #22, #24, #25, #26, #27 and #27's three
  agent branches) and phase 6's ten single files (`ONE_FILE`); the events test, checkpoint, pr, integrate, timing,
  sweep, campaign.

## Step 2: tools/gated merged into tools/gate

The first decision of design-doc/02 §9: the package stays at `tools/gate`, and `tools/gated` merges into it as one
workspace, `@go-go-golems/ctk-gate`. A move with import fixes and nothing else, so that what follows is a change to one
package.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** one package first; behaviour unchanged.
**Inferred user intent:** see Step 1.
**Commit (code):** 62b2c9a — "gate: tools/gated merged into tools/gate, one workspace (@go-go-golems/ctk-gate)"

### What I did
- `git mv`: `tools/gated/src` → `tools/gate/src`, `sim/` → `tools/gate/sim`, `examples/` → `tools/gate/examples`,
  the tests into `tools/gate/test/` (gated's `helpers.ts` as `test/sched-helpers.ts`: tools/gate had a `helpers.ts`),
  the fixtures into `test/fixtures/`, gated's README as `tools/gate/docs/scheduler.md`.
- `sed`: `'../../gate/` → `'../` in src, sim and test; `'../../../gate/` → `'../../` in sim/scenarios.
- Paths in code: deploy.ts's rsync filter and the executor's and server's command lines (`tools/gated/src/` →
  `tools/gate/src/`), refs.ts's `EXEMPT`, remote.test.ts's copy of the gate, plan.test.ts's expected sets (no
  `tools/gated` suites), select.test.ts's workspace list.
- One `package.json` (gated's `scenarios` and `report` scripts), one `tsconfig.json` (gated's
  `noUncheckedIndexedAccess` now on all of it: no new error), the root workspace list and the lockfile without
  `tools/gated` (`npm install --package-lock-only --ignore-scripts`: 21 lines removed, nothing else).
- suites.ts: one `test/tools/gate`, minimum 141 (44 + 97, the two workspaces' enforced minimums; measured at the end).

### Why
- Decision 1 of §9; and the rest of the phase changes both halves together.

### What worked
- `npx tsc -p tsconfig.json`: clean. `node --test --test-concurrency=4 test/*.test.ts`: `tests 145, pass 145` (45 +
  100). `node sim/run.ts`: `128 of 128 expectations hold`.

### What didn't work
- `git add -A tools/gate tools/gated …` → `fatal: pathspec 'tools/gated' did not match any files` (the directory was
  gone); added without it.

### What I learned
- N/A

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- N/A

### What should be done in the future
- N/A

### Code review instructions
- `git show 62b2c9a --stat -M`: renames, and the few path edits listed above.

### Technical details
- N/A

## Step 3: The legacy in-process runner removed

The old driver (`npm run gate -- --local quick|affected|full`) is gone: `gate.ts` (the driver and its dispatch), the
agent's plan mode (one agent holding a slot and packing every suite itself), its packing (`schedule.ts`), its run
records and reports (`report.ts`), its slots (`lock.ts`), its per-run copies, its result cache and its tests. The one
way in is `tools/gate/bin/gate.ts`; gated's jobs (`agent.ts --job`, job.ts) are untouched in substance.

### Prompt Context
**User prompt (verbatim):** see Step 1 ("let's wait for the gate runner to land, remove the legacy one, then use the
new gate runner to do 4").
**Assistant interpretation:** delete the old driver; `npm run gate -- EVENT` is the only way in. A local run comes
back in Step 5 through the same planner and executor, in-process.
**Inferred user intent:** one code path for every test request.
**Commit (code):** (this step's commit; hash in Step 4)

### What I did
- `git rm`: `gate.ts`, `schedule.ts`, `report.ts`, `test/faults.test.ts` (the old agent's fault injection),
  `test/e2e.test.ts` (a quick run through the old driver), `test/schedule.test.ts`, `test/helpers.ts`,
  `test/fixtures/fake-runner.ts`.
- `agent.ts`: from 384 lines to its `toolchain()` and the `--job`/`--list` dispatch. `lock.ts`: `tryLockFile`,
  `lockFile` and `Cores`, without the slots and `pinSelf`. `types.ts`: without `Plan`, `ReapRequest`, `AgentEvent`,
  `HostRun`, `JobRun`, `Run`, `TIERS`, `JobResult.cached`, `Host.slots`, `Host.copy`. `hosts.ts`: without `slots`,
  `copy`, `TIER_HOSTS`. `select.ts`: without `select()`, its options, `reach()` and `inputsOf()` (the planner uses
  `reachOf` on resolved inputs).
- `bin/gate.ts`: the command (`plan` to src/plan.ts, everything else to src/cli.ts), the package's `bin`, and the root
  script `"gate": "node tools/gate/bin/gate.ts"`.
- Tests: the slot test became a lock-file test; select.test.ts keeps its declared-selection tests (through `reachOf`)
  and a pattern test, without the tiers and hosts; plan.test.ts's phase-4c test compares test and checkpoint with
  `pr`'s required set instead of the old affected tier; cache.test.ts loses the cache key; enforce.test.ts loses the
  old driver's enforced run (Step 4 brings it back through a gated job).
- `HARNESS_FILES` without `schedule` (the closure test said so: `+ 'tools/gate/schedule.ts'`).

### Why
- The user: remove the legacy runner once gated has landed (it has: r62).

### What worked
- tsc clean; `tests 126, pass 126` (145 − faults 7 − e2e 2 − packing 5 − tiers and hosts 4 − cache key 1 − the old
  enforced run 1 + one pattern test).

### What didn't work
- My first cut of enforce.test.ts left two copies of four tests (two `s.index` cuts in the wrong order); restored the
  file from HEAD and cut once.

### What I learned
- N/A

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- The old driver's caches on the hosts (`~/ctk-uu/gate-cache`, `gate-locks`, `gate-agents`, `~/ctk-arm64/gate-*`) are no
  longer written or read by anything but job.ts's reaper registry (`gate-agents/gated-*.json`). Left in place (Step 8
  lists them).

### What should be done in the future
- N/A

### Code review instructions
- `git show HEAD --stat`; `tools/gate/agent.ts`, `bin/gate.ts`.

### Technical details
- N/A
