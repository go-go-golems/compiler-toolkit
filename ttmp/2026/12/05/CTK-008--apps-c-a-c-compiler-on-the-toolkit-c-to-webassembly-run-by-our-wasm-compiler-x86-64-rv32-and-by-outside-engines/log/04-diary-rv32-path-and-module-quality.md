---
Title: 'Diary: rv32 path and module quality'
Ticket: CTK-008
Status: active
Topics:
    - compiler
    - c
    - wasm
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-06T04:25:29.12616747-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: rv32 path and module quality

Phase C3 of CTK-008 (agent "c3"): the RV32 backend merged into `ctk-008/c`, C programs on the RV32 emulator and on the
ESP32-P4 board, and the quality of ctk-c's wasm modules measured against clang's through our RV32 backend, then
improved. Steps are in chronological order.

## Step 1: The brief, what C1, C2 and R3/R4 left, and the merge of the RV32 backend

I read the brief and the documents it names, then merged `ctk-007/rv32-r4` (CTK-006 phase 3 plus the RV32 backend's
R2-R4) into `ctk-008/c`. Git merged it without a conflict; the expected conflicts (`apps/wasm/src/index.ts`, the lock,
the root README, `apps/wasm/package.json`) were all resolved by git, because each side's changes were in different
hunks. The merge is staged, not committed, until the gates are green.

### Prompt Context
**User prompt (verbatim):** the user's words, as relayed by the coordinator:
1. "oince all  of this is done, implement a C compiler to the best of your abilitiesm as a separate branch.ticket/etc... stretch goal"
2. "ik'm going to sleep and was looking for something for you to do wuntil tomorrow  moniing, so do a good job"

**Assistant interpretation:** Phase C3 of the C compiler: merge the RV32 backend, run ctk-c's WASI programs on the
RV32 emulator and on the board (a WASI host for both), run the 13 benchmarks compiled by ctk-c on the board with our
RV32 backend, measure ctk-c's modules against clang's on the P4 cycle model and on the board, and add optimization
passes to ctk-c where it loses; each pass checked by the tests, c-testsuite, the checksums and the torture rerun.
Overnight, the board shared with R5: lease, app-flash only, nothing risky.
**Inferred user intent:** A C compiler whose output runs on the real target and is about as good as clang's there,
with numbers that show it, ready to review in the morning.
**Commit (code):** the merge commit (Step 2 has the hash).

### What I did
- Read: the coordinator's diary (Steps 1-3), C2's diary (Steps 8-10), `apps/c/README.md`, the root `AGENTS.md`; in
  CTK-007, `reference/02-the-rv32-runtime-abi.md`, diary 06 (R3: the firmware runtime `wasmrt.c`, the console
  protocol, `p4.ts`, `72-r3-firmware.sh`) and diary 07 (R4: the cycle model, scripts 80-85, the final table).
- Read the code the work touches: `apps/c/src/{index,wasi,native,wazero}.ts`, `apps/c/test/libc.test.ts`, C1's
  `scripts/03-bench-checksums.ts`; `apps/wasm/src/backend/rv32/{compile,emu}.ts` (the emulator runtime's
  `hostFunc`, `call`, `instantiate`), `src/spec/rv32emu.ts`; the firmware's `wasmrt.c` (host functions:
  `host_func`, `ctkw_host_dispatch`, the spectest instance, `cmd_call`, the command task) and the host side
  `p4/host/{wasmrt,serial,p4}.ts` (`ours-build`, `ours-suite`); CTK-007 `scripts/81-model-bench.ts`.
- `git merge --no-ff ctk-007/rv32-r4 -m ...`: "Auto-merging apps/wasm/package.json / Auto-merging package-lock.json",
  no conflict, and git committed at once (7ff35e4). The brief says to commit only after validation, so I reset to
  088134c (nothing else had changed) and merged again with `--no-commit`: "Automatic merge went well; stopped before
  committing as requested". 141 files, +30311/-48.
- Checked the merge result: `git diff 088134c -- apps/wasm/src/backend/common/regalloc.ts apps/wasm/src/index.ts`
  is empty (C2's regalloc fix 8f0b862 and C1/C2's exports are intact); `apps/wasm/package.json` has both sides
  (C1's `exports` field, R2/R3's `spec:rv32-emu`, `spec:rv32-board` and the `@go-go-golems/rv32` dependency); the
  lock gained the rv32 dependency of apps/wasm.
- `npm ci` (after the machine-sharing wait): "added 11 packages, and audited 19 packages".
- Started CTK-007's `scripts/80-gates.sh` (all six gates, each after the wait), logs in the scratchpad.

### Why
- `--no-commit`: the brief's order is merge, validate, commit.

### What worked
- The merge itself.

### What didn't work
- My first merge command committed at once (no conflicts, and I had passed `-m`); undone with `git reset --hard
  088134c` and redone with `--no-commit`.

### What I learned
- The R3 firmware resolves imports on the host (`INSTANCE:EXPORT-INDEX` references), and host functions are
  function objects whose code is `ctkw_host_entry`, dispatched in C with the arguments unplaced into 64-bit values.
  A host function runs with the host context (no memory), so a WASI function needs to be told which instance's
  memory it serves.
- The emulator runtime's `hostFunc(type, fn)` gives `fn` the arguments as bits; an exception thrown by `fn` leaves
  `EmuRuntime.call` through its unwind path, so `proc_exit` can throw.

### What was tricky to build
- N/A (reading and the merge).

### What warrants a second pair of eyes
- N/A

### What should be done in the future
- N/A

### Code review instructions
- `git show --stat` of the merge commit (Step 2).

### Technical details
- Merge base e785189 (CTK-006 diary Step 8); `ctk-007/rv32-r4` at 076053c (33 commits since the base).

## Step 2: The merge validated and committed

Every gate the brief names passed on the merged tree, so the merge is committed as c6cac21.

### Evidence and commits
- Commit c6cac21 — "Merge ctk-007/rv32-r4 (the RV32 backend R2-R4, with phase 3) into ctk-008/c".
- CTK-007 `scripts/80-gates.sh` (each gate after the machine-sharing wait; logs in the scratchpad `c3/gates/`):
  ```
  04:30:25 test rc=0 202s: ℹ pass 28 ℹ fail 0 ℹ pass 36 ℹ fail 0 ℹ pass 36 ℹ fail 0 ℹ pass 109 ℹ fail 0 ℹ pass 109 ℹ fail 0 ℹ pass 36 ℹ fail 0 ℹ pass 4 ℹ fail 0 ℹ pass 31 ℹ fail 0 ℹ pass 35 ℹ fail 0 ℹ pass 170 ℹ fail 0 ℹ pass 170 ℹ fail 0
  04:30:35 spec rc=0 10s: v1: 18830 passed, 0 failed, 430 skipped;v2: 27343 passed, 0 failed, 602 skipped
  04:31:08 native rc=0 33s: v1: 18830 passed, 0 failed, 430 skipped;v2: 27343 passed, 0 failed, 602 skipped
  04:31:51 native-checked rc=0 43s: v1: 18830 passed, 0 failed, 430 skipped;v2: 27343 passed, 0 failed, 602 skipped
  04:32:01 rv32 rc=0 10s: v1: 18830 passed, 0 failed, 430 skipped;v2: 27343 passed, 0 failed, 602 skipped
  04:32:13 rv32-emu rc=0 12s: v1: 18830 passed, 0 failed, 430 skipped;v2: 27343 passed, 0 failed, 602 skipped
  ```
  (the 109s are apps/c in both modes, the 170s apps/wasm).
- `node --conditions=ctk-source apps/wasm/bench/build.ts`, `npm run bench:build -w apps/wasm`, then CTK-006
  `scripts/06-quick-checksums.sh`: all 13 "ours ok | ours-checked ok".

### Noteworthy decisions or failures
- None in this step.

### Remaining requirements and next action
- Part 2: the RV32 emulator engine for apps/c, then the firmware's WASI functions.

## Step 3: A fourth engine, rv32emu: ctk-c's WASI commands on the RV32 emulator; c-testsuite 217/220

ctk-c's programs now run on the RV32 backend: `apps/c/src/rv32emu.ts` compiles a WASI command with
`compileRv32Image`, loads it with the backend's emulator runtime and gives it the interpreter's WASI host, whose
functions now take the memory as bytes from either engine. It worked on the first program, and every libc test (14 of
14) and 217 of the 220 c-testsuite programs give the expected output, the same three failures as native and wazero.
No bug of the RV32 backend showed up.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Part 2's first item: a WASI host for RV32 on the emulator, a fourth engine `rv32emu` in
apps/c, used by the libc tests and the c-testsuite runner; c-testsuite on rv32emu.
**Inferred user intent:** C programs, not only benchmarks, running on the RV32 path, checked as thoroughly as the
other engines.
**Commit (code):** see Step 5 (the commit after the board check).

### What I did
- `apps/wasm/src/index-rv32.ts` (new) and the subpath export `@go-go-golems/ctk-wasm/rv32` in `apps/wasm/package.json`:
  re-exports of `compileRv32Image`, `EmuRuntime`, the layouts, `Trap32`, `stubF64Helpers`, and packages/rv32's
  `CycleModel` and `P4_V1`. Kept apart from `index.ts` so the interpreter's users do not load the backend.
- `apps/c/src/wasi.ts`: `wasiHost` reads memory through a `bytes()` callback; `bind(inst)` (the interpreter) and the
  new `bindBytes(fn)` set it. No behaviour change for the interpreter.
- `apps/c/src/rv32emu.ts` (new): `runRv32Emu(bytes, opts)` — `compileRv32Image`, `new EmuRuntime({checks})`, each
  `wasi_snapshot_preview1` import a `rt.hostFunc` around the interpreter's function (i32 as numbers, i64 as bigints
  on one side, bits on the other), the memory as `inst.mem.region.bytes`, then `rt.call(_start)`; `WasiExit` and
  `Trap32` become the exit code and `wasm trap: …` as on the other engines. Options: the backend's compile options,
  `model` (the P4 cycle model with the board's map, so the result has cycles and instret), `romF64` (CTK-007's f64
  helper costs), `checks` (the emulator's ilp32f checks at every call and return; on by default, off on the model).
- `apps/c/src/cli.ts`: `--engine rv32emu`. `apps/c/test/rv32emu.test.ts` (new): the 14 libc tests on rv32emu and a
  trap on the cycle model.
- Ticket scripts: `11-corpus.ts` engine `rv32emu` (a child process `11-corpus.ts --rv32emu MODULE ARGV0`, like
  `--interp`); `12-c-testsuite.ts` and `13-gcc-torture.ts` timeouts for it.

### Why
- One WASI host for two engines: the interpreter's host functions were already the reference that native and wazero
  agree with; only how they reach memory differs.
- The emulator's calling-convention checks stay on for C programs: the corpora are a new source of code shapes for
  the backend (sp alignment, callee-saved registers, return addresses are checked at every call).

### What worked
- A first program (printf of doubles, malloc, stderr, argv, exit 3) gave the right output at once, on the emulator
  and on the cycle model (32,498 instructions, 81,755 cycles).
- The 14 libc tests (scratch script `c3/libc-emu.ts`): all "ok", 0.25-8.6 s each (printf.c is the slowest).
- `node --test test/rv32emu.test.ts`: 15/15, 24 s.
- `12-c-testsuite.ts --engines rv32emu --jobs 4` (04:32-04:34):
  ```
  rv32emu: 217 pass  {"pass":217,"compile error":2,"wrong output":1}
    00207  compile error: …00207.c:6:12: error: variable length arrays are not supporte…
    00213  compile error: …00213.c:21:6: error: a label inside a statement expression i…
    00219  wrong output: line 3: got "1", expected "20"
  ```
  The same as native and wazero (Step 3 of the coordinator's diary).
- `ctk-c hello.c --run --engine rv32emu -- arg1`: right output, exit 3.

### What didn't work
- N/A

### What I learned
- An exception thrown by a host function inside the emulator leaves `EmuRuntime.call` through its unwind path
  (`m.unwind(depth)`), so `proc_exit` needs nothing special.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- `adapt` in rv32emu.ts: the interpreter's host functions expect an i32 as a signed number and an i64 as a signed
  bigint; their results are converted back to unsigned bits.

### What should be done in the future
- GCC torture on rv32emu (time permitting).

### Code review instructions
- `apps/c/src/rv32emu.ts`, `apps/c/src/wasi.ts` (`bindBytes`), `apps/wasm/src/index-rv32.ts`.
- `node --conditions=ctk-source --stack-size=4000 --test test/rv32emu.test.ts` in apps/c;
  `scripts/12-c-testsuite.ts --engines rv32emu --jobs 4`.

### Technical details
- c-testsuite details: scratchpad `c3/ct-rv32.json`.

## Step 4: WASI in the firmware; board session 1 not started (R5 holds the lease)

The firmware's runtime gets WASI functions for ctk-c's commands, through R3's import mechanism: `w wasi xHEX...` makes
an instance whose exports are the eight WASI functions ctk-c's library imports, and the host resolves the program's
`wasi_snapshot_preview1` imports to it (`ID:k`). The engines firmware built cleanly (04:35-04:36). The lease was free
at 04:36:40 and taken by `rv32-r5` in the same second, so the board waits.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** "Add fd_write to the console, proc_exit and args_* as host functions in the firmware,
through R3's existing import mechanism"; run a few ctk-c WASI programs and the 13 benchmarks on the board.
**Inferred user intent:** C programs on the real chip.
**Commit (code):** see Step 5.

### What I did
- `apps/wasm/p4/firmware/main/wasmrt.c`, a new section "WASI preview1 for ctk-c's commands (CTK-008 C3)":
  - host functions (R3's `host_func`, dispatched by `ctkw_host_dispatch`) for fd_write, fd_read, proc_exit,
    args_sizes_get, args_get, environ_sizes_get, environ_get, clock_time_get, with the signatures the backend's
    images declare (`"iiii:i"`, …, `"iIi:i"`);
  - their memory is that of the instance `w call` runs (`wasi_cur`, set by `cmd_call`; calls from the host never
    nest); every pointer is checked against the memory's size (trap 5 otherwise);
  - fd_write prints `#O FD TEXT` lines, printable ASCII as is and other bytes (and `\`) as `\xHH`, 192 bytes a line;
  - proc_exit unwinds through `ctkw_trap_c(WASI_EXIT = 100, code)`, which `w call` prints as `#EXIT CODE`;
  - `w wasi xHEX...` (arguments hex-encoded after an "x", so empty arguments and spaces survive the tokenizer) and
    `w wasi-in HEX...` (stdin); `w reset` clears the WASI state that lives in ralloc'd memory.
- `apps/wasm/p4/host/wasi.ts` (new): `runWasiOnBoard(port, image, imports, args, {stdin})`, the protocol only (no
  compiler import, so `p4/tsconfig.json` stays as it is).
- Ticket scripts: `20-bench-images.ts` (the 13 benchmarks at the P4 sizes as images from ctk-c and from clang's
  modules of `p4.ts wasm-build`, through the same backend, with a size table), `21-board-wasi.ts` (the libc tests on
  the board, optionally compared with the emulator), `22-board-bench.ts` (both image sets with `w bench`, the method
  of `p4.ts ours-suite`, results to a file I name).
- `72-r3-firmware.sh engines` (CTK-007, from this tree; it ran `p4.ts wasm-build` first): rc 0,
  "p4wasm.bin binary size 0xc7160 bytes"; only bench.c's existing warnings.
- 04:36:40 `board-lock.sh status`: "free"; then `board-lock.sh acquire c3 1`: "held by rv32-r5
  2026-12-06T04:36:40-05:00 for 1 min; not acquired". Nothing flashed, the port not opened.

### Why
- A separate WASI instance instead of more exports on the spectest instance: R3's spec engine predicts instance ids
  and spectest export indices, and neither changes.

### What worked
- The build.

### What didn't work
- The lease (above): host work until R5 is done.

### What I learned
- `p4.ts` runs its command line when imported, so a script cannot import `hostChecksum` from it; script 22 has a
  copy.

### What was tricky to build
- N/A yet (not run).

### What warrants a second pair of eyes
- proc_exit as a trap: it unwinds the wasm task's frames through the host-function stub, as a runtime function's
  trap does; nothing on the C side holds a resource across the call.

### What should be done in the future
- N/A

### Code review instructions
- `wasmrt.c`: the WASI section, `cmd_call` (`wasi_cur`, `#EXIT`), `reset_all`, `dispatch`.

### Technical details
- Image sizes (`20-bench-images.ts`, wasm bytes / functions / static wasm instructions / RV32 code bytes, ctk-c and
  clang): see Step 6's table.

## Step 5: The emulator engine committed; the report writer's doc fixes

The emulator side of Step 3 was validated, so I committed it alone (003ee4b): the rv32emu engine, the
`@go-go-golems/ctk-wasm/rv32` export, the CLI flag, its test, and the corpus and image scripts. The firmware's WASI
section and the board scripts wait for their board run (Step 8). The coordinator then relayed eight small
inconsistencies that the C report writer had found in apps/c's docs. I checked each one against the code and fixed
them in 4fb07b9.

### Prompt Context
**User prompt (verbatim):** see Step 1. Coordinator, mid-task: "the C report writer found small inconsistencies in
apps/c's docs; please fix them on your branch when convenient" (eight items: data order, switch density rule, the
README's x86-64 tables, library size, the torture bug count, `mode`, `_Atomic`, malloc's NBINS).
**Assistant interpretation:** Correct the docs where the code says otherwise; for NBINS, fix the comment or the code.
**Inferred user intent:** The documentation the report draws on should match the code.
**Commit (code):** 003ee4b — "ctk-c: a fourth engine, rv32emu: …"; 4fb07b9 — "ctk-c docs: the inconsistencies the
report writer found …; malloc's NBINS"

### What I did
- 003ee4b: `apps/c/src/rv32emu.ts`, `wasi.ts` (`bindBytes`), `cli.ts`, `test/rv32emu.test.ts`,
  `apps/wasm/src/index-rv32.ts` with its package export, and scripts 11/12/13/20.
- 4fb07b9, each item checked against the code first:
  1. Data order: `codegen.ts` line 283, "static data: strings, then initialized globals, then zero-initialized
     ones". The design doc now says so.
  2. Switch: `codegen.ts` line 1521, `w === 'i32' && cases.length >= 4 && range <= 4096 && range <= 3 *
     values.length + 4`. The design doc now states the whole rule.
  3. README x86-64 table: labelled as measured at d32383a, before phase 3 was merged. I did not remeasure it: the
     brief forbids x86-64 timing, and C3 measures through RV32 instead.
  4. Library size: `cat libc/src/*.c | wc -l` gives 3666; .c plus src/*.h gives 3711; `libc/include/*.h` gives 500.
     The docs now say "about 3,700" plus 500 lines of headers.
  5. tasks.md: 8 wrong-code bugs from torture; the register-allocator fix came from the library tests.
  6. and 7. README refusals: `mode` is accepted for QI/HI/SI/DI/byte/word/pointer on integer types (`sema.ts`
     `withMode`). `_Atomic(T)` is refused (`parse.ts:376`), while `_Atomic` as a qualifier is accepted and dropped
     (`parse.ts:512`).
  8. malloc: `bin_of` returns at most `64 + (31 - 10) * 4 + 3 = 151`, so `NBINS` is now 152, with a comment saying
     why. The libc tests passed 14/14 afterwards.

### Why
- NBINS: the code change is the honest fix. Bins 152-159 were scanned by `malloc` and the heap check but could never
  hold a chunk.

### What worked
- All of it.

### What didn't work
- N/A

### What I learned
- N/A

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- NBINS 152: `bin_of`'s largest case is `lg = 31`, which gives `64 + 84 + 3`.

### What should be done in the future
- N/A

### Code review instructions
- `git show 4fb07b9`.

### Technical details
- N/A

## Step 6: Module quality, the baseline: ctk-c against clang through our RV32 backend on the cycle model

Part 3 compares the two producers of wasm without timing noise. I compiled the 13 benchmarks at the P4 sizes by
ctk-c and by clang -O2 (the modules of `p4.ts wasm-build`), both through our RV32 backend, and ran them on
packages/rv32's P4 cycle model with the ROM's f64 costs. At n/8, ctk-c's code takes 1.18 times clang's cycles
(geomean) and runs 1.31 times its instructions. All checksums are equal. The listings show where the difference
comes from.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** "for each of the 13 benchmarks, instructions and model cycles of ctk-c → our RV32
backend against clang -O2 → our RV32 backend, at the P4 sizes", then choose passes by expected gain.
**Inferred user intent:** Know where ctk-c's code loses before optimizing it.
**Commit (code):** results in `various/c3-model/` (committed with Step 7).

### What I did
- `20-bench-images.ts --out DIR`: `DIR/ctkc/*.img` (ctk-c at the P4 `-D` sizes, freestanding) and `DIR/clang/*.img`.
- CTK-007's `81-model-bench.ts --img-dir DIR/clang --div 8 --jobs 3 --rom-f64 …/rom-f64-cycles.json`, then the
  same for `DIR/ctkc` with `--base` set to clang's results. The files are `various/c3-model/00-clang-div8.json`,
  `01-ctkc-base-div8.json` and `01-ctkc-base-sizes.json`.
- Listings: CTK-007's `60-rv32-disasm.ts` on fannkuch from both producers.

### Why
- n/8 keeps one model pass at a few minutes with 3 jobs. The board run (Step 8) uses the full n.

### What worked
- Cycles and instructions, ctk-c over clang, at n/8:

| benchmark | cycles | instret |
|---|--:|--:|
| fib | 1.491 | 1.488 |
| sieve | 1.036 | 1.285 |
| matmul | 1.094 | 1.890 |
| nbody | 0.992 | 0.969 |
| mandelbrot | 1.018 | 0.975 |
| fannkuch | 1.728 | 1.717 |
| sha256 | 1.444 | 1.448 |
| chacha20 | 0.935 | 0.987 |
| crc32 | 1.137 | 1.136 |
| quicksort | 1.365 | 1.397 |
| xorshift64 | 1.029 | 1.029 |
| jacobi2d | 1.067 | 1.669 |
| binary_trees | 1.279 | 1.400 |
| geomean | 1.1807 | 1.3052 |

### What didn't work
- `20-bench-images.ts` first failed with `TypeError: Cannot read properties of undefined (reading 'reduce')`: it
  counted instructions in `m.funcs`, which holds type indices; it should use `m.codes`. Fixed.

### What I learned
- fannkuch's flip loop: ctk-c's is 26 instructions with 4 bounds checks, clang's is 14 with 2. ctk-c computes
  `i << 2` and `j << 2` twice each. apps/wasm's checks passes work per SSA base value plus a constant, so a store
  through a recomputed address is not recognized as covered by the load's check. Clang walks pointer induction
  variables (`t4 += 4`, `t3 -= 4`).
- fib loses 1.49x because clang turns `fib(n-1) + fib(n-2)` into a loop with an accumulator.
- matmul and jacobi2d run many more instructions (1.9x and 1.7x) but almost the same cycles: f64 work dominates
  there (the ROM helpers).

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- n/8 against the board's n: the instruction mix scales, but the cache behaviour does not quite (the model has the
  P4's caches).

### What should be done in the future
- The passes: CSE of address arithmetic first (fannkuch, sha256, quicksort), then strength reduction of induction
  variables.

### Code review instructions
- `various/c3-model/*.json`.

### Technical details
- Clang's absolute Mcycles at n/8: fib 40.96, sieve 1375.04, matmul 170.86, nbody 39.07, mandelbrot 94.03,
  fannkuch 121.57, sha256 42.18, chacha20 54.63, crc32 46.40, quicksort 52.65, xorshift64 43.75, jacobi2d 57.19,
  binary_trees 725.96.

## Step 7: Pass 1, CSE of local arithmetic (`cse.ts`): fannkuch 1.73 → 1.39, sha256 1.44 → 1.31 of clang

The first pass Step 6 pointed to. An integer expression of locals and constants is computed once into a fresh local
when it occurs more than once in one region with none of its locals written in between. The arithmetic saved is
small. What matters is that apps/wasm turns locals into SSA values, so the load and the store of `a[i]` then use one
address value, and its dominated-checks pass drops the store's check. The first version missed most cases. A second
version treats an expression's nested `seq`s as part of the statement, and a third works in rounds so that nested
expressions are shared too.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** "add passes to ctk-c by expected gain … CSE of address arithmetic"; check each pass
with apps/c's tests in both modes, c-testsuite, the benchmark checksums and the torture run (1455 must hold).
**Inferred user intent:** Better modules from ctk-c, without wrong code.
**Commit (code):** see Step 10 (committed with the other passes).

### What I did
- `apps/c/src/cse.ts`:
  - Candidates are trees of i32/i64 add, sub, mul, and, or, xor, shl, shr, rotl/rotr, wrap and extend over
    `local.get` and constants, with at least one op and one local. They cannot trap and read no memory.
  - A region is a function body, a `blk`/`loop` body or an `if` arm, with the statements of label-less `seq`s
    flattened into it.
  - Within a region, statements are walked in order with a table of available expressions. A statement that writes
    a local an expression reads ends that expression's availability, and an occurrence in such a statement is not
    used.
  - The first occurrence becomes `local.tee $t`, later ones `local.get $t`.
- `opt.ts`: `PassOptions` (each pass on by default, `false` for A/B runs), threaded through `CompileOptions.passes`
  (`index.ts`). Script 20 takes `CTKC_OPT='{"cse":false}'`.

### Why
- See Step 6's fannkuch analysis.

### What worked
- Model at n/8, cycles over clang (the version with nested seqs): fannkuch 1.728 → 1.386, sha256 1.444 → 1.311,
  quicksort 1.365 → 1.294, chacha20 0.935 → 0.906, binary_trees 1.279 → 1.262; the others unchanged. Every checksum
  equals clang's.
- Gates (the version with nested seqs):
  - apps/c `npm test`: 124/124 in both modes;
  - c-testsuite natively: 217, the same three failures (00207, 00213, 00219);
  - `13-gcc-torture.ts --engines native --jobs 4`: native 1455 pass (5 abort, 1 trap, 172 unsupported, 10 other
    compile errors, 1 GCC-only), the same as before the pass.

### What didn't work
- The first version looked only at the direct children of `seq`/`blk`/`loop`. sha256's three loads of `w[i - 15]` sit
  in one statement, inside `seq`s the inliner left (`(seq (local.set 27 (load …)) (rotl …))`), and were not shared:
  sha256 stayed at 1.444. Treating label-less `seq`s as part of the statement fixed that.

### What I learned
- The inliner leaves expression `seq`s inside statements. A pass over statements has to look through them.

### What was tricky to build
- Dominance in a tree IR: within one execution of a region, a statement is evaluated only if every earlier statement
  was. A branch leaves the region, or restarts a loop's body, where the table starts empty again.

### What warrants a second pair of eyes
- The kill rule is per statement: an occurrence in a statement that writes one of its locals is never reused, even
  when the write comes after it. That is conservative, not a bug.

### What should be done in the future
- See Step 9.

### Code review instructions
- `apps/c/src/cse.ts`; `opt.ts` `optimize`.

### Technical details
- `/tmp`'s scratch tree printer: `printTree(fn.root)` from `wir.ts` on `compile(...).out.funcs`.

## Step 8: Board session 1: the libc programs and the benchmarks from ctk-c on the ESP32-P4

The lease was free at 04:47:27. I held it from 04:47:37 to 04:57:01 (9.5 minutes). In that time I flashed my engines
firmware with the WASI section (app-flash only) and ran the 14 libc test programs, compiled by ctk-c and our RV32
backend, on the board. All 14 gave the expected output and exit code, the same as the emulator. Then the 13
benchmarks ran in four sets: clang, ctk-c base, ctk-c+CSE and ctk-c+CSE+reassoc (Step 9). Every checksum equals the
host's.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** "On the board: run a few ctk-c WASI programs or the libc tests, and the 13 benchmarks
compiled by ctk-c (freestanding) with our RV32 backend. The checksums must equal clang's."
**Inferred user intent:** C programs on the real chip, and a board table next to R4's.
**Commit (code):** b97a8a5 — "p4 firmware: WASI preview1 host functions for ctk-c's commands …"

### What I did
- 04:47:27 `board-lock.sh status`: "free"; 04:47:37 `board-lock.sh acquire c3 1`: "acquired by c3".
- `bash $(echo ttmp/2026/12/05/CTK-007*/scripts)/72-r3-firmware.sh engines --flash` from this tree: rc 0, "Wrote
  815456 bytes (413582 compressed) at 0x00010000", "Hash of data verified." (app partition only; firmware
  v0.2.0-179-g4fb07b9-dirty).
- `p4.ts info`: up (psram_free 30657636).
- `21-board-wasi.ts --emu --out …`: "14/14 programs as expected on the board", each "emulator same". The slowest
  were printf.c (4840 ms run, 51065 bytes of output through `#O` lines) and math.c (1425 ms). Uploads took 1-15 s
  (images of 9-129 KB).
- `22-board-bench.ts --dir board1 --sets clang,ctkc0,ctkc1 --runs 3 --warmup 1`, then `--sets ctkc2`: rc 0 both,
  every row "= host".
- 04:57:01 `board-lock.sh release c3`: "released by c3"; `git status`: no results file of apps/wasm touched (the
  scripts write only where told).
- The results were copied to `various/c3-board/01-board-wasi-libc.json`,
  `02-board-bench-clang-ctkc0-ctkc1.json` and `03-board-bench-ctkc2.json`. `scripts/24-board-table.py` makes the
  table.

### Why
- runs 3 instead of 5: the lease rule (at most about 30 minutes). Every benchmark's spread is under 0.1% on this
  board (R3's runs), so the median of 3 is enough.

### What worked
- Everything. The board's cycle counts for clang's modules equal R4's last session to 0.1 Mcycles (sha256 335.6,
  fannkuch 489.5), so the numbers are comparable with R4's table.

| benchmark | native Mcyc | clang→ours | ctk-c | ctk-c+cse | ctk-c+cse+reassoc | ctk-c / clang | +cse | +reassoc |
|---|--:|--:|--:|--:|--:|--:|--:|--:|
| fib | 365.5 | 306.7 | 464.0 | 464.0 | 464.0 | 1.513 | 1.513 | 1.513 |
| sieve | 1538.9 | 1564.8 | 1612.9 | 1613.0 | 1612.9 | 1.031 | 1.031 | 1.031 |
| matmul | 317.2 | 315.1 | 337.9 | 337.9 | 343.3 | 1.072 | 1.072 | 1.090 |
| nbody | 350.3 | 360.3 | 354.4 | 354.0 | 354.1 | 0.984 | 0.982 | 0.983 |
| mandelbrot | 391.0 | 373.5 | 393.9 | 393.9 | 393.9 | 1.054 | 1.054 | 1.054 |
| fannkuch | 392.3 | 489.5 | 850.2 | 705.5 | 674.9 | 1.737 | 1.441 | 1.379 |
| sha256 | 355.0 | 335.6 | 483.8 | 439.2 | 378.8 | 1.441 | 1.309 | 1.129 |
| chacha20 | 357.3 | 441.6 | 408.7 | 395.5 | 389.4 | 0.925 | 0.895 | 0.882 |
| crc32 | 352.9 | 370.9 | 421.1 | 421.1 | 421.1 | 1.135 | 1.135 | 1.135 |
| quicksort | 360.0 | 450.4 | 590.4 | 555.9 | 534.5 | 1.311 | 1.234 | 1.187 |
| xorshift64 | 361.3 | 351.2 | 361.3 | 361.3 | 361.3 | 1.029 | 1.029 | 1.029 |
| jacobi2d | 363.5 | 366.8 | 394.5 | 394.5 | 380.2 | 1.076 | 1.076 | 1.037 |
| binary_trees | 365.4 | 705.8 | 900.9 | 897.7 | 901.5 | 1.276 | 1.272 | 1.277 |
| geomean over native | 1.00 | 1.089x | 1.283x | 1.246x | 1.221x | **1.178** | **1.144** | **1.121** |

### What didn't work
- N/A

### What I learned
- The model predicted the board well: ctk-c over clang is 1.181 on the model at n/8 and 1.178 on the board at the
  full n.
- ctk-c's modules beat clang's on chacha20 and nbody, both on the board and on the model.

### What was tricky to build
- `#O` lines: printf.c writes 51 KB. The firmware escapes every byte outside printable ASCII, and the host decodes
  the escapes; the output matches byte for byte.

### What warrants a second pair of eyes
- The native column is R3's run (`apps/wasm/bench/results/2026-12-06-picocalc-p4.json`), not remeasured.

### What should be done in the future
- A final session with the last passes (Step 11).

### Code review instructions
- `python3 scripts/24-board-table.py --native apps/wasm/bench/results/2026-12-06-picocalc-p4.json
  various/c3-board/02-*.json various/c3-board/03-*.json`

### Technical details
- Board: chip revision 103 (v1.3), 360.00 MHz measured on core 1; firmware built 04:48:01 from 4fb07b9 plus the
  uncommitted WASI section (committed as b97a8a5 unchanged).

## Step 9: Pass 2, constants outward (`reassoc` rules) and CSE of nested expressions: sha256 1.31 → 1.13

ctk-c computed `a[j + 1]` as `a + ((j + 1) << 2)`. Written as `(a + (j << 2)) + 4`, it shares the base `a + (j << 2)` with
`a[j]`, and the 4 moves into the access's offset. apps/wasm's checks then see one base for both accesses. sha256's
message schedule (`w[i - 15]`, `w[i - 2]`, `w[i - 16]`, `w[i - 7]`, `w[i]`) now uses one base, `w + (i << 2)`, with
constant offsets. That needed a second change to CSE: it works in rounds and also shares expressions nested in
larger ones.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** More of "CSE of address arithmetic".
**Inferred user intent:** As Step 7.
**Commit (code):** see Step 13.

### What I did
- `opt.ts`: a rule set `reassoc`, in the fixpoint after `peep`:
  - `x - c` → `x + (-c)`;
  - `(x + a) << k` → `(x << k) + (a << k)`;
  - `(x + a) * c` → `x * c + a * c`;
  - `x + (y + c)` and `(x + c) + y` → `(x + y) + c`.
  The existing `{load,store}-offset` peepholes then move a non-negative constant into the offset.
- `cse.ts`: occurrences include nested candidates. A round shares the expressions that occur more than once,
  largest first, and skips one whose occurrences lie inside an expression shared in the same round. Up to 8 rounds,
  until nothing changes.
- `PassOptions.reassoc`.

### Why
- apps/wasm's `splitAddress` (`opt/checks.ts`) splits an address into a base value and the constant of an `i32.add`
  chain on top of it. A constant inside a shift is invisible to it.

### What worked
- Model at n/8 with CSE in rounds plus reassoc, over clang: sha256 1.131 (1.311 with CSE alone), fannkuch 1.351,
  quicksort 1.241, chacha20 0.893, jacobi2d 1.033; geomean 1.1225 (base 1.1807). Board (Step 8, set ctkc2): sha256
  378.8 Mcycles against 439.2 with CSE alone and 335.6 for clang.
- apps/c `npm test`: 124/124 in both modes (with CSE and reassoc).

### What didn't work
- matmul got slightly worse (model 1.094 → 1.109, board 337.9 → 343.3 Mcycles). The constant base of `C[i][j]` (0x24400)
  moved into the access's offset. That is too large for an RV32 immediate, so the backend built it with `lui` +
  `addi` in every iteration. Step 10 fixes it.

### What I learned
- Shapes that are equal for the arithmetic are not equal for the engines: the check passes match on the shape.

### What was tricky to build
- CSE rounds: an expression inside a shared one occurs in the copy that becomes `local.tee` and in the later reads.
  Sharing both in one round would refer to detached nodes, so the inner one waits for the next round.

### What warrants a second pair of eyes
- `sub-const` excludes `c = -2^31`, whose negation does not fit (it is its own negation, so the rewrite would be
  exact, but the guard is simpler).

### What should be done in the future
- N/A

### Code review instructions
- `opt.ts` `reassocRules`; `cse.ts` `cseFunction`/`cseRound`.

### Technical details
- N/A

## Step 10: Pass 3, loop-invariant code motion (`licm.ts`): crc32 1.14 → 0.96, matmul 1.11 → 1.04

apps/wasm does not hoist anything out of loops. In matmul's inner loop, `i * 768` (an `addi` and a `mul`) and the
arrays' addresses (a `lui` and an `addi` each) were recomputed in every iteration, and crc32's table address 0x4400
the same way. The new pass works on loops innermost first. It regroups sums so that the invariant terms (including
an access offset above 2047) form one subtree. Then it hoists every maximal invariant pure subtree worth a register
into a fresh local, set just before the loop.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** "Candidates: … LICM".
**Inferred user intent:** As Step 7.
**Commit (code):** see Step 13.

### What I did
- `apps/c/src/licm.ts`:
  - Regroup: the flattened terms of a maximal `i32.add` keep their order, except the invariant ones, which move to
    the end. They read no local the loop writes, and cannot trap or have an effect, so where they are evaluated does
    not matter. A load/store offset above 2047 becomes one more invariant term (offset 0), and a small non-negative
    constant goes back into the offset.
  - Hoist: groups by `keyOf`. Worth a register: two or more ops, an op with two non-constant operands, or a
    constant outside an RV32 immediate.
  - The loop is rebuilt as `seq(local.set h… , loop(same body))`, and the occurrences become `local.get h`.
- `cse.ts`: `eraseOrphans` (a replaced tree's nodes that nothing uses any more are erased). LICM and CSE use it.
- `PassOptions.licm`; it runs before CSE.

### Why
- See the matmul and crc32 listings (`scripts/23-pc-profile.ts`, new): ctk-c's crc32 loop is 13 instructions a
  byte, against clang's 11.5. The difference is `lui t6,4; addi t6,t6,1024` for the table address, where clang keeps
  it in a register.

### What worked
- Model at n/8, over clang: crc32 0.964 (from 1.137), matmul 1.037 (1.109), jacobi2d 1.012 (1.033), chacha20 0.880;
  geomean 1.0996.
- apps/c `npm test`: 124/124 in both modes.

### What didn't work
- My first idea, folding the constant into the offset and relying on the backend, cannot work: the backend has no
  constant hoisting. A hoisted constant in a local stays in a register (the listings show it).

### What I learned
- apps/wasm's SSA keeps a local set to a constant before a loop in a register across the loop rather than
  rematerializing it in the loop.

### What was tricky to build
- Rebuilding a node whose replacement contains it: `replaceWith` swaps every use of the old node, including the one
  in its own replacement, which would make a cycle. The new loop reuses the old loop's children instead (as
  `combineStores` does with a `seq`).

### What warrants a second pair of eyes
- Unfolding an offset (`load offset=K (x)` → `load (x + K)`) differs from the original only when `x + K` wraps
  around 2^32. That is the same assumption as the existing offset-folding peephole: the address of an access to a C
  object does not wrap.

### What should be done in the future
- Register pressure: hoisting is not limited by count. The benchmarks' loops are small. A loop with many invariants
  could spill.

### Code review instructions
- `apps/c/src/licm.ts`.

### Technical details
- N/A

## Step 11: Pass 4, accumulator recursion elimination (`tre.ts`): fib 1.49 → 1.21, binary_trees 1.27 → 1.18

Clang (LLVM's TailRecursionElimination) turns `return fib(k - 1) + fib(k - 2)` into a loop around one call, with an
accumulator. ctk-c now does the same for any function without a frame, with one i32/i64 result, and with a return
whose tail is `X + self(args)`. Trailing constants are allowed, because ctk-c's peepholes write binary_trees'
`1 + check(l) + check(r)` as `(check(l) + check(r)) + 1`.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** A pass by expected gain (fib was the largest ratio left, 1.49).
**Inferred user intent:** As Step 7.
**Commit (code):** see Step 13.

### What I did
- `apps/c/src/tre.ts`:
  - Every `return v` becomes `return acc + v`.
  - Each site becomes `acc = acc + X; tmp_i = arg_i; param_i = tmp_i; br L`.
  - The root becomes `seq(acc = 0, loop L (old statements), unreachable)`.
  - Tail positions: a return's value, the last expression of a `seq` or typed `blk` in one, or the arms of a typed
    `if` in one.
- `PassOptions.tre`; it runs before LICM.
- A test program (scratch `tre1.c`: fib, a 64-bit `tri`, a pointer walk, an `ord` whose X has side effects through
  a global, and `cnt` with a trailing constant). It gives the same output at -O0 and -O1 on interp, native and
  rv32emu: "75025 500500 15 2026 2005 37".

### Why
- Exact: wrapping addition is associative, and the evaluation order is kept: X, then the arguments, then the
  callee's body.

### What worked
- Model at n/8, over clang: fib 1.210, binary_trees 1.178; geomean 1.0759.

### What didn't work
- The first version required the call to be the last operand. binary_trees' `check` did not match until trailing
  constants were allowed (a constant can be added before the call as well as after it).
- `tri(100000)` exhausted the interpreter's call stack at -O0 ("wasm trap: call stack exhausted") and finished at
  -O1: the documented effect ("a program that would exhaust the call stack may now finish").

### What I learned
- The rest of fib's gap: clang's version tests `k < 2` before the prologue, so a third of the calls return without
  saving registers. In ours the test sits at the loop header, after the prologue. Peeling the first iteration would
  give the backend that shape.

### What was tricky to build
- The new root cannot contain the old root (see Step 10); it reuses the old root's statements.

### What warrants a second pair of eyes
- A function that also returns from other places: every value return is wrapped, so a return inside a nested
  block adds the accumulator too.

### What should be done in the future
- Peel the first iteration (fib).

### Code review instructions
- `apps/c/src/tre.ts`.

### Technical details
- N/A

## Step 12: c-testsuite 00219 is a refusal, not a wrong answer (qualifiers in `_Generic`)

00219 printed "1" where C says "20": `_Generic(ptr, int *: 1, int * const: 2, default: 20)` with `ptr` declared
`const int * const`. ctk-c's types keep no qualifiers, so it matched `int *`. The brief: "until then, c-testsuite
00219 (currently a silently wrong answer) should become a refusal". Qualifiers in the types themselves would be the
real fix; there was no time for it. Instead `_Generic` became exact where it can be and a refusal elsewhere.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Make 00219 (and anything like it) a compile error rather than a wrong answer.
**Inferred user intent:** ctk-c never silently miscompiles.
**Commit (code):** see Step 13.

### What I did
- `sema.ts`:
  - `innerQuals(spec, decl)` (a qualifier below the top level, directly or through a typedef);
  - `topQualified(spec, decl)`;
  - `qualsKnown(expr)`: true for a variable declared without inner qualifiers (for an array, without element
    qualifiers either), a cast to such a type, or a string literal;
  - typedefs, variables and parameters record `innerQuals` (typedefs also `topQuals`) on their symbol (`tast.ts`).
- `_Generic`:
  - an association with a top-level qualifier is skipped (C11 with DR 481: the controlling expression is
    lvalue-converted, so it never matches);
  - a matching pointer association is refused if it or the controlling expression has (or may have) inner
    qualifiers;
  - a default chosen because nothing matches even with qualifiers ignored is exact.
- `__builtin_types_compatible_p` refuses a type name with inner qualifiers. GCC torture's
  `builtin-types-compatible-p` aborted before; now it is refused.

### Why
- A refusal is honest; a guessed selection is not.

### What worked
- 00219: "00219.c:46:20: error: _Generic on pointer types whose pointed-to qualifiers matter ('int *' against
  'int *'): ctk-c's types do not keep qualifiers below the top level, so it cannot tell 'const T *' from 'T *'".
- A scratch test (`gen1.c`) gives 1 for every exact case: `_Generic(a, int: 1, const int: 2)` with `const int a`,
  `const int` listed first, `char *`, `char buf[4]`, a top-qualified typedef, and
  `__builtin_types_compatible_p(int, const int)`. A `const char cb[2]` against `char *` is refused.
- apps/c's own uses (`math.h` `fpclassify`/`signbit`, `test/programs/misc.c` `TYPE_NAME` with `(char *)0`) are
  unaffected.

### What didn't work
- N/A

### What I learned
- 00219's first line (`_Generic(a, int: a_f, const int: b_f)` with `const int a`) was right before only by luck
  (`int` is listed first). It is now right by rule.

### What was tricky to build
- Soundness for the controlling expression: its inner qualifiers are lost once it is typed, so the selection is
  allowed only when they are known syntactically.

### What warrants a second pair of eyes
- `qualsKnown` returns false for member accesses, calls and dereferences, so `_Generic(s->p, char *: …)` is refused
  even when `p` is a plain `char *`.

### What should be done in the future
- Qualifiers in CType.

### Code review instructions
- `sema.ts` `innerQuals`, `topQualified`, `qualsKnown`, `case 'generic'`, `case 'typescompat'`.

### Technical details
- N/A

## Step 13: Board session 2, the gates with every pass, and the commit (84320e9)

All four passes and the 00219 refusal went through the gates in one run. The gate run had first started at about
05:27 and was stopped: tre.ts changed while it ran, and its children compile from the live sources. It was restarted
on the final code. While it ran, I flashed the firmware again and measured the final modules on the board. On the
board, ctk-c's modules now take 1.074 times clang's cycles (geomean over the 13; 1.178 before the passes). The model
says 1.076 (1.181 before).

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Correctness of each pass (apps/c's tests in both modes, c-testsuite, the checksums,
torture natively with at least 1455), and the board table.
**Inferred user intent:** Better modules, measured, without wrong code.
**Commit (code):** 84320e9 — "ctk-c: four passes for the engines (CSE, constants outward, LICM, accumulator
recursion); _Generic refuses what it cannot tell apart"

### What I did
- Gates (all passes, 00219 refusal):
  - apps/c `npm test`: 124/124 in both modes, rc 0;
  - `12-c-testsuite.ts --engines native,rv32emu --jobs 4`: native 217 and rv32emu 217, `{"pass":217,"compile
    error":3}` each (00207, 00213, 00219, all refusals);
  - `13-gcc-torture.ts --engines native --jobs 4`: "native: 1455 pass {"pass":1455,"compile error
    (unsupported)":172,"abort":4,"compile error (other)":11,…,"trap":1}". builtin-types-compatible-p moved from
    abort to a compile error.
- Board session 2:
  - 05:15:52 `status` "free", `acquire c3 1` "acquired by c3";
  - `72-r3-firmware.sh engines --flash`: rc 0, "Hash of data verified." (v0.2.0-180-gb97a8a5-dirty; the dirt is
    apps/c, the firmware sources are b97a8a5's);
  - `21-board-wasi.ts --emu`: 14/14, emulator same (the library compiled with all the passes);
  - `22-board-bench.ts --sets clang,ctkc3 --runs 5 --warmup 1`: rc 0, every row "= host";
  - 05:23:43 `release c3`. `git status`: nothing of apps/wasm's results touched.
- Results: `various/c3-board/04-board-wasi-libc-all-passes.json`, `05-board-bench-clang-ctkc-final.json`;
  `various/c3-model/04-ctkc-all-passes-div8.json`, `05-ctkc-cse-only-div8.json`.

### Why
- Measuring in one session on one firmware (clang's modules again next to ctk-c's) keeps the comparison clean.

### What worked
- Model at n/8 (`scripts/25-model-table.py`), cycles over clang, by configuration: base 1.1807, CSE alone 1.1384,
  +reassoc 1.1225, +LICM 1.0996, +TRE 1.0759.
- Board (`scripts/24-board-table.py`), Mcycles at the P4 n, median of 5:

| benchmark | native | clang→ours | ctk-c→ours | ctk-c / clang |
|---|--:|--:|--:|--:|
| fib | 365.5 | 306.6 | 372.4 | 1.214 |
| sieve | 1538.9 | 1566.6 | 1614.5 | 1.031 |
| matmul | 317.2 | 315.1 | 318.8 | 1.012 |
| nbody | 350.3 | 360.3 | 354.0 | 0.983 |
| mandelbrot | 391.0 | 373.5 | 393.9 | 1.054 |
| fannkuch | 392.3 | 489.6 | 675.1 | 1.379 |
| sha256 | 355.0 | 335.6 | 378.7 | 1.128 |
| chacha20 | 357.3 | 441.8 | 383.9 | 0.869 |
| crc32 | 352.9 | 371.0 | 357.0 | 0.962 |
| quicksort | 360.0 | 450.4 | 534.8 | 1.187 |
| xorshift64 | 361.3 | 351.3 | 361.3 | 1.029 |
| jacobi2d | 363.5 | 366.8 | 373.2 | 1.017 |
| binary_trees | 365.4 | 705.9 | 839.2 | 1.189 |
| geomean over native | 1.00 | 1.089x | 1.169x | **1.074** |

### What didn't work
- The first gate run (see above) had to be stopped: `TaskStop`, then `pgrep -af` showed nothing left over.

### What I learned
- ctk-c's modules beat clang's on chacha20, crc32 and nbody on the board.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- N/A

### What should be done in the future
- See Step 14.

### Code review instructions
- `git show 84320e9 --stat`.

### Technical details
- N/A

## Step 14: Pass 5, CSE of loads, with CSE walked in evaluation order (8725591): sha256 1.13 → 1.05

The rule "an occurrence in a statement that writes one of its locals is not used" was too coarse for loads. In
`v[j + 1] = v[j]` the store comes after the load, but it is in the same statement. CSE now walks each region in
evaluation order (operands first, left to right) and ends reuses exactly where something changes: a
`local.set`/`tee` ends those of expressions reading that local, and a store, call or `memory.copy/fill/grow` ends
those of every load. A load from a pure address is a candidate like arithmetic is.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** A further pass by expected gain.
**Inferred user intent:** As Step 7.
**Commit (code):** 8725591 — "ctk-c: CSE of loads (between stores and calls), with CSE walked in evaluation order;
README and tasks for C3"

### What I did
- `cse.ts`:
  - `cseRound` walks each region in evaluation order and kills as described;
  - a nested `blk`/`loop`/`if` arm is queued as a region of its own, and once passed it kills what it writes
    (`writesOf`, `killsMem`);
  - the memory writers are exactly wir.ts's STORES, `call`, `call_indirect` and `memory.copy/fill/grow`;
  - `PassOptions.loads`.
- Written in a scratch copy while the previous gate run was going (the gates compile from the live sources), and
  installed after it finished.
- Gates: apps/c 124/124 in both modes; c-testsuite native 217 and rv32emu 217; torture native 1455 (abort 4,
  trap 1, as before).
- README: four engines, the passes, the RV32 tables, the corpus counts, the known gaps. tasks.md: a C3 section.

### Why
- Exact: a reused load reads the same address as the first evaluation, which did not trap, with no write to memory
  in between. No alias analysis: every store kills every load.

### What worked
- Model at n/8, over clang: sha256 1.051 (1.131), binary_trees 1.095 (1.178), chacha20 0.871 (0.880); geomean
  1.0631.

### What didn't work
- quicksort's insertion sort was the reason I tried this, and it is unchanged. The second load of `v[j]` is in
  another region: the loop condition's `j >= lo && v[j] > x` puts it in an `if` arm, and the reuse would cross the
  back edge (clang gets it from loop rotation).

### What I learned
- Five images changed (binary_trees, chacha20, crc32, nbody, sha256); comparing the images with `cmp` against the
  previous set shows where a pass did anything before running the model.

### What was tricky to build
- A nested region inside an expression (a statement expression's `blk`) is walked later, but its effects must end
  reuses at the point where it runs; the walk kills at that point.

### What warrants a second pair of eyes
- `volatile` is not in CType, so two reads of a volatile object can become one. In wasm nothing outside the program
  can change memory between them (no devices, signals or shared memory here). The README says so under known gaps.

### What should be done in the future
- Reuse across a back edge (quicksort).

### Code review instructions
- `apps/c/src/cse.ts` `cseRound`.

### Technical details
- N/A

## Step 15: Peeling the first iteration of an accumulator loop: fib 1.21 → 1.07

From Step 11: clang tests fib's base case before its prologue, and ours tests it at the loop header after the
prologue. tre.ts now runs the first iteration as a copy before the loop, for bodies of up to 80 nodes. In the copy
the accumulator is 0, so a return returns its value unchanged, and a site leaves the copy's block into the loop.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** As Step 11.
**Inferred user intent:** As Step 7.
**Commit (code):** 8de96e5 — "ctk-c tre.ts: the first iteration of an accumulator loop runs as a copy before the loop
(fib's base case before any call)"

### What I did
- `tre.ts`:
  - the copy's labels are renumbered, and the loop's label maps to the new block's;
  - `return acc + v` becomes `return v`, and `acc = acc + x` becomes `acc = x`.
- The test program (Step 11): the same output at -O0 and -O1 on interp, native and rv32emu.

### Why
- With no call before it, the backend can return from the base case without saving registers.

### What worked
- Model at n/8, over clang: fib 1.066 (1.210), binary_trees 1.087 (1.095); the 13: geomean 1.0522 (1.0631), every
  checksum equal (`various/c3-model/07-ctkc-final-div8.json`).
- Gates: apps/c 124/124 in both modes; c-testsuite native 217 and rv32emu 217; torture native 1455 (abort 4, trap 1).

### What didn't work
- N/A

### What I learned
- N/A

### What was tricky to build
- Labels: the copy and the original are disjoint subtrees, so equal label ids would probably be fine, but
  renumbering removes the question.

### What warrants a second pair of eyes
- Code size: the copied body (fib's image 976 → 1056 bytes of code). Hence the 80-node limit.

### What should be done in the future
- N/A

### Code review instructions
- `apps/c/src/tre.ts`, the end of `treFunction`.

### Technical details
- N/A

## Step 16: GCC torture on rv32emu (two backend failures) and board session 3: 1.054 of clang on the board

The torture tests had not run on rv32emu. There, 1453 pass, two fewer than natively. Both extra failures are
exceptions inside apps/wasm's RV32 backend, and they happen with every ctk-c configuration, -O0 included. They are
reported, not fixed: the backend is not mine. Board session 3 measured the final modules (all six passes). The
geomean of ctk-c over clang on the board is 1.054, against 1.074 after the first four passes and 1.178 before C3.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Correctness on the RV32 engine, and the board table for the final state.
**Inferred user intent:** As Step 7.
**Commit (code):** 80a5618 — "CTK-008 C3: board session 3 (final modules: 1.054 of clang's cycles), GCC torture on
rv32emu (1453; two RV32 backend failures with a repro), README tables"

### What I did
- `13-gcc-torture.ts --engines rv32emu --jobs 4` (05:40:04-05:46:23): "rv32emu: 1453 pass
  {"pass":1453,"compile error (unsupported)":172,"wrong exit code":2,"abort":4,"compile error (other)":11,…,"trap":1}".
  The two new failures:
  - `20021120-1 wrong exit code: exit 1 …/apps/wasm/src/backend/common/regalloc.ts:670`;
  - `pr55875 wrong exit code: exit 1 …/apps/wasm/src/opt/checks.ts:210`.
- Reran both through `runRv32Emu` directly to get the messages:
  - 20021120-1: `Error: foo: no register left for a value that cannot be spilled (%3520)` at
    `Round.assignColors (regalloc.ts:670)`, from `emitModule (rv32/module.ts:156)`;
  - pr55875: `TypeError: Cannot read properties of undefined (reading 'erase')` at `versionOne (opt/checks.ts:210)`,
    `for (const v of hoisted) copy.values.get(v)!.erase();`, from `prepareRv32 (rv32/prepare.ts:69)`.
- `scripts/26-rv32-backend-failures.ts` compiles both at -O1, at -O1 with every C3 pass off, and at -O0. Each time
  the interpreter exits 0 and rv32emu throws as above (rc 1 while they do). This is the regression test for whoever
  fixes the backend.
- Board session 3:
  - 05:46:35 `status` "free" (the coordinator had held it from 05:37:15), `acquire c3 1` "acquired by c3";
  - `72-r3-firmware.sh engines --flash`: rc 0, "Wrote 815456 bytes … at 0x00010000", "Hash of data verified.";
  - `21-board-wasi.ts --emu`: "14/14 programs as expected on the board", each "emulator same";
  - `22-board-bench.ts --dir board3 --sets clang,ctkc4 --runs 5 --warmup 1`: rc 0, 26 rows "= host";
  - 05:53:10 `release c3` "released by c3"; `git status`: only my README and diary changes.
- Results: `various/c3-board/06-board-bench-clang-ctkc-loads-peel.json`, `07-board-wasi-libc-final.json`. README:
  the board table, the rv32emu torture row, the two backend failures.

### Why
- The last two passes were measured only on the model, and the model had matched the board before.

### What worked
- Board, ctk-c over clang: fib 1.132, sieve 1.031, matmul 1.012, nbody 0.983, mandelbrot 1.054, fannkuch 1.379,
  sha256 1.049, chacha20 0.860, crc32 0.962, quicksort 1.187, xorshift64 1.029, jacobi2d 1.017, binary_trees 1.092.
  Geomean 1.054 (model: 1.052). Over native: clang's modules 1.089x, ctk-c's 1.148x.

### What didn't work
- fib: the model said 1.066, the board says 1.132. Before the peeling they agreed (1.210 and 1.214). Not
  investigated. Both run the same fib(27|28) calls, 6 against 48 of them, so the size of n is not the reason.

### What I learned
- The torture run on rv32emu is the first time the RV32 backend sees 1600 small, unusual C programs; natively the
  same modules compile, so the failures are specific to the RV32 path (its register classes; checks versioning, which
  prepareRv32 runs).

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- pr55875: `versionOne` takes `L.values()` of the loop and expects `cloneLoop` to have copied each. A check that
  `cloneLoop` does not copy (a block outside its traversal?) breaks that. A guess, not verified.

### What should be done in the future
- The two backend fixes (tasks.md), by the RV32 backend's owner, with `scripts/26` as their test.

### Code review instructions
- `node --conditions=ctk-source --stack-size=4000 ttmp/…CTK-008…/scripts/26-rv32-backend-failures.ts`.

### Technical details
- N/A

## Step 17: Pass 6, strength reduction of addresses (sr.ts): quicksort 1.241 → 1.106, geomean 1.052 → 1.043

Quicksort spends 64% of its instructions in the partition. Its scans, `do i++; while (v[i] < pivot);`, are 7
instructions an iteration in ctk-c's code, against clang's pointer walk. sr.ts gives each address `X + (i << k)` of a
loop's induction variable a pointer that moves with i. The pointer starts before the outermost loop in which i has no
other write, so the swap reads the pointers too. The first version made sha256 12% slower. Restricting the pass to
loops whose condition does not read i fixed that, and only quicksort changes.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** One more pass by expected gain (quicksort was the second largest gap after fannkuch).
**Inferred user intent:** As Step 7.
**Commit (code):** 2f26564 — "ctk-c: strength reduction of addresses (sr.ts): an induction variable's X + (i << k)
becomes a walked pointer"

### What I did
- `sr.ts`, after licm.ts and before cse.ts (`PassOptions.sr`):
  - an induction variable is an i32 local written once in the loop, not in an inner loop, by `i = i + c`;
  - an address is `X + (i << k)`, with X invariant and k in 1..3;
  - the write becomes `i = i + c; p = p + (c << k)`;
  - each address becomes `local.get p`;
  - `p = X + (i << k)` is set before the scope, the outermost enclosing loop where that write is still the only one
    and X is still invariant. `srOnce` does one variable at a time and starts again on the new tree.
- Version 1 (scope = the loop) applied to 7 benchmarks. The model, against the previous images: quicksort 0.969,
  jacobi2d 0.983, matmul 0.994, fannkuch 1.002, chacha20 1.013, **sha256 1.116**. In sha256, `grep -c bgeu` on the
  profile (`scripts/23-pc-profile.ts`) of the hot function went from 0 to 14. apps/wasm's check passes had dropped
  every bounds check of `w[i - 2]` and the others by bounding i with `i < 64`; the pointers have no such range.
- Version 2: only induction variables the loop reads nowhere but in their write and in the addresses. Only quicksort
  changed: 0.989. The scans went from 7 to 6 instructions, but the pointers' setup ran once per partition round
  (652454 times, 4 instructions).
- Version 3, the scope: the setup moves out of the partition's loop, and the swap reads the pointers in place of
  `slli; add` twice. Model, quicksort: 0.891 of version 0, ctk-c over clang 1.106 (1.241).
- A version that also took the variable's writes in inner loops was wrong for speed, not for correctness:
  quicksort's outer loop got a second pointer equal to the first (both moved in the scan). The final rule (writes
  not in an inner loop, a scope for the setup) gives the intended tree: dbg print of `quicksort` above.
- Test: `apps/c/test/programs/passes.c` covers:
  - TRE with peeling: fib, tri, and tri64 with `+ n + 1` after the call;
  - SR: Hoare partition and sort, a scan read after its loop, a negative step over shorts, a step of 3 over doubles
    (k = 3, `p += 24`);
  - LICM and CSE: a stencil over a 2D array;
  - load CSE: a store between two loads of one address.
  Expected output from clang (`scripts/02-expected-from-clang.ts`). The dbg print shows SR applied in partition,
  find_last_below and skip.
- Gates (06:01:43-06:11:36):
  - apps/c `npm test`: 126/126 in both modes (124 plus passes.c);
  - c-testsuite: native 217, rv32emu 217;
  - torture: native 1455, rv32emu 1453 (the same two backend failures as Step 16).
- Model, all 13 (`various/c3-model/08-ctkc-final-sr-div8.json`): geomean 1.0428 (1.0522), every checksum equal.

### Why
- One add instead of a shift and an add per address per iteration, and in quicksort the swap's two address
  computations disappear.

### What worked
- The scope rule, and with it quicksort at 1.106.

### What didn't work
- SR in loops whose condition bounds the index (sha256, see above). Not in the final pass.
- fannkuch: its addresses are `i << 2` with the array's address in the offset (1064, an immediate), so there is no
  `X +` to match, and its condition `i < j` reads both indexes anyway.

### What I learned
- A wasm producer has to keep the backend's analyses in mind: a rewrite that is cheaper in isolation can cost the
  bounds-check elimination more than it saves.

### What was tricky to build
- The order of rewrites. The occurrences are replaced first, then the write, then the scope loop is rebuilt around
  its old body, all inside one `srOnce`, which then returns. Every loop node the next round sees comes from a fresh
  `loopsOf`.

### What warrants a second pair of eyes
- The invariant argument for the scope: every write of i in the scope is the one rewritten write, and p's update
  follows it at once. Within the scope, then, p = X + (i << k) except between those two statements, where nothing
  can run.

### What should be done in the future
- In the backend: the check bound of a fixed offset (`s10 - 1060`) is loop-invariant, and the host address of a load
  could be reused by the store that follows. That is the rest of fannkuch.

### Code review instructions
- `apps/c/src/sr.ts`; `apps/c/test/programs/passes.c`.

### Technical details
- N/A

## Step 18: Board session 4: quicksort with SR on the board, 1.187 → 1.072; the board geomean 1.046

SR changed only quicksort's module (Step 17's image comparison). A short session measured it next to clang's, with
fib again as a reference. The library is compiled with SR too, so the 14 library programs ran again.

### Evidence and commits
- 06:13:33 `status` "free"; 06:13:37 `acquire c3 1` "acquired by c3".
- `72-r3-firmware.sh engines --flash`: rc 0, "Wrote 815456 bytes … at 0x00010000", "Hash of data verified.".
- `21-board-wasi.ts --emu`: "14/14 programs as expected on the board".
- `22-board-bench.ts --dir board4 --sets clang,ctkc5 --only quicksort,fib --runs 5 --warmup 1`: rc 0. Results:
  - quicksort: clang 450.36, ctk-c 482.69 Mcycles (1.072; 1.187 in session 3);
  - fib: clang 306.62, ctk-c 347.33 (1.133, as in session 3: 1.132);
  - every row "= host".
- 06:16:27 `release c3` "released by c3"; `git status`: only my files.
- `various/c3-board/08-board-bench-quicksort-fib-sr.json`, `09-board-wasi-libc-sr.json`. README board table:
  quicksort 1.072. Geomean over clang 1.046 (session 3's other 12 rows, byte-identical images); over native 1.139x,
  against clang's 1.089x.
- Commit: see Step 19.

### Noteworthy decisions or failures
- The model said 1.106 for quicksort and the board says 1.072; the board gains more than the model predicts here.
  For fib after the peeling it was the other way round.

### Remaining requirements and next action
- The closing step.

## Step 19: Where C3 stands

C3 is done as far as the brief goes. ctk-c's modules, through our RV32 backend, take 1.046 times the cycles of
clang -O2's modules on the ESP32-P4 (geomean of the 13; 1.178 before C3), and 1.043 on the cycle model. Every
checksum is right on every engine and on the board. The remaining gaps are mostly in the backend.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Hand-off: what works, what fails, what remains.
**Inferred user intent:** A clear morning picture.
**Commit (code):** see the commit after this step ("CTK-008 C3: board session 4 …").

### What I did
- Commits on ctk-008/c (none pushed):
  - c6cac21 merge of ctk-007/rv32-r4;
  - 003ee4b rv32emu engine;
  - b97a8a5 firmware WASI;
  - 4fb07b9 doc fixes;
  - 84320e9 CSE, reassoc, LICM, TRE, the _Generic refusal;
  - 8725591 load CSE and the README/tasks for C3;
  - 8de96e5 peeling;
  - 80a5618 board session 3 and torture on rv32emu;
  - 2f26564 SR;
  - then this step's commit.
- Board sessions: 1 (04:47-04:57), 2 (05:15-05:23), 3 (05:46-05:53), 4 (06:13-06:16). Each flashed the engines
  firmware app-only and released the lease. No wedge, no partition or bootloader write.

### Why
- N/A

### What worked
- C on RV32: the 14 library programs on the board, the 13 benchmarks with the host's checksums, c-testsuite 217/220
  on rv32emu, GCC torture 1453 on rv32emu (1455 natively).
- Passes, cycles over clang on the model (cumulative): CSE 1.138, constants outward 1.123, LICM 1.100, TRE 1.076,
  load CSE 1.063, peeling 1.052, SR 1.043. Each was gated: apps/c tests in both modes, c-testsuite, checksums,
  torture natively at 1455.

### What didn't work
- Two torture tests make the RV32 backend throw (Step 16, `scripts/26`).
- fib's peeling gains less on the board than on the model (Step 16).

### What I learned
- The cycle model predicts the board's geomean within 0.3% for each configuration measured on both. Per benchmark it
  is within about 5%, except fib after the peeling.

### What was tricky to build
- N/A (see Steps 7, 11, 14 and 17).

### What warrants a second pair of eyes
- sr.ts's invariant and its restriction (Step 17). load CSE and `volatile` (Step 14).

### What should be done in the future
- In order of expected gain:
  - fannkuch 1.38: backend, the check bound and the host address computed again per access (Step 17);
  - fib 1.13 on the board: why the peeling gains less there than on the model;
  - binary_trees 1.09: malloc and the call path;
  - quicksort's insertion sort: load reuse across the back edge;
  - the two backend failures;
  - qualifiers in CType.

### Code review instructions
- `git log --oneline c6cac21^..HEAD`; apps/c/README.md, "On RV32, against clang (C3)"; tasks.md, section C3.

### Technical details
- N/A

## Step 20: Static data smallest first: binary_trees 1.087 → 1.004 of clang (model), 1.092 → 1.007 (board)

With time left after Step 19, I compared the profiles of binary_trees. The largest gap was in `bottom_up`, not in
`check`. ctk-c laid out `static size_t arena_top` after `static uint8_t arena[8 MB]` (declaration order), at
0x800000 + 1024. So each allocation's load and store of `arena_top` was `lui t6,0x800; add t6,s11; lw/sw`; clang's
module has it at 1024, `lw a2,1024(s11)`. That is 4 instructions per node, 9.9 million nodes at n/8. Static data is
now placed smallest first.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** As Step 17.
**Inferred user intent:** As Step 7.
**Commit (code):** 95238ce — "ctk-c: static data smallest first, so scalars get addresses that fit an RV32 immediate
(binary_trees at parity with clang)"

### What I did
- `scripts/23-pc-profile.ts` on both images of binary_trees:
  - clang's f1 (bottom_up) 355.8 M instructions, ctk-c's f0 418.4 M;
  - check 172.5 M against 185.5 M.
  The hot code is above (`lui t6,0x800` twice per call in ctk-c's).
- `codegen.ts`: strings and globals go into one list, stably sorted by size, then placed. Among equal sizes the old
  order stays: strings, initialized globals, zero-initialized ones. The undefined-reference errors come in the old
  order. No test depends on an address (`grep` of the tests for 1024, DATA_BASE, dataEnd: nothing).
- README (memory layout, the model table's last column) and the design doc's memory paragraph updated.
- Gates (06:20:39-06:30:33):
  - apps/c `npm test`: 126/126 in both modes;
  - c-testsuite: native 217, rv32emu 217;
  - torture: native 1455, rv32emu 1453 (the same two backend failures).
- Model, the 13 (`various/c3-model/09-ctkc-final-layout-div8.json`): binary_trees 1.004 (1.087), crc32 0.965
  (0.964), the others byte-identical images; geomean 1.0365.

### Why
- On RV32 an absolute address below 2048 is one immediate. The window from 1024 to 2047 is best spent on scalars.

### What worked
- See the numbers above, and the board in Step 21.

### What didn't work
- N/A

### What I learned
- The producer's data layout matters to this backend as much as a pass: one global in the wrong place cost
  binary_trees 8%.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- Programs that compare the addresses of distinct objects (undefined in C) can now behave differently than before.

### What should be done in the future
- N/A

### Code review instructions
- `apps/c/src/codegen.ts`, "static data".

### Technical details
- N/A

## Step 21: Board session 5, and where C3 stands now (supersedes Step 19's figures)

### Evidence and commits
- Board session 5:
  - 06:31:47 `status` "free", `acquire c3 1` "acquired by c3";
  - `72-r3-firmware.sh engines --flash`: rc 0, "Hash of data verified.";
  - `21-board-wasi.ts --emu`: "14/14 programs as expected on the board";
  - `22-board-bench.ts --dir board5 --sets clang,ctkc6 --only binary_trees,crc32 --runs 5 --warmup 1`: rc 0.
    binary_trees: clang 705.92, ctk-c 711.15 Mcycles (1.007). crc32: 370.96 against 357.04 (0.962). Every row
    "= host";
  - 06:34:45 `release c3` "released by c3".
- `various/c3-board/10-board-bench-binary-trees-crc32-layout.json`, `11-board-wasi-libc-layout.json`.
- Final figures, ctk-c over clang -O2, both through our RV32 backend:
  - board: 1.040 (sessions 3-5; 1.178 before C3), 1.132x of native against clang's 1.089x;
  - model: 1.037 (1.181).
  - Per benchmark on the board: fib 1.132, sieve 1.031, matmul 1.012, nbody 0.983, mandelbrot 1.054, fannkuch
    1.379, sha256 1.049, chacha20 0.860, crc32 0.962, quicksort 1.072, xorshift64 1.029, jacobi2d 1.017,
    binary_trees 1.007.
- Commit: the one that adds this step ("ctk-c: static data smallest first …").

### Noteworthy decisions or failures
- Step 19's list of what remains still holds, except binary_trees, which is now at parity.

### Remaining requirements and next action
- Done for C3. Remaining work, by expected gain:
  - fannkuch: backend;
  - fib on the board;
  - quicksort's insertion sort;
  - the two RV32 backend failures;
  - qualifiers in CType.

## Step 22: TRE computes the new arguments first: fib 1.066 → 0.971 of clang (model), 1.132 → 0.970 (board)

This explains Step 16's fib puzzle. The profiles of both fib images show where the difference is. clang's module
tests `k < 2` before the prologue (`c.li a1,0; c.li a2,2; bltu a0,a2` at the entry), because the backend's
shrink-wrapping (`rv32/emit.ts`) runs the blocks before the first block that needs the frame without one. Ours saved
five registers on every call, leaves included: its entry block did `mv s0,a0`, since k was live across the call
`fib(k - 1)` (the site computed `k - 2` after that call). tre.ts now computes the new arguments before the other
terms when they only compute on locals that the other terms do not write. Then k dies before the call, the entry
uses no callee-saved register, and the base case returns without a frame.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** As Step 17.
**Inferred user intent:** As Step 7.
**Commit (code):** the one that adds this step ("ctk-c tre.ts: the new arguments before the other terms …").

### What I did
- `tre.ts`: `early = args.every(pure) && no other term writes a local the arguments read`, where pure means OPS
  over locals and constants (no memory, no trap, no effect). When early holds, `tmp_i = args` comes before
  `acc = acc + X`.
- Profile: the entry is now `c.li a1,2; bltu a0,a1` and then the prologue. Instructions 36.50 M against clang's 38.58 M.
- Model (fib only changed, `cmp`): fib 0.971 of clang (1.066).
- Gates (06:37:11-06:47:08):
  - apps/c `npm test`: 126/126 in both modes;
  - c-testsuite: native 217, rv32emu 217;
  - torture: native 1455, rv32emu 1453 (the two backend failures).
- Board session 6 (fib only; the library's code is unchanged by this, and the gates ran its tests):
  - 06:37:16 `status` "free", 06:37:20 `acquire c3 1`;
  - flash rc 0, "Hash of data verified.";
  - `22-board-bench.ts --dir board6 --sets clang,ctkc7 --only fib --runs 5 --warmup 1`: rc 0. clang 306.71,
    ctk-c 297.60 Mcycles (0.970), "= host";
  - 06:38:13 `release c3`.
- Full model, the 13 (`various/c3-model/10-ctkc-final-tre-args-div8.json`): geomean 1.0292.
  `various/c3-board/12-board-bench-fib-tre-args.json`. README: TRE paragraph, both tables.

### Why
- Exact: the moved arguments read only locals, which X cannot change (X has no local.set/tee of them; a call cannot
  write the caller's locals), and they cannot trap, so evaluating them earlier gives the same values and the same
  behaviour.

### What worked
- The model and the board agree again on fib (0.971 and 0.970).

### What didn't work
- N/A

### What I learned
- Step 16's discrepancy: the model charged our prologue's stores and loads less than the board does. With the
  frame gone from the leaves, the difference went away.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- The condition for moving the arguments: `pure` arguments and no write by X of a local they read.

### What should be done in the future
- N/A

### Code review instructions
- `apps/c/src/tre.ts`, the site rewrite (`early`).

### Technical details
- N/A

## Step 23: Final standing (supersedes Steps 19 and 21)

### Evidence and commits
- ctk-c over clang -O2, both through our RV32 backend:
  - board: **1.027** (geomean of the 13, sessions 3-6; 1.178 before C3), 1.119x of native against clang's 1.089x;
  - model: **1.029** (1.181 before C3).
- On the board ctk-c's module is faster for fib (0.970), chacha20 (0.860), crc32 (0.962) and nbody (0.983).
  Largest gaps: fannkuch 1.379 (backend), quicksort 1.072, mandelbrot 1.054, sha256 1.049.
- Every checksum equals the host's on the board and clang's on the model. The 14 library programs ran on the board
  in sessions 1-5.

### Noteworthy decisions or failures
- N/A

### Remaining requirements and next action
- What remains is listed in Step 19 and in tasks.md, except fib and binary_trees, now at or below parity.
