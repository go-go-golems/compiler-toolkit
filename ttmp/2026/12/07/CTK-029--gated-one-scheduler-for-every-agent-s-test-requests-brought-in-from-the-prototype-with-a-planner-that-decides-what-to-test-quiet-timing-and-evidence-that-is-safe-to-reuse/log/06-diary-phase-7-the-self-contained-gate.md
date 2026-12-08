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

<!-- Log entries in reverse chronological order (newest first) -->

## 2026-12-07 - Entry Title

<!-- Log entry content -->

## 2026-12-07 - Entry Title

<!-- Previous log entry -->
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
