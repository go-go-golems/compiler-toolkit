---
Title: 'Diary: RV32'
Ticket: CTK-009
Status: active
Topics:
    - compiler
    - webassembly
    - simd
    - rv32
    - esp32-p4
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/wasm/src/rv32/split.ts
      Note: split engine with four-word types
    - Path: repo://apps/wasm/src/rv32/v128.ts
      Note: the v128 pass (S3)
    - Path: repo://apps/wasm/test/rv32-simd.test.ts
      Note: SIMD tests on both RV32 engines
    - Path: repo://apps/wasm/test/simd-harness.ts
      Note: three-engine differential harness
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-06T08:32:28.008354478-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: RV32

Phase S3 of CTK-009: WebAssembly SIMD made correct on the RV32 backend by splitting every v128 into scalar code.
Steps are in chronological order.

## Step 1: The task, the merge of the RV32 backend, and the baselines

S3 starts from `ctk-009/simd` (S1: SIMD in the front end and the interpreter) and needs CTK-007's RV32 backend. I merged
`ctk-007/fix-backend-crashes` (0e42422) into `ctk-009/simd-rv32`, resolved the two conflicts, and fixed what the merge
left inconsistent (R5's emulator runner predates S1's "unsupported" count, and R5's backend predates S1's refusals).
Then I ran every gate once on the merge commit, before changing anything, for the before/after comparison.

### Prompt Context
**User prompt (verbatim):** "Can we add SIMD support too? and PIE for rv32 esp32-p4?"
**Assistant interpretation:** The coordinator's phase S3: legalize v128 to four i32 words in the RV32 pipeline, so the
57 `simd_*` scripts pass on both RV32 engines (the legalization interpreter and the RV32 emulator), with every
non-SIMD module's machine code unchanged; PIE is S4's.
**Inferred user intent:** WebAssembly SIMD on the ESP32-P4, first correct (S3), then fast with PIE (S4).
**Commit (code):** d5a2b35 — "Merge ctk-007/fix-backend-crashes into ctk-009/simd-rv32: the RV32 backend (CTK-007 R5) for S3"

### What I did
- Read the ticket (`reference/01-simd-in-the-ir.md`, the coordinator's diary Steps 1-2, S1's diary), `src/simd.ts`,
  `src/ir.ts` (`wasm-simd`), the RV32 legalization (`src/rv32/`: legalize, split, boundary, i64, f64, fixups, helpers,
  ir, prepare, engine), the selector (`src/backend/rv32/select.ts`), the emulator runtime (`backend/rv32/emu.ts`) and the
  spec runners (`spec/runner.ts`, `spec/rv32emu.ts`).
- `git merge --no-ff ctk-007/fix-backend-crashes`: conflicts in `apps/wasm/src/rv32/engine.ts` (S1's refusal vs R5's
  `prepareRv32`/`afterLegalize`: kept both) and `apps/wasm/src/spec/main.ts` (R5's engine labels vs S1's `unsup`
  column: kept both).
- `npm ci`, then `npx tsc -p tsconfig.json` in apps/wasm failed:
  `src/spec/rv32board.ts(73,9): error TS2741: Property 'unsupported' is missing in type '{ … }' but required in type
  'ScriptResult'.` and the same for `src/spec/rv32emu.ts(71,9)`. S1 made `ScriptResult.unsupported` required; R5's two
  RV32 runners did not have it. Fixed in the merge commit, together with S1's intent for R5's backend:
  `compileRv32Image` (backend/rv32/compile.ts) now refuses SIMD modules with `UnsupportedError` as `compileRv32` does,
  and `spec/rv32emu.ts` counts refused modules and the commands on them as unsupported, the way `spec/runner.ts` does
  (a marker instance; `register` and imports from it propagate it).
- New script `scripts/04-spec-engines.sh OUT [ENGINE…]`: script 01 plus the RV32 emulator engine (`emu`); interp, rv32
  and emu run in parallel (three jobs), native and checked after them.
- New script `scripts/05-rv32-images.ts`: `build OUT` compiles the 13 benchmarks at their P4 sizes (as script 81's
  modules) with the bench's clang flags, once as the bench does (`scalar/`) and once with `-msimd128` (`simd/`);
  `images DIR [--tree ROOT]` prints name, size and sha256 of each module's RV32 image compiled by the tree ROOT.
- The base for the image gate: `git archive 0e42422 | tar -x` into the scratchpad (`s3/tree-ctk007`), `npm ci` there.

### Why
- The merge-only fixes keep the merge commit coherent and give the baseline numbers for the emulator engine, which S1
  never ran (it did not exist on S1's branch).
- `git archive` instead of a worktree: the brief forbids touching other worktrees and branches.

### What worked
- `npm test` (root) on the merge: exit 0; apps/wasm 221/221 in both modes (S1's 174 plus R5's tests).
- Spec (`scripts/04-spec-engines.sh s3/base/spec`), every engine `v1: 18830 passed, 0 failed`; v2:

| engine | v2 passed | failed | skipped | unsupported |
|---|---|---|---|---|
| interpreter | 52811 | 0 | 1112 | 0 |
| RV32 legalization (`spec:rv32`) | 28133 | 0 | 1112 | 24678 in 57 scripts |
| RV32 emulator (`spec:rv32-emu`) | 28133 | 0 | 24685 | 1105 in 57 scripts |
| native | 28133 | 0 | 1112 | 24678 in 57 scripts |
| native, checked | 28133 | 0 | 1112 | 24678 in 57 scripts |

  On the emulator, an `assert_return` with a v128 result is "skipped" before it reaches the refused instance (the
  runner checks the expected types first), so skipped + unsupported = 25790 = 1112 + 24678, as on the other engines.
- RV32 images of the 13 P4-sized benchmarks: `05-rv32-images.ts images s3/bench/scalar` with the ctk-007 tree and with
  the merge: identical (`diff` empty; `s3/base/images-{ctk007,merge}.txt`).
- Bench gate (`scripts/02-bench-checksums-fingerprint.sh s3/base/bench-gate`): all 13 `ours ok … ours-checked ok`;
  26 fingerprinted builds, 0 throw.
- Corpus (`CTK-006 scripts/26-compile-wasm-batch.ts --backends rv32` over `corpus/{libc-c3,ctsuite-c3}`):
  `231 files`, `rv32: 231 ok, 0 throw`.

### What didn't work
- The type check after the merge (above); fixed in the merge commit.

### What I learned
- R5's `compileRv32Image` had no SIMD refusal (S1's branch had no RV32 backend), so before the fix a SIMD module would
  have failed in selection with an unknown op instead of counting as unsupported.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- The merge commit carries code changes (the runner and the refusal), not only conflict resolutions; they are listed
  in its message.

### What should be done in the future
- N/A

### Code review instructions
- `git show d5a2b35 -- apps/wasm/src` (the `--cc` view shows the conflict resolutions).

### Technical details
- Logs: `/tmp/claude-1000/s/143966256292/scratchpad/s3/base/` (`npm-test.log`, `spec/*.log`, `bench-gate/`,
  `corpus.log`, `images-*.txt`).

## Step 2: The v128 pass, the v128 ABI, and both RV32 engines on the SIMD scripts

The design: a new first stage of RV32 legalization, `v128`, before `i64`. It turns every v128 value into four i32
words and every SIMD op into scalar ops on the words or on the lanes, the lanes typed as the scalar types the later
passes already legalize (i8/i16/i32 lanes as i32, f32 lanes as f32, i64 lanes as i64, f64 lanes as f64). So
`f64x2.nearest` becomes two `f64.nearest`, which the f64 pass turns into `nearbyint` calls exactly as for scalar code,
and the NaN rules are the scalar ops' rules. The pass runs only when the module has a v128 somewhere (`hasV128`), so a
module without SIMD goes through exactly the pipeline it went through before, and its image stays byte-identical.

After this step all 57 `simd_*` scripts pass on both RV32 engines (25468 assertions each, the same per script as the
interpreter), with and without the IR optimizations, and at every intermediate legalization stage.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Build the split (stage, ABI, memory accesses, both hosts) and remove the refusals.
**Inferred user intent:** SIMD modules run correctly on the RV32 backend; nothing else changes.
**Commit (code):** df2b5f2 — "apps/wasm: SIMD on RV32 by splitting every v128 into four i32 words (CTK-009 S3)" (hash filled in at Step 4)

### What I did
- `src/rv32/split.ts` (the engine of the split passes): a split type has N words (`wordsOf`: 2 for i64/f64, 4 for
  v128); params, block params, select, calls, tuples and projections use N; a v128 global becomes
  `global.get_v128`/`global.set_v128` (four words); there is no generic const/load/store for v128 (the pass does them).
- `src/rv32/v128.ts` (new, the pass): `lane`/`pack` move between words and lanes; tables `UNOP`, `BINOP`, `COMPARE`,
  `SHIFT`, `TEST` keyed by Wasm name; `V128_CASES` for the 18 kinds (const, loads/stores of every flavour, splat,
  extract/replace_lane, shuffle, swizzle, bitselect, the families). Whole-word lowerings where they are exact: bitwise
  ops, i32x4 arithmetic, i8x16/i16x8 add/sub by SWAR (high bits added apart: `((a & L) + (b & L)) ^ ((a ^ b) & H)`),
  i8x16.popcnt by SWAR, f32/f64 abs/neg on the sign bits (payloads kept), i64x2 extmul by `mul` + `mulh`/`mulhu`.
  Shifts with a constant count (`i32.const` operand) use the masked constant; i64x2 shifts by `i64.shl` etc. after
  `i64.extend_i32_u` of the count. pmin/pmax select the operand's words on `f32.lt`/`f64.lt` (bit-exact).
- New bridge ops in `src/rv32/ir.ts`: `i64.split` (an i64 to its two words) and `i64.join` (two words to an i64), the
  i64 pass lowers them for free (`src/rv32/i64.ts`), as `f64.split`/`f64.join` already were for f64.
- `src/rv32/legalize.ts`: `STAGES = ['copy', 'v128', 'i64', 'f64', 'f32', 'div', 'bits']`; the v128 pass runs on a
  module with a v128 and its output feeds the i64 pass (otherwise the copy pass, as before).
- `src/rv32/boundary.ts`: `flatTypes` maps a v128 to four i32; `toLegal`/`fromLegal` split and join v128 values at the
  boundary (`v128Words`/`wordsV128`); the header documents the v128 ABI.
- The RV32 backend: `select.ts` lowers `global.get_v128`/`set_v128` to four `gload`/`gstore` at `pairSlot(g, i)`;
  `abi.ts` `layout32` gives a defined v128 global 16 bytes; `module.ts` writes a v128.const initializer as op 0xfd0c
  with the 128 bits as a decimal string (byte 0 lowest); `emu.ts` reads and writes v128 values as four words
  (`wordsOfType`, `readValues`, `writeValues`, `readGlobal`, `writeGlobal`, `newGlobal`, `evalConst` 0xfd0c).
  `RV32_ABI_VERSION` is not bumped: v128 adds layouts and changes none, and the images of non-SIMD modules must stay
  byte-identical (the hash is in every image).
- Removed the SIMD refusals in `rv32/engine.ts` and `backend/rv32/compile.ts`.
- Spec hosts: the legalization engine needed nothing more (it converts at the boundary with `boundary.ts`);
  `spec/rv32emu.ts` passes a v128 argument as a 128-bit integer (`v128Bits`) and compares v128 results lane by lane
  with `v128Matches` (now exported from `spec/runner.ts`, with `parseValue`).

### Why
- Before i64: then a lane is an ordinary i64/f64/f32 value and the i64, f64 and f32 passes, already validated by the
  whole spec suite, do the hard parts (64-bit arithmetic, soft-float f64, the F extension's NaNs). The pass only has to
  get lanes in and out of words. The cost is a few `join`/`split` pairs, which the i64/f64 passes fold to nothing.
- Memory: the bounds pass (`prepareRv32` → `boundsChecks`, before legalization) already puts one
  `mem.check {offset, bytes: 16}` (8 for load_extend, the lane width for splat/zero/lane) before each SIMD access,
  computed with `accessWidth`. The v128 pass keeps that check and replaces the access by word (or narrower) accesses
  on the *same address value* at offset, offset + 4, …; each lies inside the checked range, so the selector's rule
  (an access must be covered by a check of the same address in the same block) holds and a store past the end traps
  at the check, before any byte is written.

### What worked
- `npm run spec:rv32 -- v2 simd_…` and `npm run spec:rv32-emu -- v2 simd_…` over the 57 scripts: 25468 passed,
  0 failed, the same per script as the interpreter; the same with `--no-opt`, and with `RV32_STAGE=copy`, `v128`,
  `i64`, `f64` on the legalization engine.
- `05-rv32-images.ts images s3/bench/scalar` on the working tree: identical to the ctk-007 tree's
  (`s3/dev/images-s3.txt`).

### What didn't work
- `npx tsc -p tsconfig.json`: `src/rv32/split.ts(142,38): error TS2345: Argument of type 'string[]' is not assignable
  to parameter of type 'readonly ValType[]'.` Fixed with `new Array<ValType>(N).fill('i32')`.
- The first `v128.ts` had type errors in the constant cache and in `fits` (`Property 'is' does not exist on type
  'never'`, after a narrowing `x.is(...)`); rewritten with `x.kind` checks and an explicit cache lookup.
- The first spec run on the legalization engine: `simd_i8x16_arith2`, `simd_i16x8_arith2`, `simd_i32x4_arith2` failed
  with `b[op] is not a function`: `minmax` built the comparison as `I(b, cmp, …)` with a full op name, giving
  `i32.i32.lt_s`. Fixed to `b[cmp](x, y)`.

### What I learned
- No spec script reads or writes a v128 global from the host (`simd_linking` imports one, `simd_lane`/`simd_const` use
  them inside code), so the host side of v128 globals needs a unit test (Step 3).

### What was tricky to build
- The spec hosts' representation: the interpreter's v128 is a frozen 16-byte array, the emulator runtime's values are
  bigint bits. A v128 crosses as one 128-bit integer with byte 0 lowest, which makes word k = bits 32k … 32k+31, the
  order the four argument places take.

### What warrants a second pair of eyes
- `src/rv32/v128.ts` SWAR add/sub and the narrowing clamps: the differential tests of Step 3 compare them with the
  interpreter on lanes that differ, but they are the least obvious code.
- The selector coverage argument above: it relies on the v128 pass reusing the access's address value, not a copy.

### What should be done in the future
- The P4 firmware's runtime (`apps/wasm/p4/firmware/main/wasmrt.c`) does not know the v128 type (it maps unknown
  types to '?'), so a SIMD module's exports with v128 parameters cannot be called from it yet; the code inside works.

### Code review instructions
- Start at `src/rv32/legalize.ts` (the stage), then `src/rv32/v128.ts` from `V128_CASES` up, then `split.ts`'s N.
- `npm run spec:rv32 -- v2 simd_i16x8_arith2`, `npm run spec:rv32-emu -- v2 simd_load_splat`.

### Technical details
- The v128 ABI: four consecutive argument or result places (a0-a7 while they last, then 4-byte stack words, no
  alignment; a v128 may straddle the last registers and the stack), 16 bytes for a defined global (word 0 at the lowest
  address), the address for an imported one; a v128.const initializer is `[0xfd0c, "<128-bit decimal>"]`.

## Step 3: Tests of the split, and a mutation check of the tests

The spec suite cannot tell some wrong lowerings from right ones (S1 found two: nearest as trunc, extmul_high as
extmul_low). So the unit tests are a differential sweep over every SIMD instruction on three engines, on inputs chosen
to separate such cases, plus the cases the brief names with their expected values written out, plus the ABI. A
mutation script then checks that the tests catch 15 plausible wrong lowerings; they catch all 15, of which the spec
suite misses 5.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** The unit tests the brief lists, on both RV32 engines.
**Inferred user intent:** Confidence that the split is right where the spec suite does not look.
**Commit (code):** df2b5f2 (the same commit; hash filled in at Step 4)

### What I did
- `apps/wasm/test/simd-harness.ts` (new): one module with a function per SIMD instruction (per lane index, per
  constant shift count, per memarg offset 0 and 3, seven shuffle patterns) plus `put32`/`get32`; three engines (the
  interpreter as the reference, the RV32 legalization engine, the RV32 emulator); inputs whose lanes differ (pools of
  i8/i16/i32/i64 edge values, f32/f64 values with NaN payloads, ±0, the ties 0.5, 1.5, 2.5, −2.5, values just inside and
  outside the integer ranges), shift counts 0 … 127, −1, ±2^31; `sweepValues` (every non-memory function on every
  input) and `sweepMemory` (every load and store at 16 addresses at both ends of memory and past it; after each, the
  bytes around the address must agree on every engine, and after a trap be what they were before). A NaN made by float
  arithmetic may be another quiet NaN than the reference's; everything else must be the same bits.
- `apps/wasm/test/rv32-simd.test.ts` (new, 11 tests): the two sweeps (about 28000 calls, 0 failures); extmul high
  vs low on lanes that differ (i16x8 from i8x16 signed, i64x2 from i32x4 unsigned); nearest ties on f32x4 and f64x2
  (and trunc, which does not round to even); trunc_sat out of range (NaN, ±3e9, −inf, 4294967296, −0.9, −1e300);
  shifts by 9, −1, 15, 2^31 − 1, 17, 33, −2^31, 63, 65, 127, 96 as variable and constant counts; a v128.store at
  65521, 65528, 65535 traps and leaves the last 16 bytes zero, a v128.load there traps, the last 16 bytes load and store;
  v128 arguments and results past the registers and straddling a7 and the stack, through calls between compiled
  functions; v128 globals defined, exported, imported, read and written by compiled code and the host on both engines
  (a hand-assembled module: `test/asm.ts` writes no globals or imports); `V128_LOWERED` covers every name of simd.ts's
  tables; a module without v128 legalizes with `meta.split = ['i64', 'f64']`, a SIMD module with
  `['v128', 'i64', 'f64']` and no v128 value or `v128.*` op left.
- `test/rv32-legalize.test.ts`: the SIMD exemption replaced by the keys of `V128_CASES` (the ops the v128 pass
  replaces); `i64.split`/`i64.join` come in through `I64_CASES`.
- `src/rv32/v128.ts` exports `V128_RULES` (the family tables) for the mutation script.
- `scripts/06-v128-mutations.ts` (new): 15 mutations of `V128_RULES`/`V128_CASES`, each run through the sweeps
  (restricted to the mutated instructions) and the spec scripts of the instruction on the legalization engine.

### Why
- The interpreter is S1's validated reference; comparing with it on many inputs tests every lowering at once.
- The mutation check measures the tests instead of trusting them.

### What worked
- `node --conditions=ctk-source --test test/rv32-simd.test.ts`: 11 pass, 0 fail.
- `node --conditions=ctk-source --stack-size=4000 scripts/06-v128-mutations.ts`: `0 mutations not caught by the unit
  tests (of 15)`. The spec suite on the legalization engine misses 5 of them (0 spec failures): extmul_high as
  extmul_low (i16x8 signed and i64x2 unsigned), f64x2.nearest and f32x4.nearest as trunc, and
  i32x4.trunc_sat_f32x4_u as _s. It catches the other 10 (2 to 293 failures each).

### What didn't work
- N/A (the tests passed on the first full run; the harness was first written inline and moved into
  `simd-harness.ts` so the mutation script can reuse it).

### What I learned
- `i32x4.trunc_sat_f32x4_u` vs `_s` is a third blind spot of the suite on RV32 (its inputs that differ are only
  checked through the interpreter's tables, not a backend's).

### What was tricky to build
- The memory sweep's "nothing written" check reads the bytes around the address through `get32` on each engine before
  and after; the window is clipped to memory so the reads themselves never trap.

### What warrants a second pair of eyes
- The NaN tolerance (`NAN_FREE` in the harness): it applies only to float arithmetic, so a lowering that loses a
  payload in abs, neg, pmin, pmax, bitselect or a move is still caught.

### What should be done in the future
- N/A

### Code review instructions
- `node --conditions=ctk-source --test apps/wasm/test/rv32-simd.test.ts`;
  `node --conditions=ctk-source --stack-size=4000 ttmp/2026/12/06/CTK-009--*/scripts/06-v128-mutations.ts`.

### Technical details
- Mutation output: `s3/dev/mutations.txt` (scratchpad).

## Step 4: The gates, the -msimd128 benchmarks, and the commits

Every gate of the brief passes on the working tree, and the code is committed. On the way, S1's refusal test failed
(it asserted the RV32 refusal I removed) and was updated. The 13 benchmarks built with `-msimd128` give the scalar
builds' checksums on the RV32 emulator; 9 of them contain SIMD instructions, and on the P4 cycle model they run at
0.97 to 1.16 of the scalar builds' cycles (geomean 1.020), which is what a split without PIE can be expected to do.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Run the brief's gates before committing; the end-to-end benchmark check.
**Inferred user intent:** S3 lands without changing any non-SIMD code and with SIMD proven on real C programs.
**Commit (code):** df2b5f2 — "apps/wasm: SIMD on RV32 by splitting every v128 into four i32 words (CTK-009 S3)"

### What I did
- `npm test` (root, both modes), `scripts/04-spec-engines.sh s3/final/spec` (all five engines),
  `05-rv32-images.ts images s3/bench/scalar` (diffed with the ctk-007 tree's), `scripts/02-bench-checksums-fingerprint.sh
  s3/final/bench-gate` (fingerprint diffed with the baseline's), CTK-006 `scripts/26-compile-wasm-batch.ts --jobs 4
  --backends rv32` over the corpus; each after the machine-sharing wait.
- `scripts/07-simd-bench.ts s3/bench --div 8 --jobs 3` (new): the scalar and `-msimd128` modules of
  `05-rv32-images.ts build` (Step 1), compiled with `compileRv32Image` and run on the emulator with the board's map and
  `CycleModel(P4_V1)` as CTK-007's script 81 does (n = P4 n / 8, a warm-up call first); SIMD instructions counted in
  the decoded code section.
- Updated `test/simd.test.ts` (S1's): the x86-64 refusal stays tested; RV32 legalization must now compile the SIMD
  module and run `simd_lane` with 0 unsupported; the runner's "unsupported" count is still tested, with an engine in the
  test that refuses SIMD after validation.

### Why
- The brief's gates; the image and fingerprint diffs prove that non-SIMD machine code is unchanged.

### What worked
- `npm test`: exit 0; apps/wasm `tests 232, pass 232, fail 0` in both modes (221 before S3, plus 11).
- Spec, every engine `v1: 18830 passed, 0 failed`; v2:

| engine | before S3 (Step 1) | after S3 |
|---|---|---|
| interpreter | 52811 / 0, 0 unsupported | 52811 / 0, 0 unsupported |
| RV32 legalization | 28133 / 0, 24678 unsupported | **52811 / 0, 0 unsupported** |
| RV32 emulator | 28133 / 0, 1105 unsupported (+ 23573 skipped v128 asserts) | **52811 / 0, 0 unsupported**, 1112 skipped |
| native | 28133 / 0, 24678 unsupported | 28133 / 0, 24678 unsupported |
| native, checked | 28133 / 0, 24678 unsupported | 28133 / 0, 24678 unsupported |

- RV32 images of the 13 scalar benchmarks: identical to ctk-007/fix-backend-crashes (`diff` empty).
- Bench gate: all 13 `ours ok … ours-checked ok`, `fingerprinted builds: 26`, `builds that throw: 0`; `diff` of the
  fingerprint with the baseline's: empty.
- Corpus: `231 files`, `rv32: 231 ok, 0 throw`.
- `-msimd128` on the RV32 emulator (P4_V1 model cycles of `bench_run(n)`, n = P4 n / 8; code bytes of the image's code):

| benchmark | n | checksum (= scalar) | SIMD instrs | scalar cycles | SIMD cycles | ratio | code scalar → SIMD |
|---|---|---|---|---|---|---|---|
| binary_trees | 1 | 0x568c4a97 | 0 | 533018367 | 533018367 | 1.000 | 4640 → 4640 |
| matmul | 1 | 0xa7d182f2 | 18 | 325510185 | 321599301 | 0.988 | 11420 → 15084 |
| sieve | 1 | 0xe87734a4 | 12 | 1356166885 | 1362455909 | 1.005 | 884 → 636 |
| mandelbrot | 1 | 0xe988b7cf | 0 | 186536347 | 186536347 | 1.000 | 740 → 740 |
| jacobi2d | 6 | 0x766f221f | 44 | 90601098 | 91350826 | 1.008 | 7980 → 11792 |
| nbody | 1000 | 0x4311511c | 50 | 80065059 | 79754933 | 0.996 | 7600 → 6704 |
| fib | 6 | 0x9204c5d6 | 0 | 37068550 | 37068550 | 1.000 | 272 → 272 |
| fannkuch | 1 | 0x91ce352d | 27 | 99642923 | 106410575 | 1.068 | 1320 → 1280 |
| sha256 | 34 | 0xacc5f6a6 | 135 | 39578306 | 45950203 | 1.161 | 9080 → 10912 |
| chacha20 | 90 | 0x6fbf0e61 | 83 | 44200818 | 44016318 | 0.996 | 3032 → 3092 |
| crc32 | 244 | 0x842f4aad | 47 | 38385682 | 38391364 | 1.000 | 3904 → 12376 |
| quicksort | 7 | 0x641a3d00 | 12 | 50395703 | 48846709 | 0.969 | 2604 → 2552 |
| xorshift64 | 1250000 | 0xa4993ac61cfc753d | 0 | 43753869 | 43753869 | 1.000 | 488 → 488 |

  `0 checksums differ`; geomean of the ratio over the 9 modules with SIMD instructions: 1.020. 428 SIMD instructions in
  all; the most frequent: i32x4.extract_lane 50, v128.const 39, v128.store 37, i32x4.replace_lane 37, v128.load 31,
  i32x4.add 24, f64x2.add 19, i32x4.splat 17, v128.and 16, i32x4.shr_u 16.

### What didn't work
- The first `npm test` after Step 3: `✖ the x86-64 backend and RV32 legalization refuse SIMD modules as unsupported`,
  `AssertionError [ERR_ASSERTION]: Missing expected exception (unsupported).` at `test/simd.test.ts:280` (S1's test of
  `compileRv32`'s refusal, which S3 removes). Updated as described above.
- My first version of the test's refusing engine checked `usesSimd(decode(bytes))` before validating, so the invalid
  modules of `simd_lane` counted as unsupported instead of invalid (`simd_lane:432 assert_invalid: simd_lane.29.wasm
  threw UnsupportedError: …`); it now calls `compile` (decode + validate) first, as the real refusal did.

### What I learned
- clang's `-msimd128` vectorizes little in these benchmarks (no SIMD at all in 4 of 13), and where it does the split
  costs about what it saves: the scalar code the split produces is close to the scalar build's. crc32's image triples
  in size (an unrolled vector loop that runs rarely). The gains have to come from PIE (S4).

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- sha256 at 1.161: its SIMD build moves words between vectors and scalars (30 replace_lane, 24 extract_lane, 12
  load8_lane); each lane move is a few shifts and masks on RV32. Correct, but the first place S4 or a peephole could
  look.

### What should be done in the future
- S4: PIE for the integer shapes; `wasmrt.c` to know v128 for exports with v128 parameters.

### Code review instructions
- `git show df2b5f2 --stat`; the gates' logs are under `/tmp/claude-1000/s/143966256292/scratchpad/s3/final/`.
- `node --conditions=ctk-source --stack-size=4000 ttmp/2026/12/06/CTK-009--*/scripts/07-simd-bench.ts DIR` after
  `05-rv32-images.ts build DIR`.

### Technical details
- Logs: `s3/final/npm-test.log`, `s3/final/spec/*.log`, `s3/final/spec-summary.txt`, `s3/final/images-{scalar,simd}.txt`,
  `s3/final/bench-gate/`, `s3/final/corpus.log`; benchmark rows in `s3/simd-bench/div8.{txt,json}` (all in the
  scratchpad).
- Status at the end of S3: everything above passes; nothing fails. Next: S4 (PIE), starting from
  `reference/01-simd-in-the-ir.md` "RV32 (S3)" → "What S4 can rely on".
