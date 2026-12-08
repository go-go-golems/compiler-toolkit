# tools/gate: does this tree pass?

One command answers it, from any worktree, on the laptop, on uu.local (x86-64) and on bling (AArch64):

```sh
npm run gate                      # quick: on the laptop, what a change reaches (type-checks) and the tests of what it changed;
                                  # seconds for a change in one app, minutes when it reaches apps/c (its tests: about 4)
npm run gate -- affected          # the suites a change reaches, on their hosts (uu for x86-64, bling for AArch64)
npm run gate -- full              # every suite on every host: what a pull request needs
npm run gate -- full --md -       # … and a Markdown block for the diary or the pull request
npm run gate -- full --engines interp,rv32emu  # the interpreter and the RV32 emulator too (only when asked for)
npm run gate -- full --hosts uu --suites spec  # some suites, on some hosts
npm run gate -- full --dry-run    # what would run where
npm run gate -- plan checkpoint   # what an event requires of this tree, by events.ts (tools/gated's planner); runs nothing
```

It prints a line per suite as it goes, then a summary and every failure, writes the run record to
`tools/gate/out/runs/<id>.json` (the logs and records of each host beside it, in `<id>/<host>/`), and exits 0 only
when every selected suite ran and passed. The options are at the top of `gate.ts`.

## What it checks: suites (`suites.ts`)

A suite is data: a command (an argv array and a directory), how it reports, the architectures it is checked on, the
cores it keeps busy and its expected minutes, its timeout, the workspaces whose code it runs, the data it reads, and
its **expectations**: per record key, the minimum that must pass (by architecture where they differ). These are what
`tools/uu/gates.expected` held before the gate replaced it. Raise a count when a change makes more pass; a lower count is a regression to explain
in the commit that lowers it.

| suite | what | where |
|---|---|---|
| `test/<workspace>` | the workspace's own `npm test` (its type-check, then its tests in the checks modes its script runs): records `checks-off`, `checks-on` | x64; `test/apps/wasm` on arm64 too |
| `typecheck/<workspace>` | `npm run check` (the quick tier only) | x64 |
| `spec/native`, `spec/native-checked`, `spec/rt-native` | the WebAssembly spec suites v1 and v2 compiled by the machine's own backend, plain, with bounds checks, and round-tripped through mid first | x64 and arm64 |
| `spec/interp`, `spec/rv32`, `spec/rv32-emu`, `spec/rt-interp`, `spec/rt-rv32-emu` | the same on the interpreter, through the RV32 legalization (on the interpreter), on the RV32 emulator, and round-tripped; **on request** | x64 |
| `corpus/c-testsuite/<engine>`, `corpus/torture/<engine>` | c-testsuite and GCC's torture tests compiled by ctk-c (`apps/c/corpus`); `native` by default, `interp` and `rv32emu` on request | x64 |
| `gb/cpu-test`, `gb/pie-test`, `gb/image-check` | apps/gb: the interpreter against the SM83 specification, the P4's PIE renderer emulated, and each game's code image placed by the C loader against direct encoding (needs the ROMs, `gb-roms` under `$CTK_THIRD_PARTY`) | x64 |
| `bench` | `tools/bench check`: every build of every kernel against clang's checksum | x64 and arm64 |
| `realworld/<project>/<engine>`, `realworld-rt/<project>/<engine>` | the real-world ladder (`apps/c/realworld`), one suite per project's manifest and engine, the native one with the reference build; `realworld-rt`: the programs emitted as Wasm (the structurizer) and run from that; `native` by default (about 3 minutes for the ladder), `interp` and `rv32emu` on request (35) | x64 |

**Native only by default.** The user, 2026-12-07: "skip the rv32 emulator and interpreter unless explicitly
requested", then "native only by default". A suite's `engine` decides: native suites run in their tiers; the
interpreter's and the RV32 emulator's only with `--engines interp,rv32emu` (or one of them), or when `--suites` names
one exactly. A run says how many it left out. What that costs: the interpreter is where C's facts are checked (a
program with undefined behaviour stops with a `UBError`; torture's `KNOWN_UB` list is checked there), and the
emulator runs RV32 code before it reaches the ESP32-P4. Ask for them when a change touches those: mid's facts or
interpreter, RV32 lowering, or a release.

## Items, records and verdicts

Every runner reports **per item**, under the job contract gated uses too (CTK-029 §6.2; `apps/wasm/src/items.ts`
implements it for the runners, `records.ts` reads it):

- **Input:** `GATED_ITEMS`, a file with one item name per line: the job runs those items only. Unset (as the gate
  runs them), it runs everything.
- **Output:** one JSON line per finished item appended to `GATED_RESULTS`, schema `ctk-records/2`:
  `{"schema":"ctk-records/2","item":"v1/address","key":"v1","outcome":"pass","ms":412,"passed":95,"failed":0,"skipped":1}`.
  `key` is the record key it counts toward; `outcome` is `pass`, `fail`, `timeout`, `error`, `not-run` or `skip` (the
  item does not apply here); `passed`/`failed`/`skipped` are given when an item has several (a spec script's
  assertions), else the outcome's (pass 1 passed; fail, timeout, error 1 failed; skip 1 skipped; not-run nothing);
  `error` has a failure's first lines. Results come from that file, never from output: a job stopped midway keeps
  what it finished, and a line cut short by the stop is left out.
- **Listing:** a suite's `list` (`suites.ts`) is its runner's `--list-items`, which prints the items, one per line, and
  runs nothing; `items.ts` runs it (`listItems(suite)`, or `node tools/gate/items.ts SUITE…`). A suite without one is a
  single item, run whole.

| runner | items | example |
|---|---|---|
| spec (`apps/wasm/src/spec/main.ts`) | scripts, by suite | `v1/address` (key `v1`) |
| corpora (`apps/c/corpus`) | programs, by engine; torture's known-UB entries too | `native/00040`, `interp/known-ub/loop-3b` |
| wasi-libc's tests (`apps/c/libc/test.ts`) | tests, by engine | `native/libc_test_functional_argv.wasm` |
| real-world harness (`apps/c/realworld`) | (project, program, run), by engine, `ref` included | `zlib/native/example/run` (key `zlib/native`) |
| bench check (`tools/bench`) | (build, kernel) | `ours/fib` (key `ours`) |
| package tests (`reporter.ts`) | test files, by checks mode; **no lister**: `npm test` runs them all | `checks-on/test/opt.test.ts` |
| type-checks, `gb/*` | none: one record `ok` from the exit status | |

The gate sums a job's lines per key into **records** (`{ key, passed, failed, skipped, detail }`, the detail naming
the items that did not pass), which its expectations are about. For `npm test` the lines come from the `node:test`
reporter `reporter.ts`, which the gate adds through `NODE_OPTIONS`. The gate never reads a count out of a log.

A suite on a host **fails** (`verdict.ts`) when its job exits non-zero, is killed or times out, or could not start;
when it wrote no records (it crashed, or its data was missing), whatever its exit status; when an expected key has no
record; when a key passed fewer than its minimum; when a key has a failure, unless the suite says why its failures
are allowed (a corpus has programs ctk-c refuses: there the minimum is the gate). Skips are reported with the counts,
never counted as passes.

## How a run works

1. **Selection** (`select.ts`): the tier's suites, each on the host of each of its architectures (`hosts.ts`).
   *quick* and *affected* compare the tree with `--base` (default `origin/main`, from the merge base), untracked files
   included. A changed file reaches the suites that declare it as an input (inputs.ts; "Declared inputs" below). A
   file in a ticket folder (`ttmp/`) reaches nothing: no suite may read one (`check/ticket-references`, refs.ts). The
   root files are read by `roots.ts`: a root `package.json` change reaches the workspaces whose resolved dependencies
   changed (everything when its scripts, overrides or engines did), a `package-lock.json` change the workspaces whose
   installed packages changed, a `.gitignore` change the files whose ignore status changed. `full` runs everything,
   and a pull request is gated on `full`.
2. **The copy** (remote hosts): exactly the tree's files (`git ls-files`, tracked and untracked, not ignored) into a
   directory of the run's own, `<root>/gate-<run>/tree`, by rsync. The laptop runs in the worktree itself.
3. **The agent** (`agent.ts`): the driver starts `node tools/gate/agent.ts` in the tree (over ssh: one constant
   command; the only data is the plan, one JSON line on stdin) and reads its events, JSON lines on stdout. When stdin
   ends (the driver stopped or lost the connection), the agent stops every job and exits.
4. **The cache** (`cache.ts`): a suite that passed on the same tree (its git tree hash with every uncommitted and
   untracked file), the same suite definition and the same toolchain (node, npm, cc, clang, gcc) on that host is
   reported as cached, not run. `--no-cache` runs it all the same.
5. **The queue and the cores** (`lock.ts`): a host has slots, one per gate run it allows at once; the agent takes a
   free one (flock: released when the agent exits, however it exits) or waits and says who holds them. A host also
   has cores, each the CPU list of its hardware threads; their number is the budget. The agent keeps to them, and each
   job runs pinned (`taskset`) to as many whole cores as it is wide, its own while it runs: a job's helper threads (GC,
   the C compiler, node:test's workers, whose number follows the job's CPUs) stay on its own cores, and an agent never
   keeps more than its budget busy. On uu: 12 cores (0-11, each with its SMT sibling 16-27; 12-15/28-31 stay reserved
   for timing) and two slots, the second run's jobs starting on the other half of the cores; bling: 4 cores, one
   slot; the laptop: 4, one slot. A gate run inside another's job (the gate's own tests) shares that job's cores.
6. **Preparation**: `node_modules` (in a copy: `npm ci`, whose result the host keeps per lockfile hash, platform and
   node version, so the next run copies it; in place: checked against `package-lock.json`), the spec suite's data
   (`apps/wasm/src/spec/data.ts`: the pinned archive by its sha256, the extraction's file counts), and each suite's
   data directories under `$CTK_THIRD_PARTY`. A failed step fails the jobs that need it, with its message.
7. **The jobs** (`schedule.ts`, `proc.ts`): packed into the host's budget, longest first; a later job starts early
   only when it cannot delay the first waiting one (EASY backfilling). Each runs in a process group of its own with
   its timeout (killed as a group: SIGTERM, then SIGKILL), its output in `logs/`, its item lines in `records/`, its
   temporary files in the run's `tmp/`.
8. **The end**: the copy, `work/` and `tmp/` are removed (`--keep` keeps them); logs and records come back to
   `tools/gate/out/runs/<id>/<host>/`; run directories older than 3 days are removed from the host.
9. **A lost agent** (`reap.ts`): when the driver goes away (it stopped or crashed, or the connection dropped), the
   agent's input ends: it stops its jobs and removes its copy. Only an agent killed outright (SIGKILL, the OOM killer)
   cannot, so every agent registers in `<root>/gate-agents/<run>.json` (its pid, its directories, the process group of
   every child), and every agent that starts on the host reaps the entries of agents that are gone: the processes of
   their groups still running in their directories are killed, their copies removed. A driver that loses an agent says
   so (`uu lost: the connection dropped (ssh exit 255) before the run ended; …`) and asks the host, through the same
   agent command, what it left: nothing, or what it reaped now, or that the agent still runs and will clean up.

## Declared inputs (`inputs.ts`, `enforce.ts`)

Each suite declares what it reads (CTK-029 design §6.6), in `suites.ts`:

```ts
{ name: 'realworld/zlib/native', workspaces: ['apps/c'], data: ['zlib-1.3.1'],
  inputs: { own: ['package.json', 'src/**', 'include/**', 'libc/**', 'native/**', 'realworld/*.ts', 'realworld/wasi/**', 'realworld/zlib/**'],
            tools: ['node', 'cc', 'clang'] } }
```

- `workspaces` with `inputs.own`: the paths it reads in its own workspaces (default: all of each);
- the workspaces those depend on (package.json, transitively), each by what its dependents read of it (`LIB`: by
  default everything but tests and documents; apps/c without `corpus/`, apps/wasm without its results and firmware);
- the root files (`package.json`, `package-lock.json`) and `inputs.paths`: other paths of the tree, globs from the root;
- `inputs.npm`: it runs through npm, which reads every workspace's package.json for the workspace list. Those files are
  in its copy; the input is the list (each workspace's directory and name), which `roots.ts` rule 4 says changed;
- `data` and `specData`: third-party data, by the sha256 its manifest pins (`dataPins`);
- `inputs.tools` (default `node`): toolchains, by the host's versions;
- `inputs.unenforced`: why it cannot run in a copy of its inputs. Its selection then takes every change but `ttmp/`.
  None is marked today.

Globs: `*` within a path segment, `**` across segments, `!` takes paths away (the last pattern that decides wins), a
plain directory takes what is under it.

**The fingerprint** (`fingerprint`, the one function the gate and gated's catalogue use): sha256 over `ctk-inputs/3`,
the git object id of each declared file of the tree, how the suite runs (a hash of its definition in `suites.ts`: cwd,
argv, lister, environment, report, jobs, timeout, engine; not its expectations, which judge the records afterwards),
the harness every job runs through (`HARNESS_FILES`: the git ids of the tools/gate files a job imports, the reporter and
`hosts.ts`; a test keeps the list equal to the import closure of `agent.ts` and `job.ts`), the
workspace list (npm suites), the data's pins and the declared tools' versions on the host; 16 hex digits. gated reuses
one tree's passes on another with an equal fingerprint, so everything that decides a job's outcome is in it. A part that is not known (data without a pin: the c-testsuite and torture
checkouts, gb-roms; no toolchain given) adds a trailing `?`: such a fingerprint is not compared across trees.

**Enforcement** (`--enforce`, `plan.enforce`; gated: every suite's job, `job.ts` with `enforce` in its job file). Each job runs in a sparse copy of the tree that holds only its declared
files (on the laptop under `~/.cache/ctk-gate/enforce/<run>/<suite>`, outside every tree; on a copy host beside the
copy), with a `node_modules` of links: packages by their real paths, workspace links as npm made them (relative), so a
workspace the suite does not declare is not there either. The job runs under `strace -ff --seccomp-bpf -e trace=%file`;
afterwards each failed call (ENOENT, ENOTDIR) whose path is a file or directory of the whole tree, not declared, is a
read outside its inputs and fails the job by name, even when the job coped with the miss:

```
failures:
  realworld/doom/native on laptop: read outside its inputs: apps/c/realworld/wasi/missing.c (declare them in suites.ts, inputs; README.md "Declared inputs")
```

The log's first lines say how many of the tree's files the job had (`#gate enforced: …`). Limits: a directory listing
that returns fewer entries is not a failed call, so it goes unseen; third-party data and toolchains are not confined
(they enter the fingerprint by pin and version); strace does not nest, so the gate's own enforced-run test skips inside
an enforced run. `npm run gate -- full --enforce --no-cache` is the check that every suite runs in enforced form.

## Hosts (`hosts.ts`)

| host | how | root | budget |
|---|---|---|---|
| `laptop` | this machine, in the worktree | `~/.cache/ctk-gate` (locks) | 4 cores (CPUs 0-3), one slot, no timing |
| `uu` | `manuel@uu.local`, `~/ctk-uu/env` sourced (tools/uu/README.md) | `~/ctk-uu` | 12 cores (CPUs 0-11 with 16-27), two slots |
| `bling` | `manuel@bling.local` | `~/ctk-arm64` | 4 cores (CPUs 0-3), one slot |

The corpora are read from `$CTK_THIRD_PARTY` on the host (`~/ctk-uu/_third_party` on uu); a missing corpus fails its
suites before they start, naming the path.

## Tests

`npm test` here: the unit tests (records, verdicts, the reporter's counting, packing, affected selection, the tree
hash and the cache key, root files, ticket references, declarations, globs and the fingerprint, an enforced run), fault injection with fake runners (`test/fixtures/fake-runner.ts`: a runner that dies, one
that writes nothing or garbage, a failing test, a count below expectation, a timeout whose grandchild must die,
missing data, missing spec data, missing `node_modules`, an unreachable host, the driver going away, an agent killed
outright whose orphans must be reaped, a plan the agent cannot use; each must fail with a clear message) and one
end-to-end quick run on this repository. `ttmp/2026/12/06/CTK-017--*/scripts/04-fault-demo.ts` prints these faults as
the gate reports them.

## History

The gate replaced `tools/uu/gates.sh`, `gates.expected` and `sync.sh` (CTK-016) and the ticket suite scripts
(CTK-012's `05-suite.sh`, CTK-015's `06-a64-suite.sh`), CTK-017. Its design: `ttmp/2026/12/06/CTK-017--*/design-doc/`.
Declared, enforced inputs replaced whole-workspace selection and ticket readers in CTK-029 (phase 6).
