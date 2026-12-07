---
Title: 'Diary: ladder chibicc zstd xz'
Ticket: CTK-023
Status: active
Topics:
    - c-compiler
    - realworld
    - wasm
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-07T09:43:45.185538739-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: ladder chibicc zstd xz

## Step 1: The brief, the code around it, the downloads pinned, and the plan

The coordinator gave me CTK-023 in the worktree `compiler-toolkit-wt/ladder-a`, branch `ctk-023/ladder-chibicc-zstd-xz`,
from `ctk-015/p4b-backend` at 8bd378d (PR #18's head, with wasi-libc and phase 4b's optimizer). The goal: rung 10
(zstd and xz's liblzma) and rung 7 (chibicc) of CTK-011's ladder, built by ctk-c, run natively, checked against their
oracles, timed on uu, gated. This step is reading, pinning the three downloads and writing the plan
(`design-doc/01-plan-zstd-xz-and-chibicc-on-ctk-c.md`).

### Prompt Context
**User prompt (verbatim):** "start the ladder too" — said after the coordinator proposed "Coverage: three medium ladder
rungs (MicroPython, zstd and xz, chibicc)"; both quoted from the coordinator's brief, which relays them. MicroPython is
CTK-024's, in parallel. On timing, the brief relays the user's "we do want native performance measurements".
**Assistant interpretation:** Add zstd and xz (rung 10), then chibicc (rung 7) to apps/c/realworld with pinned
releases and oracles (round trips, the reference's compressed bytes, their own test vectors; for chibicc the same
assembler text from a ctk-c and a gcc build), fix what breaks in ctk-c, mid, the C library or the backends with a test
for each fix, reproduce everything from one script, time natively against gcc/clang -O2 and clang→wasm32 on uu, and
gate the rungs' native suites.
**Inferred user intent:** More real-world coverage for ctk-c, each rung a regression gate and a performance measure.
**Commit (code):** N/A (reading; the plan is committed with the first rung)

### What I did
- Read AGENTS.md (gates, how much to run, refactors), CTK-011's plan ("The project ladder", rungs 7 and 10), the
  harness (`apps/c/realworld/{manifest,fetch,build,run,realworld}.ts`, zlib's and Lua's manifests),
  `tools/bench/{README.md,programs.ts}`, `tools/uu/README.md`, the realworld part of `tools/gate/suites.ts`, and
  CTK-019's diary Step 1-2 and scripts 01 and 03 (how the last rung was added).
- `npm install` at the root (the fresh worktree had no node_modules: "added 14 packages").
- Pinned the downloads (`gh api repos/<o>/<r>/releases`):
  - zstd: v1.6.0 (2026-11-23) is the latest; `zstd-1.6.0.tar.gz` sha256
    `2ba599ae2a257976278e7e71e998433a387bfd18aa7b78678229fd5d84f5e9b8`, equal to the release's `.sha256` asset.
  - xz: v5.8.5 is from 2026-12-03, four days old; I took v5.8.4 (2026-09-09). `xz-5.8.4.tar.gz` sha256
    `0014c7886930454fe8bd4228665b51af55eeae560ea135c9c4cd33f55b2591d9`; `gpg --verify xz-5.8.4.tar.gz.sig` (a
    throw-away GNUPGHOME, the key from tukaani.org): `Good signature from "Lasse Collin <lasse.collin@tukaani.org>"`,
    primary key fingerprint `3690 C240 CE51 B467 0D30 AD1C 38EE 757D 6918 4620`.
  - chibicc: no releases; `main` is `90d1f7f199cc55b13c7fdb5839d1409806633fdb` (2020-12-07, "Make struct member access
    to work with `=` and `?:`"); the GitHub archive's sha256 `cadb44e82354002000f6d2bbf41d3155f47a9b3e9abd50a309fdcd9b5ef791e0`.
- Copied the archives into `$CTK_THIRD_PARTY/archives/` (chibicc's as `chibicc-90d1f7f.tar.gz`) and extracted copies
  into new empty directories under /tmp to read them: zstd's `lib/`, `programs/`, `tests/` (Makefile targets
  `test-fuzzer`, `test-zstream`, `test-decodecorpus`, the golden files), xz's `src/liblzma`, `tests/` (tuktest
  programs, 98 files in `tests/files`), chibicc's sources, `test/` and Makefile.

### Why
The plan fixes, before any code, which versions, which oracles, and where the port layer is; chibicc in particular
needs a decision about its LP64 assumptions.

### What worked
- All three archives downloaded and checked; xz's signature verified.

### What didn't work
- N/A

### What I learned
- chibicc assumes LP64: `long` for 64-bit values (`long addend`, `long begin, end` of case ranges, the preprocessor's
  `long eval_const_expr`), `%ld`/`%lu` with `int64_t`/`uint64_t` arguments (codegen.c:708, 716, 718, 725), `1L <<
  bit_width`, and `long double` constants written as the host's x87 bytes (codegen.c:713-718). Built for wasm32 (ILP32)
  it is a different program, and `%ld` with an `int64_t` is undefined behaviour there.
- chibicc includes `<sys/wait.h>` and calls `fork`/`execvp`/`waitpid` (its driver); wasi-libc has no `sys/wait.h`
  and declares none of them (`unistd.h`: `#ifdef __wasilibc_unmodified_upstream /* WASI has no fork/exec */`).
  It has `glob.h`, `libgen.h` and `open_memstream`.
- chibicc's tests need almost no system header: `test/test.h` declares printf & co.; only `stdhdr.c` (`stdio.h`),
  `tls.c` and `atomic.c` (`pthread.h`) include one beyond chibicc's own `include/`.

### What was tricky to build
N/A

### What warrants a second pair of eyes
- Taking xz 5.8.4 rather than the newest 5.8.5 (a release-age rule I applied by analogy with the user's npm setting).

### What should be done in the future
- N/A

### Code review instructions
- Read `design-doc/01-plan-zstd-xz-and-chibicc-on-ctk-c.md`.

### Technical details
- `$CTK_THIRD_PARTY` = `compiler-toolkit-wt/_third_party` (beside the worktree): `archives/zstd-1.6.0.tar.gz`,
  `archives/xz-5.8.4.tar.gz`, `archives/chibicc-90d1f7f.tar.gz`.

## Step 2: zstd — the round trips pass at once; the CLI, the tests and two ctk-c gaps

zstd 1.6.0 went into `apps/c/realworld/zstd/` as rung 10: our `roundtrip.c`, `zbench.c` (the timed workload), the
zstd CLI, and three of zstd's own test programs. ctk-c compiled the library and ran the round trips correctly the first
time, byte for byte equal to the clang reference and to gcc and clang natively. What broke was around the edges: a
`-D` with parameters (ctk-c treated it as an object-like macro named `chown(f,u,g)`), zstd's tests needing threads, and
the CLI's file creation under WASI's rights model.

### Prompt Context
**User prompt (verbatim):** (see Step 1)
**Assistant interpretation:** Rung 10 first: zstd with round trips, the reference's compressed bytes, its own vectors.
**Inferred user intent:** A data library with wide integer code as a correctness gate for ctk-c.
**Commit (code):** (with Step 5's commit)

### What I did
- `roundtrip.c`: 5 generated inputs of 100 KB, empty, one byte, and files; levels -5…19, the nine strategies set
  directly (windowLog 17), streaming in 1234-byte pieces, long-distance matching, `ZSTD_compress`; a dictionary trained
  with `ZDICT_trainFromBuffer` used through a CDict and `ZSTD_CCtx_loadDictionary`; truncated and bit-flipped frames.
  Every frame is decompressed one-shot and streaming (1000 in / 777 out) and compared; a CRC-32 of our own over all
  frames is printed and every frame appended to `out.zst`.
- `realworld.ts all zstd`: `native 2/2, ref 2/2`; the full run: `out.zst: 5145093 bytes, digest 468947ec`,
  `zstd roundtrip: 1612 checks, 0 failed`; ctk-c 3493 ms, the reference 1011 ms (laptop, untimed).
- Built the same program natively with gcc -O2 and clang -O2 (same sources and defines) and ran it on the same files:
  `SAME-AS-CTKC gcc`, `SAME-AS-CTKC clang` — stdout and `out.zst` identical. The small run's digest `2fe0e55c`.
- Added `fuzzer`, `zstreamtest`, `decodecorpus` (tests/) and the CLI (programs/*.c) as programs.

### Why
The digests in the manifest make gcc's compressed bytes part of the gate without gcc on the gate machine.

### What worked
- `decodecorpus -t -s1 -n200`: `200 tests completed: OK` on ctk-c and the reference.
- `fuzzer -s1 -t1 -i100` and `zstreamtest -s1 -t1 -i200` (their fuzzers): exit 0.
- `fuzzer -v` (unit tests): tests 0-105 pass on ctk-c, then test106 fails as on the reference (below).
- The CLI: `-19` on README.md, zstd.h and the four golden-compression files (outputs equal the reference's), `--fast=3
  -c`, `-t` on the four golden-decompression vectors, and each golden-decompression-errors vector refused (exit 1).

### What didn't work
- Reference build of the test programs: `programs/util.c:507:16: error: call to undeclared function 'chown'` — WASI has
  no chown. I defined `chown(f,u,g)=0` in the manifest; ctk-c then still called `chown`: its `-D` took
  `chown(f,u,g)` as the *name* of an object-like macro (`Preprocessor.defineText`). Fixed (Step 3).
- `fuzzer -v`: `test106 : testing dict compression with enableLdm and forceMaxWindow : Error =>
  ZSTD_CCtx_setParameter(cctx, ZSTD_c_nbWorkers, nbWorkers) : Unsupported parameter`; `zstreamtest -v`:
  `Error => ZSTD_CCtx_setParameter(mtctx, ZSTD_c_nbWorkers, 2) : Unsupported parameter (seed 0, test nb 1, line 492)`.
  The Makefile builds these tests with `MULTITHREAD_CPP` only; a library without `ZSTD_MULTITHREAD` refuses workers.
  WASI p1 has no threads (and ctk-c's wasi-libc no `pthread_create`). The fuzzer's unit run now checks that 0-105 pass
  and 106 fails for that reason (exit 1); the other runs use `-t1` (the fuzzers only).
- The CLI's reference build: `programs/fileio.c:990:13: error: call to undeclared function 'close'` — platform.h
  detects POSIX by `__unix__`; `PLATFORM_POSIX_VERSION=200809L` (zstd allows it on the command line) and
  `ZSTD_SETPRIORITY_SUPPORT=0`.
- Then `zstd: error 70 : Write error : cannot write block : Bad file descriptor`, on ctk-c and the reference alike.
  zstd 1.6.0 opens the output's directory with `O_SEARCH|O_DIRECTORY` and creates the file with `openat`. wasi-libc
  gives the new file `max & dirfd.fs_rights_inheriting`; our hosts (`native/wasi-host.c`, `src/wasi-host.ts`) give a
  directory opened without write no `FD_WRITE` to inherit. I read wasmtime's `crates/wasi/src/p1.rs`
  (`fd_fdstat_get`: a non-preopened directory's `fs_rights_inheriting: fs_rights_base`, without `FD_WRITE` when not
  opened for writing): wasmtime answers the same, so the hosts are right and this is zstd's CLI on WASI p1.
  `UTIL_HAVE_OPENAT=0` (zstd's own switch) takes the plain `open()` path: 7/7.

### What I learned
- ctk-c accepts a call to an undeclared function with a warning (`call to undeclared function 'foo'; ISO C99 and later
  do not support implicit function declarations`), as gcc does; clang 18 refuses it. So clang's reference build is the
  one that finds a missing declaration.

### What was tricky to build
- Telling a host bug from a WASI property: the EBADF looked like a bug in our WASI host until wasmtime's code showed the
  same rights.

### What warrants a second pair of eyes
- The fuzzer's `unit` run is a check that a failure happens (exit 1 at test106): if a later zstd fixes the tests for
  single-threaded builds, it fails and must be updated.

### What should be done in the future
- N/A

### Code review instructions
- `apps/c/realworld/zstd/{manifest.json,roundtrip.c,zbench.c}`; run `node --conditions=ctk-source --stack-size=4000
  realworld/realworld.ts all zstd` in apps/c.

### Technical details
- Native check of roundtrip (laptop): `gcc -O2 -w -o $O/gcc -I$S/lib -I$S/lib/common -DXXH_NAMESPACE=ZSTD_
  -DDEBUGLEVEL=0 -DZSTD_LEGACY_SUPPORT=0 -DZSTD_DISABLE_ASM=1 roundtrip.c $S/lib/{common,compress,decompress,dictBuilder}/*.c`,
  run in a directory holding README.md, lib/zstd.h, lib/compress/zstd_compress.c (now scripts/03-native-oracle.ts).

## Step 3: two harness and compiler fixes, each with a failing test first

Two changes outside the manifests: ctk-c's `-D` with parameters, and a `patches` field for manifests (chibicc needs a
port patch). Each came with a test that failed before the change.

### Prompt Context
**User prompt (verbatim):** (see Step 1)
**Assistant interpretation:** "Fix what breaks, properly … each fix with a test that fails without it."
**Inferred user intent:** Fixes that stay fixed.
**Commit (code):** (with Step 5's commit)

### What I did
- `apps/c/test/pp.test.ts`: "a -D definition with parameters is a function-like macro, as gcc and clang make -D'f(a)=…'"
  — `defines: { 'chown(f,u,g)': '0', 'f(a)': '(a + 1)', 'g()': '7' }` on `chown(p, 1, 2) + f(3)(4) + g()`. Before the
  fix: `actual: 'chown ( p , 1 , 2 ) + f ( 3 ) ( 4 ) + g ( )'`. Fix in `src/pp.ts` `defineText`: a name with `(` is
  lexed as a `#define` line and goes through `define()`. 9/9 pp tests pass.
- `apps/c/test/realworld.test.ts`: "patches: applied to the extraction (its directory named by their hash), and a patch
  that fails extracts nothing". Before: `The input did not match the regular expression
  /tiny-1\.0-patched-[0-9a-f]{12}$/`. Then `manifest.ts` (`patches?: string[]`, `ours:` paths; the extraction is
  `<name>-<version>-patched-<sha256 of the patches, 12 hex>`) and `fetch.ts` (`patch -p1 --batch --forward
  --no-backup-if-mismatch -r -` in the source tree before the extraction is renamed into place; a patch that does not
  apply throws `<name>: <patch> does not apply: …`). Passes.
- `tools/gate/suites.ts`: the data directory of a realworld suite is that same extraction name (a few lines computing
  the hash, as `loadProject` does), so the gate's data check finds chibicc's patched extraction.

### Why
- A function-like `-D` is how gcc and clang take `-D'chown(f,u,g)=0'`; ctk-c silently made a macro no source could use.
- chibicc's LP64 assumptions are in its code, not its configuration; a patch is smaller and more reviewable than copies
  of its files.

### What worked
- Both tests fail before and pass after.

### What didn't work
- N/A

### What I learned
- N/A

### What was tricky to build
- A changed patch must not reuse an old extraction: naming the extraction by the patches' hash makes that automatic.

### What warrants a second pair of eyes
- `suites.ts` duplicates the extraction-name rule of `manifest.ts` (the gate does not import app code).

### What should be done in the future
- N/A

### Code review instructions
- `apps/c/src/pp.ts` (`defineText`), `apps/c/realworld/{manifest,fetch}.ts`, the two tests.

### Technical details
- `node --conditions=ctk-source --test test/pp.test.ts`; `node --conditions=ctk-source --stack-size=4000 --test
  --test-name-pattern=patches test/realworld.test.ts`.

## Step 4: xz — config.h, the round trips, xz's own tests and test files

xz 5.8.4's liblzma went into `apps/c/realworld/xz/`: our `config.h`, `roundtrip.c`, `xzbench.c`, `xzfiles.c` over xz's
`tests/files`, and the sixteen tuktest programs of `tests/`. Every ctk-c run passes; the two failures on the way were
bugs in my round-trip program, not in ctk-c.

### Prompt Context
**User prompt (verbatim):** (see Step 1)
**Assistant interpretation:** Rung 10's second library.
**Inferred user intent:** As Step 2.
**Commit (code):** (with Step 5's commit)

### What I did
- Native build of the release (allowed): `./configure --disable-threads --disable-shared --disable-nls --disable-doc`,
  `make -j2`, `make check`: `# TOTAL: 22 # PASS: 19 # SKIP: 3` (test_check, test_hardware, test_memlimit skip one
  test each: "Threading support disabled"). From its config.h I wrote ours (names diffed: ours drops HAVE_CPUID_H,
  HAVE_DLFCN_H, HAVE_GETRLIMIT, HAVE_IMMINTRIN_H, HAVE_LINUX_LANDLOCK, HAVE__MM_MOVEMASK_EPI8, HAVE_POSIX_FADVISE,
  HAVE_PROGRAM_INVOCATION_NAME, HAVE_SYS_CDEFS_H, HAVE_USABLE_CLMUL, LT_OBJDIR, TUKLIB_CPUCORES_SCHED_GETAFFINITY,
  TUKLIB_PHYSMEM_SYSCONF; `SIZEOF_SIZE_T __SIZEOF_SIZE_T__`), and listed liblzma's sources from the objects it built.
- `roundtrip.c` (presets 0-9 and 0e-9e with the dictionary capped at 1 MiB, the four checks, BCJ filters and delta,
  .xz/.lzma/raw LZMA1/LZMA2, damaged streams), `xzfiles.c` (good- must decode, bad-/unsupported- must fail; the index
  of each .xz read with `lzma_file_info_decoder`), the tests as programs (`srcdir=.` and `tests/files` copied in;
  test_check, test_hardware, test_memlimit expect exit 77 as natively).
- `realworld.ts all xz`: every program built by ctk-c (about 5 s each); xzfiles `xzfiles: 97 files, 0 wrong`; the 16
  tests pass their checks (`# FAIL:  0`, `# ERROR: 0`).

### Why
xz's own test programs and test files are its oracle; our round trip adds the reference's and gcc's bytes.

### What worked
- All tests and xzfiles on ctk-c's build at the first run.

### What didn't work
- roundtrip, on ctk-c and the reference alike: 66 × `FAILED: words easy preset 1 check none` …: I had required the
  streaming easy encoder and `lzma_easy_buffer_encode` to give the same bytes; they cannot (the single-call encoder
  records the sizes in the block header). Fixed the test (both are now emitted and decoded).
- Then `FAILED: noise alone`, `FAILED: noise raw lzma1`: my output buffer was `lzma_stream_buffer_bound` + 1 KiB, the
  .xz bound; LZMA1 has no uncompressed chunks and grows noise beyond it. Fixed the bound. Then 2/2 and 2/2:
  `out.bin: 9749776 bytes, digest 77e75761`, `xz roundtrip: 1660 checks, 0 failed`; small `digest 6f2c1699`.
- The reference build of every tuktest program: `the native engine on the reference: malformed section id`. tuktest
  uses setjmp/longjmp; the reference compiles with `-mllvm -wasm-enable-sjlj`, which uses the exception-handling
  proposal (a tag section) that apps/wasm does not decode — the same gap as Lua's reference (`lua: … ref: 5`). Those
  runs are judged by their own checks and by the native builds (Step 6).

### What I learned
- The reference shares our engine, so a test bug shows on both columns at once: when ctk-c and ref fail alike, look
  at the test first.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- `config.h` keeps `TUKLIB_FAST_UNALIGNED_ACCESS` (configure's x86-64 choice) for wasm32 too.

### What should be done in the future
- The exception-handling proposal in apps/wasm's decoder would give Lua and xz's tests a reference.

### Code review instructions
- `apps/c/realworld/xz/`; `realworld.ts all xz`.

### Technical details
- Native build: `$CTK_THIRD_PARTY/native/xz/src-gcc/` (now `scripts/02-native-tools.sh xz`).

## Step 5: chibicc — the ILP32 port patch, a header set, and the same assembler text as gcc's chibicc

chibicc (rung 7) runs as `chibicc -cc1` on each of its 41 tests, its 9 own sources, `-E` of preprocess.c and a
generated workload: 52 runs. With the port patch (`ilp32.patch`) and a declarations-only header set (`sys/`), ctk-c's
chibicc emits exactly the assembler text of the clang reference's, and of gcc's and clang's native chibicc: 52/52
against each. ctk-c itself needed no change for this rung.

### Prompt Context
**User prompt (verbatim):** (see Step 1)
**Assistant interpretation:** Rung 7: chibicc built by ctk-c and by gcc emit the same assembler text for chibicc's
own tests and a few ladder sources.
**Inferred user intent:** A compiler as input: a strict, textual oracle for ctk-c.
**Commit (code):** (with Step 6's commit)

### What I did
- `ilp32.patch` (made with `diff -ru` against the extraction): `int64_t` for `Relocation.addend`, `Node.begin/end`,
  `eval_const_expr`, `new_ulong`; `strtoull` for integer literals; `(uint64_t)1 <<` / `(int64_t)1 <<` for bit-field
  masks; `PRId64`/`PRIu64` in codegen's `println`s; `x87_bytes()` (the host's bytes where `LDBL_MANT_DIG == 64`,
  computed from the value otherwise, rounded to nearest-even); float/double constants' comments printed from the value
  emitted (`%f`) rather than `%Lf` of the parsed long double; `sys/wait.h`, fork/exec/wait and mkstemp under
  `#ifndef __wasi__` (the driver); `SOURCE_DATE_EPOCH` for `__DATE__`, `__TIME__`, `__TIMESTAMP__` (UTC).
- `sys/`: 19 declarations-only headers (x86-64 LP64, chibicc's target) for what its tests and its own sources include.
  Checked natively that no `.file` directive of the generated assembly names a host path.
- `workload.c`: 1,000 functions made by token pasting from one template (loops, switch with a case range, structs,
  unions, compound literals, a statement expression, function pointers, doubles). 10,000 functions took gcc's
  chibicc 5.46 s and 3.3 GB (chibicc never frees); 1,000 take 0.53 s and 324 MB. The program it compiles assembles,
  links and prints `80486726`.
- Natively, the patched tree: `make -j4 test` passes (`OK`, its driver tests too); upstream's (unpatched) gcc chibicc
  emits the same text as ctk-c's patched one for 40 of 41 tests — macro.c differs only in the `__DATE__`/`__TIME__`
  bytes (58 `.byte` lines).
- `realworld.ts all chibicc`: ctk-c 4240 ms for 8994 lines; `native 52/52`, `ref 52/52`.
- `scripts/03-native-oracle.ts chibicc`: `chibicc gcc: 52/52 the same as ctk-c's`, `chibicc clang: 52/52`.
  `workload.s` is 14,935,588 bytes in both; the long double constants (`mov $9223372036854775808, %rax  # long double
  0.500000`) equal.

### Why
On wasm32 `long` is 32 bits, so unpatched chibicc is a different program there, and `%ld` with an `int64_t` is
undefined behaviour (C11 7.21.6.1p9): its output would legitimately differ from gcc's chibicc.

### What worked
- The whole oracle at the first full run after the patch compiled.

### What didn't work
- First run: `main.c:382:19: error: undefined reference to 'mkstemp'` (ctk-c) and `call to undeclared function
  'mkstemp'` (clang): wasi-libc's stdlib.h does not declare it. The second: I had put only an `error()` before the
  mkstemp call under `__wasi__`, which still compiled the call: `main.c:386:19: error: undefined reference to
  'mkstemp'`; the body is now in `#else`.
- `test/atomic.c:42: pthread_create(&thr1, NULL, add1, &x); ^ undefined variable` with my first `pthread.h` (glibc's
  brings NULL); added.

### What I learned
- chibicc's own `include/float.h` says `LDBL_MANT_DIG 53`, so the self-compiled codegen.c takes the portable x87 path.

### What was tricky to build
- Keeping the patch behaviour-preserving on x86-64: checked by chibicc's own `make test` and by upstream's output.

### What warrants a second pair of eyes
- `x87_bytes()`'s rounding for binary128 hosts (only the clang reference's chibicc takes it); no input has a long
  double literal that is inexact in double.

### What should be done in the future
- The self-compile fixpoint (chibicc built by the ctk-c-built chibicc) needs an assembler and linker: not on WASI.

### Code review instructions
- `apps/c/realworld/chibicc/{ilp32.patch,sys/,workload.c,manifest.json}`.

### Technical details
- The extraction is `_third_party/chibicc-90d1f7f-patched-<hash>/`.

## Step 6: the reproduction scripts and the native oracle (gcc and clang)

`scripts/01-reproduce.sh` runs fetch → build → run → report for the three rungs (`realworld.ts all zstd xz chibicc`),
then `03-native-oracle.ts` and `02-native-tools.sh`. The native oracle builds every program with gcc -O2 and clang -O2
from the same sources, -I and -D, runs every run in a directory filled as the harness fills it, and compares exit code,
stdout and the `outputs` with ctk-c's native-engine run. Result: every run of the three rungs equals ctk-c's, for both
compilers: zstd 14/14, xz 20/20, chibicc 52/52.

### Prompt Context
**User prompt (verbatim):** (see Step 1)
**Assistant interpretation:** "one numbered script in the ticket's scripts/ reproduces fetch → build → run → report",
and "the reference build's compressed bytes (gcc or clang, native), compared as the bytes the program writes".
**Inferred user intent:** Reproducibility, and an oracle independent of our own Wasm toolchain.
**Commit (code):** a66c922 — "CTK-023: rungs 10 (zstd 1.6.0, xz 5.8.4) and 7 (chibicc 90d1f7f) of the real-world
ladder"; 68041e3 — "CTK-023: native oracle leaves WASI stub defines out; timing run 1 and oracle results"

### What I did
- `03-native-oracle.ts` (imports the harness's `flags`, `expandSources`, `prepare`, `exec`, `pool`); results in
  `various/native-oracle-*.tsv`.
- `02-native-tools.sh`: xz's `configure && make check`, chibicc's `make test` on the patched tree, zstd's own CLI
  (its Makefile, multithreaded, with assembly) run with `--single-thread -19` on the harness's inputs and compared.

### What worked
- chibicc: `chibicc gcc: 52/52 the same as ctk-c's`, `chibicc clang: 52/52`.
- xz (first run, `various/native-oracle-zstd-xz.tsv`): `xz gcc same 20`, `xz clang same 20`; zstd's roundtrip and
  zbench the same (3 runs).
- zstd's CLI and tests after the fix below (`various/native-oracle-zstd.tsv`): `zstd gcc: 11/11`, `zstd clang: 11/11`.
- `02-native-tools.sh`: `xz: make check: # PASS: 19 # SKIP: 3 # FAIL: 0 # ERROR: 0`; `chibicc: make test on the
  patched tree: 41 test programs, OK`; `zstd: the native CLI (--single-thread -19): 6/6 compressed files equal
  ctk-c's` — zstd's own build (multithreaded library, x86-64 assembly) writes the same bytes as ctk-c's.

### What didn't work
- The first run could not build zstd's CLI and tests natively: gcc `<command-line>: error: expected identifier or '('
  before numeric constant`, clang `/usr/include/unistd.h:493:12: error: expected identifier or '('` — the manifest's
  `chown(f,u,g)=0` (a stub for WASI) rewrites glibc's declaration. The script now leaves function-like defines (stubs
  for what WASI lacks) out of the native builds.

### What I learned
- zstd's and xz's compressed bytes do not depend on the word size: wasm32 (ILP32) and x86-64 (LP64) builds agree.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- The oracle compares stdout, not stderr: zstd's tests print the word size and context sizes on stderr.

### What should be done in the future
- N/A

### Code review instructions
- `scripts/03-native-oracle.ts`, `scripts/02-native-tools.sh`, `scripts/01-reproduce.sh`.

### Technical details
- `node --conditions=ctk-source --stack-size=4000 scripts/03-native-oracle.ts [--programs a,b] zstd xz chibicc`,
  after `realworld.ts run` has written `apps/c/out/realworld/<project>/<program>/<run>/native/`.

## Step 7: timing on uu — chibicc at clang's speed, xz 2.3×, zstd 6.7×, and why zstd is slow

`tools/bench/uu.sh ladder-a ctk023-ladder-1 --workloads zstd,xz,chibicc --rounds 5` on uu's reserved CPU 15 (clock
3794-3797 MHz over the rounds, other reserved CPUs at most 0.1 % busy), commit a66c922. Results in
`various/ctk023-ladder-1.{json,md,csv,state.txt}`.

### Prompt Context
**User prompt (verbatim):** "we do want native performance measurements" (relayed by the brief; see Step 1)
**Assistant interpretation:** Time each rung's workload with ctk-c, gcc -O2, clang -O2 and clang→wasm32 on our backend.
**Inferred user intent:** Progress measured as performance against native compilers.
**Commit (code):** 68041e3 (results)

### What I did
- Workloads: zstd `zbench 8192 2` (8 MiB at levels 1, 3, 9, compressed and decompressed, twice); xz `xzbench 2048 1`
  (2 MiB at presets 1 and 6); chibicc compiling `workload.c` (1,000 generated functions). Sized natively first:
  zbench with level 15 on 8 MiB took 10.48 s with gcc, so level 15 went; xzbench on 4 MiB 4.46 s on the loaded laptop.
- Median ms of 5 rounds:

  | workload | clang | gcc | ours (clang→wasm32, our backend) | ctkc |
  |---|---:|---:|---:|---:|
  | chibicc/chibicc | 473 | 478 | 463 | 433 |
  | xz/xzbench | 824 | 860 | 1037 | 1879 |
  | zstd/zbench | 554 | 578 | 782 | 3691 |

  Relative to clang: gcc 1.01/1.04/1.04, ours 0.98/1.26/1.41, ctkc 0.92/2.28/6.66 (geometric means 1.032, 1.203,
  2.406).
- Looked for zstd's gap with callgrind on the laptop (perf is not allowed: `perf_event_paranoid` 4 on the laptop, uu
  and bling): `zbench 1024 1` runs 1,999,726,344 instructions in ctk-c's build and 606,593,439 in clang's (3.3×).
  ctk-c's hottest functions, named from the program's `names` map: `ZSTD_RowFindBestMatch` 33.1 %, `main` 9.4 % (the
  bitwise CRC of zbench, the same work in every build), `ZSTD_count` 7.7 %, `ZSTD_hashPtrSalted` 4.9 %,
  `ZSTD_row_getMatchMask` 3.7 %.

### Why
The workloads are the timed part of each manifest (`tools/bench`'s programs).

### What worked
- Every cell's result equals its expected one (the workloads' checks).

### What didn't work
- N/A

### What I learned
- zstd's speed rests on inlining: `ZSTD_count`, `ZSTD_hashPtrSalted` and `ZSTD_row_getMatchMask` are small `MEM_STATIC`
  helpers clang inlines, and `ZSTD_RowFindBestMatch` is a `FORCE_INLINE_TEMPLATE` (always_inline) that zstd
  specializes by calling it with constant `mls` and `rowLog` from generated wrappers. ctk-c's build keeps them as calls
  and one generic `ZSTD_RowFindBestMatch`: mid's inliner (`packages/mid/src/opt/inline.ts`) inlines by size only and
  does not honour `always_inline` (ctk-c's preprocessor only answers `__has_attribute(always_inline)`).
- chibicc is slightly faster from ctk-c than natively. My guess, not measured: chibicc never frees, and on wasm32 its
  pointers, and so its 324 MB working set, are half the size.

### What was tricky to build
- Mapping callgrind's addresses to C names: `nm ctkc.so` gives `__ctkw_f<index>`, the index is the program's function
  index, and the mid file's `module.names.$map` names it.

### What warrants a second pair of eyes
- N/A

### What should be done in the future
- Honour `always_inline` in mid's inliner (inline regardless of size, as `noinline` is honoured), then re-time zstd.
  It is an optimizer change, gated by Csmith and the full gate, so I left it out of this rung's work.

### Code review instructions
- `various/ctk023-ladder-1.md`.

### Technical details
- `valgrind --tool=callgrind … apps/c/out/native/ctkc-wasi --dir D …/zbench/ctkc.so zbench 1024 1`, then
  `callgrind_annotate`.

## Step 8: the first affected gate — realworld-rt/xz fails in the register allocator; merge of main (8ac0ded)

`npm run gate -- affected --base 8bd378d` (run ladder-a-20261207-153446-409e, tree 6948fe5fd410, HEAD 68041e3): 29
of 30 suites pass, among them the three new native suites and their round-trip twins for zstd and chibicc
(`realworld/xz/native xz/native 20, xz/ref 4 (16 known failures)`, `realworld/zstd/native zstd/native 14, zstd/ref 14`,
`realworld/chibicc/native chibicc/native 52, chibicc/ref 52`), and `test/apps/c: checks-off 201, checks-on 201`. One
fails: `FAIL uu realworld-rt/xz/native xz/native 0, xz/ref 4 (16 known failures)` — every program's module through
the structurizer (`--roundtrip`) fails to compile on the native engine with `lzma_decode: no register left for a value
that cannot be spilled (%20633)`. Then the coordinator asked for a merge of origin/main (8ac0ded: PR #18, and PR #19,
which moved apps/wasm's backends to packages/backend and added apps/gb).

### Prompt Context
**User prompt (verbatim):** (see Step 1); the coordinator: "Please merge `origin/main` (8ac0ded, PRs #18 and #19) into
your branch at your next coherent point, before you go much further."
**Assistant interpretation:** Fix the allocator failure properly (it is a backend bug, not xz's), with a test that
fails without the fix; merge main first so the fix lands in packages/backend.
**Inferred user intent:** The ladder's rungs pass on every path the gate runs; the branch stays mergeable.
**Commit (code):** 9c34a92 — "CTK-023: apps/c's test count 201 (two new tests); diary steps 6-7"; 35e01c4 — the merge
of origin/main (no conflicts; `npm install` after it).

### What I did
- Reproduced on the laptop: `realworld.ts run xz --roundtrip --programs xzfiles --no-reference`, then apps/c's
  `compileNative` on `ctkc.rt.wasm`: the same error, in 43 s. Then with one translation unit: ctk-c -nostdlib of
  `lzma_decoder.c` (with wasi-libc's headers by -I) and a main that takes `lzma_lzma_decoder_init`'s address: the same.
- Instrumented the throw (not committed): the stuck values are reloads in one block, at the end of a jump to a loop
  header whose parameters are all spilled already, `jump loop226()`. Its tail is a long run of `reload slot=A` …
  `spill %r, B`: edge stores from slot to slot, where the store to B waits for a reload of B that comes later, which
  waits for its own store, and so on. `relieve` moves a stuck reload's store up to the reload only when nothing
  between reads or writes the store's slot, so it moved none; allocation failed in round 4. The trace with the fix
  (below): `RELIEVE lzma_decode round 2 stuck 4050 spilledNodes 354`, then round 3 `stuck 18`, then success.
- The fix (packages/backend/src/common/regalloc.ts, `relieve`): a stuck reload moves down instead, to just before its
  first use, past values that do not write its own slot. A chain then becomes reload, store, reload, store; a cycle
  keeps one value live. Only rounds that would fail run `relieve`, so every function that allocated before allocates
  as it did.
- A synthetic reproduction from C: a generated resumable decoder (a switch on the saved state into case labels inside
  nested loops, as lzma_decode's resumable range coder is written) failed the same way on the first try (`run: no
  register left for a value that cannot be spilled (%17892)`) and allocated with the fix.

### What didn't work
- Wasm-level generators (a loop permuting 40 locals, shift registers, nested joins with rotations, a loop around a
  br_table state machine) never reached `relieve` at all: the failure needs the structurizer's output for an
  irreducible C control flow.
- `pkill -f native.test.ts` was refused by the permission classifier (it could match other agents' processes); I
  stopped my own background tasks by id instead.

- The test: the C program is the generator's output (CTK-023's `scripts/04-resumable-gen.py 1 24 60`), committed as
  `apps/c/test/resumable/resumable.c` (Python's random, so the test does not regenerate it); `native.test.ts` compiles
  it with ctk-c, through the structurizer (`wasmBinary`), with the native backend, runs it and expects `3943376666`,
  which gcc -O2 and clang -O2 print (and gcc -O0 with -fsanitize=undefined,address, cleanly). Without the fix (an
  environment switch, removed before the commit): `fail 1`, `Error: run: no register left for a value that cannot be
  spilled (%17892)`; with it `pass 1` in 24 s. A TypeScript port of the generator (an LCG) gave programs that the
  allocator handled or that took minutes to compile (seed 1 of 20 variables and 40 resume points: 117 s), so the
  fixture is the Python one.
- The sinking runs only in a `relieve` call that changed nothing else (`done ? [] : reloads`), so a round that
  `relieve` could already help is handled exactly as before. lzma_decoder.c alone compiles with it (`ok`).
- Commit 5f9895c — "backend regalloc: relieve moves a stuck reload down to its store when nothing else helps".
  After the merge the backend is packages/backend: the fix is in `packages/backend/src/common/regalloc.ts`.

### What warrants a second pair of eyes
- Moving a reload down is legal only while no store to its slot is passed; spill slots belong to the allocator, so
  nothing else (calls, memory accesses) writes them.

## Step 9: the affected gate passes; merge of main (e822d43, CTK-025's apps/c/src layout)

`npm run gate -- affected --base 8ac0ded` on 5f9895c (run ladder-a-20261207-162503-9bb6): `gate affected: PASS: 39
jobs on uu, bling, 95 records, 434158 passed, 9316 skipped; 14 min 29 s`. Among them `realworld-rt/xz/native xz/native
20, xz/ref 4 (16 known failures) 14 min 05 s` (the suite that failed in Step 8), `test/apps/c: checks-off 202,
checks-on 202`, `test/packages/backend: checks-off 10, checks-on 10`, `test/apps/wasm: checks-off 257, checks-on 257`
(bling), and the zstd and chibicc suites as before. The laptop's own `realworld.ts all xz --roundtrip --no-reference`
gave `20/20`, failures "None.".

### Evidence and commits
- 7221a6e: gate minutes as measured (xz 10: its round-trip suite took 14 min with the other suites beside it; zstd 7).
- e03e7b6: merge of origin/main e822d43 (PR #20, CTK-025: `apps/c/src` in front/, sema/, lower/, link/, run/). No
  conflicts; my `-D` change followed `pp.ts` to `src/front/pp.ts`; `npm install`; `npm run check` in apps/c clean.
- The rungs' documentation is in `apps/c/docs/testing.md` (the real-world section: the projects, the gate's counts, a
  paragraph on the three rungs), as the coordinator asked.

### Noteworthy decisions or failures
- The gate base is now e822d43.

### Remaining requirements and next action
- One `npm run gate -- full`; Csmith on the final tree (native); the final report.

## Step 10: Csmith on the final tree; the full gate (a timeout for xz's round trip)

Csmith (CTK-011's `40-csmith.ts`, native only, through CTK-015's `scripts/18-uu-csmith-detached.sh start . ctk023-cs
ctk023-cs2 5230000 400 1`, tree 594aa97 plus the script fix): `csmith: 400 generated, 70 discarded, 330 agreed, 0
differed, 0 UBError, 0 crashed, 0 refused, 0 timed out`. The first full gate on 594aa97 (run
ladder-a-20261207-164026-80de): `gate full: FAIL: 49 jobs on uu, bling, 107 records, 434494 passed, 9316 skipped, 1
failing verdicts; 24 min 42 s` — the one failure `realworld-rt/xz/native on uu: timed out after 1201 s`.

### Prompt Context
**User prompt (verbatim):** (see Step 1)
**Assistant interpretation:** "at the end, one `npm run gate -- full`", and Csmith on the final tree, since the
compiler changed.
**Inferred user intent:** No regression anywhere from the rungs' fixes.
**Commit (code):** 0e136fe — "CTK-011's Csmith script: imports from apps/c/src's new layout"; c6f76e1 — "gate: a
realworld project may set its own timeout; xz's is 45 min"

### What I did
- The first Csmith start died at once: `ERR_MODULE_NOT_FOUND`, `url: 'file:///home/manuel/ctk-uu/ctk023-cs/apps/c/src/native.ts'`
  — CTK-025 moved apps/c/src's engines to `run/` and `lower.ts` to `lower/`, and CTK-011's script still imported the
  old paths. Fixed its imports (native, wasi → run/interp, rv32emu, midfile, lower); three seeds agreed locally, then
  the campaign ran.
- realworld-rt/xz/native took 14 min in the affected gate and passed 20 min under the full gate with Csmith beside
  it (uu's load average 26). The native suites' timeout is a fixed 20 min; `REALWORLD` entries may now set their own
  (`timeout`), xz's 45, its minutes 12.

### What should be done in the future
- xz's round-trip suite compiles liblzma 19 times (once per program), each with lzma_decode through the structurizer
  and the native backend (about 40 s): a cache of native modules by content, or one liblzma per project, would cut
  it to a minute.
- Other tickets' scripts still import apps/c/src's old paths (CTK-006's 25 and 29, CTK-008's 01, 02, 04, 14, 15, 21,
  26, CTK-011's 50); I fixed only the Csmith script I needed.

## Step 11: the full gate passes on c6f76e1

`npm run gate -- full` (run ladder-a-20261207-170523-c4bf, tree 30239a0ecb9d, HEAD c6f76e1): `gate full: PASS: 49
jobs on uu, bling, 109 records, 434518 passed, 9316 skipped; 18 min 47 s`.

### Evidence and commits
- `test/apps/c checks-off 202 (1 skipped), checks-on 202 (1 skipped)`; `realworld/chibicc/native chibicc/native 52,
  chibicc/ref 52`; `realworld/xz/native xz/native 20, xz/ref 4 (16 known failures) 7 min 32 s`; `realworld/zstd/native
  zstd/native 14, zstd/ref 14 8 min 20 s`; the round-trip twins the same, `realworld-rt/xz/native` in 18 min 07 s
  (within its new 45 min).
- Csmith on the final compiler (Step 10): 330 agreed, 0 differed.

### Noteworthy decisions or failures
- Not pushed, no PR (the brief).

### Remaining requirements and next action
- Honour `always_inline` in mid's inliner (zstd's 6.7× against clang), then re-time; a faster xz round-trip suite
  (Step 10); the old import paths in other tickets' scripts.
