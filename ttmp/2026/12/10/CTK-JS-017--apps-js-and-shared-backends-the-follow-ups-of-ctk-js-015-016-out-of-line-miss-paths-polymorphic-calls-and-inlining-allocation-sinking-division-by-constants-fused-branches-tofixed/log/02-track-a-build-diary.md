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

### uu after, the JS kernels (r3694)

"PASS timing timing/js017a-after-k (r3694) on tree 4dde8f70d3200a4d after 34:25" (uu.sh's own fetch missed the
`.js.csv`; copied with rsync like before-k's). `scripts/06-compare-timing.ts js017a-before-k.js.csv js017a-after-k.js.csv`
(run time per workload, after/before): geomean ours 1.009, ours-pgo 0.985, ours-wasm 0.982 (node 1.004). numstr
0.914 / 0.876 (ours / ours-pgo: the runtime's number formatting divides by 10 and 100 with a multiply now); closures
pgo 0.804, wasm 0.845; props pgo 0.927, wasm 0.819. Two cells move against the rest: strsearch ours 518 → 619 ms
(1.196) while its ours-pgo goes 608 → 505 (0.831), and props ours 7 316 → 8 160 (1.115) while its pgo and wasm builds
gain. Neither row is marked noisy. Static instruction counts of strsearch's ours build (laptop, the `.s` of
`bench.ts build --workloads strsearch,props --builds ours,ours-pgo` in both worktrees): 84 140 → 78 927 (−6.2 %);
props 83 060 → 77 839. Opposite directions for the two native builds of the same change, with fewer instructions in
both, point at code placement rather than at more work; not settled: the laptop has no perf counters
("perf_event_paranoid setting is 4"), and uu is for gated timing only. Recorded as a finding to explain.

### uu after, the real programs (r3696)

"PASS timing timing/js017a-after-p (r3696) … after 37:16". `06-compare-timing.ts` before-p → after-p: geomean
after/before node 1.045, ours 1.021, ours-pgo 1.050, ours-wasm 0.953; of the ratio to node (same run's node), ours
22.223 → 21.713, ours-pgo 9.983 → 10.032, ours-wasm 32.213 → 29.358. The two runs are not on the same CPU: before-p
ran on CPU 15 at load 1.8 → 1.2, after-p on CPU 11 at load 10 ("other reserved CPUs at most 7.5 % busy"); node, which
this track does not change, moved +9 % on acorn-parse and +10.5 % on react-ssr. Per program, against node:
ours-pgo acorn-parse 5.07 → 5.67, semver-many 15.46 → 16.86, react-ssr 9.44 → 8.33, picomatch-many 23.11 → 21.46.
To tell a regression of the profiled builds from the CPU, an A/B pair of small requests, acorn-parse and semver-many,
node and ours-pgo, 5 rounds: r3707 `js017a-ab-before` (base worktree), r3709 `js017a-ab-after` (this one).

### uu after, compile time (r3698)

"PASS timing timing/js017a-ct-after (r3698) … after 41:42", `sources/compile-time/js017a-ct-after.md`. rung/react,
inline caches on, before (3b0b671) → A1 (9b1f79f) → after (caa030a):

| | before | A1 | after |
|---|---:|---:|---:|
| mid values whole → optimized | 534 750 → 487 173 | 477 732 → 436 270 | 456 932 → 417 194 |
| machine values | 463 406 | 417 658 | 397 947 |
| compileMid ms | 26 072 | 31 736 | 28 704 |
| compileMid.allocate ms | 18 674 | 21 800 | 20 408 |
| compileMid.select ms | 4 130 | 5 805 | 5 027 |
| allocate slope | 1.47 | 1.53 | 1.60 |
| `.so` bytes | 3 886 168 | 3 263 576 | 3 050 584 |

The state files say why the milliseconds do not line up with the counts: the before ran on CPU 11 at load 4.5 → 3.1,
A1 and after on CPU 15 at load 10–14 (gate jobs on the other cores). Stages this track does not touch are slower in
the later two by the same factor (retdup 23 → 42 → 40 ms, hoist 157 → 248 → 200). A1 → after, same CPU and similar
load: compileMid −9.6 %, allocate −6.4 %. A same-conditions before is resubmitted: r3711 `js017a-ct-before2`.
With caches off React's values fall 315 587 → 220 565 (−30 %) and its `.so` 2.02 → 1.30 MB.

### uu after, the C benchmarks (r3700)

"PASS timing timing/js017a-c-after (r3700) … after 66:51". `06-compare-timing.ts js017a-c-before.csv js017a-c-after.csv`:
geomean after/before clang 1.002, ours 1.003, ctkc 1.008; ratio to clang ours 1.205 → 1.206, ctkc 1.309 → 1.317.
before on CPU 15, after on CPU 11. ctkc's largest moves: kernel/matmul 480 → 538 ms (1.119), coremark 5 455 → 5 768
(1.057), chibicc 472 → 499 (1.059), embench/st 39.8 → 37.8 (0.950), sglib 872 → 842 (0.965); clang's own chibicc moved
579 → 542 (0.936) and embench/nbody 14.1 → 15.6 between the two runs. No C workload shows a gain from the division rule
beyond the noise between the two runs; where ctk-c's programs divide by constants in hot code was not investigated.

### The A/B pair: a regression of the profiled builds

r3707 `js017a-ab-before` (CPU 15) and r3709 `js017a-ab-after` (CPU 11), acorn-parse and semver-many, node and ours-pgo,
5 rounds: node 400 → 414 and 641 → 639 ms; ours-pgo acorn-parse 2 006 → 2 304 (1.149), semver-many 9 956 → 11 148
(1.120). The profiled builds of these two programs are slower after this track; it is not the CPU.

Which change: two more requests, acorn-parse only, node and ours-pgo, from worktrees at A1 alone (9b1f79f, r3735
`js017a-ab-9b1f79f`) and A1 + A3/A4 (b4861ff, r3737 `js017a-ab-b4861ff`), the 12 GB build heap copied into each
`.gate.d` as a `.local.ts`. Meanwhile, the candidate mechanism I am checking: A1's reservation no longer ends its cold
block in `unreachable` but calls RootStackOverflow and rejoins, so the function's body block is a merge, and an inlined
callee's reservation puts that merge (and a call on one of its paths) into the caller's hot code; mid's GVN starts a
block "entered from elsewhere too" with an unknown memory state (gvn.ts header).

### The second compile-time before (r3711)

"PASS timing timing/js017a-ct-before2 (r3711) … after 34:32", from the base worktree, CPU 15, load 8.1 → 13.6 (the
after's: 11.4 → 8.7, CPU 15). rung/react caches on: compileMid 49 527 ms, allocate 34 279 ms, select 8 660, slope 1.49;
the first before (CPU 11, load 4.5 → 3.1) had 26 072, 18 674, 4 130, slope 1.47, for the identical tree and the identical
counts. On a loaded uu the compile's milliseconds vary by nearly 2× between runs of the same compiler, so the
compile-time comparison rests on the counts (values, machine values, `.so` bytes) and on the slope, not on the ms.
Against the closer-loaded before2: compileMid 49 527 → 28 704, allocate 34 279 → 20 408; against the quiet before:
26 072 → 28 704. Both are reported.

### The cause: stale root-stack words keep garbage alive

No perf counters on the laptop, but valgrind is there: instruction counts, not times. Both trees' acorn-parse ours-pgo
built on the laptop (`bench.ts build --workloads acorn-parse --builds ours-pgo --work …`), then
`valgrind --tool=callgrind ctkc-wasi acorn-parse-N8-INPUTacorn.pgo.so program`:

| acorn-parse ours-pgo | base (3b0b671) | after (caa030a) |
|---|---:|---:|
| instructions executed | 19 417 000 917 | 20 273 185 999 (+4.4 %) |
| f160 (the collector's forward/copy of one reference): instructions | 616 525 494 | 1 162 055 198 |
| f160 calls | 20 347 430 | 37 143 444 |
| `memory.copy` calls (objects copied) | 2 560 284 | 5 176 630 |
| f159 (the collection): instructions, calls | 1 384 694 628, 68 | 1 687 745 352, 67 |
| memset instructions | 1 503 615 521 | 1 655 160 036 |
| `memory.grow` calls | 4 | 6 |

The statically smaller code executes a little less of the program's own work (f161 5.24 G → 5.16 G), but the collector
copies twice as many objects over the same 67–68 collections, and the heap grows twice more. D1's claim "a stale word
keeps its object alive until the frame overwrites the word or returns … unobservable" is right about semantics and
wrong about cost. The words a new frame reserves were written by the frames that used that stretch of the root stack
since the last collection (siblings at the same depth); before A1 every collecting call zeroed the words it did not
keep, so a new frame's words were all written before its first collecting call. Now they keep the siblings' roots
(tokens, nodes, temporary arrays of a recursive-descent parser) alive at the next collection.

Experiment (uncommitted): the reservation zeroes its n words once, in the function's entry, after the reservation;
acorn-parse ours-pgo built and counted the same way.

Entry-zeroing experiment, counted the same way (`cg-entry`): instructions 19 372 534 068 (base 19 417 000 917), f160
calls 20 347 466 (base 20 347 430), objects copied 2 560 282 (base 2 560 284), `memory.grow` 4, f159 68 calls; the
program's output identical to the base's. The retention is gone, and the program still executes fewer instructions
than before this track. The static code: 808 851 instructions (base 893 366, A1+A2 807 169).

## Step 6 — D1 redesigned: zero at entry, no high-water mark

Design first (`design-doc/01` §2.2, a new paragraph "D1 as built" after the version that was measured; R5's row;
§10's breaks), then the code:

- `git checkout 3b0b671 -- apps/js/src/rtq/lib.ts apps/js/src/rtq/gc.ts apps/js/runtime/gc.rtq apps/js/test/gc.test.ts`:
  `root_limit` is the root stack's end again, `RootStackOverflow` aborts, the collector and `resetHeap` do not clear
  the root stack, the verifier's rule 6 reads to the top. Nothing of A1's runtime machinery stays.
- `packages/mid/src/opt/gcroots.ts`: `reserve()` back to the non-returning overflow (call, then `unreachable`); after
  `sp = top`, n volatile `i64.store`s of zero; `GcRootsStats.zeros` counts them; the header's contract and the
  `rootStack` doc say so. D2 (home words, redundant saves) unchanged.
- `packages/mid/test/gcroots-precise.test.ts`: back to 3b0b671's runtime mock plus a `stale` counter in the mock
  collector (a word below the top that is neither zero nor in the current half), the STALE test (main calls h, collects,
  calls k: k's word 1 was h's; `stores` 4, `zeros` 4, stale 0) and the CHAIN test. Planted fault: the zeroing loop
  disabled → "AssertionError: every word below the top is zero or a cell of the current half" (1 fail); restored:
  pass 9. packages/mid `npm test`: pass 84, fail 0, both modes.

The cancelled checkpoint (r3669, on the A1+A2 tree; cancelled at 1 125 of 1 225 items because the tree changes) had
one failure: `test/apps/js` checks-off `test/stages.test.ts` "an inlined builtin's copy is charged to the call's
instruction: the call is inlined" — LoadGlobal was no longer inlined at the top level's @21 on that tree (whose
overflow call rejoined the body; whether that or the missing zeros changed the inliner's choice was not isolated). On this tree: `node --test --test-name-pattern="inlined builtin" test/stages.test.ts`: pass 1.

Cancelled too, now moot: r3735 and r3737 (the bisect), and the bling after runs of the old tree (killed by their
process groups); the uu after timings of caa030a stay as the measurement of the version that was replaced.

Validation of the redesign: apps/js `tsc --noEmit` clean; `node --test --test-concurrency=4 test/gc.test.ts
test/stress/gc-mixed-wasm.test.ts test/stress/gc-native-1.test.ts test/stress/gc-wasm-3.test.ts
test/stress/gc-native-5.test.ts`: "ℹ tests 29, ℹ pass 29, ℹ fail 0" (416 s). acorn-parse ours-pgo under callgrind on
this tree: 19 360 288 420 instructions (base 19 417 000 917), 2 560 282 objects copied, 4 grows, 68 collections, the
same output; static code 796 166 instructions (base 893 366, −10.9 %). React's anatomy
(`sources/01-miss-path-anatomy-react-final.txt`), all functions: values 460 001 (before 534 750), saves 36 440,
constant stores to the root stack 1 144 (before 47 591: the entries' zeros now), reloads 43 034.

Committed 4b15a13 and pushed. The after timings again, from 4b15a13: uu r3739 `js017a-after2-k`, r3741
`js017a-after2-p`, r3743 `js017a-ct-after2`, r3745 `js017a-ab-after2` (the A/B's other half against r3707); bling
`js017a-bling-after2-k`, `js017a-bling-after2-p`, `js017a-bling-c-after2`. The C benchmarks on uu are not rerun: C
does not use the precise mode, and nothing else changed since caa030a's r3700 (`git diff caa030a 4b15a13 --stat`:
gcroots.ts, its test, apps/js's runtime). The checkpoint on 4b15a13: r3747 (same suites as r3669).

### The coordinator's note (2026-12-11)

"The user (2026-12-11) asked to cut timing that isn't needed: 'kill the timing parts that are not needed'. I cancelled
your r3741 (js017a-after2-p, the real programs). The real programs are timed once at integration, on the combined
branch. Keep r3739 (kernels), r3743 (compile time) and r3745. Also: `bench-js-programs` runs out of memory on
origin/main itself (r3628). A separate agent is fixing that on main, so a failure of that suite in your checkpoint
r3747 is not yours. Report it as known, and don't spend time on it."

So: no real-program timing of the final tree here (r3741 cancelled by the coordinator; bling's `js017a-bling-after2-p`
killed by its process group for the same reason). The real programs' numbers in this ticket are the A1+A2 tree's
(r3696, which found the regression) and the A/B pair (r3707/r3709, and r3745 for the final tree). A `bench-js-programs`
failure in r3747 is known (out of memory on origin/main, r3628) and not investigated.

### uu after (final tree), the JS kernels (r3739)

"PASS timing timing/js017a-after2-k (r3739) … after 15:54", CPU 11 (the before: CPU 15), load ~9.5–10. Against
before-k, run time after/before, geomean: node 0.998, ours 0.993, ours-pgo 0.965, ours-wasm 0.994; ratio to node:
ours 2.875 → 2.862, ours-pgo 2.065 → 1.997, ours-wasm 3.326 → 3.312. Largest gains: closures pgo 178 → 133 ms (0.750),
strsearch pgo 608 → 504 (0.828), splay pgo 1 060 → 892 (0.842) and ours 1 047 → 928 (0.886), numstr pgo 1 059 → 919
(0.868) and ours 1 240 → 1 133 (0.914), props wasm 9 409 → 8 332 (0.886). Losses: fib ours 172 → 192 (1.115; its pgo
build 1.018, wasm 1.001; fib has no root stack traffic in its loop), strbuild ours 575 → 621 (1.080; pgo 0.984), props
ours 7 316 → 7 944 (1.086; pgo 0.989), gcd pgo 338 → 362 (1.071). strsearch ours, 1.196 with the A1+A2 tree, is 0.946.

### uu after (final tree), compile time (r3743)

"PASS timing timing/js017a-ct-after2 (r3743) … after 18:29", CPU 15, load 9.6–9.9. rung/react:

| caches on | before (CPU 11, load 4) | before2 (CPU 15, load 8–14) | final (CPU 15, load ~9.6) |
|---|---:|---:|---:|
| mid values whole → optimized | 534 750 → 487 173 | same | 460 001 → 415 425 |
| machine values | 463 406 | same | 397 876 |
| compileMid ms | 26 072 | 49 527 | 26 672 |
| compileMid.allocate ms | 18 674 | 34 279 | 15 574 |
| allocate slope | 1.47 | 1.49 | 1.55 |
| `.so` bytes | 3 886 168 | same | 3 005 528 |

Caches off: values 315 587 → 223 578, `.so` 2 017 712 → 1 341 872, compileMid 8 347 / 14 133 → 6 944 ms. The other
programs, caches on, `.so`: crypto 3.52 → 2.43 MB, acorn-parse 4.44 → 3.96, react-ssr 3.98 → 3.08, semver-many 2.40 →
1.98. Under comparable load (before2 → final) React's compileMid is 46 % lower and allocate 55 % lower; against the
quiet before, compileMid is 2 % higher and allocate 17 % lower. The slope over the functions of at least 1 000 values rises
(1.47 → 1.55, 48 → 39 functions) while the total falls; why was not examined.

### The A/B pair on the final tree (r3745)

"PASS timing timing/js017a-ab-after2 (r3745) … after 18:53", CPU 11 (r3707's before: CPU 15). node 400 → 424 and
641 → 643 ms; ours-pgo acorn-parse 2 006 → 2 195 (1.094; the A1+A2 tree: 2 304), semver-many 9 956 → 9 986 (1.003;
A1+A2: 11 148). Against node in the same run, acorn-parse's ratio goes 5.02 → 5.18 (+3.4 %); under callgrind the final
build executes 19.36 G instructions to the before's 19.42 G and copies the same objects. The rest is not explained
here (the two runs are on different timing CPUs; node itself moved +5.8 % on acorn-parse between them).

### bling after, the C benchmarks (`js017a-bling-c-after2`, from 4b15a13)

"== done 12:07:41 exit 1" (the same 24 "ours host (not built)" cells as the before: no Wasm clang on bling).
`06-compare-timing.ts js017a-bling-c-before2.csv js017a-bling-c-after2.csv`: geomean after/before clang 0.996, ours
1.001, ctkc 0.995; ratio to clang ours 1.050 → 1.048, ctkc 1.224 → 1.222. ctkc's largest moves: embench/st 25.7 →
23.5 ms (0.916), statemate 220 → 227 (1.031). The C side is unchanged within the noise, as on uu.

### bling after (final tree), the JS kernels (`js017a-bling-after2-k`)

"== done 12:10:32 exit 0". Against `js017a-bling-before-k` (3b0b671), run time after/before, geomean: node 1.004,
ours 1.030, ours-pgo 0.985, ours-wasm 0.968; ratio to node ours 2.353 → 2.415, ours-pgo 1.719 → 1.687, ours-wasm
3.703 → 3.571. numstr ours 549 → 492 (0.895), pgo 454 → 393 (0.865); crypto ours-wasm 1 557 → 900 (0.578); props wasm
5 259 → 4 464 (0.849). ours' rise comes from the short kernels: series 2.86 → 4.12 ms and mandel 6.79 → 7.82 ms of run
time (wall 6.38~ and 10.1 ms, startup subtracted), trycatch 18.1 → 19.4; the long ones are within ±2 %.

### The checkpoint on 4b15a13 (r3747), and the real-world suites it did not have

"PASS checkpoint ctk-js-017/track-a (r3747) on tree 37ee4655ade2258c after 67:10: 1225 items, 1225 run": test/packages/mid
(84 + 84), test/packages/backend (15 + 15), test/apps/c (223 + 223), test/apps/wasm x64 (284 + 284) and arm64 (286 +
286), test/apps/js (checks-on 523, checks-off 626), test/apps/workbench, test/tools/bench, test/tools/bench-js, the eight
type-checks, ladder/js (interp, mid, wasm, native 7 each), spec/native (v1 18 830, v2 52 811, eh 205), bench x64 and
arm64, bench-js, stress/js-gc (122), bench-js-programs (passed here, though it runs out of memory on main in r3628).
Its list had no realworld line: `--suites "…,realworld/lua engine=native,realworld/sqlite engine=native,…"` matched
nothing (the plan prints the engine, the pattern is the suite's name). Resubmitted with `realworld/lua,realworld/sqlite`
(the plan shows both, `engine=native`, x64): r3812, 1 277 items, the 1 225 already proven are reused.

"PASS checkpoint ctk-js-017/track-a (r3812) on tree 9cd0f54a54dbf4de after 3:15: 1277 items, 52 run, 0 shared, 1225
already proven": realworld/lua/native (lua/native 8, lua/ref 35), realworld/sqlite/native (sqlite/native 4,
sqlite/ref 5). The track's verdict is r3812 (it contains r3747's items). `npm run gate -- unlink` after it.

## Step 7 — the pull request

`gh pr create --base main --head ctk-js-017/track-a --title "CTK-JS-017 Track A: the root stack without per-call
zeros, one save per root, division by constants as multiplication"` → https://github.com/go-go-golems/compiler-toolkit/pull/64.
GitHub Actions on 0c961bd: `gb-firmware` pass (2m11s), `test` pass (51m21s). This diary commit re-runs them.

Vault report: `go-go-parc/Projects/2026/12/11/PROJECT REPORT - CTK-JS-017 Track A The Root Stack Without Per-Call
Zeros and Division by Constants - A Technical Deep Dive.md`, commit 96a1a2c (the only commit ahead of origin/main;
pushed).

Unresolved: Q4 (remove HOT_CALL) waits for Track C; fib/strbuild/props `ours` on uu and acorn-parse's remaining
3.4 % relative to node are not explained; numstr's Wasm build is 3–6 % slower for a reason not found; the bench build
needs more than node's default heap. The real programs' timing of the final tree is the integration's.
