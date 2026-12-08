---
Title: 'Diary: vault report for PR #28'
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
LastUpdated: 2026-12-07T21:56:05.512356301-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: vault report for PR #28

The project report for PR #28 (CTK-029, gated) in the user's Obsidian vault (go-go-parc). Worktree
`compiler-toolkit-wt/gated-a`, branch `ctk-029/gated`. This diary is the report-writing subagent's own.

## Step 1: Reading the PR, the designs, the six diaries and the code

I read what the report has to rest on before writing any of it: PR #28's description, design-doc/01 (phases 1-6 with
their "As built" notes) and 02 (phase 7), tasks.md, the six diaries `log/01` to `log/06`, the gate's README, the
event table `.gate.d/90-events.ts`, `.gate.d/20-suites-wasm.ts` and `50-campaigns.ts`, and the parts of
`tools/gate/src/scheduler.ts`, `src/policy.ts`, `inputs.ts` and `load.ts` the report quotes. Every number in the report
is taken from one of these; none is recomputed.

### Prompt Context
**User prompt (verbatim):** "After each phase, write a detailed project report for the obsidian vault as a deep dive
technical analysis blog post using a textbook writing style (no analogies, see skill). Commit and push the obsidian
vault when done (go-go-parc vault)." and "we should keep doing vault reports as we open PRs (basically, on
signfiicant milestones)" (relayed by the coordinator, with a brief for PR #28).
**Assistant interpretation:** a textbook-style deep dive on PR #28 at
`go-go-parc/Projects/2026/12/08/PROJECT REPORT - compiler-toolkit - <title> - A Technical Deep Dive.md`, numbers
verified against the diaries and the PR; commit and push the vault (the report only); this diary committed on
`ctk-029/gated` and pushed.
**Inferred user intent:** a durable explanation of why gated exists, how it decides, and what it measured, readable
without the ticket.
**Commit (code):** N/A (documentation only).

### What I did
- `gh pr view 28 -R go-go-golems/compiler-toolkit --json …`: open, 56 commits, 158 files, +19,635 −2,765.
- Read the files listed above.
- Read the previous report (PR #27, phase 4c) for the series' frontmatter and style.

### Why
- The brief: verify every number against the diaries or the PR; invent nothing.

### What worked
- Every measurement the brief names is in a diary with its command: the phase 4c replay (log/01 Step 3), selection
  before and after (log/04 Steps 4-5), the agreement (log/03 Step 5), r62 (log/05 Step 5), r129 and r184 (log/06
  Steps 7-8), the same plans (log/06 Step 4).

### What didn't work
- N/A

### What I learned
- r184 re-ran 2,905 items not because evidence failed but because c-testsuite, torture and gb's image check read
  unpinned data (fingerprints ending in `?`, keyed by tree) and known failures are never evidence (log/06 Step 8).

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- N/A

### What should be done in the future
- N/A

### Code review instructions
- N/A

### Technical details
- N/A

## Step 2: The report written, committed and pushed in the vault

The report is at `go-go-parc/Projects/2026/12/08/PROJECT REPORT - compiler-toolkit - gated - A Planner and One
Scheduler - 681 Against 1,103 Core-Minutes on the Phase 4c Day, a PR Gate With 3,052 of 5,957 Items Already Proven - A
Technical Deep Dive.md`, text-only (tables, one Mermaid diagram, code excerpts from `.gate.d/` and `tools/gate`), linked
to the phase 4c report as the previous one. Vault commit 2f00c94, pushed.

### Evidence and commits
- Vault: 2f00c94 — "Project report: compiler-toolkit PR #28, CTK-029 (gated)" (the report only, 538 lines);
  `git push` → `4576eb5..2f00c94  main -> main`.

### Noteworthy decisions or failures
- The first Write failed: `ENAMETOOLONG: name too long, open '…/PROJECT REPORT - compiler-toolkit - gated - A Planner,
  One Scheduler and Evidence Safe to Reuse - 681 Against 1,103 Core-Minutes on the Phase 4c Day, a PR Gate in 5 Minutes
  38 With 3,052 of 5,957 Items Already Proven - A Technical Deep Dive.md.tmp.523804.81c00849d9c6'`: the file name plus
  the writer's temporary suffix passed 255 bytes. The title was shortened to 203 bytes.
- The push also published d20ab8d ("docs: publish installable design policy and verbatim IRWB prompt assets", the
  user's own commit from three hours earlier), which was on the vault's local main but not yet on origin: `git push`
  pushes the branch, so it went with mine. Reported to the coordinator.
- No figures: the tables carry the numbers, so no `_assets/` and no ticket script.
- Hostnames: only uu and bling; bling's key restriction is described without the key's path or uu's address.

### Remaining requirements and next action
- This diary committed on `ctk-029/gated` and pushed.

## Step 3: The gate's documentation: reading, a toy repository to run, and what running it showed

The coordinator sent a second task: rewrite the gate's README and write a user guide, a config API reference and a
command reference, in the textbook style, every command shown run for real. Before writing I read the code the docs
describe (`config.ts`, `types.ts`, `load.ts`, `bin/gate.ts`, `src/cli.ts`, `src/plan.ts`, `src/deploy.ts`,
`src/here.ts`, `src/remote.ts`'s job ends, `test/toy.test.ts`) and ran the commands on the laptop: `config` and `plan`
in this repository, a `--here` run of `test/packages/mid`, and every command in a toy repository. Running them found
five things wrong in the code (below); I report them and fix none.

### Prompt Context
**User prompt (verbatim):** "does gate have a nice user-guide? Maybe potentially start the vault report writer to also
write a nice README and user-guide to the gate, with examples and explanations and code snippets and API references, in
a textbook authoring style." (relayed by the coordinator, with a brief: README, docs/user-guide.md, docs/config-api.md,
docs/cli.md, docs/scheduler.md for accuracy; real output only; report code problems, don't fix them).
**Assistant interpretation:** documentation only, verified by running each command; two small ticket scripts where
they make the docs reproducible.
**Inferred user intent:** a gate another person (or repository) can pick up from its docs alone.
**Commit (code):** see Step 4.

### What I did
- `scripts/07-toy-repository.sh DIR`: writes test/toy.test.ts's repository (two workspaces, a ctk-records/2 runner,
  `.gate.d/` with hosts, suites and events, the gate copied to `vendor/gate`), so the guide's worked example can be run
  by hand. Ran it as `bash scripts/07-toy-repository.sh /tmp/gate-guide/toy`.
- In the toy: `config`, `plan test|pr`, `test --here` (pass, then b's answer 41: FAIL, exit 1), a runner made to read
  its neighbour's file (`read outside its inputs`), `link`/`unlink` of a ticket's override, seven configuration errors,
  the exit codes of usage errors.
- In this repository: `config`; `plan test --changed packages/mid/test/opt.test.ts` (1 demand); `plan checkpoint` for a
  backend and an apps/c change; `plan pr` (54 demands and a 440-item Csmith request); `plan timing`; `test --here
  --changed packages/mid/test/opt.test.ts` → `PASS … after 0:09`.
- `node src/server.ts --socket /tmp/gate-guide/s.sock --config examples/local.config.ts` with `CTK_GATED_SOCKET`:
  `hosts` → `here (x64): up, executor ?; may use 4 of 4 cores`, `status` → `no requests`. Stopped it by pid. No uu or
  bling run.
- `scripts/08-config-api-fields.ts`: the field tables of config-api.md from `types.ts` (types, doc comments) and
  `config.ts`'s KEYS (required or not); it also reports where the two disagree. They agree today (no note printed).

### Why
- The brief: a snippet that cannot run as shown is a bug; field lists generated from the types.

### What worked
- Every toy command behaved as test/toy.test.ts says; `test --here` takes under a second there.

### What didn't work
- `CTK_GATED_SOCKET=… node vendor/gate/bin/gate.ts hosts` in the toy → `gate: the configuration declares no server
  (g.server in .gate.d/): gated has nowhere to run` (exit 2): the client commands need `g.server` even with a local
  socket. Ran them from this repository instead.
- The vault report said the planner prints each take's `why`; it does not (below). Corrected in the vault (f626cb2).

### What I learned
- **Code problems found while documenting (reported, not fixed):**
  1. `plan` never shows a take's `why`: `plan.ts` collects it in `Choice.why` (line 129); neither the table nor
     `--json` (RequestSpec) carries it.
  2. A read outside the declared inputs is invisible in the client's text verdict: the toy printed only `test/a on
     here: exited 1; log here:gated/jobs/j2/log`. The reason is in `--json` (`detail.failing`: `one: fail: read outside
     its inputs: b/src/answer.txt`; `jobs[].outside`) and on the job log's last line (`#gate read outside its inputs:
     b/src/answer.txt`).
  3. The verdict's log path is wrong: `verdict.ts:75` writes `HOST:gated/jobs/<job id>/log`, but job directories are
     `<root>/gated/jobs/<server id>-<job id>/` (`/tmp/gate-guide/toy-host/gated/jobs/d41d4a-j2/log` for "j2").
  4. A suite with `optIn: true` and no engine can never be planned: `plan.ts:125` admits an on-request family only
     when `--engines` names its engine. `types.ts` says `optIn` suites run "when named (`--with NAME` or the suite's
     name)" and `engine`'s doc says "or the suite's exact name in `--suites`": `--with` does not exist (`gate: unknown
     argument --with`, exit 2), and `--suites` filters after planning.
  5. The hint `left out for their engine (--engines …)` lists the last segment of each suite's name, not its engine:
     the toy's optIn `test/b` printed `--engines b`; this repository's `plan pr` printed `--engines
     interp,rv32,rv32-emu,rt-interp,rt-rv32-emu,rv32emu`, of which only `interp` and `rv32emu` are engines.

### What was tricky to build
- Showing a read outside the inputs needs a runner that reads its neighbour's file; under enforcement the file is not
  in the job's copy, so the runner crashes (ENOENT) and the job also exits 1. The guide shows both lines.

### What warrants a second pair of eyes
- The five findings above.

### What should be done in the future
- Fix the five findings (each is small) and update the docs' notes about them.

### Code review instructions
- `bash scripts/07-toy-repository.sh /tmp/x/toy && cd /tmp/x/toy && node vendor/gate/bin/gate.ts test --here --base main`.
- `node scripts/08-config-api-fields.ts`.

### Technical details
- The toy's job directories: `/tmp/gate-guide/toy-host/gated/jobs/<server id>-j2/{job.json,log,end.json,…}`; the
  failing one's end: `{"exit":1,…,"enforced":{"files":5,"traced":true},"outside":["b/src/answer.txt"]}`.

## Step 4: The documents written, checked against the code, and committed

The README is now a short introduction, a quick start and a map of four documents: the user guide (by task, with the
toy repository as its worked example), the config API reference (field tables generated from the types), the command
reference (every command, option and exit code), and the scheduler's design page, edited for accuracy. Every output in
them was produced on the laptop in Step 3 or is quoted from CTK-029's diaries with the step named.

### Prompt Context
**User prompt (verbatim):** see Step 3.
**Assistant interpretation:** the four documents and the README; docs only.
**Inferred user intent:** see Step 3.
**Commit (code):** 37438ba — "gate docs: a short README, a user guide by task, the config API and command references"

### What I did
- `tools/gate/README.md` (142 lines): what the gate is, the quick start with two real outputs, who sends what, the docs
  map (with `docs/dashboard.md` as "the dashboard (CTK-030, coming)"), pointers for the README section names that code
  comments and two messages still use, this repository's `.gate.d/`, suites and hosts, requirements and tests,
  history.
- `tools/gate/docs/user-guide.md` (926 lines): §1 the model; §2 the toy repository from nothing (`config`, `plan`, `test
  --here`, a failure); §3 the job contract, report kinds, verdicts and the ledger; §4 events, rows, this repository's
  table, real plans for test, checkpoint (backend and apps/c) and pr; §5 declared inputs, enforcement, the toy's read
  outside and its fix; §6 fingerprints, evidence, the audit (r126, r127, r184 from log/05 and log/06); §7 the server
  (log/03 and log/06 lines); §8 quiet timing; §9 `.local` links (the toy's override); §10 `--here`; §11
  troubleshooting from the diaries' failures and Step 3's findings.
- `tools/gate/docs/config-api.md` (559 lines): every `g.*` function, the `Declare` shape, each declaration's field table
  between `<!-- fields:NAME -->` markers (`node scripts/08-config-api-fields.ts --write tools/gate/docs/config-api.md`
  rewrites them; run twice, the file is identical), defaults, and each check with the message the toy printed.
- `tools/gate/docs/cli.md` (308 lines): the summary, exit codes, each command's options with real output.
- `tools/gate/docs/scheduler.md`: links to the new pages, "26 scenarios" → 28 (`node sim/run.ts --list` lists 28),
  `TODAY` described as the old driver (removed in phase 7), not "how tools/gate schedules now".
- Checks: `node tools/gate/refs.ts --inert ttmp/` → `No workspace's code names a path under ttmp/ (.)`; `cd tools/gate
  && npm test` → `tests 140, pass 140, fail 0` (no executable file changed; run because the docs name ticket paths).

### Why
- The brief's list; the README's reference sections were the material the guide and references now hold.

### What worked
- The generated tables matched the checks: the generator printed no disagreement between `types.ts` and `KEYS`.

### What didn't work
- The first README write was refused (`File has not been read yet. Read it first before writing to it.`); read it, then
  wrote it.
- A first draft of config-api.md said `.gate.d/tsconfig.json` maps the package with `paths`; it extends the gate's
  tsconfig and the package resolves through the workspace link. Corrected before the commit.
- The first link/unlink example in cli.md mixed two toy sessions; replaced with the lines of one session.

### What I learned
- One more stale message, beyond Step 3's five: `verdict.ts` still says "declare them in suites.ts" and "raise it in
  suites.ts", and its `#inputs` verdict line for a read outside never appeared in the gated path's output (the toy's
  verdict had no such line); `load.ts` and `verdict.ts` point at README sections ("Configuring a repository",
  "Declared inputs") that are now in the guide. The README names where they went.

### What was tricky to build
- Showing server commands without running uu: the outputs are quoted from the diaries, each with its step, and the
  `hosts` line is marked as from when uu's `quietCores` was 4.

### What warrants a second pair of eyes
- The user guide's troubleshooting entries that describe fixed bugs (37410ff, c9debee): kept so that a reader who meets
  the old message finds it.

### What should be done in the future
- Fix the findings of Steps 3 and 4, then drop the docs' notes about them (config-api.md §3 and §6, cli.md's `plan`
  section, the guide's §5.3 and §11).

### Code review instructions
- Read `tools/gate/README.md`, then `docs/user-guide.md` §2 with the toy repository built by
  `scripts/07-toy-repository.sh`.
- `node ttmp/2026/12/07/CTK-029--*/scripts/08-config-api-fields.ts --write tools/gate/docs/config-api.md && git diff`
  shows nothing.

### Technical details
- The toy and its outputs: `/tmp/gate-guide/` on the laptop (not kept).
