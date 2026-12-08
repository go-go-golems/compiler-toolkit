# gated: one scheduler for every agent's test requests

`gated` takes test requests from any number of agents and decides what runs where and when, on a set of hosts and
other resources. It is the server CTK-020 describes, built around the ideas of the merged gate design: checks are
families of items, evidence is kept per item, and a request says how urgent it is.

## What is here, and what is not

**Here, and tested:**

- `src/scheduler.ts`: the scheduler core. A state machine with no clock and no processes of its own.
- `src/catalogue.ts`: the check families, generated from `tools/gate/suites.ts` (CTK-029 design §6.1).
- `sim/`: a simulated cluster with a virtual clock, a model of this repository's hosts and items on that catalogue,
  and 26 scenarios.
- `src/local.ts`, `src/server.ts`, `src/client.ts`: the same core with a real clock, real processes on one machine,
  and a socket so that a request outlives the client that submitted it.
- `src/plan.ts`: the planner (CTK-029 design §5). An event and a change become demands, by the policy table in
  `tools/gate/events.ts`: `npm run gate -- plan EVENT [--base REV]` prints them for the worktree, with no server.

**Not here:**

- **No executor for uu and bling.** The scenarios run on the simulated cluster. The real executor runs processes on
  the machine it is on. Driving `tools/gate/agent.ts` over ssh is the next step (see "Wiring it in").
- **Coarse items.** Until a runner writes per-item records (CTK-029 phase 3), its suite is one item in the catalogue.
  The model gives the scenarios items through the catalogue's item listers (`src/items.ts` is where the runners'
  own listers go): a workspace's test files, 240 spec scripts, and as many items as `suites.ts` expects to pass for a
  suite with records. Inputs are workspaces (their package.json dependencies); finer ones are CTK-029 phase 6. Four
  families are proposed and marked so, each with the part of the design that wants it; `vv` is an imagined second
  x86-64 machine.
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
for what it is measured against, `--json` for the requests). The table is `tools/gate/events.ts`:

| Event | Sent by | What it runs | Csmith |
|---|---|---|---|
| `test` | an agent, while iterating | type-checks of what the change reaches; tests of the workspaces it changed; spec natively and the benchmarks' checksums when the change reaches them | no |
| `checkpoint` | an agent, at a milestone | `test`, the tests of every workspace the change reaches, SQLite, Lua, zstd and Doom natively, the corpora of a changed front end | no |
| `pr` | the coordinator or the user | every suite the change reaches, required; the rest recommended within 30 minutes | 440 seeds, once, when apps/c is reached |
| `integrate` | the coordinator, on a combined branch | as `pr`; it names the demands whose inputs are equal on a part's tree | as `pr`, none if every part ran its campaign |
| `timing` | an agent or the coordinator | `bench/timed` on the reserved CPUs | no |
| `sweep`, `campaign` | a schedule, or the user | what the change reaches, on the engines asked for, in pieces; a Csmith campaign | `campaign` is one |

Nothing below `pr` selects every suite (the planner refuses a table that would); the slow engines only with
`--engines`; a `pr`'s ledger (`Scheduler.ledger`) lists every required item, and one without an outcome is `error` or
`not-run`, never a pass.

## How it decides

| Question | Rule |
|---|---|
| Does this need to run at all? | Not if every item already passed on the same inputs (evidence), and not if a queued or running job covers it (the request attaches). Otherwise a job for the remainder only. |
| What is "the same work"? | Family, variant, architecture, and the fingerprint of the check's declared inputs on the request's tree (`tools/gate/inputs.ts`), or the tree itself: the policy's `keyBy`. `SERVING` (what the server runs now) keys by tree; `REUSE` keys by inputs, so two branches that differ in unrelated files share work. A fingerprint ending in `?` (unpinned data, unknown toolchain) is always keyed by tree. |
| How old may evidence be? | Seven days (`evidenceMaxAgeMs`); older evidence is not used. |
| Is evidence from another tree trusted? | Under `REUSE`, a `pr` request re-runs a random 5% (at least one) of the required items it would take from another tree's evidence (`audit`). An item that does not pass fails the request, with a note naming who proved it on which tree (`view.audit.disagreed`), and drops that work's evidence. |
| Who goes first? | The rank of the most urgent request waiting for a job: `timing`, `test`, `checkpoint`, `integrate`/`pr`, `sweep`, `campaign`. |
| Among equal ranks? | Start-time fair queueing over requests. Of two that arrive together the one with less left goes first; a requester's next request queues behind other requesters'. |
| Can a class starve? | No. Each five minutes a job waits raises it one rank. |
| Can a wide job starve? | No. The first job that cannot start reserves its start; later jobs run only where they do not delay it (EASY backfilling). |
| Does an agent wait behind long runs? | Long work leaves a sixth of a large host's cores free (two of uu's twelve, none of bling's four). Work that can be stopped at once may use them. |
| When is running work stopped? | A `test`, `checkpoint`, `integrate` or `pr` job that has waited two seconds for cores stops preemptible jobs of a worse rank: lowest rank first, then least often stopped, then latest started. Finished items are kept; a new job takes the rest. |
| What if a request is replaced? | A new request for the same requester, task and event supersedes the old one. Its queued jobs are cancelled and its running jobs stopped, unless another request waits for them. |
| What about a budget? | Recommended work is cut to fit and the rest reported as deferred. Required work is never cut. |
| What about devices and data? | A job names what it needs. Data limits which hosts can take it; an exclusive resource (the P4 board, the timing CPUs) is held by one job at a time. |

## What goes wrong, and what happens

| Failure | Behaviour |
|---|---|
| An item fails | The request fails. The item is not evidence. With `stopOnFail` the request ends at once and frees what only it waited for. |
| An item fails, then passes on the same inputs | `flaky`: the request does not pass, and the item is never evidence on those inputs. |
| A job exceeds its timeout | Stopped. What it finished is kept; the rest runs once more with twice the time, then is reported as `timeout`. |
| A host is lost | Its running jobs are queued again and wait for it. A request with a deadline gets an interim report: no verdict, what is known, what is owed. |
| A host fails every job | After three infrastructure failures in a row it gets no jobs for two minutes, then one job as a probe, then four minutes, and so on. Failures on a paused host cost a job none of its attempts. |
| A job fails on healthy hosts | Retried twice, then reported as `error`: the request is `incomplete`, never `pass`. |
| No host has the data, or the architecture | `error` at submission, naming what is missing. |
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

## The scenarios

`npm run report` writes each one's story, expectations, request table, host use and timeline to `out/SCENARIOS.md`.
The 26 scenarios' expectations all hold on the catalogue generated from `suites.ts`.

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
| `fail-fast` | A failing check ends the request early and frees its cores |
| `flaky` | A failure that passes when run again is a flake, not a pass |
| `slow-not-hung` | xz's round trip under load: stopped at its timeout, the runs it had not reached retried |
| `hung` | A hung job fails as a timeout twice; nothing else waits for it |
| `host-lost` | bling drops out: its jobs wait for it, and the interim report says what is owed |
| `sick-host` | uu without node_modules: paused after three failures instead of failing the whole queue |
| `nowhere-to-run` | Missing ROMs, no AArch64 host: incomplete at once, with the reason |
| `scheduler-restart` | A restart in the middle: nothing runs twice, nothing is lost |
| `one-at-a-time` | The P4 board and the timing CPUs serialize; the gate's cores are not held up |
| `a-machine-joins` | A second x86-64 machine without corpora takes what it can run |
| `build-once` | The corpus compiled once for three engines; a failed build stops them |
| `audit` | Reuse across trees with the 5% audit at `pr`: a planted failure behind another tree's evidence is caught, the evidence dropped |
| `undeclared-input` | A check that reads an undeclared input: a false green in the whole tree, a failure at once when enforced |
| `merge-day` | Five agents and a campaign, against a model of today's gate |
| `phase-4c` | The phase 4c day of 2026-12-07, as it happened and as planned, under both policies: the planner finds the remat bug at an agent's checkpoint, runs Csmith once, and spends about 40% fewer core-minutes |

## The comparison with today's gate

Several scenarios run the same script under `TODAY` (`src/policy.ts`), a model of how `tools/gate` schedules now:
first come first served, no ranks, no sharing between runs, a cache keyed by the whole tree and reused per suite,
and a host's slots as the only coordination (two on uu, one on bling, each run free to use every core).

Read these numbers as directions, not measurements:

- When more jobs' worth of cores is asked of a host than it has, the simulation slows each job by the load **at its
  start**. Real slowdown changes as neighbours come and go.
- Both policies get the same demand lists. Today's `affected` selects by workspace and would ask for more.
- Durations are the declared minutes of `suites.ts` with a 3% deterministic jitter.

What does not depend on those approximations: a third run waits for a slot; two runs on different trees share
nothing; a pull request for a small change runs every suite.

## Running it for real

A job is an argv array in a process group of its own. It reads `GATED_ITEMS` (a file, one item per line) and appends
one JSON line per finished item to `GATED_RESULTS`. Results come from that file, never from output, so a stopped
job keeps what it finished.

```sh
node src/server.ts --socket /tmp/gated.sock --config examples/local.config.ts &
node src/client.ts --socket /tmp/gated.sock submit examples/request.json            # waits; exit 0 on pass
node src/client.ts --socket /tmp/gated.sock submit examples/request.json --detach   # prints the request id
node src/client.ts --socket /tmp/gated.sock wait r3
node src/client.ts --socket /tmp/gated.sock explain r3
node src/client.ts --socket /tmp/gated.sock hosts
```

## Files

| Path | What it is |
|---|---|
| `src/types.ts` | Hosts, demands, requests, policy, jobs, reports |
| `src/policy.ts` | The default policy, `TODAY`, and `SERVING` / `REUSE` (evidence by tree, or by inputs with the audit) |
| `src/scheduler.ts` | The core: `submit`, `schedule`, `jobEnded`, `hostLost`, `hostBack`, `addHost`, `nextWake`, `view`, `explain`, `snapshot`, `restore`, `prune` |
| `src/render.ts` | A report as bounded text |
| `src/plan.ts`, `src/inputs.ts` | The planner (`npm run gate -- plan`), and the fingerprint of a family's inputs on a tree |
| `../gate/events.ts` | The planner's policy table: what each event tests |
| `src/local.ts` | A real clock and real processes on this machine |
| `src/server.ts`, `src/client.ts` | A unix socket with JSON lines, and its command line |
| `sim/sim.ts` | The simulated cluster: virtual clock, job behaviour, faults |
| `src/catalogue.ts`, `src/items.ts` | The families, generated from `tools/gate/suites.ts`; where runners' item listers go |
| `sim/model.ts` | The catalogue with the scenarios' items, this repository's hosts, trees and kinds of feature work |
| `sim/scenarios/` | The scenarios, by theme |
| `sim/report.ts`, `sim/run.ts` | Tables, timelines, numbers; the runner |
| `test/` | The core by hand-cranked clock; the catalogue; every scenario; the planner on the pull requests of 2026-12-07; real processes; the socket |

## Wiring it in

1. **Per-item records.** The catalogue is generated from `SUITES` (done); each runner still needs an items argument
   and per-item records (`ctk-records/2`), with a lister in `src/items.ts`.
2. **A remote executor.** `tools/gate/agent.ts` already takes a JSON plan on stdin and reports JSON lines. It needs
   one job per plan entry with the items file and streamed item results; `reap.ts` covers what a killed agent leaves.
3. **Enforced inputs** (done, CTK-029 phase 6): every suite declares its inputs, and `npm run gate -- full --enforce`
   runs each job in a copy of them (`tools/gate/README.md`, "Declared inputs"). Reuse across trees is ready and off.
   To switch it on: construct the scheduler with `REUSE` instead of `SERVING`; give the planner the hosts' toolchains
   (`fingerprinter(repo, tree, toolchains)`, from the agents' hello), or every fingerprint ends in `?` and stays keyed
   by tree; and run every job enforced (`plan.enforce`), so that a pass is evidence only for what the job could read.
4. **Persistence.** Write `snapshot()` after each event, or keep requests, jobs and evidence in `node:sqlite` as
   CTK-020 proposes. Evidence expires after seven days; `prune()` removes old requests and jobs.
5. **The planner** (done as a library and `npm run gate -- plan`): `npm run gate` submits what it plans once the
   server runs on uu.
