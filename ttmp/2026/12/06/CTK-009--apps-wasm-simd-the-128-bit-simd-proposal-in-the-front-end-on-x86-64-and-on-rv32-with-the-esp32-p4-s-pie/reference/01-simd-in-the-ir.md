---
Title: SIMD in the IR
Ticket: CTK-009
Status: active
Topics:
    - compiler
    - webassembly
    - simd
    - rv32
    - esp32-p4
DocType: reference
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/wasm/src/backend/x64/simd.ts
      Note: the x86-64 SIMD lowering table (S2)
    - Path: repo://apps/wasm/test/simd-x64.test.ts
      Note: the x86-64 SIMD tests against the interpreter (S2)
    - Path: repo://apps/wasm/src/ir.ts
      Note: the wasm-simd fragment, accessWidth
    - Path: repo://apps/wasm/src/opcodes.ts
      Note: 0xFD table, SIMD map to IR kinds, simdName
    - Path: repo://apps/wasm/src/simd.ts
      Note: v128 representation and the semantics tables
    - Path: repo://apps/wasm/test/simd.test.ts
      Note: unit tests of the SIMD semantics and pipeline
    - Path: repo://apps/wasm/src/rv32/v128.ts
      Note: S3, the v128 pass of RV32 legalization
    - Path: repo://apps/wasm/test/rv32-simd.test.ts
      Note: S3, SIMD on both RV32 engines against the interpreter
ExternalSources: []
Summary: 'How apps/wasm''s IR represents WebAssembly SIMD: the v128 value, the 18 op kinds and their attributes, memory accesses and bounds checks, NaN rules, and what the backends (S2 x86-64, S3 RV32, S4 PIE) must lower.'
LastUpdated: 2026-12-06T08:23:53.326339502-05:00
WhatFor: The contract between the front end (S1) and the backends that lower SIMD.
WhenToUse: Before writing a SIMD lowering, a pass that meets SIMD ops, or a runtime/ABI change for v128.
---

# SIMD in the IR

## Goal

The contract between apps/wasm's front end and the backends for WebAssembly's 128-bit SIMD (CTK-009). Phase S1 put
SIMD into the decoder, the validator, the wasm IR, the translator and the interpreter; phases S2 (x86-64), S3 (RV32,
v128 legalized to scalars) and S4 (the ESP32-P4's PIE) lower the ops described here. Everything below is in the code
(`apps/wasm/src/simd.ts`, `opcodes.ts`, `ir.ts`); this document is the map.

## Context

- **Type.** `v128` is a `ValType` (`module.ts`). An IR value of type v128 has `v.type === 'v128'`: results of the
  SIMD ops, block parameters (`ARG_TYPE`), function parameters (`fn.meta.params`), `select`, calls, `global.get`.
- **Value.** In the interpreter a v128 is a **frozen JS array of its 16 bytes** (numbers 0…255), byte 0 first, as in
  memory. Lane i of a shape with n-byte lanes is bytes i·n … i·n+n−1, **little-endian**. Values are immutable: every
  op makes a new array, `Object.freeze` makes a write into an operand throw. The representation does not depend on the
  host's byte order. `simd.ts`: `v128(bytes)`, `lanes(v, shape, signed)`, `fromLanes(shape, xs)`, `isV128`,
  `sameV128`, `formatV128` (prints `i32x4 0x… 0x… 0x… 0x…`), `V128_ZERO`.
- **Lanes read out** have `numeric.ts`'s scalar representation: i8/i16 lanes are numbers (signed or unsigned as the
  instruction reads them), i32 a number (signed; u32 when read unsigned), i64 a BigInt (signed; u64 unsigned), f32
  its bits as a u32 number, f64 its bits as a u64 BigInt. Writing a lane truncates it to its width.
- **Semantics.** `simd.ts` has one table per op family, keyed by the Wasm name (`SIMD_UNARY`, `SIMD_BINARY`,
  `SIMD_COMPARE`, `SIMD_SHIFT`, `SIMD_TEST`), plus `splat`, `extractLane`, `replaceLane`, `shuffle`, `bitselect` and
  the memory helpers. The float lanes call `numeric.ts`'s scalar functions lane by lane.
- **Instruction table.** `opcodes.ts`: `FD_OPS` (sub-opcode → name and immediate kind), `SIMD` (name →
  `{ kind, attrs, lanes?, bytes? }`, the IR op the translator builds), `simdName(kind, attrs)` (the inverse: the Wasm
  name of an IR value), `accessBytes(name)` (access width, which bounds alignment). `SIGS` has every SIMD signature.

## Quick Reference

### The 18 op kinds

All results are v128 unless the type column says otherwise. Attribute types are the toolkit's (`int`, `str`, `bool`,
`any`); `offset` and `align` are as for scalar accesses (`align` is log2, as in the binary).

| kind | args | attributes | type / effect | instructions |
|---|---|---|---|---|
| `v128.const` | 0 | `value` (a V128) | | `v128.const` |
| `v128.load` | p | `offset`, `align` | read | `v128.load` (16 bytes) |
| `v128.load_extend` | p | `offset`, `align`, `shape` (result: i16x8, i32x4, i64x2), `signed` | read | `v128.load8x8_s/u`, `load16x4_s/u`, `load32x2_s/u` (8 bytes) |
| `v128.load_splat` | p | `offset`, `align`, `shape` (i8x16 … i64x2) | read | `v128.load8/16/32/64_splat` (lane bytes) |
| `v128.load_zero` | p | `offset`, `align`, `shape` (i32x4, i64x2) | read | `v128.load32_zero`, `load64_zero` |
| `v128.load_lane` | p, v | `offset`, `align`, `shape`, `lane` | read | `v128.load8/16/32/64_lane` |
| `v128.store` | p, v | `offset`, `align` | write, no result | `v128.store` (16 bytes) |
| `v128.store_lane` | p, v | `offset`, `align`, `shape`, `lane` | write, no result | `v128.store8/16/32/64_lane` |
| `v128.splat` | x | `shape` | | `*.splat`; x is i32 for i8x16/i16x8/i32x4 (truncated), i64, f32 bits, f64 bits |
| `v128.extract_lane` | v | `shape`, `lane`, `signed?` | i32 (i8x16, i16x8, i32x4), i64, f32, f64 | `*.extract_lane[_s/_u]`; `signed` only on i8x16 and i16x8 |
| `v128.replace_lane` | v, x | `shape`, `lane` | | `*.replace_lane` |
| `v128.shuffle` | a, b | `lanes` (16 indices < 32, frozen array) | | `i8x16.shuffle` |
| `v128.bitselect` | a, b, c | | | `v128.bitselect`: bits of a where c is 1, of b where c is 0 |
| `v128.unop` | a | `shape`, `operation` | | 50: lane-wise unary ops and the one-operand conversions |
| `v128.binop` | a, b | `shape`, `operation` | | 72: lane-wise binary ops, bitwise and/or/xor/andnot, swizzle, narrow, extmul, dot |
| `v128.compare` | a, b | `shape`, `operation` | | 48: lanes of all ones (true) or zeros, in the operands' width |
| `v128.shift` | a, n (i32) | `shape`, `operation` | | 12: `shl`, `shr_s`, `shr_u`; the count is taken modulo the lane width |
| `v128.test` | a | `shape`, `operation` | i32 | 9: `v128.any_true`, `*.all_true`, `*.bitmask` |

For the five families, `shape` is the Wasm name's prefix (a lane shape, or `v128` for the bitwise ops and
`any_true`) and `operation` the rest of the name: the Wasm name is always `${shape}.${operation}`, so a backend's
lowering table can be keyed by `simdName(v.kind, v.attrs)` or by the pair. Signedness and saturation are part of
`operation` (`add_sat_s`, `min_u`, `narrow_i16x8_u`, `extmul_high_i8x16_s`), spelled as Wasm spells them; for a
conversion, `shape` is the **result** shape (`i32x4.trunc_sat_f64x2_s_zero` has shape i32x4).

### The families, complete

`v128.unop`:

| shape | operations |
|---|---|
| `v128` | `not` |
| `i8x16` | `abs` `neg` `popcnt` |
| `i16x8` | `abs` `neg` `extend_low_i8x16_s` `extend_high_i8x16_s` `extend_low_i8x16_u` `extend_high_i8x16_u` `extadd_pairwise_i8x16_s` `extadd_pairwise_i8x16_u` |
| `i32x4` | `abs` `neg` `extend_low_i16x8_s` `extend_high_i16x8_s` `extend_low_i16x8_u` `extend_high_i16x8_u` `extadd_pairwise_i16x8_s` `extadd_pairwise_i16x8_u` `trunc_sat_f32x4_s` `trunc_sat_f32x4_u` `trunc_sat_f64x2_s_zero` `trunc_sat_f64x2_u_zero` |
| `i64x2` | `abs` `neg` `extend_low_i32x4_s` `extend_high_i32x4_s` `extend_low_i32x4_u` `extend_high_i32x4_u` |
| `f32x4` | `abs` `neg` `sqrt` `ceil` `floor` `trunc` `nearest` `convert_i32x4_s` `convert_i32x4_u` `demote_f64x2_zero` |
| `f64x2` | `abs` `neg` `sqrt` `ceil` `floor` `trunc` `nearest` `convert_low_i32x4_s` `convert_low_i32x4_u` `promote_low_f32x4` |

`v128.binop`:

| shape | operations |
|---|---|
| `v128` | `and` `andnot` `or` `xor` |
| `i8x16` | `add` `sub` `add_sat_s` `add_sat_u` `sub_sat_s` `sub_sat_u` `min_s` `min_u` `max_s` `max_u` `avgr_u` `narrow_i16x8_s` `narrow_i16x8_u` `swizzle` |
| `i16x8` | `add` `sub` `mul` `add_sat_s` `add_sat_u` `sub_sat_s` `sub_sat_u` `min_s` `min_u` `max_s` `max_u` `avgr_u` `q15mulr_sat_s` `narrow_i32x4_s` `narrow_i32x4_u` `extmul_low_i8x16_s` `extmul_high_i8x16_s` `extmul_low_i8x16_u` `extmul_high_i8x16_u` |
| `i32x4` | `add` `sub` `mul` `min_s` `min_u` `max_s` `max_u` `dot_i16x8_s` `extmul_low_i16x8_s` `extmul_high_i16x8_s` `extmul_low_i16x8_u` `extmul_high_i16x8_u` |
| `i64x2` | `add` `sub` `mul` `extmul_low_i32x4_s` `extmul_high_i32x4_s` `extmul_low_i32x4_u` `extmul_high_i32x4_u` |
| `f32x4`, `f64x2` | `add` `sub` `mul` `div` `min` `max` `pmin` `pmax` |

`v128.compare`: i8x16, i16x8, i32x4: `eq` `ne` `lt_s` `lt_u` `gt_s` `gt_u` `le_s` `le_u` `ge_s` `ge_u`; i64x2: `eq` `ne`
`lt_s` `gt_s` `le_s` `ge_s`; f32x4, f64x2: `eq` `ne` `lt` `gt` `le` `ge`.

`v128.shift`: i8x16, i16x8, i32x4, i64x2: `shl` `shr_s` `shr_u`. `v128.test`: `v128.any_true`; i8x16 … i64x2:
`all_true` `bitmask`.

### Semantics that a lowering must keep

- **Integer lanes wrap** (add, sub, mul, neg, abs: `i8x16.abs(-128) = -128`), except the `_sat_` ops, `narrow`
  (signed input lanes, saturated to the signed or unsigned output range: `narrow_*_u` reads its input **signed**),
  `q15mulr_sat_s` (`sat16((x·y + 2^14) >> 15)`; only −32768·−32768 saturates), and `avgr_u` (`(x + y + 1) >> 1`,
  unsigned). `dot_i16x8_s` wraps (two −32768·−32768 products give −2^31).
- **Shifts** take the count modulo the lane width (8, 16, 32, 64), for any i32 count including negative ones.
- **Floats.** Arithmetic that makes a NaN may make the canonical NaN (`numeric.ts` does: 0x7fc00000 / 0x7ff8…);
  `abs`, `neg` keep payloads bit for bit; `min`/`max` give NaN if either lane is NaN and order −0 below +0;
  `pmin(a, b) = b < a ? b : a` and `pmax(a, b) = a < b ? b : a` return an **operand's bits** (NaN payloads included,
  and the first operand for ±0 pairs): x86's `minps`/`maxps` with the operands swapped, not `min`/`max`. Comparisons
  give all-ones lanes of the operand width (i64 masks for f64x2). `nearest` rounds ties to even.
- **Conversions.** `trunc_sat` saturates (NaN → 0); `convert_i32x4_u` converts the u32 value (−1 → 2^32);
  `*_zero` results have zero upper lanes; `demote` and `promote` keep a NaN a quiet NaN.
- **Lanes out of range** cannot occur: the validator refuses lane indices ≥ the lane count and shuffle indices ≥ 32
  ("invalid lane index"). `swizzle` indices are run-time values: ≥ 16 selects 0 (x86's `pshufb` needs indices ≥ 16
  saturated to have bit 7 set, e.g. with `paddusb` of 0x70).

### Memory accesses and bounds checks

- The address is operand 0, with `offset`, as for scalar accesses (`u32(p) + offset`, computed without wrapping);
  the access width is `accessWidth(v)` (`ir.ts`; `SIMD.get(simdName(…)).bytes`): 16 for `v128.load`/`v128.store`,
  8 for `load_extend`, the lane width for `load_splat`, `load_zero`, `load_lane` and `store_lane`.
- The interpreter checks bounds with the same `accessEa` as scalar accesses (strict mode included). The bounds
  legalization (`backend/legalize.ts`, `boundsChecks`) puts a `mem.check(p) {offset, bytes}` before every SIMD access
  too, via `accessWidth`; the check optimizations (`opt/checks.ts`) work on those checks unchanged. Checked with
  `npm run spec -- v2 simd_… --legalize bounds` and `--legalize bounds,checks` (all pass).
- A store that would run past the end traps **before writing anything** (unit test in `test/simd.test.ts`).
- `align` is a hint; the interpreter ignores it and a backend may only use it as one (Wasm allows unaligned v128
  accesses: `movdqu`, not `movdqa`, unless the address is known aligned).

### Helpers for the backends

| name | where | what |
|---|---|---|
| `SIMD`, `FD_OPS`, `simdName` | `opcodes.ts` | the instruction table and the Wasm name of an IR value |
| `accessWidth(v)`, `V128_ACCESS_KINDS` | `ir.ts` | the width of any load/store value; the SIMD memory kinds |
| `usesSimd(module)` | `module.ts` | whether a decoded module uses v128 anywhere (types, imports, globals, locals, code) |
| `UnsupportedError` | `module.ts` | what an engine throws for a valid module it cannot run; the spec runners count it as "unsupported" |
| `SIMD_UNARY` … `SIMD_TEST`, `lanes`, `fromLanes` | `simd.ts` | the reference semantics, to check a lowering against lane by lane |

## Usage Examples

The IR of `i16x8.q15mulr_sat_s` from the spec suite (`npm run wasm -- ir simd_i16x8_q15mulr_sat_s.0.wasm`):

```
fn f0(%0, %1) {
  entry:
    %2 = i16x8.q15mulr_sat_s %0, %1
    ret %2
}
```

`%2` is `v128.binop {shape: 'i16x8', operation: 'q15mulr_sat_s'}`; the format prints the Wasm name. A lane load
prints its memarg and lane: `v128.load64_lane %p, %v, align=8, 1`.

A lowering by table (S2's likely shape):

```ts
const name = simdName(v.kind, v.attrs);            // 'i16x8.q15mulr_sat_s'
const rule = X64_SIMD[name];                        // e.g. pmulhrsw, then fix up 0x8000 lanes to 0x7fff
```

Running SIMD on the interpreter from the command line: `npm run wasm -- run m.wasm f i16x8:-32768,1,2,3,4,5,6,7 …`
(a v128 argument is `shape:lanes`); results print as `i32x4 0x… (v128)`.

### What S2 to S4 need to add

- **Engines refuse SIMD today** (S1; since S2 only RV32). `compileWasm` (`backend/compile.ts`) and `compileRv32`
  (`rv32/engine.ts`) throw `UnsupportedError` when `usesSimd(module)`; `test/rv32-legalize.test.ts` exempts the SIMD kinds from "every op is
  legal or legalized" for that reason. A phase that supports SIMD removes its refusal and that exemption.
  (S3 note: done for RV32 — both RV32 engines run SIMD, the exemption is gone; see "RV32 (S3)" below.)
- **x86-64 (S2):** v128 values in xmm registers (the allocator's float class); `select`, block parameters, calls,
  returns and globals of type v128 (16 bytes in the context's global area; the runtime ABI document
  `CTK-006 reference/02` needs a v128 global and argument layout); the native spec host (`native/host.c`,
  `spec/native.ts` `encodeArg`/`resultMatches`) needs v128 arguments and results (32 hex digits, compared lane by lane
  with the NaN classes as `spec/runner.ts` `v128Matches` does).
- **RV32 (S3):** legalize v128 to four i32 words (word k = bytes 4k … 4k+3, little-endian), `boundary.ts` to split and
  join at the module boundary; lane-wise ops per word or per lane; f32 lanes on the F extension, f64 lanes through
  the existing f64 pass.
- **PIE (S4):** integer lanes only, per the plan (to be confirmed on the board).
- **Optimizer:** `opt/checks.ts` treats SIMD loads as barriers when merging checks (they are not in its `READS`);
  correct but conservative. Adding `V128_ACCESS_KINDS` minus the stores to `READS` lets checks merge across them.

### Where the spec suite is weak

Two wrong implementations pass every `simd_*` script (found with `scripts/03-simd-mutations.ts`):
`f64x2.nearest` implemented as `trunc` (the suite's operands all give the same result under both), and `extmul_high`
as `extmul_low` (every extmul test has uniform lanes). `test/simd.test.ts` covers both; a backend should be tested
on non-uniform lanes and on ties (1.5, 2.5, −2.5) too.

## x86-64 (S2)

The x86-64 backend compiles every SIMD instruction; the refusal in `backend/compile.ts` is gone. The lowering is one
table, `SIMD_X64` in `apps/wasm/src/backend/x64/simd.ts`, keyed by `simdName(v.kind, v.attrs)`: each rule gives the
result's register class, its constraints for the allocator and the instructions. The baseline is **SSE4.1** (with
SSSE3's `pshufb`, `pabs*`, `pmaddubsw`, `pmulhrsw`, `palignr` and SSE3's `movddup`); nothing needs SSE4.2 or AVX.

### Registers, constraints, frames

- **Class:** v128 values are in the allocator's class `x` (xmm0–15) beside f32 and f64. A second class over the same
  registers is impossible (`common/regalloc.ts` makes one node per physical register), and nothing is gained: any
  xmm register holds any of the three types.
- **Scratch:** every function has xmm15 (and r11) as scratch; a function with a v128 value anywhere (`f.meta.v128`,
  set in `select.ts finishFunction`) also keeps **xmm14** out of allocation, for the sequences that need two
  (`i64x2.mul`, `i64x2` compares, `popcnt`, `trunc_sat_f32x4_u`, variable `i8x16`/`i64x2.shr_s` shifts). Functions
  without v128 keep xmm14 allocatable, so their code is unchanged.
- **Constraints** (the machine op `vop`, `x64/ir.ts`): `tied: k` — the result starts as a copy of operand k (two-address
  SSE) and differs from the other operands; `early` — the result differs from every operand (`neg`,
  `extadd_pairwise_i8x16_s`, which write the result before reading); `commutative` — the allocator may swap the tied
  operand with the next to avoid a copy (`add`, `mul`, `and`, `eq`, `min`, …). Rules without `tied` read every operand
  before writing the result, or write it only from the operand it may share.
- **Frames:** a function with a v128 value has 16-byte spill slots (`movups`; other functions keep 8-byte slots and
  `movsd`). Constants live in `.rodata`, 16-byte aligned and deduplicated (`.LCvN`), so SSE may use them as memory
  operands.
- **ABI:** v128 arguments in xmm0–7 like floats, the result in xmm0; two 8-byte words (low first) on the stack, in a
  results area and in array-entry slots; every v128 global's context slot holds a pointer to 16 aligned bytes. The
  whole contract is in CTK-006 `reference/02-the-native-runtime-abi.md`, "v128 values".

### Selection (`x64/select.ts`)

- The 18 IR kinds become four machine ops: `vop` (everything in registers, attribute `simd` = the Wasm name, plus
  `lane`, `imm`, `lanes`, `bytes`), `vload` and `vstore` (with the address operand folded as for scalar accesses:
  `[r15 + index*scale + disp]`), and the ABI ops `vldarg`, `voutarg`, `vresload`, `vretstore`.
- **Shuffles** are canonicalized first: both operands the same value → one operand, indices mod 16; every index
  below 16 → only the first operand; every index ≥ 16 → only the second, indices − 16.
- **Shifts by a constant** carry the count as `imm` (masked to the lane width at emission) and drop the count operand.
- **`f32x4/f64x2.extract_lane 0`** is a copy (a scalar float is the low lane of its register).

### The lowering table

One instruction (two-address unless marked):

| Wasm | x86-64 |
|---|---|
| `v128.and/or/xor`, `.andnot` | `pand`/`por`/`pxor`; `pandn` with the operands swapped |
| `iNxM.add/sub`, `.eq`, `.min_s/u`, `.max_s/u`, sat arith, `avgr_u` | `padd*`, `psub*`, `pcmpeq*`, `pmins*/pminu*`, `pmaxs*/pmaxu*`, `padds*/paddus*/psubs*/psubus*`, `pavg*` |
| `iNxM.gt_s`, `.lt_s` (not i64x2) | `pcmpgt*`, operands swapped for lt |
| `iNxM.abs` (not i64x2) | `pabs*` (three-address) |
| `i16x8.mul`, `i32x4.mul`, `i32x4.dot_i16x8_s` | `pmullw`, `pmulld`, `pmaddwd` |
| `narrow_*` | `packsswb`, `packuswb`, `packssdw`, `packusdw` |
| `extend_low_*` | `pmovsx*`/`pmovzx*` (three-address) |
| `i8x16.bitmask`, `i32x4.bitmask`, `i64x2.bitmask` | `pmovmskb`, `movmskps`, `movmskpd` |
| `fNxM.add/sub/mul/div/sqrt` | `addps/pd` … `sqrtps/pd` |
| `fNxM.abs`, `.neg` | `andps/pd` with 0x7fff…, `xorps/pd` with 0x8000… (constants) |
| `fNxM.ceil/floor/trunc/nearest` | `roundps/pd` with 2, 1, 3, 0 (\| 8: no precision exception) |
| `fNxM.pmin`, `.pmax` | `minps/pd`, `maxps/pd` with the **operands swapped** (pmin(a, b) = b < a ? b : a; minps returns its second operand unless the first is less) |
| `fNxM.eq/ne/lt/le`, `.gt/ge` | `cmpeqp*`, `cmpneqp*`, `cmpltp*`, `cmplep*`; gt/ge as lt/le swapped |
| `f32x4.convert_i32x4_s`, `f64x2.convert_low_i32x4_s`, `demote`, `promote` | `cvtdq2ps`, `cvtdq2pd`, `cvtpd2ps`, `cvtps2pd` |
| `i32x4.extract_lane`, `i64x2.extract_lane`, `*_u` lanes | `pextrd/q/b/w` (lane 0: `movd`/`movq`) |
| `*.replace_lane` | `pinsrb/w/d/q`; f32: `insertps lane<<4`; f64: `movsd` (lane 0) or `movlhps` (lane 1) |
| `f32x4.splat`, `f64x2.splat` | `pshufd 0`, `movddup` |
| `v128.const` | `pxor d,d` (zero), `pcmpeqd d,d` (all ones), else `movdqa` from the pool |
| shifts by a constant, i16/i32/i64 (not i64 shr_s) | `psll*/psrl*/psra*` imm (count 0: nothing) |

Sequences (the number of instructions; xmm15/xmm14 are the scratches):

| Wasm | sequence |
|---|---|
| `i8x16.splat` / `i16x8.splat` / `i32x4.splat` / `i64x2.splat` | `movd`+`pxor xmm15`+`pshufb` (3) / `movd`+`pshuflw 0`+`pshufd 0` (3) / `movd`+`pshufd 0` (2) / `movq`+`punpcklqdq` (2) |
| `i8x16/i16x8.extract_lane_s`, `f32x4/f64x2.extract_lane` (lane ≠ 0) | `pextrb/w` + `movsx` (2); `pshufd lane` / `pshufd 0xee` (1) |
| `i8x16.shuffle` | by pattern (`shufflePlan`): identity (0); one operand, dword groups → `pshufd` (1); one operand → `pshufb` with a constant (1); interleavings → `punpck{l,h}{bw,wd,dq,qdq}` (1); a byte rotation of a:b → `palignr` (1, tied to b); low dwords from a, high from b → `shufps` (1); words in place from either → `pblendw` (1); else two `pshufb` with 0x80 for the other side's lanes, `por` (4) |
| `i8x16.swizzle` | `movdqa xmm15, idx; paddusb xmm15, 0x70…; pshufb d, xmm15` (3): indices ≥ 16 get bit 7 set, so `pshufb` writes 0 |
| `v128.bitselect` | `((a ^ b) & c) ^ b` (3) |
| `v128.not`, `iNxM.ne` | `pcmpeqd xmm15,xmm15; pxor` (2); `pcmpeq*` + not (3) |
| `v128.any_true`, `iNxM.all_true` | `xor; ptest; setne` (3); `pxor xmm15; pcmpeq* xmm15, a; xor; ptest; sete` (5) |
| `iNxM.neg` | `pxor d,d; psub* d, a` (2, early) |
| `iNxM.ge/le_s/u` | `pmin*`/`pmax*` + `pcmpeq*` (2): a ≥ b iff min(a, b) = b |
| `iNxM.gt_u/lt_u` | `pmaxu*`/`pminu*` + `pcmpeq*` + not (4) |
| `i64x2.mul` | three `pmuludq` of the dword halves, shifts and adds (10) |
| `i64x2.abs` | `psrad 31; pshufd 0xf5; pxor; psubq` with a copy (5) |
| `i64x2.gt_s/lt_s/le_s/ge_s` | no `pcmpgtq` before SSE4.2: high dwords compared with `pcmpgtd`, ties decided by the sign of the 64-bit difference (9; +2 for le/ge) |
| `i16x8.q15mulr_sat_s` | `pmulhrsw` then the one overflow (−32768·−32768 gives 0x8000) flipped to 0x7fff: `pcmpeqw` with 0x8000, `pxor` (4) |
| `i8x16.popcnt` | nibble table with `pshufb`: low and high nibbles looked up, `paddb` (9) |
| `i16x8.bitmask` | `packsswb` to bytes, `pmovmskb`, `movzx` (4) |
| `extend_high_*` | `pshufd 0xee` + `pmovsx/zx` (2) |
| `extadd_pairwise` | i8 s: `movdqa d, 1s; pmaddubsw d, a` (2); i8 u: `pmaddubsw a, 1s` (1); i16 s: `pmaddwd 1s` (1); i16 u: `pxor 0x8000; pmaddwd 1s; paddd 0x10000` (3) |
| `extmul` | i16x8: `pmovsx/zx` both + `pmullw` (3; high: +2 `pshufd 0xee`); i32x4: `pmulhw/pmulhuw` + `pmullw` + `punpcklwd/punpckhwd` (4); i64x2: `pshufd 0x50/0xfa` both + `pmuldq/pmuludq` (3) |
| shifts by a register | `mov r11d, n; and r11d, lane-1; movd xmm15, r11d; psll/psrl/psra* d, xmm15` (4) |
| i8x16 shifts | constant: `psllw/psrlw` + `pand` byte mask (2); shr_s: bytes doubled into words (`punpck{l,h}bw`), `psraw n+8`, `packsswb` (6); by a register: shl/shr_u with the byte mask built by `pcmpeqd`/`psrlw`/`packuswb` (11), shr_s as above (10) |
| `i64x2.shr_s` | `psrlq n; pxor m; psubq m` with m = 2^63 >> n (3 with a constant count, 8 with a register) |
| `fNxM.min` / `.max` | both operand orders of `minp*`/`maxp*`, merged with `or`/`xor`/`sub`, NaN lanes found with `cmpunordp*` and made canonical with a shift and `andnp*` (8 / 9) |
| `f32x4.convert_i32x4_u` | low 16 bits and the rest (halved) converted separately, doubled and added: one rounding (8) |
| `f64x2.convert_low_i32x4_u` | `unpcklps` with 0x43300000 (2^52 + u as bits), `subpd 2^52` (2) |
| `i32x4.trunc_sat_f32x4_s` | NaN lanes zeroed, `cvttps2dq`, positive overflows (0x80000000 from a lane ≥ 0) flipped to 0x7fffffff (8) |
| `i32x4.trunc_sat_f32x4_u` | negatives and NaN to 0 with `maxps`, lanes ≥ 2^31 converted after subtracting 2^31, ≥ 2^32 saturated, added (14) |
| `i32x4.trunc_sat_f64x2_s_zero` | `cmpeqpd` (NaN mask), `andpd` 2147483647, `minpd`, `cvttpd2dq` (5) |
| `i32x4.trunc_sat_f64x2_u_zero` | `maxpd 0; minpd 4294967295; roundpd trunc; addpd 2^52; shufps 0x88` with zero (6) |

Memory (`simdMemory`; `m` = `[r15 + index*scale + disp]`, the guard region catches every out-of-bounds access in the
default build, `mem.check` with the full width precedes it in the checked build):

| Wasm | x86-64 |
|---|---|
| `v128.load`, `v128.store` | `movdqu` (unaligned: Wasm's alignment is a hint) |
| `load8x8/16x4/32x2_s/u` | `pmovsx/zx{bw,wd,dq} d, QWORD PTR m` |
| `load8_splat` / `load16_splat` / `load32_splat` / `load64_splat` | `movzx r11d` + `movd` + `pxor`+`pshufb` (4) / `movzx`+`movd`+`pshuflw`+`pshufd` (4) / `movd`+`pshufd` (2) / `movddup m` (1) |
| `load32_zero`, `load64_zero` | `movd`, `movq` |
| `load8/16/32/64_lane` | `pinsrb/w/d/q d, m, lane` (tied to the vector operand) |
| `store8/16/32/64_lane` | `pextrb/w/d/q m, v, lane` (lane 0 of 32/64: `movd`/`movq`) |

### What AVX would buy (not implemented)

The table targets SSE4.1, which every x86-64 machine since about 2008 has. AVX and later are not used; an option for
them (off by default) would buy, in order of value:

- **Three-operand VEX forms** (AVX): no `tied` constraints, so none of the `movdqa`/`movaps` copies the allocator now
  inserts before two-address instructions (`movaps xmm2, xmm0; palignr xmm2, xmm1, 8` in jacobi2d's loop).
- **Unaligned memory operands** (AVX): VEX instructions accept any address, so `v128.load` could fold into the
  arithmetic (`vaddpd xmm2, xmm2, [r15 + r8]`); with SSE only 16-byte-aligned memory operands are legal, which Wasm's
  addresses cannot promise, so each load is its own `movdqu`.
- **Broadcasts** (AVX2): `vpbroadcastb/w/d/q` make splats and `load*_splat` one instruction (now 2–4).
- **AVX-512VL/BW/DQ** on xmm registers: `vpcmp*`/`vpcmpu*` into a mask register plus `vpmovm2*` (unsigned and i64
  compares in two instead of 4–11), `vpmullq` (i64x2.mul: 1 instead of 10), `vpsraq` (i64x2.shr_s: 1 instead of
  3–8), `vpabsq`, `vpternlogd` (bitselect and `not` in one), `vcvtudq2ps`/`vcvtudq2pd` (unsigned conversions in one), `vpopcntb` (BITALG), and
  `vpermi2b` (VBMI: any two-operand shuffle in one).
- Wider vectors do not apply: Wasm SIMD is 128 bits.

The cost is a second table (or rules keyed by the option), a CPU-feature decision at compile time (the compiled
`.so` would fault on a machine without the feature), and testing on a machine that has it (the reference machine,
an i7-1165G7, has AVX-512F/VL/BW/DQ/BITALG).

### Testing

- `apps/wasm/test/simd-x64.test.ts` turns the interpreter's results into spec scripts and runs them natively in
  both builds (with `verifySSA` on every compile): every lane-wise instruction on 36 v128 operands (lanes that differ,
  NaNs with and without payloads, ±0, ties 0.5/1.5/2.5/−2.5, ±inf, edges of every lane range), each paired with
  five others; every
  shift with constant and variable counts (0, ≥ the width, negative); every lane of extract/replace; every shuffle
  plan (also with both operands one value, and with only the second read); every load and store kind at offsets 0,
  5 and 65530, unaligned, at and past the end of memory; and the ABI (13 parameters with v128 on the stack, three
  results with v128 among them, `call` and `call_indirect`, `select`, a loop-carried v128, 24 live v128 values with
  spills across a call, v128 globals defined, exported, imported and initialized by `global.get`). NaN results of
  float arithmetic are compared as `nan:canonical` (or `nan:arithmetic` when an operand had a payload), everything
  else bit for bit.
- `scripts/20-x64-simd-mutations.ts` swaps rules for plausible wrong ones (nearest as trunc, extmul high as low,
  minps for min, unswapped pmin, swizzle without the saturation, pmulhrsw for q15mulr, signed for unsigned compares,
  shift counts unmasked, wrong lanes, wrong shuffle immediates, …): all 34 are caught by the test's scripts.

S3's mutation check of the RV32 lowering (`scripts/06-v128-mutations.ts`) found a third: `i32x4.trunc_sat_f32x4_u`
lowered as `_s` passes every script on the RV32 legalization engine. `test/rv32-simd.test.ts` catches all three.

## RV32 (S3)

How the RV32 backend runs SIMD: every v128 is split into scalar code, for correctness first (S4 adds PIE for speed).
Code: `apps/wasm/src/rv32/v128.ts` (the pass), `split.ts` (the engine it shares with the i64 and f64 passes),
`boundary.ts` (the ABI); tests `test/rv32-simd.test.ts` with the harness `test/simd-harness.ts`.

### The stage

`legalize` (`rv32/legalize.ts`) runs `v128 → i64 → f64 → f32 → div → bits`. The v128 pass is first, and runs only on
a module that has a v128 somewhere (`hasV128`: a parameter, result, value type, `ty` attribute or argument); a module
without SIMD meets exactly the pipeline it met before S3, so its image is byte-identical (checked on the 13
benchmarks). `RV32_STAGE=v128` stops after it (with `copy`, `i64`, … as before).

A v128 value becomes four i32 words: **word k = bytes 4k … 4k+3 of the value, little-endian** (word 0 = lanes 0-3 of
i8x16, lanes 0-1 of i16x8, lane 0 of i32x4/f32x4, the low half of lane 0 of i64x2/f64x2). A lane-wise op becomes the
scalar op on each lane, the lane typed as the scalar type the later passes legalize:

| lane | as | in | out |
|---|---|---|---|
| i8, i16 | i32 (sign- or zero-extended) | shifts / `extend8_s` / masks of its word | or of shifted, masked lanes |
| i32 | i32 | the word | the word |
| f32 | f32 | `f32.reinterpret_i32` | `i32.reinterpret_f32` |
| i64 | i64 | `i64.join` of two words (new op) | `i64.split` (new op) |
| f64 | f64 | `f64.join` | `f64.split` |

The i64 and f64 passes turn the joins and splits into nothing (the lane is already a pair). So `f64x2.nearest` is
two `f64.nearest`, i.e. two `nearbyint` calls; `f32x4.add` is four `fadd.s`. **The NaN rules are the scalar ops'**:
f32 lanes get the F extension's canonical NaN, f64 lanes the libgcc helpers' results, which the spec allows; abs, neg,
pmin, pmax, bitselect, shuffles and moves keep every bit (they work on words or select whole operands).

Exact whole-word forms are used where they exist: bitwise ops; i32x4 add/sub/mul/eq/…; i8x16 and i16x8 add/sub by
SWAR (`((a & L) + (b & L)) ^ ((a ^ b) & H)`, H the lanes' high bits, so no carry crosses a lane); i8x16.popcnt by SWAR;
f32/f64 abs and neg on the sign bits; i64x2 extmul by `mul` and `mulh`/`mulhu`. Comparisons give `0 - (a op b)` (all
ones). Shifts mask the count with lane bits − 1; a constant count (an `i32.const` operand) is masked at compile time.

### The ABI of v128 (an extension of CTK-007 `reference/02-the-rv32-runtime-abi.md`)

- **Arguments and results**: four consecutive i32 places, word 0 first, assigned like any i32 (a0-a7 while they last,
  then 4-byte stack words; no alignment; a v128 may straddle a7 and the stack). An f32x4 is in X registers too.
- **Globals**: a defined v128 global is 16 bytes in the context, word 0 at the lowest address; an imported one is its
  address, as for every imported global. New legalized ops `global.get_v128` (four projections) and
  `global.set_v128`.
- **Image metadata**: a v128.const initializer is `[0xfd0c, "<the 128 bits as a decimal integer, byte 0 lowest>"]`.
- **Hosts**: the emulator runtime (`backend/rv32/emu.ts`) passes a v128 as one 128-bit bigint, byte 0 lowest.
- `RV32_ABI_VERSION` stays 1: nothing that existed changes, and the hash is part of every image.
- The P4 firmware's runtime (`p4/firmware/main/wasmrt.c`) does not know the v128 type yet (it shows '?'): calling an
  export with v128 parameters from the firmware needs it taught; code that uses v128 internally runs.

### Memory accesses and their checks

The bounds pass (`prepareRv32` → `boundsChecks`, before legalization) puts one `mem.check {offset, bytes}` before
each SIMD access with `accessWidth` (16 for v128.load/store, 8 for load_extend, the lane width for splat/zero/lane).
The v128 pass keeps that check and replaces the access by narrower accesses **on the same address value** at
offset, offset + 4, …:

| access | becomes |
|---|---|
| `v128.load`, `v128.store` | 4 × `i32.load` / `i32.store` at offset + 4k |
| `load8x8_s/u` | 8 × `i32.load8_s/u`; `load16x4` 4 × `load16`; `load32x2` 2 × `i32.load` (+ sign or zero word) |
| `load*_splat` | one load of the lane width, spread (×0x01010101, ×0x10001, copies) |
| `load32_zero`, `load64_zero` | 1 or 2 × `i32.load`, zero words |
| `load*_lane`, `store*_lane` | one access of the lane width (8, 16, 32 bits; 64 as two words) |

Every word access lies inside the checked range, so the selector's rule (an access is covered by a check of the same
address in the same block) holds, and an access past the end traps at the check: **a store that straddles the end
writes no byte** (tested at 65521, 65528 and 65535). The selector's check for K = offset + 16 is the existing one for
K > 8 (`addi t6, s10, -(K − 8); bgeu`, or the exact slow path).

### What S4 can rely on

- After the v128 pass there is no v128 value and no `v128.*` op (tested); every lane op is a scalar op of the i32,
  i64, f32 or f64 passes, so PIE work can start from the wasm IR's SIMD ops (before the v128 pass) without touching the
  later passes: a PIE lowering would replace entries of `V128_CASES` (or claim ops before the pass) for the integer
  shapes it covers, and leave the rest to the split.
- The ABI above (four X places, 16-byte globals) is what PIE code must accept at function boundaries unless the ABI
  is versioned; PIE's 128-bit q registers would be filled from the four words (or from memory).
- The tests: `test/rv32-simd.test.ts` runs every SIMD instruction on the interpreter, the legalization engine and the
  emulator (`sweepValues`, `sweepMemory` of `test/simd-harness.ts`, reusable with other engines through `Engine`);
  `scripts/06-v128-mutations.ts` checks that the sweeps catch wrong lowerings; `scripts/07-simd-bench.ts` compares the
  `-msimd128` builds of the 13 benchmarks with the scalar builds on the P4 cycle model.
- The cost today (P4_V1 model, n = P4 n / 8): the `-msimd128` builds run at 0.97 … 1.16 of the scalar builds' cycles
  (geomean 1.020 over the 9 modules with SIMD instructions), with the same checksums.

## Related

- `apps/wasm/src/simd.ts`, `opcodes.ts` (the SIMD section), `ir.ts` (`wasm-simd`), `translate.ts`, `validate.ts`
- `apps/wasm/test/simd.test.ts`; the spec runner `apps/wasm/src/spec/runner.ts`
- CTK-009 diary `log/02-diary-front-end.md`; plan in `log/01-diary.md` Step 1
- CTK-006 `reference/02-the-native-runtime-abi.md` ("v128 values": the native ABI of v128)
- `apps/wasm/src/backend/x64/simd.ts` (the x86-64 lowering), `apps/wasm/test/simd-x64.test.ts`; CTK-009 diary
  `log/04-diary-x86-64.md`
- CTK-006 `reference/02-the-native-runtime-abi.md` (to be extended for v128 in S2)
- CTK-007 `reference/02-the-rv32-runtime-abi.md` (v128 section added in S3); S3 diary `log/03-diary-rv32.md`
