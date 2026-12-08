---
Title: 'Diary: tools/gate'
Ticket: CTK-017
Status: active
Topics:
    - tooling
    - testing
    - ci
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-06T19:58:13.121572304-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: tools/gate

## Step 1: The brief, what exists, and the shape of the tool

I read the ticket (the design doc and tasks.md), the scripts it replaces and the runners it has to read, and probed
the two remote hosts. Nothing is built yet; this step records what the existing tools do, the numbers they produce
today, and the decisions that follow from them, before any code.

### Prompt Context
**User prompt (verbatim):** the coordinator's brief, of which the scope is:

> You are building **CTK-017: `tools/gate`**, one TypeScript gate runner for the compiler-toolkit monorepo. It answers
> "does this tree pass?" across the laptop, uu.local (x86-64) and bling (AArch64), with structured result records
> where a missing result fails. It replaces `tools/uu/gates.sh`, `gates.expected`, `sync.sh` and the per-ticket suite
> scripts.
> […]
> ## The user's priorities (2026-12-07)
> - "I overall care about progress on performance and coverage (i.e., being able to build increasingly complex
>   codebases)."
> - They also prefer fewer, larger PRs. CTK-017 lands as **one PR**.
> - The gate should make checks fast and trustworthy, and record coverage (the real-world ladder) as data.
> ## Scope
> Everything in `tasks.md`, per the design. [records from each runner, a node:test reporter, verdicts; the corpus
> runners moved into the repository with git mv; tools/gate with suites and hosts as data, remote execution with a
> per-run copy, npm ci keyed by the lockfile hash, spec data by sha256, a JSON plan over stdin to an agent script,
> process groups; a scheduler within host budgets (uu 12, bling 4, laptop 4) with a per-host lock or queue; the
> tree-hash cache; tiers quick, affected, full; a summary, the run JSON, --md; unit tests, fault injection with fake
> runners, an end-to-end quick run; parity with gates.sh on uu and the bling suite.]
> ## The switch-over waits
> - […] **Don't delete or change `tools/uu/gates.sh`, `gates.expected` or `sync.sh` until the coordinator tells you
>   those branches have merged.** […]
> ## Machine rules […] ## Git: […] **Do not push, open PRs or merge into main.** […]

**Assistant interpretation:** Build `tools/gate` in the `ctk-017/gate` worktree as one branch: record output in every
runner, the corpus runners moved into `apps/c`, the gate itself (suites and hosts as data, an agent per host, a
scheduler, a cache, tiers, output), its tests including fault injection and an end-to-end quick run, and parity runs
against `gates.sh` on uu and the bling suite. Leave the old scripts alone until the coordinator says CTK-015's phases
2 and 3 have merged.
**Inferred user intent:** Gating that agents can trust and run often without hand-written scripts, faster than 13
minutes plus bling, that never prints a pass for a dead runner, and that keeps the real-world ladder's coverage as
data so progress shows.
**Commit (code):** N/A

### What I did
- Read `design-doc/01-tools-gate-what-it-is-what-it-replaces-and-why.md`, `tasks.md`, `AGENTS.md`,
  `tools/uu/{README.md,gates.sh,gates.expected,sync.sh,timed.sh,setup.sh}`, `tools/bench/{README.md,bench.ts,results.ts}`,
  `apps/wasm/src/spec/{main.ts,data.ts}`, CTK-008's `scripts/{11-corpus.ts,12-c-testsuite.ts,13-gcc-torture.ts}`,
  `apps/c/realworld/{realworld.ts,report.ts}`, CTK-015's `scripts/06-a64-suite.sh` and CTK-012's `01-bling.sh`, `05-suite.sh`.
- Probed the hosts (`ssh -o BatchMode=yes manuel@uu.local '. ~/ctk-uu/env; node --version; …'`):
  - uu: node v24.18.0, npm 11.16.0, 24 CPUs for throughput (`nproc`), clang 18.1.8, gcc 11, flock and rsync present;
  - bling: node v26.8.1 (`/usr/local/bin/node`, no env file), npm 11.19.0, clang 18.1.3, gcc 13, flock and rsync;
    `~/ctk-arm64/_third_party` holds the spec data.
- Read the last full gates.sh run on uu, `~/ctk-uu/gates/mid1/` (CTK-015 phase 1 on 060b61f): `results.txt` is
  `test 1249 0`, all ten `spec/*` keys at 18830 / 52811 with 0 failed, `c-testsuite/{interp,native,rv32emu}
  216/217/217`, `torture/* 1455`. The per-workspace `ℹ pass` lines of its `test.log` sum to 1249
  (mid 9+9, rv32 43, toolkit 36+36, c 248+248, query 36+4, tensor 31, typed 35, wasm 255+255, bench 4).
  apps/c with `TK_CHECKS=1` alone is 116 s of the 3 min 46 s.
- Local: `npm ci` in the worktree, 0.5 s ("added 13 packages"); node_modules is 34 MB.
- Tried the reporter injection the gate needs: a custom `node:test` reporter given through `NODE_OPTIONS`
  (`--test-reporter=spec --test-reporter-destination=stdout --test-reporter=$PWD/rep.mjs …`), on two toy test files.

### Why
The design leaves the mechanics open (how npm test reports, how corpora split, how the copy is made); these facts
decide them.

### What worked
- `NODE_OPTIONS` carries `--test-reporter` and `--test-reporter-destination`; the child test processes keep their own
  serializer, and the parent's reporter sees `test:pass`, `test:fail` and `test:summary` events, one summary per file
  and a last one without `file` whose counts equal the spec reporter's `ℹ pass` / `ℹ fail` lines.

### What didn't work
- `NODE_OPTIONS="… --test-concurrency=2" node --test …` → `node: --test-concurrency= is not allowed in NODE_OPTIONS`
  (exit 9): the gate cannot cap node:test's parallelism that way. CPU affinity does it instead (node's default
  concurrency is `availableParallelism() - 1`, which follows the affinity mask).
- `--test-reporter-destination=/dev/null` for the custom reporter: `Error: EINVAL: invalid argument, fsync` at exit.
  The reporter will write its own file and yield nothing, with `stderr` as its destination.

### What I learned
- Not every workspace runs both checks modes (rv32, typed and bench run checks off only; tensor only on; query runs
  one file on). So the gate runs each workspace's own `npm test` and records what it ran, rather than re-deriving the
  commands.
- apps/wasm's `native.test.ts` writes into `apps/wasm/out/native/plain/v1/<script>/`, the same paths the spec runner
  uses; gates.sh never ran them at once. Run concurrently, they would race, so the spec runner needs a `--work`.
- CTK-011's scripts 22, 23 and 40 import CTK-008's `11-corpus.ts` by relative path: moving the harness means moving
  those imports too.

### What was tricky to build
N/A

### What warrants a second pair of eyes
N/A

### What should be done in the future
N/A

### Code review instructions
N/A

### Technical details
- uu throughput CPUs are 0-11 and 16-27 (SMT siblings n and n+16); the reserved group is 12-15/28-31.
- The bling suite (06-a64-suite.sh) runs only apps/wasm's tests (257 per mode on AArch64), `spec:a64` plain and
  checked, and `tools/bench/bench.ts check` (130 cells).

## Step 2: The corpus runners moved into apps/c/corpus; every runner writes records

The corpus runners left the ticket folder (`git mv`, a commit of its own so history and merges follow the files), and
each runner the gate reads gained `--json FILE`: one record per measured thing, `{key, passed, failed, skipped,
detail}`, schema `ctk-records/1`. The spec runner also gained `--work DIR`.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Tasks 1 and 2 of tasks.md: records from the runners, and the corpus scripts in the
repository.
**Inferred user intent:** No gate depends on a ticket folder or on scraping text.
**Commit (code):** 0fc5f53 — "CTK-017: move CTK-008's corpus runners into apps/c/corpus (git mv only; imports fixed
next)"; a48a717 — "CTK-017: records for tools/gate from every runner (--json FILE, schema ctk-records/1); corpus
runners' imports"

### What I did
- `git mv` of CTK-008's `scripts/11-corpus.ts`, `12-c-testsuite.ts`, `13-gcc-torture.ts` to
  `apps/c/corpus/{corpus,c-testsuite,gcc-torture}.ts`, committed alone (0fc5f53).
- Then: the harness imports apps/c by relative path and apps/wasm by package name (`@go-go-golems/ctk-wasm`,
  `…/native`); `THIRD_PARTY` and `repoRoot` re-rooted; apps/c's tsconfig type-checks `corpus/`; CTK-011's
  scripts 22, 23 and 40 import the harness from its new place; apps/c/README.md and CTK-008's README point to it.
- `--json FILE` in `apps/wasm/src/spec/main.ts` (per suite: passed, failed, skipped + unsupported, the failing
  scripts), `apps/c/corpus/c-testsuite.ts` and `gcc-torture.ts` (per engine, outcomes by kind; torture's skipped =
  the tests not for this target), `tools/bench/bench.ts check` (per build), `apps/c/realworld/realworld.ts run|all`
  (per project and engine, `ref` included, with programs built and lines: the ladder's coverage).
- `--work DIR` in spec/main.ts.
- Smoke runs: `c-testsuite.ts --engines interp,native --jobs 2 … 00001 00002 00040` → interp 2 pass + 1 timeout,
  native 3; `gcc-torture.ts --engines interp 2000` → 85 pass; `main.ts v1 i32 f32 --native --work … --json …` →
  2955 passed; `realworld.ts run cjson --engines interp --offline … --json …` → cjson/interp 22/0, cjson/ref 22/0;
  `tools/bench` npm test 4/0; apps/c `test/realworld.test.ts` 6/0.

### Why
A gate must not depend on ticket folders (design §4.3), and records replace the awk scraping that let five dead
runners print "all gates passed".

### What worked
Everything above, first time, except the slip below.

### What didn't work
- My first corpus smoke run included 00040 on the interpreter, which takes its full 120 s timeout: the command hit
  the tool's 2-minute limit and went to the background (it then finished with the expected records).
- Checking that CTK-011's scripts resolve their new import with `node -e "import('./…/23-torture-sjlj.ts')"` ran
  them (they execute at top level): 23 ran 6 programs and 22 ran 20, all passing. Harmless, but a careless check.

### What I learned
`tools/uu/gates.sh` in this branch now points at scripts that moved: it cannot run on this branch. Parity is proven
with gates.sh on main's tree (same compilers) against the new gate on this branch, as the brief says.

### What was tricky to build
N/A

### What warrants a second pair of eyes
Phase 3 (CTK-015, `mid-p3`) may edit the corpus scripts at their old paths; the merge at the switch-over must carry
those edits into `apps/c/corpus/` (git's rename detection should, as the move commit changes nothing else).

### What should be done in the future
N/A

### Code review instructions
`git show 0fc5f53 --stat` (renames only), then `git show a48a717`.

### Technical details
Record schema: `{"schema":"ctk-records/1","runner":"…","records":[{"key":"v1","passed":18830,"failed":0,"skipped":430,"detail":{…}}]}`.

## Step 3: tools/gate: suites and hosts as data, an agent per host, a scheduler, a cache, its tests

The gate itself: `npm run gate -- [quick|affected|full]`. A driver (`gate.ts`) selects suites, copies the tree to each
remote host, starts an agent there (`agent.ts`) with the plan as one JSON line on stdin, reads its events, judges the
records and writes the run record. First real runs worked on the laptop (quick) and on uu; the cache answered a
repeated run in 2 s. Its tests (26) pass, including every fault the brief lists.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Tasks 3–9 of tasks.md.
**Inferred user intent:** see Step 1.
**Commit (code):** 92b75ad — "CTK-017: tools/gate, one gate for the laptop, uu and bling: records, verdicts, an agent
per host, a scheduler, a cache"

### What I did
- Measured how the corpora split (CTK-017 `scripts/01-measure-corpus-split.sh`, on uu, 4 jobs per engine, three at
  once on CPUs 0-5,16-21): torture native 157 s, interp 345 s, rv32emu 378 s; c-testsuite native 44 s, rv32emu 80 s,
  interp 147 s (120 s of it 00040's timeout); every count as gates.sh's (1455 ×3, 216/217/217). The torture compile
  alone (`--compile-only`) is 55 s. So each corpus runs as one suite per engine (each compiles for itself).
- Wrote `tools/gate/`: `types.ts`, `records.ts`, `verdict.ts`, `suites.ts`, `hosts.ts`, `select.ts`, `cache.ts`,
  `schedule.ts`, `lock.ts`, `proc.ts`, `reporter.ts`, `agent.ts`, `gate.ts`, `report.ts`; the workspace in the root
  `package.json` (and `npm run gate`), `tools/gate/out/` in `.gitignore`.
- Tests: `verdict.test.ts`, `schedule.test.ts`, `select.test.ts`, `cache.test.ts`, `faults.test.ts` (a fake repository
  with this gate and `test/fixtures/fake-runner.ts`), `e2e.test.ts` (quick on this repository, change in apps/typed).
- `node tools/gate/gate.ts quick --changed apps/typed/src/index.ts,packages/rv32/src/x.ts --no-cache` → PASS, 5 jobs
  (rv32 43, typed 35, three type-checks) in 8 s.
- `node tools/gate/gate.ts full --hosts uu --suites test/packages/mid,spec/rv32 --no-cache` → PASS in 12 s: copy 1361
  files 1 s, npm ci 1 s, spec/rv32 v1 18830 / v2 52811 in 9 s. The same again without `--no-cache`: both cached, 2 s.

### Why
Design §4–6.

### What worked
- The reporter through NODE_OPTIONS, the agent protocol, flock slots, the per-lockfile node_modules cache on uu
  (`~/ctk-uu/gate-cache/node_modules/aae3016dfed07ad2-linux-x64-node24`), the logs fetched back.
- Fault injection (`node --test test/faults.test.ts`), each failing with its message: a dead runner ("dead on fake:
  exited 1 … Error: the runner died before reporting", "no records", every expected key "no record"), exit 0 with no
  records, garbage records ("record a: passed is not a count"), a failing record, a count below expectation ("4
  passed, expected at least 5"), a timeout ("timed out after 3 s (its process group was killed)", the grandchild
  `sleep` dead), the spec runner's missing data (its message in the log tail), a missing corpus ("missing data: …",
  not started), a failed spec-data step, a failing node:test test through the reporter ("tests/checks-off on fake: 1
  failed (1 passed, 1 skipped)"), missing node_modules in place ("node_modules is missing in …: run `npm ci` there"),
  an unreachable host ("far unreachable, or the copy failed (rsync exit 255): ssh: Could not resolve hostname
  gate-test.invalid …"), and the driver going away (stdin closed: the agent kills the hanging job's group).

### What didn't work
- First test run: 6 of 25 failed.
  - e2e and the node-test fault cases: `(node:1856253) Warning: node:test run() is being called recursively within a
    test file. skipping running files.` — the gate's jobs inherited `NODE_TEST_CONTEXT=child-v8` from the test
    process that started the gate, so their `node --test` ran nothing (and wrote no records: the gate failed them,
    correctly). The agent now deletes NODE_TEST_CONTEXT from its jobs' environment. This would have hit the gate's
    own test suite run by a gate on uu.
  - The unreachable-host message was rsync's last line, "rsync: connection unexpectedly closed (0 bytes received so
    far) [sender]"; the gate now prefers ssh's own line ("ssh: Could not resolve hostname …").
  - A scheduler test expected a wide job to start at 3 while two 4-wide jobs held 8 of 12 CPUs until 6: my
    expectation was wrong. Rewrote the test, and replaced first-fit packing by EASY backfilling (a later job may start
    first only if it cannot delay the first waiting one), which protects long wide jobs from a stream of short ones.
  - A verdict message repeated the records error after "exited 1"; the job verdict now says how it ended and the log
    tail, the records verdict why there are no records.
- A fully cached run returned before cleaning up and left its copy on uu (`~/ctk-uu/gate-gate-20261207-011741-1c8a/tree`);
  removed by hand, and the cached path now cleans up like the rest.

### What I learned
- `test:summary` (node 24, 26) has a last event without `file` whose counts equal the spec reporter's `ℹ` lines; the
  reporter prefers it and falls back to counting `test:pass`/`test:fail` events.
- A process inside node:test's child carries NODE_TEST_CONTEXT; any tool that starts `node --test` from a test must
  clear it.

### What was tricky to build
- Capping node:test's parallelism: `--test-concurrency` is refused in NODE_OPTIONS, so the agent pins itself (taskset)
  to its slot's CPUs; node's default concurrency follows the affinity mask, and every job inherits it.
- Nested runs: the gate's own e2e test starts a gate inside a gate job. It inherits CTK_GATE_SLOT and does not wait for
  the slot its parent holds (it would deadlock otherwise).

### What warrants a second pair of eyes
- The cache is written by the agent on its own judgement (the same `judge()` the driver uses), keyed on the tree hash,
  the suite's JSON and the toolchain. The corpora under `$CTK_THIRD_PARTY` are not in the key.
- `checkNodeModules` compares `node_modules/.package-lock.json` with the lockfile's non-optional entries and versions.

### What should be done in the future
N/A

### Code review instructions
Start at `tools/gate/README.md`, then `types.ts`, `verdict.ts`, `agent.ts`, `gate.ts`. Tests: `cd tools/gate && npm test`.

### Technical details
- Remote layout: `<root>/gate-<run>/{tree,logs,records,work,tmp,.ctk-gate-run}`; `<root>/gate-cache/{node_modules,passed}`;
  `<root>/gate-locks/slot-N.{lock,holder}`.
- The ssh command is constant apart from validated paths: `. ~/ctk-uu/env && cd ctk-uu/gate-<run>/tree && exec node tools/gate/agent.ts`.

## Step 4: First full runs; --hosts semantics; clearer verdicts; hardening

The first full run on bling passed every suite with the bling suite's counts, but the run FAILED: with `--hosts
bling`, every x64 suite was reported "not run" and counted as a failure. Fixed (a restriction asked for is not a
failure), along with a round of hardening and message clean-up found by reading the fault-injection output.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Make the gate trustworthy on real runs before proving parity.
**Inferred user intent:** see Step 1.
**Commit (code):** d6517fe, 0665f97, 9ea9b93, f019689 (see below)

### What I did
- `node tools/gate/gate.ts full --hosts bling --md …` on 92b75ad+changes: test/apps/wasm checks-off 257 / checks-on
  257 (62 s), spec/native v1 18830 / v2 52811 (36 s), spec/native-checked the same (35 s), bench 10 builds × 13
  (1 min 45 s); 2 min 50 s in all, exit 1 because of the "not run" x64 suites.
- d6517fe: suites of an architecture none of the `--hosts` has are *left out* (one line, `leftOut` in the run record,
  no failure); without `--hosts` a suite with no host still fails. spec/data.ts checks an extraction already in place
  against its file counts. README. test/apps/c packed 4 wide.
- 0665f97: the agent SIGKILLs every job group on exit (any exit) and treats a stdout error as the driver gone;
  `tailOf` reads only the last 64 KiB; `test/lock.test.ts` (two slots held, a third agent waits, is told who holds
  them, gets the first freed); ticket scripts 01–03.
- 9ea9b93: one verdict for a job that left no records (how it ended or why it never started, "and no records",
  the expected keys, the log tail); preparation failures quote the log line that looks like an error; the gate's own
  `#gate` header lines stay out of tails. Ticket script 04 prints a fault-injection run.
- f019689: an unreachable host's jobs said "not run: not run: …"; once now.
- The old AArch64 suite on main's tree (618c13f, `git archive` into the scratchpad), CTK-017
  `scripts/02-old-gates-on-main.sh bling … main …` in `~/ctk-arm64/gate-parity-main`: npm test 257/0 and 257/0
  (62 s), spec-plain v1 18830 / v2 52811 (29 s), spec-checked the same (29 s), bench check "130 of 130 cells equal
  clang's results" (104 s); 227 s in all.

### Why
A run the user restricts must not fail for what they left out, and a failure must read as one sentence.

### What worked
- Every bling count of the new gate equals the old suite's (table in Step 5).

### What didn't work
- `node tools/gate/gate.ts full --hosts bling` → `gate full: FAIL: 4 jobs on bling, 16 records, 143926 passed, 3084
  skipped; 2 min 50 s` with 22 lines "not run: … (no x64 host in this run)". Fixed in d6517fe.
- `04-fault-demo.ts` first run: `Error [ERR_MODULE_NOT_FOUND]: Cannot find module '…/gate/ttmp/tools/gate/gate.ts'`
  (one `../` short); fixed.

### What I learned
uu was busy with phase 3's `gates.sh ci corpora` (mid3) when I wanted to start the old gate; I waited for it
(`pgrep -f "[g]ates.sh ci corpora"`, the bracket keeps the pattern from matching its own command line). Its results
differ from main's (c-testsuite 217/218/218, torture 1454/1454/1449): phase 3's work; at the switch the expectations
follow whatever phase 3 lands.

### What was tricky to build
N/A

### What warrants a second pair of eyes
N/A

### What should be done in the future
N/A

### Code review instructions
`git log --oneline 92b75ad..f019689`.

### Technical details
The fault-injection run as the gate prints it (`04-fault-demo.ts`, paths shortened):
```
pass   fake  ok       a 5, b 5 (1 skipped)
FAIL   fake  dead     … dead on fake: exited 1, and no records (the runner wrote no records to …/dead.json); expected dead/a
FAIL   fake  silent   … silent on fake: exited 0, and no records (…); expected silent/a
FAIL   fake  garbage  … garbage on fake: exited 0, and no records (…garbage.json: record a: passed is not a count ("many"))
FAIL   fake  failing  … failing on fake: exited 1 / failing/b on fake: 1 failed (4 passed)
FAIL   fake  below    … below/a on fake: 4 passed, expected at least 5
FAIL   fake  hang     … hang on fake: timed out after 3 s (its process group was killed), and no records
FAIL   fake  nodata   … nodata on fake: exited 1, and no records; tail: Error: no spec test data in /nowhere/v1 …
FAIL   fake  corpus   … corpus on fake: not run: missing data: …/third-party/no-such-corpus/tests
FAIL   fake  spec     … spec on fake: not run: the spec data could not be fetched or checked (exit 1): Error: Cannot find module …
FAIL   fake  tests    … tests on fake: exited 1 / tests/checks-off on fake: 1 failed (1 passed, 1 skipped)
FAIL   fake  ok       … ok on fake: not run: node_modules is missing in …/repo: run `npm ci` there
FAIL   far   ok       … ok on far: not run: far unreachable, or the copy failed (rsync exit 255): ssh: Could not resolve hostname gate-test.invalid
```

## Step 5: Parity on main's tree: every count equal

The old gates on main's tree (618c13f) and the new gate on this branch (whose compilers are main's) report the same
26 counts: npm test, the ten spec keys, the six corpus keys and the benchmark checksums on uu; apps/wasm's tests, the
four AArch64 spec keys and the checksums on bling. The new gate's full run passed in one command, both hosts at once,
in 12 min 22 s while phase 3's gates.sh ran beside it on uu (load average 24); not a clean timing (Step 6).

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Task 10: the same counts as gates.sh and the bling suite on the same tree.
**Inferred user intent:** The new gate is at least as strict before anything is switched.
**Commit (code):** 429c503 — "CTK-017: uu's gate slots are whole cores (0-11, then their SMT siblings 16-27); known
corpus failures shown as such"

### What I did
- Old, uu: `git archive origin/main` (618c13f) into the scratchpad; CTK-017 `scripts/02-old-gates-on-main.sh uu
  … main …` → its own `tools/uu/sync.sh gate-parity-main bash tools/uu/gates.sh`: "all gates passed", exit 0,
  792 s; stages ci 20:29:18, test 20:29:19 (3 min 46 s: "npm test: exit 0, 1249 passed, 0 failed"), spec 20:33:05
  (26 s), corpora 20:33:31 (7 min 23 s), bench 20:40:54 (1 min 34 s: "check: 130 of 130 cells equal clang's
  results"), done 20:42:28.
- Old, bling: the same script's bling part (Step 4): 227 s.
- New: `node tools/gate/gate.ts full --no-cache --md … --json …` on f019689 + the diary: "gate full: PASS: 26 jobs on
  uu, bling, 57 records, 508553 passed, 10969 skipped; 12 min 22 s". bling finished in 2 min 50 s.
- `node ttmp/…/scripts/03-parity.ts --uu-results … --uu-log … --bling-dir … --run new-full.json`: "26 counts, 0
  differ" (table below).
- Saw apps/c's tests take 4 min 47 s in the slot of cores 0-5 (+16-21): uu's slots are now the first and the
  second hardware threads of cores 0-11 (429c503).

### Why
The brief: parity before the switch.

### What worked
Every count equal; every verdict pass; npm test's 1249 from the reporter's records, per workspace and mode, without
reading a log.

### What didn't work
The timing: phase 3's agent started `gates.sh ci test corpora` in ~/ctk-uu/mid3 two minutes into my run (load
average 24.20 at 20:50:05 against 24 throughput CPUs), and my slot was 6 cores. torture/rv32emu took 9 min 40 s
(6 min 18 s in the split measurement).

### What I learned
uu is rarely quiet now; a clean timing needs a moment when no other agent gates there.

### What was tricky to build
N/A

### What warrants a second pair of eyes
The new gate counts npm test per workspace, so its total (1277) includes tools/gate's own 28 tests; the parity row
excludes them.

### What should be done in the future
N/A

### Code review instructions
`ttmp/…/scripts/03-parity.ts`; the run record `tools/gate/out/runs/gate-20261207-014249-f545.json` (not committed).

### Technical details
| host | count | old | new | |
|---|---|--:|--:|---|
| uu | npm test: passed (every workspace, both modes; tools/gate excluded) | 1249 | 1249 | equal |
| uu | npm test: failed | 0 | 0 | equal |
| uu | spec/interp/v1 | 18830 | 18830 | equal |
| uu | spec/interp/v2 | 52811 | 52811 | equal |
| uu | spec/native/v1 | 18830 | 18830 | equal |
| uu | spec/native/v2 | 52811 | 52811 | equal |
| uu | spec/native-checked/v1 | 18830 | 18830 | equal |
| uu | spec/native-checked/v2 | 52811 | 52811 | equal |
| uu | spec/rv32/v1 | 18830 | 18830 | equal |
| uu | spec/rv32/v2 | 52811 | 52811 | equal |
| uu | spec/rv32-emu/v1 | 18830 | 18830 | equal |
| uu | spec/rv32-emu/v2 | 52811 | 52811 | equal |
| uu | c-testsuite/interp | 216 | 216 | equal |
| uu | c-testsuite/native | 217 | 217 | equal |
| uu | c-testsuite/rv32emu | 217 | 217 | equal |
| uu | torture/interp | 1455 | 1455 | equal |
| uu | torture/native | 1455 | 1455 | equal |
| uu | torture/rv32emu | 1455 | 1455 | equal |
| uu | bench check: cells equal to clang | 130 | 130 | equal |
| bling | apps/wasm npm test, checks off | 257 | 257 | equal |
| bling | apps/wasm npm test, checks on | 257 | 257 | equal |
| bling | spec a64 native v1 | 18830 | 18830 | equal |
| bling | spec a64 native v2 | 52811 | 52811 | equal |
| bling | spec a64 native-checked v1 | 18830 | 18830 | equal |
| bling | spec a64 native-checked v2 | 52811 | 52811 | equal |
| bling | bench check: cells equal to clang | 130 | 130 | equal |

26 counts, 0 differ

## Step 6: The affected rule for documents and ticket folders was a false green

While collecting affected-selection examples I looked for code that reads `ttmp/`, to see whether the cache could
leave ticket folders out of its key. It found `apps/query/test/readme.test.ts`, which runs a CTK-003 ticket script
that checks `apps/query/README.md` against the code. So the design's rule ("`ttmp/` and `*.md` select nothing") let
a stale README or a changed checker pass `quick` and `affected`. Fixed in 51bb180, the design deviated from on purpose.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** The affected tier must be conservative: no false greens.
**Inferred user intent:** see Step 1.
**Commit (code):** 51bb180 — "CTK-017: affected selection reaches the tests that read documents and ticket scripts"

### What I did
- `git grep -n "ttmp" -- apps packages tools ':!*.md'`: apps/query/test/readme.test.ts (runs
  `ttmp/2026/12/05/CTK-003--*/scripts/03-readme-blocks.mjs`, which reads `apps/query/README.md`), packages/rv32's
  generated cycle tables and apps/wasm's bench results (name CTK-007 scripts), tools/uu/gates.sh (CTK-008), comments.
- select.ts: a Markdown file in a workspace reaches that workspace's own tests (node-test suites only, not its
  dependents, not the corpora); a file in a ticket folder `ttmp/YYYY/MM/DD/ID--` reaches the workspaces whose
  non-Markdown files name that folder (`git grep --untracked -I -o --null -E` at selection time), everything when a
  file outside the workspaces names it; other ticket files reach nothing. The gate logs which file named it.
- The examples in the gate's tests first used real ticket paths (CTK-003, CTK-008, CTK-017), which made every CTK-017
  diary edit select test/tools/gate; they now use IDs that do not exist (`XYZ-3`).
- A test on this repository: the CTK-003 folder is named by apps/query's README test and reaches apps/query.

### Why
A wrong impact graph is a source of false greens (the design's own words); this one was in the design.

### What worked
- `affected --changed apps/query/README.md --dry-run` → `test/apps/query` only; the CTK-003 script → `test/apps/query`
  (named in apps/query/test/readme.test.ts); a CTK-017 diary file → nothing; a CTK-008 script → everything (named in
  tools/uu/gates.sh, until the switch deletes it). 29 gate tests pass.

### What didn't work
- `node --test test/select.test.ts` after the first edit: `test/select.test.ts(97,53): error TS1005: ',' expected.`
  (an apostrophe in a test title); escaped.

### What I learned
The cache stays keyed by the whole tree, as designed ("this exact tree already passed"): a diary commit after a full
pass misses it. Narrowing the key with the same rules would make a wrong rule a false green twice over.

### What was tricky to build
N/A

### What warrants a second pair of eyes
Reading files whose path is built at run time (not written out) is not seen by the `git grep`; only `full` is
immune. CTK-007 is named by packages/rv32 and apps/wasm data, so edits in that old ticket reach most suites.

### What should be done in the future
N/A

### Code review instructions
`tools/gate/select.ts` (`ticketReaders`, `affected`, `ownTests` in `select`), `test/select.test.ts`.

### Technical details
N/A

## Step 7: The first clean timing; every job on whole cores of its own

With uu quiet (phase 3's gates done), the full tier ran in 10 min 10 s with the run pinned to the first hardware
thread of the 12 throughput cores: better than the old 13 min 12 s on uu plus 3 min 47 s on bling, short of the
design's ~7. The job times showed why: every job's helper threads (GC, clang, node:test's workers) competed inside one
12-thread mask, so each ran well below its speed alone. A host now lists its cores, each with its hardware threads;
the budget is their number, and each job runs under `taskset` on as many whole cores as it is wide.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** The design's goal: a full run in about 7 minutes, within uu's budget of 12.
**Inferred user intent:** Fast, trustworthy checks.
**Commit (code):** f1a0c14 — "CTK-017: every job on whole cores of its own; slots are a count"; b1ca179 — "CTK-017: the
real-world ladder as one suite per project"

### What I did
- `node tools/gate/gate.ts full --no-cache` on 5fa7ae3 (tree 8c163644e06a), uu quiet (load 4.76 falling), slot CPUs
  0-11: "gate full: PASS: 26 jobs on uu, bling, 57 records, 508553 passed, 10969 skipped; 10 min 10 s". bling ended at
  2 min 52 s. The jobs on uu against the split measurement (24 threads, three corpora at once): c-testsuite/rv32emu
  3 min 21 s (80 s), c-testsuite/native 1 min 33 s (44 s), torture/native 3 min 27 s (2 min 37 s), torture/rv32emu
  7 min 54 s (6 min 18 s). The jobs' declared widths sum to about 115 job-minutes: on 12 threads, 9.6 min at best.
- f1a0c14: `Host.cores` (uu: `'0,16'` … `'11,27'`; bling and the laptop: `'0'` … `'3'`) and `Host.slots` a count
  (uu 2). `Cores` in lock.ts hands each job as many cores as it is wide, least loaded first, from an offset by slot
  (the second run on uu starts at core 6); the agent pins itself to all of them and runs each job as
  `taskset -c <its CPUs> …`; the job's log names them (`#gate on CPUs 0,16,1,17`). node:test's concurrency follows
  the job's CPUs, so a test job keeps to its width as well. A gate run inside another's job does not pin.
- Laptop quick, the same change as before: 16 s (8 s before): a width-2 test job now runs node:test one file at a time.
- b1ca179: the ladder as one suite per project manifest (`realworld/<project>`, `all <project>`), keys unchanged.
  The single suite had "about 20 minutes" in the README: invented; the CTK-011 diaries show SQLite's runs at 357–504 s
  each on rv32emu and Lua's 27 suite files at 49–219 s each per engine, with the harness's 4 jobs at most.

### Why
The budget ("uu 12", "about 8–12 jobs per agent") is about how much of uu one agent keeps busy; one thread per core
counted as a CPU wasted the siblings and slowed every job.

### What worked
`taskset -c` as the job's argv prefix keeps the process group (taskset execs the command). 30 gate tests pass,
among them `Cores` (exclusive while the budget holds, offsets, wrapping, least-loaded sharing beyond it).

### What didn't work
- `Cores` first used constructor parameter properties: not erasable syntax (tsconfig erasableSyntaxOnly); plain fields.
- My first `Cores` test expected `'0,1'` where the least-loaded rule gives `'1,2'` (the code was right).
- Twice an apostrophe in a single-quoted test title (`error TS1005: ',' expected.`).

### What I learned
uu's load is seldom quiet now: phase 3 (mid3), mid2 and a timed run (`mid2-rt-kernels`) started while I waited, so the
timing with whole cores waits for a quiet moment.

### What was tricky to build
N/A

### What warrants a second pair of eyes
Two runs at once on uu now share cores (each job pinned; the kernel shares a core's two threads between two runs'
jobs) instead of having disjoint CPU masks.

### What should be done in the future
N/A

### Code review instructions
`tools/gate/lock.ts` (`Cores`), `agent.ts` (step 3 and `runOne`), `hosts.ts`, `test/lock.test.ts`.

### Technical details
N/A

## Step 8: The real-world ladder as data: 28 records, the counts as expectations

The ladder ran through the gate for the first time, one suite per project, on uu with two other agents' gates beside
it: every project passed with CTK-011's last counts, and those counts are now the expectations (coverage as data). It
stays opt-in: about 400 core-minutes, 35 minutes on uu's 12 cores, Lua alone 34 minutes on its 4.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** "coverage (the real-world ladder) recorded as data"; the realworld suite's expectations.
**Inferred user intent:** see Step 1.
**Commit (code):** ad60a61 — "CTK-017: the real-world ladder's counts are expectations now (coverage as data)"; 7520bb3
(a cache-write race: two agents passing the same key shared one temporary name)

### What I did
- `node tools/gate/gate.ts full --hosts uu --suites realworld --md … --json …` on b1ca179 (run
  gate-20261207-021449-bf23), uu's load about 20 (mid2's and mid3's gates.sh, a timed run): "gate full: PASS: 7 jobs on
  uu, 28 records, 335 passed, 0 skipped; 35 min 13 s".
- Per project (interp, native, rv32emu, ref; minutes): cjson 22/22/22/22 (3.2), coremark 5/5/5/5 (1.3), embench
  19/19/19/17 (1.3; ref: "reference build failed" ×2), lua 33/8/33/5 (34; ref: lua and lua-T have no reference,
  clang's `__builtin_setjmp is not supported for the current target`), quickjs 8/8/8/8 (25), sqlite 3/4/4/5 (31),
  zlib 6/7/6/7 (5.7). CTK-011's diaries: SQLite 3/3, 4/4, 4/4, 5/5; Lua 33/33, 8/8, 33/33, 5/5; QuickJS 8/8 each.
- suites.ts: these counts as each project's minimums, the minutes as estimates (the longest start first).

### Why
The brief's priority: coverage recorded as data; a ladder count that drops now fails `--with realworld`.

### What worked
Splitting by project needed no change to the harness (`all <project>` existed); the record keys stayed
`realworld/<project>/<engine>`.

### What didn't work
N/A

### What I learned
Splitting further (by engine) would not shorten the ladder much: 400 core-minutes on 12 cores is 34 minutes; each
engine split would also rebuild the project with ctk-c (Lua's three programs: 16, 35 and 17 s). The harness's cap of
4 jobs stays: SQLite's runs take up to 4.7 GB each (CTK-011).

### What was tricky to build
N/A

### What warrants a second pair of eyes
The minutes were measured under load (about 20 on 24 threads); they order the jobs, nothing else.

### What should be done in the future
A faster interpreter or a cheaper Lua suite would let the ladder join `full`.

### Code review instructions
`tools/gate/suites.ts`, `REALWORLD` and `realworldSuites`.

### Technical details
N/A

## Step 9: The coordinator's crash; a lost agent reported and reaped

The coordinator's session crashed at about 22:05 (uu's clock) and took mine with it. The coordinator's message on
resuming: "The coordinator's Claude session crashed, which stopped you. Resume where you left off … Any run of yours
that was going … died with the ssh connection. Clean up its per-run copy if your tool doesn't do that itself. … What
`tools/gate` should do in this case: report the host as lost, and say whether it leaves an orphan per-run copy or
orphan processes behind. … Keep your uu runs small until those finish. … Record the crash and the recovery in your
diary." I checked what the crash left, then closed the gaps it showed: a lost host is now reported as lost, and what
an agent leaves behind is cleaned up by itself or reaped by the next agent.

### Prompt Context
**User prompt (verbatim):** see Step 1; the coordinator's message is quoted above.
**Assistant interpretation:** Recover, check for orphans, and make the gate handle a dropped connection explicitly.
**Inferred user intent:** A gate that can be trusted when the machine running it dies.
**Commit (code):** 436b6ba — "CTK-017: outside a git checkout a ticket folder's change affects everything"; 75419fa —
"CTK-017: a lost agent is reported as such, and what it leaves behind is reaped"

### What I did
- Before the crash: the whole-core timing run (gate-20261207-025053-be73 on ad60a61) ended "gate full: FAIL: 26 jobs
  on uu, bling, 57 records, 508554 passed, 10969 skipped, 2 failing verdicts; 13 min 44 s" with uu's load at about
  30 (two other agents' gates.sh, the timed run mid2-rt-kernels-2) and mid2's `bench check` on bling. Every count
  equal to Step 5's; the one failure: test/tools/gate, `fatal: not a git repository (or any of the parent
  directories): .git` from Step 6's test of this repository's ticket readers, which ran `git grep` in uu's copy.
  436b6ba: outside a git checkout the readers are unknown, so a ticket-folder change affects everything; the test is
  skipped there with its reason.
- The run that died with the crash: `--hosts uu --suites test/tools/gate` on 436b6ba (gate-20261207-030448-22e3; I
  started it just before the crash, so the command is not in my transcript). On uu it had finished: records at
  22:05:11 ("checks-off" 29 passed, 0 failed, 1 skipped), its cache entry written, its copy removed. The laptop
  had only an empty `tools/gate/out/runs/gate-20261207-030448-22e3/`: the driver died before the run record.
- Checked both hosts for leftovers: every `gate-gate-*` directory held only logs and records; no process had its
  working directory in one; no `tools/gate/agent.ts` ran. Nothing to clean up.
- 75419fa, the lost agent:
  - every agent registers in `<root>/gate-agents/<run>.json` (pid, run directory, tree, copy or not, the process
    group of every child, through a spawn hook in proc.ts);
  - it removes its copy (and work, tmp, its entry) however it exits, from an `exit` handler: a normal end, its
    input ending (a dropped connection, a crashed driver), a crash. Before, an agent whose input ended stopped its
    jobs but left its copy to the 3-day prune;
  - only SIGKILL skips that, so every agent that starts reaps the entries of agents that are gone (`reap.ts`): it
    kills the processes of their recorded groups that still run inside their directories (a group number alone
    could have been reused), removes their copies, and says so (`leftovers` in the run's preparation);
  - the driver reports a lost agent as `<host> lost: the connection dropped (ssh exit 255) | the agent was killed
    (SIGNAL) | the agent exited N, before the run ended`, then asks the host, with the same constant agent command
    and a `ctk-gate-reap/1` request on stdin, what was left: "it left nothing behind", "it left N stray process(es)
    killed, its copy removed now", "its agent still runs there …", or that it could not be checked, and why.
- Fault test and demo: a runner that SIGKILLs its own agent and leaves a grandchild (fake-runner `orphan`):
  `fake lost: the agent was killed (SIGKILL) before the run ended; it left 2 stray process(es) killed, its copy
  removed now`; the grandchild is dead, the copy and the entry gone.
- `--hosts uu --suites test/tools/gate --no-cache` on 75419fa: "PASS: … 31 passed, 1 skipped; 14 s"; afterwards
  `~/ctk-uu/gate-agents/` was empty and the run directory held only logs and records. The same command without
  `--no-cache`: "cached uu  test/tools/gate  checks-off 31 (1 skipped)  (passed 2026-12-07 03:18)", 3 s.

### Why
A gate run is also run by machines that die; what it leaves must not accumulate on a shared host, and the report
must say a host was lost rather than that a job failed.

### What worked
The design's choices held up in the crash: a dropped connection ends the agent's input, and process groups let it
stop every job; the copy was the gap.

### What didn't work
- The fault demo (`scripts/04-fault-demo.ts`) hung for minutes: its host still had the old shape (`jobs: 4,
  slots: [cpus]`; ticket scripts are not type-checked), and the agent's slot loop `for (i = 0; i < slots; …)` with an
  array never ran: it polled forever, for slots nobody held. The agent now refuses a plan whose `cores` or `slots` it
  cannot use (`the plan's host.cores is not a list of CPU lists: …`), tested; the demo is fixed.
- The scratchpad was wiped with the crash (another session uses the directory now): the raw outputs of the old gates
  on main's tree are gone from the laptop; their counts are in Step 5, and the logs are still on the hosts
  (`~/ctk-uu/gates/gate-parity-main/`, `~/ctk-arm64/gate-parity-main/`).
- Redirecting the demo's output into the wiped directory: `no such file or directory: …/scratchpad/ctk017/fault-demo-2.txt`.

### What I learned
uu is shared by three agents' gates and a Csmith campaign; a clean timing needs a moment the coordinator arranges.
Until the switch, other agents' gates.sh do not take the gate's slots.

### What was tricky to build
Telling apart, after the fact, an agent that cleaned up from one that cannot: the copy's removal is the agent's last
act after its jobs are dead, so "copy gone" means "nothing left"; the registry is what a reaper needs when it is not.

### What warrants a second pair of eyes
`strays` in reap.ts matches processes by process group and working directory under the run's directories; a job that
`cd`s outside its tree and leaves its group would escape it.

### What should be done in the future
A clean full-tier timing with whole cores per job, when uu is quiet.

### Code review instructions
`tools/gate/reap.ts`, `agent.ts` (cleanup, registration, the reap request), `gate.ts` (`leftovers`), the fault test
"an agent killed outright…", `scripts/04-fault-demo.ts`.

### Technical details
N/A

## Step 10: The quick tier failed on the laptop in the gate's own tests

The coordinator ran `npm run gate` on 58bd2a0 + cdfd2cf (run gate-20261207-031948-a486): 7 of the gate's tests failed
with `ERR_FS_CP_EINVAL` "Cannot copy …/tools/gate/ to a subdirectory of self …/tools/gate/out/ru…" at
`fakeRepo` (test/faults.test.ts:26). On the laptop the gate runs in place, so the job's TMPDIR (the run directory's
`tmp/`) lay under `tools/gate/out/runs/…`, and `fakeRepo` copied `tools/gate` into a directory inside itself: cpSync
refuses that before its filter applies. On uu and bling every run has its own copy, so it never showed there.

### Evidence and commits
- Fix: a run in place keeps its temporary files under the host's root (`~/.cache/ctk-gate/tmp/<run>` on the laptop),
  removed at its end and known to the reaper; `fakeRepo` copies `tools/gate` entry by entry without `out/` and
  `node_modules/`. 32 gate tests pass; `npm run gate` on the laptop (run gate-20261207-032701-8f44): "gate quick:
  PASS: 10 jobs on laptop, 15 records, 1285 passed, 0 skipped; 5 min 45 s", test/tools/gate 32; no temporary
  directory or reaper entry left in `~/.cache/ctk-gate`.
- The quick tier is quick only for small changes: this branch's diff from main changes root files (`.gitignore`,
  `package.json`, `package-lock.json`), which reach every workspace, and apps/c's tests alone take about 4 minutes on
  the laptop (3 min 41 s here). The README says so.

### Noteworthy decisions or failures
- Correction (by me, prompted by the coordinator) to Step 4 ("at the switch the expectations follow whatever phase 3
  lands") and to my report ("update expectations to phase 3's counts"): torture 1454/1454/1449 on phase 3's tree is a
  drop below 1455 that phase 3 must explain first; the gate's expectations do not go down until phase 3's own report
  accounts for it.

### Remaining requirements and next action
The switch-over, when phases 2 and 3 have merged.

## Step 11: The declared-inputs rework set aside; the switch-over; parity on the merged tree

Two briefs from the coordinator, the second overriding the first. The first ("The user wants fewer heuristics: keep
only declared facts, and make declarations checked") asked for selection without the ticket-folder grep, simple rules
for the root files, and per-suite cache keys from declared inputs enforced on uu and bling. I was partway through it
when the second arrived: "The plan changes, decided by the user: PR the gate in its proven state now, and do the
switch-over before phases 2 and 3 merge. … The declared-inputs rework from my last message becomes a follow-up." So
the rework went onto a branch of its own, `ctk-017/gate` went back to the proven tool (7d4fd49), and the switch-over
happened on top of it.

### Prompt Context
**User prompt (verbatim):** see Step 1; the coordinator's two messages are quoted above.
**Assistant interpretation:** Keep the rework, unfinished, on `ctk-017/declared-inputs`. On `ctk-017/gate`: merge main
and the coordinator's docs, delete the old scripts, update the docs, re-prove parity, write the PR body.
**Inferred user intent:** Get the gate into main now, so phases 2 and 3 merge against it, rather than after them.
**Commit (code):** c7d6541 — "CTK-017 WIP (declared inputs, part 1): …" (on ctk-017/declared-inputs); 8151e48 —
"Merge ctk-docs/coordinator: …"; 60a278a — "CTK-017: the switch-over: tools/gate replaces tools/uu/gates.sh,
gates.expected and sync.sh"

### What I did
- **The rework, as far as it got (c7d6541, WIP; branch `ctk-017/declared-inputs`):**
  - apps/query's README checker copied into `apps/query/scripts/readme-blocks.mjs`, and its test runs that copy (the
    CTK-003 script stays as history, with a note);
  - `tools/gate/refs.ts`, the suite `check/ticket-references` and `test/refs.test.ts`: no workspace's code names a
    path under `ttmp/` (comments, Markdown and data aside; the gate itself exempt). A planted reference fails the
    check; this repository passes it. `ticketReaders` and its git grep are gone, so a `ttmp/` change selects nothing;
  - `tools/gate/roots.ts` and `test/roots.test.ts`: package.json (scripts, added workspaces), package-lock.json
    (workspaces' own entries and links only, else everything; the hoisting model I had begun is dropped), .gitignore
    (untracked paths whose ignore status changed). Tested: this branch's root changes select only tools/gate; a
    version bump everything; a new workspace entry only it; a .gitignore line hiding a read file its workspace;
  - state: 35 tests pass, 2 fail. Their expected lists ("tiers: affected …", "quick, end to end …") lack
    `check/ticket-references`. Not started: declared inputs per suite, per-suite keys, enforcement.
- `git branch --contains c7d6541` listed only `ctk-017/declared-inputs`. Then `git reset --hard 7d4fd49` on
  `ctk-017/gate`. 7d4fd49 is the right base: cdfd2cf (the coordinator's tasks) is its parent, and nothing after it
  needed keeping.
- `git fetch`; `git merge origin/main`: "Already up to date" (main is still 618c13f, the branch's base).
  `git merge --no-ff ctk-docs/coordinator` (06a4d81, two commits of diaries and figure scripts): clean, 8151e48.
- 60a278a, the switch-over:
  - deleted `tools/uu/gates.sh`, `gates.expected` and `sync.sh`;
  - `tools/bench/uu.sh` copies the worktree itself: sync.sh's rsync and excludes, plus `tools/gate/out`, then one ssh
    command that sources `~/ctk-uu/env`. Its quoting was checked locally with the same construction (arguments with
    commas and spaces arrive intact). No timed run was made: that would take uu's timing lock;
  - AGENTS.md's "Where" line, the root README (a tools/gate row, the gates paragraph), `tools/uu/README.md` (scripts,
    paths, budgets, the gates section, history), apps/c's README counts line, and `timed.sh`'s usage line now point to
    `npm run gate`;
  - CTK-012's `05-suite.sh` and CTK-015's `06-a64-suite.sh` start with a pointer to
    `npm run gate -- full --hosts bling`;
  - the expectations are unchanged, main's counts. 32 gate tests pass.
- Parity: I started the old scripts on 8151e48's tree (`git archive 8151e48`, the commit before the deletion),
  through the ticket's `scripts/02-old-gates-on-main.sh` (copies `gate-parity-switch` on uu and bling). The bling
  suite passed (246 s), and uu's stages but the corpora passed (below). Then the coordinator stopped the rerun, with
  the user's agreement: "the application code is identical to 618c13f, where you already proved all 26 counts equal.
  Only the gate itself and the docs changed since. The new gate's full run on the merged tree is the evidence the PR
  needs." I killed the corpora rerun's process group on uu (3419902: its ssh session's bash, gates.sh and the torture
  runner; nothing of phase 3's) and checked that no process had its cwd in the copy. Then I removed both copies and
  the killed run's work directories (`~/ctk-uu/gates/gate-parity-switch/{ct,gt}-work`); the logs stay there. The
  evidence is Step 5's parity on 618c13f, plus `npm run gate -- full` on 60a278a (Technical details).
  `git diff --stat 618c13f 8151e48 -- apps packages tools/bench` shows no compiler change: only the moved corpus
  runners, the spec runner's records and data check, the realworld harness, bench's records and apps/c's README and
  tsconfig.
- The PR body: `various/pr-body.md`.

### Why
- The rework had a branch of its own before anything was reset, and I checked the branch held it.
- No old-script rerun: the compilers are main's, where Step 5 proved the 26 counts equal. 60a278a differs from
  8151e48 only in docs, `tools/bench/uu.sh` and one test line.

### What worked
- Both merges were clean. No conflicts with the docs branch.

### What didn't work
- The old gates.sh on 8151e48's tree (`02-old-gates-on-main.sh uu …/tree switch …`) ended "uu gates.sh: exit 1, 443
  s". Every corpus key read "no result": `Error: Cannot find module '/home/manuel/ctk-uu/gate-parity-switch/ttmp/2026/
  12/05/CTK-008--…/scripts/12-c-testsuite.ts'` (and `13-gcc-torture.ts`). This branch moved those runners into
  `apps/c/corpus/` (Step 2), and main's gates.sh still calls them at their old paths. Step 5 did not see this: it ran
  the old gates on main's own tree. Its other stages passed (npm test 1280 passed, 0 failed; the spec counts; bench
  130 of 130). For the corpora, I put main's three runners (`git show 618c13f:…/scripts/1{1,2,3}-*.ts`) back at
  their old paths in the archived tree, which runs the old runners on this tree's compiler. Then I reran only the
  corpora stage (`gates.sh corpora`; results.txt is truncated per run, so the first run's file was kept aside). The
  coordinator stopped that rerun after 333 s (above). The old `npm test` counted 1280: Step 5's 1249 plus tools/gate's
  31, now a workspace (one test skipped outside a git checkout).
- My own background waiter for the earlier quick run (`until grep -q "^real" …`) would never have ended: zsh's `time`
  prints "… total", not "real". Stopped it.

### What I learned
N/A

### What was tricky to build
N/A

### What warrants a second pair of eyes
- `tools/bench/uu.sh` has not run end to end since it lost `sync.sh`. Only its quoting was checked.

### What should be done in the future
- `ctk-017/declared-inputs`: fix the two expected lists, then the declared inputs, the per-suite keys and enforcement.
- A clean whole-core timing of `full`, on a quiet uu.

### Code review instructions
- `git show 60a278a --stat`; `bash -n tools/bench/uu.sh`; `taskset -c 0-3 node --test tools/gate/test/*.test.ts`.

### Technical details
- `npm run gate -- full --md …` on 60a278a plus the diary and the PR body (tree 15ab9a2c6f9d, run
  gate-20261207-035922-df98): "gate full: PASS: 26 jobs on uu, bling, 57 records, 508556 passed, 10970 skipped; 14 min
  40 s". bling took 2 min 51 s. uu's load average was 20 to 27 throughout: phase 3's `mid3-bench`,
  `gates.sh realworld` and the timed run `mid3-final-kernels`. Afterwards both hosts held only the run's logs and
  records, and no registered agent.
- Every count is main's:
  - uu: npm test 1249 without tools/gate (Step 5's), 1280 with its 31; the ten spec counts 18830 / 52811;
    c-testsuite 216 / 217 / 217; torture 1455 ×3; bench 130;
  - bling: apps/wasm 257 / 257; spec a64 18830 / 52811 on both engines; bench 130.
- The totals differ from Step 5's (508553 / 10969) only by tools/gate's own tests: 31 passed and 1 skipped (git) now,
  against 28 then.
- The old scripts on this tree, before they were stopped, gave the same counts: npm test 1280 / 0, the ten spec
  counts, bench 130 of 130, and the whole bling suite (257 / 257, 18830 / 52811 twice, 130 of 130).
- The PR body: `ttmp/2026/12/06/CTK-017--*/various/pr-body.md`.
