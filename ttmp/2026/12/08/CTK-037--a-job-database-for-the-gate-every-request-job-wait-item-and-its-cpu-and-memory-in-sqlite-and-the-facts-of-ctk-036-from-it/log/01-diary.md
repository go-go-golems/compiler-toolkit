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
