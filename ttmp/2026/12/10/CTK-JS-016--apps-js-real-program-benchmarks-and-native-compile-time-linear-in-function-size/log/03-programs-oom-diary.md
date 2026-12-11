---
Title: bench-js-programs out of memory on main — diary
Ticket: CTK-JS-016
Status: active
Topics:
    - javascript
    - benchmarks
    - gate
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "The fix of bench-js-programs running out of heap on origin/main (r3628): cause, measurements, fix, verdict."
LastUpdated: 2026-12-11T00:00:00-05:00
WhatFor: ""
WhenToUse: ""
---

# bench-js-programs out of memory on main — diary

Worktree `compiler-toolkit-wt/js-016-oom`, branch `ctk-js-016/programs-oom` from origin/main 80a7cd2. Scratch:
`/tmp/claude-1000/s/311601399593/scratchpad` (below: `$S`). Chronological, oldest first.

## Step 0 — the request

The coordinator's brief, verbatim (its evidence and task sections):

> Fix a failure on compiler-toolkit's main: the gate suite `bench-js-programs` runs out of memory on origin/main's own
> tree. Small, focused fix; open a PR.
>
> ## Evidence
> Gate request r3628 (origin/main's tree, after PR #60 CTK-JS-016 and #61 CTK-JS-015 were merged): `bench-js-programs`
> on x64 (uu) and arm64 (bling), all 88 items "did not report: killed by SIGABRT: FATAL ERROR: Ineffective
> mark-compacts near heap limit Allocation failed - JavaScript heap out of memory". The command was `node
> --conditions=ctk-source --stack-size=4000 tools/bench-js/bench.ts check --workloads programs --work <dir>`. The check
> builds all 11 real programs (Octane, acorn-parse, semver-many, picomatch-many, cookie-many, react-ssr, …) in one node
> process and exhausts its default heap (~4 GB). It passed for PR #60 (r3552), so #61's bigger generated code probably
> pushed it over. See `npm run gate -- log r3628` and `npm run gate -- ledger r3628`. CTK-JS-017's build agents hit the
> same OOM in their timing runs and worked around it by splitting runs.
>
> ## What to do
> - Find what holds memory: whether it's one program's build or memory kept across programs (modules, caches,
>   profiles, compiled images retained after a program is done). Measure peak heap per program on the laptop
>   (`--trace-gc`, `process.memoryUsage()`, or `/usr/bin/time -v`), with at most `-j4`.
> - Fix it at the cause, the cleanest way: free each program's data before the next one, or build each program in a
>   child process (which also bounds a single program's peak). Raising `--max-old-space-size` alone is a last resort;
>   if you use it, say why. Timing runs (`bench.ts` timing paths) share the build: make sure they get the same fix.
> - The user's rules: "we can break any backwards compatibility that would make the design more elegant / streamlined
>   / composable / consistent"; "minimize test burden … tests really should be focused on the work at hand". So: run
>   the check locally on the laptop for the programs (or the biggest ones), then one gate checkpoint narrowed to
>   `--suites bench-js-programs,test/tools/bench-js` with `--base origin/main`. It runs on x86-64 and arm64; it must
>   pass on both. Use `--detach` and `wait`.

## Step 1 — the failure

`npm run gate -- ledger r3628`:

```
ledger: 176 required items: 0 passed, 0 known failures (suites that allow them), 176 error; 0 recommended or diagnostic
  bench-js-programs @x64: did not report (88 items): killed by SIGABRT: FATAL ERROR: Ineffective mark-compacts near heap limit Allocation failed - JavaScript heap out of memory  [j3629]
  bench-js-programs @arm64: did not report (88 items): killed by SIGABRT: FATAL ERROR: …  [j3630]
```

`npm run gate -- log r3628 --job j3629`: the build got through startup, richards, deltablue, navier-stokes, splay and
crypto, recorded acorn-parse's training run, and died in acorn-parse's build at 4 GB:

```
train: js/acorn-parse N2-INPUTreact.production: recorded in 18138 ms, 204 functions
[1178431:0x7e14000]   550999 ms: Mark-Compact (reduce) 4060.7 (4090.2) -> 4014.4 (4058.2) MB, …
FATAL ERROR: Ineffective mark-compacts near heap limit Allocation failed - JavaScript heap out of memory
```

## Step 2 — is it retention across programs, or one program?

`npm ci` in the worktree, then a scratch probe (`tools/bench-js/mem-probe.ts`, not committed): `buildJs` for each
program in turn in one process, every build, check sizes; after each program a forced `gc()`, then `heapUsed` and the
max RSS so far.

```
node --conditions=ctk-source --stack-size=4000 --expose-gc tools/bench-js/mem-probe.ts $S/work
MEM richards: retained heapUsed 62 MB rss 2613 MB maxRSS 2716 MB (64602 ms)
MEM deltablue: retained heapUsed 61 MB rss 2678 MB maxRSS 2751 MB (87599 ms)
MEM navier-stokes: retained heapUsed 62 MB rss 2701 MB maxRSS 2824 MB (125156 ms)
MEM splay: retained heapUsed 64 MB rss 2701 MB maxRSS 2824 MB (82779 ms)
MEM crypto: retained heapUsed 100 MB rss 3426 MB maxRSS 3668 MB (247765 ms)
train: js/acorn-parse N2-INPUTreact.production: recorded in … ms, 204 functions
FATAL ERROR: Ineffective mark-compacts near heap limit Allocation failed - JavaScript heap out of memory
EXIT 134
```

Nothing is kept across programs (60-100 MB after each). acorn-parse alone, in a fresh process, fails the same way:

```
/usr/bin/time -v node … --expose-gc tools/bench-js/mem-probe.ts $S/work-acorn acorn-parse
[923595:0x1849f000]   256572 ms: Mark-Compact (reduce) 4072.4 (4124.3) -> 3960.4 (4021.7) MB, …
FATAL ERROR: Ineffective mark-compacts near heap limit Allocation failed - JavaScript heap out of memory
	Maximum resident set size (kbytes): 4444112
EXIT 134
```

So a child process per program would not have fixed it: one program's build needs more than the 4 GB heap.

## Step 3 — which stage of acorn-parse's build

`buildJs` instrumented (scratch, reverted): a forced `gc()` and `heapUsed` at each stage, default heap:

```
STAGE acorn-parse plain start: heapUsed 25 MB
STAGE acorn-parse plain translated: heapUsed 46 MB
STAGE acorn-parse plain compileWhole done: heapUsed 848 MB
STAGE acorn-parse plain ours done: heapUsed 1578 MB
STAGE acorn-parse plain ours-wasm done: heapUsed 1579 MB
STAGE acorn-parse pgo start: heapUsed 1578 MB
STAGE acorn-parse pgo translated: heapUsed 1600 MB
STAGE acorn-parse pgo compileWhole done: heapUsed 1125 MB
FATAL ERROR: Ineffective mark-compacts near heap limit …
```

Two findings. (1) At "pgo start" the unprofiled compile's program and its optimized functions (1578 MB) are still
live, after a forced gc: the loop body's `p` stays in the function's frame (an Ignition register) until the next
iteration overwrites it, so the profiled `compileWhole` runs on top of the previous one's 1.5 GB. (2) The profiled
native build (`ours-pgo`) dies by itself, in `buildNative`.

Its stages, one at a time (scratch `tools/bench-js/mem-stages.ts`: forced gc and `heapUsed` after each; the module
dropped after compileWhole; 16 GB heap so it finishes):

```
node … --expose-gc --max-old-space-size=16000 tools/bench-js/mem-stages.ts $W acorn-parse-N1-INPUTacorn acorn-parse-N2-INPUTreact.production.profile.json pgo
LIVE start: 17 MB
LIVE translated: 42 MB
LIVE compileWhole (module dropped): 1097 MB
LIVE clone of p.ir: 1784 MB
LIVE optimizeMid of the clone: 1993 MB
LIVE backend clone: 2616 MB
LIVE compileMid done (asm 26 MB): 2883 MB
```

What `buildNative` keeps live while the backend runs: the whole `WholeProgram` (≈ 1.1 GB: its unoptimized `ir`
≈ 690 MB, and ≈ 400 MB of compileWhole's intermediates: the ign module, the TJS IR, the image, which no build reads),
engines.ts's optimized copy (`optimizedOnce`, ≈ 900 MB), compileNative's own copy (≈ 620 MB) and the backend's working
set (machine IR, …) on top: past 4 GB. CTK-JS-015 (#61) made the code bigger (inline double and string paths), which
took acorn-parse's profiled build over.

## Step 4 — the fix

Keep only what the builds read, and nothing past one compile:

- `apps/js/src/engines.ts`: `buildNative` and `buildWasm` take `BuildInput = Pick<WholeProgram, 'ir' | 'shell'>`
  (all they ever read), exported as a type.
- `tools/bench-js/js.ts`: `compileWholeFor` compiles whole and returns `{ ir, shell }` and the log note: the rest of
  compileWhole's result dies with its frame. `compileBuilds` runs mid's optimizer once, in place on those functions
  (no unoptimized copy beside the optimized one), then each build with `optimize: false`, and writes the compile
  records (`optimizeMid` now measured there, once per compile, as before). Both are functions so that nothing of one
  compile is live during the next (finding 1). `build`, `run` (and so the timing runs, `uu.sh`: `build` then `run
  --no-build`) and `check` all build through `buildJs`, so all get it.

With step 4 only, acorn-parse in one process at node's default heap (`--trace-gc`, the largest heap after a
mark-compact; `/usr/bin/time -v`):

```
build: js/acorn-parse N1-INPUTacorn: captured in 1121 ms, compiled whole in 77312 ms (229 functions), compiled whole with the profile of N2-INPUTreact.production in 139295 ms (…)
MEM acorn-parse: retained heapUsed 71 MB rss 3117 MB maxRSS 4044 MB (247986 ms)
largest heap after a mark-compact: 3362.7 MB (from 3651.7)
```

It passes, but with 3.4 GB live at a 4 GB limit: no room.

## Step 5 — the coordinator's input: Track C's peaks

The coordinator, mid-task: CTK-JS-017 Track C (inlining in tjs, not merged) measured single-program peaks of
profiled native builds on the laptop: crypto 4.0 GB, react-ssr 3.7 GB, deltablue 3.2 GB, splay 2.9 GB; "Design the
fix so it holds after Track C lands, and say in the PR what limit you chose and why."

So step 4's reduction is not enough by itself. Added: `buildJs` builds each workload in a node process of its own
(`buildWorkload`, js.ts run with the job as its argument; its lines on standard error) with
`--max-old-space-size=8192` (`BUILD_HEAP_MB`). 8 GB: twice the largest single-program peak measured (Track C's
4.0 GB, before step 4's reduction); a ceiling, not a reservation (uu has 62 GB, bling 128 GB; one build process per
bench.ts). The child also gives the memory back to the system after each program (RSS stayed at 2.7-3.4 GB in one
process after forced gc's). `buildJs` lost its `log` parameter (the children write their own lines).

Before and after on the same footing, acorn-parse in one process with an 8 GB heap (`--trace-gc`, the three largest
heaps after a mark-compact; scratch probes, the old js.ts copied aside):

```
before (main's js.ts):  4124.7 MB (from 5566.9), 3121.5, 3113.7   max RSS 6137240 kB
after  (buildWorkload): 3368.7 MB (from 4704.4), 1868.8, 1439.1   max RSS 5950696 kB
```

At node's default heap: before, dies (4006 MB live after mark-compact); after, passes (3363 MB).

`cd tools/bench-js && npm test`: `pass 6`, `fail 0` (the fib check end to end on every build, through the children).

## Step 6 — the whole check locally: a second failure behind the first

```
/usr/bin/time -v node --conditions=ctk-source --stack-size=4000 tools/bench-js/bench.ts check --workloads programs --work $S/work-check
build: js/startup 0: …
build: js/richards …  deltablue …  navier-stokes …  splay …  crypto …
build: js/acorn-parse N1-INPUTacorn: captured in 780 ms, compiled whole in 56038 ms (229 functions), compiled whole with the profile of N2-INPUTreact.production …
build: js/react-ssr N1-R20-SEED12345: …
train: js/semver-many N1-K50-SEED70: recorded in 9793 ms, 58 functions
file:///…/packages/backend/src/x64/module.ts:249
    text.push(...(tail ? body : [...pre, ...body, ...post]));
         ^
RangeError: Maximum call stack size exceeded
    at …/packages/backend/src/x64/module.ts:249:10
    at Array.forEach (<anonymous>)
    at emitModule (…/packages/backend/src/x64/module.ts:230:11)
    …
Error: js/semver-many: its build failed (exit 1; its error is above)
	Elapsed (wall clock) time (h:mm:ss or m:ss): 13:40.32
	Maximum resident set size (kbytes): 6035376
EXIT 1
```

acorn-parse and react-ssr build now. semver-many's native build overflows the stack in the x86-64 emitter: a function's
body spread into `push`'s arguments, more lines than the stack holds (its profiled build's assembly is 909228 lines).
On main too, not something the child process brought: main's js.ts (copied aside) on semver-many alone, one process,
same flags:

```
node --conditions=ctk-source --stack-size=4000 --expose-gc tools/bench-js/mem-probe-old.ts $S/work-old-semver semver-many
RangeError: Maximum call stack size exceeded
    at emitModule (…/packages/backend/src/x64/module.ts:230:11)
```

r3628 never got there (it died in acorn-parse first). Fix: `packages/backend/src/{x64,a64}/module.ts` push a
function's lines one at a time (AArch64's emitter had the same spread). The three programs after react-ssr:

```
node --conditions=ctk-source --stack-size=4000 tools/bench-js/bench.ts check --workloads semver-many,picomatch-many,cookie-many --work $S/work-check2
build: js/semver-many N1-K50-SEED7: captured in 404 ms, compiled whole in 29673 ms (58 functions), compiled whole with the profile of N1-K50-SEED70 in 64723 ms (…)
build: js/picomatch-many N1-K300-SEED11: …
build: js/cookie-many N1-K300-SEED3: …
check: 32 of 32 cells print node's output (4 workloads × 8 builds)
	Maximum resident set size (kbytes): 6109068
EXIT 0
```

The gate runs all of them with their outputs; packages/backend's tests join the narrowed checkpoint since its source
changed.

## Step 7 — commits and the checkpoint

Commits 41ccdd3 (backend: push a function's assembly lines one at a time) and ef168a1 (bench-js: a process per
workload, keeping only what the builds read), pushed to `ctk-js-016/programs-oom`.

```
npm run gate -- checkpoint --base origin/main --suites bench-js-programs,test/tools/bench-js,test/packages/backend --detach
uu: copied 3346 files of tree 16fea36948798078 in 10.1 s
gate: bling unreachable: ssh: Could not resolve hostname bling.local: Name or service not known
```

The laptop resolves no `.local` name for bling today (`resolvectl query bling.local`: "No appropriate name servers or
networks for name found"); bling answers by its tailscale name (`ssh manuel@bling hostname`: `bling`). A scratch `ssh`
on PATH for this command only (`$S/sshwrap/ssh`: `manuel@bling.local` → `manuel@bling`, and rsync's bare
`bling.local` → `bling`), no configuration changed. The first try matched only `user@host` and rsync died
(`Error: write EPIPE`); with both forms:

```
PATH=$S/sshwrap:$PATH npm run gate -- checkpoint --base origin/main --suites bench-js-programs,test/tools/bench-js,test/packages/backend --detach
bling: copied 3346 files of tree 16fea36948798078 in 52.2 s
submitted r3806: checkpoint ctk-js-016/programs-oom: 187 items, expected about 15 min (measured times)
```

test/packages/backend joins the two suites of the brief, its source having changed; test/apps/js is left out (the
plan says so): its change is a parameter type (`BuildInput`), and `npm run check` in apps/js passed (tsc).

## Step 8 — r3806, and the coordinator's second input: elastic builds

```
PASS  checkpoint ctk-js-016/programs-oom (r3806) on tree 16fea36948798078 after 22:19: 187 items, 187 run, 0 shared, 0 already proven
pass  test/packages/backend @x64           uu        checks-on 15, checks-off 15
pass  test/tools/bench-js @x64             uu        checks-off 6
pass  bench-js-programs @x64               uu        node 11, node-sparkplug 11, node-jitless 11, ours 11, ours-wasm 11, ign 11, ours-pgo 11, ours-pgo-wasm 11
pass  bench-js-programs @arm64             bling     node 11, node-sparkplug 11, node-jitless 11, ours 11, ours-wasm 11, ign 11, ours-pgo 11, ours-pgo-wasm 11
```

The jobs' wall times (the `#gate in` line's start, the log's mtime): j3809 (x64, uu) 17:49:02 → 18:07:09, 18.1 min
(uu busy with other agents' jobs); j3810 (arm64, bling) 17:44:52 → 17:57:24, 12.5 min. r3628's died at 9.2 min (x64)
and 7.1 min (arm64), out of memory.

The coordinator, mid-task (the user asked why j3810 used one core on bling): make the suite elastic like the workspace
tests — `bench.ts check --jobs N` running up to N children at once, the suite passing `--jobs {jobs}` with `upTo` and a
least `jobs` that keeps today's behaviour; a child's heap limit times N must fit the host's free memory (uu about 42 GB,
bling about 80 GB); the same for bench-js (the kernels) if it is the same code path; one more narrowed checkpoint
`--suites bench-js-programs,bench-js,test/tools/bench-js` after r3806's verdict, its wall time against j3810's.

tools/gate/docs/scheduler.md: memory is planned from the family's measured peak RSS per worker (1.1 × the largest of
its last five jobs), and a suite without `batch` is sized at its start (`{jobs}`), with extras only once measured.
`batch` does not fit: a batch is a set of items (`<build>/<workload>`) and the eight builds of a workload share its
capture and compiles. So:

- `buildJs` is async: a pool of `jobs` workers takes the workloads in order, each a child process (spawn); failures
  are collected and reported together after the others finish.
- `bench.ts`: `--jobs N` (default 1) for `build`, `run` and `check`; the runs stay one at a time.
- `.gate.d/45-bench-js-programs.ts` and `35-suites-bench.ts` (bench-js: the same `buildJs`): `--jobs {jobs}`,
  `jobs: 2` (two builds at once: today's two cores, used), `upTo: 4`: 4 × 8 GB = 32 GB, inside uu's 42 GB and bling's
  80 GB free. Not `memoryHeavy` (it would wait behind every timed run on uu); the scheduler's memory plan, from the
  measured RSS, covers the rest.

`cd tools/bench-js && npm test` (its fib check now with `jobs: 2`): `pass 6`, `fail 0`.

## Step 9 — r3815, the elastic build; the pull request

Commit b07ddcf, pushed. `PATH=$S/sshwrap:$PATH npm run gate -- checkpoint --base origin/main --suites
bench-js-programs,bench-js,test/tools/bench-js --detach`: `submitted r3815: … 449 items, expected about 15 min`.
`hosts` while it ran: each job granted its least, `2 cores, 2–4 workers, 2 now` (a suite without `batch` gets extras
only once its family is measured).

```
PASS  checkpoint ctk-js-016/programs-oom (r3815) on tree bdad42dd7c891efb after 12:51: 449 items, 449 run, 0 shared, 0 already proven
pass  test/tools/bench-js @x64             uu        checks-off 6
pass  bench-js @x64                        uu        node 17, node-sparkplug 17, node-jitless 17, ours 17, ours-wasm 17, ign 17, ours-pgo 17, ours-pgo-wasm 17
pass  bench-js @arm64                      bling     node 17, … ours-pgo-wasm 17
pass  bench-js-programs @x64               uu        node 11, … ours-pgo-wasm 11
pass  bench-js-programs @arm64             bling     node 11, … ours-pgo-wasm 11
```

Wall times (start from `#gate in`, end the log's mtime):

| job | suite | host | one build at a time (r3806) | two at once (r3815) |
|---|---|---|---|---|
| j3810 → j3820 | bench-js-programs | bling | 12.5 min | 8.7 min |
| j3809 → j3819 | bench-js-programs | uu | 18.1 min | 12.7 min |
| j3817, j3818 | bench-js | uu, bling | — | 6.3 min, 2.1 min |

r3628's bench-js-programs jobs died after 9.2 min (uu) and 7.1 min (bling).

PR #65 opened: https://github.com/go-go-golems/compiler-toolkit/pull/65

## Step 10 — GitHub Actions: the gate's recorded plans

The Actions run on b07ddcf (48844076677) failed in tools/gate's tests:

```
not ok 125 - the planner's plans are the recorded ones (fixtures/plans.json)
    the plans differ from fixtures/plans.json in 62 places:
    #21 checkpoint:
      - request 1: checkpoint | bench-js @arm64 required cores 2 listed
      + request 1: checkpoint | bench-js @arm64 required cores 2-4 listed
      …
```

The suites' new `upTo` is meant: `npm run -w tools/gate plans:update` (`19 cases, 132 families`). The diff is the
bench-js and bench-js-programs lines, their two families' definition hashes, and `"upTo": 4`.
`cd tools/gate && node --test test/plans.test.ts`: `pass 2`, `fail 0`. Committed with the fixture.
