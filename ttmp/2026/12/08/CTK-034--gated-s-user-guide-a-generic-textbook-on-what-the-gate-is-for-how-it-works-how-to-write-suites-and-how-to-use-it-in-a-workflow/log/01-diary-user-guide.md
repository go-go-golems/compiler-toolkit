---
Title: 'Diary: user guide'
Ticket: CTK-034
Status: active
Topics: []
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "The diary of the overhaul of tools/gate/docs/user-guide.md into a generic, textbook-style user guide."
LastUpdated: 2026-12-08T11:10:11.019450194-05:00
WhatFor: "What was done, what was run for real output, and where the docs and the code disagree."
WhenToUse: "Reviewing the guide's overhaul, or resuming it."
---

# Diary: user guide

Chronological, oldest first. Worktree `/home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/user-guide`, branch
`ctk-034/user-guide`, from main `0f28126`.

## Step 1: The request, and reading the gate

The coordinator asked for a new, generic user guide for the gate, in a textbook style, that replaces
`tools/gate/docs/user-guide.md`. I read the repository's `AGENTS.md`, loaded the `textbook-authoring` and `diary`
skills, then read the gate's README, all five docs and the source that decides what the docs describe (the CLI, the
planner, the scheduler's policy, the verdict, records, inputs, selection, enforcement, `--here`, the server-code
check), and this repository's `.gate.d/`.

Two constraints came out of the reading before any drafting. The gate's code points into the guide by section number,
and a test checks those pointers; and changing any of the gate's code, even a comment, has a cost far beyond this
pull request. So the guide keeps the section numbers the code names, with the same meaning, and no code changes.

### Prompt Context

**User prompt (verbatim):** "you should write a "generic" user guide, in a textbook authoring style, so that a new
developer or new agent learns what gate is for, how it works, how to write tests, where to look for proper reference and
more info, and how to use it in its workflow. don't index it on our test runs and all that. Just make a good user guide
documentation."

Two additions from the user, relayed verbatim by the coordinator while I worked:

- "and also how agents should not hesitate to create "task specific" gate setups / scripts to really benefit from its
  power and JS API and stochastic capabilities etc..."
- "i guess we already had a user guide, so i hope we're overhauling it, not creating more documents"

**Assistant interpretation:** Overhaul `tools/gate/docs/user-guide.md` in place into a generic guide (no ticket
numbers, dates or stories of past runs) that builds the model first, then teaches the daily workflow, writing suites,
task-specific gate setups (including campaigns, timing and proposals), sharing the machines, running without the
server, and where the reference is. Move reference-grade material into the existing reference docs; create no new file
under `tools/gate/`. Drop history anecdotes from all the gate's docs and README.

**Inferred user intent:** A new developer or agent should be able to read one document and use the gate correctly
tomorrow, and should treat a task-specific gate configuration as the normal way to work, not an exception.

**Commit (code):** N/A (no code change in this step)

### What I did

- Read `tools/gate/README.md`, `docs/user-guide.md` (1,017 lines), `docs/cli.md`, `docs/config-api.md`,
  `docs/scheduler.md`, `docs/dashboard.md`.
- Read `bin/gate.ts`, `src/cli.ts`, `src/plan.ts`, `src/code.ts`, `src/policy.ts`, parts of `src/scheduler.ts`
  (supersession, confirmation, retries), `src/remote.ts` (submission notes), `src/server.ts` (cancel), `src/here.ts`,
  `types.ts`, `config.ts`, `records.ts`, `verdict.ts`, `inputs.ts`, `select.ts`, `roots.ts`, `enforce.ts`,
  `reporter.ts`, and `test/selfcontained.test.ts`.
- Read `.gate.d/` (`01-hosts.ts`, `02-data.ts`, `10-suites-packages.ts`, `20-suites-wasm.ts`, `30-suites-c.ts`,
  `50-campaigns.ts`, `60-inputs.ts`, `90-events.ts`, `lib.ts`).
- Created this diary with `docmgr doc add --ticket CTK-034 --doc-type log --title "Diary: user guide"`.

### Why

- The code is the authority; the docs are inputs to verify.

### What worked

- `npm run -s gate -- --help`, `config` and `plan` run in the worktree with no `npm install` (the gate has no runtime
  dependencies).

### What didn't work

- My first loop of `plan` commands passed the arguments as one zsh word:
  `for args in "test --changed packages/mid/test/opt.test.ts" …; do npm run -s gate -- plan $args; done` printed
  `gate plan: an event first: test, checkpoint, pr, integrate, timing, sweep, campaign` (exit 2) three times, because
  zsh does not split an unquoted `$args`. Rerun under `bash -c`.

### What I learned

- `test/selfcontained.test.ts` ("the gate points at documentation that exists") checks every `user-guide.md §N` in the
  gate's files against the guide's headings. The pointers: `load.ts:46` (§2, in a user-facing error), `verdict.ts:37`
  (§5.3, in the verdict a reader sees on a read outside the declared inputs), `items.ts:1` and `records.ts:1` (§3),
  `types.ts:14` (§3), `types.ts:28` and `inputs.ts:1`, `enforce.ts:1` (§5), `verdict.ts:1` (§3.3), `reporter.ts:1`
  (§3.2), `roots.ts:1` (§4.2), and `test/plan-snapshot.ts:10` (§5).
- Changing any of those files is costly: `inputs.ts:81` puts `verdict.ts`, `types.ts`, `records.ts`, `reporter.ts`,
  `roots.ts`, `select.ts`, `items.ts`, `enforce.ts` … into `HARNESS_FILES`, part of every suite's fingerprint, so a
  comment change there makes every item's evidence unusable; and `src/code.ts` counts every file of the gate but
  `test/`, `docs/`, `examples/`, `sim/` and Markdown as gate code, so `pr` would refuse this branch until the server is
  restarted from it. Decision: no code change; the guide keeps §2 (the configuration), §3 (suites, items, records),
  §3.2 (how a suite reports), §3.3 (verdicts), §4.2 (what a change reaches), §5 (declared inputs) and §5.3 (a read
  outside the declared inputs, and its fix), with those meanings.
- `confirmFailures`, `stopOnFail` and `deadlineMs` are fields of a request (`src/types.ts:116-120`) that the scheduler
  honours, but no client sets them: `src/cli.ts` and `src/plan.ts` have no option for them (only `sim/` and
  `test/scheduler.test.ts` do). So a real request never gets a `flaky` outcome from a confirming run today.

### What was tricky to build

- N/A (reading only).

### What warrants a second pair of eyes

- The decision to keep the old section numbers for §2–§5 constrains the guide's chapter order. The alternative,
  renumbering and editing the pointers, changes the harness fingerprint of every suite.

### What should be done in the future

- Doc/code disagreements found so far (the code wins; the docs are fixed in this ticket where they are docs):
  1. `tools/gate/docs/scheduler.md:95-96` describes `stopOnFail` and `flaky` as behaviour of a request; the client never
     asks for either (`src/cli.ts:226-310`, `src/plan.ts:341-378` have no option), so they are the scheduler core's
     capabilities, not what a real request gets.
  2. `tools/gate/roots.ts:2-3` says "a changed file outside the workspaces reaches everything"; `select.ts:116-121`
     reaches only the suites that declare such a file (it is `all` only for a root file `roots.ts` cannot read
     precisely, or a `.gitignore` without git). The header of `select.ts:14` agrees with the code. A code comment: not
     changed here (see above).
  3. `.gate.d/10-suites-packages.ts:7` points at `tools/gate's README, "Declared inputs"`, a section the README does not
     have. Not changed here (a `.gate.d/` change reaches the suites the file declares).
  4. `ttmp/2026/12/07/CTK-029--*/scripts/07-toy-repository.sh` writes `.gate.d/10-suites.ts` with `import { ARCH } from
     './lib.ts'` and a root `package.json` without `"imports"`, while the old guide (§2.2) says the toy imports
     `#gate/lib.ts` through that entry (as `test/toy.test.ts` does).
  5. `docs/cli.md`'s option table for the event commands omits `--dashboard` and `--dashboard-port`
     (`src/cli.ts:17-18, 264-265`), which only `docs/dashboard.md` mentions.
  6. `plan`'s default requester is `$USER` (`src/plan.ts:293`); an event command's is the worktree's directory name
     (`src/cli.ts:277`). `docs/cli.md`'s `plan` table says "default: the worktree's directory, the branch".

### Code review instructions

- N/A.

### Technical details

- Gate code hash of the running server at the time: `6996fbb3986b` (from `status r1265`, Step 2).

## Step 2: Real output: plans, hosts, and one failing request

Before designing the guide I captured the real output its examples will use, so that no example is reconstructed. The
planner commands touch nothing. One request to the shared server (the first of the three allowed) gave a real failing
verdict and its ledger and logs: I added a deliberately failing test file to `apps/typed`, uncommitted, sent `test`
detached, waited, inspected, and removed the file.

### Prompt Context

**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Capture real command output for the guide's examples.
**Inferred user intent:** Examples the reader can trust and reproduce.
**Commit (code):** N/A

### What I did

- `npm run -s gate -- plan test --changed packages/mid/test/opt.test.ts` (1 demand), `plan test --changed
  packages/backend/src/x64/emit.ts` (9 demands), `plan checkpoint --changed packages/backend/src/x64/emit.ts` (14),
  `plan pr --changed apps/c/src/sema/decl.ts` (54 demands and a Csmith campaign request of 440 items), `plan test
  --changed tools/gate/docs/user-guide.md` (1: `test/tools/gate`, "documents of tools/gate"), `plan test --changed
  ttmp/2026/12/08/notes.md` (0 demands), and the selection options on `apps/wasm/src/spec/main.ts`: `--also
  spec/interp` (10 demands, the last "asked for with --also"), `--engines interp` (9: `test` takes no interpreter
  suite), `--suites spec/interp` (0, with the note `spec/interp: named in --suites, but test does not take it for this
  change (the event table)`), `--suites spec` (2). Refusals, exit 2: `plan pr … --also spec/interp`, `plan test --also
  spec/interpp`. Saved under `/tmp/ctk034/plans-1.txt`, `plans-2.txt`.
- `npm run -s gate -- hosts`: both hosts up, uu "may use 12 of 12 cores", bling "4 of 4".
- `npm run -s gate -- status`: `no requests of user-guide or from this worktree (npm run gate -- status --all:
  everyone's)`.
- Wrote `apps/typed/test/example.test.ts` (one test, `assert.equal(2 + 2, 5)`), `plan test` (1 demand,
  `test/apps/typed`), then `npm run -s gate -- test --base 0f28126 --detach` → `submitted r1265`; `explain r1265`
  (`running on uu for 3 s, about 6 s left` / `nothing blocked: its jobs are running`), `status` (ACTIVE, with the
  `wait` hint), `wait r1265` (FAIL after 0:07, exit 1), `status r1265`, `ledger r1265`, `log r1265`, `log r1265 --job
  j1266 --tail 15`. Saved under `/tmp/ctk034/req1-*.txt`. Removed the test file; `git status` shows only the ticket.

### Why

- The workflow chapter teaches `status → ledger → log → --job` on a failure; it needs a real failing request.

### What worked

- The whole sequence; the log names the failing test (`test at test/example.test.ts:5:1`, `✖ two and two`).

### What didn't work

- Nothing failed that was not meant to.

### What I learned

- A package suite is one item to the scheduler: the ledger line is `fail test/apps/typed @x64 test/apps/typed
  [j1266]`, and the failing file and test are in the log, not the ledger. A suite with a lister (the spec suites, the
  corpora) gets one ledger line per script or program. This is the guide's example for "items fine enough that a
  failure names the test".
- `wait` prints a `log:` line per failing demand, ready to paste.

### What was tricky to build

- N/A.

### What warrants a second pair of eyes

- N/A.

### What should be done in the future

- N/A.

### Code review instructions

- N/A.

### Technical details

- Request r1265: tree `732674303ffde7c3`, job `j1266` on uu, `checks-off 35 (1 failed)`.

## Step 3: Task-specific setups, verified; the design written

The user's addition asks for a real chapter on task-specific gate setups. Before writing its outline I checked each
thing it would teach against the planner, with a real ticket script linked into this worktree: `gate/45-task.ts` (a
regression suite of one test file, a spec subset computed in a loop over engines, a `g.join` to `test`, and a seeded
campaign) and `gate/95-task-checkpoint.ts` (this task's checkpoints run the campaign once with 50 seeds). Then I wrote
the design doc, folding in the addition and the second rule from the user (overhaul in place, no new documents).

### Prompt Context

**User prompt (verbatim):** see Step 1 (both additions are quoted there).
**Assistant interpretation:** Design first: outline, principles, chapter order, guide vs reference, where each piece of
the old guide goes; with the task-specific chapter verified before it is outlined.
**Inferred user intent:** A guide whose every example is true of the code.
**Commit (code):** see Step 4.

### What I did

- Wrote `gate/45-task.ts`; `npm run -s gate -- link ttmp/…/CTK-034…` → `.gate.d/45-task.local.ts -> …/gate/45-task.ts`;
  `config` → `45-task.local.ts -> … (this worktree's own): 3 suites, 1 join, 1 campaign` and `(1 row joined: test
  task/mid-opt,task/spec-memory-native by 45-task.local.ts)`.
- `plan test --changed packages/mid/src/opt.ts` (13 demands; the joined row's `why` ends `(g.join in
  45-task.local.ts)`), `plan test --changed apps/wasm/src/spec/main.ts --also task/spec-memory-interp`, `plan campaign
  --seeds 100` (two campaign requests: `task/fuzz-mid` and `csmith`, 100 items each), `plan pr …` (refused, exit 2:
  `gate: pr: the configuration loads .gate.d/45-task.local.ts, a worktree's own; …`).
- Wrote `gate/95-task-checkpoint.ts` (`g.event.replace('checkpoint', p => ({ ...p, campaigns: 'once', campaignItems:
  50 }))`), linked it; `plan test --changed ttmp/x.md` and `plan checkpoint --changed packages/mid/src/opt/sccp.ts
  --suites task` (request 2: `campaign worktree/task/fuzz-mid: 1 demands, 50 items`, why `a campaign the change reaches
  (packages/mid), once at checkpoint`).
- A throw-away probe, `gate/46-probe.ts` (deleted after): a `g.fetch` with a `g.dataPins` pin and one without, and a
  second `g.timing`. `plan … --toolchains /tmp/ctk034/tc.json` (`{"x64": {"node": "v24.18.0"}}`): the pinned suite's
  fingerprint `8bcadc547b9a30ba`, the unpinned one's `c10f32dccb1f8f91?`. `plan timing` → `gate: timing: a timed run
  needs one timing family (g.timing), and the configuration has 2`.
- `npm run -s gate -- unlink` → `removed .gate.d/45-task.local.ts, .gate.d/46-probe.local.ts,
  .gate.d/95-task-checkpoint.local.ts`.
- Created the design doc with `docmgr doc add --ticket CTK-034 --doc-type design-doc --title "The user guide: outline
  and principles"` and wrote it: `design-doc/01-the-user-guide-outline-and-principles.md`.

### Why

- Each task-specific capability the chapter teaches had to be shown working in the planner before it is promised.

### What worked

- Every example loaded and planned as expected; the outputs are in `/tmp/ctk034/plans-task.txt` and
  `plans-task2.txt`.

### What didn't work

- `plan … --toolchains /tmp/ctk034/tc.json` before the file existed: `gate: ENOENT: no such file or directory, open
  '/tmp/ctk034/tc.json'` (my mistake; wrote the file and reran).

### What I learned

- **A suite a `.local` file declares is reached by every change while it is linked** (`src/plan.ts:132-135`: "a family
  … a `.local` file of this worktree touched, is reached: its definition is not main's"). With `--changed ttmp/x.md`
  (an inert path) the plan still took the three joined demands. So a ticket's joined suites run on every `test` of the
  worktree, which is what a task wants.
- `--changed` accepts a path that does not exist (`packages/mid/src/opt.ts` is a directory's name); the plan said
  `changed: packages/mid` all the same. The guide's examples use real files.
- `--suites` filters campaign requests too (`kept(f)` in `src/plan.ts:214`): with `--suites task`, Csmith's request
  was left out.
- A campaign's demand has no suite: `src/verdict.ts:76-80` passes it only when every item passed, and names the first
  three that did not (`seedN fail: …`). A seed as the item is what makes a randomized failure name its seed.
- `--also` takes suites only (`cat.ofSuite`, `src/plan.ts:123`); a campaign runs at `pr` (`campaigns: 'once'`), at
  `integrate`, at the `campaign` event, or at an event a ticket script changes. The guide teaches the seeded suite (a
  lister that prints seeds) as the way to run seeds while working.
- There is exactly one timing family (`src/plan.ts:195`): a task that needs a different timed command replaces it.

### What was tricky to build

- N/A.

### What warrants a second pair of eyes

- The chapter's advice to replace `checkpoint` in a ticket script so it runs a campaign: it is a legal configuration and
  `pr` refuses it anyway, but it changes how much a checkpoint costs on the shared hosts. The guide pairs it with
  `--seeds`/`campaignItems` to keep it small.

### What should be done in the future

- N/A.

### Code review instructions

- `gate/45-task.ts` and `gate/95-task-checkpoint.ts` are the scripts behind chapter 10's examples; link them with
  `npm run gate -- link ttmp/2026/12/08/CTK-034--…` and rerun the `plan`s above.

### Technical details

- The design keeps §2, §3, §3.2, §3.3, §4.2, §5, §5.3 at their meanings (Step 1).

## Step 4: The toy repository, and the coordinator's nine points checked

I built the guide's toy repository with a numbered script in the ticket (`scripts/01-toy-repository.sh`, adapted from
the earlier ticket's script so that the toy imports `#gate/lib.ts` through the root `package.json`'s `imports`, as the
guide will show), and captured every toy output the guide needs with `--here` on the laptop: `config`, `plan`, a
passing and a failing `test`, a read outside the declared inputs with its job log and its fix, a configuration typo, a
`.local` link and `pr`'s refusal, and, for the randomized-testing section, a seeded suite and a campaign with a planted
bug. Meanwhile the coordinator relayed nine gaps from an independent review of how agents used the gate; I checked
each against the code before writing.

### Prompt Context

**User prompt (verbatim):** see Step 1. The coordinator's nine points (relayed, not the user's words): checkpoint only
after a passing `test`; "done" is a passing checkpoint on exactly the final tree, and how to check it; `--suites`
replaces the selection, `--also` adds; one `wait`, no polling; `g.fetch`'s contract; listing happens before the fetch;
who may send `timing`; `hosts` shows everyone's jobs; reading a failure when a job died before reporting.
**Assistant interpretation:** Capture the toy's output; verify each point in the source.
**Inferred user intent:** Guidance that matches the code, so agents need not read `tools/gate/src`.
**Commit (code):** see Step 5.

### What I did

- `bash scripts/01-toy-repository.sh /tmp/ctk034/toy`, then, through a helper that prints each command, its output and
  `[exit N]` (`/tmp/ctk034/run.sh`): `config`; `plan test --base main --changed a/src/answer.txt`; `plan pr --base
  main --changed b/src/answer.txt`; `test --here --base main` (→ `nothing to submit`: no change against `main`);
  `printf "42\n\n" > a/src/answer.txt` then `test --here --base main` (PASS, 6 items); `echo 41 > b/src/answer.txt` and
  again (FAIL, `test/b/k on here: 0 passed, expected at least 3; 3 failed`, exit 1).
- A read outside: `a/run.mjs` also reads `../b/src/answer.txt` → FAIL `test/a on here: read outside its inputs:
  b/src/answer.txt (… docs/user-guide.md §5.3)`; the job log `/tmp/ctk034/toy-host/gated/jobs/1280d8-j2/log` (`#gate
  enforced: 5 of the tree's 81 files …`, the runner's `ENOENT`, `#gate read outside its inputs: b/src/answer.txt`);
  the fix `.gate.d/20-a-reads-b.ts` (`g.suite.replace('test/a', s => ({ ...s, inputs: { paths: ['b/src/answer.txt']
  } }))`) → PASS, and `plan test --changed b/src/answer.txt` now takes `test/a`.
- `.gate.d/30-typo.ts` with `timout` → `gate: 30-typo.ts: suite test/b: unknown key `timout` (…)`, exit 2.
- `link ttmp/T-1` (a `50-slow-b.ts` override), `plan test … --changed ttmp/T-1/gate/50-slow-b.ts` (takes `test/b`:
  its definition is the worktree's), `plan pr` (refused, exit 2), `unlink`.
- Seeds: `a/src/rev.mjs` (a planted bug: a list of 7 loses an element) and `a/seeds.mjs` (a lister `list N`; one
  deterministic list per seed); `ttmp/T-2/gate/60-seeds.ts` (a suite `seeds/a-rev` of 40 seeds joined to `test`, a
  campaign `fuzz/a-rev` of `{ prefix: 'seed', count: 1000 }`, and a `campaign` event, which the toy did not declare).
  `test --here --base main` → `FAIL seeds/a-rev … seeds 37 (3 failed)`, ledger `seed7`, `seed9`, `seed11`; one seed by
  hand: `echo seed7 > /tmp/items; GATED_ITEMS=/tmp/items GATED_RESULTS=/dev/stdout node a/seeds.mjs` → its line with
  `rev(rev([29,54,98,67,52,86,91])) is not the list`; `plan campaign --base main --seeds 200`; `campaign --here --base
  main --seeds 200` → `182 of 200 items passed; seed7 fail: …`, 18 seeds in the ledger.
- In this repository: `npm run -s gate -- test --here --dry-run --changed apps/wasm/src/spec/main.ts` → `--here runs
  x64 only: 3 demands of other architectures left out (test/apps/wasm, spec/native, bench)`; `explain r1265` (ended),
  `wait r1265 --detach` and `ledger r1265 --verbose` (both exit 2, naming the right option or command).

### Why

- The toy is the only place to break things safely and show the whole of a configuration; `--here` keeps it off the
  shared hosts.

### What worked

- Everything above; outputs in `/tmp/ctk034/toy-*.txt`.

### What didn't work

- `G="node vendor/gate/bin/gate.ts"; $G config` under zsh: `(eval):1: no such file or directory: node
  vendor/gate/bin/gate.ts` (exit 127), zsh does not split `$G`; moved to a bash helper.
- `plan campaign --seeds 200` and `campaign --here --seeds 200` in the toy: `gate: no merge base with origin/main:
  give the changed files (--changed)` (exit 2): the toy has no `origin`; `--base main` fixed it. Kept as a
  troubleshooting entry.

### What I learned

- The nine points, against the code:
  1. and 2. are workflow guidance; the tree a request ran is in `status` (`on <tree>`, `from HEAD … (+changes)`) and the
     current tree's hash is printed by `EVENT --dry-run` (`on tree <16 hex> (HEAD … + changes)`, no server contacted:
     `src/cli.ts:300` forwards only when not `dry`).
  3. `src/plan.ts:172`: `selected = only.length ? chosen.filter(x => kept(x.family)) : chosen` — `--suites` keeps only
     what it matches, dropping the event's other demands (the changed workspace's tests too); `--also` is added after
     (`:174-178`). Real: `plan test --changed apps/wasm/src/spec/main.ts --suites spec` → 2 demands, no
     `test/apps/wasm`.
  4. `src/server.ts:1`: the server "outlives the ones who ask it"; nothing cancels a request when its client's socket
     closes (`:128` only forgets the socket).
  5. `job.ts:200-207`: each `fetch` runs `spawnGroup(f.argv, { cwd: tree, env, … })`: in the tree's root (the host's
     copy of the whole tree, not the enforced copy), with the job's environment (`jobEnv`, `job.ts:107-114`: the
     executor's environment, `TMPDIR`, `CTK_COMMIT`, and the host's configured `env`, which sets `CTK_THIRD_PARTY` on
     uu and bling), no placeholder substitution, timeout `fetch.timeout` minutes (default 10); a non-zero exit is a
     `setup` end. The data goes where the fetch puts it; the convention (`apps/wasm/src/spec/data.ts:39-46`) is
     `$CTK_THIRD_PARTY/<name>`, else `_third_party` beside the tree, which is also where a job's `{thirdParty}`
     points (`job.ts:200`), and what the submission's `has` check looks for (`src/remote.ts:559`, the fetch's `dir`
     or name). An enforced runner gets `CTK_THIRD_PARTY` set (`job.ts:243`).
  6. `job.ts:285-311` (`listMode`): listing prepares `node_modules` and runs the listers; it runs no fetch. A lister
     that fails is not fatal: `src/remote.ts:533` notes `NAME: not listed, it runs whole (…)`. This repository's spec
     lister reads the fetched data (`apps/wasm/src/spec/runner.ts:37-41`, `readdirSync(specDir(suite))`), which works
     because the lister host (uu) has it.
  7. `timing`: `.gate.d/90-events.ts` `sentBy: 'an agent or the coordinator'`; `AGENTS.md` "Timed runs are
     `tools/bench/uu.sh LABEL …` (a `timing` request …)" and, for agents, "`test` … and `checkpoint` … Nothing
     else"; the README "Agents send test … and checkpoint …, and nothing else". Settled in the guide: `test` and
     `checkpoint` are the only events an agent sends for a verdict; `timing` is a measurement, not a verdict, sent by an
     agent or the coordinator through `tools/bench/uu.sh` when the work calls for numbers.
  8. `src/cli.ts:607-613` prints each host's running jobs, whoever's they are.
  9. A suite run whole whose job left no records: the client sums its one `suite` line (`src/verdict.ts:84-85`) into a
     record `suite` with one failure: the `suite 0 (1 failed)` form; a listed suite whose job ended without a line for
     some items: `the runner reported no outcome for it` per item (`src/scheduler.ts:751`).
- A `--here` run prints `npm run gate -- log r1 …` hints, but its scheduler state is gone when it ends; the job
  directories under the host's root stay (`/tmp/ctk034/toy-host/gated/jobs/…/log`). The guide says to read those.

### What was tricky to build

- N/A.

### What warrants a second pair of eyes

- The `timing` rule as settled (point 7).

### What should be done in the future

- Doc/code disagreement 7: `--here` prints `log` hints it cannot serve (`src/cli.ts:446-448` print the ledger and
  `log:` lines whatever the client); documented, not changed.

### Code review instructions

- `scripts/01-toy-repository.sh /tmp/x` rebuilds the toy; the seeded suite and campaign are in this step's commands.

### Technical details

- Toy outputs: `/tmp/ctk034/toy-1.txt` … `toy-5.txt`, `toy-seeds-1.txt`, `toy-seeds-2.txt` (not committed).

## Step 5: The first draft, and the second request

I wrote the guide in place, chapter by chapter in the order of the design, with every output taken from the captures
of Steps 2–4. Checking the draft against the code before sending anything found three claims that were wrong, which I
fixed; then I recaptured the task-setup plans so that each command shown matches its output exactly, and sent the
second of the three allowed requests, built to give real output for three things at once.

### Prompt Context

**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Draft the guide; capture the remaining real output.
**Inferred user intent:** A complete, true guide.
**Commit (code):** 594089f — "gate: the user guide overhauled into a generic, textbook-style guide (first draft)"

### What I did

- Wrote `tools/gate/docs/user-guide.md` (chapters 1–14 and a glossary).
- Checked against the code and corrected: (1) "the verdict asks you to raise the minimum": the hint (`verdict.ts:66`)
  is in a *passing* verdict, and `renderVerdict` (`src/verdict.ts:115-121`) prints only failing messages; the count is
  on the demand's line, the hint only in `--json FILE`. (2) "sending the event again starts its jobs over": a new
  request attaches to running jobs with the same key before it supersedes the old one (`src/scheduler.ts:340-355`);
  reworded. (3) "a Markdown file reaches its workspace's own tests only": `select.ts:159-163` reaches every suite whose
  inputs hold the file; dependents and type-checks exclude Markdown, so "usually".
- Recaptured with only `gate/45-task.ts` linked (`link …/gate/45-task.ts`): `config`, `plan test --changed ttmp/x.md`,
  `plan test --changed apps/wasm/src/spec/main.ts --also task/spec-memory-interp`, `plan pr --changed
  packages/mid/src/opt/sccp.ts` (my earlier capture had used `packages/mid/src/opt.ts`, which is not a file); then
  with `95-task-checkpoint.ts` too, `plan checkpoint … --suites task`; `unlink`.
- Request 2: a deliberate type error in `apps/typed/test/example.test.ts`, then `npm run -s gate -- test --base
  0f28126 --also test/packages/mid` → r1293, FAIL after 0:38: `3 items, 2 run, 0 shared, 1 already proven`;
  `test/apps/typed … suite 0 (1 failed)`; `pass test/tools/gate … checks-off 184 (5 skipped)` (the draft guide passed
  the doc-pointer test on the server); `pass test/packages/mid … checks-off 63, checks-on 63` from evidence. Then `log
  r1293 test/apps/typed --tail 12` (only npm's error lines), `--tail 30` (the `TS2322` line), `status` (both requests,
  each with `this checkout is tree 04c2959871419fb8`), and `checkpoint --dry-run` (`on tree 04c2959871419fb8`, the same
  hash). Removed the test file.
- Filled the guide's three placeholders with that output (§6.2, §8.7, §8.9).

### Why

- One request gave the dead job's form, cross-tree reuse and a server-side run of the gate's own tests on the draft.

### What worked

- `test/packages/mid`'s fingerprint was `3d21efb3df31da4b?` in the plan on this branch and on main's tree, and the
  server took it from evidence.

### What didn't work

- My first scripted fill of the placeholders raised `ValueError: substring not found` (it looked for a sentence I had
  worded differently); nothing was written, and the second script used the next heading as the anchor.

### What I learned

- `status` adds `(judged by the expectations it was submitted with, config …; this checkout is tree …)` only to an
  ended request whose tree is not the current one (`src/cli.ts:393-405`, `judgedNote`). That is the check for "done"
  the coordinator asked for, with today's commands: a passing checkpoint in `status` without that note ran exactly the
  current tree; `EVENT --dry-run` prints the current tree's hash without contacting the server.
- `status` also reports reuse: `2 items run, 1 already proven; about 18 s of job time not spent`.

### What was tricky to build

- Keeping the guide's own outputs true while the guide is part of the tree they describe: every request changes the
  tree hash the next output prints. Outputs are quoted from the moment they were captured, and §8.9's dry run and
  `status` were captured back to back so that their hashes agree.

### What warrants a second pair of eyes

- The guide quotes real outputs that contain this branch's name (`ctk-034/user-guide`, the default task) and this
  worktree's path. They are values in real output, not references to history; I left them rather than edit output.

### What should be done in the future

- N/A.

### Code review instructions

- Read `tools/gate/docs/user-guide.md`; `node --test tools/gate/test/selfcontained.test.ts` checks its section pointers.

### Technical details

- r1293: job `j1294` (test/apps/typed); tools/gate counted 184 passed, 5 skipped, against a minimum of 137.

## Step 6: The second reading, and the reference pages without history

I reread the draft as its only reader would, from the top, noting what a newcomer could not follow and checking each
message the guide quotes against the source. Then I carried out the design's table for the other pages: history out
of `cli.md`, `config-api.md`, `scheduler.md`, `dashboard.md` and the README, and the old guide's reference material
(the runners' items, the server's state files) moved where the design said.

### Prompt Context

**User prompt (verbatim):** see Step 1, and the additions quoted in Steps 2–3.
**Assistant interpretation:** Finish the overhaul: revise the guide, update the other docs, lose nothing true.
**Inferred user intent:** One guide to read first, and reference pages that are reference, not a history.
**Commit (code):** a59bf56 — "gate user guide: the second reading's revisions"; 143d66f — "gate docs: history out of
the reference pages and the README; what the old guide held kept"; 5546712 — "gate user guide: the quiet-timing
setting explained, the toy ticket's script shown, the host-lost entry completed"

### What I did

- Comprehension gaps found on rereading, and fixed: the toy's files were shown but not how to build one (added: the
  workspaces' `package.json`s, `npm install`, git, a branch, `--base main`); the records' `ms` field was not explained;
  `own` was defined loosely ("a workspace the change edits"; now: a changed file lies in one of the suite's own
  workspaces, per `select.ts:159-163`); the seeds example used `src/rev.mjs` without showing it; §9.2's toy ticket
  script was not shown; the supersession example used an old run's ids and a ticket branch (now the message's form,
  from `src/remote.ts:587`).
- Checked against the source every message the guide quotes: the policy refusals (`src/plan.ts:170,179`), the
  config refusal (`config.ts:224`), `same inputs on` (`src/plan.ts:328`), the cancel refusal (`src/server.ts:119`),
  the audit note (`src/scheduler.ts:542`), the fetch failure (`job.ts:207`), the no-data note (`src/remote.ts:572`), the
  no-runner note (`src/cli.ts:343`), the progress line (`src/cli.ts:424`), `no strace here` (`src/cli.ts:291`), the
  timing placeholders (`types.ts:199`, `src/cli.ts:339`), the sweep's 200-item pieces (`.gate.d/90-events.ts:105`),
  bling's 10-second load sample (`src/hostd.ts:31`), the three-day log pruning (`src/hostd.ts:183`). Reproduced the two
  Node troubleshooting entries in `/tmp`: `class A { private declare(): number … }` → `SyntaxError: Unexpected
  identifier 'declare'`; a `.ts` module under a `package.json` without `"type"` → `[MODULE_TYPELESS_PACKAGE_JSON]
  Warning: Module type of file:///tmp/ctk034/nodecheck/d/10-s.ts is not specified …`. Checked that `npm install` builds
  the toy's `node_modules/a -> ../a`, `node_modules/b -> ../b` and lock file.
- `cli.md`: dropped every ticket, PR and diary reference; `plan`'s `--requester`/`--task` defaults corrected to
  `$USER` and `worktree` (`src/plan.ts:293-294`); `--dashboard` and `--dashboard-port` added (`src/cli.ts:17,264-273`,
  port 8731 from `src/deploy.ts:126`); the empty fence removed; examples recaptured where I could run the command
  (`plan`, `hosts`, `config`, `status`'s forms, r1293's verdict); `hosts`' purpose stated; the server's state files
  added from the old guide §7.2.
- `config-api.md`: the CTK-033 prose references dropped; "user guide §9" → "§9.2" (twice); §3.1 pointers unchanged;
  the generated field tables and the tested §11 example unchanged.
- `scheduler.md`: CTK and phase references dropped; `stopOnFail`, `confirmFailures` and `deadlineMs` now said to be
  request fields that no client sets; the `phase-4c` scenario described without its date; "What is left" item 3 (the
  deleted driver) removed.
- `dashboard.md`: the CTK-030 design pointer dropped.
- README: the doc map; "Who sends what" settles `timing` (a measurement, sent through `tools/bench/uu.sh` by an agent
  or the coordinator; `test` and `checkpoint` the only events an agent sends for a verdict); the runners' items table
  moved in from the old guide §3.2; "Native only by default" without the dated quotation, and with `--also`; History
  dropped; the plan example recaptured.
- `node --test test/selfcontained.test.ts test/suite-of-your-own.test.ts test/refs.test.ts` in `tools/gate`: 8 pass,
  0 fail.

### Why

- The design's table (design-doc §6) assigns every piece of the old guide; the user's second addition forbids new
  files under `tools/gate/`, so everything moved into existing pages.

### What worked

- Every section pointer in the guide resolves to a heading (a script compared each `§N.N` against the headings).

### What didn't work

- N/A.

### What I learned

- `plan` defaults the requester to `$USER` and the task to `worktree`, unlike the event commands; that is why every
  plan's request line reads `request 1: test worktree`.

### What was tricky to build

- Moving the old guide's material without losing any: the quiet-timing calibration's conclusion is now in the guide
  §7.5 and `scheduler.md` (its history stays in `.gate.d/01-hosts.ts`'s comment), the host-loss grace in `scheduler.md`
  "What is left", the server's state files in `cli.md`.

### What warrants a second pair of eyes

- Two generated field descriptions in `config-api.md` still name CTK-029 (`memoryHeavy`, line 160; `timing`, line 290).
  They mirror `types.ts` doc comments; changing them means changing gate code, which would change every fingerprint and
  the gate code hash, so I left them.
- The guide's real outputs name this branch (`ctk-034/user-guide`) and worktree, as any real request's output does.

### What should be done in the future

- AGENTS.md's gate section says agents send `test` and `checkpoint` "and nothing else", while `.gate.d/90-events.ts`
  names `timing`'s sender as "an agent or the coordinator"; the README and guide now say `timing` is a measurement an
  agent may send. AGENTS.md is the coordinator's to reconcile.

### Code review instructions

- `git diff 0f28126 -- tools/gate/README.md tools/gate/docs/`; the guide whole; `node --test
  tools/gate/test/selfcontained.test.ts tools/gate/test/suite-of-your-own.test.ts`.

### Technical details

- The guide is 2,050 lines; reference pages: `cli.md` 457, `config-api.md` 755, `scheduler.md` 273, `dashboard.md` 127; README 145.

## Step 7: The final test, and the push

The third and last request of the brief's allowance ran `test` on the finished tree. Its plan took only the gate's own
tests, because the branch's changes are documentation of `tools/gate` and files under `ttmp/`, and it passed.

### Evidence and commits

- `npm run -s gate -- plan test --base 0f28126` → `changed: none; documents of tools/gate`, one demand,
  `test/tools/gate x64 … 6b8cf6cd07785000?`.
- `npm run -s gate -- test --base 0f28126` on HEAD f3c6959 with a clean worktree → `submitted r1297`; `PASS  test
  ctk-034/user-guide (r1297) on tree fdf757ee0090dce5 after 0:37: 1 items, 1 run, 0 shared, 0 already proven`; `pass
  test/tools/gate @x64 uu checks-off 184 (5 skipped)`.
- Commits on `ctk-034/user-guide`: 06daa89, 299d172 (design, toy script, diary), 594089f (the draft), 5ce9591,
  a59bf56, 143d66f, 5546712, f3c6959, and this step's.

### Noteworthy decisions or failures

- This entry is under `ttmp/`, an inert path, so the commit that adds it changes the tree's hash but no suite's
  fingerprint: a `checkpoint` on the pushed tree takes `test/tools/gate` from r1297's evidence.
- No `.local` links remain in `.gate.d/` (`ls .gate.d/ | grep local` prints nothing).

### Remaining requirements and next action

- The `pr` and any `checkpoint` are the coordinator's. Pushed with `git push -u origin ctk-034/user-guide`.
