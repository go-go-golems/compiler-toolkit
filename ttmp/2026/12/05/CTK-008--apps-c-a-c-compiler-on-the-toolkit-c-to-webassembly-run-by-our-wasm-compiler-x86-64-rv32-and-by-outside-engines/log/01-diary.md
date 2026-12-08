---
Title: Diary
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
LastUpdated: 2026-12-05T23:35:36.565659161-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## Step 1: The request, the design decisions, and the first agent

The user asked for a C compiler on the toolkit as a stretch goal, to work on overnight. I decided that it compiles C to
a WebAssembly module, because everything downstream of a wasm module already exists in this repository:
- the decoder and validator, which check our output;
- the reference interpreter;
- the x86-64 backend with its native runtime;
- the RV32 legalization and, soon, the RV32 backend.

Outside engines (wazero, WAMR, wasm3) can also run a module, as independent checks. The ticket is CTK-008 and the
branch `ctk-008/c`, made from `ctk-006/wasm` at e0413be, the head of PR #5.

### Prompt Context
**User prompt (verbatim):** "oince all  of this is done, implement a C compiler to the best of your abilitiesm as a separate branch.ticket/etc... stretch goal"
and then: "ik'm going to sleep and was looking for something for you to do wuntil tomorrow  moniing, so do a good job"
**Assistant interpretation:** After the open work is settled, build as complete a C compiler as possible on the
toolkit, on its own branch and ticket, overnight.
**Inferred user intent:** A real compiler for a real language, built on the toolkit, ready to review in the morning.
**Commit (code):** N/A (ticket scaffolding)

### What I did
- Read how apps/wasm compiles. `compileWasm` decodes, validates and translates a `WasmModule`, then selects and
  emits. The layout and the emitter need the module's structure, so the natural interface for a new front end is a
  wasm module.
- The 13 benchmarks are freestanding C (`bench.h` defines its own types, `memcpy` and `memset`; no libc). They are
  the first real programs for the compiler, with checksums known from native builds.
- Cloned c-testsuite (220 single-file programs with expected output, MIT for the harness, per-test licences in
  `tests/LICENSE`) into `~/code/wesen/go-go-golems/compiler-toolkit-wt/_third_party/c-testsuite` (5c72756), outside
  the repository, as untrusted input to parse only.

### Why
- C to wasm, rather than C to the SSA IR directly:
  - every stage downstream exists and is tested by the spec suite;
  - the output can be checked by the validator and by three independent engines;
  - the ILP32 model of wasm32 is also RV32's.
- Structured C control flow maps to wasm's `block`/`loop`/`br`/`br_table`. Only `goto` needs a general scheme.

### What worked
- N/A

### What didn't work
- N/A

### What I learned
- N/A

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- The ABI and memory layout follow clang's wasm32 conventions, so clang can serve as a differential oracle on the same
  sources.

### What should be done in the future
- Phase C1: front end and code generation, with the benchmarks running. C2: libc, WASI and conformance (c-testsuite).
  C3: optimization, measurements, RV32.

### Code review instructions
- N/A

### Technical details
- N/A

## Step 2: C1 verified, with a differential program of my own; phase 3 merged in; corpora for C2

The C1 agent finished (diary 02, Steps 1–6). ctk-c compiles freestanding C11 to wasm32. All 13 benchmarks compile
unchanged and give clang's checksums, in the interpreter and natively. 217 of the 220 c-testsuite programs compile
with a header shim. I checked it with a program of my own, merged `ctk-006/wasm` (phase 3 and the ETXTBSY fix) into
`ctk-008/c`, and fetched a second corpus for C2.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Verify each phase before starting the next.
**Inferred user intent:** A C compiler that is correct, not only one that compiles.
**Commit (code):** merge of `ctk-006/wasm` (this step's commit, after b2c7cb1)

### What I did
- `ctk-008/c` at b2c7cb1: 6 commits, 81 files. Outside `apps/c` and the ticket: the root README row, the `exports`
  field in `apps/wasm/package.json`, the new `apps/wasm/src/index.ts`, and the lock.
- `npm ci`, then root `npm test`: c 52/52 in both modes, and every other workspace green.
- **Adversarial program.** I wrote my own program
  (`/tmp/claude-1000/s/143966256292/scratchpad/ctest/adversarial.c`, not committed) and ran it through
  `01-diff-clang.ts` in its three modes (structured, `--goto-all`, `-O0`): "1/1 programs behave the same" each time,
  exit 3 and 424 bytes of output. I checked every printed value by hand. It covers:
  - integer promotions, signed `char`, and the usual arithmetic conversions (`-1 < 0u`, `(long long)-1 < 0u`);
  - shifts, and division and remainder of negatives;
  - bitfields (signed overflow to −4, unsigned wrap, `int : 0`, sizeof 8, offsetof 4);
  - struct return and copy, struct layout (sizeof 32, offset 24);
  - union punning (−1.5f = 0xBFC00000);
  - switch with fallthrough and a default in the middle;
  - `goto` into a loop body;
  - varargs mixing int, double and long long;
  - a static function-pointer table, designated array initializers, a static pointer to an element, static locals;
  - pointer arithmetic, 2-D arrays and pointers to arrays, compound literals, string concatenation;
  - the comma operator, short circuits, `?:` typing (`1 ? -1 : 0u` = 4294967295);
  - `_Generic`;
  - float conversions, NaN comparisons, −0.0;
  - the preprocessor (`#`, `##`, argument counting with `__VA_ARGS__`).
  
  One line, `us * us`, overflows `int`, which is undefined behaviour; both compilers wrap there.
- Merge of `ctk-006/wasm` at e785189: no conflicts. After it, `npm ci` and `npm test` were green. Then:
  - `03-bench-checksums.ts --div 10`: "all checksums equal clang's";
  - `05-bench-native.ts`: "all native checksums equal clang's";
  - the instruction counts now include phase 3's unrolling (for example sha256 696/1021, chacha20 719/552,
    jacobi2d 414/321).
- Corpora for C2, outside the repository:
  - `_third_party/c-testsuite` (5c72756), from Step 1;
  - `_third_party/gcc-torture`, a sparse clone of gcc-mirror/gcc (fe2538e) with only
    `gcc/testsuite/gcc.c-torture/execute`: 1701 `.c` files, 8.0 MB.
  
  Both are untrusted input. They are compiled by ctk-c and run in the wasm sandbox, never executed from their
  directories.

### Why
- The agent's tests are its own; an independent program checks the claim "the same as clang".

### What worked
- Everything above.

### What didn't work
- N/A

### What I learned
- N/A

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- ABI differences from clang that matter only for linking with clang objects: `long double` is 64 bits, and a struct
  holding one scalar is passed by pointer.
- `volatile` is not tracked, and the word-merging peephole could merge byte accesses to a volatile object.

### What should be done in the future
- C2: libc compiled by ctk-c, multi-file input, WASI, and the c-testsuite and gcc torture runs on the interpreter,
  natively and on wazero.

### Code review instructions
- `git -C …/compiler-toolkit-wt/c log --oneline b579168..HEAD`.

### Technical details
- N/A

## Step 3: C2 verified: the libc against glibc with a stress program of my own, both corpora reproduced, the shared regalloc fix checked on x86-64

The C2 agent finished (diary 03, Steps 1–10, 17 commits up to b260a28). ctk-c now has:
- its own C library, about 3,600 lines of C11 that ctk-c compiles itself;
- programs made of several files;
- WASI commands on three engines.

Its results: c-testsuite 216/217/217 of 220 (interpreter, native, wazero), and 1,455 GCC torture tests passing of 1,461 that compile. I verified all of it and wrote a libc stress program of my own.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Verify C2 before building on it.
**Inferred user intent:** A C compiler with a library that behaves like a real one.
**Commit (code):** N/A (verification); the stress program is committed as `various/libc-stress.c`.

### What I did
- **Tests:** `npm ci`, then root `npm test`: every suite 0 failures (apps/c 109 in both modes).
- **The shared fix** in `apps/wasm/src/backend/common/regalloc.ts` (8f0b862, the register allocator ran out of registers
  on a jump passing many spilled values):
  - `spec:native` and `spec:native -- --checked`: v1 18830 and v2 27343 passed, 0 failed;
  - `node apps/wasm/bench/build.ts`, `npm run bench:build -w apps/wasm`, then CTK-006 `06-quick-checksums.sh`: 13/13
    ok in both builds.
- **c-testsuite** (`scripts/12-c-testsuite.ts --engines native,wazero --jobs 4`): native 217, wazero 217. The same
  three failures as C2 reported: 00207 (VLA, refused), 00213 (label in a statement expression, refused), 00219
  (`_Generic` and qualifiers, wrong output).
- **GCC torture** (`scripts/13-gcc-torture.ts --engines native --jobs 4`): 1701 tests, 57 not for this target, 1461
  compiled, 1455 pass; 172 refused as unsupported, 10 other compile errors, 1 GCC-only. The failures are the same six:
  20021127-1, bitfld-3, builtin-types-compatible-p, pr32244-1 and pr34971 abort; pr67037 traps with "indirect call type
  mismatch".
- **My stress program** `various/libc-stress.c`, compiled with gcc -O1 and glibc, and with ctk-c on its three engines.
  It covers:
  - printf: 22 doubles × 12 formats (`%g %e %.17g %f %.3f %10.4e %-12.5g %+.0f %#g %a %.0e %G`), including
    subnormals, DBL_MAX, 999.5 and 1e21, plus inf and nan; integer flags and length modifiers, `PRId64`, and
    snprintf truncation;
  - 20,000 strtod round trips of random bit patterns through `%.17g`, and strtod edge cases (hex, underflow,
    trailing junk, the 2.2250738585072011e-308 case);
  - strtol/strtoul/strtoll and sscanf;
  - qsort and bsearch on 1000 ints;
  - 200,000 random malloc/calloc/realloc/free operations, up to 70 KB each, checking every byte;
  - strtok, strstr and ctype;
  - sqrt, exp, log, pow, `sin(1e6)` and atan2 to 17 digits;
  - stderr, exit status 7 and atexit.
  
  Result: interpreter, native and wazero are byte-identical to each other. Against glibc, stdout differs in one
  field only, `sizeof(long double)`: 8 on wasm32 against 16 on x86-64, which is the ABI choice. stderr and the exit
  code are equal.

### Why
- C2's own tests have their expected outputs from gcc + glibc, but the cases were chosen by the same agent that
  wrote the library.

### What worked
- Everything above. 0 strtod round-trip failures, `malloc corrupt=0`.

### What didn't work
- **My first validation script** (background task b2o4moh8r) set `T=ttmp/…/CTK-008*/scripts` and ran
  `$(ls $T/12-c-testsuite.ts)`. zsh does not glob inside a parameter expansion, so it failed with "ls: cannot access
  'ttmp/2026/12/05/CTK-008*/scripts/12-c-testsuite.ts': No such file or directory", then "node: bad option:
  --engines". I reran with `T=$(echo …)`.
- **The quick checksums** reported 0/13 at first because this worktree had no `bench/out`
  (`apps/wasm/bench/out/bench-native: No such file or directory`). `bench:build` needs `bench/build.ts` first, which
  failed with "ENOENT … scandir …/apps/wasm/bench/out". After `node apps/wasm/bench/build.ts`: 13/13.
- **wazero** first printed `argc=2` where the others printed 3. That was my mistake: `wazero-run` takes ARGV0
  explicitly (`wazero-run MODULE.wasm ARGV0 [ARG…]`), and I passed only `a b`. With `libc-stress a b` it is identical.

### What I learned
- zsh again: globs in parameters do not expand. Use `$(echo glob)` or arrays.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- `sizeof(long double) == 8` is an ABI difference from clang's wasm32 (16). It matters only when linking with
  clang-compiled objects.
- 00219 is a wrong output, not a refusal: `_Generic` without qualifiers picks the wrong branch silently. A refusal
  would be safer until qualifiers are in the types.

### What should be done in the future
- C3: the RV32 path (R4's backend, on the emulator and the board); module quality against clang through our backends;
  qualifiers in types; VLAs.

### Code review instructions
- `git log --oneline e1eb711..b260a28`; the README's C2 section; diary 03.

### Technical details
- Scratch outputs (not committed): `/tmp/claude-1000/s/143966256292/scratchpad/{ct,gt}.json`.

## Step 4: C3 verified; two backend crashes and a chacha20 regression from C2's allocator fix found along the way

The C3 agent finished (diary 04, Steps 1–23, up to 376ac3e). Its work:
- merged the RV32 backend (`ctk-007/rv32-r4`);
- added a fourth engine, `rv32emu`, plus WASI host functions in the firmware;
- added nine optimizations to ctk-c.

On the board, ctk-c's modules went from 1.178× to 1.027× the cycles of clang -O2's, through the same RV32 backend. I
reran its tests and c-testsuite on `rv32emu`, and reproduced the two backend crashes it reported. While comparing its
board table with R4's, I found a regression caused by C2's register-allocator fix.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Verify C3 and chase what it found.
**Inferred user intent:** A correct C compiler and correct backends.
**Commit (code):** N/A (verification)

### What I did
- `npm test`: 11 suites, 0 failures.
- `scripts/12-c-testsuite.ts --engines rv32emu --jobs 4`: "rv32emu: 217 pass {"pass":217,"compile error":3}".
  The three failures are compile errors: 00207 (VLA), 00213 (label in a statement expression) and 00219, which is
  now refused instead of giving a wrong answer.
- `scripts/26-rv32-backend-failures.ts` reproduces both crashes, at every ctk-c configuration:
  - 20021120-1: "foo: no register left for a value that cannot be spilled";
  - pr55875: "Cannot read properties of undefined (reading 'erase')".
- **Which backends crash.** I compiled the two modules with ctk-c and wrote CTK-006 `scripts/22-compile-wasm-files.ts`
  (x64, x64 checked, RV32):

  | tree | 20021120-1 | pr55875 |
  |---|---|---|
  | `ctk-006/wasm` (PR #5) | x64 and x64 checked throw | ok |
  | `ctk-008/c` (with 8f0b862) | x64 ok; x64 checked and RV32 throw | x64 ok; RV32 throws |
  | `ctk-007/rv32-r5` | x64, x64 checked and RV32 throw | x64 ok; RV32 throws |

  So the allocator crash is in PR #5 as well. A fixer agent works on `ctk-006/fix-backend-crashes`, then
  `ctk-007/fix-backend-crashes` (CTK-006 `log/10-diary-backend-crash-fixes.md`).
- **The regression.** C3's board "clang→ours" column (its diary, about line 851) runs the same clang modules
  through the same R4 backend as R4's table, plus 8f0b862. 11 of 13 are identical, but chacha20 takes 441.8 Mcycles
  against R4's 362.7 (+22 %), and nbody 360.3 against 357.4. I told the fixer to restore those baselines on both targets,
  and told the C3 report writer to state the caveat.

### Why
- C3's results rest on the RV32 backend, and its two crashes are backend bugs.

### What worked
- C3's own numbers reproduce. The comparison of the two tables found the regression without a board run.

### What didn't work
- N/A

### What I learned
- A fix that changes the allocator's spill decisions needs a performance gate, not only correctness gates. 8f0b862
  passed every correctness gate.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- C3's ctk-c/clang ratio for chacha20 (0.860) is measured against a regressed clang baseline, and so are the
  clang→ours ×native figures.

### What should be done in the future
- After the fixer: rerun C3's board table at the fixed backend.

### Code review instructions
- `git log --oneline 088134c..376ac3e`; diary 04; `apps/c/README.md` "On RV32, against clang (C3)".

### Technical details
- The crashing modules (not committed; they are compiled GCC tests):
  `/tmp/claude-1000/s/143966256292/scratchpad/bugs/{20021120-1,pr55875}.wasm`.

## Step 5: The backend fixes merged; this branch now runs on R5's RV32 backend

The branch now has the backend from PR #6: R5's RV32 backend plus the allocator and RV32 fixes for ctk-c's modules. It is
fast-forwarded to the fixer's scratch branch `ctk-008/c-backend-fixes` (ed453bf), which merged `ctk-007/fix-backend-crashes` into
4ee1652 and took the fixer's `regalloc.ts` in place of C2's 8f0b862. So the chacha20 regression found in Step 4 is gone, and the
merge that failed in Step 4 now passes every gate.

### Evidence and commits
- **The gates, from my own run on ed453bf:**
  - apps/c `npm test`: 126/126 in both modes, 0 skipped;
  - `12-c-testsuite.ts --engines native,rv32emu`: 217 on each; 3 compile errors each (00207, 00213, 00219), which ctk-c refuses;
  - `13-gcc-torture.ts --engines native --jobs 4`: 1460 compiled, 1455 pass; 4 aborts (20021127-1, bitfld-3, pr32244-1, pr34971)
    and 1 trap (pr67037), the same six programs as before (the README explains them).
- **The corpus:** all 3,370 ctk-c modules compile on x86-64 (both builds) and RV32. The evidence is in CTK-006 diary Step 11.

### Noteworthy decisions or failures
- N/A

### Remaining requirements and next action
- PR #7: update its description and mark it ready for review.
- Rerun the P4 table of ctk-c's modules against clang's on R5. C3's table was measured on R4 with 8f0b862.
- C4, native mode, after that.

## Step 6: PR #7's three review comments: if-select, bit-field stores, packed bit-fields across a unit

The review (Codex, on PR #7) found three wrong-code bugs, and each was real: I reproduced all three before fixing them.
An `if` turned into a `select` evaluated the arms before the condition; a bit-field store read its storage unit before
evaluating the value; a packed bit-field that crosses a boundary of its type lost its high bits. All three are fixed.
For the third I first refused such fields, which cost four GCC torture tests that passed before; they are now laid out
as GCC lays them out, and torture is back at 1455.

### Prompt Context
**User prompt (verbatim):** "Address code review issues on https://github.com/go-go-golems/compiler-toolkit/pull/7 (if they make sense...)"
**Assistant interpretation:** check each comment, fix the real ones on ctk-008/c, push, answer the comments.
**Inferred user intent:** PR #7 ready to merge, without regressions.
**Commit (code):** this step's commit.

### What I did
- Comment 4817057327 (opt.ts, if → select): `select(a, b, c)` evaluates a and b before c, C the condition first. The
  peephole now converts only when the condition writes nothing the arms read (`writes`/`readsAny` over locals, globals
  and memory; calls count as writing everything).
- Comment 4817057333 (codegen.ts, bit-field read-modify-write): `storeBits` evaluates a value that is not read-only
  (calls, stores, local writes) into a temporary before loading the unit; assignment with a wanted value and compound
  assignment use temporaries the same way.
- Comment 4817057335 (types.ts, packed bit-fields): a field of a packed struct that crosses a boundary of its type's
  size keeps its bit offset, as in GCC, and gets an unaligned storage unit of the type's size placed to end at the
  field's last byte (clamped at the struct's start); when no unit of that size can hold it (a 6-bit `unsigned char`
  field at bit 4; a 16-bit `unsigned short` at bit 4) the unit is 2, 4 or 8 bytes, as GCC; only a field over more
  than 8 bytes is refused. `Field.bits.size` carries a unit size that differs from the type's; loadBits/storeBits
  wrap or extend between i64 units and narrower types; static initializers write the wider unit.
- Tests: `apps/c/test/programs/order.c` with `order.expected` made by clang (the three bugs' cases, both evaluation
  orders); compile.test.ts "packed bit-fields across a boundary of their type sit in an unaligned unit, wider than the
  type where needed (as GCC); only a field over more than 8 bytes is refused", whose values I checked against gcc -O0
  (`S 5 a=abcdef0 b=9a6 | U 3 x=5 y=bfee z=3`; `10 x=1 y=feed w=15555555 q=ff02 ok=1`).
- `scripts/27-pr7-review-gates.sh OUT BEFORE`: apps/c npm test, c-testsuite (interp, native, rv32emu), torture
  (interp, native), benchmark checksums, ctk-c's benchmark modules before and after.

### Why
- Refusing crossing packed fields (my first fix) turned four passing torture tests into "unsupported": 20040709-2,
  20040709-3 ("bit-field 'j' crosses a 2-byte storage unit"), pr52979-1 and pr52979-2. A refusal that loses passing
  tests is worse than the layout GCC uses, and Wasm loads and stores take any address.

### What worked
- order.c: the fixed compiler matches clang at -O0 and -O1; the unfixed one gives s.b=0, w.b=0, g.lo=0 at both levels
  and, at -O1, pick(0)=0 and pick2(5)=6.
- Gates (second run, `pr7-gates2`): apps/c 129/129 in both modes; c-testsuite interp 216, native 217, rv32emu 216;
  torture 1455 on the interpreter and natively (the 4 aborts 20021127-1, bitfld-3, pr32244-1, pr34971 and pr67037's
  trap are the known ones in apps/c/README.md; unsupported back at 172); "all checksums equal clang's"; none of the 13
  benchmark modules changed (cmp, 13 compared), so the timings of ctk-c's modules stay valid.
- c-testsuite 00040 on rv32emu timed out in the gate run (the machine was busy with agents); alone it passes in 18.6 s.

### What didn't work
- First gate run: torture 1451 (the four refused tests); stopped after the layout fix.
- Script 27's comparison looped over `images-after/*.wasm`, but the images are in `images-after/ctkc/`, so it printed
  the literal `*.wasm`; fixed, and the comparison redone by hand (above).

### What I learned
- GCC's packed bit-field layout widens the access unit beyond the declared type when the field straddles it
  (`unsigned char b:6` at bit 4 is read with a 2-byte access).

### What was tricky to build
- Choosing the unit's start so it stays inside the struct where it can: end it at the field's last byte, but never
  before byte 0 and never after the field's first byte.

### What warrants a second pair of eyes
- The i64-unit path for narrower types (`i32.wrap_i64` on load, `i64.extend_i32_u` on store) in loadBits/storeBits.

### What should be done in the future
- Merge into ctk-011/realworld and the CTK-011 agents' branches; the fuzz agent's rule checker test for if-select can
  then move into apps/c/test.

### Code review instructions
- `apps/c/src/opt.ts` (if-select), `apps/c/src/codegen.ts` (storeBits, assign, rmw, unit), `apps/c/src/types.ts`
  (layout), `apps/c/test/programs/order.c`, `apps/c/test/compile.test.ts`.
- `bash ttmp/2026/12/05/CTK-008*/scripts/27-pr7-review-gates.sh OUT BEFORE_CHECKOUT`.

### Technical details
- Outputs of the gate run: the session scratchpad `pr7-gates2/` (test.log, ctsuite.log, torture.log, bench.log).
