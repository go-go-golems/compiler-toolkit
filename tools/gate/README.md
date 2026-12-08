# tools/gate: does this tree pass?

The gate is a tool of its own (`@go-go-golems/ctk-gate`): a planner that decides what an event needs of a tree, and
gated, one scheduler for every agent's requests, with per-item evidence that is safe to reuse. What a repository *is*
(its suites, hosts, events, campaigns, data) is not in the gate: it is in the repository's **`.gate.d/`**, numbered
scripts the gate loads (below, "Configuring a repository"). The gate's code imports nothing of the repository it is in
(`test/selfcontained.test.ts` checks it).

```sh
npm run gate -- test              # while working: the checks of what you changed (agents)
npm run gate -- checkpoint        # at a milestone (agents)
npm run gate -- pr                # a pull request's final tree (the coordinator); integrate: a combined branch
npm run gate -- test --here       # the same, on this machine, in-process (CI, the laptop): no server
npm run gate -- plan checkpoint   # what an event requires of this tree; runs nothing
npm run gate -- config            # the loaded .gate.d/ files, in order, and what each declares
npm run gate -- link ttmp/…/gate  # a ticket's own .gate.d/ scripts for this worktree (.local symlinks, git-ignored)
npm run gate -- unlink            # remove them
npm run gate -- wait ID | status | explain ID | ledger ID | cancel ID | hosts
npm run gate -- server up | down | status | attach HOST
npm run gate -- dashboard         # the server's read-only dashboard, forwarded over ssh (docs/dashboard.md)
```

Every command prints the configuration it loaded first:

```
config: .gate.d/ 01-hosts.ts, 02-data.ts, 10-suites-packages.ts, …, 90-events.ts
```

How a request runs (the planner, the scheduler, the server on uu, the executors, evidence and its reuse) is
[`docs/scheduler.md`](docs/scheduler.md); the design is CTK-029's (`ttmp/2026/12/07/CTK-029--*/design-doc/`).

## Configuring a repository (`.gate.d/`)

`.gate.d/` at the repository's root holds the configuration, as scripts:

- **What is loaded:** every file directly in `.gate.d/` named `NN-name.EXT` or `NN-name.local.EXT`, where `NN` is one or
  more digits and `EXT` is `js`, `ts`, `mjs` or `mts`. Node strips TypeScript's types itself (Node 22.18 or later): no
  build step. A `.ts` file is an ES module when the nearest `package.json` says `"type": "module"`; in a CommonJS
  repository, name it `.mts`. Other files (a helper the scripts import, a README, a `tsconfig.json`) and directories
  are not loaded, and `gate config` lists them as such.
- **The order:** by `NN` as a number (so `2-x` before `10-y`), a tie by the rest of the name. Shared and `.local` files
  make one sequence. A later file builds on, replaces or removes what earlier ones declared.
- **A script** exports a function of the configuration's API, which may be async:

```ts
// .gate.d/10-suites.ts
import type { GateConfig } from '@go-go-golems/ctk-gate';

export default (g: GateConfig) => {
  g.suite({
    name: 'test/apps/c', what: "apps/c's npm test", cwd: 'apps/c', argv: ['npm', 'test'], report: 'node-test',
    arch: ['x64'], jobs: 4, minutes: 3, timeout: 20, workspaces: ['apps/c'], tiers: ['full'],
    expect: { 'checks-off': { min: 218 } }, inputs: { tools: ['node', 'cc', 'clang'] },
  });
};
```

| API | declares |
|---|---|
| `g.suite(def)` | a suite: a command, how it reports, its architectures, cores, minutes, timeout, workspaces, inputs and expectations ("Suites" below) |
| `g.host(def)` | a host: its architecture, `ssh` (absent: this machine), root, env, cores, timing CPUs, quiet cores |
| `g.server(def)` | where gated runs: its host, the hosts it schedules on, those whose executors it starts over ssh, its directory and socket |
| `g.event(name, policy)` | how much an event (`test`, `checkpoint`, `pr`, `integrate`, `timing`, `sweep`, `campaign`) takes: rows of suite patterns × `own`/`reached`/`rest` × strength; its campaigns, budget, preemptibility |
| `g.campaign(def)` | a campaign: many items (`{prefix, count}`), run once per pull request whose change reaches its workspaces (Csmith) |
| `g.timing(def)` | the timing family: the command of a timed run (`{label}`, `{commit}`, `{args}`), where its results come back from |
| `g.proposal(def)` | a family the design wants and nothing runs yet (shown, never submitted) |
| `g.fetch(def)` | data a job fetches into its tree before it runs (the spec suite's), by a command of the repository |
| `g.inputRule(ws, globs)` | what a workspace's dependents read of it, beyond the default (everything but tests and documents) |
| `g.dataPins(fn)` | a provider of third-party data pins (name → sha256), called once the scripts have run |
| `g.onRequest(engines)` | engines whose suites run only when asked for (`--engines interp,rv32emu`) |
| `g.inert(dirs)` | directories no suite reads (`ttmp/`): a change there selects nothing; a suite running `refs.ts --inert DIR/` checks it |

Every named kind has `.replace(name, def => def)`, `.remove(name)` and `.get(name)`; declaring a name twice, replacing
or removing what nobody declared, an unknown key, a missing one, a workspace that does not exist, an event pattern that
names no suite and an event that could select every suite without `mayTakeEverything` are refused, the error naming
the file. `gate config` shows which file declared what.

This repository's configuration: `01-hosts.ts` (laptop, uu, bling, the server), `02-data.ts` (the pins, the spec
fetch, `ttmp/` inert), `10-` to `40-suites-*.ts` (one file per area), `50-campaigns.ts` (Csmith, the timed bench run,
two proposals), `60-inputs.ts` (input rules, the slow engines), `90-events.ts` (the event table), and `lib.ts`, the
helpers they share. `.gate.d/tsconfig.json` type-checks them (`test/config.test.ts` runs it).

### A worktree's own scripts: `.local` links

A branch that needs the gate configured differently (a suite of its own, a changed minimum, an engine it is working on)
keeps the scripts with its ticket and links them:

```sh
npm run gate -- link ttmp/2026/12/08/CTK-031--x/gate      # its NN-name.* files (a directory: its gate/ files)
#   .gate.d/45-sanitizer.local.ts -> ../ttmp/2026/12/08/CTK-031--x/gate/45-sanitizer.ts
npm run gate -- unlink                                     # all of them; or by name
```

The link is git-ignored (`.gate.d/*.local.*`); the file is committed with the ticket. Merging the branch brings the
ticket's files to main but not the link, so main's gate never loads them. A `.local` file takes its place in the
sequence by its number, enters every fingerprint (a request with an override never shares evidence with one without),
reaches the suites it touched (they count as changed), and is refused at `pr` and `integrate`: a pull request's gate is
the tracked configuration. `link` takes files inside the worktree only, and refuses a name already taken.

### The server never runs a script

The configuration runs on the client only. Each demand the client submits carries what its job needs, resolved: the
suite's definition, its declared inputs, its fetches, and where the gate is in the tree. The executor starts that
tree's own `<gate>/agent.ts --job`, and the job runs from the job file, never from a `.gate.d/`. `server up` writes the
configuration's hosts and server as `deploy.json` beside the deployed code; the server and executors read that. The
request names the configuration's files and hashes, and the server's log records them.

## Suites

A suite is data: a command (an argv array and a directory), how it reports, the architectures it is checked on, the
cores it keeps busy and its expected minutes, its timeout, the workspaces whose code it runs, the data it reads, and
its **expectations**: per record key, the minimum that must pass (by architecture where they differ). Raise a count
when a change makes more pass; a lower count is a regression to explain in the commit that lowers it.

| suite (this repository) | what | where |
|---|---|---|
| `test/<workspace>` | the workspace's own `npm test` (its type-check, then its tests in the checks modes its script runs): records `checks-off`, `checks-on` | x64; `test/apps/wasm` on arm64 too |
| `typecheck/<workspace>` | `npm run check` | x64 |
| `check/ticket-references` | `refs.ts --inert ttmp/`: no workspace's code names a path under ttmp/ | x64 |
| `spec/native`, `spec/native-checked`, `spec/rt-native` | the WebAssembly spec suites v1 and v2 compiled by the machine's own backend, plain, with bounds checks, and round-tripped through mid first | x64 and arm64 |
| `spec/interp`, `spec/rv32`, `spec/rv32-emu`, `spec/rt-interp`, `spec/rt-rv32-emu` | the same on the interpreter, through the RV32 legalization, on the RV32 emulator, and round-tripped; **on request** | x64 |
| `corpus/c-testsuite/<engine>`, `corpus/torture/<engine>` | c-testsuite and GCC's torture tests compiled by ctk-c; `native` by default, `interp` and `rv32emu` on request | x64 |
| `libc-test/<engine>` | wasi-libc's tests | x64 |
| `gb/cpu-test`, `gb/pie-test`, `gb/image-check` | apps/gb: the interpreter against the SM83 specification, the P4's PIE renderer emulated, each game's code image (needs the ROMs, `gb-roms` under `$CTK_THIRD_PARTY`) | x64 |
| `bench` | `tools/bench check`: every build of every kernel against clang's checksum | x64 and arm64 |
| `realworld/<project>/<engine>`, `realworld-rt/<project>/<engine>` | the real-world ladder (`apps/c/realworld`), one suite per manifest and engine; `native` by default, `interp` and `rv32emu` on request | x64 |

**Native only by default.** The user, 2026-12-07: "skip the rv32 emulator and interpreter unless explicitly
requested", then "native only by default". `g.onRequest(['interp', 'rv32emu'])` says so: those engines' suites run
only with `--engines interp,rv32emu` (or one of them). A plan says how many it left out. What that costs: the
interpreter is where C's facts are checked (undefined behaviour stops with a `UBError`), and the emulator runs RV32
code before it reaches the ESP32-P4. Ask for them when a change touches those.

## Items, records and verdicts

Every runner reports **per item**, under the job contract (CTK-029 §6.2; `apps/wasm/src/items.ts` implements it for
this repository's runners, `records.ts` reads it):

- **Input:** `GATED_ITEMS`, a file with one item name per line: the job runs those items only. Unset, it runs
  everything.
- **Output:** one JSON line per finished item appended to `GATED_RESULTS`, schema `ctk-records/2`:
  `{"schema":"ctk-records/2","item":"v1/address","key":"v1","outcome":"pass","ms":412,"passed":95,"failed":0,"skipped":1}`.
  `key` is the record key it counts toward; `outcome` is `pass`, `fail`, `timeout`, `error`, `not-run` or `skip`;
  `passed`/`failed`/`skipped` are given when an item has several (a spec script's assertions). Results come from that
  file, never from output: a job stopped midway keeps what it finished.
- **Listing:** a suite's `list` is its runner's `--list-items`, which prints the items, one per line, and runs nothing
  (`items.ts`). The server lists a request's suites on a host before it submits. A suite without one is a single item,
  run whole.

| runner (this repository) | items | example |
|---|---|---|
| spec (`apps/wasm/src/spec/main.ts`) | scripts, by suite | `v1/address` (key `v1`) |
| corpora (`apps/c/corpus`) | programs, by engine | `native/00040`, `interp/known-ub/loop-3b` |
| wasi-libc's tests (`apps/c/libc/test.ts`) | tests, by engine | `native/libc_test_functional_argv.wasm` |
| real-world harness (`apps/c/realworld`) | (project, program, run), by engine | `zlib/native/example/run` (key `zlib/native`) |
| bench check (`tools/bench`) | (build, kernel) | `ours/fib` (key `ours`) |
| package tests (`reporter.ts`) | none: `npm test` runs every file, one item | |
| type-checks, `gb/*` | none: one record `ok` from the exit status | |

A job's lines are summed per key into **records**, which the expectations are about. For `npm test` the lines come
from the `node:test` reporter `reporter.ts`. The gate never reads a count out of a log. A suite **fails**
(`verdict.ts`) when its job exits non-zero, is killed, times out or could not start; when it wrote no records; when an
expected key has no record or passed fewer than its minimum; when a key has a failure, unless the suite says why its
failures are allowed. Skips are reported, never counted as passes.

## Declared inputs (`inputs.ts`, `enforce.ts`)

Each suite declares what it reads (CTK-029 design §6.6):

```ts
{ name: 'realworld/zlib/native', workspaces: ['apps/c'], data: ['zlib-1.3.1'],
  inputs: { own: ['package.json', 'src/**', 'include/**', 'libc/**', 'native/**', 'realworld/*.ts', 'realworld/wasi/**', 'realworld/zlib/**'],
            tools: ['node', 'cc', 'clang'] } }
```

- `workspaces` with `inputs.own`: the paths it reads in its own workspaces (default: all of each);
- the workspaces those depend on (package.json, transitively), each by what its dependents read of it: by default
  everything but tests and documents (`LIB_DEFAULT`), plus the configuration's `g.inputRule`s (this repository: apps/c
  without `corpus/`, apps/wasm without its results and firmware);
- the root files (`package.json`, `package-lock.json`) and `inputs.paths`: other paths of the tree, globs from the root;
- `inputs.npm`: it runs through npm, which reads every workspace's package.json for the workspace list;
- `data` and `fetch`: third-party data, by the sha256 the configuration's `g.dataPins` gives;
- `inputs.tools` (default `node`): toolchains, by the host's versions;
- `inputs.unenforced`: why it cannot run in a copy of its inputs. Its selection then takes every change but the inert
  directories. None is marked today.

Globs: `*` within a path segment, `**` across segments, `!` takes paths away (the last pattern that decides wins), a
plain directory takes what is under it.

**The fingerprint** (`fingerprint`): sha256 over `ctk-inputs/4`, the git object id of each declared file of the tree,
how the suite runs (a hash of its definition: cwd, argv, lister, environment, report, jobs, timeout, engine, prefix;
not its expectations, nor which `.gate.d/` file declared it), the harness every job runs through (`HARNESS_FILES`: the
gate's job code where the gate is in the tree, and the reporter; a test keeps the list equal to the import closure of
`agent.ts` and `job.ts`), the jobs' environment on the hosts of the architecture, the worktree's `.local` files when it
has any, the workspace list (npm suites), the data's pins and the declared tools' versions; 16 hex digits. gated reuses
one tree's passes on another with an equal fingerprint, so everything that decides a job's outcome is in it. A part
that is not known (data without a pin, no toolchain given) adds a trailing `?`: such a fingerprint is not compared
across trees.

**Enforcement** (every suite's job; `job.ts` with `enforce` in its job file). Each job runs in a sparse copy of the
tree that holds only its declared files, with a `node_modules` of links, under `strace -ff --seccomp-bpf -e
trace=%file`; each failed call whose path is a file or directory of the whole tree, not declared, is a read outside its
inputs and fails the job by name, even when the job coped with the miss. Limits: a directory listing that returns
fewer entries goes unseen; third-party data and toolchains are not confined (they enter the fingerprint by pin and
version); strace does not nest, so the gate's own enforced test skips inside an enforced run.

## Hosts (this repository's `01-hosts.ts`)

| host | how | root | budget |
|---|---|---|---|
| `laptop` | this machine (`--here`) | `~/.cache/ctk-gate` | 4 cores (CPUs 0-3), no timing |
| `uu` | `manuel@uu.local`, `~/ctk-uu/env` sourced (tools/uu/README.md); gated's server | `~/ctk-uu` | 12 cores (CPUs 0-11 with 16-27); the timing CPUs |
| `bling` | `manuel@bling.local`, its executor started by the server over ssh | `~/ctk-arm64` | 4 cores (CPUs 0-3), shared: follows its load |

## Tests

`npm test` here: the units (records, verdicts, the reporter, root files, ticket references, globs and the
fingerprint, the tree hash), the configuration and its loader (`config.test.ts`), the scheduler's core and the
simulated cluster's scenarios, the server and executor with real processes (`remote.test.ts`, `server.test.ts`), the
planner on the pull requests of 2026-12-07 (`plan.test.ts`), the same plans before and after the move into `.gate.d/`
(`same-plans.test.ts`), the import scan (`selfcontained.test.ts`), and a toy repository end to end (`toy.test.ts`:
its own `.gate.d/`, two workspaces, a fake runner, the gate at `vendor/gate`; config, plan, `test --here`, link).

## History

The gate replaced `tools/uu/gates.sh`, `gates.expected` and `sync.sh` (CTK-016) and the ticket suite scripts, CTK-017.
Declared, enforced inputs replaced whole-workspace selection in CTK-029 phase 6. In phase 7 gated (once tools/gated)
merged into it, the old in-process driver (`--local quick|affected|full`, its slots, copies and cache) was removed, and
this repository's setup (suites.ts, hosts.ts, events.ts) moved into `.gate.d/`.
