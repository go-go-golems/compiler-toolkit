# The gate: a user guide

The gate answers one question about a tree of a repository: does it pass? This guide teaches what the gate is for, the
model it works by, and how to use it every day: what to run by hand, which request to send when, how to read a
verdict, how to write suites, and how to build a gate setup for the task in front of you. It is written for a developer
or a coding agent who has never used the gate and will use it tomorrow.

The model comes first (chapters 1 to 7), because the commands are simple once the model is clear and confusing without
it. The working chapters follow (8 to 13). If you must send a request today, read chapter 1 and chapter 8, then come
back for the rest.

Every command output in this guide was produced by running the command; long output is shortened at a marked `…`.
Two repositories serve as examples: a toy of two workspaces, small enough to show whole, and this repository, whose
configuration is the directory `.gate.d/` at its root. The reference pages are [`cli.md`](cli.md) (every command,
option and exit code), [`config-api.md`](config-api.md) (every function and field of a configuration script),
[`scheduler.md`](scheduler.md) (how the server decides) and [`dashboard.md`](dashboard.md); chapter 14 says which
question each one answers.

**Contents**

1. [What the gate is for](#1-what-the-gate-is-for)
2. [A repository describes itself: `.gate.d/`](#2-a-repository-describes-itself-gated)
3. [Suites, items and records](#3-suites-items-and-records)
4. [Events and the planner](#4-events-and-the-planner)
5. [Declared inputs and enforcement](#5-declared-inputs-and-enforcement)
6. [Fingerprints, evidence and reuse](#6-fingerprints-evidence-and-reuse)
7. [The server, its hosts and executors](#7-the-server-its-hosts-and-executors)
8. [The working loop](#8-the-working-loop)
9. [Writing tests and suites](#9-writing-tests-and-suites)
10. [Task-specific gate setups](#10-task-specific-gate-setups)
11. [Sharing the machines](#11-sharing-the-machines)
12. [Without the server: `--here`](#12-without-the-server---here)
13. [Troubleshooting](#13-troubleshooting)
14. [Where to look next](#14-where-to-look-next)

[Glossary](#glossary)

## 1. What the gate is for

This chapter states the problem the gate solves, names its three parts, and follows one request from the command line
to its verdict. The rest of the guide takes each part in turn.

### 1.1 The problem

A repository like this one has many checks. Each workspace has unit tests, run twice (with the toolkit's internal
checks off and on). There are conformance suites (the WebAssembly specification's test scripts, two C test corpora),
real-world programs compiled and run, and benchmark checksums, on two architectures and on several engines. Running all
of it costs hours of machine time. Several agents and a person work at once, each in a git worktree of its own, and
they share a small number of test machines: here `uu`, an x86-64 machine with sixteen cores for tests, of which a timed run takes four while it runs, and `bling`, an
AArch64 machine whose ten efficiency cores (Cortex-A725) are the gate's and which other projects use too.

Three questions follow from that situation. Left to whoever happens to run the tests, each is answered badly:

- **How much to test?** An agent that decides for itself either runs too little, and misses the regression a dependent
  workspace's tests would have shown, or runs everything for a one-line fix and holds the machines for an hour.
- **Who runs what, where, and when?** Runs started independently on one machine slow each other down until none
  finishes soon. A test an agent is waiting on sits behind someone's hour-long run. A timed benchmark beside other work
  measures the other work.
- **Can a result be trusted, and reused?** Two worktrees that differ only in a diary file should not both spend minutes
  on the specification suite. But reusing a pass is safe only if you know everything that pass depended on.

### 1.2 What the gate does

The gate has three parts, one for each question.

- **The planner** decides how much to test. A request names its *event*, the reason it is made: `test` while you
  iterate, `checkpoint` at a milestone, `pr` on a pull request's final tree, and a few more. The planner combines the
  event with what the tree changed and produces the exact list of checks that reason requires. How much each event
  runs is the repository's policy, written once in its configuration, not a choice each requester makes.
- **gated, the server,** decides who runs what, where and when. It is one scheduler for every requester, running on
  one machine, with an *executor* on each test machine that starts the jobs. Identical work runs once and is shared; a
  short `test` is not stuck behind a long run; a timed run gets a quiet machine.
- **Evidence** makes results safe to reuse. Every check declares what it reads. Each job runs in a copy of the tree
  that holds only those files, under `strace`, and fails if it reads anything else. A pass is recorded against a
  *fingerprint* of those inputs, and a later request whose check has the same fingerprint takes the pass instead of
  running the check again.

The gate itself knows nothing about the repository it tests. The repository describes itself (its checks, its
machines, its events) in numbered TypeScript scripts in `.gate.d/` at its root (chapter 2), and the gate loads them.

A request travels like this:

```mermaid
flowchart LR
  C["client: npm run gate -- EVENT<br/>loads .gate.d/, plans,<br/>uploads the worktree"] -->|request| S["gated, the server on uu:<br/>one scheduler, the evidence"]
  S --> U["executor on uu"]
  S --> B["executor on bling (over ssh)"]
  U --> J1["job: a suite's items,<br/>in a copy of its inputs"]
  B --> J2["job"]
  J1 -->|"one line per item"| S
  J2 -->|"one line per item"| S
  S -->|"results"| V["client: the verdict"]
```

The client plans, because the plan depends on the worktree's configuration and its changed files. The server
schedules every requester's work together. The executors start one job per piece of work and stream each item's result
back as it finishes. The client judges the result against the expectations the request was submitted with, so the same
request gets the same verdict from any checkout.

### 1.3 A first session

Here is one request from start to finish, in this repository. The change is a new test file in `apps/typed` that is
wrong on purpose: it asserts that two and two make five.

First, ask what the `test` event would run for this change. `plan` reads the configuration and the worktree's changed
files, prints the plan and runs nothing. `--base` names the commit the branch started from, so that only this branch's
changes count (§8.4):

```
$ npm run -s gate -- plan test --base 003b28b
config: .gate.d/ 01-hosts.ts, 02-data.ts, 10-suites-packages.ts, 20-suites-wasm.ts, 30-suites-c.ts, 35-suites-bench.ts, 36-suites-realworld.ts, 40-suites-gb.ts, 50-campaigns.ts, 60-inputs.ts, 90-events.ts
plan test on tree e3720732bb0d against 003b28b: the checks of the workspaces it changed, at their quick variant: the package tests in both modes, and for a compiler change spec native and the bench checksums
  changed: apps/typed
  request 1: test worktree: 1 demands, 1 items, about 1 core-minutes; expected under a minute on idle hosts (configured times)
    why: the tests of the workspaces it changed, checks off and on
    required    test/apps/typed                         x64        1 item       18 s on 2  8ff44eeef60b3fe2?
```

The first line lists the configuration files it loaded (every command prints it). The plan has one *demand*: the suite
`test/apps/typed` (the workspace's `npm test`) on x86-64, required, about 18 seconds on two cores. The `why:` line is
the reason the event's policy gives for taking it. The request line ends with how long the request would take if the
configuration's hosts were idle, at the times the suites are configured with (`expected under a minute on idle hosts`);
the server's own estimate, which counts the queue, comes with the submission (§8.6).

Then send the request. `--detach` submits it and returns at once with its id:

```
$ npm run -s gate -- test --base 003b28b --detach
config: .gate.d/ 01-hosts.ts, …, 90-events.ts
test ctk-035/gate-usability for gate-usability on tree e3720732bb0dcd85 (HEAD 003b28b + changes): 1 demands, 1 items before listing
  required    test/apps/typed                     x64
  fingerprints with the toolchains of x64, arm64 (from the server's executors)
uu: copied 2309 files of tree e3720732bb0dcd85 in 1.7 s
submitted r1310: test ctk-035/gate-usability: 1 items, expected under a minute (measured times)
r1310
npm run gate -- wait r1310   (explain ID: why one waits)
```

The request is `r1310`. Its *task* is the branch's name and its *requester* the worktree's directory name; the tree is
the worktree as it is, uncommitted changes included. The `submitted` line says how many items it has and when it is
expected to end, here from the times this suite took in earlier runs (`measured times`, §8.6). `wait` returns when the
verdict is in:

```
$ npm run -s gate -- wait r1310
config: .gate.d/ 01-hosts.ts, …, 90-events.ts
FAIL  test ctk-035/gate-usability (r1310) on tree e3720732bb0dcd85 after 0:06: 1 items, 1 run, 0 shared, 0 already proven
FAIL  test/apps/typed @x64                 uu        checks-off 35 (1 failed)
      test/apps/typed on uu: exited 1; log uu:~/ctk-uu/gated/jobs/0cfb9f-j1311/log
      test/apps/typed/checks-off on uu: 1 failed (35 passed)
ledger: 1 required items: 0 passed, 0 known failures (suites that allow them), 1 fail; 0 recommended or diagnostic
  fail     test/apps/typed @x64  test/apps/typed  [j1311]
  why they failed: npm run gate -- log r1310 (a job's log: --job J)
  log: npm run gate -- log r1310 test/apps/typed@x64
```

The first line is the request's verdict. The next says that the suite's *record* `checks-off` counted 35 passing tests
and one failure. The *ledger* lists the items that did not pass, each with the job that ran it, and the last lines give
the exact command that shows why (§8.7 reads it). The exit code is 1; it is 0 when every request passed and 2 for a
usage or configuration error.

**Summary.**

- The gate decides how much to test (the planner), runs it on shared machines (gated), and reuses passes whose inputs
  have not changed (evidence).
- A repository describes itself in `.gate.d/`; the gate knows nothing else about it.
- A request names an event; `plan` shows what it would run; the verdict comes back with a ledger and a command to read
  the failure.

## 2. A repository describes itself: `.gate.d/`

This chapter explains how a repository tells the gate about itself: a directory of numbered scripts that declare suites,
hosts and events. It builds the smallest complete configuration and loads it, then shows this repository's.

### 2.1 Scripts and how they compose

`.gate.d/` is a directory at the repository's root. Each file named `NN-name.EXT` in it (`NN` one or more digits,
`EXT` one of `js`, `ts`, `mjs`, `mts`) is a *script*: its default export is a function that receives a `GateConfig`,
conventionally named `g`, and declares things through it. `g.suite(…)` declares a suite, `g.host(…)` a machine,
`g.event(…)` an event's policy, `g.join(…)` adds a suite to an event; [`config-api.md`](config-api.md) lists every
function. The scripts load in the order of their numbers. Any other file in the directory (a helper the scripts
import, a README, a `tsconfig.json`) is not loaded.

A configuration is many small files: shared ones in `.gate.d/`, and a worktree's own ones, kept in a ticket's folder
and linked into `.gate.d/` as `NN-name.local.EXT` for the life of a branch (§9.2). Three rules keep such files
composable:

1. **A file's number is only precedence between definitions of the same name.** A later file may change or remove what
   an earlier one declared (`g.suite.replace`, `g.suite.remove`); of two definitions, the later wins. Nothing else
   depends on a number.
2. **Shared code is imported by name, never by a relative path.** The repository's root `package.json` maps a name to
   the directory (`"imports": { "#gate/*": "./.gate.d/*" }`), and every script writes `import { … } from
   '#gate/lib.ts'`. The same line then works in `.gate.d/` and in a ticket's folder.
3. **Adding to something never requires replacing it.** A suite joins an event with `g.join(event, row)`, from a file
   of any number.

Configuration code runs only on the client, the machine where you type the command. The server is shared by every
worktree and never runs a worktree's scripts; each request carries its suites as the client resolved them.

### 2.2 The smallest configuration

The toy repository has two workspaces, `a` and `b`; `b` depends on `a`. Each has a runner, `run.mjs`, which chapter 3
shows, and a file `src/answer.txt` that holds `42`. Its root `package.json` declares the workspaces, ES modules and the
`#gate/*` name:

```json
{ "name": "toy", "private": true, "type": "module", "workspaces": ["a", "b"], "imports": { "#gate/*": "./.gate.d/*" } }
```

Its `.gate.d/` holds three scripts and a helper:

```ts
// lib.ts — what the scripts share; not numbered, so the gate does not load it as a script
export const ARCH = 'x64' as const;
```

```ts
// 01-hosts.ts — one host: this machine (no ssh), two cores, its scratch space under root
import type { GateConfig } from '@go-go-golems/ctk-gate';

export default (g: GateConfig) => {
  g.host({ name: 'here', arch: 'x64', root: '/tmp/ctk034/toy-host', env: {}, cores: ['0', '1'] });
};
```

```ts
// 10-suites.ts — one suite per workspace: its runner, its items, what it must pass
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
// 90-events.ts — test: what the change reaches; pr: everything, required where the change reaches it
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

A suite is data: the command to run (`argv` in `cwd`), the command that lists its items (`list`), how it reports
(`report`), the architectures it runs on, the cores it is given and its runner's parallelism (`jobs`), its expected and maximum minutes, the
workspaces whose code it runs, and what it must pass (`expect`: the record `k` must count at least three passes).
A helper such as `suite(ws)` is ordinary TypeScript: a configuration is a program. The `import type` lines are erased
when Node strips the types, so the scripts need no installed package to run.

To build the toy yourself, add `a/package.json` (`{ "name": "a" }`) and `b/package.json` (`{ "name": "b",
"dependencies": { "a": "*" } }`), each workspace's `run.mjs` (§3.1) and `src/answer.txt`, a `.gitignore` with
`node_modules/`, and a copy of this repository's `tools/gate` at `vendor/gate`. Then run `npm install` (it writes
`package-lock.json` and links the two workspaces under `node_modules/`, which the gate reads), `git init -b main`, commit
everything, and create a branch to work on (`git checkout -b work`). A toy has no `origin/main`, so its commands
take `--base main`.

### 2.3 Loading it: `config`

`config` loads the scripts and says what each one declared:

```
$ node vendor/gate/bin/gate.ts config
.gate.d/ of /tmp/ctk034/toy (config 6f737656f669):
  01-hosts.ts: 1 host
  10-suites.ts: 2 suites
  90-events.ts: 2 events
  not loaded: lib.ts (not NN-name.{js,ts,mjs,mts})
  2 suites, 0 campaigns, 0 timing families, 0 proposals; hosts here; events test, pr
  on request: none; inert: none; server: none; data pins: 0
```

(The toy keeps a copy of the gate at `vendor/gate`; in this repository the command is `npm run gate -- …`.) A mistake
stops the load with the file's name, and the command exits 2. A script that misspells a field:

```
$ node vendor/gate/bin/gate.ts config
gate: 30-typo.ts: suite test/b: unknown key `timout` (name, what, cwd, argv, report, arch, jobs, minutes, timeout, workspaces, expect, tiers, prefix, list, env, inputs, data, fetch, failuresAllowed, memoryHeavy, optIn, engine)
```

This repository's configuration is larger, but has the same shape:

```
$ npm run -s gate -- config
.gate.d/ of /home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/user-guide (config 4c5465a6fc81):
  01-hosts.ts: 3 hosts
  02-data.ts: 1 fetch
  10-suites-packages.ts: 29 suites
  20-suites-wasm.ts: 8 suites
  30-suites-c.ts: 7 suites
  35-suites-bench.ts: 1 suite
  36-suites-realworld.ts: 72 suites
  40-suites-gb.ts: 3 suites
  50-campaigns.ts: 1 campaign, 1 timing, 2 proposals
  60-inputs.ts: 2 inputRules
  90-events.ts: 7 events
  not loaded: lib.ts (not NN-name.{js,ts,mjs,mts})
  not loaded: tsconfig.json (not NN-name.{js,ts,mjs,mts})
  120 suites, 1 campaigns, 1 timing families, 2 proposals; hosts laptop, uu, bling; events test, checkpoint, pr, integrate, timing, sweep, campaign
  on request: interp, rv32emu; inert: ttmp/; server: uu (hosts uu, bling); data pins: 18
```

Its files are described in the gate's [README](../README.md), "This repository's configuration".

**Summary.**

- A repository's configuration is the numbered scripts in `.gate.d/`; each declares through `g`.
- A number orders definitions of the same name and nothing else; shared code is imported as `#gate/…`; `g.join` adds
  a suite to an event from any file.
- Configuration code runs on the client only; `config` shows what loaded and what each file declared.

## 3. Suites, items and records

This chapter explains what a suite runs, how its results reach the gate, and how the gate turns them into a verdict.
Writing a runner (§9.3) and reading a failure (§8.7) both depend on it.

### 3.1 The job contract

A *suite* is one check of the repository: `test/apps/c` (apps/c's `npm test`), `spec/native` (the WebAssembly
specification's scripts compiled by the native backend). Its *items* are the smallest units it reports on: a
specification script, a corpus program, a test file. A *job* is one suite's command on one host, for some of its items.

The gate and a suite's runner share a small contract, two environment variables and one line format:

- **`GATED_ITEMS`** names a file with one item per line. The runner runs those items only; when the variable is unset,
  it runs everything.
- **`GATED_RESULTS`** names a file the runner appends to, one JSON line per finished item.
- The suite's **lister** (its `list` argv) prints the items, one per line, and runs nothing.

The toy's runner is the whole contract in a dozen lines:

```js
// run.mjs — `list` prints the items; otherwise run the items GATED_ITEMS names (all of them without it) and append
// one ctk-records/2 line per item to GATED_RESULTS. An item passes when src/answer.txt says 42.
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
const items = ['one', 'two', 'three'];
if (process.argv[2] === 'list') for (const i of items) console.log(i);
else {
  const f = process.env.GATED_ITEMS;
  const run = f && existsSync(f) ? readFileSync(f, 'utf8').split('\n').filter(Boolean) : items;
  const answer = readFileSync(new URL('./src/answer.txt', import.meta.url), 'utf8').trim();
  for (const item of run) {
    const line = { schema: 'ctk-records/2', item, key: 'k', outcome: answer === '42' ? 'pass' : 'fail', ms: 1 };
    appendFileSync(process.env.GATED_RESULTS, JSON.stringify(line) + '\n');
  }
}
```

A line has the schema `ctk-records/2`. One written by a runner for a failing item:

```json
{"schema":"ctk-records/2","item":"seed7","key":"seeds","outcome":"fail","ms":0,"error":"rev(rev([29,54,98,67,52,86,91])) is not the list"}
```

- `item` is the runner's own name for the item, exactly as its lister prints it.
- `key` is the *record key* the item counts toward. The gate sums the lines of each key into a *record* (`seeds`: 37
  passed, 3 failed), and a suite's expectations are about records.
- `outcome` is `pass`, `fail`, `timeout`, `error`, `not-run` or `skip`. A `skip` is an item that does not apply on this
  target; it is counted as skipped, never as a pass.
- `passed`, `failed`, `skipped` are counts, when one item has several results (a specification script's assertions);
  without them the outcome counts one.
- `ms` is the time the item took, in milliseconds.
- `error` holds a failure's first lines.

The gate takes results from that file and never from the job's output. A job stopped midway, because something more
urgent needed its cores or its host went away, keeps the lines it wrote, and a new job runs the remaining items.

Before a request is submitted, the server runs each suite's lister on one host to learn its items, so that each job
knows exactly which items it runs. A suite without `list` is one item, run whole; its own records then ride on that one
item's line. The placeholders `{work}` (a fresh directory of the job's own), `{thirdParty}` (the host's third-party
data directory) and `{jobs}` (the suite's `jobs`, or the workers an elastic job was granted) are replaced in `argv` and
`list`.

Because a runner runs exactly the items `GATED_ITEMS` names, the gate may also run one job's items in several processes
of the runner. A suite that declares `batch` (and `upTo`, CTK-041) is run so: its job starts runner processes of at most
`batch` items each, each with its own `GATED_ITEMS`, its own results file and its own `{work}`, with `{jobs}` 1, and as
many at once as the job's grant allows. The grant grows while the host is idle and shrinks when other work waits
(§7.2). Such a runner must write only into `{work}` (or a temporary directory of its own) and be safe beside another
process of itself on the same host. Its lines reach the job's results as each batch writes them, so a stopped job keeps
what its batches finished.

### 3.2 How a suite reports

A suite's `report` field says how the gate gets its records:

| `report` | what the gate reads | this repository's suites |
|---|---|---|
| `'records'` | the runner's `ctk-records/2` lines (§3.1) | the workspaces' tests, the specification suites, the C corpora, wasi-libc's tests, the real-world programs, the benchmarks' checksums |
| `'node-test'` | a `node --test` command run whole, with the gate's `node:test` reporter added through `NODE_OPTIONS`: one line per test file and checks mode, record keys `checks-off` and `checks-on` | `stress/js-gc` |
| `'exit'` | the exit status alone: one record `ok` | `typecheck/<workspace>`, `check/ticket-references`, `gb/*` |

A workspace's tests (`test/<workspace>`) run through the gate's own runner, `tools/gate/node-tests.ts` (CTK-JS-010).
It reads the workspace's `npm test` script, `npm run check && node <flags> --test <files> && TK_CHECKS=1 node <flags>
--test <files>`, and makes each test file in each checks mode an item: `checks-off/test/opt.test.ts`. Its lister prints
them; a run of it runs the items `GATED_ITEMS` names, one `node --test` per mode, with the gate's reporter, which
writes a line per file keyed by the mode. The records `checks-off` and `checks-on` are the sums over the files, as
`npm test`'s were; a failing file is an item of the ledger and is named in the verdict (`test/apps/typed/checks-off on
uu: 1 failed (35 passed): checks-off/test/example.test.ts: fail: two and two: …`). The suites are elastic in batches of
one file, so the files of both modes run at once on as many cores as are free. The script's `npm run check` is the
`typecheck/<workspace>` suite's, which runs beside the tests.

**A test file runs in both checks modes at once, in the same checkout.** It must not write the same path from both:
build outputs go to a temporary directory, to a name of its own process (`…-${process.pid}…`), or to a directory per
checks mode (apps/wasm's `test/out.ts`: `out/<checks mode>/…`, PR #56's review). Files of one mode always ran in
parallel, so a cache they share (the native runtime) is written under a temporary name and renamed.

### 3.3 Verdicts

A suite's `expect` gives, per record key, the minimum number of passes: `expect: { k: { min: 3 } }`, or by architecture
where the counts differ (`{ min: { x64: 250, arm64: 252 } }`). A demand (a suite on one architecture) **fails** when:

- its job exits non-zero, is killed, times out, or cannot start;
- it wrote no records;
- an expected key has no record, or passed fewer than its minimum;
- a key has a failure, unless the suite's `failuresAllowed` says why failures are allowed (a corpus has programs the
  compiler refuses on purpose); then the minimum alone decides, and the failures are *known failures*;
- in an enforced job, it read a file outside its declared inputs (chapter 5).

Skips are reported and never count as passes. Each demand's line in a verdict shows its records' counts (`k 3`), so
you can see when a suite passes more than its minimum (`--json FILE` also writes the verdicts' messages, among them
`expected 1: raise the suite's expect in .gate.d/, …`). Raise a minimum when a change makes more pass; lowering one is
a regression, to be explained in the commit that lowers it.

In the toy, change `b`'s answer to 41 and send `test` (here with `--here`, which runs the request on this machine;
chapter 12):

```
$ echo 41 > b/src/answer.txt
$ node vendor/gate/bin/gate.ts test --here --base main
config: .gate.d/ 01-hosts.ts, 10-suites.ts, 90-events.ts
here: here, 2 cores; every job enforced (strace)
test work for toy on tree 69fe5a9cd78449f6 (HEAD 4a47ceb + changes): 2 demands, 2 items before listing
  required    test/a                              x64
  required    test/b                              x64
  fingerprints with the toolchains of x64 (from this machine)
submitted r1: test work
  listed 2 of 2 suites' items on here in 0.1 s
FAIL  test work (r1) on tree 69fe5a9cd78449f6 after 0:00: 6 items, 6 run, 0 shared, 0 already proven
pass  test/a @x64                          here      k 3
FAIL  test/b @x64                          here      k 0 (3 failed)
      test/b/k on here: 0 passed, expected at least 3; 3 failed
ledger: 6 required items: 3 passed, 0 known failures (suites that allow them), 3 fail; 0 recommended or diagnostic
  fail     test/b @x64  one  [j3]
  fail     test/b @x64  two  [j3]
  fail     test/b @x64  three  [j3]
  why they failed: npm run gate -- log r1 (a job's log: --job J)
  log: npm run gate -- log r1 test/b@x64
```

Each suite was listed (three items each), each job ran in a copy of its declared inputs, and `test/b`'s record `k`
missed its minimum. The verdict line's counts are the request's items: how many `run` for it, how many were `shared`
with another request's job running at the same time, and how many were `already proven` by evidence (chapter 6).

The **ledger** lists every required item by outcome, and the items that did not pass, each with the job that gave the
outcome. It is printed for every failing request and for every `pr` and `integrate`. An item no job reported on is never
silently missing: it is `error` (it could not be run), or `not-run` (a job it depended on failed). The outcomes a
ledger can show:

| outcome | meaning |
|---|---|
| `pass` | passed |
| `fail` | failed |
| `timeout` | its job ran out of time, twice (§7.4) |
| `flaky` | failed, then passed on the same inputs; never counts as a pass |
| `error` | could not be run: the host failed, a fetch failed, the runner reported nothing for it |
| `not-run` | a job it had to run after did not pass |
| `pending`, `deferred` | no outcome yet; recommended work cut to fit the event's budget |

**Summary.**

- A runner runs the items `GATED_ITEMS` names and appends one `ctk-records/2` line per item to `GATED_RESULTS`; its
  lister prints the items.
- Lines are summed per record key; a suite's expectations are minimum counts per key; failures fail it unless
  `failuresAllowed` says why they are allowed.
- The ledger accounts for every required item; nothing is silently missing.

## 4. Events and the planner

This chapter explains how the gate decides how much to test: an event names the reason for a request, and the planner
turns the event and the change into demands. You will use `plan` more than any other command, so this chapter shows its
output for real changes.

### 4.1 Why events

If each requester decides how much to test, every one of them decides differently, and the cautious ones each run
everything their change might touch, several times over, on the same machines. The gate takes that decision away from
the requester. A request says *why* it is made, and the repository's event table says what that reason requires. The
table is policy, written once, in this repository in `.gate.d/90-events.ts`.

The events are fixed: `test`, `checkpoint`, `pr`, `integrate`, `timing`, `sweep` and `campaign`. A configuration
declares the ones it uses with `g.event`. Each event's policy is a list of rows (`take`) and a few settings: whether
recommended work has a budget (`budgetMin`), whether its jobs may be stopped for more urgent work (`preemptible`),
whether it runs campaigns (chapter 10), and whether it may select every suite (`mayTakeEverything`).

### 4.2 What a change reaches, and which rows take a suite

The *change* is the set of files that differ between the worktree (committed, uncommitted and untracked files alike)
and the merge base of `--base` (default `origin/main`). `--changed f,g` replaces it with a list of your own, which is
how the examples below ask about a change without making it.

A changed file *reaches* a suite when the suite reads it, by the suite's declared inputs (chapter 5):

- a workspace's file reaches that workspace's suites, and the suites of every workspace that depends on it, except the
  files dependents do not read (by default a workspace's tests and documents);
- a workspace's Markdown file is read by neither its dependents nor its type-check, so it usually reaches only that
  workspace's own tests;
- the root `package.json` and `package-lock.json` are read precisely: a change to `scripts` alone reaches nothing, a
  workspace added reaches that workspace, a dependency changed reaches everything;
- a changed `.gate.d/` script reaches the suites it declares, and a worktree's `.local` script's suites are always
  reached (their definitions are not main's);
- a file under an *inert* directory (`g.inert`) reaches only families whose inputs match it. Here `ttmp/` holds tickets and their test scripts.
- any other file outside the workspaces reaches the suites that declare it.

Each row of an event names suite patterns (a name, a prefix up to a slash, or a glob such as `test/*`), a condition, a
strength and a reason. The condition is one of:

- **`own`**: a changed file lies in one of the suite's own workspaces (not merely in one they depend on);
- **`reached`**: the change reaches the suite;
- **`rest`**: the change does not reach it.

For each suite, the **first** row whose pattern matches and whose condition holds decides whether it is taken, and how
strongly. `required` work is never cut; `recommended` work is cut to fit the event's budget and reported as deferred.
A workspace's type-check (`typecheck/<workspace>`) is taken beside its tests, which do not type-check (CTK-JS-010).

Two plans show the rules at work. A change to the gate's documentation reaches only the gate's own tests; a change
to an undeclared note under `ttmp/` reaches nothing.

```
$ npm run -s gate -- plan test --changed tools/gate/docs/user-guide.md
config: .gate.d/ 01-hosts.ts, …, 90-events.ts
plan test on tree 1f34e1e008a3 against origin/main: the checks of the workspaces it changed, …
  changed: none; documents of tools/gate
  request 1: test worktree: 1 demands, 1 items, about 2 core-minutes; expected about 1 min on idle hosts (configured times)
    why: the tests of the workspaces it changed, checks off and on
    required    test/tools/gate                         x64        1 item    1.0 min on 2  fc882ba374f7a3f6?
$ npm run -s gate -- plan test --changed ttmp/2026/12/08/notes.md
config: .gate.d/ 01-hosts.ts, …, 90-events.ts
plan test on tree 1f34e1e008a3 against origin/main: the checks of the workspaces it changed, …
  changed: none
  request 1: test worktree: 0 demands, 0 items, about 0 core-minutes; expected under a minute on idle hosts (configured times)
```

Each demand line gives its strength, its suite, the architecture, the items known before listing (a suite with a lister
shows one here; its real items are listed when the request runs), the estimated time and cores, and its fingerprint
(chapter 6; the trailing `?` means `plan` does not know the hosts' tool versions).

### 4.3 This repository's events

| event | sent by | what it runs here |
|---|---|---|
| `test` | an agent, while iterating | the type-check of every workspace the change reaches; the tests of the workspaces it changed; for a compiler change, `spec/native` and `bench` |
| `checkpoint` | an agent, at a milestone | `test`, plus the tests of every workspace the change reaches, four representative real-world programs natively, and the conformance corpora of a changed front end |
| `pr` | the coordinator, on a pull request's final tree | every suite the change reaches, required; the rest recommended within 30 minutes; each campaign the change reaches, once |
| `integrate` | the coordinator, on a combined branch | as `pr`; no extra campaign when every part ran its own |
| `timing` | an agent or the coordinator, for a measurement | a timed benchmark run on a reserved CPU (§7.5) |
| `sweep` | a schedule, or the user | every suite the change reaches, on the engines asked for, in pieces that yield |
| `campaign` | a schedule, or the user | every campaign (chapter 10) |

The same one-line change to the x86-64 backend, at `test` and at `checkpoint`:

```
$ npm run -s gate -- plan test --changed packages/backend/src/x64/emit.ts
config: .gate.d/ 01-hosts.ts, …, 90-events.ts
plan test on tree 1f34e1e008a3 against origin/main: the checks of the workspaces it changed, …
  changed: packages/backend
  request 1: test worktree: 9 demands, 9 items, about 10 core-minutes; expected about 2 min on idle hosts (configured times)
    why: the tests of the workspaces it changed, checks off and on
    required    test/packages/backend                   x64        1 item       18 s on 2  5811c3695f265c3d?
    why: the type-check of every workspace the change reaches
    required    typecheck/apps/c                        x64        1 item       12 s on 1  531aff4103890021?
    required    typecheck/apps/wasm                     x64        1 item       12 s on 1  b9c7a5bfab30074e?
    required    typecheck/apps/workbench                x64        1 item       12 s on 1  af0fe49216c322d4?
    required    typecheck/tools/bench                   x64        1 item       12 s on 1  b8f29a77ec87cc2d?
    why: for a compiler change: the spec suites natively and the benchmarks' checksums
    required    spec/native                             x64        1 item       36 s on 2  939dcb5bead0973c?
    required    spec/native                             arm64      1 item       36 s on 2  4ab7d64997c1fceb?
    required    bench                                   x64        1 item    1.6 min on 2  671fd66bcc4c1da1?
    required    bench                                   arm64      1 item    1.6 min on 2  4f7d06eba20e815d?
$ npm run -s gate -- plan checkpoint --changed packages/backend/src/x64/emit.ts
config: .gate.d/ 01-hosts.ts, …, 90-events.ts
plan checkpoint on tree 1f34e1e008a3 against origin/main: everything in test, the tests of the workspaces it reaches, …
  changed: packages/backend
  request 1: checkpoint worktree: 14 demands, 14 items, about 61 core-minutes; expected about 7 min on idle hosts (configured times)
    why: the tests of the workspaces it changed, checks off and on
    required    test/packages/backend                   x64        1 item       18 s on 2  5811c3695f265c3d?
    why: the tests of the workspaces that depend on it: minutes, and otherwise `pr` is the first to see a dependent's unit test break
    required    test/apps/c                             x64        1 item    3.0 min on 4  0aac3957056a6e03?
    required    test/apps/wasm                          x64        1 item    1.0 min on 4  99b31582c1836a50?
    required    test/apps/wasm                          arm64      1 item    1.0 min on 4  bc1b387626aa968a?
    required    test/apps/workbench                     x64        1 item    6.0 min on 2  e9b054d3ead7a136?
    required    test/tools/bench                        x64        1 item       18 s on 2  37d29654c8c71f15?
    why: for a compiler change: the spec suites natively and the benchmarks' checksums
    …
    why: the representative real-world programs, natively, not round-tripped
    required    realworld/doom engine=native            x64        1 item    1.0 min on 2  ddcecd44c16f2cb7?
    required    realworld/lua engine=native             x64        1 item       36 s on 2  626908e708f4c356?
    required    realworld/sqlite engine=native          x64        1 item    1.0 min on 2  5a0085d337a0bf51?
    required    realworld/zstd engine=native            x64        1 item    7.0 min on 2  b839cc2715d9b2ee?
  left out for their engine (--engines interp,rv32emu): 8 suites
```

At `pr`, a change to the C front end takes 54 demands, every one the change reaches as required and the others as
recommended, and a second request for the Csmith campaign:

```
$ npm run -s gate -- plan pr --changed apps/c/src/sema/decl.ts
config: .gate.d/ 01-hosts.ts, …, 90-events.ts
plan pr on tree 1f34e1e008a3 against origin/main: every suite the change reaches, natively, required; the others recommended, within a budget
  changed: apps/c
  request 1: pr worktree: 54 demands, 54 items, about 199 core-minutes; expected about 20 min on idle hosts (configured times); recommended work within 30.0 min
    why: the others, as far as the budget goes (their inputs did not change)
    recommended test/packages/toolkit                   x64        1 item       18 s on 2  dbb11ce462f7690f?
    …
    why: every suite the change reaches
    required    test/apps/c                             x64        1 item    3.0 min on 4  0aac3957056a6e03?
    …
  request 2: campaign worktree/csmith: 1 demands, 440 items, about 13 core-minutes; expected about 2 min on idle hosts (configured times)
    why: a campaign the change reaches (apps/c), once at pr
    required    csmith engine=native                    x64      440 items   6.7 min on 2  de6e8709bd62108a?
  left out for their engine (--engines interp,rv32emu): 57 suites
```

Two rules hold for every event of this repository:

- **Nothing below `pr` selects every suite.** `test` and `checkpoint` have `mayTakeEverything: false`; the planner
  refuses a plan that would take every suite (`gate: policy: test selects every suite, which only pr and above may
  (.gate.d/, the event table)`), and the configuration refuses a row that always would.
- **The slow engines only on request.** Suites on the interpreter and the RV32 emulator run only when asked for
  (`g.onRequest(['interp', 'rv32emu'])` in `.gate.d/60-inputs.ts`): with `--engines interp,rv32emu`, or by exact name
  (§4.4). `plan` says what it left out and how to ask for it.

### 4.4 Asking for more or less: `--also`, `--suites`, `--arch`, `--engines`

Four options change a plan. They differ in a way that matters:

| option | what it does | use it for |
|---|---|---|
| `--also NAME,…` | adds these suites (exact names), required, beside everything the event takes; filters nothing | one suite more: a suite of your own, an on-request suite, a suite no row takes for this change |
| `--suites PAT,…` | keeps only the suites of the plan that match; everything else is dropped, the changed workspace's own tests included. A name without `*` also asks for that suite when it runs only on request | rerunning one suite of the plan alone, quickly, when you know nothing else matters for this question |
| `--arch A` | keeps only the demands of architecture A (`x64`, `arm64`); the tree goes only to its hosts | a checkpoint of work that cannot differ between architectures, or while the other architecture's host is busy; refused at `pr` and `integrate` |
| `--engines E,…` | also takes the suites on these on-request engines that the event's rows take | a change to an engine itself |

`--also` adds; `--suites` replaces. For the same change to the specification runner, `--also spec/interp` adds one
demand to the nine `test` takes, while `--suites spec` keeps two of the nine and drops the workspace's tests, and says
so on its last line:

```
$ npm run -s gate -- plan test --changed apps/wasm/src/spec/main.ts --also spec/interp
config: .gate.d/ 01-hosts.ts, …, 90-events.ts
plan test on tree 1f34e1e008a3 against origin/main: the checks of the workspaces it changed, …
  changed: apps/wasm
  request 1: test worktree: 10 demands, 10 items, about 18 core-minutes; expected about 3 min on idle hosts (configured times)
    why: the tests of the workspaces it changed, checks off and on
    required    test/apps/wasm                          x64        1 item    1.0 min on 4  99b31582c1836a50?
    required    test/apps/wasm                          arm64      1 item    1.0 min on 4  bc1b387626aa968a?
    why: the type-check of every workspace the change reaches
    …
    why: for a compiler change: the spec suites natively and the benchmarks' checksums
    …
    why: asked for with --also
    required    spec/interp                             x64        1 item       36 s on 1  77f556b03b0d5030?
$ npm run -s gate -- plan test --changed apps/wasm/src/spec/main.ts --suites spec
config: .gate.d/ 01-hosts.ts, …, 90-events.ts
plan test on tree 1f34e1e008a3 against origin/main: the checks of the workspaces it changed, …
  changed: apps/wasm
  request 1: test worktree: 2 demands, 2 items, about 2 core-minutes; expected under a minute on idle hosts (configured times)
    why: for a compiler change: the spec suites natively and the benchmarks' checksums
    required    spec/native                             x64        1 item       36 s on 2  939dcb5bead0973c?
    required    spec/native                             arm64      1 item       36 s on 2  4ab7d64997c1fceb?
  --suites leaves out test/apps/wasm: the tests of what you changed; add them, or use --also
```

The last line is a warning, not a refusal. The tests of the workspaces you edited (the suites an `own` row takes) are the
ones most likely to fail, and a request without them can pass while the change breaks its own package; `--suites`
names those it leaves out, and the request is still sent as asked. When you want one suite more, `--also` keeps the
plan whole. The suites of other rows that `--suites` drops (type-checks, the specification suites, the benchmarks'
checksums) are what it is for, and are not named.

`--suites` only keeps what the event took. A suite named in `--suites` that the event does not take for the change
stays out, with a note; `--engines interp` adds nothing at `test`, whose rows take no interpreter suite:

```
$ npm run -s gate -- plan test --changed apps/wasm/src/spec/main.ts --suites spec/interp
config: .gate.d/ 01-hosts.ts, …, 90-events.ts
plan test on tree 1f34e1e008a3 against origin/main: the checks of the workspaces it changed, …
  changed: apps/wasm
  request 1: test worktree: 0 demands, 0 items, about 0 core-minutes; expected under a minute on idle hosts (configured times)
  --suites leaves out test/apps/wasm: the tests of what you changed; add them, or use --also
  spec/interp: named in --suites, but test does not take it for this change (the event table)
```

`--also` is refused at `pr` and `integrate`, whose plan is the tracked event table, and for a name that is no suite:

```
$ npm run -s gate -- plan pr --changed apps/wasm/src/spec/main.ts --also spec/interp
config: .gate.d/ 01-hosts.ts, …, 90-events.ts
gate: --also: pr's plan is the tracked event table; a suite main should run at pr joins it (g.join('pr', row) in .gate.d/), and a suite of your own runs with test --also or checkpoint --also
$ npm run -s gate -- plan test --also spec/interpp
config: .gate.d/ 01-hosts.ts, …, 90-events.ts
gate: --also spec/interpp: no such suite (an exact name: npm run gate -- config --json lists them)
```

Suites added with `--also` count toward the every-suite rule too: a plan that would then take every suite is refused
(`policy: test with --also selects every suite, …`).

`--arch x64` narrows a `test` or `checkpoint` to x86-64 (CTK-044): a suite with an arm64 host is planned on uu only,
nothing goes to bling, and the plan's last line names what it left out (`--arch x64 leaves out test/apps/js @arm64,
ladder/js @arm64, …`). Like `--suites`, it is a narrowed request: `status` and `wait` say `narrowed to x64: part of
checkpoint's plan`, and `status --head` does not count it as the event's whole plan. `pr` and `integrate` refuse it:
a pull request's verdict is on every architecture its change reaches.

### 4.5 `integrate`

`integrate` is the coordinator's event for a branch that combines several pull requests. It plans like `pr` and takes
the parts' trees with `--parts`. A demand whose fingerprint is the same on a part's tree is marked `same inputs on
<part>`, and its items come from the part's evidence. `--campaigned` names the parts that ran their campaign on their
final tree; when all did, no campaign is planned. An `integrate` of *n* parts counts as *n* requests in the server's fair
share, so a combined branch, which reaches nearly everything, is not served last. [`cli.md`](cli.md) has the options.

**Summary.**

- A request names its reason (the event); the repository's event table decides what that reason runs.
- A changed file reaches the suites that read it; an event's rows take suites that are `own`, `reached` or the `rest`,
  first matching row first.
- `plan EVENT` prints the plan and runs nothing; `--also` adds a suite, `--suites` keeps only what it names, `--arch`
  keeps one architecture, `--engines` asks for a slow engine's suites.

## 5. Declared inputs and enforcement

This chapter explains why every suite declares what it reads, how the gate checks the declaration on every run, and
what to do when a run reads a file it did not declare. The planner's selection (chapter 4) and evidence reuse
(chapter 6) are only as good as these declarations.

### 5.1 What a suite reads

A suite's result depends on:

1. its own workspaces (`workspaces`), all of each, or the parts `inputs.own` names;
2. every workspace those depend on (by `package.json`, transitively), each by what its dependents read of it: by
   default everything but its tests and documents (`['**', '!test/**', '!tests/**', '!docs/**', '!**/*.md']`), adjusted
   per workspace with `g.inputRule`;
3. the root `package.json` and `package-lock.json`, and the paths `inputs.paths` names (globs from the root);
4. third-party data (`data`, `fetch`), by its pinned sha256 (§10.3);
5. tools (`inputs.tools`, default `['node']`), by their versions on the host;
6. for a suite run through npm (`inputs.npm: true`), the list of workspaces.

This repository's specification suites read the runner, the compiler and the board's host side, which the runner
imports, and not apps/wasm's tests, benchmark results or firmware:

```ts
workspaces: ['apps/wasm'],
inputs: { own: ['package.json', 'src/**', 'p4/host/**'], tools: engine === 'native' ? ['node', 'cc'] : ['node'] },
```

The declaration does two jobs. It drives **selection**: a change reaches a suite only when the suite reads a changed
file, so a change to apps/wasm's tests does not select the specification suites. And it is the basis of the
**fingerprint**: a suite's fingerprint hashes the files it reads (chapter 6).

### 5.2 The enforced run

A declaration that misses a file is dangerous. A change to that file would neither select the suite nor change its
fingerprint, and another tree's pass would be reused where it no longer holds. So every job runs **enforced**:

- in a sparse copy of the tree that holds only its declared files, outside the worktree, with a `node_modules` of links
  in which an undeclared workspace's link points nowhere;
- under `strace`, which logs the file calls that failed;
- after the job, every failed call on a path that exists in the whole tree, and is not declared, is a **read outside
  its inputs**. The job fails and names the files, even when the runner coped with the missing file.

A job's log begins with how it ran:

```
#gate test/a: node run.mjs
#gate in /tmp/ctk034/toy-host/gated/jobs/1280d8-j2/enforce/a on CPUs 0; 3 items; 2026-12-08T16:20:51.145Z
#gate enforced: 5 of the tree's 81 files (its declared inputs), traced
```

### 5.3 A read outside the declared inputs, and how to fix it

In the toy, make `a`'s runner also read `b`'s answer, which `test/a` does not declare:

```js
  const answer = readFileSync(new URL('./src/answer.txt', import.meta.url), 'utf8').trim();
  readFileSync(new URL('../b/src/answer.txt', import.meta.url), 'utf8'); // its neighbour's file: not declared
```

The enforced run fails `test/a`:

```
$ node vendor/gate/bin/gate.ts test --here --base main
…
FAIL  test work (r1) on tree 932f3bc8f08d3d26 after 0:00: 6 items, 6 run, 0 shared, 0 already proven
FAIL  test/a @x64                          here      suite 0 (3 failed)
      test/a on here: read outside its inputs: b/src/answer.txt (declare them in the suite's inputs in .gate.d/, the file `npm run gate -- config` names; docs/user-guide.md §5.3)
      test/a on here: exited 1; log here:/tmp/ctk034/toy-host/gated/jobs/1280d8-j2/log
      test/a/k on here: no record with key "k" (expected at least 3 passed); the records have keys: suite
      test/a/suite on here: 3 failed (0 passed; no expectation)
pass  test/b @x64                          here      k 3
ledger: 6 required items: 3 passed, 0 known failures (suites that allow them), 3 fail; 0 recommended or diagnostic
  fail     test/a @x64  one  [j2]
  …
```

The verdict names the file. The job's log ends with the same line, after whatever the runner did with the missing file
(here it crashed, since the file is not in its copy):

```
Error: ENOENT: no such file or directory, open '/tmp/ctk034/toy-host/gated/jobs/1280d8-j2/enforce/b/src/answer.txt'
…
#gate read outside its inputs: b/src/answer.txt
```

A runner that checks for the file first (`existsSync`) and goes on without it exits 0, and the job fails on the trace
alone.

**The fix is to declare the read**, in the configuration. Here `test/a` reads one file of `b`, so a script adds it to
the suite's `inputs.paths`:

```ts
// 20-a-reads-b.ts — test/a's runner also reads b's answer: declared, so a change to it reaches test/a
import type { GateConfig } from '@go-go-golems/ctk-gate';

export default (g: GateConfig) => {
  g.suite.replace('test/a', s => ({ ...s, inputs: { paths: ['b/src/answer.txt'] } }));
};
```

```
$ node vendor/gate/bin/gate.ts test --here --base main
config: .gate.d/ 01-hosts.ts, 10-suites.ts, 20-a-reads-b.ts, 90-events.ts
…
PASS  test work (r1) on tree 2a217d8bf6003a0c after 0:00: 6 items, 6 run, 0 shared, 0 already proven
pass  test/a @x64                          here      k 3
pass  test/b @x64                          here      k 3
```

The declaration changes selection too: a change to `b/src/answer.txt` now reaches `test/a`:

```
$ node vendor/gate/bin/gate.ts plan test --base main --changed b/src/answer.txt
config: .gate.d/ 01-hosts.ts, 10-suites.ts, 20-a-reads-b.ts, 90-events.ts
plan test on tree 2a217d8bf600 against main: what the change reaches
  changed: b
  request 1: test worktree: 2 demands, 2 items, about 0 core-minutes; expected under a minute on idle hosts (configured times)
    why: reached
    required    test/a                                  x64        1 item        3 s on 1  ee10646a9fd34b89?
    required    test/b                                  x64        1 item        3 s on 1  6ff227e7f330237a?
```

Where to declare depends on who reads the file:

| who reads it | declare it in |
|---|---|
| one suite reads a file of its own workspace that `inputs.own` leaves out | that suite's `inputs.own` |
| one suite reads a file outside its workspaces | that suite's `inputs.paths` |
| every dependent of a workspace reads a part of it that the default or a rule leaves out | `g.inputRule(workspace, globs)` |
| a suite runs through npm, which reads every workspace's `package.json` | `inputs.npm: true` |

The reads a first enforced run typically finds are of these kinds: npm reading every workspace's `package.json`; a
shared source file outside the workspace that several suites compile; a runner importing a module from a directory of
its workspace that `inputs.own` left out; a manifest naming a patch in another directory. Each is fixed by declaring
it. Do not mark a suite `inputs.unenforced` to make the message go away (§5.4).

### 5.4 Limits

- A directory listing that returns fewer entries is invisible to the trace. A suite that enumerates a directory it
  declares only part of can pass with less.
- Third-party data and toolchains are outside the tree. They are not confined; they enter the fingerprint by their pins
  and versions.
- `strace` does not nest. A suite that runs enforced jobs itself (the gate's own tests) skips those tests inside an
  enforced job.
- A suite that cannot run in a copy of its inputs may say why in `inputs.unenforced`. It then runs in the whole tree,
  and every change outside inert directories selects it. Within those directories it still depends on its explicit inputs.

**Summary.**

- Every suite declares what it reads; selection and fingerprints follow the declarations.
- Every job runs in a copy of its declared inputs under `strace`; a read of any other file of the tree fails it, by
  name.
- Fix a read outside by declaring it (`inputs.own`, `inputs.paths`, `g.inputRule`, `inputs.npm`), never by working
  around the check.

## 6. Fingerprints, evidence and reuse

This chapter explains when the gate runs an item and when it takes a pass it already has. It is why the second request
on a tree is cheap, and why a nondeterministic test is a problem for everyone.

### 6.1 The fingerprint

A demand's *fingerprint* is a hash (16 hex digits) of everything its result depends on:

- the git object ids of the files the suite declares (chapter 5);
- how the suite runs: its definition as the configuration resolved it (argv, lister, environment, directory, report,
  engine, prefix), but not its expectations, which are applied to the records afterwards, nor what only schedules it:
  its `timeout`, `minutes`, worker counts (`jobs`, `upTo`, `batch`; `{jobs}` is whatever a job was granted),
  `memoryHeavy`, `tiers`. Raising a suite's timeout or its workers keeps the passes it has (CTK-JS-010);
- the gate's own job code, which every job runs through;
- the jobs' environment on the hosts of the architecture, and the worktree's `.local` configuration files, if any;
- the workspace list (for suites run through npm), the data's pins, and the declared tools' versions.

A trailing **`?`** means a part is unknown: data without a pin, or tool versions not known (as in `plan`, which does
not ask the hosts). A `?` fingerprint is never compared across trees.

### 6.2 Evidence and reuse

When an item passes in an enforced job that read nothing outside its inputs, the server records it as *evidence* for
the demand's key: its suite, variant, architecture and fingerprint. A later request whose demand has the same key takes
the item from the evidence, counted as `already proven`. Work that is running for another request with the same key
is attached to, counted as `shared`.

Two trees that differ only in files a suite does not read have the same fingerprint for that suite, so they share its
evidence. That is what makes the gate cheap for many agents at once: a branch that changed `apps/c` does not run
`packages/mid`'s tests again if any request proved them on the same inputs in the last seven days. In this request, the
gate's own tests ran (the change touched their documentation), `packages/mid`'s tests were asked for with `--also` and
came from evidence, and `apps/typed`'s tests failed:

```
$ npm run -s gate -- test --base 0f28126 --also test/packages/mid
config: .gate.d/ 01-hosts.ts, …, 90-events.ts
test ctk-034/user-guide for user-guide on tree e919e05bcece337d (HEAD 299d172 + changes): 3 demands, 3 items before listing
  required    test/apps/typed                     x64
  required    test/tools/gate                     x64
  required    test/packages/mid                   x64
  fingerprints with the toolchains of x64, arm64 (from the server's executors)
uu: copied 2298 files of tree e919e05bcece337d in 1.8 s
submitted r1293: test ctk-034/user-guide
FAIL  test ctk-034/user-guide (r1293) on tree e919e05bcece337d after 0:38: 3 items, 2 run, 0 shared, 1 already proven
FAIL  test/apps/typed @x64                 uu        suite 0 (1 failed)
      test/apps/typed on uu: exited 1; log uu:~/ctk-uu/gated/jobs/0cfb9f-j1294/log
      test/apps/typed/checks-off on uu: no record with key "checks-off" (expected at least 35 passed); the records have keys: suite
      test/apps/typed/suite on uu: 1 failed (0 passed; no expectation)
pass  test/tools/gate @x64                 uu        checks-off 184 (5 skipped)
pass  test/packages/mid @x64               uu        checks-off 63, checks-on 63
…
```

`test/packages/mid` was not run: its inputs were the same as on a tree where it had passed, so its item came from that
evidence (`1 already proven`), with its counts. `status` reports what that saved (`2 items run, 1 already proven; about
18 s of job time not spent`).

Evidence expires after seven days. A fingerprint ending in `?` is keyed by its tree, so its evidence is reused only on
the same tree.

### 6.3 The audit

Reuse across trees is audited. A `pr` request re-runs a random 5% (at least one item) of the required items it would
take from another tree's evidence. If a re-run does not pass, the request fails with a note naming the proof it
contradicts, and that work's evidence is dropped:

```
audit: <job> proved it on <tree>, with the same inputs; here it is fail
```

The audit catches, with a known probability, what enforcement cannot see: an input outside the tree, or a suite whose
result is not determined by its inputs. Enforcement prevents the false fingerprint in the first place.

### 6.4 What is never evidence

- A failure, and a known failure (an item of a `failuresAllowed` suite that failed).
- A `flaky` item: one that failed and then passed on the same inputs.
- A pass from a job that did not run enforced: a timed run, a host without `strace`, a `--here` run without it.
- The lines of a job whose end did not say it ran enforced (its agent was killed, its host lost): they are dropped, and
  the items run again.
- Anything from a `--here` run beyond the run itself: its scheduler state lives in a temporary directory.

**Summary.**

- A fingerprint hashes everything a suite's result depends on; a `?` marks an unknown part.
- An item that passed enforced is evidence for its fingerprint for seven days; equal fingerprints share it, across
  trees.
- `pr` audits 5% of what it takes from other trees; a disagreement fails the request and drops the evidence.

## 7. The server, its hosts and executors

This chapter explains who does what once a request is sent, how the server orders everyone's work, and what happens
when something goes wrong. You need little of it to send a request, but all of it to understand why a request waits.

### 7.1 Who does what

- **The client** (`npm run gate -- EVENT` in your worktree) loads `.gate.d/`, asks the server for the hosts' tool
  versions, plans, uploads the worktree to the hosts that will run it (`uu: copied 2294 files of tree … in 1.8 s`),
  submits the request, waits, and judges the verdict.
- **The server**, gated, runs on uu as a user process. It lists each suite's items on a host, schedules every
  requester's jobs together, keeps the evidence, and keeps its state on disk, so a restarted server resumes. A request
  outlives the client that sent it: interrupting `test` or `wait` does not cancel anything.
- **An executor** per host starts each job as a process of its own (`agent.ts --job`, the tree's own copy of the job
  code) in a copy of the job's inputs, and streams each item line to the server as it is written. uu's executor is the
  server's child; bling's is started by the server over ssh.

The server never runs a configuration script. It reads `deploy.json`, the configuration's server and hosts as data, and
each demand carries its suite as the client resolved it. The verdict is the client's, judged by the suites the request
was submitted with, so `wait` and `status` give the same verdict from any checkout (`wait --as-configured` judges by
this checkout's configuration instead).

### 7.2 How the server orders work

The full rules are in [`scheduler.md`](scheduler.md). In short:

| rule | what it means for you |
|---|---|
| **ranks**: `timing` 0, `test` 1, `checkpoint` 2, `pr` and `integrate` 3, `sweep` 5, `campaign` 6 | a `test` goes before a `checkpoint`, which goes before a `pr` |
| **aging**: each five minutes a job waits raises it one rank | nothing starves |
| **fair share** among equal ranks | another requester's long queue does not hold up yours |
| **backfilling**: the first job that cannot start reserves its start; smaller jobs fill gaps only if they do not delay it | a wide job is not starved by a stream of narrow ones |
| **headroom**: about a sixth of a large host's cores (two of uu's sixteen) is kept for `test` work; while no test waits they are lent to the first checkpoint in the queue, and a test that comes stops the job that borrowed them (CTK-044) | a short `test` rarely waits behind long runs, and a checkpoint does not wait while those cores idle |
| **charges** (CTK-040): a job counts the cores its suite was measured to use at its bursts, not its width; CPU pressure on the gate's CPUs (the run-queue wait there, CTK-044) pauses this, memory is planned per job | more jobs run at once where suites leave cores idle; `hosts` shows what is charged, the CPU wait and the free memory, `explain` a wait for `memory` |
| **elastic jobs** (CTK-041, CTK-044): a suite with `upTo` is granted more workers from capacity no ready job could use; with `batch` its runner processes grow and shrink while it runs: they give workers back to a waiting job that then starts, before anything is preempted, and grow into what no waiting job can start on | a corpus uses an idle uu, makes room for your `test` within a batch's time, and your checkpoint's slowest suite runs wider while others wait for more than is free; `hosts` shows `2–12 workers, 7 now` |
| **preemption**: a `test`, `checkpoint`, `pr` or `integrate` job that has waited two seconds for cores stops preemptible jobs of a worse rank | stopped jobs keep their finished items; a new job continues them |

`npm run gate -- explain ID` says, for each job of a request that is not running, why: the cores it waits for (with
its charge, when it was measured: `waiting for 0.94 cores on uu (charged 0.94, given 2, as measured)`), the memory it
waits for (`waiting for memory on uu: …`), the host it waits for, the resource another job holds, a timed run it waits
behind.

### 7.3 Supersession

A new request from the same requester for the same task and event **supersedes** the older one if it is still active:
the older one ends as `superseded`, its queued jobs are cancelled and its running jobs stopped, unless the new request
needs the same work, which it then keeps. The requester is the worktree's directory name and the task is the branch,
so while you iterate, each `test` replaces your previous one. The submission says so under `submitted rN`, in this
form (`src/remote.ts` writes it; the old request's id, then the requester, task and event):

```
supersedes rOLD (REQUESTER, TASK, EVENT): its queued jobs are cancelled and its running jobs stopped, unless this request shares them (--no-supersede keeps it)
```

A request that must keep its own verdict is sent with `--no-supersede`; then both run to their ends. A request that
supersedes nothing, because it was sent with `--no-supersede` or under another task, says instead how many other active
requests of the event the requester has and how many items they have left (`… has 1 other active test (…: N items to
go): each runs to its own end`). §8.5 says when to use it.

A superseded request has no verdict of its own: it neither passed nor failed, and its items that never ran are not
counted as anything. Every command that reports on it says so and points at the request that took its place. In the
toy repository, a `test` (`r1`) was superseded by the next one (`r3`) a second after it was sent. (The toy's examples
here and in chapter 8 ran against a server of the toy's own on the same machine: a `.local` script added `g.server` and
the host's `ssh`, and the commands reached the server's socket through `CTK_GATED_SOCKET`; `docs/cli.md` describes
both.)

```
$ node vendor/gate/bin/gate.ts status r1
SUPERSEDED by r3 after 1.6 s  test work on 77442ccfa9cf8828 (r1)
  0 items run, 3 not run (superseded)
  from HEAD f407f2c on work, worktree /tmp/guide/toy
  gate code ec0d2d5eacf9 (the server's)
$ node vendor/gate/bin/gate.ts wait r1
SUPERSEDED by r3  test work (r1) on tree 77442ccfa9cf8828 after 0:01: 3 items, 0 run, 0 shared, 0 already proven, 3 not run
  its verdict is r3's: npm run gate -- wait r3
$ node vendor/gate/bin/gate.ts ledger r1
r1:
ledger: 3 required items: 0 passed, 0 known failures (suites that allow them), 3 not-run; 0 recommended or diagnostic
  not-run  test/b @x64  3 items (one, two, three)  (superseded by r3)
$ node vendor/gate/bin/gate.ts explain r1
r1:
  r1 was superseded by r3: its verdict is that one's (npm run gate -- wait r3)
  items: 0 passed, 0 did not pass, 3 not run (it was superseded) (known failures included: status judges them by their suites)
```

`wait` on a superseded request exits 1, since it did not pass; the verdict to wait for is its successor's. A cancelled
request reads the same way, with `CANCELLED` and `(the request was cancelled)`. If some of its items failed before it
ended, `wait` lists them under `before it ended:`.

### 7.4 When something goes wrong

| what happens | what the server does |
|---|---|
| a job exceeds its timeout | it is stopped; what it finished is kept; the rest runs once more with twice the time, then is `timeout` |
| a job fails for the host's reasons (it could not start, `node_modules` could not be prepared) | it is retried twice, avoiding that host, then its items are `error` |
| a host fails three jobs in a row that way | the host gets no jobs for two minutes, then one job as a probe; the pause doubles while it keeps failing |
| a suite's fetch fails | the tree's fault, not the host's: its items are `error` at once, with the fetch's message; no retry |
| a host's executor disconnects | the host takes no new jobs; 45 s later it is lost, and its jobs' remaining items wait for it or for another host of its architecture |
| no host has a suite's `data`, or its architecture | the demand is `error` at submission, naming what is missing |
| a job ran after another that did not pass | its items are `not-run`, naming the job |
| the server restarts | it resumes from its saved state; the executors report the jobs that ran meanwhile |

### 7.5 Quiet timing

A timed benchmark needs a quiet machine. The `timing` event therefore has the best rank, and a timing request is
elastic (CTK-043): its build runs once, as a job on the gate's cores, and then each of its items (one workload, all its
builds and rounds) is a job of its own that holds one of the host's **timing slots** while it runs. A slot is a timing
CPU, and its L3 group is kept idle while it measures. On uu the slots are CPUs 15 and 11, in **firm** groups (an item
takes a free one whenever it is first in the queue, as a timed run always did), and CPU 7, in an **elastic** group: an
item takes it only while no other job waits on uu and its group's 4 cores fit beside the gate's work and the 2 cores
kept for tests, and when work arrives the slot is not refilled after its item. So one request's items spread over every
open slot, and two requests share the slots by fair queueing. While a timed job holds a slot, other work on that host keeps to the host's `quietCores`,
no job of a `memoryHeavy` suite starts there, and preemptible jobs above the cap are stopped. These rules hold while the
run measures, from when `tools/uu/timed.sh` takes uu's timing lock to its end, not while the timed job builds its
benchmarks before it: then preemptible work runs, memory-heavy included, and is stopped when the lock is taken
(CTK-040; `hosts` says "a timed run measures"). The verdict is followed by
what ran beside the timed job at its start and end, so a noisy result can be explained afterwards. On uu, `quietCores`
is 16, all of the gate's cores there, and each held group takes its 4 cores while one of its slots is in use
(`timing.holds`, CTK-042): the gate has 16 cores without a timed item, 12 beside one group, 8 beside two, 4 beside the
three. Work already on the group when the item starts keeps running, moved off it by `tools/uu/timed.sh`; `hosts` says
`may use 12 of 16 cores (timing holds 4: slots 15)`. A calibration found that gate work beside a timing CPU moved the
timings no more than uu drifts on its own. The memory-heavy exclusion stays. Each item's state file says which timing
CPU it used, and so does each cell of the merged results (`cpu`; `tools/uu/README.md`). A workload's builds and rounds
all run in its item, on one CPU, so its ratios to the baseline compare like with like.

`test` and `checkpoint` are the only events an agent sends for a verdict. A `timing` request is not a verdict but a
measurement: an agent or the coordinator sends one when the work calls for speed numbers, through the bench's wrapper,
`tools/bench/uu.sh LABEL [bench options…]`, which runs `npm run gate -- timing --label LABEL -- …`. Timed runs never
happen on the laptop or by hand on a test machine. [`cli.md`](cli.md) has the command.

### 7.6 The server's gate code

The scheduler and the executors are the server's copy of the gate, not your tree's (a job's runner, and the job code
it runs through, are your tree's own). `server up` copies the gate to the hosts only when no server runs. When the
server's gate code differs from your tree's, an event command says so among its notes, and `pr` and `integrate` refuse
a branch that changes the gate's code, since their verdict would come from other code. `--here` always runs the tree's
own code. [`cli.md`](cli.md), "The server's gate code", has the messages.

### 7.7 The job database

The server also keeps a record of everything it runs, `state/gate.db`, a SQLite file:
- every request, job, wait, item and end;
- each host's load;
- each job's CPU time and memory, sampled every second on its host.

The record is kept after the scheduler's state has forgotten the job (two days). It is where questions about the gate
itself are answered: why did this checkpoint take 45 minutes, are the cores a suite is given used, what does a rule
cost. `npm run gate -- db report --since 24h` prints the standard tables, `db "SELECT …"` runs a query, and `db pull`
copies the file to your machine. [`db.md`](db.md) describes the tables and what each measurement can and cannot say.

**Summary.**

- The client plans, uploads and judges; the server lists, schedules and keeps evidence; an executor per host runs jobs.
- Ranks, aging, fair share, backfilling, headroom and preemption decide the order; `explain` says why a job waits.
- A newer request of the same requester, task and event supersedes the older; a timed run gets a quiet host.
- The job database (`gate db`) records every job with its waits and its CPU and memory, for questions about the gate.

## 8. The working loop

This chapter is the daily practice: what to run by hand, which request to send when, how to wait for it, how to read a
failure, and what evidence finishes a piece of work. It assumes the model of chapters 1 to 7, but can be followed
without them.

### 8.1 The loop

```mermaid
flowchart TD
  E["edit"] --> H["run the one test file you are editing, by hand"]
  H --> T["npm run gate -- test --base START"]
  T --> V{"verdict"}
  V -->|FAIL| L["read it: status → ledger → log → --job"]
  L --> E
  V -->|PASS, not a milestone| E
  V -->|PASS, a milestone| C["npm run gate -- checkpoint --base START"]
  C -->|FAIL| L
  C -->|PASS on the final tree| D["done: record the request, its tree and its verdict"]
```

**By hand**, outside the gate, run only the one test file you are editing, in its workspace. In this repository's
packages that is, for example in `packages/mid`:

```sh
node --conditions=ctk-source --test test/opt.test.ts            # checks off
TK_CHECKS=1 node --conditions=ctk-source --test test/opt.test.ts  # checks on
```

**Everything bigger goes through the gate:** a workspace's whole suite, a specification suite, a corpus, a real-world
program. The gate runs them on the hosts configured for them, records the evidence and shares it with every other
request on the same inputs. A whole suite run by hand on a shared machine is invisible to the scheduler and competes
with its jobs; on your own machine, it proves nothing anyone else can reuse.

### 8.2 Which event, when

| when | send | it runs | notes |
|---|---|---|---|
| after each change you want checked: a fix, a new test, a refactoring step | `test` | the checks of what you changed, and nothing far away | a failing `test` is the normal state of work in progress |
| at a milestone: a working, integrated state you would hand to someone | `checkpoint` | `test`, plus the tests of everything the change reaches and representative programs | only on a tree whose `test` passed |
| a pull request's final tree; a combined branch | `pr`, `integrate` | everything the change reaches | the coordinator's, not an agent's |
| speed numbers the work needs | `timing` (through `tools/bench/uu.sh`) | a timed run | a measurement, not a verdict (§7.5) |
| background coverage; long fuzzing | `sweep`, `campaign` | everything the change reaches on asked-for engines; every campaign | a schedule's, or the user's |

Two rules keep a checkpoint from being wasted:

- **Send a `checkpoint` only on a tree whose `test` passed.** A checkpoint is minutes of shared machine time. On a tree
  with a known failure, it fails the same way after its full run.
- **Read a failed `test`'s log before sending anything bigger.** The log usually names the cause in its last lines
  (§8.7); a bigger request on the same tree only repeats it.

**Find out before sending.** `npm run gate -- plan EVENT` prints exactly what the event would run for your worktree,
with time estimates, and runs nothing. When a plan is larger than you expected, the `why:` lines say which row took
each suite, and the `changed:` line says what the planner thinks you changed.

### 8.3 A request's size follows what the change reaches

The size of a request depends on which suites read the changed files, not on how large the change is. A test file of
`packages/mid` is read only by `packages/mid`'s own tests:

```
$ npm run -s gate -- plan test --changed packages/mid/test/opt.test.ts
config: .gate.d/ 01-hosts.ts, …, 90-events.ts
plan test on tree 1f34e1e008a3 against origin/main: the checks of the workspaces it changed, …
  changed: packages/mid
  request 1: test worktree: 1 demands, 1 items, about 1 core-minutes; expected under a minute on idle hosts (configured times)
    why: the tests of the workspaces it changed, checks off and on
    required    test/packages/mid                       x64        1 item       18 s on 2  278fb7a80ad5c8ea?
```

A five-hundred-line change to that file is still one demand. One line in the x86-64 backend is read by every
workspace that compiles code, so it is nine demands at `test` and fourteen at `checkpoint` (§4.3). It follows that:

- a change to a shared package (the toolkit, `packages/mid`, `packages/backend`) is expensive however small; plan it
  before sending, and batch your edits to it into fewer requests;
- unrelated changes in one tree cost the union of what each reaches, not more;
- a change to a workspace's documents reaches its own tests only, and a change under `ttmp/` reaches only jobs declaring that path.

### 8.4 Measuring the change: `--base`

The change is measured from the merge base of `--base` (default `origin/main`) and your worktree. If your branch was
cut from another branch that is not yet on main, that branch's changes count as yours, and every request runs what
they reach too. Pass the commit your branch started from: `npm run gate -- test --base <that commit>`. `--base` only
changes what the planner selects. The tree that is uploaded and tested is always the whole worktree, uncommitted and
untracked files included (not the git-ignored ones).

### 8.5 One request at a time: supersession

While you iterate, send `test` as often as you need: each new `test` from your worktree, on your branch, supersedes
your previous one if it is still running (§7.3), so you never pay for a tree you have already left behind. A
`checkpoint` that must keep its own verdict while you go on working, for example the one you will cite as a
milestone, goes with `--no-supersede`. Do not invent a new `--task` per request to escape supersession: every such
request then runs to its end beside the others, on the same shared machines.

### 8.6 Waiting for a verdict

An event command waits by itself, printing a line of progress each minute, and prints the verdict when it is in. With
`--detach` it returns at once with the request's id, and `npm run gate -- wait ID` waits for it later.

**Reading a live request.** `status ID` and the progress line distinguish items with an outcome from reports in running jobs. A report counts once for a job and item that this request still awaits. That provisional count falls as jobs finish, are stopped or retried. Never add it to the outcome count. Running and queued jobs include shared work.

When an entire required or recommended demand has settled, a failure by the submitted expectations includes a reason and a log command. The wait client checks on attachment and on its regular minute tick. It prints each finding once. Ask for `status ID` to read it again while the request runs. A known failure within the allowed counts and a failing diagnostic do not trigger a warning. The final verdict still comes from `wait`. These advisories use the original rules even if you ask `wait --as-configured` to re-evaluate at the end.

**How long it will take.** The server estimates when a request will end, and says so three times: on the submission
line, on each progress line, and in `explain`. In the toy repository (with the server of §7.3), a request whose job
takes a little over a minute:

```
$ node vendor/gate/bin/gate.ts test --base main --detach
…
submitted r3: test work: 3 items, expected about 2 min (configured times: no run of these suites measured yet)
…
$ node vendor/gate/bin/gate.ts explain r3
r3:
  test/b @x64, 3 items: running on here for 0 s, about 90 s left
  expected to end in about 1 min (configured times: no run of these suites measured yet), if nothing more urgent arrives
  nothing blocked: its jobs are running; npm run gate -- wait r3
$ node vendor/gate/bin/gate.ts wait r3
[1:00] r3: 0 of 3 items have an outcome; under a minute more (configured times: no run of these suites measured yet)
PASS  test work (r3) on tree cfaa415e7940477e after 1:10: 3 items, 3 run, 0 shared, 0 already proven
pass  test/b @x64                          here      k 3
```

The estimate is the server's scheduler run forward from the present: the queue as it is, the hosts' capacity, the
order in which the scheduler would start the jobs, each job taking its expected time and every item passing. The
parentheses say where the times come from. `measured times` are the times per item that the suites' earlier jobs on
that architecture actually took; the server keeps them. `configured times` are the suites' `minutes`, used for a suite
that has not run on the server yet; they are the configuration author's guess. Once the toy's suites had run once, its
next request said:

```
submitted r4: test work: 6 items, expected under a minute (measured times)
```

A mix says `measured, and configured for N of M demands not measured yet`. A job that has run past its estimate adds
`some of its jobs have run past their estimates`; a request whose jobs can start nowhere has `no estimate: …` with the
reason. Estimates are rounded (`under a minute`, `about 4 min`, `about 25 min`, `about 1 h 15 min`), and they assume
nothing more urgent arrives: a request of a higher rank sent later may still go first (§7.2). `plan` gives an estimate
before anything is sent, for idle hosts at the configured times (§1.3).

**One `wait`, not polling.** `wait` returns the moment the verdict is in. Do not run several `wait`s on the same
request, and do not loop `status`, `explain` or `ledger` with `sleep`s: each call reports a snapshot that is stale by
the time you read it, and costs a round trip each time.

**When your shell returns before the command ends.** A coding agent's shell tool often has a time limit shorter than a
request. When it stops the command, the request goes on running on the server; nothing is cancelled. Run
`npm run gate -- wait ID` again (if you lost the id, `npm run gate -- status` lists your active requests), or give the
tool a longer time limit, or run the `wait` in the background where the tool supports that. Do not send the event
again instead: that uploads the tree again and submits a second request, which supersedes the first.

While a request waits longer than you expect, `explain` says why (above it said that nothing blocked the job; a job
that waits names what it waits for), and `hosts` shows each host's capacity and load:

```
$ npm run -s gate -- explain r1310
r1310:
  test/apps/typed @x64, 1 items: running on uu for 1 s, about 6 s left
  expected to end in under a minute (measured times), if nothing more urgent arrives
  nothing blocked: its jobs are running; npm run gate -- wait r1310
$ npm run -s gate -- hosts
uu (x64): up, executor connected; may use 12 of 12 cores, 9.53 charged; load 2.63 0.68 0.87 of 32 CPUs, sampled 3 s ago; CPU wait 8 % on the gate's CPUs (host PSI 9 %); 56.9 of 62.7 GiB free; 12 cores beside a timed run
  j1535 realworld-rt/micropython engine=native @x64, 393 items, 2 cores (charged 1.01, as measured), 9 s, for overcommit
  j1530 corpus/torture engine=native @x64, 1644 items, 4 cores (charged 1.24, as measured), 9 s, for overcommit
  j1527 test/tools/gate @x64, 1 items, 2 cores (charged 1.54, as measured), 9 s, for overcommit
  …
bling (arm64): up, executor connected; may use 4 of 4 cores, 0 charged; load 0.21 0.25 0.2 of 20 CPUs, sampled 2 s ago; CPU wait 0 % on the gate's CPUs (host PSI 0 %); 84.2 of 121.7 GiB free
```

(Nine jobs of one `pr` on uu, during CTK-040's first live minutes; three are shown.) A job's cores are what it was
given, its charge what its suite was measured to use, and the host's `charged` the sum the scheduler admits against.
`hosts` lists every requester's running jobs under each host. It is for understanding capacity and why your job waits;
what you read and act on are your own requests (`status`, `explain`, `ledger`, `log`).

### 8.7 Reading a failure

Read a failing request from the outside in: `status` for the verdict, `ledger` for the items, `log` for the reasons,
and `log --job` for one job's whole log. All of them read through the server; there is no need to log in to a test
machine. Here is the failing request of §1.3.

`status` with an id prints that request; without one, your worktree's active requests and its last ten ended ones:

```
$ npm run -s gate -- status r1310
FAIL after 6.9 s  test ctk-035/gate-usability on e3720732bb0dcd85 (r1310)
  1 items run
  test/apps/typed @x64: fail: test/apps/typed
  from HEAD 003b28b (+changes) on ctk-035/gate-usability, worktree /home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/gate-usability
  gate code ec0d2d5eacf9 (the server's)
```

`ledger` lists the required items that did not pass, causes before consequences: failures first, then jobs that died
before they reported, then items that could not run, then items that did not run because something they depend on
failed, then what has no outcome yet. Each has its job, and items that share a demand, a job, an outcome and a note are
one line with their count:

```
$ npm run -s gate -- ledger r1310
r1310:
ledger: 1 required items: 0 passed, 0 known failures (suites that allow them), 1 fail; 0 recommended or diagnostic
  fail     test/apps/typed @x64  test/apps/typed  [j1311]
  why they failed: npm run gate -- log r1310 (a job's log: --job J)
```

`log` prints, for each job that gave a failing outcome, its items with their errors and the last 40 lines of its log,
read on the host by the server:

```
$ npm run -s gate -- log r1310
r1310 test/apps/typed @x64 (job j1311 on uu): 1 item did not pass
  test/apps/typed: fail: test/apps/typed on uu: exited 1; log /home/manuel/ctk-uu/gated/jobs/0cfb9f-j1311/log / test/apps/typed/checks-off on uu: 1 failed (35 passed)
  uu:~/ctk-uu/gated/jobs/0cfb9f-j1311/log, its last 40 lines:
    | ✔ each pass alone on r0: trees kept, agrees with r0 and with its image; each changes a project (1785.594343ms)
    …
    | ✖ failing tests:
    | 
    | test at test/example.test.ts:5:1
    | ✖ two and two (2.033694ms)
    |   AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
    |   
    |   4 !== 5
    …
```

When this request ran, the package suite was one item to the scheduler, so the ledger could only say that
`test/apps/typed` failed. Since CTK-JS-010 its items are its test files in each checks mode, so the ledger's line names
the file and the mode (`checks-off/test/example.test.ts`), and the log names the test. `log ID SUITE[@ARCH]` narrows it to one demand and shows all of its jobs; `--job J` shows
one job, whether or not it passed; `--tail N` shows more lines; `--item ITEM` one item. Logs are kept on their hosts for
three days after their job ends.

**When a job died before it reported.** A runner that crashes before it writes its first line (a type error before
the first test, an exception at start-up) leaves the gate no outcome for its items. The job then looks in its own
output for the first line that says what went wrong (a TypeScript diagnostic, an exception, `error:`; the gate's lines
and npm's closing summary are skipped), and the verdict and the ledger show the job as one line with that line and the
command that shows its log. In the toy repository, `a`'s runner was changed to read a setting the job does not have:

```
$ node vendor/gate/bin/gate.ts test --base main
…
FAIL  test work (r1) on tree aa050695615c4219 after 0:00: 6 items, 6 run, 0 shared, 0 already proven
FAIL  test/a @x64                          here      did not report (3 items): exited 1: TypeError: Cannot read properties of undefined (reading 'split')
      test/a on here: exited 1, and no records (TypeError: Cannot read properties of undefined (reading 'split')); expected test/a/k; log here:/tmp/guide/toy-host/gated/jobs/7b6e38-j2/log
      test/a @x64 on here: 3 of 3 items not run (j2 did not report them)
pass  test/b @x64                          here      k 3
ledger: 6 required items: 3 passed, 0 known failures (suites that allow them), 3 error; 0 recommended or diagnostic
  test/a @x64: did not report (3 items): exited 1: TypeError: Cannot read properties of undefined (reading 'split')  [j2] npm run gate -- log r1 --job j2
  why they failed: npm run gate -- log r1 (a job's log: --job J)
  log: npm run gate -- log r1 test/a@x64
```

The ledger line ends with the job's id and its `log` command. `log` also takes the job id alone, as the ledger prints
it; it says first which request has the job's outcomes, then shows that job's log:

```
$ node vendor/gate/bin/gate.ts log j2
j2 is a job of r1: npm run gate -- log r1 --job j2
r1 test/a @x64 (job j2 on here): 3 items did not pass
  3 items (one, two, three): error: did not report: exited 1: TypeError: Cannot read properties of undefined (reading 'split')
  here:/tmp/guide/toy-host/gated/jobs/7b6e38-j2/log, its last 15 lines:
    | #gate node_modules ready
    | #gate test/a: node run.mjs
    | #gate in /tmp/guide/toy-host/gated/jobs/7b6e38-j2/enforce/a on CPUs 0; 3 items; 2026-12-08T17:34:30.314Z
    | #gate enforced: 5 of the tree's 83 files (its declared inputs), traced
    | file:///tmp/guide/toy-host/gated/jobs/7b6e38-j2/enforce/a/run.mjs:7
    |   const parts = process.env.TOY_PARTS.split(','); // a setting this runner expects
    |                                       ^
    | 
    | TypeError: Cannot read properties of undefined (reading 'split')
    …
```

A suite run whole (one item, no lister) that dies the same way says `did not report` on its demand line instead of
counts it does not have:

```
FAIL  test/a @x64                          here      did not report: exited 1: TypeError: Cannot read properties of undefined (reading 'split')
      test/a on here: exited 1, and no records (TypeError: Cannot read properties of undefined (reading 'split')); expected test/a/k; log here:/tmp/guide/toy-host/gated/jobs/6df305-j2/log
```

The first error line is usually the cause. When it is not, or when the job ran an older copy of the gate, which gives
only how the job ended (`exited 1`), the log has the rest: `log ID SUITE --tail N` shows more lines of one demand. In
this repository, a package's `npm test` stopped by its type-check before any test ran (before CTK-JS-010, when the
tests type-checked first; the type-check is its own suite now):

```
$ npm run -s gate -- log r1293 test/apps/typed --tail 30
…
  uu:~/ctk-uu/gated/jobs/0cfb9f-j1294/log, its last 27 lines:
    | #gate node_modules ready
    | #gate test/apps/typed: npm test
    | #gate in /home/manuel/ctk-uu/gated/jobs/0cfb9f-j1294/enforce/apps/typed on CPUs 7,23,8,24; whole; 2026-12-08T16:34:01.231Z
    | #gate enforced: 249 of the tree's 2300 files (its declared inputs), traced
    …
    | > @go-go-golems/ctk-typed@0.1.0 check
    | > tsc -p tsconfig.json
    | 
    | test/example.test.ts(5,7): error TS2322: Type 'string' is not assignable to type 'number'.
    | npm error Lifecycle script `check` failed with error:
    …
```

### 8.8 Cancelling

`npm run gate -- cancel ID` cancels a request; its jobs stop unless another request needs them. Cancel only your own
requests. The server refuses a request of another requester sent from another worktree (the form of the refusal, as the
gate's tests check it):

```
gate: r7 is ada's, from worktree /w/ada, not yours (bo, worktree /w/bo): npm run gate -- cancel r7 --force cancels it anyway
```

`--force` overrides the refusal. The refusal is a guard against a mistyped id, not access control, and every cancel is
in the server's log with who asked; do not force a cancel of someone else's request. A request you no longer need
because you sent a newer one is superseded already (§8.5).

### 8.9 What "done" needs

A piece of work is done when **a `checkpoint` passed on exactly its final tree**. A `test` on the final tree is not
milestone evidence: it runs only what you changed, not what the change reaches. A checkpoint on an earlier tree does not
cover a later one.

"Exactly" is checked by tree hash. An event command with `--dry-run` prints the worktree's tree and contacts no server.
`status` prints the tree each of your requests ran, and for a request that ran another tree than this checkout's it
adds `this checkout is tree …`; a request without that note ran exactly your current tree:

```
$ npm run -s gate -- checkpoint --dry-run
config: .gate.d/ 01-hosts.ts, …, 90-events.ts
checkpoint ctk-034/user-guide for user-guide on tree 04c2959871419fb8 (HEAD 299d172 + changes): 1 demands, 1 items before listing
  required    test/tools/gate                     x64
would upload the tree to uu and submit 1 request(s) to the server on uu
$ npm run -s gate -- status
FAIL after 7.1 s  test ctk-034/user-guide on 732674303ffde7c3 (r1265)
  1 items run
  test/apps/typed @x64: fail: test/apps/typed
  (judged by the expectations it was submitted with, config 4c5465a6fc81; this checkout is tree 04c2959871419fb8)
  from HEAD 0f28126 (+changes) on ctk-034/user-guide, worktree /home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/user-guide
  gate code 6996fbb3986b (the server's)
FAIL after 38 s  test ctk-034/user-guide on e919e05bcece337d (r1293)
  …
```

**One command answers it: `status --head`.** It takes the tree an event command would submit now (HEAD and your
uncommitted files), lists every request that ran that tree, whoever sent it, by event and newest first, each with its
verdict, and then says what is proven on the tree and what is missing: the next event up the ladder test → checkpoint →
pr, of the events the configuration declares, with who sends it. In the toy repository, which declares `test` and `pr`,
after a passing test:

```
$ node vendor/gate/bin/gate.ts status --head
tree cfaa415e7940477e: HEAD f407f2c with changes, on work
  test        PASS        r3     after 1:10, 3 items; under a minute ago
proven on this tree: test (r3)
missing: no passing pr on this tree (npm run gate -- pr; sent by the coordinator)
```

In this repository the step after `test` is `checkpoint`, sent by an agent at a milestone, and the one after it `pr`,
sent by the coordinator: when `missing:` names an event someone else sends, your part is done. A request of that event
that is still running is named with its `wait` command, and its line shows its progress and estimate. A request sent
with `--suites` is marked `not the event's whole plan` and proves nothing; one sent with `--also` counts.

An event is proven only by everything its command sent. A `pr` whose change reaches a campaign (§10.4) sends the
campaign as a request of its own, and the `pr` command passes only when both pass. `status --head` judges the same way:
- until the campaign has passed, the pr's line says `with campaign rN: running` or `with campaign rN: failed`;
- the campaign's line says `sent with pr rM`;
- `missing:` names the campaign that runs or what it failed.

Evidence depends on the files a family reads. This repository marks `ttmp/` as *inert* by default.
An ordinary ticket note can change without altering the fingerprint of any family. When a ticket declares
a test driver under `inputs.paths`, the driver's path and Git object enter that family's fingerprint.
Editing the driver changes the key even if the linked configuration text stays identical. A local
configuration can select a suite automatically, but the driver must still appear in its inputs.

`status --head` can count this worktree's previous requests when the trees differ only under inert
prefixes and no current family reads any changed file. A change to a declared driver excludes the nearby tree
from this comparison. The configuration contributes to every
fingerprint too, so a request counts only when it was planned with this checkout's configuration. A `.local` script
(§9.2) usually lives in a ticket under `ttmp/`, so editing it after a checkpoint changes the tree only in an inert
directory, yet changes what the suites are. `status --head` then lists the checkpoint with `its configuration differs:
config …, this checkout's …` and does not count it; linking or unlinking a script, which leaves the tree as it was,
does the same. After writing notes under `ttmp/`, with the configuration unchanged, the toy's test still counts:

```
$ node vendor/gate/bin/gate.ts status --head
tree f2dc1ca365b7c91e: HEAD f407f2c with changes, on work
  test        PASS        r3     after 1:10, 3 items; under a minute ago (its tree differs only in ttmp/)
proven on this tree: test (r3)
missing: no passing pr on this tree (npm run gate -- pr; sent by the coordinator)
```

When the tree changed after the checkpoint in a file a suite reads, `status --head` no longer lists it: send the
checkpoint again. Items whose inputs did not change come from evidence (`already proven`), so a checkpoint after a change
that reaches nothing costs little; only suites whose fingerprint ends in `?` and known failures run again. Record the
request id, its event, its tree and its verdict line in your diary or hand-off.

**Summary.**

- Run one test file by hand; send `test` after each change, `checkpoint` at a milestone on a tree whose `test` passed.
- `plan` first when unsure; a request's size follows what the change reaches; `--base` keeps a parent branch out.
- Wait once with `wait`, which says how long it expects still; read a failure with `status`, `ledger`, `log`, `log
  JOB`; cancel only your own.
- Done is a passing `checkpoint` on exactly the final tree, checked by tree hash: `status --head` lists what is proven
  on the tree and what is missing.

## 9. Writing tests and suites

This chapter explains what makes a suite good for the gate, and how to add one, from a first script in your ticket to
the shared configuration.

### 9.1 What makes a good suite

**Items fine enough that a failure names the test.** A suite with a lister gets one ledger line per item, one
evidence entry per item, and resumes where it stopped when preempted. A failure in the specification suite names the
script (`v1/address`); a failure in a package suite names only the suite, and you read the log to find the test
(§8.7). When you write a runner, give it a lister, and make an item the unit you would want to rerun alone.

**Deterministic and fast.** Evidence assumes that a pass on the same inputs is a pass. A test that passes by luck is
reused for seven days by everyone whose change does not touch its inputs, and the audit may catch it later, in someone
else's `pr`. Randomized tests take their randomness from the item (a seed per item, §10.4). Speed matters because
`test` runs on every iteration of every agent whose change reaches the suite: a suite that belongs in `test` runs in
seconds to a couple of minutes.

**Declared inputs as small as true.** An input list that is too large makes the suite run for unrelated changes and
splits its evidence needlessly; one that is too small fails the enforced run (§5.3). Start from a working suite's
`inputs` and narrow it; let the enforced run tell you what is missing.

**Pinned data.** Data a suite reads from outside the tree enters its fingerprint by its pin (`g.dataPins`, §10.3).
Without a pin the fingerprint ends in `?`, and the suite's evidence is reused only on the same tree.

**Expectations as minimum counts.** `expect` sets a floor per record key, keyed by the key the runner writes, not by a
test's or a script's name. For a new suite, start with a minimum of 1: the first verdict's line for the suite shows the
real count, and you pin the minimum at it. A wrong key fails with the keys there are (`no record with key "tag"
(expected at least 6 passed); the records have keys: eh`).

**Known failures with reasons.** When some items are expected to fail (a corpus has programs the compiler refuses),
say why in `failuresAllowed`. The minimum then decides, the failures are reported as known, and they are never
evidence. Without `failuresAllowed`, any failure fails the suite.

**The right event.** A suite cheap enough for every iteration, and reached by the changes it guards, belongs in `test`.
A broader or slower one belongs in `checkpoint`. Everything the change reaches is required at `pr` anyway. A suite too
slow for any routine run can be `optIn` (it runs only when named exactly in `--suites`, or with `--also`), or run on an
engine listed in `g.onRequest`.

### 9.2 Adding a suite, step by step

A new suite starts in your ticket, not in `.gate.d/`. The steps:

1. **Write a script in the ticket's `gate/` folder**, `ttmp/…/<ticket>/gate/45-name.ts`, committed with the ticket. It
   imports shared code by name (`import { ALL, at, NODE } from '#gate/lib.ts'`; a relative `./lib.ts` would resolve in
   the ticket's folder). It declares the suite with `g.suite` and adds it to the events that should run it with
   `g.join('test', { suites: […], when: 'reached', strength: 'required', why: '…' })`. Its number does not matter
   unless it replaces a definition from another file, which it must load after.
2. **Link it into your worktree:** `npm run gate -- link ttmp/…/<ticket>` makes `.gate.d/45-name.local.ts`, a
   git-ignored symlink. Every command's `config:` line then lists it, marked as this worktree's own.
3. **Check what it declares:** `npm run gate -- config`.
4. **Check what it makes the planner do:** `npm run gate -- plan test`. The joined row's `why:` names its file. A suite
   that no row takes for your change, or that runs only on request, is asked for with `--also NAME`.
5. **Send `test`.** If the enforced run reports a read outside the declared inputs, declare it (§5.3). When the count
   settles, pin the minimum.
6. **Before the pull request**, decide whether main should keep it. If so, move the file into `.gate.d/` as a regular
   numbered file in the pull request, and run `npm run gate -- unlink`. If not, unlink it and leave it in the ticket.
   `pr` and `integrate` refuse a configuration with a `.local` file, so nothing linked can reach a pull request's
   verdict.

`.gate.d/` and a ticket's folder mix freely. A suite main should run at `pr` needs no row there (`pr` takes every suite
the change reaches); a suite that should run at every `test` of everyone keeps its `g.join` when it moves into
`.gate.d/`. [`config-api.md`](config-api.md) §11 has a complete ticket script for a new conformance suite, which the
gate's tests load from that page.

In the toy, a ticket `T-1` carries an override of `test/b`'s timeout in `ttmp/T-1/gate/50-slow-b.ts`:

```ts
// 50-slow-b.ts — this branch's own: test/b gets a longer timeout while b is being reworked
import type { GateConfig } from '@go-go-golems/ctk-gate';

export default (g: GateConfig) => {
  g.suite.replace('test/b', s => ({ ...s, timeout: 10 }));
};
```

Linked, planned, refused at `pr`, and unlinked:

```
$ node vendor/gate/bin/gate.ts link ttmp/T-1
.gate.d/50-slow-b.local.ts -> ttmp/T-1/gate/50-slow-b.ts
$ node vendor/gate/bin/gate.ts plan test --base main --changed ttmp/T-1/gate/50-slow-b.ts
config: .gate.d/ 01-hosts.ts, 10-suites.ts, 20-a-reads-b.ts, 50-slow-b.local.ts -> ttmp/T-1/gate/50-slow-b.ts, 90-events.ts (1 .local: this worktree's own)
plan test on tree d9a7c706b285 against main: what the change reaches
  changed: none; outside the workspaces ttmp/T-1/gate/50-slow-b.ts
  request 1: test worktree: 1 demands, 1 items, about 0 core-minutes; expected under a minute on idle hosts (configured times)
    why: reached
    required    test/b                                  x64        1 item        3 s on 1  bee1dc5575b07afd?
$ node vendor/gate/bin/gate.ts plan pr --base main
config: .gate.d/ 01-hosts.ts, 10-suites.ts, 20-a-reads-b.ts, 50-slow-b.local.ts -> ttmp/T-1/gate/50-slow-b.ts, 90-events.ts (1 .local: this worktree's own)
gate: pr: the configuration loads .gate.d/50-slow-b.local.ts, a worktree's own; a pull request's gate is the tracked configuration (npm run gate -- unlink, or move the file into .gate.d/ as a regular numbered file)
$ node vendor/gate/bin/gate.ts unlink
removed .gate.d/50-slow-b.local.ts
```

`test/b` is taken although nothing it reads changed: a `.local` file touched its definition, so it is not main's
`test/b` any more. A `.local` file also enters every fingerprint, so a request with an override never shares evidence
with one without it.

### 9.3 Writing a runner

A runner of your own keeps the contract of §3.1. In practice:

- **The lister prints and runs nothing.** It prints one item per line and exits 0. It runs before any fetch (§10.3),
  on one host, so it must not need fetched data: list from the runner's own table, or compute the names (`seed1` …
  `seedN`). A lister that fails is not fatal: the submission notes `NAME: not listed, it runs whole (…)`, and the suite
  runs as one item.
- **Run exactly the items `GATED_ITEMS` names**, and all of them when it is unset, so the runner also works by hand.
- **Append one line per item as it finishes**, not all at the end: a job stopped midway keeps what it wrote.
- **Choose record keys for the expectations you want.** One key per suite variant (`v1`, `v2`; `native`), not per
  test.
- **Put the failure's first lines in `error`.** They appear in the ledger and in `log`.
- **Take your parallelism from `{jobs}`, not from the CPU count.** On uu a job may run on every gate CPU (CTK-040), so a
  runner that sizes itself from what it sees runs as wide as the machine: `node --test` runs
  `os.availableParallelism() - 1` test files at once unless given `--test-concurrency`; so does a job on bling, over
  its 10 gate CPUs (CTK-044; it was pinned to its own cores before). Pass `--jobs {jobs}` (or `--test-concurrency={jobs}`) so the
  suite's `jobs:` says what it uses everywhere. The scheduler charges what a suite was measured to use either way, so a
  runner that goes wider than its `jobs:` is not a fault, only a suite whose `jobs:` says less than it does. This
  repository's `npm test` scripts pass `CTK_TEST_JOBS` to `node --test` as `--test-concurrency` (its own option, which
  `NODE_OPTIONS` may not carry) when it is set; the gate's own runner of them, `node-tests.ts`, takes `--jobs {jobs}`.
- **Let it use an idle machine** (CTK-041). Give the suite `upTo:` (the most workers) beside `jobs:` (the least): it
  is granted more from capacity nobody waits for, as its `{jobs}`, at its start. If its processes can run side by side
  (each writing only into its `{work}`), add `batch:`, the most items one runner process takes: the gate then runs its
  items in several processes of the runner, as many at once as the grant, which grows and shrinks while the job runs.
  Size a batch from the runner's start-up: the C corpus runners take about 2 s to start and 30 ms a program, so the
  torture corpus uses batches of 100; libc-test takes about 6 s to start, and uses 30. A batched runner gains most when
  it has a serial phase of its own (the torture corpus compiled every program on one thread before running any).
- **Write the lines only from the runner's command line.** Library code that a package test calls inside a gated job
  must not write to `GATED_RESULTS`; this repository's runners read the two variables in one place
  (`apps/wasm/src/items.ts`, `Items.fromEnv`) for that reason.

**Summary.**

- A good suite has fine items, is deterministic and fast, declares inputs as small as true, pins its data, sets minimum
  counts by record key, and names its known failures.
- A new suite starts as a ticket script, linked with `gate link`, checked with `config` and `plan`, run with `test`
  (`--also` when no row takes it), and moves into `.gate.d/` or is dropped before the pull request.
- A runner lists without fetched data, runs what `GATED_ITEMS` names, appends a line per item as it goes, and takes its
  parallelism from `{jobs}`; with `upTo` and `batch` the gate runs it in several processes when a host is idle.

## 10. Task-specific gate setups

This chapter is about using the configuration as what it is, a program, to build a gate setup for the work in front of
you. Do it without hesitating: a ticket script that adds the suites, data and randomized checks a task needs is the
intended way to use the gate, not an exception to justify. It costs main nothing, since it lives in the ticket and
`pr` refuses it, and it puts the task's own checks under the same planner, scheduler and evidence as everything else.

### 10.1 A configuration is a program

A `.gate.d/` script is TypeScript run at load time. It can define helper functions, loop over files, engines and
architectures, read manifests to compute pins, and import shared constants. This repository's own scripts do all of
that: `30-suites-c.ts` makes six corpus suites from a table of two corpora and three engines, `02-data.ts` reads the
pins of third-party data from the manifests that fetch it, `10-suites-packages.ts` makes a test suite and a type-check
for every workspace from one list. A task's script can do the same for the task:

- **a regression suite** for the bug being fixed: the one test file that reproduces it, run alone, joined to `test`;
- **a conformance subset**: the part of a large suite the task touches, on the engines it touches, computed in a loop;
- **a probe that pins a count**: a suite with a minimum of 1 that reports the real count, then pins it, so the task
  notices when the count moves;
- **data**: a fetch with a pinned sha256;
- **randomized checks**: a seeded suite for every `test`, a campaign for long runs;
- **a different timed command** for the measurements the task needs.

### 10.2 A worked setup

A task on the optimizer of `packages/mid` that also touches memory instructions might carry this script in its
ticket's `gate/` folder:

```ts
// 45-task.ts — a task-specific gate setup, linked as .local: a regression suite, a conformance subset computed per
// engine, a join to `test`, and a campaign (its runner, scripts/fuzz.ts, is one the task would add)
import type { Arch, GateConfig, Suite } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

/** a subset of the WebAssembly spec suite: the memory scripts, on one engine */
function memory(engine: 'native' | 'interp', arch: Arch[]): Suite {
  const words = ['v2', 'memory', 'memory_grow', 'memory_copy', 'memory_fill'];
  const flags = engine === 'native' ? ['--native', '--jobs', '{jobs}'] : [];
  return {
    name: `task/spec-memory-${engine}`,
    what: `the spec suite's memory scripts on ${engine}`,
    engine,
    cwd: 'apps/wasm',
    argv: [...NODE, 'src/spec/main.ts', ...words, ...flags, '--work', '{work}'],
    list: [...NODE, 'src/spec/main.ts', ...words, '--list-items'],
    report: 'records',
    arch,
    jobs: engine === 'native' ? 2 : 1,
    minutes: 0.2,
    timeout: 10,
    workspaces: ['apps/wasm'],
    inputs: { own: ['package.json', 'src/**', 'p4/host/**'], tools: engine === 'native' ? ['node', 'cc'] : ['node'] },
    fetch: ['spec'],
    expect: { v2: at(1) },
    tiers: ALL,
  };
}

export default (g: GateConfig) => {
  // a regression suite: one test file of packages/mid, by itself
  g.suite({
    name: 'task/mid-opt',
    what: "packages/mid's optimizer tests alone",
    cwd: 'packages/mid',
    argv: [...NODE, '--test', 'test/opt.test.ts'],
    report: 'node-test',
    arch: ['x64'],
    jobs: 1,
    minutes: 0.2,
    timeout: 5,
    workspaces: ['packages/mid'],
    expect: { 'checks-off': at(1) },
    tiers: ALL,
  });
  for (const engine of ['native', 'interp'] as const) g.suite(memory(engine, engine === 'native' ? ['x64', 'arm64'] : ['x64']));
  g.join('test', { suites: ['task/mid-opt', 'task/spec-memory-native'], when: 'reached', strength: 'required', why: 'this task: the optimizer regression and the memory scripts' });
  // a campaign: one seed per item
  g.campaign({
    name: 'task/fuzz-mid',
    variant: 'engine=native',
    what: 'random mid programs, optimized and not, one seed per item',
    arch: ['x64'],
    jobs: 1,
    minutes: 500 * 0.05,
    timeout: 30,
    items: { prefix: 'seed', count: 500 },
    workspaces: ['packages/mid'],
    argv: [...NODE, 'packages/mid/scripts/fuzz.ts'],
    maxItems: 50,
  });
};
```

The specification runner takes script names as words, so the subset is the same runner with four more arguments, one
suite per engine from one function. Both minimums start at 1 (a probe): the first verdict shows the real counts, and
the task pins them. The campaign's runner, `scripts/fuzz.ts`, is one the task would add (§10.4); the planner does not
need it to exist, and nothing below runs it. In the outputs, the ticket's path is shortened to `ttmp/…/<ticket>`.

Link it, and `config` shows what it declared and the row it joined:

```
$ npm run -s gate -- link ttmp/…/<ticket>/gate/45-task.ts
.gate.d/45-task.local.ts -> ttmp/…/<ticket>/gate/45-task.ts
$ npm run -s gate -- config
.gate.d/ of /home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/user-guide (config 05b4878b17d4, .local 7c1b6dbfbd4c):
  …
  40-suites-gb.ts: 3 suites
  45-task.local.ts -> ttmp/…/<ticket>/gate/45-task.ts (this worktree's own): 3 suites, 1 join, 1 campaign
  50-campaigns.ts: 1 campaign, 1 timing, 2 proposals
  …
  123 suites, 2 campaigns, 1 timing families, 2 proposals; hosts laptop, uu, bling; events test, checkpoint, pr, integrate, timing, sweep, campaign (1 row joined: test task/mid-opt,task/spec-memory-native by 45-task.local.ts)
  on request: interp, rv32emu; inert: ttmp/; server: uu (hosts uu, bling); data pins: 18
```

Every `test` from this worktree now runs the task's joined suites, whatever it changed, because a `.local` file's
suites count as reached (§4.2). Even a change that reaches nothing else takes them:

```
$ npm run -s gate -- plan test --changed ttmp/x.md
config: .gate.d/ 01-hosts.ts, …, 40-suites-gb.ts, 45-task.local.ts -> ttmp/…/<ticket>/gate/45-task.ts, 50-campaigns.ts, 60-inputs.ts, 90-events.ts (1 .local: this worktree's own)
plan test on tree 1f34e1e008a3 against origin/main: the checks of the workspaces it changed, …
  changed: none
  request 1: test worktree: 3 demands, 3 items, about 1 core-minutes; expected under a minute on idle hosts (configured times)
    why: this task: the optimizer regression and the memory scripts (g.join in 45-task.local.ts)
    required    task/mid-opt                            x64        1 item       12 s on 1  febbb7a2a05bf659?
    required    task/spec-memory-native                 x64        1 item       12 s on 2  b1f3a406dac61b19?
    required    task/spec-memory-native                 arm64      1 item       12 s on 2  e35b0a0fe464e7a6?
```

The interpreter's subset runs on an on-request engine and joins no event; ask for it when you want it:

```
$ npm run -s gate -- plan test --changed apps/wasm/src/spec/main.ts --also task/spec-memory-interp
config: .gate.d/ 01-hosts.ts, …, 45-task.local.ts -> ttmp/…/<ticket>/gate/45-task.ts, …, 90-events.ts (1 .local: this worktree's own)
plan test on tree 1f34e1e008a3 against origin/main: the checks of the workspaces it changed, …
  changed: apps/wasm
  request 1: test worktree: 13 demands, 13 items, about 19 core-minutes; expected about 3 min on idle hosts (configured times)
    why: the tests of the workspaces it changed, checks off and on
    required    test/apps/wasm                          x64        1 item    1.0 min on 4  7a3e1b23cee11d78?
    …
    why: this task: the optimizer regression and the memory scripts (g.join in 45-task.local.ts)
    required    task/mid-opt                            x64        1 item       12 s on 1  febbb7a2a05bf659?
    required    task/spec-memory-native                 x64        1 item       12 s on 2  b1f3a406dac61b19?
    required    task/spec-memory-native                 arm64      1 item       12 s on 2  e35b0a0fe464e7a6?
    why: asked for with --also
    required    task/spec-memory-interp                 x64        1 item       12 s on 1  0b36010131ba7c99?
```

And a pull request's gate cannot see it:

```
$ npm run -s gate -- plan pr --changed packages/mid/src/opt/sccp.ts
config: .gate.d/ 01-hosts.ts, …, 45-task.local.ts -> ttmp/…/<ticket>/gate/45-task.ts, …, 90-events.ts (1 .local: this worktree's own)
gate: pr: the configuration loads .gate.d/45-task.local.ts, a worktree's own; a pull request's gate is the tracked configuration (npm run gate -- unlink, or move the file into .gate.d/ as a regular numbered file)
```

### 10.3 Data: `g.fetch` and `g.dataPins`

A suite that reads data from outside the repository either requires it on the host already (`data: ['NAME']`: only a
host that has it runs the suite) or fetches it (`fetch: ['NAME']`). A fetch is a command of the repository, declared
once:

```ts
g.fetch({ name: 'spec', what: "the WebAssembly spec suite's test data (apps/wasm/src/spec/data.ts)", argv: ['node', 'apps/wasm/src/spec/data.ts'] });
```

**The fetch's contract.** Before every job of a suite that names it, on whichever host runs the job, the gate runs the
fetch's `argv`:

- in the root of the job's tree (the host's copy of the whole tree, not the job's copy of its inputs), so the command
  can be part of your branch;
- with the job's environment: the host's environment and its configured `env`, which on this repository's test
  machines sets `CTK_THIRD_PARTY` to the host's third-party directory; `argv` gets no placeholders;
- with a time limit of `timeout` minutes (default 10).

It puts its data in a directory of its own under `$CTK_THIRD_PARTY` (or, without that variable, `_third_party` beside
the tree), named by the fetch's `dir`, or its name. It must exit 0 when the data is already there and correct, must be
safe to run twice at once (write into a new directory and rename it into place), and when it cannot proceed must fail
with a message that says what to do. A fetch that fails is the job's setup failure: the suite's items on that job are
`error` with the message `fetch NAME failed on HOST (exit N): <its last error line>`, nothing is retried, and the host
is not blamed. The suite then finds the data at `{thirdParty}/<dir>` in its `argv`, or through `$CTK_THIRD_PARTY`,
which an enforced job's runner always has. When a request runs a fetch no host has run yet, the submission says so:
`NAME: fetch F (…) runs before its jobs, on each host that runs one: no host has its data yet`.

**Listing comes before fetching.** The server lists a request's items before any job, and so before any fetch. A
lister that reads fetched data works only on a host that already has the data; elsewhere the suite runs whole (§9.3).
Give such a suite a lister that does not read the data: a fixed list of names in the runner, or names it computes.

**Pin the data.** `g.dataPins(provider)` returns data names and their sha256s; a suite's `data` and `fetch` names are
looked up there, and the pin is part of its fingerprint. With the hosts' tool versions known, a suite that fetches
pinned data has a full fingerprint, and one that fetches unpinned data ends in `?`, keeping its evidence to its own
tree. From a probe script with one of each (`plan … --toolchains FILE` supplies the tool versions):

```
    required    task/with-data                          x64        1 item       12 s on 1  8bcadc547b9a30ba
    required    task/no-pin                             x64        1 item       12 s on 1  c10f32dccb1f8f91?
```

### 10.4 Randomized testing: seeds, campaigns and sweeps

A randomized test is reproducible when **the seed is the item**. Each item names a seed (`seed1`, `seed2`, …), the
runner derives everything random from it, and a failure in the ledger names the seed that reproduces it. The toy shows
it with a property of a list-reversing function in workspace `a`, which has a planted bug (a list of exactly seven
elements loses one). The toy is back at its state of §2.2, with two files added to `a`:

```js
// rev.mjs — reverse a list (with a planted bug: a list of exactly 7 loses its last element)
export const rev = xs => (xs.length === 7 ? xs.slice(1) : xs.slice()).reverse();
```

```js
// seeds.mjs — a property test, one seed per item: reversing a list twice gives the list back. `list N` prints seed1 …
// seedN; otherwise it runs the seeds GATED_ITEMS names and appends one ctk-records/2 line per seed to GATED_RESULTS.
import { appendFileSync, readFileSync } from 'node:fs';
import { rev } from './src/rev.mjs';

if (process.argv[2] === 'list') {
  for (let i = 1; i <= Number(process.argv[3]); i++) console.log(`seed${i}`);
  process.exit(0);
}
// a small deterministic generator: the same seed always gives the same list
const random = seed => () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
for (const item of readFileSync(process.env.GATED_ITEMS, 'utf8').split('\n').filter(Boolean)) {
  const r = random(Number(item.slice('seed'.length)));
  const xs = Array.from({ length: Math.floor(r() * 12) }, () => Math.floor(r() * 100));
  const ok = JSON.stringify(rev(rev(xs))) === JSON.stringify(xs);
  const line = { schema: 'ctk-records/2', item, key: 'seeds', outcome: ok ? 'pass' : 'fail', ms: 0, ...(ok ? {} : { error: `rev(rev(${JSON.stringify(xs)})) is not the list` }) };
  appendFileSync(process.env.GATED_RESULTS, JSON.stringify(line) + '\n');
}
```

There are two ways to run seeds through the gate.

**A seeded suite** runs a fixed set of seeds on every `test`. Its lister computes the seeds, so it needs no data; it
has expectations; its passing seeds are evidence like any item. This is the way to run seeds while you work:

```ts
// 60-seeds.ts — this task's randomized checks of a's rev: 40 seeds as a suite every `test` runs, and 1,000 as a
// campaign for the `campaign` event
import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ARCH } from '#gate/lib.ts';

export default (g: GateConfig) => {
  g.suite({
    name: 'seeds/a-rev',
    what: 'rev(rev(xs)) is xs, one seed per item',
    cwd: 'a',
    argv: ['node', 'seeds.mjs'],
    list: ['node', 'seeds.mjs', 'list', '40'],
    report: 'records',
    arch: [ARCH],
    jobs: 1,
    minutes: 0.05,
    timeout: 2,
    workspaces: ['a'],
    expect: { seeds: { min: 40 } },
    tiers: ['full'],
  });
  g.join('test', { suites: ['seeds/a-rev'], when: 'reached', strength: 'required', why: 'the property test of rev' });
  g.campaign({
    name: 'fuzz/a-rev',
    what: 'rev(rev(xs)) is xs, many seeds',
    arch: [ARCH],
    jobs: 1,
    minutes: 0.5,
    timeout: 5,
    items: { prefix: 'seed', count: 1000 },
    workspaces: ['a'],
    argv: ['node', 'a/seeds.mjs'],
    maxItems: 250,
  });
  g.event('campaign', { sentBy: 'a schedule, or the user', runs: 'every campaign', take: [], tier: null, mayTakeEverything: false, campaigns: 'all', timing: false, preemptible: true });
};
```

```
$ node vendor/gate/bin/gate.ts test --here --base main
config: .gate.d/ 01-hosts.ts, 10-suites.ts, 60-seeds.local.ts -> ttmp/T-2/gate/60-seeds.ts, 90-events.ts (1 .local: this worktree's own)
…
FAIL  test work (r1) on tree a7188e55b22b4712 after 0:00: 46 items, 46 run, 0 shared, 0 already proven
pass  test/a @x64                          here      k 3
pass  test/b @x64                          here      k 3
FAIL  seeds/a-rev @x64                     here      seeds 37 (3 failed)
      seeds/a-rev/seeds on here: 37 passed, expected at least 40; 3 failed
ledger: 46 required items: 43 passed, 0 known failures (suites that allow them), 3 fail; 0 recommended or diagnostic
  fail     seeds/a-rev @x64  seed7  [j4]
  fail     seeds/a-rev @x64  seed9  [j4]
  fail     seeds/a-rev @x64  seed11  [j4]
  …
```

The ledger names three seeds. One of them is rerun alone, by hand, through the job contract itself:

```
$ echo seed7 > /tmp/items; GATED_ITEMS=/tmp/items GATED_RESULTS=/dev/stdout node a/seeds.mjs
{"schema":"ctk-records/2","item":"seed7","key":"seeds","outcome":"fail","ms":0,"error":"rev(rev([29,54,98,67,52,86,91])) is not the list"}
```

**A campaign** runs many seeds, for long fuzzing. `g.campaign` declares a family that is not a suite: its items, as a
list or as `{ prefix, count }` (`seed1` … `seedN`), its `argv`, run in the tree's root by the same job contract
(enforced, on the campaign's declared inputs), and `maxItems`, the most items one job takes. A campaign has no
expectations: its demand passes when every item passed, and its verdict names the first failing items. Which events run
campaigns is each event's `campaigns` setting: `none`; `once` (this repository's `pr`: each campaign whose workspaces the
change reaches, once, as a request of its own); `unless-parts` (`integrate`: as `once`, unless every part ran its own);
and `all` (the `campaign` event: every campaign). `campaignItems` sets how many items an event takes, and `--seeds N`
overrides it for one request:

```
$ node vendor/gate/bin/gate.ts campaign --here --base main --seeds 200
config: .gate.d/ 01-hosts.ts, 10-suites.ts, 60-seeds.local.ts -> ttmp/T-2/gate/60-seeds.ts, 90-events.ts (1 .local: this worktree's own)
here: here, 2 cores; every job enforced (strace)
campaign work/fuzz/a-rev for toy on tree a7188e55b22b4712 (HEAD 02e6d19 + changes): 1 demands, 200 items before listing
  required    fuzz/a-rev                          x64
  fingerprints with the toolchains of x64 (from this machine)
submitted r1: campaign work/fuzz/a-rev
FAIL  campaign work/fuzz/a-rev (r1) on tree a7188e55b22b4712 after 0:00: 200 items, 200 run, 0 shared, 0 already proven
FAIL  fuzz/a-rev @x64                      here      200 of 200 items
      fuzz/a-rev @x64 on here: 182 of 200 items passed; seed7 fail: rev(rev([29,54,98,67,52,86,91])) is not the list, seed9 fail: rev(rev([34,18,65,41,26,63,8])) is not the list, seed11 fail: rev(rev([38,83,31,38,68,80,70])) is not the list
ledger: 200 required items: 182 passed, 0 known failures (suites that allow them), 18 fail; 0 recommended or diagnostic
  fail     fuzz/a-rev @x64  seed7  [j2]
  …
```

A campaign without `argv` is a diagnostic preview only. A standalone campaign request with no runnable work is refused. `--also` takes suites only, so while you work, run seeds as a seeded suite. A task that wants its
campaign at its own milestones can say so in a script numbered after the one that declares the event: in this
repository, after `90-events.ts`:

```ts
// 95-task-checkpoint.ts — this task's checkpoints also run its campaign once, with 50 seeds. It changes an event that
// 90-events.ts declares, so its number is above 90.
import type { GateConfig } from '@go-go-golems/ctk-gate';

export default (g: GateConfig) => {
  g.event.replace('checkpoint', p => ({ ...p, campaigns: 'once', campaignItems: 50 }));
};
```

```
$ npm run -s gate -- plan checkpoint --changed packages/mid/src/opt/sccp.ts --suites task
config: .gate.d/ 01-hosts.ts, …, 45-task.local.ts -> ttmp/…/<ticket>/gate/45-task.ts, …, 90-events.ts, 95-task-checkpoint.local.ts -> ttmp/…/<ticket>/gate/95-task-checkpoint.ts (2 .local: this worktree's own)
plan checkpoint on tree 1f34e1e008a3 against origin/main: everything in test, the tests of the workspaces it reaches, …
  changed: packages/mid
  request 1: checkpoint worktree: 0 demands, 0 items, about 0 core-minutes; expected under a minute on idle hosts (configured times)
  request 2: campaign worktree/task/fuzz-mid: 1 demands, 50 items, about 3 core-minutes; expected about 3 min on idle hosts (configured times)
    why: a campaign the change reaches (packages/mid), once at checkpoint
    required    task/fuzz-mid engine=native             x64       50 items   2.6 min on 1  3af00ca98759bd5b?
  --suites leaves out test/packages/mid: the tests of what you changed; add them, or use --also
```

(`task/fuzz-mid` is the campaign of §10.2's script; `--suites task` keeps only the task's families, so the checkpoint's
own suites and Csmith's campaign are filtered out of this plan. Keep `campaignItems` small: every checkpoint of the
worktree pays for it.)

**The `sweep` event** runs every suite the change reaches on the engines asked for (`--engines interp,rv32emu`), at a
low rank, in preemptible pieces of at most 200 items, so it yields to everyone's `test`s. It, and the `campaign` event,
are sent by a schedule or the user.

**Flaky results.** An item that fails and then passes on the same inputs is `flaky`: never a pass, and never evidence.
The scheduler can produce that outcome by running a failed item once more on another host, but only for a request that
asks for confirmation, and the command line has no option for it today; a failed item is a failure. A pass, however,
becomes evidence at once. A nondeterministic test therefore costs everyone: its lucky pass is reused until its inputs
change, and its unlucky failure fails someone else's request. Make randomized tests deterministic by seed, and the
failure you see is the failure anyone can reproduce.

### 10.5 Timing families: measured, not gated

A timing family (`g.timing`) is what a `timing` request runs (§7.5, CTK-043): `list`, run by the client, prints the
items for the request's arguments; `build` runs once on the gate's cores of a host with timing slots; `argv` runs once
per item on a timing slot, with `{item}`. In each, `{label}`, `{commit}`, `{tree}` and an `{args}` element are
replaced; the build and the items share what the build made through a directory of the request's own (this
repository's: `~/ctk-uu/timing/{label}-{tree}`, `tools/bench/timing.sh`), and the family names the results the client
copies back. It is measured, never gated: a
timed job does not run enforced, its result is numbers in files, and speed is reported in a diary, not judged. There is
exactly one timing family; a second makes the `timing` event fail to plan:

```
gate: timing: a timed run needs one timing family (g.timing), and the configuration has 2
```

A task usually needs only different arguments, which go after `--` (`tools/bench/uu.sh LABEL --workloads fib,sieve`).
A task that needs a different timed command replaces the family, `g.timing.replace('bench/timed', t => ({ ...t, argv:
myArgv }))`, in a script numbered after the one that declares it.

### 10.6 Proposals

`g.proposal` declares a family nothing runs yet: a check the work needs but cannot run (a device that is not
connected, a build step that does not exist). It is never planned; the gate's simulation (`sim/`, [`scheduler.md`](
scheduler.md)) uses it to model what the check would cost the machines. This repository proposes two: building the
torture corpus once for every engine, and the specification suite on the ESP32-P4 board.

### 10.7 The life cycle of a setup

1. **Start in the ticket.** Write the scripts in `ttmp/…/<ticket>/gate/`, commit them with the ticket, and `gate link`
   them.
2. **Iterate with `plan`, `--also` and `test`.** `config` and `plan` show what the setup declares and what it makes the
   planner do before anything runs; a probe's first verdict tells you the counts to pin.
3. **Before the pull request, decide.** What main should keep moves into `.gate.d/` as a regular numbered file in the
   pull request: a regression suite that guards a fixed bug, a conformance subset worth running for everyone, a
   pinned count. The rest stays in the ticket, which keeps the record of how the task was tested. Either way,
   `gate unlink`.

### 10.8 Where the line is

A task-specific setup may change what the task is responsible for:

- add suites, campaigns, fetches and pins of its own, and join them to events;
- set and raise the minimums of its own suites;
- override a shared definition for the life of the branch (a longer timeout while a workspace is reworked, a
  checkpoint that also runs the task's campaign), visibly, in a `.local` file every command lists.

It must not make the task pass by weakening the gate:

- do not lower a shared suite's minimum, drop a shared suite from an event, or add `failuresAllowed` to a shared
  suite to get a green verdict. A lower count is a regression, explained in the commit of the pull request that
  lowers it, in `.gate.d/` where reviewers see it;
- do not read outside the declared inputs, and do not mark a suite `inputs.unenforced` to silence the enforced run;
- do not leave a link in place for a pull request; `pr` refuses it, and the coordinator's gate is the tracked
  configuration.

**Summary.**

- A configuration is a program; a ticket script that builds the task's own checks is normal and costs main nothing.
- Suites, joins, computed subsets, probes, fetches with pins, seeded suites, campaigns and timing overrides all fit in
  one linked file, checked with `config` and `plan` before anything runs.
- The seed is the item: a randomized failure names its seed and reruns alone.
- Keep what main needs by moving it into `.gate.d/`; never pass by weakening shared expectations or inputs.

## 11. Sharing the machines

The test machines are shared by every agent and the person who owns them. The gate makes sharing work only when
everyone sends their work through it. This chapter collects the rules that follow.

- **Everything heavier than one test file goes through the gate.** A suite run by hand on uu or bling is invisible to
  the scheduler, takes cores it has promised to others, and proves nothing anyone can reuse.
- **Send the event, not a selection.** `test` while working, `checkpoint` at a milestone, on a tree whose `test`
  passed. `pr` and `integrate` are the coordinator's; `sweep` and `campaign` a schedule's or the user's; `timing` is a
  measurement (§7.5).
- **Plan before an expensive request.** `plan` shows the cost in core-minutes before anything runs.
- **Let supersession work.** One active `test` per worktree and branch is the normal state; `--no-supersede` only for a
  request whose verdict you must keep; no invented `--task`s.
- **Wait once.** One `wait` per request; no polling loops (§8.6).
- **Look without disturbing.** `hosts` shows each host's capacity, load and running jobs; `explain ID` why a request
  waits; `npm run gate -- dashboard` forwards a read-only page of the hosts' cores over time, the queue and the
  requests ([`dashboard.md`](dashboard.md)). None of them changes anything.
- **Read logs through the gate.** `log` reads a job's log on its host; there is no need to log in to a test machine.
- **Cancel only your own requests** (§8.8).
- **No timed runs by hand, and none on the laptop.** A timing is a `timing` request, which keeps its host quiet.
- **bling is shared with other projects.** Its executor samples the host's load every ten seconds and the server lets
  the gate use what that load leaves of its four cores; an arm64 demand may wait for it.
- **The server is the owner's to run.** `server up`, `server down` and `server attach` deploy and stop it for everyone;
  they are not part of an agent's work.

**Summary.**

- Through the gate, by event, planned first, waited for once, read through `log`, cancelled only when your own.

## 12. Without the server: `--here`

`npm run gate -- EVENT --here` runs a request on this machine, without the server: for the laptop, for a quick look at
a small suite, and for continuous integration. The planner, the server's scheduler and the executor run joined in one
process; the worktree itself is the tree (nothing is copied); the scheduler's state lives in a temporary directory, so
no evidence outlives the run. The host is a configured host without `ssh` whose architecture is this machine's (the
first such host, or `--host NAME`); this repository's is `laptop`, with four cores. Demands of other architectures are
left out, with a note:

```
$ npm run -s gate -- test --here --dry-run --changed apps/wasm/src/spec/main.ts
config: .gate.d/ 01-hosts.ts, …, 90-events.ts
here: laptop, 4 cores; every job enforced (strace)
test ctk-034/user-guide for user-guide on tree e9d93908e8645ce8 (HEAD 06daa89 + changes): 6 demands, 6 items before listing
  required    test/apps/wasm                      x64
  required    typecheck/apps/c                    x64
  required    typecheck/apps/workbench            x64
  required    typecheck/tools/bench               x64
  required    spec/native                         x64
  required    bench                               x64
  --here runs x64 only: 3 demands of other architectures left out (test/apps/wasm, spec/native, bench)
would run 1 request(s) here
```

Jobs run enforced when `strace` works on the machine. Otherwise they run in the worktree and the `here:` line says `no
strace here: jobs run in the worktree, not enforced`. `--here` needs a git worktree, because a tree is identified by its
hash, and a configuration without a server can still `plan` and run `--here`. Every toy example in this guide ran this
way.

A `--here` run's verdict prints the same `log` commands as a server's, but there is no server to answer them once the
run has ended. The job directories stay under the host's `root`; read the log at the path the verdict names
(`log here:/tmp/ctk034/toy-host/gated/jobs/1280d8-j2/log` in §5.3). With `--dashboard` (and `--dashboard-port N`), a
`--here` run serves its own dashboard while it runs.

Mind the laptop: it is someone's working machine. Keep `--here` to small requests, and never time anything there.

**Summary.**

- `--here` is the same planner, scheduler and executor in one process, on this machine's architecture only, with no
  lasting evidence.
- Read its logs at the paths its verdict prints.

## 13. Troubleshooting

Each entry is a symptom, its cause, and what to do.

**A job fails with `exited 1` and no reason in the verdict.** The reason is in the job's log: `npm run gate -- log ID`
prints each failing job's items and the end of its log; `log ID SUITE[@ARCH] --tail 200` shows more of one demand's;
`log ID --job J` one job's.

**`did not report (N items): exited 1: …`.** The job's runner died before it wrote its lines (a type error in a
package's `npm test`, a crash at start-up). The line after `exited 1:` is the first error line of its output, usually
the cause; the ledger line ends with the command that shows the job's log, `npm run gate -- log ID --job J`, or
`npm run gate -- log J` with the job id alone (§8.7). A job of an older copy of the gate shows `suite 0 (1 failed)` or
items with `the runner reported no outcome for it` instead; its log has the cause.

**`SUPERSEDED by rN`.** A newer request of yours for the same task and event replaced this one before it ended (§7.3).
It has no verdict; `npm run gate -- wait rN` gives the verdict that stands for it.

**`--suites leaves out …: the tests of what you changed`.** `--suites` dropped the tests of the workspaces you edited.
The request is sent as asked; add those suites to `--suites`, or use `--also` to keep the whole plan and add one
suite (§4.4).

**`read outside its inputs: <files>`.** A suite read a file it does not declare. Declare it (§5.3's table) and rerun
the suite. Do not mark the suite `unenforced`.

**`no record with key "K" (…); the records have keys: …`.** The suite's `expect` is keyed by something the runner does
not write. Key it by the runner's record key, which the message lists.

**`gate: policy: test selects every suite, which only pr and above may (.gate.d/, the event table)`.** An event with
`mayTakeEverything: false` would take every suite for this change. In a small repository, where one change reaches
every suite, set `mayTakeEverything: true` for that event; the rule is the repository's policy, not the tool's.

**`gate: pr: the configuration loads .gate.d/….local.ts, a worktree's own; …`.** Unlink it, or move it into `.gate.d/`
as a regular numbered file (§9.2).

**`gate: the configuration declares no server (g.server in .gate.d/): gated has nowhere to run`.** The server's
commands (`hosts`, `status`, `wait`, a request without `--here`) need `g.server`. Use `--here`, or declare a server.

**`nothing to submit`.** The plan is empty: the change reaches nothing the event takes, or `--suites` kept nothing. A
pattern in `--suites` only keeps what the plan chose; to run a suite beside the plan, use `--also NAME` (§4.4).

**`gate: no merge base with origin/main: give the changed files (--changed)`.** The repository has no `origin/main` (a
local repository, a fresh clone without it). Pass `--base` with a branch or commit that exists, or `--changed`.

**`NAME: not listed, it runs whole (…)` at submission.** The suite's lister failed on the listing host; the suite runs
as one item. Make the lister independent of fetched data and of the host (§9.3).

**`fetch NAME failed on HOST (exit N): …`.** The fetch command failed; its items are `error`. Its output is at the top
of the job's log (`log ID SUITE`). A fetch must exit 0 when its data is already in place (§10.3).

**A suite passes by hand but fails its minimum in a gated job.** Count the tests that skip inside a gated job: tests
that need `strace` (which does not nest), or the git history the uploaded tree does not have. The minimum is what a
gated job counts.

**`check/ticket-references` fails with `stale: …`.** The check keeps a list of the lines allowed to name `ttmp/`, and
fails on an entry whose line is gone, which can happen when two branches merge without a textual conflict. Remove the
entry from `tools/gate/refs.ts`.

**`SyntaxError: Unexpected identifier 'declare'` when a `.ts` file loads.** Node's type stripping reads `private
declare` as TypeScript's field modifier, though `tsc` accepts it as a method name. Rename the member; `tsc` passing does
not prove that Node will load the file.

**`[MODULE_TYPELESS_PACKAGE_JSON] Warning: Module type of file:///…/.gate.d/10-suites.ts … is not specified`.** The
nearest `package.json` does not say `"type": "module"`. Add it, or name the scripts `.mts`.

**A host is `lost` and its items wait.** Its executor disconnected more than 45 s ago. `explain ID` lists what waits for
it; when the executor returns, the remaining items run. `server status` and the server's log say why it went; they are
the machines' owner's to read, so tell the owner if the host does not come back.

## 14. Where to look next

| question | where |
|---|---|
| every command, its options, its output and exit codes | [`cli.md`](cli.md) |
| every `g.*` function of a script, every field, its default and what the checks refuse | [`config-api.md`](config-api.md) |
| a complete ticket script for a new suite, tested against the page | [`config-api.md`](config-api.md) §11 |
| how the server ranks, shares, backfills, preempts, retries; the simulation's scenarios | [`scheduler.md`](scheduler.md) |
| the dashboard: what it shows and its API | [`dashboard.md`](dashboard.md) |
| this repository's configuration: its files, suites, hosts and runners | the gate's [README](../README.md) and `.gate.d/` |
| the command line | `src/cli.ts` (events, server commands, the verdict's printing), `bin/gate.ts` (dispatch, the usage) |
| how a plan is made | `src/plan.ts` (rows, `--also`, `--suites`, campaigns), `select.ts` and `roots.ts` (what a change reaches) |
| the configuration API and its checks | `config.ts`, `load.ts` (loading, `link`, `unlink`), `types.ts` (every field, with its doc comment) |
| what a suite reads, and its fingerprint | `inputs.ts`, `src/inputs.ts` |
| a job on a host: the contract, fetches, enforcement | `job.ts`, `enforce.ts`, `items.ts`, `records.ts`, `reporter.ts` |
| the verdict | `verdict.ts` (a job's records against a suite), `src/verdict.ts` (a request) |
| the scheduler and its policy | `src/scheduler.ts`, `src/policy.ts` |
| the server, its executors, `--here` | `src/server.ts`, `src/remote.ts`, `src/hostd.ts`, `src/here.ts`, `src/deploy.ts` |
| the gate's code hash and the server-code check | `src/code.ts` |
| examples that are tested | `test/toy.test.ts` (a repository of its own, end to end), `test/suite-of-your-own.test.ts` (config-api §11) |

## Glossary

| term | meaning | where |
|---|---|---|
| audit | at `pr`, re-running 5% of the items taken from another tree's evidence | §6.3 |
| campaign | a family of many items (seeds) without expectations, run at events whose `campaigns` setting asks for it | §10.4 |
| change | the files that differ from the merge base of `--base`, or the `--changed` list | §4.2 |
| checkpoint | the event an agent sends at a milestone | §8.2 |
| client | the `npm run gate` process in your worktree: plans, uploads, judges | §7.1 |
| demand | a suite on one architecture in a plan, with its strength, items and fingerprint | §1.3 |
| enforced run | a job in a copy of its declared inputs, under `strace`, failing on any other read | §5.2 |
| estimate | when a request is expected to end: the scheduler run forward, at measured or configured times | §8.6 |
| event | the reason for a request (`test`, `checkpoint`, `pr`, …), which decides what it runs | §4.1 |
| evidence | a record that an item passed with a given fingerprint, reused for seven days | §6.2 |
| executor | the process on a host that starts jobs and streams their results | §7.1 |
| fetch | a repository command that makes a suite's data on the host before its jobs | §10.3 |
| fingerprint | a hash of everything a demand's result depends on; `?` when a part is unknown | §6.1 |
| gated | the server: one scheduler for every requester | §7.1 |
| inert path | a path excluded by default, still eligible for explicit input declarations | §4.2 |
| item | the smallest unit a suite reports on | §3.1 |
| job | one suite's command on one host, for some of its items | §3.1 |
| join | a row added to an event by `g.join`, from any file | §9.2 |
| known failure | a failure in a suite whose `failuresAllowed` says why it is allowed | §3.3 |
| ledger | every required item of a request by outcome | §3.3 |
| lister | a suite's `list` command, which prints its items | §3.1 |
| `.local` file | a worktree's own script, linked from a ticket into `.gate.d/` | §9.2 |
| planner | turns an event and a change into demands | §4 |
| proposal | a family nothing runs yet, for the simulation | §10.6 |
| reach | a change reaches a suite when the suite reads a changed file | §4.2 |
| record | the counts of one record key, summed from item lines | §3.1 |
| record key | the key a runner writes on each line; expectations are per key | §3.1 |
| requester, task | who asks (the worktree's directory name) and for what (the branch) | §7.3 |
| row | one `take` of an event: patterns, `own`/`reached`/`rest`, strength, why | §4.2 |
| seeded suite | a suite whose items are seeds, so a randomized failure names its seed | §10.4 |
| suite | one check: a command, where it runs, what it reads, what it must pass | §3.1 |
| supersession | a newer request of the same requester, task and event ends the older, which has no verdict of its own | §7.3 |
| sweep | the event for background coverage on asked-for engines | §10.4 |
| timing family | the command a `timing` request runs on a reserved CPU | §10.5 |
| verdict | PASS or FAIL for a request, judged by the expectations it was submitted with; a superseded or cancelled request has none | §3.3 |

### Snapshot and local execution

Remote submission plans and uploads the same captured Git tree. Edits made while the files transfer belong to the next request. Each host sees the tree after the transfer completes. A partial input fingerprint limits reuse to the same tree and the same known inputs.

With `--here` the executor reads your checkout directly. Keep it stable for the run. Its persistent job logs are under `gated/local-jobs/` in the local host root, separate from the service's `gated/jobs/` in earlier examples. Independent local schedulers never take over another run's jobs.
