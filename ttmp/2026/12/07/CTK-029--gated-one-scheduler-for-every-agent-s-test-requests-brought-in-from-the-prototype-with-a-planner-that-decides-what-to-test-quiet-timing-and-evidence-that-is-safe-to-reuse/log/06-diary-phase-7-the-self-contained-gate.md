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
**Commit (code):** 1032555 — "gate: the legacy in-process runner removed (CTK-029 phase 7)" (hash added in Step 4)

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

## Step 4: The repository's setup moves into .gate.d/

This step makes the gate a tool configured by the repository instead of a tool that is the repository's
configuration. `.gate.d/` holds eleven numbered scripts and a helper (`lib.ts`); `tools/gate/load.ts` lists and
imports them in order, and `tools/gate/config.ts` is the API they call (`g.suite`, `g.host`, `g.event`,
`g.campaign`, `g.timing`, `g.proposal`, `g.fetch`, `g.inputRule`, `g.dataPins`, `g.onRequest`, `g.inert`,
`g.server`; each declaration kind has `.replace`, `.remove` and `.get` by name). suites.ts, hosts.ts and events.ts are
gone from the gate; so are the per-workspace exclusions of inputs.ts, ON_REQUEST of select.ts, the data pins and
plan.ts's Csmith special case (now the general campaign rule: each declared campaign whose workspaces the change
reaches, once at `pr`, unless every part ran it at `integrate`, all at `campaign`).

The server and the executors never execute configuration code. Each demand carries `run: {tool, suite, inputs,
fetch}` (the suite and its resolved inputs as the client's configuration made them); the executor starts
`TREE/<tool>/agent.ts --job` and job.ts runs from `run`; listing sends the suite definitions too. `server up` writes the
configuration's server and hosts as `deploy.json` beside the app; hostd and the server read that. The plans before and
after the move are the same (a new test against the Step 1 fixture), and a new import scan keeps the gate's code free
of the repository.

### Prompt Context
**User prompt (verbatim):** see Step 1 (the `.gate.d/...js` / `.local` / numbering requests and "you decide what's
best. Impement, commit at appropriate intervals and keep a detailed diary").
**Assistant interpretation:** move every repository fact into numbered config scripts, give the gate a loader and a
declaration API, and make the remote side run from what the client resolved.
**Inferred user intent:** one gate tool that any repository (or worktree, via `.local`) configures by dropping scripts
into `.gate.d/`.
**Commit (code):** a9943f3 — "CTK-029 phase 7: the repository's setup moves into .gate.d/; the gate reads it and
imports nothing of the repository"

### What I did
- New: `tools/gate/config.ts` (the API, checks, the Builder, `Config`), `tools/gate/load.ts` (`findRoot`,
  `listConfig`, `loadConfig`, `link`, `unlink`, `describeConfig`, `TOOL_DIR`), `tools/gate/index.ts` (the package's
  exports; `package.json` `"exports": {".": "./index.ts"}`), `tools/gate/src/here.ts` (an in-process scheduler and
  executor for `--here`; wired into cli.ts, tested in Step 5).
- `.gate.d/`: `01-hosts.ts` (laptop, uu, bling; `g.server` uu with sshHosts bling), `02-data.ts` (the pins provider,
  the `spec` fetch, `g.inert(['ttmp/'])`), `10-suites-packages.ts`, `20-suites-wasm.ts`, `30-suites-c.ts`,
  `35-suites-bench.ts`, `36-suites-realworld.ts`, `40-suites-gb.ts`, `50-campaigns.ts` (csmith, bench/timed, the two
  proposals), `60-inputs.ts` (input rules, on-request engines), `90-events.ts` (the event table), `lib.ts` (shared
  constants; not numbered, so listed as ignored), `tsconfig.json` (type-checks them against the package's types).
- src/catalogue.ts builds families from a `Config` (`catalogueOf(config)`); a family knows its `kind` and its
  `origin` (the `.gate.d/` files that declared or touched it); `demand()` adds `run`.
- src/plan.ts: the table from the configuration; the general campaign loop; a timing family from `g.timing`;
  refuses `.local` files at `pr` and `integrate`; a changed numbered `.gate.d/` file reaches the families it declared,
  a changed helper reaches everything; prints the loaded files first.
- src/inputs.ts: `fingerprinter(cat, tree, {toolchains, env})`; the harness relative to where the gate is;
  extra lines for the hosts' job environment per architecture and the `.local` files' hash.
- job.ts, items.ts, src/hostd.ts, src/remote.ts, src/server.ts, src/deploy.ts, src/cli.ts as described above;
  refs.ts takes `--inert DIR/` and exempts its own directory; cache.ts's `treeIndex` takes the inert directories.
- Tests: `test/repo.ts` (this repository's configuration for the tests), `test/same-plans.test.ts`,
  `test/selfcontained.test.ts`; the existing tests moved off `SUITES`, `POLICY` and `REPO` imports.
- `tools/bench/uu.sh` called `tools/gate/gate.ts`, which Step 3 removed: now `tools/gate/bin/gate.ts`.
- `.gitignore`: `.gate.d/*.local.*`; `tools/gate/out/` is the scenario report now.

### Why
- The user's "self contained tool … load testing scripts from .gate.d/" and the brief's work list.
- No configuration execution on the server: the server is shared by every worktree; a worktree's `.local` script
  must not run there, and the executors must run what the client planned, not what their copy says.

### What worked
- `npx tsc --noEmit -p .` clean; `node --test --test-concurrency=4 test/*.test.ts`: `tests 131, pass 131` in 26 s.
- Loading this repository's configuration directly:
  `01-hosts.ts 02-data.ts 10-suites-packages.ts 20-suites-wasm.ts 30-suites-c.ts 35-suites-bench.ts
  36-suites-realworld.ts 40-suites-gb.ts 50-campaigns.ts 60-inputs.ts 90-events.ts | lib.ts (not
  NN-name.{js,ts,mjs,mts}) | 120 [ 'laptop', 'uu', 'bling' ] 1 1 [ 'test', 'checkpoint', 'pr', 'integrate', 'timing',
  'sweep', 'campaign' ]`.
- The same plans: every one of the 124 remaining families is identical to the fixture (resolved globs, data, tools,
  npm list, definition hash, items, cores, minutes, tiers, onRequest), and all 133 plans (19 cases × 7 events) are
  identical, Csmith's campaign requests included, with three stated exceptions (test/typecheck tools/gate and
  check/ticket-references: picked in the same places with the same strength, their inputs/definition differ) and
  tools/gated's two families gone.
- The PR fixtures' `EXPECTED` test and checkpoint sets in plan.test.ts did not need a single change.
- `node tools/gate/refs.ts --inert ttmp/` → `no workspace's code names a path under ttmp/ (.)`.
- `cd .gate.d && ../node_modules/.bin/tsc -p tsconfig.json` clean, with all eleven scripts and lib.ts in `--listFiles`.

### What didn't work
- The first full test run hung in `test/remote.test.ts` (the old version, before its demands carried `run`): every
  job ended `infra` at start. Stopped by PID (`kill 3155891 3155770 3155765`). Reading `Remote.start` showed the
  missing-`run` check came after `h.cores.take(...)`, so each refused job leaked its cores; moved the check first.
- Second run: `tests 70, pass 65, fail 5`, five files failing to load with
  `SyntaxError: Unexpected identifier 'declare'` at `config.ts:233` (`private declare<T …>(…)`): Node's type stripping
  reads `private declare` as TypeScript's `declare` field modifier. Renamed the method `declarer`.
- The import scan's first run flagged `test/refs.test.ts` (a `new URL('../../../ttmp/…')` inside a string it writes to
  a fixture) and its own self-test string; both are listed as data-only files.
- `same-plans.test.ts` first asserted `16 * 7` plans; the fixture has 19 cases (nine PR cases, ten single files).

### What I learned
- `tsc` accepts `private declare(...)` as a method but Node's `--experimental-strip-types` path does not: tsc
  passing is not proof that Node will load a `.ts` file.

### What was tricky to build
- Keeping the plans identical: the suite declaration order in `.gate.d/` must match old SUITES (packages tests,
  typechecks, refs, spec, corpus, libc, bench, realworld, gb), then campaign, timing, proposals; a campaign's inputs
  are resolved like a suite's from its workspaces and `needs: data:*`.
- `preemptible` after listing used to come from `POLICY[spec.event]` on the server; the server has no table now, so
  the planner marks an itemized demand `preemptibleListed` and the server applies it after listing.

### What warrants a second pair of eyes
- Fingerprints: every suite's fingerprint changes, correctly. The scheme is `ctk-inputs/4`; the harness changed (job.ts,
  inputs.ts, items.ts, select.ts, types.ts changed content; hosts.ts left the harness), and a new `env` line holds the
  hosts' job environment. Beyond that, check/ticket-references' definition changed (its argv) and test/typecheck
  tools/gate read `.gate.d/**`. No r62 evidence will be reused; the brief says correctness over reuse.
- The `env` line is the environment of the server's hosts of that architecture; a `--here` run fingerprints with its
  own host's environment, so its evidence never mixes with the server's.

### What should be done in the future
- N/A (Step 5 continues: link/unlink/config, the toy repository, `--here`).

### Code review instructions
- Start with `tools/gate/config.ts` and `tools/gate/load.ts`, then `.gate.d/`, then `git show a9943f3 --
  tools/gate/src/plan.ts tools/gate/src/catalogue.ts tools/gate/job.ts`.
- Validate: `cd tools/gate && npx tsc --noEmit -p . && node --test --test-concurrency=4 test/*.test.ts`.

### Technical details
- `Demand.run` / `Job.run` (src/types.ts) = `JobRun {tool, suite?, inputs?, fetch?}`; `RequestSpec.config` =
  `{hash, files: [{name, local, sha256}]}` (logged by the server).
- `deploy.json` = `{schema: 'ctk-gate-deploy/1', server, hosts, fetches, config, tool}`.

## Step 5: link, unlink, config, --here, and a toy repository end to end

This step gives the configuration its commands and proves the gate is generic. `npm run gate -- link FILE…|DIR`
creates `.local` symlinks in `.gate.d/` (relative, for files inside the worktree only; a directory means its `gate/`
files). `unlink` removes them. `config` prints the loaded files and what each declared. `EVENT --here` runs a request
on this machine through the same planner, scheduler (`Remote`) and executor (`Hostd`, `agent.ts --job`) as a server
request, joined in-process, with the worktree itself as the tree. A toy repository test drives all of it through a copy
of the gate placed at `vendor/gate`.

### Prompt Context
**User prompt (verbatim):** see Step 1 ("make it so that the worktree specific overrides are symlinked as
....local.js (which is git ignored) … gate link is nice.").
**Assistant interpretation:** the link/unlink commands, the refusal at `pr`, and a test on a repository that is not
this one; a local run without the old driver.
**Inferred user intent:** an agent links its ticket's overrides for the life of its branch; the merge brings the
ticket's files but never the link.
**Commit (code):** 33efe5b — "CTK-029 phase 7: gate link, unlink and config; a toy repository end to end; the
loader's and API's tests"

### What I did
- src/cli.ts: `link` and `unlink` before loading (a stale link must still be removable), `config` (text, or
  `--json`); bin/gate.ts's usage lists them and `--here`.
- test/toy.test.ts (4 tests): a git repository in a temp dir with `.gate.d/01-hosts.mjs`, `10-suites.ts`,
  `90-events.ts`, a `lib.ts` helper and a README; workspaces a and b (b depends on a); a runner that passes when its
  `src/answer.txt` says 42; node_modules as npm leaves it for two linked workspaces; the gate copied to `vendor/gate`.
- test/config.test.ts (5 tests): declare/replace/remove and origins, fifteen refusals each naming the file, the
  order and ignored files, a broken link, `localHash` and reloading a changed file, and `tsc -p .gate.d/tsconfig.json`.
- config.ts: dropped the event-name rule (below).
- test/selfcontained.test.ts allows the package's own name.
- `.gate.d/10-suites-packages.ts`: test/tools/gate at 139.

### Why
- The user's `.local`/`gate link` design; the brief's "a toy repository end to end (its own .gate.d/, two
  workspaces, a fake runner)"; a local run (laptop or CI) "through the same planner and executor with an in-process
  scheduler".

### What worked
- `node --test test/toy.test.ts`: the four tests pass; `test --here` printed `here: here, 2 cores; every job enforced
  (strace)` and `PASS`, its job.json says `"tool": "vendor/gate"`, and with b's answer changed to 41 it exits 1 with
  `FAIL` naming test/b.
- With the ticket's override linked, every command's first line is
  `config: .gate.d/ 01-hosts.mjs, 10-suites.ts, 50-only-a.local.ts -> ticket/gate/50-only-a.ts, 90-events.ts (1 .local:
  this worktree's own)`, the fingerprint of test/a changes, and `plan pr` exits 2 with `pr: the configuration loads
  .gate.d/50-only-a.local.ts, a worktree's own`.
- Full run: `tests 140, pass 139, fail 1` (the import scan, below), then 140/140 after the fix; tsc clean.
- `npm run -s gate -- config` on this repository: `10-suites-packages.ts: 29 suites`, `36-suites-realworld.ts: 72
  suites`, `50-campaigns.ts: 1 campaign, 1 timing, 2 proposals`, `90-events.ts: 7 events`, `not loaded: lib.ts`,
  `… server: uu (hosts uu, bling); data pins: 18`.

### What didn't work
- First toy run: three of four failed. Plans exited 2 with
  `gate: policy: test selects every suite, which only pr and above may (.gate.d/, the event table)`. In a repository
  of two suites a change to a reaches both. The guard is right as `mayTakeEverything: false`; what was wrong is that
  config.ts also refused `mayTakeEverything: true` for test, checkpoint and timing by name, which is this
  repository's policy, not the tool's. Removed that rule; the toy sets `mayTakeEverything: true`.
- The same run warned `[MODULE_TYPELESS_PACKAGE_JSON] Warning: Module type of file:///tmp/…/.gate.d/10-suites.ts … is
  not specified`: Node takes a `.ts` file's module type from the nearest package.json. The toy's package.json now says
  `"type": "module"`; the README says to use `.mts` in a CommonJS repository.
- My link assertion expected the `.local` file last in the line; it is in its numbered place (between 10 and 90),
  which is the intended order. Asserted the whole line.
- The import scan then flagged `test/toy.test.ts: @go-go-golems/ctk-gate (not a node built-in)` three times (the
  toy's scripts, as strings). Allowed the package's own name.

### What I learned
- `--here` needed nothing new in the scheduler or executor: `Hostd` takes a `trees` map (tree id → worktree path)
  and treats a mapped tree as complete, so the worktree is never copied or touched (no `.complete` stamp).

### What was tricky to build
- `link` must accept any file inside the worktree (decision 2), resolve symlinks before checking (a worktree reached
  through a symlinked path), and write a relative link so the worktree can move.

### What warrants a second pair of eyes
- `--here` runs jobs in the worktree itself; `prepareTree` provisions node_modules there only when
  `checkNodeModules` fails (it would run `npm ci`, as CI does first anyway).
- A family a `.local` file touched counts as reached (its definition is not main's), so `test` takes it.

### What should be done in the future
- N/A

### Code review instructions
- `tools/gate/test/toy.test.ts` first (it reads as the user's view), then `src/here.ts`, `load.ts` `link`/`unlink`.
- `cd tools/gate && node --test test/toy.test.ts test/config.test.ts`.

### Technical details
- Commands: `npm run gate -- link ttmp/…/gate` (a directory: its `gate/` files, or the directory's own numbered
  files), `npm run gate -- unlink [NAME…]`, `npm run gate -- config [--json]`, `npm run gate -- EVENT --here
  [--host NAME]`.

## Step 6: The docs

The gate's README now describes the tool and how a repository configures it: the loader's rules, the API table, `.local`
links, and why the server never runs a script. The old driver's usage, slots, copies and cache are gone from it.
docs/scheduler.md, AGENTS.md, tools/uu/README.md, apps/c/docs/testing.md and apps/gb/README.md now point at
`.gate.d/` instead of suites.ts, events.ts and hosts.ts. Design-doc/02's open questions became §9 decisions, and a
new §10 "As built" records where the work departs from the design. tasks.md and the changelog are updated.

### Evidence and commits
- 9244ae1 — "CTK-029 phase 7 docs: configuring a repository with .gate.d/, link/unlink/config, --here;
  design-doc/02 decisions and as-built".
- `git grep -nE "tools/gated|gate/suites\.ts|gate/hosts\.ts|gate/events\.ts|gate/gate\.ts" -- ':!ttmp'` leaves only
  the same-plans test's stated exceptions, a history line in the README and a comment on the old count.

### Noteworthy decisions or failures
- AGENTS.md tells an agent to keep its overrides in `ttmp/…/<ticket>/gate/NN-name.ts`, run `npm run gate -- link` on
  that directory, and before the PR move whatever main needs into `.gate.d/` as a regular file, then `unlink`.
- tools/uu/README.md: the old driver's `~/ctk-uu/gate-<run>/` and `gate-locks/` are unused and may be deleted;
  `gate-cache/node_modules` and `gate-agents/` are still used (prepare.ts, reap.ts, hostd.ts).

### Remaining requirements and next action
- The final gate: `server up` with this tree's code and `deploy.json`, then one `pr` request (Step 7).

## Step 7: The PR's gate through gated

This step deploys the new gate to uu and bling and runs the pull request's gate once. `server up` first failed because
of a path bug. After the fix, the server started and launched both executors, and one `pr` request (r129) ran every
item of the tree: nothing could be reused, since every fingerprint changed (Step 4). r129 failed on one suite,
test/tools/gate: 137 passed against my minimum of 139. The miscount is mine, not a lost test. It was corrected, and a
second `pr` request reruns only what changed (Step 8).

### Prompt Context
**User prompt (verbatim):** see Step 1 (the coordinator's brief: "At the end, once: `npm run gate -- server up` …
then one final `pr` request. Report its exact line … Fix and rerun only what fails, then stop the server and
executors.").
**Assistant interpretation:** one real `pr` request through the new client, server and executors; fix what fails;
rerun only that.
**Inferred user intent:** prove phase 7 on the real cluster, without overtesting.
**Commit (code):** c9debee — "gate: server up starts the server with absolute paths ("$HOME"/ctk-uu/gated): its
command changes into app/ first"; 87fbfbf — "gate: test/tools/gate expects 137 in a gated job, not 139"

### What I did
- `npm run -s gate -- server status` → `the server is not running` (its log ends at r127 and a SIGTERM).
- `npm run -s gate -- server up` (twice; the first failed, below).
- `npm run -s gate -- pr --json /tmp/ctk029-p7-pr.json` on HEAD c9debee.

### Why
- The brief's final check.

### What worked
- Second `server up`: `uu: the code and deploy.json (config 919e5c23a43fc157) are in ~/ctk-uu/gated/app`, the same for
  bling, then `uu: executor connected`, `bling: executor connected`, `gated: listening on
  /home/manuel/ctk-uu/gated/gated.sock (pid 4006277)`, `the server runs on uu (pid 4006277); it starts the executors
  of bling over ssh`.
- The client: `pr ctk-029/gated for gated-a on tree 405af80a4890d9ea (HEAD c9debee): 54 demands, 54 items before
  listing`, `fingerprints with the toolchains of x64, arm64 (from the server's executors)`, `csmith: no runner in the
  configuration (g.campaign's argv), not submitted`, `submitted r129: pr ctk-029/gated`, `listed 31 of 31 suites'
  items on uu in 2.3 s`.
- The verdict line: `FAIL  pr ctk-029/gated (r129) on tree 405af80a4890d9ea after 20:21: 5957 items, 5957 run, 0
  shared, 0 already proven`. Ledger: `5957 required items: 4951 passed, 1005 known failures (suites that allow them),
  1 fail`. Every other suite passed at its counts on uu and bling (spec v1 18830 / v2 52811 on both architectures,
  torture 1518 with 126 known failures, the whole native real-world ladder and its round trips, bench on both, gb).
- No job read outside its declared inputs; the jobs ran from the job file's `run`, with the tree's own
  `tools/gate/agent.ts`.

### What didn't work
- First `server up`: `bash: line 1: ctk-uu/gated/server.log: No such file or directory`, `tail: cannot open
  'ctk-uu/gated/server.log' for reading: No such file or directory`, `the server did not start: see the log above`.
  `remote()` strips `~/` for ssh, and the start command changes into `app/` first, so the log, pid and state paths
  were relative to the wrong directory. The old code wrote `~/ctk-uu/gated` and let the shell expand it. Now it uses
  `"$HOME"/<dir>` (c9debee).
- r129: `FAIL  test/tools/gate @x64  uu  checks-off 137 (3 skipped)` / `test/tools/gate/checks-off on uu: 137 passed,
  expected at least 139, 3 skipped`. Three tests skip in a gated job: remote.test.ts's enforced test (strace does not
  nest) and plan.test.ts's two git-history tests (the uploaded tree is not a git checkout). I had counted only the
  first. Minimum set to 137 (87fbfbf).

### What I learned
- r129 took 20:21 for all 5,957 items with nothing reused; r62 took 21:48 for nearly the same work.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- Fingerprints changed for every suite, as Step 4 said; r129 confirms it (`0 shared, 0 already proven`).

### What should be done in the future
- N/A

### Code review instructions
- `git show c9debee 87fbfbf`.

### Technical details
- The request's JSON (views, verdicts, ledgers): `/tmp/ctk029-p7-pr.json` on the laptop (not committed).

## Step 8: The rerun passes; the server stopped; the user's questions and CTK-030

With the minimum corrected, a second `pr` request (r184) reran what had to run and passed in 5:38. The server and
both executors were then stopped. While these requests ran, the user asked how long the run would take, how to see
the queue, whether there is a dashboard or HTTP server, and where gated runs. Then they asked for a dashboard design in
a new ticket, which became CTK-030 (design only, committed on this branch).

### Prompt Context
**User prompt (verbatim):** see Step 7 for the gate; during the run: "how long do you think it should last?", "can I
view queued jobs / currently ongoing work on the server?", "is there a dashboard I can view? is it an HTTP server?",
"so there's a gated socket on bling and uu and such?", "so there's a gated server on bling and uu and such?", and "I
see. Can we add a nice HTTP dashboard to view what is going on as things are scheduled. Use the style CSS / widgets
of @~/Downloads/Scheduling Verification.zip . ? Make a new docmgr ticket and design document."
**Assistant interpretation:** finish the gate; answer the questions from what the code does; open CTK-030 with a
design, not an implementation.
**Inferred user intent:** see gated at work, live and in their own visual style.
**Commit (code):** 87fbfbf (the minimum); d2a7c03 — "CTK-030: a new ticket for gated's dashboard …"

### What I did
- `npm run -s gate -- pr --json /tmp/ctk029-p7-pr2.json` on 87fbfbf → r184.
- Answers given: about 22-25 minutes for r129 (r62 took 21:48; nothing reusable after the fingerprint change); the
  views are `npm run gate -- status [ID]`, `hosts`, `explain ID`, `ledger ID`, `server status`; there is no HTTP
  server, only one unix socket on uu (`~/ctk-uu/gated/gated.sock`), reached by `ssh -L`; one server, on uu; bling runs
  only an executor, started by the server over ssh.
- CTK-030: ticket, design-doc/01, diary, tasks (its log/01 Step 1 has the details).
- `npm run -s gate -- server down`, then checked both hosts for executors until none were left.

### Why
- The brief: "Fix and rerun only what fails, then stop the server and executors."

### What worked
- The final line: `PASS  pr ctk-029/gated (r184) on tree fba289379364074a after 5:38: 5957 items, 2905 run, 0
  shared, 3052 already proven`; audit `{'checked': 161, 'disagreed': []}`; ledger `5957 required items: 4952 passed,
  1005 known failures (suites that allow them)`; `pass  test/tools/gate @x64  uu  checks-off 137 (3 skipped)`; all 54
  demands pass.
- Why 2,905 ran, not only test/tools/gate: c-testsuite, torture and gb's image check read data without a pin, so their
  fingerprints end in `?` and are keyed by tree (the commit made a new tree), and known failures are never evidence.
  `status r184` said `about 62.5 min of job time not spent`.
- `server down`: `stopped the server (pid 4006277); its state is in ~/ctk-uu/gated/state`. The executors outlived it
  at first (uu's hostd pid 4006286 and its ssh to bling, bling's hostd pid 1262609). An executor keeps its jobs for 30
  s after its input ends; both were gone after about 20 s of polling (`uu=0 bling=0`).

### What didn't work
- N/A

### What I learned
- The client notes `judged with this checkout's configuration, tree 7a78be2ea9e3aab3; the request ran tree
  fba289379364074a`, because I committed the diary after submitting. The suites are equal; ttmp/ is inert.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- CTK-030 is committed on this branch; the coordinator may keep it in CTK-029's PR or move it.

### What should be done in the future
- On uu and bling: `~/ctk-uu/gated/app/tools/gated` and `~/ctk-arm64/gated/app/tools/gated` remain from before the
  merge (rsync does not delete excluded paths); the old driver's `~/ctk-uu/gate-<run>/`, `gate-locks/` and
  `gate-cache/results/` are unused.

### Code review instructions
- N/A

### Technical details
- `/tmp/ctk029-p7-pr2.json` (laptop, not committed): `items: {'total': 5957, 'cached': 3052, 'shared': 0, 'run':
  2905}`, `savedMs: 3752580`.
