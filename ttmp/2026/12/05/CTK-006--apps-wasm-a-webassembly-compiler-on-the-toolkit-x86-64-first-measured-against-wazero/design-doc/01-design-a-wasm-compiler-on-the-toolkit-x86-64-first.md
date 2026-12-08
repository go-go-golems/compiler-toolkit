---
Title: 'Design: a Wasm compiler on the toolkit, x86-64 first'
Ticket: CTK-006
Status: active
Topics:
    - compiler
    - typescript
    - wasm
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-05T20:25:03.222730877-05:00
WhatFor: ""
WhenToUse: ""
---

# Design: a Wasm compiler on the toolkit, x86-64 first

## 1. Goal and how it is measured

`apps/wasm` compiles WebAssembly modules to native code with `@go-go-golems/compiler-toolkit`. The first target is
x86-64 on Linux, the second RV32 on the ESP32-P4. The user's priority, verbatim: "i don't care about compile time so
much at first but about the speed of the result".

The speed of the result is measured against two references on the same machine (an i7-1165G7, 8 threads, AVX2 and
AVX-512), on the same `.wasm` files:

- **wazero v1.9.0's optimizing compiler** (`wazevo`, its default engine in compiler mode). This is the competitor. Its
  time excludes compilation and instantiation: the harness times calls of an exported function on an instantiated
  module, as a runtime's user experiences them after loading.
- **Native code**: the benchmark's C source compiled by clang 18 `-O2` for x86-64. This is the upper bound, and every
  result is reported as a ratio to it.

The goal of the first milestone is a geometric-mean time at or below wazero's over the benchmark set, with every spec
test passing. Compile time is recorded but not optimized until later.

## 2. What exists and what this design reuses

| Need | Source |
|---|---|
| Correctness | The WebAssembly spec test suite, already converted to JSON and `.wasm` by wazero's maintainers: `$(go env GOMODCACHE)/github.com/tetratelabs/wazero@v1.9.0/internal/integration_test/spectest/{v1,v2}/testdata` (v1: 3,103 files; v2: 148 scripts). Apache-2.0; read in place, not copied. |
| Benchmarks | Freestanding C compiled with `clang --target=wasm32 -O2 -nostdlib -c`, linked with rustup's `rust-lld -flavor wasm --no-entry --export-all` (no system `wasm-ld` is installed; this pair works, checked on 2026-12-05). Rust (`wasm32-unknown-unknown`) and TinyGo are installed for programs that are not C. |
| The competitor | A Go harness on `github.com/tetratelabs/wazero v1.9.0`, built offline (`GOFLAGS=-mod=mod GOPROXY=off`) from the module cache. |
| Compiler parts | The toolkit (IRs, `tk.frag.edges`, passes, rules, analyses, `tk.lower`, stage graph); the passes of gb-riscv32's HIR (gvn, licm, cfg, promote, inline) and of the Typed port (sccp, ranges, strength reduction, linear scan), as designs to follow. |

## 3. Architecture

```mermaid
flowchart LR
  bin[".wasm"] --> dec["decode + validate"]
  dec --> ssa["wasm IR (SSA, block params)\n every op has eval"]
  ssa --> opt["optimizer\nfold, dce, gvn, licm, sccp,\ninline, rules"]
  opt --> sel["selection: tk.lower\nto the x64 machine IR"]
  sel --> ra["register allocation\n(fixed regs, tied operands)"]
  ra --> fin["layout, frames,\nthreading"]
  fin --> asm[".s (GNU as)"]
  asm --> link["cc: + runtime.c\n→ native module"]
  style ssa fill:#e8f0ff
  style link fill:#fff2d8
```

### 3.1 Front end

- **Decoding and validation.** A binary reader for all sections, and the validation algorithm of the spec (an
  operand-type stack and a control stack). Invalid modules are refused with the spec test's expected message class.
- **Translation to SSA.** Wasm's structured control (`block`, `loop`, `if`, `br`, `br_if`, `br_table`, `return`)
  becomes blocks with parameters (`tk.frag.edges`), as wazero and Cranelift do. Locals become SSA values during
  translation with Braun et al.'s algorithm ("Simple and Efficient Construction of SSA Form", 2013): a local read in a
  block with several predecessors becomes a block parameter, and trivial parameters are removed.
- **The IR.** One IR, `wasm`, with typed values (i32, i64, f32, f64; v128 later). Each op has an `eval` with exact
  Wasm semantics (wrapping integer arithmetic, trapping division and truncation, IEEE float with Wasm's NaN and ±0 rules
  for `min`/`max`/`nearest`). The IR at every stage is therefore runnable: the spec suite runs on the IR before any
  machine code exists, and every pass is tested by running the module before and after it.
- **Scope.** Wasm 1.0, plus what toolchains emit by default from 2.0: sign-extension ops, non-trapping float-to-int,
  multi-value, bulk memory, and reference types as far as tables need them. SIMD (v128) comes later. Threads and
  exceptions are out of scope.

### 3.2 Middle end

The passes that make the most difference for compiled C, in the order they are expected to pay: inlining of small
functions, constant folding and SCCP, GVN/CSE, LICM, dead code and dead block elimination, strength reduction, and
peephole rules (`tk.rules`). Loads are not moved across stores or calls; a later alias analysis can relax that.

### 3.3 The x86-64 backend

- **Machine IR.** A `tk.ir` with `tk.frag.machine`, ops close to instructions, on virtual registers of two classes
  (general purpose, XMM).
- **Selection** with `tk.lower` and tiles:
  - Addressing modes. A Wasm access `i32.load offset=k (x)` becomes `mov eax, [r_mem + r_x + k]`. `r_mem` is the
    linear memory's base, pinned in a callee-saved register. `r_x` holds the address zero-extended: writing a 32-bit
    register zero-extends it.
  - `cmp`/`test` fused with `jcc`. `setcc` + `movzx` where a comparison is a value, `cmov` for `select`.
  - `lea` for three-operand add, add-of-shift and add-of-constant; `imul` with an immediate.
  - Shifts by `cl`, division through `rax`/`rdx` with the trap checks Wasm requires.
  - SSE2/SSE4.1 for f32/f64: `roundss`/`roundsd` for `floor`/`ceil`/`trunc`/`nearest`; explicit sequences for Wasm
    `min`/`max` (NaN and ±0) and for the trapping float-to-int conversions.
- **Register allocation.** Linear scan with live-range splitting at blocks. It handles constraints that RV32 does not
  have: two-address instructions (the destination tied to the first operand), fixed registers (`rax`/`rdx`, `cl`),
  and clobbers at calls. Copy coalescing first. Block parameters become parallel copies on edges; critical edges are
  split where a copy needs a place.
- **Calling convention.** Inside the module, a custom convention: arguments in registers, the memory base pinned.
  Exported functions get a SysV trampoline. Imports go through a table of host function pointers.
- **Layout and clean-up.** Blocks ordered so that the heavy edges fall through, with static frequencies from loop
  depth. Branches inverted to remove a jump, and jump threading.
- **Output.** GNU assembler text (`.s`), assembled and linked by the system `cc`. Compile time is not a goal yet, and an
  assembler does not change the code. An encoder of our own comes with the RV32 backend, which needs one anyway.

### 3.4 Runtime and memory

A small C runtime (`runtime.c`) instantiates a compiled module, as follows.

- **Linear memory.** It reserves 8 GiB of address space with `mmap(PROT_NONE)` and makes the current size accessible.
  An i32 address plus an u32 offset is always below 8 GiB, so an out-of-bounds access faults instead of reaching
  other memory, and **compiled code needs no bounds checks**. `memory.grow` changes the protection of more pages.
- **Traps.** A `SIGSEGV`/`SIGFPE` handler turns a fault inside compiled code into a Wasm trap. Explicit traps
  (`unreachable`, failed `call_indirect` signature checks, conversions out of range) jump to a trap stub with a code.
  The runtime returns to the caller with `sigsetjmp`/`siglongjmp`.
- **Globals, tables, data and element segments, start function,** and host imports: the spec test harness's
  `spectest` module, and a minimal WASI subset for benchmarks that print.

The guard region is the x86-64 design. The P4 has no MMU that can do this, so the RV32 backend will need explicit
checks and the range analysis to remove them (section 7).

## 4. Testing

- **Spec tests**, three ways. The IR interpreter (each op's `eval`) runs every assertion first. Natively compiled code
  runs them second, through a test runner built with the runtime. Each optimizer pass also runs them on its output,
  through the interpreter.
- **Benchmarks are differential.** Each benchmark function returns a checksum, which must equal native's and wazero's.
- **Passes** are tested by running modules before and after each pass, in the IR interpreter.

## 5. Benchmarks

The set should exercise what decides a Wasm compiler's speed: calls, integer loops, memory access patterns, 64-bit
integers, floating point and branches. All benchmarks are freestanding C, with the C source kept in the repository,
each compiled three ways: native, to wasm for wazero, and to wasm for ours. Planned:

- calls: fib;
- memory traffic: sieve;
- f64 and memory: matrix multiply;
- f64 with sqrt: nbody, mandelbrot;
- array permutation: fannkuch;
- i32 bit operations: sha256, chacha20, crc32;
- branches and memory: quicksort;
- i64 multiply and shift: xorshift64*;
- a stencil: jacobi-2d;
- a bump allocator with pointer chasing: binary-trees.

Times are medians of repeated runs, with the number of repetitions recorded. Results are a table per benchmark:
native, wazero (compiler), wazero (interpreter, as a sanity reference), ours, and the ratios.

## 6. Phases and exit criteria

| Phase | Work | Done when |
|---|---|---|
| 0 | Benchmarks (C sources, build script), the wazero harness, the native harness | A results table for native and wazero, reproducible by one command |
| 1 | Decoder, validator, SSA translation, the `wasm` IR with `eval`, the spec test runner on the IR | The v1 spec suite passes on the IR interpreter; v2 scripts within scope pass |
| 2 | x86-64 backend without optimization, runtime, native spec runner | The spec suite passes natively; every benchmark runs and its checksum is right; first table with our times |
| 3 | Optimizer and backend quality, measured after each change with `perf` | Geometric mean at or below wazero's |
| 4 | RV32: legalization (i64 pairs, soft f64), explicit bounds checks, C extension, the P4 runtime | The spec suite on the RV32 emulator and on the P4 |

Phases 0 and 1 are independent and run in parallel. Phase 2 needs phase 1's IR.

## 7. Open questions

- Whether wazero's compiler keeps explicit bounds checks on amd64 or uses a guard region is to be read from its source
  (`internal/engine/wazevo/backend/isa/amd64`). It decides how much of the expected advantage is the memory design
  rather than the code generator, and the results table should say which.
- How much of the backend becomes toolkit code. Candidates: a register allocator with constraints, block layout,
  critical-edge splitting, liveness as a standard analysis, a bit-vector lattice for dataflow.
- On-device compilation for the P4 (the compiler running under QuickJS) is not decided; phase 4 assumes compilation on
  the host.
