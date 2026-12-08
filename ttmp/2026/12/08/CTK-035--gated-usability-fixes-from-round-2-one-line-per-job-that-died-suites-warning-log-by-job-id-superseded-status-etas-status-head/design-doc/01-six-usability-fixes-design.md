---
Title: 'Six usability fixes: design'
Ticket: CTK-035
Status: active
Topics:
    - gate
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Six changes to gated's client and server from CTK-031's round 2: a job that dies before reporting is one line with its cause; --suites names the own tests it drops; log takes a job id; a superseded request is never a FAIL; ETAs from the scheduler run forward; status --head says what is proven about this tree."
LastUpdated: 2026-12-08T11:40:00-05:00
WhatFor: "The design the six CTK-035 commits implement: per item the evidence, the cause at file:line, the new output, the alternatives, the tests."
WhenToUse: "Before changing what gated prints about dead jobs, --suites, log, superseded requests, estimates, or status --head."
---

# Six usability fixes: design

## 1. What this is

CTK-031's round 2 had four agents use the gate for an hour each; a blind judge read what they did
(`compiler-toolkit-wt/eh-experiment/ttmp/2026/12/07/CTK-031--*/results/round-2/judge/findings.md`, and
`findings-F.md` … `findings-H.md`). Six of its findings, and the coordinator's own reading of the transcripts, became
this ticket. The user approved the list. Each section below gives the problem and its evidence, the cause at
`file:line` (on main at 0f28126), the new output and interface, the alternatives and why not, and the tests. Where the
build departs from this text, the section says so in an "As built" note.

Line numbers are of `tools/gate/` at 0f28126. "The client" is `src/cli.ts` (the agent's `npm run gate -- …`); "the
server" is `src/server.ts` over `src/remote.ts` (or `src/local.ts`) over `src/scheduler.ts`.

Three rules hold for every item:

- **Old servers and old trees still work.** A new client may talk to a server from before (the server on uu is
  restarted only when the coordinator says so), and a job runs the tree's own `job.ts`, which may be older than the
  server's. Every new field is optional, every new operation is asked for with a fallback, and the old text is what
  shows when the new data is absent.
- **One line per cause.** Where many items share a cause (one job, one outcome, one note), they print as one line with
  their count; real failures (`fail`, `flaky`) keep one line per item, since each is a finding of its own.
- **"about", rounded** for every time that is an estimate (§6).

## 2. A job that dies before reporting is one line with its cause

### 2.1 Problem and evidence

A job can end without an outcome for its items: its runner crashes at import, a type-check run as part of `npm test`
fails before the first test, the process is killed. Two shapes:

- **A listed suite** (the job contract: one line per item). F's r1150: `bench`'s runner crashed at once, on both hosts,
  and its 338 items each became `error bench @x64 clang/fib [j1160] (the runner reported no outcome for it)`. A failing
  `wait` lists 20 of them and `… and 323 more`; F's first `log` call had to filter them out
  (`log r1150 2>&1 | grep -v "^ error"`). The cause was one line in a log no output showed.
- **A suite run whole** (`test/<workspace>`: `npm test`, one coarse item). H's r1138 and r1195: the demand line read
  `FAIL test/apps/wasm @x64 … suite 0 (1 failed)`, with three more messages (`no record with key "checks-off" …; the
  records have keys: suite`, the same for `checks-on`, `suite: 1 failed (0 passed; no expectation)`). The cause (a type
  error, `WasmModule.tags` missing in apps/c) was in the log's tail; H made five `log` calls to find it.

### 2.2 Causes

- `src/scheduler.ts:751`, `Scheduler.unfinished`: a job that ran to its end (`kind: 'done'`) and left items without an
  outcome gives each the same note, `the runner reported no outcome for it`. The job's end (`JobEnd.error`) is not used
  on this path, and nothing reads the log.
- `src/remote.ts:289`: the end's `error` for a done job is `exit N` at best; nobody looks at the log for a line.
- `src/cli.ts:446`: a failing `wait` prints `ledgerLines(…, 20, …)`; `src/cli.ts:476-491` (`LEDGER_ORDER`,
  `ledgerLines`) print one line per item, failures (`fail`, `flaky`, `timeout`) before `error`, `not-run`, then
  `pending`, `deferred`, up to the limit. Verified: the order exists; the fold does not.
- `src/verdict.ts:81-82`, `judgeDemand`: a coarse line without `records` (the runner wrote none: job.ts:261-282 writes
  the line with `error` and no `records`) is summed as an item line, so the demand's records become one record with key
  `suite`, 0 passed, 1 failed: `suite 0 (1 failed)` and the three messages above.

### 2.3 Design

**The job finds its first error line.** `job.ts` already has `errorLine` (prepare.ts:10: the *last* error-looking line
of the log's last 40). For a crash the last such line is npm's epilogue (`npm error Lifecycle script "test" failed with
error:`), useless. A new `firstErrorLine(log, from)` in `prepare.ts` scans the runner's output (the log from the offset
it had when the runner started, so fetch output is left out; at most its first 1 MB) for the first line that looks like
an error: a TypeScript diagnostic (`error TS2741:`), an exception (`TypeError: …`, `Error [ERR_MODULE_NOT_FOUND]: …`),
`error:`, `FATAL ERROR`, `Segmentation fault`, `core dumped`, `out of memory`; the gate's `#gate ` lines and npm's own
`npm error`/`npm ERR!` lines skipped. It returns the line trimmed to 300 characters, or null. When the runner exited
non-zero, was killed, or (run whole) wrote no records, `end.json` gets `firstError: "<line>"` (new optional field of
`JobEndFile`/`EndFile`).

**The server carries it to the items.** `remote.ts` passes it on as `JobEnd.firstError` (new optional field), and the
done end's `error` says how the job ended: `exited 1`, `killed by SIGSEGV`. In `Scheduler.unfinished` (the 751 path)
each item left without an outcome gets

```
outcome: 'error'
note: 'did not report: exited 1: TypeError: Cannot read properties of undefined (reading 'tags')'
unreported: { how: 'exited 1', line: 'TypeError: Cannot read properties of undefined (reading 'tags')' }
```

(`ItemResult.unreported` and `LedgerLine.unreported`, new and optional; without a first line, `note: 'did not report:
exited 1'`; for a job that exited 0 without them, `how` is `exited 0`). The note is what `status` (render.ts, which
already groups failures by note), the dashboard and the ledger JSON show; `unreported` is what the client folds by.
A scheduler log line says it once per job: `j1160 bench @x64 ended without an outcome for 169 items: exited 1: …`.

**The client prints one line per job.** In `ledgerLines`:

- lines of the same demand and job that carry `unreported` fold into one line, in the form the coordinator asked for:

  ```
    bench @x64: did not report (169 items): exited 1: TypeError: Cannot read properties of undefined (reading 'tags')  [j1160] npm run gate -- log r1150 --job j1160
  ```

- a demand run whole whose one line has no records is the same case (judgeDemand marks it, below), and its ledger line
  is printed the same way, `(run whole)` for the count:

  ```
    test/apps/c @x64: did not report (run whole): exited 1: src/wasm.ts(41,7): error TS2741: Property 'tags' is missing in type …  [j1196] npm run gate -- log r1195 --job j1196
  ```

- other lines that are not failures (`error`, `not-run`, `pending`, `deferred`) and share demand, job, outcome and note
  fold into one line with their count and the first three items: `  not-run  bench @arm64  169 items (clang/fib,
  clang/sieve, clang/nbody, …)  (typecheck/tools/bench, which it runs after, did not pass)`;
- **the order is root causes first**: failures (`fail`, `flaky`, `timeout`) item by item, then the jobs that did not
  report, then other errors (a fetch that failed, no host, gave up), then `not-run` (the consequences: work that runs
  after a job that did not pass, a superseded request's items), then `pending`, `deferred`. The limit (20 at `wait`, 50
  at `ledger`) counts printed lines, not items.

"The verdict's summary" is read here as the ledger section a failing `wait` prints: it is the part that lists what did
not pass and what to read next. The demand lines above it keep the plan's order (they are a table, compared from run to
run); they change in what a dead job's line says:

**judgeDemand recognises a dead job.** `DemandVerdict` gets `unreported?: { items: number; whole: boolean; jobs: {
id; how; line? }[] }`:

- run whole: the one line has key `suite`, no `records`, and its suite reports records (not `report: 'exit'`, whose
  line always carries them). The demand is then judged as a job that wrote no records (`raw = null`), not as one record
  `suite 0 (1 failed)`; the judge's one message is `test/apps/c on uu: exited 1, and no records (<first error line>);
  expected test/apps/c/checks-off, test/apps/c/checks-on; log uu:~/ctk-uu/gated/jobs/…/log`;
- listed: items without a line, and a job that ran to its end (not stopped, lost, infra, setup) left them; `how` and
  `line` from that job's end (`DemandRecords.jobs` already carries `end.json`'s fields, so `firstError` comes with it).

`renderVerdict` prints such a demand's count column as `did not report (169 items): exited 1: TypeError: …` (run whole:
`did not report: exited 1: src/…: error TS2741: …`), never `suite 0 (1 failed)`.

**`log` folds too.** `logLines` prints a job's items that share outcome and error as one line when there are three or
more: `  169 items (clang/fib, clang/sieve, clang/nbody, …): error: did not report: exited 1: TypeError: …`, then the
log's tail as before.

### 2.4 New output, end to end (F's r1150, as it would print)

```
FAIL  test ctk-032/f (r1150) on tree … after 2:07: 787 items, 787 run, 0 shared, 0 already proven
…
FAIL  typecheck/tools/bench @x64       uu        ok 0 (1 failed)
      typecheck/tools/bench on uu: exited 2; log …
FAIL  bench @x64                       uu        did not report (169 items): exited 1: TypeError: …
      bench @x64 on uu: 169 of 169 items not run
ledger: 787 required items: 444 passed, 0 known failures (suites that allow them), 5 fail, 338 error; 0 recommended or diagnostic
  fail     spec/native @x64  v2/binary.wast#113  [j1155]
  …
  fail     typecheck/tools/bench @x64  typecheck/tools/bench  [j1158]
  bench @x64: did not report (169 items): exited 1: TypeError: …  [j1160] npm run gate -- log r1150 --job j1160
  bench @arm64: did not report (169 items): exited 1: TypeError: …  [j1161] npm run gate -- log r1150 --job j1161
  why they failed: npm run gate -- log r1150 (a job's log: --job J)
```

### 2.5 Alternatives

- **Read the log's tail on the server at the job's end** (the executor's `tail` op). Asynchronous, one more round trip
  per failed job, and the server's code would decide what an error line is for every tree; the job has the log on
  its disk and runs the tree's own code. Rejected.
- **The last error-looking line** (`errorLine`): for `npm test` it is npm's epilogue. Rejected; it stays for npm ci and
  fetches, where the last line is the useful one.
- **Fold by parsing the note text** (as the audit's `audit: ` prefix is matched in `view`): works, but a structured
  field costs one optional property and does not break when the wording changes. Rejected.
- **Turn a dead coarse job into `error` items** (drop its line so the 751 path takes it): the scheduler would then call
  a type error "could not run" (`incomplete`), not a failure of the code. Rejected: the outcome stays `fail`; only how
  it prints changes.
- **Sort the demand lines** (failures first): changes a table that is read from run to run; the ledger is where the
  ranking belongs. Not done.

### 2.6 Tests

- `scheduler.test.ts`: a job that ends `done` with no results, `error: 'exited 1'`, `firstError: 'TypeError: x'` gives
  every item `note: 'did not report: exited 1: TypeError: x'` and `unreported`, in the view's failures and the ledger.
- `cli.test.ts`: `ledgerLines` on 338 unreported lines of two jobs, five failures and twenty `not-run` lines prints
  failures first, then one line per dead job with its log command, then one `not-run` line; under the limit.
- `verdict.test.ts`: a run-whole line without records judges as "no records" with the job's first error line, and
  `renderVerdict` prints `did not report: exited 1: …`, never `suite 0 (1 failed)`.
- `remote.test.ts` (a real executor and job): a listed suite whose runner prints a TypeError and exits 1 before any line
  gives `end.json` a `firstError`, and each item the note with it.
- A unit test of `firstErrorLine`: npm's epilogue and the gate's header lines are skipped; a tsc line, an exception,
  none.

## 3. `--suites` names the changed workspaces' own tests it leaves out

### 3.1 Problem and evidence

G's four `test` requests all used `--suites` (r1213, r1217: only `spec/native-eh-g`, `spec/interp-eh-g`). The change
edited apps/wasm, so `test` takes `test/apps/wasm` (`.gate.d/90-events.ts`, `TEST_TAKES`, the `own` row); `--suites`
dropped it without a word. Its first run was checkpoint r1221, which failed on `test/rv32-legalize.test.ts:166`: about
eight minutes and two extra requests.

### 3.2 Cause

`src/plan.ts:172`: `const selected = only.length ? chosen.filter(x => kept(x.family)) : chosen;` keeps what `--suites`
matches and records nothing of what it removed. The notes at plan.ts:180 and plan.ts:333-334 cover a suite named but
not taken, and suites on request. (The review cites plan.ts:169; the filter is three lines further.)

### 3.3 Design

The planner remembers each pick's row (`Choice.when`: `own`, `reached`, `rest`). After `--suites` filters, the picks
it removed whose row is `own` (a workspace the change edits itself) are named in a note, by suite name, sorted:

```
--suites leaves out test/apps/wasm, test/packages/mid: the tests of what you changed; add them, or use --also
```

At most six names, then `and N more`. The note is in `Plan.notes`, so `plan` prints it after the demands and the event
commands print it with the plan's notes before they submit. It is a warning: the plan is submitted as asked. Suites
taken by `reached` and `rest` rows are not named (`--suites` is meant to narrow those).

### 3.4 Alternatives

- **Refuse** (exit 2) unless `--force`: the coordinator asked for a warning; an agent iterating on one suite has a
  reason to.
- **Keep the own tests whatever `--suites` says**: changes what `--suites` means ("only these suites of the plan",
  cli.md); `--also` exists for "these too".
- **Name every dropped demand** (the review's suggestion): at `test` the `reached` rows (type-checks, spec, bench) are
  what `--suites` is for; naming them all would make the note noise. Only `own` rows are the tests of what you changed.

### 3.5 Tests

`plan.test.ts`: a change to apps/wasm planned with `--suites spec/native` notes `--suites leaves out test/apps/wasm:
the tests of what you changed; …`; with `--suites spec/native,test/apps/wasm` or without `--suites` it does not; the
`reached` suites it drops are not named.

## 4. `log` takes a job id

### 4.1 Problem and evidence

G ran `npm run gate -- log j1226 | tail -135` and got `gate: no request j1226`; it took about 2.5 minutes to get to
`log r1221 --job j1225`. The ledger prints job ids (`[j1226]`), so a job id is what an agent has in hand.

### 4.2 Cause

`src/remote.ts:649` (`logOf`): `if (!r) throw new Error(\`no request ${id}\`)`; `src/cli.ts:551` takes the first
argument as a request id, whatever it looks like.

### 4.3 Design

- A new server operation `{"op":"job","id":"j1226","by":{requester,worktree}}` → `{"request":"r1221","requests":[…]}`:
  the requests that have outcomes from the job (its results name it). `request` is the one to show: the asker's own
  (by requester name, or sent from the same worktree), else the request the job was made for, else the latest. An
  unknown job: `no job j1226 (the server keeps jobs two days after their requests end)`. `Scheduler.requestsOf(job)`
  finds them.
- The client: `log ID` where ID is `j<digits>` asks `job`, then runs `log <request> --job <ID>` and prints first
  `j1226 is a job of r1221 (npm run gate -- log r1221 --job j1226)`. With `--job` as well: refused, `log: j1226 is a
  job id; give it alone, or a request id with --job`. A demand after it (`log j1226 spec/x@x64`) is passed on.
- An old server answers `unknown op job`; the client then says `gate: j1226 is a job id, and this server does not look
  jobs up: npm run gate -- log REQUEST --job j1226 (the ledger of the request names its jobs)`.

### 4.4 Alternatives

- **Resolve on the client** by listing every request and its ledger: one operation per request. Rejected.
- **Make `logOf` accept a job id**: the parts would carry the job's id where the request's belongs (`j1226 spec/x @x64
  …`), and the caller would not learn which request it was. A separate lookup is reusable and says which.

### 4.5 Tests

- `scheduler.test.ts`: `requestsOf` finds the request a job was made for and the one that shared it.
- `server.test.ts`: `job` answers the asker's own request first, the request it was made for otherwise; an unknown job
  is an error naming it.
- `cli.test.ts`: `logOptions(['j1226'])` keeps the id; with `--job` it is refused.

## 5. A superseded request is shown as superseded, never as FAIL

### 5.1 Problem and evidence

The coordinator's reading: a superseded checkpoint showed in `status` as `FAIL checkpoint … (rNNNN) 1 items run (by its
suites' expectations; the scheduler's item verdict is null)`, while `explain` said it ended superseded with 3,310
passed and 0 failed (G's r1174, superseded by r1221 after one item had run). Both are wrong: it did not fail, and 3,309
of its items never ran.

### 5.2 Causes

- `src/cli.ts:104-109` (`status`): every ended request is PASS or FAIL: `const word = v.state === 'done' && judged.ok ?
  'PASS' : 'FAIL'`, which replaces render's `SUPERSEDED` and adds the note about the item verdict (null, since a
  superseded request has none).
- `src/cli.ts:439-442` (`waitFor`): `pass ? 'PASS' : 'FAIL'`, then the demand lines (each `FAIL … N of M items not
  run`) and the ledger.
- `src/scheduler.ts:1179-1180` (`explain` on an ended request): `counted = total - pending - deferred`; a superseded
  request's `pending` is 0 (endRequest detached its items), so every item it never ran counts as passed (confirmed:
  a request of 3,315 items superseded before any ran gives `items: 3315 passed, 0 did not pass`).
- `src/scheduler.ts:1164` (`ledger`): an item without an outcome is `pending`, even when its request ended and it will
  never run.
- `src/render.ts:21`: the head is `SUPERSEDED` without saying by which request.

### 5.3 Design

- The scheduler remembers the successor: `RequestState.supersededBy` (set where `submit` supersedes, scheduler.ts:350)
  and `RequestView.supersededBy`. For a request superseded before this change, `view` finds it in the other requests'
  `supersedes`.
- `render` (status): head `SUPERSEDED by r1221 after 6.8 min  checkpoint ctk-032/g on T (r1174)`; a cancelled one
  `CANCELLED after …`; the counts line adds the items that never ran: `1 items run, 3309 not run (superseded)`. `status`
  replaces the head with PASS or FAIL only for a request that ended `done`.
- `wait` (and an event command that waited): for a superseded request,

  ```
  SUPERSEDED by r1221  checkpoint ctk-032/g (r1174) on tree … after 6:48: 3310 items, 1 run, 0 shared, 0 already proven, 3309 not run
    its verdict is r1221's: npm run gate -- wait r1221
  ```

  and, when an item failed before it ended, the ledger (failures are findings, whenever they came). A cancelled one:
  `CANCELLED  checkpoint … : …` with the same counts. No demand lines (they would each say `FAIL … not run`). The exit
  code stays 1: the request did not pass.
- `explain` on an ended request counts outcomes, not the absence of pending: `items: 1 passed, 0 did not pass, 3309 not
  run (it was superseded)`, and its first line names the successor: `r1174 was superseded by r1221: npm run gate --
  wait r1221`.
- `ledger`: an item of an ended (superseded, cancelled) request that has no outcome is `not-run`, noted `superseded by
  r1221` (or `cancelled`), not `pending`; §2's fold makes it one line per demand.

### 5.4 Alternatives

- **Exit 0 for a superseded request at `wait`**: the request proves nothing about its tree; an agent's loop that waits
  for it should not read success. Exit 1 with a word that is not FAIL.
- **Judge a superseded request by what ran**: what ran is a sample the scheduler chose for sharing, not the plan.

### 5.5 Tests

- `scheduler.test.ts`: after supersession, `view(old).supersededBy` is the new id; `explain(old)` counts no item it did
  not run as passed; `ledger(old)` has `not-run` items noted `superseded by rN`.
- `cli.test.ts`: the status line of a superseded request starts `SUPERSEDED by r…`, and no line says FAIL; the text
  `wait` prints for it (a pure function `verdictLines`, taken out of `waitFor` for this) is `SUPERSEDED by …` and
  `its verdict is r…'s`.

## 6. Expected durations: plan, the submission, wait, explain

### 6.1 Problem and evidence

Agents could not tell how long a request would take: F expected `test` to be cheap and it ran 787 items (finding 9);
H polled `explain` eight times and ran duplicate `wait`s on r1195 (finding 5). The planner prints core-minutes; nothing
prints a wall-clock estimate.

### 6.2 What there is

- Each demand carries the configuration's estimate: `fixedMs`, `perItemMs` (per listed item; the server scales it when
  it lists, remote.ts:528-530) and `cores`.
- The scheduler keeps `history` (scheduler.ts:120): per `family|variant|arch`, the observed time per item, an
  exponential average updated at each job's end (scheduler.ts:658-663); `estimate(j)` (scheduler.ts:443) uses it before
  the configured `perItemMs`.
- The scheduler is a state machine with no clock (scheduler.ts:3-11): a driver tells it the time and how jobs end. The
  simulator (`sim/`) already drives it with a virtual clock.

### 6.3 How the estimate is computed

**Run the scheduler forward on a copy of its state.** `Scheduler.forecast(id, now)`:

1. **Fork.** A new `Scheduler` with the same policy, the hosts as they are now (state, capacity, running jobs, exclusive
   resources held, drains), the active requests and every live job (queued, running, stopping), the requests those jobs name
   (dependents, `createdFor`), fair queueing's `vtime` and finish tags, `lastUrgent`, and the history. Evidence, the
   usage record and the log are not copied: no new request is submitted into the fork except the one being estimated
   (below), and an ended job's evidence changes nothing already planned.
2. **Run.** From `now`: `schedule(t)` starts what the real scheduler would start (rank, aging, fair queueing, the packer
   with its reservation and backfilling, headroom for urgent work, a timed run's quiet cores, preemption); the next time
   is the earliest of a running job's expected end and `nextWake(t)` (aging, budgets); at it, every job due ends `done`
   with every item passing, after `estimate(j)`. A job the fork's own preemption stops ends `stopped` with the share of
   its items its run time covers; the rest continue in a new job, as in the real scheduler. Repeat until the request has
   ended, or 20,000 steps, or two simulated days.
3. **Jobs already running** end at `startedAt + estimate(j)`; one past its estimate ends at `now` plus a tenth of its
   estimate (at least 10 s), and the forecast says so (`overrun`).
4. **Answer** `{ endsAt, remainingMs, measured, configured, overrun } | { blocked: why }`: `configured` names the demands
   with work left whose `family|variant|arch` has no history (their jobs run at the configured `perItemMs`); `blocked`
   when the request's jobs can start nowhere (every host of an architecture lost, a capacity of 0), with the reason the
   job gives (`explain`'s).

What it assumes, and says nowhere else: nothing new is submitted (a more urgent request arriving pushes it back),
every item passes (a failure ends nothing sooner unless the request stops at its first failure), hosts keep their
current capacity (bling's follows its load).

**A request not yet submitted** (`forecastSpec(spec, now)`): fork, `submit(spec)` into the fork (evidence is needed
here: the fork for a new spec copies the evidence too, so items already proven take no time, and a request it would
supersede ends), then as above.

**On idle hosts** (`plan`, no server): a fresh scheduler with the configuration's server hosts (or every host when
there is no server: `g.host` entries, their cores, `timing` and `exclusive`), nothing proven, no history:
`forecastSpec` of the plan's request. That is the configured estimate, said as such.

Why not a formula (work ahead ÷ cores + the longest job): ranks, fair queueing, reservations, headroom and the
widths of jobs on a 4-core host decide the order; a formula would be a second scheduler that disagrees with the first.
Forking costs the live state only (tens of requests and jobs, not the evidence), and the loop is a few hundred steps:
milliseconds, measured in the test.

### 6.4 Rounding and wording

`about(ms)`: under a minute is `under a minute`; up to 10 minutes, the nearest minute (`about 4 min`); up to an hour, the
nearest 5 minutes (`about 25 min`); beyond, the nearest quarter hour (`about 1 h 15 min`). The basis follows in
parentheses: `(measured times)`; `(configured times: no run of these suites measured yet)`; `(measured, and configured
for 2 of 9 demands not measured yet)`. When jobs have run past their estimates: `; some of its jobs have run past their
estimates`.

### 6.5 Where it is printed

- **`plan`**, on each request's line, after the core-minutes: `request 1: test worktree: 9 demands, 12 items, about 34
  core-minutes; expected about 4 min on idle hosts (configured times)`. Items before listing: an unlisted suite is one
  item whose time is the suite's whole estimate, so the duration is right before listing.
- **The submission**: the server's submit reply gets `eta: { remainingMs, measured, configured, overrun }` (after
  listing, with history, the queue as it is), and the client's line becomes `submitted r1150: test ctk-032/f: 787 items,
  expected about 5 min (measured times)`. An old server sends no `eta`: the line is as before.
- **`wait`'s progress line** (each minute): `[2:00] r1150: 444 of 787 items have an outcome; about 2 min more
  (measured times)`, from a new operation `{"op":"estimate","id":"r1150"}` → `{"eta":…}`; an old server: the line as
  before.
- **`explain`** on an active request, a last line: `expected to end in about 2 min (measured times), if nothing more
  urgent arrives`; or `no estimate: <why its jobs cannot start>`.
- **`status --head`** (§7) for a running request.

### 6.5a As built

- **The fork copies less than §6.3 says for a new spec**: of the evidence, only the keys of the spec's own demands
  (what `submit` reads), not the whole map. The requests' and jobs' mutable parts are copied (results, awaiting,
  dependents, `after`, hosts' running lists); the demands' specs and items arrays are shared, since nothing in the
  scheduler mutates them in place. Its audit draws from `Math.random`, never from the real scheduler's (seeded) one.
- **Jobs being stopped** when the fork is taken end at once, `stopped`, with the share of their items their run time
  covers (their continuation is queued as in the real scheduler).
- **"Blocked"** is decided by the run itself: nothing running for 50 steps in a row (the clock alone, aging or a
  drained host's return, may still start something), no next event, or more than seven simulated days; the reason is
  the first queued job's `blocked` text.
- **The idle estimate's hosts have the data** the request needs (`data:` needs): the configuration does not declare
  what data a host has (the server learns it by asking), and without it every such demand would be unrunnable at once.
- **The submission's estimate is computed by the server** (`Server.expected`, for any backend) and by `--here`'s client,
  not inside `remote.ts`; the reply also carries the item count once listed (`items`).
- **`explain`'s line** goes after the jobs' lines and before `nothing blocked: …` (which stays last, as CTK-033 C7 has
  it).
- Measured: three hundred queued requests on uu and bling forecast in 98 ms (`CTK_TIMES=1 node --test
  --test-name-pattern="few hundred" test/scheduler.test.ts`).

### 6.6 Alternatives

- **Remaining core-minutes ÷ the hosts' cores**: ignores the queue, ranks, arm64 vs x64, and a 4-core host's packing;
  disagrees with `explain`.
- **Estimate inside every `view`** (so status always has it): views are built for the dashboard, many times a second.
  On demand only.
- **History per demand of the request's own earlier runs**: the scheduler's history is per family, variant and
  architecture across trees already, the right granularity for "how long does spec/native @arm64 take".

### 6.7 Tests

- `scheduler.test.ts`: on an idle host, a request of two demands forecasts to the sum the packer gives (the two run
  side by side when they fit, one after the other when not); a request queued behind another forecasts later by that
  one's remaining time; with history, the forecast uses it and `configured` is empty, without, it names the demand; a
  demand no host can run is `blocked`; the fork leaves the real scheduler untouched (snapshot equal before and after);
  a few hundred live jobs forecast in under 200 ms.
- `cli.test.ts`: `about()` at its boundaries; the progress line's text.
- `plan.test.ts`: `render` of a plan prints `expected about … on idle hosts (configured times)`.
- `server.test.ts`: `submit` replies with `eta`, `estimate` answers for an active request.

## 7. `status --head`: what is proven about this tree

### 7.1 Problem

An agent should check its evidence before it says "done". F and H ended their sessions without a checkpoint of what
they delivered (finding 2); nothing answers "what has the gate said about the tree I am about to hand over?" in one
command. `status` lists requests by requester and worktree, not by tree.

### 7.2 Design: the output first

```
$ npm run gate -- status --head
tree 77a9965f1112abcd: HEAD 3c5034f with changes, on ctk-035/gate-usability
  test        PASS        r1162  after 4:18, 787 items; 12 min ago
  test        FAIL        r1150  after 2:07, 787 items; 20 min ago: typecheck/tools/bench @x64, bench @x64, bench @arm64
  test        PASS        r1217  after 0:41, 15 items; 25 min ago (--suites spec/native-eh-g: not the event's whole plan)
  checkpoint  SUPERSEDED  r1174  by r1221; 18 min ago: 1 of 3310 items run
  checkpoint  RUNNING     r1263  1200 of 1351 items have an outcome; about 2 min more (measured times)
proven on this tree: test (r1162)
missing: no passing checkpoint on this tree (r1263 is running: npm run gate -- wait r1263)
```

- **The tree** is the one an event command would submit now: `treeInfo` of the worktree (HEAD plus its uncommitted and
  untracked files), so "HEAD (or the working tree, if dirty)" is one hash. The first line says which.
- **Which requests**: every request on this tree, anyone's (evidence is evidence), and this worktree's requests on a
  tree that differs from it only in the configuration's inert directories (`ttmp/`: no suite reads them), marked
  `(its tree differs only in ttmp/)`. An agent writes its diary after a checkpoint; that must not make the checkpoint
  vanish. The client compares trees with `git diff --name-only <its tree> <this tree>` (both tree objects are in the
  local repository when they were submitted from it); a tree it cannot compare is not listed.
- **Each request**: its event, its word as `status` judges it (PASS, FAIL, SUPERSEDED, CANCELLED, RUNNING), its id, how
  long it took and its items, how long ago it ended, and for a FAIL its failing demands (three, then `and N more`); a
  running one its progress and estimate (§6). Another requester's request names it: `(sent by coordinator)`. Sorted by
  event (test, checkpoint, pr, integrate, the rest), newest first within an event.
- **Narrowed requests**: a request sent with `--suites` ran part of the event's plan. The client records the selection
  in the request (`RequestSpec.selection: { suites?, also? }`, new and optional) and `status --head` marks it `(--suites
  …: not the event's whole plan)`; it does not count as proof of its event. `--also` adds and narrows nothing: it counts.
- **`proven on this tree:`** each event with a passing whole-plan request (its newest). **`missing:`** the next event up
  the ladder test → checkpoint → pr above the highest one proven: `no passing test on this tree (npm run gate -- test
  --base REV)`; `no passing checkpoint on this tree`; at a checkpoint, `nothing an agent sends: a checkpoint passed on
  this tree (r1263); pr is the coordinator's`; at a pr, `nothing: pr passed on this tree (r1300)`. A running request of
  that event is named with its `wait` command.
- Nothing on this tree: `  no request ran this tree (the server keeps requests two days after they end)`, then
  `missing: no passing test on this tree …`.
- It takes no ids (`status --head r1`: `status: --head takes no request ids`), and `--all` means nothing with it
  (refused the same way). Exit 0, as every reporting command.

### 7.3 Interface

- `RequestFilter` gains `tree?: string` (requests on this tree, all of them, not the last ten) and `every?: boolean`
  (with `requester`/`worktree`: all ended ones, not the last ten). `listRequests` applies them. An old server ignores
  them and returns the usual list; the client filters by tree anyway, so the answer is a subset, never wrong.
- `RequestSpec.selection` and `RequestView.selection`: what `--suites` and `--also` asked for.

### 7.3a As built

- **The example's order**: §7.2 lists the superseded checkpoint r1174 above the running r1263, against its own rule
  (newest first within an event). The rule is kept: `test/cli.test.ts` checks the example with r1263 first.
- **`headLines(tree, entries, now)`** takes entries (`{ v, judged?, eta?, differs?, mine }`) rather than views and
  verdicts side by side, so a test gives each request its verdict, estimate, inert difference and sender in one place.
- **The refusal** covers both: `status: --head takes no request ids and no --all: it lists the requests on this tree,
  whoever sent them` (exit 2).
- **`missing:` names a command** for test and checkpoint alike when nothing of that event runs: `(npm run gate --
  checkpoint --base REV)`.
- **Inert-only trees are compared** with `git diff --name-only -z <their tree> <this tree>`; the configuration's
  inert list empty or git failing (a tree the repository lacks) means "not listed".
- The help (`bin/gate.ts`) gains a `status --head` line.
- **The ladder is the configuration's** (commit 2e82407, after the first push). The user guide's toy repository
  declares only `test` and `pr`, and `missing:` told it to send a `checkpoint`. The ladder is now the events among
  test, checkpoint and pr that the configuration declares. `missing:` names the next one with its `sentBy` instead of
  this repository's wording: `no passing pr on this tree (npm run gate -- pr; sent by the coordinator)`, not `nothing an
  agent sends: …; pr is the coordinator's`. `proven on this tree:` lists every event with a passing request, not only
  the ladder's.
- **A request counts only under this checkout's configuration** (PR #34 review). The gap: a worktree's `.local` scripts
  usually link into its ticket under `ttmp/`. They are part of the configuration, so they enter every fingerprint.
  Editing one after a checkpoint changes the tree only in `ttmp/`, yet the checkpoint no longer proves the tree, and
  the inert-only rule would still count it.
  - **The rule:** a listed request is counted as proof only when the configuration it was planned with (its
    `RequestSpec.config.hash`, the hash of every loaded file with its name, whether `.local`, and its content;
    `RequestView.config`) equals this checkout's `config.hash`.
  - **Exact-tree matches too.** `.local` links are git-ignored, so linking, unlinking or re-pointing one leaves the tree
    hash as it was, and a link's target may be outside the tree. An exact tree match is therefore no more proof of the
    same configuration than an inert-only one.
  - A request whose configuration differs is still listed, with the note `its configuration differs: config X, this
    checkout's Y`. One without a recorded configuration (from a client older than its stamp) gets `its configuration is
    not recorded`. Neither proves anything.
  - **Why this rule and not a narrower one.** The fingerprint of a demand covers its suite's definition, the inputs and
    the toolchain. The configuration hash is coarser: a `.local` file that touches one suite changes it for every
    request. That costs at most a re-run after a configuration edit, and it never counts a request whose suites were
    defined differently. A per-suite comparison would need each request's resolved suites matched against the
    checkout's, which the records carry but `status --head` does not need for its question.
  - Tests: `test/toy.test.ts`. A checkpoint planned with a `.local` script linked from `ttmp/` is counted. After the
    script is edited, `status --head` lists the checkpoint with both notes and counts nothing. The existing toy test's
    requests now carry the toy's configuration stamp, as a client's do.

### 7.4 Alternatives

- **Exact tree only**: every diary edit after a checkpoint would make the agent's evidence disappear, and the "missing"
  line would push it to re-run a checkpoint for a Markdown file in `ttmp/`. Inert directories are already the
  configuration's statement that nothing reads them.
- **Evidence item by item** (are this tree's demands' fingerprints proven?): more precise, but it needs the plan, the
  toolchains and the server's evidence map for every suite; the question an agent asks is "did my checkpoint pass on
  this", which is about requests.
- **Exit 1 when something is missing**: `status` is a reporting command (exit 0); the line is the answer.

### 7.5 Tests

- `cli.test.ts`: the text of `status --head` (a pure function `headLines(tree, views, judged)`) for: nothing; a passing
  test and a running checkpoint; a passing checkpoint; a narrowed passing test (not proven); a superseded checkpoint;
  another requester's pr.
- `toy.test.ts`: against a server on a socket with requests on the toy's tree (one exact, one differing only in `ttmp/`,
  one on another tree), `status --head` lists the first two and not the third.
- `server.test.ts`: `requests({ tree })` returns every request on it, more than ten.

## 7b. A seventh item, added by the coordinator: the flaky preemption test

### 7b.1 Problem and evidence

GitHub CI run 48110414908 (a docs-only branch) failed `test/remote.test.ts` "remote: a preempted job keeps what it
finished; the rest runs in a new job" with `AssertionError: the slow suite ran in 1 jobs` (remote.test.ts:135). It
passed on main's CI before: it depends on timing.

### 7b.2 Cause

The test submitted the preemptible `pr` job (20 items of 400 ms), slept a fixed 1.5 s, then submitted the `test` that
preempts it after `preempt.afterMs` (2 s) of waiting. The scheduler counts the job running as soon as it starts it, but
its process exists only once the job's agent has started and written `status.json` (job.ts:166), which is where the
executor reads the pid it signals (hostd.ts:250, `kill`). A stop asked before then signals nothing; the executor's
SIGKILL follows 10 s later (`killAt`). Where an agent takes long to start, the preemption came before the process
existed and the job ran all its items before the SIGKILL: one job, no continuation. Reproduced here with a wrapper
for the executor's `node` that sleeps 4 s before a job agent (`--job`) and not before a lister: the unchanged test
fails with exactly that message; the probe shows the job `stopping` from 4.0 s to 12.5 s and then `done` with 20 of 20
items.

### 7b.3 Fix

Wait for the condition the sleep stood for, not a time: the `slow` job is running and has sent at least one item line
and not all twenty (its lines file under the Remote's state; the scheduler counts items only when a job ends). Then
its agent is up, and it has at least 19 × 400 ms left against the test's 2 s wait. A shared helper,
`until(what, ok, state, ms = 60 s)` in `test/sched-helpers.ts`, fails with what it waited for and what it saw (the
jobs, their states and line counts, the host). The same pattern elsewhere: in `remote.test.ts`, the lost-host test (a
sleep before dropping the executor, and one before asserting the host is lost) and the toolchain test (a sleep for the
hello); in `local.test.ts`, the superseded-process test (a sleep for the job to run, one for it to end). Two sleeps
stay, because no slow machine can make them fail: `lock.test.ts` checks that a waiter is still waiting after 60 ms,
and `dash.test.ts` sleeps 30 ms only so that two clock readings differ.

### 7b.4 Not fixed here

The executor's late stop is a behaviour of `hostd.ts`, not only of the test: a job stopped (preempted, cancelled,
superseded) while its agent starts runs on for up to 10 s and is then killed with SIGKILL. A fix would keep the stop
and deliver it once `status.json` appears (or have `job.ts` check a stop marker after writing it). It is outside this
item's scope and is reported to the coordinator.

*(Note, later: the coordinator asked for the fix; it is §7c, commit b3ce163.)*

## 7c. An eighth item: a stop asked while a job starts is delivered

### 7c.1 Problem and evidence

§7b.4: the executor stops a job by signalling the process group of the pid in the job's `status.json`
(`hostd.ts` `kill`, `pidOf`). The job's agent writes that file only once node has loaded it (`job.ts` `runJob`). A
stop that comes earlier (a preemption, a cancel, a superseded request) signals nothing; the executor's SIGKILL follows
10 s later (`killAt`). Meanwhile the job runs, and may finish: a preempted job then holds its cores for up to 10 s
more, and a cancelled one spends them. §7b.2's reproduction showed it: with an agent that starts 4 s late, the
preemption at 4.0 s did nothing and the job ended `done` with all 20 items at 12.5 s.

A second, smaller window is in `job.ts`. It writes `status.json` before it installs its SIGTERM handler, so a SIGTERM
between the two kills node by the signal's default action, with no `end.json`. The executor then records `the job's
agent … died without an end` (infra), not `stopped`.

### 7c.2 Design

The request to stop is kept where both sides look, the job's directory, and is checked by each side after the other
side's write:

- **The executor** (`hostd.ts` `kill`, SIGTERM): it writes `DIR/stop` first, then reads the pid and signals it if it
  is known. A job without a pid yet keeps its stop in the file. `poll` (every 300 ms) delivers a pending stop as soon
  as the pid appears: a tracked job whose `stop` exists and that has not been signalled is signalled once
  (`Tracked.stopSent`). This also covers a tree whose own `job.ts` predates the marker, since jobs run the tree's copy
  of `job.ts`.
- **The agent** (`job.ts` `runJob`): it installs its SIGTERM, SIGINT and SIGHUP handlers before it writes
  `status.json`. After writing it, it reads `DIR/stop`, and a stop found there is the same as a SIGTERM: it ends at
  once with `stopped`, before it prepares the tree or runs anything.
- **Why it cannot be missed:** each side writes, then reads the other side's file. If the executor reads no pid, its
  marker was written before the agent wrote `status.json`, so the agent sees the marker. If the agent sees no marker,
  `status.json` was written before the executor read it, so the executor signals a process whose handler is in place.
  `poll` covers the executor's side when its read came too early.
- The SIGKILL escalation is unchanged: 10 s after the stop is asked, if the job has not ended.

### 7c.3 Interface

- New file in a job's directory: `stop`, which holds `{"at": ISO time, "signal": "SIGTERM"}`. Its presence is what
  counts. `job.ts`'s header documents it beside `status.json`.
- No change to the link, the scheduler or the end file: a job stopped this way ends `stopped`, exactly like one
  signalled while it runs.

### 7c.3a Known limit: trees whose `job.ts` predates the stop file

Jobs run the tree's own `job.ts`. One from before this change (`git show 0f28126:tools/gate/job.ts`, lines 163–172):
- it writes `status.json` (line 163);
- then synchronously writes its registration (`new Registration`, one `mkdirSync` and one `writeFileSync`);
- only then installs its SIGTERM handler (line 169).

The executor's `poll` sends a pending stop as soon as `status.json` appears. If that SIGTERM lands inside this window,
Node has no handler yet, the signal's default action ends the agent with no `end.json`, and the executor records `the
job's agent (pid …) died without an end`.
- **How the job ends:** `infra`, not `stopped`. The scheduler retries its unfinished items elsewhere (`unfinished`,
  the lost/infra branch) and counts one infrastructure failure against the host (`infraStreak`).
- **How likely:** the window is a few synchronous file operations, and `poll` looks every 300 ms, so it is rare.
- **No worse than before:** without the fix, such a stop waited for the SIGKILL 10 s later, which ends the same way
  (`died without an end`) unless the job had finished first.

No fix is needed in the executor: trees with this change install their handlers before they write `status.json`.

### 7c.4 Alternatives

- **Send the signal again until a pid appears, without a file:** this only covers the executor's side, and it is
  lost if the executor restarts.
- **Have the agent write the pid sooner, or the executor record the spawned pid:** the executor spawns the agent
  detached and the agent's own pid is the group, so `child.pid` is known at spawn time. But the agent's handlers still
  are not in place at that point, and a signal then kills it with no end. The marker gives a clean `stopped` end.
- **Lower the SIGKILL delay:** this kills a job that is stopping cleanly.

### 7c.5 Test

`test/remote.test.ts`, "a job stopped while its agent starts ends stopped at once, not after the SIGKILL". The
executor's `node` is a wrapper that starts job agents 2 s late (listing is not delayed). The test cancels the request
as soon as its job is started. The job's `end.json` must say `stopped`, come within 6 s of the cancel, and have no
item lines. Without the fix, the end comes after 10 s (the SIGKILL, an infra end) or never says `stopped`.

## 7d. A ninth item: the tree hash could miss a same-size edit (git's racily clean entries)

This is a correctness fix for fingerprints. The bug predates this PR; the new `status --head` toy test exposed it.

### 7d.1 Problem and evidence

- CI (GitHub run 48125799418, git 2.56.1): `not ok 204 - toy: status --head lists the requests on this tree …`, at
  `test/toy.test.ts:608`, `assert.equal(new Set([before, elsewhere, now]).size, 3)`: `2 !== 3`. The only difference
  between `before` and `elsewhere` is a same-size edit of `a/src/answer.txt` (`42\n` to `43\n`), and `treeInfo` gave
  both the same hash. The test passes on this machine (git 2.43.0).
- What a missed edit costs: the tree hash names a tree without the edit.
  - Fingerprints are computed from that tree (`treeIndex`, `inputs.ts`), so evidence of the unedited tree is reused for
    the edited one.
  - The upload skips a tree whose directory is already complete on the host, so the host runs the old files.
  - The edit is then never checked, and a request reports a pass for a tree nobody ran.

### 7d.2 Cause

- `treeInfo` (`cache.ts`) copies the worktree's index (`copyFileSync`) and runs `git add -A` and `git write-tree` on the
  copy (`GIT_INDEX_FILE`). Starting from the real index lets git skip files whose stat data is unchanged.
- **git's racily clean check.** git trusts an entry's recorded stat data (mtime, ctime, size, inode) only for an entry
  older than the index file itself. An entry whose file time is not older than the index file's modification time may
  have been changed in the same timestamp tick after git recorded it. git compares such an entry by content
  (git's `Documentation/technical/racy-git.txt`; `is_racy_timestamp` in `read-cache.c`).
- **What the copy breaks.** `copyFileSync` gives the copy the time of the copy, later than every entry, so git treats no
  entry as racy. An edit that keeps the size and falls in the tick in which git recorded the file leaves the stat data
  equal, and passes as unchanged. Linux file times come from a coarse clock (a few ms), and are compared to the second
  by a git that ignores sub-second times.
- **Verified** (§7d.4):
  - A committed file and the index are given the same mtime, and the file then gets a same-size edit that keeps that
    mtime.
  - `git diff-files` on the real index lists the file, so git's racy check catches it there.
  - `treeInfo` before the fix returned the unedited tree's hash.
- **Not established:** the exact timing in CI. This machine's git 2.43.0 compares nanoseconds: a change of mtime by
  0.3 s within the same second is seen. The CI job runs git 2.56.1. Whatever the resolution, the copy's later time
  disables the check that would catch the edit.
- **Other copies:** no other index copy in the repository (`GIT_INDEX_FILE` and `--git-path index` appear only in
  `treeInfo`).

### 7d.3 Fix

The copy gets the real index's modification time, rounded down to the whole second (`statSync` of the real index
before the copy, `utimesSync` on the copy after it).
- **Why rounded down.** An earlier index time makes more entries racy, never fewer. Every entry git would re-read
  against the real index, it re-reads against the copy.
- **Why to the second.** A whole second is exact in a JavaScript number, so the time cannot round up past the real
  one. A git that compares whole seconds then sees exactly the real index's time.
- **The cost:** files recorded within the same second before the index was written are compared by content. That is a
  few files at most.
- **Order:** the stat comes before the copy. If another git process rewrites the index in between, the copy holds the
  newer entries under an older time, which again only makes more entries racy.

### 7d.4 Test

`test/cache.test.ts`, "tree hash: a same-size edit in the index's own tick is seen". It is deterministic and needs no
timing:
- The repository sets `core.trustctime false`: ctime cannot be set by a test, and this leaves mtime and size, which the
  test places.
- The file's mtime and the index's are both set to the same whole second T (`utimesSync`).
- The file is then edited to the same size, and its mtime is put back to T.
- The real index sees the edit (`git diff-files --name-only` lists it), and `treeInfo` must give the hash of the edited
  tree. The expected hash comes from an index built from nothing, which has no stat data to trust.
- Without the fix it returns the unedited tree's hash.

## 7e. A tenth item: an event is proven only when every request of its submission passed

### 7e.1 Problem and evidence

Review comment 4845376918 on PR #34 (`src/cli.ts:543`):
- `plan()` (`src/plan.ts`) makes one request for the event, and one `campaign` request for each campaign the change
  reaches. For `pr` that is once, when the change reaches the campaign's workspaces: Csmith for a change to the C
  front end.
- `submitPlanned` submits them all and `waitFor` waits for every one. The command passes only when each ended `done`
  and its verdict passed.
- `status --head` (§7) judged each request on its own and counted the event's request alone. A passing `pr` request
  gave `missing: nothing` while its campaign was still running or had failed. The handover check then reported
  completion where the command it stands for would not pass.

Verified by reading the code:
- `plan.ts` 232–255 pushes the campaign requests (event `campaign`, task `TASK/NAME`) after the event's request.
- `cli.ts` `submitPlanned` submits each and calls `waitFor(c, ids)`, and `waitFor` returns 1 unless every request is
  `done` and passed.
- `headLines` grouped by `v.event` only.

### 7e.2 Design

- **The client records each request's submission.** `submitPlanned` sends the requests of one command in order, each
  with `submission: { event, size, first? }`:
  - `event`: the command's event (`pr` on its campaign requests too);
  - `size`: how many requests the command sent;
  - `first`: the id of the command's first request, absent on the first itself.
- **Why not a random id or a server-made group:** the first request's id is the server's own name for the
  submission. `size` lets a reader see a submission that is incomplete in its listing: a request the server no longer
  keeps, or one whose submission failed. A missing member never proves anything.
- **`status --head` groups by submission.** A request's group is its `submission.first`, or its own id. The group
  proves its `submission.event` when it has all `size` members and every member counts: `done`, judged passing, its
  event's whole plan, and this checkout's configuration (§7.3a).
- **A campaign sent with a `pr` proves the `pr`, not `campaign`.** `gate campaign` runs every campaign, a `pr` only
  those its change reaches.
- **What it prints:**
  - The event's own request lists the others: `(with campaign r3)`, `(with campaign r3: running)`, `(with campaign r3:
    failed)`, or the request's state when it was superseded or cancelled.
  - A member lists the request it was sent with: `(sent with pr r2)`.
  - A first request whose event is not the submission's says `(sent as pr)`. That is a `pr` whose own request had
    nothing to run, so that only its campaign was submitted.
  - `proven on this tree:` names the group's requests: `pr (r2, r3)`. `missing: nothing: pr passed on this tree (r2,
    r3)`.
  - `missing:` for the next event looks at that event's newest submission. Requests still running: `r3 is running: npm
    run gate -- wait r3`. Failed ones: `campaign r3 failed: fuzz @x64; npm run gate -- pr`.
  - An incomplete submission: `(N of its requests not found)` on its first request's line.
- **Requests without a submission record** (sent by a client from before this change) count alone, as before, only
  for an event whose configuration plans no campaigns (`campaigns: 'none'`). Otherwise they are listed with `(its
  submission is not recorded: its campaigns are not known)` and prove nothing. The server keeps requests two days.

### 7e.3 Interface

- `RequestSpec.submission?: { event: EventClass; size: number; first?: string }`, set by the client.
  `RequestView.submission` carries it. Neither the scheduler nor the executor reads it.
- `cli.ts` `submitAll(c, event, requests, each)` submits one command's requests in order and stamps each. It is
  exported for its test.
- `HeadEntry.submissionNote` is set by `headStatus` for a request without a record whose event plans campaigns.
  `headLines` groups the entries.

### 7e.4 Alternatives

- **Match campaigns to their pr by task (`TASK/NAME`), requester and tree:** the same task is sent again and again, and
  telling one submission from the next would rest on submission times. This is a guess where the client knows the
  answer.
- **Make the campaign part of the pr request** (its demands in the same request): the campaign would share the
  request's budget, deadline and preemption. `plan.ts` keeps it apart on purpose ("it is not a verdict's wait"), and
  `wait` reports it on its own.
- **Count legacy requests alone, as before:** this keeps the gap the review found for two days. Not counting is the
  sound choice, and its note says why.

### 7e.5 Tests

- `test/toy.test.ts`: a `pr` submission (the pr request, and a campaign request whose job holds until the test lets it
  go) sent to a toy server as the client sends them.
  - While the campaign runs: `missing:` names it as running, and nothing claims the pr.
  - After it fails: `missing:` says `campaign rN failed: …`.
  - Without the fix, the first `status --head` already prints `missing: nothing: pr passed on this tree`.
- `test/cli.test.ts`:
  - `headLines` with a submission of two whose second passes: `pr (r2, r3)`, `missing: nothing`;
  - an incomplete submission proves nothing;
  - `submitAll` stamps `event`, `size` and `first` (a fake client).

## 8. Order of work and commits

One commit per item, items 1 to 6 in order (§2 to §7), each with its test (checked to fail with the fix reverted), its `docs/cli.md` change, and its diary step. `docs/user-guide.md` is another branch's
(CTK-034): what it should say about each item is listed in the diary's last step for the coordinator.
