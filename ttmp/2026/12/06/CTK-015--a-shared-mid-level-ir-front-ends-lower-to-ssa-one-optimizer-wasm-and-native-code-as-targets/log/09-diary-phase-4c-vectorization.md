---
Title: 'Diary: phase 4c vectorization'
Ticket: CTK-015
Status: active
Topics:
    - compilers
    - ir
    - architecture
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-07T13:06:39.54714409-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: phase 4c vectorization

## Step 1: The brief, the reading, and baseline runs of cd43b1d

The coordinator gave me item 1 of CTK-015's phase 4c design (vectorization) in the worktree
`compiler-toolkit-wt/p4c-vectorize`, branch `ctk-015-4c/vectorize`, from main cd43b1d. Two other agents work on
inline.ts/always_inline and AArch64 (`p4c-inline-a64`) and on backend regalloc/RV32 (`p4c-rv32-remat`); I stay out of
their files. The brief says to measure before building: which innermost loops the vectorizer refuses and why (ctk-c's
and clang→wasm32's), ctk-c against clang-novec on uu, and what clang -O2 does in the hot loops of matmul, jacobi2d and
sieve, before deciding what to build.

### Prompt Context
**User prompt (verbatim):** "can you write up 4c with this too, in case it's not there yet? - vectorization, which is
the rest of the gap on sieve, matmul and jacobi2d; - the spills after promotion; - AArch64 timing." Then: "ok, schedule
all these, i'm ging to run errands, you can work as you want, and merge PRs once you address their code review
comments."
**Assistant interpretation:** the coordinator's brief, abridged: "Your part is **item 1 of the design: vectorization,
the remaining gap on matmul (1.54× clang), jacobi2d (1.37×) and sieve (1.26×) on x86-64**. … 1. **Find out why loops
are refused.** … 2. **Time ctk-c against clang-novec on uu** … 3. **Check what clang -O2 actually does** … 4. **Then
implement what the evidence supports** … **Float reassociation stays forbidden by default.** … 5. **Tests** … Don't
push, open a PR or merge."
**Inferred user intent:** close the vectorization part of ctk-c's remaining gap to clang on x86-64, exactly
(no float reassociation by default), measured on uu.
**Commit (code):** N/A

### What I did
- Read AGENTS.md ("Gates", "How much to run"), the 4c design §1 (on the workbench branch), `packages/mid/src/opt/
  vectorize.ts`, its tests (`apps/wasm/test/vectorize.test.ts`, not `test/vectorize.test.ts` of packages/mid as the
  brief says), `tools/bench/kernels.ts`, `various/mid4b-timing/p4b-k5.md` and `p4b-p2.md`, the kernels matmul.c,
  jacobi2d.c and sieve.c, `packages/backend/src/compile.ts` (where the vectorizer runs) and the mid pipeline header.
- `npm install` (exit 0).
- Baseline kernel run of the unchanged tree, detached on uu, with its objects kept for later `--extra` runs:
  `scripts/16-uu-bench-detached.sh start . p4c-vec-base p4c-v0 --builds clang,clang-novec,ctkc,ours,ours-novec
  --rounds 3 --work /home/manuel/ctk-uu/results/p4c-v0-work` (pid 2353549).
- Baseline programs run: `scripts/16-uu-bench-detached.sh start . p4c-vec-basep p4c-p0 --workloads programs --builds
  clang,ctkc --rounds 2` (pid 2357390).

### Why
- Later runs compare against this tree's objects in the same run; clang-novec answers how much of each gap is
  vectorization at all.

### What worked
- Both runs started.

### What didn't work
- N/A

### What I learned
- **matmul's inner loop is not a dot product.** matmul.c runs i-k-j: `for j: C[i][j] += a * B[k][j]`, an axpy over a
  row, with `a = A[i][k]` invariant. No reduction and no reassociation is needed to vectorize it; the design's "the
  inner loop is a dot product (a reduction)" is wrong for this kernel. The gap there must be the shape of ctk-c's loop.
- The vectorizer needs an *exact* (constant) trip count (`R.induction(iv).exact`). sieve's loops run to `limit`, a
  runtime value, so none of them qualifies as things stand; its counting loop (`count += flags[i]`, bytes) is also a
  reduction of narrow loads, two more refusals.
- p4b-p2's programs include embench/matmult-int at 3.03× clang: an integer matrix product, whose inner loop is likely
  an integer dot product, the case integer reductions would serve.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- N/A

### What should be done in the future
- N/A

### Code review instructions
- N/A

### Technical details
- The vectorizer runs in `compileMid` after `legalizeMid` and `hoistConstants`, before `unrollLoops`, for x86-64 and
  AArch64 alike (packages/backend/src/compile.ts).


## Step 2: The census, the clang-novec gap, and what clang does

Before building anything I logged the vectorizer's verdict on every innermost loop of the 13 kernels, timed ctk-c
against clang without vectorization, and read clang's hot loops. The result changed the plan the design proposed:
matmul's and jacobi2d's inner loops were *already vectorized* by ctk-c's pipeline, so their gap was the quality of the
vector loop, not a refusal; matmul's inner loop is not a reduction at all; and sieve's whole gap is its counting loop,
which clang vectorizes as an integer reduction.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** brief items 1-3: why loops are refused, ctk-c against clang-novec, what clang -O2 does.
**Inferred user intent:** decide the design from evidence.
**Commit (code):** 3345cc7 — "vectorize: stream bases plus a byte counter, and interleaved copies, in the vector
loop; a vectorizer log option" (the log option and script 24 are part of it)

### What I did
- Added a debug option to `compileMid` (packages/backend/src/compile.ts): `vectorizeLog?: VectorizeDecision[]`
  collects the vectorizer's decision for every loop, in the backend's own pipeline (after legalizeMid and
  hoistConstants). Script `scripts/24-vectorize-census.ts` uses it: every innermost loop of the 13 kernels, as ctk-c
  builds them (C → mid, optimized) and as clang builds them (wasm32 -O2, rust-lld), and `--ir K:B:FN` prints a
  function as the vectorizer gets it.
- Moved the "not innermost" test before "more than one block" in `plan`, so outer loops are reported as such.
- `node --conditions=ctk-source --stack-size=4000 scripts/24-vectorize-census.ts > /tmp/p4c-census0.txt`: table in
  `various/mid4c-timing/census-before.md` (114 innermost loops; 5 vectorized per build).
- Built clang's native objects of matmul, jacobi2d and sieve (`clang-18 -O2 -fPIC -shared -nostdlib -fno-math-errno
  -Wl,-z,defs`, and the same with `-fno-vectorize -fno-slp-vectorize`) and read them with `objdump -d -M intel`.
- Fetched the baseline p4c-v0 (`scripts/16-uu-bench-detached.sh fetch p4c-v0 various/mid4c-timing`).

### Why
- The design guessed at the causes ("the vectorizer refuses reductions", "probably not ctk-c's shape"); the census
  and the disassembly say which guesses hold.

### What worked
- The census (relevant lines, ctk-c):
  - matmul `matmul` loop4 (`C[i][j] = 0`) and loop10 (`C[i][j] += a * B[k][j]`): **vectorized**;
  - jacobi2d `bench_run` loop13 and loop19 (the two sweeps): **vectorized**;
  - sieve `sieve` loop12 (`count += flags[i]`) and loop9 (marking): **skipped — no induction variable with an exact
    trip count** (`limit` is a run-time value); loop12 would then have hit "a reduction" and "op i32.load8_u".
  - The other refusals are elsewhere: the checksum loops (a float sum, "a value used after the loop"), init loops
    with conversions or divisions, byte stores (fannkuch), rotates (sha256, chacha20).
- p4c-v0 (uu, 3 rounds, CPU 15, cd43b1d), time over clang:

  | kernel | clang-novec | ctkc | ours | ours-novec |
  |---|--:|--:|--:|--:|
  | sieve | 1.29 | 1.26 | 1.42 | 1.42 |
  | matmul | 1.89 | 1.51 | 1.37 | 1.96 |
  | jacobi2d | 1.74 | 1.41 | 1.31 | 1.69 |
  | geometric mean (13) | 1.146 | 1.135 | 1.113 | 1.164 |

  ctk-c already beats clang without vectorization on matmul (1.51 against 1.89) and jacobi2d (1.41 against 1.74): the
  remaining gap there is how good the vector loop is. On sieve ctk-c equals clang-novec (1.26 against 1.29): the whole
  gap is the one loop clang vectorizes.

### What didn't work
- N/A

### What I learned
- **What clang -O2 does** (x86-64, SSE2 baseline):
  - **matmul**: no reduction anywhere. The kernel is i-k-j, so the inner loop is `C[i][j] += a * B[k][j]` across `j`;
    clang vectorizes it with VF 2 and interleave 2: per 4 doubles `movapd, mulpd, addpd [mem], movapd, mulpd, addpd
    [mem], movapd, movapd, add, cmp, jne` = 11 instructions, addresses `[rax + rdx*8 - 0x10]` (base registers plus a
    scaled counter). The `C[i][j] = 0` loop became `memset`. clang-novec: the same loop scalar, unrolled by 2, 11 per 2.
  - **ours (ctk-c)** before: the vector loop was right but costly: per 2 doubles `mov, shl, lea, movdqu, lea, movdqu,
    mulpd, addpd, movdqu, lea` = 10, because each address was recomputed from a copy of the scalar arithmetic
    (`base + (j << 3)`, wrapping, so not foldable into an addressing mode) and unroll.ts then unrolled the vector loop
    with a counter add per copy.
  - **jacobi2d**: clang vectorizes `j` with VF 2, interleave 2, the `A[i][j-1]` operand as a recurrence (`shufpd` of
    the previous and current vectors), one pointer register with constant displacements for the five streams. Ours had
    the same mov/shl/lea overhead per stream and no unrolling (the body was over unroll.ts's limits).
  - **sieve**: the marking loop is scalar in clang too (`mov BYTE PTR [rdx+r14], 0; add; cmp; jb`); the initial loop
    is `memset` in both. clang's gain is the counting loop: an integer reduction with zero-extending byte loads, 8 bytes
    per iteration in two accumulators (`movq/movd, punpcklbw, punpcklwd, paddd` ×2), a horizontal add after, and a
    scalar remainder.
- So float reassociation is not needed for any of the three kernels: matmul's dot product does not exist in this
  kernel (the design's "the inner loop is a dot product" is wrong), and the only float reductions are the final
  checksums, run once.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- N/A

### What should be done in the future
- N/A

### Code review instructions
- `scripts/24-vectorize-census.ts`; `compileMid`'s `vectorizeLog`.

### Technical details
- Census command: `node --conditions=ctk-source --stack-size=4000 ttmp/…/scripts/24-vectorize-census.ts [--md]`.

## Step 3: The vector loop's addressing: a counter, one base per stream, interleaved copies

Since matmul and jacobi2d were vectorized but slow, the first change is the vector loop's code. It now counts the
counter's advance from 0, computes each stream's address once per iteration as the stream's lowest address plus that
counter, and folds every access's distance from it into the access's constant offset. The body is interleaved up to 4
times inside the vectorizer, and unroll.ts leaves vector loops alone. matmul's inner loop went from 10 instructions per 2
doubles to 25 per 8 (clang: 22 per 8).

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** brief item 4, "accepting ctk-c's loop shapes, or canonicalizing them".
**Inferred user intent:** close the matmul/jacobi2d gap where the evidence puts it.
**Commit (code):** 3345cc7 — "vectorize: stream bases plus a byte counter, and interleaved copies, in the vector
loop; a vectorizer log option"

### What I did
- `transform` (packages/mid/src/opt/vectorize.ts): the vector loop's parameter is a counter o from 0; per stream
  (same invariant terms) one `i32.add(lo, o)` per vector iteration; each access `v128.load/store` of that address with
  offset `eff - kmin + u·F·B` for copy u. Exact because the test before the loop already proves that the stream's
  lowest address plus its extent is in bounds, so none of these sums wraps.
- Interleaving: `INTERLEAVE = [4, 2]`, the largest that leaves at least MIN_VECTOR_TRIPS vector iterations and keeps
  the body under MAX_INTERLEAVED (48) packs. A first-order recurrence passes its carried vector from copy to copy.
- `vectorBodies` (a WeakSet of the vector loops' headers), which unroll.ts skips.
- The cost model counts one add per stream instead of the scalar address arithmetic.
- First version used one pointer parameter per stream; replaced by the counter form because opt/checks.ts versions a
  loop only when its addresses are an invariant base plus a part of known range (a pointer IV has no invariant base).
- Tests: the vectorized functions' expected counts change (e.g. axpy: "8 iteration(s) per vector iteration (4
  interleaved), 8 vector + 0 scalar"); `npm run check` in packages/mid failed once with
  `src/opt/vectorize.ts(561,5): error TS2322: Type 'AnyValue | undefined' is not assignable to type 'AnyValue'.` (a
  memo written as `let x = map.get(k); if (!x) …`), fixed.
- Started the timing of this commit: `scripts/16-uu-bench-detached.sh start . p4c-vec-v1 p4c-v1 --builds
  clang,ctkc,ours --rounds 3 --work …/p4c-v1-work --extra ctkc-base=…/p4c-v0-work/ctkc --extra
  ours-base=…/p4c-v0-work/ours`.

### Why
- The disassembly in Step 2: the overhead is address arithmetic and the counter, not the vector operations.

### What worked
- matmul's loop10 now (ctk-c): `lea r8d,[r9+rdx]; lea esi,[r10+rdx]` once, then four times `movdqu, movdqu, mulpd,
  addpd, movdqu` at offsets +0, +16, +32, +48, then `lea edx,[rdx+64]; cmp edx, 2048; jne`.
- `apps/wasm/test/vectorize.test.ts`: 4 of 4 pass, the differential checks included.

### What didn't work
- N/A

### What I learned
- The checked build keeps working: opt/checks.ts versions the vector loop (`loop10.vec.v`), because its addresses are
  `lo + (o << 3)`, an invariant base plus a part of known range.

### What was tricky to build
- The x86-64 address operand has one register besides r15, so a scaled index plus a base register is not available
  for Wasm's 32-bit addresses; folding the copies' distances into the access offset is what makes each copy free.

### What warrants a second pair of eyes
- That the offsets are exact: the vector part's accesses lie in [lo, lo + end) and the test before the loop requires
  `u32(lo) + end <= memory size` (exact counts) or `lo + extent < 2^32` and in bounds (run-time counts).

### What should be done in the future
- N/A

### Code review instructions
- `transform` in vectorize.ts (the `ptr`, `mem` and `IL` parts); unroll.ts's `vectorBodies` check.

### Technical details
- N/A

## Step 4: Reductions, run-time trip counts, live-outs, narrow loads

sieve's counting loop needed four things the vectorizer refused: a trip count known only at run time, an integer
reduction, its result used after the loop, and 8-bit loads into i32 lanes. I rewrote `plan` and `transform` to take all
four, with a counter coefficient per stream (so a byte array and an int array can share a loop). Float reductions stay
refused, now by name.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** brief item 4, "integer reductions (lane-wise partial results, combined after the loop;
exact)", plus what sieve's loop needs.
**Inferred user intent:** sieve's gap, which Step 2 located in the counting loop.
**Commit (code):** e6a121e — "vectorize: integer reductions, run-time trip counts, live-outs, 8- and 16-bit loads,
per-stream strides"; 148eae6 — "tests: fold's and a64's scalar-addressing assertions compile without the vectorizer"

### What I did
- **Run-time counts:** when ranges.ts has no exact induction variable, `plan` reads the latch: `next REL n` with
  `next = p + S` the back edge's value for a parameter p, REL lt_u, lt_s or ne after normalizing (the back edge may be
  the false edge; the operands may be swapped), n loop-invariant, S a power of 2. Before the loop: `Tv = (n - init - 1)
  >> (log2 S + log2 F·IL)` vector iterations, the guard `Tv >= MIN_VECTOR_TRIPS` (and `n > init` for lt), and per
  stream the extent `reach + (Tv·F·IL - 1)·m·S` in 64 bits with `lo + extent < 2^32` and `mem.inbounds(lo + extent, 0)`.
  Why this count is exact is in the comment: every iteration k < Tv·F·IL satisfies the latch test, so the vector part
  never covers the last iteration and the scalar loop runs the rest from `init + Tv·F·IL·S`.
- **Reductions:** a parameter whose back edge passes a chain `s op y1 op … op yL` (REDUCE: i32 add/mul/and/or/xor,
  i64 add/and/or/xor; each value used only by the next, the last only by the branch) is a reduction; its operands
  are a seed pack beside the stores. The vector loop has one accumulator per reduction (s in lane 0, the identity
  elsewhere); the copies' operands are combined pairwise first. After the loop (block `.vrem`) the lanes are combined
  and passed to the scalar loop as s. A float chain is refused with "a float reduction (f64.add: it would
  reassociate)".
- **Live-outs:** a value of the loop used after it, or passed by the exit, no longer refuses: the vector part leaves at
  least the last iteration (`last`), so those values come from the scalar loop as before. A carried parameter's last
  lane comes from whichever pack computes its value at iteration F - 1 (`laneOf`); a used parameter with no such pack
  is refused.
- **Narrow loads:** i32.load8/16_s/u give i32 lanes: v128.load32_zero and two extends (8 bits), v128.load16x4 (16
  bits). Each access advances by U of its own elements per iteration (one U for all); the counter's coefficient m is
  per stream, and the stream's key includes m (two constant-address arrays of different element sizes are two
  streams, kept apart by ranges or a test).
- A latent bug fixed on the way: a recurrence whose carried value is invariant after the first iteration (`p = init;
  … p = 5.0`) became a splat of the later value, wrong in lane 0 of the first vector iteration; now refused ("a
  carried value that becomes invariant").
- Tests (apps/wasm/test/vectorize.test.ts), each new shape a function compared with the reference interpreter, on
  the interpreter after the passes and natively in both builds: bytes (u8 sum, lt_u), bytes16s (i16 xor, ne, and a
  call with x = 0 that wraps and traps), rtaxpy (f64 store loop, lt_s, a call past the memory that traps), widen (u8
  → i32 store, two m), rlive (a recurrence parameter used after the loop), fsum (refused), scan32 (refused), x64 (i64
  xor), mapsum (a store and a reduction), recurlong (a recurrence across interleaved copies); sum and liveout are
  vectorized now. The trap count assertion went from 1 to 3.
- `tools/bench/bench.ts check --builds clang,ours,ours-checked,ctkc,ctkc-checked,ours+simd --work /tmp/p4c/bench`:
  `check: 78 of 78 cells equal clang's results (13 workloads × 6 builds)`.
- `node --test test/*.test.ts` in apps/wasm: 255 pass, 2 fail: `a64 addressing: loads as indices, displacements in
  registers, out of loops` ("AssertionError [ERR_ASSERTION]: sum: [kbase, 4i], the kbase made before the loop") and
  `folding happens where it may` ("ivneg: [r15 + i - 16]"). Both assert scalar address operands in loops that are now
  vectorized (a sum to a run-time bound, a sum with a negative counter); those assertions now compile with `vectorize:
  false`, their differential runs keep it on (148eae6).

### Why
- Step 2: sieve's whole gap to clang is this loop.

### What worked
- Census after (script 24): sieve's loop12 "vectorized — 4 lanes, 16 iteration(s) per vector iteration (4
  interleaved), a run-time count (lt_u), 0 carried, 1 reduced"; also clang's sieve loop (ne), three of fannkuch's copy
  loops (lt_s), sha256's and chacha20's small loops.

### What didn't work
- With one accumulator per interleaved copy the allocator rotated the four v128 accumulators every iteration (four
  `movaps` on the back edge: `movaps xmm2, xmm1; movaps xmm1, xmm3; movaps xmm3, xmm4; movaps xmm4, xmm0`). Swapping
  the operand order did not change it. One accumulator with the copies' operands combined pairwise first leaves one
  `movaps` per iteration (the result is still not coalesced with the loop parameter): a finding for the allocator.

### What I learned
- The x86-64 selector commutes `paddd`'s operands itself, so the IR's operand order does not decide which register
  the result gets.

### What was tricky to build
- The count at run time: the vector part may only take iterations whose latch test certainly continues, and the
  number of those must be computable without division (S and F·IL powers of 2) and right for every start and bound,
  including `ne` with n = init (the scalar loop then wraps around; the 64-bit extent test sends it to the scalar loop).

### What warrants a second pair of eyes
- The count formula and the guard per relation (`transform`, "the iterations that certainly continue").
- Live-outs: the claim that every value used after the loop is computed by the scalar loop's last iteration, given
  `last`.

### What should be done in the future
- The allocator's coalescing of a v128 loop parameter with its back-edge value (one `movaps` per iteration).

### Code review instructions
- `plan` (counter detection, `reductionOf`, `last`, widths), `transform` (the count, the 64-bit extents, the
  accumulators, `.vrem`), and the new functions in vectorize.test.ts.

### Technical details
- N/A

## Step 5: A sum of bytes, 16 bytes per vector iteration

The generic narrow-load path costs three instructions per 4 bytes (movd, pmovzxbw, pmovzxwd). For an i32 add
reduction of 8-bit loads that nothing else uses, the interleaved copies cover 16 consecutive bytes, so one load and two
pairwise widening adds sum them into four i32 lanes. sieve's counting loop is now `movdqu, pmaddubsw, pmaddwd, paddd`
plus the counter per 16 bytes (9 instructions with the loop's own), against clang's 11 per 8.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** make the reduction sieve needs as cheap as clang's.
**Inferred user intent:** sieve's gap.
**Commit (code):** 8bf155a — "vectorize: a sum of bytes takes 16 bytes per vector iteration with pairwise widening adds"

### What I did
- In `transform`: `byteSums`, the reductions whose seed is an 8-bit load pack used only by them (each lane's value has
  one use, no pack takes it as an operand) with IL·VF = 16. Per vector iteration: `v128.load` at the first copy's
  offset, `i16x8.extadd_pairwise_i8x16_s/u`, `i32x4.extadd_pairwise_i16x8_s` (signed is exact: each 16-bit lane is
  at most 510 in magnitude), into the accumulator.
- Test: `sbytes` (signed bytes), and the asm assertion for `bytes` (`movdqu … pmaddubsw … pmaddwd … paddd`); `widen`
  keeps the per-copy path (`pmovzxbw … pmovzxwd … pmulld`).
- Cancelled my queued timed runs p4c-v1, p4c-v2 and p4c-p1 on uu (by PID: the timed.sh, its shells, and two orphaned
  `flock 9` waiting for the lock) and started one kernel run with every stage's objects as extras:
  `scripts/16-uu-bench-detached.sh start . p4c-vec-v3 p4c-v3 --builds clang,ctkc,ours --rounds 3 --work
  …/p4c-v3-work --extra ctkc-base=…/p4c-v0-work/ctkc --extra ours-base=…/p4c-v0-work/ours --extra
  ctkc-il=…/p4c-v1-work/ctkc --extra ctkc-red=…/p4c-v2-work/ctkc`. The lock queue held other agents' runs (p4c-ia-b0,
  doom-ctk028-1, p4cr-k0); one run instead of three keeps it shorter.

### Why
- Step 2's disassembly of clang's loop: 8 bytes per iteration in two accumulators.

### What worked
- apps/wasm vectorize tests 4 of 4.

### What didn't work
- N/A

### What I learned
- N/A

### What was tricky to build
- Which lanes sum which bytes no longer follows the scalar iterations; that is fine for a sum, and only for a sum (add
  of i32), so the path is limited to `i32.add` reductions whose bytes nothing else reads.

### What warrants a second pair of eyes
- The `byteSums` conditions.

### What should be done in the future
- N/A

### Code review instructions
- `byteSums` in `transform`.

### Technical details
- x86-64: `i16x8.extadd_pairwise_i8x16_u` is `pmaddubsw d, ones8` and `i32x4.extadd_pairwise_i16x8_s` is `pmaddwd d,
  ones16` (x64/simd.ts).

## Step 6: A loop without accesses, Csmith, and the affected gate

Csmith on the final code found no miscompilation (366 agreed, 0 differed) and two timeouts that reproduce with the
vectorizer off. The `affected` gate passed every suite but zstd's two, which timed out at 20 minutes on a loaded uu;
zstd passes on the laptop. A coordinator correction arrived meanwhile: no more unrestricted gates from the 4c agents.

### Prompt Context
**User prompt (verbatim):** see Step 1. Coordinator, mid-step: "A correction to your brief, after the user asked
\"are we overtesting again?\". Yes, we were. … Your `affected --base cd43b1d` running on uu now can finish; keep its
result. **From now on:** Don't start another unrestricted `gate affected` or `gate full`. Run only what your change
reaches … targeted suites via `npm run gate -- full --hosts uu --suites <...>` … The coordinator runs the single full
gate on the combined 4c branch."
**Assistant interpretation:** keep the running gate's result, then only targeted suites.
**Inferred user intent:** one full gate for the combined 4c PR, not three.
**Commit (code):** 06f548b — "vectorize: a loop with no accesses and an exact count needs no test before it"

### What I did
- Reviewing my own `transform`: a reduction loop with no memory access and an exact count builds no test, so
  `bp.br(ok!, …)` got null. Test `csum` (s += x, 100 times); without the fix the test file fails with `TypeError: br
  takes * args and the attrs {hint}; got null after the args`. Fixed with a constant true test (06f548b).
- Csmith: started on 8bf155a as p4c-vec-cs1, stopped after the fix (`kill -- -2526067` answered `No such process`: the
  pid file holds the outer shell, the group is its child's, 2526068; killed that group), restarted on 06f548b:
  `scripts/18-uu-csmith-detached.sh start . p4c-vec-cs p4c-vec-cs2 4430000 220 2` (native against gcc, private work
  directories ~/ctk-uu/results/p4c-vec-cs2-p0/-p1).
  - p0: `csmith: 220 generated, 38 discarded, 181 agreed, 0 differed, 0 UBError, 0 crashed, 0 refused, 1 timed out`
    (seed 4430143: ctk-native).
  - p1: `csmith: 220 generated, 34 discarded, 185 agreed, 0 differed, 0 UBError, 0 crashed, 0 refused, 1 timed out`
    (seed 4430340: ctk-native).
  - Both timeouts reproduce locally with the vectorizer off (the seed's ctk.mid compiled by compileToSo with
    `vectorize: false`, run under `timeout 10`: status 124, as with it on), so they are not this change's. gcc -O0
    runs seed 4430143 in 18 ms: a finding for ctk-c in general, not for phase 4c. Both programs vectorize two loops in
    the C library's `fmt_fp` (loop98, a run-time count with a carried value; loop120, a reduction).
- Gate: `npm run gate -- affected --base cd43b1d --md /tmp/p4c/gate.md` (it selected 36 suites on uu and 5 on bling):
  `gate affected: FAIL: 41 jobs on uu, bling, 96 records, 434977 passed, 9315 skipped, 2 failing verdicts; 34 min 08 s;
  tree f4a80a503c05 (HEAD 06f548b + changes)`. The two: `realworld/zstd/native` and `realworld-rt/zstd/native`, "timed
  out after 1201 s (its process group was killed), and no records"; the rt log had reached `20/28` runs. uu's load
  average was 26.7 (other agents' timing builds, my Csmith); xz-rt took 28 min 43 s against its ~12. Every other suite
  passed at its count (spec native/checked/rt on both machines, bench 13 × 13 builds on both, c-testsuite 219,
  torture 1518, libc-test 120, test/apps/c 211, test/apps/wasm 255 (uu) / 257 (bling), every other rung).
- `node realworld/realworld.ts all zstd --engines native --jobs 2 --offline --work /tmp/p4c/zstd` on the laptop: 6/6
  programs, "Failures: None", 8 min 41 s.
- Started the two zstd suites alone on uu: `npm run gate -- full --hosts uu --suites
  realworld/zstd/native,realworld-rt/zstd/native`.

### Why
- Csmith and the gate are the correctness evidence for a change that now reaches every x86-64 and AArch64 program.

### What worked
- 0 differed, 0 crashed in 440 Csmith programs.

### What didn't work
- My first wait loop for the gate used `pgrep -f "gate.ts affected --base cd43b1d"` inside an `until` whose own
  command line contains that text (a self-matching wait); stopped it at once (TaskStop) and waited on the task's
  notification instead.

### What I learned
- N/A

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- zstd's timeout under load (see the targeted rerun in the next step).

### What should be done in the future
- Seeds 4430143 and 4430340 time out natively with or without the vectorizer: worth a look by whoever owns the
  backend.

### Code review instructions
- N/A

### Technical details
- Gate record: tools/gate/out/runs/p4c-vectorize-20261207-184027-f5df.json (laptop).


## Step 7: A run-time count tests its length first (fannkuch)

The noisy p4c-v3 run (8bf155a) showed ctk-c's fannkuch at 546 ms, up from 506-510 ms. fannkuch's copy loops
(`for (i = 0; i < n; i++) perm[i] = perm1[i]`, lt_s, about ten elements) were now vectorized. They were never long
enough to enter the vector loop, but every entry still paid the whole test before it: the trip count, the 64-bit
extents, the bounds tests and the overlap pairs.

The preheader of a run-time-count loop now tests only the count. For lt it checks that the 64-bit difference of the
operands, extended the way the latch reads them, is greater than `MIN_VECTOR_TRIPS·F·IL·S`. For ne it checks the
u32 difference. If the check fails, it branches straight to the scalar loop. The trip count, the bounds and the
overlap tests are in a block of their own, `H.vtest`, after that check. Commit 5f8aebb.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Keep a vectorizer change from costing a kernel that it does not speed up.
**Inferred user intent:** Close the gap to clang without regressing the other kernels.
**Commit (code):** 5f8aebb — "vectorize: a run-time count branches to the scalar loop on the count alone, before the
bounds tests"

### What I did
- Split the test before a run-time-count vector loop into the count test (preheader) and `.vtest` (everything else).
- Made the tests' calls cross each threshold: bytes 64/65/66, bytes16s 128/130, rtaxpy 32/33.
- Timed it on uu as p4c-v4: ctk-c's fannkuch went to 500 ms (ctkc-base 509 in the same run).

### Why
- A short copy pays every instruction of the test, and gets nothing back from it.

### What worked
- fannkuch: 1.03× clang (in-run base 1.05×).

### What didn't work
- p4c-v4 also showed ctk-c's matmul at 604 ms against 3345cc7's 498 ms (see Step 9).

### What I learned
- The cheap rejection has to come first. A vectorizer that takes run-time counts sees many short loops.

### What was tricky to build
- The count test has to read the operands the way the latch does (sign- or zero-extended to 64 bits) so that the
  difference cannot wrap.

### What warrants a second pair of eyes
- `MIN_VECTOR_TRIPS·F·IL·S` is a heuristic threshold. A loop just over it pays the full test.

### What should be done in the future
- N/A

### Code review instructions
- `packages/mid/src/opt/vectorize.ts`, transform: the preheader's `least` test, then the `${H}.vtest` block.
- `apps/wasm/test/vectorize.test.ts`: the threshold calls.

### Technical details
- `various/mid4c-timing/p4c-v3.*` (8bf155a, loaded machine) and `p4c-v4.*` (5f8aebb, a quiet run).

## Step 8: main merged (PR #25), the decision log as a parameter of the pass, the targeted gate

The coordinator reported that main had moved to ba6f512 and that PR #25 (CTK-027) had rebuilt `optimizeMid` as
toolkit passes. I merged `origin/main` (766ec6e); there were no conflicts in my files. compileMid's
`vectorizeLog` had called `vectorizeFn` outside the pass, so instruments could not see it. The log is now a
parameter of the pass: `vectorizeLoopsTo(log)` is the same `'vectorize-loops'` pass, and it appends its decisions
to `log`. `vectorizeLoops = vectorizeLoopsTo()` (23d512a).

Following the coordinator's correction, I ran no unrestricted gate after this point, only the suites my change
reaches. Csmith cs3 ran on 23d512a.

### Prompt Context
**User prompt (verbatim):** see Step 1. The coordinator: "When your work reaches a coherent point, merge
`origin/main` into `ctk-015-4c/vectorize`. Re-run your tests and the targeted suites; if your refusal log used
`observe`, put it on `tk.stage` or an instrument. Don't run a full or unrestricted affected gate"
**Assistant interpretation:** Merge main, keep the debug log working on the new pass pipeline, and run targeted
checks.
**Inferred user intent:** The 4c branches combine cleanly on the new main.
**Commit (code):** 766ec6e (merge), 23d512a — "vectorize: the decision log is a parameter of the pass
(vectorizeLoopsTo), so instruments see it"

### What I did
- `git merge origin/main`, then packages/mid's tests (61, plain and with TK_CHECKS=1), packages/backend 12, and
  apps/wasm 257 locally.
- `npm run gate -- full --hosts uu --suites test/packages/mid,test/packages/backend,test/apps/wasm,test/apps/c,`
  `spec/native,spec/native-checked,bench,corpus/c-testsuite/native,realworld/embench/native,`
  `realworld/coremark/native,realworld/zlib/native`
- Csmith cs3: `scripts/18-uu-csmith-detached.sh start . p4c-vec-cs3 p4c-vec-cs3 4431000 220 2` (p0 and p1
  profiles, seeds 4431000-4431439).

### Why
- The log has to live inside the pass. A log kept outside it, or an `observe` hook (deleted in PR #25), would not be
  seen by tk.instrument.

### What worked
- Gate: `gate full: PASS: 11 jobs on uu, 32 records, 144824 passed, 3090 skipped; 4 min 38 s; tree 808ff4476fe0
  (HEAD 23d512a + changes)`. The tree's packages/apps/tools are 23d512a's; the "+ changes" are this ticket's
  untracked docs.
- cs3 p0: `csmith: 220 generated, 37 discarded, 183 agreed, 0 differed, 0 UBError, 0 crashed, 0 refused, 0 timed out`
- cs3 p1: `csmith: 220 generated, 45 discarded, 174 agreed, 0 differed, 0 UBError, 0 crashed, 0 refused, 1 timed out`
  (seed 4431407, ctk-native; status 124 with the vectorizer off too, like Step 6's two).

### What didn't work
- N/A

### What I learned
- The census script (24) still works unchanged: it passes `vectorizeLog` to compileMid.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- N/A

### What should be done in the future
- N/A

### Code review instructions
- `packages/mid/src/opt/vectorize.ts` (end): `vectorizeLoopsTo`. `packages/backend/src/compile.ts`: the
  `ir.apply(...)` line.

### Technical details
- Gate record: tools/gate/out/runs/p4c-vectorize-20261207-204723-c3f5.json (laptop).

## Step 9: The vector loop counts bytes; AArch64's matmul (the inline-a64 agent's finding)

p4c-v4 put ctk-c's matmul at 604 ms on uu, against 498-500 ms at 3345cc7 (Step 3). The cause was e6a121e's
per-stream coefficient. It made every address `lo + (o << 3)`, a scaled lea on x86-64, where 3345cc7 had
`lo + o` with `o` counting bytes. The counter's unit is now the streams' common coefficient m, in bytes, or 1 when
they differ (a byte array beside an int array). The x86-64 asm of matmul's vector loop is 3345cc7's again
(commit 9a08beb).

After that commit, the coordinator passed on the AArch64 4c agent's finding
(`log/09-diary-phase4c-inline-a64.md`, `p4c-a64-k1`). On bling, ctk-c's matmul was 2.63× clang (575 ms against 219),
against 1.50× on x86-64. The cause was the vector loop shifting an element index on every iteration
(`lsl w10, w2, #3` plus two adds), which AArch64's `ldr q` cannot fold. Their hand-edited byte-offset loop ran in
337 ms. The coordinator asked for the fix in the vectorizer or in strength reduction, and for a matmul measurement
on AArch64. 9a08beb is that fix. Its AArch64 vector loop has no shift:
`add w8, w6, w2; add x9, x3, x8; ldr q1, [x9]; … ldr q0, [x8, #48]; …; add w2, w2, #64; cmp w2, #2048; b.ne`.
On bling, ctk-c's matmul is 256 ms (1.17× clang). The other kernels gained as well.

### Prompt Context
**User prompt (verbatim):** see Step 1. The coordinator: "the fix belongs in the vectorizer or strength reduction
(design item 1.4): the vector loop's addresses should advance a byte offset or pointer, not an element index times
the element size. If it fits your current work, include it, and measure matmul on AArch64 with the inline agent's
`scripts/24-bling-bench-detached.sh`"
**Assistant interpretation:** Make the vector loop step a byte offset, and time it on bling.
**Inferred user intent:** The vectorizer's gain carries over to the second native target.
**Commit (code):** 9a08beb — "vectorize: the vector loop counts bytes when its streams share one coefficient"

### What I did
- `unit` = the groups' common m, or 1. The counter advances `per·S·unit` per vector iteration, and
  `ptr = lo + o·(m/unit)`.
- Checked the AArch64 asm locally: `/tmp/p4c/asm.ts matmul … --a64` (compileMid with `target: 'a64'`).
- Ran on bling, from the inline-a64 worktree's copy of the script (not added to this branch, so the two branches do
  not both add it): `24-bling-bench-detached.sh start . p4c-vec p4c-vec-k1 --builds clang,ours,ctkc --rounds 3`.
  This is the same protocol as their p4c-a64-k1 at cd43b1d.

### Why
- x86-64 folds a scale of 8 into its address operand only at a cost (Zen 2's scaled lea), and AArch64's `ldr q`
  scales only by 16. A byte counter costs nothing on either.

### What worked
- bling, cd43b1d (p4c-a64-k1) → 9a08beb (p4c-vec-k1), ms, with the ratio to clang:

  | kernel | clang | ctkc before | ctkc after | ours before | ours after |
  |---|--:|--:|--:|--:|--:|
  | matmul | 219 / 219 | 575 (2.63) | 256 (1.17) | 305 (1.40) | 242 (1.11) |
  | sieve | 328 / 327 | 393 (1.20) | 326 (1.00) | 421 (1.28) | 422 (1.29) |
  | jacobi2d | 253 / 250 | 308 (1.22) | 276 (1.10) | 281 (1.11) | 260 (1.04) |
  | geometric mean | | 1.149 | 1.058 | 1.072 | 1.049 |

  Every other kernel is within 1-2 % of its k1 value.

### What didn't work
- N/A

### What I learned
- The byte counter beats the hand edit (256 against 337 ms). The vector loop is also interleaved 4× (8 doubles per
  iteration) with offsets folded into `ldr q …, #16/#32/#48`.

### What was tricky to build
- With mixed widths (a byte array beside an int array) no single unit is right; it stays 1 and the shifts remain.

### What warrants a second pair of eyes
- bling's runs are "not a timed run" (no timed.sh there); its kernel ratios are stable to a few % between k1 and
  k1-vec on the untouched kernels.

### What should be done in the future
- Mixed-width loops could count in the smallest m and scale the wider streams by a power of 2 (an `add …, lsl #k`
  is free on AArch64).

### Code review instructions
- `packages/mid/src/opt/vectorize.ts`, transform: `unit`, VH's parameter o, and the latch.

### Technical details
- `various/mid4c-timing/p4c-vec-k1.*` (bling). The baseline is the inline-a64 worktree's
  `various/mid4c-timing/p4c-a64-k1.*`.

## Step 10: The final tree (9a08beb): kernels, programs, the targeted gate, Csmith

I timed the final tree on uu for kernels (v5, with cd43b1d's objects as `ctkc-base` in the same run) and for
programs (p2). I ran the targeted gate on uu and bling, because the change now reaches AArch64 as well, and Csmith
cs4. `various/mid4c-timing/before-after.md` gathers the numbers and names every run label.

### Prompt Context
**User prompt (verbatim):** see Step 1. Mid-step, the user asked: "what's p0/p1/p2 ?" (answered: the programs runs
at cd43b1d, 5f8aebb and 9a08beb; the labels are now tabulated at the top of before-after.md).
**Assistant interpretation:** The evidence for the final tree, and a readable index of the timing runs.
**Inferred user intent:** Know what phase 4c item 1 delivers, and on what evidence.
**Commit (code):** N/A (9a08beb is the code; this step commits the diary and the timing files)

### What I did
- `scripts/16-uu-bench-detached.sh start . p4c-vec-v5 p4c-v5 --builds clang,ctkc,ours --rounds 3 --work
  $W/p4c-v5-work --extra ctkc-base=$W/p4c-v0-work/ctkc --extra ctkc-il=$W/p4c-v1-work/ctkc --extra
  ctkc-v4=$W/p4c-v4-work/ctkc --extra ours-base=$W/p4c-v0-work/ours` (W = ~/ctk-uu/results; v1 is 3345cc7, v4 5f8aebb).
- `scripts/16-uu-bench-detached.sh start . p4c-vec-p2 p4c-p2 --workloads programs --builds clang,ctkc --rounds 2`
- `npm run gate -- full --hosts uu,bling --suites test/packages/mid,test/packages/backend,test/apps/wasm,test/apps/c,`
  `spec/native,spec/native-checked,bench,corpus/c-testsuite/native,realworld/embench/native,`
  `realworld/coremark/native,realworld/zlib/native` (bling runs the four of these it has).
- `scripts/18-uu-csmith-detached.sh start . p4c-vec-cs4 p4c-vec-cs4 4432000 220 2`

### Why
- The coordinator: "Csmith runs on your final tree", and targeted suites only.

### What worked
- v5, ctk-c's ratio to clang, before (ctkc-base) → after: sieve 1.28 → 0.98, matmul 1.50 → 1.04, jacobi2d 1.38 →
  1.14, geometric mean 1.136 → 1.068. The ctkc-il column (3345cc7, the interleave commit) has matmul at 1.04 as
  well, and ctkc-v4 (5f8aebb) 1.26: 9a08beb restored 3345cc7's addressing.
- Gate: `gate full: PASS: 15 jobs on uu, bling, 51 records, 288789 passed, 6174 skipped; 6 min 55 s; tree
  2a022607085d (HEAD 9a08beb + changes)`. packages/apps/tools of that tree are 9a08beb's; the changes are this
  ticket's untracked docs.
- cs4 p0: `csmith: 220 generated, 24 discarded, 196 agreed, 0 differed, 0 UBError, 0 crashed, 0 refused, 0 timed out`
- cs4 p1: `csmith: 220 generated, 36 discarded, 184 agreed, 0 differed, 0 UBError, 0 crashed, 0 refused, 0 timed out`

### What didn't work
- micropython: ctk-c 3937 ms (p0) → 4091 (p1) → 4087 (p2), with clang at 1990/1980/1994. That is +3.8 % in two runs
  on two trees, so probably real. micropython-nothrow is +1-3.5 %. I did not find the cause. ctk-c has no switch to
  build one program without the vectorizer, so an A/B needs two builds of the tree.

### What I learned
- Programs barely move: their hot loops are not counted one-block loops over arrays. The geometric mean is 1.455 →
  1.469, inside run-to-run noise except for micropython.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- micropython's 4 %.

### What should be done in the future
- micropython: census its vectorized loops (script 24's approach on its mid) and time it on and off. A suspect is a
  short run-time-count loop that now pays the count test (Step 7) on every entry.
- The register allocator copies v128 phis: one movaps per vector iteration in byte sums.
- jacobi2d's remaining 1.14: clang uses a shufpd recurrence. matmult-int (2.97) is not helped; I did not analyse why.
- The native Csmith timeouts of Step 6/8 (seeds 4430143, 4430340, 4431407) are not this change's: ctk-c in general.

### Code review instructions
- `various/mid4c-timing/before-after.md` first, then p4c-v5.md, p4c-p2.md, p4c-vec-k1.md.

### Technical details
- Gate record: tools/gate/out/runs/p4c-vectorize-20261207-214028-7d6e.json (laptop).
- Csmith logs: uu ~/ctk-uu/results/p4c-vec-cs4-p{0,1}.log.
