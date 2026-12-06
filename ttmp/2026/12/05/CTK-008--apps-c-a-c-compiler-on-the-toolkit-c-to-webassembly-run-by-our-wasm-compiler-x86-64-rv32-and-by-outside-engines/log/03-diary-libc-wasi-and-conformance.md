---
Title: 'Diary: libc, WASI and conformance'
Ticket: CTK-008
Status: active
Topics:
    - compiler
    - c
    - wasm
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-06T01:26:34.134268459-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: libc, WASI and conformance

Phase C2 of ctk-c (apps/c): a C library compiled by ctk-c, multi-file programs, WASI preview1 commands, three
engines (apps/wasm's interpreter, apps/wasm's x86-64 backend, wazero), c-testsuite and the gcc torture tests.
Entries are in chronological order (oldest first), like the other diaries of this ticket.

## Step 1: Reading in, and the plan for C2

I read the coordinator's diary (Steps 1–2), C1's diary (Steps 1–6, the hand-off in Step 6), the design doc, apps/c's
README and sources (`index.ts`, `host.ts`, `cli.ts`, `codegen.ts` module generation and calls, `sema.ts` declarations
and builtins, `tast.ts`), the ticket's scripts 01–06, and in apps/wasm `index.ts`, `runtime.ts`, `native/build.ts`,
`native/runtime.{c,h}`, `native/host.c`, the backend's ABI (`backend/abi.ts`) and how an imported function is called
(`calli` in `backend/x64/emit.ts`). From that, the plan below.

### Prompt Context
**User prompt (verbatim):** "oince all  of this is done, implement a C compiler to the best of your abilitiesm as a separate branch.ticket/etc... stretch goal"
and then: "ik'm going to sleep and was looking for something for you to do wuntil tomorrow  moniing, so do a good job"
**Assistant interpretation:** (relayed by the coordinator's brief for phase C2) give ctk-c a C library written in C and
compiled by ctk-c, link several translation units, make `main` programs WASI preview1 commands, run them on three
engines, and measure ctk-c on c-testsuite and the gcc torture tests, fixing wrong code first.
**Inferred user intent:** a C compiler that runs real, hosted C programs, with its conformance measured and its
failures explained, ready to review in the morning.
**Commit (code):** N/A (reading and planning)

### What I did
- Worktree `/home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/c`, branch `ctk-008/c` at e1eb711, clean.
- Checked the tools: clang 18.1.3, go 1.25.5, rust-lld under `~/.rustup/toolchains/*/`, wazero v1.9.0 in the Go
  module cache (`~/go/pkg/mod/github.com/tetratelabs/wazero@v1.9.0`); no wasmtime, wasmer or wasm-ld.

### Why
- N/A

### What worked
- N/A

### What didn't work
- N/A

### What I learned
- Codegen works on one `TUnit`: `ModuleGen.reach()` walks from the exported functions, so only reachable functions and
  globals are generated; data layout needs only sema's output (sizes, initializers, strings). So linking can happen
  after sema and before codegen, and dead libc functions fall out of the existing reachability walk for free.
- A call uses the callee symbol's own type (`e.sym.type`), not the call site's, when the callee is known: once the
  symbols of several units are unified, a call through an unprototyped `int f();` in one unit gets the definition's
  signature from another.
- The x86-64 backend calls an imported function through its `ctkw_func.code` with the SysV convention (i32 in edi,
  esi, …; f64 in xmm0…), r15 set from `ctkw_func.membase`. So a WASI host in C is a set of plain C functions with
  `int32_t` parameters, which read linear memory through the memory's base (fixed: the runtime reserves 8 GiB and
  grows with `mprotect`).
- Compound literals in a function keep their frame slot in `sym.cg` (`if (!s.cg) …` in `lvalue_`): fine for one
  compile, stale if a typed unit is reused by a second compile (it must be reset per compile if units are cached).

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- N/A

### What should be done in the future
- The plan, in order:
  1. **Linking after sema.** `compileProgram([{path, text}…])`: preprocess, parse and analyze each unit separately;
     unify external symbols by name (one canonical `Sym` per name: the definition, or the first declaration);
     duplicate definitions are errors, tentative definitions merge (as `-fcommon`), `static` stays per unit; then one
     codegen over all units, keyed by canonical symbols. The libc's analyzed units are cached in memory (per process)
     so a corpus run analyzes the libc once.
  2. **The libc** in `apps/c/libc/` (headers in `libc/include`, sources in `libc/src`), compiled by ctk-c and linked
     unless `-nostdlib`; WASI calls declared with `import_module("wasi_snapshot_preview1")`.
  3. **WASI**: `_start` in the libc's crt calls `main(argc, argv)` then `exit`; hosts: `src/wasi.ts` (interpreter),
     `native/` (C, for the x86-64 backend), `tools/wazero-run/` (Go).
  4. **Corpora**: c-testsuite on three engines, then the gcc torture tests; fix wrong code first.

### Code review instructions
- N/A

### Technical details
- N/A

## Step 2: A linker after sema, the C library in C, WASI on the interpreter

ctk-c now links several translation units and a C library written in C. Each unit goes through the front end on its
own; `link.ts` unifies external symbols by name, and codegen generates the whole program through the canonical
symbols. The library (`apps/c/libc`, 13 headers and 11 sources) covers string, ctype, stdlib, malloc, stdio, printf,
strtod, math, errno and time. A program with `main` becomes a WASI command: `crt1.c`'s `_start` calls `main` and
`exit`. The first hosted program (printf of ints, floats and a malloc'd string, with argv) ran correctly on the first
try; a math sample printed the same as glibc.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Goals 1–3 of the brief: the library, multi-file programs, WASI.
**Inferred user intent:** ctk-c compiles ordinary hosted C programs, not just freestanding code.
**Commit (code):** ebf3a09 — "ctk-c: a linker after sema, a C library in C (libc/), WASI commands, a WASI host for the interpreter"

### What I did
- `src/link.ts`: groups external symbols by name across units; the canonical symbol is a fresh copy of the
  definition (or of the first declaration) with the attributes of all declarations merged. Rules: two definitions
  are an error unless one is in a library unit (a user definition overrides it, like an archive member that is not
  pulled in); tentative definitions merge (largest wins, as `-fcommon`); a function and a variable of one name, or
  two prototypes with different wasm signatures, are errors (`main` excepted).
- `codegen.ts`: `ModuleGen` takes a `Program`; its symbol maps are `SymMap`/`SymSet` (a `Map`/`Set` that keys by
  canonical symbol), so the rest of codegen is unchanged. Calls use the canonical callee's type, and tolerate a
  definition in another unit that takes more parameters (padded with zeros), fewer (extra arguments evaluated for
  effect) or returns differently (dropped or zero): that is what `_start` calling `int main(void)` needs.
  `__heap_base`/`__data_end` are linker-defined (addresses after the data and after the stack). Options
  `exportMain` and `allowUndefined` (hosted: undefined functions are errors unless they have `import_module`).
- `index.ts`: `compileProgram(files, opts)`; `opts.libc` is the library's sources (the node side reads them,
  `resolve.ts libcSources()`); analyzed library units are cached per process by path, text and defines. `crt1.c`
  is linked only when a user unit defines `main`. `compile()` is `compileProgram` of one file (freestanding unless
  `libc` is given), so every existing caller is unchanged.
- `sema.ts`/`codegen.ts`: `__builtin_wasm_memory_size(0)` and `__builtin_wasm_memory_grow(0, n)` (clang's names, so
  the library compiles with clang too).
- `src/wasi.ts`: a WASI preview1 host for the interpreter (args, environ, fd_write, fd_read, fd_close, fd_seek,
  fd_fdstat_get, proc_exit, clock_time_get, random_get, sched_yield) and `runWasi(bytes, opts)`.
- CLI: several input files, `-nostdlib`, hosted by default; `--run` runs WASI programs (arguments after `--`, stdin
  from a pipe or file only).
- The library, highlights:
  - `printf.c`: one formatter with a callback sink. A double is m·2^e, so its exact decimal expansion is m·2^e or
    m·5^-e with -e decimals; computed in base 10^9 limbs (at most 767 digits), rounded with ties to even. %a is
    exact from the bits. Output is streamed, so `%.1000f` needs no big buffer.
  - `strtod.c`: decimal X = L/R with big integers (base 2^32, 210 limbs); a first candidate from the top 64 bits
    of L and R, then exact comparisons of X with the halfway points to the neighbours (L·2^a vs h·R·2^b), moving
    one unit at a time; hex floats rounded directly. strtof uses the same code with a float format (no double
    rounding).
  - `malloc.c`: boundary tags (prev_size, size|CINUSE|PINUSE), 160 segregated lists, first fit, splitting,
    coalescing on free, a top chunk grown with memory.grow; realloc in place when the next chunk is free or the
    top; aligned_alloc; `__ctk_heap_check()` walks the heap and the lists for tests.
  - `stdlib.c`: glibc's TYPE_3 `rand` (Park–Miller seeding, 310 discarded), so programs print glibc's numbers;
    a stable merge sort for qsort (heapsort when there is no memory for the scratch).
  - `math.c`: double-double cores for exp, log, pow; Cody–Waite reduction with a 4-part π/2 for sin/cos; Taylor
    coefficients written as `1.0 / n!` (folded by the compiler); split constants computed exactly with Python's
    `decimal` (ln 2 by its series, π by Machin's formula), not recalled from memory.
  - `setjmp.h` is an `#error`: wasm (MVP + 2.0) cannot unwind its own stack.

### Why
- Linking after sema, not at the wasm level: data layout needs only sema's output, and codegen's existing
  reachability walk then drops every library function a program does not call, with no relocations.

### What worked
- `ctk-c hello.c --run -- you` printed `hello, you! argc=2`, the int/float lines and `heap 4`, exit 3.
- `m1.c` (sin, cos, exp, log, pow(10,2), pow(2,0.5), atan2, fmod, strtod, %a) printed exactly what gcc+glibc print.
- apps/c's 52 tests still pass. A hosted compile of hello.c takes about 0.4 s and gives a 9.9 KB module.

### What didn't work
- The first version of the call-result check in `call()` broke `abi.c --goto-all`:
  `Error [ValidationError]: type mismatch (in function 14)`. A logged run showed
  `MISMATCH twice i32 null ptr struct`: a struct-returning call used as an address has a pointer `e.type`. The check
  now compares the call site's declared result (`e.ft.ret`) with the definition's, and skips struct results.
- math.c, first compile: `math.c:307:3: error: expected ')' before ';'` — a miscounted parenthesis in a nested
  Horner expression. All polynomials are now coefficient tables evaluated by one `poly()` helper.

### What I learned
- A struct-returning call's TExpr can carry a pointer type where its address is used.

### What was tricky to build
- Keeping analyzed units immutable so they can be cached: the canonical symbols are copies, and codegen's maps
  canonicalize on every access instead of rewriting `sym` fields in the trees.

### What warrants a second pair of eyes
- The override rule (a user definition silently replaces the library's) differs from a real archive when the
  library object that defines the symbol is pulled in for another symbol; here the user always wins.
- `exp_core`/`log_dd` error analysis is in the comments; the accuracy table in math.c's header is still to be
  measured on random arguments.

### What should be done in the future
- The native and wazero engines, tests in apps/c/test, then the corpora.

### Code review instructions
- `src/link.ts`, then `codegen.ts` (`SymMap`, `LINKER_SYMS`, `call()`), `index.ts compileProgram`.
- `libc/src/printf.c` (`exact_digits`, `round_digits`, `fmt_float`), `strtod.c` (`nearest`), `malloc.c`.

### Technical details
- Split constants: LN2_HI = 0x1.62e42fee00000p-1, LN2_LO = 0x1.a39ef35793c76p-33; π/2 in four 33-bit parts
  0x1.921fb54400000p+0, 0x1.0b4611a600000p-34, 0x1.3198a2e000000p-69, 0x1.b839a252049c1p-104.
