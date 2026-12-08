---
Title: Diary
Ticket: CTK-030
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
Summary: "Diary of the gated dashboard ticket"
LastUpdated: 2026-12-07T21:48:03.770389299-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## Step 1: The ticket and the design

The user asked for an HTTP dashboard for gated while CTK-029's final `pr` request was running. That turn had already
established that gated is one server on uu, reached through an ssh-forwarded unix socket, with no HTTP side and
nothing to view but CLI text. This step creates the ticket and writes the design (design-doc/01): a read-only page and
a JSON plus Server-Sent Events API, served by the server on uu's loopback interface and reached with `npm run gate --
dashboard`, in the style of the user's *Scheduling Verification* book. Nothing is implemented yet.

### Prompt Context
**User prompt (verbatim):** "I see. Can we add a nice HTTP dashboard to view what is going on as things are
scheduled. Use the style CSS / widgets of @~/Downloads/Scheduling Verification.zip . ? Make a new docmgr ticket and
design document."
**Assistant interpretation:** a new docmgr ticket with a design document for a live scheduling dashboard, using the
zip's CSS and widgets; implementation later.
**Inferred user intent:** watch what gated schedules, runs and waits on, in a page that looks like their own system.
**Commit (code):** N/A (docs only; see the commit that adds this ticket)

### What I did
- `unzip -l ~/Downloads/"Scheduling Verification.zip"`: `index.html` (87,072 bytes) and `book.json` (663,315 bytes).
  Unpacked into a new empty directory (`/tmp/schedviz-zip-14Iv`), read with `python3 -I`, never run; sha256
  `62c0a5f005626ff03686524f3791545a08b58b44f4ce78f4dd8c24c0336c195d`. Not committed.
- Listed its style sheet (42,229 characters, 178 classes) and read the rules of the widgets a dashboard needs
  (`.bar`, `.pill`, `.seg`, `.chip`, `.eyebrow`, `.ledger`, `.callout`, `.btn`, `.tl`, `.bench-card`, the figure fill
  classes) and the `:root` tokens; read `book.json`'s `lib/sketchkit` (the same palette for canvas) and the
  `03-scheduling/backfill` sketch (cores as lanes, jobs as rectangles), which is the model for the host lanes.
- Read what gated can feed a page: the socket ops (`requests`, `status`, `explain`, `ledger`, `records`, `hosts`,
  `toolchains`), `Job`'s fields (queued/started/ended times, host, `blockKind`, `stopReason`), `Remote.cpusOf` (a
  running job's CPU ids) and `hostsView()`.
- `docmgr ticket create --ticket CTK-030 …`, `docmgr doc add --doc-type design-doc …`, `docmgr doc add --doc-type
  log --title Diary`; checked that no branch has a CTK-03x ticket yet.
- Wrote design-doc/01 and tasks.md.

### Why
- The user's request.

### What worked
- The zip's widgets map directly onto what gated has: `.ledger` for a request's counts, `.pill` for the bar's
  counters, `.chip` for a queued job's reasons, the backfilling sketch's lanes for the hosts' cores.

### What didn't work
- N/A

### What I learned
- gated already keeps everything a 6 h view needs: ended jobs stay in the scheduler's snapshot for two days.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- Serving HTTP from the server process (vs a separate process) and binding to loopback only, with ssh as the access
  control (design-doc/01 §4, §8).

### What should be done in the future
- Implement phase 1 (the API) after CTK-029's pull request lands.

### Code review instructions
- Read design-doc/01.

### Technical details
- N/A

## Step 2: Start: reading the gate, the style reference, and the §9 decisions

The implementation agent for CTK-030 (this and the following steps) started in the worktree
`compiler-toolkit-wt/dashboard`, branch `ctk-030/dashboard` from `ctk-029/gated` at 3c5034f (the gate is only on that
branch: PR #28, not merged yet). This step reads what the dashboard is built on, records the brief's answers to
design-doc/01 §9 in the design, and fixes the plan of the API's data before any code.

### Prompt Context
**User prompt (verbatim):** "a nice HTTP dashboard … use the style CSS / widgets of ~/Downloads/Scheduling
Verification.zip … make a new docmgr ticket and design document" (to the phase 7 agent; Step 1 quotes it whole) and
"start CTK-030".
**Assistant interpretation:** implement design-doc/01's phases 1-5 as one PR (opened by the coordinator): the API in
the server, the page, requests in depth, replay and the scrubber, the docs; decisions on §9 as the brief gives them.
**Inferred user intent:** watch what gated schedules, runs and waits on, live, in the Kiln style; develop and check it
without the cluster.
**Commit (code):** N/A (this step: the §9 decisions in the design)

### What I did
- Read design-doc/01, tasks.md, `src/server.ts`, `src/remote.ts`, `src/types.ts`, the scheduler's state, `view`,
  `ledger`, `explain`, `prune` and `snapshot` (`src/scheduler.ts`), `src/here.ts`, `src/deploy.ts`, `src/cli.ts`, the
  simulator (`sim/sim.ts`, `sim/run.ts`, `sim/kit.ts`, the scenario index), `test/remote.test.ts`,
  `test/server.test.ts`, `test/selfcontained.test.ts`, `.gate.d/01-hosts.ts`.
- `sha256sum ~/Downloads/"Scheduling Verification.zip"` → `62c0a5f005626ff03686524f3791545a08b58b44f4ce78f4dd8c24c0336c195d`
  (as the brief says). Unpacked into a new empty directory (`~/.claude/jobs/7781beb1/tmp/schedviz-1dvV/x`), read with
  two `python3 -I` scripts kept outside it (one prints the CSS rules of named classes, one prints `book.json`
  strings): the `:root` tokens, the dark tokens (`@media (prefers-color-scheme: dark)` on
  `:root:not([data-theme="light"])`, and `:root[data-theme="dark"]`), `.btn`, `.seg`, `.pill`, `.chip`, `.eyebrow`,
  `.ledger`, `.callout`, `.bar`, `.tl` with its flat range slider, `.bhead`, `.stage`; `lib/sketchkit` (palette `C`,
  `label`, `rect`, `mark`) and the `03-scheduling/backfill` sketch (12 rows of 12 px, a job a rectangle per core it
  holds, `fill2`, paper outline 0.5 px). Never run; not committed.
- `npm ci` at the worktree's root (no node_modules yet): "added 20 packages in 612ms".
- Wrote design-doc/01 §9 as decisions: port 8731 on by default (`dashboard: false` turns it off), strictly read-only,
  2 days of history with windows 15 m / 1 h / 6 h / 24 h, bling's other load as a grey band.
- The coordinator asked mid-step (another agent rewrites the gate's README and writes a user guide under
  `tools/gate/docs/` on `ctk-029/gated`): the dashboard's documentation goes into a new file of its own,
  `tools/gate/docs/dashboard.md`; README, `docs/scheduler.md` and `tools/uu/README.md` get at most a one-line pointer.

### Why
- The design leaves the data's exact shape to the implementation; the sources decide what is cheap to show.

### What worked
- Everything the page needs is in the scheduler already, or in `Remote`: job times and hosts, `blockKind`/`blocked`,
  the item results per request (`ds.results`), the live item lines per job, the executor's load samples, the CPU ids
  of a running job.

### What didn't work
- N/A

### What I learned
- `Remote.cpusOf` forgets a job's cores when it ends; for history lanes the dashboard needs them afterwards, so the
  driver keeps them (persisted with the snapshot) until the job is pruned.
- The simulator runs a scenario to its end inside `Scenario.run()`; it cannot be stepped from outside without changing
  every scenario. A replay can instead be the finished run *sliced at a time t*: every job keeps `queuedAt`,
  `startedAt`, `endedAt` and its host, every item result names its job. The same slicing serves the live server's
  scrubber (the state at a past time, from the retained history), so replay and scrubber are one mechanism.

### What was tricky to build
- N/A yet.

### What warrants a second pair of eyes
- The slicing's limits: a job's reason for waiting is the last one the scheduler recorded, not the one it had at t; a
  past running job's progress is estimated from its times.

### What should be done in the future
- N/A

### Code review instructions
- design-doc/01 §9.

### Technical details
- The API's state (planned): `{ now, rate, at, window, server, hosts[], jobs[], requests[], stats }`; events
  `job`, `request`, `host` carry an entity in the state's shape, `state` a whole snapshot (on connect and every 30 s).
