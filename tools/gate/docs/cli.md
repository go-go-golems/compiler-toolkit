# The `gate` command

Every command, its options and its exit codes. The user guide ([`user-guide.md`](user-guide.md)) explains when to use
each; this page is the reference.

The command is `tools/gate/bin/gate.ts`. In this repository it is `npm run gate -- COMMAND …` (`-s` silences npm's own
lines); in another repository it is `node <where the gate is>/bin/gate.ts COMMAND …`. It finds the repository by
walking up from the current directory to the nearest `.gate.d/`.

Every command but `link`, `unlink` and `plan`'s usage errors first loads the configuration and prints, on stderr, the
files it loaded:

```
config: .gate.d/ 01-hosts.ts, 02-data.ts, 10-suites-packages.ts, 20-suites-wasm.ts, 30-suites-c.ts, 35-suites-bench.ts, 36-suites-realworld.ts, 40-suites-gb.ts, 50-campaigns.ts, 60-inputs.ts, 90-events.ts
```

Progress and diagnostics go to stderr; verdicts, tables and JSON go to stdout.

## Summary

| command | what it does | needs the server |
|---|---|:-:|
| `plan EVENT` | prints what an event requires of this tree; runs nothing | no |
| `test`, `checkpoint`, `pr`, `integrate`, `sweep`, `campaign` | plans, uploads the tree, submits, waits, judges | yes, or `--here` |
| `timing --label L -- ARGS…` | a timed run on a reserved CPU | yes |
| `wait ID… [--as-configured]` | waits for requests submitted earlier and judges them | yes |
| `status [ID…] [--all]` | this worktree's active and recently ended requests (`--all`: everyone's), or the named ones | yes |
| `explain ID…` | why a request's jobs are not running | yes |
| `ledger ID…` | a request's items that did not pass, failures first, each with its job, and the counts | yes |
| `log ID [SUITE[@ARCH]]` | why items failed: each failing job's items with their errors, and the end of its log, read on its host by the server | yes |
| `cancel ID… [--force]` | cancels requests (another requester's from another worktree: `--force`) | yes |
| `hosts` | each host's cores, capacity, load and jobs | yes |
| `server up\|down\|status\|attach HOST` | deploys, stops and inspects the server | (it is the server) |
| `dashboard [--port N]` | forwards the server's read-only dashboard to `http://127.0.0.1:N/` until Ctrl-C ([dashboard.md](dashboard.md)) | yes |
| `config [--json]` | the loaded `.gate.d/` files and what each declared | no |
| `link FILE…\|DIR` | links a worktree's own scripts into `.gate.d/` as `.local` | no |
| `unlink [NAME…]` | removes `.local` links | no |
| `help`, `-h`, `--help` | the usage | no |

## Exit codes

| code | meaning |
|---|---|
| 0 | success: every request passed; or a command that reports (`plan`, `config`, `status`, `explain`, `ledger`, `log`, `hosts`, `cancel`, `link`, `unlink`, `--detach`, `--dry-run`, "nothing to submit"); `help` |
| 1 | a request failed (`test`, `checkpoint`, `pr`, `integrate`, `sweep`, `campaign`, `timing`, `wait`); `server up` could not start the server; `server status` found it not running; `server attach` lost its ssh or its connection |
| 2 | a usage or configuration error: no command, an unknown command or argument, a missing value, a configuration that does not load, a refused plan (a `.local` file at `pr`, an event that would take every suite), `link` without arguments or refused, no `g.server` for a command that needs the server, no git worktree |

Errors of kind 2 print one line, `gate: <message>`, never a stack trace. Examples, as printed:

```
$ node vendor/gate/bin/gate.ts frobnicate
config: .gate.d/ 01-hosts.ts, 10-suites.ts, 90-events.ts
gate: unknown command frobnicate: plan, test, checkpoint, pr, integrate, timing, sweep, campaign, wait, status, explain, ledger, log, cancel, hosts, server, dashboard, link, unlink, config
$ node vendor/gate/bin/gate.ts plan
gate plan: an event first: test, checkpoint, pr, integrate, timing, sweep, campaign
$ node vendor/gate/bin/gate.ts plan test --base main --changed b/src/answer.txt --with test/b
config: .gate.d/ 01-hosts.ts, 10-suites.ts, 50-b-on-request.local.ts -> ttmp/T-1/gate/50-b-on-request.ts, 90-events.ts (1 .local: this worktree's own)
gate: unknown argument --with
```

(There is no `--with`: an opt-in suite is asked for by its exact name in `--suites`, or with `--also`.)

## `plan EVENT [options]`

Prints the requests an event would submit for this tree: one request for the event, and one `campaign` request for
each campaign the event's table asks for. Nothing runs and no server is contacted.

| option | value | meaning |
|---|---|---|
| `--base REV` | a revision | what the change is measured against (default `origin/main`, from the merge base) |
| `--head REV` | a revision | plan for this commit instead of the worktree |
| `--changed f,g` | paths | these changed files instead of git's |
| `--engines a,b` | engines | also the suites on these on-request engines (`interp`, `rv32emu`) |
| `--suites p,q` | patterns | only these suites of the plan (names, prefixes up to a slash, globs; a family's name matches too); a name without `*` also asks for that suite when it runs only on request (a slow engine's, an `optIn` one) |
| `--also p,q` | exact suite names | these suites too, `required`, beside what the event takes (`why: asked for with --also`): whether or not they run on request, whether or not a row takes them; nothing is filtered, and `--suites` does not filter them. Refused at `pr` and `integrate` (exit 2), for a name that is no suite, and when the plan with them would select every suite of an event that may not (`policy: test with --also selects every suite, …`) |
| `--parts r,s` | revisions | `integrate`: the parts' trees |
| `--campaigned r,s` | revisions | `integrate`: the parts that ran their campaign on their final tree |
| `--seeds N` | number | a campaign's items (default: the event's `campaignItems`) |
| `--arch A` | `x64`, `arm64` | `timing`: the architecture (default `x64`) |
| `--toolchains FILE` | JSON | the hosts' tool versions by architecture (`{"x64": {"node": "v24…", "cc": …}}`); without it every fingerprint ends in `?` |
| `--requester W`, `--task T` | strings | who asks, and for what, as the plan's requests name them (default: `$USER` and `worktree`, or the `--head` revision; an event command's defaults are the worktree's directory and the branch) |
| `--json` | | print the requests as JSON (`RequestSpec[]`) instead of the table |

Example, in this repository (a change to one test file of `packages/mid`):

```
$ npm run -s gate -- plan test --changed packages/mid/test/opt.test.ts
config: .gate.d/ 01-hosts.ts, 02-data.ts, …, 90-events.ts
plan test on tree 2d165a7ab0fe against origin/main: the checks of the workspaces it changed, at their quick variant: the package tests in both modes, and for a compiler change spec native and the bench checksums
  changed: packages/mid
  request 1: test worktree: 1 demands, 1 items, about 1 core-minutes
    why: the tests of the workspaces it changed, checks off and on
    required    test/packages/mid                       x64        1 item       18 s on 2  3d21efb3df31da4b?
```

A `why:` line gives the event row's reason (its `why`) for the demands under it; `--json` has it as each demand's
`why`. Each demand line gives its strength, its suite (or family and variant), the architecture, the items known before
listing, the estimated time and cores, and its fingerprint. A suite with a lister shows one item here; the server
lists its real items before it submits.

The last lines may say what the plan left out because it runs only on request, and how to ask for it: `left out for
their engine (--engines interp,rv32emu): N suites` (the engines of those suites), and `left out until named (by exact
name in --suites): NAME, …` (`optIn` suites). A suite named exactly in `--suites` that the event's table does not take
for the change gets a note: `NAME: named in --suites, but EVENT does not take it for this change (the event table)`.

Exit 2 for a refused plan:

```
$ node vendor/gate/bin/gate.ts plan pr --base main
config: .gate.d/ 01-hosts.ts, 10-suites.ts, 50-b-on-request.local.ts -> ttmp/T-1/gate/50-b-on-request.ts, 90-events.ts (1 .local: this worktree's own)
gate: pr: the configuration loads .gate.d/50-b-on-request.local.ts, a worktree's own; a pull request's gate is the tracked configuration (npm run gate -- unlink, or move the file into .gate.d/ as a regular numbered file)
```

## `test`, `checkpoint`, `pr`, `integrate`, `sweep`, `campaign` [options]

Plans the event as `plan` does, uploads the worktree to the hosts that will run it, submits the requests to the
server, waits for them, and judges each by the suites it submitted (this worktree's configuration). The planning options of `plan` apply
(`--base`, `--changed`, `--engines`, `--parts`, `--campaigned`, `--seeds`, `--arch`, `--requester`, `--task`; not
`--head`, `--toolchains`, `--json`), and:

| option | value | meaning |
|---|---|---|
| `--suites p,q` | patterns | as for `plan`: only these suites of the plan; a name without `*` also asks for a suite that runs only on request |
| `--also p,q` | exact suite names | as for `plan`: these suites too, beside the event's plan; not at `pr`, `integrate` |
| `--here` | | run on this machine, in-process: the same planner, scheduler and executor, no server (see below) |
| `--host NAME` | a host | with `--here`: which host without `ssh` this machine is (default: the first) |
| `--detach` | | submit, print the request ids on stdout, return |
| `--no-supersede` | | keep this requester's active request of the same task and event: both run to their ends (see "Supersession" below) |
| `--dry-run` | | print the plan and where the tree would go, then stop |
| `--json FILE` | a path | also write the views, verdicts and ledgers as JSON |
| `--dashboard` | | with `--here`: serve the run's dashboard on `127.0.0.1:8731` while it runs (without `--here`, exit 2: the server's is `gate dashboard`) |
| `--dashboard-port N` | a port | with `--here`: the same, on port `N` |

What it prints, in order: the requests and their demands; notes (`fingerprints with the toolchains of x64, arm64 (from
the server's executors)`, campaigns without a runner); the upload; `submitted rN`; a progress line each minute; then
one verdict line per request, one line per demand, and for `pr`, `integrate` or a failure the ledger.

A `pr` verdict of this repository, shortened:

```
PASS  pr ctk-029/gated (r184) on tree fba289379364074a after 5:38: 5957 items, 2905 run, 0 shared, 3052 already proven
…
ledger: 5957 required items: 4952 passed, 1005 known failures (suites that allow them); 0 recommended or diagnostic
```

The verdict line's counts: `items` is every item of the request; `run` ran for it; `shared` came from another
request's job running at the same time; `already proven` came from evidence; `deferred (budget)` was recommended work
cut to fit the budget. A `test` that took one of its three items from evidence:

```
FAIL  test ctk-034/user-guide (r1293) on tree e919e05bcece337d after 0:38: 3 items, 2 run, 0 shared, 1 already proven
FAIL  test/apps/typed @x64                 uu        suite 0 (1 failed)
      test/apps/typed on uu: exited 1; log uu:~/ctk-uu/gated/jobs/0cfb9f-j1294/log
      test/apps/typed/checks-off on uu: no record with key "checks-off" (expected at least 35 passed); the records have keys: suite
      test/apps/typed/suite on uu: 1 failed (0 passed; no expectation)
pass  test/tools/gate @x64                 uu        checks-off 184 (5 skipped)
pass  test/packages/mid @x64               uu        checks-off 63, checks-on 63
```

`--dry-run` in this repository (the plan, then where the tree would go):

```
$ npm run -s gate -- pr --dry-run --changed apps/wasm/src/spec/main.ts --engines interp --suites spec/interp
config: .gate.d/ …
pr ctk-029/gated for gated-a on tree 74a077a98f85ed72 (HEAD 3c5034f + changes): 1 demands, 1 items before listing
  required    spec/interp                         x64
would upload the tree to uu and submit 1 request(s) to the server on uu
```

Without `--engines interp` the same command plans the same demand: `spec/interp` is named exactly in `--suites`, which
asks for it. `--suites 'spec/*'` (a glob) or `--suites spec` (a prefix) only filters, and leaves it out.

### The server's gate code

The scheduler and the executors are the server's code, not the tree's (a job's runner is the tree's own). Before it
plans, an event command asks the server which gate code it runs and hashes its own tree's gate directory the same way
(`src/code.ts`). When they differ, `test`, `checkpoint` and the other events say so among the plan's notes (the
messages' form, as `test/code.test.ts` checks it; the hashes are made up):

```
the server runs gate code 9f2c4e0b1a7d; this tree's tools/gate is 3b81d0c94e22: its scheduler and executors are not this tree's
```

`pr` and `integrate` refuse (exit 2) when the change touches the gate's code, since their verdict would come from code
other than the branch's:

```
gate: pr: this branch changes tools/gate and the server runs other gate code 9f2c4e0b1a7d; this tree's is 3b81d0c94e22: npm run gate -- server down, then server up from this tree
```

A server that does not name its code (one older than the check) makes the same messages say `gate code it does not
name`. Every
request records the code of the server that took it (`RequestSpec.serverCode`, set by the server), which the server's
log line for the request and `status` print. `--here` runs this tree's code by construction and checks nothing.

### Supersession

A new request from the same requester for the same task and event **supersedes** the older one if it is still
active: the older one ends as `superseded`, its queued jobs are cancelled and its running jobs stopped, unless the new
request needs the same work (then it keeps it). The submission says so under `submitted rN`:

```
supersedes r1 (ada, milestone-1, checkpoint): its queued jobs are cancelled and its running jobs stopped, unless this request shares them (--no-supersede keeps it)
```

A milestone that must keep its own verdict is sent with `--no-supersede`; then both run to their ends. Giving each
request its own `--task` label has the same effect, and the same cost: every such request runs in full beside the
others. The submission names the requester's other active requests of the event, and those from the same worktree
under another `--requester` name, so that is never silent:

```
ada has 2 other active checkpoints (r2 milestone-1, r3 milestone-2: 4 items to go): each runs to its own end
eh-a-2 has 1 other active checkpoint (r1 milestone-1 as ada, from this worktree: 20 items to go): each runs to its own end
```

(The forms of these notes are what `test/remote.test.ts` checks, with the tests' requesters, tasks and ids, and the item
counts filled in.)

### `--here`

Runs the request on this machine: the planner, the server's scheduler driver and the executor joined in one process,
the worktree itself as the tree (nothing is copied), the scheduler's state in a temporary directory (no evidence
outlives the run). The host is a configuration host without `ssh` whose `arch` is this machine's. Every job runs
enforced when `strace` works here; otherwise jobs run in the worktree, unenforced, and the first line says so. Demands
of other architectures are left out, with a note.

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

### `--detach`, then `wait`

`--detach` prints the request ids on stdout and, on stderr, `npm run gate -- wait ID   (explain ID: why one waits)`.
The request keeps running on the server.

## `timing --label L [--out DIR] [--arch A] -- ARGS…`

Submits a `timing` request: the configuration's timing family (`g.timing`), its `{label}` replaced by `L`, `{commit}`
by the worktree's HEAD (with `+` when it has changes), and its `{args}` element by `ARGS…`. `L` may contain letters,
digits, `.`, `_`, `-`. When the request ends, the family's `results.files` are copied from the server's host into
`DIR` (default: the family's `results.to`). The verdict is followed by what ran beside the timed job:

```
timed job j37: at its start 0 cores of other work (none), load 8.99 5.75 3.29
timed job j37: at its end 0 cores of other work (none), load 8.70 6.00 3.45
```

(A run through `tools/bench/uu.sh LABEL --workloads fib,sieve --builds clang --rounds 2`, which calls `gate timing
--label LABEL -- …`.)

## `wait ID…`, `status [ID…]`, `explain ID…`, `ledger ID…`, `log ID`, `cancel ID… [--force]`, `hosts`

These talk to the server through its socket (§ "The server's socket" below). Each takes only the options listed
here; anything else exits 2 before the server is asked, naming what the command takes:

```
gate: wait: unknown option --detach (wait takes --json FILE, --as-configured; to submit without waiting, pass --detach to the event)
gate: ledger: unknown option --verbose (ledger takes no options; a job's log and its failing items' errors: npm run gate -- log ID)
```

`wait` rather than a loop of `status` or `explain`: it returns when the verdict is in and prints progress every minute
while it waits. An active request's `status` ends with `(npm run gate -- wait rN: returns with the verdict; progress
every minute)`.

- **`wait ID… [--json FILE] [--as-configured]`** waits until the requests end, then prints and judges them as an event
  command does. Exit 0 when every one passed, 1 otherwise. A request is judged by the expectations of the suites it
  was submitted with (each demand carries its suite, and the server keeps it across restarts), so `wait` gives the
  same verdict from any checkout. When this checkout's tree is not the request's, it says so: `(judged by the
  expectations it was submitted with, config 4c5465a6fc81; this checkout is tree 04c2959871419fb8)`. `--as-configured` judges by this
  checkout's suites instead, for the question "does an old request meet a minimum raised since?": `(judged by this
  checkout's configuration, as --as-configured asks, tree …; the request ran tree … with config …)`. A request
  that carries no suites (one submitted by an older client) is judged by this checkout's, with a note saying so.
- **`status [ID…] [--all]`** prints this worktree's active requests and its last ten ended ones (those of the
  requester name it submits under by default, the worktree's directory name, and any it sent under another
  `--requester`), or the named ones; `--all` lists everyone's. Without any: `no requests of NAME or from this worktree
  (npm run gate -- status --all: everyone's)`. An ended request is judged
  as `wait` judges it (by its submitted suites); when that differs from the scheduler's per-item verdict, it says so:
  `(by its suites' expectations; the scheduler's item verdict is fail)`. `no requests` when there are none. A request
  names where it came from, as its client said, `from HEAD 0f28126 (+changes) on ctk-034/user-guide, worktree
  /…/user-guide` (the server's log line for the request says the same), and the gate code of the server that took it,
  `gate code 6996fbb3986b (the server's)`, and this checkout's when it differs. A request whose tree is not this
  checkout's says so: `(judged by the expectations it was submitted with, config …; this checkout is tree …)`; one
  without that note ran exactly this checkout's tree. Its
  failure lines speak the verdict's language: a demand whose suite allows failures (`failuresAllowed`) and meets its
  minimums is one line, `realworld/lua engine=native @x64: 27 known failures (allowed; 45 passed, at least 40
  required)`, never `fail`; while the request runs, such a demand's failures print as `fail (allowed): …`. A demand
  that misses its minimums prints its failures as failures.
- **`explain ID…`** prints why each job a request waits for is not running (for an ended request it does not judge:
  `r1265 ended (done); its verdict: npm run gate -- status r1265`, then `items: 0 passed, 1 did not pass (known
  failures included: status judges them by their suites)`; when every job it waits for is running, `nothing blocked:
  its jobs are running; npm run gate -- wait r1265`). A job that waits says what for, for example while bling's
  executor was stopped:

  ```
  spec/native @arm64, 163 items: queued 63 s, rank 3: bling unreachable
  ```
- **`ledger ID…`** prints the required items by outcome, and up to 50 that did not pass: failures (`fail`, `flaky`,
  `timeout`) first, then what could not run (`error`, `not-run`), then what has no outcome yet (`pending`,
  `deferred`), each with the job that gave its outcome (`[j421]`) and its note. When some failed it ends with `why they
  failed: npm run gate -- log ID (a job's log: --job J)`.
- **`log ID [SUITE[@ARCH]] [--tail N] [--item ITEM] [--job J]`** says why a request's items failed, without ssh: for
  each job that gave a failing outcome, its demand, host and items with the error each item's record carries, then the
  last N lines of the job's log (default 40), which the server reads from the host's executor. A demand whose failures
  its suite allows is one line (`N known failures (the suite allows them; …)`) unless it or its job is named. Naming a
  demand (`spec/eh-interp@x64`) shows every one of its jobs, those that passed after those with failures; `--job J`
  shows that job whether or not it passed; `--item` one item (the jobs that ran it). It serves only the
  jobs whose outcomes the request has (its own, those it shared, those whose evidence it took): another request's job
  is refused (`j12 is not a job of r5: …`), as is a demand the request does not have (exit 2). A failing `wait` ends
  with one `log:` line per failing demand.

  Its form, as `test/cli.test.ts` checks it (one failing item, a one-line log):

  ```
  r7 spec/x @x64 (job j3 on uu): 1 item did not pass
    tag: fail: expected 6
    uu:~/ctk-uu/gated/jobs/ab-j3/log, its last 1 lines:
      | boom
  ```

  A log is kept on its host until three days after its job's end; after that `log` says `(no log: its directory is
  gone from uu (pruned three days after its end))`.
- **`cancel ID… [--force]`** cancels the requests. Their jobs stop unless another request waits for them. The client
  says who asks (this worktree's directory name as the requester, and the worktree), and the server refuses a request
  of another requester that came from another worktree, exit 2 (the form `test/server.test.ts` checks):

  ```
  gate: r7 is ada's, from worktree /w/ada, not yours (bo, worktree /w/bo): npm run gate -- cancel r7 --force cancels it anyway
  ```

  Your own requests (your requester name, or sent from this worktree under another `--requester`) are cancelled as
  before; `--force` cancels anyone's. This is a guard against a mistaken id, not access control: the server takes
  the client's word for who it is. Every cancel is in the server's log, refused or not, with
  who asked and whether `--force` was given: `cancel r7 by bo (worktree /w/bo) with --force: the request was ada's,
  from worktree /w/ada`.
- **`hosts`** prints each host's state, how many cores gated may use there and why, its load, and its jobs:

  ```
  uu (x64): up, executor connected; may use 12 of 12 cores; load 0.12 0.03 0.47 of 32 CPUs, sampled 9 s ago; 12 cores beside a timed run
  bling (arm64): up, executor connected; may use 4 of 4 cores; load 0.33 0.21 0.26 of 20 CPUs, sampled 9 s ago
  ```

  Under each host it lists the jobs running there, everyone's. It is for seeing capacity and why work waits; your own
  requests are read with `status`, `explain`, `ledger` and `log`.

All of them exit 0, except `wait` as above, and 2 when the server cannot be reached.

## `server up | down | status | attach HOST`

The deployment named by the configuration's `g.server` and `g.host`s.

- **`up`** starts the server unless it runs. It copies the root `package.json`, the gate's directory and
  `deploy.json` (the configuration's server and hosts) to `ROOT/gated/app/` of every host of the server, then starts
  the server on its host. The server starts its host's executor, and the executors of `sshHosts` over ssh. Exit 0 when
  it runs, 1 when it did not start (the log's last lines are printed), 2 when copying to a host failed. When the server
  already runs, `up` copies nothing, so `gated/app/` is always the code the server runs (an executor it starts again
  later runs that copy): `the server runs (pid N); server up copied nothing, so uu:~/ctk-uu/gated/app is the code it
  runs (…). To run this tree's code: server down, then server up`. The server's state is the scheduler's snapshot
  (`state/scheduler.json`, written whole at most once a second) and each job's item lines (`state/lines/`); a
  restarted server resumes from them. The server hashes the gate's code it runs at start
  (`src/code.ts`: every file of the gate's directory but `test/`, `docs/`, `examples/`, `sim/` and Markdown) and logs
  it: `gated: listening on … (pid N, gate code 9f2c4e…)`.

  ```
  uu: the code and deploy.json (config 919e5c23a43fc157) are in ~/ctk-uu/gated/app
  bling: the code and deploy.json (config 919e5c23a43fc157) are in ~/ctk-arm64/gated/app
  …
  the server runs on uu (pid 4006277); it starts the executors of bling over ssh
  ```

- **`down`** sends SIGTERM (the server saves its state first) and waits up to 10 s: `stopped the server (pid
  4006277); its state is in ~/ctk-uu/gated/state`, or `the server is not running`. Exit 0. The executors outlive it
  for their 30-second grace.
- **`status`** prints whether it runs, the line it logged when it started (which names its gate code), and its log's
  last 15 lines. Exit 0 when it runs, 1 when not.
- **`attach HOST`** runs HOST's executor over ssh from this machine and joins it to the server, until either ends or
  this process gets SIGINT, SIGTERM or SIGHUP (exit 0 for a signal, 1 otherwise). It refuses a host the server
  starts itself (one of `sshHosts`), since two executors of one host would displace each other.

## `config [--json]`

Lists the loaded files in order, each with what it declared, the files it did not load, and totals:

```
$ npm run -s gate -- config
.gate.d/ of /home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/user-guide (config 4c5465a6fc81):
  01-hosts.ts: 3 hosts
  02-data.ts: 1 fetch
  10-suites-packages.ts: 29 suites
  …
  50-campaigns.ts: 1 campaign, 1 timing, 2 proposals
  60-inputs.ts: 2 inputRules
  90-events.ts: 7 events
  not loaded: lib.ts (not NN-name.{js,ts,mjs,mts})
  not loaded: tsconfig.json (not NN-name.{js,ts,mjs,mts})
  120 suites, 1 campaigns, 1 timing families, 2 proposals; hosts laptop, uu, bling; events test, checkpoint, pr, integrate, timing, sweep, campaign
  on request: interp, rv32emu; inert: ttmp/; server: uu (hosts uu, bling); data pins: 18
```

A file that adds rows to events with `g.join` counts them (`45-task.local.ts -> ttmp/…/gate/45-task.ts (this worktree's
own): 3 suites, 1 join, 1 campaign`), and the summary line names each joined row with its file (`events test, …,
campaign (1 row joined: test task/mid-opt,task/spec-memory-native by 45-task.local.ts)`).

`--json` prints the same as an object: `root`, `hash`, `localHash`, `files` (each with `declares`), `ignored`, the
names of the suites, campaigns, timing families, proposals, hosts and events, `joins` (each `{ event, suites, when,
strength, file }`), `inputRules`, `onRequest`, `inert`, `server` and `pins`.

## `link FILE…|DIR` and `unlink [NAME…]`

`link` makes a relative symlink `.gate.d/NN-name.local.EXT` for each `NN-name.EXT` file it is given; a directory means
its `gate/` files (or, without a `gate/` subdirectory, its own numbered files). A file linked already is reported
`(linked already)` and left as it is, so linking a ticket's directory again links only what is new in it. It refuses a
file outside the worktree, a file not named `NN-name.{js,ts,mjs,mts}`, and a name in `.gate.d/` taken by another file
(exit 2). `unlink` removes the
named `.local` links (by their name or the linked file's), or all of them. Both work even when the configuration does
not load, so a stale link can always be removed.

```
$ node vendor/gate/bin/gate.ts link ttmp/T-1
.gate.d/50-b-on-request.local.ts -> ttmp/T-1/gate/50-b-on-request.ts
$ node vendor/gate/bin/gate.ts link ttmp/T-1          # after adding 60-more.ts to ttmp/T-1/gate/
.gate.d/50-b-on-request.local.ts -> ttmp/T-1/gate/50-b-on-request.ts (linked already)
.gate.d/60-more.local.ts -> ttmp/T-1/gate/60-more.ts
$ node vendor/gate/bin/gate.ts link ttmp/T-2          # another ticket's file of the same name
gate: .gate.d/50-b-on-request.local.ts exists already, linked to ../ttmp/T-1/gate/50-b-on-request.ts (gate unlink 50-b-on-request.local.ts first)
$ node vendor/gate/bin/gate.ts unlink
removed .gate.d/50-b-on-request.local.ts, .gate.d/60-more.local.ts
$ node vendor/gate/bin/gate.ts unlink
no .local links in .gate.d/
```

(The second and third commands' lines are in the form `test/toy.test.ts` checks, "link and unlink a ticket's script".)

## Environment

| variable | meaning |
|---|---|
| `CTK_GATED_SOCKET=PATH` | talk to a server socket on this machine (on the server's host, or a test's server) instead of forwarding the configured one over ssh |
| `CTK_GATED_REMOTE_SOCKET=PATH` | the server's socket path to forward, instead of `g.server`'s `socket` |
| `CTK_THIRD_PARTY=DIR` | the third-party directory of jobs on this machine (`--here`), when the host does not set `thirdParty` |

### The server's socket

A client reaches the server through an `ssh -L` forward of the server's unix socket to a temporary local socket,
opened for each command and closed after it. `CTK_GATED_SOCKET` replaces the forward with a local socket. The
commands that need the server refuse a configuration without `g.server`, even with `CTK_GATED_SOCKET` set:

```
gate: the configuration declares no server (g.server in .gate.d/): gated has nowhere to run
```
