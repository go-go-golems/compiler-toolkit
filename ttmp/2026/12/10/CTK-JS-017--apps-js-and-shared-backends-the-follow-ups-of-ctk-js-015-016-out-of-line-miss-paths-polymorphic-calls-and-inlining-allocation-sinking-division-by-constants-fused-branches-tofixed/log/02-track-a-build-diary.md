---
Title: Track A build diary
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
Summary: "Track A of CTK-JS-017 (shared compiler code): the precise collector's root traffic (no per-call zero stores) and division by constants in mid (i64.mulh_u/mulh_s, magic numbers), built, measured on uu and bling, checkpointed."
LastUpdated: 2026-12-10T19:00:00-05:00
WhatFor: "What Track A did, in order, with every command, failure and measurement."
WhenToUse: "Reviewing Track A's PR; a later change to gcroots, the collector's root stack or division lowering."
---

# Track A build diary

Track A's build agent. Worktree `compiler-toolkit-wt/js-017a`, branch `ctk-js-017/track-a`, from 3b0b671 (origin/main
80a7cd2 plus the ticket's design). Chronological, oldest first. `$T` is the ticket's folder.

## Step 0 — the request (the coordinator's brief, abridged)

> You are the build agent for **Track A** of ticket **CTK-JS-017** in compiler-toolkit: shared compiler code (root
> traffic of the precise collector, and division by constants in mid). Two other agents build Tracks B (native fused
> branches) and C (apps/js calls, inlining, allocation sinking) in parallel. Your job: implement Track A end to end, up
> to an opened pull request. […] Read the design doc (`design-doc/01-…`) in full: it is the spec; Track A is A0–A5,
> decisions D1, D2, D8, D9, and Q1, Q2, Q4, Q6. […]
>
> Decisions (the user, 2026-12-10: "Then build the same way, with light testing / making progress"):
> - Every recommendation in the design stands as decided.
> - Q6, the RV32 emulator run: **no**. […] Cover the RV32 lowering of `i64.mulh_u`/`i64.mulh_s` with a focused unit
>   test […].
> - Standing rules from the user: "we can break any backwards compatibility that would make the design more elegant /
>   streamlined / composable / consistent", so no shims and no old paths kept, and each break listed. "minimize test
>   burden … things will be tested in full at integration time, and tests really should be focused on the work at hand
>   to make progress quickly."
>
> How to work: own diary; don't edit tasks.md, changelog.md, index.md; in the design doc only Track A's sections (fix a
> section first if the code shows it wrong); keep `mulh` changes local to their own cases in x64/a64 select.ts (Track B
> edits `br` there); Track C edits apps/js `src/`, `ics.rtq`, `js.rtq`, Track A `gc.rtq` and `conversions.rtq`. Small
> commits by phase, pushed. Light testing: focused tests only, no gate requests during the work; at the end one
> checkpoint limited to the reached suites, x86-64 only, with a few real-world C suites (sqlite, lua). Measurements:
> A0 and A5 timing on uu and bling (kernels, the real-program set, React's compile-time table); Q1's decision on A2
> depends on uu's allocation slope after A1.
>
> Finishing: checkpoint, PR "CTK-JS-017 Track A: …", GitHub Actions green, vault report, final message. Don't merge.

## Step 1 — A0: the timing before

Read first: AGENTS.md, the design doc in full, the design diary, `scripts/02-no-zero-stores.patch`,
`sources/compile-time/`, the gate guide's chapters 1 and 8, tools/uu/README.md, tools/bench and tools/bench-js READMEs,
CTK-JS-016's build diary (how it timed). `npm install` at the worktree's root first (a new worktree has no
node_modules).

Submitted from the clean tree 3b0b671 (tree 50ad3a06f31cd49d), before any edit, so that the uploads are the "before":

    OUT=$PWD/$T/sources/timing tools/bench-js/uu.sh js017a-before --rounds 3 --builds node,ours,ours-pgo,ours-wasm
      → submitted r3563: timing timing/js017a-before: 1 items, expected about 40 min (measured times)
    OUT=$PWD/$T/sources/compile-time tools/bench-js/uu.sh js017a-ct-before compile-time --rungs react --ics both --workloads programs
      → submitted r3565: timing timing/js017a-ct-before: 1 items, expected about 1 h 15 min
    OUT=$PWD/$T/sources/timing tools/bench/uu.sh js017a-c-before --workloads kernels,programs --builds clang,ours,ctkc --rounds 3
      → submitted r3561: timing timing/js017a-c-before: 1 items, expected about 40 min

The C benchmarks include `ctkc` (ctk-c → mid → our backend): it is the build whose divisions go through mid's simplify;
`ours` starts from clang's Wasm, where clang has already strength-reduced them.

bling (AArch64), CTK-JS-008's and CTK-015's detached scripts:

    ttmp/2026/12/09/CTK-JS-008*/scripts/01-bling-bench-detached.sh start . js017a-js js017a-bling-before --rounds 3 --builds node,ours,ours-pgo,ours-wasm   → pid 3412049
    ttmp/2026/12/06/CTK-015*/scripts/24-bling-bench-detached.sh start . js017a-c js017a-bling-c-before --workloads kernels,programs --builds clang,ours,ctkc --rounds 3   → pid 3413292

3 rounds rather than CTK-JS-016's 5: three tracks share uu's two timing CPUs today; bling, idle, is the reference for
small differences.

### The before runs fail: node's heap in the build step

`timing/js017a-before` r3563: "FAIL … timed fail: exited 134"; `npm run gate -- log r3563`: after the kernels and
richards … crypto were built, "train: js/acorn-parse N2-INPUTreact.production: recorded in 13869 ms, 204 functions",
then "FATAL ERROR: Ineffective mark-compacts near heap limit Allocation failed - JavaScript heap out of memory" (the
build process at 4 GB). bling's `js017a-bling-before` the same ("Aborted (core dumped) taskset -c 0-3 $n
tools/bench-js/bench.ts build"). One `bench.ts build` process builds every workload and its memory grows with each;
CTK-JS-016's full run passed before CTK-JS-015 merged. Not this track's to fix; recorded as a finding (a build process
per workload would remove it).

bling's C run stopped at "build: chibicc/chibicc ctkc: build: internal: Error: no wasi-libc-wasi-sdk-34 in
/home/manuel/ctk-arm64/_third_party/wasi-libc-wasi-sdk-34": killed (`kill -- -3413292`), then on bling
`CTK_THIRD_PARTY=~/ctk-arm64/_third_party npm run -s libc:fetch -w apps/c` in its copy.

By then this worktree had edits, so the before runs come from a second worktree at 3b0b671,
`compiler-toolkit-wt/js-017a-base` (`git worktree add … 3b0b671`, `npm install`), the JS set split in two:

    tools/bench-js/uu.sh js017a-before-k --rounds 3 --builds node,ours,ours-pgo,ours-wasm --workloads kernels,richards,deltablue,navier-stokes,splay,crypto
    tools/bench-js/uu.sh js017a-before-p --rounds 3 --builds node,ours,ours-pgo,ours-wasm --workloads acorn-parse,react-ssr,semver-many,picomatch-many,cookie-many
    24-bling-bench-detached.sh start . js017a-c js017a-bling-c-before --workloads kernels,programs --builds clang,ours,ctkc --rounds 3   → pid 3419659
    01-bling-bench-detached.sh start . js017a-js js017a-bling-before-k … (as uu's -k)   → pid 3421099
    01-bling-bench-detached.sh start . js017a-jsp js017a-bling-before-p … (as uu's -p)   → pid 3422168

## Step 2 — A1: no zero stores; the root stack's limit as a high-water mark

**The design was wrong in one place, corrected first** (design §2.2 D1, R5, §10): it took the root stack to be 64 KiB
(`src/lower.ts:149`, CTK-JS-002's tier); a whole program's is 1 MiB (`ROOT_STACK_BYTES = 1 << 20`, `src/whole.ts:62`).
Filling `[top, end)` would write 1 MiB per collection: 6 GB for semver-many's 6 067 collections, and a MiB per
allocation under `--gc-interval 1`. R5's fallback ("the collector tracks the highest top it has seen") cannot work: the
words to clear were written by frames that returned before the collection. So the existing reservation check carries
the bound: `root_limit` becomes the end of the part in use (every word at or above it zero), a reservation past it calls
`RootStackOverflow(top)` (raise by 8 KiB, abort past the end), and a collection fills `[top, root_limit)` and sets
`root_limit = top`. The hot path is the same compare.

Built:

- `packages/mid/src/opt/gcroots.ts`: the zero-store loop is gone; the header's contract (words a call does not keep
  keep what they hold; the collector keeps every word zero or valid); `rootStack.overflow` is `(i32 top) → ()`, called
  in the cold block, which then goes on to the reservation (`b.call(top, …)`, `b.jump(body.to())`); without it a trap.
- `apps/js/src/rtq/lib.ts`: `root_limit` starts at the base; `reserveRoots`/`reserveRootsDynamic` share
  `reserveRootBytes`, which calls `RootStackOverflow(next)` instead of aborting.
- `apps/js/src/rtq/gc.ts`: `defineRootStackOverflow` (ROOT_STACK_SLACK = 8 KiB, capped at the end; abort past it), an
  aborting one in a module without a root stack that declares it; `resetHeap` (CTK-JS-002's boundary entry) clears
  `[base, root_limit)` and lowers the limit to `root_sp`, since every word there points into the heap it empties (the
  entry's own words included: it has not written them yet); externs `RootStackLimit`, `SetRootStackLimit`.
- `apps/js/runtime/gc.rtq`: after the swap, `MemoryFill(rootsEnd, 0, RootStackLimit() - rootsEnd)` and
  `SetRootStackLimit(rootsEnd)`; the verifier's rule 6 walks the root stack to the limit, not the top.

Tests:

- packages/mid `test/gcroots-precise.test.ts`: the mock collector now counts words below the top that are neither zero
  nor a cell of the current half (`stale`), and clears `[sp, limit)` (switchable); the overflow function raises the
  limit or traps past an end. New case: h leaves two words, a collection runs with them above the top, then k's first
  collecting call keeps one root of two: `stats.stores` 5 (was 6 with the zero store), result 356, `stale` 0; with a
  collector that does not clear, `stale` > 0. The recursion case: 11 overflow calls for 11 frames, then a trap past a
  small end. `node --conditions=ctk-source --test test/gcroots-precise.test.ts`: pass 8, fail 0; with TK_CHECKS=1:
  pass 8; `tsc -p tsconfig.json` and `tsconfig.src.json`: clean.
- apps/js `test/gc.test.ts`: the tests that set `root_sp` by hand now reserve (`reserveTo`: the limit at least the top).
  New: on the interpreter and Wasm, a collection clears the words above the top up to the limit and lowers the limit;
  `RootStackOverflow` raises it to the end and aborts past it (`abort 4`); the verifier rejects a pointer into the
  other space above the top and accepts a valid one.
  First run of the new test failed: "the words above the top are zero" (`[111137n, 1529n]`) and the limit back at the
  end. The verifier's own frames (VerifyObject reserves root words: it may reach the collector) wrote above the top
  after the fill, during `VerifyHeap(1)`, and raised the limit: correct behaviour. The test uses the module without
  the verifier. Then pass 11, fail 0; TK_CHECKS=1: pass 11.
- Stress (`--gc-interval 1 --verify-heap`), by hand, 4 of the 30 files: `test/stress/gc-mixed-wasm`, `gc-mixed-native`
  (the boundary entry's resetHeap), `gc-wasm-1`, `gc-native-2`: tests 26, pass 26.
- The planted fault: the fill commented out in gc.rtq, `gc-wasm-1` and `gc-mixed-wasm`: "fail 3": collections.js,
  tofixed.js, objects.js with "ctk-js: heap verifier: broken rule 2 at address 205544 / wasm trap: unreachable".
  Reverted (`git diff` of gc.rtq shows only the change).

React's rung after A1, natively and on the other engines (`npm run -s ladder -- react/native`, laptop): "react: pass
(65/65 functions translated)"; "compiled (mid): pass, node's output / compiled (wasm): pass / compiled (native): pass".

Commit 9b1f79f (A1), pushed to `ctk-js-017/track-a`.

uu, `timing/js017a-ct-before` (r3565, tree 50ad3a06, 3b0b671): PASS after 17:32. React rung, ICs on: mid values
534 750 → 487 173, compileMid 26 072 ms, allocate 18 674 ms, allocate's slope 1.47 (48 functions ≥ 1000 values).
For Q1, the same table after A1 is submitted from the base worktree moved to 9b1f79f (`git checkout --detach 9b1f79f`
in js017a-base), since this worktree already holds A3's edits: `tools/bench-js/uu.sh js017a-ct-a1 compile-time --rungs
react --ics both --workloads programs`.

## Step 3 — A3 and A4: the high multiplies and the division rule

**The ops (A3).** `i64.mulh_u`, `i64.mulh_s` are mid-only ops in `ir.ts` (`MULH_OPS`, in `MID_ONLY_OPS`), evals by
BigInt, operand types in `verify.ts`. `legalize.ts`: `expandMulh` (the four 32 × 32 products with the middle column's
carries; the signed one less `(x >> 63) & y` and `(y >> 63) & x`), done by default; `LegalizeMidOptions.mulh: 'keep'`
leaves them. `packages/backend/src/compile.ts` (x86-64 and AArch64) asks for `mulh: 'keep'`; the Wasm emitter and RV32
(`compileRv32Mid`) call plain `legalizeMid`, so both take the expansion, and RV32's i64 legalization makes each product
of zero-extended words a `mul` and a `mulhu`: no RV32 code of its own (design §5.2 updated with this, as built).
x86-64: a machine op `mulh` (operand 0 precolored rax, result precolored rdx, clobbers rax, early), emitted as one-operand
`mul`/`imul`; AArch64: `alu` with `o: 'umulh' | 'smulh'`. Both selector changes are new `op(...)` registrations beside
the unary ops, away from `br` (Track B's).

**The rule (A4).** `packages/mid/src/opt/divide.ts`: `magicUnsigned`, `magicSigned` (smallest p ≥ w satisfying
Granlund–Montgomery's bound), `inverseOdd` (Newton), `divideByConstant` (header of the file has the forms). simplify's
`div_u`, `div_s`/`rem_s`, `rem_u` cases call it after their power-of-two rules. A first review of my own draft caught
two holes before any test ran: d = 0 would loop forever in `magicSigned`, and `div_s` by −1 rewritten as `0 − x/1` would
lose the trap at MIN; both return null now (0, ±1, signed MIN are left alone).

Tests:

- packages/mid `test/divide.test.ts`: the magic numbers against Hacker's Delight's (10 → 0xCCCCCCCD, 35; 7 unsigned
  64-bit → 2^64 + 0x2492492492492493, 67; 7 signed 32-bit → 0x92492493, 34; 3 signed 64-bit → 0x5555555555555556,
  64), the inverse; the ops and the expansion on 51 × 51 operand pairs; per width every op over ~150 divisors (3…40,
  then every 37th to 1 000, 2^k ± 1, 10^k, the calendar's, negatives, the extremes) × ~50 operands, simplified and also
  legalized, against BigInt ("> 10 000 results" asserted); exact divisions on multiples. First run: 4 failures, all of
  the test: a context of `null` ("Cannot read properties of null (reading 'fuel')": `{}` instead), duplicate divisors
  after normalisation ("module already has a function 'div_u_-2147483647'"), and the exact test making non-multiples
  for an unsigned divisor above half the range ("i32.div_u -6, -3 exact: actual 2, expected 0": quotients ≥ the limit
  filtered). Then pass 6 in both modes. packages/mid `npm test`: pass 83, fail 0, twice.
- apps/wasm `test/divide.test.ts` (new): Wasm functions `x op d` for 12–13 divisors per width, translated and
  simplified; no division left and both high multiplies made; selection (x86-64 `mul r…`/`imul r…` with one operand;
  AArch64 `umulh`/`smulh x…, x…, x…`, checked as text, and `aarch64-linux-gnu-as` assembles both forms); natively
  (x86-64 here, through compileToSo and the spec host's line protocol), as Wasm on node (the expansion), on the RV32
  emulator (the expansion, `mulhu` present): 864 calls each, every result BigInt's. Pass 5, both modes, first run.
- packages/backend `npm test`: pass 15, twice.

**rtq.** `conversions.rtq`: `UMulHigh64` (the four-product macro) is gone, `MulHigh64` an extern bound to `i64.mulh_u`
(`src/rtq/externs.ts`); the 16 `Div10(e)` are `e / 10`; `WriteUint32Digits` divides a `uint32` by 100 and 10 (an
i32.div_u's rule is one 64-bit multiply, the form it had by hand; dividing the `uint64` would cost the four-product
expansion on Wasm). `test/conversions.test.ts`: pass 19, both modes. Corpus, `npm run -s js -- run corpus/P.listing
--whole --engine E --check` for numbers, tofixed, format × native, wasm: "same output as node" each.
`scripts/04-branch-and-division-counts.ts corpus/numbers.js`: no division or remainder by a non-power-of-two constant
left after mid's optimizer (nbody's count was 127+ in hot blocks before, `sources/04-nbody-profile.txt`).

## Step 4 — Q1: React's allocation slope after A1, and A2 (home words, redundant saves)

**Q1's measurement.** `OUT=… tools/bench-js/uu.sh js017a-ct-a1 compile-time --rungs react --ics both --workloads
programs` on 9b1f79f (A1 alone): "PASS timing timing/js017a-ct-a1 (r3583) on tree 6f254f6645954b0d after 37:00".
`sources/compile-time/js017a-ct-a1.md`, rung/react with inline caches on, against `js017a-ct-before.md`:

| | before (3b0b671) | A1 (9b1f79f) |
|---|---:|---:|
| mid values whole → optimized | 534 750 → 487 173 | 477 732 → 436 270 |
| machine values | 463 406 | 417 658 |
| compileMid ms | 26 072 | 31 736 |
| compileMid.allocate ms | 18 674 | 21 800 |
| allocate slope (functions ≥ 1000 values) | 1.47 (48 functions) | 1.53 (43 functions) |

The value counts fall by a tenth (the zero stores and their constants). The milliseconds rise, but every stage rises
with them, the ones A1 cannot touch included (select 4 130 → 5 805, hoist 157 → 248, retdup 23 → 42): uu ran three
tracks' timing requests that hour, and this one's CPU was not the before's; the ms are not comparable across the two
runs, the counts are. The slope is the rule's measure and it is 1.53 > 1.3: **A2 is built** (Q1).

**A2 (D2), as built** in `packages/mid/src/opt/gcroots.ts`:

- `homeWords(plans)`: each root gets one word for every call that keeps it, a greedy colouring in the order of first
  call, roots kept by the same call taking different words. A root saved before two calls is stored twice into the
  same word, which is what lets the second store go.
- the stores and reloads are recorded by word (`saves`, `loaded`); after the SSA repair `dropRedundantSaves` runs a
  forward must-dataflow over the blocks to a fixpoint: a save sets its word to the stored value (through `ptr.toint`),
  a reload sets its word to the reload, a collecting call forgets every word; where paths meet, a word keeps a value
  every path agrees on, or the block parameter whose arguments are, edge by edge, what each path's word holds (the
  repair's parameters, merging x and its reloads). A save whose word already holds its value is erased; then
  `removeDeadParams` and the reloads nobody reads (volatile, so no later pass would remove them).
- the stats count what is left (`stores`, `reloads` after the drop).

Tests, `packages/mid/test/gcroots-precise.test.ts`: the STALE test's stores fall 5 → 4 (its second call's save of a
root kept since the first is gone); a new CHAIN test, one root kept across a chain of 5 calls in straight line and a
branch: calls/stores/reloads `[5, 1, 1]`, results 8 for both branch directions. Both modes: pass 9. packages/mid
`npm test`: pass 84, fail 0, both modes.

### A2's dataflow did not terminate

The first validation run, `node --test --test-concurrency=4 test/gc.test.ts test/stress/gc-mixed-wasm.test.ts
test/stress/gc-native-1.test.ts test/stress/gc-wasm-3.test.ts test/stress/gc-native-5.test.ts` under `timeout 1700`,
ended with every file "✖ … (1699943.535391ms)", "ℹ pass 0", and the React anatomy run (`scripts/01-miss-path-anatomy.ts
react`) had written nothing after 25 minutes. packages/mid's tests had passed (small functions). A counter in the
fixpoint loop (thrown past 50 × blocks + 1000 iterations) and gc.test alone:

    Error: DBG no fixpoint in NormalizeProperties: 33 blocks, block InObjectOffset_return27: in  old out 0=i64.load 1=i64.load 2=i64.load

A block's out went from three words to none and back: the meet's block-parameter rule (a word holds parameter k when
every edge passes, as argument k, what its predecessor's word holds) is not monotone, and with predecessors not reached
yet counted as no constraint, a loop's states can cycle. The fix: a block's out only ever loses words (each recomputed
out keeps only the words the previous one agrees on). Each out shrinks or stays, so the loop ends; it is still sound,
because when it ends every block's out is a subset of what its transfer gives from its predecessors' final outs (a
change to a predecessor's out requeues it). Then gc.test: pass 11 in 61 s; packages/mid `npm test`: pass 84, fail 0,
both modes. The counter is gone.

### A pre-existing failure in the module emitters: `text.push(...body)` overflows the stack

uu's `js017a-before-p` (r3618, from the base worktree at 3b0b671): after acorn-parse and react-ssr were built,

    train: js/semver-many N1-K50-SEED70: recorded in 6835 ms, 58 functions
    file:///home/manuel/ctk-uu/gated/trees/50ad3a06f31cd49d/packages/backend/src/x64/module.ts:249
        text.push(...(tail ? body : [...pre, ...body, ...post]));
    RangeError: Maximum call stack size exceeded

bling's `js017a-bling-before-p` failed the same way in `a64/module.ts:104`. A spread passes every line as an argument,
and semver-many's largest function has more lines than the engine takes. Not this track's change, but it blocks the
programs' timing: both module emitters now push a function's lines one by one (`packages/backend/src/{x64,a64}/module.ts`).
The "before" of the programs is therefore 3b0b671 plus this fix (applied uncommitted in the base worktree):
uu `js017a-before-p` resubmitted as r3636; bling `05-bling-bench-detached.sh start . js017a-jsp js017a-bling-before-p2 …`.
bling's C before (`js017a-bling-c-before`) stopped at doom: "freedoom-0.13.0.zip: sha256 b754441b…, the manifest says
3f9b264f…; the archive was deleted" (the download changed upstream); rerun as `js017a-bling-c-before2` with
`--workloads kernels,coremark,embench,zlib,chibicc,xz,zstd` (no micropython, no doom; the after run uses the same set).

### What A1 and A2 removed, counted

`scripts/01-miss-path-anatomy.ts react` (React's whole program through mid's pipeline, inline caches on) on this tree,
`sources/01-miss-path-anatomy-react-a2.txt`, against `sources/01-miss-path-anatomy-react.txt` (3b0b671):

| (all functions) | before | A1 + A2 |
|---|---:|---:|
| values | 534 750 | 456 932 |
| cold values | 131 083 | 90 074 |
| root saves | 49 208 | 36 440 |
| root zero stores | 47 591 | 46 |
| root reloads | 49 254 | 43 034 |

The 46 "zeros" left are what the script counts as one (a root-stack store whose value is an `i64.const`): roots
whose value is a constant, saved like any other, not a reservation's clearing. The calls kept across are unchanged (15 098, 3 722 of them miss
handlers).

A2 validation after the fix: `node --test --test-concurrency=4 test/stress/gc-mixed-wasm.test.ts
test/stress/gc-native-1.test.ts test/stress/gc-wasm-3.test.ts test/stress/gc-native-5.test.ts`: "ℹ tests 20, ℹ pass 20,
ℹ fail 0" in 428 s.

### An interruption

Here my session was cut off by an API connection error (ECONNREFUSED) and resumed on the coordinator's "continue"
(the next day, 2026-12-11). State on resuming: 9b1f79f, b4861ff pushed, 1528cad (the emitter fix) committed locally,
A2 uncommitted. Detached requests: `npm run gate -- explain r3636` (uu's `js017a-before-p` from the base worktree):
"r3636 ended (done) … items: 1 passed"; its client had lost the connection ("gate: the connection closed") before
copying the results, so they were copied by hand, `rsync manuel@uu.local:ctk-uu/results/js017a-before-p.* sources/timing/`.

## Step 5 — A5: the timing after, and the checkpoint

The before results, all in `sources/timing/` and `sources/compile-time/`: uu `js017a-before-k` (r3575), `js017a-before-p`
(r3636), `js017a-c-before` (r3561), `js017a-ct-before` (r3565); bling `js017a-bling-before-k`, `js017a-bling-before-p2`,
`js017a-bling-c-before2` (all three ended overnight, "exit 0", "exit 0", "exit 1"; the C run's exit 1 is its "24
cell(s) failed: … ours host (not built)": bling has no clang for Wasm, so `ours` is missing for the C programs there,
"programs: no ours build (its compiler is not there)"; the kernels have all three builds; the after run has the same set).

bling.local stopped resolving today ("ssh: Could not resolve hostname bling.local: Name or service not known", from
the laptop and from uu; /etc/hosts's `bling-local` 192.168.0.65: "No route to host"). uu's gate executor still held an
ssh connection to 192.168.0.93; `ssh -o HostKeyAlias=bling.local manuel@192.168.0.93` reaches bling. A wrapper `ssh` in
the session's scratch PATH maps bling.local to that address for the scripts and the gate client (the gate client's own
upload to bling failed the same way: "gate: bling unreachable: ssh: Could not resolve hostname bling.local").

The after runs, from caa030a (the final code: A1, A2, A3, A4, the emitter fix), the track's gate scripts linked
(`npm run gate -- link $T/gate-track-a`: the 12 GB build heap):

- a first submission of the four uu runs from a zsh loop passed each run's options as one word (zsh does not split
  an unquoted variable): r3638, r3644, r3648 "FAIL … unknown option --rounds 3 --builds …"; r3646 (compile-time)
  cancelled. A `pkill -f "uu.sh js017a-ct-after"` in the same command matched and killed its own shell (exit 144).
  Resubmitted from bash: uu r3694 `js017a-after-k`, r3696 `js017a-after-p`, r3698 `js017a-ct-after`, r3700
  `js017a-c-after`.
- bling: `05-bling-bench-detached.sh start . js017a-js js017a-bling-after-k …`, `… js017a-jsp js017a-bling-after-p …`,
  `24-bling-bench-detached.sh start . js017a-c js017a-bling-c-after --workloads kernels,coremark,embench,zlib,chibicc,xz,zstd …`.

The checkpoint: `npm run gate -- plan checkpoint --base origin/main` (changed: apps/js, apps/wasm, packages/backend,
packages/mid; 28 items), narrowed as the brief says (the reached suites, x86-64 except two cheap AArch64 items that run
this track's own AArch64 code, `test/apps/wasm` (divide.test natively) and `bench`; real-world C: lua and sqlite
natively, not doom and zstd): `gate-track-a/95-x64-mostly.ts` linked, then
`npm run gate -- checkpoint --base origin/main --suites test/packages/mid,…,realworld/lua engine=native,realworld/sqlite engine=native,stress/js-gc,bench-js-programs --detach`
→ "submitted r3669: checkpoint ctk-js-017/track-a: 1225 items, expected about 1 h".
