---
Title: The RV32 runtime ABI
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
    - Path: apps/wasm/src/backend/rv32/abi.ts
      Note: the layouts and symbols this document describes
    - Path: apps/wasm/src/backend/rv32/emu.ts
      Note: the emulator runtime, the reference implementation of the runtime side
    - Path: apps/wasm/src/backend/rv32/emit.ts
      Note: the code sequences (frames, bounds checks, calls through function objects, traps)
    - Path: apps/wasm/src/backend/rv32/module.ts
      Note: the image metadata (ImageMeta)
    - Path: apps/wasm/tools/rv32-helpers.ts
      Note: the helper library build
ExternalSources: []
Summary: "The contract between RV32 code images of apps/wasm and a runtime (the emulator runtime now, the P4 firmware in R3): pinned registers, the context, function objects, tables, calling conventions, bounds checks, traps, the image and its metadata, helper routines; every difference from the x86-64 native ABI."
LastUpdated: 2026-12-05T23:21:42.883114494-05:00
WhatFor: ""
WhenToUse: ""
---

# The RV32 runtime ABI

## Goal

What a runtime must do to load and run an RV32 code image made by `apps/wasm/src/backend/rv32/compile.ts`, and what
compiled code assumes of it. The emulator runtime (`backend/rv32/emu.ts`) implements this today and passes the whole
spec suite; the P4 firmware runtime of R3 implements the same contract in C. Where the x86-64 backend's ABI (CTK-006
`reference/02-the-native-runtime-abi.md`) differs, this document says so.

## Context

The RV32 ABI keeps the x86-64 ABI's objects (a context per instance, function objects, tables, the trap codes, the
runtime calls) and shrinks every pointer and slot to 4 bytes. Two things are new: the P4 has no MMU-backed guard
region, so every access is bounds-checked in code, and three registers are pinned to the instance instead of one.

## Quick Reference

### Registers

| register | holds | who keeps it |
|---|---|---|
| s9 (x25) | the context's address | compiled code: set from the function object at every call through one, restored after from the image's own `__ctkw_ctx` |
| s10 (x26) | `memlimit` = memsize − 7 (0 when memsize < 8) | reloaded from the context after every call through a function object and after `memory.grow` |
| s11 (x27) | `membase` | as s10 |
| t5, t6 (x30, x31) | scratch of compiled code (never allocated); trap entry arguments | — |
| ft11 | FP scratch (never allocated) | — |
| a0–a7, t0–t4, s0–s8, fa0–fa7, ft0–ft10, fs0–fs11 | allocatable | ilp32f: s0–s8 and fs0–fs11 callee-saved |

t1 is clobbered by the `tail` sequence of the trap stubs (which do not return). The x86-64 ABI pins one register
(r15 = membase) and reads everything else through the context.

### The context (every slot 4 bytes)

| offset | field | meaning |
|---|---|---|
| 0 | `membase` | base of linear memory 0 (s11) |
| 4 | `memsize` | memory 0's size in bytes; the runtime updates it in every context that shares the memory |
| 8 | `memlimit` | memsize − 7, or 0 (s10); **new**: the limit of the one-compare bounds check |
| 12 | `memory` | the runtime's memory object (opaque) |
| 16 | `instance` | the runtime's instance (opaque; 0 until instantiated) |
| 20 | `stackLimit` | **new**: the lowest sp a frame may reach; below it, trap 9 |
| 32 | import funcs | one function object address per imported function |
| … | tables | one table address per table (imported first) |
| … | globals | defined: the value (4 bytes; i64/f64 8 bytes, low word first; v128 16 bytes, word 0 first); imported: the address of the value |
| … | type ids | per type of the module: its canonical id (runtime-wide) |
| … | function objects | one 24-byte object per defined function |

`layout32` in `abi.ts` computes the offsets; the image metadata carries them (`ctx.importFuncs` … `ctx.funcObjs`).
x86-64: 8-byte slots, header of 64 bytes, no `memlimit` or `stackLimit` (the guard region and a signal handler do
that work).

### Function objects (24 bytes)

| offset | field |
|---|---|
| 0 | `code`: entry with the internal calling convention |
| 4 | `ctx`: the context the code runs with (x86-64 stores `membase` here; RV32 needs the whole context for s9) |
| 8 | `typeid` |
| 12 | `array`: an entry for hosts, or 0 |
| 16 | `instance`: 0 for a host function |
| 20 | `type`: the runtime's type descriptor (opaque) |

A host function's object has `ctx` = a context with no memory (membase 0, memsize 0) and a valid `stackLimit`.
Funcref values and table elements are function object addresses; an externref is the host's value + 1; null is 0.

### Tables

`elems` (u32*, offset 0), `size` (u32, 4), `max` (u32, 8; 0xffffffff when absent); 16 bytes. Compiled code reads
`elems` and `size` for `call_indirect`; everything else goes through runtime calls.

### Memory and bounds checks

Every load and store is checked (the `mem.check` legalization always runs, before the RV32 legalization, so a 64-bit
access is checked as 8 bytes before it becomes a pair of words). For an access at index `i` + offset `k`:

- `k = 0`: `bgeu i, s10, slow` (in bounds whenever i < memsize − 7, for any width up to 8);
- `0 < k ≤ 2047` and `k ≤ declared minimum − 8`: `addi t6, s10, -k; bgeu i, t6, slow`;
- otherwise, or on the slow path (out of line): the exact test `memsize ≥ K` and `i ≤ memsize − K` with K = k +
  width (`lw t6, memsize(s9)`), else trap 5. A constant address inside the declared minimum needs no check.

The address is `s11 + i + k`. A runtime may move a memory when it grows; it must then update `membase`, `memsize`
and `memlimit` in every context that uses the memory (compiled code reloads s10/s11 after `memory.grow` and after
every call through a function object, never across a call to a helper). x86-64: no checks by default (8 GiB
reservations), checks only in its `--checked` build.

### Memory growth: the choice

`memory.grow` is a runtime call (`__ctkw_memory_grow`), not an inline service. **Compiled code reloads s10 and s11
from the context after it, and after every call through a function object; s9-s11 are global registers, not
callee-saved**, so a grow deep inside a chain of direct calls leaves the new values in s10/s11 for every caller of the
instance when it returns. A grow by another instance that shares the memory (or by a host function) updates the
contexts, and the caller picks the values up when the call through the function object returns. Nothing else changes
the memory's size, so no other call needs a reload (helpers and the other runtime calls preserve s9-s11).

This works for both runtimes: the emulator runtime may move a memory when it grows (it updates `membase` in every
context), and the P4 runtime (`apps/wasm/p4/firmware/main/wasmrt.c`, R3) maps 64 KiB PSRAM pages on demand into a
fixed-base slot of one reserved MMU window, so a grow inside the slot changes only `memsize`/`memlimit`. A memory
that outgrows its slot (a `(memory 1)` without a maximum grown by 306 pages, as `call.wast` does) is moved to a new
slot: the same physical pages mapped at the new address, `membase` updated in every context. So the s11 reload is
needed on the P4 too; R4 could drop it only with slots as large as the declared maximum (a fixed-base flag in the
ABI hash) and a window that holds them.

### Calling conventions

- **Internal** (every compiled function and `code`): the legal values of the parameters in order (i64 and f64 as two
  words, low word first; f32 in F registers; i32, funcref, externref in X registers), assigned to a0–a7 / fa0–fa7 by
  class, then to stack words at sp + 4k on entry. Results the same way: registers by class, then stack words at the
  caller's sp + 4k (the caller reserves max(argument words, result words) of outgoing area). x86-64 instead passes a
  hidden pointer to 8-byte result slots for several results. ra is the return address; s0–s8, fs0–fs11 and sp are
  preserved; s9–s11 are the caller's to restore.
- **Calls through a function object** (imports, `call_indirect`): `t6` = the object; `lw t5, code(t6); lw s9,
  ctx(t6); lw s11, membase(s9); lw s10, memlimit(s9); jalr t5`, then `lui/addi s9, %hi/%lo(__ctkw_ctx)` and reload
  s11, s10. `call_indirect` first checks the index against the table size (trap 6, index in t5), the element against
  0 (trap 7, index in t5) and the type id against the context's id of the expected type (trap 8).
- **Direct calls** between functions of one image: `call fN` (auipc + jalr, relaxed to `jal` within range).
- **Runtime calls** (`__ctkw_memory_grow/fill/copy/init`, `__ctkw_data_drop`, `__ctkw_table_get/set/size/grow/fill/
  copy/init`, `__ctkw_elem_drop`): ilp32f, the context's address in a0, the operands after it as i32 words; they
  check bounds themselves and trap with the spec's messages (through the trap entry, never returning).
- **Helper routines** (`src/rv32/helpers.ts`): ilp32f, as libgcc and libm define them.

### v128 (CTK-009 S3)

SIMD code is legalized to scalar code (`src/rv32/v128.ts`, the first stage of RV32 legalization); a v128 value is four
i32 words, **word k = bytes 4k … 4k+3 of the value, little-endian** (word 0 first). At every boundary it is those four
words:

- **Internal calling convention**: four consecutive i32 places, word 0 first, assigned like four i32 parameters or
  results (X registers a0–a7 while they last, then 4-byte stack words; no alignment, so a v128 may straddle a7 and the
  stack). An f32x4 or f64x2 goes in X registers too: the vector's class is X, whatever its lanes.
- **Globals**: a defined v128 global is 16 bytes of the context, word 0 at the lowest address; an imported one is its
  address (as every imported global). Compiled code reads and writes the four words (`global.get_v128`,
  `global.set_v128`).
- **Image metadata**: a v128.const constant expression is `[0xfd0c, value]` (0xfd0c: the prefix and the sub-opcode of
  v128.const), value the 128 bits as an unsigned decimal integer, byte 0 the lowest.
- **Memory**: one bounds check of the whole access width (16 for v128.load/store) before the word accesses, which use
  the same address register at offset, offset + 4, …; a store that runs past the end traps before writing a byte.
  The fast check for K = offset + 16 is the existing K > 8 form.
- **Hosts**: the emulator runtime passes a v128 as one 128-bit integer, byte 0 the lowest, i.e. word k = bits
  32k … 32k+31.
- The ABI version stays 1: nothing that existed changes (the images of modules without v128 are byte-identical).
  The P4 firmware's runtime (`p4/firmware/main/wasmrt.c`) does not know the v128 type yet.

The details and what PIE (S4) can rely on: CTK-009 `reference/01-simd-in-the-ir.md`, section "RV32 (S3)".

### Frames and the stack check

Frame from sp up: outgoing words, saved ra (if the function calls) and used callee-saved registers, spill slots;
padded to 16 bytes. A function that calls, or whose frame exceeds 1 KiB (`STACK_RESERVE`), checks the new sp against
`stackLimit` in its prologue (`lw t6, stackLimit(s9); addi sp, sp, -F; bltu sp, t6, trap9`). The runtime must leave
at least `STACK_RESERVE` plus the helpers' needs below `stackLimit` (the emulator runtime leaves 8 KiB). x86-64
detects overflow with the guard page and its signal handler.

### Traps

| code | message |
|---|---|
| 1 | unreachable |
| 2 | integer divide by zero |
| 3 | integer overflow |
| 4 | invalid conversion to integer |
| 5 | out of bounds memory access |
| 6 | undefined element (followed by the index from t5) |
| 7 | uninitialized element (followed by the index from t5) |
| 8 | indirect call type mismatch |
| 9 | call stack exhausted |
| 10 | out of bounds table access |

Compiled code jumps to a per-function stub `li t6, code; tail __ctkw_trap`: the trap entry receives the code in t6
(and an element index in t5) with sp and ra as at the trapping point. It does not return; the runtime unwinds to the
host call that entered compiled code (the emulator runtime stops the machine and drops the emulator's frames; the
firmware will `longjmp`). Division by zero, overflow and invalid conversions are explicit checks in the code (RV32
does not trap on them); no trap comes from a fault. x86-64 passes the code in a SysV argument and also turns faults
into traps.

### The image

A `packages/rv32` code image (`imageOf`): code linked at 0x42000000 and relocatable (flag RELOCATABLE: calls and
`lla` are PC-relative, every absolute word, such as a jump table's entries, is a relocation the loader applies; on
the P4 the loader places it in PSRAM and runs it from the executable alias after a cache sync), relocations by symbol, the ABI
hash `abiHash(['ctk-wasm-rv32', 'abi 1', 'ilp32f', 's9 ctx, s10 memlimit, s11 membase'])`, and metadata: UTF-8 JSON
`ImageMeta` (`module.ts`): ABI version, `v2` (Wasm 2.0 instantiation: segments in order, traps; else 1.0: every
segment checked first), the context's size and offsets, types, imports (module, name, kind, type or limits or global
type), functions (type, symbol `f<index>` for defined ones), tables, memory limits and whether imported, globals with
constant expressions `[op, value]` (op as in the x86-64 descriptor, 0xfd0c for v128.const; the value a decimal string), exports, element
segments (mode, table, offset, items as constant expressions), data segments (mode, offset, bytes in base64), the
start function. The x86-64 backend writes an assembly file with a binary descriptor instead.

The loader binds: `__ctkw_ctx` → the instance's context (one image per instance; a second instance of the same
module loads the image again), `__ctkw_trap` and the `__ctkw_*` runtime functions → the runtime, every helper name →
the helper library.

### Instruction set

RV32IMFC with Zicsr and Zifencei, nothing else: the P4's HP core has no Zba, Zbb, Zbs, Zicond or Zfa (R0's probe),
so clz/ctz/popcnt are libgcc calls (the legalization's default, no `zbb`) and rotates are shift sequences. Zcb, Zcmp
(`cm.push`/`cm.pop`/`cm.popret`) and the Espressif hardware loops exist on the chip and are R4 material.

### Helper library

`tools/rv32-helpers.ts` links the 37 helpers with ESP-IDF 5.4.2's gcc 14.2 against its libgcc (`rv32imafc_zicsr_
zifencei/ilp32f`; 64-bit division, bit counts, the whole soft-fp double set) and newlib's libm (`sqrt`, `floor`,
`ceil`, `trunc`, `nearbyint`): every helper exists there. newlib's `sqrt` wrapper calls `__errno`; the firmware's libc
has it, the emulator's library defines it over a static int. 16,972 bytes of code and rodata, 4 of bss.

## Usage Examples

```ts
import { compileRv32Image } from './backend/rv32/compile.ts';
import { EmuRuntime } from './backend/rv32/emu.ts';

const { image } = compileRv32Image(wasmBytes);
const rt = new EmuRuntime();                       // HOST_LAYOUT; P4_LAYOUT mirrors the board for the cycle model
const inst = rt.instantiate(image, (module, name) => (module === 'spectest' ? rt.spectest().get(name) : undefined));
const f = inst.exports.get('add');
if (f?.kind === 'func') console.log(rt.call(f.value, [2n, 3n]));   // values as bits: [5n]
```

`npm run spec:rv32-emu` runs the spec suite this way; `scripts/60-rv32-disasm.ts` prints the code of a module.

## Related

- CTK-006 `reference/02-the-native-runtime-abi.md`: the x86-64 ABI this one is derived from.
- `reference/01-rv32-legalization-every-expansion.md`: the IR the backend selects from, and the helper table.
- `log/05-diary-rv32-backend.md`: how the backend was built and validated.
