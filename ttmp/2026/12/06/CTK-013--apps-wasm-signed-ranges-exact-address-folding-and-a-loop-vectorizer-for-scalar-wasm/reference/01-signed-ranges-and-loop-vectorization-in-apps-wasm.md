---
Title: Signed ranges and loop vectorization in apps/wasm
Ticket: CTK-013
Status: active
Topics:
    - compiler
    - webassembly
    - simd
DocType: reference
Intent: long-term
Owners: []
RelatedFiles:
    - Path: apps/wasm/src/backend/x64/forms.ts
    - Path: apps/wasm/src/backend/x64/hoist.ts
    - Path: apps/wasm/src/backend/x64/select.ts
    - Path: apps/wasm/src/opt/checks.ts
    - Path: apps/wasm/src/opt/ranges.ts
    - Path: apps/wasm/src/opt/vectorize.ts
    - Path: apps/wasm/test/signed.test.ts
    - Path: apps/wasm/test/vectorize.test.ts
    - Path: repo://apps/wasm/bench/results/2026-12-06-ctk013-uu-1.json
      Note: uu timing run 1 of 3
ExternalSources: []
Summary: 'The signed range analysis and the sign-extended i32 form of x86-64 (V1), and the loop vectorizer for scalar Wasm (V2): what each computes, every rule, examples on jacobi2d and matmul, costs and measurements, and what is refused and why.'
LastUpdated: 2026-12-06T12:23:38.36262107-05:00
WhatFor: Understanding and changing opt/ranges.ts's signed analysis, x64/forms.ts, and opt/vectorize.ts
WhenToUse: Before touching address folding on x86-64, the checked build's loop versioning, or the vectorizer
---

# Signed ranges and loop vectorization in apps/wasm

## 1. Why

jacobi2d was our slowest benchmark against clang. Two things were missing.

- **In the SIMD module**, clang counts a negative index up to zero: the inner loop's counter goes from -4080 to -16
  in steps of 16, and every address is `row + counter + K`. Our unsigned range analysis sees the counter as
  [4294963216, 4294967280] and the sum `row + counter` as unknown (some of its values wrap, others do not), so the
  x86-64 selector could not fold K into `[r15 + index + K]` and computed each address with a 32-bit `lea`: 22–23
  instructions per vector of two points, against clang's 17.
- **In the scalar module**, nothing vectorizes the sweeps: clang's scalar Wasm is plain scalar code, and so was ours.

V1 is the first: a signed view of the ranges, and an i32 representation in 64-bit registers in which those sums are
exact. V2 is the second: a vectorizer on the wasm IR.

## 2. Signed ranges (opt/ranges.ts)

`analyzeSignedRanges(fn, R?)` returns `SignedRanges { of(v), nsw(v), unsigned }`. `Ranges.of()` and every export that
existed are unchanged; the signed analysis sits beside them.

- **Domain.** For an i32 v, the interval [lo, hi] of s32(v) in [-2^31, 2^31), or null (unknown).
- **Transfer functions** (`transferSigned`), on the operands' signed intervals. A result that could leave
  [-2^31, 2^31) is unknown: a signed overflow is a wrap, which an interval cannot follow.

  | op | result |
  |---|---|
  | `i32.const c` | [c, c] |
  | `add`, `sub`, `mul`, `shl` by a constant | the exact interval if it fits; then `nsw` holds (no signed wrap) |
  | `shr_s` by k | floor division by 2^k of both ends |
  | `shr_u` by k ≥ 1 | the division if the operand is non-negative, else [0, (2^32 - 1) / 2^k] |
  | `and` | [0, min hi of the non-negative operands], if one is non-negative |
  | `or`, `xor` of non-negative operands | [max lo (or) / 0 (xor), all bits up to the larger hi] |
  | `rem_s` by c | sign of the dividend, magnitude below \|c\| |
  | `div_s` by c > 0 | truncated division of both ends |
  | `load8_s`, `extend8_s` / `16_s` | [-128, 127] / [-32768, 32767] |
  | `select` | the join of the two values |

- **nsw.** `nsw(v)` holds for an `add`, `sub`, `mul` or `shl` whose operands' intervals prove the exact result fits:
  the i32 result *is* the integer result, so a backend may compute it in 64 bits on sign-extended operands and get
  the sign-extended result. This is LLVM's "no signed wrap" flag, derived instead of declared.
- **Induction variables** (`inductionRangeSigned(init, step, rel, B, onNext)`): a header parameter with a constant
  step whose latch compares it (or its next value) with a constant B. Signed orders only (`lt_s`, `le_s`, `gt_s`,
  `ge_s`; `le_s` becomes `lt_s` B + 1 and `ge_s` `gt_s` B - 1) and `ne` with an exact start and a step that divides the
  distance; the unsigned orders belong to the unsigned analysis. With an exact start the last value is exact
  (`init + floor((B - 1 - init) / step) * step`), otherwise B - 1 (B + 1 counting down). The step after the extreme
  value must not leave the signed range. Example: `-4080` by 16 while the next value `!= 0` gives [-4080, -16], 255
  trips; `64` by -8 while `> -72` gives [-64, 64], 17 trips.
- **Meet with the unsigned analysis.** Every value's signed range is met with `signedOfUnsigned(R.of(v))` (an
  unsigned range wholly below 2^31, or wholly at or above it, is a signed range too), so the signed analysis knows
  at least what the unsigned one knows. Other loop parameters take their trip counts from either analysis.
- **Fixpoint.** Reverse postorder rounds (at most 20), widening a value to unknown after three changes.

On jacobi2d.simd: counter `%59` signed [-4080, -16] (unsigned [4294963216, 4294967280]); `%60 = %85 + %59` signed
[-4080, 2084848] with nsw (unsigned: unknown); the next counter `%84` signed [-4064, 0] with nsw.

## 3. The two register forms of an i32 on x86-64 (x64/forms.ts)

An i32 v lives in a 64-bit register as an integer N(v) whose low 32 bits are v.

- **Zero-extended (ZX):** N(v) = u32(v). What every 32-bit instruction writes; the backend's only form before
  CTK-013.
- **Sign-extended (SX):** N(v) = s32(v). Made by a 64-bit `mov r, imm` of a negative constant and by 64-bit `lea`/`add`
  of SX values that do not wrap (nsw).
- **Dual:** a value whose signed range lies in [0, 2^31) has N(v) = u32(v) = s32(v) in either form.

**When an address fold is exact.** `[r15 + N(x)·scale + disp]` computes in 64 bits. Folding k into disp for an address
`x·scale + k` is exact iff N(x)·scale + k equals u32(x·scale + k), i.e. iff N(x)·scale + k ∈ [0, 2^32). For
jacobi2d's `row + counter` with the counter in [-4080, -16] this holds when N is the signed value and fails when it
is the unsigned one.

**Which values are SX** (`chooseForms(fn, R, S)`). Seeds: the index of each access (loads, stores, v128 accesses,
`mem.check`, `mem.checks`, `mem.inbounds`) whose fold fails with the unsigned range and succeeds with the signed one,
peeled the way the selector's memOperand peels (a chain of constant adds, then a shift by 1–3). A seed is taken with
everything it needs (`producible`): constants, nsw adds and subtractions of SX or dual values, block parameters whose
every incoming argument is producible. A seed that needs anything else is dropped. `Forms.reg(v)` is the range of
N(v): the signed range for SX values, the unsigned one (met with the signed) otherwise; memOperand folds with it.

**Every consumer's rule** (select.ts applies them; `READS32`/`reads32` list the 32-bit readers, everything else gets
a zero-extended copy `mov r32, r32` of an SX value that is not dual):

| consumer | rule | test (test/signed.test.ts) |
|---|---|---|
| 32-bit ALU ops, compares, `eqz`, shifts and their counts, division, `extend8/16_s`, `i64.extend_i32_s`, `f32/f64.convert_i32_s`, `f32.reinterpret_i32` | as it is (reads the low 32 bits) | all functions |
| i32 store value, `global.set` of an i32, branch condition | as it is | — |
| `select` (32-bit `cmov` writes a ZX result) | as it is | `sel` |
| i8x16/i16x8/i32x4 `splat`, `replace_lane`; a v128 shift count | as it is | — |
| address index (loads, stores, v128 accesses, `mem.check(s)`, `mem.inbounds`) | memOperand folds with the range of N(index), or zero-extends an index it does not fold | `small`, `up`, `down`, `upne`, `wrapx`, `negaddr`, `negaddr2` |
| memOperand's 64-bit `lea` for an offset ≥ 2^31 | zero-extended | `bigoff` |
| `i64.extend_i32_u` | zero-extended | `extu`, `callret` |
| `f32/f64.convert_i32_u` (cvtsi2s* from a 64-bit register) | zero-extended | `cvtu`, `cvtu32` |
| `switch` (br_table: `jmp [r11 + idx*8]`) | zero-extended | `switch` |
| `call_indirect` index | zero-extended | `callind` |
| call arguments in registers, on the stack (`outarg`) | zero-extended | `callarg`, `manyargs` |
| return values (`ret`, `retstore`) | zero-extended | `retneg`, `callret` |
| runtime calls (memory.fill and the like) | zero-extended | `fill` |
| an edge into a block parameter that is not SX | zero-extended | `exitedge` |
| an edge into an SX block parameter | as it is | `up`, `down`, `upne` |

Every function runs on the reference interpreter, on the interpreter after `unroll,bounds,checks`, and natively in
both builds, with the same outcomes.

**Selection.** An SX `i32.const` is a 64-bit `mov r, imm`; an SX add or sub is a 64-bit `lea` (`addConst64` folds
constants into a single-use 64-bit `lea`). memOperand also folds `(y << s) + k` in one step from y's range (fannkuch's
`(n - k)·4 + 1072`).

## 4. The checked build and the constant (opt/checks.ts, opt/clone.ts, x64/hoist.ts)

- `versionLoops` decomposes a check's address into an invariant base and parts with ranges; a part without an
  unsigned range now falls back to its signed range, and a part whose signed range can make the sum fall below the
  base is not hoisted.
- `mergeChecks` counted `v128.load` as a barrier; it is a read now.
- `canClone` refused a loop with a v128 value used after it; it accepts it now.
- `hoistConstants` (x86-64's IR pipeline, before unrolling): a `v128.const` defined in a loop and used after it moves
  to the loop's preheader. clang's jacobi2d.simd defines `0.2, 0.2` in the first sweep's loop and reuses the local in
  the second: we reloaded it every iteration of the first sweep, and the v128 used outside the loop kept the checked
  build from versioning that sweep. Constants used only in their loop stay (hoisted, the allocator — which does not
  rematerialize — spilled them in nbody and sha256), and so do all-zero and all-one constants.

## 5. V1 measured

Inner loops, instructions (`scripts/06-loop-sizes.ts`):

| loop | base | V1 |
|---|--:|--:|
| jacobi2d.simd sweep 1, per vector of 2 points | 23 | 17 |
| jacobi2d.simd sweep 2 | 22 | 17 |
| jacobi2d.simd checked, sweep 1 | 38 (not versioned) | 17 (+ a checked copy of 21) |
| jacobi2d.simd checked, sweep 2 | 22 (+ checked copy 37) | 17 (+ 21) |
| jacobi2d scalar, per 2 points | 20 | 20 |
| matmul scalar, per 16 elements / matmul.simd per 32 | 90 / 106 | 90 / 106 |

x86-64 output that changed (instructions per file, base → V1): chacha20 552 → 536, crc32 392 → 360, sha256
1021 → 1005, quicksort 420 → 401 (clang's initialization loops count -16384 or -1048576 up to 0; their stores fold now),
the same in their SIMD modules and checked builds; fannkuch 352 → 334 (the scaled store); jacobi2d.simd 389 → 379;
jacobi2d.simd.checked 912 → 926 (the first sweep is versioned: one more copy); the scalar checked builds of jacobi2d,
matmul, nbody lose the 4 instructions per versioned loop that a fused `mem.inbounds` left behind; matmul.simd.checked
and nbody.simd.checked grow (checks merged across v128 loads move to out-of-line slow paths; their hot loops are equal
or shorter). fib, sieve, mandelbrot, xorshift64 and binary_trees did not change.

RV32: the shared checks.ts changes alter three SIMD images (jacobi2d, nbody, quicksort); the P4 cycle model gives
0.992, 0.998, 0.998 of their base cycles with equal checksums. The sign-extended form is x86-64's alone.

Timing: section 9 (V1 against the base: 0.998 plain, 0.975 checked +SIMD; jacobi2d.simd 0.896, checked 0.742).

## 6. The loop vectorizer (opt/vectorize.ts)

A pass on the wasm IR, before unrolling in x86-64's pipeline (`backend/compile.ts`, step `vectorize`; option
`vectorize: false` turns it off; `npm run spec -- --legalize vectorize,…` runs it on the interpreter). RV32 does not
run it: the P4's PIE has no float lanes, and CTK-009 measured too little in its integer lanes.

### 6.1 Shape

An innermost loop of one block H; an induction variable iv with a constant step S > 0 and an exact trip count T;
full-width loads and stores (i32/i64/f32/f64) of one element size E, each at `invariants + m·iv + k` (+ the access's
offset) with one m for all (clang counts bytes, m = 1; ctk-c counts elements, `i << 3`, m = 8). An iteration advances
every address by B = m·S. VF = 16 / E lanes. U = B / E is the number of copies of one iteration in the body (clang
unrolled matmul's inner loop twice: U = 2); a vector iteration covers F = VF / U iterations (U < VF) or one (U a
multiple of VF).

### 6.2 Packs

A lane is (v, c): the scalar value v of H at iteration c of the window [0, F). The stores of each stream (kind and
invariant terms) sorted by address are cut into packs of VF consecutive elements: the seeds. Each pack's operands are
packs of its lanes' operands; a pack is

- a **load**: lanes are loads at consecutive addresses in lane order → one `v128.load`;
- an **operation**: lanes are the same lane-wise op → one v128 op (`f64x2.add`, `i32x4.mul`, `v128.xor`, …);
- a **shift** by an invariant count → `i32x4.shl` etc. with the scalar count;
- a **splat**: every lane the same invariant value or constant → `v128.splat` before the loop;
- a **first-order recurrence**: lane l is x at iteration l - 1, x being what a header parameter's back edge passes
  (lane 0: the previous vector iteration's last x) → `i8x16.shuffle` of the carried x pack and the current one
  (U = 1 only). The carried pack is a v128 parameter of the vector loop, initially the splat of the parameter's
  entering value. Two parameters whose back edges pass the same x normalize to one recurrence, which is right only if
  they also enter with the same value: `recur2` (p = 1, q = 2, then p = q = A[i]) is refused with "two carried values
  from one value, with different starts", `recur2s` (p = q = 1) is vectorized. (Found in PR #10's review: before the
  check, `recur2` vectorized with one starting value for both.)

### 6.3 Legality rules

Each rule has a function in test/vectorize.test.ts; the verdict, the x86-64 code and the outcomes (interpreter after
the passes, native in both builds) are checked.

1. **Affine accesses stepping by the element size.** Every address `invariants + m·iv + k`, one m, B a multiple of E;
   a stream's stores contiguous. `stride` (one store every 16 bytes) → "stores not contiguous"; `indirect` (an address
   from a loaded value) → "address not invariant + counter + constant"; `strides` (`i << 3` and `i << 4`) →
   "accesses with different strides"; `mixed` (f64 and i32) → "accesses of different widths"; `scaled` (ctk-c's
   `i << 3`) vectorizes.
2. **No dependence within a vector.** The vector body is emitted operands first, from the stores in body order. For
   every two accesses of the same invariant terms, at least one a store, whose bytes overlap within the window, the
   vector order must be the scalar one. `fwd` (A[i+1] = f(A[i])) → "a dependence within a vector"; `back`
   (A[i] = f(A[i+1]): the load reads what a later iteration writes, and loads come first) and `far` (A[i+2] = f(A[i]),
   a whole vector away) vectorize; `inplace` (A[i] = f(A[i])) vectorizes. Accesses of different terms: disjoint when
   their unsigned ranges over the whole loop are (`axpy`: constant bases, no test), else a test before the loop that
   their whole-loop extents do not overlap (`axpyp`, base a parameter: called with Y = X + 8, the test fails and the
   scalar loop gives the scalar result).
3. **Precise traps.** The vector loop runs only after one test before it: for each stream, `mem.inbounds(lowest
   address at the first iteration, extent of the vector part)`, in the checked build and in the guard-region build
   alike, so a vector access never traps and no store happens that the scalar loop would not have done. Dead loads are
   tested too (the scalar loop traps on them). `oob` from 2^17 - 256 stores past the end: the scalar loop traps at the
   33rd element with the first 32 stored, natively in both builds as on the interpreter.
4. **Floats: no reassociation.** Each lane computes its iteration's expression in the same order. A float reduction is
   a cycle through a carried value: `prefix` (B[i] = s; s += A[i]) → "a cycle through a carried value (a reduction)".
   Integer reductions could vectorize; not done (no benchmark loop has one). NaN payloads may differ.
5. **Operations SSE4.1 lowers well.** f32/f64 add, sub, mul, neg, abs, sqrt; i32 add, sub, mul, and, or, xor and shifts
   by an invariant count; i64 add, sub, and, or, xor, shl, shr_u. `div` → "division (f64.div)"; `i64mul` → "op
   i64.mul"; no min/max (NaN fix-ups), conversions, narrow accesses.
6. **The remainder.** T mod F iterations run in the scalar loop, entered from the vector loop with the counter and each
   carried pack's last lane (`v128.extract_lane`). `rem13` (13 iterations: 6 vector + 1), `i32add` (19 iterations of
   i32: 4 vector of 4 + 3), `recur` (15 iterations with a recurrence: 7 + 1).
7. **No live-outs, no other effects.** No value of the loop is used after it; no calls, globals or memory operations
   other than the loads and stores. `liveout` → "a value used after the loop".

**Cost.** At least 4 vector iterations (`few`: 6 iterations of f64 → "too few iterations (6)"), and fewer values per
vector iteration than the scalar loop has for the same iterations (packs, address arithmetic and the counter
counted). The numbers are in each census line ("25 values per vector iteration against 52").

### 6.4 The code it makes

```
P (preheader):  ok = mem.inbounds(lo_1, end_1) & … & apart(stream_i, stream_j) & …
                br ok, VP(), H(init…)            ; H: the scalar loop, unchanged (fallback and remainder)
VP:             splats; carried packs' first values
                jump VH(init, carried…)
VH:             the vector body; next = iv + F·S
                br next != init + Tv·F·S, VH(next, carried'…), VX() | exit
VX (remainder): jump H(next, extract_lane(carried', VF - 1)…)
```

### 6.5 jacobi2d (clang's scalar module), before and after

The first sweep's inner loop in the IR as clang's module gives it (`%68` is what the previous iteration loaded from
A[i][j+1], which is this one's A[i][j]; `%91` is the row's byte offset):

```
  loop9:
    %64 = arg
    %68 = arg
    %65 = i32.add %91, %64
    %66 = i32.const 2102280
    %67 = i32.add %65, %66
    %69 = i32.const 5120
    %70 = i32.add %65, %69
    %71 = f64.load %70 align=8
    %72 = f64.add %68, %71
    %73 = i32.const 5136
    %74 = i32.add %65, %73
    %75 = f64.load %74 align=8
    %76 = f64.add %72, %75
    %77 = i32.const 9224
    %78 = i32.add %65, %77
    %79 = f64.load %78 align=8
    %80 = f64.add %76, %79
    %81 = i32.const 1032
    %82 = i32.add %65, %81
    %83 = f64.load %82 align=8
    %84 = f64.add %80, %83
    %85 = f64.const 0.2
    %86 = f64.mul %84, %85
    f64.store %67, %86 align=8
    %87 = i32.const 8
    %88 = i32.add %64, %87
    %89 = i32.const 4080
    %90 = i32.ne %88, %89
    br %90, loop9(%88, %75), next10()
```

After the vectorizer (`scripts/01-ir-after-passes.ts jacobi2d.wasm bench_run vectorize`). One test before the loop: all
accesses share the term `%91`, so they form one stream from %91 + 1032 to the end of the last store, and the store is
2 MB away from the loads, so no overlap test. The tail of the preheader `loop8`, then the two new blocks (the scalar
`loop9` follows unchanged):

```
    %62 = i32.const 0
    %251 = i32.const 1032
    %252 = i32.add %251, %91
    %253 = mem.inbounds %252, end=2105328
    %254 = f64.const 0.2
    br %253, loop9.vpre(), loop9(%62, %61)
  loop9.vpre:
    %255 = f64x2.splat %254
    %256 = f64x2.splat %61
    jump loop9.vec(%62, %256)
  loop9.vec:
    %257 = arg
    %258 = arg
    %259 = i32.add %91, %257
    %260 = i32.const 5136
    %261 = i32.add %259, %260
    %262 = v128.load %261, align=8
    %263 = i8x16.shuffle %258, %262, 8 9 10 11 12 13 14 15 16 17 18 19 20 21 22 23
    %264 = i32.const 5120
    %265 = i32.add %259, %264
    %266 = v128.load %265, align=8
    %267 = f64x2.add %263, %266
    %268 = f64x2.add %267, %262
    %269 = i32.const 9224
    %270 = i32.add %259, %269
    %271 = v128.load %270, align=8
    %272 = f64x2.add %268, %271
    %273 = i32.const 1032
    %274 = i32.add %259, %273
    %275 = v128.load %274, align=8
    %276 = f64x2.add %272, %275
    %277 = f64x2.mul %276, %255
    %278 = i32.const 2102280
    %279 = i32.add %259, %278
    v128.store %279, %277, align=8
    %280 = i32.const 16
    %281 = i32.add %257, %280
    %282 = i32.const 4080
    %283 = i32.ne %281, %282
    br %283, loop9.vec(%281, %262), next10()
```

The shuffle's lanes 8…15 are the carried pack's upper f64 (the previous vector iteration's second A[i][j+1]) and
16…23 the current load's lower f64: [A[i][j], A[i][j+1]] for the two points j, j+1. 255 vector iterations of 2 cover
the 510 points of a row; there is no remainder, so the vector loop leaves to `next10` directly.

x86-64, per 2 points: scalar (unrolled ×2) 20 instructions (loads folded into `addsd`), vector 17, from
`bench/out/ours/jacobi2d.s` (the `movaps` at the top carries the A[i][j+1] pack to the next iteration):

```
.L__ctkw_f0_19:
  movaps xmm1, xmm0
.L__ctkw_f0_20:
  lea r8d, [rcx + rsi]
  movdqu xmm0, XMMWORD PTR [r15 + r8 + 5136]
  movaps xmm2, xmm0
  palignr xmm2, xmm1, 8
  movdqu xmm1, XMMWORD PTR [r15 + r8 + 5120]
  addpd xmm2, xmm1
  addpd xmm2, xmm0
  movdqu xmm1, XMMWORD PTR [r15 + r8 + 9224]
  addpd xmm2, xmm1
  movdqu xmm1, XMMWORD PTR [r15 + r8 + 1032]
  addpd xmm2, xmm1
  mulpd xmm2, xmm3
  movdqu XMMWORD PTR [r15 + r8 + 2102280], xmm2
  lea esi, [rsi + 16]
  cmp esi, 4080
  jne .L__ctkw_f0_19
```

It is, instruction for instruction, what we make of clang's SIMD module (jacobi2d.simd) since V1; only the
displacements differ (clang's SIMD loop counts its byte offset from -4080 up to 0, ours from 0 to 4080) and, with them,
the 64-bit `lea r8`/`lea rsi` and the `test esi, esi` of the sign-extended form there. The packed loads stay separate: a legacy-SSE packed memory
operand must be 16-byte aligned, and Wasm's alignment is a hint.

matmul's inner loop (`C[i][j] += a·B[k][j]`, clang-unrolled ×2): one `v128.load` of B, `f64x2.mul` by the splat of a,
one `v128.load` of C, `f64x2.add`, one `v128.store` per iteration, no test for overlap (C's rows [1024, 525312) and
B's rows above them are disjoint by ranges); 66 instructions per 16 elements after unrolling ×8, against 90.

## 7. What it vectorizes and refuses: the census

`scripts/07-vectorize-census.ts` over clang's scalar modules of the 13 benchmarks: 81 loops.

| verdict | loops | which / why |
|---|--:|---|
| vectorized | 5 | jacobi2d loop9, loop13 (the sweeps, f64 ×2 with a recurrence); matmul loop10 (f64 ×2, F = 1); sha256 `compress` loop1 (the message schedule's byte swaps, i32 ×4, 4 vector iterations, one overlap test); chacha20 loop10 (i32 ×4, U = 2, F = 2, one overlap test) |
| skipped: more than one block | 33 | |
| skipped: no exact trip count | 22 | `while` loops, loops whose bound is a parameter |
| refused: counts down | 7 | binary_trees ×6, chacha20 loop8 |
| refused: a value used after the loop | 3 | reductions and searches: matmul loop16, quicksort loop7, jacobi2d loop18 (the checksums) |
| refused: `op i32.store8` | 3 | sha256, chacha20, crc32 byte loops |
| refused: one each | 8 | division (matmul's init, `% 13`), call (sha256), `i32.rotl` (sha256), a carried value passed through (sha256's rotation of a..h), `select` (crc32's table), `i32.load8_u` (crc32), a shift by a varying count (quicksort), `f64.convert_i32_u` (jacobi2d's init) |

clang's SIMD modules (83 loops): 1 vectorized (chacha20's loop10, which clang left scalar); 7 refused as "already SIMD".
ctk-c's modules (88 loops): 5 vectorized — jacobi2d's two sweeps (no recurrence: ctk-c reloads A[i][j]; 4 and 5
stream tests, no overlap test), matmul's inner loop and its row clearing, chacha20_xor's word loop.

ctk-c's modules (x86-64, `scripts/06-loop-sizes.ts`): jacobi2d's sweep, scalar 34 instructions per 2 points (unrolled
×2) → vector 23 per 2 points (ctk-c computes each access's address from its own row pointer: 5 `lea` where clang's
module has 1); matmul's inner loop, scalar 74 per 8 elements (unrolled ×8) → vector 82 per 16 (unrolled ×8).

**Output that V2 changes** (instructions per x86-64 file, V1 → V2; `scripts/02-fingerprints.ts`, `03-asm-delta.sh`): the
four modules with a vectorized loop grow by the vector loop, its preheader test and the remainder entry, and nothing
else changes — jacobi2d 321 → 374 (checked 858 → 998), matmul 566 → 652 (1413 → 1650), sha256 1005 → 1054
(2177 → 2263), chacha20 536 → 573 (843 → 917), chacha20.simd 406 → 445 (720 → 786). The RV32 images are byte for byte
those of V1: `rv32/prepare.ts` does not run the pass.

## 8. What it does not do, and why

- **Loops of several blocks, loops without an exact trip count** (55 of 81): the brief's scope. Run-time trip counts
  would need a vector-loop bound computed before the loop; if-conversion would need masks.
- **Counting down** (7): the address order of the lanes reverses; a reversed pack is possible but no target loop needs it.
- **Reductions** (float: rule 4; integer: allowed but not built): a reduction needs a vector accumulator and a
  horizontal combine after the loop, and every benchmark reduction is a checksum loop run once.
- **Byte and halfword accesses, rotates, selects**: lanes of 8 and 16 bits and the ops to go with them are not built.
- **Unaligned packed operands**: the loads cannot fold into `addpd` without an alignment proof.
- **The vector loop's own unrolling**: jacobi2d's vector loop runs 255 times, which no unroll factor divides.
- **The checked build** copies the vector loop again in `versionLoops` (its checks are redundant after the
  vectorizer's test, but the pass does not know).

## 9. Timing

**Method.** uu (Ryzen 9 3950X), three runs of `bench/run.ts` through CTK-011's `19-uu-timed.sh` (one lock, pinned to
CPU 15 of the L3 group reserved for timing; the other reserved CPUs 0.2–2 % busy; CPU 15's clock 3793–3795 MHz before
and after each run), driven by `scripts/13-uu-vec-runs.sh`: everything built on uu from the same clang-18 modules —
native clang -O2 with and without its vectorizer, the base compiler (aa55305), V1 (this branch with `--no-vectorize`,
whose assembly equals V1's), V2, each plain and checked, on clang's scalar and SIMD modules, and ctk-c's modules
through the three compilers. Each cell: the smallest median of the three runs (`scripts/10-compare.ts`); checksums
agree everywhere. No wazero engines.

**Noise.** The rest of uu carried throughput work (load 6 → 43 during run 1, about 30 during runs 2 and 3). The
reserved core is protected, memory and the chip's power are not: memory-bound benchmarks vary between runs and between
calls (binary_trees 618–739 ms for identical builds, sieve 378–669 ms, jacobi2d's V2 build of the SIMD module 706–1483 ms per call
in run 1), compute-bound ones agree within 0.5 %. Pairs of identical code (V1 and V2 on the SIMD modules, where only chacha20's changed; the base and V1 on
sieve) show the floor: 0.993–1.031 on jacobi2d, 0.945–1.027 on sieve. binary_trees, whose identical builds differ by
up to 37 %, is left out of the geometric means below (with it: in parentheses); `--stat min` (each run's fastest call)
gives the same means within 0.01.

**V1 against the base** (time ratio, below 1 is faster):

| | plain | checked | +SIMD | checked +SIMD |
|---|--:|--:|--:|--:|
| jacobi2d | 1.006 | 0.994 | **0.896** | **0.742** |
| quicksort | 0.968 | 0.972 | 1.000 | 0.991 |
| others | 0.998–1.003 | 0.995–1.012 | 0.999–1.001 (sieve 0.945, noise) | 0.989–1.009 |
| geometric mean | 0.998 (1.000) | 0.999 (1.005) | 0.986 (0.976) | 0.975 (0.975) |

jacobi2d.simd goes from 1.48 to 1.33 of native, and its checked build from 1.77 to 1.31 (the first sweep versioned,
the 0.2 constant out of the loop). The scalar modules do not change but for quicksort's initialization loops.

**V2 against V1**:

| | plain | checked | +SIMD | checked +SIMD |
|---|--:|--:|--:|--:|
| matmul | **0.706** | **0.688** | 1.020 | 0.992 |
| jacobi2d | **0.751** | **0.724** | 1.031 | 0.997 |
| sha256 | 0.964 | 0.964 | 1.000 | 1.000 |
| chacha20 | 0.972 | 0.972 | 0.994 | 0.983 |
| others | 0.999–1.001 | 0.997–1.012 | | |
| geometric mean | **0.943** (0.957) | **0.939** (0.940) | 1.006 (1.015) | 0.999 (1.013) |

Against native clang -O2 (geometric means without binary_trees): base 1.221, V1 1.218, **V2 1.150**; clang without its
vectorizer 1.169, so V2 on scalar modules runs at 0.983 of native-novec. On the SIMD modules V1 1.156 and V2 1.163
(the same code but chacha20.simd: noise). V2 on the scalar modules against V1 on clang's SIMD modules: 0.994 — our
vectorizer gets the scalar modules as far as clang's own vectorized modules on average; per benchmark jacobi2d 0.966
(1.28 of native against 1.33), matmul 1.362 (1.38 against 1.01: clang's SIMD matmul is unrolled and interchanged
further than one inner loop), chacha20 0.659 and sha256 0.908 the other way (clang's SIMD modules of those are slower
than its scalar ones through our backend).

**ctk-c's modules**: V2 against V1 0.909 (matmul **0.517**, jacobi2d **0.676**, chacha20 0.955; sieve 0.959 is
noise, nothing in it vectorizes); V1 against the base 1.001. Against native: 1.317 → 1.198.

The three runs, their state files and the comparisons are in `apps/wasm/bench/results/2026-12-06-ctk013-uu-*`.

**A placement effect seen on Intel.** Earlier runs on pve's bench VM (Xeon E-2224, Coffee Lake; two runs, not mixed
into the numbers above) gave V2 against V1 0.944 and the same picture, with one oddity: V2's jacobi2d plain build was
slower than its checked build (810 against 681 ms in one run). Its second sweep's vector loop ends with a `jne` whose
last byte sits at a 32-byte boundary (0x167f), which Intel's JCC-erratum microcode keeps out of the uop cache; the
checked build's copies sit elsewhere. Assembling with `-Wa,-mbranches-within-32B-boundaries` moves it (scratch tool in
the diary, Step 9). uu's Zen 2 has no such erratum; on Intel hosts, branch padding in the backend would remove a ±20 %
placement lottery from hot loops.
