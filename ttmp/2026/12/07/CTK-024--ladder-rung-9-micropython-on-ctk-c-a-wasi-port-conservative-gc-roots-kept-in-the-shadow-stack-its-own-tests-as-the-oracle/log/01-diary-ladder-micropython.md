---
Title: 'Diary: ladder micropython'
Ticket: CTK-024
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
LastUpdated: 2026-12-07T09:46:01.646310479-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: ladder micropython

Rung 9 of CTK-011's ladder: MicroPython built by ctk-c over a WASI port of our own, its conservative GC's roots kept
visible, its own `tests/*.exp` as the oracle. Steps are in chronological order.

## Step 1: The ticket, the release, and a first native build of our port

The brief (from the coordinating agent, CTK-016's lane) asks for rung 9 end to end: ticket, pinned release, a port
layer, a correct answer to the conservative-GC roots problem with a stress test, the `.exp` tests as the oracle, a
reproduction script, timing on uu, and the gate. I created the ticket and this diary, pinned the newest release, wrote
the port (config, HAL, time, GC collection, main) and built it natively with gcc through upstream's own py.mk and
mkrules.mk, which also gives upstream's generated headers to check our generator against later.

### Prompt Context
**User prompt (verbatim):** "start the ladder too" (the user's words after the coordinator proposed "Coverage: three
medium ladder rungs (MicroPython, zstd and xz, chibicc)"; zstd, xz and chibicc are CTK-023's, in parallel)
**Assistant interpretation:** Do rung 9 (MicroPython) of the ladder fully: release, port, GC roots, tests as oracle,
reproduction script, timing, gate; optionally the PicoCalc last.
**Inferred user intent:** Widen ctk-c's real-world coverage with an interpreter whose GC is the hard part, measured
and gated like the earlier rungs.
**Commit (code):** none yet

### What I did
- `docmgr ticket create --ticket CTK-024 …`; `docmgr doc add --doc-type log` (this file) and `--doc-type design-doc`.
- Release: `gh api repos/micropython/micropython/releases` lists v1.29.0 (2026-08-24) as the newest. Downloaded
  `https://micropython.org/resources/source/micropython-1.29.0.tar.xz` (160,918,600 bytes; it carries `lib/`'s
  submodules), sha256 `d925a7c664e79a2bdf3dfcb285ba5e2237041cc35a0bd4ee573b6c5711efeca0`, into
  `_third_party/archives/`; `realworld.ts fetch micropython` checked it and extracted it.
- The port, `apps/c/realworld/micropython/port/`: `mpconfigport.h` (EXTRA_FEATURES as the webassembly port, NLR by
  setjmp, MPZ longs, double floats, VfsPosix at /, no threads/sockets/select/asyncio/machine), `mphalport.h`,
  `mphal.c` (stdio and clocks via the C library), `modtime_port.c`, `gccollect.c`, `main.c` (unix's command line,
  smaller), `qstrdefsport.h`, and a `Makefile` for native builds (upstream's py.mk, extmod.mk, mkrules.mk).
- `make -C …/port MPTOP=<release> BUILD=_third_party/native-micropython-1.29.0/gcc PYTHON="python3 -I" CC=gcc`.

### Why
- v1.29.0: the newest official release; the micropython.org tarball is the project's own source release.
- The port follows upstream's minimal/unix shape so that upstream's run-tests.py can drive it unchanged.

### What worked
- After three fixes the gcc build links and runs: `echo 'print("hi", 2**100, [x*x for x in range(5)])' | …/micropython`
  printed `hi 1267650600228229401496703205376 [0, 1, 4, 9, 16]`.

### What didn't work
- `node … realworld.ts fetch micropython` first failed with `ERR_MODULE_NOT_FOUND`: the new worktree had no
  `node_modules`; `npm install` fixed it.
- First native link: `multiple definition of 'mp_sys_stderr_obj'` (shared/runtime/sys_stdio_mphal.c and
  extmod/vfs_posix_file.c both define the sys stdio objects: dropped the former), `undefined reference to
  'mp_lexer_new_from_fd'` (needs `MICROPY_HELPER_LEXER_UNIX`), `undefined reference to 'mp_hal_stdout_tx_strn_cooked'`
  (added to mphal.c); and a warning `"MICROPY_EMIT_NATIVE" redefined` (it is derived in mpconfig.h: removed ours).
- `python3 -I tests/run-tests.py --help` failed with `ModuleNotFoundError: No module named 'test_utils'`: -I drops the
  script's directory from sys.path. `scripts/10-run-tests.py` runs it with only the release's tests/ put back.

### What I learned
- py/gc.c marks a root only when it is a block's exact head (`VERIFY_PTR` requires block alignment, then
  `ATB_GET_KIND == AT_HEAD`); a pointer into an object's later blocks keeps nothing alive.
- The webassembly port finds roots with emscripten's `emscripten_scan_registers` (Asyncify spills the Wasm locals).

### What was tricky to build
- N/A yet.

### What warrants a second pair of eyes
- N/A yet.

### What should be done in the future
- N/A

### Code review instructions
- `apps/c/realworld/micropython/port/` and `scripts/10-run-tests.py`.

### Technical details
- 347 tests in basics, micropython, misc, extmod, float, import, io, stress, unicode and cmdline ship a `.py.exp`.

## Step 2: genhdr in TypeScript, ctk-c's first build, and setjmp after a comma

ctk-c's harness must not run the download's scripts, so MicroPython's generated headers (qstrs, module and root-pointer
registrations, version) are made by `micropython/genhdr.ts` with ctk-c's own preprocessor, reading makeqstrdata.py's
tables as text. The harness got a small hook for it (`generate` in a manifest, `gen:` paths). ctk-c then refused
MicroPython's `nlr_push`, a setjmp after a comma; I taught the lowering that case, with a test that fails without it.
After that ctk-c compiled all of MicroPython (100,587 lines read) and the hello run passed natively.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Build MicroPython with ctk-c inside the existing real-world harness.
**Inferred user intent:** The rung runs under the same harness and gate as the others.
**Commit (code):** not yet committed (Step 4 lists the commits)

### What I did
- `apps/c/realworld/micropython/genhdr.ts`: qstrdefs.generated.h, moduledefs.h, root_pointers.h, mpversion.h; cached by
  a sha256 of its inputs (`gen/genhdr/inputs.sha256`).
- `manifest.ts`: `generate?: string` (an `ours:` module), `Project.gen`, `gen:` in `pathOf`; `realworld.ts` calls the
  module after fetching. `loadProject` takes `work`.
- `src/lower.ts`: `findSetjmp(x, commas)` accepts a setjmp as the right operand of a comma that could itself come first;
  `sjSplit` lowers those commas' left operands before the split, once, and `sjCommas` makes the later lowering of the
  comma skip them. Test: `test/sjlj/comma.c` (+ `.expected` from clang -O1 and -O0 natively, identical) and two
  accepted/refused cases in `test/sjlj.test.ts`.
- Manifest defines: `FFCONF_H` (extmod.mk sets it unconditionally).

### Why
- Running upstream's Python generators would break realworld.ts's rule that downloaded code is never run natively by
  the harness; the algorithms are short and their tables are data.
- The comma: `nlr_push(buf)` is `(nlr_push_tail(buf), setjmp((buf)->jmpbuf))` with MICROPY_NLR_SETJMP. ctk-c splits a
  statement at its setjmp and restarts the statement's rest after a longjmp; with the comma's left operand in the rest,
  `nlr_push_tail` would run again after every longjmp and push a stale handler. Lowering it before the split is exactly
  C's order (the comma's left is sequenced before its right).

### What worked
- Our genhdr against upstream's (the gcc build's BUILD/genhdr, same configuration): qstrdefs.generated.h identical
  line for line (592 lines without comments); root_pointers.h and moduledefs.h equal up to spaces.
- `node --test test/sjlj.test.ts`: before the lowering change `# fail 5` (interp: comma.c, rv32emu: comma.c, native,
  "setjmp where it is evaluated first is accepted"); after it `# pass 41`, `# fail 0`.
- `realworld.ts run micropython`: `ctk-c 135677 bytes, 100587 lines, 31650 ms`; hello: native pass.

### What didn't work
- `realworld.ts build micropython` →
  `py/modsys.c:40:2: error: 'genhdr/mpversion.h' file not found`: the sources include mpversion.h even when
  preprocessed for qstrs; genhdr.ts writes it first now.
- → `lib/oofatfs/ff.h:33:2: error: expected "FILENAME" or <FILENAME>`: `#include FFCONF_H` (extmod/modvfs.c includes
  vfs_fat.h unconditionally); the define now comes from the manifest.
- → `py/objgetitemiter.c:41:9: error: setjmp is not supported here: it must be evaluated before the rest of its
  statement (C11 7.13.1.1), not after `&&`, `||` or a comma, …` (fixed above).
- The reference build (clang wasm32): `the native engine on the reference: malformed section id`. clang compiles
  setjmp to Wasm exception handling (a tag section, id 13), which apps/wasm does not implement: as Lua, MicroPython has
  no reference build (lua's manifest records the same).
- My first upstream run-tests.py run hung for 20 minutes: its REPL feature checks open a pty and wait for a banner;
  our port read stdin as a script. The port now says "no REPL" on a terminal (natively); for the WASI build, whose
  standard streams all look like terminals, the wrapper script says it.

### What I learned
- The webassembly port avoids the problem by emscripten's Asyncify-based scan; there is no clang flag for it.

### What was tricky to build
- The comma split: the left operands must be lowered after `ensureOpen` and before the jmp_buf stores, outermost
  first (`commas.unshift` in a post-order walk), and the same TExpr must not lower its left again later.

### What warrants a second pair of eyes
- `findSetjmp`'s comma rule: a comma visited as `first` passes `first` to both operands; a setjmp in the left operand
  plus one in the right is still "two setjmp calls".

### What should be done in the future
- N/A

### Code review instructions
- `apps/c/src/lower.ts` (`findSetjmp`, `sjSplit`, `sjCommas`), `apps/c/test/sjlj/comma.c`, `apps/c/realworld/micropython/genhdr.ts`.

### Technical details
- Upstream's generated headers for comparison: `make -C apps/c/realworld/micropython/port MPTOP=… BUILD=… PYTHON="python3 -I"`.

## Step 3: The GC roots: a mid pass, -fgc-roots, and a test that fails without it

The conservative GC is the rung's hard part. I wrote `keepGcRoots` (packages/mid, opt/gcroots.ts): before each call
that may reach a collector, the values live across the call that may hold a pointer are stored (volatile) into a slot
area of the caller's frame on the shadow stack, which the collector scans. ctk-c runs it after the optimizer with
`-fgc-roots[=F,G]`; the manifest uses `-fgc-roots=gc_collect`. The port's gc_collect scans the shadow stack and treats a
pointer into a block as a reference to its head, because optimized code may hold only interior pointers.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Decide and document how roots are found; make it correct and prove it with a stress test
that fails when roots are missed.
**Inferred user intent:** No lucky GC: a design whose correctness argument holds on every engine.
**Commit (code):** not yet committed

### What I did
- `packages/mid/src/opt/gcroots.ts` (`keepGcRoots`), exported from ctk-mid; `CompileOptions.gcRoots` in
  `apps/c/src/index.ts`, `-fgc-roots[=F,G]` in the CLI and in the harness's flags (build.ts; clang gets nothing).
- `apps/c/test/gcroots/list.c`: a mark-and-sweep collector over the shadow stack (every allocation collects; a freed
  block is poisoned with 0xdeadbeef and reused first) and two workloads whose objects are held only in locals.
- `apps/c/test/gcroots.test.ts`: interp, rv32emu and native print "roots kept" with `-fgc-roots=gc_collect`; interp and
  native print "roots missed" without it; and fewer stores with a named collector than with every call.

### Why
- Options weighed (design doc §3): spilling at every call site (binaryen's SpillPointers; this pass, restricted to
  calls that can reach the collector) versus keeping pointers in the shadow stack for their whole life, versus split
  heaps or root registration (they do not cover C locals at all). Only the spill covers every value of every engine
  (interp, native, RV32, Wasm emitted for V8), because it is in mid, before any target.

### What worked
- `node --test test/gcroots.test.ts`: `# pass 4`. By hand, `ctk-c --run --engine native list.c`: without the flag
  `build_and_walk 39001 / two_lists -1 / roots missed`; with it `780040 / 435 / roots kept`.

### What didn't work
- gcc -O2 on list.c spun forever (roots in callee-saved registers, a list made cyclic by reuse): the walks now stop
  after n steps. The native gcc build is not a meaningful run of this test (MicroPython's native port scans registers
  with setjmp; list.c does not).
- On the interpreter the first version stopped with `UBError: br: operand 0 is poison`: `p < stack_top` compares
  pointers into different frames, which C leaves undefined and mid's interpreter checks. The scan now walks addresses
  as integers.
- The store-count test first asserted 0 stores without the pass and got 5: the program's own volatile locals.

### What I learned
- After legalizeMid the stores lose `volatile` (facts are dropped), which is fine: no backend pass removes stores.

### What was tricky to build
- Liveness on mid's blocks with parameters: liveOut(B) is the successors' liveIn minus their parameters; a
  terminator's operands (edge arguments included) are uses at B's end. A ptr value needs `ptr.toint` before an i32.store.

### What warrants a second pair of eyes
- The reach analysis: direct calls through the call graph to the named collectors, every call_indirect, never an
  import. A collector reached through a host callback would be missed (MicroPython has none on WASI).
- The frame made for a function without one: frame.enter before the entry's first value, frame.leave before each ret.

### What should be done in the future
- Fewer stores: a value stored at a dominating call and unchanged since need not be stored again.

### Code review instructions
- `packages/mid/src/opt/gcroots.ts`, `apps/c/test/gcroots.test.ts`, `apps/c/realworld/micropython/port/gccollect.c`.

### Technical details
- The scan in gccollect.c resolves a word pointing into the GC pool to its block's head by walking the allocation table
  back over TAIL blocks (2 bits a block, py/gc.c's encoding).

## Step 4: The oracle: upstream's run-tests.py on gcc and ctk-c, the harness's runs, the commits

With the build and the GC roots in place, the oracle: upstream's `tests/run-tests.py` over the 347 `.py` tests of
basics, micropython, misc, extmod, float, import, io, stress, unicode and cmdline that ship a `.exp`, on the gcc -O2
build of our port (the reference) and on ctk-c's. The first runs showed errno numbers differing (OSError 28 where the
tests expect 22: wasi-libc numbers errors as WASI does), which a `MICROPY_USE_INTERNAL_ERRNO` plus wrappers around
vfs_posix's calls fixed; and the native build following a stale `PWD` (fixed: only the WASI build changes to `PWD`).
The harness then got the same tests as runs (judged by all of stdout against the `.exp`), twice: as built and under
the GC stress.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** the oracle is the release's own tests with `.exp` files; counts, and every failure classified.
**Inferred user intent:** evidence that the compiled interpreter is correct, not merely that it runs hello.
**Commit (code):** 2ff3658 — "ctk-c: setjmp as the right operand of a comma …"; 8a79e65 — "mid, ctk-c: -fgc-roots …";
f9fdac8 — "realworld: generated files …, stdoutFile checks, -fgc-roots"; 8db6d39 — "realworld: rung 9, MicroPython 1.29.0 …"

### What I did
- `scripts/10-run-tests.py` (run-tests.py under `python3 -I`, with only the tests dir added to sys.path) and
  `scripts/11-ctkc-micropython.sh` (runs ctk-c's module under the WASI host with `--dir /` and `PWD`).
- Ran run-tests.py on gcc-ev (the EVERYTHING configuration) and ctk-c, sequentially (two runs in one tests tree
  interfere: they share its temporary files).
- `scripts/12-manifest-runs.py`: the harness's runs from gcc's passes: 192 tests (all but cmdline/ and run-tests.py's
  regex-judged tests, and two whose stdout alone differs from the `.exp`), plus hello; the program
  `micropython-gcstress` (MPY_GC_STRESS: `gc_alloc_threshold = 0`, a collection before every allocation) runs the
  same minus stress/.
- Manifest `stdoutFile` checks, `generate` and `gen:` in the harness; `realworld.ts all micropython`.
- Gate entry `micropython: { minutes: { native: 3 }, expect: { native: 377 } }`.

### Why
- The harness's runs make the rung a gate suite; run-tests.py stays the full oracle (skips and feature checks).

### What worked
- run-tests.py, 347 tests: gcc 203 pass / 20 fail / 123 skip / 1 flaky ignored (repl_lock); ctk-c the same counts;
  ctk-c under the GC stress 202 / 21 (stress/recursive_iternext.py: TIMEOUT).
- Without -fgc-roots under the stress, run-tests.py cannot even start: `ValueError: cannot detect platform: b'CRASH'`
  (its feature probe crashes); hello fails with exit 1.
- The harness: native **377/381**, 2m49s on the laptop at -j4.
- apps/c's tests: `# pass 208 # fail 0` in both modes (TK_CHECKS unset and 1).

### What didn't work
- `npx tsc` on packages/mid: `gcroots.ts(168,118): error TS18047: 'a.id' is possibly 'null'` (sort comparators): fixed
  with `?? 0`.
- run-tests.py hung in its REPL feature probe (it opens a pty and waits for a prompt): the native port now refuses to
  start without a file when stdin is a terminal, and the wrapper does the same for the WASI build (WASI's isatty is
  always true).

### What I learned
- The failures shared by gcc and ctk-c are the port's: cmdline options (-v, -O, compile-only), no REPL, and the
  emergency exception buffer and path length of the unix variants. ctk-c-only failures: vfs_posix_enoent and
  vfs_posix_paths (wasi-libc keeps the cwd as a string). gcc-only: memoryview_slice_size (64-bit) and
  weakref_callback_exception.

### What was tricky to build
- Judging: run-tests.py compares stdout after its own normalisation (regex tests, cmdline tests); the harness compares
  all of stdout. 12-manifest-runs.py keeps only tests where the plain comparison holds on gcc.

### What warrants a second pair of eyes
- `scripts/12-manifest-runs.py`'s exclusions (9 cmdline/regex tests, 2 whose stdout alone differs).

### What should be done in the future
- The port features the shared failures name (next step).

### Code review instructions
- `apps/c/realworld/micropython/manifest.json`, `scripts/12-manifest-runs.py`, `apps/c/realworld/run.ts` (stdoutEquals).

### Technical details
- Logs: `$CTK_THIRD_PARTY/native-micropython-1.29.0/work/{gcc-ev,ctkc,stress,stressnoroots}-run.txt`.

## Step 5: Port features for the shared failures, a timed workload, and a build clang→wasm32 can run

The failures shared by gcc and ctk-c are the port's, so I closed the ones a WASI command can have: unix's `-v`, `-O[N]`
and `-X compile-only` options, and what upstream's unix variants add to the configuration (detailed error reporting,
debug printers, the emergency exception buffer, memory statistics, `MICROPY_ALLOC_PATH_MAX` 4096). Then the workload:
`bench/perfbench.py` runs 16 of `tests/perf_bench` in one process as `run-perfbench.py` would (its parameter choice,
`bm_setup`, run, result) and prints each result, which the workload's check compares with gcc's. Finally a program
the clang→wasm32 reference can run, for the timing table's fourth build.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** fix what is ours among the failures; time perf_bench on four builds.
**Inferred user intent:** a complete classification and a timing table comparable with the other rungs.
**Commit (code):** pending

### What I did
- `port/main.c`: `-v` (mp_verbose_flag), `-O[N]`/`-OO…` (mp_optimise_value), `-X compile-only`; `MPY_NO_COLLECT`.
- `port/mpconfigport.h`: the unix variants' additions listed above.
- `bench/perfbench.py DIR N M R [NAME…]`; the manifest's `micropython` workload `1000 1000 3`.
- `nothrow/setjmp.h` and the program `micropython-nothrow` (include `ours:nothrow`, `MPY_NO_COLLECT`, a 256 MiB heap),
  with a hello run and a perfbench run (`1000 1000 1`), and the same as its workload.
- tools/bench's program builds call the manifest's `generate` (MicroPython's headers) before building.
- `scripts/13-classify.py` (counts and the class of each failure), `20-reproduce.sh` (fetch → build → run → report),
  `21-uu-gcroots-cost.sh` (the cost of -fgc-roots on uu's reserved CPU).
- CTK-011's `scripts/40-csmith.ts`: `CTK_CSMITH_GC_ROOTS=1` compiles the programs with `-fgc-roots` (every call), so
  Csmith checks the pass changes no program's meaning.

### Why
- clang's wasm32 setjmp is Wasm exception handling, which apps/wasm cannot decode: the only way to time clang→wasm32→ours
  on MicroPython is a build without setjmp. Its GC cannot see clang's Wasm locals either, so that build never collects.

### What worked
- perfbench on gcc: 1.6 s for 3 repetitions on the laptop; ctk-c's output identical (laptop, not a timing).
- The nothrow build natively: with `-X heapsize=1500M` each benchmark passes alone; the full set with one repetition
  passes at 256M (natively, 64-bit words; wasm32 needs less).

### What didn't work
- The nothrow build with 8M-128M heaps and 3 repetitions: `micropython-nothrow: an exception was raised (this build
  cannot unwind)` — MemoryError without collection, not a raise of the workload's own (every benchmark passes alone
  with a big heap). Hence one repetition and 256 MiB.

### What I learned
- gcc's two own failures: memoryview_slice_size is 64-bit only; weakref_callback_exception fails on gcc because the
  native conservative scan finds a stale pointer to the object (its callback never runs), while ctk-c's scan sees only
  the stored live values and passes.

### What was tricky to build
- The no-roots stress build for the evidence: a manifests directory of symlinks to ours plus a manifest without the flag
  (`--manifests`), as 20-reproduce.sh and 21 do.

### What warrants a second pair of eyes
- `nothrow/setjmp.h` is a deliberate non-C setjmp, confined to one program by its include path.

### What should be done in the future
- Wasm exception handling in apps/wasm would give MicroPython (and Lua) a real reference build.

### Code review instructions
- `apps/c/realworld/micropython/{port/main.c,port/mpconfigport.h,nothrow/setjmp.h,bench/perfbench.py,manifest.json}`.

### Technical details
- The workload check is `stdoutContains` of gcc's lines (multi-line results excluded).

## Step 6: A -fgc-roots bug found by micropython-nothrow, the affected gate, Csmith, and the merge of main

The affected gate (base 8bd378d, tree 25839a36212c = 8db6d39 plus the then uncommitted port changes) passed:
`gate affected: PASS: 35 jobs on uu, bling, 87 records, 434740 passed, 9316 skipped; 9 min 42 s`, with
`realworld/micropython/native` at 377 and its roundtrip twin `realworld-rt/micropython/native` at 377 (5 min each on uu).
Then the harness with the new program `micropython-nothrow` found a bug in my pass: ctk-c's build of it failed to load,
`readMid: mp_reader_new_file_from_fd: value 16 is used before it is defined`.

### Prompt Context
**User prompt (verbatim):** see Step 1. The coordinator, mid-step: "Please merge `origin/main` (8ac0ded, PRs #18 and #19)
into your branch at your next coherent point … Your gate base becomes 8ac0ded … Note the merge in your diary."
**Assistant interpretation:** fix the bug with a test that fails without it; then merge main and re-validate.
**Inferred user intent:** every compiler fix carries its regression test; the branch stays mergeable.
**Commit (code):** 9dc67d7 — "mid: keepGcRoots makes a frame of its own instead of reusing an inlined callee's";
b28557b — "CTK-011 40-csmith.ts: CTK_CSMITH_GC_ROOTS=1 …"; 86d9caf — "realworld/micropython: unix's -v, -O and
compile-only, …, micropython-nothrow"; be3c46a — merge of origin/main (8ac0ded)

### What I did
- Dumped the function from the .mid: the pass's slot area (`%16`) was a `stack.slot` of the entry block's first
  `frame.enter`, which was wasi-libc's `read` inlined *after* the first call (m_malloc) and left before the last
  (mp_raise_OSError). Reproduced it in 8 lines of C (`test/gcroots/inlined-frame.c`): the checked build fails
  `verify-ssa: f: 2 problems … uses %35, which does not dominate it`.
- Fix: the pass always enters a frame of its own before the entry's first value and leaves it before each ret.
- Test in gcroots.test.ts: fails without the fix (`# pass 4 # fail 1`), passes with it (`# pass 5`).
- Csmith on uu (CTK-011's 40-csmith.ts, natively, `--rv32-every 0`): seeds 60000-60399 plain: `400 generated, 73
  discarded, 327 agreed, 0 differed, 0 UBError, 0 crashed, 0 refused, 0 timed out`. A second campaign with
  `CTK_CSMITH_GC_ROOTS=1` (seeds 61000-61399) was started with the pass before the fix; it is rerun after it.
- Merged origin/main (8ac0ded; PR #19 moved the backends to packages/backend). One conflict, the import lines of
  `apps/c/src/index.ts`: kept both (`keepGcRoots` and `@go-go-golems/ctk-backend/wasm`'s `emitModule`). `npm install`;
  apps/c, packages/mid and tools/bench type-check.

### Why
- Stores into an inlined callee's frame are wrong twice: before its frame.enter (the slot is undefined) and after its
  frame.leave (the memory is no longer the frame's and the scan may not cover it).

### What worked
- The old pass gave the right answers on the main programs (377/381) because MicroPython's own frame, when it had one,
  came first; the nothrow build changed inlining enough to expose it.

### What didn't work
- My first Csmith launch line ended with `… > gcroots.log 2>&1 < /dev/null > /dev/null 2>&1 & disown`: the second
  redirection sent the log to /dev/null (the campaign's summary.json is still written), and an earlier attempt failed
  with `bash: line 1: /home/manuel/ctk-uu/results/ctk024-csmith/gcroots.log: No such file or directory`.

### What I learned
- After mid's inliner, "the first frame.enter of the entry block" is not "the function's frame".

### What was tricky to build
- Nothing beyond the diagnosis: the readMid error named the function and the value.

### What warrants a second pair of eyes
- The extra frame costs an sp adjustment per function with roots; scripts/21 measures the whole pass's cost.

### What should be done in the future
- The CTK_CSMITH_GC_ROOTS campaign on the fixed pass (next step).

### Code review instructions
- `packages/mid/src/opt/gcroots.ts` (`outerFrame`), `apps/c/test/gcroots/inlined-frame.c`.

### Technical details
- Gate run record: `tools/gate/out/runs/ladder-mpy-20261207-154406-8055.json`.

## Step 7: Stale roots: the pass clears the words a call does not use, and the scan's contract

After the own-frame fix (Step 6) and the merge, the harness gave native 386/391: a new failure,
`basics_weakref_multiple_refs | native | wrong output | … line 3: got "", expected "finalize2"`. Not a miscompile
but a stale root: a weak reference's object stayed alive because a word of a slot area still held a pointer an earlier
call had stored. While building a test for that I also found that list.c's own scan missed a frame: the pass's frame is
entered first, so it lies above the function's locals, and list.c recorded the stack's top as a local of `main`, which
itself held roots after inlining (its `sink` came out `-1118077466`: objects freed while live). That was the test's
contract, not the pass's bug, but it is now stated and followed.

### Prompt Context
**User prompt (verbatim):** see Step 1 ("It must be correct, not lucky: a stress test that fails when roots are missed.")
**Assistant interpretation:** roots must be exact enough that collection behaviour is right, and the tests must check it.
**Inferred user intent:** a GC-roots design whose guarantees are written down and tested.
**Commit (code):** ff77ae6 — "mid: keepGcRoots clears the slot-area words a call does not use"; 08e6c30 —
"realworld/micropython: the scan starts at gc_collect's filled frame; gate expects 387 native, 2 ref"

### What I did
- keepGcRoots: each call that may reach a collector writes the whole area (its values, then zeros); a call with nothing
  to keep clears it too.
- list.c: `dead_freed()` drops four objects (their block numbers kept in a static array, not in live values) and
  collects from a call with fewer live values; prints `dead freed 4 (sink 10)`. `main` records the top and calls
  `run()`; `gc_collect` fills its frame with a zeroed `uintptr_t here[16 / sizeof(uintptr_t)]`.
- Port: `gc_collect` fills its frame the same way and passes the start to `collect_shadow_stack(start)`.
- Gate: `micropython: { minutes: { native: 5 }, expect: { native: 387, ref: 2 } }`.

### Why
- Words left from an earlier call make the GC keep dead objects as long as the frame is suspended: safe but visible
  (finalizers, weakref callbacks).

### What worked
- gcroots.test.ts: 5/5 with the clearing; without it `dead freed 1 (sink 10)` on interp and rv32emu (2 failures).
- Harness: native **387/391** (the 4 are wasi-libc's cwd), ref **2/391** (micropython-nothrow's runs).
- Module: 130929 lines of mid output for the three programs, against 113231 before the clearing (+16 %).

### What didn't work
- First versions of the dead-object check counted `freed - before`, which counts the earlier workloads' garbage too
  (`dead freed 34`, `31`, `30` on rv32emu and native); a `printf` in the collector changed the frames and the result
  (a heisenbug of the instrumentation). The check now looks at the four blocks only.
- Without the restructured main, the run without clearing printed `sink -1118077466 collections 145`: the frame
  holding `a`, `b`, `c` was above the recorded top.

### What I learned
- With the pass's frame entered first, "the address of a local of main" is not a safe top unless main holds no roots.
- Stale words also live in the collector's own frame's padding (a callee's slot area from an earlier call).

### What was tricky to build
- A test that distinguishes clearing: the values live across the final collection must be fewer than those of an
  earlier call, so the block numbers had to go to memory.

### What warrants a second pair of eyes
- The cost of clearing (more stores before calls in large functions such as the bytecode interpreter): scripts/21.

### What should be done in the future
- Clear only the words written since the last full write on every path (a dataflow over the area), if the cost shows.

### Code review instructions
- `packages/mid/src/opt/gcroots.ts`, `apps/c/test/gcroots/list.c`, `apps/c/realworld/micropython/port/gccollect.c`.

### Technical details
- Harness logs: `/tmp/mpy-all4.txt` (laptop, this session).

## Step 8: The merge of CTK-025, the docs, the final oracle run, and the timing on uu

The coordinator: "PR #20 (CTK-025) is merged; main is now e822d43. Please merge `origin/main` into your branch at your
next coherent point. … Put your rung's documentation in `apps/c/docs/testing.md` (the ladder section), and the
GC-roots mode's in `apps/c/docs/internals.md`, not the README. Your gate base becomes e822d43. Note the merge in your
diary." Merged as bdf1449 with no conflict (the earlier resolution of index.ts's imports was recorded by rerere);
lower.ts's setjmp change landed in `src/lower/lower.ts`. Then the final reproduction run and the timed workloads.

### Prompt Context
**User prompt (verbatim):** see Step 1; the coordinator's message is quoted above.
**Assistant interpretation:** follow main's new layout; document where the coordinator says; finish timing.
**Inferred user intent:** a branch that merges cleanly into the reorganized apps/c, with docs where readers look.
**Commit (code):** bdf1449 — merge of origin/main e822d43; cc1cbcf — "After CTK-025's move: … imports …; docs"

### What I did
- Fixed imports after the move: `test/gcroots.test.ts` (src/run/interp.ts, rv32emu.ts, native.ts) and CTK-011's
  `40-csmith.ts` (src/run/*, src/lower/lower.ts), which CTK-025 had not touched.
- Docs: `docs/language.md` (setjmp after a comma, `-fgc-roots`), `docs/internals.md` (a "GC roots" section),
  `docs/testing.md` (MicroPython in the ladder, the gate's counts table).
- `scripts/20-reproduce.sh` on the final code (08e6c30): gcc 211 / 14 / 121, ctk-c 210 / 15 / 121, ctk-c under the
  GC stress 209 / 16 / 121, `unexplained failures: 0`; without -fgc-roots `ValueError: cannot detect platform:
  b'CRASH'` and the harness's gcstress runs fail 191 of 191. `various/01-oracle-run-tests.md`.
- `tools/bench/uu.sh ctk024-bench ctk024-micropython-1 --workloads micropython --rounds 5` (commit 08e6c30; clock
  3793-3795 MHz; other reserved CPUs at most 0.5 % busy): `various/ctk024-micropython-1.{json,md,csv,state.txt}`.

### Why
- The timing table needs a build clang→wasm32 can run: micropython-nothrow (Step 5).

### What worked
- Medians of 5 rounds, ms (ratio to clang -O2):

  | workload | clang -O2 | gcc -O2 | clang→wasm32→ours | ctk-c |
  |---|---:|---:|---:|---:|
  | micropython (GC on, 3 repetitions) | 1980 | 1835 (0.93) | – (setjmp: Wasm EH) | 3927 (1.98) |
  | micropython-nothrow (no setjmp, no collection, 1 repetition) | 727 | 693 (0.95) | 935 (1.29) | 1031 (1.42) |

### What didn't work
- Checking the Csmith script's imports, I ran `node … 40-csmith.ts --help`: the script has no --help and started a
  batch (default 100 seeds, 4 jobs) in its default work directory, the shared `_fuzz/csmith` beside the worktrees. I
  stopped it after seed 36 or so, removed the four seed directories it had left (seed-30 to seed-33, all created
  11:34 today) and the 29 lines it had appended to `_fuzz/csmith/verdicts.jsonl` (those naming this worktree; a copy
  of the file before the removal is /tmp/verdicts-backup.jsonl). Nothing older was touched.
- `uu.sh` exits 1 because the micropython cell of `ours` cannot build (`malformed section id`), as expected.

### What I learned
- ctk-c is 1.42× clang on micropython-nothrow and 1.98× on micropython: the difference is what nothrow leaves out,
  the setjmp machinery (a test after every call that may unwind, which in MicroPython is nearly every call) and
  collection (the roots' stores remain in both; scripts/21 times them alone).

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- micropython-nothrow is not the tested configuration (no exceptions, no GC): it is a timing configuration only.

### What should be done in the future
- Wasm EH in ctk-backend, for a reference build of the real configuration.

### Code review instructions
- `apps/c/docs/{language,internals,testing}.md`; `various/ctk024-micropython-1.md`.

### Technical details
- The bench run reports `**1 cell(s) failed**: micropython/micropython ours host (malformed section id)`.

## Step 9: The full gate, Csmith, the cost of -fgc-roots, and what is left

The closing checks. The full gate passed on HEAD f0dae72 (the branch with main e822d43 merged), Csmith found nothing
with or without `-fgc-roots`, and the pass's cost was timed alone on uu's reserved CPU.

### Prompt Context
**User prompt (verbatim):** see Step 1 ("At the end run one `npm run gate -- full`, plus Csmith if the compiler or
optimizer changed.")
**Assistant interpretation:** the final validation, and the timing of the pass.
**Inferred user intent:** a branch ready to review, with its costs known.
**Commit (code):** this step's commit — gate minutes for micropython 8, the ticket's results

### What I did
- `npm run gate -- full`: `gate full: PASS: 45 jobs on uu, bling, 101 records, 434996 passed, 9316 skipped; 19 min 04 s;
  tree e94b38b51d99 (HEAD f0dae72)`; `realworld/micropython/native` and `realworld-rt/micropython/native`: native 387
  (4 known failures), ref 2, about 10 minutes each under the full gate's load (the suite's minutes: 5 → 8).
  `various/gate-full-f0dae72.md`.
- Csmith on uu (CTK-011's 40-csmith.ts, natively, 400 seeds each):
  - plain, seeds 60000-60399 (8db6d39 + the port changes): `400 generated, 73 discarded, 327 agreed, 0 differed,
    0 UBError, 0 crashed, 0 refused, 0 timed out`;
  - `CTK_CSMITH_GC_ROOTS=1` (-fgc-roots, every call), seeds 61000-61399 with the first pass: 340 agreed, 0 differed;
    seeds 62000-62399 with the own-frame fix: 337 agreed, 0 differed; seeds 63000-63399 on the final tree (f0dae72):
    `400 generated, 60 discarded, 340 agreed, 0 differed, 0 UBError, 0 crashed, 0 refused, 0 timed out`.
- `scripts/21-uu-gcroots-cost.sh ctk024-bench ctk024-gcroots-cost-2 7`: micropython-nothrow with roots 1088-1110 ms
  (median 1102), without 955-976 (967): +14 %; identical outputs. The first attempt failed with `ctkc-wasi: dlopen:
  …/micropython-nothrow/ctkc.so: cannot open shared object file` (the harness's `build` makes the mid only; `run`
  makes the native module): the script now uses `run`.
- 13-classify.py names the four shared cmdline failures precisely: with `-v` the unix port prints a memory report at
  exit (`mp_micropython_mem_info`), ours does not.

### Why
- The brief's closing gate and Csmith; the cost belongs with the design.

### What worked
- Everything above; `various/02-timing.md` has the tables.

### What didn't work
- See the dlopen failure above.

### What I learned
- On this workload the pass costs 14 %; setjmp's unwinding tests and the collector account for most of the rest of
  ctk-c's gap between micropython (1.98× clang) and micropython-nothrow (1.42×).

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- The benchmark dashboard artifact was not updated by this agent: the CSV is `various/ctk024-micropython-1.csv`.

### What should be done in the future
- The optional PicoCalc run was not attempted. The firmware's WASI table (apps/wasm/p4/host/wasi.ts) lacks five
  functions MicroPython imports (fd_readdir, fd_sync, fd_tell, path_filestat_get, poll_oneoff); `-c 'print(…)'` might not
  call them.
- A `-v` memory report in main.c would close the last four shared cmdline failures.
- Fewer clearing stores (a dataflow over the area), Wasm EH in ctk-backend.

### Code review instructions
- Start with the design doc §3 and §6, then `packages/mid/src/opt/gcroots.ts` and `apps/c/test/gcroots.test.ts`.

### Technical details
- Gate run record: `tools/gate/out/runs/ladder-mpy-20261207-163631-4dae.json`.
