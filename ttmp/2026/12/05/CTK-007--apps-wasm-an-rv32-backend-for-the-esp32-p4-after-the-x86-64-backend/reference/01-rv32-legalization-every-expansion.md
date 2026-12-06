---
Title: 'RV32 legalization: every expansion'
Ticket: CTK-007
Status: active
Topics:
    - compiler
    - wasm
    - riscv
DocType: reference
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/wasm/src/rv32/boundary.ts
      Note: Pairs at the module boundary
    - Path: repo://apps/wasm/src/rv32/f64.ts
      Note: f64 expansions
    - Path: repo://apps/wasm/src/rv32/fixups.ts
      Note: f32, division and bit-count fixups
    - Path: repo://apps/wasm/src/rv32/helpers.ts
      Note: Helper table
    - Path: repo://apps/wasm/src/rv32/i64.ts
      Note: i64 expansions
    - Path: repo://apps/wasm/src/rv32/ir.ts
      Note: The wasm-rv32 IR and its target ops
    - Path: repo://apps/wasm/src/rv32/legalize.ts
      Note: Pipeline, stages, LEGAL_OPS
ExternalSources: []
Summary: 'Every Wasm op that RV32 legalization changes: its expansion in the wasm-rv32 IR and its estimated RV32IMAFC instruction count, plus the helpers, the pair convention and the boundary.'
LastUpdated: 2026-12-05T22:03:11.760098554-05:00
WhatFor: Writing RV32 selection rules for the legalized IR; estimating the cost of i64, f64 and trap-heavy code on the P4.
WhenToUse: When lowering wasm-rv32 to RV32 machine IR, when changing an expansion in apps/wasm/src/rv32, or when a benchmark spends its time in i64, f64 or conversions.
---

# RV32 legalization: every expansion

## Goal

This is the list of every Wasm operation that RV32 legalization changes (`apps/wasm/src/rv32/`). For each one it gives
the sequence in the legalized IR, `wasm-rv32`, and an estimate of the RV32IMAFC instructions that sequence becomes.
It also lists the helper routines, the convention for pairs, and what happens at the module boundary. An op that is
not listed here passes through unchanged and costs what it costs on any RV32 core, usually one instruction.

## Context

Legalization runs after translation (and after the bounds-check pass, which CTK-006 owns) and before RV32 selection.
Its passes, in order:

| Stage | Pass | File | What it does |
|---|---|---|---|
| `i64` | `rv32-i64` | `split.ts`, `i64.ts` | every i64 value becomes two i32 values (lo, hi); i64 ops become i32 ops, target ops and helper calls |
| `f64` | `rv32-f64` | `split.ts`, `f64.ts` | every f64 value becomes the two words of its bits; f64 arithmetic, comparisons and conversions call helpers |
| `f32` | `rv32-f32` | `fixups.ts` | f32 ops where the F extension differs from Wasm get fixups (design doc §4.4) |
| `div` | `rv32-div` | `fixups.ts` | i32 division gets explicit trap checks, then RISC-V's `div`/`divu`/`rem`/`remu` (§4.6) |
| `bits` | `rv32-bits` | `fixups.ts` | `clz`, `ctz`, `popcnt` become libgcc calls; skipped with `legalize(m, { zbb: true })` |
| | `dce`, `verifySSA`, `rv32-legal` | `legalize.ts` | the last check: no value of type i64 or f64, and only ops in `LEGAL_OPS` |

Every op of `wasm-rv32` has an `eval`, so a legalized module runs on the toolkit's interpreter. The whole spec suite
runs through it: `cd apps/wasm && npm run spec:rv32` gives v1 18,830 passed and v2 27,343 passed, with the same skips
as the interpreter. `RV32_STAGE=i64` (or another stage) stops after that stage.

### How the counts are estimated

The counts are estimates of what a straightforward selector emits for the expansion. Nothing has been measured on the
P4 yet. They assume:

- operands are already in registers, and an i32 op is one instruction;
- a constant is free when it fits the 12-bit immediate of the instruction that uses it, or when it is zero (`x0`).
  Otherwise it costs 1 or 2 instructions (`lui`, then `addi`), written **+c**. Such constants can be hoisted out of loops.
  An f32 constant costs `lui` + `fmv.w.x`, or a load from a constant pool;
- **sel** is one `select`. RV32IMAFC has no conditional move (Zicond is not in ESP-IDF's `-march`), so a select is a
  short branch over a move (2 instructions, plus 3.66 cycles when the branch is mispredicted) or the branch-free
  `xor`/`and`/`xor` with a mask (3 to 4 instructions). Selection chooses between them (§4.7);
- **call** is a call of a helper: argument moves (often none after allocation), then `jal` (or `auipc` + `jalr`). The
  helper's own body is not counted. Its cost is listed under "Helpers" and is to be measured in R2/R4;
- `trap_if c` is one branch to the function's out-of-line trap stub, plus the instructions of `c`;
- a comparison that feeds `br_if` fuses into the branch (§4.7). The counts below are for comparisons used as values.

The ESP-IDF toolchain targets `rv32imafc_zicsr_zifencei_xesppie` with ABI `ilp32f`: it has no Zbb, Zba, Zcb or
Zicond (design doc §2). Phase R0 probes the silicon, and each extension it finds becomes a selection option. The
**Zbb** column shows the count with that extension.

## Quick Reference

### Pairs and the calling convention

- An i64 or an f64 is a **pair** of i32 values, the low word first. f64 pairs hold the IEEE bits. This holds
  everywhere: function parameters and results, block parameters, edge arguments, call arguments and results, and
  `select`.
- A call's results are a list. With more than one legal result, the call has type `tuple` and `proj` picks each
  result, so an i64 result is two `proj`s. The `call` and `call_indirect` ops of `wasm-rv32` keep their attributes
  (`func`, `sig`, `table`), and `ty` lists the legal result types. `call_indirect` still compares the callee's
  **Wasm** type with the module type `sig`, because types do not change.
- The pair order matches the psABI for helper calls. Under `ilp32` and `ilp32f`, a scalar of 2×XLEN bits goes in two
  consecutive argument registers, the low word in the lower-numbered one, with no even-register alignment for a call
  that is not variadic. Under `ilp32f` an f64 travels in integer registers (FLEN is 32). `__adddf3(a, b)` therefore
  takes `a0:a1` and `a2:a3` and returns `a0:a1`. An f32 argument or result of a helper is in `fa0`.
- Calls between Wasm functions use the backend's own convention. Legalization only fixes the order of the legal
  values.

### The module boundary (`boundary.ts`, `engine.ts`)

Values from outside the module, such as the spec runner, the runtime, the host and imports, stay Wasm values: i64 is a
signed BigInt and f64 is its bits as a BigInt. Every conversion between the two forms happens in one place:

| Where | Direction | How |
|---|---|---|
| export call (`LegalModule.run`) | in | `toLegal(params)`: each i64/f64 argument → `[lo32(x), hi32(x)]`, other values unchanged |
| export return | out | `fromLegal(results)`: each pair → `join(type, lo, hi)` (i64 signed, f64 unsigned bits) |
| call to an import, a host function or another instance (`callLegal`) | out, then in | arguments `fromLegal`, call with `invoke`, results `toLegal` |
| call within the instance | none | the legalized function runs directly on the legalized values |
| globals | in place | the runtime keeps a Wasm value; `global.get_pair` splits it, `global.set_pair` joins the two words |
| memory | none | bytes; an 8-byte access is `pair.load`/`pair.store` |

`fromLegal` throws on a count mismatch, so a wrong split shows up as an error and not as a wrong value. On the P4 the
same boundary is the export trampoline: it receives the arguments from the host and returns the results as words.

### i64

| Wasm op | Legalized sequence (lo, hi) | RV32 | Zbb |
|---|---|---:|---:|
| `i64.const k` | two `i32.const` | 0-4 | |
| `i64.add` | `lo = al + cl`; `hi = ah + ch + (lo <u al)` | 4 | |
| `i64.sub` | `b = al <u cl`; `lo = al - cl`; `hi = ah - ch - b` | 4 | |
| `i64.mul` | `lo = al*cl`; `hi = rv.mulhu(al, cl) + al*ch + ah*cl` | 6 | |
| `i64.and`, `or`, `xor` | per word | 2 | |
| `i64.shl` by a constant k | k = 0: nothing; 1-31: `hi = hi<<k \| lo>>>(32-k)`, `lo = lo<<k`; 32: `(0, lo)`; 33-63: `(0, lo<<(k-32))` | 0 / 4 / 0-1 / 1 | |
| `i64.shr_u` by k | the mirror image; high word 0 | 0 / 4 / 0-1 / 1 | |
| `i64.shr_s` by k | the mirror image; for k ≥ 32 the high word is `hi >> 31` | 0 / 4 / 1-2 / 2 | |
| `i64.rotl`, `rotr` by k | k mod 32 ≠ 0: two `shl`/`shr_u`/`or` triples; k = 32: the halves swap; rotr k = rotl (64 - k) | 6 / 0-3 | |
| `i64.shl` by a variable n | `big = n & 32`; `sl = lo<<n`; `hs = hi<<n \| (lo>>>1)>>>(n^31)`; `(big ? 0 : sl, big ? sl : hs)` | 7 + 2 sel | |
| `i64.shr_u`, `shr_s` by n | the mirror image (`shr_s` fills with `hi >> 31`) | 7-8 + 2 sel | |
| `i64.rotl`, `rotr` by n | `big` swaps the halves (2 sel), then both words as in the shifts | 10 + 2 sel | |
| `i64.eqz` | `eqz(lo \| hi)` | 2 | |
| `i64.eq`, `ne` | `eqz`/`ne 0` of `(al^cl) \| (ah^ch)` | 4 | |
| `i64.lt_s`, `lt_u`, `gt_s`, `gt_u` | `(ah OP ch) \| (ah == ch & al OP_u cl)` | 6 | |
| `i64.le_*`, `ge_*` | the same with `le_u`/`ge_u` on the low words | 7 | |
| `i64.div_s` | `trap_if eqz(cl\|ch)` "integer divide by zero"; `trap_if (a == INT64_MIN & c == -1)` "integer overflow"; `helper __divdi3` | 11 + c + call | |
| `i64.div_u`, `rem_s`, `rem_u` | the zero check; `__udivdi3`, `__moddi3`, `__umoddi3` (`INT64_MIN % -1` is 0 in Wasm and in libgcc) | 2 + call | |
| `i64.clz` | `hi ? clz(hi) : clz(lo) + 32`, high word 0 | 3 + 3 sel + 2 calls | 3 + 1 sel |
| `i64.ctz` | `lo ? ctz(lo) : ctz(hi) + 32` | 3 + 3 sel + 2 calls | 3 + 1 sel |
| `i64.popcnt` | `popcnt(lo) + popcnt(hi)` | 1 + 2 calls | 3 |
| `i64.extend8_s`, `extend16_s` | `x = i32.extendN_s(lo)`; `(x, x >> 31)` | 3 | 2 |
| `i64.extend32_s`, `i64.extend_i32_s` | `(x, x >> 31)` | 1 | |
| `i64.extend_i32_u`, `i32.wrap_i64` | `(x, 0)`; `lo` | 0 | |
| `i64.load` | `pair.load`: two `lw`, one bounds check for 8 bytes | 2 | |
| `i64.store` | `pair.store`: one bounds check, then two `sw`; a trapping store writes nothing | 2 | |
| `i64.load8_s`, `load16_s`, `load32_s` | `i32.loadN_s` (or `i32.load`), high word `lo >> 31` | 2 | |
| `i64.load8_u`, `load16_u`, `load32_u` | `i32.loadN_u`, high word 0 | 1 | |
| `i64.store8`, `store16`, `store32` | `i32.storeN` of the low word | 1 | |
| `global.get`, `global.set` (i64) | `global.get_pair`, `global.set_pair` | 2 | |
| `select` (i64) | one `select` per word, the same condition | 2 sel | |
| `i64.trunc_f32_s`, `_u` | `trap_if f32.ne(x, x)` "invalid conversion to integer"; `trap_if` out of range (`x < -2^63 \| x ≥ 2^63`; unsigned `x ≤ -1 \| x ≥ 2^64`) "integer overflow"; `helper __fixsfdi` / `__fixunssfdi` | 6 + 2c + call | |
| `i64.trunc_f64_s`, `_u` | the same with f64 compares (each a helper call after the f64 pass); `__fixdfdi` / `__fixunsdfdi` | ~7 + 4 calls | |
| `i64.trunc_sat_f32_s` | `r = __fixsfdi(x)`; NaN → 0, below → INT64_MIN, above → INT64_MAX by selects | ~4 + 6 sel + call | |
| `i64.trunc_sat_f32_u` | `r = __fixunssfdi(x)`; NaN or ≤ 0 → 0, ≥ 2^64 → all ones | ~4 + 4 sel + call | |
| `i64.trunc_sat_f64_s`, `_u` | the same with f64 compares | ~5 + 4-6 sel + 4 calls | |
| `f32.convert_i64_s`, `_u` | `helper __floatdisf` / `__floatundisf` | call | |
| `f64.convert_i64_s`, `_u` | `helper __floatdidf` / `__floatundidf` | call | |
| `i64.reinterpret_f64`, `f64.reinterpret_i64` | the pair itself (bridges `f64.split`/`f64.join` between the two passes) | 0 | |

In the non-Zbb column, `i64.clz` and `i64.ctz` count the two i32 bit counts of the `bits` pass. Each of those is a call
plus a select for 0.

### f64 (no D extension: pairs of bits)

| Wasm op | Legalized sequence | RV32 |
|---|---|---:|
| `f64.const` | two `i32.const` of the bits | 0-4 |
| `f64.load`, `f64.store` | `pair.load`, `pair.store` | 2 |
| `global.get`/`set` (f64), `select` (f64) | as for i64 | 2 / 2 sel |
| `f64.neg` | `hi ^ 0x80000000` | 1 + c |
| `f64.abs` | `hi & 0x7fffffff` (`slli`/`srli` by 1) | 2 |
| `f64.copysign` | `(ah & 0x7fffffff) \| (ch & 0x80000000)`, low word of a | 5 |
| `f64.add`, `sub`, `mul`, `div` | `helper __adddf3`, `__subdf3`, `__muldf3`, `__divdf3` | call |
| `f64.sqrt`, `floor`, `ceil`, `trunc`, `nearest` | `helper sqrt`, `floor`, `ceil`, `trunc`, `nearbyint` (libm) | call |
| `f64.eq` | `__eqdf2(a, c) == 0` | 1 + call |
| `f64.ne` | `__nedf2(a, c) != 0` | 1 + call |
| `f64.lt`, `le` | `__ltdf2 < 0`, `__ledf2 <= 0` | 1 + call |
| `f64.gt`, `ge` | `__gtdf2 > 0`, `__gedf2 >= 0` | 1-2 + call |
| `f64.min`, `max` | a NaN operand gives the first NaN operand with the quiet bit set; else `lt`/`gt` through two compare calls; equal operands (only ±0 differ) give `a \| c` for min and `a & c` for max, word by word | ~20 + 8 sel + 2 calls |
| `f64.promote_f32` | `helper __extendsfdf2` (`fa0` → `a0:a1`) | call |
| `f32.demote_f64` | `helper __truncdfsf2` (`a0:a1` → `fa0`) | call |
| `f64.convert_i32_s`, `_u` | `helper __floatsidf`, `__floatunsidf` | call |
| `i32.trunc_f64_s`, `_u` | inline NaN test on the bits → "invalid conversion to integer"; `x ≤ -2^31 - 1 \| x ≥ 2^31` (unsigned `x ≤ -1 \| x ≥ 2^32`) by two compare calls → "integer overflow"; `helper __fixdfsi` / `__fixunsdfsi` | ~13 + 3 calls |
| `i32.trunc_sat_f64_s` | `__fixdfsi(x)`; two compare calls; NaN (inline) → 0; selects for the bounds | ~11 + 3 sel + 3 calls |
| `i32.trunc_sat_f64_u` | `__fixunsdfsi(x)`; NaN or ≤ 0 → 0, ≥ 2^32 → all ones | ~11 + 2 sel + 3 calls |
| `i64.reinterpret_f64`, `f64.reinterpret_i64` | nothing | 0 |

The inline NaN test is `m = hi & 0x7fffffff; m >u 0x7ff00000 | (m == 0x7ff00000 & lo != 0)`: 7 instructions plus 2
hoistable constants.

### f32 (the F extension, with fixups)

| Wasm op | Legalized sequence | RV32 |
|---|---|---:|
| `f32.add`, `sub`, `mul`, `div`, `sqrt` | unchanged: `fadd.s` … `fsqrt.s` with the static rounding mode RNE; never `fmadd` | 1 |
| `f32.const` | unchanged | 1-2 (or a pool load) |
| `f32.load`, `f32.store`, `reinterpret` | unchanged (`flw`, `fsw`, `fmv.x.w`, `fmv.w.x`) | 1 |
| `f32.eq`, `lt`, `le` | `rv.feq.s`, `rv.flt.s`, `rv.fle.s` | 1 |
| `f32.gt`, `ge` | `rv.flt.s`, `rv.fle.s` with the operands swapped | 1 |
| `f32.ne` | `eqz(rv.feq.s(x, y))` | 2 |
| `f32.neg`, `abs`, `copysign` | `rv.fsgnjn.s x, x`, `rv.fsgnjx.s x, x`, `rv.fsgnj.s x, y` (NaN payloads kept) | 1 |
| `f32.min`, `max` | `feq(x,x) & feq(y,y) ? fmin.s(x,y) : fadd.s(x,y)` (`fmin.s` returns the other operand of a NaN; `fadd.s` returns the canonical NaN) | 5 + 1 sel |
| `f32.floor`, `ceil`, `trunc`, `nearest` | `\|x\| < 2^23 ? fsgnj(fcvt.s.w(fcvt.w.s(x, rm)), x) : x + 0`, rm = `rdn`, `rup`, `rtz`, `rne`; `fsgnj` keeps -0 and `x + 0` quiets a NaN | 6 + 1 sel + c |
| `i32.trunc_f32_s` | `trap_if eqz(feq(x,x))` "invalid conversion to integer"; `trap_if flt(x, -2^31) \| fle(2^31, x)` "integer overflow"; `rv.fcvt.w.s x, rtz` | 7 + 2c |
| `i32.trunc_f32_u` | the same with `fle(x, -1) \| fle(2^32, x)`; `rv.fcvt.wu.s x, rtz` | 7 + 2c |
| `i32.trunc_sat_f32_s`, `_u` | `rv.fcvt.w[u].s x, rtz & -feq(x, x)` (fcvt saturates; NaN would give the maximum) | 4 |
| `f32.convert_i32_s`, `_u` | `rv.fcvt.s.w`, `rv.fcvt.s.wu` (RNE) | 1 |

### i32

| Wasm op | Legalized sequence | RV32 | Zbb |
|---|---|---:|---:|
| `i32.div_s` | `trap_if eqz(y)` "integer divide by zero"; `trap_if (x == INT_MIN & y == -1)` "integer overflow"; `rv.div` | 8 + c (5 with branches) | |
| `i32.div_u` | the zero check; `rv.divu` | 2 | |
| `i32.rem_s`, `rem_u` | the zero check; `rv.rem`, `rv.remu` (`INT_MIN % -1` is 0 on RISC-V, as in Wasm) | 2 | |
| `i32.clz`, `ctz` | `eqz(x) ? 32 : helper __clzsi2(x)` / `__ctzsi2` (libgcc leaves 0 undefined) | 1 + 1 sel + call | 1 |
| `i32.popcnt` | `helper __popcountsi2` | call | 1 |
| `i32.rotl`, `rotr` | unchanged; selection: `sll`, `neg`, `srl`, `or` (3 for a constant count) | 4 | 1 |
| `i32.extend8_s`, `extend16_s` | unchanged; selection: `slli` + `srai` | 2 | 1 |

All other i32 ops are unchanged and cost 1 instruction. `i32.eqz` and comparisons used as values are `seqz`, `slt`,
`sltu`, or one of those plus `xori`.

### Helpers (`helpers.ts`)

| Symbol | Library | Signature | Used by |
|---|---|---|---|
| `__divdi3`, `__udivdi3`, `__moddi3`, `__umoddi3` | libgcc | (i64, i64) → i64 | i64 division (after the trap checks) |
| `__clzsi2`, `__ctzsi2`, `__popcountsi2` | libgcc | i32 → i32 | the `bits` pass (not with Zbb) |
| `__adddf3`, `__subdf3`, `__muldf3`, `__divdf3` | libgcc soft-fp | (f64, f64) → f64 | f64 arithmetic |
| `__eqdf2`, `__nedf2`, `__ltdf2`, `__ledf2`, `__gtdf2`, `__gedf2`, `__unorddf2` | libgcc soft-fp | (f64, f64) → i32 | f64 comparisons (the result is only tested for its sign or for zero) |
| `__extendsfdf2`, `__truncdfsf2` | libgcc soft-fp | f32 → f64, f64 → f32 | promote, demote |
| `__floatsidf`, `__floatunsidf`, `__fixdfsi`, `__fixunsdfsi` | libgcc soft-fp | i32 ↔ f64 | conversions |
| `__floatdidf`, `__floatundidf`, `__fixdfdi`, `__fixunsdfdi` | libgcc soft-fp | i64 ↔ f64 | conversions |
| `__floatdisf`, `__floatundisf`, `__fixsfdi`, `__fixunssfdi` | libgcc | i64 ↔ f32 | conversions |
| `sqrt`, `floor`, `ceil`, `trunc`, `nearbyint` | libm | f64 → f64 | f64 sqrt and rounding (`nearbyint` in the default mode rounds half to even, like Wasm's `nearest`) |

Each helper's eval is total: it never throws. Conversions saturate, and division by zero gives RISC-V's result. A
`helper` op is therefore pure and safe to compute speculatively. The expansions never pass an argument that libgcc
leaves undefined, because the trap checks and the zero select come first. libgcc's comparison results follow its
documented contract, and the expansions test only that contract:

| Helper | Equal | a < b | a > b | Unordered (a NaN) |
|---|---:|---:|---:|---:|
| `__eqdf2`, `__nedf2` | 0 | 1 | 1 | 1 |
| `__ltdf2`, `__ledf2` | 0 | -1 | 1 | 2 |
| `__gtdf2`, `__gedf2` | 0 | -1 | 1 | -2 |

### Target ops of `wasm-rv32` (`ir.ts`, semantics in `riscv.ts`)

| Op | Meaning (its eval) | RV32 |
|---|---|---|
| `rv.mulh`, `rv.mulhu` | high word of the signed / unsigned 64-bit product | `mulh`, `mulhu` |
| `rv.div`, `divu`, `rem`, `remu` | no trap: x/0 = -1, x%0 = x, INT_MIN/-1 = INT_MIN, INT_MIN%-1 = 0 | `div` … `remu` |
| `rv.fmin.s`, `rv.fmax.s` | a NaN operand gives the other operand (two NaNs: canonical); -0 < +0 | `fmin.s`, `fmax.s` |
| `rv.fcvt.w.s`, `rv.fcvt.wu.s` `{rm}` | static rounding mode; saturating; NaN → the maximum | `fcvt.w[u].s rd, rs, rm` |
| `rv.fcvt.s.w`, `rv.fcvt.s.wu` | RNE | `fcvt.s.w[u]` |
| `rv.feq.s`, `rv.flt.s`, `rv.fle.s` | 0 for a NaN operand | `feq.s` … |
| `rv.fsgnj.s`, `fsgnjn.s`, `fsgnjx.s` | sign injection on the bits | `fsgnj*.s` |
| `trap_if c {msg}` | traps with Wasm's message if c ≠ 0 | branch to the trap stub |
| `helper args… {sym, ty}` | a call of `sym` (table above); `ty` lists the result types | call |
| `pair.load p {offset, align}` | 8 bytes as (lo, hi), one bounds check | 2 × `lw` |
| `pair.store p, lo, hi` | one bounds check, then 8 bytes | 2 × `sw` |
| `global.get_pair`, `global.set_pair` `{global}` | an i64/f64 global as two words | 2 × `lw` / `sw` |
| `f64.split`, `f64.join` | bridges between the i64 and f64 passes; none survive legalization | — |

### What the spec suite's modules become

`scripts/20-count-legalized-values.ts` legalizes all 2,163 spec modules (v1 and v2 without SIMD) that the interpreter
compiles. The modules grow from 37,121 values to 47,453. No value or op of type i64 or f64 remains. The target ops
that appear are: 1,060 `helper`, 350 `trap_if`, 2,214 `pair.load`, 2,186 `pair.store`, 41 `rv.mulhu`, 101 `rv.fle.s`,
88 `rv.flt.s` and 80 `rv.feq.s`. The spec modules are tests of single ops and say nothing about the mix in real
programs. The benchmarks will.

### Known slow spots (candidates for R4, after measuring)

- **f64 comparisons** cost a call each. This multiplies in `min`/`max` (two calls) and in f64 → integer conversions
  (two or three calls). An inline comparison on the bits, as an integer compare of sign-magnitude words with a NaN
  test, costs about 10 instructions with no call. The design doc lists inline f64 fast paths as an R4 option.
- **`i64.trunc_f64_*`** tests for NaN with `f64.ne x, x` before the f64 pass splits x, so the test becomes a
  `__nedf2` call. `i32.trunc_f64_*` uses the inline bit test instead.
- **`i64.clz`/`ctz` without Zbb** compute both halves, which is two calls. A branch on `hi != 0` would need only one.
  The helper is pure, so selection may sink it into the branch arm.
- **i64 comparisons that feed a branch** should become `bne ah, ch` plus one branch per half (2-3 branches), not the
  6-7 instruction value sequence. Selection decides this.
- **`i32.div_s`'s overflow check** is two branches when selection emits it as branches, instead of five value
  instructions.

## Usage Examples

```sh
cd apps/wasm
npm run spec:rv32                                   # the whole suite through every stage
RV32_STAGE=i64 npm run spec:rv32 -- v1 i64 int_exprs  # some scripts, i64 pass only
node --conditions=ctk-source --test test/rv32-*.test.ts
node --conditions=ctk-source ../../ttmp/2026/12/05/CTK-007--*/scripts/20-count-legalized-values.ts [stage]
```

```ts
import { legalize } from './src/rv32/legalize.ts';
import { compileRv32 } from './src/rv32/engine.ts';

const legal = legalize(compiled.ir);              // a new wasm-rv32 module; the original is not changed
const legalZbb = legalize(compiled.ir, { zbb: true });
const inst = instantiate(compileRv32(bytes));     // runs legalized, with the boundary converting i64/f64
```

To print a legalized function, call `legal.fn('name').print()`.

## Related

- Design doc §4.3-§4.6: `../design-doc/01-design-an-rv32-backend-for-the-wasm-compiler-measured-on-the-esp32-p4.md`
- Diary of this work: `../log/03-diary-rv32-legalization-on-the-ir.md`
- Code: `apps/wasm/src/rv32/` (`ir.ts`, `riscv.ts`, `helpers.ts`, `boundary.ts`, `split.ts`, `i64.ts`, `f64.ts`,
  `fixups.ts`, `legalize.ts`, `engine.ts`)
- Tests: `apps/wasm/test/rv32-legalize.test.ts` (differential), `rv32-riscv.test.ts`, `rv32-spec.test.ts`
