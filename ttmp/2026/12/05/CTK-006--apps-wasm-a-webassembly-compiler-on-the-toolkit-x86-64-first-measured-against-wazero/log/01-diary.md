---
Title: Diary
Ticket: CTK-006
Status: active
Topics:
    - compiler
    - typescript
    - wasm
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-05T20:25:03.287762252-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

The diary of CTK-006, a WebAssembly compiler on the toolkit (`apps/wasm`), x86-64 first. Steps are in chronological
order. Helper agents keep their own diaries in this folder (`02-…`, `03-…`).

## Step 1: The request, the environment, and the design

The user asked how to build a Wasm compiler competitive with wazero, first for RV32, then said to start with an x86-64
backend and to optimize the speed of the result before compile time. x86-64 makes the comparison direct: wazero's
optimizing compiler targets amd64, so the same `.wasm` files can run on wazero and on ours, on this machine. This step
surveyed what is installed, found every baseline and the spec tests available offline, and wrote the design.

### Prompt Context
**User prompts (verbatim), in order:**
1. "I want to build a competitive with wazero WASM to riscv32 compiler, using our toolkit. How?"
2. "can we add a x86-64 backend then first, maybe for the wasm compiler. i don't care about compile time so much at
   first but about the speed of the result"

**Assistant interpretation:** Build `apps/wasm` in the compiler-toolkit monorepo: a Wasm front end and optimizer on
the toolkit, an x86-64 backend first, measured against wazero on the same modules; RV32 after.
**Inferred user intent:** A compiler whose output is as fast as a production Wasm compiler's, proving the toolkit on a
standard input language, before targeting the P4.
**Commit (code):** see the commit of this step.

### What I did
- Answered the first prompt with a plan (RV32 needs i64 legalization, software f64 on the P4's F-only FPU, explicit
  bounds checks; wazero only targets 64-bit hosts, so "competitive" there means ratios to native and to WAMR/wasm3).
- Surveyed the machine:
  - `go version go1.25.5 linux/amd64`; `~/go/pkg/mod/github.com/tetratelabs/wazero@v1.9.0` present; its
    `internal/engine` has `interpreter` and `wazevo`.
  - `clang 18.1.3` lists the `wasm32` target; `clang --target=wasm32 … -o fib.wasm fib.c` failed:
    `clang: error: unable to execute command: Executable "wasm-ld-18" doesn't exist!`. `lld-18` and `wabt` are not
    installed (apt candidates exist).
  - rustup's linker works instead: `clang --target=wasm32 -O2 -nostdlib -c -o fib.o fib.c` then
    `~/.rustup/toolchains/1.90.0-x86_64-unknown-linux-gnu/lib/rustlib/x86_64-unknown-linux-gnu/bin/rust-lld -flavor
    wasm --no-entry --export-all -o fib.wasm fib.o` → a 508-byte module starting `00 61 73 6d 01 00 00 00`.
  - A Go harness on wazero (`NewRuntimeConfigCompiler`, compile, instantiate, then time `fib(35)`), built with
    `GOFLAGS=-mod=mod GOPROXY=off`: `9227465 33.013898ms`. Its first run failed with `package probe: C source files not
    allowed when not using cgo or SWIG: fib.c` (the C file was in the same directory); a separate directory fixed it.
  - The spec suite, converted by wazero's maintainers, is in the module cache:
    `internal/integration_test/spectest/v1/testdata` (3,103 files) and `v2/testdata` (148 `.json` scripts).
    `integration_test/libsodium/testdata` is empty (fetched separately upstream); `bench/testdata` has one `case.wasm`.
  - CPU: `11th Gen Intel(R) Core(TM) i7-1165G7 @ 2.80GHz`, 8 threads, `avx2`, `avx512f`. Also present: `perf`, `nasm`,
    `as`, `tinygo`, `rustc` with `wasm32-unknown-unknown`. Not present: `wasmtime`, `wasmer`, `hyperfine`, `zig`.
- Created branch `ctk-006/wasm` from `origin/main` (`77ed3c7`), this ticket, the design doc
  (`design-doc/01-design-a-wasm-compiler-on-the-toolkit-x86-64-first.md`) and this diary.

### Why
- x86-64 first: the comparison with wazero is direct, the host has guard-page memory (no bounds checks), and i64/f64
  are native, so the first measurements are about the code generator, not about legalization.
- GNU assembler output first: compile time is not a goal yet, and an assembler does not change the code's speed.

### What worked
- Every baseline and the spec suite are available without installing anything.

### What didn't work
- See the two failures above (`wasm-ld-18` missing; C file in the Go package directory).

### What I learned
- wazero v1.9.0's compiler mode is the optimizing compiler (`wazevo`); there is no older compiler to confuse it with.

### What was tricky to build
- N/A.

### What warrants a second pair of eyes
- Whether wazero uses explicit bounds checks on amd64 decides how much of a speed difference is the memory design
  rather than the code generator (design section 7).

### What should be done in the future
- Phase 0 (benchmarks and baselines) and phase 1 (front end, IR, spec tests on the interpreter), in parallel.

### Code review instructions
- Read the design doc first.

### Technical details
- Probe files: the session scratch directory `wasmprobe/` (not kept).
