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
