# Checking ctk-c's output

A compiler is checked by running what it compiles and comparing the results with a reference. ctk-c has one reference
compiler, clang, and several sources of programs: its own test programs, the C library's tests, two outside
conformance corpora, random programs, and real projects. This page describes each, the counts the gate holds them
to, and, at the end, the figures recorded when ctk-c still had its own code generator.

The gate (`npm run gate`, [`tools/gate`](../../../tools/gate)) runs all of these; the expected counts live in
the repository's gate configuration, [`.gate.d/`](../../../.gate.d) (`30-suites-c.ts`, `36-suites-realworld.ts`). The engines are the three of [the WASI page](libc.md#wasi-commands): `native` (x86-64, or
AArch64 on bling), `interp` (mid's interpreter) and `rv32emu`. The interpreter and the RV32 emulator are slow and run
only when asked for (`--engines interp,rv32emu`); "native only by default" is the user's rule of 2026-12-07. Counts
for the slow engines below are therefore older than the native ones, and say so.

Every runner below reports per item (CTK-029; [the gate's "Items"](../../../tools/gate/README.md)): `--list-items`
prints its items (a program on an engine, `native/00040`; a real-world run, `zlib/native/example/run`), `GATED_ITEMS`
(a file of item names) runs only those, compiling each program once for every engine that wants it, and each item's
result is a JSON line appended to `GATED_RESULTS` as it ends.

## The reference

- **Freestanding programs and benchmarks** are compared with clang's modules (`--target=wasm32 -nostdlib`, linked by
  rust-lld), both run on the same engine.
- **Hosted programs** (the library's tests, the real-world programs) are compared with clang compiling the same
  programs against the same wasi-libc. That build is the *clang reference* (`libc/reference.ts`): the pinned
  wasi-libc built by clang with its own CMake build, plus compiler-rt 18.1.8's builtins, since clang's `long double`
  on wasm32 is a binary128 software type.
- **wasi-libc's own tests** check the library itself.
- **c-testsuite and GCC's torture tests** check both the compiler and the library against their own expected results.

## apps/c's tests

`npm test` in `apps/c` type-checks, then runs `test/*.test.ts` twice, with `TK_CHECKS` off and on. The gate's
`test/apps/c` suite expects at least 199 passing tests in each mode (200 passed on the laptop in CTK-025). The tests
need neither gcc nor clang: every expected output is committed.

- **Test programs** (`test/programs/*.c`): 12 freestanding programs that print through the small test host
  (`putchar`, `print_int`, `print_double`, …, in `src/run/test-host.ts`). They cover arithmetic and conversions,
  control flow (with `goto` and Duff's device), pointers, structs, unions and bit-fields, function pointers and
  varargs, initializers, the preprocessor, floats, the struct-passing and varargs ABI, a small `printf` written in C,
  GNU extensions (statement expressions, `typeof`, `__builtin_*`, case ranges), and a few algorithms. Their expected
  outputs are clang's (written by CTK-008's `scripts/02-expected-from-clang.ts`). Each program runs on mid's
  interpreter with `--check`'s verifiers, then as a Wasm binary that apps/wasm's validator must accept and Node's
  WebAssembly engine runs to the same output.
- **The C library's tests** (`test/libc/*.c`, 17 programs: printf, scanf, strtod, string, stdlib, malloc, stdio,
  files, math, time and locale, POSIX calls, exit status, builtins, regressions). Their expected outputs are what the
  same program prints when the clang reference compiles it (`-O1 -fno-builtin`) and it runs natively (CTK-018's
  `scripts/07-libc-expected-wasi.ts`). Each runs on the three engines, and all agree with clang's build byte for byte
  but for one line, on purpose: the hexadecimal `strtod` input where ctk-c's `long double` is `double` (the script
  writes ctk-c's line and says why). Until CTK-018 the expectations were gcc's with glibc (CTK-008's `scripts/10`);
  what changed with musl (`%a` of subnormals, `rand`'s sequence, `ERANGE` on underflow, error texts, `%5%`,
  `setlocale` of an unknown name, year 1's `%Y`) is recorded in CTK-018's `various/07-libc-expected-wasi.txt`.
- **setjmp and longjmp** (`test/sjlj/*.c`): their expected outputs are clang's, or checked by hand where C leaves
  the result undefined.
- The rest: linking several units (`link.test.ts`), the archive (`archive.test.ts`), the preprocessor against the
  standard's examples (`pp.test.ts`), GNU C (`gnu-c.test.ts`), the WASI hosts and their file systems
  (`wasi-libc.test.ts`, `wasi-fs.test.ts`), the native and RV32 engines, and `bench.test.ts`, which compiles apps/wasm's
  13 benchmarks and checks six of them against clang's checksums at a small n.

## wasi-libc's own tests

`libc/test.ts` (`npm run libc:test -w apps/c`; the gate's `libc-test/native`) runs the 120 tests that wasi-libc's CI
builds and runs for wasm32-wasip1 (`libc/tests.json`: libc-test's functional tests and wasi-libc's own), compiled by
ctk-c with wasi-libc and run natively. A test passes, as in that CI, when it exits with 0 and prints what it must. All
120 pass, as they do with clang.

## c-testsuite

`corpus/c-testsuite.ts` compiles the 220 programs of c-testsuite, read in place and never copied. A program passes
when it exits with 0 and prints `N.c.expected`.

| engine | pass | the others |
|---|---:|---|
| native | 219 | 00219 asks `_Generic` to tell `const int *` from `int *` (`const` is not part of ctk-c's types), refused with an error |
| interp | 217 | 00040, an 8-queens search over the interpreter's 120 s limit, and the two failing on rv32emu (counted before CTK-018) |
| rv32emu | 218 | 00207 and 00219 (counted before CTK-018; 00207, a variable length array, compiles since) |

00213, a label inside a statement expression, passes since CTK-015 phase 3; 00207 since CTK-018.

## GCC's torture tests

`corpus/gcc-torture.ts` compiles `gcc.c-torture/execute`, 1701 programs, read in place. A test passes when it exits
with 0; it reports a wrong value by calling `abort`, which in wasi-libc ends with `wasm trap: unreachable` (the runner
counts that as an abort). Each test's DejaGnu directives are evaluated for wasm32-unknown-wasi: 57 do not apply (they
need trampolines, label values, indirect jumps, `__builtin_return_address`, untyped assembly, `__int128`, `mmap` or
decimal floats). Of the 1644 that apply:

| outcome | count |
|---|---:|
| pass natively | 1518 (1455 before CTK-018, whose front end compiles variable length arrays, `_Complex` and the `asm` forms that need no assembler) |
| pass on the interpreter | 1448, and 7 that stop with a `UBError` (below); counted before CTK-018 |
| pass on rv32emu | 1455; counted before CTK-018 |
| wrong result (abort) or trap, natively | 7, explained below |
| refused, unsupported feature | 97: vector types 43, inline assembly with instructions 21, nested functions 12, structs with variable length array members 8 (clang refuses them too), `scalar_storage_order` 5, complex integer types 6, `__label__` 1, `__builtin_va_arg_pack` 1 |
| other compile errors | 21: GNU's `__real__` and `__imag__` 6, a file outside the directory (`../../gcc.dg/…`) 5, variable length array parameters 4, `tmpnam` 3 (fprintf-2, printf-2 and user-printf: wasi-libc declares it and does not define it, as WASI has no temporary directory), a cast to a union 1, `__alignof__` of a function 1, `__builtin_types_compatible_p` on pointee qualifiers 1 |
| needs GCC's optimizer | 1: medce-1 calls an undefined `link_error` that only dead-code elimination removes |

The native counts are CTK-018's (`corpus/gcc-torture.ts --compile-only` for the refusals).

**The seven failures** natively:

- 20021127-1 defines its own `llabs`, which aborts, and relies on GCC computing `llabs` as a builtin anyway.
- 20101011-1 divides by zero and expects the `SIGFPE` handler it installs to run; WebAssembly traps instead
  (`wasm trap: integer divide by zero`; C leaves the division undefined).
- bitfld-3, bitfld-5, pr32244-1 and pr34971 compute with `unsigned long long : 40` bit-fields in 40 bits, as GCC does.
  C leaves bit-field types other than `int`, `unsigned` and `_Bool` to the implementation; ctk-c computes in the
  declared type, as clang does.
- pr67037 calls a function through a pointer of another type, which `call_indirect` refuses (`wasm trap: indirect
  call type mismatch`).

**Undefined behaviour.** Tests whose DejaGnu options ask for `-fwrapv` or `-fno-strict-overflow` are compiled with
`-fwrapv`. Seven tests have undefined behaviour and stop with a `UBError` on the interpreter, which checks the
[facts](internals.md#facts); native code still computes what GCC's does. arith-rand and arith-rand-ll negate
`INT_MIN`, and loop-3b computes `1073741820 * 4` in `int` (gcc's `-fsanitize=undefined` reports all three);
20030316-1 adds `0x40000000 + 0x40000000` in `long`, which has 32 bits on wasm32 (UBSan reports the same sum in 32
bits); 920922-1, ptr-arith-1 and return-addr form pointers outside their objects (C11 6.5.6p8; return-addr's own
comment says so), which UBSan does not check. The runner lists the seven with their evidence (`KNOWN_UB` in
`corpus/gcc-torture.ts`). On the interpreter a listed test counts as passing when it stops with a `UBError`, and one
that no longer does is reported as stale: the gate's 1455 on the interpreter is 1448 passes and the seven, and its
record `interp/known-ub` must count all seven.

Two tests that once failed on rv32emu failed in the RV32 backend, not in ctk-c, and pass since: 20021120-1's register
pressure ended in `no register left for a value that cannot be spilled`, and pr55875 made the bounds-check loop
versioning throw (CTK-008's `scripts/26-rv32-backend-failures.ts` reproduces them on the old code).

## Csmith

CTK-011's `scripts/40-csmith.ts` generates random programs without undefined behaviour and compiles each with ctk-c
and with gcc. ctk-c's build runs on the engines (rv32emu every tenth seed); a run counts as a difference when its
checksums differ from gcc's, and as `ub` when the interpreter reports a `UBError`, which would be a wrong fact.

- At the end of CTK-015 phase 3, seeds 30000–30649: 650 generated, 536 compared, 0 differences, 0 `UBError`s (114
  discarded: gcc's build too slow, a sanitizer finding, or an ILP32 difference). The one difference found on the way
  was `#pragma pack`, which ctk-c ignored before.
- With wasi-libc (CTK-018, natively only), seeds 40000–40399: 400 generated, 341 compared, 0 differences, none refused
  or crashed (59 discarded: 42 slow, 16 sanitizer, 1 ILP32).

## Real-world programs

[`realworld/`](../realworld) builds pinned releases of real C projects with ctk-c and runs their programs and test
suites (CTK-011, CTK-019, CTK-023, CTK-024): chibicc, cJSON, CoreMark, Doom (doomgeneric, judged by the frame digests
of eight Freedoom timedemos), Embench, Lua, MicroPython, QuickJS, SQLite, XZ Utils (liblzma), zlib and Zstandard.

```sh
cd apps/c
node --conditions=ctk-source --stack-size=4000 realworld/realworld.ts all          # every project, native engine
node --conditions=ctk-source --stack-size=4000 realworld/realworld.ts all cjson    # one project
```

The harness downloads each project of `realworld/*/manifest.json` (pinned URLs and sha256) into `$CTK_THIRD_PARTY`
(default: `_third_party` beside the repository), builds it with ctk-c and with the clang reference, runs the programs
(the reference's on the native engine; ctk-c's on the native engine by default, `--engines interp,native,rv32emu` for
all three), each run in a fresh directory, and writes `out/realworld/report.md`. `--roundtrip` runs each program
emitted as Wasm (through the structurizer) instead of its mid. Downloaded code is read and compiled, never run
natively or built by its own scripts.

On the interpreter, a run that breaks one of ctk-c's facts stops with a `UBError` (failure class "undefined
behaviour"). Three projects break them as their authors intend, so their manifests compile them that way (`flags`,
with the evidence in their workarounds): Embench with `-fwrapv` (`rand_beebs` multiplies a 32-bit `long` past
`LONG_MAX`; UBSan on the same code with `int`: "signed integer overflow: 12345 * 1103515245 cannot be represented in
type 'int'"), and with GCC's `-fwrapv-pointer` (no `inbounds`) CoreMark (`core_bench_state` steps its pointer past the
end of the data block, C11 6.5.6p8) and Embench's huffbench (`heap_adjust`'s `--heap` points before the array, to
index from 1). clang 18 has no `-fwrapv-pointer`; the reference build gets nothing for it.

The gate's minimum counts of passing runs per project (`.gate.d/36-suites-realworld.ts`; CTK-011's last runs, Doom's
from CTK-019; `ref` is the clang reference, whose Lua, xz and MicroPython counts are CTK-032's: clang 18 lowers their
setjmp and longjmp to legacy Wasm exception handling, which the native engine runs since then):

| project | native | interp | rv32emu | ref |
|---|---:|---:|---:|---:|
| chibicc | 52 | – | – | 52 |
| cJSON | 22 | 22 | 22 | 22 |
| CoreMark | 5 | 5 | 5 | 5 |
| Doom | 8 | – | – | 9 |
| Embench | 19 | 19 | 19 | 19 |
| Lua | 8 | 33 | 33 | 35 |
| MicroPython | 387 | – | – | 386 |
| QuickJS | 8 | 8 | 8 | 8 |
| SQLite | 4 | 3 | 4 | 5 |
| XZ Utils | 20 | – | – | 20 |
| zlib | 7 | 6 | 6 | 7 |
| Zstandard | 14 | – | – | 14 |

CTK-023's rungs (native only):

- **Zstandard 1.6.0**: a round trip of our own (levels, strategies, streaming, dictionaries; its digest is gcc's and
  clang's natively), the zstd CLI on its golden vectors, and zstd's own fuzzer, zstreamtest and decodecorpus with fixed
  seeds (`-t1`: their tests from test106 on need `ZSTD_MULTITHREAD`, which WASI has no threads for).
- **XZ Utils 5.8.4** (liblzma, with a `config.h` of ours): a round trip, every file of `tests/files`, and the 16
  tuktest programs. Their reference build runs all 20 (tuktest's setjmp and longjmp are clang 18's legacy Wasm
  exception handling, which the native engine runs since CTK-032).
- **chibicc** (90d1f7f), run as `chibicc -cc1` (its driver forks; WASI has no processes), with `ilp32.patch` (a
  manifest's `patches`: unified diffs applied after extraction) for its LP64 assumptions, and a declarations-only
  header set of ours (`sys/`). Its assembler text for its own tests, its own sources, `-E` and a generated workload
  equals that of chibicc built by clang (the reference) and by gcc and clang natively.

CTK-023's `scripts/03-native-oracle.ts` builds every run of these with gcc -O2 and clang -O2 natively and compares
exit code, stdout and output files with ctk-c's: all equal.

The programs with a `workload` (CoreMark, Embench, zlib's zbench, zstd's zbench, xz's xzbench, chibicc's workload) are timed by the repository's benchmark runner,
[`tools/bench`](../../../tools/bench) (`--workloads programs`): built with gcc -O2 and clang -O2 natively, and with
clang `--target=wasm32` (`ours`) and ctk-c (`ctkc`) on the x86-64 backend, timed on uu's reserved CPU. Only the
ladder's pinned releases are built natively (the user's decision of 2026-12-06), in `$CTK_THIRD_PARTY/native/`.

**MicroPython** (rung 9, CTK-024) is 1.29.0 on a WASI port of our own ([`realworld/micropython/port`](../realworld/micropython/port):
ROM level EVERYTHING, nlr by setjmp, VfsPosix at `/`, no REPL), built with `-fgc-roots=gc_collect`
([internals](internals.md#gc-roots--fgc-roots)) except `micropython-nothrow`, which never collects. Its generated headers (qstrs, modules, root pointers) come from
`genhdr.ts`, a manifest `generate` step that reads the sources with ctk-c's preprocessor. Its oracle is the release's
own tests that ship a `.exp`: the harness runs the 197 that the gcc -O2 build of the same port passes (all of stdout
against the `.exp`, a `stdoutFile` check), and again (190) as `micropython-gcstress`, with a collection before every
allocation; the 2 failures of each are wasi-libc's working directory (`extmod/vfs_posix_enoent.py`, `vfs_posix_paths.py`).
Upstream's `tests/run-tests.py` over all 347 such tests, run by CTK-024's `scripts/20-reproduce.sh`: gcc 211 pass, 14
fail, 121 skip; ctk-c 210, 15, 121; every failure classified in CTK-024's `various/01-oracle-run-tests.md`. The clang
reference (CTK-032) builds all three programs: clang 18 compiles setjmp to legacy Wasm exception handling, and since
clang's module keeps values in Wasm locals, which a collection cannot see, the reference runner adds the same root
stores as `-fgc-roots` to the translated module (`realworld/run.ts`, `nativeModule`; the link exports
`__stack_pointer` for it). It passes 196 regular runs, 188 GC-stress runs and both no-throw runs (386 of 391): the
2 working-directory failures of each build, and `extmod/vfs_fat_finaliser.py` under GC stress, where the first file's
finaliser has not run at the forced collection (`x0` missing). The test itself notes that a conservative collector may
keep a file alive through a stale stack value, which fits, but the value has not been found; the regular reference
build passes it (the manifest's notes). The four timing builds
share `micropython-nothrow`, whose setjmp returns once and which never collects, so it has no root stores in any build
(CTK-039: they kept nothing alive, and made the reference's timing 11 % slower).

## Wrong code the corpora found

Each fixed with a regression test: a register-allocation failure in apps/wasm's backend on jumps that pass many
spilled values; `va_arg` of structs; unsigned enums; falling off the end of a non-void function; bit-field promotion;
over-aligned structs through `...`; the order of `x |= f()` when `f` changes `x`; `__builtin_constant_p` of an
address; `return;` in a non-void function; `fclose` of a reopened `stdout`; raw non-UTF-8 bytes in string literals;
and a loop in the initializer code on `{ .m = 0 }` with a union member.

## History: the figures of CTK-008

Until CTK-015 phase 3, ctk-c wrote Wasm trees itself and ran its own optimization passes (folding, peepholes,
inlining, CSE, LICM, strength reduction, tail-recursion elimination). Phase 3 replaced that code generator with the
lowering to mid, and the passes with mid's optimizer. The figures in this section were measured with the old code
generator and are kept as CTK-008's record; they do not describe today's code. The same programs through mid are
measured by [`tools/bench`](../../../tools/bench) (`ctkc` builds), and CTK-015's diary compares the two. CTK-008's
diary also keeps the C1 figures for c-testsuite (before the library: 158 of 220 compiled with the freestanding
headers, 217 with a shim of prototypes).

**The 13 benchmarks of `apps/wasm/bench` on the interpreter** (sources unchanged), at a tenth of the interpreter's n:
every checksum equals clang's (`scripts/03-bench-checksums.ts --div 10`).

| benchmark | n | checksum (ctk-c = clang) | bytes, ctk-c / clang | functions, ctk-c / clang | wasm instructions, ctk-c / clang |
|---|---:|---:|---:|---:|---:|
| fib | 1 | -1683132 | 227 / 363 | 2 / 2 | 59 / 64 |
| sieve | 1 | -394840924 | 405 / 799 | 2 / 2 | 148 / 277 |
| matmul | 1 | 415240712 | 882 / 1091 | 4 / 2 | 355 / 409 |
| nbody | 10000 | -303195390 | 1488 / 2570 | 5 / 2 | 510 / 792 |
| mandelbrot | 1 | -279844440 | 499 / 666 | 2 / 1 | 160 / 183 |
| fannkuch | 1 | -1848756947 | 700 / 1714 | 2 / 1 | 302 / 526 |
| sha256 | 6 | -2133467754 | 1856 / 2134 | 3 / 2 | 759 / 712 |
| chacha20 | 15 | -358120679 | 1830 / 1471 | 3 / 1 | 881 / 602 |
| crc32 | 40 | 1986810826 | 489 / 685 | 3 / 1 | 174 / 224 |
| quicksort | 1 | -2044088641 | 978 / 1181 | 3 / 2 | 444 / 457 |
| xorshift64 | 400000 | -4816292966412671411 | 216 / 470 | 1 / 1 | 53 / 120 |
| jacobi2d | 1 | -283490003 | 967 / 1045 | 2 / 1 | 429 / 373 |
| binary_trees | 1 | 1452034711 | 589 / 1493 | 4 / 3 | 208 / 456 |

The functions and instructions are counted in the decoded modules. The byte counts include two custom sections only
clang's linker writes (`producers` and `target_features`, 74 bytes of contents). clang inlines more (fewer functions
in 10 of the 13) and still emits more wasm instructions in 10 of the 13; ctk-c emits more in sha256, chacha20 and
jacobi2d.

**The same benchmarks compiled to x86-64** by apps/wasm's backend and run at the benchmark's full n: every checksum
equals clang's (`scripts/05-bench-native.ts`). Measured at d32383a (phase C1), before CTK-006 phase 3's IR optimizer
was merged and before C3's passes. The instruction counts are static, from the assembler text: the whole module, and
each innermost loop. Nothing is timed.

| benchmark | n | checksum (ctk-c = clang) | .s instructions, ctk-c / clang | innermost loops, ctk-c | innermost loops, clang |
|---|---:|---:|---:|---|---|
| fib | 1000 | 1642422317 | 64 / 68 | 12 | 6 12 |
| sieve | 32 | -1497151962 | 93 / 161 | 5 5 5 13 | 5 6 7 15 19 |
| matmul | 140 | 1578386146 | 203 / 242 | 9 11 17 28 35 | 5 17 17 19 36 |
| nbody | 11000000 | -2062284931 | 284 / 498 | 5 10 20 25 25 62 | 7 19 26 26 69 |
| mandelbrot | 96 | -794660384 | 101 / 110 | 10 20 | 38 |
| fannkuch | 30 | -56875715 | 176 / 359 | 6 6 9 9 16 17 | 12 |
| sha256 | 7500 | 1366162767 | 431 / 471 | 7 7 9 15 15 15 26 28 42 55 | 6 19 25 32 51 |
| chacha20 | 22000 | 215418840 | 544 / 405 | 5 8 8 10 13 13 16 21 160 | 19 25 31 157 |
| crc32 | 17000 | 2088482682 | 116 / 146 | 7 13 13 15 | 21 25 62 |
| quicksort | 34 | 215715050 | 260 / 262 | 5 5 11 13 17 17 | 5 5 11 21 25 31 |
| xorshift64 | 200000000 | -8960482794687498568 | 48 / 88 | 18 | 33 |
| jacobi2d | 2250 | -1001537197 | 224 / 197 | 11 16 25 40 40 | 17 18 19 19 33 |
| binary_trees | 10 | 1133944041 | 166 / 405 | 9 10 | 7 10 10 10 13 13 13 |

The counts say how much code there is, not how fast it runs. ctk-c's module was the smaller one in 11 of the 13; the
exceptions are chacha20 and jacobi2d. A loop is a natural loop of a function's control-flow graph, rebuilt from the
`.s` (blocks, dominators, back edges), so a loop closed through a jump block placed elsewhere is counted whole and its
exit paths are not. chacha20's round loop is 160 instructions in ctk-c's code, 46 of them stack accesses, and 157 in
clang's, 39 of them stack accesses (counted by hand in the kept `.s`). Where the lists differ in length, the two
compilers shaped the loops differently (fannkuch: six small innermost loops in ctk-c's code, one in clang's).

**On RV32, against clang (C3).** The same 13 benchmarks at the ESP32-P4's sizes (`apps/wasm/bench/p4.ts`), compiled by
ctk-c and by clang -O2, and both modules compiled to RV32 by apps/wasm's backend: a comparison of the two producers of
Wasm, with the engine fixed. On packages/rv32's P4 cycle model, which counts instructions and cycles without timing
noise (at an eighth of the board's n, with the ROM's f64 costs; CTK-007's `scripts/81-model-bench.ts`, CTK-008's
`scripts/20-bench-images.ts` and `25-model-table.py`), ctk-c's cycles over clang's, as each C3 pass was added:

| benchmark | clang Mcycles | ctk-c before C3 | + CSE | + constants outward | + LICM | + TRE | + load CSE | + peeling | + SR | + small data first | + TRE args first | instructions, before → after |
|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|
| fib | 40.96 | 1.491 | 1.491 | 1.491 | 1.491 | 1.210 | 1.210 | 1.066 | 1.066 | 1.066 | 0.971 | 1.488 → 0.946 |
| sieve | 1375.04 | 1.036 | 1.036 | 1.036 | 1.036 | 1.036 | 1.036 | 1.036 | 1.036 | 1.036 | 1.036 | 1.285 → 1.285 |
| matmul | 170.86 | 1.094 | 1.088 | 1.109 | 1.037 | 1.037 | 1.037 | 1.037 | 1.037 | 1.037 | 1.037 | 1.890 → 1.345 |
| nbody | 39.07 | 0.992 | 0.992 | 0.992 | 0.992 | 0.992 | 0.993 | 0.993 | 0.993 | 0.993 | 0.993 | 0.969 → 0.972 |
| mandelbrot | 94.03 | 1.018 | 1.018 | 1.018 | 1.018 | 1.018 | 1.018 | 1.018 | 1.018 | 1.018 | 1.018 | 0.975 → 0.975 |
| fannkuch | 121.57 | 1.728 | 1.381 | 1.351 | 1.351 | 1.351 | 1.351 | 1.351 | 1.351 | 1.351 | 1.351 | 1.717 → 1.335 |
| sha256 | 42.18 | 1.444 | 1.283 | 1.131 | 1.131 | 1.131 | 1.051 | 1.051 | 1.051 | 1.051 | 1.051 | 1.448 → 1.062 |
| chacha20 | 54.63 | 0.935 | 0.900 | 0.893 | 0.880 | 0.880 | 0.871 | 0.871 | 0.871 | 0.871 | 0.871 | 0.987 → 0.923 |
| crc32 | 46.40 | 1.137 | 1.137 | 1.137 | 0.964 | 0.964 | 0.964 | 0.964 | 0.964 | 0.965 | 0.965 | 1.136 → 0.964 |
| quicksort | 52.65 | 1.365 | 1.294 | 1.241 | 1.241 | 1.241 | 1.241 | 1.241 | 1.106 | 1.106 | 1.106 | 1.397 → 1.077 |
| xorshift64 | 43.75 | 1.029 | 1.029 | 1.029 | 1.029 | 1.029 | 1.029 | 1.029 | 1.029 | 1.029 | 1.029 | 1.029 → 1.029 |
| jacobi2d | 57.19 | 1.067 | 1.042 | 1.033 | 1.012 | 1.012 | 1.012 | 1.012 | 1.012 | 1.012 | 1.012 | 1.669 → 1.105 |
| binary_trees | 725.96 | 1.279 | 1.262 | 1.269 | 1.269 | 1.178 | 1.095 | 1.087 | 1.087 | 1.004 | 1.004 | 1.400 → 1.030 |
| **geomean** | | **1.181** | **1.138** | **1.123** | **1.100** | **1.076** | **1.063** | **1.052** | **1.043** | **1.037** | **1.029** | **1.305 → 1.072** |

"Small data first" is not a pass: static data was laid out smallest first, so that binary_trees' `arena_top`, which
came after its 8 MB `arena`, had an address that fits an RV32 immediate (one `lw` instead of `lui; add; lw`, twice per
node allocated); the lowering to mid keeps that order. "TRE args first" computed the new arguments of an eliminated
call before the other terms, so that fib's base case ran without a frame. Every checksum equals clang's.

What was left: fannkuch's flip loop was 20 instructions against clang's 14 (the backend computed the check's bound,
`memory size - 1060`, again for each check, and the host address again for the store after the load; strength
reduction did not apply, as the loop's condition `i < j` reads both indexes), and quicksort's insertion sort loaded
`v[j]` twice an iteration (clang reuses the load across the loop's back edge). matmul, jacobi2d and sieve executed up
to a third more instructions but spend their time in f64 arithmetic or in memory, so their cycles were within 4 %.

**On the board** (the PicoCalc's ESP32-P4 at 360 MHz, `mcycle`, median of 5 calls at the full n, both modules through
our backend with bounds checks, every C3 pass on; CTK-008's `scripts/22-board-bench.ts` and `24-board-table.py`;
native is gcc -O2 from R3's run). Strength reduction changed only quicksort's module, the data layout only
binary_trees' and crc32's, and the order of TRE's arguments only fib's; those were measured in later sessions next to
clang's modules, which gave the same cycles again.

| benchmark | native Mcycles | clang→ours | ctk-c→ours | ctk-c / clang |
|---|--:|--:|--:|--:|
| fib | 365.5 | 306.7 | 297.6 | 0.970 |
| sieve | 1538.9 | 1566.6 | 1614.5 | 1.031 |
| matmul | 317.2 | 315.1 | 318.8 | 1.012 |
| nbody | 350.3 | 360.3 | 354.2 | 0.983 |
| mandelbrot | 391.0 | 373.5 | 393.9 | 1.054 |
| fannkuch | 392.3 | 489.6 | 674.9 | 1.379 |
| sha256 | 355.0 | 335.6 | 352.1 | 1.049 |
| chacha20 | 357.3 | 441.8 | 380.0 | 0.860 |
| crc32 | 352.9 | 371.0 | 357.0 | 0.962 |
| quicksort | 360.0 | 450.4 | 482.7 | 1.072 |
| xorshift64 | 361.3 | 351.3 | 361.3 | 1.029 |
| jacobi2d | 363.5 | 366.8 | 373.2 | 1.017 |
| binary_trees | 365.4 | 705.9 | 711.2 | 1.007 |
| **geomean**, over native | 1.00 | 1.089x | 1.119x | **1.027** |

The board's ratio was 1.178 before C3, 1.074 after the first four passes and 1.054 before strength reduction; the
model said 1.181, 1.076 and 1.052, and with strength reduction, the data layout and TRE's argument order 1.043, 1.037
and 1.029 (the board 1.040 and 1.027). All checksums equal the host's. ctk-c's module was the faster one for fib,
chacha20, crc32 and nbody. Per benchmark the model and the board agree within about 5 %, except for fib with the
peeling but before the change of argument order: 1.066 on the model, 1.132 on the board; with both, they agree again
(0.971 and 0.970). The torture tests' pass count stayed at 1455 with every C3 pass on.
