---
Title: 'gated: from the prototype to the scheduler every agent''s tests go through'
Ticket: CTK-029
Status: active
Topics:
    - tooling
    - testing
    - ci
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - tools/gate/gate.ts
    - tools/gate/suites.ts
    - tools/gate/hosts.ts
    - tools/gate/select.ts
    - tools/gate/agent.ts
    - tools/bench/uu.sh
    - tools/uu/timed.sh
ExternalSources: []
Summary: "Bring the gated prototype into the monorepo as tools/gated. The prototype is a scheduler with ranks, fair share, backfilling, per-item evidence and sharing of identical work, tested on a simulated cluster. Add what 2026-12-07 showed it needs: a planner that decides what each event tests, per-item records, a remote executor, quiet timing, and declared, enforced inputs that make evidence safe to reuse."
LastUpdated: 2026-12-07T17:14:02.159016447-05:00
WhatFor: "Deciding how agents' and the user's test requests are planned and scheduled across uu, bling, the laptop and the P4 board"
WhenToUse: "Before working on tools/gate, tools/gated, or any change to how much is tested when"
---

# gated: from the prototype to the scheduler every agent's tests go through

**The request.** The user, 2026-12-07:
- "we implemented a prototype version of a better scriptable / pluginable gate tool, in ~/Downloads/gated.zip and ~/Downloads/SCENARIOS.md. Look at it and tell me what you think."
- After the review: "create a new docmgr ticket + design doc for the new gated."

**The prototype:**
- `gated.zip`, sha256 `84e6f13317b20734afa51635d5dd3f9f41d896d2db0df0e1b2dd04ebc40ecc24`, about 4,000 lines;
- `SCENARIOS.md`, sha256 `192e55559de07d4727de1a01ae61a959b8db06a4eb7313d4749c11ba49799ce3`;
- its README and scenario report, copied into `reference/01-prototype-README.md` and `reference/02-prototype-SCENARIOS.md`.

The code itself comes into the repository in phase 1.

**Related tickets:**
- **CTK-020** ("the gate as a service"): the prototype implements much of its design.
- **CTK-017:** the `tools/gate` runner. This ticket finishes its set-aside `ctk-017/declared-inputs` branch.

## 1. Summary

`gated` is one long-lived scheduler for every test request from every agent and from the user. A request says:
- **who asks:** an agent or the user;
- **what for:** an event class such as `test`, `checkpoint` or `pr`;
- **on which tree;**
- **which checks it needs:** families of items, each with a fingerprint of its inputs.

gated decides what runs where and when, across uu, bling, the laptop and exclusive resources such as the P4 board and the timing CPUs:
- identical work runs once, for everyone who asked;
- items already proven on the same inputs aren't run again;
- an agent waiting on a short test isn't stuck behind someone's forty-minute run.

**What the prototype has:**
- the scheduler core;
- a simulated cluster with 23 scenarios, whose 102 expectations hold;
- a local executor;
- a socket server and client.

This ticket brings it in as `tools/gated` and adds five things it lacks:
1. **A planner.** It turns an event into the checks that event requires. How much to test becomes policy in code, not in each agent's brief.
2. **Per-item records** from every runner, so that evidence, sharing and preemption work per item.
3. **A remote executor** for uu and bling, through `tools/gate/agent.ts`.
4. **Quiet timing.** A timed run limits what runs beside it, not only which CPUs it uses.
5. **Declared, enforced inputs.** Evidence and sharing depend on these fingerprints. Until they are enforced, evidence reuse stays off.

## 2. Why: what went wrong on 2026-12-07

Everything in this table happened in this repository on one day. The user asked about it three times: "are we overtesting again?", "are we still overtesting? what's going on?" and "are we overtesting? what's up".

| What happened | Cost | What gated does about it |
|---|---|---|
| Three phase 4c agents, all feeding one future PR, each ran an `affected` gate. Each gate selected every suite, because a change to mid or the backend reaches everything. Their trees differed only in each agent's own files. | three 30–45 minute full gates of uu and bling, plus the combined branch's own | `same-work-twice`: work whose input fingerprints are equal runs once. With declared inputs, the three trees share every suite none of them touched. |
| The vectorizer agent ran four 440-program Csmith campaigns, one per intermediate tree | about two campaigns' worth of uu | `partial-overlap`: evidence is kept per seed and inputs. The planner runs Csmith only at `pr`, on the final tree. |
| CTK-027's timed run waited 50 minutes in uu's timing lock queue, behind about seven agents' timing runs, and was cancelled | no precise overhead number for that PR | `timing` has rank 0, and `explain` makes the queue visible |
| The uu half of the RV32 agent's gate never got a slot in 45 minutes | a gate record made of "not run: interrupted" | fair share and backfilling, instead of two whole-host slots |
| The `always_inline` agent's baseline ran at uu load 37: clang's chibicc took 1,238 ms, against 482 when uu was quiet, even on the reserved CPUs | a discarded baseline | **not covered by the prototype**; quiet timing, §6.4 |
| CTK-027 started a full gate thirty minutes into its work | a full gate of uu, mid-work | the planner: `test` and `checkpoint` never select everything |
| PR #24's smoke runs skipped Doom, and a bug reached main; the next PR's full run caught it | a bug in main | a `pr` verdict lists every required item, so a skipped item shows as `not-run`, never as a pass |

The common cause is that **every `npm run gate` is its own scheduler and its own planner**. Agents decide how much to test, and the coordinator's briefs were the only policy.

The briefs were read in a way that cost a full gate twice. They said "if affected selects everything, it is the gate", without "per PR, not per agent". A policy that agents have to remember is not a policy.

## 3. The prototype, as it is

Its README, `reference/01-prototype-README.md`, is accurate. In short:

**The core: `src/scheduler.ts` (1,029 lines).** A state machine with no clock and no processes of its own:
- requests and jobs: `submit`, `schedule`, `jobEnded`;
- hosts: `hostLost`, `hostBack`, `addHost`;
- `explain`: why a job isn't running;
- `snapshot` and `restore`, so a restart loses nothing.

**What it decides by:**
- **Rank by event:**

  | event | rank |
  |---|--:|
  | `timing` | 0 |
  | `test` | 1 |
  | `checkpoint` | 2 |
  | `integrate`, `pr` | 3 |
  | `sweep` | 5 |
  | `campaign` | 6 |

  Every 5 minutes of waiting raises a job one rank.
- **Fair share:** start-time fair queueing among equal ranks.
- **Backfilling:** EASY backfilling, so a wide job reserves its start.
- **Headroom:** about a sixth of a large host is kept free for `test` work.
- **Preemption:** a `test`, `checkpoint` or `pr` job that has waited 2 s may stop preemptible jobs of a worse rank. Those keep the items they finished.
- **Supersession:** a request supersedes the same requester's unfinished request for the same task.
- **Budgets:** recommended work is cut to fit; required work never is.

**How it handles failure:**
- a failure that passes on a second run is `flaky`, never `pass`;
- a job that times out is retried once with twice the time;
- the jobs of a lost host wait for it, and a request with a deadline gets an interim report;
- a host whose last three jobs failed for infrastructure reasons is paused;
- a request that no host can run is an `error` at once, naming what is missing.

**The simulation: `sim/`.** A virtual-clock cluster, a model of this repository's hosts and suites, and 23 scenarios. The `merge-day` scenario compares the default policy with `TODAY`, a model of today's gate:

| | gated | today |
|---|--:|--:|
| core-minutes | 571 | 1,066 |
| a test's wait for a core | 2.7 s | 1:59 |
| the last PR's verdict | 49 min | 83 min |

The README calls these directions, not measurements: the slowdown model is coarse.

**The job contract.** A job is an argv run in its own process group. It reads its items from `GATED_ITEMS` and appends one JSON line per finished item to `GATED_RESULTS`. Results come from that file, never from the job's output.

**The interface.** `src/server.ts` and `src/client.ts`: a unix socket, and a command line with `submit`, `--detach`, `wait`, `explain` and `hosts`.

**Requirements:** no runtime dependencies; Node 22.18 or later runs the TypeScript directly.

**What it doesn't have** (its README's "Not here"):
- an executor for uu and bling;
- a planner;
- a catalogue generated from `tools/gate/suites.ts`. The model is transcribed by hand, as of 0f36cec;
- enforced input fingerprints;
- persistence beyond `snapshot()`.

## 4. Design decisions

1. **gated replaces the scheduling half of `tools/gate`, not its runners.**
   - The suite runners stay: spec, the corpora, the real-world harness, bench, and the package tests.
   - Each learns to take an items file and to write per-item records (§6.2).
   - `npm run gate` becomes the client: it plans locally and submits.
2. **The planner is part of this ticket, not a follow-up.**
   - The scheduler removes duplicate work, but it can't stop over-asking. An agent that asks for everything at `checkpoint` still costs everything, minus what another agent happens to share.
   - On 2026-12-07, most of the cost was over-asking.
3. **Evidence reuse is switched on last, behind enforced inputs.**
   - Until a check's fingerprint provably covers everything the check reads, gated keys evidence by tree.
   - In that mode it still shares in-flight work, but only on identical trees, and it still ranks, backfills and preempts.
   - The reason: a false pass is worse than any amount of overtesting.
4. **The server runs on uu.**
   - uu is always on and holds the corpora; the laptop may sleep.
   - Clients reach the server through an ssh-forwarded unix socket. CTK-020's design says the same.
5. **Hosts are data,** as in `tools/gate/hosts.ts`, each with a measured capacity. bling is shared with other projects of the user's, so its usable cores follow its load (§6.5).
6. **Gates stay "correct output, not identical output".** gated changes when and where checks run, never what a check accepts.

## 5. The planner: events decide what is tested

A request names an event. The planner turns the event and the change into demands.

The table below is the policy, written once in code. Today it exists only in briefs and in the coordinator's notes.

| Event | Sent by | What it runs | Csmith | Timing |
|---|---|---|---|---|
| `test` | an agent, while iterating | the checks of the workspaces it changed, at their quick variant: the package tests in both modes, and for a compiler change spec native and the bench checksums | no | no |
| `checkpoint` | an agent, at a milestone | the middle tier: everything in `test`, plus the representative real-world programs natively (SQLite, Lua, zstd, Doom), plus the conformance corpora of a changed front end. Not the round trips, not the slow engines. | no | no |
| `pr` | the coordinator or the user, on a PR's final tree | every required check that the change reaches by declared inputs, natively; the remaining suites as `recommended`, within a budget | once, on this tree, as a `campaign` | no |
| `integrate` | the coordinator, on a combined branch like phase 4c's | as `pr`, except that items proven on the parts' trees, with unchanged inputs, count as evidence | none extra, if every part ran a campaign on its final tree | no |
| `timing` | an agent or the coordinator | a timed run through `tools/uu/timed.sh`, kept quiet (§6.4) | no | yes |
| `sweep`, `campaign` | a schedule, or the user | slow engines (the interpreter, rv32emu) when asked for; long fuzzing | it is the campaign | no |

**Rules the planner enforces:**
- **Nothing below `pr` selects everything.** `test` and `checkpoint` never select every suite, even when the change reaches everything. A mid change at `checkpoint` gets the middle tier. This makes "one full gate per PR" mechanical.
- **Slow engines only on request.** Interpreter and RV32-emulator checks are planned only when the user asks (`--engines`), as today: native only by default.
- **A PR verdict lists every required item.** An item that wasn't run shows as `not-run`; it isn't silently missing. PR #24's skipped Doom smoke step would have shown up there.
- **Demands are per family.** The planner's output is a list of demands, each a `family`, `variant`, `arch` and `items`, with the fingerprint of that family's declared inputs on the tree.

The prototype's `Demand` and `RequestSpec` types fit this unchanged. `strength` (required, recommended, diagnostic) and `budgetMs` are already there.

**As built (phase 2, 2026-12-07).** The table is data, `tools/gate/events.ts` (open question 1, decided below);
`tools/gated/src/plan.ts` applies it; `npm run gate -- plan EVENT [--base REV] [--head REV]` prints the demands. Where
the table above left room, these choices were made, each recorded in the table's `why`:

- **Which suites a row takes** is said by suite patterns and one of three conditions: `own` (a workspace the change
  edits itself), `reached` (that, or a workspace it depends on), `rest` (not reached). "For a compiler change" in
  `test` is `reached` for `spec/native` and `bench`: a change reaches them exactly when it touches what they compile
  with. A change outside the workspaces (the lockfile, as in #21) reaches every workspace, as in `select.ts`; `own` is
  still only where files changed.
- **`checkpoint` adds the tests of every workspace the change reaches.** They are minutes, and without them `pr` is
  the first to see a dependent's unit test break. Phase 4c shows the cost: the remat bug (92b3a67) broke a test of
  apps/c; the RV32 agent's targeted gate had not run it, and the combined gate found it. The planner's checkpoint for
  that agent runs `test/apps/c`.
- **`test` keeps the quick tier's type-checks** of the workspaces the change reaches, dropped where the workspace's
  own tests run.
- **Csmith:** 440 seeds (the campaigns of 2026-12-07), as a `campaign` request of its own on the PR's tree, and only
  when the change reaches apps/c. `integrate` takes `--parts` and `--campaigned`; it runs none when every part ran its
  campaign.
- **`pr`'s budget** for recommended work: 30 minutes.
- **`integrate` names the demands whose inputs are equal on a part's tree** (the fingerprint of `src/inputs.ts`: git's
  object ids of the family's workspace closure and of what lies outside the workspaces). They are evidence once inputs
  are enforced (phase 6); until then they run.
- **Enforcement:** the planner refuses a table whose `test` or `checkpoint` would select every default suite;
  `Scheduler.ledger(request)` lists every item of a request with its outcome, and an item a job ended without is
  `error` (or `not-run` after a failed predecessor), never a pass.

## 6. What the prototype needs before it can replace today's gate

### 6.1 A catalogue generated from `tools/gate/suites.ts`

- **Today:** `sim/model.ts` transcribes the suites by hand.
- **The change:** the real catalogue is generated from `SUITES`, so that families, variants, cores, typical minutes and data needs have one source.
- **The simulation** reads the same catalogue, and a test checks that every suite has a family.

**As built (phase 1).** `tools/gated/src/catalogue.ts`. One family per suite; a corpus's or a project's engine is the
variant `engine=<engine>` (`corpus/torture/native` is `corpus/torture`, `engine=native`). Items are one per suite
until a runner writes per-item records; an item lister per suite (`tools/gated/src/items.ts`) gives a suite its own,
which is where phase 3 plugs in. Inputs are workspace closures. Four proposed families stay, each naming the section
that wants it: `csmith` (§5), `bench/timed` (§5, §6.4), `corpus/torture-build` (§6.2), `p4/spec` (§1);
`mid/randomized` is dropped (no such check). The simulation's items come through model listers (test files, 240 spec
scripts, expected counts). With inputs per workspace the merge-day margin shrinks (the last pull request's verdict
80:02 against 82:57 today, the prototype's 49 against 83 minutes); finer inputs (§6.6) are what bring it back.

### 6.2 Per-item records from every runner (`ctk-records/2`)

Each runner takes its items from `GATED_ITEMS` and appends one line per item to `GATED_RESULTS`: the item's name, its outcome, its time, and on failure the first lines of its error.

| runner | its items |
|---|---|
| spec | scripts |
| corpora | programs |
| real-world harness | (project, test) pairs |
| bench | (kernel, build) pairs |
| package tests | test files |

- **Build ordering:** the real-world harness and the corpora gain `after` ordering for their builds, so one build serves every engine. The prototype's `build-once` scenario shows why: xz compiles liblzma 19 times today.
- **Runners that can't cheaply be itemized** report the whole suite as one item. That's correct, only coarser.

**As built (phase 3, branch `ctk-029/item-records`).** `tools/gate/README.md`, "Items, records and verdicts", is the
reference; `apps/wasm/src/items.ts` implements the contract for the runners, `tools/gate/records.ts` reads it.

- **A line** (`ctk-records/2`):
  `{"schema":"ctk-records/2","item":"v1/address","key":"v1","outcome":"pass","ms":412,"passed":95,"failed":0,"skipped":1}`.
  - `item`: the runner's name, as its lister prints it.
  - `key`: the record key it counts toward (the suite's expectation keys). The gate sums lines per key into today's
    records, so its verdicts and counts are unchanged.
  - `outcome`: `pass`, `fail`, `timeout`, `error`, `not-run`, and `skip`: an item that doesn't apply here (a torture
    test not for wasm32), counted as skipped, never listed.
  - `passed`/`failed`/`skipped`: present when an item has several (a spec script's assertions); otherwise the outcome
    gives them.
  - `error`: a failure's first lines (at most 10 lines, 2,000 characters).
  - A runner asked for an item it doesn't have writes an `error` line for it, so it fails at once instead of waiting.
- **The lister**, the interface the planner's catalogue calls:
  - each itemized suite in `tools/gate/suites.ts` has `list?: string[]`, its runner's argv ending in `--list-items`,
    with the same placeholders as `argv` (`{thirdParty}`, `{jobs}`), run in the suite's `cwd`;
  - it prints one item per line and runs nothing; what it prints is exactly what `GATED_ITEMS` may name;
  - `tools/gate/items.ts` exports `listItems(suite, { tree?, thirdParty?, env? }): Promise<string[] | null>`, where
    `null` means "no lister: one item, run whole"; `node tools/gate/items.ts SUITE…` prints them.
- **The items per runner:**

  | runner | item | key | lister |
  |---|---|---|---|
  | spec | `v1/address` (suite, script) | `v1`, `v2` | yes, 221 scripts |
  | c-testsuite | `native/00040` (engine, program) | the engine | yes |
  | gcc torture | `native/20000112-1`; a known-UB entry also `interp/known-ub/loop-3b` | the engine; `<engine>/known-ub` | yes, 1,644 native |
  | wasi-libc's tests | `native/libc_test_functional_argv.wasm` | the engine | yes, 120 |
  | real-world harness | `zlib/native/example/run` (project, engine, program, run; `ref` is an engine) | `zlib/native`, `zlib/ref` | yes |
  | bench check | `ours/fib` (build, kernel) | the build | yes, 169 |
  | package tests | `checks-on/test/opt.test.ts` (mode, file) | the checks mode | **no** |
  | type-checks, `gb/*` | none (one record `ok` from the exit status) | `ok` | **no** |

- **Coarse, and why:**
  - **package tests:** `npm test` is each workspace's own script (a type-check, then `node --test` over its globs, once
    per checks mode). The gate can't make it run some files without rewriting fourteen scripts, so the suite is one
    item. Its reporter still writes a line per file, as each file ends, which says which files failed.
  - **type-checks and apps/gb's checks:** one command each, with no results of their own beyond the exit status.
- **Selection rules that keep checks honest:**
  - the real-world harness builds a program only when a wanted run needs it, and runs the reference when a wanted
    engine run is compared with it, writing a line only for what was asked;
  - bench runs the baseline's (clang's) cells for their checksums.
- **Build once, as found:**
  - Within one invocation, both the corpora and the real-world harness already compile each program once for every
    engine of the invocation; item selection keeps that. The three compiles of a corpus come from the gate splitting
    engines into separate suites, `corpus/<c>/<engine>`.
  - Sharing one build across those suites needs a build job with `after` ordering and a build directory the engine
    jobs can read: phase 4's executor.
  - xz's 19 compiles of liblzma aren't a harness ordering problem: they are 19 programs, each compiled whole-program
    (front end, link, lowering, whole-program optimization, then the backend). Compiling liblzma once needs ctk-c to
    link separately compiled mid, or a per-function cache in the backend. That's a follow-up, not phase 3.
- **For phase 4:** read `GATED_RESULTS` as the prototype's `local.ts` does, but accept every outcome, and map lines to
  items by `item`. A suite without a lister is one item, whose outcome is its job's. The `failuresAllowed` suites (the
  corpora, the real-world ladder) have items that fail on main by design (known gaps): a `pr` verdict for them needs
  the count rule (`min` per key), or a known-failures list per item, not "every item passed".

### 6.3 A remote executor

- **How a job runs:** `tools/gate/agent.ts` already takes a JSON plan on stdin and reports JSON lines.
  - The executor runs one agent per job on the target host, detached with `setsid`, in a work directory of its own.
  - It streams the agent's item results back.
- **Cleanup:** `tools/gate/reap.ts` handles what a killed agent leaves.
- **Preemption** sends a signal to the job's process group.

**As built (phase 4, branch `ctk-029/server`).** `tools/gated/README.md`, "Running it on uu and bling", is the
reference.
- **A job** is `node TREE/tools/gate/agent.ts --job DIR` (`tools/gate/job.ts`), run from the tree under test, in a
  directory of its own; a suite with a lister gets `GATED_ITEMS`, one without is one item judged whole.
- **An executor per host** (`tools/gated/src/hostd.ts`), JSON lines to the server. uu cannot ssh to bling and bling's
  key is not trusted on uu, so executors dial in: uu's is the server's child, bling's is joined by `npm run gate --
  server attach bling` from a machine that reaches both (the laptop). Letting bling reach uu itself is the user's
  decision about ssh trust and is not made here.
- **The server** (`src/server.ts` with `src/remote.ts`) is a user process under `~/ctk-uu/gated/`; clients reach its
  unix socket through `ssh -L`. State: the scheduler's `snapshot()` written whole after each change (at most once a
  second) and each job's item lines in a file of their own, not node:sqlite: `restore()` and the `scheduler-restart`
  scenario already exist, and `prune()` bounds the snapshot. SQLite becomes worth it for phase 6's evidence, which
  outlives requests.
- **Items are listed on uu** before a request is submitted (the suites' `--list-items`, in the request's tree): 0.6 s.
- **Results are keyed by tree** until phase 6.
- **The verdict** is the client's, by the tree's `suites.ts` (`src/verdict.ts`): known failures pass by their per-key
  minimums; an item with no outcome fails.
- **Live (2026-12-07):** a `test` of 19 demands passed in 2:15 on uu and bling; the same five suites through gated
  and through the old driver on one tree gave the same 37 records; a preemption, and bling's executor stopped (lost
  after 45 s, its items run again once it was back). Diary `log/03-…`, Steps 4 and 5.

### 6.4 Quiet timing

**Not enough:** in the prototype, `timing` is an exclusive resource that uses none of the gate's cores, so gate jobs keep running beside a timed run.

On 2026-12-07 that wasn't enough:
- At uu load 37, a baseline on the reserved CPUs was 2.5× off.
- On a busy uu, clang's own cells moved by up to 14% between runs.

**The rule:** while a `timing` job holds `timing` on a host,
- other work on that host is capped at `quietCores`, a measured number (4 on uu to start);
- no job marked `memory-heavy` is admitted: the xz and MicroPython round trips, the torture corpus;
- running jobs above the cap are preempted if they are preemptible. Otherwise the timing job waits for them, and `explain` shows that wait.

**Evidence with each result:** a timing job records, at its start and end, the host's load average and the other jobs' cores. A noisy result can then be explained afterwards.

**Testing the cap:**
- a scenario;
- a calibration script that runs the same timed workload three ways (alone, at the cap, and unconstrained) and records the spread.

**As built (phase 5).** The rule above is `scheduler.ts` (`HostSpec.quietCores`, block kind `quiet`), the scenario
`quiet-timing`, and `suites.ts` `memoryHeavy` (the torture corpus, xz and MicroPython). `tools/bench/uu.sh LABEL …`
submits a `timing` request; its job records the other jobs' cores and the load at its start and end, and the client
prints them. The calibration, `scripts/02-quiet-calibration.sh` (diary `log/03-…`, Step 6), found no effect of 4 or 12
cores of gate work on the reserved CPU, so uu's `quietCores` is 12 (question 3 below).

### 6.5 Capacity that follows the host

- **bling** is shared with other projects of the user's. Its capacity is what `hosts.ts` declares, minus what it is already doing, sampled before a job is placed.
- **The laptop** joins as a host for `test` work only, and only when the requester is on it. Today's limit of `-j4` becomes its capacity.

**As built (phase 4).** bling's executor samples `/proc/loadavg` every 10 s; the server sets its capacity to what the
load leaves of its 4 cores (load less gated's own cores there). A host without an executor has capacity 0. The laptop
is not a host yet (question 5).

### 6.6 Declared inputs, enforced: finishing `ctk-017/declared-inputs`

Evidence and sharing are only as sound as the input fingerprints.

**Part 1 is done** on CTK-017's set-aside branch, c7d6541:
- `refs.ts` makes ticket folders inert by a checked rule: no workspace's code reads `ttmp/`;
- `roots.ts` has precise rules for `package.json`, `package-lock.json` and `.gitignore`.

**The rest, in this ticket:**
- **Declared inputs per family:** each suite declares what it reads:
  - workspaces;
  - root files;
  - third-party data, by its pinned sha256;
  - toolchains: Node, clang, gcc and wasi-sdk versions.
- **The fingerprint** is a hash of those, computed from the tree, the data manifests and the host's toolchain versions.
- **Enforcement:**
  - Each job runs in a work directory that holds only its declared inputs; on uu and bling, a sparse copy of the tree.
  - A suite that reads an undeclared file fails loudly ("read outside its inputs") instead of passing silently.
  - A check in the gate's own tests runs every family once in this enforced form.
- **An audit while evidence is new:**
  - A `pr` request re-runs a random 5% of the required items it would take from evidence. A disagreement fails the request and is reported.
  - Evidence older than 7 days isn't used.

**As built (phase 6, branch `ctk-029/inputs`):**
- `tools/gate/refs.ts` and `roots.ts` from c7d6541. Ticket folders reach nothing; a new suite,
  `check/ticket-references`, fails when a workspace's code names `ttmp/` (the declared exception: `tools/bench/uu.sh`'s
  rsync exclude, gone at the integration: phase 5's uu.sh no longer names ttmp/). The CTK-003 reader moved into apps/query (`scripts/readme-blocks.mjs`); CTK-007 needed nothing.
  roots.ts gained rule 4: the workspace list npm reads (a workspace added, removed, renamed or unparseable).
- **Declarations** (`Suite.inputs` in `suites.ts`, resolved by `tools/gate/inputs.ts`): own workspaces with paths
  inside them (`own`), dependency workspaces by what dependents read of them (`LIB`), root files, other paths
  (`paths`), `npm` (the workspace list), data by name, tools (`node`, `cc`, `clang`, `gcc`, `make`, `wasi-sdk`), and an
  `unenforced` reason (none is used).
- **The fingerprint** (`inputs.ts fingerprint`): sha256 over the declared files' git object ids, the workspace list,
  the data's pins (from `apps/c/libc/fetch.ts`, `apps/wasm/src/spec/data.ts`, the real-world manifests) and the
  declared tools' versions; a `?` suffix when a part is unknown. The gate reports it per job (`inputs` in the run
  record); gated's catalogue uses the same function (`tools/gated/src/inputs.ts`).
- **Enforcement** (`--enforce`, `tools/gate/enforce.ts`): a sparse copy of the declared files outside every tree, a
  `node_modules` link farm in which an undeclared workspace's link dangles, the job under `strace` (failed `%file`
  calls); a miss that names a file or directory of the tree fails the job: "`<suite> on <host>: read outside its
  inputs: <files>`". It caught, on the first runs: npm reading every workspace's package.json, the real-world
  projects' shared `realworld/wasi/`, the spec runner's import of `apps/wasm/p4/host`, a patch named in a manifest,
  the gate's end-to-end test reading apps/typed, and gated's model listing other workspaces' tests.
- **Selection** follows the declarations: `affected` takes the suites whose inputs a change reaches. The six pull
  requests of 2026-12-07 select about as much as before (they change shared code), while a change to one test file, a
  manifest, the benchmark results or `tools/uu` now selects a few suites instead of 31-49
  (`scripts/04-selection-before-after.ts`).
- **The switch** (gated `policy.ts`): `SERVING` keys evidence by tree (what the server ran until the integration; it runs `REUSE` now, §7); `REUSE` keys it by
  inputs, with the audit (`AUDIT`: 5% at `pr`). Every policy has the 7-day expiry. Scenarios `audit` and
  `undeclared-input` (§8).

## 7. Phases

Each phase is useful on its own, and each is one PR.

1. **Bring it in.**
   - `tools/gated` from the zip, unchanged except for paths, imports and the workspace entry.
   - Its tests and scenarios run in CI and in the gate's own tests.
   - `sim/model.ts` is replaced by the generated catalogue (§6.1).
   - **Evidence:** the 23 scenarios pass on the real catalogue, plus a scenario of the phase 4c day as it happened (§2), under both policies.
2. **The planner (§5), as a library.**
   - `npm run gate -- plan EVENT` prints the demands for the worktree. This works before any server exists, so the policy can be read and argued over.
   - **Tests:** the PRs of 2026-12-07 (#21, #22, #24, #25 and phase 4c), each with its expected set of demands.
3. **Per-item records (§6.2)** in the spec runner, the corpora, the real-world harness and bench, behind the items-file contract. Today's gate keeps working on top of them: it reads the per-item records and sums them.
4. **The server on uu with the remote executor (§6.3),** and `npm run gate` as its client: `submit`, `wait`, `explain`, `hosts`.
   - **Policy:** the default ranks, fair share, backfilling and preemption. Evidence is keyed by tree only (§4.3).
   - **The old driver** stays available as `npm run gate -- --local` for one week, then is deleted.
5. **Quiet timing (§6.4).** `tools/bench/uu.sh` submits a `timing` request instead of taking the lock with `flock` itself.
6. **Declared inputs, enforced (§6.6).**
   - Then evidence reuse and sharing across trees are switched on (`keyBy: 'inputs'`), together with the audit.

**As built: all six phases in one PR** (the user: "we just need one PR for all of CTK-029 once it's all done"). Phases
1-3 on `ctk-029/gated`, 4-5 on `ctk-029/server`, 6 on `ctk-029/inputs`, merged together with main (PR #27) and wired
(diary `log/05-…`, Steps 1-3):
- **Enforced through gated:** gated's jobs are `tools/gate/job.ts` (one agent per job), so the enforced run is there
  as well as in the old driver's `runOne`. The server sends `enforce` with every suite's job and takes a job's items
  only from an end that says it ran enforced and read nothing outside (`remote.ts vet`): a read outside fails every
  item, naming the files; a job without such an end (killed outright, its host lost) runs again.
- **Toolchains:** each executor's hello carries the versions its jobs run with; the client asks the server
  (`toolchains`) before it plans.
- **Reuse is on:** the server runs `REUSE` (inputs, the 5% audit at `pr`, 7-day expiry).
- **The fingerprint covers how a suite runs** (`ctk-inputs/3`): its definition in `suites.ts` without expectations,
  and tools/gate's harness (`HARNESS_FILES`: the code a job imports, its reporter, `hosts.ts`). Without these, a changed argv or
  reporter would have reused another tree's passes; found while wiring.
- **Persistence:** the snapshot (not node:sqlite): `prune()` drops evidence past 7 days and keeps the jobs whose item
  lines live evidence needs (it dropped them after 2 days before, which would have failed verdicts that reuse).
- **Verdicts** stay the client's, by its tree's `suites.ts`: the client submits the worktree it runs in.
- **bling** is started by uu's server over ssh (uu's `id_ed25519_gated`, accepted by bling from uu only, `restrict`).

**What is left** (tasks.md): the old driver's deletion a week after gated is in use; agreement with it on two more
trees; late results of jobs that end in the executor's grace; build-once across the per-engine corpus suites;
runners for Csmith and the P4 board; the laptop as a host (question 5).

**Out of scope:** the scheduler's internals beyond what these phases need. The prototype's policy constants (`agingMs`, the headroom share, the preemption delay) start as they are, and are tuned from records afterwards.

## 8. How gated itself is tested

- **The prototype's tests, unchanged:** 25 tests of the core with a hand-cranked clock, every scenario's expectations, real processes, and the socket.
- **New scenarios from 2026-12-07:**
  - the phase 4c day: three agents, one combined PR;
  - a timing job beside a full gate, where the cap holds;
  - a `pr` request whose evidence audit finds a disagreement;
  - a family that reads an undeclared input.
- **Agreement with today's gate (phases 3 and 4).**
  - **What must match:** the new client reaches the same verdicts as `tools/gate`, with every suite's counts equal.
  - **On which trees:** main and two PR branches.
  - **Then** the old driver is deleted; AGENTS.md's "Refactors" rule says no shims are kept.
- **gated's own gate:** changes to `tools/gated` are gated by its tests and scenarios, through a `test/tools/gated` suite added to `tools/gate/suites.ts` in phase 1.

## 9. What changes for agents and briefs

- **Agents:** run `npm run gate -- test` while working, `checkpoint` at milestones, and nothing else.
- **The coordinator:** sends `pr` and `integrate`.
- **Timed runs:** `npm run gate -- timing …`, from phase 5.
- **Briefs** stop carrying testing policy: "use gate test/checkpoint; the coordinator runs pr". The coordinator's how-work-is-gated memory points at the planner's table.
- **`explain`** replaces "uu is slow, is someone running something?": an agent, and the user, can see why a job waits.

## 10. Open questions

1. **Where does the planner's table live?**
   - The options: code (`tools/gated/plan.ts`), or data next to `suites.ts`.
   - Data is easier to read and review; code is easier to test.
   - Lean: data, with a test that checks it.
   - **Decided (phase 2):** data, `tools/gate/events.ts`, next to `suites.ts`: one directory says what the gate runs
     and when. The planner's code (`tools/gated/src/plan.ts`) only applies it, and `tools/gated/test/plan.test.ts`
     checks it: every pattern names a suite, no row below `pr` selects every suite (a table that would is refused),
     the slow engines only with `--engines`, Csmith only at `pr`, `integrate` and `campaign`, and the expected demand
     sets of the pull requests of 2026-12-07.
2. **Should `checkpoint` include one real-world round trip, such as SQLite's?** It is one of the slowest steps a backend change can break.
3. **What should `quietCores` be?** The timing cap needs a calibration run on uu before it is set; 4 is a guess.
   - **Answered (phase 5): 12 on uu**, all of gated's cores there. Four clang kernels (matmul, jacobi2d, sieve, fib),
     5 rounds on the reserved CPU, alone / beside 4 cores of spec / beside 12 cores (spec and the torture corpus) /
     alone again: the medians beside work were within 2.1 % of alone's, and alone again was within 2.7 % (sieve, whose
     spread is 5.6 % even alone). The reserved L3 group (`tools/uu/timed.sh`) already isolates a timed run from
     gated's 12 cores; the 2.5× of 2026-12-07 came at load 37, which gated, holding uu to 12 cores, cannot reach. The
     cap stays in the scheduler for hosts that need it; memory-heavy jobs still wait beside a timed run (cheap, and not
     separately measured). Not measured: real-world programs as the timed workload.
4. **Is a full re-run on toolchain upgrades acceptable?** A Node or clang upgrade invalidates every fingerprint. That's correct, but it makes the day of an upgrade a full re-run.
   - Phase 6: a suite's fingerprint holds only the tools it declares (`inputs.tools`; most suites only `node`), so a
     clang upgrade re-runs the native suites, not apps/query's tests. A Node upgrade still re-runs everything.
   - Integration: the fingerprint also holds the suite's definition and tools/gate's harness, so a change to
     the harness (the tools/gate code a job imports, its reporter, `hosts.ts`) re-runs every suite under reuse, as a
     toolchain upgrade does; a change to the driver, the planner's events or the reference check does not.
5. **Should the laptop be a host?**
   - For: it's useful for an agent's `test` events, at most `-j4`.
   - Against: it sleeps, and its toolchain differs from uu's.
   - Lean: `test` events only, never evidence for `pr`.
6. **Whose `suites.ts` judges a verdict?** (phase 4 left it open)
   - **Decided (integration): the client's,** which is the request's tree's: the client submits the worktree it runs
     in, and evidence from other trees is judged by the requesting tree's expectations (they are not in the
     fingerprint, and they apply to the records). A server-side judge would load each tree's `suites.ts` into the
     long-lived server for no case that occurs; `wait`/`status` from a checkout of another tree say so.
7. **Where does evidence live?** (phase 4: SQLite "becomes worth it for phase 6's evidence")
   - **Decided (integration): the snapshot,** with `prune()` keeping 7 days of evidence and the jobs it names. Its
     size after the PR's gate is in diary `log/05-…`; node:sqlite becomes worth it if the snapshot's whole-file write
     (at most once a second) grows slow.
