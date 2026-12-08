---
Title: 'Diary: gated in, and the planner'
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
LastUpdated: 2026-12-07T18:19:45.88517948-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: gated in, and the planner

## Step 1: The brief, the prototype unpacked, and a baseline

CTK-029 phases 1 and 2: bring the user's `gated` prototype into the monorepo as `tools/gated`, generate its
catalogue from `tools/gate/suites.ts`, and build the planner (`npm run gate -- plan EVENT`). The worktree is
`compiler-toolkit-wt/gated-a`, branch `ctk-029/gated-planner`, from main 6e334e7 plus the ticket's two commits
(6a396ec, 0210564). Another agent does phase 3 (per-item records in the runners) in parallel on
`ctk-029/item-records`; I don't touch the runners.

I read the design doc in full (§5, §6.1, §7 phases 1-2 and §8 are mine for these phases), the prototype's README and
scenario report in `reference/`, AGENTS.md ("Gates", "Refactors"), `tools/gate/{suites,hosts,select,gate,types}.ts`,
then unpacked the zip and read all of it before copying it in.

### Prompt Context
**User prompt (verbatim):**
- "we implemented a prototype version of a better scriptable / pluginable gate tool, in ~/Downloads/gated.zip and ~/Downloads/SCENARIOS.md . Look at it and tell me what you think."
- "create a new docmgr ticket + design doc for the new gated."
- "ok, do CTK-029"

(Relayed by the coordinating agent, whose brief scopes this agent to phases 1 and 2.)

**Assistant interpretation:** Phase 1: `tools/gated` as a private workspace, changed only for paths, imports, the
workspace entry and the tsconfig/test wiring; a catalogue generated from `SUITES` that the simulation reads (with a
test that every suite has a family), with an optional item lister per suite for phase 3 to plug into; the 23
scenarios holding on the real catalogue; a new scenario of the phase 4c day under the default policy and `TODAY`;
`test/tools/gated` in `suites.ts`. Phase 2: the planner as a library and as `npm run gate -- plan EVENT [--base REV]`,
the policy table per design §5 (deciding open question 1), its four rules, and the PRs of 2026-12-07 (#21, #22, #24,
#25, #26, #27) as test cases. Narrow testing: the package's tests, tools/gate's tests and the type check while
working; one `npm run gate -- affected --base origin/main` at the end. Commit, never push.
**Inferred user intent:** Make "how much is tested when" a policy in code that agents can't misread, so the
overtesting of 2026-12-07 (three full gates for one future PR) becomes impossible by construction, and get the
scheduler into the repository with numbers that come from the real suites rather than a transcription.
**Commit (code):** see Step 2.

### What I did
- `sha256sum ~/Downloads/gated.zip` → `84e6f13317b20734afa51635d5dd3f9f41d896d2db0df0e1b2dd04ebc40ecc24`, as the
  brief says. Unzipped into a fresh empty `/home/manuel/.claude/jobs/7781beb1/tmp/gated-unzip-a/` and read every
  file there; nothing was run from that directory.
- Copied `src/ sim/ test/ examples/ README.md package.json tsconfig.json` to `tools/gated/` (29 files). Left out
  `SCENARIOS.md`: it is `npm run report`'s output, and the ticket already keeps the as-received copy in
  `reference/02-prototype-SCENARIOS.md`.
- Root `package.json`: `"tools/gated"` after `"tools/gate"` in `workspaces`; `npm install` (no new dependency: the
  prototype's devDependencies are `@types/node 24.19.4` and `typescript 7.0.2`, the same pins as tools/gate). The
  lockfile gained only the workspace link. `.npmrc`'s min-release-age is untouched.
- Baseline, in the repository copy: `cd tools/gated && npm test` → `tests 55, pass 55, fail 0` (14 s): 25 core tests,
  23 scenarios plus the determinism test, the real-process and socket tests.

### Why
- The as-received code is committed first and unchanged, so every later change to it is a reviewable diff.

### What worked
- The prototype runs unchanged inside the monorepo on Node v24.18.0.

### What didn't work
N/A

### What I learned
- `tools/gate/suites.ts` has no Csmith suite: Csmith is CTK-011's ticket script (`apps/c/docs/testing.md`, "Csmith").
  The planner's "Csmith once at `pr`" needs the prototype's proposed `csmith` family.
- The prototype's units are finer than workspaces (`backend/a64`, `rw/zstd`, `c/realworld`). The repository's only
  declared inputs today are workspaces and their package.json dependencies (`select.ts`); finer ones are phase 6.
- Adding a workspace changes the root `package.json` and the lockfile, and `select.ts` treats any change outside the
  workspaces as reaching everything. The final `affected --base origin/main` will therefore select every suite unless
  restricted; to check with `--dry-run` at the end.

### What was tricky to build
N/A

### What warrants a second pair of eyes
N/A

### What should be done in the future
N/A

### Code review instructions
- `diff -r <unzip>/gated tools/gated` shows only `SCENARIOS.md` missing in the first commit.

### Technical details
- The zip's layout: `gated/{src,sim,test,examples}`, `package.json` (`@go-go-golems/ctk-gated`, private),
  `tsconfig.json` (includes `src sim test`).

## Step 2: Phase 1, the catalogue from suites.ts and the scenarios on it

The prototype went in unchanged as 5b812c4 (`tools/gated: the gated prototype as received`). Then the catalogue:
`src/catalogue.ts` builds gated's families from `SUITES`, and `sim/model.ts` lost its hand transcription and reads the
same catalogue. All 102 expectations of the 23 scenarios hold on it; eleven expectations or stories had to change,
each for a reason below. Committed as 23aa547.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Phase 1 of the brief: generate the catalogue, keep the scenarios true on it, add
`test/tools/gated` to the gate.
**Inferred user intent:** One source for what the checks are, so that the scheduler's simulation argues from the
repository's real suites rather than a copy that drifts.
**Commit (code):** 23aa547 — "tools/gated: the catalogue generated from tools/gate/suites.ts; the scenarios on it
(CTK-029 phase 1)"

### What I did
- `src/catalogue.ts`: one family per suite; a suite with an `engine` and a `prefix` whose name ends in `/<engine>`
  (`corpus/torture/native`, `realworld/sqlite/interp`, `libc-test/native`) is the family without the engine and the
  variant `engine=<engine>`, which is the prototype's naming; every other suite is its own family. Cores, minutes,
  timeout, architectures, tiers and workspaces are the suite's; `data` becomes `data:<name>`, `specData`
  `data:spec`; `onRequest` is select.ts's ON_REQUEST engines or `optIn`. Inputs: the suite's workspaces and,
  transitively, their package.json dependencies (`closure`). `demand()` makes a Demand with the prototype's estimate
  (15% fixed, at most 8 s).
- Items: one per suite (the suite's name) until per-item records land. `CatalogueOptions.listers` (by suite pattern,
  select.ts `matches`) gives a suite its own items; the default registry is `src/items.ts`, empty, which is where
  phase 3's listers go. A lister returning null keeps the suite coarse; an empty list is an error.
- Proposed families kept, each with the design section that wants it: `csmith` (§5, Csmith once at `pr`; its items
  are seeds), `bench/timed` (§5/§6.4, the `timing` event), `corpus/torture-build` (§6.2, build-once ordering),
  `p4/spec` (§1, the board as an exclusive resource). **Dropped:** `mid/randomized`: no such check exists (the
  optimizer's random functions are one test inside `packages/mid/test/opt.test.ts`) and the design does not ask for
  one.
- `sim/model.ts`: `CAT = new Catalogue({ listers: MODEL_LISTERS, proposedItems })`. The model's items: a workspace's
  test files as the repository has them; 240 scripts per spec suite (the spec data is not in the repository); for a
  suite with records, as many items as `suites.ts` expects to pass (bench 169 cells, xz's round trips 24 runs);
  otherwise one. Trees are versions of workspaces (units were `backend/a64`, `rw/zstd`, … in the prototype). Hosts:
  uu has every `data:` need, bling the arm64 suites', vv `data:spec` and wasi-libc.
- `tools/gated/package.json` depends on `@go-go-golems/ctk-gate` (a workspace, not a new dependency; npm install
  changed only the lockfile's workspace entry). The prototype's tsconfig type-checks the imported tools/gate files
  under `noUncheckedIndexedAccess` without an error, so it stays as it is.
- `tools/gate/suites.ts`: `test/tools/gated` (minimum 61, minutes 0.5); `tools/gate/test/select.test.ts`'s list of
  known workspaces gained `tools/gated`.
- `npm run report` writes `out/SCENARIOS.md` (ignored), so the generated report never drifts in git.
- Validation of the commit alone: `git stash push --keep-index --include-untracked`, then `npm test` in tools/gated →
  `tests 61, pass 61, fail 0`; `npm test` in tools/gate → `tests 32, pass 32, fail 0`; `node sim/run.ts` → `102 of 102
  expectations hold`.

### Why
- The variant naming keeps the scenarios' `family('corpus/torture', 'engine=interp')` calls as they were.
- Coarse items are honest: a runner that reports one record per suite proves one thing.

### What worked
- 90 of 102 expectations held on the first run on the real catalogue; the rest were transcription numbers.

### What didn't work
- First run on the catalogue: `90 of 102 expectations hold; 12 do not` (evidence-reuse ×3, partial-overlap ×4,
  campaign-in-the-gaps, build-once, merge-day ×3). The fixes and their reasons are below.
- `git stash pop` after the commit: `CONFLICT (content): Merge conflict in tools/gated/sim/scenarios/sharing.ts`; the
  stashed copy was the pre-fix one, so I took the committed file (`git checkout HEAD -- …`) and restored the full
  `sim/model.ts` from a copy I had made before splitting the commit.

### What I learned
- With inputs at workspace granularity, a change to mid, the backends or apps/c reaches most of the ladder, so most
  pull requests are large. That changes merge-day's numbers (below) and is the strongest argument for phase 6.
- Under fair queueing the largest request goes last among equals: in merge-day ada's integrate (everything mid
  reaches) takes 51 min under gated against 32 under today's FIFO, and her pr comes at 80:02 against 59:52.

### What was tricky to build
- **Expectation changes, each justified:**
  1. *evidence-reuse:* "301 items" → computed, 261 = 1 test file + 60 c-testsuite programs + 200 torture programs.
     The feature `gvn-loads` no longer asks for `mid/randomized` (dropped) nor for Csmith at `test` (design §5: no
     Csmith below `pr`); c-testsuite stands in.
  2. *partial-overlap:* its seeds are Csmith's (0.9 s each, not 20 ms). The checkpoint moves from 1:00 to 3:00 so
     that ada's 100-seed test has finished (otherwise its seeds are shared from the running job instead of taken from
     evidence). bo's request is a `checkpoint`, not a `test`: as a test it outranks ada's running 900-seed job, and the
     scheduler, correctly, runs its 400 seeds itself rather than wait about 13 minutes for them (the attach rule
     waits only when that is about as quick).
  3. *small-change-pr:* "6 test files of apps/query" → computed from the catalogue (still 6).
  4. *same-work-twice:* "7 test files of tools/gate" → the items of every check that reads tools/gate (now
     test/tools/gate and test/tools/gated, 12); "one more job" → one more per such check.
  5. *campaign-in-the-gaps:* failed once with Csmith in ada's test (tests 23 s with the campaign against 19 s
     without, over the 3 s allowed); fixed by 1, the expectation unchanged.
  6. *merge-day:* the bug's item was `mid/randomized seed42`, now `corpus/c-testsuite prog7`. "Today the last pull
     request's verdict comes more than 10 minutes later" → "today's last verdict is later, and at least four of the
     five pull requests come earlier under gated". Numbers now: last verdict 80:02 against 82:57; core-minutes 880
     against 1,074; a test's mean wait 0:02 against 1:39. The prototype's 49 against 83 minutes relied on units finer
     than a workspace (`backend/a64`, `rw/zstd`), which made bo's and dax's pull requests small.
  7. *build-once:* "3 × 1,644 not run" → the sum of the three torture engines' items.
  8. *hung*, *nowhere-to-run:* "8 items" → test/apps/gb's test files + 3.
  9. *slow-not-hung:* "not all 20" → computed (24: 20 native runs and 4 of the reference); the story no longer says
     "18 runs".

### What warrants a second pair of eyes
- `familyName`'s rule (engine + prefix + name suffix) against future suites: a suite named outside that pattern is
  its own family, which is safe but would split a family.
- Whether the model's "items = expected passes" is a fair stand-in for programs per corpus engine.

### What should be done in the future
- Phase 3 registers real listers in `src/items.ts`.
- Phase 6: inputs finer than a workspace; merge-day's margin should come back then.

### Code review instructions
- `git diff 5b812c4 23aa547 -- tools/gated/sim` for the scenario changes; `tools/gated/src/catalogue.ts`;
  `tools/gated/test/catalogue.test.ts`.
- `cd tools/gated && npm test`; `node sim/run.ts`.

### Technical details
- `catalogue()` builds the repository's catalogue once (readWorkspaces at import of the repository root).

## Step 3: Phase 2, the planner and its policy table; the phase 4c scenario

The planner turns an event and a change into demands. Its policy is a table, `tools/gate/events.ts` (data next to
`suites.ts`, deciding the design's open question 1), applied by `tools/gated/src/plan.ts`, and printed by
`npm run gate -- plan EVENT`. The tests are the pull requests of 2026-12-07 with their expected demand sets, and a
new scenario replays the phase 4c day as it happened and as planned. Committed as a7b6c95.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Phase 2 of the brief, plus phase 1's phase 4c scenario (it needs the planner).
**Inferred user intent:** "One full gate per PR" made mechanical: an agent's `test` and `checkpoint` cannot select
everything however far its change reaches.
**Commit (code):** a7b6c95 — "gated: the planner, npm run gate -- plan EVENT (CTK-029 phase 2); the phase 4c day as a
scenario"

### What I did
- `tools/gate/events.ts`: one row per event: `take` (suite patterns with `own` / `reached` / `rest` and a strength,
  each with its reason), `tier`, `mayTakeEverything`, `csmith` (`none`, `once`, `unless-parts`, `campaign`),
  `seeds`, `timing`, `budgetMin`, `preemptible`, `maxItems`. The rows follow design §5; the choices it left open are
  written into the design doc's §5 "As built".
- `tools/gated/src/plan.ts`: `plan()` (no git: a change and a fingerprint function in, requests out), `changeOf()`
  (select.ts `affected`; `own` stays where files changed even when the lockfile reaches everything), `planTree()` (the
  repository: changed files from git or `--changed`, a commit with `--head`, parts for `integrate`), `render()` and
  `main()`. `tools/gate/gate.ts` dispatches `plan` to it with a dynamic import, so `affected` and `full` are untouched.
- `tools/gated/src/inputs.ts`: the fingerprint of a family on a tree: git's object ids of its workspace closure's
  files and of what lies outside the workspaces (not ttmp/, not Markdown), hashed. Outside a git checkout the planner
  needs `--changed` and prints `no-git:` inputs.
- `Scheduler.ledger(id)` (new, `LedgerLine` in types.ts): every item of a request with its outcome, `pending` or
  `deferred`.
- Fixture: `tools/gated/test/fixtures/prs-2026-12-07.json`, written by the ticket's `scripts/01-pr-changes.ts` from
  `test/prs.ts`'s cases: the merge commits' second parents against their first (#21 0f36cec, #22 cd43b1d, #24 9ebe938,
  #25 ba6f512, #26 6e334e7), #27 as `ctk-015-4c/combined` at 89985a8 against 6e334e7, and its three parts
  (inline-a64 e4338c5 and vectorize e6db2d4 against ba6f512, rv32-remat cd42e70 against cd43b1d).
- `test/plan.test.ts` (22 tests); the scenario `sim/scenarios/phase4c.ts`; `sim/model.ts` gained `changeBetween` and
  `planned` (the planner on the model's trees).
- `suites.ts`: `test/tools/gated` at 82 (84 in a git checkout with those commits; a gate's copy skips the two tests
  that read git history).
- READMEs: gated's (the planner's table, the scenario, the files), the gate's usage block (`plan`).

### Why
- The fixture keeps the cases runnable in a gate copy and in CI's shallow checkout.
- `inputs` are computed now, though evidence stays keyed by tree until phase 6, so that the demands have their final
  shape and `integrate` can name what the parts' trees would prove.

### What worked
- All 22 planner tests passed on their first run after writing them from the planner's output and checking each set
  by hand against the table (`node test/_explore.ts`, a throwaway script, since deleted).
- `npm run gate -- plan integrate --head ctk-015-4c/combined --base 6e334e7 --parts …` prints 54 demands and a
  440-seed campaign in 0.3 s; the recommended ones show "same inputs on ctk-015-4c/inline-a64,
  ctk-015-4c/vectorize".

### What didn't work
- `node ttmp/…/scripts/01-pr-changes.ts` first failed with `fatal: Not a valid commit name
  6e334e71e8b05e0bb67e3e7d2c79fc66c5c9b4ff`: I had written #27's base hash from its short form, wrongly. The real one
  is `6e334e716a3f831484a301bcdfbbe77c6cf9e035`.
- The first fixture kept the pull requests' ttmp/ files, which named fourteen ticket folders; `ticketReaders`
  then listed the fixture as a reader of them, so every later diary edit in those tickets would have reached
  tools/gated. The fixture now leaves ttmp/ out and counts it (`ticketFiles`); the generator refuses a ticket file in
  a folder other code reads (none of these pull requests touched one).
- First phase-4c run: `Csmith: 402 seeds … instead of 2200` failed: I counted only jobs that ran to their end, and
  under gated the campaigns are preempted into pieces. Counting the campaign requests' items fixed it. `681
  core-minutes … against 1103` failed my first guess of a 0.6 ratio; the expectation is 0.7 (the agents' `test`
  iterations are the same in both scripts and are most of the cost).

### What I learned
- **The demand sets** (suites; core-minutes on uu's declared minutes × cores):

  | case | `test` | `checkpoint` | `pr` required + recommended | Csmith at `pr` | today's `affected` |
  |---|---|---|---|---|---|
  | #21 workbench | 17 / 37 | 24 / 82 | 49 + 0 / 199 | 440 | 49 / 199 |
  | #22 ladder | 10 / 24 | 17 / 78 | 39 + 10 / 192 | 440 | 39 / 192 |
  | #24 profiling, Doom | 11 / 36 | 18 / 78 | 40 + 9 / 193 | 440 | 40 / 193 |
  | #25 instrumentation | 16 / 38 | 23 / 82 | 48 + 1 / 198 | 440 | 48 / 198 |
  | #26 sema/lower | 4 / 19 | 11 / 64 | 31 + 18 / 174 | 440 | 31 / 174 |
  | #27 phase 4c | 8 / 30 | 16 / 78 | 37 + 12 / 190 | 440 | 37 / 190 |
  | #27 inline-a64 | 8 / 30 | 16 / 78 | 37 + 12 / 190 | 440 | 37 / 190 |
  | #27 rv32-remat | 7 / 18 | 12 / 64 | 36 + 13 / 190 | 440 | 36 / 190 |
  | #27 vectorize | 8 / 19 | 13 / 64 | 37 + 12 / 190 | 440 | 37 / 190 |

  (#21 changed the lockfile, so its change reaches every workspace.) Today's `affected` equals the `pr`'s required set
  in every case, which the tests check for #27's parts: each of the three agents' gates was a pull request's gate.
- **The phase 4c day, four ways** (scenario `phase-4c`):

  | | core-min | Csmith seeds | requests below pr asking for every suite | bug found at | combined verdict at |
  |---|--:|--:|--:|--:|--:|
  | as it happened, today's gate | 1,103 | 2,200 | 2 | 74:12 | 90:44 |
  | as it happened, gated | 1,062 | 2,200 | 2 | 78:14 | 96:32 |
  | planned, today's gate | 692 | 440 | 0 | 40:09 | 73:49 |
  | planned, gated | 681 | 440 | 0 | 31:11 | 63:21 |

  The planner is most of the gain; the scheduler alone, fed everything, is no faster for the combined PR (fair
  queueing serves the agents' smaller requests first).
- A `test` of a compiler change costs about 20–38 core-minutes (spec natively and the benchmarks on both
  architectures, apps/c's tests at 4 cores × 3 min). That is a choice of the table worth arguing over.

### What was tricky to build
- Keeping `own` and `reached` apart when a change outside the workspaces makes select.ts's `direct` every workspace:
  `changeOf` recomputes `own` from the files.
- The `integrate` annotation must not claim evidence: it says "same inputs on …"; the demands still run.

### What warrants a second pair of eyes
- The table's choices in design §5 "As built", above all `checkpoint` taking the tests of every reached workspace
  (#21's and #25's checkpoints take 14 test suites) and `test` taking spec and bench on both architectures.
- `inputs.ts` leaves ttmp/ out of the "outside" hash; a ticket folder that code reads (CTK-003, CTK-007) changes what
  select.ts reaches but not the fingerprint. Phase 6's refs.ts settles that rule.

### What should be done in the future
- Phase 4: `npm run gate` submits what `plan` prints; AGENTS.md's "How much to run" then points at the table.
- Phase 6: evidence from `integrate`'s "same inputs" lines.

### Code review instructions
- `tools/gate/events.ts`, then `tools/gated/src/plan.ts`, then `tools/gated/test/plan.test.ts`'s `EXPECTED`.
- `npm run gate -- plan checkpoint --changed packages/backend/src/x.ts`; `cd tools/gated && npm test`.

### Technical details
- `npm test` in tools/gated: `tests 84, pass 84, fail 0` (5 s); in tools/gate: `tests 32, pass 32, fail 0`.

## Step 4: The targeted gate on the final tree

The coordinator changed the plan mid-way: one PR for all of CTK-029, built on this branch and phase 3's, with the one
full gate run by the coordinator on the final branch. So instead of `affected --base origin/main` (which would have
selected every suite anyway: this branch changes the root package.json, the lockfile and .gitignore), I ran only the
two suites this work touches, once.

### Evidence and commits
- `npm run gate -- full --suites test/tools/gated,test/tools/gate --dry-run` → `uu: 2 suites` (test/tools/gate,
  test/tools/gated).
- `npm run gate -- full --suites test/tools/gated,test/tools/gate --md …` → **PASS**, run
  `gated-a-20261207-234020-90c5`, tree `93f52ba32121` (HEAD a7b6c95), 15 s on uu: test/tools/gate checks-off 31
  (1 skipped), test/tools/gated checks-off 82 (2 skipped).
- Commits: 5b812c4 (the prototype as received), 23aa547 (phase 1), 5f494d9 (diary Step 2), a7b6c95 (phase 2).

### Noteworthy decisions or failures
- The copy on uu skipped exactly the two git-history tests, as the minimum of 82 assumes.

### Remaining requirements and next action
- Phases 3-6 build on this branch; the coordinator merges it with `ctk-029/item-records` and runs the full gate.
