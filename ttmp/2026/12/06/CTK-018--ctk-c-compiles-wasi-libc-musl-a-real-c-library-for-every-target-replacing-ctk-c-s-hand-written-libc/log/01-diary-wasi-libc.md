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

## Step 5: L2 — the archive, the overlay, and the first programs on wasi-libc

ctk-c now links wasi-libc as a static archive: an index records what each member defines (strong or weak) and uses,
and a program takes the members its undefined symbols need, transitively, by wasm-ld's rules. Hello world and the
library's own test programs (`apps/c/test/libc`, expected outputs from gcc + glibc) run natively; 9 of 17 match glibc's
output exactly, and every remaining difference is explained below (musl's legitimate behaviour, or a test of the old
library's internals). Getting there found five real problems, four in ctk-c and one in how members found a header.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** phase L2: index, selection, linking, overlay, `__wasm_call_ctors`, hosts; hello world,
`printf` of floats, files and `qsort` natively (Step 4).
**Inferred user intent:** programs build against wasi-libc without compiling all of it each time.
**Commit (code):** a2a44f5 — "ctk-c: wasi-libc as a static archive; programs link the members they need (CTK-018 L2)"

### What I did
- `src/archive.ts` (node-free): `unitSymbols(unit)` (defs with weakness; refs without weak references and without the
  host's `import_module` functions), `selectMembers(lib, units, main)` (first definer in archive order, weak refs take
  nothing, the start file when there is `main`). `compileProgram` accepts a `Library` beside the old source list
  (which goes at L4). `link.ts` `wasiMain`: the program's `main` links as `__main_void` (no parameters) or
  `__main_argc_argv`, as clang names it on wasm; crt1-command's `_start` calls `__main_void`.
- `libc/library.ts`: order = overlay (`libc/overlay/src`), `c-printscan-long-double`, `c`, the four emulation libraries;
  start file `crt1-command`. Index + sysroot cached in `$CTK_THIRD_PARTY/ctk-c-libc-<key>/` (key: hash of the pinned
  name, members.json, the overlay, `apps/c/src/*.ts`, `apps/c/include/*.h`, `libc/*.ts`); members' front ends cached
  per process. 879 archive members. Members taken (a count): `return 3` 9, `puts` 33, hello with `%d %.3f %s` 44,
  `test/libc/files.c` 114, `math.c` 109, `stdlib.c` 72.
- Overlay: `setjmp.h` and `setjmp.c` (ctk-c's longjmp runtime, copied from the old library), `overflow.c`
  (`__ctk_overflow`, from the old `builtins.c`), `complex.c` (`__mulsc3`, `__muldc3`, `__divsc3`, `__divdc3`, written
  from C11 Annex G.5.1's `_Cmultd`/`_Cdivd`).
- `libc:check` now also compiles the overlay, reports names used that nothing defines (0, besides the linker's), and
  compares defined symbols with `expected/wasm32-wasip1/defined-symbols.txt` over the objects wasi-libc's
  `run-check-symbols.cmake` lists (every archive and start file but libsetjmp and libdl): 1389 defined, the release
  lists 1399, missing 0 apart from 10 recorded long-double-only internals (`LONG_DOUBLE_ONLY` in members.ts:
  `__cosl __sinl __tanl __rem_pio2l __invtrigl_R __pio2_hi __pio2_lo __polevll __p1evll __math_invalidl`, each under
  `#if LDBL_MANT_DIG == 64 || == 113` or `!= DBL_MANT_DIG` in musl), extra 0.
- The CLI's `--libc wasi` (temporary, until the switch). Ticket scripts: `03-compare-predefined-macros.ts`,
  `04-libc-programs-wasi.ts` (the library's test programs, wasi-libc, native), `05-hexfloat-ldbl53.c`.
- Tests: `test/archive.test.ts` (index, selection, a program linked with an inline archive and run, both `main`s);
  `gnu-c.test.ts`: `__sync`, NaN signs.

### Why
- Selection per program keeps a hello world at 44 members of 879; analysed members are cached in the process, the
  index on disk.
- Emulation libraries by default: wasi-libc's `<signal.h>` is an `#error` without `-D_WASI_EMULATED_SIGNAL`, and ctk-c
  has no `-l`. The old library had `signal`, `getpid`, `clock`; Lua's `lua.c` uses `signal`. libc.a references none
  of their names, so other programs link the same members. **An open decision for the user** (wasi-sdk's default is
  off).

### What worked
- `npm run libc:check`: 884 of 884, 0 refused, 0 undefined names, symbols equal to the release's minus the 10.
- apps/c tests: 188 of 188, plain and `TK_CHECKS=1`.

### What didn't work
- First link of hello (interpreter, before Step 4's decision reached this point): `…/musl/src/internal/atomic.h:112:9:
  error: undefined reference to '__sync_val_compare_and_swap'`. musl's wasm32 `a_cas` is GCC's builtin; the member
  check had lowered it as an undefined function. Fixed by the `__sync` family in sema/lower (plain operations, one
  thread), and the check now lists names nothing defines.
- Hello world natively: `wasm trap: out of bounds memory access` (exit 134). Bisected: `puts`, `write`, `malloc`,
  `%d`, `%s` fine; `%.3f` and `%g` trap. Cause: members are compiled with `-I libc-top-half/musl/arch/wasm32`, whose
  `bits/float.h` (binary128, `LDBL_MANT_DIG 113`) was found before the sysroot's arm one, so musl's long double code
  was built for a 16-byte long double. Fixed in `memberResolver` (`ARCH_VARIANT`: `bits/float.h` from the system
  directories first). The only long double definitions in `arch/wasm32` are in that header.
- I used the interpreter once to look for the trap's site (it reports none: `Trap` carries only the message); after
  that, runs were native. Noted because of Step 4's decision.
- `04-libc-programs-wasi.ts`, first run, 9 of 17. Fixed in ctk-c:
  - `stdlib.c:119:14: error: expected ')' after call arguments before '__INT64_FMTd__'`: wasi-libc's `inttypes.h`
    uses clang's predefined `__INT64_FMTd__` etc.; ctk-c now predefines clang's 115 `__*_FMT?__`, `__*_WIDTH__`,
    `__*_HAS_*__`, `__ATOMIC_*` macros (from the release's `predefined-macros.txt`; script 03 lists the rest, all
    header-defined).
  - `signal.h:2:2: error: #error "wasm lacks signal support; …"` (timefmt.c, unix.c): emulation by default (above).
  - `pow(1, -nan) = 1`, `fmax(-nan, 1)`, `strtod("nan")` → `-nan`: musl's `NAN` without `__GNUC__` is
    `(0.0f/0.0f)`. ctk-c folded it in JS, and `0/0` on an x86 host is the hardware's default NaN, negative, written
    as is (`f32.const -nan:0x400000` in `--mid`). The constant depended on the compiling machine. Now sema gives a
    folded NaN its C sign (a new NaN positive, as clang; a NaN operand's sign kept; negation flips), and lower writes
    canonical payloads with that sign. My first fix (always positive) broke `signbit(-__builtin_nan(""))`
    (builtins.c line 4: `signbit 1 0 1 0`, want `… 1`); the explicit-sign version matches clang on 8 cases.
- Remaining differences (`04`, final run: 9 of 17 pass), all expected behaviour or tests of the old library:
  - `files.c`: `undefined reference to 'tmpfile'` (wasi-libc defines none); `malloc.c`: `__ctk_heap_check` (the old
    allocator's checker); `unix.c`: `'sys/wait.h' file not found` (wasi-libc removes it).
  - `printf.c`: the line for `%5%` is missing: musl rejects a `%` conversion with a width (C: undefined).
  - `stdlib.c` lines 116–124: musl's `rand` is another generator (the sorted lists are of its numbers).
  - `math.c`, `strtod.c`: `%a` of subnormals (`0x1p-1074` vs glibc's `0x0.0000000000001p-1022`, both valid);
    ERANGE on underflow (implementation-defined); `timefmt.c`: `setlocale(LC_ALL, "xx_NOPE.UTF-8")` succeeds in musl,
    and year 1's `%Y`/`%G` padding.
  - `strtod("0x1.0000000000000801p0")` gives `0x1p+0`, not `0x1.0000000000001p+0`: musl's `hexfloat` keeps 13 fraction
    digits when `LDBL_MANT_DIG` is 53 and puts its sticky tail exactly at half an ulp, so a tail just over half rounds
    to even. Script 05 transcribes the steps with `double` and gets `0x1p+0` under gcc: musl's behaviour on any
    target whose long double is double (decision 1's one recorded casualty so far), not a ctk-c miscompile.

### What I learned
- The member check must also check linkage (names nobody defines), or a builtin that lowers to a call slips through.
- A wasm32 member's include path contains musl's arch directory; ctk-c's arch variant must win there too.

### What was tricky to build
- Building the index needs the sysroot, which lives in the directory being built; the index is built against the
  temporary copy and the directory renamed into place (another process may race; the loser keeps the winner's).

### What warrants a second pair of eyes
- Emulation libraries on by default (decision for the user).
- `user beats lib` stays (a program defining `malloc` but not `free` gets dlmalloc's `free`): wasm-ld would report a
  duplicate when the member is pulled; ctk-c keeps its old leniency.

### What should be done in the future
- At L4 the test programs' expectations become musl's (regenerated, with each difference above recorded), and the
  tests of the old library's internals change.
- A clang reference of musl programs needs compiler-rt's wasm32 builtins (binary128 long double), which this laptop
  lacks; rust-lld is there.

### Code review instructions
- `src/archive.ts`, `libc/library.ts`, `link.ts` (`wasiMain`), `index.ts` (`lib` path); `members.ts` (`ARCH_VARIANT`,
  `LONG_DOUBLE_ONLY`); sema's `__sync` and NaN folding; `test/archive.test.ts`.
- `npm run libc:check -w apps/c`; `node --conditions=ctk-source --stack-size=4000 <ticket>/scripts/04-libc-programs-wasi.ts`
  from `apps/c`.

### Technical details
- `ctk-c --libc wasi --run --engine native hello.c` → `hello, world 42 3.142 !`.

## Step 6: The rest of preview 1 in both hosts; L3 — wasi-libc's own suite, 120 of 120 natively

wasi-libc reaches WASI calls the old library never made (`poll_oneoff` behind `nanosleep`/`sleep`/`poll`,
`clock_res_get`, `fd_renumber`, the link calls, the socket calls). Both hosts — the interpreter's in `src/wasi.ts`, which
rv32emu also uses, and the native `native/wasi-host.c` — now implement all of preview 1 that wasi-libc can import.
Then L3: wasi-libc's own test list for wasm32-wasip1, taken from its CMake build as it evaluates it, compiled by ctk-c
and run natively. The first run passed 112 of 120. The 8 failures were one front-end gap and seven places where our
hosts differ from wasmtime, which wasi-libc's CI runs on. After the fixes, 120 of 120 pass, the same pass list as clang's in that CI.

### Prompt Context
**User prompt (verbatim):** see Step 1. The coordinator's merge instruction arrived during this step (Step 7).
**Assistant interpretation:** finish L2's hosts, then L3: the libc-test CI subset with clang's pass list, natively.
**Inferred user intent:** wasi-libc must work as it does under wasmtime, on ctk-c's own hosts.
**Commit (code):** 590716c — "ctk-c hosts: the rest of WASI preview 1 that wasi-libc can import (CTK-018 L2)";
b1f6acd — "ctk-c hosts: wasmtime's rights, flags and file calls, symbolic links beneath the directory (CTK-018 L3)";
78b9839 — "ctk-c: ?: with null pointer constants and complex operands, #include_next, <tgmath.h> (CTK-018 L3)";
7f59887 — "ctk-c libc: wasi-libc's own test suite, compiled by ctk-c, run natively (CTK-018 L3)"

### What I did
- Hosts (590716c): the 15 missing preview-1 calls in both hosts, computed by comparing wasi-libc's `__import_name__`
  list with each host's table. `poll_oneoff`: a descriptor is ready at once; with none, the call waits for the
  earliest clock (`clock_nanosleep` ABSTIME natively, `Atomics.wait` in the interpreter). Test:
  `test/wasi-libc.test.ts` runs `test/wasi/*.c` linked with wasi-libc on both hosts against `.expected`.
- Test list (script 06): a configure-only CMake run of the pinned wasi-libc with tests on (`-DBUILD_TESTS=ON
  -DENGINE=/bin/true -DCMAKE_EXPORT_COMPILE_COMMANDS=ON`; nothing built, nothing downloaded), then
  `ctest --test-dir test --show-only=json-v1`. Script 06 joins ctest's list, `compile_commands.json` and `build.ninja`
  into `apps/c/libc/tests.json`. That's 119 tests: 38 from libc-test, the rest wasi-libc's own; 49 use a directory, one
  network-flagged (`pipe_espipe`, which passes without a network), one `--invoke=entrypoint`. None is
  expected to fail. `setjmp.c` is added by hand: CI registers it only with clang > 20 (Wasm exceptions). ctk-c lowers
  setjmp itself, so it belongs in the list → 120.
- Harness `apps/c/libc/test.ts` (`npm run libc:test -w apps/c`): each test is compiled with its own `-D`/`-I` and
  libc-test's four support files, linked with wasi-libc, run natively (`--engines` for others). A test passes as
  under ctest: exit 0, and its `PASS_REGULAR_EXPRESSION` when it has one. `--invoke=F` becomes a start unit calling
  `F`. `-l` libraries are already in ctk-c's default set. `--stack-first`/`--initial-memory` (5 tests) have no
  ctk-c equivalent; the result notes that they were not applied.
- First run (`libc-test-1.log`): 112 of 120. The failures, in the harness's words:
  - `tgmath.c:15:6: error: incompatible operand types ('long double _Complex' and 'long double')`
  - `access.c:37: faccessat(dirfd, tmp, W_OK, 0) == -1 failed (errno = 0)`
  - `fadvise.c:45: posix_fadvise(fd, 1, 42, POSIX_FADV_WILLNEED) == EBADF failed` (on a directory)
  - `fallocate.c:32: posix_fallocate(fd, 6, 5) == ENOTSUP failed`
  - `fcntl.c:26: returned_flags == O_WRONLY failed`
  - `file_nonblocking.c:58: fcntl(1, F_SETFL, O_NONBLOCK) == -1 failed` (and the nonblock round trips)
  - `open_relative_path.c:46: rmdir(filename4) == 0 failed (errno = 55)`: opening `"\xff\xff"` must fail, so the
    directory stayed non-empty
  - `readlink.c:27: symlink(tmp, tmp1) == 0 failed (errno = 58)`
- Hosts → wasmtime's preview 1 (b1f6acd), both hosts unless noted:
  - **Rights.** `fd_fdstat_get` returns wasmtime's rights: all, minus `fd_read`/`fd_readdir` without read and
    `fd_write` without write, inheriting = base. A directory is read-only, except the preopen, which has both.
    stdin has `fd_read`, stdout/stderr `fd_write`. wasi-libc's `F_GETFL` and `faccessat` read these. Its `openat` asks
    for `max & dir.inheriting`, so a file opened through a read-only directory is read-only, as in wasmtime.
  - **Flags.** `fd_fdstat_set_flags` works on files only (EBADF otherwise), refuses the sync flags (EINVAL), and
    keeps nonblock.
  - **`fd_advise`, `fd_allocate`.** `fd_advise` needs a file (EBADF on a directory). `fd_allocate` is ENOTSUP. I had
    implemented it an hour earlier; wasmtime does not, and the test expects that.
  - **Paths.** A path that isn't UTF-8 is EILSEQ. `path_link` with `symlink_follow` is EINVAL.
  - **Native symbolic links.** openat2 keeps `RESOLVE_BENEATH | RESOLVE_NO_MAGICLINKS` but drops
    `RESOLVE_NO_SYMLINKS`: links inside are followed, a link that leads out is still refused (EXDEV →
    ENOTCAPABLE; `wasi-fs.test.ts`'s escape test still sees 76 for both of its links).
    - Without `symlink_follow`, `O_NOFOLLOW`: `path_filestat_get` stats the link.
    - `path_symlink` makes links but refuses an absolute target.
    - `path_filestat_set_times` with follow resolves with openat2 and changes the times through
      `/proc/self/fd/N` of that descriptor. `utimensat(pfd, name, …, 0)` would follow a link anywhere.
    - ELOOP is now `W_LOOP`. It was ENOTCAPABLE, when every link was refused. The in-memory host still has no links.
  - `test/wasi/hostcalls.c` prints only what both hosts agree on.
- Front end (78b9839), from `tgmath.c`:
  - `?:` with a complex operand takes the usual arithmetic conversions' complex type.
  - `?:` with a null pointer constant takes the other pointer's type (6.5.15p6). ctk-c chose `void *`; `isNullConst`
    existed and wasn't used there.
  - After both, `sizeof pow(2.0,0.5)` was still 16: musl's `<tgmath.h>` casts to the right type only `#ifdef
    __GNUC__`, which ctk-c doesn't define. clang defines it, but the release's `predefined-macros.txt` leaves out
    compiler-identity macros, so script 03 couldn't show it.
    - The overlay's `tgmath.h` includes `math.h` and `complex.h`, then musl's header with `__GNUC__` defined for that
      header only.
    - That needed a real `#include_next`, which pp.ts treated as `#include`. It now searches after the directory of
      the including file (`resolve.ts searchDirs`, used by all three resolvers); `__has_include_next` likewise.
  - Tests: `gnu-c.test.ts` (`?:` types against gcc's `8 8 1 8 16 3.5`; `#include_next` with two directories) and
    `test/wasi/tgmath.c` (gcc's output, both hosts).
- Second run (`libc-test-2.log`): `native: 120 of 120 pass` (92 s on the laptop, one process). apps/c tests:
  193 of 193 in both modes.

### Why
- The gate is clang's pass list in wasi-libc's CI, which runs on wasmtime. Matching wasmtime where our hosts differed
  is cheaper and more useful than a clang reference on our hosts. That reference would need compiler-rt's wasm32
  builtins, which this laptop lacks.

### What worked
- Taking the test list from CMake's own evaluation: no hand-transcription of `test/CMakeLists.txt`'s conditions.

### What didn't work
- Script 06's first runs: `a source outside both trees` (I passed relative paths; CMake's are absolute), then
  `pipe_espipe.wasm: engine option -Sinherit-network,allow-ip-name-lookup`, and `utf8.c` missing from the support files
  (the pattern was `[a-z]+`).
- `test/wasi/hostcalls.c`: I wrote `dup2` to test `fd_renumber`. musl's `dup2` uses `SYS_dup3`, which isn't
  `fd_renumber`, so I switched to `__wasilibc_fd_renumber`. After that, `send(fd)` on the renumbered descriptor was
  rightly EBADF.
- `gnu-c.test.ts`: `t.c:11:31: error: expected ')' after call arguments before 'z'`. `__real__` (GNU) isn't
  supported; I used `__builtin_creal`.

### What I learned
- wasi-libc's tests assert wasmtime's choices (ENOTSUP for `posix_fallocate`, EBADF for `fcntl(1, F_SETFL, …)`, rights
  inherited = base), not POSIX's.
- musl's headers branch on `__GNUC__` in a dozen places. ctk-c doesn't define it, so musl programs see the non-GNU
  forms (`NAN` as `0.0f/0.0f`, Step 5), and `<tgmath.h>` needed the overlay.

### What was tricky to build
- Symbolic links without losing confinement: every call that resolves a path either goes through openat2
  (`RESOLVE_BENEATH`) or acts on one name in an openat2-opened parent without following it (`unlinkat`, `mkdirat`,
  `renameat`, `linkat(…, 0)`, `readlinkat`, `utimensat(…, AT_SYMLINK_NOFOLLOW)`, `symlinkat`).

### What warrants a second pair of eyes
- The native host follows symbolic links now (beneath the directory only). It was "never follows a link" since
  CTK-011. The kernel enforces the confinement either way, but this changes a security property's wording.
- Not defining `__GNUC__` while musl's headers expect it: a corpus-wide question beyond this ticket.

### What should be done in the future
- At L4 the harness may join the gate (a suite of `tools/gate`). For the record, its run time is 92 s for 120 tests.

### Code review instructions
- `native/wasi-host.c` (rights in `fd_fdstat_get`, `open_beneath`, `path_symlink`, `path_filestat_set_times`),
  `src/wasi.ts` (the same), `src/sema.ts` `conditional`, `src/pp.ts`/`src/resolve.ts` (`next`),
  `libc/overlay/include/tgmath.h`, `libc/test.ts`, script 06.
- `npm run libc:test -w apps/c` (needs `npm run libc:fetch -w apps/c`); `node --test test/wasi-libc.test.ts`.

### Technical details
- Logs: `_third_party/ctk018-work/libc-test-{1,2}.{log,json}` (outside git).

## Step 7: The merge of phase 4a; the clang reference; the switch (L4)

The coordinator asked me to merge `ctk-015/p4a-passes` at b6ffacb (tools/gate and mid's optimizer). After that, L4's
switch. First the like-for-like reference that the real-world harness and the test expectations need: wasi-libc built
by clang, with compiler-rt's builtins. Then wasi-libc as every hosted program's library, and the deletion of the
hand-written one. The switch found a bug in mid's interpreter facts and two more host differences from wasmtime.
apps/c's tests pass 193 of 193 in both modes on the switched tree.

### Prompt Context
**User prompt (verbatim):** see Step 1. The coordinator, mid-step: "`tools/gate` is ready on phase 4a's branch. Merge
`ctk-015/p4a-passes` at **b6ffacb** … use `npm run gate -- affected --base b6ffacb` while working; run `npm run gate --
full` once, on L4's final tree; `tools/uu/gates.sh` is gone after the merge. Expect conflicts in `apps/c` … Record the
merge in your diary."
**Assistant interpretation:** merge, revalidate, then L4.
**Inferred user intent:** one branch with the gate and the optimizer, then the library switch measured by that gate.
**Commit (code):** db481d3 — the merge; e91a240 — "ctk-c libc: the clang reference, wasi-libc by clang and
compiler-rt's builtins (CTK-018 L4)"; bc4a62c — "ctk-mid facts: moving the stack pointer down drops the objects below
it (CTK-018)"; fdad32b — "ctk-c hosts: fd_renumber onto the standard streams, finer interpreter clocks (CTK-018 L4)";
80d832a — "ctk-c links wasi-libc by default; the hand-written C library is deleted (CTK-018 L4)"

### What I did
- **Merge** (db481d3).
  - One conflict, `apps/c/tsconfig.json`'s include list; both sides kept (`corpus`, `libc`). `index.ts` merged
    cleanly: wasi-libc's members are linked, then the whole program is optimized.
  - `npm install --offline` linked the new `tools/gate` workspace; no third-party package changed.
  - On the merged tree: apps/c 193 of 193 in both modes; `libc:check` 884 of 884 (12.8 s), symbols as before;
    `libc:test` 120 of 120 natively (105 s).
- **compiler-rt** (e91a240).
  - clang refuses `-mlong-double-64` for wasm32 (`clang-18: error: unsupported option '-mlong-double-64' for target
    'wasm32-unknown-wasip1'`), so the reference keeps binary128. wasi-libc's `libc.a` then needs 19 helpers
    (`__addtf3`, `__extenddftf2`, `__multi3`, …; `llvm-nm -u`).
  - None is installed here (no `libclang_rt.builtins-wasm32*` under `/usr/lib/llvm-*`).
  - Pinned compiler-rt 18.1.8 (uu, bling and the laptop have clang 18). GitHub gives no digest for LLVM 18.1.8's
    assets, so I downloaded the archive, its `.sig` and `https://releases.llvm.org/release-keys.asc`, and ran
    `gpg --verify` in a throwaway `GNUPGHOME`: `Good signature from "Tom Stellard <tstellar@redhat.com>" [expired]`,
    key `474E 2231 6ABF 4785 A88C 6E8E A2C7 94A9 8641 9D8A`, signature of 2024-06-21. sha256 `e054e99a…892f`,
    4312 files. Extraction now detects the compression (`tar -xf`).
- **Reference** (`libc/reference.ts`).
  - wasi-libc's own CMake build of the static archives and start files: script 01's targets, on a copy of the
    extraction.
  - compiler-rt's `GENERIC_TF_SOURCES` + `GENERIC_SOURCES`, parsed from its CMakeLists: 145 builtins, none refused.
  - Built once per pinned source and clang version into `$CTK_THIRD_PARTY/ctk-c-libc-ref-<key>`: 9 s at -j4.
  - It gives clang's flags (the target, the sysroot, ctk-c's `_WASI_EMULATED_*`) and rust-lld's arguments
    (`crt1-command.o`, `-l` in ctk-c's archive order, the builtins as `--start-lib`).
  - Check: clang's "hello" with `%Lg` and `strtod` printed `hello 3.25 2.5 0.10000000000000000555 x` on our native host.
- **The switch** (80d832a).
  - `hosted(dirs)` in `libc/library.ts` gives a hosted program's resolver and library. resolve.ts doesn't import the
    library, so there's no module cycle.
  - `compileProgram`'s `libc` is a `Library` or nothing: the source-list path and its cache are gone. `--libc wasi`,
    `fileResolver`'s `hosted`, `libcSources`, `LIBC_DIR` and `LIBC_INCLUDE` are gone too.
  - Callers: the CLI, the corpus runner, the real-world harness (both sides), the bench's `ours` build, 11 test files.
  - `apps/c/libc/include` and `apps/c/libc/src` deleted: 58 files, 6569 lines.
- **The first test run on wasi-libc: 159 of 193.** In order of what I found:
  - `lost.c`, `unset.c` (sjlj): `wasm trap: unreachable` after the message on all three engines. wasi-libc's `abort`
    is `__builtin_trap()`; the old library's exited with 134 quietly. The expectations now include the trap line.
  - `builtins.c`: `UBError: i32.load8_s: operand 0 is poison` on the interpreter, also at -O0.
    - Bisection: `strlen` of an alloca'd buffer fails only after a `printf` (al4.c variant C); my own loop works.
    - Cause, in `packages/mid/src/facts.ts`: alloca's block is an unknown object, but the slots of `printf`'s
      returned frames were still listed inside it. Nothing had pruned them, because alloca moves the stack pointer
      with `global.set`, not `stack.slot`. musl's `s++` (inbounds) crossed one of their ends: POISON.
    - Fix (bc4a62c): `global.set` of the stack pointer to a lower value prunes the objects below its old value.
    - A new test in `frames.test.ts`: checked failing with HEAD's two sources swapped in, passing with the fix.
      mid's tests 39 of 39 in both modes.
  - The board test: a print-only program imports `fd_close fd_fdstat_get fd_seek` beyond the firmware's calls (musl's
    stdio: isatty for buffering, seek and close). The test now allows those three and still requires no file system
    call; `return 3` imports only `proc_exit`. **The firmware lacks them**: programs for the board need three stubs
    there (open item).
  - `test/libc`: the glibc expectations. Programs made library-agnostic:
    - `malloc.c`: no `__ctk_heap_check`.
    - `files.c`: no `tmpfile`.
    - `unix.c`: no `sys/wait.h`/`waitpid`, `termios.h`, `TIOCGWINSZ`, `dlopen` (libdl, not linked by default),
      `kill` or sigset functions. The type checker and linker named each in turn:
      `'termios.h' file not found`, `variable has incomplete type 'struct winsize'`,
      `undefined reference to 'dlerror'`, `'kill'`, `'sigemptyset'`.
    - `string.c`: musl declares `ffs` under `_XOPEN_SOURCE`; the program asked for `_POSIX_C_SOURCE` only.
  - Script 07 writes the expectations from the clang reference (`-std=gnu11 -O1 -fno-builtin`, run natively in an
    empty directory). Its dry run is recorded in `various/07-libc-expected-wasi.txt`.
    - `files` first ended `[exit 1]`: musl's `freopen(stdout)` dup3's onto 1, wasi-libc's `fd_renumber`, which my
      hosts refused for 0–2. Fixed (fdad32b): any two open descriptors, as wasmtime. "Standard stream" is now a
      property of the descriptor, not its number, and the native host never closes its own 0–2.
    - The remaining differences from glibc are all musl's: `%a` of subnormals, the `%5%` line, `rand`, ERANGE on
      underflow, strerror texts, gmtime's `UTC`, year 1's padding, `setlocale` of an unknown name, and the removed
      lines.
  - ctk-c against the new expectations:
    - `unix.c`: `clock_getres 0 fine: 0` on the interpreter, whose clocks were `Date.now()` (1 ms). They are
      `performance.now()` now, resolution 1 µs (fdad32b).
    - `strtod.c`: the one line where long double = double changes musl's hexfloat rounding (Step 5). Script 07's
      `ON_PURPOSE` table writes ctk-c's line with its reason, and strtod.c has a comment there.
- Comments that named the old library or glibc's expectations were updated (test headers, lower.ts, sema.ts).
- Result: apps/c 193 of 193 in both checks modes; bench and mid type-check.

### Why
- The expectations come from a reference that uses the same library, so they test ctk-c, not musl against glibc.
  Where clang and ctk-c must differ (long double), the expectation says so with the reason.

### What worked
- Bisecting the poison with small programs at -O0 on the interpreter, then reading the facts' object model.

### What didn't work
- `git stash` to test the mid fix without it took the whole uncommitted switch with it. `git stash pop` brought
  everything back (58 deletions now unstaged, the rest intact; checked with `git status`). I then swapped two files
  for HEAD's in a scratch copy instead.
- A uu `find /` for compiler-rt ran past its 2-minute timeout; I stopped it (TaskStop): not a load to leave on a
  shared machine.

### What I learned
- The interpreter's facts had a gap that any C program with alloca after a deep call could hit. The old library's
  frame layout hid it.
- The P4 firmware's WASI is now too small for a ctk-c "hello, world".

### What was tricky to build
- Making the expectations reproducible while ctk-c differs on purpose in one line: the reference's output plus a
  checked replacement (script 07 fails if the reference no longer prints the line it replaces).

### What warrants a second pair of eyes
- `packages/mid` changed (phase 3/4a's package): the facts' pruning on `global.set` of the stack pointer.
- Emulation libraries, the three firmware calls, `ON_PURPOSE` in script 07.

### What should be done in the future
- The gates: corpus, the real-world ladder against the new reference, the affected gate, Csmith, bling, timing.
- README and AGENTS.md.

### Code review instructions
- `libc/reference.ts`, `libc/library.ts` (`hosted`), `src/index.ts`, `realworld/build.ts`, `tools/bench/programs.ts`;
  `packages/mid/src/facts.ts` (`stackPointerMoved`); `native/wasi-host.c` (`stdio`, `fd_renumber`); script 07.
- `npm test -w apps/c`; `node --conditions=ctk-source libc/reference.ts`; `node --conditions=ctk-source
  --stack-size=4000 <ticket>/scripts/07-libc-expected-wasi.ts --dry-run` from `apps/c` (all "unchanged").

### Technical details
- Logs outside git: `_third_party/ctk018-work/{s-plain,s2-plain,s2-checks}.log`.

## Step 8: The gate on wasi-libc; CMake for uu; VLA bugs it found

I gave the gate wasi-libc's data and suite, and ran `npm run gate -- affected --base b6ffacb`. It failed in two ways.
Every native real-world suite failed in the clang reference's build: uu's CMake is too old for wasi-libc. And GCC's
torture tests found that L1's variable length arrays had turned refusals into wrong results. I built a pinned CMake on
uu, fixed VLA scopes, and refused what clang refuses. Along the way I measured the math functions again and rewrote
apps/c's README for the new library.

### Prompt Context
**User prompt (verbatim):** see Step 1 (and the coordinator's gate instructions, Step 7).
**Assistant interpretation:** L4: every gate at its counts on the switched tree.
**Inferred user intent:** the switch must not lose anything the gates measure.
**Commit (code):** aef90fe — "gate: wasi-libc's data for hosted C, and wasi-libc's own suite as a gate (CTK-018 L4)";
715e463 — scripts/08; fdb346f — "ctk-c: a jump out of a VLA's scope gives its stack back; VLAs in structs are refused
(CTK-018 L4)"; 8b15cde — "ctk-c libc: the clang reference finds a CMake new enough for wasi-libc (CTK-018 L4)"

### What I did
- **Gate suites** (`tools/gate/suites.ts`, aef90fe).
  - Every suite that compiles hosted C names `wasi-libc-wasi-sdk-34` as data. The native real-world suites and
    test/apps/c also name `compiler-rt-18.1.8`.
  - New suite `libc-test/native`: `libc/test.ts --records`, 120 must pass.
  - test/apps/c's minimum is now 193, later 194 with this step's test.
  - Copied the three extractions and their archives to uu's `$CTK_THIRD_PARTY` (rsync). File counts there: 5491, 4312,
    937. The archives' sha256 equal the pins.
- **First affected gate** (`affected-1.log`; run wasi-libc-20261207-070339-724d): `FAIL: 31 jobs on uu, bling, 50
  records, 433388 passed, 9314 skipped, 17 failing verdicts; 4 min 10 s`.
  - Passing:
    - spec: native, native-checked and rt-native on uu and bling.
    - test/apps/wasm and bench on both hosts; mid, bench and gate's own tests.
    - corpus/c-testsuite/native **219**: the minimum is 218; 00207, a VLA, compiles since L1.
    - corpus/torture/native **1516**: the minimum is 1455.
    - libc-test/native 120.
  - Failing: all 14 native real-world suites, and test/apps/c's realworld test, each with
    `CMake Error at CMakeLists.txt:1 (cmake_minimum_required): CMake 3.26 or higher is required.  You are running
    version 3.22.1`.
- **CMake on uu** (8b15cde, script 09).
  - uu's cmake is Ubuntu 22.04's package, and there is no sudo.
  - Script 09 builds CMake 3.28.3 (the laptop's version) from source into `$CTK_THIRD_PARTY/cmake-3.28.3`, the uu
    protocol's allowance for well-known tools.
  - The archive's sha256 `72b7570e…5c1` is the one in Kitware's `cmake-3.28.3-SHA-256.txt`. I verified that list in a
    throwaway `GNUPGHOME` with the key fetched from keys.openpgp.org: `Good signature from "Brad King
    <brad.king@kitware.com>"`, primary key `CBA2 3971 357C 2E65 90D9 EFD3 EC8F EF3A 7BFB 4EDA`.
  - Built with 8 jobs, no OpenSSL; `cmake version 3.28.3`.
  - `reference.ts` takes `$CMAKE`, else the PATH's cmake if ≥ 3.26, else that build, else an error naming script 09.
    `~/ctk-uu/env` and `~/ctk-uu/bin` are unchanged: other agents keep their cmake.
- **Torture's new failures.** Natively the run had 13 traps against the README's six aborts or traps. The new ones
  were 20020412-1, 20040423-1, 20040811-1, 20041218-2, 20070919-1, bitfld-5 and vla-dealloc-1. All of them compile
  only since L1.
  - 20040811-1 and vla-dealloc-1 `goto` back before a VLA's declaration a million times: `wasm trap: out of bounds
    memory access`. The stack was given back only where a block ended, and a break or continue restored the value
    saved when the block started. A goto restored nothing.
    - Fix: each declaration saves the stack pointer before it allocates. The chain of declarations in scope replaces
      the per-block values. A block or statement expression gives the stack back where it ends; goto, break and
      continue restore it for every declaration they leave.
    - A pre-pass (`vlaScopes`) records the chain at each label. It refuses a goto into a VLA's scope (C11 6.8.6.1p1)
      and a case label inside one that its switch is outside (6.8.4.2p2), as clang does.
    - The check is static, so unlowered dead code cannot make it refuse a valid program.
  - 20020412-1, 20040423-1, 20041218-2, 20070919-1: structs with VLA members (GNU). ctk-c laid them out as flexible
    array members, so `sizeof` was 0: `test(123) != 123`, then abort. clang refuses them ("fields must have a constant
    size: 'variable length array in structure' extension will never be supported"), and so does ctk-c now.
  - bitfld-5 has `asm("")` (accepted since L1) and 40-bit `unsigned long long` bit-fields: known gap 6, as bitfld-3.
    clang computes in the declared type too.
  - The torture runner now counts the refusal as unsupported. It also counts `wasm trap: unreachable` as abort, since
    wasi-libc's `abort` is `__builtin_trap()`.
  - A new gnu-c test covers a backward goto, a goto to an inner label, a break out of an inner VLA block, a statement
    expression in a loop, and the three refusals. With HEAD's `lower.ts` swapped in it fails (the trap); with the fix it
    passes. apps/c 194 of 194 in both modes.
- **Math accuracy** (scripts/08, 715e463).
  - CTK-008's measurement program compiled by ctk-c with wasi-libc, run natively, against x87 references and glibc.
  - musl's functions are within 1.507 ulp (sinh). atan2 is at 1.104, as the old library's was; asin, acos, tan, cbrt
    and others improve.
  - The same program built by clang against the same wasi-libc prints the same 92001 lines (0 differ). So the table
    measures musl, and ctk-c compiled musl's math exactly as clang does.
- **Docs.**
  - apps/c/README.md:
    - the library section rewritten: the pin, the members, the archive, the headers, what wasi-libc leaves out, the
      hosts as wasmtime, the files, the P4's three missing calls;
    - the math table replaced;
    - the oracles: clang for both;
    - the libc test paragraphs and the source layout; known gaps 2 and 9.
  - The native host's header comment (`RESOLVE_NO_MAGICLINKS`, links followed inside) and wasi-fs.test.ts's header.
  - Design doc corrections: what a member holds (§5), the leniency, the overlay as built (§6), the P4 (§7), compiler-rt
    in the reference (§8), the merge and the gate (§10).

### Why
- A refusal that becomes a wrong answer is a regression even when the pass count rises. The VLA bugs came from this
  ticket's L1, which no gate had run until now.

### What worked
- The gate's per-test log lines (`corpus_torture_native.log`) named every failure. Running eight tests locally with
  `corpus/gcc-torture.ts … NAME…` reproduced them in seconds.

### What didn't work
- First runs of script 08: an import depth one level short (`Cannot find module '…/ttmp/apps/c/src/index.ts'`), then
  the ttmp path (`ENOENT: … scandir '…/ttmp/2026/2026/12/05'`). Fixed both.
- `grep` for Kitware's fingerprint in cmake.org's download page found nothing (the page doesn't print it). The key came
  from keys.openpgp.org by the signature's issuer fingerprint; the signature's uid and primary key are recorded above.

### What I learned
- uu's toolchain is older than the laptop's in ways that only show when a suite builds with the host's tools.
- wasi-libc's abort traps, so every harness that classified `abort` by a quiet exit 134 needs a look (torture's did).

### What was tricky to build
- VLA scopes against the lowering's habit of skipping unreachable statements: the runtime chain can lack a
  declaration the static one has. The jump-into-scope check is therefore static, and a goto restores to the first
  runtime entry that the label's chain lacks.

### What warrants a second pair of eyes
- `vlaScopes` walks the typed tree generically (as `hasLabels` does). It must see blocks, statement expressions and
  declarations exactly where `stmt_` and `gen` handle them.
- A statement expression's VLAs are freed where it ends, after its last value is computed. A struct value that lives
  in such a VLA would be read after that (GCC frees there too).

### What should be done in the future
- The second affected gate; then raise the corpus minimums; the full gate once; bling AArch64; Csmith; timing.

### Code review instructions
- `src/lower.ts`: `vlaScopes`, `endVlaScope`, the `goto`/`break`/`continue` cases, `decl`, both `stmtexpr` cases.
  `src/sema.ts` (struct members). `test/gnu-c.test.ts` (the new VLA test). `libc/reference.ts` (`cmake()`).
- `node --conditions=ctk-source --stack-size=4000 corpus/gcc-torture.ts --engines native --dir <torture> --work <w>
  20040811-1 vla-dealloc-1 20041218-2` from apps/c.

### Technical details
- Logs: `_third_party/ctk018-work/gate/affected-1.log`, `cmake-uu.log`, `tort/results.json`, `s3-{plain,checks}.log`.

## Step 9: The second gate: Lua's and QuickJS's ports; the corpus minimums; Csmith's script

The second affected gate (after CMake and the VLA fix) passed every suite but four: Lua and QuickJS, on both their
real-world suites. Every run of each failed, ctk-c's and the reference's. Both had used parts of the old library
that wasi-libc leaves out, and wasi-libc's `<setjmp.h>` stopped the reference. Their port layers now supply what is
missing, for both compilers, each piece listed in its manifest. The corpus minimums are raised to the new native
counts. CTK-011's Csmith script is adapted, and its campaign runs on uu.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** L4: the real-world ladder at its counts.
**Inferred user intent:** the new library must not lose a rung.
**Commit (code):** 43133df — "ctk-c realworld: Lua's and QuickJS's WASI ports for wasi-libc; the reference includes
<setjmp.h> (CTK-018 L4)"; 4fc8e76 (VLA scopes walked only where there is a VLA); 9342b81 (docs); d534688 — "gate:
c-testsuite 219 and torture 1518 natively; Csmith's script on wasi-libc (CTK-018 L4)"

### What I did
- **Second affected gate** (`affected-2.log`, run wasi-libc-20261207-072020-2392): `FAIL: 31 jobs on uu, bling, 79
  records, 433816 passed, 9314 skipped, 8 failing verdicts; 8 min 56 s`.
  - Passing:
    - test/apps/c 194 in both modes; c-testsuite native 219; torture native 1518 (the VLA fix: +2); libc-test 120.
    - spec, bench and test/apps/wasm on uu and bling.
    - cjson 22/22, coremark 5/5, embench 19/19 (ref 19), sqlite 4 (ref 5), zlib 7/7: each at its minimum, and the same
      again in the round-trip suites.
  - Failing: lua and quickjs, native and round-trip, 0 runs passing on either side.
- **The reference and `<setjmp.h>`.** wasi-libc's header is `#error Setjmp/longjmp support requires Exception
  handling support … compile with -mllvm -wasm-enable-sjlj` unless `__wasm_exception_handling__` is defined.
  - QuickJS's dtoa.c and Lua's ldo.c include it. Before, the reference used ctk-c's own header.
  - `-mllvm -wasm-enable-sjlj` alone lets clang 18 compile it. For a file that only includes it, the code is the same
    as with the macro defined by hand (`llvm-objdump -d`, compared).
  - It is now in the reference's cflags. Lua's `lua` and `lua-T` (which call setjmp) now build, but don't load on
    apps/wasm (`malformed section id`: the exception tag section). Their reference runs fail as before.
- **QuickJS** (ours:quickjs-libc-wasi.c, ours:wasi/termios.h, ours:wasi/sys/wait.h).
  - clang `-fsyntax-only` over quickjs-libc.c against wasi-libc listed everything missing at once: popen/pclose,
    termios and `struct winsize`/`TIOCGWINSZ`, `sys/wait.h`, fork, execve, setuid, setgid, kill.
  - The dlopen family is declared but its library isn't linked.
  - All are stubs failing as POSIX allows; kill of the process itself raises.
- **Temporary files** (realworld/wasi/missing.c, both projects).
  - wasi-libc declares `mkstemp`, `tmpfile`, `tmpnam` and `system` but defines none (there is no `temp/` member, and
    none is in `defined-symbols.txt`).
  - ctk-c's link: `include/stdio.h:153:7: error: undefined reference to 'tmpfile'`; the reference's: `rust-lld: error:
    … undefined symbol: tmpfile`. Lua then also gave `undefined reference to 'system'`.
  - `mkstemp` makes the file with `O_EXCL` in the run's directory, the name a counter. `tmpfile` is `mkstemp`, `unlink`,
    `fdopen("w+")`. `system(NULL)` is 0 (no shell), and with a command `system` fails with ENOSYS.
- **Lua.**
  - `loslib.c:172:13: error: use of undeclared identifier 'L_tmpnam'`: compiled through ours:loslib-wasi.c, with Lua's
    own POSIX `lua_tmpnam` and the template `/lua_XXXXXX`.
  - The reference: `call to undeclared function 'mkstemp'`, because Lua's `-std=c99` hides it. The wrapper declares it.
  - The suite's first run: `literals.lua:298: assertion failed!`. musl's `setlocale("pt_BR")` succeeds (as scripts/07
    recorded), so the decimal-comma test runs and fails. The suite's runs now start with `-e` code that makes
    `os.setlocale` answer nil for any locale but C, POSIX and "", which is glibc's answer for a missing locale. The
    file-by-file runs of the slow engines get it too.
  - Then `attrib.lua:33: assertion failed!`. `fopen("")` opens the current directory: wasi-libc gives the *at calls
    `"."` for an empty relative path (`libc-bottom-half/sources/preopens.c:301`). Checked with a C program on both
    hosts: `fopen("") opened errno 0`. package.searchpath's empty template was found. loadlib.c is now compiled through
    ours:loadlib-wasi.c, whose `fopen` refuses an empty name with ENOENT (its only fopen).
  - Then `final OK !!!` for lua and lua-T.
- Locally, natively, with the reference: QuickJS 8/8 (ref 8/8); Lua 8/8 (ref 5/35, the 30 being lua and lua-T, as
  before). apps/c 194 of 194.
- **Corpus minimums** (suites.ts): c-testsuite native 219; torture native 1518. The slow engines' minimums are not
  changed: they were not run.
  - `corpus/gcc-torture.ts --compile-only` locally gave the README's new refusal table: 97 unsupported, 21 other, 1
    needs GCC's optimizer.
  - Six "other" are GNU's `__real__`/`__imag__` (refused before as `_Complex`).
  - Three are new library gaps: fprintf-2, printf-2 and user-printf `undefined reference to 'tmpnam'`. They passed
    with the old library; clang + wasi-libc can't link them either.
- **Csmith.** CTK-011's `scripts/40-csmith.ts` imported `libcSources`, `LIBC_DIR` and `fileResolver`'s `hosted`, all
  gone. It now uses `hosted([runtimeDir])`, and its ILP32 arbiter is the clang reference.
  - I changed another ticket's script because the campaign is the gate's Csmith check and has no other home. Its header
    and the commit say so.
  - A 3-seed laptop smoke run: `3 generated, 1 discarded, 2 agreed, 0 differed`.
  - scripts/10 copies the tree to `~/ctk-uu/libc` and starts seeds 40000–40399 natively, 4 jobs (remote PID 473657).
- **L5 started.**
  - The "before" timing is `tools/bench/uu.sh libc-before libc-programs-before --workloads programs --rounds 5`, from a
    detached worktree at b6ffacb in `_third_party/ctk018-work/before`. It runs on the reserved CPU, beside Csmith on
    the throughput CPUs.
  - scripts/11 measures build time and size (hello in fresh processes, hello with an empty `$CTK_THIRD_PARTY`, the
    harness's SQLite build) on either tree.

### Why
- The ports belong to the projects, not the library. wasi-libc is what wasi-sdk users get, and a port that works with
  clang + wasi-libc works with ctk-c + wasi-libc. ctk-c's library stays wasi-libc plus the five overlay files.

### What worked
- clang's `-fsyntax-only -ferror-limit=200` with empty placeholder headers listed a whole port's needs in one pass.

### What didn't work
- My first `mkstemp`-based plan assumed wasi-libc has `mkstemp`; it only declares it.

### What I learned
- wasi-libc's empty-path behaviour (`fopen("")` succeeds) differs from POSIX, and a wasi-sdk build of Lua's suite
  under wasmtime would hit the same assertion.

### What was tricky to build
- Keeping the two compilers' builds equal: every port file is in the manifest's source list or include path, which
  both builds use.

### What warrants a second pair of eyes
- The `-e` setlocale override in Lua's suite runs: a test-environment workaround, recorded in the manifest's
  workarounds with its reason.
- loadlib-wasi.c's `#define fopen`: it works because loadlib.c has one fopen, readable()'s.

### What should be done in the future
- Csmith's results; the full gate once; the "after" timing and scripts/11 on uu (scripts/12); the README's timing.

### Code review instructions
- apps/c/realworld/{wasi/missing.c, lua/loslib-wasi.c, lua/loadlib-wasi.c, quickjs/quickjs-libc-wasi.c,
  quickjs/wasi/*}, the two manifests' sources and workarounds.
- `node --conditions=ctk-source --stack-size=4000 realworld/realworld.ts all quickjs lua --engines native --offline`
  from apps/c.

### Technical details
- Logs: `_third_party/ctk018-work/rw/{all,all2,lua}.log`, `tortc/results.json`, `gate/affected-2.log`.

## Step 10: L4's final tree: Csmith and the full gate

Csmith first (it could have changed code), then the one full gate on the tree it left. Both pass. L4 is done, apart
from Doom's rung, which lives on another branch.

### Evidence and commits
- **Csmith** (scripts/10; CTK-011's scripts/40 adapted in d534688). uu, natively, 4 jobs, seeds 40000–40399: `csmith:
  400 generated, 59 discarded, 341 agreed, 0 differed, 0 UBError, 0 crashed, 0 refused, 0 timed out`, discarded
  `{"slow":42,"sanitizer":16,"ILP32":1}`, 491 s. Summary and log: `various/10-csmith-40000-40399-*`.
- **Full gate** (`npm run gate -- full`, tree c6006ea474a0 = HEAD 03b571e, run wasi-libc-20261207-075418-6072):
  `gate full: PASS: 36 jobs on uu, bling, 86 records, 434095 passed, 9314 skipped; 6 min 56 s`.
  - uu, packages: toolkit 36/36, mid 39/39, rv32 43.
  - uu, apps: c 194/194, query 36/4, tensor 31, typed 35, wasm 260/260.
  - uu, tools: bench 4, gate 31.
  - uu, spec v1 18830 and v2 52811: native, native-checked, rt-native.
  - uu, corpora: c-testsuite native 219, torture native 1518, libc-test native 120; bench: 13 kernels in each of
    the 13 builds.
  - uu, real world (and the same in round trip): cjson 22 (ref 22), coremark 5 (5), embench 19 (19), lua 8 (5),
    quickjs 8 (8), sqlite 4 (5), zlib 7 (7).
  - bling (AArch64, natively, the one run at L4 the coordinator asked for): test/apps/wasm 262/262; spec native,
    native-checked and rt-native; bench, all 13 builds 13.
- 26cb02b: the Embench reference's minimum 17 → 19 (compiler-rt's `__multi3`), L3 and L4 ticked, Csmith in the
  README.

### Noteworthy decisions or failures
- bling's suites don't involve the C library (apps/wasm's tests, spec, the kernels), so AArch64 sees wasi-libc only
  through those. The full gate has no AArch64 suite for hosted C.
- CTK-019's Doom rung is on `ctk-019/doom`, not merged here. When the branches meet, its port layer must build
  against wasi-libc, as Lua's and QuickJS's had to.

### Remaining requirements and next action
- L5: the "after" timing (running), scripts/12 (build time and size, before and after), the README's numbers;
  decision 2 is reported with its sizes.

## Step 11: L5: timing, build time, size; the package question

The timing went through `tools/bench/uu.sh`, on uu's reserved CPU, for the real-world workloads, before (b6ffacb) and
after (03b571e). Kernels are freestanding, so the library cannot move them, and I didn't time them again. Build time
and size came from scripts/11 under `tools/uu/timed.sh` (scripts/12), in the same two copies. Every change over 5 %
is explained, one only as a hypothesis.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** L5: numbers recorded; decision 2 described for the user.
**Inferred user intent:** know what the switch costs before deciding on the PR.
**Commit (code):** 8b70c19 — "CTK-018 L5: timing of the real-world workloads before and after (tools/bench/uu.sh),
build time and size (scripts/12) in various/"; this step's commit (README, design doc, tasks).

### What I did
- `tools/bench/uu.sh libc-before libc-programs-before --workloads programs --rounds 5`, from a detached worktree at
  b6ffacb. Then the same from this tree as `libc-after`, while the full gate ran on the throughput CPUs.
  - Clock 3791–3795 MHz in both runs; the other reserved CPUs at most 0.2 % and 1.5 % busy.
  - Before: exit 1, "2 cell(s) failed": `ours` aha-mont64 and cubic, `lld: error: … undefined symbol: __multi3` (the
    old reference had no compiler-rt). After: every cell's check passed.
- **ctk-c's build (`ctkc`), median ms, before → after:**
  - cubic 159 → 50.1 (−68 %).
  - nettle-sha256 442 → 511~ (+16 %, noisy).
  - huffbench 485 → 511 (+5.4 %).
  - statemate 546 → 569 (+4.2 %), nbody 14.8 → 15.2.
  - CoreMark 6251 → 6217; zbench 1861 → 1883. The rest within ±2 %.
- **clang's (`ours`):**
  - CoreMark 4432 → 4656 (+5.1 %).
  - aha-mont64 and cubic now 859 and 310 ms. cubic's `long double` is binary128 in software there.
  - The rest within ±2.5 %.
- **Explanations.**
  - cubic (libcubic.c) spends its time in `acos`, `cos`, `pow` and `sqrt`; with `long double` = `double` those are
    musl's.
  - nettle-sha256 and huffbench copy and clear with `memcpy`/`memset`. musl's `memcpy` uses `memory.copy` only above
    `BULK_MEMORY_THRESHOLD` (ctk-c defines `__wasm_bulk_memory__`) and a C loop below it. The old library always
    called `__builtin_memcpy`. A hypothesis; I didn't profile it.
  - `ours` CoreMark: I fetched both `ours.wasm` from uu and disassembled them with `llvm-objdump-18 -d`. The core_*,
    crc*, matrix_*, cmp_* and calc_func functions are identical (3853 lines; 0 differences once call indices and
    `i32/i64.const` values are masked). So the +5.1 % is the module's layout (wasi-libc moves data and function
    indices), not a library call.
- **Build time and size** (scripts/11 via scripts/12; `various/libc-build-time-libc-{before,after}.json`).
  - scripts/11 first failed on uu: `fatal: not a git repository` (uu.sh's copies have no .git). It now takes
    `CTK_COMMIT`, which scripts/12 sets.
  - hello: 778 ms for the first compile in a process and 220 ms again → 2213–2228 ms and 603–607 ms. The module is
    12,644 B with 44 functions → 34,902 B with 96.
  - hello with an empty `$CTK_THIRD_PARTY`: 14,538 ms, so the index and headers cost about 12.3 s, once.
  - SQLite speedtest1: 12.5 s and 239,978 B → 16.0 s and 248,964 B. sqltest: 10.0 s and 230,941 B → 10.1 s and
    240,243 B.
- **Decision 2** (the package), measured on the laptop's `_third_party`. A published ctk-c would need the 874 member
  sources (1.4 MB), the 106 headers in their include directories (0.2 MB), and the laid-out headers and index
  (`ctk-c-libc-<key>`, 1.2 MB): about 2.8 MB uncompressed, against 30 MB for the extraction. The key hashes ctk-c's own
  sources, which a published tree fixes, so a prebuilt index stays valid. Shipping needs only a default location. Not
  built: the user decides at the PR. apps/c is `"private": true` today.
- README ("What it costs"), design doc §5 and §8.5, tasks.md L5 ticked.

### Why
- Timing before and after on the same machine, same CPU, same rounds: the brief's measure of the switch.

### What worked
- Masking indices and constants in the disassembly separated "the code changed" from "the code moved".

### What didn't work
- The `git rev-parse` in scripts/11 on uu's copies, as above.

### What I learned
- The library's code size dominates a small program's build time now: lowering and optimizing 96 functions instead of
  44, even with the members' front ends cached.

### What was tricky to build
- N/A.

### What warrants a second pair of eyes
- The memcpy explanation for nettle-sha256 and huffbench is unprofiled.

### What should be done in the future
- Build time: the members could be kept lowered (or optimized) rather than as front ends, if hello's 0.6 s matters.
- `memcpy`: if the small-copy path matters, ctk-c could lower musl's C loop better (it is wasi-libc's code, not ours
  to change).

### Code review instructions
- `various/libc-programs-{before,after}.md`, `various/libc-build-time-*.json`; scripts/11 and 12.

### Technical details
- The before worktree was `_third_party/ctk018-work/before` (detached at b6ffacb), removed after the runs. The uu
  copies are `~/ctk-uu/libc-before`, `~/ctk-uu/libc-after` and `~/ctk-uu/libc` (Csmith).
