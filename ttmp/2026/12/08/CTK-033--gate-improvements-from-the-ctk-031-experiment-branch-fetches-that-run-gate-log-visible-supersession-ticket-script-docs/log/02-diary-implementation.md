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
