---
Title: 'MicroPython on ctk-c: release, port layer, GC roots, oracle, timing'
Ticket: CTK-024
Status: active
Topics:
    - c-compiler
    - realworld
    - wasm
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/c/realworld/micropython/genhdr.ts
      Note: generated headers (§2.3)
    - Path: repo://apps/c/realworld/micropython/port/gccollect.c
      Note: the scan (§3.4)
    - Path: repo://apps/c/src/lower.ts
      Note: setjmp after a comma (§2.1)
    - Path: repo://apps/c/test/gcroots.test.ts
      Note: the GC roots stress tests (§3.5)
    - Path: repo://packages/mid/src/opt/gcroots.ts
      Note: keepGcRoots (§3)
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-07T09:46:01.818868687-05:00
WhatFor: ""
WhenToUse: ""
---

# MicroPython on ctk-c: release, port layer, GC roots, oracle, timing

Rung 9 of CTK-011's ladder ("The project ladder"): MicroPython, an interpreter whose garbage collector finds its roots
by scanning the C stack. This document says what is built, how, and why; the diary (`log/01-diary-ladder-micropython.md`)
has the evidence and the failures.

## 1. The release

- MicroPython **v1.29.0** (2026-08-24, the newest release on 2026-12-07), the project's source tarball
  `https://micropython.org/resources/source/micropython-1.29.0.tar.xz`, 160,918,600 bytes, sha256
  `d925a7c664e79a2bdf3dfcb285ba5e2237041cc35a0bd4ee573b6c5711efeca0`, pinned in
  `apps/c/realworld/micropython/manifest.json`. It carries `lib/`'s submodules (oofatfs, littlefs, …).
- `realworld.ts fetch` downloads it into `$CTK_THIRD_PARTY/archives`, checks the hash and extracts it into
  `$CTK_THIRD_PARTY/micropython-1.29.0/`. Nothing of it enters git.
- The harness never runs the download: genhdr (§2.3) is ours. Native builds of the vetted release (the reference and
  the timing baselines, §4–§5) run upstream's Makefile machinery and its Python generators with `python3 -I`, in their
  own directories under `_third_party/native-micropython-1.29.0/`.

## 2. The port

`apps/c/realworld/micropython/port/`, in the shape of upstream's `ports/minimal` and `ports/unix`:

| file | what |
| --- | --- |
| `mpconfigport.h` | ROM level EVERYTHING (as unix's coverage variant), NLR by setjmp, MPZ longs, double floats, VfsPosix at `/`, FAT and littlefs images in memory, and what unix's variants add that a WASI command can have (detailed errors, debug printers, the emergency exception buffer, memory statistics, PATH_MAX paths); no threads, sockets, select, asyncio, machine, native emitters, SSL |
| `main.c` | unix's command line, smaller: `micropython [-v] [-O[N]] [-X heapsize=N] [-X compile-only] [-c CMD \| -m MOD \| FILE \| -]`; SystemExit and uncaught exceptions as unix; no REPL |
| `mphal.c`, `mphalport.h`, `modtime_port.c` | stdio and clocks through the C library (WASI underneath); FatFs's clock |
| `gccollect.c` | the roots (§3) |
| `errno_wasi.h`, `vfs_posix_wasi.c`, `vfs_posix_file_wasi.c` | WASI's errno numbers as Linux's (§2.2) |
| `Makefile` | native builds with upstream's py.mk, extmod.mk, mkrules.mk |

### 2.1 nlr

`MICROPY_NLR_SETJMP`: `nlr_push(buf)` is `(nlr_push_tail(buf), setjmp(buf->jmpbuf))`. ctk-c's setjmp (CTK-011)
splits a statement at its setjmp and runs the statement's rest again after a longjmp; a setjmp after a comma was
refused. ctk-c now lowers the comma's left operand before the split, once (C's order: the comma's left is sequenced
before its right), so a longjmp lands after `nlr_push_tail` and the handler stack stays balanced
(`apps/c/src/lower.ts` `findSetjmp`/`sjSplit`; test `test/sjlj/comma.c`).

### 2.2 errno

wasi-libc numbers errors as WASI does (ENOENT 44, EINVAL 28, EROFS 69); MicroPython's tests print Linux's (2, 22,
30). The port uses `MICROPY_USE_INTERNAL_ERRNO` (MicroPython's own MP_Exxx, Linux's numbers) and compiles
`extmod/vfs_posix.c` and `vfs_posix_file.c` through wrappers whose `open`, `read`, `stat`, `mkdir`, … leave the
translated number in `errno` on failure. Natively nothing changes.

### 2.3 Generated headers

`micropython/genhdr.ts` makes `genhdr/qstrdefs.generated.h`, `moduledefs.h`, `root_pointers.h` and `mpversion.h`
with ctk-c's preprocessor and the algorithms of makeqstrdefs.py, makeqstrdata.py, makemoduledefs.py and
make_root_pointers.py (their tables read from makeqstrdata.py's text). The harness calls it through a manifest's
`generate` module into `gen:` (`<work>/micropython/gen`), cached by a hash of its inputs. Checked against upstream's
headers from the native build of the same configuration: identical qstr lines; the same root pointers and modules.

## 3. The GC's roots

### 3.1 The problem

MicroPython's collector (`py/gc.c`) marks from the root pointers in `mp_state_ctx` and from the C stack, which the port
scans (`gc_collect_root(sp, top - sp)`); natively the unix port first puts the registers on the stack with setjmp. On
Wasm a function's values are Wasm locals; compiled from mid they are registers or native spill slots of whatever runs
the module (x86-64, AArch64, RV32, V8). None of them is in linear memory. The shadow stack (`__stack_pointer`) holds only
addressable locals. An object referred to only by such a value is invisible to the scan, is freed, and its blocks are
reused while the code still uses it. Under a collection at every allocation, the unchanged port compiled by ctk-c fails
even `print("hello", 2**100, …)` (exit 1).

### 3.2 Options

| option | covers | cost | verdict |
| --- | --- | --- | --- |
| keep every pointer-typed local in the shadow stack for its whole life (a ctk-c mode that makes such locals addressable) | named locals only; not temporaries (`f(g(), h())`: g's result while h runs), not values the optimizer made | every access a load/store, all the time | incomplete and slow |
| spill at every call (binaryen's SpillPointers, emscripten's Asyncify scan) | every value live across a call | a store per live value per call | complete |
| spill only at calls that may reach the collector (chosen) | the same values, at the only points a collection can happen | stores only where needed | complete, cheaper |
| `MICROPY_GC_SPLIT_HEAP`, explicit root registration | heap areas and globals, not C locals | — | does not address the problem |
| scan the native stack (registers, spill slots) from the host | only the native engine, and only with the backend's frame layout | engine-specific | not portable (V8, interp) |

### 3.3 The chosen design: `-fgc-roots=gc_collect`

`keepGcRoots` (`packages/mid/src/opt/gcroots.ts`), run by ctk-c after the optimizer when `-fgc-roots[=F,G]` is given:

1. **Which calls.** A collection only happens inside `gc_collect`. A direct call may reach it when its callee is
   `gc_collect` or (transitively, through the call graph) calls it; an indirect call always may; an import (a WASI call)
   never. Without names every call is treated as one that may.
2. **Which values.** At each such call, the values live after it (block-parameter SSA liveness on mid) whose type can
   hold a pointer: `ptr`, `i32`, `i64` (both words are scanned). Not constants, not static or function addresses, not
   the frame's own addresses. Floats and v128 values are left out: C code puts a pointer in one only through memory,
   which the scan covers, and the Wasm vectorizer runs later, in the backends, on loops without calls.
3. **Where.** Into a slot area of a frame of the pass's own around the whole function (`frame.enter` before the entry
   block's first value, `frame.leave` before each `ret`): word k holds the call's k-th value, written just before the
   call by a volatile store, and the words the call does not use are cleared (an older call's pointer left there would
   keep a dead object alive while the frame is suspended: safe, but finalizers and weak references would never see it
   die; MicroPython's weakref tests notice). The collector does not move objects, so nothing is reloaded. (The first
   version reused the entry block's first `frame.enter`; after inlining that can be a callee's frame, entered after the
   function's first calls: diary Step 6.)
4. **The scan's contract.** The scan covers memory from the collector's frame up to a recorded top. The pass's frame is
   entered first, so it lies *above* the function's own locals: the top must be recorded in a function that holds
   nothing across its call into the program (MicroPython's `main` records it and calls `main_`; list.c's `main` calls
   `run`). The port's `gc_collect` fills its own frame (a zeroed 16-byte array, the stack's alignment) and the scan
   starts there, so no word of an older, deeper frame is scanned (diary Step 7).

Why it is correct: a collection runs inside `gc_collect`; at that moment every frame of the program is suspended at a
call that reaches `gc_collect` (the reach analysis is conservative), and every value that frame will use again was live
across that call and was stored into its slot area just before the call, which is in memory between `gc_collect`'s
frame and the stack's top: the port's scan reads it. A value not live across the call is not used again by that frame.
Values in the root-pointer section and in the heap are scanned by gc.c as before.

Why it stays correct through the compiler: the pass runs last in ctk-c (after inlining, GVN, LICM, strength reduction:
none of them can later add a live-across value or move a store); the stores are volatile, so `deadSlots` and GVN never
remove them; the targets' pipelines (legalizeMid, which lays the area out; hoisting, unrolling, return duplication,
instruction selection) do not remove stores.

### 3.4 Interior pointers

gc.c marks a root only when it is the exact head of an allocation (`VERIFY_PTR` wants block alignment, then
`AT_HEAD`). Upstream lives with that because C compilers usually keep the base pointer. Optimized mid may not: an
address computed early (`items + 16`), an induction variable walking an array (sr.ts) can be the only live value. The
port's scan of the shadow stack (`gccollect.c`) therefore maps any word that points into the GC pool to the head of its
allocation (walking the allocation table back over TAIL blocks) before handing it to `gc_collect_root`. This is more
conservative than upstream's scan, never less. Interior pointers stored in the heap are the program's own (C code stores
what its source says) and need no such treatment.

### 3.5 The stress tests

- `apps/c/test/gcroots.test.ts` with `test/gcroots/list.c`: a mark-and-sweep collector over the shadow stack that
  collects at every allocation and poisons and reuses freed blocks; objects held only in locals. With
  `-fgc-roots=gc_collect`: "roots kept" on interp, rv32emu and native; without: "roots missed" on interp and native.
  It also checks that four objects dropped before a collection from a call with fewer live values are all freed
  (fails without the clearing of unused words), and `inlined-frame.c` that a function whose only frame is an inlined
  callee's gets one of its own (fails verifySSA without it).
- MicroPython with `MPY_GC_STRESS` (a collection before every allocation: `gc_alloc_threshold = 0`): the whole
  `.exp` suite under upstream's run-tests.py, with and without `-fgc-roots` (§4, diary Step 5).

## 4. The oracle

The release's tests that ship a `.exp` file, in basics, micropython, misc, extmod, float, import, io, stress, unicode
and cmdline: 347 scripts. Two runners:

- **upstream's `tests/run-tests.py`** (the ticket's scripts/10 runs it with `python3 -I`; scripts/11 makes the ctk-c
  build a command it can run), which decides skips by its feature checks and judges special tests (cmdline, regex
  output) its own way: the pass, fail and skip counts below are its counts;
- **the harness** (`realworld/micropython/native` in the gate): one run per test the gcc build passes as the harness
  judges (all of stdout equal to the `.exp`, exit 0; scripts/12 writes them into the manifest), each in a fresh copy
  of the test's directory with `PWD` set to it.

Reference: the same port built natively by gcc -O2. clang's wasm32 build cannot be run (setjmp becomes Wasm exception
handling, which apps/wasm does not implement), as for Lua.

## 5. Timing

The workload is `apps/c/realworld/micropython/bench/perfbench.py`: 16 of the release's `tests/perf_bench` benchmarks
(all but the viper and .mpy-import ones, which need the native emitter or frozen bytecode), each run as upstream's
`run-perfbench.py` runs it (its `bm_params` entry for N = M = 1000, `bm_setup`, run, `result`) in one process, each
benchmark's result printed and checked (stdoutContains against gcc's output). tools/bench times whole processes on uu's
reserved CPU (`tools/bench/uu.sh`, `--workloads micropython`), 3+ rounds, medians.

Two programs carry a workload:

- **micropython** (3 repetitions of each benchmark): the port as tested, GC on (a 1 MiB heap on wasm32, 2 MiB on
  x86-64: `MPY_HEAP_SIZE` scales with the word), ctk-c with `-fgc-roots=gc_collect`. Builds: gcc -O2, clang -O2, ctk-c.
  clang→wasm32 cannot run it (setjmp → Wasm exception handling, which apps/wasm does not decode).
- **micropython-nothrow** (1 repetition): the build all four can share. `ours:nothrow/setjmp.h` makes setjmp return
  once and longjmp stop the program (the workload raises nothing: checked, every benchmark passes on gcc's build of it);
  `MPY_NO_COLLECT` turns the automatic collection off with a 256 MiB heap, because clang's module keeps its values in
  Wasm locals that the scan cannot see (a heap too small would fail with MemoryError, never with a wrong result).
  Builds: gcc -O2, clang -O2, `ours` (clang --target=wasm32 -O2 with ctk-c's wasi-libc, then our backend), ctk-c.

`scripts/21-uu-gcroots-cost.sh` times what `-fgc-roots` costs: ctk-c's micropython-nothrow with and without the flag.
It never collects, so both builds are correct and the difference is the stores alone (the calls that may reach
gc_collect are the same: the reach is static).

Results: §6 and `various/`.

## 6. Results

- **Oracle** (`various/01-oracle-run-tests.md`; upstream's run-tests.py, 347 tests with a `.exp`): gcc -O2 211 pass,
  14 fail, 121 skip; ctk-c 210, 15, 121; ctk-c with a collection per allocation 209, 16, 121. No failure unexplained:
  the shared ones are port features (no REPL: 9; the unix port's memory report at exit with -v: 4), ctk-c's two are wasi-libc's
  working directory, the stress build's third a TIMEOUT; gcc's own one is 64-bit. Without `-fgc-roots` the stress build
  crashes before run-tests.py can start, and the harness's 191 stress runs all fail.
- **Gate** `realworld/micropython/native`: 387 of 391 runs natively, 2 on the reference.
- **Timing** (`various/02-timing.md`, uu's reserved CPU): ctk-c 1.98× clang -O2 on `micropython`, 1.42× on
  `micropython-nothrow`, where clang→wasm32→ours is 1.29× and gcc 0.95×. `-fgc-roots` costs 14 % (967 → 1102 ms).
- **Fixes with their tests:** setjmp after a comma (lower.ts; test/sjlj/comma.c); keepGcRoots' own frame
  (test/gcroots/inlined-frame.c) and the clearing of unused words (list.c's dead_freed).

