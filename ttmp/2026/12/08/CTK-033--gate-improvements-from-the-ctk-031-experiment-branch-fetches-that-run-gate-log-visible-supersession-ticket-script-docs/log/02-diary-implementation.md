---
Title: 'Diary: implementation'
Ticket: CTK-033
Status: active
Topics:
    - gate
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "The implementation of CTK-033 items 1-18 (design-doc/01 §10 order), one step per item or group, with commands, failures and commits."
LastUpdated: 2026-12-08T07:44:37.208830716-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: implementation

The diary of the subagent that implements CTK-033's eighteen gate improvements in the order of design-doc/01 §10.
Steps are chronological (oldest first, as in `log/01`).

## Step 1: The request, the worktree, the baseline, and the lock file

I read the plan (design-doc/01, all of it), `tasks.md` and the planning diary, ran `npm install` in the worktree, and
took the gate's test baseline. `npm install` modified `package-lock.json` as the plan's §9 predicts; the fix was the
one `bin` entry npm writes plus the bin's executable bit, so I committed both on their own.

### Prompt Context
**User prompt (verbatim):** "implement CTK-033, commit at appropriate intervals and keep a detailed diary as you work
(using the diary format from the skill)"
**Assistant interpretation:** Build items 1-18 of design-doc/01 in §10's order, each with a test that fails without it,
its docs and error messages, its task ticked and an "As built" note where the build differs; write recommendations
under §8.1-8.3 without implementing them (beyond C8's default); commit per item; no push, no PR. The coordinator's
brief (a summary, not the user's words) adds: test narrowly (`npm test` in `tools/gate`), show real behaviour in the toy
repository and `--here`, one `test --here --base origin/main` at the end, nothing on uu.
**Inferred user intent:** The gate stops failing its users the ways CTK-031's four agents showed, in one reviewable PR.
**Commit (code):** 5bb0bc6 — "package-lock.json: the gate's bin entry, as npm install writes it"

### What I did
- `cd compiler-toolkit-wt/gate-improve; npm install` → `git status` showed ` M package-lock.json`; `git diff` showed
  only `"bin": { "gate": "bin/gate.ts" }` added to the `@go-go-golems/ctk-gate` entry.
- A second `npm install` left the lock as it was; committed it. `git status` then showed
  ` M tools/gate/bin/gate.ts` (`old mode 100644` → `new mode 100755`): npm marks a bin executable. The file starts
  `#!/usr/bin/env node`, so the mode is right; amended the commit to include it. A third `npm install` left
  `git status --short` empty.
- Baseline: `cd tools/gate; npm test` → `ℹ tests 153 … ℹ pass 153 ℹ fail 0`, 29 s wall.
- `docmgr doc add --ticket CTK-033 --doc-type log --title "Diary: implementation"` → this file.

### Why
- The coordinator's brief: fix the lock entry in its own commit if it is a one-line, verified fix. It is one entry,
  and the mode bit is the other half of the same "install leaves the tree modified" problem.

### What worked
- Three installs, the last one leaving a clean tree.

### What didn't work
- N/A.

### What I learned
- `npm install` touches two things for a workspace `bin`: the lock entry and the file mode.

### What was tricky to build
- N/A.

### What warrants a second pair of eyes
- N/A.

### What should be done in the future
- N/A.

### Code review instructions
- `git show 5bb0bc6`; in a fresh worktree, `npm install && git status --short` prints nothing.

### Technical details
- During this step the coordinator relayed a design change from the user for D1/R1 (subpath imports `#gate/*` and
  order-independent event joins); it is recorded where D1 is built.

## Step 2: B1 — a suite's fetch is the job's work, not a host need

The first item: a branch's new fetch made its suite unrunnable on its first request, because `needsOf` turned each
fetch name into a host need `data:<name>` and the server asked the hosts for that directory before any job could make
it. I took the plan's first alternative (the job runs the request's own fetch) over refusing at plan time, dropped the
need, and added a server note for a fetch whose data no host has yet. The remote test fails exactly as r418 did with the
old `needsOf`.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Item 1 of §10: B1, with a test that fails without it, docs, task, As-built note; the
coordinator's brief adds that a data set added by a `.local` script must reach its first run with no manual step, shown
in the toy repository with `test --here`.
**Inferred user intent:** Agents adding data the gate's way stop being blocked on their first request.
**Commit (code):** b017981 — "gate: a suite's fetch is the job's work, not a host need (CTK-033 B1)"

### What I did
- `src/catalogue.ts` `needsOf`: only `(s.data ?? []).map(d => `data:${d}`)`.
- `src/remote.ts` `submit`: the data question no longer excludes `data:spec`; it also asks each host (the existing
  `has` op, one round trip) for the request's fetch names, without recording them as host data; a fetch no host has gets
  the note `SUITES: fetch NAME (WHAT) runs before its jobs, on each host that runs one: no host has its data yet`.
- Removed what existed only to satisfy the old need: `Deployment.fetches` (`src/hostd.ts`), its writer and the hosts'
  `data` from it (`src/deploy.ts`), and `--here`'s host data from the configuration's fetches (`src/here.ts`).
- Docs: `types.ts` comments of `data`/`fetch`, the matching rows of `docs/config-api.md` §6, and §8.5's paragraph.
- Tests: `test/remote.test.ts` new case and a `fetching` suite in its `SUITES`; `test/toy.test.ts` new case;
  `test/catalogue.test.ts` now asserts a fetch is not a need; `test/same-plans.test.ts` difference 3.
- Design doc §4.1: "Decision and as built"; `docmgr task check --ticket CTK-033 --id 1`.

### Why
- Refusing at plan time would only move the dead end earlier; agents would still create data by hand on every host
  (D did, and that set up B2's drains). The job already runs the fetch (`job.ts`), so the need was the only obstacle.

### What worked
- `node --test --test-name-pattern="fetch" test/remote.test.ts` → `✔ remote: a suite's own fetch runs in its job …`.
- Reverting only `needsOf` to the old line: `✖ … AssertionError [ERR_ASSERTION]:
  [{"family":"fetching",…,"outcome":"error","note":"no x64 host has data:new-data"}] … actual: 'incomplete', expected:
  'pass'` — r418's failure. Restored from `/tmp/cat.bak`.
- Toy: `✔ toy: a ticket script's new fetch runs in the first job …` (1.9 s): first `test --here` prints the note and
  `PASS … 3 items, 3 run`, the second prints no note.
- `npm test` after the fix of same-plans: see below; `npm run check` clean.

### What didn't work
- First version of the remote test: `TypeError: Cannot read properties of undefined (reading 'workspaces')` — the
  helper `demand(name, over)` evaluates `run(name)` (a lookup in `SUITES`) before `over` replaces it. Moved the suite
  into `SUITES` instead of building it in the test.
- `npm test` after the code change: `✖ the plans before and after the move are the same …` (`tests 155, pass 154,
  fail 1`): the phase-7 snapshot's spec families and demands carry `data:spec` in `needs`. Added difference 3 to the
  test's header and a `needs()` filter in `normal()`; both same-plans tests pass.

### What I learned
- `job.ts` takes the third-party directory as `CTK_THIRD_PARTY` or `<tree>/../_third_party`, while hostd's `has` takes
  `host.thirdParty` or `<root>/_third_party`. Without `CTK_THIRD_PARTY` set they are different directories; both tests
  set it. Not changed (real hosts set it in their env), but it means the note can be wrong on a host configured without
  it.

### What was tricky to build
- Keeping the fetch question from polluting the scheduler's host data: the `has` answer for fetch names is collected in
  a local set and never added to `st.spec.data`, so a fetch never turns back into a need.

### What warrants a second pair of eyes
- The note is only printed when every connected host answered (`asked`) and none has the data; a host that did not
  answer is noted separately.

### What should be done in the future
- Unify the third-party directory default of `job.ts` and `hostd.ts`.

### Code review instructions
- `git show b017981 -- tools/gate/src`; then `cd tools/gate && node --test --test-name-pattern="fetch" test/remote.test.ts test/toy.test.ts`.

### Technical details
- The toy case runs `vendor/gate/bin/gate.ts test --here --base main --suites test/a-data` with
  `CTK_THIRD_PARTY=<tmp>/fetch-third-party`.

## Step 3: D0 — the design of how a configuration is composed, before any code

While B1 was being built the coordinator relayed two messages from the user about D1 and R1. The plan had D1 document
the file-number rule ("number above 90") and the six-`../` import base; the user asked for a design that removes both
instead, and for the design to be written down first. This step writes design-doc/01 §6.0 (D0), marks D1 and R1 as
depending on it, revises §10's order, adds an attributed note to CTK-029's phase-7 design, and adds a D0 task. No code
for D0 is in this commit; the gate's own docs get the section with the code, so that they describe what exists.

### Prompt Context
**User prompt (verbatim):** "maybe there is a better solution to the 090 thing? it looks like we now use the numbering
to have "includes" for like a standard library, instead of making it easier to define things? maybe we should support
importing?" and then "update the design doc or so to make sure we keep proper design" (both relayed verbatim by the
coordinator, with its diagnosis and a requested design: `#gate/*` subpath imports, order-independent event membership
by `g.join` or a suite-side `in:`, numbers meaning only precedence, a toy test with `45-x.local.ts`, the design section
committed before any code, the principles in the gate's user-facing docs, and a note in CTK-029 design-doc/02).
**Assistant interpretation:** Replace "numbering as include order and event order" with imports by name and an additive
join declaration; write the design with principles, interfaces, alternatives, invariants and migration first.
**Inferred user intent:** The configuration stays composable as more agents write ticket scripts, by principle rather
than by documented accident.
**Commit (code):** N/A (design only; commit below).

### What I did
- Verified before writing the design (`/tmp/subpath-probe`, a throwaway repository with
  `"imports": { "#gate/*": "./.gate.d/*" }`, a `.gate.d/lib.ts` and a ticket script under `ttmp/2026/12/08/T/gate/45-x.ts`
  importing `#gate/lib.ts`, linked as `.gate.d/45-x.local.ts`):
  - Node v24.18.0, importing the real path with `?sha256=abc` as `load.ts` does: `node probe.mjs r/.gate.d/45-x.local.ts`
    → `ok x64`; the ticket path directly → `ok x64`.
  - TypeScript 7.0.2 (`node_modules/.bin/tsc`, `module`/`moduleResolution: nodenext`, `allowImportingTsExtensions`):
    exit 0; with `#gate/nope.ts`: `error TS2307: Cannot find module '#gate/nope.ts' or its corresponding type
    declarations.` for both the link and the target.
  - `tools/gate/inputs.ts:150`: a family's `definition` hashes the resolved suite's fields, not a file's text, so
    switching `.gate.d/`'s imports cannot change a fingerprint.
- design-doc/01: §6.0 D0 (problem with C's and D's evidence, three principles, `#gate/*`, `g.join` with type, checks,
  application time, planner meaning and display, `replace`/`remove`, five alternatives, invariants and tests,
  migration), a D0 row in §3.2 with a note, "depends on D0" under D1 and R1, and the revised order in §10.
- CTK-029 design-doc/02 §2: a "Note (CTK-033, 2026-12-08)" under the order rules; its text left as it was.
- `docmgr task add --ticket CTK-033 --text "0. D0: …"` (task `26ka`).

### Why
- `g.join` over a suite-side `in:`: the suite is carried to its job and fingerprinted, a row needs `when` and `why`,
  and `in:` could not join one of main's suites without a `replace`. Appending joins after the event's own rows keeps
  the planner's first-match rule and makes a join additive: it never changes a strength the table gives.
- Deferring only joins (not two-phase loading) leaves `replace`/`get` semantics untouched for existing ticket scripts.

### What worked
- Both resolution probes, as above.

### What didn't work
- N/A.

### What I learned
- Node resolves `#` imports from the package scope of the importing file's real path, so a `.local` symlink's target
  under `ttmp/` resolves against the root `package.json`; the loader's query string does not interfere.

### What was tricky to build
- Where joined rows go relative to the event's own rows. First-match means appending makes joins additive (they only
  take a suite the table does not take for this change); prepending would let a ticket script raise or lower a strength
  main's table decides, which is what `replace` is for.

### What warrants a second pair of eyes
- Whether a joined row should also make its suites "reached" when the joining file changes (the planner's
  `configured`); the design keeps today's rule (a changed file reaches the families it declares, not those it joins),
  which matches how a changed `90-events.ts` reaches nothing.

### What should be done in the future
- N/A.

### Code review instructions
- Read design-doc/01 §6.0 and the revised §10; CTK-029 design-doc/02 §2's note.

### Technical details
- The gate's docs section ("How a configuration is composed", config-api.md, linked from the README) is written with the
  code in the next step, so the docs never describe an interface that does not exist yet.

## Step 4: D0 built — `g.join`, `#gate/*` imports, and this repository's `.gate.d/` on them

D0 as designed in Step 3: `g.join(event, take)` in `config.ts`, applied in `Builder.finish` after every file; the
planner and `config` name a joined row's file; `load.ts` explains failed imports; the root `package.json` declares
`#gate/*` and `.gate.d/` imports `#gate/lib.ts`. The same-plans test passes unchanged after the switch. Three new tests
fail without the change and pass with it.

### Prompt Context
**User prompt (verbatim):** see Step 3 (the user's words on D0) and Step 1.
**Assistant interpretation:** Build D0 to its design; keep the design doc truthful (As built).
**Inferred user intent:** As Step 3.
**Commit (code):** 7aaaad5 — "gate: a configuration composed by name, not by number: #gate/* imports and g.join (CTK-033 D0)"

### What I did
- `config.ts`: `GateConfig.join`, `Join`, `Config.joins`; `checkTake` and `checkEverything` split out of `checkEvent`;
  joins stored with their file and touched as `join:<event>:<n>`; `finish` copies each event, checks each join (event
  declared, patterns name suites, the `*` rule) and appends it; `event.replace`'s error now points at `g.join`.
- `src/plan.ts`: a map from joined row (the same object as in `config.joins`) to its file; such a pick's `why` gets
  `(g.join in FILE)`. `src/cli.ts` `showConfig`: `join` counted per file, the summary names joined rows, `--json`
  `joins`. `index.ts` exports `Join`.
- `load.ts` `importHint`: `ERR_PACKAGE_IMPORT_NOT_DEFINED` → the entry to add; `ERR_MODULE_NOT_FOUND` in a `.local`
  file (not a `#` import) → the folder it resolved in, and `#gate/lib.ts`.
- Root `package.json` `"imports": { "#gate/*": "./.gate.d/*" }`; seven `.gate.d/*.ts` from `'./lib.ts'` to
  `'#gate/lib.ts'`.
- Tests: two in `test/config.test.ts`, one in `test/toy.test.ts` (the toy's `package.json` gained the entry and its
  `10-suites.ts` imports by name); `test/selfcontained.test.ts` `DATA_SPECS`.
- Docs: config-api §1.1 (new), §1 order bullet, `GateConfig` table, §6 "`g.join(event, take)`", §9, §10; README
  paragraph and the `lib.ts` row; cli.md `config`; user guide §2.2 and a §9 paragraph.

### Why
- Identity of the row object (not a new `from` field on `Take`) marks a joined row, so `Take` stays exactly what a
  script may write and `checkKeys('take')` keeps refusing anything else.

### What worked
- `node --test test/same-plans.test.ts test/config.test.ts` after the `.gate.d/` switch: both same-plans tests and the
  `.gate.d/` type-check pass.
- New tests: `✔ config: g.join adds a row …`, `✔ config: a join to an event nobody declares …`, `✔ toy: a ticket script
  numbered 45 imports #gate/lib.ts and joins its suite to test; test --here runs it (CTK-033 D0)` (1.6 s).
- With `config.ts load.ts src/plan.ts src/cli.ts index.ts` restored to HEAD (`git checkout HEAD -- …`, copies in
  `/tmp/d0bak`): `Error: .gate.d/05-join.mjs: g.join is not a function`; the toy shows the bare error C saw, `gate:
  .gate.d/45-x.local.ts: Cannot find module '/tmp/ctk-gate-toy-yBozYF/join/ticket/gate/lib.ts' imported from
  /tmp/ctk-gate-toy-yBozYF/join/ticket/gate/45-x.ts`. Restored.
- `npm test`: `ℹ tests 158 … ℹ pass 158 ℹ fail 0`. `npm run gate -- config` in the worktree loads.

### What didn't work
- First full run: `✖ the gate imports nothing outside its package …` with `'test/toy.test.ts: #gate/lib.ts (not a node
  built-in)'` three times: the scan reads the toy's script text. Fixed with `DATA_SPECS` naming that one specifier for
  that one file, rather than skipping the file.

### What I learned
- The root `package.json`'s `imports` change falls under `roots.ts`'s conservative rule ("any other difference:
  everything"), so this PR's own `test` plan sees the change reach every suite. Left as is: a different mapping could
  change how `.gate.d/` resolves, which no per-file rule sees.

### What was tricky to build
- Keeping `g.event.get` and `replace` unchanged while joins are pending: joins live in their own list until `finish`,
  which works on copies of the events, so no script ever sees a joined row.

### What warrants a second pair of eyes
- `checkTake` now refuses a `when` or `strength` outside the type's values in event rows too; this repository's table
  passes, and a configuration that relied on a misspelling now fails to load (it was silently never taking anything).

### What should be done in the future
- N/A.

### Code review instructions
- `git show 7aaaad5 -- tools/gate/config.ts tools/gate/load.ts tools/gate/src/plan.ts`; run
  `cd tools/gate && node --test --test-name-pattern="join" test/config.test.ts test/toy.test.ts`.

### Technical details
- Error texts: `45-j.mjs: join test: no file declares event test (events: none)`; `45-j.mjs: join test: nothing/* names
  no suite`; `45-r.mjs: event test: replace of an event no file before this one declared (files load by number; to add
  a suite to an event from a file of any number: g.join('test', row))`.

## Step 5: C1 — `gate log`, and a ledger that leads with failures

Every agent had to ssh into gated's directories to learn why an item failed. The server already talks to each host's
executor, so `log` asks the executor for the end of a job's log (a new `tail` op beside `has`) and combines it with the
failing items' record errors. The ledger now sorts failures before errors before pending items and prints each item's
job id; a failing `wait` names the `log` command per failing demand.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Item C1 of the revised §10 order, with tests that fail without it and docs.
**Inferred user intent:** No agent needs ssh to a gate host to diagnose its own request.
**Commit (code):** 12b9ef3 — "gate log: why a request's items failed, through the server; the ledger leads with failures (CTK-033 C1)"

### What I did
- `src/hostd.ts`: `tail(id, lines)` (job id checked against `[\w.-]+`, at most the last 1 MiB read, `why` when the log or
  the directory is gone) and the `tail` op.
- `src/remote.ts`: `LogPart`, `Remote.logOf(id, {suite, arch, item, job, tail})`; `tail` answers routed like `has`.
- `src/server.ts` op `log` (`Backend.logOf?`), `src/client.ts` `Client.log`, `src/here.ts` in-process.
- `src/cli.ts`: `log` command (`logOptions`, `logLines`), `ledgerLines` order and job ids and the `log` pointer,
  `waitFor`'s `log:` lines. `bin/gate.ts` usage.
- Tests: `test/remote.test.ts` new case; `test/cli.test.ts` new file (two cases).
- Docs: `docs/cli.md` summary, exit codes, unknown-command list, `ledger`, `log`; user guide §5.3 bullet, §7.3, §11.

### Why
- Through the executor, not ssh from the client: the server already reaches every host, and only it knows which jobs
  belong to a request; that is what makes "another request's job is refused" enforceable.

### What worked
- `node --test --test-name-pattern="log|ledger" test/remote.test.ts test/cli.test.ts`: three `✔`.
- With `src/{remote,hostd,cli,server,client,here}.ts` at HEAD (copies in `/tmp/c1bak`): `SyntaxError: The requested
  module '../src/cli.ts' does not provide an export named 'logLines'` and `TypeError: remote.logOf is not a function`.
- `npm test`: `ℹ tests 161 … ℹ pass 161 ℹ fail 0`.

### What didn't work
- `npx tsc`: `src/remote.ts(154,11): error TS2300: Duplicate identifier 'log'` (and `Property 'log' is private …` in
  here.ts and server.ts): `Remote` has a private `log` (its logger). The method became `logOf`; the socket op and the
  client method stay `log`.
- I first wrote cli.md's example as if it were a recorded `log r617` run; it was not one, so it now shows the exact
  lines `test/cli.test.ts` asserts, labelled as such.

### What I learned
- The scheduler's `ItemResult.job` is set for evidence taken from another tree's job too, so "the request's jobs" is
  exactly the set of `res.job` over its demands: its own, shared, and evidence jobs.

### What was tricky to build
- A demand named by the user with nothing failing must still show something useful: its jobs (from `results`) with no
  items, so `log r5 spec/x` reads a passing run's output.

### What warrants a second pair of eyes
- `logOf` awaits each job's tail one after another; a request with many failing jobs on a slow host takes as many
  round trips (30 s timeout each). Fine for the sizes seen (a handful of failing jobs), not for hundreds.

### What should be done in the future
- N/A.

### Code review instructions
- `git show 12b9ef3 -- tools/gate/src/remote.ts tools/gate/src/hostd.ts tools/gate/src/cli.ts`.

### Technical details
- Socket: `{"re":11,"op":"log","id":"r7","opts":{"suite":"spec/x","arch":"x64","tail":40}}` → `{"re":11,"parts":[…]}`.

## Step 6: C2 — supersession announced, optional, and visible when worked around

The scheduler already superseded silently and already honoured `supersede: false`; nothing told the submitter and no
flag set it. The scheduler now records whom a request superseded, the server adds the notes at submit (superseded
requests; the requester's other active requests of the event), and `--no-supersede` reaches the spec.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Item C2, with tests and docs.
**Inferred user intent:** No milestone verdict lost without the agent knowing why, and no silent pile-up of parallel
checkpoints.
**Commit (code):** eb04abb — "gate: supersession announced at submit; --no-supersede; the requester's other active requests named (CTK-033 C2)"

### What I did
- `src/scheduler.ts`: `RequestState.supersedes`, filled where the supersede loop ends an older request.
- `src/remote.ts`: `supersession(id)` notes, appended to `submit`'s notes.
- `src/cli.ts`: `--no-supersede` → `supersede: false` on every submitted request.
- Tests: `test/scheduler.test.ts` (one extended, one new), `test/remote.test.ts` (new), `test/toy.test.ts` (`--here`
  run with `--no-supersede`).
- Docs: `docs/cli.md` option row and a "Supersession" section; user guide §7.3 paragraph.

### Why
- Grouping by requester instead of B5's worktree: B5 comes later in the order, and the requester defaults to the
  worktree's directory name; the As-built note in §5.2 says so.

### What worked
- With `src/{scheduler,remote,cli}.ts` at HEAD (copies in `/tmp/c2bak`): `✖ remote: a submission names …`
  (`AssertionError`), `✖ supersede: a new request … replaces the old one` (`Expected values to be strictly
  deep-equal`), `✖ toy: test --here runs the plan …` (the flag unknown). With the change: all `✔`.
- `npm test`: `ℹ tests 163 … ℹ pass 163 ℹ fail 0`.

### What didn't work
- My first cli.md example of the other-requests note used task labels I had made up for A's requests; replaced with
  the test's own form and said which ids are CTK-031's.

### What I learned
- `supersede: false` was already in `RequestSpec` and the scheduler; the only gap was the CLI and the telling.

### What was tricky to build
- The other-requests note must include same-task requests when the new one is `--no-supersede` (they stay active), but
  not when it superseded them; the filter is "other task, or this one keeps them".

### What warrants a second pair of eyes
- N/A.

### What should be done in the future
- When B5 lands, the note could group by `source.worktree`; requester is equivalent by default.

### Code review instructions
- `git show eb04abb -- tools/gate/src`.

### Technical details
- Note forms: `supersedes rA (ada, milestone-1, checkpoint): its queued jobs are cancelled and its running jobs
  stopped, unless this request shares them (--no-supersede keeps it)`; `ada has 1 other active checkpoint (rB
  milestone-1: N items to go): each runs to its own end`.

## Step 7: R1 — the instructions and `.gate.d/` comments say how to compose

With D0 and B1 built, R1 became text only: `AGENTS.md`'s ticket-configuration bullet keeps `45-name.ts` and adds the
`#gate/lib.ts` import, `g.join`, and that a new fetch needs nothing prepared on the hosts; `.gate.d/90-events.ts`,
`lib.ts` and `02-data.ts` say the same where the configuration is read.

### Prompt Context
**User prompt (verbatim):** see Step 1; the D0 change to R1 is the user's request quoted in Step 3.
**Assistant interpretation:** R1 as redefined by D0: describe `#gate/*` and `join`.
**Inferred user intent:** Agents find the composition rules where they look first.

### Evidence and commits
- 14a8f9b — "AGENTS.md and .gate.d/ comments: #gate/lib.ts imports, g.join, fetches that need no host preparation
  (CTK-033 R1)".
- `npm run -s gate -- config` loads (120 suites, 7 events); `node --test test/config.test.ts test/same-plans.test.ts`:
  nine `✔`, including the `.gate.d/` type-check.

### Noteworthy decisions or failures
- The plan's interim `02-data.ts` line ("must be present on every host until B1") was never written; the header states
  the fetch rule as built (B1) and the contract B2 documents.
- No test can fail without a comment change; recorded in R1's As-built note.

### Remaining requirements and next action
- Next: B2 (a fetch's failure is the demand's error, not a host fault).

## Step 8: B2 — a failing fetch is the demand's error, not a host fault

A fetch that exits non-zero used to end its job `infra`: retried, counted toward the host's streak, and after three in
a row the host was drained for everyone (r941). It now ends `setup`, a new `JobEnd` kind: the items get `error` with
the fetch's message at once, nothing is retried, and the host's health is untouched. Checking the old behaviour showed
something worse than the plan's account on a one-host cluster: the request never ends.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Item B2 of the revised order, with tests, docs, task, As-built.
**Inferred user intent:** A branch's broken script costs that branch a clear error, not every requester a drained host.
**Commit (code):** 7fa47bf — "gate: a failing fetch is the demand's error, not a host fault (CTK-033 B2)"

### What I did
- `src/types.ts` `JobEnd.kind` gains `'setup'`; `job.ts` `JobEndFile.setup`, and the fetch loop ends with
  `setup: "fetch NAME failed on HOST (…): <errorLine>"` (after checking `stopped`); `src/remote.ts` `EndFile.setup` and
  the end mapping; `src/scheduler.ts`: no `well()` for setup, and `unfinished` delivers `error` with a `setup` note;
  `src/verdict.ts` treats a setup end like infra (not final, its message the reason).
- Tests: `test/scheduler.test.ts` (three setup ends; host takes the next job; three infra ends still drain), and
  `test/remote.test.ts` (a fetch printing `Error: ENOTEMPTY …` and exiting 1), now with `{ timeout: 60_000 }`.
- Docs: config-api §8.5 "The contract a fetch keeps"; `docs/scheduler.md` failure table (setup row; `data` vs `fetch`).

### Why
- The plan's choice (a new kind rather than a flag on `infra`) keeps every `infra` path unchanged and makes "no host is
  blamed" a property of the kind.

### What worked
- `npm test`: `ℹ tests 165 … ℹ pass 165 ℹ fail 0`.

### What didn't work
- First version of the scheduler test: `AssertionError … actual: 2, expected: 3` running jobs: a checkpoint keeps
  `floor(6 × 0.17) = 1` core of six for `test` work, leaving room for two 2-core jobs. Gave the demands one core each.
- The without-the-change check ran in the background (moved there after 180 s): with
  `job.ts src/{types,remote,scheduler,verdict}.ts` at HEAD, `✖ a setup end … AssertionError … actual: 0, expected: 3`
  (no `setup` notes) at once, and `test/remote.test.ts` did not finish: after 19 minutes (`etime 19:04`) I stopped its
  two node processes by pid (`kill 4188399 4188389`), which let the chained restore run (`restored`). The output:
  `✖ test/remote.test.ts (1150316.693937ms)`.

### What I learned
- On a one-host cluster the old path never ends: an `infra` retry puts the host in the job's `avoid` list, and with no
  other host the retried job waits forever. CTK-031 had two hosts per architecture only for x64+arm64 pairs; any
  single-host architecture (bling for arm64) had the same exposure. Hence the 60 s test timeout.

### What was tricky to build
- A job stopped while its fetch ran must end `stopped`, not `setup`, or a preempted job would turn its items into
  errors; the fetch loop checks `stopped` before judging the exit code.

### What warrants a second pair of eyes
- `setup` ends are not counted in `Scheduler.stats` (no field was added); the log notes them (`kind: 'setup'`).

### What should be done in the future
- The `avoid` list on a single-host architecture deserves its own look: a retried `infra` job that avoids every host of
  its architecture should either ignore `avoid` or end in `error`.

> **Correction (the same agent, later in Step 8's session):** the `avoid` explanation above ("What I learned" and the
> first bullet here) is wrong. Placement falls back to avoided hosts when no other is open (`src/scheduler.ts:887-888`,
> `const hosts = fresh.length ? fresh : open`). The loop is the drain: the third `infra` end drains the host
> (`jobEnded`), and in `unfinished` a failure on a drained host costs no attempt (`hostsFault = end.kind === 'infra' &&
> h.drainedUntil > now`), so each probe fails, drains the host again for twice as long (2, 4, 8 … minutes), and is
> retried without using an attempt. A deterministic `infra` failure therefore never gives up. The follow-up worth doing
> is a cap on free retries on a drained host, not anything about `avoid`. The design doc's B2 As-built note says this.

### Code review instructions
- `git show 7fa47bf -- tools/gate/job.ts tools/gate/src/scheduler.ts`; `node --test --test-name-pattern="setup end|fetch fails" test/scheduler.test.ts test/remote.test.ts`.

### Technical details
- Note form: `fetch broken-data failed on here (exit 1): Error: ENOTEMPTY: directory not empty, rename`.

## Step 9: B3 — an ended request is judged by the suites it was submitted with

The demands already carried their suites (`run.suite`, what each job runs), and the dashboard already judged by them;
only the CLI looked the suite up by name in its own checkout. `records` now returns the submitted suite, the judge uses
it by default, and `wait --as-configured` keeps the old behaviour on request.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Item B3, with tests and docs.
**Inferred user intent:** One request, one verdict, whoever asks and from wherever.
**Commit (code):** 716fe10 — "gate: an ended request is judged by the suites it was submitted with; wait --as-configured (CTK-033 B3)"

### What I did
- `src/remote.ts` `DemandRecords.submitted`; `src/types.ts`/`src/scheduler.ts` `RequestView.config`;
  `src/verdict.ts` `JudgeOptions`, `DemandVerdict.suite`/`by`, `judgeRequest(…).by`; `src/cli.ts` `judgedNote`
  (replacing `otherTree`), `wait --as-configured`, `ledgerLines`/`logLines` without a `suites` parameter (they read
  `DemandVerdict.suite`).
- Test: `test/remote.test.ts` new case (judge across a configuration change and a restart); `test/cli.test.ts`
  adjusted to the new signatures.
- Docs: cli.md event commands, `wait`, `status`; user guide §1 diagram and paragraph.

### Why
- The dashboard's `judgedOf` (`src/dash.ts`) already judged by `ds.spec.run?.suite`; the CLI now agrees with it.

### What worked
- `✔ remote: an ended request is judged by the suites it was submitted with …` (1.3 s); with
  `src/{remote,verdict,scheduler,types}.ts` at HEAD: `AssertionError [ERR_ASSERTION]: the snapshot keeps the submitted
  suite … actual: undefined`. Restored; `npm test`: `ℹ tests 166 … ℹ pass 166 ℹ fail 0`.

### What didn't work
- No failures observed.

### What I learned
- The scheduler snapshot stores each demand's `spec` whole, `run` included, so nothing extra was needed for restarts.

### What was tricky to build
- Requests from before B3 carry no `run.suite` on some or all demands; `by: 'mixed'` makes the note honest about it.

### What warrants a second pair of eyes
- `records` now returns each demand's whole suite definition; for a `pr` with ~120 demands that is a larger reply, still
  one message.

### What should be done in the future
- N/A.

### Code review instructions
- `git show 716fe10 -- tools/gate/src/verdict.ts tools/gate/src/cli.ts`.

### Technical details
- Note forms: `(judged by the expectations it was submitted with, config …; this checkout is tree …)`, `(judged by this
  checkout's configuration, as --as-configured asks, tree …; the request ran tree … with config …)`.

## Step 10: C3 — one verdict vocabulary

`status` printed the scheduler's per-item failures as `fail` even for a suite whose failures are allowed and whose
verdict passed; `explain` printed the per-item `fail` for an ended request that passed. `status` now renders from the
judged demands (B3's suites), and `explain` on an ended request leaves the verdict to `status`.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Item C3, with tests and docs.
**Inferred user intent:** No agent chases a regression that the verdict says is not there.
**Commit (code):** 89a8ba0 — "gate: one verdict vocabulary; status shows allowed failures as known failures, explain defers to status (CTK-033 C3)"

### What I did
- `src/render.ts`: `Allowed` map option; known-failures lines after the causes; `(allowed)` on active failures.
- `src/cli.ts`: `allowedOf(judged, active)`; `status` judges every shown request. `src/scheduler.ts` `explain` for an
  ended request.
- Tests: `test/cli.test.ts` (new case), `test/remote.test.ts` (the C1 log case renders the real `known` request),
  `test/scheduler.test.ts` (new case). Docs: cli.md `status`, `explain`.

### Why
- Rendering from the judged demands keeps one source of truth (verdict.ts) for what "allowed" means.

### What worked
- New tests `✔`; with `src/{render,scheduler,cli}.ts` at HEAD: `SyntaxError: The requested module '../src/cli.ts' does
  not provide an export named 'allowedOf'` and `✖ explain on an ended request …`. `npm test`: `ℹ tests 168 … ℹ pass
  168 ℹ fail 0`.

### What didn't work
- My first `explain` wording, `known failures among them, which their suites allow`, claimed every non-passing item was
  allowed; the test's own request had a real failure. Reworded to `known failures included: status judges them by their
  suites`.

### What I learned
- The plan's `items: P passed, F failed` cannot satisfy its own test ("does not print `fail`"); "did not pass" does.

### What was tricky to build
- An active request has no verdict yet, so its allowed demands cannot be summarised; they keep their failure lines with
  `(allowed)`.

### What warrants a second pair of eyes
- `status` without ids now fetches records for every listed request (active ones too): one more round trip per request.

### What should be done in the future
- N/A.

### Code review instructions
- `git show 89a8ba0 -- tools/gate/src`.

### Technical details
- Line form: `realworld/lua engine=native @x64: 2 known failures (allowed; 28 passed, at least 20 required)`.

## Step 11: C4 — `--also SUITE`

`--suites` both asks for an on-request suite and filters the plan to it, and still needs an event row to take it;
`--engines` takes every suite of an engine. `--also` adds named suites, required, to whatever the event plans, and
nothing else changes.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Item C4, with tests and docs.
**Inferred user intent:** A two-minute single-suite request through the gate instead of 18 hand runs.
**Commit (code):** 1ad3f05 — "gate: --also SUITE runs one more suite beside the event's plan, filtering nothing (CTK-033 C4)"

### What I did
- `src/plan.ts`: `PlanOptions.also`/`TreePlanOptions.also`, the refusals (pr/integrate, unknown name), the additions
  after the selection, `--also` in `plan`'s argument loop and header; `src/cli.ts` `--also` on submit.
- Tests: `test/plan.test.ts`, `test/toy.test.ts` (one new case each). Docs: cli.md `plan` and submit tables; user
  guide §4.3 bullet and §11's `nothing to submit`.

### Why
- Exact names only: `--also` is a request for specific work, and a pattern would invite the 5,252-item surprise again.

### What worked
- `✔` both; with `src/{plan,cli}.ts` at HEAD both `✖` (`actual: [ 'test/packages/mid' ]`; the toy's `--also` is an
  unknown argument). `npm test`: `ℹ tests 170 … ℹ pass 170 ℹ fail 0`.

### What didn't work
- No failures observed.

### What I learned
- `selected` aliases `chosen` when no `--suites` is given; pushing the additions into it is safe because the policy
  check (`mayTakeEverything`) ran before.

### What was tricky to build
- N/A.

### What warrants a second pair of eyes
- `--also` bypasses the "selects every suite" policy check by construction (it runs after); an agent could `--also`
  every suite by name. That is an explicit request, not the table's doing.

### What should be done in the future
- N/A.

### Code review instructions
- `git show 1ad3f05 -- tools/gate/src/plan.ts`.

### Technical details
- Refusal: `--also: pr's plan is the tracked event table; a suite main should run at pr joins it (g.join('pr', row) in
  .gate.d/), and a suite of your own runs with test --also or checkpoint --also`.

## Step 12: C5, C6, C7 — options, record keys, wait

Three small CLI items in one commit, as the brief allows. Server commands now check their arguments before anything is
contacted; a missing record names the keys there are; and `status`/`explain` name `wait`.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Items C5, C6, C7, with tests and docs; one shared commit.
**Inferred user intent:** Each message says what to do next, so an agent neither waits 18 minutes on an ignored flag
nor polls.
**Commit (code):** edbe205 — "gate: server commands refuse unknown options; no record names the keys; status and explain point at wait (CTK-033 C5, C6, C7)"

### What I did
- `src/cli.ts`: `SERVER_OPTIONS`, `serverArgs` (before `deployment()`); `log` parsed there by `logOptions`; the unused
  `opt` helper removed. `verdict.ts`: the no-record message. `src/render.ts`: the `wait` line for active views.
  `src/scheduler.ts` `explain`: the `nothing blocked` line.
- Tests: `test/cli.test.ts` (C5 unit, C7 render), `test/toy.test.ts` (C5 end to end; C6 line added to the strace-enforced
  toy run that the user guide's example comes from), `test/verdict.test.ts` (C6; the existing missing-record case
  updated to the new text), `test/scheduler.test.ts` (C7 explain).
- Docs: cli.md server-commands section (usage lines, wait-not-poll, explain's new line); user guide §7.3 "Wait, do not
  poll" and §5.3's example line; config-api's `expect` row.

### Why
- Parsing before `deployment()` is what makes "before it connects" true even where no server is declared.

### What worked
- New tests `✔`; with `src/cli.ts src/render.ts src/scheduler.ts verdict.ts` at HEAD: `SyntaxError: … no export named
  'serverArgs'`, `✖ explain on a request whose jobs all run …`, `✖ toy: a server command … (C5)`, both verdict cases `✖`.
  `npm test`: `ℹ tests 175 … ℹ pass 175 ℹ fail 0`.

### What didn't work
- The toy C5 test first expected the good case to fail at the socket; it failed earlier, `gate: the configuration
  declares no server (g.server in .gate.d/): gated has nowhere to run`. That is past argument parsing too; the
  assertion accepts either.

### What I learned
- `log` already refused unknown options, but only after the connection was open; it now goes through the same early path.

### What was tricky to build
- N/A.

### What warrants a second pair of eyes
- A request id that begins with `-` would now be refused; ids are `rN`.

### What should be done in the future
- N/A.

### Code review instructions
- `git show edbe205 -- tools/gate/src/cli.ts tools/gate/verdict.ts`.

### Technical details
- `gate: wait: unknown option --detach (wait takes --json FILE, --as-configured; to submit without waiting, pass
  --detach to the event)`; `spec/native-eh/tag on uu: no record with key "tag" (expected at least 6 passed); the
  records have keys: eh`.

## Step 13: D1 — config-api §11, a suite of your own

The documentation item, written after D0, B1, B2, C4 and C6 so that it describes them as built. Its example is D's own
ticket script from `ctk-032/d`, rewritten the way D0 makes possible, and a test reads it from the page and plans it.

### Prompt Context
**User prompt (verbatim):** see Step 1; the coordinator's relay of "maybe there is a better solution to the 090 thing?
…" (Step 3) asked that D1 be rewritten around imports and joins.
**Assistant interpretation:** Item D1 as rewritten after D0: one tested ticket script and the facts around it.
**Inferred user intent:** The next agent that adds a suite from a ticket succeeds the first time.
**Commit (code):** ac88e61 — "gate docs: config-api §11, a suite of your own, around a tested ticket script (CTK-033 D1)"

### What I did
- Read D's script: `git show ctk-032/d:ttmp/2026/12/08/CTK-032-D--wasm-exception-handling-implementation-d/gate/95-eh-spec.ts`
  (inlined `NODE`/`ALL`/`at` "the ticket's gate/ directory is linked, not relative to it", two `g.event.replace`).
- `docs/config-api.md` §11 with the example between `<!-- example:suite-of-your-own -->` markers; user guide §9 pointer.
- `test/suite-of-your-own.test.ts`: a temporary copy of the tracked `.gate.d/` and `package.json`, the other top-level
  entries symlinked, the page's script written to `ttmp/2026/12/08/CTK-123--wasm-eh/gate/45-eh-spec.ts` and linked with
  `link()`; load, then plan `test`/`checkpoint` and `--also`.
- The `config`/`plan` output in the page: printed for real in such a copy, built by a scratch script
  (`/tmp/d1-check/make.ts`, not committed), with `node <worktree>/tools/gate/bin/gate.ts link …`, `config`, `plan test
  --changed apps/wasm/src/spec/main.ts [--also spec/interp-eh]` (output in Technical details).
- `types.ts`: the `expect` doc comment, so the generated table row matches C6's (I had edited only the table in
  edbe205).

### Why
- Reading the example from the page is the only way to keep a doc example and its test from drifting.
- §11 rather than §8.n: no existing section number moves.

### What worked
- `✔ config-api §11: the page's own script loads …`; with the page at HEAD it fails at once (no example between the
  markers). `npm test`: `ℹ tests 176 … ℹ pass 176 ℹ fail 0`.
- `08-config-api-fields.ts --write` on the page changed only one row, which shows every other table, `expect`
  included, matches the code.

### What didn't work
- The first scratch run printed nothing and exited 0: `node tools/gate/bin/gate.ts …` through the scratch copy's
  `tools` symlink. `bin/gate.ts` runs `main` only when `resolve(process.argv[1])` equals its own real path, and the
  symlinked path differs. Running the worktree's real `bin/gate.ts` with the scratch copy as cwd worked.
- First test run: `actual: [ [ 'spec/native-eh', 'required', 'the exception-handling spec suite (CTK-123)' ] ]` without
  `(g.join in …)`: I passed `table: config.events`, and the planner names a join's file only with the catalogue's own
  table. Dropped the option.
- The generator (`ttmp/2026/12/07/CTK-029--*/scripts/08-config-api-fields.ts --write`) also removed the server table's
  `dashboard` row (`note: KEYS.server.dashboard: not a field of ServerConfig`): that row was written by hand before
  this ticket. I restored the page from my copy taken before the run.

### What I learned
- The page's first draft said the fetch note lists `spec/native-eh, spec/interp-eh`; B1's note names only the
  request's suites that name the fetch (`src/remote.ts:570`), so a `test` names `spec/native-eh`. Corrected.

### What was tricky to build
- Loading the real configuration with one extra file without touching the worktree: other test processes read the
  real `.gate.d/` at the same time, so the link had to go into a copy.

### What warrants a second pair of eyes
- The record line in §11 is in the runner's form with illustrative numbers, and says so.
- `ServerConfig` lacks `dashboard` while `KEYS.server` has it: the generator and the page disagree on that row (not
  this ticket's change).

### What should be done in the future
- Add `dashboard` to `ServerConfig` in `types.ts` so the generator keeps the row.

### Code review instructions
- `git show ac88e61 -- tools/gate/docs/config-api.md tools/gate/test/suite-of-your-own.test.ts`;
  `node --test test/suite-of-your-own.test.ts` in `tools/gate`.

### Technical details
- `config`: `45-eh-spec.local.ts -> ttmp/2026/12/08/CTK-123--wasm-eh/gate/45-eh-spec.ts (this worktree's own): 1 fetch,
  2 suites, 2 joins` and `(2 rows joined: test spec/native-eh by 45-eh-spec.local.ts; checkpoint spec/native-eh by
  45-eh-spec.local.ts)`.
- `plan test --changed apps/wasm/src/spec/main.ts`: `why: the exception-handling spec suite (CTK-123) (g.join in
  45-eh-spec.local.ts)`, `required    spec/native-eh    x64    1 item    18 s on 2  no-git:spec/native-eh?` (and arm64);
  with `--also spec/interp-eh`: `why: asked for with --also`, `required    spec/interp-eh    x64    1 item    18 s on 1`.

## Step 14: D2 and B4 — which event when; the server's gate code

D2 is a user-guide section (§4.1.1) with no test beyond review; commit 8e8921c. B4 is the one item whose failure is a
wrong verdict: a `pr` that passes on scheduler and executor code other than the branch's. The server now hashes the
code it runs and records it on every request; event commands compare it with their tree's; `server up` no longer
copies under a running server.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Items D2 and B4 of the revised order.
**Inferred user intent:** A verdict is the branch's own; the next agent knows which event to send.
**Commit (code):** 8e8921c — "gate docs: user guide 'Which event, when' …(CTK-033 D2)"; 4a74236 — "gate: a request
records the server's gate code; pr refuses a gate change the server does not run; server up keeps a running server's
code (CTK-033 B4)"

### What I did
- D2: user guide §4.1.1; design-doc As-built.
- B4: new `src/code.ts` (`gateCode`, `isGateCode`, `codeCheck`); `src/server.ts` (`Server` `{ code }`, op `code`,
  `serverCode` set on submit, start log line); `src/client.ts` `serverCode()` (null on `unknown op`); `src/here.ts`
  (null); `src/types.ts`/`src/scheduler.ts` `serverCode` on spec and view; `src/remote.ts` log line; `src/cli.ts` (the
  check in `submitPlanned`, the `status` line); `src/deploy.ts` (`ServerExec` seam, pid first in `up`, start line in
  `status`).
- Tests: `test/code.test.ts` (new), `test/server.test.ts`, `test/toy.test.ts` (an in-process `Server` and the toy's
  CLI spawned asynchronously, `CTK_GATED_SOCKET` pointing at it). Docs: cli.md ("The server's gate code", `status`,
  `server up`/`status`), user guide §7.2.

### Why
- A separate `code` op rather than a field in the `toolchains` reply: an old server's `unknown op code` is a clean
  "does not say".
- The server sets `serverCode` itself: a client could otherwise claim any code.

### What worked
- `npm test`: `ℹ tests 181 … ℹ pass 181 ℹ fail 0`.
- The toy test: the refusal at `pr`, the warning at `test`, and with the server running the branch's code the `pr`
  reaches the upload (`here unreachable`/`the copy to here failed`, the host's ssh being `nobody@nowhere.invalid`), in
  0.6 s.

### What didn't work
- `TypeError: CONFIG.hosts.find is not a function` in my first `server up` test: `Config.hosts` is a record by name.
- Without the change: `Error [ERR_MODULE_NOT_FOUND]: Cannot find module '…/src/code.ts'` (code and toy tests), and with
  only `src/server.ts src/client.ts` at HEAD, `TypeError: c.serverCode is not a function`. I did not run the `server up`
  test against the old `deploy.ts`: it has no seam, and would have run real `ssh` and `rsync` to uu and bling, which
  the brief forbids.

### What I learned
- The toy's spawned CLI must not be `spawnSync`ed when the test process is the server: the event loop would block and
  the client would never get an answer. `spawn` with a promise.

### What was tricky to build
- What the hash covers: the server's copy (`gated/app/tools/gate`) includes `test/` and `docs/`, and a branch's docs
  change must not make its `pr` refuse. Both sides skip the same directories, and the refusal counts only changed
  files that `isGateCode` covers.

### What warrants a second pair of eyes
- A `pr` that changes the gate is refused also when the server does not name its code (an old server). That is
  deliberate (nothing shows its code runs) but means the first `pr` after this lands needs a server restarted from a
  tree with B4.
- After `server down`/`server up` from a PR's tree, every requester's jobs run that PR's scheduler until the next
  restart. That was already so; B4 makes it visible, not avoidable.

### What should be done in the future
- N/A.

### Code review instructions
- `git show 4a74236 -- tools/gate/src/code.ts tools/gate/src/server.ts tools/gate/src/cli.ts tools/gate/src/deploy.ts`;
  `node --test test/code.test.ts test/server.test.ts` and `node --test --test-name-pattern="other gate code" test/toy.test.ts`.

### Technical details
- Refusal: `gate: pr: this branch changes vendor/gate and the server runs other gate code <12 hex>; this tree's is <12
  hex>: npm run gate -- server down, then server up from this tree`.

## Step 15: B5 — where a request came from

The client now tells the server the HEAD, whether the tree has changes beyond it, the branch and the worktree; the
server logs it and `status` prints it. With the worktree known, C2's note on parallel requests also counts the same
worktree under another requester name, as C2's plan intended.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Item B5, and the C2 refinement it unblocks.
**Inferred user intent:** A request can be tied to a commit and an agent without guessing.
**Commit (code):** 7fb8689 — "gate: a request carries its HEAD, branch and worktree; status and the server log print them (CTK-033 B5)"

### What I did
- `src/types.ts` `RequestSource`, `RequestSpec.source`, `RequestView.source`; `src/scheduler.ts` view;
  `src/render.ts` `sourceLine`; `src/remote.ts` log line and `supersession` (same requester or same worktree);
  `src/cli.ts` (the source on every request; the `status` line).
- Tests: `test/remote.test.ts`, `test/toy.test.ts` (one case each). Docs: cli.md `status` and Supersession.
- Also corrected the comment above B2's remote test, which still blamed `avoid` (Step 8's correction).

### Why
- `sourceLine` lives in `render.ts`, not `remote.ts`, so `cli.ts` does not load the driver for one string function.

### What worked
- Both tests `✔`; with B5's five sources at HEAD both `✖`. `npm test`: `ℹ tests 183 … ℹ pass 183 ℹ fail 0`.

### What didn't work
- N/A.

### What I learned
- `gate wait --json` already dumps the whole view, so the toy test could read the client's source from there.

### What was tricky to build
- The C2 filter: a request of another requester from the same worktree with the same task is not superseded
  (supersession is by requester), so the "others" condition needed `o.spec.requester !== s.requester` beside the task.

### What warrants a second pair of eyes
- `worktree` is the client's absolute path, so the server log now contains paths of the client machine.

### What should be done in the future
- §8.3's question (should the server know who connects) is the user's; B5 records only what the client says.

### Code review instructions
- `git show 7fb8689 -- tools/gate/src/remote.ts tools/gate/src/cli.ts`.

### Technical details
- Log form: `r1: ada checkpoint milestone-1 on <tree> (HEAD 1a2b3c4 (+changes) on ctk-032/a, worktree /w/eh-a) …`.

## Step 16: C8, C9, C10 — own requests, the cores wait, link again

The last three CLI items, in one commit (each is a few lines). `status` lists this worktree's requests unless asked for
everyone's; a job waiting for cores says how many are kept for `test` work and when the estimate is stale; `link DIR`
can be run again after adding a file.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Items C8, C9, C10, with tests and docs.
**Inferred user intent:** Small frictions the agents logged, removed.
**Commit (code):** 19ad955 — "gate: status lists this worktree's requests (--all: everyone's); a cores wait names the
headroom and overrun jobs; link DIR links what is new (CTK-033 C8, C9, C10)"

### What I did
- C8: `RequestFilter` (`src/types.ts`), `listRequests` (`src/render.ts`), the `requests` op's `filter`
  (`src/server.ts`, `src/client.ts`, `src/here.ts`), `status --all` and the default filter (`src/cli.ts`).
- C9: `src/scheduler.ts` reservation loop (`said.keep`, `said.overrun`).
- C10: `load.ts` `link` (`already`), `src/cli.ts` `(linked already)`.
- Tests: `test/server.test.ts` (C8), `test/toy.test.ts` (C8 `status`/`status --all` against an in-process server;
  C10 in the existing link test), `test/scheduler.test.ts` (C9). Docs: cli.md `status`, `link`; user guide §7.4.

### Why
- C8 matches by worktree too (B5), so an agent that used `--requester` still sees its own.
- C10 for named files as well as directories (the plan said directories): linking the same file twice is idempotent
  either way.

### What worked
- All `✔`; with the sources at HEAD: `✖` C9 (`The input did not match … (and 2 kept for test work), free in about 20 s$/`),
  `✖` both C8 tests, `✖` the link test. `npm test`: `ℹ tests 186 … ℹ pass 186 ℹ fail 0`.

### What didn't work
- My first `listRequests` was in `src/types.ts`, which held only types until then; moved to `src/render.ts`.
- My first toy C8 test built a `Demand` by hand without `fixedMs`/`perItemMs`/`timeoutMs`; it uses `sched-helpers`'
  `demand()` now.

### What I learned
- The headroom applies to ranks above `forRankAtMost: 1` (`timing` 0, `test` 1), so "kept for test work" is exact for
  this repository's policy (timing would also take it).

### What was tricky to build
- N/A.

### What warrants a second pair of eyes
- One commit for three items; each item's hunks are separate files except `src/cli.ts` (C8 and C10 both touch it).

### What should be done in the future
- N/A.

### Code review instructions
- `git show 19ad955 -- tools/gate/src/scheduler.ts tools/gate/load.ts tools/gate/src/render.ts`.

### Technical details
- `waiting for 4 cores on uu (and 2 kept for test work); the jobs holding them have run past their estimates`.

## Step 17: the final `test --here`, and a false note in B1 it exposed

The brief's final check, `npm run gate -- test --here --base origin/main` with `CTK_THIRD_PARTY` set, printed B1's
note for the committed `spec` fetch although the spec data was on this machine. B1's note looked for a fetch's data
under the fetch's name, and the spec fetch's data has another name. Fixed with an optional `Fetch.dir`.

### Prompt Context
**User prompt (verbatim):** see Step 1 ("Once at the end: `npm run gate -- test --here --base origin/main` …").
**Assistant interpretation:** Run the final check and report what it selected and its verdict line.
**Inferred user intent:** The branch's own gate passes on its own tree.
**Commit (code):** d793989 — "gate: a fetch may name its data's directory; the no-data note looks there (CTK-033 B1 fix)"

### What I did
- `plan test --base origin/main` (tree e87f5c52e7d4): 18 demands: `test/tools/gate`, 13 type-checks (every workspace,
  because `.gate.d/` and `package.json` changed: "reaches every suite"), `spec/native` and `bench` on x64 and arm64.
- Started `CTK_THIRD_PARTY=…/_third_party npm run -s gate -- test --here --base origin/main` in the background (stdout
  `/tmp/ctk033-final-here.out`, stderr `/tmp/ctk033-final-here.err`). Its stderr: `--here runs x64 only: 2 demands of
  other architectures left out (spec/native, bench)`, `submitted r1: test ctk-033/gate-improve`, and
  `spec/native: fetch spec (the WebAssembly spec suite's test data (apps/wasm/src/spec/data.ts)) runs before its jobs,
  on each host that runs one: no host has its data yet`, though `…/_third_party/wasm-spectest-wazero-1.9.0` exists.
- Cause: `src/remote.ts` asked the hosts (`has`) for `_third_party/<fetch name>`; the spec fetch is named `spec`.
- Fix: `types.ts` `Fetch.dir?` (config.ts `KEYS.fetch` optional), `src/remote.ts` looks for `f.dir ?? f.name`,
  `.gate.d/02-data.ts` sets `dir` from `SPEC_DATA.name` (its default export is now `async`, loading
  `apps/wasm/src/spec/data.ts` with the same helper as the pins). `loadConfig` gives `fetches.spec.dir =
  "wasm-spectest-wazero-1.9.0"`. Test: the B1 remote case submits a fetch named `named-otherwise` with `dir: 'new-data'`
  (present): no note; with the old `src/remote.ts` the case fails. Docs: config-api §8.5 (field row and prose); design
  doc B1 correction note.

### Why
- The note is B1's promise that a branch's new data is announced; a note that fires on every request is noise that
  teaches agents to ignore it.

### What worked
- The fetch table row I added by hand is what the generator writes (`08-config-api-fields.ts --write` differs only in
  the pre-existing `dashboard` row, restored).

### What didn't work
- My B1 as-built claim ("a request on the committed `spec` fetch prints nothing new") was false; corrected in the
  design doc with an attributed note.
- The first `--here` run's jobs read the live worktree (`--here` uses the worktree as the tree), and I edited files
  while it ran, so its verdict is not a verdict of one tree. It is left to finish; the final check is run again after
  the fix is committed, with the worktree untouched.

### What I learned
- B1's tests used fetches whose names equal their directories, which hid the mismatch; only real configuration showed it.

### What was tricky to build
- N/A.

### What warrants a second pair of eyes
- `.gate.d/02-data.ts`'s default export is now `async` and imports `apps/wasm/src/spec/data.ts` at load (the pins
  provider already did, later).

### What should be done in the future
- N/A.

### Code review instructions
- `git show d793989 -- tools/gate/src/remote.ts .gate.d/02-data.ts tools/gate/types.ts`.

### Technical details
- N/A.

## Step 18: The final `test --here`, on the committed tree

The first run (tree e87f5c52e7d4, while I edited the worktree) ended `PASS … 404 items, 404 run` with exit 0, but its
jobs read a worktree that changed under them, so it does not count. After committing the fix (d793989) and running
`npm test` (`ℹ tests 186 … ℹ pass 186 ℹ fail 0`), I ran the check again and left the worktree alone.

### Evidence and commits
- `CTK_THIRD_PARTY=…/compiler-toolkit-wt/_third_party npm run -s gate -- test --here --base origin/main` (origin/main
  1d3adfc), exit 0. Selected: `test ctk-033/gate-improve for gate-improve on tree a01842dcbbe742a7 (HEAD d793989): 16
  demands` — `test/tools/gate`, 13 type-checks (`.gate.d/` and the root `package.json` changed: every workspace is
  reached), `spec/native` and `bench` on x64; `--here runs x64 only: 2 demands of other architectures left out
  (spec/native, bench)`. No fetch note this time (the spec data is found under `wasm-spectest-wazero-1.9.0`).
- Verdict: `PASS  test ctk-033/gate-improve (r1) on tree a01842dcbbe742a7 after 2:30: 404 items, 404 run, 0 shared, 0
  already proven`; `test/tools/gate … checks-off 181 (5 skipped)`, `spec/native @x64 … v1 18830 (430 skipped), v2 52811
  (1112 skipped)`, `bench @x64 … 13` each.

### Noteworthy decisions or failures
- The first run's lesson: `--here` uses the worktree as the tree, so a final check must run with no edits under way.

### Remaining requirements and next action
- Task 19 (§8.1-8.3) is the user's decision; the design doc has a recommendation under each question. Report to the
  coordinator.

## Step 19: §8.3 decided — the `cancel` guard

After my report, the coordinator relayed the user's decision on §8.3, and I built the recommendation it took: `cancel`
says who asks, and the server refuses another requester's request from another worktree unless `--force`, logging
every cancel. §8.1 and §8.2 stay recommendations, marked "not decided; the round runs without".

### Prompt Context
**User prompt (verbatim):** "Add the small `cancel` guard … Yes, in CTK-033" (relayed by the coordinator, with the
build: the client sends its requester and worktree; refusal names the request's requester and worktree; every cancel
logged with who asked and whether `--force`; one's own unchanged; a failing-without test; cli.md and user guide; §8.3
marked decided with an As-built note; §8.1/§8.2 "not decided; the round runs without"; task ticked; commit and push
`ctk-033/gate-improve`; do not touch the server, r1011 is running).
**Assistant interpretation:** Implement §8.3's recommendation as specified, test it, document it, commit and push.
**Inferred user intent:** A mistaken `cancel` of someone else's request cannot happen silently.
**Commit (code):** bd05bfe — "gate: cancel refuses another requester's request from another worktree unless --force;
every cancel logged (CTK-033 §8.3)"

### What I did
- `src/server.ts`: `Message.by`/`force`, `Server` takes `log` (main passes its logger), private `cancel(id, by, force)`;
  `src/client.ts` `cancel(id, { by, force })`; `src/cli.ts` (`--force` in C5's table, the identity sent);
  `src/here.ts` comment (no guard in one process).
- Tests: `test/server.test.ts` (new case), `test/cli.test.ts` (`serverArgs('cancel', ['r7', '--force'])`).
- Docs: cli.md (table, section title, `cancel` bullet with the refusal and log forms), user guide §7.3 (the `cancel`
  line; also the `status` line, which still said "the active and recent requests" after C8).
- Design doc: §8.1/§8.2 status lines, §8.3 decided with the user's words and an As-built note. Tasks: task 19 reworded
  to §8.1-8.2 (still open); a new task for §8.3, checked.

### Why
- The guard sits in `Server`, not in `Remote`, so a local server and the remote one behave alike, and the log is the
  server's.
- A client without `by` (a checkout from before) is allowed and logged: refusing it would lock older checkouts out of
  cancelling their own requests, and the guard is a seatbelt.

### What worked
- `✔ cancel: another requester's request from another worktree is refused …`; with `src/server.ts` at HEAD:
  `AssertionError [ERR_ASSERTION]: Missing expected rejection.` With all four sources at HEAD the C5 case fails too
  (`--force` unknown). `npm test`: `ℹ tests 187 … ℹ pass 187 ℹ fail 0`.

### What didn't work
- N/A.

### What I learned
- B5's `source.worktree` makes "one's own" robust to `--requester` aliases, the same way C8's `status` default is.

### What was tricky to build
- N/A.

### What warrants a second pair of eyes
- The caller's requester is the worktree's directory name; an agent that submits with `--requester X` from another
  worktree is "another requester from another worktree" to its own requests, and needs `--force`.

### What should be done in the future
- §8.1 and §8.2 when the user takes them up.

### Code review instructions
- `git show bd05bfe -- tools/gate/src/server.ts tools/gate/test/server.test.ts`.

### Technical details
- Refusal: `r7 is ada's, from worktree /w/ada, not yours (bo, worktree /w/bo): npm run gate -- cancel r7 --force cancels it anyway`.

## Step 20: Two review comments on PR #31

The coordinator relayed two P2 comments from chatgpt-codex-connector on PR #31 (its gate r1066 had passed on ed66345).
Both were real; each is reproduced by a new test, fixed at its cause, and committed on its own.

### Prompt Context
**User prompt (verbatim):** see Step 1; the coordinator's message: "CTK-033 is PR #31, and its PR gate r1066 passed on
ed66345. chatgpt-codex-connector left two P2 comments. Fix them on `ctk-033/gate-improve`." (with the comments' text,
"reproduce it; fix it at the cause; add a test that fails without the fix …; commit, one per comment; add a diary
step", then `npm test`, push, and no server use).
**Assistant interpretation:** Fix both comments, tested and documented, one commit each; push.
**Inferred user intent:** The PR merges without the two holes the reviewer found.
**Commit (code):** 9ca0840 — "gate: --also is checked against the every-suite policy after it adds its suites (PR #31
review)"; d6fada2 — "gate log: a named demand shows all its jobs, and --job shows a passing job (PR #31 review)"

### What I did
- Comment 4842450419 (`src/plan.ts`): wrote `test/plan.test.ts` "--also cannot make test or checkpoint select every
  suite": for each of `test` and `checkpoint`, `--also` with every default suite the plan left out. Before the fix:
  `AssertionError [ERR_ASSERTION]: Missing expected exception.` Fix: an `everything(xs)` helper; the table check stays
  where it was (before `--suites` narrows), and a second check runs on the final `selected` when `--also` added
  anything. Docs: user guide §4.3's policy bullet, cli.md's `--also` row.
- Comment 4842450438 (`src/remote.ts`): wrote `test/remote.test.ts` "log of a named demand shows every one of its
  jobs …": a `known` demand of 20 items with `maxItems: 10`, so one job has `bad1`, `bad2` and one passes. Before the
  fix: `actual: [ [ 'j2', true ] ]` for `logOf(id, { suite: 'known' })` (the passing job missing). Fix: the enumeration
  of a demand's jobs runs whenever a demand or a job is named (not only when nothing failed), after the jobs with
  failures; `src/cli.ts` renders a `--job` in full like a named demand. Docs: cli.md's `log` paragraph; design doc C1
  and C4 notes.

### Why
- Comment 1: keeping the table check before `--suites` preserves the original rule ("a table that would select
  everything is refused even when `--suites` narrows it"); the second check closes only the `--also` path.

### What worked
- Both new tests `✔` after the fixes; `npm test`: `ℹ tests 189 … ℹ pass 189 ℹ fail 0`. With `src/remote.ts` at HEAD the
  log test fails again (`✖ remote: log of a named demand …`).

### What didn't work
- `docs/cli.md` held both fixes' edits; I staged the `--also` hunk alone with `git apply --cached --unidiff-zero` so the
  commits stay one per comment.

### What I learned
- The C1 test had only checked a demand whose jobs all passed, which is the one case the old fallback handled.

### What was tricky to build
- N/A.

### What warrants a second pair of eyes
- The CLI's `--job` rendering change (named) has no test of its own; the server side, which decides what is returned,
  is tested.

### What should be done in the future
- N/A.

### Code review instructions
- `git show 9ca0840 -- tools/gate/src/plan.ts`; `git show d6fada2 -- tools/gate/src/remote.ts`.

### Technical details
- Untracked in the worktree and not mine, left alone: `log/03-diary-vault-report-for-pr-31.md` (another agent's diary).
