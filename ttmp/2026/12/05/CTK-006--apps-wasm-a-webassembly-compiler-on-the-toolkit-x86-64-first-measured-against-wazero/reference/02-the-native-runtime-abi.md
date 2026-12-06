---
Title: The native runtime ABI
Ticket: CTK-006
Status: active
Topics:
    - compiler
    - typescript
    - wasm
DocType: reference
Intent: long-term
Owners: []
RelatedFiles:
    - Path: apps/wasm/src/backend/abi.ts
      Note: the context layout, function object, table and trap codes (TypeScript side)
    - Path: apps/wasm/src/native/runtime.h
      Note: the same structures and the descriptor (C side)
    - Path: apps/wasm/src/native/runtime.c
      Note: the runtime library libctkwasm.so
    - Path: apps/wasm/src/backend/x64/module.ts
      Note: emits the descriptor, the array entries and the SysV entries
ExternalSources: []
Summary: "How compiled Wasm code, the runtime library and hosts meet: context layout, function objects, tables, memory, traps, calling conventions, entries and the module descriptor."
LastUpdated: 2026-12-05T22:03:23.164605946-05:00
WhatFor: "Writing a backend (x86-64 now, RV32 next), a host, or changing the runtime."
WhenToUse: "Before changing abi.ts, runtime.h or module.ts; when porting the runtime to another target."
---

# The native runtime ABI

## Goal

This is the contract between three parties: code compiled by `apps/wasm`'s backend, the runtime library
`libctkwasm.so` (`apps/wasm/src/native/runtime.c`), and a host that loads compiled modules (the spec host
`native/host.c`, the benchmark driver). It is written down so that a second backend (RV32, ticket CTK-007) keeps the
same objects and only changes what is target-specific. The TypeScript side is `src/backend/abi.ts`; the C side is
`src/native/runtime.h`. Both carry `ABI_VERSION` (now 1); the runtime refuses a module with another version.

## Context

A compiled module is a shared object (x86-64: assembled from GNU as text and linked with `cc -shared` against
`libctkwasm.so`). **One loaded object is one instance**: its instance state lives in a static data object of the
module, the *context* (symbol `__ctkw_ctx`, in `.bss`), which compiled code addresses PC-relatively. To instantiate
a module twice, load a copy of the file. The runtime is a separate shared library so that one signal handler and one
table of canonical signature ids serve every module in the process.

## Quick Reference

### The context (every slot 8 bytes)

| offset | field | meaning |
|---|---|---|
| 0 | `membase` | base of linear memory 0 (x86-64 keeps a copy in r15) |
| 8 | `memsize` | memory 0's size in bytes; the runtime updates it in every context that shares the memory |
| 16 | `memory` | `ctkw_memory*` |
| 24 | `instance` | `ctkw_instance*` (0 until instantiated; set means "already instantiated") |
| 64 | import funcs | one `ctkw_func*` per imported function |
| … | tables | one `ctkw_table*` per table (imported first) |
| … | globals | per global: the value (defined; 8 bytes, i32/f32 in the low half) or a pointer to it (imported) |
| … | type ids | per type of the module: its canonical id (process-wide, from `ctkw_type_id`) |
| … | function objects | one 48-byte `ctkw_func` per defined function |

`Layout` in `abi.ts` computes the offsets; the descriptor carries them (`off_import_funcs` … `off_funcobjs`).

### The function object `ctkw_func` (48 bytes)

| offset | field |
|---|---|
| 0 | `code`: entry with the internal calling convention |
| 8 | `membase`: what the memory-base register must hold while it runs |
| 16 | `typeid`: canonical type id |
| 24 | `array`: `void (*)(uint64_t *slots)`, or 0 (exported and start functions have one) |
| 32 | `inst`: `ctkw_instance*`, 0 for a host function |
| 40 | `type`: `const ctkw_type*` |

Import slots, table elements (funcref) and `ref.func` values are `ctkw_func*`; null is 0. An externref is the host's
value + 1 (0 is null).

### Tables `ctkw_table`

`elems` (u64*, offset 0), `size` (u32, offset 8), `max` (u32, offset 12), then runtime-private fields. Compiled
code reads `elems` and `size` for `call_indirect`; everything else goes through runtime calls.

### Memory

8 GiB of address space per memory, reserved `PROT_NONE` with `MAP_NORESERVE`; the current size is read-write and
`memory.grow` is an `mprotect`. An i32 address plus a u32 offset plus the access width stays below 8 GiB, so the
default build has no bounds checks: an access out of bounds faults inside the reservation. The checked build
(`--checked`, the `mem.check` legalization) compares `addr + offset + width` with `memsize` before each access.

### Trap codes

| code | message |
|---|---|
| 1 | unreachable |
| 2 | integer divide by zero |
| 3 | integer overflow |
| 4 | invalid conversion to integer |
| 5 | out of bounds memory access |
| 6 | undefined element |
| 7 | uninitialized element |
| 8 | indirect call type mismatch |
| 9 | call stack exhausted |
| 10 | out of bounds table access |

Compiled code calls `ctkw_trap(code)` (SysV, from a per-function stub that aligns the stack). The runtime's signal
handler (SIGSEGV, SIGBUS, SIGFPE, on an alternate stack) turns a fault into a trap when a call is active: a fault
address inside a memory reservation with the PC in module text is 5, a fault within 1 MiB of the stack pointer is 9,
SIGFPE in module text is 2. Either way the runtime `siglongjmp`s to the `ctkw_call` that entered compiled code; with
no active call, a trap prints and aborts.

### Calling conventions (x86-64)

- **Internal** (every compiled function, and `ctkw_func.code`): SysV x86-64 register assignment (integer arguments
  in rdi, rsi, rdx, rcx, r8, r9; floats in xmm0–7; the rest on the stack, 8 bytes each), results in rax or xmm0; the
  callee-saved registers of SysV (rbx, rbp, r12–r15); **r15 holds the callee's memory base** on entry and is
  preserved. A function with more than one result takes a hidden first integer argument: a pointer to 8-byte result
  slots, which it fills. i32 values are kept zero-extended in 64-bit registers.
- Calls to imported functions and `call_indirect` go through the `ctkw_func`: load r15 from `membase`, call `code`,
  then reload the caller's r15 from its context. `call_indirect` checks the index against the table size (6), the
  element against null (7) and the type id (8) before the call.
- **Array entry** `void entry(uint64_t *slots)`: arguments from slots 0…n−1, results back into slots 0…m−1. Hosts
  call through `ctkw_call(f, slots)`, which sets up the trap handler.
- **SysV entries** (option `cExports`): an exported function with a C-identifier name, register arguments and at most
  one result gets a global symbol of its name callable from C (it zero-extends i32 arguments and sets r15).
- **Init entry** (option `initSymbol`, e.g. `bench_init`): `int name(void)` instantiates the module with no imports.

### The module descriptor `ctkw_module_desc`

A global data symbol in the module, every field 8 bytes (see `runtime.h` `ctkw_module` for the exact order):
ABI version, context size and address; types (param and result type codes); imports (module and field names
length-prefixed, kind, type or limits); defined functions (code addresses, type indices, array entries); tables
(element type, limits); memory (min, max; max `UINT64_MAX` when absent); globals (type, mutability, constant
initializer); exports (name, kind, index); element and data segments (mode, table or memory, offset expression,
items or bytes); the start function (−1 if none); a features word (bit 0: Wasm 2.0 instantiation, segments applied
in order with traps; else Wasm 1.0, every segment checked before any is written); the context offsets; the text
range of the module (for the signal handler); import counts per kind; the module's name.

A constant expression is a pair (op, value): op 0x41 i32.const, 0x42 i64.const, 0x43 f32.const (bits), 0x44
f64.const (bits), 0xd0 ref.null, 0xd2 ref.func (function index), 0x23 global.get (global index).

### Runtime calls from compiled code (SysV; first argument the context's address)

`ctkw_memory_grow/fill/copy/init`, `ctkw_data_drop`, `ctkw_table_get/set/size/grow/fill/copy/init`,
`ctkw_elem_drop`, `ctkw_trap`. They check their bounds themselves and trap with the spec's messages.

### Host API

`ctkw_instantiate(desc, imports, &inst, err, errlen)` (imports in the descriptor's import order, as `{kind, ptr}`;
returns 0, `CTKW_LINK_ERROR`, `CTKW_TRAPPED` or `CTKW_ERROR`), `ctkw_export`, `ctkw_call`, `ctkw_trap_message`,
`ctkw_type_id`, `ctkw_memory_new`, `ctkw_table_new`, `ctkw_init_standalone`.

## Usage Examples

```sh
cd apps/wasm
npm run wasm -- asm module.wasm -o module.s           # the assembler text
npm run spec:native -- v1 fac                          # compile, link and run a spec script natively
npm run bench:build                                    # the benchmarks, with bench_run/bench_init entries
```

Host side, in C: `dlopen` the `.so`, `dlsym(h, "ctkw_module_desc")`, resolve imports, `ctkw_instantiate`, then
`ctkw_export(inst, "name", 4, &ex)` and `ctkw_call(ex.ptr, slots)` (see `native/host.c`).

## What a second target reuses

Everything above except: the register assignment of the internal convention (and which register holds the memory
base), the array and SysV entries (emitted per target by its module emitter), and the signal handler's reading of
the PC and stack pointer from `ucontext_t`. The context layout, function object, table, trap codes, descriptor,
runtime calls and host API are target-independent. RV32's linear memory cannot use a guard region of 8 GiB; it uses
the `mem.check` legalization, which the checked x86-64 build exercises on every spec module.

## Related

- Design: `design-doc/01-design-a-wasm-compiler-on-the-toolkit-x86-64-first.md`, section 4.
- Diary: `log/03-diary-x86-64-backend.md`.
