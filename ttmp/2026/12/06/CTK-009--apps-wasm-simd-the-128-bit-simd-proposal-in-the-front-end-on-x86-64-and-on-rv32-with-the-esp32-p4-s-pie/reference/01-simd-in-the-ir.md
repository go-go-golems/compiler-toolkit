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
    - Path: repo://apps/wasm/src/ir.ts
      Note: the wasm-simd fragment, accessWidth
    - Path: repo://apps/wasm/src/opcodes.ts
      Note: 0xFD table, SIMD map to IR kinds, simdName
    - Path: repo://apps/wasm/src/simd.ts
      Note: v128 representation and the semantics tables
    - Path: repo://apps/wasm/test/simd.test.ts
      Note: unit tests of the SIMD semantics and pipeline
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

- **Engines refuse SIMD today.** `compileWasm` (`backend/compile.ts`) and `compileRv32` (`rv32/engine.ts`) throw
  `UnsupportedError` when `usesSimd(module)`; `test/rv32-legalize.test.ts` exempts the SIMD kinds from "every op is
  legal or legalized" for that reason. A phase that supports SIMD removes its refusal and that exemption.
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

## Related

- `apps/wasm/src/simd.ts`, `opcodes.ts` (the SIMD section), `ir.ts` (`wasm-simd`), `translate.ts`, `validate.ts`
- `apps/wasm/test/simd.test.ts`; the spec runner `apps/wasm/src/spec/runner.ts`
- CTK-009 diary `log/02-diary-front-end.md`; plan in `log/01-diary.md` Step 1
- CTK-006 `reference/02-the-native-runtime-abi.md` (to be extended for v128 in S2)
