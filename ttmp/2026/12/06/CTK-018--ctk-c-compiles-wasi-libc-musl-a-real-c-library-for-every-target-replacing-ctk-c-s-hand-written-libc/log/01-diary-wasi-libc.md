---
Title: 'Diary: wasi-libc compiled by ctk-c'
Ticket: CTK-018
Status: active
Topics:
    - c-compiler
    - libc
    - wasm
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "The CTK-018 agent's diary: wasi-libc (musl) compiled by ctk-c, linked as a static archive, replacing apps/c/libc."
LastUpdated: 2026-12-07T00:02:33.887326343-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: wasi-libc compiled by ctk-c

Chronological, oldest first. Worktree `compiler-toolkit-wt/wasi-libc`, branch `ctk-018/wasi-libc` (from
`ctk-015/p3-c-to-mid` at 37eb0e8 plus the ticket commit f398270).

## Step 1: The brief, the pinned release, and what wasi-libc's build really is

I read the brief, the design doc, AGENTS.md, apps/c's README, `link.ts`, `index.ts`, `resolve.ts`, `cli.ts`, the
reachability part of `lower.ts`, and the end of CTK-015 phase 3's diary; then fetched the newest wasi-libc release and
looked at its build before writing any code, because the design doc said to check its build files against reality.

The build is CMake (not a Makefile) since well before the pinned release, and its `expected/` check files are where
the design doc says. A clang build of the pinned source (allowed by the brief: a native build of a vetted release)
gives the exact source list as CMake evaluates it (`compile_commands.json`) and reproduces
`expected/wasm32-wasip1/defined-symbols.txt` exactly, so it is both the source list's origin and the symbol oracle.

### Prompt Context
**User prompt (verbatim):** "ok, new docmgr ticket + design-doc + worktree + subagent for Option A. Then implement,
commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)"
**Assistant interpretation:** (the coordinator's brief) implement CTK-018: ctk-c compiles wasi-libc from a pinned
release, links it with static-archive semantics, and replaces `apps/c/libc` on every target, phases L1–L5 of the
design doc, with the gates of its §8.
**Inferred user intent:** a real C library (musl) under every program ctk-c builds, so that programs past Lua
(CPython, …) compile, with musl's behaviour as the reference instead of our hand-written approximation.
**Commit (code):** none yet.

### What I did
- Pin: `gh api repos/WebAssembly/wasi-libc/tags` lists `wasi-sdk-34` as the newest tag; its commit 2e6fb9d is dated
  2026-08-19, far more than 7 days ago. The GitHub source archive
  `https://github.com/WebAssembly/wasi-libc/archive/refs/tags/wasi-sdk-34.tar.gz` has sha256
  `21bc47f96cf0eb535e532697dce4cdfdbc91f59223bdc00d8495d191888c5fe8` (2,675,372 bytes), downloaded to
  `$CTK_THIRD_PARTY/archives/wasi-libc-wasi-sdk-34.tar.gz`.
- libc-test: wasi-libc's `test/CMakeLists.txt` pins `LIBC_TEST_COMMIT 18e28496adee3d84fefdda6efcb9c5b8996a2398` of
  `bytecodealliance/libc-test` (commit dated 2022-08-03). Its archive
  `https://github.com/bytecodealliance/libc-test/archive/18e28496adee3d84fefdda6efcb9c5b8996a2398.tar.gz` has sha256
  `5838fed9a3a46c845359e5bc18173624e431ce46eee6c645e49948c8578bc099` (951 entries). We pin the same commit wasi-libc's
  CI uses, so the "same pass list as clang's" is measured on the same tests.
- Extracted wasi-libc into a new directory (`_third_party/wasi-libc-inspect/`) and read the build:
  `CMakeLists.txt`, `libc-top-half/CMakeLists.txt`, `libc-bottom-half/CMakeLists.txt` (and its `clocks`, `mman`,
  `getpid`, `signal` subdirectories), `dlmalloc/`, `fts/`, `cmake/*.cmake`, `cmake/scripts/run-check-symbols.cmake`,
  `test/CMakeLists.txt`.
- `scripts/01-clang-reference-build.sh ARCHIVE OUT`: checks the sha256, extracts into `OUT/src` (CMake writes into
  its source tree: `wasi-wits.cmake` configures a `.wit` file there), configures with clang-18, `-DTARGET_TRIPLE=
  wasm32-wasip1 -DBUILD_SHARED=OFF -DBINDINGS_TARGET=OFF -DCMAKE_EXPORT_COMPILE_COMMANDS=ON`, and builds only the
  static archives and start files with ninja -j4 (nothing that downloads: compiler-rt, wasm-tools and wit-bindgen are
  ExternalProjects of targets not built). 7.4 s wall, 1105 ninja steps.
- Defined symbols of the clang build, computed as `run-check-symbols.cmake` does (every `*.a`/`*.o` of the sysroot
  except `libsetjmp.a`/`libdl.a`, `llvm-nm --defined-only`, lines with ` [A-Z] `, minus `__wasilibc_assert_*`,
  `__wasm_(g|s)et_(stack_pointer|tls_base)`, `__wasm_init*`, `__cabi_realloc_impl`): identical to
  `expected/wasm32-wasip1/defined-symbols.txt` (1398 symbols, `diff` empty).

### Why
- A CMake evaluator of our own would be fragile (globs, `list(REMOVE_ITEM)`, per-target definitions, three builds of
  the printf/scanf sources). CMake's own `compile_commands.json` is the release's build files evaluated by their own
  tool; a ticket script turns it into a committed member list that ctk-c's library build reads, so building the
  library needs neither cmake nor clang.

### What worked
- The reference build and the symbol check, first time.

### What didn't work
- N/A.

### What I learned (where reality differs from the design doc)
- **The build is CMake** (`cmake_minimum_required(VERSION 3.26)`), not a Makefile.
- **The wasip1 members**, from `compile_commands.json` (static object libraries only): libc.a = bottom-half 90
  (one of them `sources/__cabi_realloc_wrapper.S`, an empty file) + top-half 761 + printscan-default 6 + bulk-memory 3
  + dlmalloc 1 + fts 1 = 862 objects (`llvm-ar t libc.a | wc -l` = 862); start files `crt1-command.c`,
  `crt1-reactor.c`; the alternative printf/scanf builds `libc-printscan-long-double.a` (6) and
  `libc-printscan-no-floating-point.a` (6); the emulation libraries signal (1 + 2), mman (1), process-clocks (3),
  getpid (1). `libsetjmp.a` (`musl/src/setjmp/wasm32/rt.c`, needs Wasm exception handling) and `libdl.a` are outside
  the symbol check.
- **printf/scanf are built three times** with different definitions: the default libc.a has
  `__wasilibc_printscan_no_long_double` (no `long double` conversions). With decision 1 (`long double` is `double`)
  the long-double variant costs nothing; to decide when it compiles.
- **musl's `bits/alltypes.h`** is generated with `sed -f musl/tools/mkalltypes.sed` from two `.in` files (three
  substitution rules; we do it in TypeScript rather than run a sed script from the archive), and `wasi/version.h`
  with `configure_file`. wasm32's `alltypes.h.in` gets `wchar_t`, `wint_t`, `max_align_t` from `<stddef.h>` with
  `__need_wchar_t`/`__need_wint_t`/`__need_max_align_t`: ctk-c's `stddef.h` must honour clang's `__need_*` protocol.
- **musl's `arch/arm/bits/float.h`** is exactly decision 1's header (`LDBL_MANT_DIG 53`, `LDBL_MAX_EXP 1024`, …), in
  the same pinned tree: the arch variant can take it instead of `arch/wasm32/bits/float.h`, without new text.
- **The test subset:** 44 libc-test `functional/*` tests (one, `strtold.c`, linked with
  `-lc-printscan-long-double`) and about 80 of wasi-libc's own `test/src/*.c` for wasip1 (many need a directory
  mounted as `/`, a few `argv`, `env`, `-D_WASI_EMULATED_*` plus a library; `setjmp.c` needs clang 20 and Wasm
  exceptions).

### What was tricky to build
- N/A yet.

### What warrants a second pair of eyes
- Pinning a GitHub *source archive* by sha256: GitHub has changed archive bytes before (2023). If that happens again
  the fetch refuses and the pin needs a new hash; the content is the tag's either way.

### What should be done in the future
- N/A.

### Code review instructions
- `scripts/01-clang-reference-build.sh`; rerun it into a new directory and compare its defined symbols with the
  expected file as above.

### Technical details
- Laptop toolchain: clang 18.1.3, cmake 3.28.3, ninja, llvm-ar/llvm-nm 18; no `wasm-ld` (only archives and objects
  are built, nothing is linked).

## Step 2: The coordinator's correction of the gates

The coordinator relayed a correction the user agreed to, before any code: run what a change reaches, and the full gate
once, at the end of L4.

### Prompt Context
**User prompt (verbatim):** see Step 1. The coordinator, mid-task: "A correction to your brief's gates; the user
agreed. Run what your changes reach, and leave the full gate for the end of L4. **What a libc change reaches:** apps/c's
tests; c-testsuite and GCC torture; the real-world ladder; the bench's ctk-c builds; Csmith. **It does not reach the
spec suites** (they don't use the libc), so skip them unless you change `apps/wasm/src` or `packages/*`. **AArch64 on
bling:** only once, at L4, for the ctk-c bench builds. **During L1–L3,** local tests and libc-test are enough. The
uu-scale suites matter from L4 on. **Once your branch has `tools/gate`** (…), use `npm run gate -- affected --base
ctk-015/p3-c-to-mid`. … Run the full gate (`npm run gate -- full --with realworld`) once, on the final L4 tree. uu is
shared by four agents: keep your jobs few."
**Assistant interpretation:** L1–L3 are gated locally (apps/c tests, libc-test); uu, bling and Csmith from L4.
**Inferred user intent:** less machine time spent on checks a libc change cannot affect.

### Evidence and commits
- N/A (a plan change).

### Noteworthy decisions or failures
- Spec suites skipped unless `apps/wasm/src` or `packages/*` change.

### Remaining requirements and next action
- L1: the pinned fetch in apps/c, the member list, the sysroot, the driver.

## Step 3: L1 — every member compiles (884 of 884, 0 refused)

The member list, the sysroot and a check driver came first (`apps/c/libc/{fetch,members,sysroot,build}.ts`), then the
front-end gaps, one group at a time, by the check's grouped error messages. The first check compiled 358 of 885
non-assembly members; the gaps were the ones the design doc expected (weak, alias, constructors, TLS, builtins) plus
three it did not list: `_Complex` (63 members), variable length arrays and two `asm` forms. All are fixed in ctk-c;
no wasi-libc file is touched. Two members are excluded, with reasons, and the design doc is corrected where the release
differs from what it guessed.

"Compiles" here means: preprocess, parse, analyse, lower every function (`lower(..., { everything: true })`), then
`tk.std.verifySSA` and `verifyMid` on the result. Nothing is linked or run yet (L2).

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** phase L1 of the design doc: every member of the wasip1 build compiles with ctk-c.
**Inferred user intent:** the library is built completely, not a hand-picked subset.
**Commit (code):** c67603c — "ctk-c: what wasi-libc's members need from the front end (CTK-018 L1)"; 5fdbda5 —
"ctk-c: the pinned wasi-libc, its member list and sysroot, and a member check (CTK-018 L1)"

### What I did
- `scripts/01-clang-reference-build.sh`: clang 18 builds the pinned source (CMake, `-DTARGET_TRIPLE=wasm32-wasip1`,
  ninja `-j4`, the archives and start files only) into `_third_party/wasi-libc-ref-clang`; its defined symbols equal
  `expected/wasm32-wasip1/defined-symbols.txt` (1398).
- `scripts/02-member-list.ts`: reads that build's `compile_commands.json`, maps each CMake target to its archive,
  writes `apps/c/libc/members.json` (886 members: `c` 862, `c-printscan-long-double` 6,
  `c-printscan-no-floating-point` 6, `crt1-command` 1, `crt1-reactor` 1, `dl` 1, `setjmp` 1,
  `wasi-emulated-getpid` 1, `wasi-emulated-mman` 1, `wasi-emulated-process-clocks` 3, `wasi-emulated-signal` 3).
- `libc/sysroot.ts`: the headers as CMake lays them out, written by our code from the pinned tree (204 of 205 identical
  to clang's sysroot; `bits/float.h` differs on purpose, decision 1).
- `libc/build.ts --check` (`npm run libc:check`), and the front-end gaps below, each with a test in
  `apps/c/test/gnu-c.test.ts` (expected values from gcc, see "What didn't work").

The gaps (construct — members — fix — test). Counts are from the first check unless noted:

| Construct | Members | Fix | Test |
|---|---|---|---|
| A lone `'` in a skipped group: `#error … doesn't yet support wasm64` under `#ifndef __wasm32__` (`wasi/wasip1.h:31`) | 173 ("missing terminating ' character") | `lex.ts`: an unterminated quote becomes an `other` token and lexing goes on; `pp.ts` fails only if such a token reaches the output | "headers" |
| stddef.h's `__need_wchar_t`/`__need_wint_t`/`__need_max_align_t` (`arch/wasm32/bits/alltypes.h.in:15–31`) | 107 (`wctype.h:40`: "expected ';' after declaration before 'towctrans'", `wint_t` unknown) | `include/stddef.h` rewritten in clang's protocol | "headers" |
| `__attribute__((alias))` with `weak` (musl's `weak_alias`; `dlmalloc.c:96`, `reallocarray.c:14`, `crypt_r.c:23`) | 94 | sema: `weak`, `alias`, `constructor(prio)` attributes; aliases resolved at the end of the unit, after tentative definitions (the second check's `environ.c`: "alias '_environ' must point to a defined variable or function ('__wasilibc_environ')", a tentative definition); `link.ts`: user beats library, strong beats weak, two weak → the first; constructors sorted by priority into a synthesized `__wasm_call_ctors` | "alias", "weak", "constructors" |
| `_Complex` (`complex.h:16`; musl `src/complex/*`, `complex-builtins.c`) | 63 | `types.ts` `complexOf`: one interned two-part aggregate per part type; parser: `_Complex` specifiers, GNU imaginary constants (`1.0i`, `2.0fi`); sema: conversions (6.3.1.6/7), usual arithmetic, `+ - * / == !=`, unary `- + ~`, `op=` (on an lvalue without side effects), returns, initializers (parts folded, no brace elision into a complex), `__builtin_creal/cimag[fl]`, `__builtin_complex`, `classify_type` 9; a `cplx` TExpr lowered in `lower.ts`; complex×complex and complex÷complex call `__mul[sd]c3`/`__div[sd]c3` (Annex G; they go into the overlay at L2) | "complex types" |
| An extern variable defined in another member (`_CLOCK_REALTIME`, `__header_time.h:17`) | 42 ("undefined reference") | `lower`'s `everything` option: a member compile keeps every definition and lets undefined variables be (address 0, not laid out); the linker symbols `__heap_end`, `__stack_low`, `__stack_high`, `__global_base` join `__heap_base`/`__data_end` | via the check |
| `_Thread_local` (`errno.h:27`) | 34 | accepted; one thread, an ordinary object | "_Thread_local" |
| Builtins: `__builtin_wasm_{min,max}_f{32,64}` (`fmin-fmax.c`), `copysignf` (`math-builtins.c`), `isfinite` (`finite.c`), and in the second check `__builtin_umull_overflow` (`reallocarray.c`) | 11, then 12 | added: `isfinite`, `isnormal`, `fpclassify`, the six quiet comparisons, wasm min/max (NaN-propagating), typed `__builtin_[su](add\|sub\|mul)(l\|ll)?_overflow`, the `l`/`f` forms of `sqrt`/`fabs`/`floor`/`ceil`/`trunc`/`nearbyint`/`rint`/`copysign`, `infl`/`huge_vall`/`nanl`, `flt_rounds` (1), `assume` | "classification…", "typed overflow" |
| A braced string initializer, `static const char xdigits[17] = { "0123456789ABCDEF" };` (`vfprintf.c:170`, `regerror.c:13`) | 1, then 4 | sema `initializer` | "headers" |
| Variable length arrays: locals in `pselect.c:30`, `ppoll.c:18`; a pointer to one in `lsearch.c:7` | 1, then 3, then 5 (the output names 3) | `types.ts`: an array's `vla` (a hidden `size_t` local evaluated at the declarator), `runtimeSized`; sizeof at run time; `ptradd`/`ptrdiff` scaled by a run-time size; `lower.ts`: allocated below the stack pointer as `alloca` does, freed at the end of the block and on `break`/`continue` out of it (a `goto` out frees at return) | "variable length arrays" |
| `asm`: an empty barrier (`explicit_bzero.c:7`), reading `__stack_pointer` (`__init_tls.c:55`) | 1, then 2 | `parse.ts` `asmStmt`; sema: the empty template evaluates its inputs, the `global.get __stack_pointer` template is `__builtin_frame_address(0)`; anything else is still refused | "asm" |
| `__builtin_wasm_throw` (`setjmp/wasm32/rt.c`, `libsetjmp.a`) | 1 | not added: the member is excluded (below) | — |

Excluded (`libc/members.ts` `EXCLUDED`, design doc §4):
- `libc-bottom-half/sources/__cabi_realloc_wrapper.S`: an empty file (0 bytes); clang's object of it defines no
  symbols (`llvm-nm-18`: "no symbols").
- `libc-top-half/musl/src/setjmp/wasm32/rt.c`: `libsetjmp.a`, the runtime of LLVM's setjmp lowering with Wasm
  exceptions. ctk-c lowers `setjmp`/`longjmp` itself; its runtime goes into the overlay. It is not in
  `defined-symbols.txt` (that list is `libc.a`'s).

Check progression: 358 of 885 → 800 (85 refused) → 815 (70) → 875 (10) → 884 (1) → with the exclusions, 884 of 884,
0 refused, 2 excluded (`npm run libc:check`, 11.3 s on the laptop, not a timing).

### Why
- The design doc's L1 bar is "every member compiles, 0 refused": a library missing members fails programs in ways the
  gates may not see.
- Complex numbers and VLAs are C99/C11 features ctk-c should have anyway; the exclusions are the only members whose
  job ctk-c does differently.

### What worked
- Grouping the check's errors by message (names quoted out) made each round one feature.
- `npm run check`: clean. apps/c tests: plain 182 of 183 (the one failure, the complex designator test, fixed and
  `gnu-c.test.ts` rerun, 10 of 10); `TK_CHECKS=1`: 183 of 183.
- The VLA test checks the freeing: with the block's stack pointer reset disabled by hand, it fails (64 KB stack, 18 MB
  of arrays over the loop); lower.ts was restored from a copy afterwards (`git diff` showed only the intended change).

### What didn't work
- `npx tsc -p tsconfig.json`: `src/link.ts(126,125): error TS2322: Type 'string | number | null' is not assignable to
  type 'null'.` (merging `ctor` in the attribute loop); merged separately.
- `explicit_bzero.c:7:10: error: expected '(' before 'volatile'`: `__volatile__` is not an `id` token; `asmStmt` now
  checks the qualifiers by text.
- `TypeError: f64.ne takes 2 args, got 1` (lower.ts `cplx`, `a == 1.0` with a real operand): the missing imaginary
  part is now a 0 constant.
- After the first complex version: 5× "returning 'double _Complex' from a function with incompatible result type 'long
  double _Complex'" (`ccoshl.c:6`), 3× "assigning to 'double _Complex' from incompatible type 'double'"
  (`catan.c:75`), 1× "invalid operands to binary expression ('double _Complex' and 'int')" (`csqrt.c:98`,
  `result *= 2`): returns, assignment and `op=` took the struct path; fixed.
- A static `double _Complex h = 3.0 + 4.0i;` and `float _Complex arr[2] = { 1.0f, 2.0fi };`: "initializer element is
  not a compile-time constant" (`cx3.c:2:41`, `3:40`): the sum was not folded, and brace elision went into the complex
  aggregate; fixed (parts folded; a complex is a scalar for elision).
- My own first test expectations were wrong where I worked them by hand: the VLA program prints `4579422`, not my
  `4594500`; `fpclassify` with the arguments I passed gives `1432`, not `43210`; and `__builtin_umull_overflow(0x10000ul,
  0x10000ul, …)` overflows only where `unsigned long` is 32 bits (wasm32), not on x86-64 gcc. Every expected value in
  `gnu-c.test.ts` now comes from gcc's run of the same program (the wasm-only builtins written out as the Wasm spec
  defines them for that run); the overflow test uses `umul`.
- The weak test returned 11, not 22: `constValue` folded the truth of any address to true, so `if (weak_fn)` was always
  taken. `truth()` in sema now leaves an undefined weak symbol's address unknown.
- Test harness slips: `LinkError: unknown import env.memcmp` (the freestanding test host has no libc) and
  `incompatible import type: env.print_double is [f64] -> [], not [] -> [i32]` (undeclared host functions); fixed in
  the test.

### What I learned
- wasi-libc's headers rely on a compiler-provided `stddef.h` with the `__need_*` protocol, and on a preprocessor that
  ignores a lone quote in a skipped group (C11 6.4p3 makes it undefined; clang and gcc accept it).
- musl's complex code uses `long double` functions as wrappers (`ccoshl` returns `ccosh(z)`), which needs the
  complex conversions at returns: with `long double` = `double` they are no-ops in value but not in type.

### What was tricky to build
- VLAs: the size is evaluated once at the declarator (a hidden local), but a pointer to a VLA (`char (*p)[width]`)
  needs the element size at every `p[i]` and `p - q`; ptradd and ptrdiff carry the size expression.
- Complex values are memory (the address of two parts), so each result takes a frame slot; a product of two complex
  operands goes through an sret helper call; one with a real operand scales both parts (Annex G).

### What warrants a second pair of eyes
- The `cplx` lowering allocates a slot per operation; fine for musl's complex code, maybe not for hot loops.
- `op=` on a complex lvalue with side effects is refused rather than evaluated once.
- A `goto` out of a VLA's block does not give the stack back until the function returns.

### What should be done in the future
- The overlay must define `__muldc3`, `__mulsc3`, `__divdc3`, `__divsc3` (C11 Annex G.5.1's examples), and setjmp.
- Defined-symbols oracle (§8.1) at L2, when the archive index exists.

### Code review instructions
- Start with `apps/c/test/gnu-c.test.ts`, then `sema.ts` (`symAttrs`, `complexBinary`, `convert`, `truth`, `asm`,
  VLA parts of `derive`/`decl`/`sizeExpr`), `link.ts` (weak/alias/ctors), `lower.ts` (`cplx`, VLA in `decl`/block,
  `nullFuncs`, linker symbols).
- `npm test -w apps/c`; `npm run libc:fetch -w apps/c && npm run libc:check -w apps/c`.

### Technical details
- Run: `node --conditions=ctk-source --stack-size=4000 libc/build.ts --check` → `compiled 884 of 884 (0 refused; 2
  excluded, libc/members.ts) in 11.3 s`.

## Step 4: The user's decision — native only by default

The coordinator relayed a decision of the user's while L1 was finishing. It replaces the engine lists of the brief and
of Step 2.

### Prompt Context
**User prompt (verbatim, as relayed by the coordinator):** "skip the rv32 emulator and interpreter unless explicitly
requested", then "native only by default".
**Coordinator's message:** "libc-test, c-testsuite, torture and the real-world ladder run on native x86-64 only. No
interpreter or rv32emu runs unless the user asks. AArch64 on bling (native) stays, once, at L4. Pass `--engines native`
to the harness and corpus scripts. … One consequence for you: the interpreter was the check that raises `UBError`.
Native runs won't find undefined behaviour in musl's code. That's accepted; note it in the design doc's §8."
**Assistant interpretation:** every run of libc-test and the corpora uses `--engines native`; L2's "hello world …
on interp, native and rv32emu" becomes native; apps/c's own `npm test` is unchanged.
**Inferred user intent:** spend machine time where the product runs (native), not on the slow engines.

### Evidence and commits
- Design doc §8.2, §8.3 (an "Engines" item with the user's words and what is given up: no `UBError` checks of musl's
  code), and §9's L2 row, changed in the commit with this entry.

### Noteworthy decisions or failures
- UB in musl's or wasi-libc's code as ctk-c compiles it is not looked for; output comparisons still catch UB that
  changes a result.

### Remaining requirements and next action
- L2: the archive index and member selection, the overlay (setjmp, the Annex G helpers, `__ctk_overflow`), `main`
  renaming, the hosts' missing WASI calls; hello world, `printf` of floats, files and `qsort` natively.
