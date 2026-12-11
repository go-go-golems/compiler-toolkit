---
Title: Track B build diary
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
Summary: "The build of CTK-JS-017 Track B (D10): branches on and/or/select of compares split into branch chains before native selection (x86-64, AArch64, RV32), and AArch64's compare redo; tests, timing, the checkpoint, the PR."
LastUpdated: 2026-12-10T18:57:37.128482348-05:00
WhatFor: ""
WhenToUse: ""
---

# Track B build diary

The build agent's diary for CTK-JS-017 Track B. Worktree `compiler-toolkit-wt/js-017b`, branch `ctk-js-017/track-b`,
from 3b0b671 (origin/main 80a7cd2 plus the ticket's design). Laptop: node v24.18.0. Entries are in the order they
happened (oldest first). `$T` is the ticket folder, `$SP` the scratch folder `/tmp/claude-1000/s/311601399593/scratchpad/trackb`.

## Step 0 — the request (abridged)

The coordinator's brief, 2026-12-10: build Track B of CTK-JS-017 end to end, up to an opened pull request: native
branches on combined conditions (packages/backend), design phases B0–B3, decision D10. Decisions (the user,
2026-12-10: "Then build the same way, with light testing / making progress"): every recommendation of the design
stands; no RV32 emulator runs in the gate, native only, RV32 covered by focused unit tests on the selected code; "we can
break any backwards compatibility that would make the design more elegant / streamlined / composable / consistent"
(no shims, each break listed); "minimize test burden … tests really should be focused on the work at hand to make
progress quickly". How to work: this diary; don't edit the ticket's tasks.md, changelog.md, index.md; in the design doc
only Track B's sections; small commits by phase; focused tests in both TK_CHECKS modes; no gate requests during the
work, one checkpoint at the end limited to the reached suites, x86-64 (plus AArch64 for the backend suites, since B2 is
AArch64's), with a few real-world C suites (sqlite, lua); B0/B3 timing on uu and bling only (nbody first, and the C
benchmarks). Finishing: the PR, GitHub Actions green, a vault report, the hand-off.

## Step 1 — reading, and where the pass goes

Read: AGENTS.md, packages/toolkit/README.md and docs/guide.md (§3 edges, §5 mutations, §19 reference), the gate user
guide ch. 1 and 8, the design doc (§1, §6, §8, §9, §10) and the design diary (step 7, script 04 and its nbody output).
Code read: `packages/backend/src/compile.ts` (compileMid's order: legalizeMid, hoist, vectorize, unroll, retdup,
bounds checks and checkOpt, then selection), `rv32/compile.ts` and `rv32/legal/prepare.ts` (the mid passes RV32 runs
before its legalization; apps/wasm's RV32 legalization engine shares `prepareRv32`, so the interpreter checks the IR
selection starts from), the `br` cases of `x64/select.ts:315-345` (REDO: setcc, setcci, settest, ovf), `a64/select.ts:249-267`
(fuse only a single-use compare of the same block) and `rv32/select.ts:175-189` (`fusable`, the same rule as AArch64).

Choices made from the code (the design said "after legalize-mid"):

- **Where:** last of the mid passes, right before selection: in `compileMid` after the bounds checks
  (`splitBranches`, its stage lap `branches`), and at the end of `prepareRv32`. Splitting earlier would hand the
  vectorizer and the unroller loop headers in two blocks; nothing between legalize-mid and selection needs the
  combined form.
- **Option:** `splitBranches` (CompileOptions and RV32's PrepareOptions, default: `opt`), as `vectorize` and
  `overflowBranches` are: the off position is for comparisons (the tests use it to show that what they look for is
  there without the pass).
- **What moves:** only the condition tree (c2, and the and/or/select/compare/constant nodes under it that nothing
  else reads) from the branch's block into the new block, never an operand of a compare (the design's "only the
  compare moves"). A condition defined in another block stays; the selectors redo it (x86-64 already, AArch64 after B2).
- **0/1 values:** `and` is a logical and only on values that are 0 or 1, so its operands must be predicates
  (compares, `i32.eqz`, `i64.eqz`, `ref.is_null`, the overflow predicates), constants 0/1, or combinations of them.
  A select's arm may be any constant (its target directly).
- **Hints:** a branch with a `hint` stays (the hint is about the combined condition; nothing sets one today).
- **Cold:** a new block inherits its predecessor's COLD mark (a split cold branch stays cold, a hot one hot).

## Step 2 — B1: the pass, `packages/backend/src/common/branches.ts`

Written: the rules (and, or, select), a worklist over every `br` that splits again the branches a split makes, `sink`
(the condition tree into the new block, before its branch), `blockAfter` (named `<block>.and`, `.or`, `.then`,
`.else`, cold if its predecessor is). Wired into `compileMid` and `prepareRv32`.

Failures on the way:

- First run of the unit tests: `TypeError: Cannot read properties of undefined (reading '0')` at `split`
  (`branches.ts:104`): the builder's `br` returns the builder (chainable), not the terminator. Fixed: the new
  terminators are read back as `block.terminator`.
- `assert.match(c.kind, PRED)`: "br %15, T(%0, %2), F(%1, %2) branches on i32.add_overflow": my test's regular
  expression lacked the overflow predicates; the pass was right.
- `tsc`: `fn.values(kind)` with a `string` (TS2345): the kinds as a `const` tuple.
- apps/wasm's new test, x86-64: `setl dl … sete al … and edx, eax; test edx, edx; jne` left in the loop
  `while (i < 16 && ((x >> i) & 1) == 0)`: Wasm's `br_if` exits on `i32.eqz` of the and, and compileWasm does not run
  mid's simplify (which turns `br (eqz c)` into a swapped `br c`). Added a fourth rule: `br (i32.eqz x) T F` → `br x F T`
  when x is an and, or or select with no other use; the design doc's §6.2 says so now.
- apps/wasm's `a64.test.ts` ("spec modules compile to text that assembles"): `verify-ssa: f18: 1 problem / jump (jump)
  in next1 uses %1, which does not dominate it`. Wasm's `select.0` spec module, function 18: `br (select 2 3 %0)
  end2(%1), next1()` — both constant arms go to end2, so next1 lost its only predecessor and the verifier rejects an
  unreachable block's use. Fixed: when a constant arm took an edge's place, unreachable blocks are removed
  (`fn.removeBlocks`, from `tk.std.depthFirst`'s reached set). Then every spec module (v1 and v2, plain and checked)
  compiles with `verify` on AArch64 with the split exactly where it compiles without it
  (`$SP/find.ts`: 9068 refusals each way, all of invalid modules); x86-64 the same (step 4).

Tests (both TK_CHECKS modes):

- `packages/backend/test/branches.test.ts`: each rule on a mid function, f(x, y, z) = cond ? x*3+z : y-z with edge
  arguments on both targets, run on the interpreter over 7³ inputs before and after; the shape (every branch on a
  predicate of its own block, no and/or/select left); constant arms; the unreachable target removed; nested forms and
  chains; i64, f64, eqz and overflow predicates; what stays combined (a condition with another use, an and of values not
  0/1, a hinted branch); a compare with another use stays in place; the cold mark carried. 9 tests, pass.
- `apps/wasm/test/branches.test.ts`: Wasm functions on &&, ||, select, nested, a chain of four, a loop, i64 and f64
  compares, with a br_if carrying a value: x86-64 and AArch64 text without setcc/cset with the pass (and with them
  without it); RV32's selected machine IR without setcc/setcci/seqz/snez (and with them without the pass), the RV32
  emulator's outcomes equal to the reference interpreter's (an in-process unit test, not the gate's rv32emu engine);
  the reference outcomes natively on this machine in both builds (differential.ts). Pass.

## Step 3 — B2: AArch64's compare redo

`a64/select.ts`'s `br`: `fuse = (c.uses.length === 1 && c.block === v.block) || REDO.has(lc.kind)`, REDO = setcc,
setcci, settst (x86-64's set without its `ovf`, which AArch64 expands; float compares are not redone on either target).
A compare with another use was `cset w1, lt; cbnz w1`; now `cmp w0, #5; cset w1, lt; cmp w0, #5; b.lt` (the cset
stays for its other use). Test: apps/wasm's branches.test.ts, "AArch64: a compare whose value is also used elsewhere
is done again by its branch".

## Step 4 — local correctness checks (laptop, not timing)

- apps/js kernels natively with `--check` (node's output): nbody, mandel, sched, props, strsearch at N = 20, and nbody
  at N = 2000 compiled with its profile: "same output as node" each.
- `$T/scripts/06-short-circuit.c` (&&, ||, ?: over int, int64, double, a pointer scan; one checksum): `cc -O2`,
  `ctk-c --run --engine native` and `--engine interp` all print 11845927515923351283.
- `npm test` in packages/backend: pass 23, fail 0, both modes.
- apps/wasm: native, a64, fold, signed, layout, regalloc-edges, statbase, rv32-legalize tests: 57 pass, 1 fail (the a64
  verify failure of step 2, fixed there).

## Step 5 — what the split does to nbody (laptop counts, `$T/scripts/05-split-census.ts`)

nbody (N = 10 source, profile of a training run at N = 2000: `npm run -s js -- profile $SP/nbody-train.js -o
$SP/nbody.prof.json`), compiled whole, after mid's optimizer; `$T/sources/05-split-census-nbody.txt`:

| | branches | on a compare of its block, one use | on i32.and | on i32.or | on select |
|---|---:|---:|---:|---:|---:|
| mid before the split (legalized) | 7 537 | 5 461 | 836 | 326 | 306 |
| mid after the split | 8 674 | 7 518 | 507 | 0 | 12 |

(the 507 ands left are bit tests, `and` of a value and a constant, not of compares.)

| target | setcc / cset | conditional branches | instructions |
|---|---:|---:|---:|
| x86-64, split off | 2 485 | 8 624 | 109 925 |
| x86-64, split on | 671 | 9 771 | 105 141 |
| AArch64, split off | 2 483 | 7 770 | 110 441 |
| AArch64, split on | 677 | 8 907 | 107 976 |

## Step 6 — B0: the timing before, shared with tracks A and C

Submitted from a worktree of origin/main (`compiler-toolkit-wt/js-017b-base`, detached at 80a7cd2):
`tools/bench-js/uu.sh ctk-js-017b-uu-js-before --rounds 5 --builds node,ours,ours-pgo --workloads kernels --detach` →
r3569. Mistake: uu.sh passes everything after the label to the benchmark (`gate.ts timing … -- "$@"`), so `--detach`
would have reached bench.ts as an unknown option on uu; cancelled. Resubmitted without it in the background (r3571),
and the C benchmarks (`tools/bench/uu.sh ctk-js-017b-uu-c-before --rounds 3 --builds clang,ours,ctkc --workloads
kernels,programs`, r3573). Also a mistake: my log file name in the shared scratch folder (`uu-c-before.log`) was the one
track A's agent uses; its lines and mine mixed. Mine are `trackb/`-prefixed from here on.

Then `pgrep -af "gate.ts timing"` and bling's `~/ctk-arm64/results/` showed the other tracks' runs of the same
compiler (3b0b671 = 80a7cd2's code), queued for hours of uu's one timing CPU:

- track A: `js017a-c-before` (uu, `--workloads kernels,programs --builds clang,ours,ctkc --rounds 3`, the same as my
  C request), `js017a-before` (uu, bench-js, rounds 3), `js017a-bling-c-before`, `js017a-bling-before` (bling);
- track C: `ctk-js-017c-uu-before` (uu, bench-js, `--rounds 5 --builds node,node-sparkplug,ours,ours-pgo,ours-wasm,ours-pgo-wasm`),
  `ctk-js-017c-bling-before` (bling).

Their "before" is mine (the same code), so I cancelled r3571 and r3573 rather than queue duplicates: the before
numbers of this track are track A's C runs and track C's JS runs, read from their worktrees' `sources/` when they land.
My "after" runs use the same options.

## Step 7 — B3: the timing after, submitted; the checkpoint

On 8bfb12c (B1, B2, the design and the diary; pushed to `origin/ctk-js-017/track-b`):

- uu: `tools/bench-js/uu.sh ctk-js-017b-uu-js-after --rounds 5 --builds node,ours,ours-pgo` → r3579;
  `tools/bench/uu.sh ctk-js-017b-uu-c-after --workloads kernels,programs --builds clang,ours,ctkc --rounds 3` → r3581
  (track A's js017a-c-before options).
- bling: `ttmp/2026/12/09/CTK-JS-008*/scripts/01-bling-bench-detached.sh start . js017b-js ctk-js-017b-bling-js-after
  --rounds 3 --builds node,ours,ours-pgo --workloads kernels,richards,deltablue,navier-stokes,splay,crypto` (pid
  3425084; track A's js017a-bling-before-k options) and `ttmp/2026/12/06/CTK-015*/scripts/24-bling-bench-detached.sh
  start . js017b-c ctk-js-017b-bling-c-after --workloads kernels,programs --builds clang,ours,ctkc --rounds 3` (pid
  3426087; track A's js017a-bling-c-before options).

The checkpoint: `npm run gate -- plan checkpoint --base origin/main` selected 32 demands (the workspaces' tests and
type-checks, ladder/js, spec/native, bench, bench-js, bench-js-programs, stress/js-gc, realworld doom/lua/sqlite/zstd
natively, arm64 for the suites that run there). Narrowed as the brief says: real-world C to lua and sqlite, and two C
corpora added because a branch rewrite is exactly what they catch:

    npm run gate -- checkpoint --base origin/main \
      --suites 'test/*,typecheck/*,ladder/js,spec/native,bench,bench-js,bench-js-programs,stress/js-gc,realworld/lua/native,realworld/sqlite/native' \
      --also corpus/torture/native,corpus/c-testsuite/native --detach
    → submitted r3585: checkpoint ctk-js-017/track-b: 3805 items, expected about 1 h 45 min

`--arch x64` does not narrow a verdict event (plan.ts uses `o.arch` for timing only), so every suite that has an arm64
host runs there too (test/apps/wasm, test/apps/js, ladder/js, spec/native, bench, bench-js, bench-js-programs,
stress/js-gc): B2 is AArch64's, and all of these compile through the AArch64 backend.

At 12 minutes the ledger had one failure, on both architectures:

    bench-js-programs @x64: did not report (88 items): killed by SIGABRT: FATAL ERROR: Ineffective mark-compacts near heap limit Allocation failed - JavaScript heap out of memory  [j3614]

The job's log: the build of every real program in one process reached node's 4 GB heap while building acorn-parse
(after richards … crypto). Not this change: track A's `js017a-before` (r3563, tree 50ad3a06, origin/main's code) failed
the same way ("FATAL ERROR: Ineffective mark-compacts near heap limit … Aborted (core dumped) $n $runner build"), as did
track C's `ctk-js-017c-uu-before` (r3567) and both tracks' bling builds of the programs; they split their runs into
kernels and program groups. To have the suite's own evidence on origin/main, from the base worktree:
`npm run gate -- test --base origin/main --also bench-js-programs --detach` → r3628.

My JS timing r3579 (every workload in one build) would have died the same way: cancelled, and resubmitted as two
requests like track C's: `ctk-js-017b-uu-js-after-k` (`--workloads kernels`, r3631) and `ctk-js-017b-uu-js-after-p1`
(`--workloads richards,deltablue,navier-stokes,splay,crypto`, r3633), both `--rounds 5 --builds node,ours,ours-pgo`;
their before is track C's `ctk-js-017c-uu-before-k` and `-p1` (r3622 and r3626; same rounds). The larger programs
(acorn-parse, semver, picomatch, cookie, react-ssr) are not timed by this track.

r3628 (origin/main's tree b57aba05, `--also bench-js-programs`): "FAIL after 9.2 min … bench-js-programs @x64: error
(did not report: killed by SIGABRT: FATAL ERROR: Ineffective mark-compacts near heap limit Allocation failed -
JavaScript heap out of memory)", and the same @arm64. The suite fails on origin/main as it does on this branch: a
known failure of main (the program builds share one node process and its 4 GB heap), not of Track B.

## Step 8 — an interruption, and what survived it

The session was cut off by an API connection error (ECONNREFUSED); the coordinator relayed the user's "continue". The
gate clients I had left waiting in the background died with it (each log ends with "gate: the connection closed",
exit 2), so the timing results were not copied back. The requests themselves ran on the server to their end
(`npm run gate -- status`):

- r3581 timing ctk-js-017b-uu-c-after: PASS after 48.2 min;
- r3631 timing ctk-js-017b-uu-js-after-k: PASS after 49.6 min; r3633 ctk-js-017b-uu-js-after-p1: PASS after 53.5 min
  (both on tree 5ab55ab7: 8bfb12c plus this diary, a change only under ttmp/);
- r3585 checkpoint: FAIL after 82.7 min (step 9).

The results were fetched by hand from uu: `rsync -a manuel@uu.local:ctk-uu/results/<label>.* $T/sources/timing-b/`
for my three runs and the befores they compare with (track C's ctk-js-017c-uu-before-k and -p1, track A's
js017a-c-before).

## Step 9 — the checkpoint's verdict: r3585

    FAIL  checkpoint ctk-js-017/track-b (r3585) on tree 291df19edd289f62 after 82:44: 3805 items, 3805 run, 0 shared, 0 already proven
    ledger: 3805 required items: 3502 passed, 127 known failures (suites that allow them), 176 error

Every suite passed except bench-js-programs, the known failure of origin/main (step 7, r3628: the same OOM on
origin/main's own tree):

| suite | x64 (uu) | arm64 (bling) |
|---|---|---|
| test/packages/backend | pass, 24 + 24 | — |
| test/apps/c | pass, 223 + 223 | — |
| test/apps/wasm | pass, 283 + 283 | pass, 285 + 285 |
| test/apps/js | pass, 523 + 626 | pass, 523 + 626 |
| test/apps/workbench, test/tools/bench, test/tools/bench-js | pass | — |
| typecheck (7 workspaces) | pass | — |
| ladder/js | pass, interp/mid/wasm/native 7 each | pass |
| spec/native | pass, v1 18830, v2 52811, eh 205 | pass, the same |
| bench | pass, 13 builds × 13 kernels | pass |
| bench-js | pass, 8 builds × 17 | pass |
| stress/js-gc | pass, 122 | pass, 122 |
| realworld/lua/native, realworld/sqlite/native | pass (lua 8 + 35 ref, sqlite 4 + 5 ref) | — |
| corpus/torture/native | pass, 1518 (126 known failures) | — |
| corpus/c-testsuite/native | pass, 219 (1 known failure) | — |
| bench-js-programs | FAIL: OOM building the programs (also on origin/main, r3628) | the same |

The real programs that suite would have checked were partly covered by the timing runs, whose runner checks every
cell's output: richards, deltablue, navier-stokes, splay and crypto on ours and ours-pgo, on uu (r3633) and bling.
acorn-parse, semver-many, picomatch-many, cookie-many and react-ssr were not run natively by this track.

## Step 10 — B3: the timing, before → after

### uu, JS (bench-js, `--rounds 5 --builds node,ours,ours-pgo`; before: track C's ctk-js-017c-uu-before-k and -p1)

Run time ÷ node's (lower is faster):

| workload | ours | ours-pgo |
|---|---|---|
| nbody | 32.71 → 31.35 | **12.41 → 9.14** |
| props | 26.41 → 27.27 | 27.12 → 22.97 |
| sched | 25.94 → 25.13 | 18.35 → 17.29 |
| closures | 6.04 → 5.72 | 4.30 → 3.41 |
| arrays | 6.63 → 6.14 | 2.64 → 2.75 |
| strbuild | 6.48 → 6.15 | 5.01 → 4.59 |
| numstr | 1.61 → 1.56 | 1.38 → 1.21 |
| fib | 0.51 → 0.59 | 0.52 → 0.52 |
| crypto | 8.43 → 7.86 | 3.24 → 2.95 |
| richards | 11.81 → 10.90 | 9.37 → 8.96 |
| deltablue | 20.76 → 19.64 | 16.68 → 16.83 |
| navier-stokes | 8.71 → 8.24 | 2.24 → 2.22 |
| splay | 2.17 → 2.14 | 2.02 → 2.04 |

Geometric mean of after ÷ before run times: kernels ours 0.983, ours-pgo 0.942 (16); Octane ours 0.952, ours-pgo
0.979 (5). The rest (collatz, gcd, loop, mandel, primes, series, strsearch, trycatch) within ±3 %.

**fib ours, +17 % (171 → 201 ms; samples 173–175 before, 200–206 after):** fib's code is the same. `npm run js -- asm
fib.js 'fib#direct' --whole -O` on the base worktree and on this branch: no difference (also fib#call and
run#direct). What moved is its address: assembled, `__ctkw_f280` (fib#direct) is at 0x4b650 before and 0x496b0 after
(the module's text 314 535 → 306 439 bytes), 16 and 48 bytes into a 64-byte line. CTK-015 measured the same kind of
effect (sieve, 1.43× from moving by one function). ours-pgo's fib, placed elsewhere, is unchanged (175 → 176).

### uu, C (tools/bench, `--workloads kernels,programs --builds clang,ours,ctkc --rounds 3`; before: track A's js017a-c-before)

Ratios to clang -O2, 40 workloads (`sources/timing-b/c-uu-before-after.md`): geometric mean of after ÷ before 0.996
(ours), 1.003 (ctkc). Faster: coremark ours 1.029 → 0.964, slre 1.269 → 1.211 (ours) and 1.264 → 1.125 (ctkc),
micropython 3.200 → 3.126 and micropython-nothrow 1.270 → 1.193 (ours), sieve 1.447 → 1.391 (ours). Slower by more
than 2 %: chibicc ctkc 0.815 → 0.923 (noisy), matmul ctkc 1.014 → 1.077, wikisort ctkc 3.497 → 3.607 (noisy) and ours
1.190 → 1.220, jacobi2d 1.147 → 1.171 / 1.112 → 1.139, qrduino ours 1.211 → 1.230.

matmul and fib: `bench.ts build --workloads matmul,fib --builds ctkc,ours` in both worktrees gives the same assembler
(`diff` of `ctkc/matmul.s`, `ours/matmul.s`, `ctkc/fib.s`, `ours/fib.s`: 0 lines; no setcc to split). So matmul
ctkc's +6 % and fib's +2 % are between-run variation of identical code, which bounds what the other small changes in
this table can be read as.

### bling, JS (`--rounds 3 --builds node,ours,ours-pgo --workloads kernels,richards,deltablue,navier-stokes,splay,crypto`; before: track A's js017a-bling-before-k)

Geometric mean of after ÷ before run times over 21 workloads: ours 1.010, ours-pgo 0.983. richards 10.53 → 9.54 /
7.78 → 6.88, sched 17.88 → 16.83 / 12.38 → 11.30, deltablue 16.61 → 15.67 / 12.08 → 11.12, crypto 6.30 → 5.65 /
2.98 → 2.75; closures, props, arrays −3 to −7 %. nbody: 25.90 → 24.72 (ours), 8.94 → 8.90 (ours-pgo; 1 222 → 1 214
ms). series and mandel "ours" (0.39 → 0.57, 0.56 → 0.67) are runs of 3–8 ms less a startup that moved by 1.1 ms
(3.33 → 2.23); their wall times differ by under 5 %.

Why nbody gains 26 % on uu and 1 % on bling: the hot function's code changes alike on both targets (`advance#direct`,
profiled: x86-64 18 450 → 16 915 instructions, AArch64 15 866 → 15 040; setcc/cset 698 → 52 on both; conditional
branches 1 682 → 2 005 and 1 230 → 1 553). Not resolved here: the X925 may absorb `cset; cset; and; cbnz` better than
uu's core absorbs `setcc; movzx; setcc; movzx; and; test; jne`, or part of uu's gain is placement, as fib's loss is.

The bling C runs (`ctk-js-017b-bling-c-after`, and track A's `js017a-bling-c-before`) died building the real
programs: two builds fetched freedoom into the same `_third_party/archives/freedoom-0.13.0.zip.part` at once ("ENOENT:
… rename …zip.part", and track A's "sha256 b754…, the manifest says 3f9b…; the archive was deleted"). Rerun with the
kernels only, before and after. bling.local had stopped resolving (mDNS; the gate's executor kept its connection), so
through its address 192.168.0.93 (from uu's live ssh connection, `ss -tnp`) with an ssh wrapper on PATH that passes
`-o HostKeyAlias=bling.local`: `ctk-js-017b-bling-ck-before` (from the origin/main worktree) and
`ctk-js-017b-bling-ck-after`.

## Step 11 — bling, C kernels; the PR

`24-bling-bench-detached.sh start . js017b-cbase ctk-js-017b-bling-ck-before --workloads kernels --builds
clang,ours,ctkc --rounds 3` from the origin/main worktree, and `… js017b-c ctk-js-017b-bling-ck-after …` from this
one (BLING=manuel@192.168.0.93, the ssh wrapper of step 10). Both "exit 0". The before run's state file ends with
"load 25.19" (another project's work arrived during it; the run is pinned to CPU 7, an X925 the gate does not use, and
started at load 0.50); the after run started at 1.06 and ended at 1.08. Ratios to clang
(`sources/timing-b/c-bling-kernels-before-after.md`): geometric mean of after ÷ before 1.000 (ours), 0.993 (ctkc) over
13 kernels; jacobi2d ctkc 1.204 → 1.097, sieve ctkc 0.984 → 1.008, fannkuch +1 %, the rest within 1 %.

PR: https://github.com/go-go-golems/compiler-toolkit/pull/62 (`gh pr create --base main --head
ctk-js-017/track-b`), its body with the timing tables and r3585's verdict and narrowing.

## Step 12 — GitHub Actions, the vault report

- `gh pr edit 62 --body-file …` failed ("GraphQL: Projects (classic) is being deprecated …"); the body was updated
  with `gh api -X PATCH repos/go-go-golems/compiler-toolkit/pulls/62 --input <{"body": …}>`.
- Actions: run 48811552376 (dce6ddb) `test` success, run 48815175165 (1ad7b76, the head then) `test` success;
  `gb-firmware` pass on both. Every commit after 8bfb12c (the checkpoint's tree) changes only `ttmp/`.
- Vault: `Projects/2026/12/11/PROJECT REPORT - CTK-JS-017 Track B Branches on Combined Conditions - A Technical Deep
  Dive.md`, commit f72a6df in go-go-parc (`git pull --rebase` first; `git log origin/main..HEAD` showed only that
  commit), pushed.
- Left in place: the worktree `compiler-toolkit-wt/js-017b-base` (detached at 80a7cd2, used for r3628 and the bling C
  before run).
