---
Title: 'Design: an RV32 backend for the Wasm compiler, measured on the ESP32-P4'
Ticket: CTK-007
Status: active
Topics:
    - compiler
    - wasm
    - riscv
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-05T21:18:03.902054498-05:00
WhatFor: ""
WhenToUse: ""
---

# Design: an RV32 backend for the Wasm compiler, measured on the ESP32-P4

## 1. Goal, timing, and how success is measured

CTK-006 builds a WebAssembly compiler on `@go-go-golems/compiler-toolkit` (`apps/wasm`), x86-64 first, measured
against wazero. This ticket plans its second target: RV32 machine code for the ESP32-P4 in the PicoCalc. The user's
request, verbatim: "let's plan out a riscv32 backend too, which we can then implement once we are satisfied with our
performance". Implementation therefore starts after CTK-006's phase 3 has reached its goal (geometric mean at or below
wazero's on x86-64). This document is the plan; nothing here is built yet.

wazero has no RV32 backend, so the competitors on the P4 are different. Each is measured on the same `.wasm` files,
built from phase 0's C sources at P4 sizes (section 7):

| Engine | What it is | Role |
|---|---|---|
| native | the C sources compiled by `riscv32-esp-elf-gcc -O2 -march=rv32imafc_zicsr_zifencei_xesppie -mabi=ilp32f` (ESP-IDF 5.4.2's flags for the P4) | upper bound; every result is reported as a ratio to it |
| WAMR AOT | WebAssembly Micro Runtime with modules compiled ahead of time by `wamrc` (LLVM) for `RISCV32_ILP32F` | **the competitor**: an LLVM-optimized Wasm compiler with explicit bounds checks |
| WAMR fast interpreter, wasm3 | interpreters with ESP-IDF support | sanity references |

WAMR is packaged as an ESP-IDF component whose example lists the ESP32-P4 as supported, and its build documentation
lists `RISCV32_ILP32F` as a target ABI (ILP32 with hardware float for FLEN = 32, which is the P4's FPU). Whether
`wamrc`'s output loads and runs on the P4 is to be established in phase R0; it is not yet verified.

**Exit criteria of the whole ticket:** the spec suite (v1 and v2 without SIMD) passes on the host RV32 emulator and on
the board (a representative subset if the whole suite is impractical on the board, section 6.4); every benchmark runs
on the board with the right checksum; the geometric mean of our times is at or below WAMR AOT's, and the ratio to native
is reported per benchmark.

## 2. The target, in the facts that decide the design

GBRV-003 (gb-riscv32) calibrated a cycle model of this exact board against 196 kernels (rms error 2.0 %), and
GBRV-006 built an RV32 encoder and a code-image loader for it. The facts that matter here, with their sources:

| Fact | Consequence for the backend | Source |
|---|---|---|
| ISA as compiled by ESP-IDF 5.4.2: `rv32imafc_zicsr_zifencei_xesppie`, ABI `ilp32f`; no Zcb, Zcmp, Zba or Zbb in that `-march` | M for multiply and divide; F for f32; **no D**: f64 in software; C for code size | `tools/cmake/toolchain-esp32p4.cmake`; GBRV-006 design §3.1, §8.5 |
| `SOC_CPU_HAS_HWLOOP 1` (CSRs 0x7C6-0x7CB, two loop levels), `SOC_CPU_HAS_PIE 1` | zero-overhead loops are possible (R4); PIE SIMD for v128 later | IDF `soc/esp32p4/include/soc/soc_caps.h`, `riscv/csr_hwlp.h` |
| 5-stage in-order scalar pipeline, 360 MHz on this board | instruction scheduling pays; every instruction costs at least a cycle | TRM §2.1; GBRV-003 §13.2 |
| load-use 1 cycle, mul-use 1, store-then-load same word 2 | schedule loads early; avoid reloading just-stored values | GBRV-003 `p4-v1.json` |
| taken branch with BTB hit 0.5-0.9 cycles, BTB miss 2.0, misprediction 3.66; BTB 16 entries; RAS 4 entries, a mispredicted return 4.14; indirect jump 3.45 | fall-through layout for hot paths; few taken branches per loop; inlining (deep call chains overflow the RAS) | GBRV-003 §13.2 |
| L1 I 16 KB per core; L1 D 64 KB; L2 256 KB (flash and PSRAM only); 64-byte lines | code size and hot/cold placement matter | GBRV-003 §3.3 |
| L1 I miss: 12.2 cycles from L2, 164 from PSRAM; L1 D load miss: 8.2 from L2, 9.0 from HP SRAM, 154 from PSRAM | compiled code and linear memory both live in PSRAM behind L2; data beyond L2's 256 KB costs ~155 cycles per line | GBRV-003 §13.2 |
| 32-bit address space; the external-memory MMU maps PSRAM in 64 KB pages; no virtual memory for internal RAM | **no guard region**: every Wasm access needs a bounds check (section 4.2) | TRM; GBRV-006's loader maps code with `esp_mmu_map` |

The last row is the main structural difference from x86-64. A Wasm address is a 32-bit index plus a 32-bit offset, so
on x86-64 an 8 GiB reservation makes every out-of-bounds access fault in unmapped memory. On a 32-bit machine the index
alone already spans the whole address space, so no reservation can contain it. The P4 also has no MMU for its internal
memory, and PMP has too few regions to help. The backend has to check, and the optimizer has to remove checks.

## 3. What carries over and what is new

The front end, the `wasm` IR and the target-independent middle end are shared with x86-64 unchanged. CTK-006's phase 2
brief asks for the parts below to be built target-independent, so that this ticket reuses them:

| Shared with x86-64 (built in CTK-006) | New for RV32 (this ticket) |
|---|---|
| decoder, validator, SSA translation, the `wasm` IR with `eval` | legalization: i64 to register pairs, f64 to software, float fixups (section 4) |
| the middle end (phase 3): inlining, SCCP, GVN, LICM, DCE, rules | bounds-check elimination tuned for always-on checks (section 4.2) |
| the bounds-check legalization pass (`ours-checked` on x86-64) | RV32 selection, scheduling, RVC encoding, relaxation |
| liveness, register allocator over register classes, parallel copies, critical-edge splitting, block layout | the code image and its loader, the P4 runtime, the soft-float helper table |
| the runtime ABI document (context layout, trap codes, imports, exports) | a P4 firmware app that loads images and runs exports and benchmarks |
| the spec runner (interpreter and native engines), the benchmark suite | the RV32-emulator engine of the spec runner; the cycle-model and board engines of the benchmark runner |

Existing RV32 code to reuse, not rewrite:

- **Encoder with compressed instructions and relaxation:** gb-riscv32 `compiler/rv32/encode.js` and `rvc.js`
  (`/home/manuel/code/wesen/go-go-golems/gb-riscv32`). Byte-identical to GNU `as` + `ld` on 1,728 regions of three
  games; RVC makes code 28-31 % smaller (GBRV-006 §8.3).
- **RV32IMF encoder, emulator and `ilp32f` calling-convention checks** in TypeScript: `apps/typed/src/backend/`
  (`encode.ts`, `rv32-interp.ts` with exact binary32 arithmetic and every rounding mode, `ilp32f.ts`, `image.ts`),
  on PR #4.
- **The P4 cycle model:** `/home/manuel/code/wesen/2026-12-04--gb-riscv32/costmodel/` (`rv32p4.js`, `rvc.js`,
  `rv32f.js`, `memsys.js`, `cache.js`, `bpred.js`, parameters `params/p4-v1.json`). It executes RV32 code with the
  board's pipeline, branch predictor and caches and attributes cycles to event classes.
- **The code-image format and loader:** GBRV-006 §3.3-3.4 and `firmware/main/image.c` in gb-riscv32: code encoded for
  a fixed address in the executable PSRAM alias, relocations for runtime symbols, `esp_cache_msync` after loading.

Decision: these become one TypeScript workspace package in this monorepo, `packages/rv32` (ISA tables, encoder with
RVC and relaxation, decoder, emulator, image writer), used by `apps/wasm` and later by gb-riscv32 and Typed. The cycle
model is ported into it too, as the host-side measurement of P4 cycles. The package is private until a second user
exists.

## 4. The design

```mermaid
flowchart LR
  ir["wasm IR<br/>(shared front end)"] --> mid["middle end<br/>(shared, phase 3)"]
  mid --> leg["RV32 legalization<br/>bounds checks, i64 pairs,<br/>f64 calls, float fixups<br/><b>IR stays executable</b>"]
  leg --> bce["check elimination<br/>ranges, dominance,<br/>loop versioning"]
  bce --> sel["selection<br/>tk.lower → rv32 MIR"]
  sel --> ra["register allocation<br/>(shared allocator)"]
  ra --> sch["scheduling<br/>(cycle-model latencies)"]
  sch --> lay["layout, hot/cold"]
  lay --> enc["encode: RVC,<br/>relaxation"]
  enc --> img["code image"]
  img --> p4["P4 loader + runtime"]
  leg -. spec suite on the interpreter .-> ok1["oracle"]
  enc -. spec suite on the RV32 emulator .-> ok2["oracle"]
  style leg fill:#e8f0ff
  style bce fill:#e8f0ff
```

The method is CTK-006's: the IR interpreter is the oracle. Every legalization is an IR-to-IR pass whose new ops have an
`eval`, so the spec suite runs on the legalized IR before any RV32 code exists, and a wrong expansion is found at the
IR level, where it is easy to read.

### 4.1 Registers and the internal calling convention

| Register | Use |
|---|---|
| `s11` | base address of linear memory 0 (pinned) |
| `s10` | bounds limit: `memsize - 7`, or 0 when the memory is smaller than 8 bytes (pinned; section 4.2) |
| `s9` | the instance context: globals, tables, the import table, the memory size, the stack limit (pinned) |
| `a0-a7`, `fa0-fa7` | arguments and results; an i64 or f64 takes any two GPRs, no even-register alignment |
| `s0-s8`, `fs0-fs11` | callee-saved |
| `t0-t6`, `ft0-ft11` | caller-saved temporaries; bounds and trap stubs use `t6` for the trap code |

Exports get a C trampoline that follows `ilp32f`, loads the pinned registers from the instance, and sets up the trap
return (section 4.6). Imports are called through the import table; C host functions preserve `s9-s11` because they are
callee-saved in `ilp32f`. A host function that grows memory updates the context, and its return stub reloads `s10` and
`s11`.

Wasm's memory only grows, never shrinks, and its base address does not move if the runtime reserves the declared
maximum (or a configured cap) when it instantiates the module. Two consequences follow: a bounds check that passed stays
valid for the rest of the execution, and derived addresses (`s11 + index`) stay valid across calls. Phase R0 checks
whether the PSRAM MMU can instead map 64 KB pages on demand into a reserved virtual window (64 KB is also the Wasm page
size), which would keep the base fixed without allocating the maximum up front.

### 4.2 Bounds checks and their elimination

**The check.** A Wasm access of n bytes (n ≤ 8) at index `i` and static offset `k` is in bounds if
`i + k + n <= memsize`, computed without wrapping. clang emits `k = 0` for every access in the phase 0 benchmarks: the
constant is an `i32.add` before the access, and that add wraps as Wasm's `i32.add` does. The Wasm address is therefore
the wrapped sum, and the common case is one add, one compare and one branch:

```asm
    addi  t1, a0, 12            ; the Wasm address: i32.add x, 12 (wraps modulo 2^32, as in Wasm)
    bgeu  t1, s10, .Lslow3      ; address >= memsize - 7: possibly out of bounds (rare, so predicted: ~0 cycles)
    add   t0, s11, t1           ; base + address
    lw    a1, 0(t0)
...
.Lslow3:                        ; out of line: the exact test for the last 7 bytes, then continue or trap
```

When the check is removed or covered by another one (below), the constant folds into the load's immediate:
`add t0, s11, a0; lw a1, 12(t0)`. The fold is exact on RV32 because addition modulo 2^32 is associative:
`base + ((x + c) mod 2^32)` and `(base + x + c) mod 2^32` are the same address. On x86-64 the address computation is
64-bit and the two differ when `x + c` wraps, so the fold is not valid there without proof that the add does not wrap.
A static offset `k > 0` needs the 33-bit sum `i + k`; its exact sequence (a compare of `i` against `s10 - k` when `k` is
below the memory's declared minimum, a general path otherwise) is fixed in phase R1 and tested by the spec suite's
`address` and `memory_trap` scripts.

The check costs two instructions and, when predicted, about two cycles. The access costs two more instructions, against
one on x86-64. Removing checks matters because they also lengthen loops and spend registers.

**Elimination,** in the order of expected value. Each is a pass on the IR with the check ops, verified by the spec suite
on the interpreter:

1. **Static minimum.** The module declares its memory's minimum size, and memory never shrinks. An access whose index
   range (from SCCP and range analysis) lies below `min - k - n` needs no check. This covers accesses to constant
   addresses and to small known ranges.
2. **Dominance.** A passed check of an address `a` for `n` bytes makes every check of `a` for `n' <= n` bytes that it
   dominates redundant, across calls, because memory only grows. Accesses at `x + c1` and `x + c2` in one block can
   share one check, with two conditions. The shared check must test `x` against `memsize - 7 - max(c)` and not the
   wrapped sum `x + max(c)`, because a wrapped sum is small and would pass while `x + c1` is out of bounds. And it is
   placed at the first access only if no side effect between the accesses can be observed before the trap, since the
   trap must happen at the first out-of-bounds access, after all earlier stores.
3. **Loops.** For an access whose index is an induction variable with known start, step and trip count, the range of
   all its indexes is known at the loop's entry. Hoisting the check out of the loop would trap too early, before the
   loop's earlier iterations have stored their results, so the loop is **versioned**: the preheader tests the whole
   range once and runs an unchecked copy of the loop if it passes, and the checked loop if it fails. The checked copy
   runs only for loops that will trap or are near the end of memory.

The range analysis from the Typed port (`ranges`, `bce`) is the starting point.

### 4.3 i64 on a 32-bit machine

A legalization pass splits every i64 value into two i32 values (low, high) and every i64 op into i32 ops, before
selection, so the register allocator only sees 32-bit values. Ops the expansion needs and Wasm lacks (`i32.add_carry`,
`i32.mulhu`, `i32.mulh`, `i32.sltu`) are added to the IR with an `eval`. Expected sequences:

| i64 op | RV32 sequence | instructions |
|---|---|---:|
| `add` | `add lo; sltu c, lo, a.lo; add hi; add hi, hi, c` | 4 |
| `sub` | `sltu b, a.lo, b.lo; sub lo; sub hi; sub hi, hi, b` | 4 |
| `mul` | `mul lo; mulhu h; mul t1 (a.lo*b.hi); mul t2 (a.hi*b.lo); add; add` | 6 |
| `eq`, `ne` | `xor; xor; or; seqz/snez` | 4 |
| `lt_u` and the other orders | compare the high words, then the low words on equality | 4-6 |
| `shl`/`shr` by a constant | two shifts and an `or` for c < 32; one shift and a move for c ≥ 32 | 2-4 |
| shift by a variable | a branch on bit 5 of the count, or a branch-free sequence | 6-9 |
| `div`, `rem` | trap checks (zero, and `INT64_MIN / -1` for signed `div`), then a call to libgcc's `__divdi3`, `__udivdi3`, `__moddi3`, `__umoddi3` | call |
| `clz`, `ctz`, `popcnt` | on the halves, with ROM or libgcc helpers where no instruction exists | 4-10 |
| `load`, `store` | two `lw`/`sw` (one bounds check for the 8 bytes) | 2 |
| `extend_i32_s/u`, `wrap` | `srai hi, lo, 31`, a zero, or nothing | 0-1 |

i64 is rare in clang's wasm32 output except in hashing, random-number generators and 8-byte copies, so these sequences
decide xorshift64 and little else in the benchmark set.

### 4.4 f32 in hardware, f64 in software

RISC-V's F extension computes IEEE single precision, and its arithmetic produces the canonical NaN, which Wasm accepts
from every arithmetic op. `fsgnj`, `fsgnjn` and `fsgnjx` implement `copysign`, `neg` and `abs` as bit operations, so NaN
payloads survive them, as the spec suite requires. Every instruction encodes its rounding mode statically as RNE.
`fmadd` is never used, because Wasm's `mul` then `add` rounds twice. The ops where F differs from Wasm get fixups:

| Wasm op | F instruction's behaviour | Fixup |
|---|---|---|
| `min`, `max` | `fmin.s` returns the non-NaN operand when one is a NaN (−0 < +0 matches Wasm) | two `feq.s` self-tests; a NaN goes to `fadd.s a, b`, which returns a canonical NaN |
| `floor`, `ceil`, `trunc`, `nearest` | F has no round-to-integral instruction | if `|x| < 2^23`: `fcvt.w.s` with RDN/RUP/RTZ/RNE, `fcvt.s.w` back, `fsgnj.s` to keep −0; otherwise `x`; a NaN goes through `fadd.s` to be quieted |
| `trunc_f32_s` and the other trapping conversions | `fcvt.w.s` saturates and sets flags | `feq.s` for NaN → "invalid conversion"; float compares against the range's bounds → "integer overflow" |
| `trunc_sat_f32_s` and the other saturating conversions | NaN gives `2^31 - 1` | `feq.s t, x, x; neg t; and r, r, t` (NaN gives 0) |
| conversions involving i64 | none in RV32F | libgcc helpers (`__fixsfdi`, `__floatdisf`, ...) |

The P4 has no D extension, so f64 values live in GPR pairs and f64 arithmetic calls libgcc's soft-float routines,
which the firmware links (`__adddf3`, `__subdf3`, `__muldf3`, `__divdf3`, the comparisons `__ledf2` and friends,
conversions, and `sqrt`). `neg`, `abs`, `copysign`, `reinterpret`, loads, stores and `select` stay inline bit operations.
libgcc's soft-fp propagates a NaN operand's payload and quiets it, which satisfies Wasm's arithmetic-NaN rule; the spec
suite on the emulator confirms it or shows where wrappers are needed. f64 benchmarks (nbody, matmul, jacobi2d, parts of
mandelbrot) will be dominated by these calls. The native build and WAMR's LLVM code call the same routines, so the
ratios stay meaningful. Inline fast paths for f64 (comparisons, then add and multiply on normal operands) are a phase R4
option, measured against the helper calls.

### 4.5 Calls, frames and the stack

- **Direct calls:** `jal` (relaxed from `auipc` + `jalr` when in range).
- **Indirect calls:** `call_indirect` loads the table entry (a type id and a code address), compares the type id with
  the expected one (trap on mismatch, or on a null entry), then `jalr`.
- **The return address stack has 4 entries,** so call chains deeper than 4 mispredict returns at 4.14 cycles each. This
  makes inlining (phase 3, shared) more valuable here than on x86-64.
- **Stack exhaustion** must trap ("call stack exhausted"). A prologue compares `sp` minus the frame size with the stack
  limit in the context (one load, one compare, one branch). The runtime keeps a reserve of 1 KiB below the limit, so a
  leaf function with a frame smaller than the reserve needs no check.
- **Frames:** 16-byte aligned. Callee-saved registers are saved only where used, and spills go to `sp`-relative slots
  reachable by `c.lwsp`/`c.swsp`.

### 4.6 Traps

Every check branches to an out-of-line stub at the end of the function, which loads the trap code into `t6` and jumps
to the runtime's trap entry. The trap entry `longjmp`s to the export trampoline, which returns the code to the host.
Integer division needs explicit checks because RISC-V's `div` does not trap: divisor zero traps, and `INT_MIN / -1`
traps for `div_s`. `rem_s` of `INT_MIN` by −1 returns 0 on RISC-V, as Wasm requires. Hardware exceptions (an access
fault, an illegal instruction) mean a compiler bug, not a Wasm trap; on the board they end in ESP-IDF's panic handler.

### 4.7 Selection, scheduling, layout, encoding

- **Selection** uses `tk.lower`, as on x86-64. RISC-V branches compare two registers, so a Wasm comparison feeding
  `br_if` becomes one branch. Comparisons used as values become `slt`/`sltu`/`xori`. `select` becomes a branch-free
  sequence or a short branch, chosen by cost (a misprediction costs 3.66 cycles). Constants use `lui`/`addi` and
  `c.li`. Wasm's `i32.add` of a constant feeding a memory access folds into the access's immediate (section 4.2).
- **Scheduling.** A list scheduler within blocks, before register allocation, uses the cycle model's latencies: load-use
  and mul-use 1 cycle, and division as measured. The pipeline is in order, so a stall that the scheduler does not hide
  is a lost cycle.
- **Layout.** Pettis–Hansen chain placement with static frequencies, as gb-riscv32 and Typed do. Hot loops are kept
  free of taken branches except the back edge, because the 16-entry BTB is small. Cold code (trap stubs, slow bounds
  paths, the checked copies of versioned loops) goes to the end of the image. Loop heads are aligned where the cycle
  model's fetch-alignment rule says it pays (GBRV-003 §5.7).
- **Encoding.** `packages/rv32` (section 3) with RVC and relaxation; output is a code image (section 5).
- **Hardware loops** (`SOC_CPU_HAS_HWLOOP`) remove the back-edge branch of an inner loop whose trip count is known at
  entry. IDF 5.4.2 records a hardware bug in their state tracking (`SOC_CPU_HAS_HWLOOP_STATE_BUG`), and the toolchain's
  `-march` does not enable them. They are a phase R4 experiment, measured on the board before use.

## 5. The code image and the P4 runtime

The image extends GBRV-006's format (magic, version, ABI hash, code for a fixed `link_base` in the executable PSRAM
alias, relocations for runtime and helper symbols, CRC32) with a Wasm module's metadata. It has:

- the memory's minimum and maximum;
- data segments;
- tables and element segments;
- globals with their initial values;
- the start function;
- exports, with their signatures and code offsets;
- imports, with their signatures.

One format serves both producers, node on the host and later QuickJS on the P4.

The runtime is C in the firmware and implements CTK-006's runtime ABI document. It provides:

- **Instantiation:** reserve memory, copy the data segments, fill the tables, run the start function.
- **Export trampolines and the trap entry.**
- **Host imports:** printing, time from `mcycle`, and the spectest module.
- **The helper table:** the libgcc soft-float and 64-bit routines, and ROM `memcpy`/`memset` for `memory.copy`/`fill`.

A firmware app gives the host console commands:

- `wasm load <file>` loads an image, from the SD card (GBRV-010's FAT driver) or over the serial link;
- `wasm call <export> <args>` invokes an export;
- `wasm bench <name> <n> <runs>` times an export with `mcycle`.

The host side is a node driver in `apps/wasm/bench` that compiles, uploads, runs and collects the results into the same
results files as phase 0. Board use follows gb-riscv32's rules:

- take the lease (`tools/board-lock.sh acquire <role>`) for at most about 30 minutes, and release it after;
- flash our own firmware at the start of each session;
- flash the app only, with the partition table kept identical;
- never `--force` a chip-revision mismatch;
- use the console at `/dev/serial/by-id/usb-1a86_USB_Single_Serial_5B61091051-if00`.

## 6. Testing and measurement, from fastest to most real

1. **The IR interpreter after each legalization pass** runs the whole spec suite in seconds. It checks i64 splitting,
   f64 calls (the helpers get an `eval` that calls an exact JavaScript soft-float or the existing f64 semantics), float
   fixups and bounds checks.
2. **The RV32 emulator on the host** is a third engine of the spec runner. Each module is compiled to an image and run
   in `packages/rv32`'s emulator, with the runtime's services as emulator hooks. The emulator is Typed's
   `rv32-interp.ts`, plus RVC decoding from the cycle model's `rvc.js`. The whole suite runs here: it checks selection,
   register allocation, encoding and the ABI.
3. **The cycle model on the host** runs the benchmarks' images and predicts P4 cycles, attributed by event class:
   stalls, mispredictions, cache misses, helper calls. It is the fast loop for R4's optimizations. It is calibrated to
   2 % rms, but it is 8-29 % too fast when L2 misses are many (GBRV-003 §13.5), so final numbers come from the board.
4. **The board** runs every benchmark and a representative part of the spec suite, at least one script per instruction
   family plus all trap and linking scripts. If uploading thousands of small images proves fast enough over SD, it runs
   the whole suite.

## 7. Benchmarks on the P4

Phase 0's sizes target 0.3-1 s natively on a desktop core, and some working sets (sieve 8 MiB, jacobi2d 4 MiB) are far
beyond the P4's 256 KB L2. On the board those measure PSRAM bandwidth, not the compiler. Each benchmark therefore gets P4
parameters in the bench configuration, chosen in R0:

- an `n` for about 1 s natively on the P4;
- working sets that fit in L2 by default, plus one deliberately PSRAM-bound variant (sieve) to keep memory behaviour in
  the set.

The C sources stay the same. Checksums are compared across native, WAMR, wasm3 and ours, as on x86-64.

## 8. Phases

| Phase | Work | Done when |
|---|---|---|
| R0 | Facts and baselines. Probe the ISA on the chip: run Zba/Zbb/Zcb/Zicond and hardware-loop instructions under an illegal-instruction handler, and record what exists. Native P4 builds of the benchmarks at P4 sizes. WAMR (interpreter and AOT) and wasm3 built for the P4 and timed. Check the PSRAM MMU mapping for memory growth. | A results table on the board: native, WAMR AOT, WAMR interpreter, wasm3 |
| R1 | Legalization on the IR: bounds checks (shared with x86-64's `ours-checked`), i64 pairs, f64 calls, float fixups, division traps | The spec suite passes on the interpreter after every pass |
| R2 | `packages/rv32` (encoder with RVC and relaxation, emulator, image writer), RV32 selection, register allocation with the shared allocator, frames, layout | The spec suite passes on the RV32 emulator |
| R3 | The P4 runtime, loader and firmware app; the board engines of the spec and benchmark runners | Every benchmark runs on the board with the right checksum; the spec subset passes on the board; first table with our times |
| R4 | RV32 quality: check elimination (static minimum, dominance, loop versioning), scheduling, hot/cold layout, f64 fast paths, hardware loops; each change measured with the cycle model and confirmed on the board | Geometric mean at or below WAMR AOT's on the board |
| R5 (later) | Compilation on the P4 under QuickJS (a fast tier: fewer passes, the same backend); PIE for v128 | Decided after R4 |

R0 needs downloads: WAMR and wasm3 sources, and a `wamrc` binary or an LLVM build to make one. They come from their
upstream repositories, are kept outside the repository, and are treated as untrusted input. This step needs the user's
go-ahead when it starts.

## 9. What CTK-006 owes this ticket

These requirements were written into the phase 2 brief on 2026-12-05, so x86-64 work does not have to be redone:

- Target-independent backend machinery (liveness, an allocator parametric over register classes and constraints given as
  data, parallel-copy sequentialization, critical-edge splitting, layout, frames) kept apart from x86-64 specifics.
- Bounds checks as an IR-level legalization op with an `eval`, used by `ours-checked` on x86-64.
- Every legalization keeps the IR executable and is checked by the spec suite on the interpreter.
- The runtime ABI written down as a reference doc.
- A compiler core free of node-only APIs (it produces strings or bytes), so that R5 can run it under QuickJS.

## 10. Risks and open questions

- **The ISA.** The P4 may implement more than ESP-IDF's `-march` enables (B extensions, Zcb, Zicond). R0's probe
  answers this. Each extension found is a selection option, gated by a target flag.
- **Soft-float NaN behaviour.** Whether libgcc's routines satisfy Wasm's NaN rules in every case. The emulator run of
  `f64*.json` and `float_*.json` answers it, and wrappers fix the cases that fail.
- **WAMR AOT on the P4.** WAMR's component lists the P4, but an AOT module for `RISCV32_ILP32F` running on it is
  unverified. If it does not run, the competitor becomes WAMR's fast interpreter plus the native ratio, and the goal is
  restated as a ratio to native.
- **Memory placement.** Linear memory in PSRAM behind L2 costs 8.2 cycles per L1 miss when the working set fits in L2,
  close to HP SRAM's 9.0, so internal SRAM is not a large win. Reserving the maximum against mapping pages on growth is
  decided in R0.
- **The spec suite on the board** may be too slow to upload whole; the host emulator carries the full suite in that
  case (section 6).
- **The cycle model's L2 inaccuracy** (8-29 % too fast with many L2 misses) means R4 confirms every model-guided
  decision on the board.
- **Code size.** The 16 KB I-cache and the 164-cycle PSRAM miss make code size a speed concern. Inlining (phase 3)
  must be bounded by the RV32 cost model, not by x86-64's.

## 11. References

- CTK-006 design: `ttmp/2026/12/05/CTK-006--…/design-doc/01-design-a-wasm-compiler-on-the-toolkit-x86-64-first.md`;
  phase 0's wazero reference doc `reference/01-how-wazero-s-amd64-code-differs-from-native.md`.
- GBRV-003 (cycle model): `/home/manuel/code/wesen/2026-12-04--gb-riscv32/ttmp/2026/12/04/GBRV-003--…/design-doc/01-design-a-calibrated-p4-cycle-model-for-rv32-code-intern-guide.md`,
  code in `/home/manuel/code/wesen/2026-12-04--gb-riscv32/costmodel/`.
- GBRV-006 (encoder, code images, loader): `/home/manuel/code/wesen/2026-12-04--gb-riscv32/ttmp/2026/12/04/GBRV-006--…/design-doc/01-design.md`;
  code in `/home/manuel/code/wesen/go-go-golems/gb-riscv32/compiler/rv32/` and `firmware/main/image.c`.
- Typed's RV32 backend: `apps/typed/src/backend/` on branch `ctk-005/typed` (PR #4).
- ESP-IDF 5.4.2: `tools/cmake/toolchain-esp32p4.cmake`, `components/soc/esp32p4/include/soc/soc_caps.h`,
  `components/riscv/include/riscv/csr_hwlp.h`.
- WAMR as an ESP-IDF component: https://components.espressif.com/components/espressif/wasm-micro-runtime ; WAMR build
  targets: https://github.com/bytecodealliance/wasm-micro-runtime/blob/main/doc/build_wamr.md
