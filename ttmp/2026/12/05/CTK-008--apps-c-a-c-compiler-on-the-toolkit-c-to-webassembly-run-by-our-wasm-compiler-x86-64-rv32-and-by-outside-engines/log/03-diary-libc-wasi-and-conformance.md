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

## Step 3: libc tests against glibc, and four bugs they found

Ten hosted test programs in `apps/c/test/libc/` now run as WASI commands on the interpreter, and their stdout,
stderr and exit code are compared with what gcc + glibc make of the same programs (the expectations are generated
by `scripts/10-libc-expected.ts` and committed, so the suite needs no compiler but ctk-c). The printf table (900
lines of flags, widths, precisions, lengths and doubles in every conversion) matched glibc on the first run except
for one case where glibc departs from C11. Getting the rest to match found four bugs in ctk-c and its library.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Exit criteria 1 and 2: libc tests in apps/c/test with no clang in CI; printf matching
glibc on a table including floats.
**Inferred user intent:** Evidence that the library is right, kept as regression tests.
**Commit (code):** f690534 — "ctk-c: libc tests against glibc; fixes found by them (fmin/fmax, empty table, strtod
ERANGE, large sin/cos)"

### What I did
- Test programs: printf, string (+ctype), stdlib, strtod, malloc, math, stdio (with `stdio.stdin`), exit (with
  `exit.args`: argv, atexit order, exit code 45, stderr), retmain (exit code from main's return, unflushed output),
  bare (`int main(void) { return 7; }`).
- `test/libc-format.ts`: the expected-file format (stdout, `[stderr]` + stderr, `[exit N]`), args and stdin files.
- `test/libc.test.ts`: compileProgram with the library, runWasi.
- `scripts/10-libc-expected.ts`: `gcc -std=c11 -O1 -w … -lm`, run with argv[0] = `prog`, the args and stdin.

### Why
- glibc is the reference the brief names; generating from it once keeps CI free of gcc and clang.

### What worked
- printf: 899 of 900 lines identical to glibc on the first comparison, including `%a`, `%.400f` of the smallest
  denormal, `%.60e` of 0.1, `%f` of DBL_MAX, and ties-to-even at every precision.
- After the fixes below: all 10 libc tests pass, and `npm test` in apps/c passes 62/62 in both modes.

### What didn't work
- `%#.3g` of 999.5: glibc 2.39 prints `1.e+03`, ctk-c `1.00e+03`. C11 7.21.6.1: with `#`, trailing zeros are kept
  and the e-style precision is P − 1 = 2, so `1.00e+03` is right. glibc drops the zeros only when rounding carries
  into a new digit and switches to e-style (`%#.2g` of 99.5 gives `1.e+02`; `%#.3g` of 99.95 gives `100.`,
  correctly). The test skips that one combination, with a comment.
- `string.c` under gcc: `Error: string.c: SIGSEGV`. With `-std=c11`, glibc's headers hide strdup, strtok_r, …; gcc
  then declares them implicitly as returning int, and the pointer is truncated. The test now defines
  `_POSIX_C_SOURCE 200809L`.
- `math.c` under ctk-c: `math.c:57:82: error: unsupported builtin 'min'`. sema turned `__builtin_fmin` into
  `name.slice(11)` = `'min'`; codegen knows `'fmin'`. Fixed (`slice(10)`).
- A program that takes no function's address: `CompileError [ValidationError]: unknown table 0 (in function 19)`.
  `exit` calls the atexit handlers through a pointer, so the module has a `call_indirect` but codegen made a table
  only for functions whose address is taken. `ModuleOut.indirect` now makes emit add an (empty) table. Test:
  `bare.c`.
- First full libc run: the test process ran for minutes. Each program alone (`timeout 100`): malloc
  `exit 124 100.03 s`, printf 26.8 s. A 20M-iteration loop with `-nostdlib` took 54 s: the interpreter runs about
  2M wasm instructions a second, and its i64 values are BigInts (`apps/wasm/src/ir.ts`: `'i64.load': (dv, a) =>
  dv.getBigInt64(a, true)`), so the 64-bit big-number code of printf and strtod is especially slow there. I kept
  the algorithms (they are fine natively) and sized the tests: 80 random bit patterns in printf, 300 strtod round
  trips, 4000 malloc operations with a pattern on every 29th byte. Whole libc suite: about 13 s.
- stdlib against glibc: 23 lines differed: `long` is 64 bits on x86-64 and 32 on wasm32, so strtol's overflow
  points differ. No 32-bit glibc here (`gcc -m32`: `cannot find Scrt1.o`). The test now takes its boundary inputs
  from `LONG_MAX` (S_LMAX, S_LMIN1, …) and prints limit values as names (LMAX, UMAX, -LMIN), so ILP32 and LP64
  print the same.
- strtod: 156 lines differed. (1) The test called `next()` three times in one `sprintf` argument list; the order
  is unspecified (gcc evaluates right to left, ctk-c left to right) — a test bug, fixed. (2) glibc sets ERANGE
  when the result is subnormal (or zero) and inexact, not when it is an exact subnormal (`0x1p-1074`: no ERANGE);
  ctk-c set it only for zero. `nearest()` and `round_bin()` now report inexactness for such results.
- math: sin/cos/tan of 1e10 and sin(1e15) differed from the 5th digit: the Cody–Waite reduction is exact only for
  n < 2^20. Added Payne–Hanek: 1280 bits of 2/π (computed with integer arithmetic: π by Machin's formula to 1700
  bits, agreeing with a Gauss–Legendre computation to 510 decimal places), a 192-bit window times the 53-bit
  significand, quadrant and fraction from the product. sin and cos now match glibc to 17 significant digits for
  1e6 … 1.8e308.
- `pow(-8, 1/3)`: glibc prints `-nan`, ctk-c `nan`; the sign of a NaN is unspecified, so the test prints isnan.

### What I learned
- glibc 2.39's cos(5.319372648326541e+255) is -4.68716592425462e-19; the exact value (Python fractions with π to
  1700 bits) is -4.687165924254627611e-19, which is what ctk-c's libc gives. This argument is the classic hardest
  case for reduction (x mod π/2 ≈ 2^-61 x). It is not in the test.
- `pkill -f "test/libc.test.ts"` killed my own shell (the pattern matched the command line running it): exit 144.

### What was tricky to build
- Making a test print the same on ILP32 and LP64 without losing what it tests: the overflow behaviour at
  LONG_MAX/ULONG_MAX is the interesting part, so the inputs move with the data model and the outputs are named.

### What warrants a second pair of eyes
- `reduce_big` in math.c: the window start `s = max(1, e - 1)` and the fraction bit count `F = s + 191 - e`.
- The `%#g` deviation: my reading of C11 is that glibc is wrong; musl prints `1.00e+03` too, to my knowledge, but I
  did not check musl here.

### What should be done in the future
- Multi-file tests; the native and wazero engines; the corpora.

### Code review instructions
- `apps/c/test/libc/*.c` and `.expected`; regenerate with
  `node --conditions=ctk-source ttmp/…/scripts/10-libc-expected.ts` (needs gcc), check with
  `cd apps/c && node --conditions=ctk-source --stack-size=4000 --test test/libc.test.ts`.

### Technical details
- Interpreter speed, measured once: `loop.c` (20M iterations of `s += i ^ (s >> 3)`) 54.2 s with -nostdlib.

## Step 4: Multi-file tests, and three engines that agree

Multi-file linking got its own tests, and a WASI command from ctk-c now runs on three engines: apps/wasm's
interpreter (src/wasi.ts), apps/wasm's x86-64 backend with a WASI host in C (native/wasi-host.c), and wazero with
its own WASI (tools/wazero-run). All ten libc test programs give glibc's stdout, stderr and exit code on each of
them. A trap is reported the same way everywhere: `wasm trap: MESSAGE` on stderr, exit code 134.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Goals 2 and 4: multi-file programs; stdout, stderr, exit code and args on the
interpreter, natively and under wazero.
**Inferred user intent:** Programs compiled by ctk-c behave identically wherever they run.
**Commit (code):** 4e3311d — "ctk-c: multi-file tests …"; b327fd4 — "ctk-c: the native engine …"; 5d7aaa8 —
"ctk-c: the wazero engine …"

### What I did
- `test/link.test.ts`: three units with externs, a static of the same name in two units, an initialized extern
  pointer; tentative definitions merging (and with an initialized one); a user `rand` overriding the library's;
  `main(void)` and `main(int, char **)`; a freestanding two-unit program; six linker errors with their positions.
- `native/wasi-host.c`: dlopen the module's .so, a `ctkw_func` per WASI function (SysV, the runtime calls it
  directly; the memory base is fixed, so the host reads `inst->memory->base`/`size` and bounds-checks every
  pointer), `ctkw_instantiate`, `ctkw_call(_start)`; proc_exit is `_exit`. `src/native.ts` builds it next to the
  runtime in `apps/c/out/native` (rebuilt when sources change) and runs it. CLI: `--run --engine native`.
- `tools/wazero-run`: go.mod requiring wazero v1.9.0 (go.sum copied from apps/wasm/bench/wazero, the same
  module), `wasi_snapshot_preview1.MustInstantiate`, args/stdio/system clocks, `sys.ExitError` → exit code.
  `npm run build:wazero` builds it offline; `src/wazero.ts` runs it.
- `test/native.test.ts` and `test/wazero.test.ts`: the libc programs on those engines (skipped without x86-64 +
  cc, or without the built runner).

### Why
- Three engines with independent WASI implementations (mine twice, wazero's once) check the library's use of
  WASI as much as the compiler.

### What worked
- The native host ran hello.c correctly on its first build; wazero's build (`GOFLAGS=-mod=mod GOPROXY=off go
  build`) needed nothing from the network.
- `node --test test/native.test.ts test/libc.test.ts`: 22 pass; `test/wazero.test.ts`: 11 pass.

### What didn't work
- Native, malloc.c: `+ 'huge allocated\n'`, `- 'huge NULL\n'`. `malloc(SIZE_MAX / 2)` asks for 2 GiB, which fits
  a wasm32 memory on the native runtime (the interpreter stops at 16384 pages). The test now asks for
  `SIZE_MAX - 64`, which fails on every engine and on glibc.

### What I learned
- The runtime calls host functions with the plain SysV convention, so a WASI function in C is just a C function
  with `uint32_t`/`uint64_t` parameters.

### What was tricky to build
- Nothing much; deciding a common trap outcome (134, like SIGABRT) so the corpus runners compare engines on one
  scale.

### What warrants a second pair of eyes
- `fd_read` in the native host stops at the first short read (a pipe returns what it has); the library's `fill`
  treats 0 bytes as end of file, which is right for read(2).

### What should be done in the future
- The c-testsuite runner on all three engines.

### Code review instructions
- `apps/c/native/wasi-host.c`, `apps/c/src/native.ts`, `apps/c/tools/wazero-run/main.go`, `apps/c/src/wazero.ts`.
- `cd apps/c && npm run build:wazero && node --conditions=ctk-source --stack-size=4000 --test test/*.test.ts`.

### Technical details
- Trap messages differ in wording between engines (wazero adds a stack trace); the runners compare stdout and exit
  codes only.

## Step 5: c-testsuite's first run, its bugs fixed, and a register allocator bug in apps/wasm

I wrote the corpus harness (`scripts/11-corpus.ts`: compile in this process so the library is analyzed once, run
each module on an engine as a child process with a timeout, at most four at a time, waiting for a quiet machine)
and the c-testsuite runner (`scripts/12-c-testsuite.ts`). The first run, on the interpreter only, passed 211 of
220. Four of the nine failures were wrong code or missing features in ctk-c, one was a harness bug, one a missing
library feature; all six are fixed, with regression tests in `test/libc/regress.c`, `files.c` and `scanf.c` that
match glibc. The new scanf then failed to compile natively: apps/wasm's register allocator ran out of registers on
`vscan`. That was a real allocator bug, which I fixed in apps/wasm with its own test (commit 8f0b862).

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Run c-testsuite on the three engines, fix wrong code first, explain every failure.
**Inferred user intent:** A conformance number per engine that can be trusted, and the bugs behind it fixed.
**Commit (code):** 8f0b862 — "apps/wasm regalloc: a jump passing many spilled values no longer runs out of
registers"; 12f446c — "ctk-c: wrong code found by c-testsuite fixed; scanf; an in-memory file system; corpus
harness"

### What I did
- First run: `node --conditions=ctk-source --stack-size=4000 scripts/12-c-testsuite.ts --engines interp`:
  ```
  interp: 211 pass  {"pass":211,"timeout":1,"wrong output":5,"compile error":2,"trap":1}
    00040  timeout:
    00187  wrong output: line 1: got "couldn't read fred.txt", expected "hello"
    00204  wrong output: line 66: got "ABCDEFGHI  GHI DEFGHI ABCDEFGHI ", expected "ABCDEFGHI ABCDEFGHI ABCDEFGHI ABCDEFGHI ABCDEFGHI ABCDEFGHI"
    00206  wrong output: line 4: got "abort = 333", expected "abort = 222"
    00207  compile error: …/00207.c:6:12: error: variable length arrays are not supporte[d]
    00213  compile error: …/00213.c:21:6: error: a label inside a statement expression i[s not supported]
    00218  trap: wasm trap: unreachable
    00219  wrong output: line 3: got "1", expected "20"
    00220  wrong output: line 1: got "0068 0065 006C 006C 006F 0024 0024 00E4 00BD 00A0 …
  ```
- 00204 (wrong code, two bugs): `va_arg` of a struct whose size is not a multiple of 4 advanced the pointer by the
  exact size, but the caller pads every slot to 4; and `va_arg(ap, struct S).x` loaded a pointer. Sema takes a
  member of an rvalue struct by rewriting the base to `*(&base)` with the base's type changed to a pointer to the
  struct; codegen read `e.type` of the va_arg node as the argument type, so it fetched 4 bytes as a pointer. The
  va_arg node now carries the named type in its own field (`of`), and the slot size is rounded up to 4.
- 00218 (wrong code, two bugs): an enum without negative constants is `unsigned int` in GCC and clang, so a
  bit-field of that enum type zero-extends; ctk-c made it `int`. And a non-void function that falls off its end
  trapped (`unreachable`); C11 6.9.1p12 makes that undefined only if the caller uses the value, and this test does
  not, so it now returns 0.
- 00206 (missing): `#pragma push_macro("X")` / `pop_macro("X")` in the preprocessor.
- 00187 (missing library): fopen. WASI from ctk-c's hosts has no directories, so `fopen`, `freopen`, `remove`,
  `rename`, `tmpfile`, `tmpnam` work on an in-memory file system in the library (files live until the program
  exits), with `fseek`/`ftell` on them.
- 00220 (harness): the harness read sources as latin1, so UTF-8 string literals were encoded twice. It reads UTF-8
  now.
- scanf: the whole family (string and stream sources, d i u o x X p a e f g c s [set] n %%, `*`, widths, all length
  modifiers), in `libc/src/scanf.c`. Tests `test/libc/scanf.c` (+ `.stdin`) and `files.c`, expected output from
  gcc + glibc (script 10).
- Not fixed, explained: 00207 uses a VLA, 00213 a label inside a statement expression (both reported as
  unsupported by ctk-c); 00219 is `_Generic` on qualified types (ctk-c's types carry no qualifiers, so `const int`
  selects `int`); 00040 (eight queens, recursive) is slower than 120 s on the interpreter.
- The allocator bug. `node --test test/*.test.ts` in apps/c after the library work: `ℹ pass 97`, `ℹ fail 3`;
  native files.c and scanf.c both failed:
  ```
  Error: vscan: no register left for a value that cannot be spilled (%1520)
      at Round.assignColors (…/apps/wasm/src/backend/common/regalloc.ts:623:36)
  ```
  A temporary debug print in `assignColors` (removed again) showed the value was a reload used by a `jump` with 18
  arguments. In `vscan` the loop's back edge passes 18 values to the loop header; the allocator spills some of
  them, and a spilled value used by an instruction is reloaded right before it. With all of them reloaded before
  one jump, the reloads (which may not spill again) needed 18+ registers at the same point.
- Reproducer `apps/wasm/test/regalloc-edges.test.ts`: 24 values updated in a loop, then a call (which clobbers the
  caller-saved registers so the new values are spilled), the back edge passing all 24. Before the fix:
  `Error: f0: no register left for a value that cannot be spilled (%318)`.
- Fix in `regalloc.ts` (`spillNode`): when a spilled value is passed by a single-target jump to a parameter, that
  parameter is spilled too (an existing mechanism, `spillParam`: each edge stores its argument into the
  parameter's slot through a reload that lives only up to that store, and uses of the parameter reload from the
  slot). A spilled parameter whose only remaining uses pass it to itself (a loop leaving it unchanged) is removed,
  with its argument, from every edge into its block; otherwise the next round sees it live again and its
  self-arguments need registers at the jump (this was the second failure, `%1825`, after the first half of the
  fix). `paramSpillable` refuses a parameter that a multi-target terminator passes different arguments, which
  spillParam cannot store per edge.

### Why
- The brief allows apps/wasm source changes only for real bugs with a test; failing to allocate a valid function is
  one, and working around it in the library would leave it for the next large C function.

### What worked
- After the fix: `node … ra.ts test/libc/scanf.c` → `backend ok`, same for files.c.
- apps/wasm `npm test` (tsc, then all tests plain and with `TK_CHECKS=1`): `ℹ pass 140`, `ℹ fail 0` both times.
- apps/c `node --conditions=ctk-source --stack-size=4000 --test test/*.test.ts`: `ℹ pass 100`, `ℹ fail 0`.

### What didn't work
- My first reproducer (call at the top of the loop) passed before the fix: the values the call crosses were the
  loop parameters themselves, which the old code already handled by spilling parameters. Moving the call after the
  updates made it fail as vscan did.
- The first half of the fix alone gave a new failure on vscan, `(%1825)`, a reload used by a jump and a parameter
  store: the spilled parameter stayed on the edge as a self-argument. Removing such parameters fixed it.

### What I learned
- In this allocator, uses of a reload are NO_SPILL; any rewrite that concentrates reloads at one instruction can
  make a function uncolorable however many slots there are.

### What was tricky to build
- Removing a parameter means rewriting every edge into its block (`setEdge` with the argument filtered out), and
  only when nothing but those self-edges uses it.

### What warrants a second pair of eyes
- `apps/wasm/src/backend/common/regalloc.ts`, `spillNode` and the end of `spillParam`: the parameter-removal path
  changes the IR shape the emitter sees (fewer params); the spec tests and the 140 apps/wasm tests pass in both
  builds, but an rv32 path uses the same allocator (its tests are in the same suite and pass).

### What should be done in the future
- Re-run c-testsuite on all three engines (next step).

### Code review instructions
- `git show 8f0b862` (allocator + test), `git show 12f446c` (ctk-c fixes, scanf, files, harness).
- `cd apps/wasm && node --conditions=ctk-source --test test/regalloc-edges.test.ts`.

### Technical details
- The va_arg slot rule is ctk-c's own: every variadic argument occupies a multiple of 4 bytes, and a struct is
  copied into the buffer by value. clang's wasm32 ABI passes a variadic struct (not empty, not single-element)
  through a pointer instead, so the two differ there; it matters only when a variadic function compiled by one
  receives structs from a caller compiled by the other (not the case for the library's printf/scanf).

## Step 6: c-testsuite on the three engines

After the fixes of Step 5, all 220 single-exec programs of c-testsuite ran on the interpreter, natively and under
wazero (`scripts/12-c-testsuite.ts`, four jobs, after waiting for a quiet machine). The three engines agree on
every program that finishes; the only difference is one program the interpreter is too slow for.

### Evidence and commits
- Command: `node --conditions=ctk-source --stack-size=4000 scripts/12-c-testsuite.ts --work $SCRATCH/cts` (code at
  12f446c + 8f0b862). Output:
  ```
  interp: 216 pass  {"pass":216,"timeout":1,"compile error":2,"wrong output":1}
    00040  timeout:
    00207  compile error: …/00207.c:6:12: error: variable length arrays are not supporte[d]
    00213  compile error: …/00213.c:21:6: error: a label inside a statement expression i[s not supported]
    00219  wrong output: line 3: got "1", expected "20"
  native: 217 pass  {"pass":217,"compile error":2,"wrong output":1}   (00207, 00213, 00219 as above)
  wazero: 217 pass  {"pass":217,"compile error":2,"wrong output":1}   (00207, 00213, 00219 as above)
  ```

### Noteworthy decisions or failures
- Every failure is explained and none is wrong code:
  - 00207: a VLA. ctk-c defines `__STDC_NO_VLA__` (VLAs are optional in C11).
  - 00213: a label inside a statement expression (a GNU extension), rejected with a message.
  - 00219: `_Generic(ptr, int *: 1, int * const: 2, default: 20)` with `const int * const ptr`: the controlling
    type is `const int *`, which matches neither association, so 20; ctk-c's types carry no qualifiers, so `int *`
    matches. Not fixed: qualifiers on pointee types would touch every type comparison in sema.
  - 00040 (interpreter only): eight queens by brute force; native and wazero pass it, the interpreter needs more
    than the 120 s timeout.

### Remaining requirements and next action
- gcc torture (script 13), then the clang differential, math accuracy, README and design doc.
