---
Title: The AArch64 backend
Ticket: CTK-012
Status: active
Topics:
    - compiler
    - webassembly
    - aarch64
DocType: reference
Intent: long-term
Owners: []
RelatedFiles:
    - apps/wasm/src/backend/a64/abi.ts
    - apps/wasm/src/backend/a64/imm.ts
    - apps/wasm/src/backend/a64/ir.ts
    - apps/wasm/src/backend/a64/target.ts
    - apps/wasm/src/backend/a64/select.ts
    - apps/wasm/src/backend/a64/emit.ts
    - apps/wasm/src/backend/a64/module.ts
    - apps/wasm/src/backend/a64/simd.ts
    - apps/wasm/test/a64.test.ts
ExternalSources: []
Summary: "apps/wasm's third native target: how WebAssembly becomes AArch64 code, why each choice, and how fast it is on an NVIDIA GB10 (Cortex-X925)."
LastUpdated: 2026-12-06T12:00:00-05:00
WhatFor: "Reading, reviewing or extending src/backend/a64/; comparing it with the x86-64 and RV32 backends."
WhenToUse: "Before changing the AArch64 backend, or when a result from bling needs explaining."
---

# The AArch64 backend

apps/wasm compiles a WebAssembly module (v1, v2 and the 128-bit SIMD proposal) to native code through the toolkit:
decode, validate, translate to the Wasm IR, optimize (unrolling, bounds-check elimination with value ranges), select
machine ops for a target, allocate registers with the shared allocator (`backend/common/regalloc.ts`), emit GNU
assembler text, and link it with a small C runtime into a shared object. Until CTK-012 the native targets were x86-64
and RV32 (the ESP32-P4). `src/backend/a64/` is the third: AArch64 on Linux. It passes what x86-64 passes — the spec
suites v1 (18830 commands) and v2 (52811, SIMD included) with 0 failures in both builds, and `npm test` with every
native test running AArch64 code — and runs the 13 benchmarks at about 1.2× native clang -O2 on a Cortex-X925, where
wazero's arm64 compiler is at 2.1× (see "Measurements").

The structure is x86-64's, file for file, so the two can be read side by side:

| file | what it holds |
|---|---|
| `abi.ts` | registers: arguments, pinned, scratch, callee-saved, the allocator's order |
| `imm.ts` | which constants an instruction encodes: add/sub, logical bitmasks, movz/movn/movk, fmov, load/store offsets |
| `ir.ts` | the machine IR: one op per instruction or short fixed sequence, three-operand, on virtual registers |
| `target.ts` | the allocator's view: register classes g and v, clobbers, ties, early-clobbers |
| `select.ts` | Wasm IR → machine IR, and the passes on the machine IR (shared addresses, hoisting) |
| `emit.ts` | allocated machine IR → assembler text: frames, branches, jump tables, trap stubs |
| `module.ts` | the module: functions, entry points for the C runtime, the descriptor, data |
| `simd.ts` | the NEON lowering of every SIMD instruction |

`compileWasm(bytes, { target: 'a64' })` selects it; the native spec runner and `npm run bench:build` default to the
machine's own target (`hostTarget()`), so on an AArch64 machine every native test tests this backend.

## Target description and ABI

**Registers.** Two allocation classes: `g` (x0-x15 and x19-x27, 25 registers) and `v` (v0-v29 and v8-v15, 30
registers, for f32, f64 and v128 alike). The allocator never sees:

- x16 and x17 (IP0/IP1): the emitter's scratch for addresses, large constants and the context's address;
- x18 (the platform register), x29/x30 (frame record, link register), sp;
- x28: linear memory's base, pinned for the whole function (x86-64's r15);
- x27: memory's size, pinned in checked functions where that pays (x86-64's r14; see "Bounds checks");
- v31 always and v30 in functions with v128 values: vector scratch (shuffles, bitmasks, conversions).

**Calling convention.** Internal calls use AAPCS64's register assignment and x86-64's conventions for the rest:

- integer arguments in x0-x7, float and v128 arguments in v0-v7, the rest on the stack in 8-byte words (a v128 takes
  two), at the caller's `[sp]`;
- one result in x0 or v0; several in a results area whose address the caller passes in x8 (AAPCS64's indirect
  result register);
- callee-saved: x19-x28 and the low 64 bits of v8-v15. Because only the low halves survive a call, a function with
  v128 values treats v8-v15 as clobbered by calls (`target.ts`, `CALLER_SAVED_WIDE`);
- call_indirect passes the table index in x9, and x28 is reloaded from the context after calls that may have grown
  memory.

The runtime and the objects in memory (context, function objects, tables, trap codes) are x86-64's: they were 64-bit
already. Runtime calls (`memory.grow`, bulk memory, traps) are AAPCS64 calls to C. The fault handler in
`native/runtime.c` reads `uc_mcontext.pc` and `.sp` on AArch64.

**Frames.** GCC's shape: a function that calls saves x30 and the callee-saved registers it uses in pairs, the first
with a pre-indexed `stp x30, x19, [sp, #-S]!` that allocates the save area, then `sub sp, sp, #R` for outgoing
arguments, locals and spill slots (8 bytes each, 16 in functions with v128 values). Incoming stack arguments are at
`[sp, #R+S+8k]`. The epilogue mirrors it, ending with `ldp …, [sp], #S` and `ret`; `sp` stays 16-byte aligned.

**The context** (globals, tables, the memory size) is reached PC-relatively in two instructions,
`adrp x17, __ctkw_ctx+off` and `ldr w0, [x17, :lo12:__ctkw_ctx+off]` (x86-64: one RIP-relative operand).

**Entry points.** `module.ts` writes, per export, the array entry the runtime calls (it saves x19/x28, loads x28 from
the context, unpacks arguments from a slot array, calls, stores the results) and, for the benchmarks, plain AAPCS64
entries: `bench_run` begins with `mov w0, w0` because AAPCS64 leaves the upper half of a 32-bit argument undefined and
the compiled code relies on zero-extended i32 values.

## Instruction selection

The machine IR is three-operand and nothing is tied (x86-64's ops are two-address), so selection's job is mostly to
fold: immediates, shifted operands, multiply-adds, compares into branches and selects. Wasm on the left:

| Wasm | AArch64 |
|---|---|
| `i32.add x (i32.const 4095)` | `add w0, w1, #4095` |
| `i32.add x (i32.const 0x123000)` | `add w0, w1, #0x123, lsl #12` |
| `i32.add x (i32.shl y 3)` | `add w0, w1, w2, lsl #3` |
| `i32.add z (i32.mul x y)` / `i32.sub z (…)` | `madd w0, w1, w2, w3` / `msub …` |
| `i32.mul x (i32.const 8)` | `lsl w0, w1, #3` |
| `i32.and x (i32.const 0x00ff00ff)` | `and w0, w1, #0xff00ff` (a bitmask immediate) |
| `i32.xor x (i32.const -1)` | `mvn w0, w1` |
| `i32.and x (i32.xor y -1)` | `bic w0, w1, w2` (likewise `orn`, `eon`) |
| `i32.xor x (i32.rotr y 13)` | `eor w0, w1, w2, ror #13` |
| `i32.rotl x 7` | `ror w0, w1, #25` |
| `br_if (i32.eqz x)` | `cbz w1, L` |
| `br_if (i32.and x (i32.const 16))` | `tbnz w1, #4, L` |
| `br_if (i32.lt_s x (i32.const -5))` | `cmn w1, #5; b.lt L` |
| `select a b (i32.lt_u x y)` | `cmp w3, w4; csel w0, w1, w2, lo` |
| `i32.div_s a b` | `cbz w1, trap; cmn w1, #1; ccmp w0, #1, #0, eq; b.vs trap; sdiv w0, w0, w1` |
| `i32.rem_u a b` | `cbz w1, trap; udiv w17, w0, w1; msub w0, w17, w1, w0` |
| `i32.popcnt x` | `fmov s31, w0; cnt v31.8b, v31.8b; addv b31, v31.8b; fmov w0, s31` |
| `f32.copysign a b` | `movi v31.2s, #0x80, lsl #24; bsl v31.8b, vb.8b, va.8b; fmov s0, s31` |
| `i32.trunc_sat_f32_s x` | `fcvtzs w0, s0` (AArch64's conversions saturate and give 0 for NaN: wasm's semantics) |
| `i32.trunc_f32_s x` | `fcmp s0, s0; b.vs trap; fcvtzs x0, s0; cmp x0, w0, sxtw; b.ne trap` |
| `i32.trunc_f32_u x` | `fcmp s0, s0; b.vs trap; fcvtzs x0, s0; lsr x16, x0, #32; cbnz x16, trap` |

Notes:

- **i32 values stay zero-extended to 64 bits** in their X register (every W-form instruction writes the whole
  register so); `[x28, xIndex]` is then a correct address without an extension.
- **Division traps**: `cbz` for a zero divisor; for signed overflow `cmn b, #1` sets Z when b = -1, then
  `ccmp a, #1, #0, eq` compares a with 1 (V set only for a = INT_MIN) or else sets NZCV to 0, and `b.vs` traps.
- **Trapping truncations** to i32 convert at 64 bits (which saturates only far outside the i32 range) and check that
  the result extends from its low half: one compare covers both bounds. To i64 they compare against the two bounds.
- **Float compares** use conditions that are false when unordered: lt → `mi`, le → `ls`, gt → `gt`, ge → `ge`.
- **tbz/tbnz** reach ±32 KiB: used in functions under 2000 Wasm values, `tst` + `b.ne` otherwise.

## Immediates and addressing

AArch64 instructions are 32 bits wide, so no instruction takes an arbitrary 32-bit constant (`imm.ts`):

- add/sub: 12 bits, optionally shifted left by 12; a negative constant flips add and sub; compares use `cmn`;
- logical ops: bitmask immediates, a rotated run of ones repeated in 2-, 4-, … 64-bit elements (0 and -1 are not);
- other integer constants: `movz` or `movn` plus up to three `movk`, or one `orr` from the zero register when the
  value is a bitmask immediate;
- f32/f64 constants: `fmov` when they have the 8-bit encoding (±(16+m)/16 × 2^e, e in -3…4), `movi d, #0` for +0,
  otherwise `movz`/`movk` into x16 and `fmov`, or a literal (`adrp` + `ldr`);
- load/store offsets: unsigned 12 bits scaled by the access size, or signed 9 bits unscaled (`ldur`).

**Addressing.** A Wasm access is `x28 + zext(index) + offset`. Selection (`memOperand`) folds into a displacement and
scale what the value ranges (`opt/ranges.ts`, used through its API) prove cannot wrap: the access's offset, an
`i32.add x k`, an `i32.shl x s` (s ≤ 4). Then:

- displacement 0 and scale 1 or the access size: `ldr w0, [x28, x1]`, `ldr w0, [x28, x1, lsl #2]`;
- two or more accesses of a block with one index and scale share an `ea` = `add x2, x28, x1`, then each is
  `ldr w0, [x2, #disp]` (`shareAddresses`); when the displacements are too large for the offset field (a global array
  at 0x201400), the `ea` is made on a `kbase` at the lowest one and the accesses use the differences;
- one access with a displacement: a `kbase` register = x28 + disp, and `ldr w0, [x5, x1, lsl #2]`;
- `hoistInvariants` moves kbases and costly constants out of loops without calls into the preheader of the outermost
  such loop, one value per key, within a budget per loop: at most 8 per class, and no more than the registers the
  loop's own values leave free (the most values live at once in any of its blocks, by a liveness analysis), what is
  left going to the next loop inside. Loops with calls keep theirs: a callee may grow memory, which moves x28.

This is the largest difference from x86-64, where `[r15 + rax*4 + disp32]` is one operand. Before kbases and hoisting
jacobi2d's stencil cost 26 instructions per point (each load `movz`, `movk`, `add`, `ldr`, and 0.2 from the literal
pool every iteration); after, 12, as clang's.

## Bounds checks

Two builds, as on x86-64:

- **Default: a guard region.** The runtime reserves 8 GiB of address space per memory, maps the current size
  read-write and leaves the rest `PROT_NONE`; `memory.grow` is an `mprotect`. An i32 index plus a u32 offset stays
  below 8 GiB, so no access needs a check: an out-of-bounds access faults, and the signal handler turns a fault inside
  the reservation at a pc inside compiled code into the out-of-bounds trap.
- **Checked (`--checked`).** Every access is checked explicitly (`boundsChecks`, then `checkOpt` removes what the
  value ranges prove and merges checks on one index). A check computes the access's end in x16 and compares it with
  the memory size: `add x16, x1, #end; cmp x16, x27; b.hi trap`. The size is in x27 when the function has checks in
  loops and keeping it there costs less spill code than it saves (`pinPays` allocates both ways and compares);
  otherwise each check loads it from the context. Merged checks (`memchecks`) take one compare on the fast path and an
  out-of-line slow path that finds the first failing access.

## SIMD mapping

v128 values live in the v registers. `simd.ts` has a rule per SIMD instruction (234; `v128.load`/`v128.store` are
`ldr q`/`str q` in the emitter); most are one NEON instruction:

| Wasm | NEON |
|---|---|
| `i32x4.add`, `f64x2.mul`, `i8x16.min_u`, … | `add v0.4s, …`, `fmul v0.2d, …`, `umin v0.16b, …` |
| `i8x16.add_sat_s`, `i16x8.avgr_u`, `i16x8.q15mulr_sat_s` | `sqadd`, `urhadd`, `sqrdmulh` |
| `f32x4.min`/`max` (NaN-propagating, -0 < +0) | `fmin`/`fmax` (x86-64: 8 instructions each) |
| `f32x4.pmin` (b < a ? b : a) | `fcmgt v31.4s, a, b; bsl v31.16b, b, a` |
| `i32x4.trunc_sat_f32x4_s` | `fcvtzs v0.4s, v1.4s` |
| `i32x4.trunc_sat_f64x2_u_zero` | `fcvtzu v31.2d, v1.2d; uqxtn v0.2s, v31.2d` |
| `i8x16.swizzle` | `tbl v0.16b, {v1.16b}, v2.16b` (an index ≥ 16 gives 0 in both) |
| `i8x16.shuffle` | `zip1/zip2/uzp1/uzp2/trn1/trn2` (four lane sizes), `ext #k`, `dup`, `rev16/32/64` when the lanes are one of those; else `tbl` with the lanes as a constant (two operands copied to v30, v31: tbl needs a consecutive pair) |
| `i8x16.popcnt` | `cnt` |
| `i8x16.bitmask` | `sshr #7`, `and` with weights 1, 2, 4, …, `ext #8` + `zip1` (each halfword: a low and a high byte), `addv h` |
| `v128.any_true` / `all_true` | `umaxp` over 32-bit lanes (after `cmeq #0` for all_true), then a scalar test |
| `i32x4.shl x n` (n in a register) | `and w16, n, #31; dup v31.4s, w16; ushl` (right shifts negate the count: `sshl`/`ushl`) |
| `i64x2.mul` | `rev64`, `mul .4s`, `addp` (the cross products), `xtn`, `shll #32`, `xtn`, `umlal` |
| `i32x4.dot_i16x8_s` | `smull`, `smull2`, `addp` |
| `i8x16.narrow_i16x8_s` | `sqxtn`, `sqxtn2` |
| `v128.load8x8_s`, `load32_splat`, `load16_lane` | `ldr d` + `sxtl`; `ld1r {v.4s}`; `ld1 {v.h}[k]` |

NEON matches Wasm's SIMD semantics more closely than SSE4.1: min/max, saturating truncation, swizzle, q15mulr and
narrow are single instructions here and sequences on x86-64.

## Measurements

**Protocol** (`scripts/04-bench-timed.sh`, on bling: NVIDIA GB10, Ubuntu 24.04, clang 18.1.3, gcc, Go 1.26.6,
wazero v1.9.0, node 26.8.1):

- the benchmark modules are this repository's, built on the x86-64 machine (LLD 20.1.5) and copied to bling, so every
  engine runs the same bytes the x86-64 results were measured on (bling's LLD 23.1.5 links different bytes);
- a lock of our own (`flock ~/ctk-arm64/.timing.lock`) for the whole run; start only when the 1-minute load average
  is below 1.5 and nobody holds `~/irwb-cuda/.gpu.lock`; load, governor and cpu7's frequency recorded before and after
  (`various/results/*.state.txt`: performance governor, 3.9 GHz);
- every engine pinned to one Cortex-X925 core (`taskset -c 7`), one engine at a time, a fresh process per engine and
  benchmark; each time the median of 9 calls of `bench_run(n)` after one warm-up (`bench/run.ts`);
- two runs, combined by the smallest median per cell (`scripts/06-combine-runs.ts`, as CTK-006's script 12);
- engines: native = clang -O2 (vectorizing), native-novec = the same without vectorization, gcc = gcc -O2 (both with
  `-ffp-contract=off`), wazero's arm64 compiler, ours (guard region), ours-checked; `+simd` = the modules built with
  `-msimd128`;
- every checksum agrees with native's in every run.

**Results** (time relative to native clang -O2; lower is faster; 2 runs):

| benchmark | native-novec | gcc | wazero | wazero+simd | ours | ours-checked | ours+simd |
|---|---:|---:|---:|---:|---:|---:|---:|
| fib | 1.04 | 0.71 | 2.09 | 2.09 | 0.91 | 0.93 | 0.91 |
| sieve | 1.41 | 1.41 | 1.95 | 1.58 | 1.29 | 1.31 | 1.08 |
| matmul | 3.02 | 1.42 | 7.25 | 4.05 | 2.18 | 2.19 | 1.09 |
| nbody | 1.18 | 1.05 | 1.91 | 1.47 | 1.29 | 1.30 | 1.11 |
| mandelbrot | 1.00 | 0.98 | 1.24 | 1.24 | 0.99 | 0.99 | 0.99 |
| fannkuch | 1.01 | 0.98 | 1.44 | 1.45 | 0.97 | 1.00 | 1.03 |
| sha256 | 1.00 | 1.74 | 1.64 | 1.76 | 1.22 | 1.22 | 1.28 |
| chacha20 | 1.00 | 1.12 | 1.43 | 3.68 | 1.04 | 1.05 | 3.03 |
| crc32 | 1.00 | 1.00 | 1.46 | 1.46 | 1.00 | 1.00 | 1.00 |
| quicksort | 1.01 | 1.03 | 1.71 | 1.73 | 1.03 | 1.06 | 1.04 |
| xorshift64 | 1.00 | 1.00 | 2.16 | 2.17 | 1.00 | 1.00 | 1.00 |
| jacobi2d | 2.09 | 0.98 | 8.49 | 4.29 | 1.75 | 1.75 | 1.40 |
| binary_trees | 1.00 | 0.38 | 1.44 | 1.44 | 0.85 | 0.91 | 0.85 |
| **geometric mean** | **1.20** | **1.00** | **2.10** | **1.99** | **1.15** | **1.17** | **1.15** |

Ours is 0.55× wazero's time on the scalar modules (0.58× on the SIMD ones, against wazero+simd). For context, x86-64
on the i7-1165G7 (CTK-006, two runs): ours 1.13×, ours-checked 1.18×, native-novec 1.11×, wazero 2.18×. The checked
build costs 2 % here (the bounds checks are mostly removed by value ranges or hoisted, and x27 holds the size).

Before Step 6's addressing and hoisting the same protocol gave ours 1.27×, ours-checked 1.28× (jacobi2d 3.29×,
crc32 1.29×, matmul 2.75×, sha256 1.28×). What remains:

- matmul (2.18×, against native-novec 0.72×) and jacobi2d (1.75×, novec 0.84×): clang vectorizes them; with the
  `-msimd128` modules we are at 1.09× and 1.40×;
- nbody 1.29× (novec 1.18×): field accesses `add w2, w3, #104; ldr d10, [x28, x2]` — the 32-bit add cannot be folded
  without a proof that it does not wrap; signed value ranges would allow `[xbase, wM, sxtw]`;
- sha256 1.22×: byte swaps written with shifts and masks could be one `rev`;
- chacha20's SIMD module (3.03×, wazero 3.68×): LLVM's SIMD code for it moves single lanes between register files
  every round; the scalar module is at 1.04×.

## What differs from x86-64 and RV32, and why

| | x86-64 | AArch64 | RV32 (ESP32-P4) |
|---|---|---|---|
| operands | two-address (result tied to the first) | three-operand, nothing tied | three-operand |
| integer constants | 32-bit immediates in most instructions | 12-bit add/sub, bitmask logicals, movz/movk; costly ones hoisted out of loops | 12-bit; lui+addi, hoisted out of loops (`rv32/hoist.ts`) |
| memory operand | `[r15 + idx*s + disp32]`, one instruction | `[x28, idx, lsl #s]` or `[base, #imm]`; large displacements in kbase registers | base + 12-bit offset |
| flags | set by most ALU ops | only by compares and `s` forms; compares fused into b.cond, csel, cset, cbz, tbz | none: compare-and-branch |
| context | RIP-relative, one instruction | adrp + ldr | — |
| vector registers across calls | none callee-saved (System V) | low 64 bits of v8-v15 | — |
| float→int | cvttsd2si and range checks; saturation by hand | fcvtzs/fcvtzu saturate as wasm's trunc_sat | — |
| SIMD | SSE4.1, xmm0-15 | NEON, v0-v31 | PIE (the P4's extension) |

What was not a transcription of x86-64's backend:

- the immediate encoders and the choice of instruction form by encodability;
- kbase/ea addressing and loop hoisting, because there is no 32-bit displacement (RV32 hoists constants for the same
  reason, on the Wasm IR before selection; AArch64 does it on the machine IR, where kbases exist);
- frames without push/pop, with a link register and sp 16-byte aligned at all times;
- the v128 rule for calls (only the low halves of v8-v15 survive);
- `mov w0, w0` at C entries;
- on bling, `-ffp-contract=off` in the native C builds (`bench/build.ts` on arm64 hosts): clang and gcc contract
  `a*b+c` into `fmadd` on AArch64 by default, which Wasm cannot express, so native checksums would differ; and gcc's
  builds need `-fno-tree-loop-distribute-patterns`, or gcc turns the benchmarks' own `memset` into a call to itself.
