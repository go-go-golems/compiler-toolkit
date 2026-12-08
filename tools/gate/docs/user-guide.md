# The gate: a user guide

The gate answers one question about a tree: does it pass? It answers it at different depths for different moments.
An agent iterating on a change wants a quick answer about what it touched. A pull request's final tree needs every
check the change can affect. A timed benchmark needs a quiet machine. This guide explains how the gate decides what
each moment requires, how it runs that work on shared machines, and how a repository describes itself to it. Each
section explains a concept, then shows real commands and their real output.

The reference pages are [`cli.md`](cli.md) (every command and flag) and [`config-api.md`](config-api.md) (every
field of a `.gate.d/` script). The scheduler's design is [`scheduler.md`](scheduler.md).

**Contents**

1. [The model](#1-the-model)
2. [Configuring a repository from nothing](#2-configuring-a-repository-from-nothing)
3. [Suites, items and records](#3-suites-items-and-records)
4. [Events and the planner](#4-events-and-the-planner)
5. [Declared inputs and enforcement](#5-declared-inputs-and-enforcement)
6. [Fingerprints, evidence and the audit](#6-fingerprints-evidence-and-the-audit)
7. [The server and its executors](#7-the-server-and-its-executors)
8. [Quiet timing](#8-quiet-timing)
9. [A worktree's own configuration: `.local` links](#9-a-worktrees-own-configuration-local-links)
10. [`--here`: CI and the laptop](#10---here-ci-and-the-laptop)
11. [Troubleshooting](#11-troubleshooting)

## 1. The model

Six terms carry the rest of this guide.

- **Suite.** One check of the repository: a command, the directory it runs in, the architectures it runs on, and the
  counts it must reach. `test/apps/c` (apps/c's `npm test`) and `spec/native` (the WebAssembly spec suites compiled by
  the native backend) are suites.
- **Item.** The smallest unit a suite reports on: a spec script, a corpus program, a test file. A suite without an
  item lister is one item.
- **Record.** Counts per *record key* (`v1`, `checks-off`, `native`), summed from the items' result lines. A suite's
  expectations are minimums per key.
- **Event.** Why a test request is made: `test`, `checkpoint`, `pr`, `integrate`, `timing`, `sweep`, `campaign`.
- **Demand.** What the planner produces for an event: a suite on an architecture, its items, a strength (`required` or
  `recommended`), and a fingerprint.
- **Fingerprint** and **evidence.** A fingerprint is a hash of everything a suite's result depends on. Evidence is a
  record that an item passed with a given fingerprint. A later request whose demand has the same fingerprint may take
  the item from evidence instead of running it.

A request goes through four parts:

```mermaid
flowchart LR
  C["client: npm run gate -- EVENT<br/>loads .gate.d/, plans, fingerprints"] --> S["server (gated) on uu<br/>scheduler, evidence"]
  S --> U["executor on uu"]
  S --> B["executor on bling (over ssh)"]
  U --> J1["job: agent.ts --job<br/>in a copy of its inputs, under strace"]
  B --> J2["job: agent.ts --job"]
  J1 -->|"one line per item"| S
  J2 -->|"one line per item"| S
  S -->|"records, ledger"| V["client: verdict,<br/>judged by the suites it submitted"]
```

The client plans, because the plan depends on the worktree's configuration and its changed files. The server
schedules every agent's requests together, so identical work runs once and an agent's short test is not stuck behind
someone's long run. The executors start one job per piece of work. The client judges the result by the expectations
of the suites the request was submitted with (each demand carries its suite), so the same request gets the same
verdict from any checkout, however its configuration moved on since. `--here` (§10) joins all four in one process on
this machine.

## 2. Configuring a repository from nothing

The gate knows nothing about a repository until the repository describes itself in **`.gate.d/`**, a directory of
numbered scripts at its root. This section builds the smallest useful configuration and runs it. The repository is the
one `test/toy.test.ts` tests: two workspaces, `a` and `b`, where `b` depends on `a`.

To build it yourself (it copies the gate into `vendor/gate`, commits on `main`, and checks out a branch `work`):

```sh
bash ttmp/2026/12/07/CTK-029--*/scripts/07-toy-repository.sh /tmp/gate-guide/toy
cd /tmp/gate-guide/toy
```

### 2.1 The runner

Each workspace has a runner, `run.mjs`. With the argument `list` it prints its items and runs nothing. Otherwise it
runs the items named in the file `GATED_ITEMS` (all of them without it) and appends one JSON line per item to the file
`GATED_RESULTS`. An item passes when `src/answer.txt` says 42:

```js
// a/run.mjs
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
const items = ['one', 'two', 'three'];
if (process.argv[2] === 'list') for (const i of items) console.log(i);
else {
  const f = process.env.GATED_ITEMS;
  const run = f && existsSync(f) ? readFileSync(f, 'utf8').split('\n').filter(Boolean) : items;
  const answer = readFileSync(new URL('./src/answer.txt', import.meta.url), 'utf8').trim();
  for (const item of run)
    appendFileSync(process.env.GATED_RESULTS, JSON.stringify({ schema: 'ctk-records/2', item, key: 'k', outcome: answer === '42' ? 'pass' : 'fail', ms: 1 }) + '\n');
}
```

That is the whole contract between the gate and a runner (§3).

### 2.2 The configuration

Three scripts and a helper. The numbers order them; a file not named `NN-name.{js,ts,mjs,mts}` is not loaded. A number
only matters between definitions of the same name (a later `replace` wins); the helper is imported by name,
`#gate/lib.ts`, which the repository's `package.json` maps to `.gate.d/` (config-api §1.1).

```ts
// .gate.d/01-hosts.ts — one host: this machine (no ssh), two cores, its scratch space under root
import type { GateConfig } from '@go-go-golems/ctk-gate';

export default (g: GateConfig) => {
  g.host({ name: 'here', arch: 'x64', root: '/tmp/gate-guide/toy-host', env: {}, cores: ['0', '1'] });
};
```

```ts
// .gate.d/10-suites.ts — one suite per workspace: its runner, its items, what it must pass
import type { GateConfig, Suite } from '@go-go-golems/ctk-gate';
import { ARCH } from '#gate/lib.ts';

const suite = (ws: string): Suite => ({
  name: `test/${ws}`,
  what: `${ws}'s runner`,
  cwd: ws,
  argv: ['node', 'run.mjs'],
  list: ['node', 'run.mjs', 'list'],
  report: 'records',
  arch: [ARCH],
  jobs: 1,
  minutes: 0.05,
  timeout: 2,
  workspaces: [ws],
  expect: { k: { min: 3 } },
  tiers: ['full'],
});

export default (g: GateConfig) => {
  g.suite(suite('a'));
  g.suite(suite('b'));
};
```

```ts
// .gate.d/90-events.ts — test: what the change reaches; pr: everything, required where the change reaches it
import type { GateConfig } from '@go-go-golems/ctk-gate';

export default (g: GateConfig) => {
  const base = { sentBy: 'an agent', tier: null, mayTakeEverything: true, campaigns: 'none', timing: false, preemptible: false } as const;
  g.event('test', { ...base, runs: 'what the change reaches', take: [{ suites: ['test/*'], when: 'reached', strength: 'required', why: 'reached' }] });
  g.event('pr', {
    ...base,
    sentBy: 'the coordinator',
    runs: 'everything',
    take: [
      { suites: ['*'], when: 'reached', strength: 'required', why: 'reached' },
      { suites: ['*'], when: 'rest', strength: 'recommended', why: 'the rest' },
    ],
  });
};
```

`lib.ts` exports `ARCH`. (The script writes this machine's architecture into `01-hosts.ts` and `lib.ts`, and `DIR-host`,
beside the repository, into `root`.) The repository's `package.json` says `"type": "module"`, which makes the `.ts` files ES
modules (in a CommonJS repository name them `.mts`), and declares `"imports": { "#gate/*": "./.gate.d/*" }`, which lets
any script, in `.gate.d/` or in a ticket's folder, import the helper as `#gate/lib.ts`.

Every suite declares `workspaces`, and with them what it reads (§5). `expect: { k: { min: 3 } }` says that the record
key `k` must count at least three passes.

### 2.3 Loading it: `config`

```
$ node vendor/gate/bin/gate.ts config
.gate.d/ of /tmp/gate-guide/toy (config 9f01a73e710e):
  01-hosts.ts: 1 host
  10-suites.ts: 2 suites
  90-events.ts: 2 events
  not loaded: lib.ts (not NN-name.{js,ts,mjs,mts})
  2 suites, 0 campaigns, 0 timing families, 0 proposals; hosts here; events test, pr
  on request: none; inert: none; server: none; data pins: 0
```

A mistake stops the load with the file's name, and the command exits 2. A typo in a later file:

```
$ node vendor/gate/bin/gate.ts config
gate: 20-bad.ts: suite test/a: unknown key `timout` (name, what, cwd, argv, report, arch, jobs, minutes, timeout, workspaces, expect, tiers, prefix, list, env, inputs, data, fetch, failuresAllowed, memoryHeavy, optIn, engine)
```

### 2.4 Asking what a change needs: `plan`

`plan` reads the change (git's changed files against `--base`, or `--changed`) and prints what the event would run.
Nothing runs. A change to `a` reaches both suites, because `b` depends on `a`:

```
$ node vendor/gate/bin/gate.ts plan test --base main --changed a/src/answer.txt
config: .gate.d/ 01-hosts.ts, 10-suites.ts, 90-events.ts
plan test on tree 70c26392e694 against main: what the change reaches
  changed: a
  request 1: test worktree: 2 demands, 2 items, about 0 core-minutes
    why: reached
    required    test/a                                  x64        1 item        3 s on 1  350953ffaea0ffbd?
    required    test/b                                  x64        1 item        3 s on 1  459f75535fa00684?
```

A change to `b` reaches only `test/b`. At `pr` the other suite is still taken, as `recommended`:

```
$ node vendor/gate/bin/gate.ts plan pr --base main --changed b/src/answer.txt
config: .gate.d/ 01-hosts.ts, 10-suites.ts, 90-events.ts
plan pr on tree 70c26392e694 against main: everything
  changed: b
  request 1: pr worktree: 2 demands, 2 items, about 0 core-minutes
    why: the rest
    recommended test/a                                  x64        1 item        3 s on 1  350953ffaea0ffbd?
    why: reached
    required    test/b                                  x64        1 item        3 s on 1  459f75535fa00684?
```

Each `why:` line is the reason of the event's row that chose the demands under it (the toy's rows say `reached` and
`the rest`). The last column is each demand's fingerprint. It ends in `?` because `plan` does not know the hosts' tool versions
(§6). Each suite shows one item: its real items are listed when the request runs.

### 2.5 Running it: `test --here`

`--here` runs the request on this machine, through the same planner, scheduler and executor as the server, in one
process:

```
$ printf '42\n\n' > a/src/answer.txt
$ node vendor/gate/bin/gate.ts test --here --base main
config: .gate.d/ 01-hosts.ts, 10-suites.ts, 90-events.ts
here: here, 2 cores; every job enforced (strace)
test work for toy on tree af578520d7dd74b9 (HEAD f08832b + changes): 2 demands, 2 items before listing
  required    test/a                              x64
  required    test/b                              x64
  fingerprints with the toolchains of x64 (from this machine)
submitted r1: test work
  listed 2 of 2 suites' items on here in 0.1 s
PASS  test work (r1) on tree af578520d7dd74b9 after 0:00: 6 items, 6 run, 0 shared, 0 already proven
pass  test/a @x64                          here      k 3
pass  test/b @x64                          here      k 3
```

Each suite was listed (three items), each job ran enforced under `strace` in a copy of its declared inputs (§5), and
each suite's record `k` reached its minimum of 3. The exit code is 0.

When `b`'s answer is wrong, its three items fail, the verdict says which, and the exit code is 1:

```
$ echo 41 > b/src/answer.txt
$ node vendor/gate/bin/gate.ts test --here --base main
…
FAIL  test work (r1) on tree 1816792554be3533 after 0:00: 6 items, 6 run, 0 shared, 0 already proven
pass  test/a @x64                          here      k 3
FAIL  test/b @x64                          here      k 0 (3 failed)
      test/b/k on here: 0 passed, expected at least 3; 3 failed
ledger: 6 required items: 3 passed, 0 known failures (suites that allow them), 3 fail; 0 recommended or diagnostic
  fail     test/b @x64  one
  fail     test/b @x64  two
  fail     test/b @x64  three
```

That is a complete configuration. The rest of this guide explains each part in depth, using this repository's
configuration (`.gate.d/` at its root, eleven scripts and a helper) as the larger example.

## 3. Suites, items and records

### 3.1 The job contract

A job is one suite's command on one host, for some of its items. The gate gives it two environment variables:

- **`GATED_ITEMS`**: a file with one item name per line. The runner runs those items only. When it is unset, the
  runner runs everything.
- **`GATED_RESULTS`**: a file the runner appends to, one JSON line per finished item.

The line's schema is `ctk-records/2`:

```json
{"schema":"ctk-records/2","item":"v1/address","key":"v1","outcome":"pass","ms":412,"passed":95,"failed":0,"skipped":1}
```

- `item` is the runner's own name for it, exactly as its lister prints it.
- `key` is the record key it counts toward. The gate sums lines per key into records.
- `outcome` is `pass`, `fail`, `timeout`, `error`, `not-run` or `skip`. A `skip` is an item that does not apply on
  this target; it counts as skipped, never as a pass.
- `passed`, `failed`, `skipped` are given when one item has several results (a spec script's assertions).
- `error` holds a failure's first lines.

Results come from that file, never from the job's output. A job stopped midway (preempted, or its host lost) keeps
what it finished: the lines it wrote are kept, and a new job takes the remaining items.

A suite's `list` is the argv of its lister, which prints the items one per line and runs nothing. The gate lists a
request's suites on a host before it submits the request, so each job knows its items. A suite without `list` is one
item, run whole.

### 3.2 How a suite reports

The `report` field says how the gate gets a suite's records:

| `report` | what the gate reads | this repository's suites |
|---|---|---|
| `'records'` | the runner's `ctk-records/2` lines | spec, the corpora, libc-test, the real-world harness, bench |
| `'node-test'` | `npm test` with the gate's `node:test` reporter (`reporter.ts`) injected; one line per test file and checks mode, keys `checks-off` and `checks-on` | `test/<workspace>` |
| `'exit'` | nothing but the exit status: one record `ok` | `typecheck/<workspace>`, `check/ticket-references`, `gb/*` |

This repository's runners and their items:

| runner | item | example |
|---|---|---|
| spec (`apps/wasm/src/spec/main.ts`) | (suite, script) | `v1/address`, key `v1` |
| corpora (`apps/c/corpus`) | (engine, program) | `native/00040` |
| wasi-libc's tests | (engine, test) | `native/libc_test_functional_argv.wasm` |
| real-world harness (`apps/c/realworld`) | (project, engine, program, run) | `zlib/native/example/run`, key `zlib/native` |
| bench check (`tools/bench`) | (build, kernel) | `ours/fib`, key `ours` |
| package tests | none: `npm test` runs every file, one item | |

### 3.3 Verdicts

A suite **fails** when:

- its job exits non-zero, is killed, times out, or cannot start;
- it wrote no records;
- an expected key has no record, or passed fewer than its minimum;
- a key has a failure, unless the suite's `failuresAllowed` says why failures are allowed (a corpus has programs the
  compiler refuses on purpose), in which case the minimum alone decides.

Raise a minimum when a change makes more pass. Lowering one is a regression to explain in the commit that lowers it.

A `pr` or `integrate` verdict also prints the **ledger**: every required item by outcome. An item that no job reported
is `error`, or `not-run` after a failed predecessor; it is never silently missing. The final gate of PR #28:

```
PASS  pr ctk-029/gated (r184) on tree fba289379364074a after 5:38: 5957 items, 2905 run, 0 shared, 3052 already proven
…
ledger: 5957 required items: 4952 passed, 1005 known failures (suites that allow them); 0 recommended or diagnostic
```

The 1,005 known failures are items of suites with `failuresAllowed` (the torture corpus's 126, the real-world
reference builds' failures, and so on); those suites passed by their minimums.

## 4. Events and the planner

### 4.1 Why events

On 2026-12-07 three agents working toward one pull request each ran a full gate, because each one's change reached
every suite and each agent decided for itself how much to test (CTK-029 design §2). The planner removes that decision
from agents. An agent says *why* it is asking (`test` while iterating, `checkpoint` at a milestone); the repository's
event table says what that event runs. The table is policy written once, in `.gate.d/90-events.ts`.

### 4.1.1 Which event, when

The rule an agent keeps (`AGENTS.md` gives the first two points):

- **`test` while iterating.** After each change you want checked: a fix, a new test, a refactor step. It runs the
  checks of what you changed and nothing far away, and a newer `test` of yours replaces the older one
  (supersession, §7.3). A failing `test` is the normal state of work in progress.
- **`checkpoint` at a milestone**: a working, integrated state you would hand to someone, not the first tree after a
  change and not a fix of a single test. It adds the tests of every workspace the change reaches, the representative
  real-world programs and a changed front end's corpora, minutes more than `test`. One active at a time: a new one
  supersedes the older (keep the older with `--no-supersede`), and the submission names any other of yours still
  running.
- **`pr` and `integrate` are the coordinator's**, once per pull request on its final tree, and once per combined
  branch.
- **By hand, outside the gate**, only one test file while you edit it (`node --test test/x.test.ts`, a single
  `vitest` file). A workspace's whole suite, a spec suite, a corpus or a real-world build goes through the gate:
  `test` runs them on the hosts that are configured for them, records the evidence, and shares it with every other
  request of the same tree. To run one suite more than the event takes, ask for it: `test --also NAME` (§4.3).

In CTK-031 one agent sent a checkpoint 2.5 minutes into a turn, on a tree with six failing package tests; another
sent checkpoints for single fixes and added tests (66 minutes of request time); a third ran a spec runner by hand 46
times and sent no checkpoint (CTK-033 design-doc/01 §6.2). By this rule the first two were `test`s, and the third's
runs were `test`s with its suite joined or asked for with `--also`.

### 4.2 Rows: `own`, `reached`, `rest`

An event is a list of rows (`take`). Each row has suite patterns, a condition and a strength. For each suite, the
first row whose pattern matches and whose condition holds decides:

- **`own`**: the suite belongs to a workspace the change edits itself;
- **`reached`**: the suite reads a changed file (its declared inputs, §5), directly or through a workspace it depends
  on;
- **`rest`**: the change does not reach it.

`required` work is never cut. `recommended` work is cut to fit the event's budget (`budgetMin`) and reported as
deferred. A type-check is dropped where the same workspace's tests run, since they type-check first.

### 4.3 This repository's events

| Event | Sent by | What it runs |
|---|---|---|
| `test` | an agent, while iterating | type-checks of every workspace the change reaches; tests of the workspaces it changed; for a compiler change, `spec/native` and `bench` |
| `checkpoint` | an agent, at a milestone | `test`, plus the tests of every workspace the change reaches, SQLite, Lua, zstd and Doom natively, and the conformance corpora of a changed front end |
| `pr` | the coordinator, on a pull request's final tree | every suite the change reaches, required; the rest recommended within 30 minutes; each campaign whose workspaces the change reaches, once (Csmith, 440 seeds) |
| `integrate` | the coordinator, on a combined branch | as `pr`; no campaign when every part ran its own (`--campaigned`) |
| `timing` | an agent or the coordinator | the timed run (§8) |
| `sweep` | a schedule, or the user | every suite the change reaches, on the engines asked for, in preemptible pieces |
| `campaign` | a schedule, or the user | long fuzzing |

Two rules hold for every row:

- **Nothing below `pr` selects every suite.** `test` and `checkpoint` have `mayTakeEverything: false`. The planner
  refuses a plan that would take every suite of such an event (`gate: policy: test selects every suite, which only pr
  and above may (.gate.d/, the event table)`), and the configuration refuses a row that would always do so. Suites
  added with `--also` count too: `gate: policy: test with --also selects every suite, which only pr and above may:
  ask for fewer, or send pr`.
- **The slow engines only on request.** Suites on the interpreter and the RV32 emulator run only with `--engines
  interp,rv32emu`, or when `--suites` names one exactly (`g.onRequest` in `.gate.d/60-inputs.ts`).
- **One more suite, without changing the plan: `--also NAME`.** `test --also spec/eh-interp` runs the event's plan and
  that suite too, required (`why: asked for with --also`), whether or not it runs on request and whether or not a row
  of the event takes it; nothing is filtered. `--engines interp` would take every interpreter suite the event takes,
  and `--suites` keeps only what it names. `pr` and `integrate` refuse `--also`: their plan is the tracked table (a
  suite main should run there joins the event with `g.join`).

### 4.4 What the planner chooses, for real changes

A change to one test file of `packages/mid` at `test`:

```
$ npm run -s gate -- plan test --changed packages/mid/test/opt.test.ts
plan test on tree 77a9965f1112 against origin/main: the checks of the workspaces it changed, …
  changed: packages/mid
  request 1: test worktree: 1 demands, 1 items, about 1 core-minutes
    why: the tests of the workspaces it changed, checks off and on
    required    test/packages/mid                       x64        1 item       18 s on 2  f184858c6232cbf0?
```

A test file is not an input of anything but `packages/mid`'s own tests, so nothing else runs.

A change to the backend at `checkpoint`: the backend's tests, the tests of every workspace that depends on it, spec and
bench on both architectures, and the four representative real-world programs:

```
$ npm run -s gate -- plan checkpoint --changed packages/backend/src/x64/emit.ts
plan checkpoint on tree 77a9965f1112 against origin/main: everything in test, the tests of the workspaces it reaches, …
  changed: packages/backend
  request 1: checkpoint worktree: 14 demands, 14 items, about 61 core-minutes
    why: the tests of the workspaces it changed, checks off and on
    required    test/packages/backend                   x64        1 item       18 s on 2  69e24e3313fa312e?
    why: the tests of the workspaces that depend on it: minutes, and otherwise `pr` is the first to see a dependent's unit test break
    required    test/apps/c                             x64        1 item    3.0 min on 4  053346670d54042e?
    required    test/apps/wasm                          x64        1 item    1.0 min on 4  97304f80846dda08?
    required    test/apps/wasm                          arm64      1 item    1.0 min on 4  9d92728958348d6f?
    required    test/apps/workbench                     x64        1 item    6.0 min on 2  ea831ec2869fb41c?
    required    test/tools/bench                        x64        1 item       18 s on 2  4e5f7b13bfadef6e?
    why: for a compiler change: the spec suites natively and the benchmarks' checksums
    required    spec/native                             x64        1 item       36 s on 2  1b701b1b90846e6a?
    required    spec/native                             arm64      1 item       36 s on 2  101b58830dc421a3?
    required    bench                                   x64        1 item    1.6 min on 2  efc638a0eee82a11?
    required    bench                                   arm64      1 item    1.6 min on 2  bc756cc76df496c7?
    why: the representative real-world programs, natively, not round-tripped
    required    realworld/doom engine=native            x64        1 item    1.0 min on 2  0d7f7765789dea45?
    required    realworld/lua engine=native             x64        1 item       36 s on 2  5b393dce32e2a452?
    required    realworld/sqlite engine=native          x64        1 item    1.0 min on 2  d2f2c2b5d1a865e2?
    required    realworld/zstd engine=native            x64        1 item    7.0 min on 2  22924f8bf07dcf54?
  left out for their engine (--engines interp,rv32emu): 8 suites
```

A change to apps/c's front end at `checkpoint` adds the corpora of that front end (c-testsuite, torture, libc-test),
because the row for them is `own`:

```
$ npm run -s gate -- plan checkpoint --changed apps/c/src/sema/decl.ts
  changed: apps/c
  request 1: checkpoint worktree: 12 demands, 12 items, about 64 core-minutes
    why: the tests of the workspaces it changed, checks off and on
    required    test/apps/c                             x64        1 item    3.0 min on 4  053346670d54042e?
    …
    why: the conformance corpora of a changed front end (apps/c: c-testsuite, torture, libc-test; apps/wasm: the spec suite checked)
    required    corpus/c-testsuite engine=native        x64        1 item       48 s on 2  511238c8a2128c33?
    required    corpus/torture engine=native            x64        1 item    2.6 min on 4  e97dc9be1b1f1bb9?
    required    libc-test engine=native                 x64        1 item    2.0 min on 1  1d5949058320d197?
    …
```

The same change at `pr`: 54 demands, every one the change reaches required, the rest recommended, and a separate
Csmith campaign request:

```
$ npm run -s gate -- plan pr --changed apps/c/src/sema/decl.ts
  changed: apps/c
  request 1: pr worktree: 54 demands, 54 items, about 199 core-minutes; recommended work within 30.0 min
    why: the others, as far as the budget goes (their inputs did not change)
    recommended test/packages/toolkit                   x64        1 item       18 s on 2  eef61a9feeb75f0a?
    …
    why: every suite the change reaches
    required    test/apps/c                             x64        1 item    3.0 min on 4  053346670d54042e?
    …
  request 2: campaign worktree/csmith: 1 demands, 440 items, about 13 core-minutes
    why: a campaign the change reaches (apps/c), once at pr
    required    csmith engine=native                    x64      440 items   6.7 min on 2  9c5ff7cae50e0d20?
```

Csmith's campaign has no runner in the configuration yet (`g.campaign` without `argv`), so a real `pr` reports it
and does not submit it: `csmith: no runner in the configuration (g.campaign's argv), not submitted`.

### 4.5 `integrate`: a combined branch

`integrate` plans like `pr`, and takes the parts' trees with `--parts`. A demand whose fingerprint is equal on a part's
tree is marked "same inputs on <part>", and with evidence reuse (§6) those items come from the part's evidence.
`--campaigned` names the parts that ran their campaign on their final tree; when all did, no campaign is planned. An
`integrate` of *n* parts is weighted *n* in fair queueing, so a combined branch, which reaches nearly everything, is
not served last among equal requests (`scheduler.md`).

## 5. Declared inputs and enforcement

### 5.1 What a suite reads

Every suite declares what its result depends on:

1. its own workspaces (`workspaces`), restricted to `inputs.own` when given;
2. every workspace those depend on, each by what dependents read of it: everything but tests and documents
   (`['**', '!test/**', '!tests/**', '!docs/**', '!**/*.md']`), adjusted by `g.inputRule`;
3. the root `package.json` and `package-lock.json`, and `inputs.paths` (globs from the root);
4. third-party data (`data`, `fetch`), by pinned sha256;
5. tools (`inputs.tools`, default `['node']`), by version.

This repository's spec suite reads apps/wasm's runner and compiler sources and the P4 board's host side, which the
runner imports, but not apps/wasm's tests, benchmark results or firmware:

```ts
workspaces: ['apps/wasm'],
inputs: { own: ['package.json', 'src/**', 'p4/host/**'], tools: engine === 'native' ? ['node', 'cc'] : ['node'] },
```

The declarations do two jobs. **Selection:** a change reaches a suite when the suite reads a changed file, so a change
to a test file does not select the spec suites. **Fingerprints:** a suite's fingerprint hashes the files it reads
(§6).

### 5.2 Enforcement

A declaration that misses a file is dangerous: a change to that file would neither select the suite nor change its
fingerprint, and another tree's pass would be reused for it. So every job runs **enforced**:

- the job runs in a sparse copy of the tree that holds only its declared files, outside the worktree, with a
  `node_modules` of links in which an undeclared workspace's link dangles;
- it runs under `strace -ff -qq --seccomp-bpf -Z -y -s 4096 -e trace=%file`, which logs failed file calls only;
- after the job, every failed call on a path that is a file or directory of the whole tree, and not declared, is a
  **read outside its inputs**. The job fails, naming the files, even if the runner coped with the missing file.

A job's log says how it ran:

```
#gate test/a: node run.mjs
#gate in /tmp/gate-guide/toy-host/gated/jobs/5eee4d-j2/enforce/a on CPUs 0; 3 items; 2026-12-08T03:06:50.003Z
#gate enforced: 5 of the tree's 71 files (its declared inputs), traced
```

### 5.3 What a read outside looks like, and how to fix it

In the toy repository, make `a`'s runner also read `b`'s answer, which `test/a` does not declare:

```js
const answer = readFileSync(new URL('./src/answer.txt', import.meta.url), 'utf8').trim();
readFileSync(new URL('../b/src/answer.txt', import.meta.url), 'utf8'); // reads its neighbour: not declared
```

The enforced run fails `test/a`:

```
$ node vendor/gate/bin/gate.ts test --here --base main
…
FAIL  test work (r1) on tree de08628c842f41dc after 0:00: 6 items, 6 run, 0 shared, 0 already proven
FAIL  test/a @x64                          here      suite 0 (3 failed)
      test/a on here: read outside its inputs: b/src/answer.txt (declare them in the suite's inputs in .gate.d/, the file `npm run gate -- config` names; docs/user-guide.md §5.3)
      test/a on here: exited 1; log here:/tmp/gate-guide/toy-host/gated/jobs/d41d4a-j2/log
      test/a/k on here: no record with key "k" (expected at least 3 passed); the records have keys: suite
      test/a/suite on here: 3 failed (0 passed; no expectation)
pass  test/b @x64                          here      k 3
ledger: 6 required items: 3 passed, 0 known failures (suites that allow them), 3 fail; 0 recommended or diagnostic
  fail     test/a @x64  one
  …
```

The verdict names the files read outside. They are also on the last line of the job's log, and in the run's JSON
(`--json FILE`), as each item's failure and the job's `outside` list:

```
#gate read outside its inputs: b/src/answer.txt
```

```json
"failing": [
  "one: fail: read outside its inputs: b/src/answer.txt",
  …
],
…
"outside": [ "b/src/answer.txt" ]
```

Two things to know about this output:

- **The log is one command away:** `npm run gate -- log ID` prints each failing job's items with their errors and the
  end of its log, which the server reads on the host (no ssh). The verdict also names where the log is,
  `HOST:<the host's root>/gated/jobs/<server id>-<job>/log` (here `/tmp/gate-guide/toy-host/gated/jobs/d41d4a-j2/log`);
  a `--here` run's state is gone when it ends, so read that path directly.
- **The runner itself may fail first.** The undeclared file is not in the job's copy, so here the runner crashed with
  `ENOENT … open '…/enforce/b/src/answer.txt'` and the job exited 1. A runner that copes with a missing file (an
  `existsSync` check) exits 0, and the job fails on the trace alone.

**The fix is to declare the read**, in the configuration, not to work around the check. Here `test/a` reads one file
of `b`:

```ts
// .gate.d/20-a-reads-b.ts
import type { GateConfig } from '@go-go-golems/ctk-gate';

export default (g: GateConfig) => {
  g.suite.replace('test/a', s => ({ ...s, inputs: { paths: ['b/src/answer.txt'] } }));
};
```

```
$ node vendor/gate/bin/gate.ts test --here --base main
…
PASS  test work (r1) on tree f7aff2b95c29c096 after 0:00: 6 items, 6 run, 0 shared, 0 already proven
pass  test/a @x64                          here      k 3
pass  test/b @x64                          here      k 3
```

The declaration also changes selection: a change to `b/src/answer.txt` now reaches `test/a`:

```
$ node vendor/gate/bin/gate.ts plan test --base main --changed b/src/answer.txt
  request 1: test worktree: 2 demands, 2 items, about 0 core-minutes
    why: reached
    required    test/a                                  x64        1 item        3 s on 1  a20a01c46c26974e?
    required    test/b                                  x64        1 item        3 s on 1  1cb0b933dc64684e?
```

Where to declare depends on who reads the file:

| the reader | declare it in |
|---|---|
| one suite reads a file of its own workspace that `inputs.own` leaves out | that suite's `inputs.own` |
| one suite reads a file outside its workspaces | that suite's `inputs.paths` |
| every dependent of a workspace reads a part of it that `LIB_DEFAULT` or a rule leaves out | `g.inputRule(workspace, …)` |
| a suite runs through npm (npm reads every workspace's `package.json`) | `inputs.npm: true` |

The first enforced runs in this repository found these undeclared reads (CTK-029 `log/04`), all fixed by declaring:
npm reading every workspace's `package.json`; the real-world projects' shared `apps/c/realworld/wasi/missing.c`; the
spec runner's import of `apps/wasm/p4/host/serial.ts`; a patch named in chibicc's manifest outside `patches/`; the
gate's own end-to-end test reading apps/typed.

### 5.4 Limits

- A directory listing that returns fewer entries is invisible to the trace. A suite that enumerates a directory it
  declares only part of can pass with less.
- Third-party data and toolchains are outside the tree. They are not confined; they enter the fingerprint by pin and
  by version.
- `strace` does not nest. A suite that runs enforced jobs itself (the gate's own tests) skips those tests inside an
  enforced job.
- A suite that cannot run in a copy of its inputs may say why in `inputs.unenforced`. It then runs in the whole tree,
  and every change but inert directories selects it. None is marked in this repository.

## 6. Fingerprints, evidence and the audit

### 6.1 The fingerprint

A demand's fingerprint (`ctk-inputs/4`) is a sha256 over:

- the git object ids of the files the suite declares;
- how the suite runs: a hash of its definition as the configuration resolved it (argv, lister, environment, cwd,
  report, jobs, timeout, engine, prefix; not its expectations, which the client applies afterwards);
- the harness every job runs through (`HARNESS_FILES`: the gate's job code and its reporter, where the gate is in the
  tree);
- the jobs' environment on the hosts of the architecture, and the worktree's `.local` files when there are any (§9);
- the workspace list, for npm suites; the data's pins; the declared tools' versions.

It is 16 hex digits. **A trailing `?`** means a part is unknown: data without a pin, or no tool versions (as in
`plan`, which does not ask the hosts). A `?` fingerprint is never compared across trees.

### 6.2 Evidence and reuse

When an item passes in an enforced job (a suite's or a campaign runner's, with nothing read outside), the server
records it as evidence for its demand's key: family, variant, architecture and fingerprint. A job that did not run
enforced (a timed run, a host without `strace`) proves nothing for other requests; a suite that declares
`inputs.unenforced` does, since its fingerprint covers the whole tree. A later request whose demand has the same key takes the item from evidence, counted as
`already proven`. Work that is running for another request with the same key is attached to, counted as `shared`.

Two trees that differ only in files a suite does not read have the same fingerprint for that suite, so they share its
evidence. This is reuse across trees. Its conditions:

- the server runs the `REUSE` policy (keys by fingerprint); `SERVING` keyed by tree;
- only an enforced job's end, which says it read nothing outside, makes its items evidence;
- a fingerprint ending in `?` is keyed by tree;
- evidence expires after 7 days;
- known failures (items of `failuresAllowed` suites that failed) are never evidence.

From CTK-029's diary (`log/05`, Steps 5 and 6): the same request on the same tree, then on a tree that differed by one
diary file:

```
PASS  pr ctk-029/gated (r126) on tree d940393b7bf78641 after 0:00: 3 items, 0 run, 0 shared, 3 already proven
PASS  pr ctk-029/gated (r127) on tree b4832c6bfa880938 after 0:24: 3 items, 1 run, 0 shared, 2 already proven
```

r127's tree was new, but every fingerprint was equal: two items came from r122's evidence, and the third was re-run by
the audit.

Why a request still runs items that look unchanged: in PR #28's final gate (`r184`), 2,905 of 5,957 items ran. The
c-testsuite and torture corpora and gb's image check read data without a pin, so their fingerprints end in `?` and are
keyed by tree, and a new commit made a new tree; known failures are never evidence.

### 6.3 The audit

Reuse across trees is new, so it is audited. A `pr` request re-runs a random 5% (at least one item) of the required
items it would take from **another tree's** evidence. If a re-run does not pass, the request fails with a note naming
the proof it contradicts, and that work's evidence is dropped:

```
audit: <job> proved it on <tree>, with the same inputs; here it is fail
```

r184 audited 161 items; none disagreed. The audit catches what enforcement cannot see (an input outside the tree, a
nondeterministic suite) with a known probability; enforcement prevents the false fingerprint in the first place.

## 7. The server and its executors

### 7.1 Where it runs

This repository's `.gate.d/01-hosts.ts` declares three hosts and the server:

```ts
g.server({ host: 'uu', hosts: ['uu', 'bling'], sshHosts: ['bling'], dir: '~/ctk-uu/gated', socket: '/home/manuel/ctk-uu/gated/gated.sock' });
```

The server runs on uu as a user process (no systemd, no sudo). Its executor on uu is its child; bling's executor is
started by the server over ssh with a key that bling accepts only from uu, with `restrict`. Clients reach the server's
unix socket through an `ssh -L` forward made for each command. The laptop is a host only for `--here`.

### 7.2 Starting and stopping

```sh
npm run gate -- server up       # copy the gate and deploy.json to uu and bling; start the server
npm run gate -- server status   # whether it runs; its log's last lines
npm run gate -- server down     # SIGTERM: it saves its state and stops
```

`server up`, as recorded in CTK-029 `log/06`, Step 7:

```
uu: the code and deploy.json (config 919e5c23a43fc157) are in ~/ctk-uu/gated/app
bling: the code and deploy.json (config 919e5c23a43fc157) are in ~/ctk-arm64/gated/app
uu: executor connected
bling: executor connected
gated: listening on /home/manuel/ctk-uu/gated/gated.sock (pid 4006277)
the server runs on uu (pid 4006277); it starts the executors of bling over ssh
```

`deploy.json` is the configuration's server and hosts as data. The server and executors read it, never a `.gate.d/`:
configuration code runs only on the client, because the server is shared by every worktree and a worktree's script
must not run there. Each demand carries its suite as the client resolved it.

The server's state is the scheduler's snapshot (`state/scheduler.json`, written whole at most once a second) and each
job's item lines (`state/lines/`). A restarted server resumes from them.

**`server up` keeps whatever code already runs.** With a server running it copies nothing and says so; the code in
`gated/app/` is then still the code the server and its executors run. To run a tree's gate code (a pull request that
changes the scheduler or the executor), `server down`, then `server up` from that tree. Every request records the gate
code of the server that took it, and an event command says when that is not its tree's: `pr` and `integrate` refuse
when they change the gate (cli.md, "The server's gate code"). On 2026-12-08 a `pr` of a pull request that changed
`src/remote.ts` passed (r228) on the server and executors another worktree had started.

### 7.3 Submitting and following

```sh
npm run gate -- test              # plan, upload, submit, wait, judge
npm run gate -- pr --detach       # submit and return the request ids
npm run gate -- wait r62          # wait for a request and judge it
npm run gate -- status            # this worktree's active and recent requests (--all: everyone's)
npm run gate -- explain r21       # why its jobs are not running
npm run gate -- ledger r62        # its items that did not pass, failures first, each with its job
npm run gate -- log r62           # why they failed: the failing jobs' items, errors and logs' ends
npm run gate -- cancel r1         # your own; another requester's from another worktree needs --force
npm run gate -- hosts             # each host's cores, capacity, load, jobs
npm run gate -- dashboard         # all of it as a live page, forwarded from uu (docs/dashboard.md)
```

**Wait, do not poll.** `wait` returns when the verdict is in and prints progress every minute meanwhile; a loop of
`status` (or `sleep N; status`) costs calls and reports a snapshot that is stale by the time you read it. An active
request's `status` says so (`(npm run gate -- wait r617: returns with the verdict; progress every minute)`), and
`explain` on a request whose jobs all run says `nothing blocked: its jobs are running; npm run gate -- wait r859`.

**Supersession.** A new request with the same requester, task and event ends the older one if it is still active (it
reports `the request was superseded`); the submission says `supersedes rN (…)`. That is what you want while iterating
with `test`. A checkpoint that must keep its own verdict goes with `--no-supersede`. Do not invent a new `--task` per
milestone to escape the rule: each such request runs in full beside the others (CTK-031's A had four checkpoints of
about 4,150 items running at once); the submission names the requester's other active requests of the event and how
many items they still have to go. `docs/cli.md`, "Supersession".

`hosts`, as recorded in CTK-029 `log/03`, Step 4 (uu's `quietCores` was 4 then; it is 12 now):

```
uu (x64): up, executor connected; may use 12 of 12 cores; load 0.15 0.06 0.17 of 32 CPUs, sampled 4 s ago; 4 cores beside a timed run
bling (arm64): up, executor connected; may use 4 of 4 cores; load 0.12 0.09 0.09 of 20 CPUs, sampled 6 s ago
```

`explain` after bling's executor was stopped on purpose, in the same step:

```
spec/native @arm64, 163 items: queued 63 s, rank 3: bling unreachable
```

### 7.4 How the server orders work

The full rules are in [`scheduler.md`](scheduler.md). In short:

- **Ranks:** `timing` 0, `test` 1, `checkpoint` 2, `integrate` and `pr` 3, `sweep` 5, `campaign` 6. Each 5 minutes of
  waiting raises a job one rank.
- **Fair share** among equal ranks, with an `integrate` of *n* parts weighted *n*.
- **Backfilling:** a wide job reserves its start; narrower jobs fill the gap only if they do not delay it.
- **Headroom:** about a sixth of a large host (two of uu's twelve cores) is kept for `test` work. A job of a less
  urgent event that waits for cores counts them: `waiting for 4 cores on uu (and 2 kept for test work), free in about
  20 s`, or, when the jobs holding the cores have run past their estimates, `…; the jobs holding them have run past
  their estimates` (the estimate is then no guide to when they end).
- **Preemption:** a `test`, `checkpoint`, `integrate` or `pr` job that has waited 2 s for cores stops preemptible jobs
  of a worse rank; they keep their finished items.

### 7.5 When a host goes away

A host whose executor disconnects takes no new jobs; 45 s later it is lost, and its jobs' remaining items wait for it
(or another host of its architecture). The executor keeps its running jobs for 30 s after its connection ends, for a
new connection to adopt them; after that it stops them. A job that finishes inside that grace, after the server has
called the host lost, is currently thrown away and run again (CTK-029 `log/03`, Step 4: spec/native on bling finished
its 221 items in the grace, and its 163 unreported items ran again).

bling is shared with other projects, so its executor samples its load every 10 s and the server lets gated use what
the load leaves of its 4 cores.

## 8. Quiet timing

A timed benchmark run needs a quiet machine. On 2026-12-07 a baseline taken at uu load 37 was 2.5 times off, even on
the reserved CPUs. The `timing` event therefore has rank 0, and while a timed job holds a host's `timing` resource:

- other work on that host keeps to the host's `quietCores`;
- no job of a `memoryHeavy` suite starts there (the torture corpus, xz, MicroPython);
- running jobs above the cap are preempted if they can be, or waited for; `explain` shows that wait.

**uu's `quietCores` is 12**, all of gated's cores there. A calibration (`scripts/02-quiet-calibration.sh`, CTK-029
`log/03`, Step 6) timed four clang kernels on uu's reserved CPU alone, beside 4 cores of gate work, beside 12 (with the
torture corpus), and alone again. The medians beside work were within 2.1% of alone's, and alone again was within
2.7%: gate work moved the timings no more than uu drifts on its own, because `tools/uu/timed.sh`'s reserved L3 group
already isolates the timed CPU. The memory-heavy exclusion stays.

A timed run:

```sh
npm run gate -- timing --label my-change -- --workloads fib,sieve --builds clang --rounds 2
# or, the same through the bench's wrapper:
tools/bench/uu.sh my-change --workloads fib,sieve --builds clang --rounds 2
```

The label names the results, which come back to `tools/bench/out/results/`. The verdict is followed by what ran beside
the timed job, so a noisy result can be explained afterwards (CTK-029 `log/03`, Step 6):

```
timed job j37: at its start 0 cores of other work (none), load 8.99 5.75 3.29
timed job j37: at its end 0 cores of other work (none), load 8.70 6.00 3.45
```

That run showed load 9 with no gated work beside it: another agent's gate outside gated was running on uu.

## 9. A worktree's own configuration: `.local` links

A branch sometimes needs the gate configured differently: a suite of its own, a changed minimum, a longer timeout
while it reworks something. Its scripts live with its ticket, committed, and are linked into `.gate.d/` for the life
of the branch:

```ts
// ttmp/T-1/gate/50-slow-b.ts — this branch's own override: test/b gets a longer timeout while b is being reworked
import type { GateConfig } from '@go-go-golems/ctk-gate';

export default (g: GateConfig) => {
  g.suite.replace('test/b', s => ({ ...s, timeout: 10 }));
};
```

```
$ node vendor/gate/bin/gate.ts link ttmp/T-1
.gate.d/50-slow-b.local.ts -> ttmp/T-1/gate/50-slow-b.ts
```

`link` takes files or a directory (its `gate/` files). It makes a relative symlink named `NN-name.local.EXT`, which
`.gitignore` ignores (`.gate.d/*.local.*`). The link takes its place in the sequence by its number, and every command
says it is loaded:

```
$ node vendor/gate/bin/gate.ts plan test --base main
config: .gate.d/ 01-hosts.ts, 10-suites.ts, 50-slow-b.local.ts -> ttmp/T-1/gate/50-slow-b.ts, 90-events.ts (1 .local: this worktree's own)
plan test on tree 02322d780e1d against main: what the change reaches
  changed: none; outside the workspaces ttmp/T-1/gate/50-slow-b.ts
  request 1: test worktree: 1 demands, 1 items, about 0 core-minutes
    why: reached
    required    test/b                                  x64        1 item        3 s on 1  f614ec7d266a589f?
```

Without the link, the same plan has no demands. With it, `test/b` counts as reached, because a `.local` file touched
its definition: it is not main's `test/b` any more.

Three rules keep overrides contained:

- **A `.local` file enters every fingerprint**, so a request with an override never shares evidence with one without.
- **`pr` and `integrate` refuse a configuration with a `.local` file.** A pull request's gate is the tracked
  configuration:

  ```
  gate: pr: the configuration loads .gate.d/50-b-on-request.local.ts, a worktree's own; a pull request's gate is the tracked configuration (npm run gate -- unlink, or move the file into .gate.d/ as a regular numbered file)
  ```

- **Merging never carries a link.** The ticket's files reach main; the symlink does not. To keep an override for good,
  move it into `.gate.d/` as a regular numbered file in the pull request.

`unlink` removes the links (`removed .gate.d/50-slow-b.local.ts`). `link` refuses a file outside the worktree and a name
that is already taken.

A ticket's script imports `.gate.d/`'s shared code by name (`import { ARCH } from '#gate/lib.ts'`: a relative
`./lib.ts` would resolve in the ticket's folder, where the file lives), and adds its own suite to an event with
`g.join('test', row)`, from a file of any number; only an override of a shared definition (`replace`) needs a number
above that definition's file (config-api §1.1, §6).

**A suite of your own**, with its data fetched, its inputs, its expectations keyed by the runner's record key and its
rows in `test` and `checkpoint`: config-api §11 has a complete ticket script for this repository (the
exception-handling spec suite), which a test loads from that page, and what each part of it must get right.

## 10. `--here`: CI and the laptop

`npm run gate -- EVENT --here` runs a request without a server. The planner, the server's scheduler driver and the
executor run joined in one process; the worktree itself is the tree (nothing is copied); the scheduler's state is in a
temporary directory, so no evidence outlives the run. The host is a configuration host without `ssh` whose
architecture is this machine's (`--host NAME` to choose one). Demands of other architectures are left out, with a
note.

```
$ npm run -s gate -- test --here --changed packages/mid/test/opt.test.ts
config: .gate.d/ …
here: laptop, 4 cores; every job enforced (strace)
test ctk-029/gated for gated-a on tree dcf72d5a83ffd677 (HEAD 3c5034f + changes): 1 demands, 1 items before listing
  required    test/packages/mid                   x64
  fingerprints with the toolchains of x64 (from this machine)
submitted r1: test ctk-029/gated
PASS  test ctk-029/gated (r1) on tree dcf72d5a83ffd677 after 0:09: 1 items, 1 run, 0 shared, 0 already proven
pass  test/packages/mid @x64               laptop    checks-off 63, checks-on 63
```

Jobs run enforced when `strace` works on the machine; otherwise they run in the worktree and the `here:` line says `no
strace here: jobs run in the worktree, not enforced`, and their passes are not evidence (§6.2). `--here` needs a git worktree, because a tree is identified by
its hash.

This repository's CI (`.github/workflows/test.yml`) runs `npm test` in every workspace and does not call the gate.

## 11. Troubleshooting

Each entry is a failure that happened, with what it looked like.

**A job fails with "exited 1" and no reason.** `npm run gate -- log ID` prints the end of each failing job's log and
its items' errors, read by the server on the host; `log ID SUITE@ARCH --tail 200` shows more of one demand's. Do not
ssh to the gate's hosts for it. A read outside its inputs is named in the verdict itself (§5.3).

**`read outside its inputs: <files>`.** A suite read a file it does not declare. Declare it (§5.3's table) and rerun
that suite alone (`--suites NAME`). Do not mark the suite `unenforced` to make the message go away.

**`gate: policy: test selects every suite, which only pr and above may (.gate.d/, the event table)`.** An event with
`mayTakeEverything: false` would take every suite for this change. In a small repository, where one change reaches
every suite, set `mayTakeEverything: true` for that event; the rule is the repository's policy, not the tool's (the
toy repository sets it).

**`gate: pr: the configuration loads .gate.d/….local.ts, a worktree's own; …`.** Unlink the override, or move it into
`.gate.d/` as a regular file (§9).

**`gate: the configuration declares no server (g.server in .gate.d/): gated has nowhere to run`.** The server's
commands (`hosts`, `status`, `wait`, a submission without `--here`) need `g.server`, even with `CTK_GATED_SOCKET` set.
Use `--here`, or declare a server.

**`nothing to submit`.** The plan is empty after `--suites` filtered it, or the change reaches nothing. A pattern in
`--suites` (a prefix, a glob) only keeps suites the plan chose; a name without `*` also asks for a suite that runs only
on request (a slow engine's, an `optIn` one), as `--engines` asks for an engine's:

```
$ npm run -s gate -- pr --dry-run --changed apps/c/src/index.ts --suites corpus/torture/interp
pr ctk-029/review for gated-review on tree e9f128a4485af09c (HEAD e9157d1 + changes): 1 demands, 1 items before listing
  required    corpus/torture/interp               x64
would upload the tree to uu and submit 1 request(s) to the server on uu
```

A name the event's table does not take for the change still stays out, and the plan says so (at `test`, which takes
no corpus: `corpus/torture/interp: named in --suites, but test does not take it for this change (the event table)`).
`plan` lists what it left out and how to ask for it (`--engines interp,rv32emu`, or by exact name). To run such a suite
beside the event's plan, ask for it with `--also NAME` (§4.3).

**A suite passes alone but fails its minimum in a gated job.** Count the tests that skip inside a gated job. In PR #28
the gate's own tests counted 137 there, not 139: three tests skip in a job (the enforced test, because `strace` does not
nest; two planner tests that read git history, because the uploaded tree is not a git checkout). The minimum is what a
gated job counts.

**`server up` fails with `ctk-uu/gated/server.log: No such file or directory`.** Fixed in c9debee: the server's paths
were relative to the wrong directory. If it reappears, the server's `dir` is being used without `$HOME`.

**A job's agent dies with `RangeError: Maximum call stack size exceeded at readTraces`.** Fixed in 37410ff: a
whole-program build's trace misses hundreds of thousands of paths, and reading it spread them as function arguments.
The server dropped the job's 782 streamed lines, since its end did not say it ran enforced, and the items ran again.
A job's trace can be hundreds of MB while it runs (377 MB for xz); a job deletes it at its end.

**`wait ID` never returns after `cancel ID`.** Fixed in 37410ff: a cancelled request did not report its end.

**`check/ticket-references` fails with `stale: tools/bench/uu.sh no longer has "--exclude 'ttmp/**/sources'"`.** The
reference check keeps a list of lines that may name `ttmp/`, and it fails on an entry whose line is gone. Remove the
entry from `refs.ts`'s `NAMES` (it happened when two branches merged without a textual conflict).

**`SyntaxError: Unexpected identifier 'declare'` when a `.ts` file loads.** Node's type stripping reads `private
declare` as TypeScript's field modifier, though `tsc` accepts it as a method name. Rename the member. `tsc` passing is
not proof that Node will load a `.ts` file.

**`[MODULE_TYPELESS_PACKAGE_JSON] Warning: Module type of file:///…/.gate.d/10-suites.ts … is not specified`.** The
nearest `package.json` does not say `"type": "module"`. Add it, or name the scripts `.mts`.

**A host is `lost` and its items wait.** Its executor disconnected more than 45 s ago. `server status` and the server's
log say why; `explain ID` lists what waits for it. When the executor returns, the remaining items run.
