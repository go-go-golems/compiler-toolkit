---
Title: 'Diary: implementation'
Ticket: CTK-035
Status: active
Topics:
    - gate
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "The implementation of CTK-035's six gate usability fixes (design-doc/01), one step per item, with commands, failures and commits."
LastUpdated: 2026-12-08T11:45:00-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: implementation

The diary of the subagent that implements CTK-035's six gate usability fixes, in the order of design-doc/01 §8. Steps
are chronological (oldest first).

## Step 1: The brief, the evidence, the baseline and the design

I read the repository's `AGENTS.md`, `tools/gate/README.md`, `docs/cli.md`, the relevant sources (`src/cli.ts`,
`src/scheduler.ts`, `src/remote.ts`, `src/plan.ts`, `src/verdict.ts`, `src/render.ts`, `src/server.ts`, `src/client.ts`,
`src/here.ts`, `job.ts`, `verdict.ts`, `prepare.ts`) and the judge's findings of CTK-031 round 2 (`findings.md`,
`findings-F.md` … `findings-H.md` in the eh-experiment worktree), took the test baseline, confirmed one bug the brief
did not name (explain counts a superseded request's never-run items as passed), and wrote design-doc/01 before any
code.

### Prompt Context
**User prompt (verbatim):** the coordinator's brief to this subagent, relaying the user's approval ("ok.") of the list.
Its opening and the six items, verbatim:

> Implement CTK-035: six usability fixes to **gated** (`tools/gate`) in the compiler-toolkit repository. They come
> from a blind review of how four coding agents used the gate, plus the coordinator's own reading of their
> transcripts. The user approved the list ("ok.").
>
> 1. **A job that dies before reporting becomes one line with its cause.** […] **Wanted:** one line per such job, of
>    the form `<suite> @<arch>: did not report (N items): <the first error line of its log, or the exit status>`, plus
>    the `log` command that shows it. Root causes are ranked above their consequences in the verdict's summary.
> 2. **`--suites` warns when it drops the changed workspace's own tests.** […] **Wanted:** the plan and the submission
>    name what `--suites` removed of the `own` rows (`--suites leaves out test/apps/wasm, test/packages/mid: the tests
>    of what you changed; add them, or use --also`). Keep it a warning, not a refusal.
> 3. **`log` accepts a job id.** `log j1226` today prints `gate: no request j1226`. A job id should resolve to its
>    request and behave like `log <request> --job j1226`.
> 4. **`status` shows a superseded request as superseded.** […] **Wanted:** `SUPERSEDED by rMMMM …` with its counts at
>    the time. It must never be shown as a FAIL. Check `wait` and `ledger` for the same mistake.
> 5. **An ETA.** […] Say "about" and round. With no history, give the configured estimate and say so. Design how the
>    estimate is computed (queue position, cores, the packer) before coding: write it in the design doc.
> 6. **`status --head`.** What is proven about the current tree: for HEAD (or the working tree, if dirty) list the
>    requests whose tree matches, by event, with their verdicts. Then say what's missing for the next event (`no
>    passing checkpoint on this tree`). This is so an agent can check its evidence before it says "done". Design the
>    output first.

(The brief's "How to work" section: design first, one commit per item with a test that fails without the fix, narrow
tests only, no `checkpoint`/`pr`/`server` and nothing on uu, update `docs/cli.md` and the README but not
`docs/user-guide.md`, push the branch at the end, no PR.)

**Assistant interpretation:** Six changes to the gate's client and server, designed in a design doc first, built one
commit each with a test checked to fail without the fix, documented in `cli.md`, and pushed on
`ctk-035/gate-usability`.
**Inferred user intent:** The gate's output stops costing agents minutes the ways round 2 showed, and an agent can
check its evidence before it says it is done.
**Commit (code):** N/A (design only; the commit follows this step).

### What I did
- Worktree `compiler-toolkit-wt/gate-usability`, branch `ctk-035/gate-usability` at 0f28126; the ticket directory was
  there, untracked.
- `cd tools/gate && npm test` → `ℹ tests 189 … ℹ pass 189 ℹ fail 0`, 36 s wall.
- Verified the brief's citations: `src/scheduler.ts:751` is the `the runner reported no outcome for it` note;
  `src/cli.ts:446` the `ledgerLines(…, 20, …)` call in `waitFor`; `src/cli.ts:476-491` `LEDGER_ORDER` and
  `ledgerLines`. `src/plan.ts:169` is the `everything` check; the `--suites` filter is three lines further, at 172.
- Probed a superseded request with the scheduler's test driver (a throwaway script, deleted): 3,315 items, none run →
  `view` `{"total":3315,…,"run":0,"pending":0}` state `superseded`; `explain` → `r1 ended (superseded); its verdict:
  npm run gate -- status r1` / `items: 3315 passed, 0 did not pass (…)`; `ledger` → 3,315 lines, all `pending`.
- `docmgr doc add --ticket CTK-035 --doc-type design-doc --title "Six usability fixes: design"` and `… --doc-type log
  --title "Diary: implementation"`; wrote design-doc/01 (§2-§7, one per item).

### Why
- The brief asks for the design before code, and for item 5 the estimate's computation in particular. Writing it
  showed two things the brief did not say: the coarse `suite 0 (1 failed)` comes from the client's verdict summing a
  record-less line (src/verdict.ts:81-82), not from the scheduler; and `status --head` on an exact tree hash would lose
  every checkpoint the moment the agent writes its diary (`ttmp/` is in the tree hash), so it also lists this
  worktree's requests whose tree differs only in the configuration's inert directories.

### What worked
- The scheduler being a state machine with no clock makes the ETA a forward run of the real scheduler on a copy of its
  live state (design §6.3), with no second model of the packer.

### What didn't work
- N/A.

### What I learned
- A superseded request's `pending` is 0 (endRequest detaches its items), which is why `explain` counts them as passed
  and `ledger` as `pending`: the same root as the status FAIL.
- `job.ts` runs from the tree, `remote.ts` from the server: the first error line has to be found by the job (the tree's
  code) and carried in `end.json`, with the exit status as the fallback for trees from before.

### What was tricky to build
- N/A (design).

### What warrants a second pair of eyes
- Design §2.3's reading of "the verdict's summary" as the ledger section (the demand lines keep the plan's order).
- Design §7.2's inert-directory equivalence for `status --head`.

### What should be done in the future
- N/A.

### Code review instructions
- Read design-doc/01; each section names the files and lines it changes.

### Technical details
- Evidence: `compiler-toolkit-wt/eh-experiment/ttmp/2026/12/07/CTK-031--*/results/round-2/judge/findings.md` #3
  (dead jobs), #4 (`--suites`), #6 (`log j1226`), #5 and #9 (waiting, durations), #2 (no checkpoint of the delivered
  state).

## Step 2: Item 1 — a job that dies before reporting is one line with its cause

A job whose runner dies before its first line now finds the first error line of its own output and carries it in
`end.json`; the scheduler gives the items it left a note and a structured `unreported` with it; the client prints one
line per such job with its log command, ranks root causes first, judges a whole suite without records as "did not
report" instead of `suite 0 (1 failed)`, and folds `log`'s repeated items. Built as design §2 says.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Item 1 of the brief: design §2.
**Inferred user intent:** The cause of a dead job is on the screen in the verdict, not in a log behind five calls.
**Commit (code):** fce6ca9 — "gate: a job that dies before reporting is one line with its cause (CTK-035 item 1)"

### What I did
- `prepare.ts`: `firstErrorLine(log, from)` (FIRST_ERROR and NOT_THE_RUNNERS patterns, the first MiB from `from`).
- `job.ts`: the log's size before the runner starts (`from`); `firstError` in `end.json` when the runner exited non-zero,
  was killed, timed out, or (whole) wrote no records.
- `src/remote.ts`: `EndFile.firstError`; a done end's `error` is `exited N` (was `exit N`: only the 751 path reads it);
  `JobEnd.firstError` passed on; `records()` counts each job's `unreported` items.
- `src/types.ts`: `Unreported`, `ItemResult.unreported`, `LedgerLine.unreported`, `JobEnd.firstError`.
- `src/scheduler.ts` (the old line 751): the note `did not report: <how>[: <line>]`, `unreported`, a log line
  `unreported`; `ledger()` copies `unreported`.
- `src/verdict.ts`: `silent` (whole line, no records, not an exit suite) → `raw = null`, the judge's error is the job's
  first line; `DemandVerdict.unreported`; `unreportedText`; `renderVerdict` prints it in place of counts; the missing
  message names the jobs that did not report.
- `src/cli.ts`: `LEDGER_ORDER` (fail/flaky/timeout 0, unreported 1, error 2, not-run 3, pending/deferred 4),
  `ledgerLines` grouping, `logLines` folding of three or more items with one outcome and error.
- Tests: `scheduler.test.ts`, `cli.test.ts`, `verdict.test.ts`, `remote.test.ts` (a `crash` mode in
  `fixtures/items-runner.mjs`; suites `crashing` listed and `crashing-whole`; and a `firstErrorLine` unit test).
- `docs/cli.md`: the ledger paragraph (order, folding, "A job that did not report"), `log`'s folding.

### Why
- Design §2.5: the job has the log on its disk and runs the tree's code; a structured field rather than parsing notes.

### What worked
- `node --test --test-name-pattern="CTK-035 item 1" test/scheduler.test.ts test/cli.test.ts test/verdict.test.ts
  test/remote.test.ts` → 5 pass. The end-to-end test (real executor, real job under strace where it runs) gives
  `firstError: "TypeError: Cannot read properties of undefined (reading 'tags')"` and `unreported: 20` on the first
  try, and the ledger lines:

  ```
    crashing-whole @x64: did not report: exited 1: TypeError: Cannot read properties of undefined (reading 'tags')  [jN] npm run gate -- log rM --job jN
    crashing @x64: did not report (20 items): exited 1: TypeError: Cannot read properties of undefined (reading 'tags')  [jK] npm run gate -- log rM --job jK
  ```
- `cd tools/gate && npm test` → `ℹ tests 194 ℹ pass 194 ℹ fail 0`.

### What didn't work
- The check that the tests need the fix: `git stash push -- prepare.ts job.ts src/remote.ts src/types.ts
  src/scheduler.ts src/verdict.ts src/cli.ts`, the same five tests → `ℹ pass 0 ℹ fail 5`. The ledger test's actual
  output without the fix shows the old ranking too: after the five failures, `  not-run  spec/eh @x64  t0  (bench, which
  it runs after, did not pass)` … `t14`, then `  … and 343 more`: the consequences above the 338 errors of their cause.
  The scheduler test's actual note: `'the runner reported no outcome for it'`; the verdict test's `unreported`:
  `undefined`. `git stash pop` restored the fix.

### What I learned
- The old `LEDGER_ORDER` put `error` and `not-run` at the same rank, so the order between a cause and its consequences
  was the input order.
- A whole suite's job writes its line with `error` = the judge's first message line, which itself says "exited 1, and
  no records (the runner wrote no item records to …/inner.jsonl)"; using the job's `firstError` for the client's judge
  message avoids that nesting.

### What was tricky to build
- Which jobs "did not report" in a listed demand: `DemandRecords` has lines per item but not which job left which item
  without one, and a demand whose other items are `not-run` (after a failed job) also has missing lines. Guessing from
  the jobs' exit codes would blame a job that exited 1 because items failed. The server now counts, per job, the items
  whose result carries `unreported` (`records().jobs[].unreported`); an old server counts none and the demand reads as
  before.

### What warrants a second pair of eyes
- `FIRST_ERROR` in `prepare.ts`: it matches `error:` anywhere (case-insensitive), so a runner that prints a harmless
  `error:` line before it dies would have that line chosen. The setup before the runner (fetches) is excluded by `from`.

### What should be done in the future
- A failed type-check (`typecheck/*`, an exit suite) reports through its exit and is a `fail`, not a dead job; its
  `firstError` is in `end.json` now too and could be shown on its ledger line. Not done: outside item 1.

### Code review instructions
- `git show fce6ca9 -- tools/gate/src/scheduler.ts tools/gate/src/cli.ts tools/gate/src/verdict.ts`;
  `node --test --test-name-pattern="CTK-035 item 1" test/*.test.ts` in `tools/gate`.

### Technical details
- The note text is `did not report: exited 1: <line>`; the ledger line is `  <family>[ <variant>] @<arch>: did not report
  (N items): <how>: <line>  [jN] npm run gate -- log rM --job jN` (whole: `did not report: <how>: <line>`).

## Step 3: Item 2 — `--suites` names the own tests it leaves out

The planner now records each pick's event row (`Choice.when`) and, once `--suites` has filtered and `--also` has added,
names the suites of `own` rows that are not in the selection. Built as design §3 says; the note reaches the submission
because the event commands print the plan's notes.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Item 2: design §3.
**Inferred user intent:** An agent narrowing `test` to its own suite learns, in the plan, that the tests of what it
changed are not running.
**Commit (code):** 68b1501 — "gate: --suites names the tests of what the change edits that it leaves out (CTK-035 item 2)"

### Evidence and commits
- `node --test --test-name-pattern="CTK-035 item 2" test/plan.test.ts` → pass 1; with `src/plan.ts` stashed → `ℹ pass 0
  ℹ fail 1`, `actual: false` (the note is absent); popped.
- In this repository, `npm run -s gate -- plan test --changed apps/wasm/src/spec/main.ts --suites spec/native` ends
  with `  --suites leaves out test/apps/wasm: the tests of what you changed; add them, or use --also`.
- `npm test` in `tools/gate` → `ℹ tests 195 ℹ pass 195 ℹ fail 0`.

### Noteworthy decisions or failures
- Only `own` rows are named (design §3.4): at `test` the `reached` rows (type-checks, spec, bench) are what `--suites`
  narrows. At `checkpoint`, the `own` rows include the conformance corpora of a changed front end, which are named too.
- The left-out set is computed against the final selection, so a suite added back with `--also` is not named.

### Remaining requirements and next action
- Item 3 (`log` takes a job id).

## Step 4: Item 3 — `log` takes a job id

`log j1226` now asks the server which request has the job's outcomes (a new `job` operation over
`Scheduler.requestsOf`), prints `j1226 is a job of r1221: npm run gate -- log r1221 --job j1226`, and continues as that
command. Built as design §4 says.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Item 3: design §4.
**Inferred user intent:** The id the ledger prints is enough to read the log.
**Commit (code):** see the commit "gate: log takes a job id (CTK-035 item 3)" (the hash is in Step 5's evidence).

### Evidence and commits
- `node --test --test-name-pattern="CTK-035 item 3" test/server.test.ts test/cli.test.ts test/toy.test.ts` → pass 3.
  With `src/scheduler.ts src/server.ts src/client.ts src/here.ts src/cli.ts` stashed → `ℹ pass 0 ℹ fail 3`: the
  `logOptions` test `actual: undefined` (no throw for `j1226 --job j1225`), the server test `TypeError: c.job is not a
  function`, the toy test `actual: ''` (stdout empty: the old client exits with `gate: no request jN`). Popped.
- `npm test` → `ℹ tests 198 ℹ pass 198 ℹ fail 0`.

### Noteworthy decisions or failures
- The server picks the request, not the client: it knows whose each request is (requester, worktree), and the client
  would otherwise need one ledger call per request.
- Only requests that have the job's outcomes count (its results name it), which is what `logOf` serves; a job still
  queued or running gets `jN has no outcomes yet (running): its request is rM (npm run gate -- explain rM)`.
- The test server (`Local`) reads no logs, so the toy test checks the first line and that the old `no request jN` is
  gone; the log itself is `remote.ts logOf`, unchanged and tested by CTK-033's tests.

### Remaining requirements and next action
- Item 4 (superseded requests).

## Step 5: Item 4 — a superseded request is SUPERSEDED, never FAIL

The scheduler records who superseded a request; `status`, `wait`, `explain` and `ledger` now say `SUPERSEDED by rN`
with the counts when it ended, count the items it never ran as not run (not passed, not pending), and never print FAIL
for it. Built as design §5 says, with `statusLines` and `verdictLines` taken out of `main` and `waitFor` so the text is
testable without a server.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Item 4: design §5, including the brief's "Check `wait` and `ledger` for the same mistake".
**Inferred user intent:** A superseded request reads as what it is, so nobody chases a failure that did not happen.
**Commit (code):** 0dc9162 — "gate: a superseded request is SUPERSEDED, never FAIL, in status, wait, explain and ledger
(CTK-035 item 4)". Item 3's code commit (Step 4) is bdf441f.

### What I did
- `src/scheduler.ts`: `RequestState.supersededBy`, set where `submit` supersedes; `view` returns it (or finds the
  successor by its `supersedes`); `explain` on an ended request counts passes by outcome and names the successor;
  `ledger` gives an ended request's items without an outcome `not-run` with note `superseded by rN` / `the request was
  cancelled`.
- `src/types.ts`: `RequestView.supersededBy`. `src/render.ts`: the head `SUPERSEDED by rN after …` / `CANCELLED after
  …`, `notRun(v)`, `N not run (superseded)`.
- `src/cli.ts`: `statusLines` (PASS/FAIL only for `done`), `verdictLines` (the superseded/cancelled branch; `waitFor`
  calls it).
- Tests: `scheduler.test.ts` (successor, explain, ledger, render, cancelled), `cli.test.ts` (statusLines, verdictLines),
  `toy.test.ts` (the real `status`, `wait`, `ledger` against a socket server).
- `docs/cli.md`: `wait`, `status`, `explain`, `ledger`.

### Why
- Design §5.4: exit 1 at `wait` (the request proves nothing about its tree), with a word that is not FAIL.

### What worked
- `node --test --test-name-pattern="CTK-035 item 4" test/scheduler.test.ts test/cli.test.ts test/toy.test.ts` → pass 3;
  `npm test` → `ℹ tests 201 ℹ pass 201 ℹ fail 0`.

### What didn't work
- With `src/scheduler.ts src/types.ts src/render.ts src/cli.ts` stashed: the scheduler test → `actual: [ 'superseded',
  undefined, null ]`, `expected: [ 'superseded', 'r4', null ]`; the cli test fails only because `statusLines` is not
  exported yet, which shows nothing about behaviour, so I added the toy test. Without the fix it reproduces the
  coordinator's observation exactly: `actual: "FAIL  checkpoint t on T (r1)\n  0 items run\n  (by its suites'
  expectations; the scheduler's item verdict is null)\n  (judged by the expectations it was submitted with; this
  checkout is tree 459bf8d0f7e59b93)\n"`. Popped; all pass.
- A first `docs/cli.md` edit script stopped at an assertion (`AssertionError: status`): the status paragraph's line
  breaks were not where I assumed; re-read the lines and redid the four replacements.

### What I learned
- `RequestView.items.pending` is 0 for a superseded request, so anything computed as `total - pending` treats its
  never-run items as having outcomes; `notRun` is `total - cached - shared - run - deferred - pending`.

### What was tricky to build
- `wait` for a superseded request that had a failure before it ended: the full ledger would also list its never-run
  items (one folded line per demand); `verdictLines` passes only the lines that have an outcome (`via`) under `before it
  ended:`.

### What warrants a second pair of eyes
- `wait` keeps exit 1 for a superseded request (design §5.4).

### What should be done in the future
- N/A.

### Code review instructions
- `git show 0dc9162`; `node --test --test-name-pattern="CTK-035 item 4" test/*.test.ts` in `tools/gate`.

### Technical details
- `wait`'s text: `SUPERSEDED by r1221  checkpoint ctk-032/g (r1174) on tree T after 8:08: 3310 items, 1 run, 0 shared,
  0 already proven, 3309 not run` / `  its verdict is r1221's: npm run gate -- wait r1221`.

## Step 6: Item 5 — expected durations, and a dashboard follow-up to item 4

`Scheduler.forecast` runs the scheduler forward on a copy of its live state (design §6.3), and its answer is printed
in four places: `plan` (on idle hosts, configured times), the `submitted rN` line (the server's, after listing),
`wait`'s progress line, and `explain`. Writing the tests for it showed that item 4 had changed what the dashboard's
request sheet lists as failed; that got its own commit and test.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Item 5: design §6; "design how the estimate is computed … before coding" was done in
Step 1.
**Inferred user intent:** An agent knows how long to wait, and waits instead of polling.
**Commit (code):** 5c028ae — "gate: expected durations in plan, the submission, wait and explain (CTK-035 item 5)";
4b02534 — "gate dashboard: a superseded request's never-run items are not failures (CTK-035 item 4)".

### What I did
- `src/scheduler.ts`: `forecast(id, now)`, `forecastSpec(spec, now)`, `fork(spec?)`, `runTo(id, now)`; `explain`'s
  line. `src/types.ts`: `Forecast`, `ForecastResult`. `src/render.ts`: `about`, `basisOf`, `etaText(f, after)`.
- `src/server.ts`: `expected(id)` in the submit reply (`items`, `eta`), op `estimate`. `src/client.ts`:
  `submitNoted` returns them, `estimate(id)` (null from an old server). `src/here.ts`: the same in-process.
- `src/cli.ts`: `submittedLine`, `progressLine`; `waitFor`'s tick asks `estimate`.
- `src/plan.ts`: `idleForecast(config, spec)` (a fresh `Scheduler` of the server's hosts with REUSE, every `data:` need
  given to them), `Plan.expected` filled by `planTree`, `render` prints it. `src/deploy.ts`: `hostSpec(h)`, which
  `remoteHosts` now uses.
- Tests: `scheduler.test.ts` (two, one of them the timing), `cli.test.ts`, `plan.test.ts`, `server.test.ts`, and an
  assertion in the toy's `test --here` test.
- Docs: `docs/cli.md` (plan, the event commands, explain), `README.md` (the plan example, rerun), `docs/scheduler.md`
  (a paragraph on forecasts), design §6.5a "As built".
- `src/dash.ts` (`requestDetail`): items without an outcome (`!via`, `pending` or `not-run`) are not done, not failed;
  `test/dash.test.ts`.

### Why
- Design §6.3: the packer, ranks and fair queueing are the scheduler's code; a formula would be a second scheduler.

### What worked
- `node --test --test-name-pattern="CTK-035 item 5" test/scheduler.test.ts test/cli.test.ts test/plan.test.ts
  test/server.test.ts` → pass 5; `npm test` → `ℹ tests 206 ℹ pass 206 ℹ fail 0` (then 207 with the dashboard test).
- `CTK_TIMES=1 node --test --test-name-pattern="few hundred" test/scheduler.test.ts` → `forecast of the last of 300
  requests: 98.2 ms, 1140 s ahead`.
- This repository's plans (`npm run -s gate -- plan EVENT --changed apps/wasm/src/spec/main.ts`):

  ```
  request 1: test worktree: 9 demands, 9 items, about 17 core-minutes; expected about 3 min on idle hosts (configured times)
  request 1: checkpoint worktree: 15 demands, 15 items, about 63 core-minutes; expected about 7 min on idle hosts (configured times)
  request 1: pr worktree: 54 demands, 54 items, about 199 core-minutes; expected about 20 min on idle hosts (configured times); recommended work within 30.0 min
  request 2: campaign worktree/csmith: 1 demands, 440 items, about 13 core-minutes; expected about 2 min on idle hosts (configured times)
  ```
- The toy's `test --here`: `submitted r1: test work: 6 items, expected under a minute (configured times: no run of these
  suites measured yet)`.

### What didn't work
- With the nine changed sources stashed, the five item-5 tests → `ℹ pass 0 ℹ fail 5` (`TypeError:
  d.sched.forecast is not a function`, `TypeError: idleForecast is not a function`, the server test `actual: undefined,
  expected: 30` for the reply's items). Popped.
- My first toy assertion expected `3 items`; the run said `6 items` (two suites of three): corrected the test, not the
  code.
- `npm test` stopped at the type-check: `test/plan.test.ts(339,43): error TS2322: Type '{ remainingMs: number;
  configured: string[]; }' is not assignable to type 'ForecastResult'` (a cast in my test); replaced the cast with an
  assertion that it is not `blocked`.
- The dashboard test, written before its fix, failed as expected (`+ actual - expected` on `detail.failed`), and passed
  after.

### What I learned
- The scheduler's `random` is seeded in the simulator; a fork that shared it would have shifted the scenarios'
  audits whenever something asked for a forecast. The fork uses its own.
- `submit` reads only the evidence of its own demands' keys, so `forecastSpec` copies only those.

### What was tricky to build
- Ending jobs in the fork: running ones `done` with every item passing at their estimate; ones the scheduler is
  stopping (preemption, a timeout) `stopped` with the share of their items their run covers, so the continuation job
  the real scheduler would queue is queued; jobs already past their estimate given a tenth of it, and `overrun` set
  only when the request waits for one of them.
- Deciding "blocked": a lost host never ends, but aging and a drained host's return are clock events (`nextWake`) that
  can start things; 50 steps with nothing running ends the run with the first queued job's `blocked` reason.

### What warrants a second pair of eyes
- `fork()` shares the demands' specs and the jobs' item arrays with the real scheduler; it is safe only while the
  scheduler replaces those arrays rather than mutating them (it does today: `trim`, `carve`, `continueJob` assign new
  arrays). The test checks the snapshot is equal before and after a forecast.
- The idle estimate counts an unlisted suite as one item of its whole configured time, so it is the configured total,
  not a measured one; the submission's estimate is the one to trust.

### What should be done in the future
- The dashboard could show each active request's forecast (`Scheduler.forecast` is cheap enough per request).

### Code review instructions
- `git show 5c028ae -- tools/gate/src/scheduler.ts` (the forecast is one block, `// forecasts`), then `src/cli.ts`,
  `src/plan.ts`; `git show 4b02534`.

### Technical details
- Wording: `about(ms)`: `under a minute`; to the minute up to 10; to 5 minutes up to an hour; to a quarter hour beyond.
  Basis: `measured times` / `configured times: no run of these suites measured yet` / `measured, and configured for N of
  M demands not measured yet`; `; some of its jobs have run past their estimates`; `no estimate: <job> @<arch>: <why>`.
