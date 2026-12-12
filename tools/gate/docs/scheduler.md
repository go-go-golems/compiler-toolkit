# gated: one scheduler for every agent's test requests

`gated` takes test requests from any number of agents and decides what runs where and when, on a set of hosts and
other resources. This page is the design-level explanation of the scheduler; how to use the gate is
[`user-guide.md`](user-guide.md), its commands [`cli.md`](cli.md), and a `.gate.d/` script's API
[`config-api.md`](config-api.md). It is built around three ideas: checks are families of items, evidence is kept per
item, and a request says how urgent it is.

## What is here, and what is not

**Here, and tested:**

- `src/scheduler.ts`: the scheduler core. A state machine with no clock and no processes of its own.
- `src/catalogue.ts`: the check families, generated from the repository's configuration (`.gate.d/`: suites,
  campaigns, the timing family, proposals).
- `sim/`: a simulated cluster with a virtual clock, a model of this repository's hosts and items on a catalogue of a
  frozen copy of its configuration (`sim/config.json`), and 28 scenarios.
- `src/local.ts`, `src/server.ts`, `src/client.ts`: the same core with a real clock, real processes on one machine,
  and a socket so that a request outlives the client that submitted it.
- `src/plan.ts`: the planner. An event and a change become demands, by the configuration's event
  table (this repository's `.gate.d/90-events.ts`): `npm run gate -- plan EVENT [--base REV]` prints them for the worktree, with no server.
- **The service**: the server on uu (`src/server.ts` with `src/remote.ts`), one executor per host
  (`src/hostd.ts`) running one `<gate>/agent.ts --job` per job (`job.ts`) in the tree, and `npm run gate --
  EVENT` as its client (`src/cli.ts`, judging with `src/verdict.ts`). "Running it on uu and bling" below.
- **Quiet timing**: while a timed job holds a timing slot on a host, other work there keeps to `quietCores` and
  memory-heavy jobs wait (scenario `quiet-timing`); `tools/bench/uu.sh` submits `timing` requests, each a build and
  one timed job per item, spread over the slots (CTK-043, "Timing slots" below).
- **Evidence across trees**: every suite declares its inputs (`tools/gate/inputs.ts`), every suite's job runs
  enforced, and the server keys evidence and sharing by the inputs' fingerprints (`REUSE`), with a 5% audit at `pr`
  and a 7-day expiry. "Evidence across trees" below.

**Not here:**

- **Some families have no runner**: Csmith (its runner is a script outside the configuration), the corpus build of `build-once`, the P4 board.
  The client reports them and does not submit them.
- **The simulation's items** come from model listers (a workspace's test files, 240 spec scripts, as many items as
  the configuration's suites expect to pass); the real ones are listed on uu before a request is submitted. `vv` is an imagined
  second x86-64 machine.
- **"Today" is an approximation.** See "The comparison with today's gate".

## Try it

```sh
npm install
npm test                       # type check, core tests, the catalogue, every scenario, real-process and socket tests
npm run scenarios              # every scenario: story, expectations, requests, hosts, timeline
node sim/run.ts --list
node sim/run.ts merge-day sick-host
npm run report                 # writes out/SCENARIOS.md
```

Node 22.18 or later runs the TypeScript directly. There are no runtime dependencies.

## What to test: the planner

`npm run gate -- plan EVENT` prints what an event requires of the worktree (`--head REV` for a commit, `--base REV`
for what it is measured against, `--json` for the requests). The table is the configuration's (`g.event`; this repository's `.gate.d/90-events.ts`):

| Event | Sent by | What it runs | Csmith |
|---|---|---|---|
| `test` | an agent, while iterating | type-checks of what the change reaches; tests of the workspaces it changed; spec natively and the benchmarks' checksums when the change reaches them | no |
| `checkpoint` | an agent, at a milestone | `test`, the tests of every workspace the change reaches, SQLite, Lua, zstd and Doom natively, the corpora of a changed front end | no |
| `pr` | the coordinator or the user | every suite the change reaches, required; the rest recommended within 30 minutes | 440 seeds, once, when apps/c is reached (each declared campaign whose workspaces the change reaches) |
| `integrate` | the coordinator, on a combined branch | as `pr`; it names the demands whose inputs are equal on a part's tree | as `pr`, none if every part ran its campaign |
| `timing` | an agent or the coordinator | `bench/timed:build` on the gate's cores, then `bench/timed`, one job per item, each on a timing slot | no |
| `sweep`, `campaign` | a schedule, or the user | what the change reaches, on the engines asked for, in pieces; a Csmith campaign | `campaign` is one |

Nothing below `pr` selects every suite (`mayTakeEverything: false`: the planner refuses a plan that would); the slow engines only with
`--engines`; a `pr`'s ledger (`Scheduler.ledger`) lists every required item, and one without an outcome is `error` or
`not-run`, never a pass.

## How it decides

| Question | Rule |
|---|---|
| Does this need to run at all? | Not if every item already passed on the same inputs (evidence), and not if a queued or running job covers it (the request attaches). Otherwise a job for the remainder only. |
| What is "the same work"? | Family, variant, architecture, and the fingerprint of the check's declared inputs on the request's tree (`tools/gate/inputs.ts`), or the tree itself: the policy's `keyBy`. `REUSE` (what the server runs) keys by inputs, so two branches that differ in unrelated files share work; `SERVING` keys by tree. A fingerprint ending in `?` (unpinned data, unknown toolchain) is always keyed by tree. |
| How old may evidence be? | Seven days (`evidenceMaxAgeMs`); older evidence is not used. |
| Is evidence from another tree trusted? | Under `REUSE`, a `pr` request re-runs a random 5% (at least one) of the required items it would take from another tree's evidence (`audit`). An item that does not pass fails the request, with a note naming who proved it on which tree (`view.audit.disagreed`), and drops that work's evidence. |
| Who goes first? | The rank of the most urgent request waiting for a job: `timing`, `test`, `checkpoint`, `integrate`/`pr`, `sweep`, `campaign`. |
| Among equal ranks? | Start-time fair queueing over requests. Of two that arrive together the one with less work left per unit of weight goes first (an `integrate` of n parts weighs n); a requester's next request queues behind other requesters'. |
| Can a class starve? | No. Each five minutes a job waits raises it one rank. |
| Can a wide job starve? | No. The first job that cannot start reserves its start; later jobs run only where they do not delay it (EASY backfilling). |
| How much of a host does a job count? | Its **charge**, not its width (CTK-040). A job is still given its width (its suite's `jobs:`, which is also its runner's `--jobs {jobs}`), but it counts what its family was measured to use on that host: 1.1 × the largest 90th-percentile thread count of 10-second windows over the family's last five jobs of 30 s or more, divided by the host's hardware threads per core (2 on uu). The charge is at least 0.25 and at most the host's cores; it may exceed the width, since a runner that sizes itself from the CPUs it sees (`node --test` without `--test-concurrency`) uses more than it was given once jobs float. A family never measured is charged its width; a timed job its width; on a host paused by CPU pressure or with a timed run, the larger of its width and its measured use. The `TODAY` and `slots` policies charge the width. The figures come from the job database at the server's start and from each job's end. |
| What keeps the overcommit safe? | CPU pressure on the gate's CPUs (CTK-044): from `/proc/schedstat`, every 10 s, the executor takes each gate CPU's run-queue wait (the time tasks waited to run there) as a share of the interval, at most 1, and reports their mean over the gate's CPUs less the timing groups held then (`cpuWait`). At 20 % a host is paused, new jobs there are charged their width, until it is at 10 %. The host's PSI (`/proc/pressure/cpu`, `some avg10`) is recorded beside it and acts on nothing: it counts tasks waiting on any CPU, the user's work on bling's X925s and a job's own processes queued behind each other included (on bling it read 46-57 % with one job on 4 of 10 gate CPUs and paused the overcommit, which took every elastic extra back). Memory is planned: a job starts only if the predicted peaks of the host's jobs (1.1 × the family's largest peak RSS of its last five jobs; unmeasured, the host's budget per core × width) fit 80 % of its memory, and if its free memory less the job's prediction stays above 4 GiB; otherwise it waits with the reason `memory`. |
| Which CPUs does a job get? | With overcommit, every gate CPU of its host (on uu all 32, less the timing groups whose run measures when the job starts; on bling its 10 A725 CPUs): the kernel spreads its threads. A shared host's jobs float too since CTK-044: pinned to its own cores, a job's processes queued there while the gate's other CPUs idled, and an elastic job could never run more batches than the CPUs it got at its start. The cores taken are still its lanes on the dashboard. |
| Can a job use more when the host is idle? | If its suite declares a range (`jobs:` to `upTo:`, CTK-041). Its **workers** are granted from capacity no ready job of the host's architecture could use, on a host neither paused nor quiet for a timed run, within the memory plan; the model's figures are per worker, so a job's charge and predicted memory follow its grant. A suite without `batch` is sized at its start (its `{jobs}`): it gets extras only when its family was measured, and at most half of what is spare beside its least, since it holds them until it ends. A suite with `batch` runs its items in runner processes of that many (`batches.ts`), as many at once as its grant, which changes while it runs (CTK-044): of the jobs waiting for the host's cores or memory, the first (by rank, then queue time) that would start if every extra on the host were given back gets them, most extras first, one worker at a time until it fits, before anything is preempted; when none would start even then, the extras stay and grow, one worker at a time, into what is free, a job that is its request's last first, then the one with least of its range. (Before CTK-044 nothing grew while any job waited, and a waiting job took every extra back whether or not it then fit.) CPU pressure or a timed run takes every extra back; a grant under which the host came to CPU pressure is not granted to that job again, so it grows to one worker less each time (CTK-044: on bling, `test/apps/js`, measured while pinned to 4 CPUs at a thread a worker, grew to all 10 CPUs whenever the pause lifted, brought them to 55-59 % run-queue wait, and was taken back to 4, three times in five minutes). A grant is never more than the cores the host may use now, nor than the batches the job's items make (CTK-JS-010). A suite of one item per process (`batch: 1`) has its items listed longest first, by the times the job database measured for them in the last 14 days, so its job ends about when its slowest item does. The executor writes the grant to the job's `workers` file; `job.ts` starts no batch beyond it, nor more batches at once than the CPUs the job was given, and after 60 s over it stops the youngest batch and runs its unreported items again. |
| Which timing slot does a timed job get? | The scheduler picks (CTK-043): a free slot in a group held already (it costs no cores), else the first free slot of a **firm** group (the host quiets for it, as below), else a slot of an **elastic** group, only while it is open: no other job of the host's architecture is queued and ready, nothing memory-heavy runs there, the host is not paused, and the group's hold fits beside the host's work (the larger of its charge and its given cores) with the share kept for tests (`headroom.share`: 2 of uu's 16). Nothing is stopped or quieted for an elastic group, and when work arrives its slot is not refilled: the item on it ends within minutes. The job's executor gives it `CTK_UU_TIMING_CPU`; `tools/uu/timed.sh` takes that CPU's lock. `explain` says `timing on uu: every open slot is in use (15: j1, 11: j2); 7 is elastic and closed: j9 test/apps/c waits`. A timed job restored without a slot (from a scheduler before CTK-043) is counted on the first free one. |
| How do timing requests share the slots? | Each item is a job of rank 0 (`maxItems: 1`); among equal ranks start-time fair queueing over requests, a timed job's work counted as one slot (its `cores` is 0): of two requests the one with less work left takes the next free slot. |
| What does a timed run take from the gate? | Its slot's L3 group while an item measures there: `timing.holds` cores come off its host's capacity when the first slot of the group is taken and go back when the last is freed (CTK-042, CTK-043). Work already on the group keeps running: `tools/uu/timed.sh` moves it off when it takes its lock, and the executor starts new jobs on the CPUs outside groups whose lock is held. `hosts` says `may use 12 of 16 cores (timing holds 4: slots 15)`. |
| Does an agent wait behind long runs? | Long work leaves a sixth of a large host's cores free (two of uu's sixteen, one of bling's ten): the cores **kept for test work**. Work that can be stopped at once (sweeps, campaigns) may use them. While no job they are kept for (a `test`'s, a timing request's build) waits for the architecture, they are **lent** to the first request in its queue of a rank urgent work does not stop (a checkpoint; CTK-044): its jobs, longest first, may start in them, nobody else's, and the log says so (`j4085 test/apps/js starts in the cores kept for test work on uu: lent to r4084, …`). A `test` that comes later stops such a job after two seconds, as it stops preemptible work; the job keeps its finished items. |
| When is running work stopped? | A `test`, `checkpoint`, `integrate` or `pr` job that has waited two seconds for cores stops preemptible jobs of a worse rank, and a `test` also a job that started in the cores kept for test work (CTK-044): lowest rank first, then least often stopped, then latest started. Finished items are kept; a new job takes the rest. |
| What if a request is replaced? | A new request for the same requester, task and event supersedes the old one. Its queued jobs are cancelled and its running jobs stopped, unless another request waits for them. |
| What about a budget? | Recommended work is cut to fit and the rest reported as deferred. Required work is never cut. |
| When is a host quiet for a timed run? | While the run measures, not while it builds its benchmarks (CTK-040). The executor of a host with `timing` reads `/proc/locks` every second and reports when `tools/uu/timed.sh` takes or frees the timing lock (`~/ctk-uu/.timing.lock`, held from after the build to the end). While the timed job builds, preemptible work runs as usual, memory-heavy included, and only memory-heavy work that is not preemptible (`test`, `checkpoint`) waits, since it could not be stopped when the measurement begins. When the lock is taken, the quiet rule below applies and preemptible memory-heavy work is stopped. A timed job waits to start only for what could not be stopped then. An executor that does not report the lock keeps the host quiet for the whole timed job. |
| What runs beside a timed run? | On its host, at most `quietCores` cores of other work and no memory-heavy job (on uu `quietCores` is 16, all of gated's cores there. uu has two timing CPUs, so two timed runs measure at once, and each timed run holds its CPU's L3 group, 4 cores (`timing.holds`), from the host's capacity while it runs: 16 cores, 12 beside one run, 8 beside two, CTK-042. A calibration found no effect of 4 or 12 cores beside the reserved CPU; the scenarios model 4); preemptible work above that is stopped, the rest waited for, and `explain` says so. The timed job records the jobs and load beside it at its start and end. |
| What may a shared host use? | bling's cores follow its load: what the user's other projects leave, sampled every 10 s. |
| What about devices and data? | A job names what it needs. Data limits which hosts can take it; an exclusive resource (the P4 board, the timing CPUs) is held by one job at a time. |

## What goes wrong, and what happens

| Failure | Behaviour |
|---|---|
| An item fails | The request fails. The item is not evidence. A request with `stopOnFail` ends at once and frees what only it waited for; the field exists in the request (`RequestSpec`), but no client sets it today. |
| An item fails, then passes on the same inputs | `flaky`: the request does not pass, and the item is never evidence on those inputs. Only a request with `confirmFailures` runs a failed item again to find out; no client sets it today, so a failed item is reported as `fail`. |
| A job exceeds its timeout | Stopped. What it finished is kept; the rest runs once more with twice the time, then is reported as `timeout`. |
| A host is lost | Its running jobs are queued again and wait for it. A request with a deadline (`deadlineMs`, which no client sets today) gets an interim report: no verdict, what is known, what is owed. |
| A host fails every job | After three infrastructure failures in a row it gets no jobs for two minutes, then one job as a probe, then four minutes, and so on. Failures on a paused host cost a job none of its attempts. |
| A job fails on healthy hosts | Retried twice, then reported as `error`: the request is `incomplete`, never `pass`. |
| A fetch of the job's suite fails (`setup`) | The tree's fault, not the host's: its items are `error` at once with the fetch's message (`fetch NAME failed on HOST (exit 1): …`), it is not retried, and the host's failure streak is untouched. The request is `incomplete`. |
| No host has the data (`data`), or the architecture | `error` at submission, naming what is missing. A suite's `fetch` is no host need: its job makes the data. |
| A job it runs after did not pass | `not-run`, naming the job. |
| The scheduler restarts | Its state is JSON (`snapshot()` / `Scheduler.restore()`). Jobs that were running report to the new one. |

A verdict is `pass` only when every required and recommended item passed. `incomplete` means nothing failed but
something could not be run.

## What a requester is told

`src/render.ts` turns a report into a few lines however many items failed:

```text
FAIL after 40 s  checkpoint c-vla on cy.1 (r1)
  505 items run
  corpus/torture @x64: fail: i5, i10, i15, i20, and 96 more
  spec/native @arm64: error (no arm64 host has data:nowhere): i1, i2, i3, i4, and 1 more
```

`explain(request)` says why each job a request waits for is not running:

```text
p4/spec @x64, 240 items: queued 50 s, rank 2: board:p4 on uu is held by j55
spec/rt-native @arm64, 240 items: queued 5.0 min, rank 1: bling unreachable
```

`forecast(request, now)` says when it is expected to end. The scheduler has no clock,
so it can run itself forward: on a copy of its live state (the hosts as they are, the active requests and the live
jobs, fair queueing's tags, the history; not the evidence) it schedules, ends every running job at its estimate with
every item passing, schedules again, and so on until the request has ended. The order is the real one: ranks, aging,
fair queueing, reservations and backfilling, headroom, quiet cores and preemption are the same code. A job's estimate
is its fixed time and its items at the measured rate of its suite on that architecture (`history`), or the configured
rate when none was measured; a running job past its estimate is given a tenth of it more. The forecast assumes nothing
new is submitted. `forecastSpec(spec, now)` does the same for a request not yet submitted (with the evidence it would
take), and the planner runs it on a fresh scheduler of the configuration's hosts for `plan`'s idle estimate. Three
hundred queued requests forecast in about 0.1 s (`test/scheduler.test.ts`, `CTK_TIMES=1`).

## The scenarios

`npm run report` writes each one's story, expectations, request table, host use and timeline to `out/SCENARIOS.md`.
The 28 scenarios' expectations all hold on the catalogue generated from `sim/config.json`, a snapshot of this
repository's `.gate.d/` (from main at ba858da, 2026-12-09), not the live `.gate.d/`. The scenarios test the scheduler;
read live, every suite a branch added or made slower changed their workloads, and claims tuned to one day's workload
(merge-day's four of five pull requests earlier, no-class-starves's start between 30 and 37 minutes) failed with no
change to the scheduler. `node sim/freeze-config.ts` writes a new snapshot; whoever runs it reviews what the scenarios
then say. The configuration's own tests (`plan.test.ts`, `plans.test.ts` against the recorded plans, the catalogue's) read `.gate.d/` live.

| Scenario | What it shows |
|---|---|
| `evidence-reuse` | An edit outside a check's inputs runs nothing again |
| `small-change-pr` | A pull request for a change to apps/query runs its test files, not every suite |
| `same-work-twice` | Two agents on nearly the same tree: the ladder runs once, charged to both |
| `partial-overlap` | 1,000 seeds after 100: only 900 run; a third request attaches to the running job |
| `supersede` | Three requests six seconds apart: only the last runs to its end |
| `waiting-on-an-answer` | Ten-second tests beside two long runs never wait for a core |
| `wide-job` | An eight-core job beside a stream of two-core batches: reserved, not starved |
| `arm64-bottleneck` | Three agents on bling's four cores: the two who iterate wait alike, the checkpoint still ends |
| `sweep-yields` | Background work is stopped for a test and keeps the items it finished |
| `campaign-in-the-gaps` | A campaign uses idle cores; tests take at most three seconds longer |
| `no-class-starves` | The lowest rank gets its turn under a saturating stream of better-ranked work |
| `combined-pr` | An `integrate` of three parts among large pull requests: weighted by its parts, its verdict at 27:45 instead of 53:23, 30 instead of 37 minutes per pull request merged |
| `fail-fast` | A failing check ends the request early and frees its cores |
| `flaky` | A failure that passes when run again is a flake, not a pass |
| `slow-not-hung` | xz's round trip under load: stopped at its timeout, the runs it had not reached retried |
| `hung` | A hung job fails as a timeout twice; nothing else waits for it |
| `host-lost` | bling drops out: its jobs wait for it, and the interim report says what is owed |
| `sick-host` | uu without node_modules: paused after three failures instead of failing the whole queue |
| `nowhere-to-run` | Missing ROMs, no AArch64 host: incomplete at once, with the reason |
| `scheduler-restart` | A restart in the middle: nothing runs twice, nothing is lost |
| `one-at-a-time` | The P4 board and the timing CPUs serialize; the gate's cores are not held up |
| `quiet-timing` | A timed run beside a full gate: the rest of uu keeps to four cores (ten without the cap), no memory-heavy job beside it, its neighbours recorded |
| `a-machine-joins` | A second x86-64 machine without corpora takes what it can run |
| `build-once` | The corpus compiled once for three engines; a failed build stops them |
| `audit` | Reuse across trees with the 5% audit at `pr`: a planted failure behind another tree's evidence is caught, the evidence dropped |
| `undeclared-input` | A check that reads an undeclared input: a false green in the whole tree, a failure at once when enforced |
| `merge-day` | Five agents and a campaign, against a model of today's gate |
| `phase-4c` | A recorded day of several agents' work, as it happened and as planned, under both policies: the planner finds a rematerialization bug at an agent's checkpoint, runs Csmith once, and spends about 40% fewer core-minutes |

## The comparison with today's gate

Several scenarios run the same script under `TODAY` (`src/policy.ts`), a model of how the gate scheduled before gated
(the old in-process driver, since removed):
first come first served, no ranks, no sharing between runs, a cache keyed by the whole tree and reused per suite,
and a host's slots as the only coordination (two on uu, one on bling, each run free to use every core).

Read these numbers as directions, not measurements:

- When more jobs' worth of cores is asked of a host than it has, the simulation slows each job by the load **at its
  start**. Real slowdown changes as neighbours come and go.
- Both policies get the same demand lists. The old driver's `affected` tier selected by workspace and would have asked
  for more.
- Durations are the suites' declared minutes with a 3% deterministic jitter.

What does not depend on those approximations: a third run waits for a slot; two runs on different trees share
nothing; a pull request for a small change runs every suite.

## Running it on uu and bling

```sh
npm run gate -- server up             # copy tools/gate and deploy.json (the configuration's server and hosts) to uu and
                                      # bling; start the server on uu, which starts uu's executor and, over ssh, bling's
                                      # (with a server running it copies nothing: gated/app is the code it runs)
npm run gate -- hosts                 # each host: cores, what it may use now and why, load, jobs
npm run gate -- test --base REV       # plan, upload the worktree, submit, wait, judge
npm run gate -- pr --detach           # submit and return; then wait ID, explain ID, ledger ID, status, cancel ID
npm run gate -- server down           # stop it (it saves its state)
npm run gate -- dashboard             # watch it: a read-only page on uu's loopback port 8731, forwarded (docs/dashboard.md)
```

- **The server** (`src/server.ts --state DIR --deploy deploy.json`; `g.server` in `.gate.d/01-hosts.ts`) is a user process under `~/ctk-uu/gated/`
  (no systemd, no sudo); clients reach its unix socket through `ssh -L` (`src/deploy.ts`; `CTK_GATED_SOCKET=PATH` for
  a socket on this machine). Its state is the scheduler's `snapshot()`, written after every change (at most once a
  second), and each job's item lines in a file of their own; a restarted server resumes from them, and its
  executors report the jobs that ran on meanwhile.
- **An executor** (`src/hostd.ts`) per host speaks JSON lines to the server: uu's is the server's child, bling's the
  server's ssh child (the server's `sshHosts`: uu's key `~/.ssh/id_ed25519_gated`, which bling accepts only from uu's
  address and with `restrict`; the executor needs only stdin and stdout). A host the server cannot reach joins with
  `npm run gate -- server attach HOST` from a machine that reaches both. It starts each job as `node
  TREE/<gate>/agent.ts --job DIR` (the demand's `run.tool`: where the gate is in the tree), detached (setsid), in a directory of its own, follows the job's results file
  and streams each item's line as it is written. A preemption is SIGTERM to the job's process group; reap.ts cleans
  up after an agent killed outright. A host whose executor is gone takes no new jobs; 45 s later it is lost and its
  jobs' remaining items wait for it (or another host).
- **Before submitting**, the server lists the items of each suite on uu in the request's tree (the suites'
  `--list-items`), so jobs are per item: preemptible where the event says, and continued where they stopped.
- **bling's capacity** follows its load: every 10 s its executor samples the load, and the server lets gated use what
  the user's other projects leave of bling's 10 gate cores (its Cortex-A725, CPUs 0-4 and 10-14).
- **The verdict** is the client's, by the suites the request was submitted with (each demand carries its suite, so
  `wait` and `status` give the same verdict from any checkout; `wait --as-configured` judges by this checkout's): a
  suite's lines summed per key and
  judged by the gate's `judge()`, so suites with known failures (the corpora, the ladder) pass on their per-key
  minimums and any other suite needs every item; an item with no outcome fails. A `pr` or `integrate` prints its
  ledger: every required item by outcome.
- **One machine** (`examples/local.config.ts`): `node src/server.ts --socket PATH --config FILE` runs `src/local.ts`
  instead, jobs as plain processes, as the tests do.

## Evidence across trees

- **What is the same work:** a demand's key is its family, variant, architecture, parameters and the fingerprint of
  its suite's declared inputs on the request's tree (`inputs.ts fingerprint`): the git ids of the files it
  reads, the workspace list for npm's suites, the data's pins, the toolchain versions it declares, its definition as the
  configuration resolved it (argv, lister, environment, directory, report, engine, prefix; not its expectations, nor
  what only schedules it: timeout, minutes, `jobs`, `upTo`, `batch`, memory notes, CTK-JS-010), the harness every job runs through
  (`HARNESS_FILES`: the gate's job code where the gate is in the tree, its node:test reporter), the hosts' job
  environment and the worktree's `.local` files. A fingerprint with an unknown part ends in `?` and is keyed by tree.
- **Toolchains:** each executor's hello carries the versions its jobs run with; the client asks the server for them
  (`toolchains`: per architecture, when every host of it is connected and they agree) before it plans.
- **Enforced:** the server sends `enforce` with every suite's job and every campaign runner's; `job.ts` runs it in a copy of its
  declared inputs (resolved by the client, in the job file) under strace. Only an end that says it ran enforced, with nothing read outside, makes its items count
  (`remote.ts vet`): a read outside fails every item of the job, naming the files; lines of a job without such an end
  (an agent killed outright, a host lost) are dropped and the items run again. A timed run's command is not a suite and
  runs in its tree. **Only such a job's passes are evidence** (`remote.ts evidence`, `JobEnd.evidence`): one that ran
  enforced with nothing read outside, or a suite that declares why it cannot be (`inputs.unenforced`: its fingerprint
  covers the whole tree). A timed run, or any job on a server or `--here` without enforcement, gives its requests their
  outcomes and proves nothing for others.
- **The audit:** a `pr` re-runs a random 5% (at least one) of the required items it takes from another tree's
  evidence; a disagreement fails the request and drops that work's evidence.
- **Persistence:** evidence lives in the scheduler's snapshot; `prune()` (hourly) drops evidence older than seven days
  and keeps the jobs (and their item lines, which the verdict reads) that still-valid evidence names.

## Files

| Path | What it is |
|---|---|
| `src/types.ts` | Hosts, demands, requests, policy, jobs, reports |
| `src/policy.ts` | The default policy, `TODAY`, and `SERVING` / `REUSE` (evidence by tree, or by inputs with the audit) |
| `src/scheduler.ts` | The core: `submit`, `schedule`, `jobEnded`, `hostLost`, `hostBack`, `addHost`, `nextWake`, `view`, `explain`, `snapshot`, `restore`, `prune` |
| `src/render.ts` | A report as bounded text |
| `src/plan.ts`, `src/inputs.ts` | The planner (`npm run gate -- plan`), and the fingerprint of a family's inputs on a tree |
| `src/local.ts` | A real clock and real processes on this machine |
| `src/remote.ts` | The server's driver: executors on hosts, listing, persistence, bling's capacity |
| `src/hostd.ts` | A host's executor: one detached agent per job, its lines streamed |
| `src/server.ts`, `src/client.ts` | A unix socket with JSON lines, and its command line |
| `src/code.ts` | The gate's code as a hash: what a request records of the server that took it, and the check at submission |
| `src/deploy.ts` | Where it runs: the configuration's server and hosts as `deploy.json`, the forwarded socket, uploads, `server up/down/attach` |
| `src/here.ts` | `--here`: the scheduler and this machine's executor joined in-process, the worktree as the tree |
| `src/cli.ts`, `src/verdict.ts` | `npm run gate -- EVENT`, `link`, `unlink`, `config`, and the verdict by the configuration's suites |
| `job.ts` | One job on a host (`agent.ts --job DIR`, `--list`), from its job file |
| `batches.ts` | An elastic job's items in runner processes that follow its allowance file (CTK-041) |
| `config.ts`, `load.ts` | The configuration's API and checks; loading `.gate.d/`, `link`, `unlink` |
| `sim/sim.ts` | The simulated cluster: virtual clock, job behaviour, faults |
| `src/catalogue.ts` | The families, generated from the configuration |
| `sim/model.ts` | The catalogue with the scenarios' items, this repository's hosts, trees and kinds of feature work |
| `sim/config.json`, `sim/freeze-config.ts` | The configuration the scenarios simulate, a snapshot of `.gate.d/`, and the script that writes it |
| `sim/scenarios/` | The scenarios, by theme |
| `sim/report.ts`, `sim/run.ts` | Tables, timelines, numbers; the runner |
| `test/` | The core by hand-cranked clock; the catalogue; every scenario; the planner on recorded pull requests' changes; real processes; the socket |

## What is left

1. **Results of jobs that ended while their host was lost** are run again (the executor's 30 s grace, then the
   server's 45 s): harvesting them when the executor comes back needs the scheduler to take late results.
2. **Build once** across the per-engine corpus suites: a build job whose output the engine jobs read.
