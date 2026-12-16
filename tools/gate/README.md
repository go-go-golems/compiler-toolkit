# tools/gate: does this tree pass?

The gate (`@go-go-golems/ctk-gate`) decides what a tree must pass at a given moment, and runs it. It has three parts:

- **A planner.** It turns an *event* (`test` while iterating, `checkpoint` at a milestone, `pr` on a pull request's
  final tree, and a few more) and the tree's change into the checks that event requires.
- **gated, one scheduler** for every agent's requests, on a server with executors on the test machines. Identical
  work runs once, an agent's short test is not stuck behind a long run, a job counts the cores its suite was measured
  to use rather than those it declares (CTK-040), a suite with a range of workers grows into an idle machine and gives
  them back when work waits (CTK-041), and a timed benchmark gets a quiet machine while it measures, its workloads
  spread over the timing slots that are open (CTK-043).
- **Evidence that is safe to reuse.** Every check declares what it reads, every job runs in a copy of only those files
  under `strace`, and an item proven on the same inputs is not run again.

The gate knows nothing about the repository it tests. A repository describes itself (its suites, hosts, events,
campaigns, data) in numbered scripts in **`.gate.d/`** at its root, and the gate loads them. `test/selfcontained.test.ts`
checks that the gate's code imports nothing outside its package.

**How a configuration is composed** ([`docs/config-api.md` §1.1](docs/config-api.md#11-how-a-configuration-is-composed)):
a file's number is only precedence between definitions of the same name; shared code is imported by name
(`import { … } from '#gate/lib.ts'`, a subpath import of the repository's `package.json`), never by a relative path;
and adding to something never requires replacing it (`g.join('test', row)` adds a suite to an event from a file of any
number).

## Quick start

From anywhere in this repository (`-s` silences npm's own lines):

```sh
npm run -s gate -- config                  # the .gate.d/ files the gate loads, and what each declares
npm run -s gate -- plan checkpoint         # what a checkpoint of this worktree would run; nothing runs
npm run -s gate -- test --here             # run the test event on this machine, in-process, no server
npm run -s gate -- test                    # the same through gated on uu and bling (agents, while working)
npm run -s gate -- checkpoint              # at a milestone (agents)
npm run -s gate -- pr                      # a pull request's final tree (the coordinator)
npm run -s gate -- server up               # deploy and start gated on uu (once; `server down` stops it)
npm run -s gate -- dashboard               # watch it: gated's read-only dashboard, forwarded over ssh (docs/dashboard.md)
```

`config` and `plan` need nothing but the worktree:

```
$ npm run -s gate -- plan test --changed packages/mid/test/opt.test.ts
config: .gate.d/ 01-hosts.ts, 02-data.ts, 10-suites-packages.ts, 20-suites-wasm.ts, 30-suites-c.ts, 35-suites-bench.ts, 36-suites-realworld.ts, 40-suites-gb.ts, 50-campaigns.ts, 60-inputs.ts, 90-events.ts
plan test on tree 1f34e1e008a3 against origin/main: the checks of the workspaces it changed, at their quick variant: the package tests in both modes, and for a compiler change spec native and the bench checksums
  changed: packages/mid
  request 1: test worktree: 1 demands, 1 items, about 1 core-minutes; expected under a minute on idle hosts (configured times)
    why: the tests of the workspaces it changed, checks off and on
    required    test/packages/mid                       x64        1 item       18 s on 2  278fb7a80ad5c8ea?
```

`--here` runs the plan on this machine, every job enforced where `strace` works:

```
$ npm run -s gate -- test --here --changed packages/mid/test/opt.test.ts
…
here: laptop, 4 cores; every job enforced (strace)
…
PASS  test ctk-029/gated (r1) on tree dcf72d5a83ffd677 after 0:09: 1 items, 1 run, 0 shared, 0 already proven
pass  test/packages/mid @x64               laptop    checks-off 63, checks-on 63
```

The exit code is 0 when every request passed, 1 when one failed, 2 for a usage or configuration error.

**Who sends what.** Agents send `test` while working and `checkpoint` at milestones; those are the only events an
agent sends for a verdict. The coordinator sends `pr` on a pull request's final tree and `integrate` on a combined
branch; `sweep` and `campaign` come from a schedule or the user. A timed run is a measurement, not a verdict: an agent or
the coordinator sends one through `tools/bench/uu.sh` (a `timing` request) when the work needs speed numbers. Nothing
below `pr` selects every suite; the planner refuses a plan that would.

## The documentation

| document | what it is |
|---|---|
| [`docs/user-guide.md`](docs/user-guide.md) | the guide, to read first: what the gate is for and its model (`.gate.d/`, suites and records, events and the planner, declared inputs, evidence, the server), the working loop, writing suites, task-specific gate setups (seeded suites, campaigns, data), sharing the machines, `--here`, troubleshooting, a glossary |
| [`docs/cli.md`](docs/cli.md) | every command, option and exit code |
| [`docs/config-api.md`](docs/config-api.md) | every `g.*` function of a `.gate.d/` script and every field it takes, with types, defaults and checks |
| [`docs/scheduler.md`](docs/scheduler.md) | how gated decides: ranks, fair share, backfilling, preemption, charges by measured use, memory planning, CPU pressure, quiet timing, failures, evidence across trees; the simulation and its scenarios |
| [`docs/dashboard.md`](docs/dashboard.md) | the dashboard: a read-only page of what gated runs and why jobs wait |
| [`docs/db.md`](docs/db.md) | the job database: every request, job, wait, item and each job's CPU and memory, in SQLite (`gate db`) |

## This repository's configuration

`.gate.d/` holds eleven scripts and a helper:

| file | declares |
|---|---|
| `01-hosts.ts` | the hosts (laptop, uu, bling) and the server (on uu, starting bling's executor over ssh) |
| `02-data.ts` | the third-party data pins, the spec suite's data fetch, `ttmp/` excluded unless a family declares a matching input |
| `10-suites-packages.ts` | the type-checks and package tests (31 suites) |
| `20-suites-wasm.ts` | the WebAssembly spec suites |
| `30-suites-c.ts` | the C corpora and wasi-libc's tests |
| `35-suites-bench.ts` | the benchmarks' checksums |
| `36-suites-realworld.ts` | the real-world ladder (72 suites) |
| `37-suites-js-gc.ts` | apps/js's collector under stress (`stress/js-gc`), joined to `checkpoint` where a change reaches it |
| `40-suites-gb.ts` | the Game Boy checks |
| `50-campaigns.ts` | Csmith as a campaign, the timed run, two proposed families |
| `60-inputs.ts` | what dependents read of apps/c and apps/wasm; the on-request engines |
| `90-events.ts` | the event table |
| `lib.ts` | constants the scripts share (not loaded), imported as `#gate/lib.ts` (the root `package.json`'s `imports`) |

`.gate.d/tsconfig.json` type-checks them against the gate's types (`test/config.test.ts` runs it).

**The suites**, by family:

| suites | what | where |
|---|---|---|
| `test/<workspace>` | the workspace's tests as its `npm test` runs them, one item per file and checks mode (`node-tests.ts`), elastic in batches of one file: records `checks-off`, `checks-on` | x64; `test/apps/wasm` and `test/apps/js` on arm64 too |
| `typecheck/<workspace>` | `npm run check`, wherever the workspace's tests run too (they do not type-check) | x64 |
| `check/ticket-references` | no workspace's code names a path under `ttmp/` | x64 |
| `spec/native`, `spec/native-checked`, `spec/rt-native` | the WebAssembly spec suites v1 and v2 compiled by the machine's own backend: plain, with bounds checks, round-tripped through mid | x64 and arm64 |
| `spec/interp`, `spec/rv32`, `spec/rv32-emu`, `spec/rt-interp`, `spec/rt-rv32-emu` | the same on the interpreter, through RV32 legalization, on the RV32 emulator; **on request** | x64 |
| `corpus/c-testsuite/<engine>`, `corpus/torture/<engine>`, `libc-test/<engine>` | c-testsuite, GCC's torture tests and wasi-libc's tests compiled by ctk-c | x64 |
| `bench` | every build of every kernel against clang's checksum | x64 and arm64 |
| `realworld/<project>/<engine>`, `realworld-rt/<project>/<engine>` | the real-world ladder (`apps/c/realworld`), one suite per project and engine | x64 |
| `ladder/js` | apps/js's package ladder: pinned npm packages (ms … acorn, React's `renderToString`) captured under node 22 (fetched: `node-22.23.5`, `js-ladder`) and run on ign's interpreter against node's output; from `test` on, when a change reaches apps/js | x64 and arm64 |
| `gb/cpu-test`, `gb/pie-test`, `gb/image-check` | apps/gb: the interpreter against the SM83 specification, the P4's PIE renderer, each game's code image | x64 |

**Native only by default.** Suites on the `interp` and `rv32emu` engines run only when asked for: with `--engines
interp,rv32emu`, by exact name in `--suites`, or with `--also NAME`. The interpreter is where C's facts are checked (undefined behaviour stops with a `UBError`), and the
emulator runs RV32 code before it reaches the ESP32-P4: ask for them when a change touches those.

**The runners and their items.** A failure in the ledger names an item; this is what an item is for each runner:

| runner | item | example |
|---|---|---|
| spec (`apps/wasm/src/spec/main.ts`) | (suite, script) | `v1/address`, key `v1` |
| corpora (`apps/c/corpus`) | (engine, program) | `native/00040` |
| wasi-libc's tests | (engine, test) | `native/libc_test_functional_argv.wasm` |
| real-world harness (`apps/c/realworld`) | (project, engine, program, run) | `zlib/native/example/run`, key `zlib/native` |
| bench check (`tools/bench`) | (build, kernel) | `ours/fib`, key `ours` |
| the package ladder (`apps/js/ladder/ladder.ts`) | (rung) | `picomatch`, key `interp` |
| package tests (`node-tests.ts`, read from the workspace's `npm test` script) | (checks mode, test file) | `checks-on/test/opt.test.ts`, key `checks-on` |

### Hosts

| host | how | budget |
|---|---|---|
| `laptop` | this machine (`--here`) | 4 cores, no timing |
| `uu` | `manuel@uu` (Tailscale MagicDNS), `~/ctk-uu` (tools/uu/README.md); the server | 16 cores (CPUs 0-15 with 16-31); timing slots on CPUs 15 and 11 (firm) and 7 (elastic: only while the gate needs nothing), each holding its L3 group's 4 cores while an item measures there (CTK-042, CTK-043) |
| `bling` | `manuel@bling.local`, `~/ctk-arm64`; its executor started by the server over ssh | 10 cores (its Cortex-A725, CPUs 0-4 and 10-14; the X925, 5-9 and 15-19, are other work's and timing's, CPU 7), shared: follows its load |

The gate client uses the Tailscale name `uu` for SSH and rsync, including when tethered.
Connect to the tailnet with MagicDNS enabled and run `tailscale ping uu`. On a new client,
run `ssh manuel@uu hostname` and verify the host key against a trusted fingerprint before accepting it.
SSH tracks `uu` and the LAN name `uu.local` separately. If you already trust the LAN name,
`ssh -o HostKeyAlias=uu.local manuel@uu hostname` checks the Tailscale destination against that key.
The gate uses batch mode, so verify `ssh -o BatchMode=yes manuel@uu hostname` prints `uu`,
then run `npm run gate -- hosts` from the repository root. The server still reaches `bling.local`
over its own LAN connection.

## Requirements and tests

Node 22.18 or later runs the TypeScript directly; the gate has no runtime dependencies. `strace` is needed for enforced
jobs (on the laptop, uu and bling). gated's server and executors use `ssh`, `rsync`, `setsid` and `taskset`.

`npm test` here runs the type-check and the tests: the records, verdicts and reporter; root files, ticket references,
globs and fingerprints; the configuration and its loader; the scheduler's core and the simulated cluster's 28 scenarios;
the server and executor with real processes; charges, memory planning, CPU pressure and quiet timing by phase
(`test/overcommit.test.ts`); elastic jobs' grants and the batches that follow them (`test/elastic.test.ts`); the planner
on recorded pull requests' changes, by its rules (`test/plan.test.ts`); the plans of `.gate.d/` against the recorded
ones (`test/plans.test.ts`); the workspace test runner (`test/node-tests.test.ts`); the import scan; and a toy
repository end to end (`test/toy.test.ts`). `npm run scenarios` prints the scenarios; `npm run report` writes them to
`out/SCENARIOS.md`.

**The recorded plans** (`test/fixtures/plans.json`) are what `.gate.d/` plans for 19 fixed changes (the pull requests of
2026-12-07, phase 6's single files) at every event, and every family's definition and inputs. `npm run -w tools/gate
plans:update` rewrites the file from the current `.gate.d/`; `test/plans.test.ts` fails on any difference, printing
the demands added and removed per case and event, and the command. A change that changes what is planned commits the
rewritten file with it, so the review sees the plans' diff. **A merge conflict in `plans.json` is resolved by taking
either side and running `npm run -w tools/gate plans:update`** on the merged tree (CTK-JS-010).
