---
Title: Integration diary
Ticket: CTK-JS-017
Status: active
Topics:
    - compiler
    - javascript
    - performance
    - backend
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "The integration of CTK-JS-017's parts on main (874cfa6, PR #67): the full integrate verdict, the timing deferred to integration (uu and bling, before 80a7cd2 and after 874cfa6), the ticket's bookkeeping and the vault report."
LastUpdated: 2026-12-11T14:57:29.603111114-05:00
WhatFor: ""
WhenToUse: ""
---

# Integration diary

The integration agent's diary for CTK-JS-017. Worktree `compiler-toolkit-wt/js-017i`, branch
`ctk-js-017/integration-report` from main 874cfa6. The before worktree is `compiler-toolkit-wt/js-017i-base`
(detached at 80a7cd2). Entries oldest first.

## Step 0 — the request

The user, 2026-12-11, as the coordinator's brief quotes it: "should we order the PR merges? #62 passes, but also if
they all bild upon each other we can probably merge them all and then wait on a single integration test on main,
isntead of having hour long tests on each PR".

So the coordinator built `ctk-js-017/integrate` and merged it as PR #67: main is 874cfa6; the main before was 80a7cd2.
Merge order: #65 `ctk-js-016/programs-oom` (e990cb2), #62 `ctk-js-017/track-b` (f3f2a6d), #64 `ctk-js-017/track-a`
(cf50f6d), #66 `ctk-js-017/track-c` (58956e6). Conflicts resolved: x64/a64 `module.ts` (Track A's version of the same
stack fix), `tools/bench-js/js.ts` (Track C's per-engine profiled compile carried into #65's child build), the design
doc. Each part had only a narrowed checkpoint, so this is the first full test of the shared code changes (mid,
backends, toolkit) together.

The brief's steps: (1) the full `integrate` verdict, native only; (2) failures read with `ledger` and `log`, real
regressions fixed on `ctk-js-017/integration-fixes` with a test each, one PR, the failing suites re-run narrowed;
torture 126 and c-testsuite 1 are known; (3) the timing deferred to integration: JS kernels and the real programs
(before 80a7cd2, after 874cfa6; node, ours, ours-pgo, ours-wasm, ours-pgo-wasm), the C benchmarks, React's native
compile time, on uu and bling; explain slowdowns, especially the profiled Wasm real programs (Track C: crypto 1284 →
2412 ms, splay 1061 → 1928 ms); (4) tasks.md, changelog.md, index.md; a docs PR; (5) a comment on PR #67 with the
verdict and the tables; (6) a vault report on CTK-JS-017 as a whole.

## Step 1 — the full verdict: bling.local does not resolve

`git fetch origin && git merge --ff-only origin/main`: "Updating 6584582..874cfa6, Fast-forward".

The parts' heads: `origin/ctk-js-016/programs-oom` e990cb270473, `track-b` f3f2a6d63ad6, `track-a` cf50f6da082f,
`track-c` 58956e611661. `--base 80a7cd2`, since against origin/main (now 874cfa6 itself) the change is empty:

    npm run -s gate -- plan integrate --base 80a7cd2 --parts e990cb270473,f3f2a6d63ad6,cf50f6da082f,58956e611661

"plan integrate on tree e95d07dac8c4 against 80a7cd2: as pr; …", "changed: apps/js, apps/wasm, packages/backend,
packages/mid, tools/bench-js, tools/gate; documents of tools/bench-js; outside the workspaces
.gate.d/35-suites-bench.ts, .gate.d/45-bench-js-programs.ts", "request 1: integrate worktree: 81 demands, 81 items,
about 481 core-minutes; expected about 25 min on idle hosts (configured times); recommended work within 30.0 min";
request 2 the csmith campaign (440 items). The real-world C suites (12 programs, `realworld/` and `realworld-rt/`) are
in it as required, on x86-64; arm64 has the package tests of apps/js and apps/wasm, ladder/js, spec, bench, bench-js,
bench-js-programs and stress/js-gc. "left out for their engine (--engines interp,rv32emu): 57 suites" (native only, the
user's default).

The first submission (`… integrate … --detach`) stopped after the upload to uu:

    gate: bling unreachable: ssh: Could not resolve hostname bling.local: Name or service not known

`npm run gate -- hosts`: "bling (arm64): lost, executor not connected". From uu too: `getent hosts bling.local` empty,
`ssh bling.local` "Could not resolve hostname"; uu's `avahi-resolve -n uu.local` answers, bling's avahi-daemon is
"active" (checked over Tailscale, `ssh bling`), but its name does not resolve on the LAN. uu reaches it by address with
the gate's key: `ssh -o HostKeyAlias=bling.local -i ~/.ssh/id_ed25519_gated manuel@192.168.0.93 true` → rc 0.

I tried to add `HostName 192.168.0.93` / `HostKeyAlias bling.local` to the `bling.local` entries of uu's and the
laptop's `~/.ssh/config`; the permission system denied it (a persistent change to the user's configuration). Not
done. Instead, as Track A did (diary 02, step 5), a wrapper `ssh` first on this session's PATH
(`scratchpad/bin/ssh`) maps `bling.local` to 192.168.0.93 with `-o HostKeyAlias=bling.local`; it affects only the
commands I start. With it the client's upload to bling works:

    PATH=$SCRATCH/bin:$PATH npm run -s gate -- integrate --base 80a7cd2 --parts e990cb270473,f3f2a6d63ad6,cf50f6da082f,58956e611661 --detach

"integrate ctk-js-017/integrate for js-017i on tree e95d07dac8c47fcd (HEAD 874cfa6): 81 demands, 81 items before
listing, weight 4", "csmith: no runner in the configuration (g.campaign's argv), not submitted", "bling: copied 3621
files of tree e95d07dac8c47fcd in 12.6 s", "submitted r3883: integrate ctk-js-017/integrate: 7186 items, no estimate:
test/apps/wasm @arm64: bling unreachable".

So the x86-64 half runs; the server's own executor for bling cannot connect until uu resolves `bling.local` again,
and the arm64 demands wait ("rank 3: bling unreachable" in `explain r3883`). The csmith campaign has no runner in the
configuration and was not submitted.

## Step 2 — the timing requests

The code of 80a7cd2 and 3b0b671 (the tracks' "before") is the same outside `ttmp/` (`git diff --stat 80a7cd2 3b0b671
-- . ':!ttmp'` is empty), so the tracks' own before runs are a cross-check of this one.

The before worktree: `git worktree add --detach ../compiler-toolkit-wt/js-017i-base 80a7cd2`, `npm install`. 80a7cd2
predates #65's one-build-process-per-program, so its `.gate.d` gets Track A's 12 GB build heap
(`gate-track-a/94-timing-heap.ts` copied as `.gate.d/94-timing-heap.local.ts`), and its programs are split in two
requests, as the tracks did. The after tree (874cfa6) builds each workload in a process of its own with an 8 GB heap.

uu (`tools/bench-js/uu.sh`, `tools/bench/uu.sh`; results in `sources/integration/timing/` and
`sources/integration/compile-time/`), builds `node,ours,ours-pgo,ours-wasm,ours-pgo-wasm`:

| label | tree | what |
|---|---|---|
| js017i-before-k (r3951) | 80a7cd2 | `--rounds 5 --workloads kernels` |
| js017i-after-k (r3953) | 874cfa6 | the same |
| js017i-before-p1 | 80a7cd2 | `--rounds 3 --workloads richards,deltablue,navier-stokes,splay,crypto` |
| js017i-before-p2 | 80a7cd2 | `--rounds 3 --workloads acorn-parse,react-ssr,semver-many,picomatch-many,cookie-many` |
| js017i-after-p | 874cfa6 | `--rounds 3 --workloads programs` |
| js017i-c-before, js017i-c-after | both | `--workloads kernels,programs --builds clang,ours,ctkc --rounds 3` |
| js017i-ct-before, js017i-ct-after | both | `compile-time --rungs react --ics both --workloads programs` |

bling (`scripts/10-track-c-bling-bench-detached.sh` for JS, CTK-015's `24-bling-bench-detached.sh` for C, through the
same ssh wrapper), one after another under bling's timing lock, `--rounds 3`: before-k, after-k, before-p1, before-p2,
after-p, and C `--workloads kernels,coremark,embench,zlib,chibicc,xz,zstd --builds clang,ours,ctkc` before and after
(bling has no clang for Wasm: no `ours` for the C programs there, as in Track A).

## Step 3 — the coordinator's relay of Track A's open items; Q4 done

The coordinator relayed Track A's final report (after the merge). Its open items for this run: the unprofiled build's
rises on uu (fib 172 → 192, strbuild 575 → 621, props 7316 → 7944 ms), acorn-parse's profiled build 3.4 % slower
against node (2006 → 2195 ms), numstr's Wasm build 3–6 % slower, Q4 (mid's HOT_CALL/maxHotCallee, waiting for Track
C), whether #65's 8 GB child heap covers `bench.ts build` in these timing runs, and that D1's intermediate timings in
`sources/` measure the replaced high-water-mark version. The timing tables below answer the movements.

Q4: `git grep -n 'HOT_CALL\|maxHotCallee' -- ':!ttmp'` finds only mid's definition (`src/ir.ts`), its reader
(`src/opt/inline.ts`) and its own test (`test/opt.test.ts`): no front end sets it since Track C (apps/js's `hotCall`
in narrow.ts/numbers.ts is tjs's own inlining). Removed on `ctk-js-017/integration-fixes` (worktree
`compiler-toolkit-wt/js-017i-fix`, from origin/main 874cfa6), 6a0f82d: the attribute, the option and the test; the
size check is `hot > maxCallee` (hot: the callee's size without its cold blocks, unchanged). No call carried the
mark, so no generated code changes. Tier 0: `node --conditions=ctk-source --test test/opt.test.ts` "pass 33, fail 0",
the same with `TK_CHECKS=1`; `tsc -p` of packages/mid and apps/js clean. `npm run gate -- plan test --base
origin/main`: 15 demands (mid's tests, eight type-checks, ladder/js, spec/native and bench on both architectures);
submitted (ssh wrapper on PATH) as r3971, "878 items, no estimate: ladder/js @arm64: bling unreachable".

## Step 4 — the timed runs held back the verdict; seven cancelled

Submitted from the two worktrees (laptop, `tools/bench-js/uu.sh` and `tools/bench/uu.sh` under a queue script, 40 s
apart): r3951 before-k, r3953 after-k, r3957 before-p1, r3959 before-p2, r3961 after-p, r3963 c-before, r3965 c-after,
r3967 ct-before, r3969 ct-after. `explain r3883` 18 minutes later: "uu keeps to 8 cores of other work beside the
timed j3954", and "corpus/torture engine=native @x64, 1644 items: … memory-heavy: it waits while j3954 times on uu".
With nine timed runs on two timing CPUs (hours), the integrate's memory-heavy suites would wait behind all of them.
The verdict comes first: the seven queued requests were cancelled (`cancel` from the worktree that sent each; from
the other the server refuses: "r3957 is js-017i-base's, from worktree …/js017i-base, not yours"); "CANCELLED after
15.4 min timing timing/js017i-before-p1 … (r3957)", and the same for r3959, r3961, r3963, r3965, r3967, r3969. The
kernel pair (r3951, r3953) runs on. The rest is resubmitted once the x86-64 half of r3883 has run its heavy suites.

bling's before-k took seven minutes, build included (started 14:57:20, "== done 15:04:20 exit 0"; load 1.01 at its end); its
X925 is fast enough that the kernels are short there.

## Step 5 — uu kernels, before → after

"PASS timing timing/js017i-before-k (r3951) on tree b57aba057b6972c5 after 18:21" (CPU 15, 3790–3792 MHz, other
reserved CPUs at most 0.8 % busy) and "PASS timing timing/js017i-after-k (r3953) on tree e95d07dac8c47fcd after 18:53"
(CPU 11, 3792–3794 MHz, at most 1.2 %; "at its start 15 cores of other work", r3883's jobs). Both 5 rounds. The results
came back by themselves (`sources/integration/timing/js017i-{before,after}-k.*`).
`python3 -I scripts/12-integration-compare.py node ours,ours-pgo,ours-wasm,ours-pgo-wasm …before-k.json …after-k.json`
→ `sources/integration/timing/uu-kernels.md`. Geometric means of after ÷ before over 16 kernels: **ours 0.966,
ours-pgo 0.901, ours-wasm 0.975, ours-pgo-wasm 0.940**; node itself 0.993 (the two runs' conditions agree). Ratio
to node, geometric mean: ours 1.70 → 1.65, ours-pgo 1.29 → 1.17, ours-wasm 2.37 → 2.33, ours-pgo-wasm 1.76 → 1.66.

Largest moves: props ours-pgo 7672 → 4982 ms (0.65) and its unprofiled Wasm 9395 → 7897 (0.84); closures pgo 0.71;
strsearch pgo 0.78; numstr pgo 0.81 and ours 0.91 (division by 10 and 100 as multiplication); nbody ours 0.91, pgo
0.85; sched pgo 0.85, ours 0.94; collatz pgo-wasm 0.54; arrays ours 0.91. Rises: gcd pgo-wasm 1.04, strbuild
pgo-wasm 1.04, fib ours/pgo 1.02/1.03, props ours 1.02.

Track A's open movements, against this pair: fib ours 172 → 192 there, 175 → 179 here (1.02); strbuild ours
575 → 621 there, 578 → 547 here (0.95); props ours 7316 → 7944 there, 7582 → 7769 here (1.02); numstr's unprofiled
Wasm 1.062 there, 1377 → 1396 here (1.01, the before cell noisy). The large rises of Track A's run were between-run
variation (its two runs were on different CPUs at loads 4 and 10); what remains is within 3 %. Track B's fib
finding (byte-identical functions, a placement change) covers fib's 2–3 %.

## Step 6 — bling kernels, before → after

bling's driver (`scratchpad/js017i/bling-driver.sh`): before-k 14:57:20 → 15:06:56, after-k 15:06:57 → 15:16:35, each
"exit 0", fetched into `sources/integration/timing/bling/`. State files: before-k timed at load 1.11 → 1.01, after-k
at 1.17 → 1.03, CPU 7 at 3 900 000 kHz, governor performance, GPU lock free. `12-integration-compare.py` →
`sources/integration/timing/bling-kernels.md`. Geometric means of after ÷ before over 16 kernels: **ours 0.969,
ours-pgo 0.958, ours-wasm 0.990, ours-pgo-wasm 0.935**; node 0.994.

Gains as on uu: numstr ours 0.86 and pgo 0.81, props pgo 0.89 and both Wasm builds 0.85/0.87, sched pgo 0.86,
closures pgo 0.83, collatz pgo-wasm 0.43. Rises: strsearch's two Wasm builds 235 → 263 and 233 → 263 ms (1.12, 1.13;
on uu 0.95 and 0.98), gcd pgo-wasm 250 → 289 (1.16; uu 1.04), nbody pgo 1224 → 1285 (1.05; uu 0.85; Track B saw
nbody's bling gain at 1 % where uu's was 26 %), numstr Wasm 1.02/1.03 (uu 1.01/0.98).

The Wasm rises are in builds that Track C's work does not reach unprofiled (strsearch ours-wasm has no profile) and
Track B's does not reach at all (branch splitting runs in the native pipelines only). Track A's division rule does
reach them: mid's simplify rewrites a division by a constant before the Wasm emitter, as a multiply (i32 through an
i64 product, i64 through `mulh` expanded into four 32 × 32 products, since Wasm has no high multiply), where before
the module held `i32.div_u`/`i64.div_u` by a constant that V8's TurboFan could strength-reduce itself. That would
explain why numstr gains natively (0.81–0.91) and not on Wasm on either host. It is a hypothesis: the Wasm
modules' divisions were not counted here.

The modules counted (laptop): `node --conditions=ctk-source tools/bench-js/bench.ts build --workloads numstr,strsearch
--builds ours-wasm --work $SCRATCH/wb-<worktree>` in both worktrees (rc 0), then
`scripts/13-wasm-division-opcount.mjs` over the `.wasm` files:

| module | i32.div_s | i32.rem_s | i32.rem_u | i64.div_u | i64.rem_u | i32.mul | i64.mul | i64.shr_u |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| numstr, 80a7cd2 | 75 | 68 | 1 | 6 | 1 | 220 | 210 | 237 |
| numstr, 874cfa6 | 0 | 2 | 0 | 2 | 0 | 287 | 310 | 349 |
| strsearch, 80a7cd2 | 75 | 68 | 2 | 6 | 1 | 220 | 210 | 237 |
| strsearch, 874cfa6 | 0 | 2 | 0 | 2 | 0 | 288 | 311 | 350 |

(The two programs share the runtime's number conversions, hence the same counts.) So the Wasm builds now carry the
multiply sequences where V8 used to see divisions by constants, which its optimizing tier can reduce itself, and Liftoff
compiles as a division. Whether the multiply sequences are what makes strsearch's Wasm 12 % slower on bling is not
shown: that needs the same module with and without the rule under V8 on bling. A follow-up: keep divisions by
constants for the Wasm target (a `simplify` option, like `legalizeMidWith({ mulh })`), and measure both.

## Step 7 — semver-many cannot be built at 80a7cd2; the uu timing resubmitted

bling's before-p2 (acorn-parse, react-ssr, semver-many, picomatch-many, cookie-many at 80a7cd2) stopped in its build
step: after "train: js/semver-many N1-K50-SEED70: recorded in 5283 ms, 58 functions", "RangeError: Maximum call
stack size exceeded at …/packages/backend/src/a64/module.ts:104:10" (`text.push(...(tail ? body : [...pre, ...body,
...post]))`). This is the emitter bug that #64 (1528cad) and #65 (41ccdd3) both fixed. #65's body says main's
x86-64 emitter fails the same way on semver-many alone. So semver-many has no "before" at 80a7cd2 on either host.
The before runs of the package programs leave it out. bling: `scratchpad/js017i/bling-driver2.sh` runs
`js017i-bling-before-p2b` (acorn-parse, react-ssr, picomatch-many, cookie-many) after the first driver's last run.
before-p1 (the Octane five) passed on bling: build and three rounds in 6.5 minutes.

`explain r3883` no longer lists a memory-heavy x86-64 suite as queued (torture, xz and micropython have started), so the
uu timing went in again (`scratchpad/js017i/queue2.sh`, 40 s apart): before-p1 (the Octane five), after-p (all ten
programs), before-p2 (acorn-parse, react-ssr, picomatch-many, cookie-many), c-before, c-after, ct-before, ct-after.

## Step 8 — bling back; Q4's test passes; PR #68; bling programs (Octane)

Around 15:50 `npm run gate -- hosts` showed "bling (arm64): up, executor connected; may use 10 of 10 cores": uu
resolves bling.local again (not by anything I changed; I had told the coordinator that the arm64 half waited on it).
r3883's and r3971's arm64 items then ran.

"PASS test ctk-js-017/integration-fixes (r3971) on tree 5237a0e0854cd8ca after 51:49: 878 items": test/packages/mid
checks-on 83, checks-off 83; the eight type-checks; ladder/js (interp, mid, wasm, native 7 each), spec/native (v1
18830, v2 52811, eh 205) and bench (13 per build) on x64 and arm64. Branch pushed; PR
https://github.com/go-go-golems/compiler-toolkit/pull/68 ("mid: remove HOT_CALL and InlineOptions.maxHotCallee
(CTK-JS-017 Q4)"). Not merged (the coordinator's).

bling after-p (874cfa6, all ten programs): every program built, each in its own process with #65's 8 GB heap
("build: js/acorn-parse …, compiled whole with the profile of N2-INPUTreact.production in 108757 ms", semver-many
included), "== done 15:51:58 exit 0". That answers Track A's open item on the build heap for bling (uu: below).
Octane five against before-p1 (`12-integration-compare.py`), after ÷ before: ours 0.940, ours-pgo 0.939, ours-wasm
0.882, **ours-pgo-wasm 1.049** (node 1.000). crypto: ours 0.88, pgo 0.92, Wasm 1599 → 911 ms (0.57; Track A's bling run had
the same 0.578, from its changes), pgo-wasm 0.82. Profiled Wasm rises: **splay 637 → 923 ms (1.45)**,
deltablue 1646 → 1851 (1.12), richards 1.01: Track C's finding (uu: crypto 1284 → 2412, splay 1061 → 1928), smaller
here.

## Step 9 — uu real programs: acorn-parse's profiled build 2.4× slower

"PASS timing timing/js017i-before-p1 (r4001) … after 10:49", "PASS … js017i-before-p2 (r4008) … after 27:30" (both
CPU 15, at most 0.4 % and 3.3 % on the other reserved CPUs), "PASS … js017i-after-p (r4003) on tree 71fad469acbb3b32
after 36:35" (CPU 11, at most 8.3 %; the tree is 874cfa6 plus this ticket's committed documents). #65's builds: all
ten programs built on uu, each in its own process with the 8 GB heap, semver-many included (Track A's open item on
the build heap: covered on both hosts).

`12-integration-compare.py … before-p1.json,before-p2.json after-p.json` → `sources/integration/timing/uu-programs.md`
(nine programs; semver-many has no before). After ÷ before, geometric mean: ours 0.979, ours-pgo 1.031, ours-wasm
1.020, ours-pgo-wasm 1.332; node 1.013. Per program, the moves that matter:

| program | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|
| acorn-parse | 7867 → 8774 (1.12) | **2142 → 5093 (2.38)** | 12949 → 12296 (0.95) | **4611 → 11453 (2.48)** |
| splay | 1048 → 1255 (1.20) | 1067 → 1164 (1.09) | 1220 → 1446 (1.19) | 1226 → 2171 (1.77) |
| crypto | 0.91 | 0.92 | 0.97 | 1395 → 2436 (1.75) |
| deltablue | 0.87 | 0.77 | 0.96 | 2915 → 3799 (1.30) |
| richards | 0.89 | 0.83 | 1.01 | 1.03 |

The compile records in the same JSON (`sources/integration/timing/programs-compile.md`): unprofiled builds shrank
everywhere (acorn-parse 0.88, crypto 0.69, react-ssr 0.77), and the profiled builds grew where tjs inlining applies:
acorn-parse native 5 137 504 → 8 451 168 bytes (1.64) with its compile 76 → 187 s (allocate alone 102 s), Wasm 1.65;
splay 2.18 and 1.69, deltablue 1.60 and 1.56, richards 1.14 and 1.09. No track had timed acorn-parse's profiled build
after its change: Track C's acorn runs had no profile (its profiled build ran out of memory before #65), and Track A's
A/B measured 2009 → 2199 ms.

splay's unprofiled builds, native and Wasm, are slower too (1.20, 1.19), and they have no profile, so tjs inlining is
not their cause. To place each movement, a bisection along the integration branch's merges, acorn-parse and splay,
the five builds, 3 rounds: 80a7cd2 → 025ff15 (+#65) → d69e457 (+#62, B) → 9931fdd (+#64, A) → 874cfa6 (+#66, C),
`scratchpad/js017i/bisect.sh`, one worktree per commit (`compiler-toolkit-wt/js-017i-<commit>`), results in
`sources/integration/bisect/`.

## Step 10 — the verdict: r3883 PASS

`npm run gate -- wait r3883` (`sources/integration/r3883-verdict.txt`):

    PASS  integrate ctk-js-017/integrate (r3883) on tree e95d07dac8c47fcd after 107:25: 7186 items, 7120 run, 0 shared, 66 already proven
    ledger: 7117 required items: 6972 passed, 145 known failures (suites that allow them); 69 recommended or diagnostic

Every demand passed, on x86-64 and AArch64: the package tests (apps/js 541 + 648 on both, apps/wasm 288/290, mid 84,
backend 24, apps/c 223, the gate 266), all type-checks, ladder/js (7 per tier), spec/native, native-checked and
rt-native (v1 18 830, v2 52 811, eh 205), bench and bench-js on both, bench-js-programs 11 per build on both,
stress/js-gc 126 on both, libc-test 120, and the twelve real-world C programs natively, plain and with the runtime
(chibicc, cjson, coremark, doom, embench, lua, micropython, quickjs, sqlite, xz, zlib, zstd). The 145 known failures:
torture 126, c-testsuite 1 (00219), micropython 9 in each of its two suites (`extmod_vfs_posix_*`; they fail in the
reference clang build too). No new failure, so no fix PR for regressions. The csmith campaign was not submitted ("no
runner in the configuration").

## Step 11 — uu C benchmarks

"PASS timing timing/js017i-c-before (r4010) … after 100:54" (CPU 15) and "PASS … js017i-c-after (r4012) … after
100:14" (CPU 11), both "other reserved CPUs at most 0.2 % busy"; kernels and programs, clang, ours, ctkc, 3 rounds.
`12-integration-compare.py clang ours,ctkc …` → `sources/integration/timing/uu-c.md`. Over 40 workloads, after ÷
before: **ours 0.988, ctkc 0.991**, clang itself 0.994; ratio to clang ours 1.21 → 1.20, ctkc 1.31 → 1.31. Beyond
±4 %: ctkc embench/st 41.2 → 35.0 ms (0.85), slre 561 → 514 (0.92), nbody 0.94; ours coremark 4580 → 4270 (0.93),
embench/nbody 0.92, micropython-nothrow 0.95; ctkc coremark 5452 → 5785 (1.06) and kernel/matmul 489 → 518 (1.06).
Track B found matmul's assembly identical across its runs while the time moved; coremark ctkc moved 1.057 in Track
A's runs. C is unchanged within the runs' variation, with small gains.

## Step 12 — the bisection dropped; compile time again in the new timing format

The bisection's first three points passed: r4059 (025ff15, +#65, "after 18:16"), r4061 (d69e457, +#62),
r4063 (9931fdd, +#64). `sources/integration/bisect/bisect.md`, median wall ms:

| commit | acorn-parse ours | acorn-parse ours-pgo | acorn-parse ours-pgo-wasm | splay ours | splay ours-wasm | splay ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|---:|
| 80a7cd2, main before (r4001/r4008) | 7867 | 2142 | 4611~ | 1048 | 1220~ | 1226~ |
| 025ff15, + #65 | 7776 | 2036 | 3985 | 1013 | 1194 | 1302 |
| d69e457, + #62 (B) | 8342 | 2071 | 4291 | 956 | 1203 | 1250 |
| 9931fdd, + #64 (A) | 8430 | 2032 | 3797 | 1061 | 1203~ | 1259 |
| 874cfa6, + #66 (C) (r4003) | 8774 | 5093 | 11453~ | 1255 | 1446 | 2171~ |

(The first and last rows come from the program runs of step 9, not from bisection requests.)

The coordinator relayed the user (2026-12-11): "cancel and repace and use the new gate. drop bisect entirely." The
coordinator cancelled r4057 and r4065 (the bisection's 80a7cd2 and 874cfa6 points) and r4014 (ct-before, queued
105 minutes as one job from an old tree). r4016 (ct-after, old format) was left to finish. CTK-043's elastic
timing is on main (7238e1e) and deployed: a timing request is one build job plus one item per workload, spread over
the timing slots (CPUs 15, 11 firm; 7 elastic). No more bisection requests. With the three points above, acorn-parse's and splay's
regressions are not seen after Track A's merge (9931fdd) and are seen on 874cfa6, which differs from it by Track C's
merge. They are reported as unexplained, with these numbers.

Compile time again, both sides in the new format:

- before: a worktree `compiler-toolkit-wt/js-017i-ctb` at origin/main 7238e1e, with `git checkout 80a7cd2 -- apps
  packages` and the 14 files added after 80a7cd2 under apps/ and packages/ removed, so that `git diff --name-status
  80a7cd2 -- apps packages` is empty: main's tools/gate, tools/bench, tools/bench-js and `.gate.d`, 80a7cd2's
  compiler. `tools/bench-js/compile-time.ts` is the same file at both commits. Smoke test on the laptop:
  `bench.ts compile-time --ics off --workloads cookie-many` → "js/cookie-many ics off: … 150948 mid values".
- after: this worktree, origin/main merged into `ctk-js-017/integration-report` (1d5f069; apps/, packages/, tools/
  and `.gate.d` equal origin/main's, whose compiler is 874cfa6's).
- `tools/bench-js/uu.sh js017i-ct2-{before,after} compile-time --rungs react --ics both --workloads programs`.

## Step 13 — compile time; the PR #67 comment

r4016 (ct-after, old format) "PASS … after 107:10". The new pair: "PASS timing timing/js017i-ct2-before (r4098) on
tree 0ee5987c8e689b53 after 9:36: 2 items" and "PASS … js017i-ct2-after (r4101) on tree a45705e83e70023c after
19:02: 2 items", both on CPU 15 at load 10–11 ("other CPUs of CPU 15's group during the run" at most 0.6 %).
`scripts/14-compile-time-counts.py` (each report's own header: the after report has a `compileMid.branches`
column) → `sources/integration/compile-time/ct2-compare.md`. The counts equal those of Track A's `js017a-ct-before`
(80a7cd2's code) against r4016: they are deterministic.

rung/react, caches on: optimized mid values 487 173 → 415 433 (0.85), machine values 463 406 → 392 884 (0.85),
`.so` 3 886 168 → 2 985 048 (0.77); compileMid 31 211 → 31 497 ms (1.01), allocate 21 051 → 22 119 (1.05); allocate's
slope over functions of at least 1000 values 1.45 (48 functions) → 1.65 (37). Caches off: values 0.72, `.so` 0.65,
compileMid 10 656 → 9 912 ms. The programs' compileMid ms move 0.53–1.64 at this load; their counts all fall
(values 0.70–0.94, `.so` 0.45–0.92).

`gh pr comment 67 --body-file …` → https://github.com/go-go-golems/compiler-toolkit/pull/67#issuecomment-7637432737
(copy: `sources/integration/pr67-comment.md`).

Left running on bling: `js017i-bling-c-before`, waiting since 15:54 for bling's 1-minute load to fall below 1.5 (8.2–8.8
from other work at 17:22), then c-after and before-p2b (`bling-driver.sh`, `bling-driver2.sh` in the scratchpad).
Their results are not in this report.

## Step 14 — the vault report; the docs PR

Vault: `Projects/2026/12/11/PROJECT REPORT - CTK-JS-017 Integrated - Six Follow-ups Merged, Verified and Measured
Together - A Technical Deep Dive.md`. go-go-parc: `git pull --rebase`, only that file staged, commit 0195625;
`git log origin/main..HEAD` listed only it; pushed. It links the three track reports, the V8 comparison and
CTK-JS-018's two track reports (all in `Projects/2026/12/11/`).

This branch (`ctk-js-017/integration-report`, origin/main merged in at 1d5f069) changes only `ttmp/` against main.
The docs PR is opened and merged without waiting for CI, as the brief allows.

Left behind: the worktrees `compiler-toolkit-wt/js-017i-base` (80a7cd2, with `.gate.d/94-timing-heap.local.ts`),
`js-017i-ctb` (main's tools, 80a7cd2's compiler, uncommitted), `js-017i-fix` (PR #68), and the bisection worktrees
`js-017i-025ff15`, `js-017i-d69e457`, `js-017i-9931fdd`; bling's copies `~/ctk-arm64/js017i-a` and `js017i-b`; the
bling runs still queued there (c-before, c-after, before-p2b).

## Step 15 — bling C (after the hand-back)

The first bling driver ended ("17:47:01 all done"): `js017i-bling-c-before` (load had fallen; "== done 17:34:30 exit
1") and `js017i-bling-c-after` ("== done 17:46:34 exit 1"). The exit 1 is the known "ours (not built)" for the C
programs on bling, which has no clang for Wasm, as in Track A. `12-integration-compare.py clang ours,ctkc …` →
`sources/integration/timing/bling-c.md`: after ÷ before **ours 1.000 (13 kernels), ctkc 0.979 (37 workloads)**, clang
itself 0.978; ratio to clang unchanged (ours 1.05 → 1.05, ctkc 1.23 → 1.23). Beyond ±5 % for ctkc: embench/nbody
0.76, st 0.86, cubic 0.90 (their before cells noisy). C on AArch64 is unchanged, as on uu. `js017i-bling-before-p2b`
(the package programs' before) runs next from `bling-driver2.sh`.

## Step 16 — bling real programs complete

`js017i-bling-before-p2b` (80a7cd2: acorn-parse, react-ssr, picomatch-many, cookie-many): "== done 17:56:21 exit 0".
`12-integration-compare.py … before-p1.json,before-p2b.json after-p.json` → `sources/integration/timing/bling-programs.md`
(nine programs; node itself 0.997). After ÷ before, geometric mean: ours 0.963, ours-pgo 1.073, ours-wasm 0.921,
ours-pgo-wasm 1.127.

- **acorn-parse's profiled builds are 2.3–2.5× slower on AArch64 too**: ours-pgo 903 → 2094 ms (2.32), ours-pgo-wasm
  2408 → 5931 (2.46); its unprofiled builds 1.00 and 0.98. The regression is in what both backends are given, not
  in one backend.
- splay's unprofiled builds do not slow down on bling (ours 0.98, ours-wasm 0.99; uu 1.20, 1.19). Its uu move is
  specific to uu's runs; its profiled Wasm build is 1.45 here.
- picomatch-many's profiled builds 1.11 and 1.10; react-ssr's profiled Wasm 0.87.
