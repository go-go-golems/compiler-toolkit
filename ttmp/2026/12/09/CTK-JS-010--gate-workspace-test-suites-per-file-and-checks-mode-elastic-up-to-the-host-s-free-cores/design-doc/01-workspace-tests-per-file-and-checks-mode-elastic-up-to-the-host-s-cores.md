---
Title: Workspace tests per file and checks mode, elastic up to the host's cores
Ticket: CTK-JS-010
Status: active
Topics:
    - compiler
    - gate
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "The gate runs a workspace's tests as one elastic job whose items are its test files in each checks mode, read from the workspace's own npm test script; grants bounded by the host's cores and the job's batches; the type-check is its own suite."
LastUpdated: 2026-12-09T15:30:25.157319699-05:00
WhatFor: ""
WhenToUse: ""
---

# Workspace tests per file and checks mode, elastic up to the host's cores

## 1. The problem

A workspace's tests (`test/<ws>`, `.gate.d/10-suites-packages.ts`) were one job with one item: `npm test`, which
type-checks, runs every test file with checks off (`node --test --test-concurrency=$CTK_TEST_JOBS test/*.test.ts`),
then again with `TK_CHECKS=1`. Its workers were granted once, at the job's start (`upTo: 8`, no `batch`), and kept
until it ended. On 2026-12-09 j2957 (apps/js, PR #50's checkpoint) started with 4 of uu's 16 cores because other jobs
were queued, and kept 4 for about 19 minutes while uu went idle. The job database shows the shape (main's trees,
2026-12-09): apps/js x64 806 to 1050 s with 4 to 8 workers, using 3.3 cores on average; apps/c 232 to 385 s on 4;
apps/wasm 90 to 143 s on 4 (x64) and 99 s on bling. Inside one job, the checks-on run starts only when every
checks-off file has ended, so the slowest file of each mode is paid twice in sequence.

The user: "isn't that something that could be split out / parallelized more? most of uu is idle rn", and "can we
elastically go beyond 8? might as well use the max if they are free".

## 2. Principles

1. **One description of what a workspace's tests are.** The files, node's flags and the checks modes are the ones the
   workspace's `npm test` runs; the gate reads them from that script, and a person running `npm test` by hand runs
   the same thing. Nothing in `.gate.d/` repeats a glob.
2. **The gate's existing elastic mechanism, not a new one.** CTK-041 made a suite with a lister, `report: 'records'`,
   `upTo` and `batch` elastic while running (the C corpora use it). The workspace tests become such suites; the
   scheduler, the executor and `batches.ts` are reused.
3. **Counts keep their meaning.** A record key is a checks mode (`checks-off`, `checks-on`); its count is the sum over
   the mode's files, as it was when `node --test` summed them.
4. **A failure names its file and mode**: the ledger lists the item, `checks-on/test/whole.test.ts`.
5. **A grant never exceeds what can be used**: the host's cores, the job's batches.
6. **The old path goes** (AGENTS.md, refactors): no flag to run `npm test` whole.

## 3. Interfaces

### 3.1 The runner: `tools/gate/node-tests.ts`

Run in the workspace's directory:

```
node ../../tools/gate/node-tests.ts --list-items     the items, one per line; runs nothing (the suite's `list`)
node ../../tools/gate/node-tests.ts --jobs {jobs}     runs GATED_ITEMS (every item without it) (the suite's `argv`)
  --script NAME                                       the package.json script to read (default: test)
```

It reads `scripts.test` from the workspace's `package.json`: `&&`-joined parts, each either `npm run check` (skipped:
the type-check is `typecheck/<ws>`'s) or `[VAR=value …] node <flags> --test [${CTK_TEST_JOBS:+…}] <globs>`, one per
checks mode. Anything else (a pipe, a quote, a reporter of its own, two runs of one mode) is an error naming the part,
so a script the runner cannot read fails the lister, and with it the request, before anything runs. The mode is
`reporter.ts`'s `checksMode` of the part's environment.

To run, it groups the items by mode and runs `node <flags> --test --test-concurrency=<jobs> <files>` once per mode,
with the spec reporter on stdout and the gate's `reporter.ts` on stderr (the same pair job.ts injected through
NODE_OPTIONS for `node-test`). Under the gate it exits 0 when every item it ran has a line in GATED_RESULTS: a failing
test is in the records; an item with no line (a crash, a kill) makes it exit 1, and its item is `did not report`.

### 3.2 Items and record keys

- **Item**: `<mode>/<file>`, the file relative to the workspace: `checks-off/test/opt.test.ts`. This is exactly the
  name `reporter.ts` already wrote for each file, so the runner's lines need no new format.
- **Record key**: the mode. The expectations are unchanged: `expect: { 'checks-off': at(321), 'checks-on': at(320) }`
  for apps/js; apps/query's modes still run different files (`test/*.test.ts` off, `test/checks.test.ts` on); apps/tensor
  has `checks-on` only. A test in tools/gate checks that every TESTS entry's expect keys are its script's modes.
- Order: the lister gives the script's runs in order, each run's files sorted. The server then starts a suite run one
  item per process (`batch: 1`) longest first (§4a).

### 3.3 The suites

`test/<ws>` becomes:

```ts
argv: ['node', '../../tools/gate/node-tests.ts', '--jobs', '{jobs}'],
list: ['node', '../../tools/gate/node-tests.ts', '--list-items'],
report: 'records',
jobs: t.jobs ?? 2,      // the least, as before
upTo: 16,               // every core of the largest host; the grant is bounded below (§4)
batch: 1,               // one test file per runner process
inputs: { ...t.inputs, paths: ['tools/gate/node-tests.ts', 'tools/gate/reporter.ts'] },
```

No `env: { CTK_TEST_JOBS }` and no `npm: true` (it no longer runs through npm). The runner and the reporter are
declared inputs: the enforced job runs them from its copy of the tree.

**`batch: 1`.** A runner process costs its own start (node, type stripping of node-tests.ts), node --test's parent and
the file's child: measured on the laptop, `node --test` of an empty file takes 0.12 s of wall time and 70 MB, a small
toolkit file 0.17 s. The workspace files take seconds (apps/wasm) to minutes (apps/js), so one file per process costs a
few percent at most, and gives the scheduler the finest grain: a batch is the unit that grows, shrinks, and is
requeued when stopped.

### 3.4 The type-check

`typecheck/<ws>` (`npm run check`, `report: 'exit'`) was dropped by the planner wherever the workspace's tests ran,
since `npm test` type-checked first (`src/plan.ts`), and its tiers were `quick` only. The runner skips `npm run
check`, so the planner no longer drops it and its tiers are every tier the tests have (`quick`, `affected`, `full`).
It runs on x64 only, as before: a type-check does not depend on the architecture.

## 4. How many workers

What the code did before this ticket (`src/scheduler.ts`):

- At a batched job's start, the scheduler tries `w = jobs+1 … upTo` and stops when the charge does not fit. An
  unmeasured job is charged its width, `min(w, cap(h))`, so the charge stops growing at the host's capacity and the
  loop runs on to `upTo`. The running-job growth (`resize`) is the same: `room` is never smaller than a width already
  equal to the capacity (the headroom is 0 for a job as wide as the host). A measured charge is capped at the host's
  cores too. **So nothing capped a grant at the host's cores**: with `upTo: 38` an idle uu would grant 38.
- Nor at the job's batches: a 4-item job with `upTo: 16` is granted 16, charged for them, and its measured use is
  divided by 16 workers (`workersMost`) when the model predicts the next one.
- On a shared host (bling) a job is pinned to the CPUs it held at its start (`remote.ts`: `float` is false there), so
  workers granted later share those CPUs.

The rule this ticket makes, in two places:

1. **The scheduler** (`src/scheduler.ts`): a job's grant is at most `min(upTo, ⌈items / batch⌉, cap(h))`, both at
   its start and as it grows: the cores the host may use now (its limit, less what timed runs hold), and the batches
   the job can run at once. *This is the server's code: it takes effect when gated is redeployed.*
2. **The job** (`job.ts`, `batches.ts`): a batched job runs at most as many batches at once as the CPUs it was given
   (`taskset` list), whatever its allowance says. On uu, which floats jobs over all 32 hardware threads, that bound
   is 32 and the scheduler's is the one that binds; on bling, pinned to its start width, it keeps a grant that grew
   later from piling processes onto the same CPUs. This is the job's code, from the tree under test, effective now.

`upTo: 16` in `.gate.d/` is the largest host's cores: with the scheduler's rule a larger number would change nothing
on uu, and until the server is redeployed it keeps main's scheduler from granting more workers than uu has cores.
Grants stay spare capacity: extras are granted only while no ready job of the architecture waits, and taken back
(most extras first) when one waits, as CTK-041 defined.

## 4a. Longest first (a design change during the work)

r2997 measured apps/js on uu: 528 s for a job whose slowest file (`checks-on/test/generic.test.ts`) took 407 s, and
apps/c 253 s against 153 s (`checks-on/test/native.test.ts`): in the lister's order (checks-off files, then checks-on,
alphabetically) the long checks-on files start last. The Done-when asks for about the slowest file's time, so the order
matters as much as the workers.

Neither the lister nor the job knows how long an item takes; the server does: the job database has every item's `ms`
(`items`, by job, family and architecture). So when the server lists a request's suites (`remote.ts`, before it
submits), a demand with `batch: 1` gets its items longest first: the longest time each took in the family's jobs on
that architecture in the last 14 days (`Recorder.itemTimes`), items never measured first of all (a new test file may be
long), ties in the lister's order (`longestFirst`). Only `batch: 1`: with larger batches longest-first would put the
longest items into the same runner process. *Server code: effective after a redeploy*; without a database the order is
the lister's.

## 5. Memory

`whole.test.ts` peaks at about 2.7 GB. With 16 files of apps/js at once on uu (62 GB), the worst case is far below
the host; the measured peak of the job's process tree is in the diary (`npm run gate -- db`, `peak_rss_kb`). The
scheduler's memory plan already scales a job's predicted memory with its workers (per-worker figures, CTK-041 §4.2).

## 6. bling's cores (scope addition, the user, 2026-12-09)

The gate gets bling's 10 Cortex-A725 cores (CPUs 0-4 and 10-14: `CPU part` 0xd87, MAXMHZ 2808), not CPUs 0-3; the
10 Cortex-X925 (CPUs 5-9 and 15-19: 0xd85, 3900 MHz) stay for the user's other work and for timed AArch64 runs, pinned
to CPU 7. `shared: true` is kept. The server schedules with them after a redeploy. The simulated cluster
(`sim/model.ts`) keeps its own frozen bling of 4 cores: its scenarios are about the scheduler, not today's hosts.

## 6a. A job's key leaves out what only schedules it (scope addition, the user, 2026-12-09)

A demand's key is its family, variant, architecture and fingerprint (`src/scheduler.ts keyOf`); the fingerprint hashes
the suite's definition (`inputs.ts`, `DEFINITION`), which held `jobs` and `timeout`. On 2026-12-09 #50's checkpoint
r2965 re-ran apps/js on both architectures (about 19 minutes each) because a commit changed only its `timeout` (35 to
40): its key went from `test/apps/js||x64|79f6101a1d6ebb64` (j2957) to `…|5275a37ffae5e204` (j2966).

The definition hashed is now `cwd`, `argv`, `list`, `env`, `report`, `engine`, `prefix`: what runs and how it reports.
Left out: `timeout`, `minutes`, `jobs`, `upTo`, `batch`, `memoryHeavy`, `tiers`, `optIn`, `failuresAllowed`, `expect`
(the last two judge records afterwards; `minutes` and the hints were never hashed). The fingerprint's schema becomes
`ctk-inputs/5`.

Worker counts reach runners only as the `{jobs}` placeholder (`--jobs {jobs}` in the spec, corpus, real-world and test
runners' argv; `CTK_TEST_JOBS` before this ticket). The placeholder is hashed as written, not its value, and a value
was never stable: an elastic job's `{jobs}` is its grant. No lister takes `{jobs}` (`.gate.d/`: every `list` argv), so
no item list depends on it; runners use it as their parallelism only, and their items' outcomes do not depend on how
many run beside them. So no suite keeps a count in its key. `data`, `fetch`, `inputs`, the tools and the architecture
stay in the key by their own parts. `expect` is not in the key, as before: a reused item's records are judged against
the expectations the request was submitted with, so a raised count is still enforced; putting it in the key would
throw evidence away at every count raise.

Changing the hashed definition changes every suite's fingerprint once: all evidence gathered before is stale when this
lands (the pull request says so).

## 6b. The recorded plans are regenerated by one command (scope addition, the user, 2026-12-09)

Before: `test/plan.test.ts` held an EXPECTED table (each 2026-12-07 pull-request case's `test` and `checkpoint` suites
as one token string), and `test/same-plans.test.ts` compared a snapshot against `fixtures/plans-phase7.json` (the
planner before CTK-029 phase 7's move into `.gate.d/`) with a hand-kept list of each later ticket's "differences"
(eleven by now). Every pull request that added or moved a suite edited both, and #49, #50 and #51 conflicted in them.

After:

- **One data file**, `tools/gate/test/fixtures/plans.json`, written by **`npm run -w tools/gate plans:update`**
  (`node test/plans.ts --update`) from the current `.gate.d/`: for each of the 19 cases (the nine pull requests and
  phase 6's ten single files) and each event, the demands in one line each (`test/apps/c @x64 required cores 4-16
  batch 1 listed`), the suites left for `--engines`, or the event's refusal; and every family in one block (its
  architectures, cores, minutes, timeout, tiers, whether on request, and its resolved inputs with the definition
  hash). Arrays are one element per line, so a review diff and a merge conflict are per demand.
- **`test/plans.test.ts`** compares the current planner with the file and, on a mismatch, prints per case and event
  the demands added and removed (and per family the fields that changed), then the command to run. A change to what is
  planned is thus a diff of the data file in review; nothing absorbs it silently.
- **A merge conflict in the file is resolved by taking either side and running the command** (its header says so, and
  the gate's README).
- The rules stay code, in `plan.test.ts`: `pr` requires everything a change reaches and recommends the rest, Csmith
  once; `test` and `checkpoint` take a fraction (the phase-4c bounds); nothing below `pr` takes every suite; the slow
  engines only on request.

**same-plans: retired.** Its job was CTK-029 phase 7's: prove that moving the configuration into `.gate.d/` changed
nothing. That move is long done; since then every ticket appended a "difference the move meant" (eleven), so the test
became a hand-written changelog whose normalisations hide exactly the changes a reviewer should see, and a merge
hazard. Its useful half (every family's resolved inputs and every event's plan for the 19 cases) is now in the
regenerated snapshot, where a change shows as a diff; its history (`fixtures/plans-phase7.json`, the differences) stays
in git. `test/plan-snapshot.ts` goes with it; the case list (`ONE_FILE`) moves to `test/plans.ts`.

## 7. Alternatives considered

- **Declare the files and modes in `.gate.d/`** (a glob per mode beside each TESTS entry). Rejected: a second
  description that drifts from `npm test`; the runner reading the script cannot.
- **Make each workspace's `npm test` call the runner.** Rejected: the published toolkit's package would name a tool of
  this repository, and a person's `npm test` would change for the gate's sake.
- **Keep `npm test` whole and only raise `upTo`.** Rejected: the grant is still fixed at the start, which is the
  problem measured in §1; the checks-on run still waits for the checks-off run.
- **Remove `${CTK_TEST_JOBS:+…}` from the scripts.** Rejected for now: it is harmless by hand (a person may bound node's
  concurrency with it), the runner ignores it, and editing 16 package.json files changes the fingerprint of every
  suite that reads them (the spec suites, the corpora), which would cost a full re-run for no behaviour.
- **Delete the `node-test` report kind.** Rejected: `stress/js-gc` is a `node --test` command run whole and uses it, and
  the scheduler scenarios simulate a frozen configuration (`sim/config.json`) whose workspace suites are `node-test`.
  It stays a report kind for a `node --test` command run whole; the workspace suites no longer use it.
- **One process per mode with node's own concurrency, resized**: node --test cannot change its concurrency while it
  runs; batches can.
- **Order items longest first in the lister** (by file size, or a hint in the workspace): file size says nothing
  (apps/js's whole.test.ts is one of its smallest and among its slowest); a hint goes stale. The server's measured times
  (§4a) do not.

## 8. Implementation plan

1. `tools/gate/node-tests.ts` and its tests (parser, lister, runner, items, exit status, a failing file's record).
2. `.gate.d/10-suites-packages.ts`: TESTS suites as above; typecheck tiers; `90-events.ts`'s comment.
3. `src/plan.ts`: no pruning of the type-check; the recorded plans (`test/plan.test.ts`, `test/same-plans.test.ts`).
4. `src/scheduler.ts`: the grant rule; `job.ts`/`batches.ts`: batches at most the CPUs; tests in `elastic.test.ts`.
5. bling's cores in `01-hosts.ts`; docs (user guide §3, config-api `upTo`/`batch`, scheduler.md, README).
6. Measure on uu and bling through the gate: wall times, workers, peak memory, before and after.

## 9. Open questions

- Longest-first for batched suites with `batch` > 1 (spread the long items over the batches): not needed by this ticket.
- The scheduler's per-worker model learns from jobs whose grant exceeded their batches until the server is redeployed.
