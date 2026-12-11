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
