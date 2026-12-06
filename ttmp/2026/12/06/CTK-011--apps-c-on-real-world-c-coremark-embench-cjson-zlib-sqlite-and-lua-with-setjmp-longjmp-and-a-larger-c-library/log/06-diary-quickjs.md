---
Title: 'Diary: QuickJS'
Ticket: CTK-011
Status: active
Topics:
    - compiler
    - c
    - webassembly
    - rv32
    - esp32-p4
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Phase P8, rung 8 of CTK-011: QuickJS (Bellard, 2026-06-04) built by ctk-c and run on interp, native x86-64 and the RV32 emulator against its own tests/test_*.js; compiler and C library fixes it needed; toward rung 15 (the toolkit running on this QuickJS)."
LastUpdated: 2026-12-06T13:49:51.707947305-05:00
WhatFor: "What the QuickJS agent was asked, did, found and committed, in order, with the exact failures."
WhenToUse: "To resume rung 8, to review its commits, or to rerun its campaign."
---

# Diary: QuickJS

The diary of the agent "quickjs" (phase P8, rung 8 of CTK-011), on branch `ctk-011/quickjs` in the worktree
`compiler-toolkit-wt/rw-quickjs`. Entries are in chronological order. Scripts of this agent are numbered 60–69 in
the ticket's `scripts/` (the SQLite+Lua agent has 50–59). This file is `06-…` although docmgr offered 05 in this
worktree: the SQLite+Lua agent took 05 on its branch (the coordinator's instruction).

## Step 1: The brief, the source, and two decisions from the user

I was given rung 8 of the ladder: QuickJS built by ctk-c, run on the interpreter, the x86-64 backend and the RV32
emulator against QuickJS's own `tests/test_*.js`, the compiler and library fixes it needs, then (stretch) a toolkit
module running on it, toward rung 15. This step is the reading, the choice of source, and the download. No code
changed yet.

### Prompt Context
**User prompt (verbatim):** "can we start more projects now? or do we need to wait on something" — then the user
chose QuickJS for its own agent (relayed by the coordinator). Two decisions arrived from the coordinator while I was
reading, quoted verbatim:
- "you can build and run it, it's vetted source. that's ok" — the pinned, sha256-checked official QuickJS release
  and its tests may be built and run natively (gcc or clang, its own Makefile, a native qjs running
  `tests/test_*.js`), in its own directory under `_third_party/` (or `~/ctk-uu/` on uu), never in the repository,
  nothing installed system-wide. Anything else downloaded stays untrusted. The native qjs is a third oracle beside
  the tests' asserts and the clang→wasm32 reference; where native and Wasm builds differ for good reasons (64-bit
  pointers: no NaN boxing natively), the wasm32 reference decides.
- "we do want native performance measurements" — once QuickJS passes, time a fixed workload (`tests/microbench.js` or
  a few fixed JS scripts) in four builds, as ratios against native gcc: gcc -O2 native, clang -O2 native, clang
  `--target=wasm32 -O2` on our x86-64 backend, ctk-c -O1 on our x86-64 backend. Timed runs only on the pve bench VM
  through scripts 12/13; a numbered script in 60–69 builds and times all four from a clean checkout; the results
  JSON goes in this diary.

**Assistant interpretation:** Pin Bellard's latest QuickJS, add a `quickjs` manifest to `apps/c/realworld/`, make it
compile with ctk-c (computed goto, workers, `os.exec` and the like configured away), run its tests on interp, native
and rv32emu, fix compiler and library bugs with regression tests, report what blocks the board; then the timing
script and the toolkit-on-QuickJS stretch.
**Inferred user intent:** A JavaScript engine is the first program on the ladder that can run the toolkit itself; it
opens the self-hosting loop (rung 15) and is a hard, realistic test of ctk-c's code generation and C library.
**Commit (code):** N/A (reading)

### What I did
- Worktree `rw-quickjs`, branch `ctk-011/quickjs` at 5968912; `npm ci` (the first `realworld.ts` call failed with
  `ERR_MODULE_NOT_FOUND`: no `node_modules` in a fresh worktree).
- Read the plan (rungs 8 and 15, oracles, the C library), the harness diary (02), `apps/c/README.md` (what ctk-c
  refuses: VLAs, `_Complex`, inline asm, **computed goto**, `_Thread_local`, labels in statement expressions),
  `apps/c/realworld/manifest.ts`, `fetch.ts`, `realworld.ts`, the zlib and cJSON manifests.
- **The source:** bellard.org lists 2026-06-04 as the latest release ("42% faster than the previous release" on
  bench-v8; custom small-block malloc, resizable ArrayBuffers, Iterator helpers, set methods, `Math.sumPrecise`).
  `quickjs-2026-06-04.tar.xz`, sha256 `b376e839b322978313d929fd20663b11ba58b75df5a46c126dd19ea2fa70ad2a`
  (621,500 bytes). Stored in `_third_party/archives/`; `realworld.ts fetch --offline quickjs` checked the hash and
  extracted it to `_third_party/quickjs-2026-06-04/`.
- Sizes (`wc -l`): quickjs.c 61,197, quickjs-libc.c 4,403, libregexp.c 3,448, libunicode.c 2,124 (+ the 5,206-line
  table header), dtoa.c 1,620, cutils.c 641, qjs.c 568; 89,582 lines of .c/.h in all.

### Why
- **Bellard's QuickJS over quickjs-ng:** the brief prefers it, it is the original the plan names, and nothing
  concrete argues for quickjs-ng: both need the same things from ctk-c (computed goto off, no threads). Bellard's
  2025-04-26 release dropped the bignum extensions (BigInt is now built in, no libbf), so there is no "no bignum"
  configuration to choose.

### What worked
- The download, the hash pin and the harness's extraction.

### What didn't work
- `node … realworld.ts fetch --offline quickjs` before `npm ci`: `code: 'ERR_MODULE_NOT_FOUND'`.

### What I learned
- **Configuration is in the source, not in `-D`s.** quickjs.c line 52: `#if defined(__EMSCRIPTEN__) #define
  DIRECT_DISPATCH 0 #else #define DIRECT_DISPATCH 1`; lines 71–77 turn on `CONFIG_ATOMICS` (pthread.h,
  stdatomic.h) and `CONFIG_STACK_CHECK` (`__builtin_frame_address(0)`) unless `__EMSCRIPTEN__`. quickjs-libc.c defines
  `USE_WORKER` (pthreads) unconditionally and includes dlfcn.h, termios.h, sys/ioctl.h, sys/wait.h, poll.h, signal.h,
  dirent.h outside `_WIN32`. So neither computed goto nor threads can be configured away with a `-D` alone.
- **NaN boxing:** quickjs.h defines `JS_NAN_BOXING` whenever `INTPTR_MAX < INT64_MAX` (no `JS_PTR64`): wasm32 takes
  it; JSValue is then a `uint64_t`.
- **The tests:** test_closure, test_language, test_loop, test_bigint need only `print`/`console.log`;
  `test_builtin.js` runs with `--std` (`std.gc()`, `os.setTimeout`, `os.platform` as globals); test_std.js imports
  `std` and `os` and uses `os.exec`, pipes and the like; test_worker needs workers; test_bjson needs a shared library.
  The newer tests import `./assert.js` as a module, so the module loader (files) must work.
- qjs.c needs `qjsc_repl[]`, bytecode that the Makefile makes with a native qjsc from repl.js; only the interactive
  mode uses it.

### What was tricky to build
- N/A (reading).

### What warrants a second pair of eyes
- N/A yet.

### What should be done in the future
- N/A yet.

### Code review instructions
- `apps/c/realworld/quickjs/manifest.json` (from Step 2 on).

### Technical details
- Archive: `https://bellard.org/quickjs/quickjs-2026-06-04.tar.xz`, sha256
  `b376e839b322978313d929fd20663b11ba58b75df5a46c126dd19ea2fa70ad2a`, top directory `quickjs-2026-06-04/`.

## Step 2: The first compiler bug — `constructor` is not a keyword

The first compile of quickjs.c stopped in quickjs.h at a union member named `constructor`, with an error message that
gave the cause away: the parser had looked the identifier up in a plain JavaScript object of GNU keyword spellings and
found `Object.prototype.constructor`. The fix asks for own properties; it went in as its own commit so the coordinator
can cherry-pick it to the other branches (Lua's lparser.c has a function named `constructor` too).

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** "Compiler bugs: fix in apps/c, each with a regression test"; the coordinator then asked
for the fix as a commit of its own, without QuickJS changes, and for its hash once the gates pass.
**Inferred user intent:** Fix the bug once, where every branch can take it.
**Commit (code):** e8e99bc — "ctk-c: identifiers named like Object.prototype members (constructor, toString,
__proto__) are ordinary names"

### What I did
- `node … src/cli.ts -I $S/inc -D__EMSCRIPTEN__ -DCONFIG_STACK_CHECK quickjs.c dummy.c` (scratch headers for
  sys/time.h and fenv.h) → `quickjs.h:1030:18: error: expected an identifier or '(' before 'function Object() {
  [native code] }'`. Line 1030 is `JSCFunction *constructor;`.
- Reduced to a 5-line program (`union U { F *constructor; int toString; … }`): same error.
- `src/parse.ts`: `ALIASES[t.text]` → `Object.hasOwn(ALIASES, t.text) ? … : undefined`. Looked for the same pattern
  elsewhere: `sema.ts` `lib in LIB_BUILTINS` (`__builtin_toString(1)` crashed with "called object type 'undefined'")
  and the `mode` attribute's table; both now use `Object.hasOwn`. The other `Record<string, …>` lookups in src/ are
  keyed by operators, wasm op names or fixed sets, not by identifiers.
- Tests: `test/programs/js-names.c` (+ `.expected` from clang, CTK-008 `02-expected-from-clang.ts`) uses
  `constructor`, `toString`, `__proto__`, `valueOf`, `hasOwnProperty`, `__lookupGetter__`, `isPrototypeOf`,
  `propertyIsEnumerable`, `__defineGetter__`, `toLocaleString` as members, variables, functions, typedefs, tags,
  labels, enum constants, macros and parameters; `compile.test.ts` refuses `__builtin_toString` and
  `mode(constructor)` as unknown. Before the fix: js-names.c fails with the same message (at `typedef int
  toLocaleString`), the compile test with "called object type 'undefined' is not a function".
- Gates on uu from an export of e8e99bc (`git archive e8e99bc | tar -x` into the scratchpad, so later edits in the
  worktree cannot leak into the gated tree): `17-uu.sh … 18-uu-gates.sh quickjs`, then the new
  `scripts/60-uu-corpus-gates.sh` (c-testsuite, torture, checksums). Results in Step 4.
- Sent the coordinator an interim note (the bug affects every agent).

### Why
- A plain object as a map answers every name of `Object.prototype`; C programs use such names freely.

### What worked
- `node --test test/programs.test.ts`: 32 pass (js-names.c structured and `--goto-all`).

### What didn't work
- My first gate run synced the live worktree; I stopped it (`TaskStop`; rsync reported `rsync error: unexplained
  error (code 255)`) because 60's second sync would have picked up the library work done meanwhile, and gated the
  exported tree instead.

### What I learned
- ctk-c compiles QuickJS's 61,000-line quickjs.c through sema in about 3 s; the bug was found in the first second.

### What was tricky to build
- N/A.

### What warrants a second pair of eyes
- Any other `obj[name]` with `name` from the program: I checked `src/*.ts`; the toolkit packages were not checked.

### What should be done in the future
- N/A.

### Code review instructions
- `git show e8e99bc`; `node --conditions=ctk-source --stack-size=4000 --test test/programs.test.ts test/compile.test.ts`.

### Technical details
- Scripts block: this agent numbers its scripts 60–69. `60-uu-corpus-gates.sh WORKTREE NAME`: syncs the tree with
  17-uu.sh, copies CTK-008's `scripts/` into the copy (17-uu.sh leaves `ttmp/` out, and those scripts import `apps/`
  by relative paths), runs c-testsuite (interp, native, rv32emu) and torture (interp, native) at 4 jobs each, then
  the checksums; logs in `~/ctk-uu/gates/NAME/`.
- The coordinator relayed (verbatim) that timed runs moved from pve to uu: "move all tests from pve to uu which is
  beefy beefy". On uu the last L3 group (CPUs 12–15 and 28–31) is reserved for timing; `~/ctk-uu/env` pins everything
  started through 17-uu.sh to the other 24 CPUs; timed runs go through `19-uu-timed.sh OUT_STEM CMD…` (one lock,
  pinned to CPU 15, interference and clock recorded). uu now has clang-18, lld-18, csmith, cvise, cmake, ninja.
- Also relayed: the SQLite/Lua agent fixed the basic-block dispatch in `codegen.ts` `cfgBody` (it listed every block;
  sqlite3VdbeExec's 1602 targets crashed the x86-64 register allocator after 445 s at 3.9 GB) and will add a
  `br_table` lowering for `switch` in the basic-block scheme; I take their commits by cherry-pick, not my own version.

## Step 3: What QuickJS needs from ctk-c and its C library

With the parser fixed, the rest of QuickJS needed two small compiler features and a layer of POSIX that a WASI
command can partly answer. I chose to compile quickjs-libc.c (QuickJS's `std` and `os` modules, which the tests use)
rather than write a replacement, so the C library grew the headers it includes, each function either working (time,
environment, realpath, directories, signals within the program, poll for timeouts, one-thread pthreads, fenv) or
failing the way POSIX allows when WASI cannot do it (processes, pipes, dlopen, terminals: ENOSYS, ECHILD, ENOTTY).

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** "Missing libc functions … add them in new files under apps/c/libc/src/"; the coordinator:
time.h gets gettimeofday, clock_gettime, localtime_r/gmtime_r and tm_gmtoff from me, strftime/mktime from the
SQLite/Lua agent, each in new .c files, header edits as added lines.
**Inferred user intent:** Build the real qjs, not a cut-down one, and grow the library in a way other ports reuse.
**Commit (code):** pending (gates)

### What I did
- **Configuration without editing QuickJS:** `realworld/quickjs/quickjs-wasm32.c` defines `__EMSCRIPTEN__` and
  `CONFIG_STACK_CHECK` and includes quickjs.c, so QuickJS's own wasm32 configuration (DIRECT_DISPATCH 0, no
  CONFIG_ATOMICS) applies to that translation unit only, with the JS stack limit kept. quickjs-libc.c and qjs.c see
  no `__EMSCRIPTEN__` (os.platform stays "linux", as the native build's). The clang reference build uses the same file.
- **Compiler:** `_Atomic(T)` as a type specifier is T (parse.ts; the `_Atomic` qualifier was already dropped):
  quickjs-libc.c's `atomic_fetch_add((_Atomic(uint32_t) *)ptr, v)` was refused. `__builtin_frame_address(0)` (sema.ts,
  codegen.ts): the shadow stack pointer, `global.get 0`; other levels are refused. Test: `test/programs/atomics.c`
  (+ clang's `.expected`), passes structured and `--goto-all`.
- **Freestanding header:** `include/stdatomic.h`: with clang its `__c11_atomic_*` builtins (as clang's own header),
  with ctk-c plain operations in statement expressions; the `atomic_*` typedefs are `_Atomic`-qualified.
- **C library headers (new):** `sys/time.h`, `signal.h`, `sys/wait.h`, `poll.h`, `dirent.h`, `dlfcn.h`,
  `termios.h`, `sys/ioctl.h`, `pthread.h`, `fenv.h`, `malloc.h`. **Added lines** to `time.h` (clockid_t, CLOCK_*,
  clock_gettime/getres, nanosleep, gmtime_r, localtime_r; `struct tm` gains `tm_gmtoff`, `tm_zone` on its one line),
  `unistd.h` (fork, exec*, pipe, dup, dup2, setuid, setgid, readlink, symlink, link, `_SC_OPEN_MAX`, `environ`),
  `stdlib.h` (setenv, unsetenv, realpath; `<alloca.h>` under `_GNU_SOURCE`/`_DEFAULT_SOURCE` as glibc), `stdio.h`
  (popen, pclose), `include/limits.h` (PATH_MAX 4096, NAME_MAX 255, as wasi-libc).
- **C library sources (new):** `posixtime.c`, `signal.c`, `process.c`, `env.c`, `realpath.c`, `poll.c`, `dirent.c`,
  `dlfcn.c`, `termios.c`, `pthread.c`, `fenv.c`. **Changed:** `stdlib.c` `getenv` reads env.c's list (setenv must
  be visible to getenv); `malloc.c` gains `malloc_usable_size` (qjs.c calls it in its trace mode).
- **`environ` is a macro**, `(*__ctk_environ())`, as on macOS: the list is read from WASI at its first use, so a
  program that reads `environ` before any getenv sees it filled, and `_start` does not import `environ_*` for every
  program. `extern char **environ;` in a program becomes a compatible redeclaration of the function (tested).
- **Test:** `test/libc/unix.c` + `unix.expected` (gcc + glibc, CTK-008 `10-libc-expected.ts`): 57 lines, equal on
  interp, native and rv32emu (`node --test test/libc.test.ts test/native.test.ts test/rv32emu.test.ts`: 51 pass).
- **Harness:** `Check.stderrEmpty` (manifest.ts, run.ts `ownCheck`; test in `realworld.test.ts`): QuickJS reports an
  exception in a timer's callback on stderr and still exits 0. `nativeModule` builds the native runtime first: in a
  fresh tree the reference's `.so` failed with `/usr/bin/ld: cannot find -lctkwasm` (the campaign test failed the
  same way when run alone).
- **The build:** `ctk-c -I $Q -D_GNU_SOURCE -DCONFIG_VERSION='"2026-06-04"' --stack-size 2097152
  quickjs-wasm32.c libregexp.c libunicode.c cutils.c dtoa.c quickjs-libc.c qjs.c repl-none.c` → 715,833 bytes in 13 s.
  The first run, `hello.js` on the interpreter: correct output (`hello 3 0.30000000000000004 9007199254740992 1e+21
  123.46 0.8414709848078965 bigint 100000000000000000000n`), 78 s.
- **The manifest** `realworld/quickjs/manifest.json`: program qjs, runs hello (ours), test_closure, test_language,
  test_builtin (`--std`), test_loop, test_bigint, test_cyclic_import, test_std_wasi (ours: test_std.js without
  test_popen, test_os, test_os_exec); the workarounds and notes say why.
- **Native oracle** (allowed since Step 1): `cp -r` of the extracted tree to `_third_party/quickjs-native-gcc`,
  `make -j4 qjs` (48 s). `./qjs` on the Makefile's test list: all pass (test_closure, test_language, `--std`
  test_builtin, test_loop, test_bigint, test_cyclic_import, test_worker, test_std, test_rw_handler: exit 0, no
  output). Our hello.js and test_std_wasi.js also run there (`test_std_wasi: 8 tests run, 3 skipped`).
  `--std tests/microbench.js` natively: 55.7 s.

### Why
- **`__EMSCRIPTEN__` in a wrapper rather than a patch:** QuickJS's sources stay byte-for-byte the release's, and
  `__EMSCRIPTEN__` is QuickJS's own name for "wasm32 without threads"; scoping it to one translation unit keeps
  quickjs-libc.c's platform code as on Linux.
- **Computed goto not built:** on WebAssembly a computed goto is a `br_table` too, so DIRECT_DISPATCH 0 loses nothing
  there. Estimate for `&&label`/`goto *p` in ctk-c: labels' addresses as small integers per function, `goto *e` as a
  dispatch through the basic-block scheme, and label addresses in static initializers (QuickJS's `dispatch_table` is
  a `static const void *const[]`), which need a relocation resolved after the function is lowered: 1–2 days with
  tests. Reported, not built.
- **Stack:** ctk-c puts the shadow stack after the data, growing down toward it (64 KiB by default); QuickJS limits
  recursion at 1 MiB below its starting frame, so the program gets 2 MiB (`stackSize`).

### What worked
- clang's `-fsyntax-only` with ctk-c's headers (`--target=wasm32 -nostdinc -isystem libc/include -isystem
  include`) listed every missing declaration at once; ctk-c stops at the first.

### What didn't work
- `node … 02-expected-from-clang.ts test/programs/atomics.c`: `passing 'typeof (*__ctk_p)' (aka '_Atomic(uint32_t)')
  to parameter of incompatible type 'unsigned int'` — clang keeps `_Atomic` in a statement expression's value; the
  header now uses clang's builtins under `__clang__`. Then `address argument to atomic operation must be a pointer
  to _Atomic type ('atomic_int *' (aka 'int *') invalid)`: the typedefs must be `_Atomic`-qualified.
- `10-libc-expected.ts test/libc/unix.c`: `Error: unix.c: SIGTERM` — gcc evaluated `printf`'s arguments right to
  left, so `pthread_mutex_unlock`, `trylock`, `lock` ran in that order and the last deadlocked. Every call whose order
  matters is now its own statement.
- unix.c on ctk-c: `realpath dir/sub/../a.txt = .dir/a.txt` against glibc's `./dir/a.txt` — the test stripped
  `realpath(".")` as a prefix, which is "/" under WASI; the test strips nothing when it is "/".
- `node … src/cli.ts --run qjs.wasm` compiles its inputs as C (`qjs.wasm:7:2: error: missing terminating "
  character`); a module runs through `realworld/run.ts --child interp MODULE ROOT - '[]' ARGV0 ARGS`.

### What I learned
- **QuickJS 2026-06-04, native gcc:** `BigInt.asUintN(64, -1n)` prints `-1n` (node: 18446744073709551615n), and
  `Math.cbrt(27)` is 3.0000000000000004 with glibc's cbrt. hello.js prints both; the reference decides for wasm32.
- QuickJS's Makefile compiles with `-fwrapv`; the reference build gets it too (`refFlags`).
- An exception in a timer callback (`os.setTimeout`) is printed by `js_std_dump_error` and the exit code stays 0,
  hence `stderrEmpty`.

### What was tricky to build
- `environ`: glibc fills it before `main`; ctk-c's `_start` must not read the environment for every program (new WASI
  imports everywhere, the board's lists), and the linker has no weak symbols to make it conditional. The macro gives
  a lazily filled list that direct readers see too.
- readdir: WASI's `fd_readdir` fills a buffer and may cut the last entry; the cookie of the last returned entry is
  where the next fill starts.

### What warrants a second pair of eyes
- `libc/src/env.c` and the `environ` macro (a program with `char **environ = …;` as a definition would not compile).
- `poll.c`: every open descriptor is "ready"; a read of stdin may then block, as with a terminal.
- `pthread_mutex_lock` on a locked normal mutex returns EDEADLK instead of hanging.

### What should be done in the future
- `path_symlink`, `path_filestat_set_times` and `poll_oneoff` in the hosts would let symlink, utimes and a real
  poll work.

### Code review instructions
- `apps/c/libc/src/{posixtime,signal,process,env,realpath,poll,dirent,dlfcn,termios,pthread,fenv}.c`, the headers,
  `apps/c/include/stdatomic.h`, `apps/c/src/parse.ts` (`_Atomic(`), `sema.ts`/`codegen.ts` (`frame_address`),
  `apps/c/realworld/quickjs/`.
- `node --conditions=ctk-source --stack-size=4000 --test test/libc.test.ts test/native.test.ts test/rv32emu.test.ts
  test/programs.test.ts test/realworld.test.ts` in apps/c.

### Technical details
- Files the tests read are copied into each run's directory (`files: tests → tests`); the module loader reads
  `./assert.js` through quickjs-libc's `js_load_file` (fopen) on WASI's file system.

## Step 4: The first campaign — the reference passes, the native engine chokes on JS_CallInternal

The harness built both modules and ran them: clang's reference passed every run it reached in milliseconds on the
native engine, ctk-c's build ran on the interpreter, but apps/wasm's x86-64 backend never finished compiling ctk-c's
module. That was the basic-block dispatch blow-up the SQLite/Lua agent had just found on sqlite3VdbeExec; QuickJS's
JS_CallInternal is 2,822 lines with 237 opcode cases and 210 `goto`s, so it is compiled in the basic-block scheme.
I took their fix by cherry-pick, as the coordinator asked, and committed the harness's uu opt-out on its own.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** "Pass on interp, native and rv32emu"; the coordinator: commit CTK_NO_TIMING_WAIT alone,
cherry-pick 05c4489 (the dispatch fix) rather than writing one.
**Inferred user intent:** Get every engine through the same QuickJS build, sharing fixes between agents.
**Commit (code):** 302ef96 — "realworld, corpora: CTK_NO_TIMING_WAIT=1 skips the wait for timed benchmarks";
65d80f5 — cherry-pick of 05c4489 "ctk-c: the basic-block scheme's dispatch enters only the entry, backward-jump
targets and setjmp landings"

### What I did
- `realworld.ts all --engines native --jobs 4 --work $scratch/rw quickjs` (laptop): ctk-c's build `715833 bytes,
  82113 lines, 12783 ms`; the reference failed first: `qjs.c:148:12: error: call to undeclared function
  'malloc_usable_size'` (clang 18 makes it an error; qjs.c includes malloc.h only under `__linux__`/`__GLIBC__`).
  The manifest's `refFlags` gained `-Wno-error=implicit-function-declaration` (the implicit int is wasm32's size_t).
- The native compile of ctk-c's module was at 3.1 GB RSS after 7 min 39 s (`ps`): stopped.
- Interp only, on uu (`17-uu.sh … quickjs-run …`): it waited — `waiting: a timed benchmark is running
  (~/.cache/ctk-timing.active)` — because other agents' pinned `19-uu-timed.sh` runs of `bench/run.ts` match the
  harness's `pgrep`. Added `CTK_NO_TIMING_WAIT` to `realworld/run.ts` and CTK-008's `11-corpus.ts`, set it in my
  60-uu-corpus-gates.sh; committed alone (302ef96); the coordinator exports it in `~/ctk-uu/env` for everyone.
- On uu: ctk-c `715613 bytes, 82113 lines, 16882 ms`, reference `1071799 bytes`; the reference (clang's module on
  the native engine) passed hello (48 ms), test_builtin (85 ms), test_closure (20 ms), test_language (19 ms).
- Cherry-picked 05c4489 (65d80f5); qjs rebuilt: 697,187 bytes (from 715,833: fewer dispatch targets).
- Board check by listing imports (`decode` of qjs.wasm): 20 WASI imports; the firmware's `wasmrt.c` has 8 of them
  (fd_write, fd_read, proc_exit, args_sizes_get, args_get, environ_sizes_get, environ_get, clock_time_get), so the 12
  file calls (path_open, fd_seek, fd_close, fd_fdstat_get, fd_prestat_get, fd_prestat_dir_name, fd_readdir,
  path_filestat_get, path_unlink_file, path_create_directory, path_remove_directory, path_rename) block it. Initial
  memory 34 pages (2.1 MiB: data and the 2 MiB stack) plus the heap.
- The toolkit's own QuickJS check (`packages/toolkit/scripts/quickjs-check.mjs`, which strips the TypeScript with
  `node:module`'s `stripTypeScriptTypes` and bundles each test file into one plain script) with QJS = the native gcc
  qjs: blocks 4, examples 13, more 14, types 5 tests, `failed 0` in both modes (6.9 s). Script
  `64-qjs-runner.sh` makes ctk-c's qjs the QJS of that script (QJS_ENGINE native/interp/rv32emu, QJS_MODULE).

### Why
- The reference must run where ctk-c's build runs; the harness compiles clang's module with the same native backend,
  and that backend had no trouble with clang's structured code.

### What worked
- The reference build and its runs; the native oracle; the toolkit's bundles on QuickJS 2026-06-04.

### What didn't work
- See above: the reference's implicit declaration, the native compile (3.1 GB, stopped), the harness's wait on uu.
- `64-qjs-runner.sh` first run: `line 12: CTK_REPO: set CTK_REPO to the repository` — five `..` instead of six from
  `scripts/` to the repository; fixed.
- `pkill -f "run.ts --child rv32emu …"` from my shell matched the shell's own command line and killed it (exit 144):
  the memory note about self-matching patterns applies to pkill as well as pgrep.

### What I learned
- ctk-c's module is a third smaller than clang -O2's (697–716 KB against 1,072 KB): clang inlines more.
- QuickJS's switch in JS_CallInternal, compiled in the basic-block scheme, is a chain of 237 `br_if`s until the
  SQLite/Lua agent's `br_table` lowering for switches lands: every opcode dispatch compares up to 237 times. That
  is why the interpreter needs 78 s for hello.js.

### What was tricky to build
- N/A.

### What warrants a second pair of eyes
- N/A.

### What should be done in the future
- The board: the firmware's WASI needs the 12 file calls (stubs returning ENOSYS would let qjs start; the tests need
  real files for `assert.js`, or a script passed without imports).

### Code review instructions
- `git show 302ef96`; `git show 65d80f5`.

### Technical details
- The reference's runs on the native engine take 19–85 ms against the native gcc qjs's 4–80 ms for the same tests.

## Step 5: QuickJS passes on the native engine; the toolkit's tests run on it

With the dispatch fix, apps/wasm's x86-64 backend compiles ctk-c's QuickJS in 25 s and every test run passes,
matching the reference build; the RV32 emulator gives the reference's output for hello.js. The stretch goal of the
brief also works: the toolkit's own tests, type-stripped and bundled by its `quickjs-check.mjs`, pass on ctk-c's
QuickJS in both check modes.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** "Pass on interp, native and rv32emu"; stretch: "run a small TypeScript-free JavaScript
program from the toolkit on the ctk-c-built QuickJS".
**Inferred user intent:** QuickJS built by ctk-c is a working JavaScript engine, and the toolkit runs on it.
**Commit (code):** pending (the manifest, scripts 60–64)

### What I did
- `63-quickjs-timing.ts so qjs2.wasm qjs2.so` (the harness's native compile): 24.6 s. `ctkc-wasi --dir ROOT qjs2.so qjs
  hello.js`: 72 ms, output identical to the reference's (`diff` against the reference's stdout from uu).
- Native engine, each in the copied `tests/` directory: test_closure (2 ms), test_language (4 ms), `--std`
  test_builtin (360 ms), test_loop (3 ms), test_bigint (7 ms), test_cyclic_import (2 ms), test_std_wasi (14 ms,
  `test_std_wasi: 8 tests run, 3 skipped`): all exit 0 with empty stderr. Sanity checks: a failing `assert` from
  `./assert.js` and a thrown Error give exit 1 with the message and stack; the end of test_closure is reached.
- RV32 emulator, hello.js: identical to the reference (2 min 39 s including the RV32 compile of the module).
- **The toolkit on ctk-c's QuickJS:** `OUT=… QJS_ENGINE=native QJS_MODULE=qjs2.so QJS=scripts/64-qjs-runner.sh node
  packages/toolkit/scripts/quickjs-check.mjs`: blocks 4, examples 13, more 14, types 5 tests, `passed N, failed 0`
  in both modes (27.1 s; the native gcc qjs takes 6.9 s for the same bundles). With `QJS_STACK=57344` (the P4's
  56 KB JavaScript stack): the same, 26.7 s.
- **The stack check:** `depth.js` (recursion of 500 … 32,000 levels, caught): ctk-c's qjs on the native engine with
  `--stack-size 57344` fails at 500 levels (InternalError: stack overflow, caught), with 262,144 at 2,000 (1,000
  pass), with the default 1 MiB: `wasm trap: call stack exhausted`, exit 134. The native gcc qjs: 56 KB fails at
  500, 256 KB at 500, 1 MiB at 2,000.
- uu: killing the campaign's parent left its four `run.ts --child interp` children running (parent pid 1, 1–1.5 GB
  each); I killed them by pid.

### Why
- The toolkit's quickjs-check.mjs already bundles the type-stripped sources into plain scripts for gb-riscv32's P4
  QuickJS; making ctk-c's qjs its runner is the smallest step toward rung 15 (ctk-c itself on this QuickJS).

### What worked
- Everything above.

### What didn't work
- The 1 MiB default JavaScript stack on the native engine: QuickJS checks only the shadow stack (where ctk-c keeps
  its frames' memory, 2 MiB here); each JavaScript call also nests JS_CallInternal on the engine's machine stack,
  which runs out first and traps (exit 134, "call stack exhausted") instead of throwing InternalError. A program that
  recurses without bound ends with a trap rather than a catchable exception; with `--stack-size` 256 KiB it throws.

### What I learned
- ctk-c's QuickJS uses less shadow stack per JavaScript call than the native gcc build uses C stack: at 256 KiB it
  reaches 1,000 levels, the native build 500.

### What was tricky to build
- N/A.

### What warrants a second pair of eyes
- Whether the manifest should give qjs a smaller default `--stack-size` (or `JS_DEFAULT_STACK_SIZE` through the
  wrapper) so that deep recursion throws on every engine; QuickJS's own tests do not recurse that deep.

### What should be done in the future
- Rung 15 proper: ctk-c (apps/c/src, with the toolkit and apps/wasm's decoder) bundled the same way and compiling a C
  file on this QuickJS.

### Code review instructions
- `scripts/64-qjs-runner.sh`; the commands above.

### Technical details
- The native backend's trap on stack overflow: `apps/wasm/src/native/runtime.c` line 77, a fault within 1 MiB of
  the stack pointer is "call stack exhausted".

## Step 6: Deep recursion traps on the native engine; scripts on the coordinator's 17-uu.sh; timing starts

Deep recursion behaves differently on the two wasm32 builds. With QuickJS's default 1 MiB JavaScript stack limit,
clang's build throws a catchable InternalError on the native engine. ctk-c's build instead ends in a trap: the
x86-64 machine stack runs out before QuickJS's check on the shadow stack fires. Both builds pass every test; only
recursion without a bound shows the difference. Separately, the coordinator made 17-uu.sh keep the shared uu
scripts current (8c3341b), after my sync had put an older 16-uu-setup.sh back. My scripts now use that 17-uu.sh
and run my own scripts from the synced worktree. I also gave the timing a second workload with a fixed amount of
work: microbench.js calibrates its own loop counts, so its wall time does not compare builds.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Pass the tests and write down where the builds differ. The coordinator: use
17-uu.sh from ctk-011/realworld, and call my own scripts as `bash ttmp/…/scripts/6x-….sh` inside ~/ctk-uu/NAME.
"we do want native performance measurements".
**Inferred user intent:** Timing numbers that mean something, and shared machinery that agents do not break for
each other.
**Commit (code):** 7e11264 — "realworld: QuickJS 2026-06-04 (rung 8), and scripts 60-64 (uu corpus gates, timing,
the toolkit on qjs)"; b8cc0d0 — "CTK-011 scripts 60-63: the coordinator's 17-uu.sh; the toolkit's test bundles as a
second timed workload"

### What I did
- Measured depth, then compared it with the reference build. The probe is `r(n){return n?1+r(n-1):0}`, called at a
  given depth in a fresh process; the engine is native and the JS stack limit is the default `--stack-size` of 1 MiB.

  | depth | ctk-c's qjs | clang's reference |
  |---|---|---|
  | 4,000 and 4,250 | 4000, 4250 | 4000, 4250 |
  | 4,500 to 5,000 | returns the depth | `caught stack overflow` |
  | 5,500 and 6,000 | `wasm trap: call stack exhausted` | `caught stack overflow` |

  Under `ulimit -s 16384` (the shell's default was 8192 KiB), ctk-c's build returns at 5,000 and gives
  `caught stack overflow` at 6,000 and 7,000.
- `depth.js` stepped the depth: 500, 1,000, 2,000 and so on, then 2,000 to 40,000 by 500. The first failure, per
  JS stack limit:

  | JS stack limit | ctk-c | reference | native gcc qjs |
  |---|---|---|---|
  | 56 KiB | 500 | 500 | 500 |
  | 256 KiB | 2,000 | 2,000 | 500 |
  | 512 KiB | 4,000 | 4,000 | – |
  | 768 KiB | 4,500 | 3,500 | – |
  | 1 MiB | trap | 4,500 | 2,000 |

  With 4 MiB, larger than the module's 2 MiB shadow stack, both builds fail at once with `SyntaxError: stack
  overflow at depth2.js:1:1`: the limit lies below the bottom of the stack, so that is a usage error.
- Restored the coordinator's shared scripts on uu with `rsync -a $canon/ uu:ctk-uu/scripts/`, then checked that
  16-uu-setup.sh exports CTK_NO_TIMING_WAIT again.
- Scripts 60 and 61 changed:
  - They call `u17`, which is the 17-uu.sh in the realworld worktree (U17 overrides it).
  - They call 62 and 63 as `ttmp/…/scripts/6x` inside the synced copy.
  - 60 no longer rsyncs CTK-008's scripts, because ttmp now travels with the worktree.
  - The running gate job's export got the new 60 by `mv`, so the job's later 60 stage uses the coordinator's 17.
- Scripts 62 and 63 changed:
  - The `build` step also bundles the toolkit's four test files: `quickjs-check.mjs` with `QJS=true`, whose failures
    are ignored.
  - Each round, `run` runs the four bundles one after another in a fresh directory and records one wall time per
    build.
  - The JSON compares the medians of the toolkit wall times. It also compares the geometric mean of microbench's
    per-test ratios. microbench's own wall time is recorded but not compared.
  - I smoke-tested `63 json` on a fake result directory.
- Started `61-quickjs-timing.sh $PWD 3` (REPS 3) at about 14:45.

### Why
- microbench.js picks its loop counts by time. A functional run of ctk-c's qjs on the native engine took 56.3 s,
  and the native gcc qjs took 55.7 s, so microbench's wall time hardly depends on the build.

### What worked
- Everything above.

### What didn't work
- The trap described above.

### What I learned
- The trap comes from the x86-64 stack, not the wasm one:
  - On the native backend, ctk-c's code uses about 1.6 KB of machine stack for each JavaScript call level: an 8 MiB
    stack is exhausted between 5,000 and 5,500 levels.
  - JS_CallInternal is a basic-block-scheme function with many locals. QuickJS's check sees only the shadow stack.
  - ctk-c uses less shadow stack than clang does, about 180 B for each level against about 230 B.
- The native engine runs the module on the host's main thread. The fault handler in
  `apps/wasm/src/native/runtime.c` turns a fault within 1 MiB of the stack pointer into "call stack exhausted".

### What was tricky to build
- N/A.

### What warrants a second pair of eyes
- One fix: ctkc-wasi could run the module on a thread with a larger stack, for example 64 MiB. Another: the manifest
  could note it. None of QuickJS's tests reaches that depth.

### What should be done in the future
- The native backend's frame size for basic-block-scheme functions. This is worth checking when the br_table
  lowering for switches lands, because it changes JS_CallInternal's shape.

### Code review instructions
- `git show b8cc0d0`.

### Technical details
- The probe:
  `printf 'function r(n){return n?1+r(n-1):0}\ntry{print(r(%d))}catch(e){print("caught", e.message)}\n'`.

## Step 7: The offset-fold fix and the switch br_table, cherry-picked; everything restarted on them

The coordinator sent two more ctk-c commits from ctk-011/sqlite-lua, and I cherry-picked both:
- 8b7d3e7: an `x + c` is folded into a load's offset only where the address cannot wrap.
- 8f13515: a dense switch in a basic-block-scheme function becomes one br_table.

With them, qjs is 691,660 bytes. All seven tests and hello.js still pass on the native engine, and the toolkit's
bundles still pass. The jobs started on the older compiler were stopped and started again on the new HEAD: the
uu campaign, the gates and the timing.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** The coordinator: "two more ctk-c commits on ctk-011/sqlite-lua to cherry-pick (-x),
in this order: 8b7d3e7 … 8f13515 … gate after picking these".
**Inferred user intent:** Every agent's QuickJS runs on the same, fixed compiler. The interpreter's dispatch should
stop being a compare chain.
**Commit (code):** 5c01e60 — cherry-pick of 8b7d3e7 "ctk-c: fold a constant into a load's or store's offset only
when the address cannot wrap"; 378e970 — cherry-pick of 8f13515 "ctk-c: a dense switch in the basic-block scheme is
one br_table when its targets follow it"

### What I did
- `git cherry-pick -x 8b7d3e7 8f13515`: both applied cleanly (auto-merged apps/c/README.md and codegen.ts).
- Rebuilt qjs with `cli.ts`: 691,660 bytes, against 697,187 before the switch lowering. The native compile took
  25.3 s.
- Native engine:
  - hello.js is identical to the reference.
  - All seven tests exit 0 with an empty stderr. test_builtin takes 213 ms, against 360 ms before.
  - The depth probe gives the same result as before: 5,000 levels return, and 5,500 traps.
- The toolkit's bundles on ctk-c's qjs (native engine): 36 tests, `failed 0` in both modes, 16.1 s on the laptop
  (27.1 s before). These are laptop wall times, an observation and not a timing.
- RV32 emulator, the depth probe, before the cherry-picks: `ok 250`, then `wasm trap: call stack exhausted`.
  - The emulator's machine stack is 1 MiB: `apps/wasm/src/backend/rv32/emu.ts`, `stack: [0x30000000, 1 << 20]`.
  - So ctk-c's QuickJS takes about 2–4 KB of RV32 stack for each JavaScript call level.
  - The P4's map gives the stack 256 KiB (`stack: [0x4ff40000, 0x40000]`). That is roughly 60–120 levels, while
    QuickJS's own check watches only the shadow stack.
- Stopped the jobs that ran the old compiler:
  - the uu campaign on all three engines (10 runs had finished, all exit 0; test_closure on rv32emu took 351 s,
    test_language on interp 25 s);
  - the timing run, which was still in its build step;
  - the gate on 7e11264, which was in apps/c's tests and had passed 28/36/36/230 so far.
- Killed their remote processes by pid.
- Started the jobs again on 378e970:
  - the gates: an export, the coordinator's 17-uu.sh and 18-uu-gates.sh, then my 60;
  - the campaign: `realworld.ts all --engines interp,native,rv32emu --jobs 4 quickjs` in ~/ctk-uu/quickjs-run;
  - the timing: `61-quickjs-timing.sh $PWD 3`.

### Why
- Gates and timings must describe the compiler on this branch's HEAD.

### What worked
- The cherry-picks and the native results above.

### What didn't work
- I tried to kill the gate processes on uu by matching `*"18-uu-gates.sh quickjs"*` in their command lines. The
  match included my own ssh shell, so it killed it: `Exit code 255`, after it had killed the gate's processes. This
  is the self-matching hazard again. Next time I list the processes first and kill them by pid.
- `rm -rf out/realworld/quickjs` inside an ssh `bash -c` script was refused by the safety check, which could not
  read the script. I dropped it: run.ts clears each run's directory when the run starts (`rmSync(t.dir, …)`,
  run.ts line 143).

### What I learned
- On the board, deep recursion is the first wall after the WASI calls. JS_CallInternal is a large function, and
  each nested JavaScript call costs kilobytes of machine stack. A recursion of 100 or more levels, which is plain
  JavaScript, would trap on the P4's 256 KiB stack.

### What was tricky to build
- N/A.

### What warrants a second pair of eyes
- Whether the rv32 backend's frame for JS_CallInternal is reasonable. It has hundreds of wasm locals. The register
  allocator's spill area sets the per-call cost.

### What should be done in the future
- Measure the RV32 frame size of JS_CallInternal from the backend's output (the prologue's `addi sp, sp, -N`).

### Code review instructions
- `git show 5c01e60 378e970` (the coordinator's commits, reviewed there).

### Technical details
- The RV32 depth probe:
  `for(const n of [250,500,1000,…]){try{r(n);print("ok",n)}catch(e){print("caught",n,e.message);break}}`.

## Step 8: Toward rung 15 — the toolkit's own tests on ctk-c's QuickJS

The toolkit's own tests now run on a JavaScript engine that ctk-c built, with the type annotations stripped. This is
the first step toward rung 15, where ctk-c runs on ctk-c's QuickJS. The coordinator asked for this step to be
recorded on its own.

### Prompt Context
**User prompt (verbatim):** see Step 1. The coordinator: "very good, especially the toolkit's own tests on ctk-c's
qjs. Put that in your diary as the first step toward rung 15."
**Assistant interpretation:** Record what ran and how to repeat it, as the starting point of rung 15.
**Inferred user intent:** The compiler-toolkit compiles itself, through C and through QuickJS.
**Commit (code):** 7e11264 (64-qjs-runner.sh); the compiler as of 378e970

### What I did
- Ran the toolkit's test files (`packages/toolkit/test/{blocks,examples,more,types}.test.ts`) through
  `packages/toolkit/scripts/quickjs-check.mjs`.
  - That script takes the TypeScript from `node:module`'s `stripTypeScriptTypes`.
  - It bundles each test file with the toolkit sources it imports into one plain script.
  - It runs that script under `$QJS` with checks off, then on.
- `QJS=scripts/64-qjs-runner.sh` with `QJS_ENGINE=native QJS_MODULE=qjs3.so`: ctk-c's QuickJS 2026-06-04,
  compiled by apps/wasm's x86-64 backend and run by ctkc-wasi.
- Result: blocks 4, examples 13, more 14 and types 5 tests, each `passed N, failed 0`, in both modes.
- The same with `QJS_STACK=57344`, the 56 KB JavaScript stack of gb-riscv32's P4 QuickJS: all passed.
- On the laptop (an observation, not a timing):

  | build | before the switch br_table | after it |
  |---|---|---|
  | ctk-c's qjs on the native engine | 27.1 s | 16.1 s |
  | clang's reference | 5.9 s | – |
  | native gcc qjs | 6.9 s | – |

### Why
- Rung 15 needs the toolkit and apps/c's compiler to run on QuickJS. The toolkit's tests are the smallest part of
  that, and they already pass.

### What worked
- Everything above, with no change to the toolkit.

### What didn't work
- N/A.

### What I learned
- The toolkit's bundles exercise closures, classes, Maps, generators and BigInt. ctk-c's QuickJS runs all of them
  correctly.

### What was tricky to build
- N/A.

### What warrants a second pair of eyes
- N/A.

### What should be done in the future
- The next steps toward rung 15:
  - Bundle apps/c's compiler the same way, with its imports of apps/wasm's decoder and validator.
  - Compile a C file with it on ctk-c's QuickJS.
  - Compare the module with the one node produces.
- The 2 MiB shadow stack and the native stack are the limits to watch, because the compiler's recursive descent
  goes deep (Step 9).

### Code review instructions
- `OUT=$scratch QJS_ENGINE=native QJS_MODULE=$qjs.so QJS=$PWD/ttmp/…/scripts/64-qjs-runner.sh node
  packages/toolkit/scripts/quickjs-check.mjs`. Build the .so with
  `63-quickjs-timing.ts so qjs.wasm qjs.so`.

### Technical details
- N/A.

## Step 9: Stack frames on both backends, recursion depth per engine, and the stack limit QuickJS would need

QuickJS checks for stack overflow by comparing `__builtin_frame_address(0)` with a limit. Under ctk-c that address
is the shadow stack in linear memory. Every JavaScript call also nests JS_CallInternal once on the engine's machine
stack, so the machine stack can run out first. I compared both builds' machine frames on apps/wasm's RV32 and
x86-64 backends with a new script, 65-frames.ts, and measured how deep JavaScript recursion goes on each engine with
the default stacks, using script 66.

JS_CallInternal's frame:

| backend | ctk-c | clang |
|---|---|---|
| RV32 | 3,104 B | 624 B |
| x86-64 | 1,584 B | 1,456 B |

The x86-64 backend coalesces spill slots (`coalesceSlots`, common/slots.ts); the RV32 backend does not call it. With
QuickJS's default limit of 1 MiB, the emulator traps after 330 levels of recursion with ctk-c's build and after 1,660
with clang's. Both trap before QuickJS throws. The coordinator logged stack-slot sharing as a backend item for
another agent; I did not change it.

### Prompt Context
**User prompt (verbatim):** see Step 1. The coordinator: "please finish the comparison script with clang's numbers.
Record the top 20 functions by frame size for both builds, on RV32 and x86-64, so the backend work has a measured
target. Do not start on stack-slot sharing in apps/wasm's allocators yourself. … For the board, note the recursion
depth each engine reaches with the default stacks, and what JS_SetMaxStackSize would need to be for QuickJS to throw
InternalError before the native stack traps. That may need ctk-c's `__builtin_frame_address` to reflect more than the
shadow stack. Write the idea down; don't build it yet."
**Assistant interpretation:** Measure, record and propose. Make no backend changes.
**Inferred user intent:** A measured target for the backend agent, and a known recursion limit for the board.
**Commit (code):** pending (scripts 65 and 66, `various/06-quickjs-frames-378e970.json`)

### What I did
- `65-frames.ts` compiles each module with both backends, as the engines do:
  - RV32: `compileRv32Image`; the frame size is the one its emitter reports.
  - x86-64: `compileWasm`; the frame is read from the prologue it emits, as the return address plus the pushed
    registers plus `sub rsp, N`.
  - Names come from the name section.
  - The modules were ctk-c's qjs (378e970, 691,660 B) and clang's reference qjs (1,071,960 B).
  - The JSON output is `various/06-quickjs-frames-378e970.json`.
- `66-qjs-depth.sh ENGINE MODULE LO HI STEP [LIMIT]` runs `66-qjs-depth.js`. It recurses LO, LO+STEP, and so on
  levels deep, prints each depth it reaches, and stops at the first caught error. When the engine traps instead, the
  last `ok` line is the deepest level reached.
- Checked the predicted limits against the engines (the tables below).

### The frames (top 20 of each build; bytes)

### rv32: the 20 largest frames (bytes)

| # | ctkc | bytes | clang | bytes |
|---|---|---:|---|---:|
| 1 | JS_CallInternal | 3104 | JS_ComputeMemoryUsage | 928 |
| 2 | lre_exec_backtrack | 2416 | JS_CallInternal | 624 |
| 3 | js_regexp_Symbol_replace | 800 | log_dd | 352 |
| 4 | resolve_labels | 784 | js_regexp_Symbol_replace | 336 |
| 5 | resolve_variables | 688 | reduce | 272 |
| 6 | js_atod | 464 | main | 224 |
| 7 | js_os_exec | 416 | expm1 | 224 |
| 8 | js_regexp_Symbol_split | 400 | js_json_to_str | 208 |
| 9 | main | 400 | js_printf_internal | 208 |
| 10 | js_print_object | 384 | js_regexp_Symbol_split | 176 |
| 11 | js_regexp_exec | 352 | js_array_from | 176 |
| 12 | js_dtoa | 352 | js_array_slice | 176 |
| 13 | js_array_from | 272 | js_promise_all | 160 |
| 14 | js_promise_all | 272 | lre_exec | 160 |
| 15 | JS_CopySubArray | 256 | rqsort | 160 |
| 16 | js_json_to_str | 256 | js_regexp_exec | 144 |
| 17 | JS_GetOwnPropertyNamesInternal | 224 | js_dtoa | 144 |
| 18 | js_parse_function_decl2 | 224 | js_atod | 144 |
| 19 | js_parse_destructuring_element | 208 | exp_core | 144 |
| 20 | js_parse_statement_or_decl | 208 | JS_GetOwnPropertyNamesInternal | 128 |

ctkc: 2026 functions, mean frame 36 B; clang: 1423 functions, mean frame 36 B
JS_CallInternal: ctkc 3104 B, clang 624 B
lre_exec_backtrack: ctkc 2416 B, clang - B
js_call_c_function: ctkc 80 B, clang 48 B
JS_CallFree: ctkc 32 B, clang 32 B
js_call_bound_function: ctkc 48 B, clang 64 B

### x86-64: the 20 largest frames (bytes)

| # | ctkc | bytes | clang | bytes |
|---|---|---:|---|---:|
| 1 | JS_CallInternal | 1584 | JS_CallInternal | 1456 |
| 2 | lre_exec_backtrack | 992 | lre_exec | 528 |
| 3 | resolve_labels | 768 | js_create_function | 480 |
| 4 | main | 576 | js_regexp_Symbol_replace | 448 |
| 5 | JS_GetOwnPropertyNamesInternal | 480 | JS_ComputeMemoryUsage | 416 |
| 6 | resolve_variables | 480 | js_printf_internal | 368 |
| 7 | js_atod | 464 | main | 368 |
| 8 | js_dtoa | 448 | JS_GetOwnPropertyNamesInternal | 320 |
| 9 | js_print_object | 416 | js_parse_function_decl2 | 320 |
| 10 | js_regexp_Symbol_replace | 416 | __ctk_format | 320 |
| 11 | js_os_exec | 416 | rqsort | 288 |
| 12 | js_parse_statement_or_decl | 400 | js_dtoa | 288 |
| 13 | re_parse_term | 368 | resolve_labels | 272 |
| 14 | js_parse_class | 336 | JS_DefineProperty | 256 |
| 15 | js_parse_postfix_expr | 320 | js_bigint_divrem | 256 |
| 16 | js_typed_array_indexOf | 320 | js_parse_class | 256 |
| 17 | js_atof | 304 | unicode_sequence_prop1 | 256 |
| 18 | js_parse_function_decl2 | 304 | js_atod | 256 |
| 19 | JS_DefineProperty | 288 | js_json_to_str | 240 |
| 20 | resolve_scope_var | 288 | js_parse_for_in_of | 240 |

ctkc: 2026 functions, mean frame 49 B; clang: 1423 functions, mean frame 55 B
JS_CallInternal: ctkc 1584 B, clang 1456 B
lre_exec_backtrack: ctkc 992 B, clang - B
js_call_c_function: ctkc 160 B, clang 96 B
JS_CallFree: ctkc 48 B, clang 48 B
js_call_bound_function: ctkc 96 B, clang 112 B

### Recursion with the default stacks
Measured with `66-qjs-depth.js`. QuickJS's limit is the default (JS_DEFAULT_STACK_SIZE, 1 MiB of shadow stack), and
both modules have a 2 MiB shadow stack.

| engine | machine stack | ctk-c's qjs | clang's qjs |
|---|---|---|---|
| native x86-64 | 8 MiB, the main thread (`ulimit -s 8192`) | ok 5,250, then **trap** "call stack exhausted" | ok 4,350, then **InternalError** at 4,400 |
| interpreter | node's (`--stack-size=4000`), maxDepth 100,000 calls | ok 5,400, then **InternalError** at 5,500 | ok 4,300, then **InternalError** at 4,400 |
| RV32 emulator | 1 MiB (emu.ts), minus 8 KiB of slack | ok 330, then **trap** | ok 1,660, then **trap** |
| P4, estimated | 256 KiB (P4 layout `stack: [0x4ff40000, 0x40000]`) | about 78 levels | about 400 levels |

Per level of `r(n)` recursion:

| stack | ctk-c | clang | how it was measured |
|---|---|---|---|
| shadow | 192 B | 240 B | limit 512 KiB: ctk-c ok 2,720, clang ok 2,180; 256 KiB: ok 1,360 and 1,080 |
| machine, x86-64 | 1.59 KB | 1.46 KB | 8 MiB / 5,275 and 8 MiB / 5,775 |
| machine, RV32 | 3.17 KB | 0.63 KB | 1 MiB / 335 and 1 MiB / 1,665 |

These match the frames of JS_CallInternal above, plus a few small helpers per level.

### What JS_SetMaxStackSize (qjs `--stack-size`) would need to be
QuickJS throws first only if its limit is below the machine trap depth times the shadow bytes per level, minus
whatever the script itself uses.

| engine | ctk-c | clang |
|---|---|---|
| native x86-64 | < 5,250 × 192 ≈ 1.0 MB, so the default 1 MiB traps. Checked: 917,504 throws at 4,800 and 983,040 at 5,150 | the default 1 MiB already throws (4,400 levels, below the trap at 5,775) |
| RV32 emulator | < 330 × 192 ≈ 63 KB. To check: 57,344 should throw at about 295 levels | < 1,660 × 240 ≈ 398 KB. To check: 360,448 should throw at about 1,500 |
| P4 (256 KiB) | about 12 KiB, which leaves about 60 levels | about 80 KiB, which leaves about 330 levels |

- These numbers hold for this one shape of recursion. Other paths have other ratios of machine to shadow bytes:
  regexp backtracking (lre_exec_backtrack: 2,416 B on RV32 under ctk-c), the parser's recursive descent,
  JSON.stringify, and getters calling into JS. A limit derived from `r(n)` is not safe for all of them. That is the
  reason for the idea below.
- The RV32 numbers should improve about 5× for ctk-c's build once the RV32 backend coalesces slots as x86-64 does.

### The idea (not built): a frame address that sees the machine stack too
QuickJS's whole check is `js_get_stack_pointer() < rt->stack_limit`, with `js_get_stack_pointer()` being
`__builtin_frame_address(0)` and `stack_limit = stack_top - stack_size`. If ctk-c's `__builtin_frame_address(0)`
returned a *virtual* stack pointer, the check would cover both stacks without any change to QuickJS:
- vsp = `__stack_pointer - k * machine_bytes_used`, or more conservatively the shadow top minus
  `max(shadow_used, machine_used * shadow_size / machine_size)`. That is, whichever stack is proportionally fuller,
  measured in shadow-stack bytes.
- Then one `--stack-size`, given in shadow units, works on every engine.
- `machine_used` has to come from the engine. One way is a host import (`ctk.machine_stack_used() -> i32`):
  - native: the stack top minus `rsp`;
  - RV32: the stack top minus `sp`, with the context's stackLimit giving the size;
  - interpreter: `depth` against `limits.maxDepth`, or a constant 0.
- The other way is a new intrinsic that each backend lowers to a read of its stack pointer. That is not standard
  wasm, so the import is the portable choice. QuickJS calls the check once per JS call and per parser level, so one
  host call each time is affordable.
- The semantic cost: `__builtin_frame_address(0)` would no longer be an address. QuickJS uses it only as a number to
  compare, but other programs may dereference it. So this should be opt-in: a ctk-c flag, or a distinct builtin
  that quickjs-wasm32.c maps `__builtin_frame_address` to with a `#define`, leaving every other program alone.
- A simpler alternative for the board: a per-engine `--stack-size` default chosen from the table above, set in the
  wrapper via `JS_SetMaxStackSize`. It is not safe for every path, as noted above.

### Why
- The coordinator wants a measured target for the backend work and a known limit for the board.

### What worked
- The prediction for the native engine (917,504 and 983,040 both throw InternalError).

### What didn't work
- N/A.

### What I learned
- On x86-64, ctk-c's frames are close to clang's: the mean is 49 B against 55 B, and JS_CallInternal is 1,584 B
  against 1,456 B.
- On RV32, the missing slot coalescing costs 5× in JS_CallInternal. That one function's frame decides the board's
  recursion depth.

### What was tricky to build
- Reading the x86-64 frame needs the emitted text. FunctionStats on x86-64 has slot counts but no frame size, so
  the script parses the prologue of each `__ctkw_fN:`.

### What warrants a second pair of eyes
- Whether `coalesceSlots` applies to RV32 as it is. The slot model is the same shared common/ code, but the RV32
  emitter lays out slots itself (`slotBase + 4 * slots`).

### What should be done in the future
- The backend item: coalesce slots on RV32, then rerun `65-frames.ts`. The JSON of this run is the baseline.
- After that: the opt-in frame-address idea, or a per-engine default in the wrapper.

### Code review instructions
- `node --conditions=ctk-source --stack-size=4000 ttmp/…/scripts/65-frames.ts --top 20 --name JS_CallInternal
  ctkc=qjs.wasm clang=ref.wasm`, run from apps/c.
- `bash ttmp/…/scripts/66-qjs-depth.sh rv32emu qjs.wasm 100 2000 10`.

### Technical details
- The probe of the board's risk: `function r(n){return n?1+r(n-1):0}`.

## Step 10: RV32 slot coalescing (949378e): JS_CallInternal 3,104 → 752 B, recursion 330 → 1,380 levels; the RV32 budget

The coordinator connected the x86-64 backend's slot coalescing to the RV32 backend (949378e), and I cherry-picked it.
I then reran the frame comparison and the depth probe on the same two modules. JS_CallInternal's RV32 frame shrank
from 3,104 B to 752 B, against clang's 608 B. ctk-c's qjs now recurses 1,380 levels deep on the emulator before the
machine stack traps, up from 330; clang's reaches 1,700. The 378e970 campaign had also turned up a budget limit:
test_builtin on rv32emu stopped at the emulator's 2e9 instructions. A run can now raise its budget.

### Prompt Context
**User prompt (verbatim):** see Step 1. The coordinator: "I wired coalesceSlots into the RV32 backend: 949378e …
Please cherry-pick it (-x) and rerun 65-frames.ts on JS_CallInternal. Report RV32 frame bytes before and after, and
the new recursion depth on the emulator. … the next lever is general slot coloring in common/slots.ts … don't start
it yourself."
**Assistant interpretation:** Pick it, measure before and after, and report the numbers.
**Inferred user intent:** Confirm the fix with numbers, and keep the remaining gap as a measured target.
**Commit (code):** d71bdf2 — cherry-pick of 949378e "apps/wasm RV32: coalesce spill slots after allocation, as x86-64
does"; d53b329 — "realworld: a run's rv32Steps raises the RV32 emulator's instruction budget"; 4ca6213 —
"realworld/quickjs: test_builtin gets an RV32 instruction budget of 1e11 and an hour on rv32emu"

### What I did
- Ran `65-frames.ts` again on qjs3.wasm (ctk-c 378e970) and ref.wasm (clang). The JSON is in
  `various/06-quickjs-frames-d71bdf2.json`, next to the earlier run's `06-quickjs-frames-378e970.json`.
- Ran `66-qjs-depth.sh rv32emu` on both builds with the default stacks.
- Checked the RV32 limits predicted in Step 9 against the old backend:
  - ctk-c with `--stack-size 57344`: `ok 290`, then `caught 300 InternalError stack overflow` (predicted ≈ 295);
  - clang with 360448: `ok 1490`, then `caught 1500` (predicted ≈ 1,500).
- The 378e970 campaign on uu: test_builtin on rv32emu ended with exit 1 after 475 s. Its stderr:
  `Error: emu runtime: the call stopped (limit) after 2000000000 instructions`.
  - This is EmuRuntime's default STEP_LIMIT, so it is a budget limit, not a miscompile.
  - The harness gained a per-run `rv32Steps`. The parent passes it as `CTK_RV32_STEPS` to the `--child` process,
    which gives it to `runRv32Emu` as `stepLimit`.
  - Test: a 100,000-iteration loop stops after 1,000 instructions with `rv32Steps: 1000`, and exits 0 without it.
  - QuickJS's test_builtin now has 1e11 instructions and an hour on rv32emu.

### RV32 after coalescing (top 20; bytes)

| # | ctkc | bytes | clang | bytes |
|---|---|---:|---|---:|
| 1 | lre_exec_backtrack | 912 | JS_CallInternal | 608 |
| 2 | JS_CallInternal | 752 | JS_ComputeMemoryUsage | 592 |
| 3 | resolve_labels | 576 | log_dd | 352 |
| 4 | resolve_variables | 416 | js_regexp_Symbol_replace | 304 |
| 5 | js_regexp_Symbol_replace | 400 | reduce | 272 |
| 6 | js_print_object | 288 | expm1 | 224 |
| 7 | js_regexp_Symbol_split | 272 | js_printf_internal | 208 |
| 8 | js_atod | 272 | js_json_to_str | 192 |
| 9 | js_os_exec | 272 | main | 192 |
| 10 | js_dtoa | 256 | js_regexp_Symbol_split | 176 |
| 11 | js_regexp_exec | 240 | js_array_from | 176 |
| 12 | JS_CopySubArray | 224 | js_array_slice | 176 |
| 13 | js_promise_all | 224 | lre_exec | 160 |
| 14 | main | 224 | js_promise_all | 144 |
| 15 | js_parse_destructuring_element | 208 | rqsort | 144 |
| 16 | js_typed_array_indexOf | 208 | js_dtoa | 144 |
| 17 | js_array_from | 192 | exp_core | 144 |
| 18 | js_array_slice | 192 | JS_GetOwnPropertyNamesInternal | 128 |
| 19 | js_iterator_proto_func | 192 | JS_JSONStringify | 128 |
| 20 | to_nfd_rec | 192 | js_regexp_exec | 128 |

ctkc: 2026 functions, mean frame 33 B; clang: 1423 functions, mean frame 35 B
JS_CallInternal: ctkc 752 B, clang 608 B
lre_exec_backtrack: ctkc 912 B, clang - B
js_call_c_function: ctkc 80 B, clang 48 B
JS_CallFree: ctkc 32 B, clang 32 B
js_call_bound_function: ctkc 48 B, clang 64 B


| | before (378e970) | after (d71bdf2) |
|---|---|---|
| JS_CallInternal, ctk-c | 3,104 B | 752 B |
| JS_CallInternal, clang | 624 B | 608 B |
| lre_exec_backtrack, ctk-c | 2,416 B | 912 B (clang inlines it into lre_exec) |
| mean frame, ctk-c | 36 B | 33 B |
| mean frame, clang | 36 B | 35 B |
| x86-64 | – | unchanged: JS_CallInternal 1,584 B (ctk-c), 1,456 B (clang) |
| rv32emu depth, default stacks, ctk-c | ok 330, trap | ok 1,380, trap |
| rv32emu depth, default stacks, clang | ok 1,660, trap | ok 1,700, trap |
| P4 (256 KiB), estimated, ctk-c | about 78 levels | about 335 levels |
| P4 (256 KiB), estimated, clang | about 400 levels | about 410 levels |
| `--stack-size` for InternalError first, rv32emu, ctk-c | < 63 KB | < 265 KB |
| `--stack-size` for InternalError first, rv32emu, clang | < 398 KB | < 408 KB |
| `--stack-size` for InternalError first, P4, ctk-c | about 12 KiB | about 64 KB |

On the P4, gb-riscv32's 56 KB JavaScript stack would now throw first, at about 290 levels.

### Why
- This is the coordinator's measurement request, plus the campaign failure.

### What worked
- The coalescing, by about 4×, and the predictions of Step 9.

### What didn't work
- test_builtin on rv32emu under the default instruction budget (above).

### What I learned
- Merging the slots of copies through memory (spilled loop parameters on back edges) accounted for almost all of
  JS_CallInternal's excess. The basic-block scheme's dispatch carries every value across the dispatch loop's back
  edge, and those copies are exactly what the coalescer merges.
- The remaining 752 against 608 B (about 1.2×) is what the general slot coloring that the coordinator assigns
  separately would target.

### What was tricky to build
- `exec()` in run.ts had no way to pass an environment. It now takes an optional `env`, which is added to the
  parent's environment.

### What warrants a second pair of eyes
- Whether an instruction budget belongs in the manifest or the harness should drop the step limit and rely on the
  timeout alone.

### What should be done in the future
- After the general slot coloring lands, rerun `65-frames.ts` and `66-qjs-depth.sh` against the two JSON files here.

### Code review instructions
- `git show d53b329` (manifest.ts, run.ts, test/realworld.test.ts); `git show 4ca6213`.

### Technical details
- The RV32 emulator runs about 11 M instructions/s on uu. The test_builtin run stopped at 2e9 instructions after
  475 s, of which about 300 s was the RV32 compile.

## Step 11: The timing — four QuickJS builds on uu's timing CPU

`61-quickjs-timing.sh` ran in full from a clean sync of 378e970. It built four builds of the same pinned release
and timed them on uu's CPU 15 through `19-uu-timed.sh`. Runs that do the same amount of work, the toolkit's four test
bundles, take:

| build | median | ratio to gcc |
|---|---|---|
| gcc -O2 (native) | 1,928 ms | 1 |
| clang-18 -O2 (native) | 1,885 ms | 0.98 |
| clang wasm32 -O2, on apps/wasm's x86-64 backend | 2,463 ms | 1.28 |
| ctk-c -O1, on apps/wasm's x86-64 backend | 4,281 ms | 2.22 |

Over microbench.js's 67 tests, the geometric means of the per-test ratios to gcc are 1.01 (clang), 1.70 (clang
wasm32) and 2.96 (ctk-c). Against clang's wasm32 build, ctk-c's code is 1.74× slower.

### Prompt Context
**User prompt (verbatim):** see Step 1. The user, through the coordinator: "we do want native performance
measurements". Four builds were wanted, with ratios against gcc and a numbered script that builds and times all four
from a clean checkout; the results JSON goes in the diary.
**Assistant interpretation:** Run 61 on uu once QuickJS passes, and record the JSON.
**Inferred user intent:** Know where ctk-c's code stands against the native compilers and against clang's wasm32 on
the same backend.
**Commit (code):** b8cc0d0 (the scripts); the measured tree is 378e970. Its x86-64 code is the same as HEAD's, since
d71bdf2 changes only RV32.

### What I did
- `OUT=$scratch/timing bash ttmp/…/scripts/61-quickjs-timing.sh $PWD 3`.
  - The build step ran on uu's throughput CPUs.
  - The timed step waited for the lock behind two other agents' timed runs (ctk013 and simd-3). It then ran
    15:22:43–15:31:49, 546 s in all.
  - CPU 15 ran at 3,796 MHz before and 3,794 MHz after. The other reserved CPUs were 0.1–1.0 % busy, with uu's load
    near 40 on the throughput CPUs.
- Every run exited 0, and every toolkit bundle printed `failed 0` (failedRuns 0 for each build).
- The JSON is in `various/06-quickjs-timing-20261206-144055.json`, including microbench's medians per test. Its
  summary, without the per-test table:

```json
{
 "what": "QuickJS 2026-06-04 on uu (Ryzen 9 3950X), CPU 15 (19-uu-timed.sh): `qjs --std tests/microbench.js` (per-test ns) and the toolkit's four test bundles (wall ms)",
 "versions": [
  "gcc (Ubuntu 11.4.0-1ubuntu1~22.04.3) 11.4.0",
  "Ubuntu clang version 18.1.8 (++20240731024944+3b5b5c1ec4a3-1~exp1~20240731145000.144)",
  "commit: n/a (rsync copy)"
 ],
 "state": [
  "before: load 40.55 39.68 34.14; cpu 15 at 3796 MHz; 2026-12-06T15:22:43-05:00",
  "after: load 33.15 36.88 35.35; 2026-12-06T15:31:49-05:00; 546 s; exit 0",
  "other reserved CPUs during the run: cpu12 1.0% cpu13 0.4% cpu14 0.2% cpu28 0.2% cpu29 0.2% cpu30 0.2% cpu31 0.1% ",
  "cpu 15 clock: 3796 MHz before, 3794 MHz after"
 ],
 "testsCompared": 67,
 "ratiosToGcc": {
  "gcc": {
   "toolkitWall": 1,
   "microbenchGeomean": 1
  },
  "clang": {
   "toolkitWall": 0.978,
   "microbenchGeomean": 1.01
  },
  "ref": {
   "toolkitWall": 1.277,
   "microbenchGeomean": 1.698
  },
  "ctkc": {
   "toolkitWall": 2.22,
   "microbenchGeomean": 2.961
  }
 },
 "builds": {
  "gcc": {
   "toolkitMs": [
    1928,
    1926,
    1941
   ],
   "toolkitMsMedian": 1928,
   "microbenchWallMs": [
    40243,
    39455,
    39787
   ],
   "failedRuns": 0,
   "microbenchTotalNs": 6420.38
  },
  "clang": {
   "toolkitMs": [
    1885,
    1885,
    1882
   ],
   "toolkitMsMedian": 1885,
   "microbenchWallMs": [
    41002,
    41207,
    40763
   ],
   "failedRuns": 0,
   "microbenchTotalNs": 6394.92
  },
  "ref": {
   "toolkitMs": [
    2463,
    2466,
    2457
   ],
   "toolkitMsMedian": 2463,
   "microbenchWallMs": [
    45764,
    44543,
    45217
   ],
   "failedRuns": 0,
   "microbenchTotalNs": 9031.02
  },
  "ctkc": {
   "toolkitMs": [
    4289,
    4281,
    4249
   ],
   "toolkitMsMedian": 4281,
   "microbenchWallMs": [
    44886,
    45265,
    45400
   ],
   "failedRuns": 0,
   "microbenchTotalNs": 16180.54
  }
 }
}
```

- Where ctk-c is furthest behind clang's wasm32 build (ctk-c time / reference time, microbench's per-test medians):

  | test | ratio |
  |---|---|
  | array_slice | 2.83 |
  | array_pop | 2.19 |
  | math_min | 2.12 |
  | array_length_decr | 2.05 |
  | regexp_replace | 2.05 |
  | weak_map_set | 2.01 |
  | weak_map_delete | 2.00 |
  | empty_loop | 1.99 |

- Where it is closest:

  | test | ratio |
  |---|---|
  | sort_bench | 1.29 |
  | string_build2 | 1.42 |
  | string_build_large2 | 1.43 |
  | typed_array_write | 1.45 |
  | string_build2c | 1.47 |

  The geometric mean over all 67 tests is 1.74.

### Why
- The user asked for native performance measurements.

### What worked
- Everything ran from a clean sync with one command.
- The timing protocol held: the clock was stable and the reserved CPUs were quiet.

### What didn't work
- microbench.js's own wall time does not distinguish the builds, because it calibrates itself: 39–46 s for every
  build. The toolkit bundles are the fixed-work comparison (Step 6).

### What I learned
- The native builds differ from the wasm32 builds in more than the compiler:
  - they use computed-goto dispatch (DIRECT_DISPATCH 1), while wasm32 uses a switch;
  - their JSValue is a 16-byte struct, while wasm32 uses a NaN-boxed uint64_t;
  - their pointers are 64-bit.
- Clang's own wasm32 build already costs 1.28× (toolkit) and 1.70× (microbench) against gcc. ctk-c's gap to
  clang on the same backend is 1.74× on microbench and 1.74× on the toolkit (4,281 / 2,463).
- The gap is widest on the opcode-heavy tests: empty_loop, array_pop and math_min. That points at
  JS_CallInternal's code: the basic-block scheme with its br_table dispatch, against clang's structured switch.

### What was tricky to build
- The toolkit bundles had to be made once in the build step (`QJS=true` makes quickjs-check.mjs only bundle) and
  then copied into a fresh directory for each run.

### What warrants a second pair of eyes
- That the per-test medians come from 3 runs of a self-calibrating benchmark. The toolkit's three wall times are
  within 0.8 % of each other for every build.

### What should be done in the future
- A rerun after the general slot coloring and any work on the basic-block scheme's code, with
  `61-quickjs-timing.sh $WT 3`.

### Code review instructions
- `ttmp/…/scripts/61-quickjs-timing.sh`, `62-quickjs-timing.sh` and `63-quickjs-timing.ts`. The JSON is in
  various/.

### Technical details
- The builds:
  - gcc 11.4.0;
  - clang 18.1.8;
  - the wasm32 modules: ctk-c's 691,440 B and clang's 1,071,799 B, each compiled to .so by apps/wasm's backend;
  - the runner: ctkc-wasi.

## Step 12: The campaigns on uu — QuickJS passes 8/8 on interp, native and rv32emu

The harness's campaign ran twice on uu, once per compiler state. The final one, on da1372e (the dispatch fix, the
offset fold, the switch br_table, the RV32 slot coalescing and the RV32 budget), passes every run on every engine.
On each run, the test file's own asserts and an empty stderr were checked, and stdout and the exit code had to equal
clang's reference build.

### Evidence and commits
- On 378e970: interp 8/8, native 8/8, ref 8/8, rv32emu 7/8. test_builtin on rv32emu was the "engine error"
  `the call stopped (limit) after 2000000000 instructions` (Step 10).
- On da1372e (`realworld.ts all --engines interp,native,rv32emu --jobs 4 quickjs`, in ~/ctk-uu/quickjs-run):

  | project | version | programs | interp | native | rv32emu | ref |
  |---|---|--:|---|---|---|---|
  | QuickJS | 2026-06-04 | 1 | 8/8 | 8/8 | 8/8 | 8/8 |

  | project | programs | lines | ctk-c ms | ms per 1000 lines | wasm bytes ctk-c / clang |
  |---|--:|--:|--:|--:|--:|
  | QuickJS | 1/1 | 82113 | 53589 | 653 | 691440 / 1071799 |

- Run times on uu, which was shared and at load about 40, including each child's RV32 compile:

  | run | interp | rv32emu | native | ref |
  |---|---|---|---|---|
  | hello | 306 s | 452 s | 103 ms | 235 ms |
  | test_closure | 35 s | 423 s | 33 ms | 177 ms |
  | test_language | 49 s | 382 s | 34 ms | 55 ms |
  | test_builtin | 1,478 s | 629 s | 272 ms | 118 ms |
  | test_loop | 30 s | 393 s | 23 ms | 22 ms |
  | test_bigint | 83 s | 433 s | 77 ms | 31 ms |
  | test_cyclic_import | 25 s | 349 s | 50 ms | 51 ms |
  | test_std_wasi | 47 s | 324 s | 58 ms | 58 ms |

- Counts, not timings:
  - ctk-c compiled 82,113 lines in 53.6 s on loaded uu, and in 17.5 s through `cli.ts` on the laptop.
  - clang -O2 --target=wasm32 compiled the same 8 files in 20.2 s on the laptop, run one after another; clang -O0
    took 2.7 s.
  - The modules: ctk-c's is 691,440 B, clang's 1,071,799 B (0.65×).
- Gates on 378e970 (export, coordinator's 17-uu.sh, 18-uu-gates.sh, then 60):
  - npm test exit 0: every workspace, 28/36/36/237/237/36/4/31/35/192/192 tests, 0 failed.
  - spec: v1 18,830 and v2 27,343 passed, 0 failed, on each of interp, native, native --checked, rv32 and rv32-emu.
  - c-testsuite: interp 216, native 217, rv32emu 217 pass, the baseline.
  - torture: interp 1,455 and native 1,455 pass (1,461 compiled), the baseline.
  - checksums: "all checksums equal clang's".
  - `== 60 exit 0`.
- Gates on 73cf2d2 (18-uu-gates.sh as NAME quickjs-head): running.

### Noteworthy decisions or failures
- test_builtin on the interpreter took 24.6 min of its 40 on a loaded uu, so its interpreter timeout is now an hour
  too (063919f).

### Remaining requirements and next action
- Finish the gates on 73cf2d2, then the final report.

## Step 13: Final gates on 73cf2d2; the hand-off

The last code commits are d53b329 (the harness's rv32Steps, with its test) and the cherry-pick d71bdf2 (the RV32
slot coalescing). I gated the tree that contains both, 73cf2d2, with `18-uu-gates.sh` under NAME quickjs-head.
Everything after it is the diary or the manifest's data (063919f: a timeout).

### Evidence and commits
- npm test exit 0 in every workspace:

  | workspace's tests | pass | fail |
  |---|---|---|
  | each, in order | 28, 36, 36, 238, 238, 36, 4, 31, 35, 194, 194 | 0 |

  apps/c has 238, including the rv32Steps test; apps/wasm has 194, including slots.test.ts.
- spec: v1 18,830 and v2 27,343 passed, 0 failed, on each of interp, native, native --checked, rv32 and rv32-emu.
- The corpus gates on 378e970 passed (Step 12). Between the two trees the compiler differs only by d71bdf2, which
  touches only the RV32 backend; the coordinator gates d71bdf2 on its own branch.
- The branch, `ctk-011/quickjs`, from base 5968912:
  - mine: e8e99bc, cdb0b4e, 26be527, 50d64e8, 302ef96, 7e11264, b8cc0d0, 8ebbdf0, 1b3a3d7, da1372e, d53b329,
    4ca6213, 73cf2d2, 063919f, 29ae003, bcaaa62, and this step;
  - cherry-picks: 65d80f5 (05c4489), 5c01e60 (8b7d3e7), 378e970 (8f13515), d71bdf2 (949378e).

  Nothing was pushed.

### Noteworthy decisions or failures
- What blocks the board, in order:
  1. The P4 firmware's WASI lacks the 12 file calls qjs imports. A script given without imports would still need
     `path_open` for the script file itself, unless the firmware passes the source in another way.
  2. The machine stack. After d71bdf2, recursion reaches about 335 levels on the P4's 256 KiB. QuickJS throws first
     only with a JavaScript stack limit of about 64 KB or less; the P4 QuickJS's 56 KB qualifies. The general fix is
     the frame-address idea of Step 9.
  3. Memory: 34 pages initially (2 MiB of shadow stack and the data), plus the heap. The shadow stack could shrink
     to match the JavaScript limit.

### Remaining requirements and next action
- Rung 15: bundle apps/c's compiler for QuickJS, as Step 8 describes.
- The backend items the coordinator assigns: general slot coloring, against the two frame JSON files.
- A timing rerun after that work.
