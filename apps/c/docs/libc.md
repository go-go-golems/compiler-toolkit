# The C library, linking and WASI

A hosted ctk-c program is linked with [wasi-libc](https://github.com/WebAssembly/wasi-libc), which ctk-c compiles
itself, and becomes a WASI preview1 command that three engines run with the same results. This page describes the
library and how it is built, the linker's rules, the WASI hosts and their file systems, and the accuracy of the math
functions. The library replaced ctk-c's own hand-written one (about 6,500 lines of C) in CTK-018.

## The library

The library is wasi-libc as wasi-sdk-34 tagged it: musl with a WASI system layer where Linux's system calls were, and
dlmalloc. ctk-c compiles it from the pinned release (`libc/fetch.ts` holds its sha256; it is downloaded once into
`$CTK_THIRD_PARTY` and never run), and no file of wasi-libc or musl is changed.

- [`libc/members.json`](../libc/members.json) lists the objects that wasi-libc's CMake build makes for wasm32-wasip1,
  each with its definitions and include path. ctk-c compiles 884 of the 886; `libc/members.ts` excludes two, with
  reasons: an empty file, and the runtime of LLVM's setjmp lowering, which ctk-c does not use.
- What ctk-c adds is a small overlay, [`libc/overlay`](../libc/overlay), searched first: `setjmp.h` and `setjmp.c`
  (ctk-c's `longjmp`, see [internals](internals.md#setjmp-and-longjmp)), `overflow.c` (the helper behind
  `__builtin_*_overflow`), `complex.c` (Annex G's `__mulsc3`, `__muldc3`, `__divsc3`, `__divdc3`) and `tgmath.h`
  (musl's needs `__GNUC__`, which ctk-c does not define; the overlay defines it for that header only).

```sh
npm run libc:fetch -w apps/c    # download (once), check and extract wasi-libc, libc-test and compiler-rt
npm run libc:check -w apps/c    # compile every member, check names and symbols against the release's
npm run libc:test -w apps/c     # wasi-libc's own test list, compiled by ctk-c, run natively
```

`libc:check` (`libc/build.ts`) compiled 884 of 884 members, none refused, in about 13 s (CTK-018). Every name a member uses is defined,
and the symbols the members define are the release's `expected/wasm32-wasip1/defined-symbols.txt` (1399 names), less
10 internals of musl's `long double` functions that it compiles only where `long double` is wider than `double`
(listed in `members.ts`).

**Headers.** The system include path is the overlay's headers, then the sysroot's, then ctk-c's freestanding headers
([`include/`](../include)). `libc/sysroot.ts` lays wasi-libc's headers out as its build installs them, with one
difference: `bits/float.h` is musl's own for an ABI where `long double` is `double` (arch/arm's), not wasm32's
binary128 one. With `long double` as `double`, musl's `long double` functions are its `double` ones, `printf`'s `%Lf`
and `strtold` work at double precision, and one hexadecimal `strtod` input rounds differently (musl rounds hexfloats
with `LDBL_MANT_DIG` digits; `test/libc/strtod.c` marks it).

**What is left out.** What wasi-libc leaves out, programs cannot use: `fork`, `exec*`, `pipe`, `wait`
(`sys/wait.h`), `termios.h`, `tmpfile` and `tmpnam`, `kill` and signal sets (the emulated signals are `signal` and
`raise` within the program), threads (wasip1 has none) and `dlopen` (`libdl` is not linked). `abort` traps
(`wasm trap: unreachable`, exit status 134).

## The library as an archive

A program links the library as wasm-ld links a static archive (`src/link/archive.ts`, `libc/library.ts`). An index
records what each member defines, strongly or weakly, and what it uses. A program takes the members its undefined
names need, transitively, each name from the first member in archive order that defines it; a weak reference takes
nothing. A hello world with `printf` takes 44 of the 879 archive members; `return 3` takes 9 (CTK-018).

The archives are linked in this order: the overlay, `c-printscan-long-double`, `c`, then wasi-libc's four emulation
libraries (`wasi-emulated-signal`, `-process-clocks`, `-getpid`, `-mman`), with their `_WASI_EMULATED_*` macros
defined for every program, as if it were built with wasi-sdk's `-D_WASI_EMULATED_SIGNAL … -lwasi-emulated-signal …`.
So `<signal.h>`, `clock`, `getpid` and `mmap` work. `libdl` and the reactor start file are not linked.

Building the index takes the front end of every member, some seconds. The index is kept on disk with the sysroot's
headers, in a directory `ctk-c-libc-<key>/`, where the key is a hash of everything it depends on: the pinned
release, the member list, the overlay, and ctk-c's front end (`src/`, `include/`, `libc/*.ts`, by their paths relative
to the package, so the key does not depend on where ctk-c is installed). A change to any of ctk-c's sources therefore
builds a new index on first use. A member's front end, once computed, is kept for the life of the process.

## The library in the npm package

`npm pack` runs `libc/pack.ts` first (`prepack`, or `npm run libc:pack -w apps/c`), which writes `libc/dist/` (not
in git). It holds the 1168 files of the pinned wasi-libc that the library is made from (every member's source, every
file their preprocessing reads, the files the sysroot is laid out from, and wasi-libc's licence files: MIT,
Apache-2.0 with the LLVM exception, musl's MIT `COPYRIGHT`, cloudlibc's BSD-2 and musl-fts's BSD-3), 2.67 MB, and the
headers and index built from that copy, 0.51 MB. `pack.ts` checks that this index equals the one built from the whole
extraction, and that a hello world compiles in a fresh process with an empty `$CTK_THIRD_PARTY`.

ctk-c looks for wasi-libc's sources in `$CTK_WASI_LIBC_DIR`, then `libc/dist/`, then `$CTK_THIRD_PARTY`; and for the
index in `libc/dist/` when its key matches, else in `$CTK_THIRD_PARTY`, where it is built on first use.
`npm pack --dry-run` listed 1423 files, 1.05 MB packed and 3.89 MB unpacked (CTK-018). The package stays
`"private": true`: publishing it is the user's step (CTK-018's decision 2).

## What the library costs

Measured in CTK-018 on uu's reserved CPU (`tools/bench/uu.sh` and the ticket's scripts/12), against the hand-written
library at b6ffacb:

| | old library | wasi-libc |
|---|---:|---:|
| hello world with `printf`: build in a fresh process (again in the same process) | 0.78 s (0.22 s) | 2.22 s (0.60 s) |
| its module: bytes, functions | 12,644, 44 | 34,902, 96 |
| the index, built once (an empty `$CTK_THIRD_PARTY`) | – | about 12 s more |
| SQLite's speedtest1: build, bytes | 12.5 s, 239,978 | 16.0 s, 248,964 |

musl's `printf` brings more code than the old one did. The real-world workloads (CoreMark, Embench, zlib) ran as fast
as before, within 2 %, with three exceptions: cubic became 68 % faster (its work is `acos`, `cos` and `pow`, now
musl's); nettle-sha256 became 16 % slower (a noisy cell) and huffbench 5 % slower. A hypothesis, not profiled: musl's
`memcpy` copies short blocks with a C loop, where the old library always used `memory.copy`.

## Linking

`ctk-c a.c b.c -o prog.wasm` compiles each file on its own (statics, tags and typedefs stay per file) and links them as
a static linker would ([`src/link/link.ts`](../src/link/link.ts)):

- External names unify. Two definitions of a function, or two initialized definitions of a variable, are an error,
  except that a strong definition overrides a weak one (of two weak ones the first is kept).
- Tentative definitions (`int x;`) merge with each other and with one initialized definition, as with `-fcommon`.
- An alias (`__attribute__((alias("t")))`, musl's `weak_alias`) that wins is its target: every reference to its name
  refers to the target's symbol.
- A function and a variable of the same name, or two declarations with different signatures, conflict (`main`
  excepted: `_start` calls it with `argc` and `argv` whatever it takes), unless one is the program's and the other
  the library's: then they are two symbols, and the library's is used by the library only (Embench's statemate has
  a variable `time`).
- A definition in the program overrides the library's, even in a member taken for another name (wasm-ld would report
  a duplicate there).
- The constructors of the definitions that won run from `__wasm_call_ctors`, by priority and then in link order.

`-nostdlib` makes a freestanding module instead: undefined functions become imports from `env`, and `main` is
exported.

## WASI commands

A program with `main` is a WASI preview1 command. wasi-libc's `crt1-command` provides `_start`, which runs the
constructors, calls `main` (linked as `__main_void` or `__main_argc_argv`, as clang names it on wasm32) and passes its
result to `exit` (the `atexit` handlers, flushing, `proc_exit`). The module imports only the WASI functions the program
reaches: a program that prints imports `fd_write`, `fd_fdstat_get`, `fd_seek`, `fd_close` (musl's stdio) and
`proc_exit`.

Three engines run a command, with the same stdout, stderr and exit status; a trap prints `wasm trap: …` and exits with
134 on all three:

| Engine | What runs the program | WASI host |
|---|---|---|
| `interp` | mid's interpreter (ctk-run's [`src/run/interp.ts`](../../../packages/run/src/run/interp.ts), `@go-go-golems/ctk-run/interp`) | ctk-run's [`src/run/wasi-host.ts`](../../../packages/run/src/run/wasi-host.ts) (`@go-go-golems/ctk-run/wasi`) |
| `native` | ctk-backend's x86-64 backend (AArch64 on an arm64 host), linked with its runtime into a shared object (ctk-run's [`src/run/native.ts`](../../../packages/run/src/run/native.ts), `@go-go-golems/ctk-run/native`) | ctk-run's [`src/native/wasi-host.c`](../../../packages/run/src/native/wasi-host.c), built with `cc` |
| `rv32emu` | ctk-backend's RV32 backend on packages/rv32's emulator ([`src/run/rv32emu.ts`](../src/run/rv32emu.ts)) | ctk-run's `src/run/wasi-host.ts`, on the emulated memory |

The two hosts implement the preview1 calls that wasi-libc uses. Where wasi-libc depends on a host's answers they give
wasmtime's: the rights `fd_fdstat_get` reports, `fd_fdstat_set_flags` on files only, `fd_renumber` of any two open
descriptors (musl's `freopen` of `stdout`), `poll_oneoff` on clocks and descriptors, `EILSEQ` for a path that is not
UTF-8, `ENOTSUP` from `fd_allocate`. `test/wasi-libc.test.ts` runs a program of these calls through wasi-libc on both
hosts.

**Files.** Each host preopens one directory as fd 3, named `/`, and wasi-libc resolves absolute and relative paths
against it (the working directory is `/`).

- The interpreter and rv32emu use an in-memory file system (`memFS` in `@go-go-golems/ctk-run/wasi`; it has no symbolic
  links), loaded from a directory before the run and written back after it by `src/run/memdir.ts`.
- The native host uses a real directory, confined by the kernel: `openat2` with `RESOLVE_BENEATH |
  RESOLVE_NO_MAGICLINKS`. Absolute paths and `..` escapes are refused with `ENOTCAPABLE`, and a symbolic link is
  followed only while what it names stays inside, as wasmtime does; a link the program makes may not name an
  absolute path.

`ctk-c --run --dir DIR` runs a program on `DIR`; without `--dir` it gets an empty file system.
`test/wasi-fs.test.ts` checks the refusals.

**On the ESP32-P4.** The board firmware's runtime has WASI host functions too (`apps/wasm/p4/firmware/main/wasmrt.c`,
`w wasi`; `apps/wasm/p4/host/wasi.ts`). CTK-008 ran the old library's 14 test programs there, compiled by ctk-c and
the RV32 backend (CTK-008's scripts/21-board-wasi.ts). The firmware has no file calls, and with wasi-libc a program
that prints also imports `fd_fdstat_get`, `fd_seek` and `fd_close`, which the firmware does not provide yet; until it
does (they can answer as a terminal would), ctk-c's hosted programs do not link there.

## Math accuracy

The math functions are musl's, most of them FreeBSD's. The operations WebAssembly has an instruction for (`sqrt`,
`fabs`, `floor`, `ceil`, `trunc`, `rint`, `nearbyint`, `fmin`, `fmax`, `copysign`) are exact or correctly rounded.
The rest were measured by CTK-018's `scripts/08-math-accuracy.ts` (with CTK-008's program): 4000 arguments per
function, spread over its domain, computed by ctk-c's build (natively) and by glibc, both compared with x87
`long double` references. Errors are in units in the last place (ulp) of the double result; "correctly rounded" is the
share of ctk-c's results equal to the reference rounded to double. All 92,000 results of ctk-c's build equal those of
clang's build of the same wasi-libc.

| function | cases | ctk-c max ulp | ctk-c mean ulp | correctly rounded | glibc max ulp | glibc mean ulp |
|---|---|---|---|---|---|---|
| exp | 4000 | 0.501 | 0.2469 | 100.0% | 0.501 | 0.2469 |
| exp2 | 4000 | 0.503 | 0.2509 | 99.9% | 0.503 | 0.2509 |
| expm1 | 4000 | 0.743 | 0.2589 | 91.5% | 0.743 | 0.2589 |
| log | 4000 | 0.503 | 0.2515 | 99.9% | 0.503 | 0.2515 |
| log2 | 4000 | 0.519 | 0.1274 | 99.8% | 0.519 | 0.1274 |
| log10 | 4000 | 0.602 | 0.2499 | 99.1% | 1.501 | 0.3079 |
| log1p | 4000 | 0.734 | 0.2575 | 96.1% | 0.734 | 0.2575 |
| pow | 4000 | 0.503 | 0.2524 | 99.9% | 0.502 | 0.2524 |
| cbrt | 4000 | 0.665 | 0.2596 | 92.1% | 2.449 | 0.6398 |
| hypot | 4000 | 0.814 | 0.2497 | 88.5% | 0.512 | 0.2282 |
| sin | 4000 | 0.708 | 0.2496 | 97.2% | 0.504 | 0.2479 |
| cos | 4000 | 0.689 | 0.2538 | 96.2% | 0.508 | 0.2507 |
| tan | 4000 | 0.712 | 0.2574 | 96.2% | 0.515 | 0.2535 |
| asin | 4000 | 0.748 | 0.2594 | 94.7% | 0.501 | 0.2527 |
| acos | 4000 | 0.742 | 0.2590 | 92.2% | 0.505 | 0.2489 |
| atan | 4000 | 0.606 | 0.1803 | 99.5% | 0.500 | 0.1800 |
| atan2 | 4000 | 1.104 | 0.3181 | 83.7% | 0.503 | 0.2517 |
| sinh | 4000 | 1.507 | 0.3104 | 82.1% | 1.507 | 0.3050 |
| cosh | 4000 | 0.976 | 0.2770 | 91.5% | 0.976 | 0.2784 |
| tanh | 4000 | 1.264 | 0.2620 | 97.8% | 1.728 | 0.2660 |
| asinh | 4000 | 0.983 | 0.3075 | 82.4% | 0.983 | 0.3070 |
| acosh | 4000 | 1.343 | 0.3283 | 79.3% | 1.343 | 0.3283 |
| atanh | 4000 | 1.375 | 0.3049 | 82.2% | 1.375 | 0.3050 |

All of ctk-c's results are within 1.51 ulp (sinh's maximum; atan2 1.10, acosh 1.34, atanh 1.38), where glibc's are
within about 0.5 ulp for most of these functions.
