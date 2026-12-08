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

## Step 7: Item 6 — `status --head`

`status --head` lists the requests on the worktree's tree, anyone's, plus this worktree's requests on a tree that
differs from it only in inert directories. They are sorted by event, newest first. Then it says what is proven and
what the next event up test → checkpoint → pr lacks. The design's example (§7.2) is now a test of `headLines`. The
toy repository checks which requests are listed, against a real server on a socket and real git trees.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Item 6, design §7 (the output was designed in Step 1).
**Inferred user intent:** An agent checks its evidence before it says "done", in one command.
**Commit (code):** 18a7697 — "gate: status --head, what is proven about this tree and what the next event lacks
(CTK-035 item 6)".

### What I did
- `src/types.ts`: `RequestSpec.selection`, `RequestView.selection`, `RequestFilter.tree`/`every`.
  `src/scheduler.ts`: the view carries `selection`. `src/render.ts`: `listRequests` applies `tree` and `every`.
- `src/cli.ts`: `HeadEntry`, `headLines(tree, entries, now)` (pure), `inertOnly(repo, a, b, inert)` (`git diff
  --name-only -z`), `headStatus(c, config)`. `--head` is in `status`'s flags and is refused with ids or `--all`. The
  event commands record `selection` from `--suites`/`--also`.
- `bin/gate.ts` help line; `docs/cli.md` (the table row, the heading, a `status --head` bullet with the design's form
  and the toy's real output); design §7.3a "As built".
- Tests:
  - `cli.test.ts`: the design's example and the other cases;
  - `server.test.ts`: `requests({tree})` returns all 12, `every`, and `selection` kept;
  - `toy.test.ts`: exact tree, a tree differing in `ttmp/` only, and two that must not be listed.

### Why
- Design §7.4: an exact-tree-only match would hide a checkpoint as soon as the diary is written.

### What worked
- `npm test` → `ℹ tests 210 ℹ pass 210 ℹ fail 0`.
- The toy's real output (the test printed it once, then I removed the print):

  ```
  tree 4518b64e5316afa5: HEAD 0bec31a with changes, on work
    test        PASS        r1     after 0:00, 3 items; under a minute ago (sent by coordinator)
    checkpoint  PASS        r3     after 0:00, 3 items; under a minute ago (its tree differs only in ttmp/)
  proven on this tree: test (r1), checkpoint (r3)
  missing: nothing an agent sends: a checkpoint passed on this tree (r3); pr is the coordinator's
  ```
- With `src/cli.ts src/render.ts src/scheduler.ts src/types.ts` stashed, the three item-6 tests failed (`ℹ fail 3`):
  - cli: `TypeError: headLines is not a function`;
  - server: the tree filter ignored (`actual: [` …);
  - toy: `status --head` exited 2 (`actual: 2, expected: 0`).

  Popped afterwards.

### What didn't work
- Two regexes in my cli test assumed `r2` was padded to `r2   ` (three spaces). `padEnd(6)` plus the separator gives
  five: `actual: '  test        PASS        r2     after 1:00, …'`. Fixed the regexes to ` +`.

### What I learned
- The design's example contradicted its own rule (newest first within an event). The rule is kept and the test checks
  the example in that order (§7.3a).

### What was tricky to build
- Inert-only matching needs both trees in the local object store. `treeInfo` writes the worktree's tree with `git
  write-tree` on a temporary index, so a tree submitted from this worktree is there. A tree git cannot compare is not
  listed.

### What warrants a second pair of eyes
- "Proven" means the client's judgement (`judgeRequest` with this checkout's suites, as `status` does) of a `done`
  request that was not narrowed with `--suites`. It is not per-demand evidence (§7.4).

### What should be done in the future
- N/A

### Code review instructions
- `git show 18a7697 -- tools/gate/src/cli.ts` (the `status --head` block), then `test/cli.test.ts` (the example).

### Technical details
- The old-server fallback: the client filters `requests({tree})` by tree itself, so an old server gives a subset (its
  active and last ten), never a wrong list.

## Step 8: Item 7 (from the coordinator) — the flaky preemption test

While item 6 was in progress, the coordinator added a seventh item. I reproduced the CI failure deterministically and
found its mechanism: the executor cannot stop a job whose agent has not yet written its pid. Then I made the test, and
the others built the same way, wait for conditions instead of times.

### Prompt Context
**User prompt (verbatim, from the coordinator):** "From the coordinator, one more item for CTK-035 (a 7th, small;
commit it separately): **A flaky test in tools/gate.** In GitHub CI (run 48110414908, on a docs-only branch),
`tools/gate/test/remote.test.ts:123`, "remote: a preempted job keeps what it finished; the rest runs in a new job",
failed with `AssertionError: the slow suite ran in 1 jobs` (`expected: true, actual: false`, at remote.test.ts:135).
The test submits the preemptible `pr` job, sleeps a fixed `setTimeout(r, 1_500)`, then submits the `test` that should
preempt it. On a slow runner the `slow` job may not be running yet (or may already be done) at 1.5 s, so no
preemption happens. It passed on main's CI before, so it is timing-dependent. Make it wait for the condition, not a
fixed time: poll the scheduler until the `slow` job is running and has finished at least one item but not all of
them (with a generous timeout and a clear failure message), then submit the `test`. Check the other tests in
`remote.test.ts` and `scheduler`-level tests for the same fixed-sleep pattern, and fix any that assert on what a
sleep was supposed to let happen. Note it in your diary and design doc."
**Assistant interpretation:** Fix the flaky test by polling for its precondition; sweep the other real-clock tests.
**Inferred user intent:** CI that fails only for real failures.
**Commit (code):** 6dea7ba — "gate tests: wait for conditions, not times; the flaky preemption test (CTK-035 item
7)".

### What I did
- A timeline probe (a temporary edit printing the jobs every 250–500 ms) of the unchanged test.
  - Here: the `slow` job was `running` at 250 ms, preempted at about 3.7 s, `done` with 8 of 20; the continuation ran
    the rest.
  - The scheduler's `items.pending` does not move while a job runs: it counts items when the job ends. The streamed
    item lines are in `<state>/lines/<job>.jsonl`.
- Reproduction (temporary): the test's `Hostd` got `{ node: process.env.SLOW_NODE }`, with `/tmp/ctk035-slow-node.sh`
  set to `case "$*" in *--job*) sleep 4;; esac; exec node "$@"`. That is a job agent that starts 4 s late; the lister
  is not delayed.
- `test/sched-helpers.ts`: `until(what, ok, state?, ms = 60 s)`.
- `test/remote.test.ts`: `linesOf(root, job)`, `jobsOf(remote, root)`. The preemption test waits for a `running`
  slow job with 1 to 19 item lines. In the lost-host test, the first sleep became "the slow job runs and has sent an
  item line" and the second "the host is lost". In the toolchain test, the 200 ms sleep became "the hello arrived".
- `test/local.test.ts`: the superseded-process test waits for its job to run, then for it to end.
- Design §7b (problem, cause, fix, and what is not fixed). The probe and the hook were reverted (`git diff --stat`
  then showed only the intended change).

### Why
- The coordinator asked for the condition instead of the sleep. The probe showed which condition matters: the agent
  must be up, so that a stop can reach a process.

### What worked
- Reproduction of CI's failure with the unchanged test: `SLOW_NODE=/tmp/ctk035-slow-node.sh node --test
  --test-name-pattern="preempted job keeps" test/remote.test.ts` → `✖ … AssertionError [ERR_ASSERTION]: the slow
  suite ran in 1 jobs`. The probe: `[4007] j2 slow stopping, j4 listed queued; done 0/20; preemptions 1` … `[12525]
  j2 slow done, j4 listed running; done 20/20`.
- The fixed tests under the same slow agent → `✔` preemption (22.4 s), `✔` lost host (18.0 s), `✔` enforced/toolchains
  (5.2 s).
- `node --test test/remote.test.ts test/local.test.ts` → `ℹ tests 20 ℹ pass 20`; `npm test` → `ℹ tests 210 ℹ pass
  210 ℹ fail 0`.

### What didn't work
- Load did not reproduce it. Six CPU burners pinned to one core with the test on the same core → `✔` in 11.2 s.
- A slow `node` for everything did not reproduce it either: the listing was slowed too, so the whole timeline shifted
  (`[4121] pr submitted`, test submitted at 9.7 s, preempted, `✔`). Only a slow job agent with a quick lister
  reproduces it.

### What I learned
- `hostd.kill` signals the pid from `status.json`, which `job.ts` writes after node has loaded the agent. A stop asked
  before that sends nothing; `killAt` sends SIGKILL 10 s later. A job stopped while it starts runs on for up to 10 s.

### What was tricky to build
- Choosing the observable: the scheduler's counts do not move until a job ends, so the condition reads the Remote's
  per-job lines file.

### What warrants a second pair of eyes
- The executor's late stop (§7b.4) is real behaviour, not only a test artefact. It is reported, not fixed: the brief
  scoped item 7 to the test.

### What should be done in the future
- `hostd.ts`: keep a stop asked before the pid is known, and deliver it as soon as `status.json` appears (or have
  `job.ts` check a stop marker right after writing it).

### Code review instructions
- `git show 6dea7ba`. To reproduce, add `{ node: process.env['SLOW_NODE'] }` as `new Hostd`'s third argument in
  `cluster()` and run with the wrapper above. The old test fails; the new one passes.

### Technical details
- The sleeps kept: `lock.test.ts:21` (60 ms, then the waiter must still be waiting: a slower machine cannot break it);
  `dash.test.ts:206` (30 ms between two clock readings).

## Step 9: Push, and what the user guide should say

All seven items are committed, each with tests that fail without its fix. `npm test` in `tools/gate` went from 189 to
210 tests, all passing, and the type-check is clean. This step pushes the branch and lists, item by item, what
`docs/user-guide.md` should say. That file is CTK-034's to rewrite, so this branch does not edit it.

### Evidence and commits
- `cd tools/gate && npx tsc -p tsconfig.json` → no output (`TYPECHECK-OK`). `npm test` → `ℹ tests 210 ℹ pass 210 ℹ
  fail 0` (baseline at 0f28126: 189 of 189).
- Branch `ctk-035/gate-usability`, from main 0f28126. Code: fce6ca9 (1), 68b1501 (2), bdf441f (3), 0dc9162 and 4b02534
  (4), 5c028ae (5), 18a7697 (6), 6dea7ba (7). Design 42d6bba, with "As built" notes added in the item commits.
- `git push -u origin ctk-035/gate-usability`; no PR (the coordinator opens it).

### Noteworthy decisions or failures
- The design changed while building. Each change is recorded in the design doc:
  - §2: which jobs "did not report" is decided per job on the server;
  - §6.5a: what the fork copies; blocked detection; the idle estimate's data;
  - §7.3a: the example's order; the refusal text.
- Item 7 found a real executor behaviour: a stop asked while a job's agent starts waits up to 10 s for SIGKILL.
  It is reported in §7b.4 and not fixed here.

### What `docs/user-guide.md` should say (for CTK-034)

1. **Item 1, a job that died.**
   - §11 "A job fails with 'exited 1' and no reason" and §5.3 ("The runner itself may fail first") should show the
     new line. A job that dies before reporting is one line in the verdict and the ledger: `crashing @x64: did not
     report (20 items): exited 1: TypeError: Cannot read properties of undefined (reading 'tags')  [jK] npm run gate
     -- log rM --job jK`. The cause is the first error line of the runner's own output, not npm's epilogue.
   - The ledger puts causes before their consequences and folds three or more items with the same outcome and error
     into one line.
2. **Item 2, `--suites` warns.** §4.3 (where `--suites` is introduced) and §11 "`nothing to submit`" should say that
   `--suites` names the changed workspaces' own tests it leaves out. The warning is `--suites leaves out test/apps/wasm:
   the tests of what you changed; add them, or use --also`. It is a warning, not a refusal.
3. **Item 3, `log jN`.** §7.3's command list and §5.3's bullet "The log is one command away" should add `npm run gate
   -- log j1226`. It prints first `j1226 is a job of r1220: npm run gate -- log r1220 --job j1226`, then that log. An
   older server answers with how to use `log REQUEST --job jN`.
4. **Item 4, superseded is not FAIL.** §7.3 "Supersession" still says `the request was superseded`; replace that.
   - `status` shows `SUPERSEDED by rN after …`, with `N not run (superseded)`.
   - `wait` prints `SUPERSEDED by rN …` and `its verdict is rN's: npm run gate -- wait rN`, and exits 1.
   - `explain` counts `N not run (it was superseded)`.
   - `ledger` lists the never-run items as `not-run … (superseded by rN)`.
   - A cancelled request is `CANCELLED`.
5. **Item 5, estimates.**
   - Rerun every `plan` example (§2.4, §4.4, §5.3, §9): each request line now ends `; expected about N min on idle
     hosts (configured times)`.
   - In §7.3 "Wait, do not poll", show the submission line `submitted rN: test …: 787 items, expected about 4 min
     (measured times)`, `wait`'s line `[2:00] rN: 444 of 787 items have an outcome; about 2 min more (measured times)`,
     and `explain`'s `expected to end in about 3 min (…), if nothing more urgent arrives`.
   - Say what the basis means: measured is the suite's recorded time per item on that architecture, configured is
     `minutes`. Say that the estimate assumes nothing more urgent arrives, and what `no estimate: …` means.
6. **Item 6, `status --head`.**
   - §7.3's command list: `npm run gate -- status --head  # what is proven about this tree, and what is missing`.
   - §4.1.1 "Which event, when": check `status --head` before saying "done".
   - Explain that a diary written after a checkpoint (`ttmp/`, an inert directory) does not hide it, that a request
     sent with `--suites` does not count as proof, and the `missing:` ladder test → checkpoint → pr (pr is the
     coordinator's).
7. **Item 7:** nothing; the change is to tests only.

### Remaining requirements and next action
- The report to the coordinator (SubagentHandback). The coordinator restarts the server from this branch and runs the
  PR's gate.

## Step 10: Merge main (the user guide rewrite) into the branch

The coordinator asked for three more steps on the same branch. The first is merging main, which now has the rewritten
user guide (PR #33). There were conflicts in `tools/gate/README.md` and `docs/cli.md`. The merge keeps both sides'
content, in main's history-free wording.

### Prompt Context
**User prompt (verbatim, from the coordinator):** "good work. Three more steps on `ctk-035/gate-usability`, for the
same PR. 1. **Merge main into the branch.** Main now has PR #33 (CTK-034), which rewrote
`tools/gate/docs/user-guide.md` as a new 14-chapter textbook (chapter 8 is the working loop, 13 troubleshooting, 7 the
server, 4 events and the planner, 9 writing suites, 10 task-specific setups) and changed `cli.md`, `README.md` and
`scheduler.md`. Expect conflicts in those three files; keep both sides' content; #33 removed history (ticket numbers,
dates, run anecdotes) from all gate docs: keep it removed, and add none in your text. 2. **Update the new
`user-guide.md` for your seven items,** in its current structure. Your diary Step 9 list used the old guide's section
numbers; map each point to the new chapter where it belongs: the dead-job line and causes first in the ledger: reading
a failure (ch. 8) and troubleshooting (ch. 13); the `--suites` warning: ch. 4, where `--also` vs `--suites` is
explained; `log jN`; what `status`, `wait` and `ledger` say for a superseded request; the ETAs in `plan`, the
submission, `wait` and `explain` (measured vs configured); `status --head` as the way to check "done" in ch. 8; every
plan example whose request line now ends with the expected time. Real output only, captured from your branch. Keep the
guide's style: textbook, generic, no history. 3. **Fix the hostd bug you found** (design §7b.4): a stop that arrives
while a job's agent is still starting signals nothing, so a preempted, cancelled or superseded job can run for up to 10 s
and finish. Fix it at the cause, with a test that fails without the fix (your slow-agent setup should reproduce it).
Commit it separately, and add it to the design doc as an item (design first: write the section, then the code). Then
`npm test` in tools/gate, the type-check, the doc tests, a diary step, and push. Don't touch the server; I restart it
from your branch and run the PR gate. Report the merge conflicts and how you resolved them, the guide sections you
changed, and the hostd fix's commit and test."
**Assistant interpretation:** Merge main and resolve conflicts with no history added; update the new guide from real
output; fix the executor's late stop, design first.
**Inferred user intent:** One PR with this branch's behaviour documented in the guide everyone reads, and the stop
race closed.
**Commit (code):** f86a467 — "Merge origin/main (PR #33, the gate user guide rewrite) into ctk-035/gate-usability".

### What I did
- `git fetch origin && git merge origin/main --no-edit`. The conflicts were in `README.md` (one) and `docs/cli.md`
  (five). `scheduler.md` merged cleanly.
- Resolved region by region with a small helper (`/tmp/ctk035/resolve.py FILE N`, which replaces conflict N with
  stdin):
  - The plan example's fingerprint (README, cli.md): main's value for the moment; rerun later (Step 12).
  - The `wait` paragraph: main's "one submitted by an older client" sentence, then this branch's superseded paragraph.
  - The `status` paragraph: main's text (its `from HEAD …` example and the "this checkout is tree" sentence), with
    this branch's `SUPERSEDED by rN` / `CANCELLED` sentence added.
  - `explain`: main's example ids and its "A job that waits says what for" sentence, with this branch's superseded
    form added.
  - After the `bling unreachable` block: main dropped the run anecdote. This branch's `explain` estimate sentence, the
    new `ledger` bullet and the dead-job paragraph are kept, without ticket numbers ("from before CTK-035" became "an
    older copy of the gate").
- `npm test` on the merged tree → `ℹ tests 210 ℹ pass 210 ℹ fail 0`, then the merge commit.

### Why
- Main's rewrite is the newer text; this branch adds behaviour main's text does not know.

### What worked
- Main changed no gate code, only docs (`git diff 0f28126 origin/main --stat -- tools/gate`), so the merge needed no
  code resolution.

### What didn't work
- N/A

### What I learned
- #33's doc tests (`test/selfcontained.test.ts`, which checks the guide's `§N` references, and
  `test/suite-of-your-own.test.ts`) run inside `npm test`.

### What was tricky to build
- Keeping examples honest through the merge: the provisional examples written in the merge commit were replaced in
  Step 12 with output captured on this branch.

### What warrants a second pair of eyes
- `git show f86a467 -- tools/gate/docs/cli.md` against both parents.

### What should be done in the future
- N/A

### Code review instructions
- `git show --remerge-diff f86a467`.

### Technical details
- N/A

## Step 11: The executor's late stop (design §7c)

The design was written first: §7c, in commit 7508033. Then the test, which reproduced the bug. Then the fix: the stop
is kept in the job's directory, and both the executor and the agent read it after writing their own file.

### Prompt Context
**User prompt (verbatim):** see Step 10.
**Assistant interpretation:** Fix §7b.4 at its cause, design first, with a failing-then-passing test.
**Inferred user intent:** A preempted or cancelled job stops when it is asked to.
**Commit (code):** b3ce163 — "gate executor: a stop asked while a job's agent starts is delivered, not lost for 10 s
(CTK-035 design §7c)".

### What I did
- Design §7c: the problem, the design, the interface (`DIR/stop`), the alternatives and the test. Committed 7508033.
- `test/remote.test.ts`: `cluster()` takes the executor's `node`. The new test, "a job stopped while its agent starts
  ends stopped at once, not after the SIGKILL", uses a wrapper that delays job agents by 2 s. It waits for the job's
  directory, checks that `status.json` is not there yet, cancels, and waits for `end.json`. Its assertions are on
  `stopped: true`, the time (under 6 s), and zero item lines.
- `src/hostd.ts`:
  - `kill` writes `DIR/stop` before it reads the pid, and records `stopSent`.
  - `poll` sends the SIGTERM once the pid appears, if `stop` exists and nothing was sent.
- `job.ts`:
  - The handlers are installed before `status.json` is written.
  - `DIR/stop` is read after writing it, and the agent ends `stopped` before it prepares anything.
  - The header documents `stop`.

### Why
- Design §7c.2: each side writes before it reads the other's file, so one of them sees the other.

### What worked
- Before the fix: `✖ … AssertionError [ERR_ASSERTION]: its end:
  {"exit":null,"signal":"SIGKILL","timedOut":false,"ms":0,"infra":"the job's agent (pid 589975) died without an end"}`
  after 10.6 s.
- After the fix: `✔ … (2318.509762ms)`.
- Half-checks:
  - with the old `job.ts` and the new `hostd.ts` it passes (2.5 s), so `poll` covers trees whose own `job.ts`
    predates the file;
  - with the old `hostd.ts` it fails (10.6 s).
- `npm test` → `ℹ tests 211 ℹ pass 211 ℹ fail 0`.

### What didn't work
- My first test looked for the job directory as soon as the scheduler said `running`: `AssertionError
  [ERR_ASSERTION]: the stop comes before the agent has a pid`. The directory did not exist yet; the start reaches the
  executor asynchronously. The test now waits for `job.json` in the directory.
- `remote.cancel(id, by)`: `error TS2554: Expected 1 arguments, but got 2`. The Remote's `cancel` takes only the id.

### What I learned
- Jobs run the tree's own `job.ts`, so an executor-side delivery (`poll`) is needed for older trees as well as the
  agent's own check.

### What was tricky to build
- The order of operations on each side, so that no interleaving loses the stop (§7c.2).

### What warrants a second pair of eyes
- `job.ts` installs its signal handlers before `status.json` exists. A SIGTERM before that point cannot arrive, since
  the executor has no pid to send it to; it finds the `stop` file instead.

### What should be done in the future
- N/A

### Code review instructions
- `git show 7508033 b3ce163`.

### Technical details
- The SIGKILL escalation is unchanged: 10 s after the stop is asked.

## Step 12: The user guide, from output captured on this branch; the ladder from the configuration

The guide's examples come from two scripts in the ticket's `scripts/`.
- `01-guide-plan-examples.sh` reruns every `plan` example of the guide, cli.md and README, each in its setup: this
  repository, with the guide's task files linked, or the guide's toy repository.
- `02-guide-server-examples.sh` gives the guide's toy repository a gated server of its own, on a temporary socket,
  and captures the outputs of the estimates, supersession, a dead job, `log JOB` and `status --head`.

The shared server was not touched. Capturing showed three defects, now fixed in 2e82407:
- `status --head` named a `checkpoint` to a configuration without one;
- `ledger` of a superseded request pointed at `log`;
- `log` folded exactly three items with an ellipsis.

### Prompt Context
**User prompt (verbatim):** see Step 10.
**Assistant interpretation:** Map each item to the new guide's chapters, with real output only.
**Inferred user intent:** The guide teaches what the gate now does.
**Commit (code):** 2e82407 — "gate: status --head climbs the configuration's events; two output fixes (CTK-035 items 1,
4, 6)"; d7fb806 — "gate docs: the user guide, cli.md and README for CTK-035's items, from output captured on this
branch".

### What I did
- `scripts/01-guide-plan-examples.sh /tmp/ctk035/plans`: 15 examples. Every request line's prefix (demands, items,
  core-minutes) matched the guide's, and only the expected time was new.
  - A patcher (`/tmp/ctk035/patch_plans.py`) replaced the header tree, the request lines and the demand lines
    (matched by everything before the fingerprint), and inserted the `--suites leaves out` lines where the output has
    them.
  - Two examples run through several commands on one tree: the first session (§1.3) and the toy's §5.3. Those keep
    their tree and fingerprints, and only their request lines are from this branch.
- `scripts/02-guide-server-examples.sh /tmp/guide`:
  - The server is `node vendor/gate/src/server.ts --socket … --state … --deploy …`, with `deploy.json` from
    `deployment()`.
  - Two `.local` scripts declare the server with `ssh: 'localhost'` and `ttmp/` inert, and make test/b's runner take
    70 s.
  - Part 2 breaks `a/run.mjs` (`process.env.TOY_PARTS.split`); part 3 also has no lister.
  - The run is in `/tmp/guide`, so that no ticket number appears in the output's paths.
- Guide sections changed:
  - §1.3 (the plan's estimate);
  - §4.4 (the `--suites` warning, in prose and in both `--suites` examples);
  - §7.3 (the superseded request's `status`/`wait`/`ledger`/`explain`, and how the toy's server was set up);
  - §8.6 (the estimates: submission, `explain`, `wait`; measured vs configured);
  - §8.7 (the ledger's order, the dead-job form listed and whole, `log j2`);
  - §8.9 (`status --head` as the done check, inert directories);
  - §13 (did not report, SUPERSEDED, the `--suites` warning);
  - the ch. 8 summary and the glossary;
  - all 15 plan examples.
- `docs/cli.md`: the examples replaced with the captured ones, and the `status --head` bullet rewritten. README: the plan
  example. `scheduler.md`: the ticket reference removed.
- `src/cli.ts`: `ladderOf(config.events)`, `headLines(…, ladder)`, the `log` hint and the fold. Tests in
  `cli.test.ts` and `toy.test.ts`.

### Why
- Real output only, and the guide is generic: its toy has no `checkpoint` event, which is how the ladder defect showed.

### What worked
- `npm test` → `ℹ tests 212 ℹ pass 212 ℹ fail 0`; `npx tsc -p tsconfig.json` clean. The doc tests (`node --test
  test/selfcontained.test.ts test/suite-of-your-own.test.ts`) → `ℹ tests 5 ℹ pass 5`.
- With the old `src/cli.ts`, the toy test fails: `- 'missing: no passing pr on this tree (npm run gate -- pr; sent by
  the coordinator)'`, against the old `missing: no passing checkpoint …`.

### What didn't work
- `ConfigError: 03-slow-b.local.mjs: suite test/b: replace of a suite nobody declared`: 03 loads before 10-suites.
  Renamed it to 15.
- `gate: no request r2`: job ids share the request counter (r1, then j2, then r3). The script now reads the ids from
  the submissions.
- The first full capture ran in `/tmp/ctk035/server`, a path with the ticket number. I reran all of it in `/tmp/guide`.

### What I learned
- A plain `.local` file (not a symlink) shows as `NAME -> ?` in the config line.

### What was tricky to build
- Keeping blocks consistent: a block is one run's output. The two narratives that run through several commands keep
  their tree.

### What warrants a second pair of eyes
- **Guide §8.9** now says that a checkpoint whose tree differs only in inert directories (`ttmp/`) still counts.
  That is how `status --head` works (design §7.2). The old text said to resend a checkpoint after a diary entry. It is a
  policy statement for the coordinator to confirm.
- Some examples in §1.3 and §8 come from the shared server running the old code, and so lack the estimates:
  - the `submitted r1265` line;
  - the `explain r1265` output.

  They can be refreshed once the server runs this branch.

### What should be done in the future
- Refresh §1.3's session from the shared server after the restart.

### Code review instructions
- `git show 2e82407`, then `git show d7fb806 -- tools/gate/docs/user-guide.md`.

### Technical details
- Real outputs are kept in `/tmp/guide/out/NN-*.txt` (not committed). The scripts reproduce them; the ids and trees in
  the guide are from that run.

## Step 13: The first session refreshed from the shared server; §8.9's reason

The shared server now runs this branch. With it I refreshed the guide's first session (§1.3) and its follow-ups in §8.6
and §8.7, using one `test` request from this worktree, so that they show the estimates. §8.9 now says why a checkpoint
whose tree differs only in inert directories still counts.

### Prompt Context
**User prompt (verbatim, from the coordinator):** "the shared server on uu now runs your branch (003b28b), restarted
just now; both hosts are idle. Decisions: 1. **Guide §8.9: accepted.** A checkpoint whose tree differs only in inert
directories counts, because the fingerprints are what the evidence rests on. Keep the text as it is; make sure it says
*why* (the fingerprints of every suite are unchanged). 2. **Refresh the two shared-server examples** (§1.3's submission
line and §8.6's `explain`) with this server, so they show the estimates. You may send at most two small `test` requests
from your worktree for this (no checkpoint, no pr, no server commands). Remove anything temporary afterwards. Then run
the doc tests and `npm test` in tools/gate, add a short diary step, commit, and push. Report the new head and the two
captured lines."
**Assistant interpretation:** Add the reason to §8.9. Send one `test` to refresh the session's examples, then clean up.
**Inferred user intent:** The guide's main example shows what the server now prints.
**Commit (code):** see below (docs only).

### Evidence and commits
- One request, `r1310`: the session's change recreated as a temporary file, `apps/typed/test/example.test.ts`
  (`assert.equal(2 + 2, 5)`), sent with `npm run -s gate -- test --base 003b28b --detach`. The file was removed
  afterwards; `git status` showed only the guide.
- Captured from the server:
  - `submitted r1310: test ctk-035/gate-usability: 1 items, expected under a minute (measured times)`;
  - `explain r1310` → `expected to end in under a minute (measured times), if nothing more urgent arrives`;
  - `wait` → `FAIL … after 0:06 … checks-off 35 (1 failed)`;
  - `status`, `ledger` and `log` of `r1310` (read-only).
- The guide: §1.3's `plan`, submission and `wait` blocks; §8.6's `explain`; §8.7's `status`, `ledger` and `log` (the
  same request); §8.9's reason. All `r1265` references are gone except §8.9's `status` listing from another worktree,
  which is its own example.
- Doc tests: `ℹ tests 5 ℹ pass 5`. Type-check clean. `npm test`: `ℹ tests 212 ℹ pass 212 ℹ fail 0`.

### Noteworthy decisions or failures
- The session's narrative (plan, submit, wait, then the §8.7 reads) is one request. So all of its blocks were
  refreshed together, not only the submission line. That way one id and one tree run through it.
- The plan now carries `--base 003b28b` as well as the submission, since this worktree's branch is not main. The
  sentence about `--base` moved to the plan's paragraph.

### Remaining requirements and next action
- None from this round; the coordinator runs the PR's gate.

## Step 14: Review of PR #34: status --head and the configuration; the old-tree limit of §7c

A review found a gap in item 6. `status --head` counted a request whose tree differs only in `ttmp/`, but a
worktree's `.local` scripts live there and enter every fingerprint. The fix compares the configuration hash each
request was planned with against this checkout's, for exact-tree matches too. The design was amended first (§7.3a). The
review's second point, old trees and the stop delivered inside their handler gap, is stated as a known limit in
§7c.3a after reading the old `job.ts`.

### Prompt Context
**User prompt (verbatim, from the coordinator):** "PR #34 is open (PR gate r1312 passed). A review of the code found a
gap in item 6 that this PR introduces. Fix it before merge. **The gap:** `status --head` counts a request whose tree
differs from HEAD's only in inert directories (`ttmp/`). But a worktree's `.local` gate scripts are usually links into
the ticket under `ttmp/` (`gate link ttmp/…/gate`), and they enter the configuration and so every fingerprint. If such
a script is edited after a checkpoint, the tree differs only in `ttmp/`, yet the checkpoint no longer proves it, and
`status --head` would still count it. **Fix it at the cause.** The principle stays: evidence rests on fingerprints. An
inert-only difference may count only when the configuration the request was planned with is the same as the current
one. Requests already record their config hash (`config 4c5465a6fc819cd0: …` in the server log); compare that. If you
find a cleaner rule that is just as sound, use it and say why in the design doc. Design first: amend §7.3a (or the
relevant section) before the code. **Test:** a checkpoint on a tree, then a `.local`-linked script under `ttmp/`
edited; `status --head` must no longer count it, and must say why (e.g. `its configuration differs`). It must fail
without the fix (check by reverting). **Also, a smaller point the same review raised:** trees whose `job.ts` predates
this PR still have the old gap between writing `status.json` and installing signal handlers. The executor's new poll
can deliver a pending stop inside it, and such a job ends `infra` rather than `stopped`. No fix is needed if that is
the case, but state it in the design doc's §7c as a known limit for old trees. Verify it by reading the code. Then run
`npm test` in tools/gate and the type-check, add a diary step, commit and push. Don't touch the server. Report the
commit, the test's failure before the fix, and whether `cli.ts`/`types.ts`/`job.ts` changed: that decides whether the
PR gate reruns everything."
**Assistant interpretation:** Gate counting on the configuration hash; prove it with a toy test; document the
old-tree limit.
**Inferred user intent:** `status --head` never counts evidence that the fingerprints do not support.
**Commit (code):** fcf11a2 — "gate: status --head counts a request only under this checkout's configuration (CTK-035
item 6, PR #34 review)"; design 94c77aa.

### What I did
- Design 94c77aa:
  - §7.3a's new bullet gives the rule and why it covers exact-tree matches too (`.local` links are git-ignored and may
    point outside the tree).
  - §7c.3a gives the old-tree limit, from `git show 0f28126:tools/gate/job.ts` lines 163–172: `status.json`, then
    `new Registration` (sync `mkdirSync`/`writeFileSync`), then the handlers.
- `src/cli.ts`:
  - `HeadEntry.configNote`;
  - `headLines` counts only `proves(e)` (passed, whole plan, no `configNote`) and prints the note;
  - `headStatus` sets the note from `v.config` against `config.hash`: `its configuration differs: config X, this
    checkout's Y`, or `its configuration is not recorded`.
- Tests:
  - `toy.test.ts`: the new test (a `.local` script linked from `ttmp/T-1`, a test planned with it is counted, the script
    edited, then not counted with both notes). The existing head test's requests now carry the toy's config stamp.
  - `cli.test.ts`: a `configNote` case.
- Docs: cli.md's `status --head` bullet and guide §8.9.

### Why
- Design §7.3a: the configuration hash is coarse but sound. A per-suite comparison would be more precise and is not
  needed for the question `status --head` answers.

### What worked
- Before the fix (the test written first, then again with `src/cli.ts` stashed): `✖ toy: status --head counts a
  request only under this checkout's configuration …` with `actual: '… (its tree differs only in ttmp/)\nproven on
  this tree: test (r1)\n…'`.
- After: `✔` (574 ms). `npm test` → `ℹ tests 213 ℹ pass 213 ℹ fail 0`; type-check clean; doc tests `ℹ pass 5`.

### What didn't work
- N/A

### What I learned
- The existing toy head test sent requests without a config stamp. Under the new rule they would read `its
  configuration is not recorded`; a real client always stamps its requests.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- The rule also applies to another worktree's request on the same tree. A coordinator's `pr`, sent with the tracked
  configuration only, does not count for a worktree that has `.local` links. That is correct, because the worktree's
  configuration defines more or other suites, and the note says why.

### What should be done in the future
- N/A

### Code review instructions
- `git show 94c77aa fcf11a2`.

### Technical details
- Files changed by this review fix: `src/cli.ts`, `test/cli.test.ts`, `test/toy.test.ts`, `docs/cli.md`,
  `docs/user-guide.md`; not `types.ts`, not `job.ts`.

## Step 15: PR #34: the tree hash and git's racily clean entries (CI); status --head and a command's campaigns (review)

Two more fixes for the PR, each designed first in the design doc, committed with a test that fails without it. A: CI
run 48125799418 failed in the `status --head` toy test because `treeInfo` gave two trees the same hash. It runs `git add
-A` on a copy of the index, and the copy's new modification time turned off git's racy-entry check. That is a
fingerprint correctness bug from before this PR. B: review comment 4845376918. `status --head` counted a passing `pr`
request while the campaign sent with it was running or had failed. Now each request records the command it came with,
and an event is proven only by all of a command's requests.

### Prompt Context
**User prompt (verbatim, from the coordinator):** "two more things for PR #34, on top of the `.local`-config item I
sent. All three go in this PR. **A. CI failure (GitHub run 48125799418).** `not ok 204 - toy: status --head lists the
requests on this tree …` at `test/toy.test.ts:608`: `assert.equal(new Set([before, elsewhere, now]).size, 3)` got `2
!== 3`. It passes locally. My hypothesis, to verify, not assume: `cache.ts:33` `treeInfo()` copies the real index with
`copyFileSync` and runs `git add -A` on the copy. Git's racy-clean protection re-hashes an entry whose mtime is not older
than the index file's own mtime; the copy gets a new mtime, so that protection is lost, and a same-size edit (`42\n` →
`43\n`) made within the same filesystem timestamp tick as the index write (Linux file times are coarse, a few ms) is
taken as clean: the tree hash is stale, and in principle evidence is reused for a tree that was never checked. If
confirmed, fix it at the cause (keep the index's atime/mtime on the copy, e.g. `utimesSync` from the real index's stat,
or another way git's racy check stays intact). The test must be deterministic, not timing-dependent: set the edited
file's mtime equal to the index's mtime with `utimesSync`, then show that `treeInfo` sees the edit with the fix and
misses it without it. Check `cache.ts` for any other index copy with the same problem. Note in the design doc that this
bug predates the PR and was exposed by the new toy test. This is a correctness fix for fingerprints; say so plainly.
**B. Review comment 4845376918 (`src/cli.ts:543`, "Include required campaigns before declaring the PR gate
complete").** Verbatim: "For a C-front-end change, `plan()` in `src/plan.ts` creates both a `pr` request and a separate
required `campaign` request for Csmith, and `submitPlanned()` waits for both when determining the command's exit status.
Here, however, a passing `pr` request alone produces `missing: nothing`, even if its campaign is still running or has
failed. This makes the new handover check report completion when the original PR command would not pass. Track the
requests belonging to the complete PR submission and require its mandatory campaigns to pass before reporting that
nothing is missing." Verify it, and fix it so that `status --head` counts an event as proven only when every request
its submission required passed: its campaigns count too (if one is still running, the line says `running`; if one
failed, it says what failed). Add a test that fails without the fix. Then draft a one-paragraph reply for the thread
(I post it). For A, B and the `.local` item: design first (amend the design doc, then code), one commit each, with a
test that fails without its fix. Then `npm test` in tools/gate, the type-check, a diary step, and push. Report: the
commits, each test's failure before its fix, the reply text for B, and which of `job.ts`/`types.ts`/`verdict.ts`/
`cache.ts`/`inputs.ts` changed (that decides how much the PR gate reruns)."
**Assistant interpretation:** Verify A's mechanism, fix it in `treeInfo` with a deterministic test. Verify B, record
each request's submission, and group by it in `status --head`. Design first, one commit each.
**Inferred user intent:** The handover check and the tree hash never claim more than the gate has checked.
**Commit (code):** ecd5fbd: "gate: the tree hash sees a same-size edit made in the index's own tick (git's racily clean
entries)"; d67b99a: "gate: status --head proves an event only when every request its command sent passed (PR #34
review 4845376918)".

### What I did
- **A, verifying the mechanism.** A scratch script (`/tmp/racy/check.ts`, outside the repository):
  - a commit, the file's and the index's mtime set to the same second, a same-size edit that keeps that mtime;
  - `git diff-files` printed `"a.txt\n"`;
  - `treeInfo` printed the same hash before and after the edit (`0dbab03f…` twice: `MISSED THE EDIT`).
- **A, the clock in CI.** This machine's git 2.43.0 compares nanoseconds: with ctime off, a change of mtime from T.3 to
  T.6 within one second is listed by `git diff-files`. The CI test job's git is 2.56.1
  (`gh run view 48125799418 --log`: `git version 2.56.1`), and the test took 146.6 ms there. I did not establish the
  exact timing in CI; the design doc says so.
- **A, other copies:** the only index copy in the repository is `treeInfo`.
- **A, the fix:** `statSync(real)` before the copy, then `utimesSync(copy, t, t)` with `t =
  floor(mtimeMs / 1000)`. That is never later than the real time, so git treats as racy at least the entries it would
  treat as racy against the real index.
- **A, the test:** `cache.test.ts`, deterministic.
  - It sets `core.trustctime false`, since a test cannot set ctime, and sets the file and index mtimes to one whole
    second.
  - The expected hash comes from an index built from nothing.
  - Design §7d.
- **B, verified by reading the code:** `plan.ts` 232–256 (the campaign requests), `submitPlanned` → `waitFor`
  (`pass = v.state === 'done' && judged.ok` for each), and `headLines` grouping by `v.event`.
- **B, the record:** `RequestSpec.submission` (`event`, `size`, `first?`) and `RequestView.submission`
  (`scheduler.ts` view).
  - `submitAll` in `cli.ts` stamps them; `submitPlanned` uses it.
  - `headLines` groups by `submission.first ?? id`; a group proves its event when complete and every member counts.
  - `headStatus` sets `submissionNote` for a request without a record whose event's `campaigns` is not `none`.
- **B, tests:**
  - `toy.test.ts`: the toy server's `Local` executor gets a `records` function, because Local keeps none and status
    --head judges by records. The campaign job holds on a release file, so the test needs no timing.
  - `cli.test.ts`: four `headLines` cases and a `submitAll` test.
  - Design §7e. Docs: cli.md and guide §8.9.

### Why
- A: the copy must keep git's guarantee that any edit after the index was written is seen. A time that is never later
  than the real one keeps it; an exact copy is not needed.
- B: `status --head` answers the question the command's exit status answers. The submission record is the client's
  knowledge, so the reader does not have to guess it from task names and times (design §7e.4).

### What worked
- A before the fix:
  `✖ tree hash: a same-size edit in the index's own tick is seen …`, `actual:
  '0dbab03f1ef78d7501283de309b160d31af8d599'`, `expected: 'ccf556f329ddf6486eddd3106e70ec3cfba58d44'`. After: `✔`.
- B before the fix (`src/cli.ts` stashed, types and view kept):

  ```
  pr          PASS        r3     after 0:00, 3 items; under a minute ago
  campaign    RUNNING     r4     0 of 2 items have an outcome; …
  proven on this tree: test (r1), pr (r3)
  missing: nothing: pr passed on this tree (r3)
  ```

  After: `✔`.
- `npm test` → `ℹ tests 216 ℹ pass 216 ℹ fail 0`. The type-check is clean, and the doc tests give `ℹ pass 5`.

### What didn't work
- The first toy server config put `g.event.replace('pr', …)` in `02-server.mjs`:
  `Error: 02-server.mjs: event pr: replace of an event no file before this one declared (files load by number; …)`.
  I moved it to `95-campaigns.mjs`.
- The first B toy run showed the campaign as PASS although the server's verdict was `fail`. `c.records(r4)` was
  `null`, because Local keeps no records, and `judgeRequest([])` is ok. The test now gives the toy server records.
- The first incomplete-submission unit case expected `missing: no passing pr`, but the ladder had a checkpoint. I gave
  the case a test-and-pr ladder.

### What I learned
- `status --head` (and `waitFor`) judge a request by its records, not by the server's verdict. A request without
  records is judged ok, which only an in-process `Local` executor produces.

### What was tricky to build
- A deterministic racy-git test: ctime cannot be set, so `core.trustctime false`. Whole-second times are exact for
  both nanosecond and second builds of git.

### What warrants a second pair of eyes
- B's rule for requests without a record. A `pr` sent by an older client, including the PR gate's own request until
  the coordinator's client has this change, is not counted where `pr` plans campaigns. That is sound but stricter
  than before.
- A: rounding down to the second makes git compare by content the files recorded in the index's last second. That is
  a small cost.

### What should be done in the future
- N/A

### Code review instructions
- `git show ecd5fbd d67b99a`.
- Run `node --test test/cache.test.ts` and `node --test --test-name-pattern="status --head|submitAll" test/toy.test.ts
  test/cli.test.ts`.

### Technical details
- Files changed by A: `cache.ts`, `test/cache.test.ts`.
- Files changed by B: `src/types.ts`, `src/scheduler.ts`, `src/cli.ts`, `test/toy.test.ts`, `test/cli.test.ts`,
  `docs/cli.md`, `docs/user-guide.md`.
- Unchanged by all three fixes: `job.ts`, `verdict.ts`, `inputs.ts`.
