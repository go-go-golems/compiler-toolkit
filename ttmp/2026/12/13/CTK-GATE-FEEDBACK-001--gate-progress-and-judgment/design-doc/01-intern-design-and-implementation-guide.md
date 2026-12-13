---
Title: Gate progress and judgment — intern design and implementation guide
Ticket: CTK-GATE-FEEDBACK-001
Status: active
Topics:
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://tools/gate/src/cli.ts
      Note: Render progress and deduplicate warnings
    - Path: repo://tools/gate/src/db.ts
      Note: Persist the submitted decision
    - Path: repo://tools/gate/src/evidence.ts
      Note: Join observations to demand membership
    - Path: repo://tools/gate/test/db.test.ts
      Note: Check live and historical results
ExternalSources: []
Summary: Distinguish live reports, settled findings and the historical submitted verdict.
LastUpdated: 2026-12-13T17:37:51.51364176-05:00
WhatFor: Implementation and review in tools/gate.
WhenToUse: Use this when reading a progress line, changing the evaluator or querying gate.db.
---

# Gate feedback — what is running, what counts, and when to act

CTK-GATE-FEEDBACK-001 · Implementation guide for the second change

## 1. First day on the project

Imagine waiting for the gate after editing the compiler workbench. Every minute the client reports how many items have an outcome. That is useful for coverage. It says little about which files are executing or which failure deserves your attention. This ticket makes those distinctions explicit without changing test requirements.

Start with CTK-GATE-CORE-001. Its plan describes obligations, its scheduler delivers results, and a record assembler supplies the existing evaluator. This ticket builds three consumers of those concepts. A live view describes work in progress. An advisory tells an engineer about an already settled failure while other work continues. A historical record preserves the submitted suite judgment beside the scheduler's item verdict.

The supported domain is the current gate's remote requests and the in-process `--here` path, with current suite definitions, scheduler demand state, host records and optional SQLite recording. The event is already selected and the executor may split, stop, retry or share work. The input to evaluation is the request's accepted evidence. Treat host lines received before enforcement finishes as provisional. The design needs no legacy transport or alternate evaluator.

## 2. Read the evidence that motivated the change

The prior CTK-GATE-TRACE-001 study examined five Claude Code and Codex sessions and 172 requests on uu. Its source CSVs and scripts are available in the original checkout's ticket. The following examples are sufficient to review the design independently. Times are UTC on December 12–13, 2026. All IDs below belong to server instance `0cfb9f`.

### A failed job inside a longer request

Request r4943 started at 18:31:35 on December 13. A Game Boy package job j4949 waited 982.247 seconds and ran 9.114 seconds. The failing image test reported 12 passes for a minimum of 13 in one mode. The job ended around 18:48:06. JavaScript work continued until 19:12:28. Claude inspected the final output at 19:12:59. It had meanwhile investigated upstream changes and worked on the assembly view.

```text
18:31             18:48                       19:12
  |--- job waits ---|--- unrelated work --------|
                    X                           |
             strict failure                 final result
                    |<----- 24m 22s ----------->|
```

This is potential diagnostic lead. It is not time saved, and it is not a reason to terminate the other jobs. A shared job may be useful to a different request. The engineer may be doing something valuable already.

### A cancelled request that looked idle

For r5040 the client showed zero of 2,210 items credited after more than thirteen minutes. The remote had observed 39 reports from j5081 while another job had reported nothing. The two jobs used about 2,039 CPU seconds combined. Cancellation detached the request before either job could supply a final accepted outcome. The zero in the ledger was accurate.

A useful UI can display both facts. It should never advance coverage merely because the host printed something. A process may die before a traced end, and another job may have to repeat the work.

### A successful integration with failed lines

Request r4567 ran for 4,336.224 seconds. Its scheduler item result was fail. The submitted rules accepted 65,272 passes and 19,971 known failures for 85,243 required items. The CLI printed PASS. In some corpus suites individual cases are known to fail, and the expectation is expressed as a minimum number of passes. `failuresAllowed` must be interpreted alongside the minimum and other runner rules.

A query that returns only `requests.verdict` answers the item question. Computing a pass rate from that column alone describes the wrong outcome for this integration.

### The warning experiment

I compared the first failed line and the end of the failing job against completion of four recorded requests. The first three had strict failures. The fourth was the allowed integration. The earlier script `04-summary.py` uses hand-reviewed labels.

| Request | Raw warning lead | Strict job-end lead |
|---|---:|---:|
| r4874 TypeScript | 19 ms | 19 ms |
| r4880 fixture drift | 15.053 s | 12.039 s |
| r4943 image | 1,466.549 s | 1,462.074 s |
| r4567 integration | 4,291.973 s | no warning |

A raw warning would have been misleading for almost the entire integration. The strict job-end model gained virtually nothing for the shortest loop. Use the safer approximation of a settled demand. If several jobs contribute, this moment can be later than the first job end. Polling introduces additional delay. Do not promise the full replay lead to the user.

## 3. Follow a line through the program

All paths in the remainder are under `tools/gate/` unless specified. The local entry point is `src/here.ts`. It creates a Remote and Hostd connected by in-process calls. `src/local.ts` is a separate process driver used by other clients and tests. Changing only that class would miss the normal local gate.

```text
Hostd reads result stream
          |
          v
Remote saves first line for each job and item
          |                       |
          |                       +--> SQLite items
          v
job ends, enforcement checked
          |
          v
Scheduler delivers to current dependents
          |
          +--> demand still waiting --> progress only
          |
          +--> demand settled -------> judgeDemand
          |
          +--> request done ---------> judgeRequest
                                            |
                                 +----------+--------+
                                 |                   |
                              CLI verdict       history
```

- `src/hostd.ts` follows the item stream and end file. `src/remote.ts` has the link, line map, end metadata and job-to-host mapping. Reconnection may replay a line. The first accepted report for a job/item pair is the unit of observation.
- `src/scheduler.ts` tracks a demand's expected items, its `awaiting` item-to-job mapping, `results` and deferred work. Cancellation changes associations. Using `createdFor` as a membership test would be wrong for a shared job.
- `src/verdict.ts` converts records to `DemandVerdict` and joins them at request level. `verdict.ts` applies per-key minima, missing-key rules, failures allowed, process status and enforcement.
- `src/server.ts` answers status requests. `src/client.ts` receives a `RequestView`. `src/cli.ts` includes `waitFor`, `progressLine` and `statusLines`. `src/dash.ts` already distinguishes the item judgment from the suite judgment.
- `src/db.ts` owns `Recorder` and its SQLite writer. `src/db-cli.ts` supplies read-only queries and built-in reports. `docs/db.md` is the operational reference.

## 4. Design the live view

### Membership comes before counting

The operational view needs a distinct count of running and queued jobs and the number of reports observed for items the request still awaits. Read existing scheduler state and in-memory line maps. A report from a job that also serves a different request must not leak another request's unrelated item into this count.

```text
for each demand:
    for each (item, job) still awaited:
        if job queued: remember queued job
        if job running:
            remember running job
            if this job has a line for this item:
                remember pair (job, item)
    if demand settled and relevant:
        evaluate submitted records
        keep a compact finding for a failed demand

return distinct counts and findings
```

The simplest alternative is to print the aggregate from every job created for this request. It misses shared work, counts unrelated items and ignores detachment. The membership join uses information already available in the driver. Do not add a second stream of events or a new service.

Never turn a raw line count into an additional pass count. The live number can go down as a job ends and its results become credited, or as it is detached and replaced. The label should say exactly what is being counted. A sample rendering might read as follows.

```text
r5040  0 of 2210 items have an outcome
       2 running, 49 queued
       39 reports in running jobs, provisional
```

### A finding must be actionable

Use the submitted suite attached to the demand. Wait until it has no outstanding items. A partially reported suite could be below its minimum for perfectly healthy reasons. Use the same evaluator as the final report. Ignore diagnostic demands when producing a request-level failure advisory. Keep a useful suite name, architecture, reason and log command. Show the advisory once per demand per waiting client. An engineer who asks for status again should still be able to discover the problem.

Prefer the existing status response and wait timer. The existing client polls once per minute. A second connection and a push protocol would improve latency on some jobs but add a new failure mode and an extra delivery contract. Use a late-joining wait client and an explicit status request to verify the failure remains discoverable. A finding must never change cancellation, preemption, supersession or final exit behavior.

### Keep costs bounded by relevant work

Returning every item record on every tick is an easy prototype and a poor interface. r4567 had over 85,000 required items. A view should send counts and concise findings. Work on the live path should inspect current associations and already received lines. Avoid rereading all logs on every status request. Reuse a settled evaluation while its demand is alive if it is expensive. Keep transient views out of persisted scheduler state.

## 5. Design the historical answer

The durable key is `(server, request ID)`. The same snapshot contained two r1 rows under different server instances. Likewise the job key is `(server, job ID)`. Never join a local r1 to the remote database by number.

Retain the existing raw item verdict. Store an explicitly named submitted judgment separately. A separate table keyed by server and request can be added through the writer's existing schema creation step. It avoids changing every historical row or manufacturing verdicts on import. Keep the configuration identity available through the matching requests row. A cancelled or superseded request has no final submitted judgment. A record that cannot be evaluated from its original rules stays unknown.

```text
if request is done and its submitted rules are available:
    records = assemble accepted evidence
    decision = judgeRequest(records, submitted rules)
    persist submitted judgment beside raw verdict
```

The simpler alternative is to call the existing field “item verdict” in documentation. That would help an analyst but would not recover a verdict after live logs disappear. The new fact has two consumers, historical SQL and the live display. A second implementation of known-failure rules in SQL would diverge from the evaluator. Keep an explicit `--as-configured` re-evaluation separate from the original claim.

A database can outlive the server process. A fresh server with an existing database should create the new relation without destructive rebuilds. This is ordinary storage evolution. There is no compatibility transport, shim or duplicate evaluator.

## 6. Implementation and validation lab

Implement and test one change at a time. Put domain logic beside the record assembly from CTK-GATE-CORE-001. Expose it to the two clients through their existing view paths. Keep SQLite writes behind the existing optional recorder. The local driver runs without a database.

1. Start with the smallest fixture for a shared job. Only one of the observed items is a member of this request. Add the same pair twice and check that the count remains one. Deliver or detach the item and check that it is no longer provisional.
2. Make a strict demand finish while another remains active. Verify the failure is visible without marking the request done. Repeated client polls should not repeat the same warning. A settled known-failure demand meeting its minimum should be quiet.
3. Record a finished known-failure request and verify the stored item and suite judgments differ in the expected direction. Include cancellation to ensure unknown and failed are distinct.
4. Exercise the normal server and `--here` view plumbing. Verify the ordinary final output still includes all required items and the log command remains usable.
5. Run the repository's `test` event against `16fc40f`, inspect the checkpoint plan and run the milestone checkpoint. Use the existing package suite. The simulator exercises scheduling without a real cluster. Remote tests and the toy repository are needed for the record boundary.

Read `test/remote.test.ts`, `test/cli.test.ts`, `test/db.test.ts` and `test/dash.test.ts`. Prefer extending a realistic fixture to inventing a second fake gate. Check that replacing the proposed logic with a naive count or raw verdict causes a regression case to fail. File the exact evidence in the diary.

### Operator checklist

When the display looks stuck, identify the tree and request first. Run `npm run -s gate -- explain ID` to learn why a job waits. Use `status ID` to inspect credited outcomes and provisional observations. Read `log ID --job JOB` for a particular attempt. A wait command can disconnect while the request remains alive. Look for an existing submission before starting another. If code changed during the wait, compare the tree before claiming coverage.

For history use `npm run -s gate -- db schema`, then `db pull` with a private output path. On uu the live file is under `~/ctk-uu/gated/state/gate.db`. Use the snapshot endpoint instead of copying a running SQLite file. The CLI performs a consistent SQLite snapshot. A live deployment must run the new server code before it can record new facts. The development worktree alone cannot change historical records.

### Later

- A push transport needs evidence that polling delay materially slows decisions after the first version ships.
- Changing job order needs a cluster replay including competing requests. The time spent waiting for one test cannot justify changing fairness for everyone.
- Automatic benchmark remeasurement needs artifact retention and noise policy. The report of a passing benchmark remains distinct from the quality of its timing sample.
- Historical backfill would require original submitted definitions and preserved ends. A guess from the current branch would damage the meaning of the new data.
