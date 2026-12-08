---
Title: 'The gated dashboard: a read-only HTTP view of the scheduler'
Ticket: CTK-030
Status: active
Topics:
    - tooling
    - testing
    - ci
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://tools/gate/src/remote.ts
      Note: the server's driver; hostsView, cpusOf, the item lines
    - Path: repo://tools/gate/src/server.ts
      Note: the socket ops the API mirrors
ExternalSources: []
Summary: 'A read-only HTTP dashboard served by gated''s server on uu (reached through ssh -L): host core lanes over time, the queue with why each job waits, requests with their ledgers, in the Kiln style of the Scheduling Verification book'
LastUpdated: 2026-12-07T21:48:03.567448087-05:00
WhatFor: Design of the gated dashboard (data API, event stream, page, widgets, phases)
WhenToUse: Before implementing or changing the dashboard
---

# The gated dashboard: a read-only HTTP view of the scheduler

## 1. Summary

gated (CTK-029, `tools/gate`) schedules every agent's test requests on uu and bling, but what it is doing can only be
read as text: `npm run gate -- status`, `hosts`, `explain ID`, `ledger ID`. The user asked (2026-12-08): "Can we add a
nice HTTP dashboard to view what is going on as things are scheduled. Use the style CSS / widgets of [Scheduling
Verification]. Make a new docmgr ticket and design document."

The proposal: **the server serves one read-only page and a small JSON and event-stream API on uu's loopback
interface**, reached from the laptop with `npm run gate -- dashboard` (an `ssh -L` forward, as the client already does
for the socket). The page shows, live:

- each host's cores as lanes over time, with the jobs on them (the backfilling sketch's look);
- the queue: every job not yet running and why it waits (`explain`, as chips);
- the requests: each with its ledger (passed, known failures, failed, pending) and, on selection, its demands, its
  configuration files (`.local` ones marked) and its explain lines;
- a bar of counters (running, queued, active requests, items per minute, failing items in red).

It is written in the style of the *Scheduling Verification* book (the "Kiln" system): white ground, `#1a1a1a` ink,
one red, Arial in two weights, 1 px rules, no tinted panels, red only for errors and selection; one HTML file with
inline CSS and script, no build step and no dependencies, like the rest of the gate.

## 2. What the user sees

```
┌ bar ─────────────────────────────────────────────────────────────────────────────────────────────┐
│ gated · uu   [12 running] [31 queued] [2 requests] [410 items/min] [3 failing]   15m|1h|6h  ◐  │
├ hosts: cores over time ──────────────────────────────────────────────────────────┬ queue ────────┤
│ uu  0 ████ spec/rt-native ██████ │░░ realworld/lua ░░│                  │now     │ j171 bench    │
│     1 ████ spec/rt-native ██████ │░░ realworld/lua ░░│                  │        │  [cores 4/0]  │
│     …                                                                  │        │ j172 spec/…   │
│    11 ██ corpus/c-testsuite ██████████████ │ (timed: quiet band) │     │        │  [data:spec]  │
│ bling 0 ████ spec/native @arm64 ████████████████████│                   │        │ …             │
│     3 ████ bench @arm64 █████│                                         │        │               │
├ requests ──────────────────────────────────────────────────────────────────────────┴───────────────┤
│ r184 pr ctk-029/gated · gated-a · tree 405af80a · 03:12                                          │
│ ┌ passed ─┬ known failures ┬ failed ┬ pending ┐   ████████████████████░░░░  5135 / 5957 items    │
│ │ 4161    │ 974            │ 0      │ 822     │   config 919e5c23 · 11 files · no .local          │
│ └─────────┴────────────────┴────────┴─────────┘                                                  │
│ r183 test gb-p4 · …                                                                              │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
```

Selecting a job (in a lane or the queue) shows a side sheet: its family, variant, architecture, request(s), items
(done of total), cores and CPU ids, started/queued times, why it waits or why it stopped (`preempted`, `timeout`,
`unneeded`), whether it is preemptible, enforced, memory-heavy. Selecting a request shows its demands table (suite,
architecture, strength, items done/total, verdict so far), its `explain` lines, and its configuration stamp.

## 3. The style, from the reference

The reference is `~/Downloads/Scheduling Verification.zip` (sha256
`62c0a5f005626ff03686524f3791545a08b58b44f4ce78f4dd8c24c0336c195d`; `index.html`, 87 KB, and `book.json`, the book's
chapters and sketches). It is untrusted input: it was unpacked into an empty temporary directory and read, never run,
and it is not committed. The dashboard copies its design tokens and widget rules by hand, not its file:

- **Tokens** (`:root`): `--bg #ffffff`, `--fill #f6f6f6`, `--fill-2 #e6e6e6`, `--ink #1a1a1a`, `--ink-2 #737373`,
  `--accent #e2001a`, `--hair #d6d6d6`, `--rule #ededed`, `--sel rgba(226,0,26,.10)`; dark mode by
  `prefers-color-scheme` and `data-theme` (`--bg #1a1a1a`, `--ink #f2f2f2`, `--accent #ff3b4a`, …); Arial for text,
  `ui-monospace` for ids and numbers; sizes 10.5/12/13/13.5/16/18/26 px; spacing 4-48 px.
- **Widgets used:**
  - `.bar`: the 52 px app bar with a 1 px bottom rule;
  - `.pill` (and `.pill.bad`, red): the counters in the bar;
  - `.seg`: the time window (15 m, 1 h, 6 h) and the theme switch;
  - `.ledger` (`dl` grid, `dt` small grey, `dd` 22 px bold tabular numbers): a request's passed, known failures, failed,
    pending;
  - `.chip` (`.chip.acc` red): a queued job's reasons (`cores 4/0`, `timing`, `data:spec`, `budget`), a demand's
    strength, `.local`;
  - `.eyebrow`: section labels (`HOSTS`, `QUEUE`, `REQUESTS`);
  - `.callout` / `.callout.caveat`: a lost host, a server that is restarting;
  - `.btn`, `.btn.on`: selection;
  - `.tl` with its flat range slider: scrubbing back in time over the retained history (phase 4);
  - `.bench-card`'s `bhead`/`stage`/`params` split: the side sheet for a selected job or request;
  - figure classes (`f-ink`, `f-fill`, `f-fill2`, `f-acc`, `f-sel`, `dash`): the lanes, drawn as SVG or canvas.
- **The lanes** follow the book's backfilling sketch (`03-scheduling/backfill`): one row per core, a job a rectangle
  across the cores it holds from its start to now (or its end), `fill-2` for ordinary jobs, ink for a timed job, a red
  outline for a job with a failed item, `sel` for preemptible work, a dashed band where a host keeps to `quietCores`
  beside a timed run; labels in 10-11 px Arial; the "now" line in ink. Its sketch kit's palette (`C.paper`, `C.ink`,
  `C.mut`, `C.hair`, `C.fill`, `C.fill2`, `C.acc`, `C.sel`) is the same as the tokens.

## 4. Where it runs, and who can reach it

- **In the server process on uu** (`src/server.ts`), started by a new `--http 127.0.0.1:8731` argument that `server up`
  passes when the configuration asks for it (`g.server({ …, dashboard: { port: 8731 } })`). It listens on the loopback
  interface only: nothing on the network reaches it without ssh, which is the access control the socket already has.
- **From the laptop:** `npm run gate -- dashboard` forwards a local port to it (`ssh -L 8731:127.0.0.1:8731
  manuel@uu.local`, as `forward()` does for the socket), prints `http://127.0.0.1:8731/`, and keeps the forward open
  until interrupted. Several viewers are fine: the page reads, it never writes.
- **Read-only.** GET only; no cancel or submit (the CLI keeps those). Every string from a request (task names, suite
  names, paths) is put on the page as text (`textContent`), never as HTML.
- **`--here` and tests** can serve the same page from their in-process `Remote` (`--dashboard` on `--here`), and the
  simulator can serve a scenario's replay (phase 4), so the page can be developed without the cluster.

## 5. The data: one snapshot and one event stream

The page needs what `status`, `hosts`, `explain` and `ledger` print, as data, and to hear about changes as they happen.

- `GET /api/state`: one JSON snapshot:
  - `server`: start time, pid, configuration stamp of the deployment, policy (`REUSE`), counters (`stats`: jobs
    started, preemptions, lost hosts, audits);
  - `hosts`: `hostsView()` (cores, capacity and why, executor state, load, quiet cores) plus each host's core ids;
  - `jobs`: running, queued, and ended within the window: `id`, `family`, `variant`, `arch`, `suite`, `host`, CPU ids
    (`cpusOf`), `cores`, `state`, `queuedAt`/`startedAt`/`endedAt`, items total and done (from the item lines),
    failed items, `blockKind` and `blocked` (why it waits), `preemptible`, `memoryHeavy`, `timed`, `stopReason`, the
    requests it serves (`dependents`);
  - `requests`: `view()` of the active ones and those ended within the window, each with its ledger counts and its
    configuration stamp (`RequestSpec.config`: file names, `.local`, hashes).
- `GET /api/requests/:id`: one request's view, `explain` lines and ledger lines (failed and pending items, capped).
- `GET /api/events`: Server-Sent Events: `job` (queued, started, item counts every few seconds, ended with its
  outcome), `request` (submitted, ended with its verdict), `host` (connected, lost, capacity, load sample), and a
  `state` snapshot every 30 s so that a page that missed events heals. The scheduler's state changes already go
  through `Remote` (start, end, item line, host hello and loss, load sample); each place calls one `emit(kind,
  payload)` that the HTTP side fans out. Nothing is buffered for a slow reader beyond a small bound (it reconnects and
  takes a snapshot).
- **History** comes from what the server keeps anyway: ended jobs stay in the scheduler's snapshot for two days
  (`prune()`), with their times and hosts, so the 6 h window needs no new storage.

## 6. The page

- `tools/gate/dash/index.html`: one file, inline CSS (the tokens and widget rules of §3) and an inline module script;
  no framework and no build. It fetches `/api/state`, opens `/api/events`, and redraws: the bar and lists as DOM, the
  lanes on a `<canvas>` (16 cores × a few hundred jobs a window is small), with hit-testing for selection.
- Time axis: the window's start to now, now at the right edge, moving once a second; ended jobs keep their place.
- Accessibility: the lanes have a table equivalent (the side sheet and the queue list carry the same facts); colour
  is never the only signal (a failing job also has a cross mark, a timed one a `T` label).

## 7. Implementation plan

1. **API** (`src/dash.ts`, `node:http` only): `/api/state`, `/api/requests/:id`, `/api/events`; `Remote.emit`;
   `server.ts --http`; `g.server({ dashboard })`; `npm run gate -- dashboard`. Tests: an in-process `Remote` with a
   fake executor (as remote.test.ts does) answers `/api/state` with the shape above, and a job's start and end arrive
   as events; the import scan still holds (`node:` only).
2. **The page**: bar, host lanes, queue, requests, side sheet; dark mode. A test loads it against the in-process
   server and checks that a running job appears in a lane and a queued one in the queue with its reason (a DOM-free
   check of the page's data reducer, plus one browser smoke run by hand).
3. **Requests in depth**: demands table, explain lines, the ledger's failed and pending items, the configuration
   stamp with `.local` marked.
4. **Replay**: `node sim/run.ts SCENARIO --serve` serves a scenario's virtual timeline through the same API, and the
   `.tl` scrubber moves through the retained history; useful to look at a day like phase 4c's.
5. **Docs**: the gate's README and docs/scheduler.md ("Watching it"), tools/uu/README.md (the port on uu).

## 8. Alternatives considered

- **A page that runs `status --json` from the laptop on a timer**: no server change, but polling the socket over ssh
  every few seconds, no events, and the core lanes need data (`cpusOf`, start times) the CLI does not print.
- **A separate dashboard process on uu reading the server's `state/scheduler.json`**: decoupled, but the snapshot is
  written at most once a second and lacks the executor's live facts (load, item counts); two processes to deploy.
- **A Claude artifact or a static report**: good for a finished request (as the bench dashboard artifact is for
  numbers), not for watching scheduling as it happens.
- **A framework (React, a chart library)**: the gate has no runtime dependencies and the page is small; the Kiln
  widgets are plain CSS.

## 9. Decisions (were: open questions)

Decided when CTK-030 started (the brief of 2026-12-07 that said "start CTK-030"):

1. **Port 8731, on by default.** `server up` starts the server with `--http 127.0.0.1:8731` unless the configuration
   says `g.server({ …, dashboard: false })` (or another port, `dashboard: { port }`). It listens on 127.0.0.1 only;
   access is ssh: `npm run gate -- dashboard` forwards it.
2. **Strictly read-only.** GET only, no cancel or submit. Every request-derived string goes onto the page as text
   (`textContent`), never as HTML.
3. **History:** the 2 days the server keeps; windows of 15 m, 1 h, 6 h and 24 h.
4. **bling's other load:** a grey band under its lanes, from the executor's load samples.

## 10. References

- CTK-029: `tools/gate/README.md`, `tools/gate/docs/scheduler.md`, design-doc/01 and 02; `src/remote.ts`
  (`hostsView`, `cpusOf`, the item lines), `src/scheduler.ts` (`view`, `explain`, `ledger`, `Job`), `src/server.ts`
  (the socket ops), `src/deploy.ts` (`forward`).
- The style: *Scheduling Verification* (`~/Downloads/Scheduling Verification.zip`, sha256 above): `index.html`'s
  `:root` tokens and atoms (`.btn`, `.seg`, `.pill`, `.chip`, `.eyebrow`, `.ledger`, `.callout`, `.bar`, `.tl`,
  `.bench-card`, `figure.fig`), and `book.json`'s `lib/sketchkit` and `03-scheduling/backfill` sketch.
