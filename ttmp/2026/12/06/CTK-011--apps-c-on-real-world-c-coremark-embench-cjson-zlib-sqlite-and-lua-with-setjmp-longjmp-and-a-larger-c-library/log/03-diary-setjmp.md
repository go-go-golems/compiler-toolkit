---
Title: 'Diary: setjmp and longjmp'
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
Summary: "P2 of CTK-011: setjmp and longjmp for ctk-c on every engine, by unwinding through returns."
LastUpdated: 2026-12-06T11:15:00-05:00
WhatFor: What the setjmp agent was asked, decided, built, measured and committed, in order.
WhenToUse: To review or resume P2 (setjmp/longjmp) of CTK-011.
---

# Diary: setjmp and longjmp

The diary of the agent that builds P2 of CTK-011 (setjmp and longjmp in ctk-c), on branch `ctk-011/sjlj` in the
worktree `compiler-toolkit-wt/rw-sjlj`. Entries are in chronological order.

## Step 1: The task, what ctk-c has, and the design chosen

I was given P2 of CTK-011: setjmp and longjmp for ctk-c on the interpreter, x86-64, wazero and the RV32 emulator,
because Lua 5.4, the ticket's last project, raises every error with longjmp. I read the plan's section on the design,
the compiler's code generator, linker and passes, and settled the design below before writing code. I also started
two baselines (module hashes of a corpus, and the 13 benchmark images) so that byte-identity can be checked later.

### Prompt Context
**User prompt (verbatim):** the user's words, as the coordinator relayed them for this diary:
- "ok, create a new docmgr ticket for all that and work your way up to lua.  Keep a detailed diary as you work (see skill). Expand the libc as needed. Add setjmp/longjmp and all the other features needed."
- "make a script though so the whole thing can be reproduced including downloading thirdparty"

The coordinator's brief (a summary, not the user's words): build P2 in the worktree `rw-sjlj`, branch `ctk-011/sjlj`
(e7dbc62, from `ctk-008/c`); unwinding by return as the plan recommends (or another design, with the reasons written
first); `setjmp.h` with `jmp_buf`, `setjmp`, `longjmp`, `_setjmp`/`_longjmp`, `sigsetjmp`/`siglongjmp`; programs that
never call longjmp must compile to byte-identical modules; overhead measured on the interpreter and the P4 cycle model;
our own tests on four engines at -O0/-O1 and with `--goto-all`; Emscripten's setjmp/longjmp tests from a pinned
tarball; the optimizer passes checked against the flag tests; a reference document "setjmp and longjmp in ctk-c";
gates before each commit; commits only on `ctk-011/sjlj`.

**Assistant interpretation:** Implement setjmp/longjmp in the compiler and the library so that Lua's error handling
works, prove it on our own tests and Emscripten's, and prove that nothing else changes.

**Inferred user intent:** Lua (P6) must run unchanged on every engine, the board included, without a wasm feature
that some engine lacks.

**Commit (code):** N/A (reading and design)

### What I did
- `npm ci` in the worktree.
- Read the plan's "setjmp and longjmp" section, `apps/c/README.md` (sections on memory, codegen, passes),
  `src/link.ts`, `src/codegen.ts` (all of it: `ModuleGen.reach`/`run`, `FuncGen.run`, `call`, `builtin`, `lower_`,
  `cfgBody`), `src/opt.ts`, `src/inline.ts`, `src/tre.ts`, `src/cse.ts`, the headers of `src/licm.ts` and `src/sr.ts`,
  `src/emit.ts`, `src/wir.ts`, sema's builtins (`Sema.builtin`, `libCall`, `LIB_BUILTINS`), `libc/src/crt1.c`.
- Checked that apps/wasm's backends compile any global (`backend/rv32/select.ts` and `backend/x64/select.ts`:
  `global.get` loads from `layout.global(g)`), and that the toolkit has optional attributes (`'int?'`, `setAttr`).
- Listed the torture tests that mention setjmp: `pr56982.c pr64242.c 20210505-1.c built-in-setjmp.c pr60003.c
  pr84521.c` (and `pr41239.c`, in a comment only). All six require the effective target `indirect_jumps`, which
  CTK-008's `13-gcc-torture.ts` sets to false, so they are "not for this target" today, not refused by the compiler.
- Wrote `scripts/20-module-hashes.ts`: sha256 of every module ctk-c makes from a corpus (the 13 benchmarks at P4
  sizes, `test/programs`, `test/libc`, c-testsuite, GCC torture), at -O1/-O0 × structured/`--goto-all`, and
  `--compare A B`. Started it and `20-bench-images.ts --ctkc-only --out …/bench-before` on the unchanged tree.

### Why
- The plan's design (unwinding by return) works on all four engines and the board with no engine change; the
  exception-handling proposal would need apps/wasm's interpreter and both backends to grow it, and wazero 1.9 cannot
  run it. I kept the plan's design.

### What worked
- Everything needed is in reach: the compiler always sees the whole program (`link.ts` + `ModuleGen.reach`), functions
  with setjmp can use the existing basic-block scheme, and the backends take extra globals.
- The 13 benchmark images built (baseline table: fib 292 wasm bytes … binary_trees 643).

### What didn't work
- N/A so far.

### What I learned
- `ModuleGen.reach` is where the whole program's call graph is visible; `link.ts` only unifies symbols. The may-unwind
  analysis therefore goes into codegen's `ModuleGen`, after function indices and table slots are known.
- `tre.ts` copies trees with `relabel` for the peeled first iteration; anything that names a label must be relabeled
  there too.
- CSE's regions: in the basic-block scheme every block's code is its own region (it sits after a nested `blk`), so
  nothing computed before a landing site is reused after it.

### What was tricky to build
- The design decisions (details in Technical details):
  1. **The flag is the target token.** One wasm global `$jtok`: 0 when not unwinding, else the token of the target
     activation. A test after a call is `global.get $jtok; br_if $pad`.
  2. **Tokens from a counter, not the frame address.** Each activation of a function with setjmp takes `++$jctr` in
     its prologue. A stale jmp_buf (its function has returned) then never matches a live activation: the unwinding
     runs up to `_start`, which reports it, instead of landing in whatever frame now has the same address.
  3. **One pad per function.** The test after each call branches to one block at the end of the function (the pad),
     two instructions on the normal path. The test is an attribute of the call node (`unwind: label`) that emit.ts
     expands after the `call`, so that the passes, which treat calls as opaque, see one node; tre.ts must relabel it.
  4. **setjmp is a builtin and its sites are block boundaries.** `setjmp(env)` stores (token, site, stack pointer) in
     env and yields 0 in a local; a new basic block (the landing site) starts there, and the rest of the statement
     reads the local. The pad of a function with setjmp compares `$jtok` with its token: on a match it sets the local
     to the value, restores the stack pointer from the jmp_buf, sets the dispatch state to the site's block and
     branches to the dispatch loop.
  5. **Where setjmp may stand:** anywhere it can be evaluated first in its statement (the C11 7.13.1.1 contexts,
     `x = setjmp(b)`, `int x = setjmp(b)`, a call argument), not under `&&`/`||`/`?:` arms, after a comma, or in a
     statement expression; one per statement.

### What warrants a second pair of eyes
- The token counter wraps after 2^32 activations of functions with setjmp (then a stale jmp_buf could match). Lua's
  test suite does far fewer.

### What should be done in the future
- N/A yet.

### Code review instructions
- Read the plan's section "setjmp and longjmp" and this step's decisions before the code.

### Technical details
- jmp_buf (planned): 16 bytes, 4-aligned: token, site (the landing block's index in the dispatch), the stack pointer
  at setjmp, one word reserved. GCC's `__builtin_setjmp` buffer (5 words) is larger, so the torture tests' `void
  *buf[5]` fits.
- Globals (planned), only in modules that use setjmp or longjmp: `$jtok`, `$jsite`, `$jval`, `$jsp`, `$jctr` after
  `__stack_pointer` (0) and `__heap_base` (1).

## Step 2: The implementation, and our own tests against clang

I implemented the design of Step 1 in the compiler (sema, codegen, emit, the tree checker, tre.ts) and the library
(`setjmp.h`, `setjmp.c`), and wrote thirteen test programs in `apps/c/test/sjlj/` with their expectations. The first
smoke test passed on the interpreter, x86-64, wazero and the RV32 emulator at once. Two of my test programs were wrong
in the way C warns about (non-volatile locals changed between setjmp and longjmp), which gcc made visible; I fixed
the tests, not the compiler.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Build the mechanism and prove it on our own programs, with clang's behaviour as the
oracle where C defines it.
**Inferred user intent:** setjmp/longjmp that Lua can stand on.
**Commit (code):** not yet (gates pending)

### What I did
- `src/wir.ts`: `call` and `call_indirect` get an optional attribute `unwind: 'int?'`, the label of the unwinding pad.
- `src/emit.ts`: a call with `unwind` is followed by `global.get 2; br_if <depth of the pad>`; a module with
  `out.sjlj` gets five mutable i32 globals after `__stack_pointer` and `__heap_base` (`G_JTOK`=2 … `G_JCTR`=6).
- `src/opt.ts` `checkTree`: a call's pad must be an open label. `src/tre.ts` `relabel`: renames `unwind` like
  `label` in the peeled copy.
- `src/sema.ts`: `__builtin_setjmp(env)` (a pointer; marks the function `needsCfg`) and `__builtin_longjmp(env, v)`.
- `src/codegen.ts`:
  - `ModuleGen.unwindAnalysis`: walks every reached function once (direct callees, the signature key of each
    call_indirect, longjmp and setjmp builtins), then the fixpoint: may-unwind = has a longjmp, or calls a may-unwind
    function, or makes a call_indirect whose key is the signature of an address-taken may-unwind function. Also the
    functions with setjmp and the entry points (exported, never called, not address-taken: `_start`).
  - `reach`: a longjmp builtin reaches the library's `__ctk_longjmp_lost`.
  - `FuncGen`: `pad()` (label made at the first call that may unwind), the `unwind` attribute in `call()`,
    `unwindAction()` (return a zero; in an entry point: clear `$jtok`, call `__ctk_longjmp_lost`, `unreachable`),
    `sjSplit()` (the setjmp's stores into the jmp_buf and `$sjv = 0` end the current block; a new block starts),
    `longjmp()` (the globals, then `br $pad`), the token prologue (`$tok = ++$jctr`), the pad after the body in
    `run()`, and in `cfgBody()` the pad inside the dispatch loop with the landing (`$jtok == $tok`: `$sjv = $jval`,
    `SP = $jsp`, `$jtok = 0`, `state = $jsite`, `br $L`); the site constants are patched with `setAttr` after layout.
  - `findSetjmp()`: the one setjmp of a statement, refused (with an error at its position) under `&&`/`||`/comma
    right operands, `?:` arms, statement expressions, or twice in a statement.
- `libc/include/setjmp.h` (was an `#error`): `jmp_buf` (16 bytes: token, site, sp, reserved), `sigjmp_buf`,
  `setjmp`/`_setjmp`/`sigsetjmp` macros for the builtin, `longjmp`/`_longjmp`/`siglongjmp`.
  `libc/src/setjmp.c` (new): the three longjmps (`__builtin_longjmp`), and `__ctk_longjmp_lost` (flush stdout, a
  message on stderr, `abort()`), all under `#ifdef __ctk_c__` (clang builds the library too, CTK-008 script 14).
- Tests: `apps/c/test/sjlj/` — `contexts`, `nested`, `recursion`, `indirect`, `reenter`, `locals`, `lua`,
  `optimizer` (expectations from clang natively, `scripts/21-sjlj-expected.ts`, -O0 and -O1 must agree), and
  `nonvolatile`, `lost`, `unset` (first line `ctk-only`, expectations checked by hand). `test/sjlj.test.ts`: interp
  at -O1/-O0/`--goto-all`/-O0 `--goto-all`, rv32emu, native and wazero at -O1/-O0/`--goto-all`; what is refused;
  that a program without setjmp/longjmp has 2 globals and no test, and which calls test the flag.
- `scripts/22-emscripten-sjlj.ts` and `scripts/22-emscripten-shim/` (Step 3).

### Why
- `longjmp(env, 0)` gives 1 by a `select` in the builtin; a token of 0 (a jmp_buf never filled) becomes -1, so the
  unwinding reaches the entry point and is reported instead of being taken for "not unwinding".
- The landing restores the stack pointer saved by setjmp, so `alloca` after the setjmp is given back each time
  (GCC torture's pr64242 checks exactly that), and re-entering a site in a loop cannot exhaust the stack.

### What worked
- The first program (`longjmp` from 10 frames down) gave the right output on all engines at once:
  `ctk-c a.c --check --run` (and `-O0`, `--goto-all`), `--engine native`, `--engine rv32emu` (-O0 and -O1), and
  `out/wazero-run a.wasm prog` (compiler and `-interp`).
- The code is what the design says (from `--wat`): `call 4; global.get 2; br_if 0` after the may-unwind call only;
  `printf` and `exit` calls untouched.
- tre.ts still turns `sum` (`return n + sum(n - 1)` with a may-unwind call in the base case) into a loop with a
  peeled first iteration, and the copy's call branches to the copy's pad (`br_if 1` to the copy's block, then
  `i32.const 0; return`).
- All eight clang-checked programs give clang's output on the interpreter at -O1, -O0 and `--goto-all`
  (`diff` against gcc -O1's output: empty).

### What didn't work
- My first `contexts.c` used a plain `int n` changed between setjmp and longjmp. `gcc -std=c11 -O1 contexts.c &&
  ./ctx` printed `compared <: round 1` forever (the tool stopped it: "Command killed: output file exceeded 5GB"):
  n lives in a register that longjmp restores. Indeterminate in C (7.13.2.1p3); fixed by `volatile`. Since then
  every native run is `timeout 5 … | head`.
- `recursion.c` with 2000 frames of 512-byte arrays: `wasm trap: out of bounds memory access` on ctk-c — the 64 KiB
  shadow stack, not setjmp. Reduced to 150 frames of 256 bytes.
- `locals.c` printed a non-volatile array, struct and address-taken local changed between setjmp and longjmp; gcc -O1
  printed their old values (`arr 1 2 3 4 s 7 8 addr 100`), ctk-c the new ones (`arr 1 2 30 4 s 70 99 addr 105`).
  Indeterminate in C again: `locals.c` now prints only volatile objects, statics and globals, and the new
  `nonvolatile.c` (ctk-only) records ctk-c's behaviour. gcc -O1 and clang -O1 both print `i 1 d 1.5 arr 3 s 7 8 addr
  100` for its first line and loop forever in its second part (`timeout 3` → exit 124), checked with an `fflush`ed
  copy.
- `lua.c` first called `_Exit` without `<stdlib.h>`: ctk-c warned (`call to undeclared function '_Exit'`), which
  differs from gcc's output (`-w`); added the include.

### What I learned
- The torture tests with setjmp are not refused by ctk-c but skipped by the effective target `indirect_jumps`; I
  will run them by name, outside CTK-008's count.
- The Emscripten tests need `emscripten.h` and friends for four of them; a shim of our own (no-op sleep, stack
  pointer probe, `emscripten_out*`, a zero `mallinfo`) lets them compile, with the limits stated per test.

### What was tricky to build
- **A pad that nothing reaches by falling through.** In `run()`, a void body inside the pad block gets an explicit
  `return`; in `cfgBody()` (functions with setjmp) the last block also returns when there is a pad, otherwise falling
  off the end would enter the landing code.
- **The site's number** is the landing block's index in the dispatch, known only after layout: the `i32.const` in the
  jmp_buf store is made with 0 and patched with `setAttr('value', index)` in `cfgBody()`, before the optimizer runs.
- **The order of a split statement.** The setjmp's stores go into the current block, then `startBB(landing)` makes the
  previous block fall through into it; the rest of the statement (a condition, a switch value, an assignment) is
  generated in the landing block and reads `$sjv`. A `while`'s setjmp is in the loop's head, so each iteration calls
  setjmp again.

### What warrants a second pair of eyes
- `findSetjmp`'s rule (setjmp may stand anywhere it can be evaluated first) is wider than C11's; it relies on C leaving
  the order of operands unspecified (`f() + setjmp(b)` evaluates setjmp first).
- The entry-point rule: an exported function that the program also calls is not an entry point, so an unwinding with
  no target returns from it with `$jtok` still set (freestanding modules only; hosted programs have `_start`).

### What should be done in the future
- N/A in this step.

### Code review instructions
- `apps/c/src/codegen.ts`: search for `unwindAnalysis`, `pad(`, `unwindAction`, `sjSplit`, `longjmp(`, `findSetjmp`,
  and the pad in `run()` and `cfgBody()`; `apps/c/src/emit.ts` (`G_JTOK`); `apps/c/libc/include/setjmp.h`.
- `node --conditions=ctk-source --stack-size=4000 --test apps/c/test/sjlj.test.ts`.

### Technical details
- The code after a call that may unwind: `call f; global.get 2; br_if $pad` (2 instructions on the normal path).
- A function with setjmp, from `--wat` of the first program: prologue `global.get 6; i32.const 1; i32.add;
  local.tee $tok; global.set 6`; a site `i32.store (env) $tok; i32.store offset=4 (env) SITE; i32.store offset=8
  (env) (global.get 0); $sjv = 0`; the pad `if (global.get 2 == $tok) { $sjv = global.get 4; global.set 0 (global.get
  5); global.set 2 (0); state = global.get 3; br $L }` then the return.
- **Coordinator's message (during this step):** the user dropped byte-identity as a gate — "the output of the program
  should stay correct, but the binaries themselves can change anyway we want." Correctness gates (c-testsuite, torture,
  checksums, `npm test`, these tests) stay, and so does the cost measurement (the 13 benchmarks on the P4 cycle model
  without longjmp, a call-heavy program with it). Keeping programs without longjmp free of cost stays a design goal;
  I will still report the module hashes (Step 1's baseline: 4442 modules, 480 compile errors) as a measurement.

## Step 3: Emscripten's tests, GCC torture's setjmp tests, the overhead, the test file's matrix

Outside programs next. Emscripten 7.0.2's setjmp/longjmp tests (pinned tarball, sha256 checked, only `test/core` and
`test/test_core.py` extracted; compiled by ctk-c, run only on our engines and wazero) pass 18 of 20 on all twelve
engine × configuration runs; the two others fail for reasons outside setjmp. GCC torture's six setjmp tests, run by
name, pass 5 of 6 everywhere (the sixth has inline assembly). On a call-heavy program of my own the cost of
setjmp/longjmp support is +8.4% retired instructions and +11.5% cycles on the P4 model.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** The brief's Emscripten tests (untrusted, our engines only), the torture tests that now
pass, and the overhead measurement.
**Inferred user intent:** Evidence from code we did not write, and the price of the feature.
**Commit (code):** not yet (gates running)

### What I did
- `scripts/22-emscripten-sjlj.ts`: fetches `https://github.com/emscripten-core/emscripten/archive/refs/tags/7.0.2.tar.gz`
  into `$CTK_THIRD_PARTY` (default `<repo>/../_third_party`) unless present, refuses it unless its sha256 is
  `52bd4a7334168d6a9414960a87f712d65e15a228769606c4dc804615c4325249` (33,128,743 bytes), extracts only
  `emscripten-7.0.2/test/core` and `test/test_core.py` with tar (`--no-same-owner --no-same-permissions`) into a new
  `mkdtemp` directory and moves it into place. The tests: every `test/core/*.c` whose name contains setjmp or longjmp
  with a `.out` (or test_core.py's `do_runf` text for `test_setjmp_noleak`), plus test_core.py's two inline sources
  (`test_setjmp_many` at NUM = 1, 5, 20, 1000; `test_setjmp_many_2`), read out of the Python file as text. The .cpp
  tests (C++ exceptions) are left out. Verdict as Emscripten's `do_run`: the expected text contained in stdout+stderr,
  and the exit code it asserts (`assert_returncode=NON_ZERO` for `test_longjmp_stacked`, `_exc`, `_unwind`, `_i64`).
- `scripts/22-emscripten-shim/`: `emscripten.h` (`emscripten_sleep` a no-op), `emscripten/console.h`
  (`emscripten_out`, `emscripten_outf`), `emscripten/stack.h` (`emscripten_stack_get_current`: the address of a local
  in a frame of its own), `malloc.h` (`struct mallinfo`, `mallinfo()` all zeros) — our code, not Emscripten's.
- `scripts/23-torture-sjlj.ts`: the six execute tests that use setjmp or `__builtin_setjmp` (all behind
  `dg-require-effective-target indirect_jumps`, which CTK-008's script 13 holds false, so they are outside its 1,455).
- `scripts/24-sjlj-overhead.ts` and `24-sjlj-overhead/callheavy.c` (fib, a tree walk through a function pointer, a
  bytecode VM whose instructions are functions; the error path exits, or longjmps with -DSJLJ; -DPCALL wraps each VM
  run in a setjmp as lua_pcall does). Checked natively with gcc first (our program): all four builds print
  `fib 17711 walk 8380444 vm 49995000` (or `vm 20000` with PCALL).
- `test/sjlj.test.ts`: compiles each (program, configuration) once (with `check: true`) and runs that module on every
  engine; the refusal tests' program now has a `main` that calls `g`.
- The reference `reference/01-setjmp-and-longjmp-in-ctk-c.md` (docmgr), the README (`### setjmp and longjmp`, the
  library table, the known gaps), `tasks.md`.

### Why
- The Emscripten tests are judged by their own runner's rule (`do_run`: the expected text is contained in the output,
  plus the asserted exit code), so the verdict is theirs, not a stricter one of mine.
- The six torture tests are run by name because CTK-008's directive filter (`indirect_jumps` false) would skip them;
  changing that filter would change CTK-008's published count.

### What worked
- `node --conditions=ctk-source --stack-size=4000 ttmp/2026/12/06/CTK-011*/scripts/22-emscripten-sjlj.ts --jobs 2`:
  "Emscripten 7.0.2 (sha256 52bd4a733416…), 20 tests × 12 runs", "18/20 pass on every engine and configuration"
  (interp, native, wazero, rv32emu × -O1, -O0, --goto-all). Passing: test_asyncify_longjmp, test_longjmp,
  test_longjmp2, 3, 4, test_longjmp_funcptr, test_longjmp_i64, test_longjmp_repeat, test_longjmp_unwind (the stack
  pointer is back within 100 bytes after the landing), test_longjmp_zero, test_setjmp_noleak (vacuous leak check),
  test_setjmp_within_loop, test_siglongjmp, test_setjmp_many ×4 (1000 setjmp calls on one jmp_buf), test_setjmp_many_2.
- `23-torture-sjlj.ts --jobs 2`: "5/6 pass everywhere" (12 runs each): 20210505-1.c (longjmp through a function
  pointer in a loop), built-in-setjmp.c, pr60003.c (the latest value of a non-volatile local, which we give),
  pr64242.c (the stack pointer after `__builtin_longjmp` from a copied buffer: alloca must continue where it was),
  pr84521.c.
- `24-sjlj-overhead.ts` (ctk-c -O1, RV32 on the P4 cycle model):

  | build | wasm bytes | wasm instrs | flag tests | RV32 code bytes | instret | cycles | vs exit |
  |---|--:|--:|--:|--:|--:|--:|--:|
  | exit | 11034 | 5035 | 0 | 30724 | 5991192 | 7772031 | |
  | longjmp | 11672 | 5260 | 18 | 31652 | 6494631 | 8662633 | +8.40% instret, +11.46% cycles |
  | exit, pcall | 11124 | 5075 | 0 | 31032 | 6064651 | 7857933 | |
  | longjmp, pcall | 11947 | 5390 | 19 | 32192 | 6734099 | 9017707 | +11.04% instret, +14.76% cycles |

- The full test matrix (every backend also at --goto-all): `node … --test test/sjlj.test.ts`: "tests 149, pass 149,
  fail 0", 10 min 9 s wall, 314 s CPU on a machine at load 20–25.

### What didn't work
- First run of script 22: `Error [ERR_MODULE_NOT_FOUND]: Cannot find module '…/ttmp/2026/12/2026-12-05/CTK-008…/
  scripts/11-corpus.ts'` — my relative import counted one directory too few (`../../../2026-12-05/` instead of
  `../../../05/`). Fixed with sed; same path in script 23 from the start.
- `test_longjmp_exc`: "test_longjmp_exc.c:18:26: error: undefined reference to 'emscripten_run_script'" — it runs
  JavaScript (`waka_waka()`) and expects it to throw; out of scope, no shim.
- `test_longjmp_stacked`: "test_longjmp_stacked.c:13:10: error: expected ';' after declaration before 'bottom'" — the
  test uses `intptr_t` (and `alloca`) without including `<stdint.h>` (`<alloca.h>`), which musl's headers expose and
  ctk-c's do not. Diagnostic only (a copy in my scratchpad with the two includes prepended, the corpus untouched):
  `ctkc stacked.c --run` exits 12 (the test asserts non-zero) with output identical to `test_longjmp_stacked.out`, and
  the same under `wazero-run`. Header namespace, not setjmp; the library is P1's (noted for the coordinator).
- `pr56982.c`: "pr56982.c:11:3: error: inline assembly is not supported" (`__asm__ volatile ("" : : : "memory")`, a
  compiler barrier) — ctk-c's known gap.
- My first refusal test passed nothing: `AssertionError [ERR_ASSERTION]: Missing expected exception.` at
  `refuse (…/sjlj.test.ts:104:10)` — the source had no `main`, so `g` was never reached, never generated, never
  checked (ctk-c generates only reached functions). The program now calls `g` from `main`.
- Sharing one compiled module across engines did not make the file faster (303 s → 314 s CPU): the time is in the
  RV32 and x86-64 backends on `--goto-all` modules (20–40 s per program: `rv32emu: reenter.c --goto-all` 39,974 ms,
  `native: the setjmp programs` 142 s in all), because `--goto-all` puts the whole C library in the basic-block
  scheme. `npm test` runs every file twice, so by default the backends now run at -O1 and -O0 and `CTK_SJLJ_FULL=1`
  adds `--goto-all` (the interpreter keeps all four configurations).

### What I learned
- On RV32 the flag test after a call is `lw a0, 60(s9); bnez a0, pad` (from the backend's instruction list for
  `middle`); when the backend inlines a function whose pad returns into its caller, the result tests twice in a row
  (`lw; beqz b3` then `b3: lw; bnez b5`) — a jump-threading opportunity for apps/wasm, not ctk-c.
- The overhead is ≈2 instructions and ≈3.5 cycles per executed call to a may-unwind function (503k extra instructions
  for ~250k such calls in callheavy.c).
- The interpreter has no instruction counter (the toolkit's `fuel` is per call and not reported), so the dynamic
  counts are the RV32 model's retired instructions; the static wasm counts are in the table.

### What was tricky to build
- Reading test_core.py without running it: the inline sources are `src = r'''…'''` after `def test_NAME(self):`
  (the decorators sit above), extracted by a regular expression; NUM is substituted as their loop does.

### What warrants a second pair of eyes
- `emscripten_stack_get_current` in the shim is the address of a local in its own frame, not the stack pointer; the
  test compares differences, which is what matters, but it is an approximation.

### What should be done in the future
- Move script 22's list into P1's manifest when it exists (the brief).
- apps/wasm: jump threading of the repeated flag test after inlining; RV32/x86-64 backend time on `--goto-all` modules.

### Code review instructions
- Run `scripts/22-emscripten-sjlj.ts`, `23-torture-sjlj.ts`, `24-sjlj-overhead.ts` (usage in their headers).

### Technical details
- Results kept in my scratchpad: `emscripten-run1.txt`, `emscripten.json`, `torture-sjlj.txt`, `overhead-O1.txt`.

## Step 4: The gates, the module hashes, and the end of wazero

I ran the gates one after another (a scratchpad runner, each suite at most 4 jobs, after the timing marker) and
compared every module of the corpora with Step 1's baseline. Programs that do not use setjmp/longjmp compile to the
same bytes as before; the only modules that changed are the torture tests that use setjmp, which now compile. During
this step the coordinator relayed that wazero work is over.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Validate before the commit; record the coordinator's change of scope.
**Inferred user intent:** No regression anywhere; setjmp is free for programs that do not use it.
**Commit (code):** pending (Step 5)

### What I did
- `scratchpad/sjlj/gates.sh`: `20-module-hashes.ts --out hashes-after.json` and `--compare hashes-before.json
  hashes-after.json`; `12-c-testsuite.ts --engines interp,native,rv32emu --jobs 4`; `13-gcc-torture.ts --engines
  interp,native --jobs 4`; `03-bench-checksums.ts`.
- **Coordinator's message (during this step):** "the user has ended work with wazero ('we can stop with the wazero at
  this point')": the test matrix needs only the interpreter, native x86-64 and the RV32 emulator; no new wazero runs, no
  time on wazero-only failures; existing wazero runs that pass may stay; overhead or timing numbers against native only,
  timed on the bench VM on pve (CTK-011 `ctk-011/realworld` scripts 12 and 13), the P4 cycle-model figures unaffected
  (counted, not timed). So: scripts 22 and 23 now default to `--engines interp,native,rv32emu` (wazero still accepted);
  `test/sjlj.test.ts` keeps its wazero test (it passes); the wazero columns of Step 3's Emscripten and torture runs
  stay as recorded. My overhead numbers are the P4 model's counts; I timed nothing.

### What worked
- Module hashes: "4442 modules (470 compile errors)"; compare: "4432 identical, 10 different". The 10 are
  `torture/{20210505-1,built-in-setjmp,pr60003,pr64242,pr84521}.c` at O1 and O1-goto, compile errors before
  (`#error "setjmp.h: …"`, `use of unknown builtin '__builtin_longjmp'`) and modules now. Identical: the 13 benchmarks
  (so their P4-model cycles are unchanged by construction: same bytes, same RV32 image), the programs, the library
  tests, c-testsuite, every other torture test, at -O1/-O0 and with/without `--goto-all` where the script covers them.
  Timing of the run under load: programs 14 s, libc 61 s, ctest 375 s, torture 1,108 s.
- c-testsuite: interp 216 pass (00040 `timeout`: eight queens is slower than 120 s on the interpreter, CTK-008's
  baseline says the same), native 217, rv32emu 217; the three compile errors as before (00207 VLA, 00213 label in a
  statement expression, 00219 `_Generic`).
- GCC torture: "1701 tests, 57 not for this target, 1644 compiled"; interp 1455 pass, native 1455 pass; failures as
  before (20021127-1, bitfld-3, pr32244-1, pr34971 abort; pr67037 trap). "requires indirect_jumps": 8 (the six setjmp
  tests and two computed-goto ones), which script 23 runs separately.
- `npm run check` (tsc): clean. `test/sjlj.test.ts` with the default matrix: "tests 116, pass 116, fail 0" (100 s CPU).
- `03-bench-checksums.ts`: "all checksums equal clang's" (13 benchmarks).
- `npm test`'s two modes, run as its script runs them but with `--test-concurrency=3` (the 4-job rule):
  `node --conditions=ctk-source --stack-size=4000 --test --test-concurrency=3 test/*.test.ts` → "tests 242, pass 242,
  fail 0" (111 s); with `TK_CHECKS=1` → "tests 242, pass 242, fail 0" (309 s).

### What didn't work
- `20-module-hashes.ts --compare` exits 1 when anything differs, so the runner printed "compare exit 1"; expected.

### What I learned
- N/A

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- N/A

### What should be done in the future
- N/A

### Code review instructions
- The hash comparison is the evidence that programs without setjmp/longjmp are unaffected: rerun
  `scripts/20-module-hashes.ts --out after.json` on a tree before the change and after it, then `--compare`.

### Technical details
- Logs: scratchpad `sjlj/hashes-after.log`, `hashes-compare.txt`, `ctest.log`/`ctest.json`, `torture.log`/`torture.json`.

## Step 5: The commit, the merge of ctk-008/c (PR #7's fixes), the gates again, and uu.local

With every gate green I committed the setjmp work, then merged `ctk-008/c` as the coordinator asked (PR #7's review
fixes), which went in without conflicts, and ran the gates again. Meanwhile the coordinator made uu.local available
for gate runs; I used it for `npm test` and the WebAssembly spec suites.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Commit at the validated point; merge the base's fixes; validate the merged tree.
**Inferred user intent:** The setjmp branch sits on the reviewed base, still correct.
**Commit (code):** 9020325 — "apps/c: setjmp and longjmp on every engine, by unwinding through returns (CTK-011 P2)";
65d7d9b — "Merge branch 'ctk-008/c' into ctk-011/sjlj: PR #7's review fixes (126a322)"

### What I did
- Committed 9020325 (45 files: the compiler, the library, the tests, the reference, scripts 20–24, the diary, tasks).
- **Coordinator's message:** "PR #7's review fixes are committed on ctk-008/c (126a322) and merged into
  ctk-011/realworld (af9e49f). Run `git merge ctk-008/c` in your worktree when you reach a clean point." — the fixes:
  if-select keeps C's evaluation order (opt.ts), bit-field stores evaluate the value into a temporary first
  (codegen.ts), packed bit-fields across a unit laid out as GCC (types.ts). `git merge --no-edit ctk-008/c`: no
  conflicts; I reworded the merge commit's message (what it brings, the attribution line) with `git commit --amend`
  before anything else touched it (65d7d9b).
- Read the incoming changes against the setjmp code: the if-select rule now refuses when the condition writes what the
  arms read, and treats a call as writing every global, so an `if` whose condition makes a call that may unwind is
  only turned into a `select` when the arms read no global; the arms are cheap (no effects), so evaluating them before
  the call is harmless even when the call unwinds. `storeBits` now evaluates a value with a call into a temporary
  first; a call there that unwinds branches to the pad before the store, which is what C requires anyway.
- `scratchpad/sjlj/gates2.sh`: `npm run check`; both `npm test` modes (`--test-concurrency=4`); c-testsuite (interp,
  native, rv32emu); GCC torture (interp, native); the checksums; scripts 22 and 23 (now interp, native, rv32emu).
- **Coordinator's message:** uu.local (Ryzen 9 3950X, 32 threads) for throughput work: run the gates there with
  `17-uu.sh WORKTREE NAME CMD…` (CTK-011 `ctk-011/realworld` scripts, 8c82e5b) as NAME `sjlj`, `18-uu-gates.sh NAME`
  for npm ci, npm test and all spec engines; node 24, Go, gcc 11, no clang; at most 8 parallel jobs; no timing on uu.
  My local post-merge c-testsuite and torture runs had already finished when it arrived, so on uu I ran what I had not
  run at all, the spec suites, with `npm test`:
  `17-uu.sh …/rw-sjlj sjlj bash /home/manuel/ctk-uu/scripts/18-uu-gates.sh sjlj`.

### What worked
- Local, after the merge: `npm run check` clean; `npm test` mode 1 "tests 245, pass 245, fail 0" (80 s), mode 2
  (`TK_CHECKS=1`) "tests 245, pass 245, fail 0" (283 s) — three more tests than before, from the merge (`order.c`,
  compile tests); c-testsuite interp 216 (00040 timeout, as always), native 217, rv32emu 217; GCC torture interp 1455,
  native 1455 (same failures as before).
- uu: "npm test exit 0" for every workspace (apps/c: "tests 209, pass 207, skipped 2" in each mode — the two wazero
  tests skip, `out/wazero-run` is not built there; fewer tests than locally, those that need clang are not registered
  without it; the setjmp tests ran: `interp: lua.c -O1`, `native: the setjmp programs`, `only calls that may unwind
  test the flag`); spec on the interpreter, native, native --checked, rv32, rv32-emu: "v1: 18830 passed, 0 failed, 430
  skipped", "v2: 27343 passed, 0 failed, 602 skipped", "scripts failing: none" on each.

### What didn't work
- N/A so far (the checksums and scripts 22/23 after the merge are still running; Step 6).

### What I learned
- `18-uu-gates.sh` covers the whole repository (every workspace's tests and the spec suites) in about the time one
  local `npm test` mode takes under load.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- N/A

### What should be done in the future
- N/A

### Code review instructions
- `git show 9020325`, `git show 65d7d9b`.

### Technical details
- Logs: scratchpad `sjlj/npmtest-{1,2}-m.log`, `ctest-m.log`, `torture-m.log`, `uu-gates.log`; on uu
  `~/ctk-uu/gates/sjlj/`.

## Step 6: The rest of the gates after the merge

The checksums and the Emscripten and torture setjmp runs finished after Step 5 was written; all agree with the runs
before the merge. P2 is complete on `ctk-011/sjlj` at 65d7d9b plus this diary commit.

### Evidence and commits
- `03-bench-checksums.ts`: "all checksums equal clang's".
- `22-emscripten-sjlj.ts --jobs 4` (interp, native, rv32emu × -O1, -O0, --goto-all): "Emscripten 7.0.2 (sha256
  52bd4a733416…), 20 tests × 9 runs", "18/20 pass on every engine and configuration" (the same two failures:
  test_longjmp_exc needs JavaScript, test_longjmp_stacked uses `intptr_t` without `<stdint.h>`).
- `23-torture-sjlj.ts --jobs 4`: "5/6 pass everywhere" (pr56982.c: inline assembly).
- Commits: 9020325 (the work), 65d7d9b (the merge).

### Noteworthy decisions or failures
- None in this step.

### Remaining requirements and next action
- Script 22's list goes into P1's manifest when the harness has one (P1, `ctk-011/harness`).
- For P6 (Lua): `luaD_throw`/`luaD_rawrunprotected` use `setjmp` as `if (setjmp(b) == 0) …` (LUAI_TRY), a supported
  context; `test/sjlj/lua.c` models it. The library's headers: `intptr_t` in `<stdint.h>` only (test_longjmp_stacked).
- Future work outside ctk-c: apps/wasm could thread the repeated flag test after inlining (Step 3), and the RV32 and
  x86-64 backends are slow on `--goto-all` modules (20–40 s per program with the library in the basic-block scheme).
