# The configuration API: `.gate.d/` scripts

This is the reference for what a repository's `.gate.d/` scripts may declare. The user guide
([`user-guide.md`](user-guide.md)) explains when and why to declare each thing; this page lists every function, every
field, its type, whether it is required, its default, and what the checks refuse.

The field tables are generated from the code: types and doc comments from `tools/gate/types.ts`, and whether a field
is required from the `KEYS` table of `tools/gate/config.ts`, by
`ttmp/2026/12/07/CTK-029--*/scripts/08-config-api-fields.ts --write tools/gate/docs/config-api.md`. Edit the doc
comments in `types.ts`, not the tables. The prose around them is written by hand.

## 1. A script

A script is a file directly in `.gate.d/` named `NN-name.EXT` or `NN-name.local.EXT`: `NN` is one or more digits,
`EXT` is `js`, `ts`, `mjs` or `mts`. Its default export is a function that receives a `GateConfig` and declares
through it. The function may be `async`.

```ts
// .gate.d/10-suites.ts
import type { GateConfig } from '@go-go-golems/ctk-gate';

export default (g: GateConfig) => {
  g.suite({ name: 'test/a', what: "a's runner", cwd: 'a', argv: ['node', 'run.mjs'], report: 'records',
            arch: ['x64'], jobs: 1, minutes: 0.05, timeout: 2, workspaces: ['a'], expect: { k: { min: 3 } }, tiers: ['full'] });
};
```

- **Order.** Files load by `NN` compared as a number (`2-x` before `10-y`), a tie broken by the rest of the name.
  Shared and `.local` files form one sequence. A later file sees what earlier ones declared and may replace or remove
  it. That is all a number means (§1.1).
- **Types.** The `import type` line is erased when Node strips the types, so it needs no installed package at run
  time (the toy repository of the user guide has none). To type-check the scripts, `@go-go-golems/ctk-gate` must
  resolve: in this repository it is a workspace, linked in `node_modules`, and `.gate.d/tsconfig.json` extends the
  gate's own `tsconfig.json` (`test/config.test.ts` runs `tsc -p .gate.d/tsconfig.json`).
- **Module kind.** A `.ts` file is an ES module when the nearest `package.json` says `"type": "module"`. In a
  CommonJS repository, name the files `.mts` (or `.mjs`).
- **What else may be in `.gate.d/`.** A helper the scripts import (`lib.ts`), a README, a `tsconfig.json`. They are
  not loaded, and `gate config` lists them as `not loaded`. Subdirectories are not read.
- **Errors.** Every check below throws a `ConfigError` whose message starts with the file being loaded. The command
  prints it as one line, `gate: <file>: …`, and exits 2.

### 1.1 How a configuration is composed

A configuration is many small files, some shared (`.gate.d/`), some a worktree's own (a ticket's `gate/` folder,
linked as `.local`). Three principles keep them composable; every change to the API keeps them.

1. **A file's number is only precedence between definitions of the same name.** A `replace` or `remove` sees what
   earlier files declared, and of two the later wins: a ticket's `.local` file numbered above a shared one overrides it
   that way. Nothing else depends on a number.
2. **Shared code is imported by name**, never by a path relative to where a file happens to live. The repository's
   root `package.json` declares a subpath import, and every script uses it:

   ```json
   "imports": { "#gate/*": "./.gate.d/*" }
   ```

   ```ts
   import { ALL, at, NODE } from '#gate/lib.ts';   // in .gate.d/10-suites.ts and in ttmp/…/CTK-123/gate/45-mine.ts alike
   ```

   Node resolves `#gate/…` from the importing file's real path, and a `.local` link is loaded by its target's real
   path, so the line works in a ticket's folder too (a relative `./lib.ts` there would look in the ticket's folder). The
   mapping is the repository's, not the gate's; `#gate/` is the name this repository and these docs use. An import
   that fails says what to do: a `.local` file's relative import names the folder it resolved in and suggests
   `#gate/…`; a `#gate/…` import in a repository without the entry names the entry to add.
3. **Adding to something never requires replacing it.** A suite joins an event with `g.join(event, row)` (§6), from a
   file of any number: joins are collected while the files load and appended to the event's own rows after the last
   file. `g.event.replace` is for changing an event itself.

So a ticket's script needs no particular number unless it overrides a shared definition:

```ts
// ttmp/2026/12/08/CTK-123--…/gate/45-eh.ts, linked as .gate.d/45-eh.local.ts
import type { GateConfig } from '@go-go-golems/ctk-gate';
import { at, NODE } from '#gate/lib.ts';

export default (g: GateConfig) => {
  g.suite({ name: 'spec/eh', … });
  g.join('test', { suites: ['spec/eh'], when: 'reached', strength: 'required', why: 'the EH spec suites (CTK-123)' });
};
```

### `GateConfig`

| member | type | what it is |
|---|---|---|
| `root` | `string` (read-only) | the repository's root, where `.gate.d/` is |
| `file` | `string` (read-only) | the name of the file being loaded |
| `suite`, `host`, `campaign`, `timing`, `proposal`, `fetch` | `Declare<T>` | named declarations (§2) |
| `event` | like `Declare<EventPolicy>`, keyed by event name | the event table (§6) |
| `join(event, take)` | `void` | add a row to an event from a file of any number (§6) |
| `inputRule(workspace, globs)` | `void` | what dependents read of a workspace (§8.1) |
| `dataPins(provider)` | `void` | third-party data pins (§8.2) |
| `onRequest(engines)` | `void` | engines whose suites run only when asked for (§8.3) |
| `inert(paths)` | `void` | directories excluded by default (§8.4) |
| `server(def)` | `void` | where gated runs (§5) |

## 2. Named declarations and overrides: `Declare<T>`

`g.suite`, `g.host`, `g.campaign`, `g.timing`, `g.proposal` and `g.fetch` share one shape:

```ts
interface Declare<T> {
  (def: T): void;                                   // declare a new name
  replace(name: string, fn: (def: T) => T): void;   // change one declared earlier
  remove(name: string): void;                       // take it away
  get(name: string): T | undefined;                 // read what is declared so far (a copy)
}
```

A later file builds on an earlier one by name:

```ts
// a branch's override: test/b gets a longer timeout
export default (g: GateConfig) => {
  g.suite.replace('test/b', s => ({ ...s, timeout: 10 }));
};
```

What is refused, with the messages the toy repository of the user guide printed:

| mistake | message |
|---|---|
| declaring a name twice | `20-bad.ts: suite test/a: declared already (in 10-suites.ts); a later file changes it with suite.replace` |
| replacing or removing a name nobody declared | `20-bad.ts: suite test/c: remove of a suite nobody declared` |
| renaming in `replace` | `20-bad.ts: suite test/a: replace may not rename it (to test/c)` |
| a key the type does not have | ``20-bad.ts: suite test/a: unknown key `timout` (name, what, cwd, argv, …)`` |
| a required key missing | `` …: `cwd` is required `` (the first missing one) |

`replace` runs the same checks as a new declaration on the result. Values are copied in and out
(`structuredClone`), so changing an object after declaring it changes nothing. `gate config` shows which file last
declared or touched each name.

## 3. `g.suite(def)`: a suite

A suite is one command the gate runs on a tree: its argv, how it reports, where it runs, and what it must pass.

<!-- fields:suite -->
| field | type | required | what it is |
|---|---|:-:|---|
| `name` | `string` | yes | e.g. `spec/native`, `test/apps/c`, `corpus/torture/interp` |
| `what` | `string` | yes | what it checks, one line |
| `prefix` | `string` |  | records are keyed `<prefix>/<runner key>` (default: the name) |
| `cwd` | `string` | yes | relative to the repository |
| `argv` | `string[]` | yes | argv; `{work}` (a fresh directory of the job's own), `{thirdParty}` and `{jobs}` are replaced |
| `list` | `string[]` |  | the argv that prints its items, one per line, and runs nothing (its runner's `--list-items`; the same placeholders, in `cwd`): what GATED_ITEMS may name (items.ts, listItems). Absent: the suite is one item, run whole. |
| `env` | `Record<string, string>` |  |  |
| `report` | `Report` | yes |  |
| `arch` | `Arch[]` | yes | the architectures it is checked on; each maps to one host of the run |
| `jobs` | `number` | yes | the cores a job of it is given, and its runner's parallelism (`{jobs}` in `argv`). The scheduler counts what the suite was measured to use, its charge (`scheduler.md`; CTK-040), and a job may run on every gate CPU of a host that is not shared: take parallelism from `{jobs}`, not from the CPU count. With `upTo`, the least it is granted |
| `upTo` | `number` |  | elastic (CTK-041): the most workers a job may be granted when its host has room nobody waits for (at least `jobs`). Without `batch` the grant is fixed at the job's start and is its `{jobs}`; it is granted extras only when its family was measured, and at most half of what is spare beside its least. With `batch` the grant changes while it runs. Whatever `upTo` says, a grant is at most the cores the host may use now (less what timed runs hold) and the batches the job's items make (CTK-JS-010), and a batched job runs at most as many batches at once as the CPUs it was given (its host's gate CPUs: jobs float on every host since CTK-044): set `upTo` to the largest host's cores for "as many as are free". With `batch: 1` the server starts the items longest first, by their measured times |
| `batch` | `number` |  | elastic while running (CTK-041; needs `upTo`, a lister and `report: 'records'`): the job's items run in runner processes of at most this many, each with GATED_ITEMS naming its items, a results file and a `{work}` of its own, and `{jobs}` 1; as many at once as the job's grant. The runner must run exactly GATED_ITEMS, write only into `{work}` (or a temporary directory of its own), and be safe beside another process of itself. Pick it from the runner's start-up cost: a batch should spend most of its time on items |
| `minutes` | `number` | yes | expected wall time on uu, for the packing order |
| `timeout` | `number` | yes | killed (its process group) after this long |
| `workspaces` | `string[]` | yes | the workspaces (directories) whose code it runs: its inputs are these and what they depend on (inputs.ts) |
| `inputs` | `InputDecl` |  | what it reads beyond its workspaces' defaults, checked by an enforced run (inputs.ts) |
| `data` | `string[]` |  | paths under the host's third-party directory it reads that must be there already: only a host that has them runs it, and with none the demand fails at submission |
| `fetch` | `string[]` |  | data its job fetches before it runs, by name (`g.fetch`: a command of the repository, e.g. the spec suite's pinned archive), on whichever host runs the job: no host needs it beforehand; each name is also a data pin of its fingerprint |
| `expect` | `Record<string, Expectation>` | yes | by runner key (a record's `key`, which the runner chooses: not a script's or a test's name); a key with no record fails, naming the keys the records have (`no record with key "tag" (expected at least 6 passed); the records have keys: eh`), and so does a passed count below `min` |
| `failuresAllowed` | `string` |  | why the records' failures are allowed (a corpus has programs ctk-c refuses): then `min` is the gate |
| `tiers` | `Tier[]` | yes |  |
| `memoryHeavy` | `string` |  | why it uses much memory: gated admits no such job on a host while a timed run holds it (CTK-029 design §6.4) |
| `optIn` | `boolean` |  | only when named: its exact name in `--suites` (the planner takes it then; `--engines` does not): too slow for every full run |
| `engine` | `string` |  | the engine it runs programs on (`interp`, `native`, `rv32emu`): the interpreter's and the RV32 emulator's run only when asked for (`--engines`, or the suite's exact name in `--suites`); native only by default (`g.onRequest`) |
<!-- /fields:suite -->

**The fields the table leaves terse:**

- **`report`** is how the gate gets the suite's results:
  - `'records'`: the runner appends one `ctk-records/2` line per item to the file `GATED_RESULTS` names (the user
    guide, §3);
  - `'node-test'`: a `node --test` command run whole (`stress/js-gc`), with the gate's `node:test` reporter
    (`reporter.ts`) injected through `NODE_OPTIONS`, which writes one line per test file and checks mode (record keys
    `checks-off`, `checks-on`). A workspace's tests are `'records'` through `node-tests.ts` instead, one item per file
    and mode, so that they can be elastic (CTK-JS-010);
  - `'exit'`: no records of its own; one record `ok` from the exit status (a type-check).
- **`timeout`** and **`minutes`** are in minutes. `minutes` is an estimate for ordering and budgets; `timeout` stops
  the job's process group.
- **`tiers`** is a list of `'quick' | 'affected' | 'full'`. An event with `tier: 'full'` takes only suites whose
  `tiers` include `full`; `quick` and `affected` are kept from the old driver and no event of this repository uses
  them.
- **`env`** is added to the job's environment.
- **Placeholders in `argv` and `list`:** `{work}` (a fresh directory of the job's own), `{thirdParty}` (the host's
  third-party directory, `$CTK_THIRD_PARTY`), `{jobs}` (the suite's `jobs`).
- **`engine` and `optIn`: asking for a suite that runs only on request.** A suite on an engine listed in
  `g.onRequest` runs with `--engines ENGINE`, or when `--suites` names it exactly. An `optIn` suite runs only when
  `--suites` names it exactly (with or without an `engine`). A prefix or a glob in `--suites` never asks for one: it
  only filters the plan. `plan` says how to ask for what it left out.

**Defaults:** `prefix` is the name; `list` absent makes the suite one item, run whole; `inputs` absent means all of
each workspace in `workspaces` and the defaults of §4; `inputs.tools` absent means `['node']`.

**What the checks refuse** (`checkSuite`, and the cross-file checks of §9):

- `report` other than the three values: `suite test/a: report is records, node-test or exit`;
- `arch` other than `x64` and `arm64`;
- `jobs` below 1: `suite test/a, jobs: a number of at least 1`; `minutes` or `timeout` below 0;
- `argv`, `list`, `workspaces` that are not lists of strings;
- a `data` path that is absolute or contains `..`: `suite test/a: data ../etc is not a path under the third-party directory`;
- no inputs at all (empty `workspaces`, no `inputs.paths`, no `inputs.unenforced`):
  `suite test/a: no inputs (no workspaces, no inputs.paths): declare what it reads, or inputs.unenforced with why it cannot be`;
- an expectation whose minimum is not a positive number: `suite test/a: expect.k: a positive minimum`;
- after every script ran: a workspace that is not one (`suite test/a: c is not a workspace (a, b)`), and a `fetch`
  that no `g.fetch` declared (`suite test/a: no fetch spec (g.fetch)`).

### `Expectation`

<!-- fields:expectation -->
| field | type | required | what it is |
|---|---|:-:|---|
| `min` | `number \| Partial<Record<Arch, number>>` | yes | at least this many passed; by architecture where they differ |
<!-- /fields:expectation -->

A suite fails when its job exits non-zero, is killed, times out or cannot start; when it wrote no records; when an
expected key has no record or passed fewer than `min`; and when a key has a failure, unless `failuresAllowed` says why
failures are allowed, in which case `min` alone decides. Skips are reported and never count as passes.

### Example: this repository's spec suites

```ts
// .gate.d/20-suites-wasm.ts (abridged)
function spec(name: string, engine: string, flags: string[], arch: Arch[], jobs = 1): Suite {
  return {
    name: `spec/${name}`,
    what: `the WebAssembly spec suites v1 and v2 on ${name}`,
    engine,
    cwd: 'apps/wasm',
    argv: [...NODE, 'src/spec/main.ts', ...flags, '--work', '{work}'],
    list: [...NODE, 'src/spec/main.ts', ...flags, '--list-items'],
    report: 'records',
    arch, jobs, minutes: 0.6, timeout: 20,
    workspaces: ['apps/wasm'],
    inputs: { own: ['package.json', 'src/**', 'p4/host/**'], tools: engine === 'native' ? ['node', 'cc'] : ['node'] },
    fetch: ['spec'],
    expect: { v1: at(18830), v2: at(52811) },
    tiers: ALL,
  };
}

export default (g: GateConfig) => {
  g.suite(spec('native', 'native', ['--native', '--jobs', '{jobs}'], ['x64', 'arm64'], 2));
};
```


## 4. `inputs`: what a suite reads

<!-- fields:inputs -->
| field | type | required | what it is |
|---|---|:-:|---|
| `own` | `string[]` |  | the paths it reads inside each of its own workspaces, relative to it (globs; default: all of it) |
| `paths` | `string[]` |  | other paths of the tree it reads, from the repository's root (globs): another workspace's files it reads without importing the workspace, a file outside the workspaces |
| `tools` | `Tool[]` |  | toolchains its results depend on (default: node) |
| `npm` | `boolean` |  | it runs through npm, which reads every workspace's package.json for the workspace list: the list (each workspace's directory and name) is an input, not the files' other contents (inputs.ts, NPM) |
| `unenforced` | `string` |  | why it cannot run with only its inputs: it runs in the whole tree, and every change but ticket files selects it |
<!-- /fields:inputs -->

`Tool` is `'node' | 'cc' | 'clang' | 'gcc' | 'make' | 'wasi-sdk'`; a tool's version, as the host reports it, enters
the suite's fingerprint.

**What a suite reads, in full** (`inputs.ts`):

1. its own workspaces (`workspaces`), restricted to `inputs.own` when given;
2. every workspace those depend on (by `package.json`, transitively), each by what its dependents read of it: the
   default rule `LIB_DEFAULT` and that workspace's `g.inputRule`s;
3. the root files `package.json` and `package-lock.json`, and `inputs.paths`;
4. `data` and `fetch`, by their pins (§8.2);
5. `inputs.tools`, by version;
6. with `inputs.npm`, the workspace list.

```ts
export const LIB_DEFAULT = ['**', '!test/**', '!tests/**', '!docs/**', '!**/*.md'];   // tools/gate/inputs.ts
```

**Globs.** `*` matches within one path segment, `**` across segments. A pattern starting with `!` takes paths away. The
last pattern that matches a path decides. A plain directory (`src`) takes everything under it.

**Checks:** unknown keys (``suite test/a, inputs: unknown key `tool` (own, paths, tools, npm, unenforced)``). Whether
the declaration is *complete* is not checked at load time: an enforced run checks it (the user guide, §5).

## 5. `g.host(def)` and `g.server(def)`: where things run

<!-- fields:host -->
| field | type | required | what it is |
|---|---|:-:|---|
| `name` | `string` | yes |  |
| `arch` | `Arch` | yes |  |
| `ssh` | `string` |  | `user@host`; absent: this machine |
| `root` | `string` | yes | copies, caches, locks and logs (`~/` is the host's home) |
| `envFile` | `string` |  | a shell file sourced before the agent starts (a constant: no data crosses ssh in a shell string) |
| `env` | `Record<string, string>` | yes | every job's environment on top of the host's (`~/` expanded there) |
| `cores` | `string[]` | yes | the cores jobs run on, each the CPU list of its hardware threads (`'0,16'` on uu: a core and its SMT sibling). The scheduler's budget is their number, against which it counts each job's charge (CTK-040). A job may run on all of them and the kernel spreads it, on a `shared` host too (CTK-044; it ran pinned to as many as it was wide before). The cores it was given are its lanes on the dashboard. |
| `thirdParty` | `string` |  | the default third-party directory of the runners there (`$CTK_THIRD_PARTY`), for data checks |
| `timing` | `{ groups: number[][]; firm?: number; holds?: number }` |  | gated (CTK-029, CTK-042, CTK-043): the timing CPUs by L3 group, each CPU a **slot**: one timed item measures on it at once. The scheduler gives each timed item a slot; the job sees every timing CPU as `CTK_UU_TIMING_CPUS` and its own as `CTK_UU_TIMING_CPU`, and timed.sh takes that CPU's lock (the first CPU's `~/ctk-uu/.timing.lock`, another's `~/ctk-uu/.timing.CPU.lock`); the executor reads the locks to know a run measures. A group is held while any of its slots is: `holds` cores come off the host's capacity then (so `cores` may include the groups; the executor starts jobs outside the groups whose lock is held). The first `firm` groups (default: all) are taken whenever a timed item is first in the queue, and the host quiets for it; the others are **elastic**: taken only while no other job of the host's architecture waits, nothing memory-heavy runs, the host is not paused, and the hold fits beside its work and the share kept for tests, and not refilled once work waits. Checked: at least one CPU, each once; `firm` from 0 to the groups; `holds` a whole number from 1, every group's together within `cores` |
| `quietCores` | `number` |  | gated: while a timed run holds `timing`, other work keeps to this many cores (design §6.4) |
| `shared` | `boolean` |  | gated: other projects share it, so the cores it may use follow its load (design §6.5) |
| `node` | `string` |  | gated: the node to run its executor and agents with (default `node` on its PATH) |
| `exclusive` | `Record<string, number>` |  | gated: resources only one job at a time may hold there, and how many (a device: `board:p4`) |
<!-- /fields:host -->

A host without `ssh` is this machine: `--here` runs on the first such host (or the one `--host NAME` names), and its
`arch` must be this machine's. **Checks:** `arch` is `x64` or `arm64` (`host here, arch: riscv is not an architecture
(x64, arm64)`); `cores` is a non-empty list of strings (`host here: no cores`).

```ts
// .gate.d/01-hosts.ts (this repository; abridged)
g.host({ name: 'laptop', arch: 'x64', root: '~/.cache/ctk-gate', env: {}, cores: ['0', '1', '2', '3'] });
g.host({
  name: 'uu', arch: 'x64', ssh: 'manuel@uu.local', root: '~/ctk-uu', envFile: '~/ctk-uu/env',
  env: { CTK_THIRD_PARTY: '~/ctk-uu/_third_party', CTK_NO_TIMING_WAIT: '1' },
  cores: Array.from({ length: 16 }, (_, c) => `${c},${c + 16}`),
  thirdParty: '~/ctk-uu/_third_party', timing: { groups: [[15], [11], [7]], firm: 2, holds: 4 }, quietCores: 16,
});
g.host({ name: 'bling', arch: 'arm64', ssh: 'manuel@bling.local', root: '~/ctk-arm64',
         env: { CTK_THIRD_PARTY: '~/ctk-arm64/_third_party' }, cores: ['0', '1', '2', '3'],
         thirdParty: '~/ctk-arm64/_third_party', shared: true });
```

### `g.server(def)`

<!-- fields:server -->
| field | type | required | what it is |
|---|---|:-:|---|
| `host` | `string` | yes |  |
| `hosts` | `string[]` | yes |  |
| `sshHosts` | `string[]` | yes |  |
| `dir` | `string` | yes |  |
| `socket` | `string` | yes |  |
| `dashboard` | `{ port: number } \| false` | no | the dashboard's port on the server host's loopback interface (default 8731); `false`: none ([dashboard.md](dashboard.md)) |
<!-- /fields:server -->

- `host`: the host the server runs on; its executor is the server's child.
- `hosts`: the hosts it schedules on (the server's host among them).
- `sshHosts`: the hosts whose executors the server starts itself over ssh. A host in `hosts` but not here joins with
  `gate server attach HOST` from a machine that reaches both.
- `dir`: the server's directory on its host (`state/`, `server.log`, `server.pid`, `server.lock`).
- `socket`: the socket's absolute path on the server's host, which clients forward with `ssh -L`.

```ts
g.server({ host: 'uu', hosts: ['uu', 'bling'], sshHosts: ['bling'], dir: '~/ctk-uu/gated', socket: '/home/manuel/ctk-uu/gated/gated.sock' });
```

**Checks (after every script ran):** every host named in `host` and `hosts` exists and has `ssh` (`server: host here
has no ssh`); every `sshHosts` entry is one of the other hosts. A configuration without `g.server` can still `plan`
and run `--here`; the server's commands refuse it (`gate: the configuration declares no server (g.server in .gate.d/):
gated has nowhere to run`).

## 6. `g.event(name, policy)`: how much each event tests

The events are fixed: `test`, `checkpoint`, `pr`, `integrate`, `timing`, `sweep`, `campaign` (`no event nightly
(test, checkpoint, pr, integrate, timing, sweep, campaign)`). A configuration declares the ones it uses; an event it
does not declare is refused when planned. `g.event.replace`, `.remove` and `.get` work as in §2.

<!-- fields:event -->
| field | type | required | what it is |
|---|---|:-:|---|
| `sentBy` | `string` | yes |  |
| `runs` | `string` | yes | what it runs, in a sentence |
| `take` | `Take[]` | yes |  |
| `tier` | `'full' \| null` | yes | only suites of this tier (null: the patterns alone decide) |
| `mayTakeEverything` | `boolean` | yes | may it select every suite (false below `pr`) |
| `campaigns` | `'none' \| 'once' \| 'unless-parts' \| 'all'` | yes | the campaigns (`g.campaign`): none; once: on this tree, each whose workspaces the change reaches; unless-parts: as once, unless every part ran its own; all: it is a campaign, every one of them |
| `campaignItems` | `number` |  | a campaign's items at this event (its seeds; default: the campaign's own count) |
| `timing` | `boolean` | yes | a timed run (a timing family, `g.timing`) |
| `budgetMin` | `number` |  | recommended work is cut to fit this many minutes; required work never is |
| `preemptible` | `boolean` | yes | its long jobs may be stopped for more urgent work and continued |
| `maxItems` | `number` |  | at most this many items in one job |
<!-- /fields:event -->

`sentBy` is who sends the event, in words (documentation). `runs` is the sentence `plan` prints in its header.

### `Take`: one row of an event

<!-- fields:take -->
| field | type | required | what it is |
|---|---|:-:|---|
| `suites` | `string[]` | yes |  |
| `when` | `'own' \| 'reached' \| 'rest'` | yes |  |
| `strength` | `'required' \| 'recommended'` | yes |  |
| `why` | `string` | yes |  |
<!-- /fields:take -->

- `suites`: patterns. A pattern is a suite's name, a prefix up to a slash (`realworld/sqlite/*`), or a glob (`test/*`,
  `*`).
- `when`: `own` takes suites of a workspace the change edits itself (a workspace's own tests also when one of its
  Markdown files changed); `reached` takes suites that read a changed file; `rest` takes suites the change does not
  reach.
- `strength`: `required` work is never cut; `recommended` work is cut to fit `budgetMin`.
- `why`: the reason, for whoever reads the table. `plan` prints it above the demands it chose (`why: …`), and each
  demand carries it in `--json`.

For each suite, the planner uses the **first** row whose patterns match it and whose condition holds. A type-check
(`typecheck/<ws>`) is taken by its own rows, beside the workspace's tests: they do not type-check (CTK-JS-010).

**Checks:**

- unknown or missing keys in the policy and in each take;
- `campaigns` other than the four values;
- an event with `mayTakeEverything: false` and a row that takes `*` other than `own`: ``event checkpoint: a row takes
  `*` reached, which selects every suite: only an event that mayTakeEverything may``;
- after every script ran, a pattern that names no suite: `event checkpoint: lint/* names no suite`.

At plan time, the planner also refuses a plan that takes every default suite of an event with `mayTakeEverything:
false`, and refuses `pr` and `integrate` when a `.local` file is loaded.

### `g.join(event, take)`: a row added to an event

```ts
g.join('test', { suites: ['spec/eh'], when: 'reached', strength: 'required', why: 'the EH spec suites (CTK-123)' });
```

Adds one `Take` to an event without replacing the event, whichever file declares the event and whatever the joining
file's number (§1.1). Joins are collected while the files load; after the last file each is appended to its event's
own rows (as the last `g.event.replace` left them), in the order the joins were declared. Since the planner uses the
first row that takes a suite, a join adds a suite where the event's own rows do not take it for the change, and never
changes the strength they give it. `g.event.get` during loading returns the event's own rows, without joins.

`plan` prints a joined row's reason with its file (`why: the EH spec suites (CTK-123) (g.join in 45-eh.local.ts)`, also
in each demand's `why`); `config` counts joins per file (`45-eh.local.ts -> …: 1 suite, 1 join`), names them in its
summary, and lists them in `--json` (`joins`). A changed file reaches the suites it declares, not those it joins (as a
changed event table reaches none).

**Checks:** at the call, an event the gate knows (`join tset: no event tset (test, checkpoint, …)`) and a row with the
keys and values of a `Take` (`join test, its row: \`why\` is required`); after every script ran, an event some file
declares (`45-eh.local.ts: join test: no file declares event test (events: checkpoint, pr)`, also when a later file
removed it), patterns that name a suite (`join test: spec/eh names no suite`), and no `*` row in an event that may not
take everything. Each error names the joining file.

### Example: the `test` event of this repository

```ts
// .gate.d/90-events.ts (abridged)
const TEST_TAKES: Take[] = [
  { suites: ['typecheck/*'], when: 'reached', strength: 'required', why: 'the type-check of every workspace the change reaches' },
  { suites: ['test/*'], when: 'own', strength: 'required', why: 'the tests of the workspaces it changed, checks off and on' },
  { suites: ['spec/native', 'bench'], when: 'reached', strength: 'required', why: "for a compiler change: the spec suites natively and the benchmarks' checksums" },
];

g.event('test', {
  sentBy: 'an agent, while iterating',
  runs: 'the checks of the workspaces it changed, at their quick variant: …',
  take: TEST_TAKES, tier: null, mayTakeEverything: false, campaigns: 'none', timing: false, preemptible: false,
});
```

## 7. Families that are not suites: `g.campaign`, `g.timing`, `g.proposal`

These three share the fields of `FamilyDecl` (name, variant, what, arch, jobs, minutes, timeout, items, workspaces,
inputs, needs, engine) and add their own.

### `g.campaign(def)`: long fuzzing

<!-- fields:campaign -->
| field | type | required | what it is |
|---|---|:-:|---|
| `name` | `string` | yes |  |
| `variant` | `string` |  | the dimensions other than the architecture (`engine=native`) |
| `what` | `string` | yes |  |
| `arch` | `Arch[]` | yes |  |
| `jobs` | `number` | yes | the cores a job of it is given, and its runner's `{jobs}` (0: none of the gate's, a timed run's reserved CPU); it is charged what it was measured to use (CTK-040) |
| `minutes` | `number` | yes | wall time of all its items, on the reference host |
| `timeout` | `number` | yes |  |
| `items` | `string[] \| { prefix: string; count: number }` | yes | its items: a list, or `prefix` 1 … `count` (a campaign's seeds) |
| `workspaces` | `string[]` | yes | the workspaces it reads, and what beyond them (inputs.ts) |
| `inputs` | `InputDecl` |  |  |
| `needs` | `string[]` |  | host data (`data:NAME` under the third-party directory), exclusive resources (`board:p4`) and a timing slot (`timing`) it needs |
| `engine` | `string` |  |  |
| `argv` | `string[]` |  | its runner, run in the tree's root with GATED_ITEMS; absent: diagnostic preview only |
| `maxItems` | `number` |  | at most this many items in one job |
<!-- /fields:campaign -->

An event's `campaigns` decides when a campaign runs: at `once` (this repository's `pr`), each campaign whose
`workspaces` the change reaches is planned as a `campaign` request of its own, with `campaignItems` items. With
`argv`, each job runs that command in the tree's root (enforced, in a copy of the campaign's declared inputs, as a
suite's job) on at most `maxItems` items, by the job contract: `GATED_ITEMS`
names its items, and it appends one `ctk-records/2` line per item to `GATED_RESULTS` (user guide §3.1). Without
`argv`, the plan marks it diagnostic and the client omits it. A campaign-only command needs runnable work.

```ts
// .gate.d/50-campaigns.ts
g.campaign({
  name: 'csmith', variant: 'engine=native', what: 'Csmith: random C programs, ctk-c against gcc, one seed per item',
  arch: ['x64'], jobs: 2, minutes: (2_000 * 0.9) / 60, timeout: 60,
  items: { prefix: 'seed', count: 2_000 }, workspaces: ['apps/c'], needs: [`data:${WASI_LIBC}`], engine: 'native', maxItems: 50,
});
```

### `g.timing(def)`: the timed run

<!-- fields:timing -->
| field | type | required | what it is |
|---|---|:-:|---|
| `name` | `string` | yes |  |
| `variant` | `string` |  | the dimensions other than the architecture (`engine=native`) |
| `what` | `string` | yes |  |
| `arch` | `Arch[]` | yes |  |
| `jobs` | `number` | yes | the cores a job of it is given, and its runner's `{jobs}` (0: none of the gate's, a timed run's reserved CPU); it is charged what it was measured to use (CTK-040) |
| `minutes` | `number` | yes | wall time of all its items, on the reference host |
| `timeout` | `number` | yes |  |
| `items` | `string[] \| { prefix: string; count: number }` | yes | its items: a list, or `prefix` 1 … `count` (a campaign's seeds) |
| `workspaces` | `string[]` | yes | the workspaces it reads, and what beyond them (inputs.ts) |
| `inputs` | `InputDecl` |  |  |
| `needs` | `string[]` |  | host data (`data:NAME` under the third-party directory), exclusive resources (`board:p4`) and a timing slot (`timing`) it needs |
| `engine` | `string` |  |  |
| `argv` | `string[]` | yes | the measure command, run once per item on a timing slot; `{label}`, `{commit}`, `{tree}` (the request's tree), `{item}` and `{work}` (a fresh directory of the job's own) are replaced, and an element `{args}` becomes the arguments after `--` |
| `list` | `string[]` |  | run by the client in the worktree before it submits, with the same replacements: its output's lines are the items (absent: `items`) |
| `build` | `{ argv: string[]; jobs: number; minutes: number; timeout: number }` |  | run once per request before any item, as a job of `jobs` cores on the gate's cores of a host with timing slots, no slot of its own (absent: no build) |
| `results` | `{ dir: string; files: string[]; to: string }` |  | where its results are on the server's host, and where the client copies them |
<!-- /fields:timing -->

The `timing` event plans the first timing family as two demands (CTK-043): `FAMILY:build` (one item, `build`, a job of
`build.jobs` cores that needs `timing-host`: a host with timing slots, no slot) and `FAMILY` itself, whose items are
what `list` printed, one job per item (`maxItems: 1`), each `after` the build. `gate timing --label L -- ARGS…`
replaces `{label}` with `L`, `{commit}` with the worktree's HEAD (with `+` when it has changes), `{tree}` with the
tree's hash (16 digits), and the element `{args}` with `ARGS…`, in `list`, `build.argv` and `argv`; the job replaces
`{item}` with its item. With `needs: ['timing']` an item holds one of the host's timing slots while it runs (`timing`
in `g.host`), and the scheduler keeps the host quiet beside it. A timed command is not a suite: it runs in its tree,
not enforced. The build and the items of one request share what the build made through a directory of the request's
own (uu's family: `~/ctk-uu/timing/{label}-{tree}`), and several items of one tree may run at once, so nothing goes
into the tree. `results.files` may contain `{label}`.

### `g.proposal(def)`: a family nothing runs yet

<!-- fields:proposal -->
| field | type | required | what it is |
|---|---|:-:|---|
| `name` | `string` | yes |  |
| `variant` | `string` |  | the dimensions other than the architecture (`engine=native`) |
| `what` | `string` | yes |  |
| `arch` | `Arch[]` | yes |  |
| `jobs` | `number` | yes | the cores a job of it is given, and its runner's `{jobs}` (0: none of the gate's, a timed run's reserved CPU); it is charged what it was measured to use (CTK-040) |
| `minutes` | `number` | yes | wall time of all its items, on the reference host |
| `timeout` | `number` | yes |  |
| `items` | `string[] \| { prefix: string; count: number }` | yes | its items: a list, or `prefix` 1 … `count` (a campaign's seeds) |
| `workspaces` | `string[]` | yes | the workspaces it reads, and what beyond them (inputs.ts) |
| `inputs` | `InputDecl` |  |  |
| `needs` | `string[]` |  | host data (`data:NAME` under the third-party directory), exclusive resources (`board:p4`) and a timing slot (`timing`) it needs |
| `engine` | `string` |  |  |
| `why` | `string` | yes |  |
<!-- /fields:proposal -->

A proposal is in the catalogue (the simulation's scenarios use it) and is never planned.

**Checks for all three:** unknown and missing keys; `arch`; `jobs`, `minutes`, `timeout` at least 0; `workspaces` a
list of strings (and, after every script ran, real workspaces); `items` a list or `{ prefix, count }` with `count` at
least 1 (`campaign fuzz: items is a list, or { prefix, count }`); `argv`, when present, a list of strings.

## 8. Rules, pins, engines and inert paths

### 8.1 `g.inputRule(workspace, globs)`

Appends globs, relative to the workspace, to what its *dependents* read of it, after `LIB_DEFAULT`. A `!` glob takes
paths away. Calls accumulate.

```ts
g.inputRule('apps/c', ['!corpus/**']);                          // the corpora's runners are not the compiler
g.inputRule('apps/wasm', ['!bench/results/**', '!p4/firmware/**']);
```

Checks: `globs` is a list of strings; after every script ran, the workspace exists (`inputRule c: not a workspace`).

### 8.2 `g.dataPins(provider)`

```ts
dataPins(provider: (root: string) => Record<string, string> | Promise<Record<string, string>>): void
```

A provider returns third-party data names and their pinned sha256s. Providers run once every script has loaded, in
order, and their answers merge (a later one wins on a name). A suite's `data` and `fetch` names are looked up there; a
name without a pin makes the suite's fingerprint end in `?`, which keeps its evidence to its own tree.

Checks: `provider` is a function (`dataPins takes a function (root) => pins`); a provider that throws stops the load
with the file's name (`dataPins: manifest.json: no such file`). This repository's provider, in `.gate.d/02-data.ts`,
reads the pins from `apps/c/libc/fetch.ts`, `apps/wasm/src/spec/data.ts` and the real-world manifests.

### 8.3 `g.onRequest(engines)`

Suites whose `engine` is listed run only when `--engines` names that engine. Calls accumulate.

```ts
g.onRequest(['interp', 'rv32emu']);   // native only by default
```

### 8.4 `g.inert(paths)`

Mark a directory as excluded by default. Each path is relative to the root and ends in `/`
(`inert ttmp: a directory from the root, ending in /`). A suite can still select a driver under that
directory in `inputs.paths`. The normal ordered glob rules apply, including exclusions. Such an input
affects change selection, the execution copy and the fingerprint. The default also limits unenforced jobs
to their explicit declarations inside that directory. Outside it they continue to cover the whole tree.

For example, a job with `paths: ['ttmp/A/scripts/**', '!ttmp/A/scripts/notes.md']` depends on
`ttmp/A/scripts/driver.mjs`. Editing the excluded notes leaves the job's evidence unchanged.
The separate `check/ticket-references` check (`node tools/gate/refs.ts --inert ttmp/`) still keeps
workspace code independent of ticket files.

### 8.5 `g.fetch(def)`

<!-- fields:fetch -->
| field | type | required | what it is |
|---|---|:-:|---|
| `name` | `string` | yes |  |
| `what` | `string` | yes |  |
| `argv` | `string[]` | yes |  |
| `timeout` | `number` |  | its timeout in minutes (default 10) |
| `dir` | `string` |  | where its data is under the host's third-party directory, when that is not its name: what a submission looks for to say whether any host has the data yet (default: the name) |
<!-- /fields:fetch -->

A command of the repository, run in the tree's root before every job of a suite that names it in `fetch`, on whichever
host runs the job. Its name is also a data pin of those suites' fingerprints.

**The contract a fetch keeps.** It may run before every job, on every host, and at the same time as itself (two jobs of
one tree). It must exit 0 when its data is already in place and correct, and when it is not (a partial directory, a
different version), fail with a message that says what to do, such as "remove X and fetch again", as
`apps/wasm/src/spec/data.ts` does. A fetch that exits non-zero is the job's **setup** failure: the suite's items on
that job are `error` with the message `fetch NAME failed on HOST (exit N): <its last error line>`, the job is not
retried, and the host is not blamed (no drain). `npm run gate -- log ID` shows the fetch's output, at the top of the
job's log. A fetch is the job's work, not something a
host must have: a fetch a branch adds (in a `.local` script, say) makes its data on the first request, and the submission
says so (`spec/eh: fetch eh-data (…) runs before its jobs, on each host that runs one: no host has its data yet`); it
looks for the data under the host's third-party directory by the fetch's `dir`, or its name. This repository's `spec`
fetch sets `dir` to `wasm-spectest-wazero-1.9.0`, read from `apps/wasm/src/spec/data.ts` (`.gate.d/02-data.ts`). Data
that must already be on a host, because nothing in the repository can make it (the Game Boy ROMs), is a suite's `data`,
not a `fetch`.

```ts
g.fetch({ name: 'spec', what: "the WebAssembly spec suite's test data (apps/wasm/src/spec/data.ts)", argv: ['node', 'apps/wasm/src/spec/data.ts'] });
```

## 9. Checks that run after every script

Once every file has loaded, `Builder.finish` checks what depends on all of them, then runs the data-pin providers:

- each suite's `workspaces` are workspaces of the repository, and each of its `fetch` names is declared;
- each campaign's, timing family's and proposal's `workspaces` exist;
- each `inputRule`'s workspace exists;
- each event pattern names at least one suite;
- each `g.join` is to an event some file declares, and its patterns name suites; then the joins are appended to their
  events' rows;
- the server's hosts exist and have `ssh`, and its `sshHosts` are among its other hosts.

These errors name the file that last declared the thing (`10-suites.ts: suite test/a: c is not a workspace (a, b)`).

## 10. The package's exports

`@go-go-golems/ctk-gate` (`tools/gate/index.ts`) exports:

| export | kind | what it is |
|---|---|---|
| `GateConfig`, `Declare`, `Config`, `ConfigFile`, `Origin`, `Join` | types | the API above; the loaded configuration (`Config.joins`: the rows `g.join` added, each with its file) |
| every type of `types.ts` | types | `Suite`, `Host`, `EventPolicy`, `Take`, `Campaign`, `Timing`, `Proposal`, `Fetch`, `ServerConfig`, `InputDecl`, `Expectation`, `Arch`, `Tool`, `Report`, `Tier`, `Event`, … |
| `ConfigError` | class | what every check throws |
| `itemsOf(items, count?)` | function | a family's items from a list or `{ prefix, count }` (`seed1` … `seedN`) |
| `loadConfig(root)` | function | load `.gate.d/` and return a `Config` |
| `listConfig(root)` | function | the files that would load, in order, and the ignored ones, without running them |
| `findRoot(dir?)` | function | the nearest directory upward that holds `.gate.d/` |
| `describeConfig(config)` | function | the one `config: .gate.d/ …` line every command prints |
| `link(root, args)`, `unlink(root, names)` | functions | what `gate link` and `gate unlink` do |
| `CONFIG_DIR` | constant | `'.gate.d'` |
| `LIB_DEFAULT` | constant | the default of what dependents read of a workspace |
| `Resolved` | type | a suite's inputs, resolved to globs from the root |

A script imports only types from it. A program that wants a repository's configuration calls `loadConfig(findRoot())`.

## 11. A suite of your own

A branch that adds data or expectations adds a suite for them, from its ticket's folder: a script there, linked into
`.gate.d/` for the life of the branch (user guide §9.2). Everything it needs is in the script below; the sections it
cites have the details. This is the script `test/suite-of-your-own.test.ts` loads, from this page, into a copy of this
repository's configuration, and plans.

<!-- example:suite-of-your-own -->
```ts
// ttmp/2026/12/08/CTK-123--wasm-memory64/gate/45-m64-spec.ts, linked as .gate.d/45-m64-spec.local.ts
// The WebAssembly memory64 spec suite this branch adds, on the native engine and the interpreter.
import type { Arch, GateConfig, Suite } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts'; // .gate.d/lib.ts, by name: a relative path would resolve in this folder

function m64(name: string, engine: string, flags: string[], arch: Arch[], jobs = 1): Suite {
  return {
    name: `spec/${name}`,
    what: `the WebAssembly memory64 spec suite on ${name}`,
    engine,
    cwd: 'apps/wasm',
    argv: [...NODE, 'src/spec/main.ts', 'm64', ...flags, '--work', '{work}'],
    list: [...NODE, 'src/spec/main.ts', 'm64', ...flags, '--list-items'],
    report: 'records',
    arch,
    jobs,
    minutes: 0.3,
    timeout: 10,
    workspaces: ['apps/wasm'],
    // copied from spec/native whole: a shorter list fails the enforced run (`read outside its inputs: …`)
    inputs: { own: ['package.json', 'src/**', 'p4/host/**'], tools: engine === 'native' ? ['node', 'cc'] : ['node'] },
    fetch: ['m64-spec'],
    // by the runner's record key: main.ts writes "key":"m64" for every script of the suite, so not load, store, …
    expect: { m64: at(98) },
    tiers: ALL,
  };
}

export default (g: GateConfig) => {
  // run before every job of the suites that name it, on whichever host runs the job: nothing to prepare on the hosts
  g.fetch({ name: 'm64-spec', what: "the memory64 spec suite's test data", argv: ['node', 'apps/wasm/src/spec/m64data.ts'] });
  g.suite(m64('native-m64', 'native', ['--native', '--jobs', '{jobs}'], ['x64', 'arm64'], 2));
  g.suite(m64('interp-m64', 'interp', [], ['x64'])); // the interpreter's: only on request (--engines interp, --also)
  // added to the events' rows, from a file of any number
  const row = { suites: ['spec/native-m64'], when: 'reached', strength: 'required', why: 'the memory64 spec suite (CTK-123)' } as const;
  g.join('test', row);
  g.join('checkpoint', row);
};
```
<!-- /example:suite-of-your-own -->

**Where it lives and how it loads.** The file is the ticket's, committed; `npm run gate -- link ttmp/…/CTK-123--wasm-memory64`
links its `gate/` files as `.gate.d/NN-name.local.EXT` (git-ignored), and every command's `config:` line lists the link.
Its number does not matter here: it declares new names and joins events, which works from any number (§1.1). A number
matters only for a `replace` of a definition from another file, which must load after that file. `pr` and `integrate`
refuse `.local` files; to keep the suite, move the script into `.gate.d/` in the pull request (user guide §9.2).

**Imports.** `#gate/lib.ts` is `.gate.d/lib.ts`, through the root `package.json`'s `"imports"` (§1.1). A relative
`../../../…/.gate.d/lib.ts` would have to count the ticket's depth, and `./lib.ts` resolves in the ticket's folder; an
import that fails there says so.

**The fetch (§8.5).** `argv` runs in the tree's root, so the fetch script can be part of the branch. It runs before
every job of a suite that names it, possibly on two jobs at once: it exits 0 when its data is in place, and otherwise
makes it or fails with a message that says what to do. When it fails, the suite's items on that job are `error` with
`fetch m64-spec failed on HOST (exit N): …`; nothing is retried and no host is blamed. A request that runs the suite
before any host has the data says so, for the suites of the request that name the fetch: `spec/native-m64: fetch
m64-spec (…) runs before its jobs, on each host that runs one: no host has its data yet`. To share evidence across
trees, pin the data's version with `g.dataPins` (§8.2); without a pin the suite's fingerprint ends in `?`.

**Inputs (§4).** Left out, `inputs` is all of each workspace in `workspaces` and what it depends on. A list must cover
every file the runner reads: the enforced run fails the suite with `read outside its inputs: apps/wasm/p4/host/serial.ts
(declare them in the suite's inputs in .gate.d/, …)` otherwise. Copy a working suite's `inputs` whole.

**Expectations and records.** A runner appends one line per item to `GATED_RESULTS` (user guide §3.1); for one of
this suite's scripts, in the form the spec runner writes (the numbers are illustrative):

```json
{"schema":"ctk-records/2","item":"m64/load","key":"m64","outcome":"pass","ms":31,"passed":13,"failed":0,"skipped":0}
```

The gate sums the lines by `key` into records, and `expect` is keyed by that `key`, which the runner chooses (the spec
runner uses the suite's word: `v1`, `v2`, `eh`, `m64`). An expectation keyed by anything else names what there is: `spec/native-m64/load
on uu: no record with key "load" (expected at least 6 passed); the records have keys: m64`.

**Which events run it.** A suite runs only when an event's row takes it. `g.join('test', row)` adds a row after the
event's own (§6): `spec/native-m64` then runs in `test` and `checkpoint` when the change reaches `apps/wasm`, with the
row's `why` in the plan. To run a suite once without joining an event, or one that runs only on request, ask for it:
`npm run gate -- test --also spec/interp-m64` (cli.md, `--also`). `pr` takes every suite the change reaches, so the
suite needs no row there once it is in `.gate.d/`.

**Check it before a request.** `config` lists what the file declares, and `plan` shows the joined row with its file.
As printed for a copy of this repository's configuration with the script linked (abridged):

```
$ npm run gate -- config
  …
  45-m64-spec.local.ts -> ttmp/2026/12/08/CTK-123--wasm-memory64/gate/45-m64-spec.ts (this worktree's own): 1 fetch, 2 suites, 2 joins
  …
  122 suites, … (2 rows joined: test spec/native-m64 by 45-m64-spec.local.ts; checkpoint spec/native-m64 by 45-m64-spec.local.ts)
$ npm run gate -- plan test --changed apps/wasm/src/spec/main.ts
  …
    why: the memory64 spec suite (CTK-123) (g.join in 45-m64-spec.local.ts)
    required    spec/native-m64                         x64        1 item       18 s on 2  …
    required    spec/native-m64                         arm64      1 item       18 s on 2  …
$ npm run gate -- plan test --changed apps/wasm/src/spec/main.ts --also spec/interp-m64
  …
    why: asked for with --also
    required    spec/interp-m64                         x64        1 item       18 s on 1  …
```

Then `npm run gate -- test` (with `--also spec/interp-m64` for the interpreter's run).
