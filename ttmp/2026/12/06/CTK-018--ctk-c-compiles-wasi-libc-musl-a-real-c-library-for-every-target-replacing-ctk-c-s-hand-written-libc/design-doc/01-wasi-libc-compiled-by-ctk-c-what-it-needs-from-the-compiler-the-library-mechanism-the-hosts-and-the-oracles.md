---
Title: 'wasi-libc compiled by ctk-c: what it needs from the compiler, the library mechanism, the hosts, and the oracles'
Ticket: CTK-018
Status: active
Topics:
    - c-compiler
    - libc
    - wasm
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "ctk-c compiles wasi-libc (musl plus a WASI layer) from a pinned release; programs link it with static-archive semantics; it replaces apps/c/libc on every target (interp, x86-64, AArch64, RV32/P4, browser). What the compiler must provide, the library mechanism, the hosts, the oracles (libc-test, every existing gate), and the phases."
LastUpdated: 2026-12-06T23:59:04.05877882-05:00
WhatFor: ""
WhenToUse: ""
---

# wasi-libc compiled by ctk-c

## 1. Summary

Today every program ctk-c builds links ctk-c's own C library (`apps/c/libc/`, about 5,400 lines written for ctk-c).
This ticket replaces it with **wasi-libc**, the C library of the WebAssembly project's `wasi-sdk`: musl's C library
(the "top half") on a WASI system-call layer derived from cloudlibc (the "bottom half"), with dlmalloc as `malloc`.
ctk-c compiles wasi-libc from a pinned release; programs link it the way a static library is linked, taking only
the members that define what the program uses.

Nothing about the execution model changes. ctk-c still produces a wasm32 ABI program (ILP32, a linear memory, WASI
imports), which runs on mid's interpreter, our x86-64 and AArch64 backends with the `ctkc-wasi` host, the RV32
backend with the emulator or the P4 firmware, and a browser's engine. Because wasi-libc talks only to WASI, the same
compiled library serves every one of those targets.

The user chose this as "Option A" (2026-12-06), against a native-ABI target with musl or glibc, which stays a later,
separate ticket.

## 2. Why

- **Coverage.** A program that needs more of C than our library offers stops compiling or linking. musl implements
  all of C11's library and most of POSIX that WASI can support: locale, wide characters, `strtod`/`printf` exactly,
  `qsort`, `regex`, `getopt`, `fnmatch`, `iconv`, time zones, and a complete `libm`. CPython (rung 14 of CTK-011's
  ladder) and most programs past Lua need it.
- **Correctness.** musl and wasi-libc are used by every `wasm32-wasi` clang program. Their behaviour is the reference
  our hand-written functions only approximate.
- **One library, every target.** It compiles once to a wasm32 ABI library and runs wherever WASI does.
- **A rung in itself.** "ctk-c compiles musl" is a demanding front-end test: about a thousand files of portable,
  idiomatic C with weak aliases, attributes and builtins.

## 3. What wasi-libc is

The agent checks every point here against the pinned release before relying on it.

- **`libc-bottom-half/`:** the WASI layer.
  - cloudlibc-derived implementations of POSIX calls (`open`, `read`, `stat`, `opendir`…) over WASI preview 1
    functions, declared with `__attribute__((__import_module__("wasi_snapshot_preview1"), __import_name__(...)))`;
  - the preopen table: at start-up, `fd_prestat_get` from fd 3 upwards until `EBADF`;
  - the `crt1` start files (`crt1-command.c`: `_start` calls `__wasm_call_ctors`, then `__main_void`/`main`);
  - headers.
- **`libc-top-half/`:** musl's source (`musl/src/...`, `musl/include`, `musl/arch/wasm32/`) plus wasi-libc's
  replacements. The build takes a selected subset of musl's directories; threads, signals, `fork` and the like are
  left out or emulated.
- **`dlmalloc/`:** `malloc` on `sbrk`, which grows memory with `memory.grow`. `emmalloc/` is the alternative.
- **Emulation libraries:** `libwasi-emulated-mman`, `-signal`, `-process-clocks`, `-getpid`. These are opt-in, by a
  `-D_WASI_EMULATED_…` define and a link flag.
- **The build:** CMake in the pinned wasi-sdk-34 (no Makefile). It lists the sources, generates the sysroot's
  headers, and has check files under `expected/<target>/`. For wasm32-wasip1 its evaluated build (CMake's
  `compile_commands.json`, read by the ticket's `scripts/02-member-list.ts`) compiles 886 objects: 862 for `libc.a`
  (one of them assembly, `__cabi_realloc_wrapper.S`); musl's six `printf`/`scanf` members twice more, into
  `libc-printscan-long-double.a` and `libc-printscan-no-floating-point.a`; the two start files; the emulation
  libraries (8); `libdl` and `libsetjmp` (1 each). That list is `apps/c/libc/members.json`.
  The check files:
  - `defined-symbols.txt`: every symbol the built library defines;
  - `predefined-macros.txt`: the compiler's predefined macros it was built with;
  - `include-all.c`.

  These check files are our oracle for "did we build all of it".
- **Tests:** wasi-libc's `test/` runs a subset of musl's **libc-test** (from its own pinned source) under a WASI
  runtime. That subset, and its expected results, is our oracle for "does it work".
- **License:** MIT, Apache-2.0 with LLVM exception, and BSD-2-Clause (cloudlibc). musl is MIT. All of them permit
  what we do.
- **Version:** pin the newest release tag (`wasi-sdk-NN`) that is at least 7 days old, by its source archive's
  sha256, fetched like the spec data (CTK-016: a pinned download into a cache, never committed).
  - Use the **wasip1** target, since our hosts implement preview 1.
  - libc-test is pinned the same way.

## 4. What ctk-c must provide

**The first milestone is that ctk-c compiles every source file the wasip1 build compiles.** Each gap below is a
front-end change, made in ctk-c itself, never by editing wasi-libc's files:

| Area | Needed | Today (check) |
|---|---|---|
| Attributes | `__import_module__`/`__import_name__` in both spellings (`__x__` and `x`); `weak`; `alias("name")` (musl's `weak_alias` is everywhere); `visibility`; `constructor`/`destructor` | `import_module`/`import_name` exist (our libc uses them); the rest: check |
| Builtins | `__builtin_wasm_memory_size`/`_grow` (sbrk), `__builtin_trap`/`unreachable`, `__builtin_expect`, `clz`/`ctz`/`popcount` (and `ll` forms), `__builtin_huge_val`/`inf`/`nan` (and `f` forms), `copysign`, `fabs`, `sqrt` (where musl uses them), `__builtin_offsetof`, `va_*`, `__builtin_memcpy`/`memset` | partly |
| Predefined macros | what `expected/wasm32-wasip1/predefined-macros.txt` lists and musl's headers test: `__wasm32__`, `__wasi__`, `__ILP32__`, `__SIZEOF_*__`, `__*_MAX__`, `__*_TYPE__`, `__FLT_*__`/`__DBL_*__`/`__LDBL_*__`, `__BYTE_ORDER__`, `__STDC_*__` | clang's wasm32 set (README); compare line by line |
| `long double` | ctk-c makes `long double` `double`. clang's wasm32 makes it IEEE binary128, and musl's wasm32 headers say `LDBL_MANT_DIG 113` | **decision 1**, below |
| TLS | `_Thread_local`/`__thread` in a single-threaded build: an ordinary global | check |
| `#include_next`, `__has_include`, `_Pragma` | as musl's headers use them | check |
| Linkage | tentative definitions; `extern inline`; `static inline` in headers; symbols defined in several members (archive rules: first member wins, weak loses to strong) | `link.ts` unifies by name; weak and alias semantics: new |
| Start-up | `__wasm_call_ctors` (wasm-ld creates it in clang's world): ctk-c must generate it from the constructors the program contains | ctk-c's own `crt1.c` does this today; reconcile |
| Found in L1 | `_Complex` (63 members: musl's `src/complex`, `complex-builtins.c`); variable length arrays (`pselect`, `ppoll`, a pointer to one in `lsearch`); `asm` (an empty barrier in `explicit_bzero`, reading `__stack_pointer` in `__init_tls`); `__builtin_wasm_throw` (`libsetjmp`'s `rt.c`, Wasm exception handling) | all but the last added to ctk-c (diary Step 3); `libsetjmp` is not built (ctk-c's setjmp is its own) |

**Decision 1 (`long double`).** I recommend keeping `long double` as `double`, and giving the build an arch variant
whose headers say so:
- `LDBL_MANT_DIG 53`, `LDBL_MAX_EXP 1024`;
- `long double` 8 bytes, as in musl's ports where it equals `double`, such as arm.

musl's sources handle `LDBL_MANT_DIG == DBL_MANT_DIG` (the long double math functions become wrappers of the double
ones). The alternative, binary128 with soft-float helpers (`__addtf3`, `__extenddftf2`…, as compiler-rt provides
them), costs a soft-float library and slows every long double computation, for precision no program on our ladder
needs. Record the choice and its ABI consequence: our wasm32 `long double` differs from clang's. That matters only if
ctk-c ever links objects clang compiled, which this design never does.

## 5. The library mechanism

A program must not compile all of wasi-libc each time it is built. It takes the library the way a linker takes a
static archive:

1. **Once per library build:** compile every wasi-libc source file (a *member*) and record, per member, the external
   symbols it defines (strong or weak) and the ones it references. That is the archive's index.
2. **Per program:** start from the program's undefined symbols, take the member that defines each, add that member's
   own undefined symbols, and repeat until nothing is missing.
   - A strong definition beats a weak one.
   - Two strong definitions are an error, as now. (As built: a program's own definition still beats a member's, even
     in a member taken for another name, where wasm-ld would report a duplicate: ctk-c's old leniency, kept and
     recorded as an open point.)
   - A symbol nobody defines is an error, except for WASI imports.
3. **Link the selected members with the program,** exactly as `link.ts` links translation units today, and lower the
   whole program to mid.

**What a member holds:** its parsed and analysed form, or, better, its lowered mid functions if mid can be serialized
and re-linked. Phase 3 writes `.mid` program files (`midfile.ts`); check whether that format can hold one member.
Choose the simplest form that makes a program build fast, measure it (a "hello, world" and SQLite, against today's
build time), and record the choice.

> **Chosen at L2 (2026-12-07):** the index (each member's definitions, strong or weak, and uses) is built from the
> members' front ends once and kept on disk, in `$CTK_THIRD_PARTY/ctk-c-libc-<key>/` beside the laid-out headers; the
> key hashes the pinned release, the member list, the overlay and ctk-c's front end. A member's analysed unit (its
> front end) is made when a program first needs it and kept for the life of the process; the selected members are
> linked and lowered with the program, so mid's optimizer sees both. Members are not stored as mid. A hello world takes
> 44 of 879 members. Build times (L5, uu's reserved CPU): hello 2.22 s in a fresh process and 0.60 s again (0.78 s
> and 0.22 s with the old library), the index about 12 s once; SQLite's speedtest1 16.0 s (12.5 s).

**Inlining across the boundary:** whole-program optimization over program plus library, i.e. inlining `memcpy` or
`strlen`, is the point of lowering everything to mid together. Keep it.

**Where it lives:** the library build is part of ctk-c (`apps/c`), e.g. `apps/c/libc-build/` or `src/archive.ts`.
- Its product, the headers and the archive, goes into a cache directory beside the spec data.
- The npm package must ship them, built from the pinned source when the package is built. That is **decision 2**:
  ship the built archive and headers in the package (recommended), or build on first use.

> **Decided (2026-12-07):** ship it. The coordinator asked the user "what do you recommend?" and recommended shipping
> the library, built from the pinned wasi-libc source when the package is built (about 2.8 MB uncompressed: the member
> sources, the headers, the prebuilt index and headers, and their licence files); the user answered "ok". **As
> built:** `libc/pack.ts`, apps/c's `prepack`, writes `libc/dist/` (ignored by git, in package.json's `files`): the
> 1168 files of the pinned release the library is made from (2.67 MB, licences included) and `ctk-c-libc-<key>/`
> built from that copy (0.51 MB); it checks that index against one built from the whole extraction and compiles a hello
> world with an empty `$CTK_THIRD_PARTY`. The cache key now hashes paths relative to the package, so a shipped index
> stays valid wherever the package is installed. Lookup: `$CTK_WASI_LIBC_DIR`, then `libc/dist/`, then
> `$CTK_THIRD_PARTY`. `npm pack --dry-run`: 1423 files, 1.05 MB packed, 3.89 MB unpacked. apps/c stays
> `"private": true`; publishing is the user's step.

## 6. What stays ctk-c's

- **setjmp/longjmp.** wasi-libc's `setjmp` needs WebAssembly's exception-handling proposal. ctk-c implements them by
  returning (CTK-011's scheme, now mid ops). ctk-c's `setjmp.h` and its runtime part stay as an overlay that takes
  precedence over wasi-libc's.
- **Anything a gate needs that wasi-libc leaves out on purpose,** if anything: `dlfcn`, `pthread` stubs, `termios`.
  - Prefer wasi-libc's emulation libraries and its own stubs.
  - Keep an overlay member only with a reason recorded.
- **Delete everything else in `apps/c/libc/` when the switch is made,** in the same work (the end-results rule), with
  no flag that keeps the old library alive.

> **As built (L2–L4):** the overlay is `libc/overlay/include/{setjmp.h,tgmath.h}` and
> `libc/overlay/src/{setjmp.c,overflow.c,complex.c}`. `tgmath.h` defines `__GNUC__` around musl's (`#include_next`),
> which selects its macros by `__GNUC__` and ctk-c defines none; `overflow.c` is `__builtin_*_overflow`'s helper;
> `complex.c` holds Annex G's `__mulsc3`/`__muldc3`/`__divsc3`/`__divdc3`, which clang takes from compiler-rt. Nothing
> was kept for `dlfcn`, `termios` or `pthread`: wasi-libc's emulation libraries (signal, process clocks, getpid, mman)
> are linked by default, and the test programs that used `waitpid`, `kill`, signal sets, `termios`, `TIOCGWINSZ`,
> `dlopen` or `tmpfile` no longer do. The old library (58 files, 6569 lines) was deleted with the switch (80d832a).

## 7. The hosts

wasi-libc calls more WASI functions than our library did. Enumerate the imports a linked "hello, world", Lua and
SQLite need, then check each host:

| Host | Where |
|---|---|
| mid's interpreter (TypeScript) | `apps/c/src/wasi.ts` |
| `ctkc-wasi` (C; native x86-64 and AArch64) | `apps/c/native/wasi-host.c` |
| rv32emu | `packages/rv32` and `apps/wasm` |
| the browser | the showcase page, if any |
| the P4 firmware | CTK-007; it still lacks file calls: a backlog item, not this ticket's gate. **As found at L4:** with wasi-libc, a program that prints imports `fd_fdstat_get`, `fd_seek` and `fd_close` as well (musl's stdio: `isatty` to choose buffering, the seek and close of `stdout`), which the firmware lacks; until it has them, ctk-c's hosted programs do not link there |

Expect at least these:
- `fd_prestat_get` and `fd_prestat_dir_name` (preopens);
- `fd_fdstat_get` (stdio's `isatty`);
- `environ_sizes_get`/`environ_get`;
- `args_*`;
- `clock_time_get`;
- `random_get`;
- `fd_readdir`;
- `path_filestat_get`;
- `poll_oneoff`;
- `proc_exit`.

Implement what is missing in every host the gates use, and test each new call.

## 8. Oracles and gates

1. **Built completely:**
   - every source file of the wasip1 build compiles with ctk-c, with 0 refused;
   - the archive's defined symbols equal `expected/wasm32-wasip1/defined-symbols.txt`, minus a recorded list of
     exclusions with reasons (e.g. `setjmp`).
2. **Works:** wasi-libc's libc-test subset passes with ctk-c, on native x86-64, with the same pass list as wasi-libc's
   own CI with clang (`test/`).
3. **Nothing regresses:** with wasi-libc as the library, every existing gate keeps its counts or better:
   - `npm run gate -- full` once this branch has `tools/gate` (see §10), or `tools/uu/gates.sh` before that: npm test,
     spec, c-testsuite, GCC torture with its known-UB list, bench;
   - the real-world ladder: `--with realworld`, all seven projects on native x86-64;
   - the AArch64 suites on bling;
   - CTK-011's Csmith campaign, at least 300 programs, with 0 differences against gcc.
4. **A like-for-like reference:**
   - the real-world harness's clang reference builds should link the same wasi-libc, compiled by clang from the same
     pinned source (a native build of a vetted release, allowed);
   - both sides then use one library, and the comparison measures the compilers only.
   - **As built (L4, `libc/reference.ts`):** wasi-libc built by clang with its own CMake build (the static archives and
     start files), plus compiler-rt 18.1.8's builtins (145, `GENERIC_TF_SOURCES` and `GENERIC_SOURCES`): clang's
     `long double` on wasm32 is binary128 in software, `-mlong-double-64` is refused for wasm32, and musl's `strtod`
     and `printf` use `long double`. compiler-rt is pinned by sha256, checked first against the LLVM release's GPG
     signature. Linked by rust-lld in ctk-c's archive order. The test programs' expectations (`apps/c/test/libc`) are
     this reference's output; where ctk-c's `long double` makes it differ (one `strtod` line), the expectation is
     ctk-c's, with the reason in the generating script (scripts/07).
   - **Engines (the user's decision, 2026-12-07):** "native only by default". libc-test, c-testsuite, GCC torture and
     the real-world ladder run on native x86-64 (`--engines native`); mid's interpreter and rv32emu only when the user
     asks; AArch64 natively on bling, once, at L4. apps/c's own tests (`npm test`) are unchanged.
   - **What that gives up:** mid's interpreter is the engine that raises `UBError` (signed overflow, out-of-bounds
     and misaligned accesses it can see). Native runs do not, so undefined behaviour in musl's or wasi-libc's code, as
     ctk-c compiles it, is not looked for. Accepted: musl is the C library of every `wasm32-wasi` clang program, and
     the gates compare outputs, which still catch UB that changes a result.
5. **Timing (reported, not gated):** `tools/bench/uu.sh`, kernels and real-world, before and after the switch. dlmalloc
   against our `malloc`, and musl's `printf` and `memcpy` against ours, may move the numbers either way. Explain any
   change over 5 %.
   - **Measured (L5, `--workloads programs --rounds 5`, before at b6ffacb, after at 03b571e; various/libc-programs-*):**
     - ctk-c's build (`ctkc`): within 2 % but cubic −68 % (musl's `acos`, `cos`, `pow`), nettle-sha256 +16 % (noisy)
       and huffbench +5.4 %. musl's `memcpy` copies short blocks with a C loop, the old one always used
       `memory.copy`; a hypothesis, not profiled.
     - clang's (`ours`): CoreMark +5.1 %, whose functions are the same code before and after apart from call indices
       and addresses (`llvm-objdump`, compared), so the module's layout; aha-mont64 and cubic build now (compiler-rt).
     - Kernels are freestanding and were not run again.

## 9. Phases

| Phase | Content | Done when |
|---|---|---|
| L1 | pinned fetch; the source list from the release's build files; a driver that compiles each member with ctk-c; front-end gaps fixed one by one | every member compiles, 0 refused |
| L2 | the archive: index, member selection, linking; the overlay; `__wasm_call_ctors`; hosts' missing calls | "hello, world", `printf` of floats, files and `qsort` run natively (§8.3, engines) |
| L3 | libc-test | the CI subset passes as with clang |
| L4 | the switch: ctk-c links wasi-libc by default; `apps/c/libc` deleted except the overlay; README, AGENTS.md and the reference builds updated | every gate in §8.3 at its counts |
| L5 | timing, size, build time; the npm package's contents (decision 2) | numbers recorded; package builds |

## 10. Relations to other work

- **Base:** `ctk-015/p3-c-to-mid` at 37eb0e8 (C → mid). Phase 4a (`ctk-015/p4a-passes`) changes mid's passes and
  merges main, i.e. `tools/gate` (PR #15). When the coordinator says so, merge `ctk-015/p4a-passes` to take both;
  until then, gate with this branch's `tools/uu/gates.sh`. **Done:** merged at b6ffacb (db481d3, 2026-12-07); gated
  since with `npm run gate -- affected --base b6ffacb`, and `npm run gate -- full` once on L4's final tree. The gate
  has a suite for wasi-libc's own tests (`libc-test/native`, 120), and every suite that compiles hosted C names the
  pinned wasi-libc as its data.
- **This ticket's PR** follows the PR of CTK-015's phases 2+3+4a.
- **CTK-019 (Doom)** runs at the same time on today's library. Once this ticket switches libraries, Doom's
  rung must still pass: it becomes part of the ladder.
- **Out of scope:**
  - a native ABI target (musl or glibc linked natively): later, a separate ticket;
  - threads (wasi-threads);
  - WASI preview 2.

## 11. Open questions

1. `long double` as `double` (§4): recommended. The agent confirms that musl's sources accept it and records any
   member that does not.
2. Shipping the built archive and headers in the npm package (§5): recommended. **Decided 2026-12-07: shipped** (the
   user's "ok" to the recommendation; §5).
3. dlmalloc or emmalloc: dlmalloc, as wasi-sdk does, unless timing argues otherwise.
