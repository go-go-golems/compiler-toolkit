# gated's dashboard

A read-only page that shows what gated is doing: each host's cores over time with the jobs on them, the queue and why
each job waits, the requests with their ledgers, and, for a job or a request you select, everything the server knows
about it. The server serves it on its host's loopback interface; you reach it through ssh. The design is CTK-030's
(`ttmp/2026/12/07/CTK-030--*/design-doc/01-*.md`).

```sh
npm run gate -- dashboard             # forward the server's dashboard to this machine; prints http://127.0.0.1:8731/
npm run gate -- dashboard --port 9000 # the same on another local port
npm run gate -- test --here --dashboard [--dashboard-port N]   # a --here run's own dashboard, while it runs
node sim/run.ts NAME --serve [--port 8731] [--speed 60] [--start MIN] [--at-end]   # a simulated scenario, played back
```

## Where it runs, and who can reach it

- **On the server's host, in the server's process.** `npm run gate -- server up` starts the server with `--http
  127.0.0.1:8731`. The port comes from the configuration: `g.server({ …, dashboard: { port: 8731 } })`, or
  `dashboard: false` for none; absent means 8731.
- **Loopback only; ssh is the access control.** Nothing on the network reaches the port. `npm run gate -- dashboard`
  runs `ssh -N -L 127.0.0.1:8731:127.0.0.1:8731` to the server's host (as the client forwards the socket), waits until
  the port answers, prints the address and keeps the forward until Ctrl-C. Any number of people may look at once.
- **Read-only.** GET only: the page cannot cancel or submit anything (the CLI does that). The server answers only
  requests whose `Host` is a loopback name, so a web page of another site cannot read it by pointing its name at
  127.0.0.1. Every string of a request (task names, suite names, paths) is put on the page as text, never as HTML.
- **If the port is taken,** the server logs it and runs on without a dashboard.

## What the page shows

- **The bar:** running jobs, queued jobs, active requests, item lines a minute, and failing items of active requests
  (red). On the right, the window (15 min, 1 h, 6 h, 24 h) and the theme (auto, light, dark).
- **Hosts:** one lane per core, time running left to right, now at the right edge. A job is a rectangle on the cores
  it holds, from its start to its end (or now), labelled with its suite, architecture and items done. Plain jobs are
  grey; preemptible ones pale red; a timed job is ink with a `T`; a job with a failed item has a red outline and a cross;
  a stopped job (preempted, timed out, unneeded) a dashed outline; the selected job a red frame. A running job's
  progress is the rule along its bottom. A timed run's dashed band says how many cores the host keeps to beside it
  (`quietCores`). A shared host (bling) has a grey band under its lanes: the cores other work used, from its
  executor's load samples. The core labels give the CPU list of each core; a core beyond what the host may use now is
  red. "The lanes as a table" lists the running jobs as text.
- **Queue:** every job not yet running, by rank, with chips that say why it waits: `cores N` (not enough free),
  `data:…`, `timing` (a resource another job holds or no host has), `timing: quiet` (a timed run keeps the host
  quiet), `budget`, `slot`, `no host` (red: no host can run it now), and its rank, attempt, `memory`, `timed`.
- **Requests:** each with its event, task, requester, tree, age and verdict; its ledger (passed, known failures,
  failed, pending); a meter of items with an outcome; its configuration stamp (hash, files, `.local` files named).
  *Known failures* are failures in suites that allow them (`failuresAllowed`): the verdict judges those by count. An
  ended request's verdict is the one `wait` prints: judged by its suites' expectations, so a request with known
  failures can be PASS while the scheduler's per-item verdict says fail; the side sheet shows both.
- **The side sheet:** for a job, its family, variant, suite, host, cores and CPUs, items, times, attempt, preemptions
  and the requests it serves; for a request, its demands (strength, items, verdict so far, the suite's messages),
  its `explain` lines, the items that did not pass and those pending (200 each at most), and its configuration files.
- **What the scheduler noted:** its last notes (submissions, hosts joining, capacity changes, preemptions).
- **The scrubber** under the bar moves the page back through what the server keeps (two days). A past moment is the
  retained history sliced at that time: a job is queued, running or ended by its times; an item counts once the job
  that gave it ended. What is not kept per moment is marked: a waiting job shows the last reason recorded before it
  started, and a running job's progress is estimated from its times. `live` (or the right end) returns to the present.

## The API

All of it is GET, JSON or Server-Sent Events, on the same port:

| path | answer |
|---|---|
| `/api/state?window=15m\|1h\|6h\|24h&at=MS` | one snapshot of the window ending at `at` (default now) |
| `/api/requests/ID?at=MS` | one request in depth: `request`, `demands`, `explain`, `failed`, `pending`, `more`, `config`, `failures` |
| `/api/events?window=…` | `state` on connect and every 30 s; `job`, `request`, `host` (one entity, in the state's shape) when it changed, at most once a second; `tick` (clock, bar, counters, notes) |

A state is `{ schema: 'ctk-gate-dash/1', now, rate, at, window, live, since, server, bar, hosts, jobs, requests,
notes }` (`src/dash.ts`, `DashState`): `server` names it (`gated · uu`), its mode (`live`, `here`, `replay`), pid,
configuration, policy and counters; `hosts` their cores, capacity and why, executor, load, CPU lists and other work;
`jobs` those queued, running or ended in the window with their cores, times, items done and failed, reasons, rank,
outcome and requests; `requests` with their ledger counts and configuration stamp. `rate` is how fast the source's
clock runs (a replay's is its speed; the page moves its clock by it between events).

## How it is built

- `src/dash.ts`: the state (`dashState`, `requestDetail`) of a `DashSource` (a scheduler and what its driver adds) and
  the HTTP side (`serveDashboard`, `node:http` only). `src/remote.ts` emits its changes (`emit`, `watch`) and keeps
  what the lanes need after a job ends: the cores it held (saved with the snapshot) and each host's load from other
  work. The HTTP side diffs the entities that may have changed and sends only those.
- `dash/index.html` (the style: the tokens and widgets of the *Scheduling Verification* book's Kiln look, copied by
  hand), `dash/page.js` (drawing; the lanes on a canvas), `dash/model.js` (no DOM: the store, the lanes' layout, the
  chips; `test/dash.test.ts` imports it). No framework, no build step, no dependency.
- `sim/replay.ts`: a finished scenario sliced at a time that moves `--speed` times faster than the wall clock.

## Developing it

Without the cluster: `node sim/run.ts phase-4c --serve --port 8742 --speed 10 --start 46` and open the address it
prints (a page of the files as they are on disk when it started), or `npm run gate -- test --here --dashboard`. The
test is `node --test test/dash.test.ts`: the state of an in-process `Remote` with a fake executor, its events, the
model, the API's refusals, and a replay's slice.
