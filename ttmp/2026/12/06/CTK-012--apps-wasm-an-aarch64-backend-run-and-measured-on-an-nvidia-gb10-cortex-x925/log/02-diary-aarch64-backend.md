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
