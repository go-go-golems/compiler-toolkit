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

## Step 3: Phases 1-4 in one pass: the API, the page, requests in depth, the replay

This step builds the dashboard end to end, because the pieces only make sense together: the API's state is what the
page's model reduces, and the replay is the API's own slicing of the past. The server serves a static page and a
JSON + Server-Sent Events API on a loopback address; the page draws each host's cores as lanes, the queue with why
each job waits, the requests with their ledgers, and a side sheet for a job or a request. A scenario of the simulator
plays back through the same API, and the scrubber moves the page through the retained history.

### Prompt Context
**User prompt (verbatim):** see Step 2.
**Assistant interpretation:** design-doc/01 §7 phases 1-4.
**Inferred user intent:** watch gated work; develop the page against the simulator, not the cluster.
**Commit (code):** a9b3f18 — "CTK-030: gated's dashboard: a read-only HTTP view of the scheduler (API, page, replay)"

### What I did
- `src/dash.ts` (new): `DashSource` (a `Scheduler` plus what a driver adds: `hostFacts`, `jobFacts`,
  `itemsPerMinute`, `records`, `watch`, a clock and its rate), `dashState` (the snapshot of a window ending at `at`),
  `requestDetail`, and `serveDashboard` (`node:http` only): `/`, `/page.js`, `/model.js`, `/api/state`,
  `/api/requests/:id`, `/api/events`. GET/HEAD only (405 otherwise), a Host header that is not a loopback name gets
  421 (DNS rebinding), a CSP of `script-src 'self'`, `no-store`; the listener refuses non-loopback addresses.
- Events: `Remote.emit(kind, payload)` at a job's start, item line and end, a request's submission, end and
  cancellation, a host's connect, loss, readiness and load sample; `watch(fn)` subscribes. The HTTP side does not
  forward those payloads: it takes them as "something changed", and at most once a second diffs the entities that may
  have changed (hosts, jobs not ended or ended in the last two minutes, requests active or just ended) against what it
  sent last, and sends each changed one as `job`/`request`/`host` in the state's shape, plus a `tick` (clock, bar,
  counters, notes). Every 5 s it does so without an event too (reasons to wait and capacity change in scheduling
  passes that emit nothing). A client gets a `state` on connect and every 30 s; a reader with more than 2 MB unsent is
  dropped (it reconnects and takes a snapshot).
- `Remote`: `coresHeld` (the cores each job held, kept after its end and saved with the snapshot as `cores`, dropped
  when the job is pruned), `others` per host (the load beyond our running jobs' cores, a sample at most every 30 s,
  two days), `perMinute` item-line counts, `startedAt`.
- `Scheduler.block` also sets `Job.lastBlock` (kind and text), which a start does not clear and `continueJob` resets:
  without it, a slice of the past cannot say why a job waited (`blocked` is cleared when it starts).
- `src/server.ts --http HOST:PORT`; `src/deploy.ts`: `server up` adds `--http 127.0.0.1:8731` unless the
  configuration's server says `dashboard: false` (or another port), `dashboardCommand` (`npm run gate -- dashboard
  [--port N]`: `ssh -N -L 127.0.0.1:N:127.0.0.1:8731`, waits until the local port answers, prints the address, keeps
  the forward until Ctrl-C); `src/cli.ts`: the command, and `--here --dashboard [--dashboard-port N]`
  (`startHere` now returns its `remote`).
- `config.ts`: `ServerDef = ServerConfig & { dashboard?: { port } | false }`, a new optional key `dashboard` of
  `g.server`, refused unless `{ port }` 1-65535 or false (a line in `config.test.ts`).
- The page: `dash/index.html` (the Kiln tokens and atoms copied by hand from the reference, dark by
  `prefers-color-scheme` and by `data-theme`), `dash/page.js` (DOM through a small `h()` that only makes text nodes;
  the lanes on a canvas with hit-testing; the side sheet; the scrubber; window and theme switches kept in
  localStorage), `dash/model.js` (plain JS, no DOM: the store, `applyEvent`, `view`, `placeLanes`, `reasons`, formats).
- `sim/replay.ts` and `node sim/run.ts NAME --serve [--port] [--speed] [--start MIN] [--at-end]`.
- `test/dash.test.ts`: an in-process `Remote` whose executor is a fake link; `/api/state`'s shape (a running job on
  cores [0,1], a queued one blocked on `cores`), the model placing the running job and giving the queued one
  `cores 2`, the first job's end and the second's start as events, a known failure counted as known, the request
  detail (demand verdicts by the suite, explain, failed and pending items, the `.local` file), 405, 421, the page's
  files and that page.js assigns no HTML; and a replay of `waiting-on-an-answer` sliced at a third of its length.
- `tsconfig.json`: `allowJs` (the test imports `dash/model.js`; JS files are not checked, only typed by inference).

### Why
- One mechanism for history and replay: a job's times and an item result's job say what was true at any T.
- The page's data go through the diff rather than per-place payloads, so nothing a payload forgot can go stale.

### What worked
- `node sim/run.ts merge-day --serve --port 8741 --at-end`, then `curl /api/state?window=24h`: 312 jobs, 49
  requests, 2 hosts; `curl -X POST` → 405; `curl -H 'Host: evil.example:8741'` → 421.
- In Chromium (Playwright): the replay of `merge-day` and of `phase-4c` at 10× from minute 46: lanes, queue (39
  waiting, each with `cores N`, `rank 3`, `memory`), requests, the request sheet with 54 demands.
- `npm test` in tools/gate: 142 tests, 142 pass (33.5 s wall, of which the remote tests most).

### What didn't work
- The first `dash.test.ts` run: `TypeError: Cannot read properties of undefined (reading 'map')` — the detail answered
  500 `{"error":"Cannot convert undefined or null to object"}`: `judgeDemand` on the test's incomplete suite (no
  `expect`). Fixed the fixture (a suite with `expect` and records lines with a `key`) and made the detail fall back to
  counts, with the error as a message, when a suite cannot be judged. Then `'fail' !== 'pass'`: the fake job's end
  said `exit: 1`; a runner whose failures are allowed exits 0.
- The first check that page.js has no HTML sinks matched its own header comment ("never innerHTML"); now it looks for
  assignments and calls (`.innerHTML =`, `insertAdjacentHTML(`, `document.write`).
- `npm test`: `selfcontained.test.ts` failed — its import scan read `'--from'` in sim/run.ts as `from '…'` (`\bfrom`
  inside the string). The option is `--start` now.
- The queue of a replay showed no reasons: the scheduler clears `blocked` when a job starts, so a slice of the past had
  none (fixed by `lastBlock`, above). The axis printed `+0:00` twice (ticks before the scenario's start, clamped);
  ticks before `since` are skipped now.
- The Playwright screenshot tool writes only under the gb-riscv32 workspace (`File access denied: … outside allowed
  roots`), so screenshots go to `.playwright-mcp/` there first and are copied into the ticket.

### What I learned
- A job's `blocked` lives only while it waits; history needs its own copy.
- `types.ts` of the gate is part of every job's harness (`inputs.ts` `HARNESS_FILES`): a change there changes every
  fingerprint once and resets evidence reuse across trees. The first version put `dashboard` on `ServerConfig` there;
  it moved to `config.ts` (`ServerDef`) before the commit, so no fingerprint changes.

### What was tricky to build
- Slicing: a job is queued at T when it was queued by T and had not started; running when it started by T and had
  not ended; its items' outcomes count at T once the job that gave them ended (an item from evidence counts from the
  request's submission); a running job's progress at a past T is estimated from its times and marked `estimated`.
- The event flush window grows with a replay's rate (≥ 10 s of wall time's worth), so a job that starts and ends
  between two flushes of a fast replay still arrives.
- Lanes without the server's cores (a replay, jobs from before a restart) are placed by the backfilling sketch's rule:
  the first cores free at the job's start, around the cores the server did name.

### What warrants a second pair of eyes
- `Remote.jobFacts` counts a running job's failed items from its lines (`outcome` other than pass/skip), before
  `vet`; a job that read outside its inputs shows its failures only at its end.
- The Host-header check (`^(127.x.x.x|localhost|[::1])(:port)?$`) and that the listener cannot be bound elsewhere.

### What should be done in the future
- N/A here; see the following steps (screenshots, docs, live check).

### Code review instructions
- Start at `src/dash.ts` (`dashState`, `jobOf`, `countsAt`, `serveDashboard`), then `dash/model.js`, then
  `dash/page.js`; `src/remote.ts` (the `emit` calls and "the dashboard" section).
- `cd tools/gate && node --test test/dash.test.ts`; `node sim/run.ts phase-4c --serve --port 8742 --speed 10 --start 46`
  and open http://127.0.0.1:8742/.

### Technical details
- State: `{ schema: 'ctk-gate-dash/1', now, rate, at, window, live, since, server: { name, mode, pid?, config?,
  startedAt?, policy, stats }, bar: { running, queued, requests, itemsPerMinute, failing }, hosts: [{ name, arch,
  cores, capacity, why?, state, executor?, load?, nproc?, sampledAt?, quietCores?, timing, shared, cpus?, others? }],
  jobs: [{ id, family, variant, arch, suite?, host?, cores?, width, state, queuedAt, startedAt?, endedAt?, items, done,
  failed, estimated?, blockKind?, blocked?, reasonOfLast?, rank?, preemptible, memoryHeavy, timed, stopReason?,
  preemptions?, attempt, outcome?, requests, requesters, createdFor }], requests: [{ id, requester, task, event,
  tree, state, verdict, judged?, submittedAt, firstStartAt, finishedAt, items, ledger: { total, passed, known, failed,
  pending, deferred }, savedMs, demands, config?: { hash, files, local }, audit? }], notes: [{ at, kind, text }] }`.

## Step 4: The docs, a `--here --dashboard` run, and what the page showed in a browser

This step writes the dashboard's documentation in a file of its own and runs the gate's `test` on this machine with
the dashboard on, as the brief's "while working" check and as a first look at the page over a real `Remote`. The page
itself got three fixes from looking at it: it waited for the 1 s tick before its first render, the queue stretched
the left column's rows, and a past request that had ended said nothing in `explain`.

### Prompt Context
**User prompt (verbatim):** see Step 2. The coordinator, mid-step: "put the dashboard's documentation in a new file of
its own, `tools/gate/docs/dashboard.md`; in the README and `docs/scheduler.md`, add at most a one-line pointer to it;
leave `tools/uu/README.md` to a short pointer too."
**Assistant interpretation:** phase 5, docs in `docs/dashboard.md`, one line elsewhere.
**Inferred user intent:** the gate's README and user guide are being rewritten on main; avoid conflicts.
**Commit (code):** 1217f63 — "CTK-030: the dashboard's docs (docs/dashboard.md, one-line pointers); page fixes"

### What I did
- `tools/gate/docs/dashboard.md`: where it runs and who can reach it, what the page shows, the API, how it is built,
  developing it. One line each in the gate's README (the command list), `docs/scheduler.md` ("Running it on uu and
  bling") and `tools/uu/README.md` (its command list).
- `npm run gate -- test --here --dashboard --dashboard-port 8743` (laptop, in the background), and the page at
  http://127.0.0.1:8743/ in Chromium while it ran.
- Fixes: `page.js` renders at the next animation frame after an event; `index.html` puts the hosts, requests and
  notes panels in one column (`#left`); `requestDetail` explains a request that had ended by T with
  `sched.explain(id, t)` ("r141 is done: fail"); a demand's `failuresAllowed` is a chip with the text as its title.
- `dash/model.js` `reasons`: a job blocked by EASY backfilling ("would delay j4, which starts on laptop in about 0
  s") gets the chip `behind j4`, not `cores 2`.

### Why
- The docs: design-doc/01 phase 5 and the coordinator's file layout.

### What worked
- The `--here` request: `test ctk-030/dashboard … on tree dd9048636aafcf6c (HEAD a9b3f18 + changes): 16 demands, 16
  items before listing` (the base was origin/main, which did not have PR #28 yet: the planner saw the whole gate,
  harness included, as changed). After 9:59: `FAIL … 404 items, 404 run`: 15 demands pass, among them
  `test/tools/gate @x64 laptop checks-off 139 (3 skipped)`; the one failure is `test/apps/c @x64 … error … (no x64
  host has data:wasi-libc-wasi-sdk-34, data:compiler-rt-18.1.8)`: the laptop does not have that data (the scheduler
  says so at submission, `unrunnable`), not a change of this branch.
- The dashboard over the real in-process `Remote`: the laptop's lanes with CPU labels `0 · 0` … `3 · 3`, load 5.9/8,
  the queue with reasons, the request with its ledger, the scheduler's notes (`laptop joined`, `laptop may use 0 of
  its 4 cores (its executor is not connected)`, `unrunnable`).

### What didn't work
- The first screenshots of a freshly loaded page were blank: the page drew only on its 1 s interval, and the
  screenshot came first. Fixed (render on the first event).
- `kill $(ps … | awk …)` once printed `(eval):kill:1: illegal pid: 3313804\n3314085`: the awk matched both the
  replay's node process and the zsh that started it; killed the node pid by number instead.

### What I learned
- The dashboard showed a scheduling fact at once that the CLI shows only on `explain`: on the laptop, a `bench` job
  that overran its estimate left `j4` (4 cores) "free in about 0 s" for minutes, and every other queued job waited
  "behind j4" while two of the four cores were idle. EASY backfilling with a stale estimate; it is the policy as
  designed, but worth knowing (see "What should be done in the future").

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- N/A

### What should be done in the future
- The scheduler could extend an overrunning job's estimate (e.g. to its elapsed time × 1.2) so that a reservation
  behind it does not stay "in about 0 s" and block backfilling for the whole overrun. Not in this ticket.

### Code review instructions
- `tools/gate/docs/dashboard.md`.

### Technical details
- N/A

## Step 5: Colour, state markers and dense tables (the user's three requests)

Three requests came through the coordinator while the page was being checked; they change how the page reads, so
they are one step. The lanes are coloured by the event each job works for, with the requester as a hue on the left
edge; every request, queued job and lane job has one marker per state; requests and the queue are dense tables.

### Prompt Context
**User prompt (verbatim):** "can we use a bit more colors (subtle) in the dashboard, so we can better understand the
view in hosts and such"; "things can also be made much tighter and a proper table so we can see enough information at
once"; "also coding for running / closed etc..."
**Assistant interpretation:** subtle, meaningful colour (event, requester, state) with a non-colour cue each; requests
and queue as one-row-per-item tables (sticky header, sortable, filterable, open first); one state encoding across the
page; a legend; screenshots again.
**Inferred user intent:** read the page at a glance during the coming multi-agent experiment: whose work, of which
kind, in which state.
**Commit (code):** 4d47067 — "CTK-030: colour, state markers and dense tables on the dashboard"

### What I did
- Chose the hues with the dataviz skill's validator (`scripts/validate_palette.js`), not by eye:
  - `#257de0,#00b894,#6a4ce2,#f47230 --mode light --pairs all`: `[FAIL] CVD separation worst all-pairs
    #6a4ce2↔#257de0 ΔE 4.9 (deutan)` and `[FAIL] Normal-vision floor … ΔE 12.4`. Four event hues on every pair (the
    lanes put any two side by side) fail in every set tried (blue/aqua/orange with magenta, yellow, green or violet).
  - `#257de0,#00b894,#f47230 --pairs all`: light and dark `ALL CHECKS PASS` (normal ΔE ≥ 19.4, CVD ≥ 12.6). So three
    hues for the events agents wait on (test blue, checkpoint aqua, pr/integrate orange); sweep and campaign grey and
    hatched; timing ink.
  - Requesters: the guide's categorical order without its red (blue, orange, aqua, yellow, magenta, green, violet):
    adjacent pairs pass in both modes (`worst adjacent … ΔE 11.8` light, `10.1` dark). A first order that put the
    event hues last failed dark (`[FAIL] CVD separation worst adjacent #0aac23↔#d28e05 ΔE 2.9 (protan)`).
  - States: good `#0aac23`, warning `#f2a600`/`#fbb315`, bad the book's red.
- `src/dash.ts`: each job's `event` (the most urgent request it serves, by the policy's ranks) and `known` (failures
  in a suite that allows them, from `run.suite.failuresAllowed`; `outcome` is `done` then, not `failed`); the state's
  `requesters` (in the order of their first request the scheduler still has: the hue order, the same for every
  viewer).
- `dash/model.js`: `eventClass`, `requesterSlot`, `jobStatus`, `requestStatus`, `requestRows` (open first, then by
  id, took or failed; `open`/`all`/`failed`), `ago`.
- `dash/index.html`: the colour tokens for both themes, dense tables (26 px rows, monospace right-aligned numbers,
  zeros grey, failed red when not zero, sticky header under the bar), state markers (CSS shapes: hollow circle,
  pulsing filled circle — still with `prefers-reduced-motion` —, amber dot or diamond, green or grey check, red
  square, dashed circle), the legend row under the bar.
- `dash/page.js`: lanes tinted by event (30 %/15 % over paper; 42 %/22 % dark), the requester's 2.5 px left edge,
  end marks, amber dashed outline for preempted, grey dashed for cancelled; the queue table (marker, id, suite with the
  event's hue as its left edge, reasons, items, waited); the requests table (marker, id, event chip, task, requester
  stripe, tree, submitted, took, meter, passed, known, failed, pending, proven, verdict; the configuration stamp only
  in the sheet); markers in the sheets and the hover line.
- `src/dash.ts` reads the page's files at each request (a reload shows an edit; the replay no longer needs a
  restart).
- `test/dash.test.ts`: the running and queued jobs' states, the job's event, `requesters`; the first job, whose one
  failure is allowed by its suite, ends `known`.
- `docs/dashboard.md`: "Colour and state" (the palette with light and dark values and the cue besides colour, the
  markers), the tables.
- Screenshots (Chromium, 1400×900, the replay of `phase-4c` at 5× from minute 47), in `various/`:
  `01-overview-light.webp` (lanes, queue, requests; 15 min), `02-overview-dark.webp`, `03-requests-sheet-light.webp`
  (1 h, r141's sheet: demands, explain, the item that did not pass), `04-requests-sheet-dark.webp`.

### Why
- The user's three requests. Colour follows the entity (event, requester), never its rank in a list; each colour has
  a word, a shape or a pattern beside it.

### What worked
- 19 requests fit on one screen (was 3); the queue shows ~28 jobs; the lanes say at a glance which work is a test, a
  checkpoint or the integrate, and whose.

### What didn't work
- The first table had its sticky header drawn over the first row: `.tablewrap` had `overflow-x: auto`, which made it
  the sticky header's scroll container, and `top: 52px` pushed the header 52 px into the table. The requests' wrapper
  no longer scrolls.
- The queue's first table had no room for the suite name (an event chip took the cell at 420 px): the event is the
  name cell's left edge there, cores went into the row's title.
- `node --test test/dash.test.ts` after the state work: `actual: [ 1, 'fail' ], expected: [ 1, 'known' ]` — the
  server's `outcome` still said `failed` for a job whose failures were all allowed. Fixed in `jobOf`.

### What I learned
- No four hues of the guide's palette pass on every pair; three do. Background work does not need a hue of its own.

### What was tricky to build
- Keeping text in ink everywhere: tints under labels, hue only on edges, chips and markers.

### What warrants a second pair of eyes
- A "cancelled or lost" job: the scheduler does not keep a job's end kind (`lost` ends as `done` with its items run
  again elsewhere), so the page cannot mark a job of a lost host; the markers say cancelled, superseded and unneeded.
- `docs/config-api.md`'s field tables are generated by CTK-029's `scripts/08-config-api-fields.ts` from `types.ts`;
  the `dashboard` field is declared in `config.ts` (`ServerDef`, to keep it out of the harness), so a regeneration
  would drop the hand-written row (Step 6).

### What should be done in the future
- Keep a job's end kind in the scheduler (it would let the page mark lost and infrastructure ends).

### Code review instructions
- `dash/page.js` `drawLanes`, `drawQueue`, `drawRequests`, `drawLegend`; `dash/model.js` "colour and state";
  `docs/dashboard.md` "Colour and state"; the four screenshots.

### Technical details
- Replay used: `node sim/run.ts phase-4c --serve --port 8742 --speed 5 --start 47`.

## Step 6: Merge origin/main (PR #28)

PR #28 (gated) merged into main as 7ceb55b; the coordinator asked to merge main in at the next coherent point, and
said a follow-up PR will change `plan.ts`, `cli.ts` and `verdict.ts` (so: no rework there beyond the dashboard's
needs). Main brought the gate's rewritten README and three new docs; the only conflict was the README's command list.

### Prompt Context
**User prompt (verbatim):** see Step 2 (the coordinator relayed the merge).
**Assistant interpretation:** merge, resolve, keep the dashboard's docs in `docs/dashboard.md` with pointers.
**Inferred user intent:** one PR for CTK-030 on top of main.
**Commit (code):** a43a716 — "Merge origin/main (PR #28, gated) into ctk-030/dashboard"

### What I did
- `git merge origin/main`: `CONFLICT (content): Merge conflict in tools/gate/README.md`. Took main's version and
  added one line, `npm run -s gate -- dashboard … (docs/dashboard.md)`; main's file table already had
  "`docs/dashboard.md` | the dashboard (CTK-030, coming)", now "a read-only page of what gated runs and why jobs
  wait". One row for g.server's `dashboard` field in `docs/config-api.md`, one for the `dashboard` command in
  `docs/cli.md`, one line in the user guide's request commands.
- `npm test` in tools/gate: `ℹ tests 142`, `ℹ pass 142`.
- `npm run -s gate -- test --here --dry-run` and `checkpoint --dry-run` now select one demand each:
  `required test/tools/gate x64`.

### Why
- The coordinator's instruction.

### What worked
- The merge; the planner's selection is what the change reaches (tools/gate only).

### What didn't work
- N/A

### What I learned
- N/A

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- The hand-written `dashboard` row in `docs/config-api.md` (see Step 5).

### What should be done in the future
- N/A

### Code review instructions
- `git show a43a716 -- tools/gate/README.md tools/gate/docs`.

### Technical details
- N/A

## Step 7: `test --here` after the merge

A routine check after the merge: the planner selected one demand and it passed.

### Evidence and commits
- `npm run -s gate -- test --here`: `test ctk-030/dashboard … on tree e501ca9620004c77 (HEAD a43a716 + changes): 1
  demands` (`required test/tools/gate x64`) → `PASS … after 0:42: 1 items, 1 run` · `pass test/tools/gate @x64
  laptop checks-off 139 (3 skipped)`, enforced (strace): the dashboard's test reads only the gate's declared inputs.

### Noteworthy decisions or failures
- None.

### Remaining requirements and next action
- The live check on uu (`server up`, `dashboard`, one `test`, `server down`).

## Step 8: The live check on uu

The brief's one live check: the branch's gate deployed to uu and bling, the dashboard forwarded to the laptop, one
small `test` request watched in the browser from submission to PASS, then the server stopped. Everything worked as
it did against the replay; the job appeared on uu's cores 0 and 1 with the requester's hue and a check.

### Prompt Context
**User prompt (verbatim):** see Step 2.
**Assistant interpretation:** `server up` on uu, `npm run gate -- dashboard` from the laptop, one small `test`
watched, then `server down`; stop anything started on uu and bling.
**Inferred user intent:** the dashboard works on the real deployment, not only in the simulator.
**Commit (code):** N/A (no code change; the commit of this diary step)

### What I did
- `npm run -s gate -- server status`: "the server is not running" (stopped at 02:52:25 after CTK-029's r184).
- `npm run -s gate -- server up`: the code and deploy.json (config 09e93ed9a2c8b7cc) to `~/ctk-uu/gated/app` and
  `~/ctk-arm64/gated/app`; the log: `gated: listening on /home/manuel/ctk-uu/gated/gated.sock (pid 4087661)`,
  `dashboard: http://127.0.0.1:8731/`, `uu: executor ready`, `bling: executor ready`; the command's last line:
  "the server runs on uu (pid 4087661); it starts the executors of bling over ssh; its dashboard: npm run gate --
  dashboard".
- `npm run -s gate -- dashboard` (background): `http://127.0.0.1:8731/`, "the dashboard of the server on uu,
  forwarded through ssh; Ctrl-C ends the forward". `curl /api/state`: `gated · uu live`, uu and bling `connected`,
  76 jobs and 2 requests of the last hour (restored history: CTK-029's last requests).
- `npm run -s gate -- test`: `1 demands` (`required test/tools/gate x64`), "fingerprints with the toolchains of
  x64, arm64 (from the server's executors)", `uu: copied 2272 files of tree 6d74095d05c68763 in 3.4 s`, `submitted
  r214` → `PASS test ctk-030/dashboard (r214) … after 0:26: 1 items, 1 run` · `pass test/tools/gate @x64 uu
  checks-off 139 (3 skipped)`.
- In Chromium on the forwarded page: r214 `running` with its sheet (explain: "test/tools/gate @x64, 1 items: running
  on uu for 7 s, about 16 s left"; pending 1; the configuration's 11 files with their hashes), then `PASS`; the lane
  job j215 on uu cores [0, 1], event `test`, requester `dashboard`, outcome `done`; notes "r214 dashboard test …:
  pass after 26 s". Screenshot `various/05-live-uu.webp`.
- `npm run -s gate -- server down`: "stopped the server (pid 4087661); its state is in ~/ctk-uu/gated/state".
  `kill -INT` the forward's node process (its ssh ended with it). The executors exited after their 30 s grace:
  `pgrep -u manuel -fa "tools/gate/src/[h]ostd.ts|src/[s]erver.ts"` → "uu: none", and on bling "bling: none"; `ss
  -ltn` on uu: 8731 closed.

### Why
- The brief's live check.

### What worked
- All of it, first time.

### What didn't work
- My first wait for the executors to exit counted with `pgrep -u manuel -f "…hostd.ts"` over ssh and never reached 0:
  the pattern matched the remote shell running pgrep itself (the self-matching loop the memory warns about). With the
  `[h]ostd` form it reported none.
- The forward's log ends "ssh ended (0): channel 1: open failed: connect failed: Connection refused": the page's
  event stream reconnecting after `server down`, before the forward was stopped. Harmless.

### What I learned
- The dashboard's history across a server restart works as designed: the restored scheduler's last hour showed at
  once.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- N/A

### What should be done in the future
- N/A

### Code review instructions
- `various/05-live-uu.webp`.

### Technical details
- N/A

## Step 9: PR #29's review: three fixes, each with a test that failed first

CTK-030 is PR #29 (CI passed; the coordinator's PR gate r216 PASS). chatgpt-codex-connector left three P2 comments.
Each was reproduced by a new test before the fix, fixed at its cause, and committed on its own.

### Prompt Context
**User prompt (verbatim):** see Step 2. The coordinator relayed the three review comments (ids 4835722393,
4835722397, 4835722401) and asked: reproduce, fix at the cause ("for 1, reuse the shared judging rather than
duplicating it"), a test that fails without the fix, one commit per comment, a diary step; `npm test`, the type check
and `npm run gate -- test --here` once; no `pr`, nothing on uu, no push.
**Assistant interpretation:** as written.
**Inferred user intent:** the PR's review addressed before it merges.
**Commit (code):** 6e40895, 23df1b8, 0c098f0 (below)

### What I did
- **4835722397 (`src/cli.ts`, `--here --dashboard`):** a toy test runs `test --here --base main --dashboard
  --dashboard-port P` with P held by the test. Before the fix:
  `AssertionError [ERR_ASSERTION]: it did not exit within 30 s` (`serveDashboard` rejected before the `try`, so
  `h.close()` never stopped the executor's intervals). The dashboard now starts inside the `try` whose `finally`
  closes it and the executor. After: the run exits non-zero, its stderr says `EADDRINUSE`, and no `here-*` state
  directory is left. Commit 6e40895 — "gate: --here --dashboard on a taken port fails and exits (PR #29 review)".
- **4835722393 (`src/dash.ts`, diagnostic demands):** a `dash.test.ts` test submits a passing required demand and a
  failing diagnostic one through a fake executor that ends jobs at once. The scheduler's verdict is `pass` and
  `judgeRequest(...).ok` is true; the dashboard's `judged` was `fail` (`AssertionError [ERR_ASSERTION]: nor the
  dashboard`), because `judgedOf` required every demand's `judgeDemand(...).ok`. It now calls `judgeRequest` (the
  function `gate wait` uses). Commit 23df1b8.
- **4835722401 (`src/dash.ts`, the history after a restart):** a test runs a request on one `Remote`, closes it,
  starts a second `Remote` on the same state 30 ms later, and asks for the state at the request's submission. Before:
  `the history starts at 1796703226379, after the restored request (1796703226347)` (`since` was the later of
  `startedAt` and the oldest retained time, so the restart clamped every earlier `at`). `since` is now the oldest time
  the scheduler retained; `startedAt` is only shown. Commit 0c098f0.
- `npm test` in tools/gate (the type check first): `ℹ tests 145`, `ℹ pass 145`.
- `npm run -s gate -- test --here`: `test/tools/gate` selected; `PASS … (r1) on tree 8ddbb6c46c45dcfd after 0:39` ·
  `pass test/tools/gate @x64 laptop checks-off 142 (3 skipped)`.

### Why
- The review comments are right: the dashboard disagreed with `gate wait`, `--here --dashboard` could hang, and a
  restart hid the restored history.

### What worked
- Each test failed on the old code with the comment's symptom and passes on the fix.

### What didn't work
- N/A beyond the reproductions above.

### What I learned
- The dashboard's request verdict and the CLI's must come from the same function; I had copied the per-demand part
  and missed the request-level rule.

### What was tricky to build
- One commit per comment while two of the tests share a helper in one file: the restart test was set aside, the
  diagnostic fix committed with the helper, then the restart test put back and committed with its fix.

### What warrants a second pair of eyes
- `src/cli.ts` is also changed by the coming follow-up PR (gate fixes in `plan.ts`, `cli.ts`, `verdict.ts`); this
  change is limited to the `--here` block's start of the dashboard.

### What should be done in the future
- N/A

### Code review instructions
- `git show 6e40895 23df1b8 0c098f0`; `cd tools/gate && node --test test/dash.test.ts` and
  `node --test --test-name-pattern="dashboard on a port" test/toy.test.ts`.

### Technical details
- N/A
