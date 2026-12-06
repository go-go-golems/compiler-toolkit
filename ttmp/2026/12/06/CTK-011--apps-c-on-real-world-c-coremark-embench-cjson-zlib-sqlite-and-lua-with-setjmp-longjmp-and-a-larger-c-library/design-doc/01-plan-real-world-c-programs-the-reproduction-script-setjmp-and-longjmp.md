---
Title: 'Plan: real-world C programs, the reproduction script, setjmp and longjmp'
Ticket: CTK-011
Status: active
Topics:
    - compiler
    - c
    - webassembly
    - rv32
    - esp32-p4
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: 'How ctk-c is taken from its own test programs to real projects: a project ladder up to Lua and SQLite, one script that reproduces everything from the download on, a sandboxed file system for the WASI hosts, setjmp/longjmp by unwinding through returns, and the C library grown as the projects need it.'
LastUpdated: 2026-12-06T10:32:01.968151755-05:00
WhatFor: The plan and the decisions for CTK-011, for the agents that do the work and for review.
WhenToUse: Before working on CTK-011, or when a real-world project fails in a way the plan did not foresee.
---

# Plan: real-world C programs, the reproduction script, setjmp and longjmp

## Executive summary

ctk-c (apps/c) compiles C11 to WebAssembly. It has been checked on test programs written for compilers: its own
programs, c-testsuite (217 of 220) and GCC's torture tests (1,455 of 1,644). None of them is a real project: none has
dozens of files, a configuration header, a test suite of its own, or a dependence on the C library beyond printf and
malloc. CTK-011 takes ctk-c through real projects of increasing size, each with an oracle that does not need to trust
the project, until Lua 5.4 passes its own test suite on every engine. On the way, ctk-c gains what the projects need:
library functions and headers, a file system in the WASI hosts, and setjmp/longjmp.

The user asked for it in these words (2026-12-06): "Ok, now I want to test it on real world stuff with like, multiple C
files and stuff", then "create a new docmgr ticket for all that and work your way up to lua. Keep a detailed diary as
you work (see skill). Expand the libc as needed. Add setjmp/longjmp and all the other features needed.", and "make a
script though so the whole thing can be reproduced including downloading thirdparty".

## Where ctk-c starts

- **Several files:** `ctk-c a.c b.c -I DIR -D NAME=V -o prog.wasm` compiles every file and links them with the C library
  into one WASI command (`src/link.ts`). There is no `-c` and no object file, so a project's Makefile cannot drive it.
- **The C library** (`apps/c/libc/`): 13 headers (`assert ctype errno inttypes math setjmp stdio stdlib string strings
  time wchar alloca`) plus the freestanding ones in `apps/c/include/`. There is no `unistd.h`, `sys/*.h`, `fcntl.h`,
  `signal.h` or `locale.h`.
- **setjmp/longjmp** are refused: `setjmp.h` is an `#error`, as WebAssembly 1.0/2.0 cannot unwind its own stack.
- **The WASI hosts** (`src/wasi.ts` for the interpreter and the RV32 emulator, `native/wasi-host.c` for the x86-64
  backend) give arguments, the environment, fds 0–2, clocks and random bytes. There is no file system: no
  `path_open`, no preopened directory.
- **Refused C features** that real code meets: variable-length arrays, `_Complex`, inline assembly, packed bit-fields
  that cross their storage unit.

## The project ladder

Each rung adds something the previous ones did not need. The versions are pinned with a sha256 in the manifest.

| rung | project | what it brings | oracle |
|---|---|---|---|
| 1 | CoreMark | 6 files, a port layer, `-D` configuration | its own CRCs of the list, matrix and state results ("Correct operation validated") |
| 2 | Embench-IoT | ~20 small programs written for microcontrollers, a shared support layer | each benchmark's `verify_benchmark` |
| 3 | cJSON | a library with its tests (Unity) | the tests' pass/fail lines |
| 4 | zlib | ~15 files, a real configuration header, `example.c` | round trips, adler32/crc32 known values, the reference build's output |
| 5 | SQLite + `speedtest1.c` | ~250,000 lines in one file, a VFS, 64-bit arithmetic everywhere | speedtest1's output against the reference build; SQLite's own `PRAGMA integrity_check` |
| 6 | Lua 5.4 (interpreter and `lua-5.4.x-tests`) | ~30 files, setjmp/longjmp, files, `os` and `io`, locale, time | the test suite's own asserts, `final OK` |
| 7 | chibicc (a C11 compiler, ~9,000 lines) | a compiler as input: deep recursion, many small allocations, `open_memstream`, its own headers; run as `chibicc -cc1` (its driver forks `as` and `ld`) | chibicc built by ctk-c and chibicc built by gcc emit the same assembler text for chibicc's own sources and its `test/*.c`; then the self-compile fixpoint (chibicc compiled by the ctk-c-built chibicc). chibicc assumes a 64-bit host in places (`long` for 64-bit values) and keeps float constants in `long double`, so a difference is traced to its cause before it is blamed on ctk-c |
| 8 | QuickJS (~75,000 lines) | a JavaScript engine: NaN boxing on 32-bit, a full `libm`, its own dtoa, reference counting with a cycle collector, computed goto (`&&label`, or `DIRECT_DISPATCH 0` until ctk-c has it) | `tests/test_*.js` (test_language, test_builtin, test_bigint …) with their asserts; later a test262 subset. Then the toolkit itself (node's type stripping turns it into JavaScript) running on this QuickJS |
| 9 | MicroPython (a port over WASI stdio) | `nlr` via setjmp, a conservative GC that scans the stack for roots, a large `py/` core, a port layer of our own | the `tests/` scripts that ship a `.exp` file (scripts without one need CPython to make the expected output from untrusted test code, which we don't run natively) |
| 10 | zstd and xz (liblzma) | two more data libraries: wide integer code, tables, unaligned access, some intrinsics | round trips; the reference build's compressed bytes; their own test vectors |
| 11 | Tcl 8.6 (or Jim Tcl first) | a third interpreter, and the key to SQLite's own test suite: SQLite's `testfixture` is a Tcl shell | Tcl's test suite; then SQLite's Tcl tests (`veryquick`) instead of speedtest1 alone |
| 12 | doomgeneric (Doom with a minimal platform layer) and the shareware or Freedoom WAD | a real-time program, fixed point, a framebuffer, and something to see: the same build drawn on the PicoCalc's screen through the RV32 backend | a timedemo's frame checksums against the reference build's |
| 13 | TinyCC | a second compiler that emits machine code; ctk-c builds tcc, and tcc then builds the earlier rungs | tcc's test suite; the earlier rungs built by the ctk-c-built tcc pass their own oracles |
| 14 | CPython (its `wasm32-wasi` configuration) | ~500,000 lines, a large C library (wide characters, locale, time, signal stubs), the most demanding interpreter | a subset of `Lib/test` run by the ctk-c-built Python |
| 15 | The fixpoint | ctk-c, running on the QuickJS of rung 8 (as Wasm, natively and on the P4), compiles QuickJS again | the module it produces equals the one ctk-c produces on node, byte for byte. Here identical output is the oracle: the compiler is a deterministic program, and its output is what is checked |

SQLite comes before Lua because it needs no setjmp; setjmp is built in parallel with rungs 1–5.

Rungs 7–9 each test something the earlier rungs don't:
- **chibicc** has an exact oracle. A compiler's output is text, and the same source must give the same assembler text from both builds.
- **QuickJS** opens the self-hosting loop: ctk-c (TypeScript, run as JavaScript) compiling the JavaScript engine that runs ctk-c, on x86-64 and on the P4.
- **MicroPython's** conservative GC finds live objects by scanning memory. On Wasm, a pointer held only in a Wasm local is invisible to that scan, so ctk-c needs a mode that keeps pointers in the shadow stack at calls into the GC. Without it, objects that are still referenced get freed.

### Rungs 10–15

Each project goes further than the one before it, by size or by what it demands of the compiler and the C library:
- **zstd and xz** add two more data libraries, with wide integer code, large tables and unaligned access.
- **Tcl** is a third interpreter. It also opens SQLite's own test suite, whose `testfixture` is a Tcl shell, so
  SQLite is then tested by its Tcl tests rather than by speedtest1 alone.
- **doomgeneric** is a real-time program with a framebuffer; the same build can draw on the PicoCalc's screen.
- **TinyCC** is a second compiler that emits machine code: ctk-c builds tcc, and tcc rebuilds the earlier rungs.
- **CPython** is the largest program and the largest C library demand on the ladder.
- **The fixpoint** compiles QuickJS with ctk-c running on the QuickJS of rung 8. Identical output is the oracle
  here, because the program under test is the compiler and its output is what is checked.

A local-only rung (L), which is not in the reproduction script: gb-riscv32's generated C for each game. ctk-c → Wasm → our RV32 backend → the P4, against the gcc build. The ROMs cannot be downloaded, so this rung never enters the script or git.

## Oracles

The projects on the ladder are vetted releases, pinned by sha256 and downloaded from their official sources. Since
2026-12-06 (the user: "you can build and run it, it's vetted source. that's ok") they may also be built natively, with
gcc or clang and with their own Makefiles, configure scripts and test drivers, and the native builds and test suites
may run. This applies only to the pinned releases of the ladder's projects and test suites. Anything else downloaded
stays untrusted data. Native builds live in their own directories under `_third_party/` (on uu, `~/ctk-uu/`), never
in the repository, and nothing is installed system-wide. Three kinds of oracle:

- **The project's own checks**, compiled into the program (CoreMark's CRCs, Embench's verify, Lua's asserts).
- **A native build** (gcc on uu, or clang): the project's output and test-suite results as its own platform gives them.
  It is the fastest reference, and it is what the test suites expect. Where native and Wasm builds may differ for good
  reasons (64-bit `long` and pointers, the C library's formatting and locale), the Wasm reference below decides.
- **A reference build:** clang `--target=wasm32` with ctk-c's own C library (CTK-008 `scripts/14-libc-clang.ts` already
  builds the library with clang), linked by rust-lld, run on our engines. Both builds then use the same library and the same
  WASI calls, so a difference in output is a difference between the two compilers, not between two libraries.

ctk-c's build runs on all four engines: apps/wasm's interpreter, the x86-64 backend with its WASI host, wazero, and
the RV32 backend on packages/rv32's emulator. The outputs must agree with each other and with the oracle. The
benchmark rungs (CoreMark, Embench) also run on the ESP32-P4 board through R5's board scripts, with the board lease;
Espressif publishes CoreMark scores for the P4 with gcc, which gives an outside comparison.

### Performance against native

The user wants native performance measurements ("we do want native performance measurements"). Every rung with a
workload (CoreMark, Embench, zlib, speedtest1, Lua and QuickJS benchmark scripts, later Doom's timedemo) is timed in
four builds:
- gcc -O2 and clang -O2, native: the baseline;
- clang `--target=wasm32` -O2 on our x86-64 backend;
- ctk-c -O1 on our x86-64 backend.
The ratios are against native gcc. Timed runs go to uu (since 2026-12-06: "move all tests from pve to uu which is
beefy beefy"), on its reserved L3 group through `19-uu-timed.sh` (one lock, pinned to CPU 15, stray processes moved
to the throughput CPUs, interference and the effective clock recorded), never to the laptop. The results go to the benchmark dashboard next to the kernel benchmarks, and
on the board, CoreMark and Embench against Espressif's published gcc scores.

## The reproduction script

One entry point reproduces everything: `scripts/01-reproduce.sh` in this ticket. It calls a durable harness in
`apps/c/realworld/`:

- **`manifest.json`**: per project, the version, the download URL(s), the sha256 of each archive, the licence, the source
  files to compile, include directories, defines, the configuration header we write (kept in `apps/c/realworld/<name>/`),
  the programs to build, how to run each (arguments, stdin, the files it may see), and what counts as success.
- **`fetch`**: downloads each archive into a directory outside the repository, `$CTK_THIRD_PARTY` (default: `_third_party/`
  beside the repository, `<repo>/../_third_party/`, where c-testsuite and GCC's torture tests already are), refuses an archive whose sha256 differs, and extracts it into a new empty directory with
  `tar`/`unzip` (no scripts of the project run). Already-fetched archives are reused.
- **`build`**: ctk-c and the clang reference from the manifest.
- **`run`**: every program on every engine, with outputs and timings recorded as JSON.
- **`report`**: the table project × engine × status, compile time per thousand lines, and the first difference of each
  failure.

Nothing downloaded is committed. The harness's tests run without network on a small project of our own; the full
campaign is not part of `npm test`.

## A file system for the WASI hosts

Lua's test suite reads its scripts with `dofile` and writes temporary files; SQLite's file-backed databases need
files; zlib's `minigzip` reads and writes them. The hosts gain WASI's file calls (`path_open`, `fd_read`/`fd_write`/
`fd_seek`/`fd_close` on files, `fd_prestat_*`, `path_filestat_get`, `fd_filestat_get`, `path_unlink_file`,
`path_rename`, `path_create_directory`, `fd_readdir`) over preopened directories, confined:

- **`src/wasi.ts`**: an in-memory file system, loaded from a map of files and returning what was written. Node-free,
  so the showcase can use it, and the same for the interpreter and the RV32 emulator.
- **`native/wasi-host.c`**: a directory given on the command line, opened with `openat2(…, RESOLVE_BENEATH |
  RESOLVE_NO_SYMLINKS)` so no path leaves it. The harness gives each run a fresh copy of its files.
- **wazero**: its own `--mount` of the same fresh directory.

The C library's stdio, `remove`, `rename`, `tmpfile` and the new `unistd.h`/`fcntl.h`/`sys/stat.h` functions go
through these calls.

## setjmp and longjmp

WebAssembly 1.0/2.0 has no instruction that leaves several frames at once. The exception-handling proposal has one,
but none of our engines (the interpreter, the x86-64 and RV32 backends) implements it, and wazero does not either.
The recommended design unwinds by returning, decided by the compiler over the whole program, which ctk-c always
sees at once:

1. **`longjmp(env, v)`** stores the target (`env`'s activation token and site) and the value (`v`, or 1 for 0) in
   globals, sets a global *unwinding* flag and returns.
2. **The may-unwind set:** longjmp, every function that calls a member, and every indirect call when any address-taken
   function is a member. The linker computes it from the call graph of the whole program, the C library included
   (qsort's comparator may longjmp).
3. **After each call to a may-unwind function** the caller tests the flag. A function that has not called setjmp
   restores its stack pointer and returns (a dummy value of its result type). A function that has compares the target
   with its own activation's token: on a match it clears the flag and jumps to the setjmp site, where setjmp now
   returns `v`; otherwise it returns too.
4. **setjmp sites are labels.** C allows setjmp only as a whole controlling expression, compared with a constant or
   negated, or as an expression statement (C11 7.13.1.1); real code also writes `r = setjmp(b);`. ctk-c rewrites
   each into `v = __setjmp_init(env, site, token); land_k: <use of v>`, and a function with setjmp is compiled in the
   basic-block scheme (`--goto-all`), where a jump to `land_k` from inside an expression is `local.set $label k;
   br $dispatch`.

What it costs: one global read and branch after each call to a may-unwind function, nothing elsewhere. Locals keep
their values across the jump (C leaves non-volatile ones indeterminate; keeping them is allowed). This works the same
on every engine, the browser's and the board included. The agent that builds it may choose differently, with the
reasons written down; the alternative (the exception-handling proposal in apps/wasm and both backends) is larger and
leaves wazero out.

Tests: our own C programs (trusted) for nested setjmp, longjmp from deep recursion, through an indirect call and
through qsort's comparator, `longjmp(env, 0)`, several `jmp_buf`s, a setjmp in a loop's condition, re-entering the same
site, and longjmp to a frame that has returned (undefined; must not corrupt the shadow stack in the tested cases).

## The C library

Grown as the projects need it, each addition tested the way the library is tested now: our own programs whose output
must equal glibc's for the same program (`apps/c/test/libc/`). Expected first: `unistd.h` (read, write, close, lseek,
unlink, access, getcwd, isatty), `fcntl.h` (open), `sys/stat.h` (stat, fstat, mkdir), `sys/types.h`, `signal.h`
(signal and raise that do what WASI allows), `locale.h` (the C locale: setlocale, localeconv), `time.h` (time, clock,
difftime, mktime, gmtime, localtime as UTC, strftime), `stdio.h` (tmpfile, tmpnam, freopen, setvbuf, rename, remove),
`stdlib.h` (getenv over WASI's environment, system returning -1, strtold), `float.h` and `limits.h` completeness.

## Generated programs and more test suites

The three bugs found by PR #7's review were in shapes no suite contained (a side effect in a condition that a `select`
moves after the arms; a right-hand side that writes the neighbouring bit-field). Suites of other compilers' regressions
cannot find bug classes those compilers never had, and ctk-c's tree IR, where evaluation order is implicit in the shape
of the tree, has its own. The user asked for the following on 2026-12-06 ("ok, add ccsmith, extra suites. i'm
installing them"); csmith and cvise come from Ubuntu's packages.

- **Csmith, differential.** Random C programs without undefined behaviour that print a checksum of their globals.
  The reference is gcc (or clang) natively: the programs are generated by us, not downloaded, so they may run
  natively. ctk-c's build runs on the interpreter, x86-64 and the RV32 emulator, at -O0 and -O1. A mismatch is reduced
  with cvise (interestingness: gcc's output and ctk-c's differ, and both compilers accept the program with no warning
  that signals undefined behaviour) and kept as a regression test. Seeds are recorded so every finding reproduces.
  Csmith's options that ctk-c cannot take (for example `--no-packed-struct` until crossing packed bit-fields are done)
  are listed with the reason.
- **YARPGen** (built from its pinned source, run natively: it is a generator, its programs are ours), for loop and
  arithmetic optimizations, the territory of ctk-c's LICM, SR and CSE.
- **A checker for the optimizer's rewrite rules.** For each peephole and pass rule in `apps/c/src/opt.ts` (and the
  passes `cse`, `licm`, `sr`, `tre`, `inline`): random wasm trees that match the rule's pattern, with side effects
  (local writes, global writes, calls to a host function that counts, loads and stores), evaluated before and after
  the rewrite with the toolkit's IR interpreter. It must have found the `if-select` bug of PR #7 when run on the code
  before the fix (a test of the checker).
- **The LLVM test-suite** (pinned, downloaded): `SingleSource/` (UnitTests, Regression, Benchmarks), each with its
  `.reference_output`; `MultiSource/Applications` and `MultiSource/Benchmarks` as further real projects for the ladder
  (their inputs and reference outputs make them oracles that need no trust in the code).
- **Emscripten's `test/core`** (pinned): C programs with expected outputs written for WebAssembly; the setjmp/longjmp
  ones go to P2.
- **musl's libc-test** (pinned): the C library's functions against the standard, the math functions' ULP tables
  included; it drives the library additions.
- **gcc.dg's run tests** (`gcc/testsuite/gcc.dg`, `{ dg-do run }`, from the same GCC release as the torture tests),
  where they do not test a GNU extension ctk-c refuses on purpose.

Every suite gets a manifest entry like the projects, so `01-reproduce.sh` fetches and runs it, and the report gains a
row per suite: passed, failed, refused (with the reasons counted), crashed.

## Failures: sort, shrink, keep

- **Sort.** Every failure gets one class: refused feature, missing library function, compiler crash, link error,
  wrong output, trap, timeout.
- **Shrink.** A wrong-output case is reduced with cvise or C-Reduce (interestingness: ctk-c's output differs from the
  reference build's) to a small program.
- **Keep.** The small program goes into `apps/c/test/programs/` with clang's expected output, and the fix comes with
  it.

## Phases

| phase | content | who |
|---|---|---|
| P0 | PR #7's three review fixes merged into this branch; the plan; the coordinator's diary | coordinator |
| P1 | harness, `01-reproduce.sh`, the WASI file system, rungs 1–4, library additions and fixes they need | agent "realworld" |
| P2 | setjmp/longjmp as above, with tests on all engines, Emscripten's setjmp/longjmp tests | agent "sjlj", in parallel |
| P3 | Csmith and YARPGen differential testing, the rule checker; every finding reduced, fixed and kept | agent "fuzz", in parallel |
| P4 | the LLVM test-suite (SingleSource), Emscripten's `test/core`, musl's libc-test, gcc.dg run tests | after P1, agent "suites" |
| P5 | rung 5, SQLite + speedtest1; LLVM MultiSource/Applications | after P1 |
| P6 | rung 6, Lua and its test suite | after P2 and P5 |
| P7 | the benchmark rungs on the P4 board and timed on x86-64; the dashboard; a report | coordinator |
| P8 | rungs 7 (chibicc) and 8 (QuickJS) after P1; rung 9 (MicroPython) after P2 and ctk-c's mode for conservative GCs | later agents |
| P9 | rungs 10 (zstd, xz) and 12 (doomgeneric) after P1; 11 (Tcl, then SQLite's Tcl tests) after P5; 13 (TinyCC) after rung 7; 14 (CPython) after rungs 9 and 11; 15 (the fixpoint) after rung 8 | later agents |
| L | gb-riscv32's generated C per game through ctk-c on the P4; local only, never in the script or git (the ROMs) | coordinator |

## Gates (every commit that changes the compiler or the library)

- `npm test` in both modes (apps/c, apps/wasm, packages); `npm run check`.
- c-testsuite (217) on the interpreter, native and the RV32 emulator; GCC torture (1,455) on the interpreter and
  native, no new failures.
- The 13 benchmarks: checksums equal clang's; the modules byte-identical unless the change is meant to alter them, in
  which case the P4 model's cycles (CTK-008 `scripts/20-bench-images.ts`, `25-model-table.py`) are reported.
- The showcase's tests (`npm test -w apps/showcase`) where it shares code (the WASI host, the library).
