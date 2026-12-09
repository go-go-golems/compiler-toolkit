---
Title: Diary
Ticket: CTK-037
Status: active
Topics:
    - gate
    - timing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-08T16:20:27.755350606-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## 1. The request (2026-12-08, about 21:15 UTC)

Verbatim:

> could we add sqlite support to log every job and its stats and all that? make a new docmgr ticket, design doc, then
> implement. then use that to get proper numbers and insights to the facts brought up in the design doc.

"The design doc" is CTK-036's (`compiler-toolkit-wt/timing-design`, `ttmp/2026/12/08/CTK-036--…/design-doc/01-timed-runs-that-answer-fast-analysis-design-and-implementation-guide.md`).
It came after an assessment in which I had read the server's saved state on uu with two ad-hoc scripts and found:
the state keeps each job's queue, start and end times, cores and per-item `ms`, but not CPU time, peak memory, or the
history of why a job waited (`blocked` is overwritten); and that jobs on uu waited 9,138 minutes in all for about
1,900 minutes of running, with the host's allotted cores at 9.9 of 12 during the long waits, while item timings suggest
the allotted cores are often not used.

Setup: worktree `compiler-toolkit-wt/gate-db`, branch `ctk-037/gate-db` from origin/main 9f3b7f5;
`docmgr ticket create --ticket CTK-037 …`, then `docmgr doc add` for the design doc and this diary.

## 2. Before the design: the history copied

The server prunes requests and jobs two days after they end (`Remote.prune`, `Scheduler.prune(now, 2 days)`), with
their item lines. Its state began 2026-12-07 about 19:00 local, so the first jobs would go on 2026-12-09. Before
writing anything, I copied it on uu:

```text
ssh manuel@uu.local 'd=~/ctk-uu/gate-history/$(date -u +%Y%m%dT%H%MZ); mkdir -p $d; cp -a ~/ctk-uu/gated/state $d/state;
  cp -a ~/ctk-uu/gated/state.phase4-20261207 $d/…; cp -a ~/ctk-uu/gated/jobs $d/jobs; cp ~/ctk-uu/gated/server.log $d/'
303M	/home/manuel/ctk-uu/gate-history/20261208T2123Z
```

What I read first:
- `src/server.ts`, `src/remote.ts`: the driver, its `emit`, `save` and `prune`;
- `src/scheduler.ts`: `Job`, `RequestState`, `block()`, `snapshot()`, `prune()`;
- `src/hostd.ts` and `job.ts`: how jobs are spawned and how their ends travel.

Two facts shaped the design:
- `job.ts` runs from the tree under test (`join(tree, j.run.tool, 'agent.ts')`), so CPU measured there would only
  cover new trees. The executor (`hostd.ts`) is the deployed code, so it samples.
- The driver's `save()` already runs at most once a second after every change, so syncing the database from the
  scheduler's state there records every change without hooks in the scheduler.

`node:sqlite` works on the laptop (24.18.0) and on uu's node (`~/ctk-uu/opt/node-v24.18.0-linux-x64`, SQLite 3.53.1).
`node` is not on uu's non-interactive PATH (`bash: line 1: node: command not found`); the server runs that one.

The design is the design doc §1–8, committed before the code (06c57a4).

## 3. Implementation

- `src/db.ts`: schema and views, row builders, `Recorder`, `importState`, `query`, `snapshot`, and its own command
  line (`import`, `query`).
- `src/usage.ts`: the /proc sampler.
- Hooks: `src/remote.ts` (five points), `src/hostd.ts` (`measure()` every second, `usage` events, usage on the end and
  in `usage.json`), and `src/server.ts` (`--db`, `--no-db`, the `db` and `db-snapshot` ops).
- The command: `src/db-cli.ts` (`db`, `report`, `pull`, `schema`, `--file`); `src/client.ts` and `src/here.ts` gained
  `db` and `dbSnapshot`.

Failures on the way:
- `npx tsc` in the fresh worktree: "This is not the tsc command you are looking for". No node_modules yet; `npm ci`
  at the root fixed it.
- `src/db.ts(235,15): error TS1294: This syntax is not allowed when 'erasableSyntaxOnly' is enabled`: a constructor
  parameter property. Replaced by a `declare`d field.
- The first run of db.test.ts: the imported block history had two rows, not the one I expected. Carol's cancelled
  job had waited for cores too. The test was wrong; it now names both jobs.
- My design-doc edit for §9 did nothing the first time: `f=$T/design-doc/01-*.md` in an assignment does not expand
  the glob (`FileNotFoundError`). Done again with `f=$(ls …)`.

I changed the sampling interval from 2 s to 1 s while writing the hostd test. A job's agent usually exits before
hostd's 300-ms poll sees its end, so whatever ran after the last sample is lost, and 1 s halves that. The design doc
says so (§5.4).

Tests:
- `node --test test/db.test.ts`: 9 pass;
- the new remote.test.ts case (a real executor, twenty 120-ms busy loops): passes;
- `npm test` in tools/gate: `ℹ tests 226`, `ℹ pass 226`, `ℹ fail 0`.

Commit 15de0ae, pushed as `ctk-037/gate-db`.

## 4. The import and the analysis

```text
node tools/gate/src/db.ts import --db $H/gate.db --state $H/state.phase4-20261207 --state $H/state --jobs $H/jobs
…/state.phase4-20261207: server fd8d59, 1993 rows in 0.0 s
…/state: server 0cfb9f, 136855 rows in 1.3 s
```

`$H` is a local copy of the history (rsync of the state dirs and the jobs' small files: 90 MB).

There were only 88 requests. That is right: requests and jobs share one id sequence, so `r1457` does not mean 1,457
requests.

`node tools/gate/bin/gate.ts db report --file $H/gate.db` ran every report. Its first surprise:
- jobs waited 7,187 minutes for "cores" on uu;
- yet the hourly average of slots given out was 1.5–9.8 of 12.

`scripts/01-analysis.py` resolved it minute by minute. While jobs queued, uu was booked: 10 slots given for 259 of 375
minutes, with "(and 2 kept for test work)" in the waiting jobs' reasons, which is the headroom policy. The hourly
averages are low because the queues come in bursts.

The rest is design doc §9:
- CTK-036's placeholders, filled;
- the memory-heavy rule's measured cost;
- item time over own time at about 1 for most suites given 2 slots;
- preparation at 0.4 %;
- estimates off by 0.4–4.3×.

Correction to CTK-036: r1454's FAIL was the real GC-roots bug of CTK-032 (fixed in b9110ee there), not an expected
failure.

The output is `scripts/01-analysis.out.md`.

Next: the CPU questions need live recording, which needs the server redeployed from this branch: the user's decision.

## 5. Host CPU, and the deployment

The user's next question, verbatim:

> ok the cores were handed out but the actual cpu was apparently idle. do you record that as well? real core
> utilization?

Per job, yes: the executor's samples (once deployed). Per host, only the load average, which is not utilization. I
added /proc/stat sampling to the executor's 10-s load sample: busy hardware threads over all CPUs and over the gate's.
It went into the design doc first (§5.4b), then `usage.ts` (`parseCpuStat`, `cpuList`, `HostCpu`), `hostd.ts`, the
`host_samples` columns `busy`, `busy_gate`, `gate_cpus`, `slots`, and a report ("Slots given against CPUs busy, by
hour").

A flaw of my own on the way. The first full `npm test` failed in db.test.ts: `3 !== 2` job samples. The test took
`Date.now()` twice for what was meant to be one sample; under the full suite's load the two differed by a millisecond.
It now uses one timestamp. `npm test`: 227 of 227 pass. Commit 5374adc.

The user, mid-turn: "and yes you can deploy the server as many times as you want" (saved as a standing permission).

`status --all` showed no active request and `hosts` no running job. Then, from this worktree:

```text
npm run gate -- server down   -> stopped the server (pid 1138559); its state is in ~/ctk-uu/gated/state
npm run gate -- server up     -> gated: listening on … (pid 1492134, gate code 3cad86064d00)   2026-12-08T22:00:18Z
server.log: db: …/gate.db: imported the state of 0cfb9f (136019 rows)
            db: recording into /home/manuel/ctk-uu/gated/state/gate.db (735 ms to begin)
```

Then the older history, into the live file, with the deployed code and uu's node:

```text
node tools/gate/src/db.ts import --db ~/ctk-uu/gated/state/gate.db --state $H/state.phase4-20261207 --state $H/state \
  --jobs ~/ctk-uu/gated/jobs --jobs $H/jobs
  …/state.phase4-20261207: server fd8d59, 2019 rows in 0.0 s
  …/state: server 0cfb9f, 1941 rows in 1.5 s
```

Live recording works: a few minutes in, 63 job samples from 8 jobs, 10 host samples with `busy`, and 40 live block
changes. The dashboard tunnel answers 200 after the restart.

To get utilization numbers at once, I sent two `pr` gates that were due anyway:
- r1465, `ctk-032/eh` with the GC-roots fix;
- r1502, `ctk-037/gate-db`, now allowed because the server runs its code.

`scripts/02-utilization.py` (on a `db pull` copy) compares slots given with threads used per family and per host, and
the jobs' CPU with /proc/stat's. Its first 10 minutes: uu had 10 of 12 slots given and 28 % of its 24 gate threads
busy.

## 6. The first live numbers

- r1465 (`pr`, `ctk-032/eh` tree c8b5366508b8a798): PASS after 21:25: 5,989 items, 4,232 run, 1,757 already proven.
- r1502 (`pr`, `ctk-037/gate-db` tree 4e14d0a07dc181dd): PASS after 14:04: 5,957 items, 2,745 run, 3,212 already
  proven.

Then `npm run gate -- db pull …/live.db` (15.1 MiB) and `scripts/02-utilization.py`: 43 uu jobs, all sampled. uu's
jobs used 34 % of the threads they were given (138.6 of 413.7 thread-minutes). Every family was at 1.2–1.7 threads,
whether given 4 or 8. The host's /proc/stat agrees: 24–29 % of the gate threads busy against 62–83 % of slots given,
and the jobs account for 97 % of the busy time. Peak RSS is 2.4–3.3 GiB a real-world job. Written into the design doc
§9.6, with the two options (one slot for single-threaded suites, or parallel runners) left to a decision.

## 7. A recorder that wrote nothing while the gate was idle

The Claude session crashed after §6 (the user: "we crashed btw"). The server on uu kept running. Afterwards,
`db "SELECT count(*), max(at) FROM host_samples"` gave a newest sample 1,299 s old, while `hosts` said both executors
had sampled 8 s before. The cause was mine: the recorder queued items, CPU samples and load samples and wrote them only
in `sync()`, at the driver's save. The driver saves only after a pump, and a pump needs activity. After the last
request ended (about 22:22 UTC) the samples piled up in memory; a crash of the server would have lost them.

Fix: `Recorder.enqueue` arms a one-second timer at the first queued row, and `flush()` writes the queue in one
transaction. A save still drains it first, and `close()` flushes. The new test sends a load sample to an idle `Remote`
and waits for the row without calling `save()`. Against the previous db.ts it fails (`✖ … (6229 ms)`); with the fix it
passes. `npm test`: 228 of 228.

Redeployed at 22:46:08 UTC (pid 1535064, gate code dc0bfc2aadee) after `status --all` showed no active request. The
old server's shutdown save wrote the queued rows (`host_samples` 266 → 556), and 25 s after the start the newest sample
was 5 s old with the gate idle.

## 8. The final tree's gate, and the reports

The vault report's writer noticed that PR #36's description still said later commits change only `ttmp/`, which 2a22f06
had made false. Corrected the description and design doc §9.6, which had three errors:
- the family count: 34 on uu, not 37;
- the range of threads used: the gate's own tests used 1.89, outside the 1.2–1.7 given;
- the units: in cores, the slots given were in use at most 67 % of the time, so packing by use gains about 1.5×,
  not 3×.

§9.6 also gained the long real-world jobs' time outside their items (zstd's items sum to 6 % of its run).

- r1514 (`pr`, tree 47c8549cea3de84b): PASS after 4:03: 5,957 items, 2,745 run, 3,212 already proven.

The vault reports on PR #35 (0afdc9b) and PR #36 are in go-go-parc, committed and pushed.

## Codex's review of PR #36

The user: "Address code review comments and reply to them when done on https://github.com/go-go-golems/compiler-toolkit/pull/36".

Codex reviewed f9fbae2 and left three P2 findings.

1. **"Schedule a database flush when samples arrive"** (`src/remote.ts`). Load and usage events only queued their rows,
   and the queue was written at the next save. This was fixed after the reviewed commit, by 2a22f06 ("gate db: write
   queued rows within a second, not only at the next save"). `Recorder.enqueue` starts a one-second flush timer, and
   the test `db: an idle server writes what arrives within a second, with no save to carry it` covers it.
2. **"Stop enqueueing records after recording is disabled"** (`src/db.ts`). This was fixed by the same commit:
   `enqueue` returns at once when the writer is gone, and `close()`, which five failures in a row call, writes and
   empties the queue first. It had no test, so I added `db: a recorder that is not recording keeps nothing`. It
   covers a database that did not open (a directory) and a recorder after `close()`, and checks the queue stays
   empty.
3. **"Return no hourly rows when the requested window has no jobs"** (`src/db-cli.ts`). This was still there. The
   hour series of the `Given and used cores by hour` report began at
   `COALESCE((SELECT MIN(started_at) …), 0)`, so a window with no job produced every hour since 1970, joined with the
   old jobs. The seed is now taken only when a job started in the window. The report test asks for a window after its
   only job and expects `(none)`. Against the old query that assertion fails (`ℹ fail 1`); with the fix, 12 of 12 pass.

The gate's tests: 229 of 229.
