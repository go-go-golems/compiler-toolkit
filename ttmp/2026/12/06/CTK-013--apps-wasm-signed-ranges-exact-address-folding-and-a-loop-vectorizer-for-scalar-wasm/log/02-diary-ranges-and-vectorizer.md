---
Title: 'Diary: ranges and vectorizer'
Ticket: CTK-013
Status: active
Topics:
    - compiler
    - webassembly
    - simd
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-06T11:17:52.154567957-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: ranges and vectorizer

The subagent's diary for CTK-013: signed ranges and exact address folding (V1), then a loop vectorizer for scalar
Wasm (V2). Steps are in chronological order. The coordinator's diary is `01-diary.md`.

## Step 1: Orientation: the task, the code to read, the build

I was started by the coordinator on branch `ctk-013/vec` (aa55305, from `ctk-009/simd`) with two phases: V1, signed
ranges in `opt/ranges.ts` so the x86-64 selector folds address arithmetic that wraps through a negative loop counter
and `opt/checks.ts` hoists such loops' checks; V2, an IR loop vectorizer. This step reads the code and sets up.

### Prompt Context
**User prompt (verbatim):** "why is jacobi2d so much slower than the rest?"; "could our wasm backend do the
vectorization?"; "what does the range analysis  entail?"; "start and we'll figure out the merge, it can't be that bad,
right?" (the user's words as the coordinator relayed them; the coordinator's diary Step 1 quotes them too)
**Assistant interpretation:** V1: signed intervals and a no-signed-overflow fact beside the unsigned ranges; i32 values
that may live sign-extended in their 64-bit register where that makes an address exact, with every 64-bit consumer
handled; checks.ts bounding such loops; the 0.2 reload. V2: `opt/vectorize.ts`, target-independent, legal under Wasm's
strict rules (precise traps, one linear memory, no fast-math), off on RV32. Measure each.
**Inferred user intent:** close jacobi2d's (and matmul's) gap to native clang on x86-64, for clang's scalar modules and
for ctk-c's output, without making the merge with the AArch64 branch (CTK-012) hard.
**Commit (code):** N/A

### What I did
- `npm ci` in the worktree; read `src/opt/` (ranges, checks, clone, unroll, index), `backend/compile.ts`,
  `backend/legalize.ts`, `x64/select.ts`, `x64/fold.ts`, `x64/ir.ts`, `x64/emit.ts`, parts of `x64/simd.ts`, `ir.ts`,
  the tests `unroll`, `checks`, `differential.ts`, the bench README and `native/bench.ts`, CTK-009's diary Step 6 and
  its scripts 50 and 51.
- `node apps/wasm/bench/build.ts` to get `bench/out/` (the worktree had none).

### Why
- The merge rules (keep `Ranges.of()` and all exports; small named steps in `compile.ts`; no moves in `src/opt/`) and
  the RV32 byte-identity gate shape the design, so I read every user of the passes first.

### What worked
- Users of the opt passes: `backend/compile.ts` (x86-64: unroll, then checkOpt in the checked build),
  `rv32/prepare.ts` (RV32 runs unrollLoops and checkOpt too), `backend/legalize.ts` (the spec runner), and the x86-64
  selector, which calls `analyzeRanges` itself (`rangeOf`).

### What didn't work
N/A

### What I learned
- RV32 also runs `checkOpt` and `unrollLoops` (`src/rv32/prepare.ts`). So any change in what `checks.ts` hoists, or in
  what `Ranges.of()` returns, could change RV32's output, which must stay byte-identical. The signed analysis must
  therefore leave `of()` exactly as it is, and the signed use in `checks.ts` must be an option the x86-64 pipeline
  turns on (unless the RV32 modules turn out unaffected; to be measured).
- Every 64-bit reader of an i32 register in the x86-64 backend today relies on "an i32 is zero-extended"
  (`x64/ir.ts` header). From `emit.ts` and `select.ts`, the readers of all 64 bits: the index of every address (load,
  store, storei, fopm, alum, vload, vstore, memcheck, memchecks and its slow path, inbounds, brinb), `memOperand`'s
  64-bit lea for offsets >= 2^31, `i64.extend_i32_u` (a copy), `f32/f64.convert_i32_u` (cvtsi2sd from the 64-bit
  register), `switch` (`jmp [r11 + idx*8]`), `call_indirect` (`[r11 + rax*8]`), call arguments (callee parameters
  are assumed zero-extended), stack arguments (`outarg`), returns (rax), multi-value results (`retstore`), and the
  runtime calls. 64-bit moves (copies, edge copies, spills, reloads) carry whatever form the value has.

### What was tricky to build
N/A

### What warrants a second pair of eyes
N/A

### What should be done in the future
N/A

### Code review instructions
N/A

### Technical details
- Worktree `/home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/vec`, branch `ctk-013/vec` at aa55305.
- Load average at the start: 14.97 13.17 9.80 (other agents' work).

## Step 2: Verifying the coordinator's findings; two corrections to the brief

Before changing anything I compiled jacobi2d and matmul (scalar and `-msimd128`, plain and checked) with the base
compiler and read the IR and the assembler. The findings hold for the SIMD module, with two corrections of my own
(below). While I was at it the coordinator sent two corrections to the brief's RV32 rule; the second replaces the first.

### Prompt Context
**User prompt (verbatim):** see Step 1. The coordinator relayed, first: "the rule "RV32's output stays byte-identical"
is too strict for V1" (shared changes may change RV32's output; list the changed modules, keep `spec:rv32-emu` at its
count, check the rv32-emu checksums, report the P4 cycle model before and after; no board). Then, replacing that, the
user's words: "the output of the program should stay correct, but the binaries themselves can change anyway we want."
**Assistant interpretation:** No byte-identity gate anywhere (RV32 included, also between V1 and V2). What stays:
correctness (spec suites at their counts on every engine I touch, checksums, tests) and performance reporting (x86-64
timing; the P4 cycle model when RV32 code changes). The vectorizer stays off on RV32 because the PIE has no float
lanes and CTK-009's integer estimate was too small, not to protect binaries.
**Inferred user intent:** let shared improvements (checks.ts hoisting more) benefit RV32 too, judged by the model.
**Commit (code):** N/A

### What I did
- `npm run wasm -- asm bench/out/M.wasm --c-exports --init bench_init [--checked]` for jacobi2d, matmul and their
  `.simd` modules into the scratchpad; `npm run wasm -- ir …` for the IR.
- `scripts/01-ir-after-passes.ts FILE FN unroll,bounds,checks`: the IR after the passes (the spec runner's names).
- `scripts/02-fingerprints.ts OUT --rv32 DIR`: per-module files and sha256 of the x86-64 assembler (13 benchmarks,
  scalar and SIMD, plain and checked) and of the RV32 images (P4 sizes, from CTK-009's `05-rv32-images.ts build`), to
  report which outputs change. Baseline written in 6 s (104 files).
- Started the P4 cycle model baseline: CTK-007's `81-model-bench.ts --img-dir <baseline RV32 scalar images>`.

### Why
- The diagnosis decides the design: which value fails to fold, and why checked mode does not hoist.

### What worked
- **SIMD module, confirmed.** In `loop9`/`loop13` of jacobi2d.simd the counter `%59` starts at `i32.const -4080`,
  steps by 16 and the latch is `br %84` (continue while next != 0); every address is `i32.add(%60, K)` with
  `%60 = i32.add(%85, %59)` (`%85` the row offset, an outer induction variable). The unsigned analysis gives `%59` the
  range [4294963216, 4294967280] and `%60` none (the sums neither all wrap nor all stay). Our loop: 22 instructions
  per vector of 2 points in the second sweep, 23 in the first (five 32-bit `lea`s for addresses, one `lea` for the
  row sum).
- **The scalar module is not affected.** clang's scalar jacobi2d counts j from 0 to 4080 by 8; the addresses fold
  already and our unroller doubles the loop: 9 instructions per point, all loads but one folded into `addsd`.
- **The 0.2 reload, found.** clang's Wasm defines `%81 = v128.const 0.2,0.2` inside the first sweep's loop body and
  reuses that local in the second sweep (the first definition dominates the second loop). We place values where Wasm
  defines them and hoist nothing, so the first loop rematerializes the constant every iteration
  (`movdqa xmm3, [rip + .LCv8]`) and the second keeps it in a register.
- **Why checked mode does not hoist in the first sweep: the same constant.** `canClone` refuses loops with a value used
  outside the loop unless its type is i32, i64, f32, f64 or a reference: `%81` is a v128 used in the second sweep, so
  `versionLoops` cannot copy the first sweep's loop. The second sweep is versioned (its preheader tests
  `[rcx + 2110456]`). Its checks are not merged either: `merge-checks` treats `v128.load` as a barrier (`READS` holds
  only the scalar `LOADS`).

### What didn't work
N/A

### What I learned
- Folding the loads into `addpd` (the coordinator's "loads cannot fold into addpd") needs more than exact addresses:
  a legacy-SSE memory operand of a packed instruction must be 16-byte aligned, and Wasm's `align=16` is only a hint.
  `x64/fold.ts` folds scalar `fop`/`alu` only. Exact addresses remove the `lea`s; folding packed loads would also
  need an alignment proof. Not in scope; noted.
- A small waste in versioned preheaders: `mem.inbounds` fused into its branch (`brinb`) still leaves the `inbounds`
  value (`setbe`/`movzx`), since the op has an effect and dce keeps it (4 instructions per loop entry).

### What was tricky to build
N/A

### What warrants a second pair of eyes
N/A

### What should be done in the future
- Fold packed loads where alignment can be proven (a known-bits/congruence analysis); `inbounds` left behind by `brinb`.

### Code review instructions
- `node --conditions=ctk-source ttmp/.../scripts/01-ir-after-passes.ts apps/wasm/bench/out/jacobi2d.simd.wasm bench_run unroll,bounds,checks`

### Technical details
- The second sweep's loop (base, 22 instructions): `movaps; lea r10d,[rcx+rsi]; lea r9d,[r10+9208]; lea r8d,[r10+2106368];
  movdqu; movaps; palignr; lea; movdqu; addpd; addpd; lea; movdqu; addpd; lea; movdqu; addpd; mulpd; movdqu (store);
  lea esi,[rsi+16]; test esi,esi; jne`.

## Step 3: V1 — signed ranges, the sign-extended register form, the hoisted constant, and their tests

V1's code: a signed range analysis beside the unsigned one (`opt/ranges.ts`), a choice of which i32 values x86-64
keeps sign-extended (`x64/forms.ts`), the selector changes that produce and consume that form (`x64/select.ts`), a
small pass that hoists clang's loop-invariant `v128.const` (`x64/hoist.ts`), and the checked build's use of the signed
ranges (`opt/checks.ts`, `opt/clone.ts`). Then a test file for the edges (`test/signed.test.ts`). The jacobi2d SIMD
inner loop went from 22/23 instructions per vector to 17 in both sweeps; seven failures on the way, all below.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** V1 of the brief: signed ranges with nsw facts; i32 values in sign-extended 64-bit
registers where that makes an address exact; every 64-bit consumer gets the form it expects, listed and tested; the
checked build hoists such loops; the 0.2 reload.
**Inferred user intent:** jacobi2d's SIMD loop as tight as clang's native one, without breaking wrapping semantics.
**Commit (code):** N/A yet (gates running; Step 4).

### What I did
- `opt/ranges.ts` (appended; `Ranges.of()` and every existing export unchanged): `SignedRanges { of, nsw, unsigned }`,
  `analyzeSignedRanges(fn, R?)`, `inductionRangeSigned(init, step, rel, B, onNext)`, `signedOfUnsigned(r)`. Intervals
  in [-2^31, 2^31); a transfer function per op whose result is unknown when the exact result could leave that
  interval (that is the `nsw` fact for add, sub, mul, shl); induction variables of the latch test (`lt_s`, `le_s`,
  `gt_s`, `ge_s`, `ne` with an exact start and a step that divides the distance); each value met with the signed
  reading of its unsigned range; a fixpoint of at most 20 rounds with widening after 3 changes of a value.
- `x64/forms.ts` (new): the header lists the two forms and every consumer's rule. `chooseForms(fn, R, S)` seeds the
  index of each access whose fold fails with the unsigned range and succeeds with the signed one (peeling the address
  as memOperand peels it), and takes it with everything it needs (`producible`: constants, nsw add/sub of SX or dual
  values, block parameters whose every incoming argument is producible); a seed that needs anything else is dropped.
- `x64/select.ts`: `formsOf(fn)` (cached per function); an i32 constant in SX is a 64-bit `mov r, imm`; an SX add/sub
  is a 64-bit `lea` (`addConst64` for constants); every operand that is SX and not dual is zero-extended (`mov r32,
  r32`) unless its reader reads 32 bits only (`READS32`/`reads32`) or it is an edge into an SX block parameter;
  `rangeOf` returns the range of the 64-bit register value (`Forms.reg`); memOperand zero-extends an index it did not
  fold. Also: memOperand folds `(y << s) + k` in one step from y's range (fannkuch, below); a `mem.inbounds` fused into
  its branch is erased (Step 2's leftover `setbe`/`movzx`).
- `x64/hoist.ts` (new, a step `hoist` in `backend/compile.ts` before unrolling): a `v128.const` defined in a loop and
  used after it moves to the loop's preheader.
- `opt/checks.ts`: `decompose` falls back to the signed range of a part (lazily computed); a part whose signed range
  can make the sum negative is not hoisted; `merge-checks` counts `v128.load`s as reads (not barriers).
  `opt/clone.ts`: `canClone` accepts a v128 used outside the loop.
- `test/signed.test.ts` (new) and `test/fold.test.ts` (the `ivwrap` case now folds sign-extended; comment and an
  assertion updated).
- Ticket scripts: `03-asm-delta.sh BEFORE AFTER` (instructions per changed assembler file),
  `04-v128-consts-in-loops.ts` (the v128 constants inside loops of a module), `05-gates.sh OUT [gate…]`.

### Why
- The fold `[r15 + N(x)*scale + k]` is exact iff N(x)*scale + k ∈ [0, 2^32). For `row + counter` with counter in
  [-4080, -16] that holds when N is the signed value and fails when it is the unsigned one. Keeping exactly those
  values sign-extended, and zero-extending them for every reader of all 64 bits, keeps i32 semantics.
- Hoisting the constant instead of special-casing the second sweep: clang reuses the local across loops, so the
  first loop must not rematerialize it every iteration, and `canClone` must accept the v128 for versioning.

### What worked
- jacobi2d.simd, both sweeps, 17 instructions per vector (was 22 and 23): `lea r8, [rcx + rsi]` (64-bit row + counter)
  and every load `[r15 + r8 + K]`; `lea rsi, [rsi + 16]`; `test esi, esi`; the 0.2 constant loaded once before the
  first loop (`movdqa xmm3, [rip + .LCv8]`) and kept for the second.
- In the checked build both sweeps are versioned now (preheader tests at `[rcx + 2106360]` and `[rcx + 2110456]`).
- `node --conditions=ctk-source --test test/signed.test.ts`: 5 pass in both modes (after the fixes below);
  checks/unroll/fold tests 15/15; first full `npm test`: 247 pass, 0 fail, both modes (1:56).

### What didn't work
1. First SX compile of jacobi2d.simd: a `mov r8d, r9d` before each folded access. memOperand zero-extended the index
   it had peeled the constant off (`zx(index)`); fixed to zero-extend only an index it did not fold (`index === p`).
2. `node --conditions=ctk-source --test test/signed.test.ts`: 2 pass, 3 fail.
   - `inductionRangeSigned({lo:64,hi:64}, -8, 'gt_s', -72>>>0, true)` returned `{ r: { lo: -71, hi: 64 }, trips: 17 }`
     (expected lo -64): the bound was the conservative `B + 1`. Fixed: with an exact start the last value is
     `init + floor((init - B - 1)/s)*s` (and likewise for `lt_s`).
   - `small: a 64-bit sum`: the asm had `lea edx, [rdx + rcx + 512]` / `add eax, DWORD PTR [r15 + rdx]`. With one use,
     the lowering merges the constant into the sum's `lea` (32 bits, which is correct: the low 32 bits of SX operands),
     so memOperand has nothing to peel. Same instruction count as a 64-bit sum plus a folded 512; the benchmarks'
     sums have several uses (clang's row sum feeds every access), so the tests use two loads per sum.
   - `TypeError: module has no function 'up'`: IR functions are named `f<index>` when the module has no name section;
     the test looks them up by index now.
3. `AssertionError [ERR_ASSERTION]: wrapx: 512 not folded` — my regex `/\+ 512\]/` matched the 32-bit `lea edx,
   [rdi + rcx + 512]` (the correct, unfolded code). Assertions now look at `PTR [r15 + r + 512]` only.
4. `AssertionError [ERR_ASSERTION]: negaddr: 64 not folded` — the asm had `add eax, DWORD PTR [r15 + rcx + 64]` in
   the unrolled loop's first four copies: base behavior and exact (there the unsigned range of i is below 2^32 - 64,
   and the address lands in the guard region, which traps). The test asserts instead that negaddr's counter is not
   sign-extended.
5. `AssertionError [ERR_ASSERTION]: up: [r15 + x' + i + 1024]` — the same single-use merge as 2; tests use two loads.
6. After the first fingerprint (`02-fingerprints.ts` + `03-asm-delta.sh` against the baseline), fannkuch had
   `lea rbp, [r9 - 2]` (SX, as forms.ts chose) but still `mov r10, rbp; shl r10d, 2; lea r10d, [r10 + 1072];
   mov DWORD PTR [r15 + r10], ebx` (as in base): forms.ts peels `(y << 2) + k` at once, memOperand only one step at a
   time and the shift's own range is unknown. Added the one-step fold in memOperand: now `mov DWORD PTR
   [r15 + rbx*4 + 1072]` (4 instructions to 1 per store, 18 fewer in the function).
7. Hoisting every in-loop v128 constant made things worse elsewhere: sieve.simd got a zero vector spilled
   (`sub rsp, 16; pxor; movups [rsp + 0], xmm0; … movups xmm1, [rsp + 0]`), stack references grew 30 → 34 in
   nbody.simd and 16 → 25 in sha256.simd (the allocator does not rematerialize). Restricted to constants used after
   their loop (`04-v128-consts-in-loops.ts`: in the 13 SIMD modules that is jacobi2d's `%81` only) and never all-zero
   or all-ones; sieve, nbody, sha256 back to base there. Also `src/backend/x64/hoist.ts(28,25): error TS2488: Type
   'ArrayLike<number>' must have a '[Symbol.iterator]()' method that returns an iterator.` → `Array.from`.

### What I learned
- The selector's `addConst` merging constants into single-use `lea`s is what decides whether an address keeps a
  peelable constant; the signed form helps only sums with several uses (or a counter used directly).
- The sign-extended form spreads to more benchmarks than jacobi2d: every clang loop that counts a negative index up
  to zero (`mov rcx, -16384` in chacha20, crc32, sha256; `-1048576` in quicksort) now folds `[r15 + rcx + K]`.

### What was tricky to build
- The set of consumers. Every op not listed as a 32-bit reader gets a zero-extended copy by default (`op` wrapper),
  so a forgotten reader costs a `mov`, not a wrong result. The 32-bit readers must be right instead: an operand
  listed there must really be read by a 32-bit instruction (select's cmov writes 32 bits, so its result is ZX).
- Block parameters: an SX parameter needs every incoming edge SX or dual (`producible` on args); an edge into a non-SX
  parameter zero-extends; the exit edges of a loop whose counter is SX (exitedge, retneg) take a copy.

### What warrants a second pair of eyes
- `READS32`/`reads32` in select.ts against the lowering of each listed op: a 32-bit reader that actually uses a 64-bit
  register (for example an addressing mode built from the operand) would read the sign-extended high half.
- The signed transfer functions' overflow conditions (ranges.ts `transferSigned`).

### What should be done in the future
- A rematerializing allocator would make hoisting every invariant v128 constant pay.

### Code review instructions
- Start at `apps/wasm/src/backend/x64/forms.ts` (header), then `select.ts` (`op` wrapper, `memOperand`, the SX add/sub
  and i32.const lowering), `opt/ranges.ts` (`analyzeSignedRanges`, `inductionRangeSigned`).
- `node --conditions=ctk-source --test apps/wasm/test/signed.test.ts` (and with `TK_CHECKS=1`).

### Technical details
- 64-bit consumers and their tests (signed.test.ts function → consumer): extu → i64.extend_i32_u; cvtu, cvtu32 →
  f64/f32.convert_i32_u; callarg → call argument in a register; manyargs → seventh call argument (on the stack);
  retneg, callret → return value (and the caller's extend); exitedge → edge into a non-SX block parameter; switch →
  br_table's jump-table index; callind → call_indirect's index (traps); fill → runtime call argument (memory.fill,
  traps); bigoff → the 64-bit `lea` of an offset ≥ 2^31 (traps; `mov esi, edx` before it); sel → select (32-bit cmov,
  no copy needed). Address folding: wrapx (must not fold: x + i wraps), small (folds), negaddr/negaddr2 (negative final
  address must trap), up/down/upne (through zero). Every one is compared with the reference interpreter natively in
  both builds and on the interpreter after `unroll,bounds,checks`.

## Step 4: V1 gates, the 64-bit consumers' tests, measurements, commit

The gates pass at their counts, the benchmark checksums agree in both builds of both kinds of module, and the P4
cycle model of the three RV32 images that changed is 0.2–0.8% better. Before the gates I added the consumers the first
tests did not cover (br_table, call_indirect, a runtime call, the 64-bit lea of an offset ≥ 2^31, f32.convert_i32_u,
the stack argument, the return value, select). V1 is committed alone; V2 (the vectorizer, already started in the
working tree) was set aside for the commit and for the V1 fingerprints.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** the brief's V1 gates and measurements, then the V1 commit.
**Inferred user intent:** V1 as a validated boundary that stands on its own.
**Commit (code):** see the commit after this step — "apps/wasm: signed ranges and the sign-extended i32 form on x86-64 (CTK-013 V1)"

### What I did
- `test/signed.test.ts`: functions `retneg`, `callret`, `manyargs` (+ `seventh`), `cvtu32`, `switch`, `callind`,
  `fill`, `bigoff`, `sel`; the module got a table. All in the differential run (interpreter after
  `unroll,bounds,checks`, native plain and checked).
- `scripts/05-gates.sh $S/gates-v1 tests spec legalize native checked rv32` (sequential, one gate at a time).
- `npm run bench:build -w apps/wasm`, then CTK-006 `06-quick-checksums.sh` and CTK-009 `22-simd-checksums.sh`.
- CTK-007 `81-model-bench.ts --img-dir <fp>/rv32/simd --only jacobi2d,nbody,quicksort --jobs 2` for base and V1.
- `scripts/06-loop-sizes.ts FILE.s [--grep RE]`: the loops of an assembler file (backward jumps), instructions each.
- Final V1 fingerprints (`02-fingerprints.ts`) and `03-asm-delta.sh fp-base fp-v1`.

### Why
- The brief: every 64-bit consumer listed and tested; gates before a commit; V1 measured alone.

### What worked
- Tests: `npm test` 247 pass, 0 fail, both modes (145 s).
- Spec (counts as in the baseline): interpreter v1 18830 / v2 52811 passed, 0 failed; `--legalize bounds,checks`
  the same; `--native` and `--native --checked` v1 18830 / v2 52811 passed, 0 failed; `spec:rv32-emu` v1 18830 / v2
  52811 passed, 0 failed. "Refused with another message": interpreter 0/1, native and checked 1/2 (elem; bulk,
  select), rv32 0/1 — the known ones (CTK-009's diary records the same).
- Checksums: all 13 scalar modules `ok` in ours and ours-checked; "all SIMD checksums agree with native".
- P4 cycle model (n = P4 n / 8), the RV32 SIMD images that changed (the scalar images did not change):
  nbody 79.75 → 79.58 Mcycles (0.998), quicksort 48.85 → 48.73 (0.998), jacobi2d 91.35 → 90.58 (0.992); checksums
  equal. Why they changed: `opt/checks.ts` (shared with RV32) now merges checks across v128 loads and versions
  loops that keep a v128 value used after them.
- Inner loops, instructions (06-loop-sizes.ts):

  | loop | base | V1 |
  |---|--:|--:|
  | jacobi2d.simd sweep 1, per vector of 2 points | 23 | 17 |
  | jacobi2d.simd sweep 2 | 22 | 17 |
  | jacobi2d.simd checked, sweep 1 | 38 (not versioned) | 17 (+ a checked copy of 21) |
  | jacobi2d.simd checked, sweep 2 | 22 (+ checked copy 37) | 17 (+ 21) |
  | jacobi2d scalar, per 2 points (unrolled ×2) | 20 | 20 |
  | matmul scalar, per 16 elements (unrolled ×8) | 90 | 90 |
  | matmul.simd, per 32 elements | 106 | 106 |
  | matmul checked / matmul.simd checked | 186 / 202 | 186 / 202 |

- x86-64 output, per changed file (instructions before → after) and why:
  - chacha20, crc32, sha256 (`mov ecx, 4294950912` → `mov rcx, -16384`) and quicksort (`-1048576`), scalar and SIMD,
    plain and checked: clang's initialization loops count a negative index up to 0; the addresses fold now
    (`[r15 + rcx + 17408]`), -16 to -76 instructions per file (chacha20 552 → 536, crc32 392 → 360, sha256
    1021 → 1005, quicksort 420 → 401; checked: 879 → 843, 976 → 908, 2217 → 2177, 772 → 727).
  - fannkuch (scalar, both builds): `(n - k) * 4 + 1072` stores fold (`[r15 + rbx*4 + 1072]`): 352 → 334, 407 → 389.
  - jacobi2d.simd: 389 → 379 (both sweeps 17, the constant loaded once); checked 912 → 926 (the first sweep is
    versioned now: a second copy).
  - jacobi2d, matmul, nbody checked (scalar): -16, -8, -4: the `setbe`/`movzx` of a fused `mem.inbounds`, gone.
  - matmul.simd.checked 1350 → 1414, nbody.simd.checked 725 → 748: merge-checks now merges across v128 loads,
    which moves checks to out-of-line slow paths (`.Lx*_cold`); the hot loops are equal or shorter (nbody's
    172 → 161 and 287 → 280; matmul's 202 → 202).
  - Unchanged: fib, sieve, mandelbrot, xorshift64, binary_trees (all builds), matmul and nbody plain and their SIMD
    plain builds, jacobi2d scalar plain.

### What didn't work
N/A (the first gate run passed).

### What I learned
- The RV32 benefit came for free from the shared checks.ts fixes; the sign-extended form itself is x86-64 only.

### What was tricky to build
- Committing V1 alone with V2 in the working tree: compile.ts, legalize.ts, opt/index.ts and native/bench.ts hold
  V2 lines; I copied the files to the scratchpad, removed V2's lines, took the V1 fingerprints, committed, and
  restored them.

### What warrants a second pair of eyes
- The merge-checks change makes checked SIMD files larger (cold paths) — hot loops are not longer, but the timing
  of matmul.simd.checked and nbody.simd.checked should confirm it.

### What should be done in the future
- Time V1 (in V2's timing session, as the V2 build with `--no-vectorize`).

### Code review instructions
- `node --conditions=ctk-source --test apps/wasm/test/signed.test.ts apps/wasm/test/fold.test.ts`
- `ttmp/.../scripts/03-asm-delta.sh BEFORE AFTER` on two `02-fingerprints.ts` directories.

### Technical details
- Gate logs: scratchpad `ctk013/gates-v1/` (gates.txt with the summary lines). Model: `ctk013/model-simd-v1.log`.

## Step 5: V2 — the loop vectorizer (opt/vectorize.ts), its tests, the census

`opt/vectorize.ts` takes counted one-block loops whose accesses are full-width and affine in the counter, builds
packs of VF lanes from the stores backwards (an SLP over the F iterations of a vector iteration, or over clang's own
unrolled copies), checks the legality rules of its header, and adds a vector loop before the scalar one: a test in
the preheader (every stream in bounds for the whole vector part; streams that may meet apart), a vector preheader
(splats, carried packs), the vector loop, and a block that enters the scalar loop for the remainder. It vectorizes
jacobi2d's two sweeps (17 instructions per 2 points, as clang's own SIMD loop, `palignr` and all) and matmul's inner
loop in clang's scalar modules, and the same loops in ctk-c's modules once addresses may scale the counter.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** V2 of the brief: a target-independent IR pass in src/opt producing v128 IR, scoped to
counted innermost one-block loops, with written and tested legality rules, a cost model, a scalar remainder, off on
RV32; targets jacobi2d and matmul (clang's scalar modules) and ctk-c's modules; a census of the 13 benchmarks.
**Inferred user intent:** the answer to "could our wasm backend do the vectorization?" with numbers.
**Commit (code):** N/A yet.

### What I did
- `src/opt/vectorize.ts`: `vectorizeFn(fn, log?)` and the pass `vectorizeLoops`; header with the shape, the packs,
  7 legality rules and the cost rule. Exported from `opt/index.ts`; `vectorize` added to `LEGALIZATIONS`
  (`npm run spec -- --legalize vectorize,…`); a step `vectorize` in `backend/compile.ts` after `hoist`, before
  `unroll` (option `vectorize: false` turns it off); `native/bench.ts --no-vectorize`. RV32 does not run it
  (`rv32/prepare.ts` lists its own passes).
- `test/vectorize.test.ts`: 24 functions, one per rule and shape (axpy with constant bases; with a base parameter and
  an overlap test, called overlapping; a true dependence one element away; an anti-dependence; a dependence one
  vector away; stride 2; an address from a load; a float prefix sum; division; i64 multiply; 13 iterations; i32
  lanes with 19 iterations; 6 iterations; jacobi2d's recurrence with 15 iterations; clang's unrolled matmul body; a
  live-out; in place; stores past the end of the memory; mixed widths; an invariant shift count; ctk-c's `i << 3`;
  two strides). Verdicts checked on the IR; x86-64 code checked for mulpd/palignr/addpd/paddd; outcomes checked on
  the interpreter after `vectorize` and after `vectorize,unroll,bounds,checks`, and natively in both builds.
- `scripts/07-vectorize-census.ts FILE.wasm …`: every loop's verdict and reason; `scripts/08-ctkc-modules.ts`:
  ctk-c's 13 modules at the benchmarks' sizes from a `git archive ctk-008/c` tree (wasm), and their shared objects
  compiled by this branch (so).

### Why
- SLP over the window's iterations treats clang's unrolled bodies (matmul: U = 2 copies, F = 1) and plain loops
  (jacobi2d: U = 1, F = 2) the same way, and needs no unrolling before it: lane (v, c) is value v at iteration c.
- The first-order recurrence is what clang's scalar jacobi2d has (`%68`, the previous iteration's A[i][j+1]); without
  it the sweeps could not vectorize at all.

### What worked
- jacobi2d's vector loop on x86-64: `movdqu; movaps; palignr; movdqu; addpd ×4; mulpd; movdqu (store); lea; cmp;
  jne` — 17 instructions per 2 points (scalar: 20 per 2 points, unrolled ×2).
- matmul's inner loop: 66 instructions per 16 elements (unrolled ×8 by unroll.ts) against 90.
- `node --conditions=ctk-source --test test/vectorize.test.ts`: 4 tests pass (the differential one in 22 s).
- Census, clang's scalar modules (81 loops): 5 vectorized (jacobi2d loop9, loop13; matmul loop10; sha256 compress
  loop1, the message schedule's byte swaps, i32 ×4; chacha20 loop10, i32 ×4); SIMD modules (83 loops): 1 (chacha20's
  loop10 again, which clang left scalar); ctk-c's modules (88 loops): 5 (jacobi2d's two sweeps, matmul's inner loop
  and its row clearing, chacha20_xor's word loop).

### What didn't work
1. First census run: `TkError: jump is not in block loop8` (at `copyValue` ← `hoist` ← `transform`): the builder was
   anchored at the preheader's jump, which I had already replaced with the branch; the splats' scalars were hoisted
   after that. Fixed: everything the vector loop needs from the preheader is computed before the branch.
2. `TypeError: pass verify-ssa: .run(…) takes a function, got a Fn` in my census script (`tk.std.verifySSA.run?.(fn)`
   sets a pass's function); it applies the pass to the module now.
3. Test expectations I got wrong: `sum` is refused as `a value used after the loop (%7)` (checked before "no
   stores"), `axpy` runs 2 iterations per vector iteration (F = 2), `mixed` was refused for its conversion before
   the widths (rewritten with f64 and i32 accesses), `oob` has 3 tests. And a test function of mine did not validate:
   `CompileError [ValidationError]: type mismatch (in function 22)` (I had left out an `f64.mul`).
4. ctk-c's modules: every candidate refused with `step 1 is not a multiple of the element size 8`: ctk-c counts
   elements and scales (`%83 = i32.shl %81, 3`). Addresses are now `invariants + m·iv + k` (shl and mul by constants
   of a counter expression without invariant terms), one m for all accesses ("accesses with different strides"
   otherwise), stride B = m·S.

### What I learned
- The refusals in the 13 benchmarks are mostly about shape, not legality: byte stores (`i32.store8`), rotates,
  selects, loops counting down, live-outs (reductions). Only jacobi2d and matmul have the loops the brief targets.

### What was tricky to build
- The order of the vector body against memory dependences: packs are emitted operands-first from the stores in body
  order; rule 2 then checks every overlapping pair of the window against that order, rather than assuming one.
- The precise-trap test must cover dead loads too (a scalar loop traps on a load whose value nobody uses).

### What warrants a second pair of eyes
- `transform`'s remainder entry: the scalar loop gets the counter's next value and each carried pack's last lane; a
  carried value that no pack reads gets its entering value (it is dead in the loop).
- The cost rule is crude (values counted, not cycles); its numbers are in the census lines.

### What should be done in the future
- The vector loop of jacobi2d runs 255 times (odd), so unroll.ts does not unroll it; peeling one iteration would let it.
- In the checked build, versionLoops copies the vector loop again (its checks are redundant after the vectorizer's
  test); a mark on the vector loop could skip that.

### Code review instructions
- `apps/wasm/src/opt/vectorize.ts` top to bottom: header, `plan` (rules in order), `transform`.
- `node --conditions=ctk-source ttmp/.../scripts/07-vectorize-census.ts apps/wasm/bench/out/jacobi2d.wasm --ir bench_run`

### Technical details
- Census files: scratchpad `ctk013/census-{scalar,simd,ctkc}.txt`.

## Step 6: V2 — outer-loop values as splats, the reference document, the gates

A value from an outer loop's header (an `arg` of a block that is not the vectorized loop) used as data in every lane
must be a splat. The pack builder took a lane-uniform value as a splat only when it was not an `arg` or was one of the
loop's own invariant parameters, so `for r { k = …; for i { Y[r][i] = k·X[i] } }` was refused. A test (`outerk`) pins
it. The reference document is written; the V2 gates are running.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** V2 continued: tests for the shapes ctk-c produces; reference document; gates.
**Inferred user intent:** see Step 5.
**Commit (code):** N/A yet.

### What I did
- `plan` in `opt/vectorize.ts`: a pack whose lanes are all one value that `variant()` says is not computed in the loop
  is a splat, whatever its kind. Test functions `scaled` (ctk-c's `i << 3` addressing: vectorized), `strides`
  (`i << 3` and `i << 4` in one loop: refused) and `outerk` (an outer loop's carried f64 as the factor: inner loop
  vectorized, "2 lanes … 16 vector").
- `scripts/05-gates.sh` gains `legalize-vec` (`npm run spec -- --legalize vectorize,unroll,bounds,checks`).
- `scripts/09-timing.sh`: the timing session (base aa55305, V1, V2; plain and checked; scalar and SIMD; ctk-c's
  modules through the three), with the brief's wait rule.
- Base tree for timing: `git archive aa55305 apps/wasm/src apps/wasm/package.json apps/wasm/bench/benchmarks.ts
  apps/wasm/bench/build.ts` into scratch `ctk013/base-tree`, toolkit and rv32 linked (`git diff aa55305 HEAD --
  packages` is empty), bench/out's .wasm linked; `src/native/bench.ts` there built `so-base/{ours,ours-checked}`, and
  `08-ctkc-modules.ts so` copied into that tree built `so-ctkc-base` (both exit 0).
- Reference document `reference/01-signed-ranges-and-loop-vectorization-in-apps-wasm.md` (docmgr), timing section
  pending.

### Why
- ctk-c's matmul and nbody pass loop-carried scalars of the outer loop into the inner one; the old rule was a guard
  against treating the loop's own carried values as invariant, which `variant()` already covers.

### What worked
- `node --conditions=ctk-source --test test/vectorize.test.ts`: `ℹ pass 4 ℹ fail 0` with the three new functions.
- Without the fix (old condition put back for one run): `vectorize f23 loop2: refused — lanes not alike (arg)`;
  with it: `vectorize f23 loop2: vectorized — 2 lanes, 2 iteration(s) per vector iteration, 16 vector + 0 scalar
  iterations, 0 carried, 2 test(s) before the loop (0 for overlap); 9 values per vector iteration against 20`.
- The three censuses after the fix: same verdicts as before (clang scalar and SIMD identical; ctk-c identical but for
  the order of the modules).
- Gates so far (V2 code before the outer-loop fix for `tests`; after it for the rest): tests 251/251 in both modes;
  spec v1 18830 / v2 52811 passed, 0 failed; `--legalize bounds,checks` the same; `--legalize
  vectorize,unroll,bounds,checks` the same; `--native` exit 0.

### What didn't work
- My first census rerun used `for m in $L` with `L="fib sieve …"`: zsh does not split it, so the script got
  `apps/wasm/bench/out/fib sieve … binary_trees.wasm` split by the command substitution and failed with
  `Error: ENOENT: no such file or directory, open 'binary_trees.wasm'`. Rerun with an array `L=(fib sieve …)`.
- `strides`/`scaled` first had no `f64.mul` between the constant and the load: `CompileError [ValidationError]: type
  mismatch (in function 22)` (noted in Step 5).

### What I learned
- N/A

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- `variant(v)` is the one definition of "computed in the loop" the splat rule now relies on.

### What should be done in the future
- N/A

### Code review instructions
- `apps/wasm/src/opt/vectorize.ts`, the splat case in `build`; `apps/wasm/test/vectorize.test.ts`, `outerk`, `INNER`.

### Technical details
- Gate logs: scratch `ctk013/gates-v2/*.log`.

## Step 7: V2 gates, checksums, the .so files for timing

Every gate passes at V1's counts, the benchmark checksums agree in all builds, and the x86-64 output changes only in the
four modules with a vectorized loop; the RV32 images are V1's byte for byte. The shared objects for the timing session
are built: base (aa55305), V1, V2, plain and checked, and ctk-c's modules through the three.

### Evidence and commits
- `scripts/05-gates.sh …/gates-v2 tests spec legalize legalize-vec native checked rv32` (exit 0 each): tests 251/251
  in both modes (rerun after Step 6's fix: `ℹ pass 251 ℹ fail 0` twice, exit 0); `npm run check` exit 0; spec v1 18830
  / v2 52811 passed, 0 failed (1 refused with another message, as before); `--legalize bounds,checks`,
  `--legalize vectorize,unroll,bounds,checks`: the same; `--native` and `--native --checked`: v1 18830 / v2 52811
  passed, 0 failed (1 / 2 refused with another message, as V1); `spec:rv32-emu`: v1 18830 / v2 52811 passed, 0 failed.
- Checksums: CTK-006 `06-quick-checksums.sh` over bench/out/ours, ours-checked, so-ctkc-base, so-ctkc-v1, so-ctkc-v2:
  every engine `ok` against native for the 13 benchmarks; CTK-009 `22-simd-checksums.sh`: "all SIMD checksums agree
  with native".
- Fingerprints V1 → V2 (`02-fingerprints.ts`, `03-asm-delta.sh`): 10 of 104 sums differ, all x86-64: jacobi2d 321 →
  374 (checked 858 → 998), matmul 566 → 652 (1413 → 1650), sha256 1005 → 1054 (2177 → 2263), chacha20 536 → 573
  (843 → 917), chacha20.simd 406 → 445 (720 → 786). The bench build after Step 6's fix gives the same .s for these.
- Loop sizes (`06-loop-sizes.ts`): matmul's inner loop 90 instructions per 16 elements (V1) → 66 (V2, `mulpd addpd`);
  jacobi2d's sweeps 20 → 17 per 2 points; ctk-c's jacobi2d 34 → 23 per 2 points, ctk-c's matmul 74 per 8 → 82 per 16.
- `--no-vectorize` works: `grep -c "mulpd\|addpd"` in ctk-c's jacobi2d.s gives 0 (base), 0 (V1 = V2 tree with
  `--no-vectorize`), 10 (V2).
- Timing inputs in scratch `ctk013/`: `so-base/{ours,ours-checked}` (from `base-tree`), `so-v1/` (Step 4's V1 build),
  `so-v2/` (copied from bench/out after `npm run -s bench:build`), `so-ctkc-{base,v1,v2}/`.
- New `scripts/10-compare.ts`: the per-benchmark ratios of the pairs this ticket asks about, from 09-timing.sh's runs
  (smallest median per cell), plus the checksum agreement; checked on CTK-009's three files ("every engine agrees").

### Noteworthy decisions or failures
- `npm run check` from the repository root: `npm error Missing script: "check"` — it is apps/wasm's script; run there.
- The reference document's jacobi2d IR and assembly are now the real dumps (`01-ir-after-passes.ts … bench_run
  vectorize`, `so-v2/ours/jacobi2d.s`), not my paraphrase; comparing the vector loop with our compilation of
  jacobi2d.simd showed the same 17 instructions with different displacements and the SX form's 64-bit `lea`s there.

### Remaining requirements and next action
- Commit V2; then the timing session (09-timing.sh) and its results in the reference document and here.
