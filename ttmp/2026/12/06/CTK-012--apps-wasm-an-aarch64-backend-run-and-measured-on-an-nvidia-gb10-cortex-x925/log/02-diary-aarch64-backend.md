---
Title: 'Diary: AArch64 backend'
Ticket: CTK-012
Status: active
Topics:
    - compiler
    - webassembly
    - aarch64
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-06T11:01:05.124041611-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: AArch64 backend

## Step 1: Reading the backends, setting up bling, and the plan

I read the x86-64 backend end to end (`x64/ir.ts`, `select.ts`, `emit.ts`, `module.ts`, `fold.ts`, `target.ts`), the
shared parts (`compile.ts`, `abi.ts`, `legalize.ts`, `common/*`), the native runtime and spec host, the native spec
runner and the tests that run native code, and set up the ARM machine: a copy of the worktree in
`bling:~/ctk-arm64/ct`, its own `npm ci`, its own Go module cache with wazero v1.9.0 (the spec scripts). The
interpreter's spec runs there. I recorded the reference fingerprints of x86-64's and RV32's output at the base commit
for the byte-identity gate.

### Prompt Context
**User prompt (verbatim):** "can you launh one more agent and build a arm64 backend, we have a arm64 machine at manuel@bling.local for you to test"
**Assistant interpretation:** The coordinator's brief (CTK-012 `log/01-diary.md`, Step 1) turns this into phases A1
(scalar AArch64 backend), A2 (correctness: spec, differential, regalloc edges, bench checksums), A3 (measurement on
bling against gcc, clang and wazero), A4 (SIMD on NEON), A5 (ctk-c's output, stretch), with gates on every commit.
**Inferred user intent:** A third native target for apps/wasm, checked by the same tests and measured on a fast ARM core.
**Commit (code):** N/A

### What I did
- `npm ci` in the worktree (10 packages).
- bling: `rsync` of the worktree (no node_modules, .git, outputs, ttmp) to `~/ctk-arm64/ct`, `npm ci` there (it installs
  `@typescript/typescript-linux-arm64`, so `tsc` runs there too); `go mod download github.com/tetratelabs/wazero@v1.9.0`
  with `GOMODCACHE=~/ctk-arm64/gomod` (6052 files in v2's testdata). `npm run spec -- v1 i32 i64` there:
  `v1: 832 passed, 0 failed`.
- `scripts/01-bling.sh`: sync, then run a command in `apps/wasm` on bling with that environment, `taskset -c 0-3`.
- Local `node apps/wasm/bench/build.ts` (the 13 modules and their SIMD modules), then
  `scripts/02-x64-rv32-identity.ts` at the base commit 130a7ab: x86-64 default/checked text and the RV32 image hashed
  for all 26 modules, 0 throw; kept as `various/identity-base.txt`.

### Why
- The interpreter's spec run on bling proves the toolchain there before any backend code exists.
- The identity reference is taken before any shared code changes, so every later diff is against the true base.

### What worked
- ssh, rsync, npm ci and go mod download on bling (it has network; npm's `min-release-age` is unset there and I left it).

### What didn't work
- The brief's Go path: `ssh manuel@bling.local '/usr/local/go/bin/go …'` gave
  `bash: line 1: /usr/local/go/bin/go: No such file or directory`. Go is `~/.local/go/bin/go` (go1.26.6 linux/arm64).

### What I learned
- bling: no `cssc` in `/proc/cpuinfo` (so no scalar `cnt`; popcnt goes through NEON `cnt`), governor `performance`,
  cpu7 at 3.9 GHz; rust-lld for aarch64 under `~/.rustup/toolchains/stable-aarch64-unknown-linux-gnu`.
- Every test that runs native code goes through `runScriptNative` (directly or through `differential.ts`'s
  `scriptAgrees`), so choosing the native target by host architecture there makes the same tests test AArch64 on bling.

### What was tricky to build
N/A (setup).

### What warrants a second pair of eyes
- The plan below, before it is code.

### What should be done in the future
N/A

### Code review instructions
- `scripts/01-bling.sh`, `scripts/02-x64-rv32-identity.ts`, `various/identity-base.txt`.

### Technical details
The design, mirroring x86-64 (`src/backend/a64/`):
- **Registers.** General: x0–x15 caller-saved (allocated first), x19–x26 callee-saved; x16/x17 (IP0/IP1) are the
  emitter's scratch (a PLT stub may clobber them, never live across a call); x18 unused (platform register);
  x27 holds memory 0's size in checked functions that pin it (x86-64's r14); x28 holds the memory base (x86-64's
  r15); x29/x30 frame record. Vector: v0–v7 and v16–v29 caller-saved, v8–v15 callee-saved for scalars (AAPCS64 saves
  only their low 64 bits, so in a function with v128 values a call clobbers them too); v31 (and v30 in SIMD functions)
  scratch.
- **Internal convention** = AAPCS64 registers (x0–x7, v0–v7), 8-byte stack words as x86-64's, the results area pointer
  as the first integer argument, x28 = memory base set by the caller (x86-64's r15).
- **Context** by `adrp` + `:lo12:` (position-independent, local symbol), the 64-bit counterpart of RIP-relative.
- **Memory** `[x28, xIndex{, lsl #log2(size)}]` when the displacement is 0, else the effective address first.
  Same bounds-check modes as x86-64 (guard region; `--checked` with `memcheck`/`memchecks`/`inbounds`).
- **Traps:** explicit checks for division (zero; `INT_MIN/-1` by `cmn`+`ccmp`+`b.vs`), conversions (NaN, bounds);
  `fcvtzs/fcvtzu` saturate, which is wasm's `trunc_sat` exactly. Faults: the runtime's handler reads `pc`/`sp` from
  the AArch64 `mcontext`.

## Step 2: A1, the scalar backend — the whole spec suite passes on the first full run

I wrote `src/backend/a64/` with x86-64's structure (`abi.ts`, `imm.ts`, `ir.ts`, `target.ts`, `select.ts`,
`emit.ts`, `module.ts`, and a `simd.ts` that refuses SIMD for now), a `target` option in `compileWasm`, the AArch64
branch of the runtime's fault handler, and `--a64` in the spec runner. After two bugs found by the first runs (below),
the AArch64 build passes the whole suite on bling, plain and checked: v1 18830 passed, v2 28159 passed, 0 failed (the
SIMD scripts' modules are "unsupported" until A4). Every benchmark's checksum agrees with native's, both builds.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Phase A1 and the first part of A2: the scalar backend, run on the real machine.
**Inferred user intent:** A third target that passes what the other two pass.
**Commit (code):** see Step 3

### What I did
- `a64/abi.ts`: registers (Step 1's plan; x8 carries the results-area pointer, AAPCS64's indirect result register).
- `a64/imm.ts`: add/sub immediates, bitmask immediates (the smallest repeating element must be a rotated run of
  ones), movz/movn/movk sequences (or one `orr` from the zero register), fmov's 8-bit float immediates, load/store
  offsets (scaled 12-bit or unscaled 9-bit).
- `a64/ir.ts`: x86-64's op set made three-operand (`alu` with an optional shifted second operand, `alui`, `madd`,
  `neg`, `csel`/`cselc`/`cselci`, `fsel`), `storez` (a store of the zero register), `ea` (a shared address),
  terminators `brz` (cbz/cbnz), `brbit` (tbz/tbnz), `brc`, `brci`, `brtst`, `brf`, `brinb`, `trapc`. No op is tied.
- `a64/target.ts`: four variants (x27 pinned or not × v128 or not); in a function with v128 values a call also
  clobbers v8-v15 (only their low halves are callee-saved).
- `a64/select.ts`: x86-64's selection rewritten for the ISA: immediates by encodability, shifted operands, madd/msub,
  mul by 2^k as lsl, `x ^ -1` as mvn, compare fusion into b.cond/csel, cbz for compares with 0, tbnz for
  `br_if (x & 2^k)` (functions under 2000 wasm values, for tbz's ±32 KiB), and the post-pass `shareAddresses`.
- `a64/emit.ts`: prologue `stp x30, x19, [sp, #-S]!` …, `sub sp, sp, #R`; context by `adrp x17, __ctkw_ctx+off` and
  `ldr …, [x17, :lo12:__ctkw_ctx+off]`; division `cbz` + `cmn b, #1; ccmp a, #1, #0, eq; b.vs` + `sdiv`, remainders
  by `msub`; trapping truncations by `fcmp a, a; b.vs`, then for i32 a 64-bit `fcvtzs` whose value must
  sign-(zero-)extend its low half, for i64 two bound compares; `trunc_sat` is one `fcvtzs/fcvtzu`; popcnt through
  `cnt`/`addv`; copysign by `bsl` with a sign mask; jump tables of `.word L - table` after the function.
- `a64/module.ts`: functions, array entries (`stp x29, x30`; x19 holds the slots, x28 the memory base), C entries for
  `bench_run` (`mov w0, w0` first: AAPCS64 leaves the upper half undefined), `bench_init` (`b ctkw_init_standalone`).
  The descriptor is x86-64's: GNU as accepts the same directives on AArch64 (checked: `.type d, @object` assembles
  with `aarch64-linux-gnu-as`). For that, `x64/module.ts` now *exports* `descriptor`, `entryFunctions`,
  `arraySymbol`, `checksInLoops`, `spillCost`, `cloneFn`, `CHECKS`, `weight` (no other change there).
- Shared code changed: `backend/compile.ts` (`target?: 'x64' | 'a64'`, default x64), `native/runtime.c` (the fault
  handler reads `uc_mcontext.pc/sp` on AArch64), `native/build.ts` (`hostTarget()`; `compileToSo` defaults to it),
  `native/bench.ts` (skips modules the target refuses), `spec/native.ts` (`target`, default the host's),
  `spec/main.ts` (`--a64`, `--x64`), `package.json` (`spec:a64`), `bench/build.ts` (on arm64 hosts:
  `-ffp-contract=off` in the native flags, and rustup's aarch64 rust-lld). src/opt/ and backend/common/ are unchanged.
- `test/a64.test.ts`: the immediate encoders against hand-worked values, and 16 spec scripts' modules compiled to
  AArch64 and assembled with `aarch64-linux-gnu-as` (both builds), so the x86-64 machine checks the emitter too.
- `scripts/03-bench-checksums.sh` (on bling): gcc's builds of the benchmarks, then one call per benchmark under
  native, gcc and our two builds.

### Why
- One machine IR per target, as x86-64 and RV32 have, keeps x86-64's output untouched; only `x64/module.ts`'s
  descriptor is shared, by export.
- The native tests already run through `runScriptNative`; making its default target the host's turns every native
  test into an AArch64 test on bling without duplicating a test file.

### What worked
- `npm run spec:a64 -- v1 i32 i64 fac call` (first run): 921 passed, 0 failed. Whole v1: `v1: 18830 passed, 0 failed,
  430 skipped …, 1 refused with another message`.
- After the fix below: `--checked`: `v1: 18830 passed, 0 failed`; `v2: 28159 passed, 0 failed, 1112 skipped …, 2
  refused with another message`, `v2: 24652 unsupported … in 56 scripts`. The plain v2 run (before the fix): 28157
  passed, 2 failed, both the fixed bug. The 1 and 2 refusals with another message are elem:353, bulk:221 and
  select:324, x86-64's known ones (native.test.ts KNOWN_MISMATCHES).
- `03-bench-checksums.sh`: all 13 benchmarks `ok` under gcc, ours and ours-checked.
- Byte identity: `02-x64-rv32-identity.ts` after the change: identical to `various/identity-base.txt`, and every
  x86-64 `.s` file `cmp`-identical.

### What didn't work
- First compile of the bench modules: `ReferenceError: Cannot access 'bcc' before initialization` (and `hex`,
  `cmpImm`): emit.ts ran the block loop before `const` helpers further down were initialized. The block loop now
  runs after them.
- `01-bling.sh` first version: `bash: line 1: cd: /home/manuel/ctk-arm64/ct/apps/wasm: No such file or directory`.
  It went up five directories from `scripts/` instead of six, so it rsynced `ttmp/` with `--delete` over
  `~/ctk-arm64/ct` (only my copy there; `node_modules` survived as excluded). Fixed; the next sync restored the tree.
- v2 plain: `simd_address:104 module: simd_address.1.wasm: addConst: no scratch for x16 = x16 + 65521`: emit.ts's
  `addConst` chose x16 as its temporary when the destination and the base were both x16. Fixed (x17 unless the base
  or destination is x17).
- gcc's sieve and matmul: `Segmentation fault` in bench-native: gcc -O2 turns bench.h's own `memset` loop into a call
  to `memset`, itself (`objdump`: `bl 2c0 <memset>` inside memset). The gcc build gets
  `-fno-tree-loop-distribute-patterns`; clang's builds are unaffected.
- `npm test` on bling: 237 of 247 pass; the 10 failures are all SIMD tests (simd-x64.test.ts's native ones and
  native.test.ts's four SIMD scripts), which need A4.

### What I learned
- bling's LLD (rust-lld 23.1.5) links different `.wasm` bytes from the same objects than this machine's (LLD 20.1.5),
  for all 26 modules. I copy this machine's `.wasm` files to bling so that every engine there runs the modules the
  x86-64 results were measured on.
- clang on AArch64 contracts `a*b+c` into `fmadd` by default (`-ffp-contract=on`); wasm cannot, so native's f64
  checksums would differ without `-ffp-contract=off`.

### What was tricky to build
- The frame: AArch64 has no push, the link register must be saved by non-leaf functions, and `sp` must stay 16-byte
  aligned whenever it is used. GCC's shape: the saved registers first with one pre-indexed `stp` that allocates their
  area, then `sub sp` for the rest; incoming stack arguments are at `sp + R + S`.
- `cmn w, #k` for a compare with -k: the carry of `w + k` equals the not-borrow of `w - (2^32 - k)` for k ≠ 0, so even
  unsigned conditions are right (k = 0 is always `cmp`).

### What warrants a second pair of eyes
- `brbit`'s 2000-value limit against tbz's ±32 KiB reach (a function under 2000 wasm values could still exceed 8192
  instructions only with very long expansions; the assembler would refuse it rather than miscompile).
- The v128 ABI (stack arguments with `ldur q` at 8-byte-aligned offsets, results areas) is untested until A4.

### What should be done in the future
- A4 (SIMD), then the measurements (A3).

### Code review instructions
- Start at `apps/wasm/src/backend/a64/select.ts` and `emit.ts`; run `node --conditions=ctk-source --test
  test/a64.test.ts` here and `scripts/01-bling.sh npm run spec:a64` (and `-- --checked`) on bling.

### Technical details
- Run times on bling (4 A725 cores, `--jobs 4`): the whole v1 natively in about 2 minutes.

## Step 3: The byte-identity gate is dropped (coordinator message)

The coordinator passed on a change of rules from the user: "the output of the program should stay correct, but the
binaries themselves can change anyway we want." From now on, x86-64's and RV32's assembler text staying
byte-identical is no longer a gate when I touch shared code; I may change shared backend code where AArch64 needs it.
What stays: `npm test`, the spec suites on native x86-64 and rv32-emu at their counts, the benchmark checksums, and a
diary note whenever a shared change moves x86-64's or RV32's performance. I keep `scripts/02-x64-rv32-identity.ts`
as a cheap way to see *whether* a shared change touched x86-64 or RV32 output (and so whether their spec suites and
timings need a rerun), not as a pass/fail gate.

### Evidence and commits
- The A1 commit (0f5bacb, Step 2) was still made under the old rule: identical to `various/identity-base.txt`.

### Noteworthy decisions or failures
- N/A

### Remaining requirements and next action
- A4 (NEON), then the timed runs (A3), which started as `results/a1-run1.json` on bling.

## Step 4: A4, SIMD on NEON — the whole v2 suite, 52811 passed, on the first run

`a64/simd.ts` now has a rule for every one of the 236 SIMD instructions (234 in the table; `v128.load` and
`v128.store` are plain `ldr q`/`str q` in emit.ts). With it the AArch64 build passes the whole spec suite on bling,
plain and checked: v1 18830 and v2 52811 passed, 0 failed — x86-64's counts exactly. `npm test` on bling, where the
native tests (simd-x64.test.ts's lane-wise differential tests included) now run AArch64 code: 247 of 247 in both
modes. The SIMD benchmark modules compile and agree with native's checksums in both builds.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Phase A4: the NEON lowering, the v128 spec scripts and SIMD tests on bling.
**Inferred user intent:** The AArch64 backend at parity with x86-64, SIMD included.
**Commit (code):** see the commit after this step — "apps/wasm: NEON lowering of every SIMD instruction on AArch64"

### What I did
- `a64/simd.ts`, the table keyed by wasm name (as `x64/simd.ts`), each rule a result class, an optional tied
  operand or early-clobber flag, and an emit function. Most rules are one NEON instruction, three-operand.
- The special cases:
  - shuffles: a one-operand shuffle that is a `dup` of one lane or a `rev16/32/64` is that instruction; any
    shuffle that is one of `zip1/zip2/uzp1/uzp2/trn1/trn2` (four lane sizes) or `ext #k`, on (a, b) or (b, a), is
    that instruction; the rest is `tbl` with the 16 indices as a constant (two operands: copied to v30, v31, the
    consecutive pair tbl needs);
  - swizzle is `tbl` exactly (an index ≥ 16 gives 0 in both);
  - popcnt is `cnt`;
  - bitmask: `sshr #lanebits-1` (all-ones or zero per lane), `and` with the lane weights 1, 2, 4, …, `addv`; for
    i8x16 the high eight bytes are first interleaved with the low (`ext #8`, `zip1`) so one `addv h` sums both bytes;
    i64x2 by `ushr #63` and two lane moves;
  - any_true: `umaxp` of the 32-bit lanes, then the low 64 bits tested; all_true: `cmeq #0` first, the inverse test;
  - saturating conversions: `fcvtzs/fcvtzu` saturate and give 0 for NaN, as `trunc_sat` must; the f64x2 forms then
    narrow with `sqxtn/uqxtn`, which saturate again to 32 bits and zero the upper lanes;
  - min/max: `fmin/fmax` already give NaN for a NaN lane and order -0 below +0 (x86-64 needs 8 instructions);
    pmin/pmax (`b < a ? b : a`) are `fcmgt` and `bsl`;
  - shifts: a constant count modulo the lane width is one `shl/sshr/ushr`; a register count is masked, `dup`-ed and,
    for right shifts, negated: `sshl/ushl` by a negative amount shift right;
  - i64x2.mul (no NEON instruction): `rev64`, `mul .4s`, `addp` for the two cross products, `shll #32`, `umlal` of
    the low halves;
  - q15mulr_sat_s is `sqrdmulh` exactly; dot is `smull`, `smull2`, `addp`; narrow is `sqxtn/sqxtun` and their `2`
    forms; extmul, extend and extadd_pairwise are `smull/umull(2)`, `sxtl/uxtl(2)`, `saddlp/uaddlp`;
  - memory forms (address in x16): `ldr d` + `sxtl/uxtl` for load8x8 etc., `ld1r` for the splats, `ldr s/d` for the
    zero-extending loads, `ld1 {v.b}[k]`/`st1 {v.b}[k]` for the lane accesses.
- `test/a64.test.ts` now assembles the modules of every `simd_*` spec script too (both builds).
- `scripts/03-bench-checksums.sh` checks the SIMD modules' builds (`ours+simd`, `ours-checked+simd`).
- `scripts/05-suite.sh`: the one-command suite against bling (sync, npm test, spec v1+v2 plain and checked,
  bench:build, checksums), a summary line per step.

### Why
- One table per target, keyed by wasm name, as x86-64's: the selection (`a64/select.ts`) was already written
  against it in A1 and only needed the rules.

### What worked
- First run: `scripts/01-bling.sh npm run spec:a64 -- v2 --jobs 4` → `v2: 52811 passed, 0 failed, 1112 skipped …, 2
  refused with another message`. `--checked`: the same.
- `scripts/05-suite.sh`: `ok npm-test: ℹ pass 247 ℹ fail 0 ℹ pass 247 ℹ fail 0`; `ok spec-plain: v1: 18830 passed,
  0 failed … v2: 52811 passed, 0 failed`; `ok spec-checked:` the same; `ok bench-build`; `ok checksums`.
- Locally: `npm test -w apps/wasm` 247/247 both modes (it runs `npm run check`, tsc, first; there is no root
  `check` script: `npm run check` at the root printed `npm error Missing script: "check"`).
- Coverage check: every name in `opcodes.ts`'s `FD_OPS` has a rule (a one-off script, 236 names, none missing).

### What didn't work
- N/A on bling. Locally the first version of the a64 test named scripts that do not exist in wazero's copy
  (`ENOENT … simd_load_lane.json`); it now takes every `simd_*.json` from the directory.

### What I learned
- NEON's semantics line up with wasm's far better than SSE's: min/max, saturating truncation, swizzle and q15mulr are
  single instructions, where x86-64's rules need 3 to 8.

### What was tricky to build
- `tbl` with two table registers needs them consecutive (`{v30.16b, v31.16b}`); copying both operands there first also
  means the result can share a register with either operand, so the shuffle needs no early-clobber.
- The i8x16 bitmask: `addv` over bytes would overflow past 255, so the 16 weighted bytes are interleaved into 8
  halfwords (low byte from lanes 0-7, high byte from lanes 8-15) and summed as halfwords.

### What warrants a second pair of eyes
- `v128.any_true`/`all_true` read the low 64 bits of `umaxp`'s result through x16; correct because `umaxp v.4s` of a
  register with itself puts the maxima of lane pairs (0,1) and (2,3) in lanes 0 and 1.

### What should be done in the future
- chacha20's SIMD module is slower than its scalar one at small n (13 ms vs 5 ms): look at it with the timed run.

### Code review instructions
- `apps/wasm/src/backend/a64/simd.ts`; run `scripts/05-suite.sh` from this machine.

### Technical details
- The 05-suite run took about 9 minutes on 4 A725 cores.

## Step 5: A3, the first measurement — 1.27× native, wazero 2.10×; where the time goes

Two timed runs of the same code on bling's Cortex-X925 core 7, combined by the smallest median per cell: ours
**1.27×** native (clang -O2), ours-checked 1.28×, native without vectorization 1.20×, gcc -O2 1.00×, wazero's
compiler 2.10×. x86-64 for context (CTK-006 diary, two runs on the i7-1165G7): ours 1.13×, ours-checked 1.18×,
native-novec 1.11×, wazero 2.18×. The AArch64 losses concentrate in four benchmarks, and the generated code shows
why: AArch64 has no 32-bit displacement and no 32-bit immediate, so every global-array access and every large
constant costs extra instructions on every iteration, where x86-64 folds them into the instruction.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Phase A3: the 13 benchmarks against gcc and clang -O2 and wazero on bling, the ratios and
geomean, then the backend weaknesses behind the largest losses.
**Inferred user intent:** Know how good the AArch64 code is, and make it better where it is worst.
**Commit (code):** N/A (measurement; the fixes follow in Step 6)

### What I did
- `scripts/04-bench-timed.sh` (run on bling through 01-bling.sh): flock `~/ctk-arm64/.timing.lock`; wait for a load
  average below 1.5 and a free `~/irwb-cuda/.gpu.lock`; `taskset -c 7 node bench/run.ts --no-build` with the engines
  native, native-novec, wazero-compiler and the extra directories gcc, ours, ours-checked; load, governor and cpu7's
  frequency recorded before and after (`*.state.txt`). Each cell: median of 9 timed calls after 1 warm-up, a fresh
  process per engine and benchmark (run.ts's method).
- `scripts/06-combine-runs.ts`: CTK-006's 12-combine-runs.ts for every engine the files have (gcc and +simd
  included), against native and against wazero.
- The two runs, `various/results/a1-run1.*` and `base-run1.*`: machine state `before: load 0.48 0.60 0.35; governor
  performance; cpu7 3900000 kHz; gpu lock free` and `before: load 0.95 1.42 0.93; governor performance; cpu7 3900000
  kHz; gpu lock free`.

### Why
- Core 7 is a Cortex-X925, the fast kind (cpu7 reported 3900000 kHz under the performance governor); one pinned core
  and a lock keep my builds and tests (cores 0-3, A725) and other users' work out of the timing.

### What worked
Combined (2 runs), time relative to native:

| benchmark | native-novec | wazero | gcc | ours | ours-checked |
|---|---:|---:|---:|---:|---:|
| fib | 1.03 | 2.09 | 0.71 | 0.91 | 0.93 |
| sieve | 1.39 | 1.93 | 1.40 | 1.28 | 1.29 |
| matmul | 3.02 | 7.25 | 1.42 | 2.75 | 2.76 |
| nbody | 1.18 | 1.90 | 1.04 | 1.29 | 1.30 |
| mandelbrot | 1.00 | 1.24 | 0.98 | 1.03 | 1.03 |
| fannkuch | 1.01 | 1.44 | 0.98 | 1.00 | 1.02 |
| sha256 | 1.00 | 1.64 | 1.74 | 1.28 | 1.28 |
| chacha20 | 1.00 | 1.43 | 1.12 | 1.04 | 1.05 |
| crc32 | 1.00 | 1.46 | 1.00 | 1.29 | 1.29 |
| quicksort | 1.01 | 1.71 | 1.03 | 1.04 | 1.07 |
| xorshift64 | 1.00 | 2.17 | 1.00 | 1.00 | 1.00 |
| jacobi2d | 2.09 | 8.48 | 0.97 | 3.29 | 3.30 |
| binary_trees | 1.00 | 1.44 | 0.38 | 0.86 | 0.91 |
| **geometric mean** | **1.20** | **2.10** | **1.00** | **1.27** | **1.28** |

### What didn't work
- The first try of the timed script stopped at once: `tee: /home/manuel/ctk-arm64/results/a1-run1.state.txt: No such
  file or directory` (I had not made the directory).
- `SIMD=1 scripts/01-bling.sh bash …/04-bench-timed.sh` did not time the SIMD modules: ssh does not pass the
  environment, so `base-run1` became a second scalar run (useful: it is the second run of the same code). For SIMD:
  `scripts/01-bling.sh env SIMD=1 bash …`.

### What I learned
- Where the time goes, from the generated code:
  - jacobi2d (3.29×; novec 2.09×): each of the five loads of the stencil was `movz`+`movk` of the array's address
    (0x201400 …), a 32-bit `add` and the load; `0.2` came from the literal pool (`adrp`+`ldr`) in every iteration.
    26 instructions per point where clang has 12.
  - crc32 (1.29×; novec 1.00×): the table lookup was `and`, `lsl #2`, `movz #0x4400`, `add`, `ldr`; the buffer's
    loads `movz`, `add`, `ldrb`.
  - sha256 (1.28×): Σ0/Σ1 as `ror`, `ror`, `eor`, `ror`, `eor` (AArch64's logical instructions take a rotated
    operand), `~e & g` as `mvn`+`and` (one `bic`).
  - matmul (2.75×) is vectorization: against native-novec we are at 0.91; the same for most of jacobi2d's 3.29.
- gcc -O2 is 1.74× clang on sha256 and 0.38× on binary_trees (gcc's malloc-free build inlines differently); it is a
  second native reference, not a better one.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- The X925 is very wide: an extra independent instruction per iteration often costs nothing (xorshift64, fannkuch at
  1.00), so instruction counts overstate some losses; only timings decide.

### What should be done in the future
- Step 6: displacements and constants in registers, out of loops; bic/orn/eon; rotated operands.

### Code review instructions
- `scripts/04-bench-timed.sh`, `scripts/06-combine-runs.ts`, `various/results/`.

### Technical details
- `node scripts/06-combine-runs.ts various/results/a1-run1.json various/results/base-run1.json` prints the table.

## Step 6: Displacements in registers, constants out of loops — 1.27× → 1.15× native; ctk-c's corpus compiles

The fixes Step 5 pointed at, all inside `a64/`: an access whose displacement no instruction takes gets it in a
register (`kbase` = x28 + disp, addressed `[kbase, index, lsl #s]`), groups of accesses on one index share an `ea`
built on a kbase, and a new machine-IR pass moves kbases and costly constants out of call-free loops. Logical ops
gained `bic/orn/eon` and rotated operands. Combined over two runs the geomean went from 1.27× to 1.15× (ours-checked 1.28× → 1.17×; wazero 2.10×); jacobi2d
from 3.29× to below native-novec, crc32 to 1.00×. ctk-c's corpus (3370 modules) then found a crash in the new
`shareAddresses`, fixed, with a regression test; after the fix all 3370 compile and assemble in both builds.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** A3's second half (fix the weaknesses behind the largest losses), and A2's "GCC torture if
cheap".
**Commit (code):** 7240ab4 — "apps/wasm a64: displacements in registers, constants out of loops, bic/orn/eon and
rotated operands"; the crash fix and its test: the commit "apps/wasm a64: shareAddresses takes a group's index
when it rewrites it" (Step 7).

### What I did
- `a64/ir.ts`: ops `kbase` {disp} (x28 + disp) and `eab` [kbase, index] {scale}; accesses take `base: 'kb'` with the
  kbase as their last operand (load/store/storez/vstore became variadic).
- `a64/emit.ts`: `kbase` by `addConst`; `eab` one `add … lsl`; `address()` and `vmem` use the kbase register.
- `a64/select.ts`:
  - `memOperand` also folds `i32.add x k` when k is no add immediate (selection made it `alu add x, imm`), under the
    same range condition as the immediate case;
  - `shareAddresses`: a lone access with a displacement → kbase; a group whose displacements do not fit an offset →
    `eab` on a kbase at the lowest, members at the differences; otherwise the old `ea`;
  - `hoistInvariants` (new, after `shareAddresses` and a dce): kbases, `imm` ≠ 0 and `fimm` ≠ +0 in loops without
    calls go to the preheader of the outermost such loop that has one (a block ending in a jump), one per key; a
    loop takes at most 8 per class and no more than `24 - pressure` (g) or `30 - pressure` (v), where pressure is the
    most values live at once in any of its blocks (a liveness by fixpoint, then a backward scan per block) plus what
    loops around it took; what a loop does not take goes to the next loop inside;
  - and/or/xor with a single-use `not` operand → bic/orn/eon; a single-use `ror` by a constant becomes a shifted
    operand of a logical op (`eor w0, w1, w2, ror #13`).
- `scripts/07-compile-corpus-a64.ts`: CTK-006's script 26 for a64: every module compiled (default and checked) and
  assembled with `aarch64-linux-gnu-as`; failures and counts per backend.
- `test/a64.test.ts`: a module with a load used as the index of two accesses that share an `ea` (the crash), a loop
  over an array at 0x10000 (checks the kbase is made before the loop), run differentially against the interpreter on
  the machine's own target (x86-64 here, AArch64 on bling).

### Why
- x86-64 folds a 32-bit displacement and a 32-bit immediate into the instruction; AArch64 cannot, so the cost has to
  move out of the loop instead. Hoisting on the machine IR (not the Wasm IR as RV32's `rv32/hoist.ts` does) because
  kbases exist only there and because there the cost of a constant is known (an `imm` survives selection only when no
  instruction could take it).
- The first budget (header parameters plus values from outside, against 22/28) raised chacha20's spills from 2 to 18
  and fannkuch's from 0 to 4; the liveness-based budget brings both back (2 and 0) and still hoists jacobi2d's and
  crc32's constants.

### What worked
- jacobi2d's stencil: 26 → 12 instructions per point (`add w13, w2, w4; ldr d2, [x5, x13]; fadd …; str d2, [x8,
  x13]`); crc32: 20 → 12 per two bytes (`ldr w8, [x7, x8, lsl #2]` for the table); a sha256 round: 28 → 23.
- `scripts/05-suite.sh` (suite3, the committed code): npm test 247/247 both modes, spec v1 18830 and v2 52811 passed
  plain and checked, bench-build, checksums all ok. Locally `npm test -w apps/wasm` 247/247 both modes.
- Spill counts over the 26 benchmark modules (both builds) unchanged or lower (a one-off script, compileWasm's stats).
- Corpus after the fix: `3370 files`, `a64: 3370 ok, 0 throw`, `a64-checked: 3370 ok, 0 throw` (compiled and
  assembled).

### What didn't work
- The corpus run on 7240ab4: 464 failures, all of one kind: `/…/corpus/libc-c3/bare.wasm  a64: THROWS %28 (load) was
  erased`. `shareAddresses` grouped accesses by their index value and rewrote groups in order; when the index of a
  group was itself a load that an earlier group rewrote (erased, uses replaced), the later group still held the old
  value as its Map key and built its `ea` from it. The fix takes the index from the group's first member at rewrite
  time. The regression test fails without the fix (`Error [TkError]: %1 (load) was erased`) and passes with it; my
  first version of the test (a single load as an index) did not reproduce it, because lone accesses already read
  their index from their own (updated) operand.
- My first corpus attempt ran the script from `apps/wasm`, not the repository root, and its workers could not find
  `apps/wasm/src/backend/compile.ts` (the script resolves it from the working directory).

### What I learned
- The X925 hides some of the extra instructions (crc32 went from 20 to 12 instructions per two bytes and from 1.29× to
  1.00×, but jacobi2d's halving gave 3.29× → about 1.75×: it is bound by loads and the fadd chain, not by the count).
- GCC torture: running ctk-c's corpus needs ctk-c's harness and libc host on bling — not cheap; compiling and
  assembling all of it is (about 10 minutes, 4 workers), and it found a real bug.

### What was tricky to build
- Keeping x28-relative values valid: a kbase is x28 + disp, and x28 changes when a callee grows memory. Kbases are
  made right before their access (no call between) and hoisted only out of loops without calls, to a preheader whose
  last instruction is the jump into the loop.

### What warrants a second pair of eyes
- `hoistInvariants`'s pressure count treats the original constants as live only where they were; after hoisting they
  are live across the loop. The budget margin (24/30 against 25/30 allocatable) absorbs one or two; the spill counts
  say it holds for the benchmarks, not in general.

### What should be done in the future
- nbody (1.29×): `add w2, w3, #104; ldr d10, [x28, x2]` per field — the 32-bit adds cannot fold without a no-wrap
  proof; the signed ranges CTK-013 adds would allow `[xbase, wM, sxtw]`.
- sha256: byte swaps written as shifts and masks could be one `rev`.

### Code review instructions
- `apps/wasm/src/backend/a64/select.ts`: `memOperand`, `shareAddresses`, `pressure`, `hoistInvariants`.
- Run `scripts/05-suite.sh` and, from the repository root, `node --conditions=ctk-source --stack-size=4000
  ttmp/…/scripts/07-compile-corpus-a64.ts --jobs 4 CORPUS_DIRS…`.

### Technical details
- Runs `various/results/s6-run1.*`, `s6-run2.*` (the code of 7240ab4; the crash fix changes no benchmark's code, which
  compiled before it): `before: load 1.04 1.55 1.26; governor performance; cpu7 3900000 kHz; gpu lock free` and
  `before: load 1.08 1.12 1.15; …`. Both with `--simd` (`scripts/01-bling.sh env SIMD=1 bash …/04-bench-timed.sh`).
- `node scripts/06-combine-runs.ts various/results/s6-run1.json various/results/s6-run2.json`:

Time relative to native (clang -O2), 2 run(s), smallest median per cell; lower is faster

| benchmark | native-novec | wazero-compiler | wazero-compiler+simd | gcc | ours | ours+simd | ours-checked | ours-checked+simd |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| fib | 1.04 | 2.09 | 2.09 | 0.71 | 0.91 | 0.91 | 0.93 | 0.93 |
| sieve | 1.41 | 1.95 | 1.58 | 1.41 | 1.29 | 1.08 | 1.31 | 1.08 |
| matmul | 3.02 | 7.25 | 4.05 | 1.42 | 2.18 | 1.09 | 2.19 | 1.10 |
| nbody | 1.18 | 1.91 | 1.47 | 1.05 | 1.29 | 1.11 | 1.30 | 1.15 |
| mandelbrot | 1.00 | 1.24 | 1.24 | 0.98 | 0.99 | 0.99 | 0.99 | 0.99 |
| fannkuch | 1.01 | 1.44 | 1.45 | 0.98 | 0.97 | 1.03 | 1.00 | 1.05 |
| sha256 | 1.00 | 1.64 | 1.76 | 1.74 | 1.22 | 1.28 | 1.22 | 1.30 |
| chacha20 | 1.00 | 1.43 | 3.68 | 1.12 | 1.04 | 3.03 | 1.05 | 3.02 |
| crc32 | 1.00 | 1.46 | 1.46 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 |
| quicksort | 1.01 | 1.71 | 1.73 | 1.03 | 1.03 | 1.04 | 1.06 | 1.06 |
| xorshift64 | 1.00 | 2.16 | 2.17 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 |
| jacobi2d | 2.09 | 8.49 | 4.29 | 0.98 | 1.75 | 1.40 | 1.75 | 1.79 |
| binary_trees | 1.00 | 1.44 | 1.44 | 0.38 | 0.85 | 0.85 | 0.91 | 0.91 |
| **geometric mean** | **1.20** | **2.10** | **1.99** | **1.00** | **1.15** | **1.15** | **1.17** | **1.18** |

Time relative to wazero's compiler (a +simd engine: wazero-compiler+simd), 2 run(s), smallest median per cell; lower is faster

| benchmark | native-novec | gcc | ours | ours+simd | ours-checked | ours-checked+simd |
|---|---:|---:|---:|---:|---:|---:|
| fib | 0.49 | 0.34 | 0.43 | 0.44 | 0.45 | 0.45 |
| sieve | 0.72 | 0.72 | 0.66 | 0.69 | 0.67 | 0.69 |
| matmul | 0.42 | 0.20 | 0.30 | 0.27 | 0.30 | 0.27 |
| nbody | 0.62 | 0.55 | 0.67 | 0.76 | 0.68 | 0.78 |
| mandelbrot | 0.80 | 0.79 | 0.79 | 0.79 | 0.79 | 0.79 |
| fannkuch | 0.70 | 0.68 | 0.68 | 0.71 | 0.70 | 0.73 |
| sha256 | 0.61 | 1.06 | 0.74 | 0.73 | 0.74 | 0.74 |
| chacha20 | 0.70 | 0.78 | 0.73 | 0.82 | 0.73 | 0.82 |
| crc32 | 0.68 | 0.69 | 0.68 | 0.68 | 0.68 | 0.68 |
| quicksort | 0.59 | 0.60 | 0.60 | 0.60 | 0.62 | 0.61 |
| xorshift64 | 0.46 | 0.46 | 0.46 | 0.46 | 0.46 | 0.46 |
| jacobi2d | 0.25 | 0.12 | 0.21 | 0.33 | 0.21 | 0.42 |
| binary_trees | 0.69 | 0.26 | 0.59 | 0.59 | 0.63 | 0.63 |
| **geometric mean** | **0.57** | **0.48** | **0.55** | **0.58** | **0.56** | **0.59** |

- chacha20's SIMD module is about 3× native on both engines (ours+simd 3.03×, wazero+simd 3.68×): LLVM's
  `-msimd128` code for it moves single lanes between vector and general registers in the rounds (`mov w12, v4.s[2]`,
  `mov v0.s[1], w9`), which no backend can undo; the scalar module is 1.04×.
- jacobi2d's checked SIMD build (1.79×) is slower than the plain one (1.40×): its v128 accesses keep explicit checks in
  the loop.

## Step 7: The crash fix validated and committed; the reference document

The `shareAddresses` fix and its regression test passed every gate, and I wrote the reference document "The AArch64
backend" (`reference/01-the-aarch64-backend.md`: target and ABI, selection with examples, immediates and addressing,
bounds checks, the SIMD mapping, the measurements and their protocol, the differences from x86-64 and RV32).

### Evidence and commits
- `scripts/05-suite.sh` (suite4): `ok npm-test: ℹ pass 248 ℹ fail 0 ℹ pass 248 ℹ fail 0`; spec-plain and
  spec-checked `v1: 18830 passed, 0 failed`, `v2: 52811 passed, 0 failed`; bench-build ok; checksums ok.
- Locally `npm test -w apps/wasm`: 248/248 in both modes (the new a64 addressing test included).
- Corpus: 3370/3370 compile and assemble, both builds (Step 6).
- Commit: "apps/wasm a64: shareAddresses takes a group's index when it rewrites it" (this step's commit, with the
  diary, tasks, scripts 06 and 07, the result files and the reference document).

### Noteworthy decisions or failures
- Shared files: none changed in Steps 4-7; everything is in `src/backend/a64/`, `test/a64.test.ts` and the ticket.
  `src/opt/` and `src/backend/common/` are untouched in the whole branch (ranges.ts used only through
  `analyzeRanges`/`Ranges.of`, clone.ts not used by the backend).

### Remaining requirements and next action
- A5 (ctk-c's output run on AArch64) is not done: it compiles and assembles; running it needs ctk-c's harness.
- Later: nbody's field adds (signed ranges, `sxtw` addressing, after CTK-013's merge), `rev` for byte swaps,
  chacha20's SIMD module.
