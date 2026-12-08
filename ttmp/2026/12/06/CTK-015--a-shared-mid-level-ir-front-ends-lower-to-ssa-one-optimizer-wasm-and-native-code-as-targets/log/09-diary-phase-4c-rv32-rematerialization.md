---
Title: 'Diary: phase 4c RV32 rematerialization'
Ticket: CTK-015
Status: active
Topics:
    - compilers
    - ir
    - architecture
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-07T13:06:40.711232898-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: phase 4c RV32 rematerialization

Item 2 of the phase 4c design (`design-doc/02-phase-4c-…md` §2, on the workbench branch at 7cfa35f): RV32
rematerialization of constants and static-data addresses, hoisting static-data high parts out of loops with the
allocator deciding, and promotion's spills in Doom's `R_RenderSegLoop`. One of three parallel phase 4c agents (the
others: the vectorizer, inlining + AArch64). Worktree `compiler-toolkit-wt/p4c-rv32-remat`, branch
`ctk-015-4c/rv32-remat` from main cd43b1d.

## Step 1: The brief, the baseline, and rematerialization in the allocator

I read the design, phase 4b's diary (Steps 4-6: t6 reuse 3ce3622, promotion 4dcc361, the board session), the trace-repl
record and the allocator, built Doom's mid with the base compiler and measured R_RenderSegLoop: 1322 instructions and 27
spill slots, as phase 4b left it. The spilled values there are not constants: 22 of the 29 spill stores are values of
globals loaded once before the loop (LICM's invariant loads) and 2 are promoted loop-carried values. So
rematerialization of constants does not touch R_RenderSegLoop; it does the rest of the program (Doom: 327 → 243 spill
slots). It is the allocator piece that the hoisting of item 2 needs, and it is in (273cca0).

### Prompt Context
**User prompt (verbatim):** "can you write up 4c with this too, in case it's not there yet? - vectorization, which is
the rest of the gap on sieve, matmul and jacobi2d; - the spills after promotion; - AArch64 timing." Then: "ok, schedule
all these, i'm ging to run errands, you can work as you want, and merge PRs once you address their code review
comments."
**Assistant interpretation:** the coordinator's brief for item 2: rematerialization in the shared allocator
(constants, s11 + constant; the same for x86-64 and AArch64 where simple), static-data high parts hoisted out of loops
with the allocator deciding, promotion's spills re-measured (and promotion limited if spills remain), a test per change,
Doom timed on the board, x86-64 timing on uu, the affected gate and Csmith. No push, PR or merge.
**Inferred user intent:** Doom's game code on the P4 closer to gcc's 9.57 ms (ctk-c: 12.47 ms).
**Commit (code):** 273cca0 — "Register allocator: rematerialize constants and fixed addresses instead of spilling them"

### What I did
- `npm install` in the worktree (node_modules was missing: "added 16 packages").
- Doom's mid with the base compiler: `node --conditions=ctk-source --stack-size=4000 apps/c/realworld/doom/build.ts
  --out /tmp/p4c-remat/doom-base` ("ctk-c 66491 lines in 32929 ms").
- `scripts/25-rv32-fn-stats.ts TREE FILE.mid NAMES [--asm] [--top N]`: script 22 for the current layout
  (packages/backend, apps/c/src/run/midfile.ts), with spill stores and reloads per function and program totals.
- Base (cd43b1d):

  | | instructions | spill slots | spill stores | reloads | frame |
  |---|--:|--:|--:|--:|--:|
  | R_RenderSegLoop | 1322 | 27 | 29 | 64 | 160 |
  | R_DrawColumn | 196 | 0 | 0 | 0 | 16 |
  | R_StoreWallRange | 1910 | 0 | 0 | 0 | 32 |
  | program (648 functions, code 591,756 bytes) | 177,576 | 327 | 583 | 1013 | |

- What R_RenderSegLoop spills (a scratch script printing each spill store's value): `{ loadk: 22, 'alui.addi': 4,
  'alui.srai': 1, 'alu.add': 2 }`. The preheader loads 27 globals (rw_stopx, the clip-array bases + 21/343, …), stores
  25 of them to slots right away, and the loop reloads them; slots 0 and 1 are a promoted loop-carried pair (rw_x and
  its update).
- The allocator (common/regalloc.ts, target.ts): `Target.remat(v)`, `rematerialize(b, v)` and `foldRemat(u, v)`. A
  spilled node that is one rematerializable value gets, at each instruction that reads it from a register, a copy right
  before (NO_SPILL), or the instruction takes it into itself (`foldRemat`); the value goes. Spill weight halved for such
  nodes. RV32: li, fli, natk, natlim, ctxaddr, and loadn/storen/storezn through a natk fold back to loadk/storek/storekz
  (the emitter's t6 sharing then applies). x86-64: imm, fimm, ctxaddr. AArch64: imm, fimm, kbase, ctxaddr.
- Test `apps/wasm/test/remat.test.ts` (the allocator's other tests, slots and regalloc-edges, are in apps/wasm, which
  has the Wasm assembler and the differential harness): 18 costly constants set before a loop that reads them all,
  beside 8 accumulators; RV32 (optimized) and x86-64/AArch64 (`opt: false`) need no slot and rematerialize; the RV32
  emulator, the interpreter and both native builds (with and without the IR optimizations) agree with the reference.
  `scriptAgrees` takes an `opt` argument for that.

### Why
- Hoisting a constant or a base out of a loop with calls is only safe for speed if the allocator can undo it where
  registers run out; with a spill, the hoist could cost a store and a reload per use.

### What worked
- Doom with 273cca0: 243 spill slots (from 327), 499 spill stores (583), 824 reloads (1013), code 591,488 bytes
  (591,756). R_RenderSegLoop unchanged (nothing rematerializable spills there). x86-64 Doom: 113 values rematerialized
  (110 imm, 3 fimm); AArch64: 70.
- `packages/backend` npm test: pass 10, fail 0; apps/wasm regalloc-edges, slots, rv32-emu: pass 54, fail 0; remat
  test: pass 5.
- Without rematerialization (stubbed to false) the test fails: `AssertionError [ERR_ASSERTION]: no spill slot` with
  `actual: 6, expected: 0` (RV32) and `x64: no spill slot` with `actual: 15` (x86-64).

### What didn't work
- The first x86-64 assertion with the IR optimizations on: `AssertionError [ERR_ASSERTION]: constants rematerialized
  (0)`; the function did not spill at all (stats `{"n":"f1","slots":0,"rounds":1,"spilled":0,…}`): the optimizer puts
  each `movabs` where it is used. With `opt: false` the constants stay before the loop and 15 are rematerialized.

### What I learned
- R_RenderSegLoop's 27 slots are LICM's invariant global loads across the colfunc calls, not promotion's values or
  constants. A reload from a slot is one `lw x, k(sp)`; the same global loaded where it is used is three instructions
  (`li t6, 4096; add t6, t6, s11; lw`) unless t6 already holds the base. So those spills cost little per use; the real
  cost is the static-data address, which is item 2's hoisting.

### What was tricky to build
- `foldRemat` must leave a store that stores the base itself as data alone (storen's second operand), and carry the
  access's register when it was precolored.

### What warrants a second pair of eyes
- natk/natlim are recomputed from s11/s10 where they are read: correct because a natk is only ever live where s11 has
  not changed since its definition (the passes that make them hold that), so the copy computes the same value.

### What should be done in the future
- N/A (next steps follow).

### Code review instructions
- `git show 273cca0`; `node --conditions=ctk-source --test apps/wasm/test/remat.test.ts`.

### Technical details
- `node --conditions=ctk-source --stack-size=4000 ttmp/…/scripts/25-rv32-fn-stats.ts . /tmp/p4c-remat/doom-base/doom.mid
  R_RenderSegLoop,R_DrawColumn,R_StoreWallRange --top 5`

## Step 2: Static-data bases (the hoisting, with the allocator deciding)

The inverse of Step 1: accesses at constant addresses above 2047 now go through a value `natk {k: hi}` = s11 + the upper
part, which the allocator keeps in a register or rematerializes, folding each access back to the old loadk/storek
(6de3371). Bases are made before call-free loops and otherwise shared from the first access along dominated, call-free
paths; none lives across a call or memory.grow, since a callee may move memory and with it s11. Doom's code shrinks by
3,025 instructions (1.7%); R_StoreWallRange by 10%. R_RenderSegLoop does not change: its loop calls colfunc and
R_GetColumn every column, so every base dies there, and its registers are full. Hoisting constants out of loops with
calls as well (relying on rematerialization) made things worse and is not in.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** work item 2 of the brief: "Hoisting static-data address high parts out of loops when
registers allow, with the allocator deciding (the inverse of point 1)".
**Inferred user intent:** fewer instructions per global access on RV32, as LLVM's hoisted `lui`.
**Commit (code):** 6de3371 — "RV32: static-data bases, s11 + upper part in a register the allocator keeps or folds back"

### What I did
- `packages/backend/src/rv32/statbase.ts` (after nataddr, before sink; option `statBase`, default with opt): natk per
  upper part in the preheader of the outermost call-free loop around such accesses (natbase.ts's `preheader`, now
  exported); then, in reverse postorder, the bases each block has on entry (the intersection over its predecessors; a
  back edge of a call-free loop keeps the header's, any other unseen edge gives none), cleared at `call`, `calli`,
  `callr`, `reloadmem`; an access with no base makes one where it is. A natk equal to one at hand (a preheader's, a native
  induction value's start) is replaced by it.
- The allocator's `rematerialize` defaults to a copy of the op with its attributes (`op.attrNames`, as sink.ts's
  clone does): `natlim` has no attributes and `b.natlim({})` would pass an object as an operand.
- Test `apps/wasm/test/statbase.test.ts`: a call-free loop over two words at 4096/4100 (one base, no constant address
  left; without the pass five accesses in the loop); a function that writes a word at 8000, grows memory by 260 pages
  and reads it again. A second instance's memory is reserved right after the first's, so the grow has to move the
  memory (with one instance the emulator's reserve found the same address again and the test passed even with the bug
  below); emulator, interpreter and both native builds agree.
- Doom, with `scripts/25-rv32-fn-stats.ts` on the same doom.mid:

  | | base cd43b1d | 273cca0 (remat) | 6de3371 (bases) |
  |---|--:|--:|--:|
  | R_RenderSegLoop | 1322 / 27 slots | 1322 / 27 | 1320 / 27 |
  | R_StoreWallRange | 1910 | 1910 | 1710 |
  | R_MapPlane | 398 | 398 | 370 |
  | R_DrawMaskedColumn | 285 | 285 | 267 |
  | R_DrawColumn | 196 | 196 | 188 |
  | R_DrawSpan | 204 | 204 | 198 |
  | program instructions | 177,576 | 177,424 | 174,399 |
  | program code bytes | 591,756 | 591,488 | 589,196 |
  | spill slots / reloads | 327 / 1013 | 243 / 824 | 243 / 824 |

### Why
- LLVM keeps Doom's global upper parts in registers (33 `lui` hoisted out of R_RenderSegLoop); ours rebuilt t6 = s11 +
  hi after every label, call and access through a register.

### What worked
- packages/backend `npm test` pass 10; apps/wasm remat, statbase, regalloc-edges, slots, rv32-emu, rv32-simd: pass 73,
  fail 0.
- Removing the clear at calls (`if (false && MOVERS.has(v.kind))`) makes the moving-memory test fail: `Error: emulator
  fault (a compiler or runtime bug): load of 4 bytes at 0x60001f40 outside memory at 0x42000072` (the base kept in s0
  across `call __ctkw_memory_grow`).

### What didn't work
- First version made a second base in the preheader although the entry's was still at hand: `actual: { far: [],
  bases: [ 0, 0 ] }, expected: { far: [], bases: [ 0 ] }`; now replaced by the one at hand.
- The first test constant `I.i32(0x9e3779b1)`: `CompileError [MalformedError]: integer too large` (sleb of a positive
  value above 2^31); `| 0`.
- Hoisting costly constants out of loops with calls too (legal/hoist.ts without its call-free filter), counting on
  rematerialization: R_RenderSegLoop 27 → 31 slots, 64 → 72 reloads; program 174,399 → 175,097 instructions, 243 →
  269 slots. The allocator spills other values for the hoisted constants (cost per degree does not see that a
  constant is cheaper to recompute than a value is to reload when the constant is read often). Reverted.

### What I learned
- R_RenderSegLoop's loop calls R_GetColumn (f459, which can reach Z_Malloc and so memory.grow) and colfunc every column:
  nothing s11-relative survives an iteration there, unlike LLVM's absolute `lui`. Under the rule that s11 may move at
  any call, the base is rebuilt after each call, as t6 was.

### What was tricky to build
- Correctness of sharing: a base is valid at a point if on every path the last definition came after the last call; the
  forward intersection computes that, with back edges of call-free loops kept optimistic (nothing kills inside) and
  all other back edges pessimistic.

### What warrants a second pair of eyes
- The dedupe of an existing natk by an equal base at hand (`v.replaceUses(h)`): valid by the argument above, also for a
  native induction value's start (nativ.ts) whose uses are edge arguments.

### What should be done in the future
- A spill heuristic that knows rematerialization is cheap per use (LLVM weighs remat candidates lower and splits live
  ranges); then constants could leave loops with calls too.

### Code review instructions
- `git show 6de3371`; `node --conditions=ctk-source --test apps/wasm/test/statbase.test.ts`.

### Technical details
- Experiment: `sed -i 's/const callFree = new Set(loops.filter(…)));/const callFree = new Set(loops);/'
  packages/backend/src/rv32/legal/hoist.ts`, then script 25; restored from a copy.

## Step 3: Promotion's spills re-measured, and FixedMul's multiply

Item 3 of the brief: R_RenderSegLoop still has 27 spill slots after Steps 1-2. They are not what limiting promotion
would remove for a gain: 25 are LICM's loads of globals the loop only reads (hoisted once promotion removed the stores
that could alias them), 2 a promoted pair. A spilled hoisted load costs one `lw x, k(sp)` per use; the same global
loaded where it is used costs one `lw` through a base at best (and the base is rebuilt after each of the loop's calls),
three instructions without one. Phase 4b's board A/B is the measurement of "no promotion" (12.71 ms against 12.47 ms):
hoisting and spilling wins. So I did not limit promotion. Looking for what the loop does pay, I found FixedMul's 64-bit
multiply legalized with the general sequence; two sign-extended words need only `mul` and `mulh` (d028039). That also
frees the sign words' registers: R_RenderSegLoop 27 → 25 slots.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** "Re-measure promotion's spills in R_RenderSegLoop (27 spill slots before). If spills
remain, limit scalar promotion to the free callee-saved registers across the loop's calls."
**Inferred user intent:** fewer spill costs in Doom's per-column loop.
**Commit (code):** d028039 — "RV32: i64.mul of two sign-extended words takes mulh for the high word (zero-extended:
mulhu)"

### What I did
- Classified the spill stores (Step 1): `{ loadk: 22, 'alui.addi': 4, 'alui.srai': 1, 'alu.add': 2 }` — the preheader
  loads rw_stopx, the clip arrays' bases (+21, +343: `addi`), markfloor/markceiling/segtextured, etc., and stores them
  to slots; the loop reloads each where it is used. The `srai` is `x >> 31`, the sign word of an i64.extend_i32_s.
- In the asm, FixedMul in the loop: `srai a3, a5, 31; mul a4, a5, a2; mul a2, a3, s5; mul a3, a5, s5; add a4, a4, a2;
  mulhu a2, a5, s5; srli a3, a3, 16; add a2, a2, a4; slli a2, a2, 16; or a3, a3, a2` with the other sign word spilled.
- rv32/legal/i64.ts `i64.mul`: when both pairs are sign extensions (hi = `i32.shr_s lo, 31`) the high word is
  `rv.mulh(al, cl)`; when both high words are the constant 0, `rv.mulhu`.
- Test `apps/wasm/test/rv32-mulh.test.ts`: `(int64)a * b >> 16` and `(uint64)a * b >> 32` over 11 words (signs, extremes):
  the code has `mul, mul, mulh` and `mul, mulhu`, and the emulator gives the interpreter's outcomes.

### Why
- The spills are the cheap kind; the multiply is a per-call cost in every FixedMul (R_MapPlane, R_ScaleFromGlobalAngle,
  the texture column in R_RenderSegLoop, the game logic).

### What worked
- Doom: 174,399 → 173,579 instructions; R_RenderSegLoop 1320 → 1301 instructions, 27 → 25 slots, 64 → 62 reloads,
  frame 160 → 144; R_MapPlane 370 → 336; R_StoreWallRange 1710 → 1655; code 589,196 → 586,396 bytes; spill slots
  program-wide 243 → 240.
- Without the change the test fails: `AssertionError [ERR_ASSERTION]: fixed: a * b (x * k), lo and mulh` (actual
  `mul, mul, mul, mul, mulhu`). apps/wasm rv32-legalize + legalize: pass 15.

### What didn't work
- N/A

### What I learned
- The "promotion's spills" were the price of a win, not a loss: the reloads replace global loads one for one.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- `sext32` recognizes the pair only by its shape (`i32.shr_s lo, 31` with lo the pair's own low word), which is what
  i64.extend_i32_s makes; any other source of that shape is a sign extension too.

### What should be done in the future
- Limiting promotion, if ever, should be judged on the board against these numbers, not by spill counts.

### Code review instructions
- `git show d028039`; `node --conditions=ctk-source --test apps/wasm/test/rv32-mulh.test.ts`.

### Technical details
- N/A

## Step 4: Doom on the board, with frame hashes

One board session (lease p4c-rv32, 13:28-13:50): my firmware flashed with `app-flash`, the playable images timed A/B
(base cd43b1d against this branch) twice, gcc's reference once, and, new, Doom's frame hashes on the board: the
headless program of the realworld manifest compiled by each tree's RV32 backend and run as a WASI command. Both print
the native reference's `final 2702 a565931c`. Game time: 12.46 ms a frame (base) → 12.30 ms (6de3371) → 12.21 ms
(d028039), against gcc's 9.52 ms: 1.31× gcc → 1.28×. The runs repeat to the realtic (1138 and 1162 twice each).

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** the brief's measure: Doom's timedemo A/B (freedoom2 DEMO1, panel off) as phase 4b's
board session, with the frame hashes equal.
**Inferred user intent:** know what the RV32 changes are worth on the hardware, and that they are correct there.
**Commit (code):** N/A (measurement; scripts 25 and 26 are in the diary commit)

### What I did
- Firmware: `source ~/esp/esp-idf-5.4.2/export.sh; cd apps/wasm/p4/firmware; idf.py -B build-doom -D P4_DOOM=1 -D
  P4_NATIVE_BENCH=OFF -D SDKCONFIG=build-doom/sdkconfig -D SDKCONFIG_DEFAULTS="sdkconfig.defaults;../../../c/realworld/
  doom/p4/sdkconfig.doom" build`, then the same with `-p /dev/serial/by-id/usb-1a86_USB_Single_Serial_5B61091051-if00
  app-flash` ("Wrote 924960 bytes … Hash of data verified."). No --force; the partition table untouched.
- Images: a scratch worktree `../p4c-remat-base` (detached at cd43b1d, `npm install`) for the base;
  `p4.ts build` in each tree, the base's copied as `apps/c/out/doom/doom-noopt.rv32.{img,json}`; `p4.ts put`.
- `p4.ts timedemo --no-lcd --image doom|doom-noopt`, `p4.ts gcc-timedemo --no-lcd`.
- `scripts/26-p4-doom-hashes.ts`: `mid` (the headless program by this tree's ctk-c), `image TREE MID PREFIX` (that
  tree's RV32 backend), `run PREFIX` (puts the image and `undefined/freedoom2-demo1.txt`, then `w wasi-root /sd/doom`,
  `w wasi doom -iwad freedoom2.wad -timedemo demo1 -nogui -ctkquiet -ctkskip undefined.txt`, `w load`, `w inst`, `w call
  _start`, and prints the `timed`, `final` and `digest` lines).
- Record: `various/mid4c-timing/p4c-rv32-board-doom.txt`.

  | image | realtics | fps | game ms/frame | × gcc |
  |---|--:|--:|--:|--:|
  | base (cd43b1d) | 1162, 1162, 1162 | 80.24 | 12.46 | 1.31 |
  | 6de3371 (remat + static-data bases) | 1147 | 81.29 | 12.30 | 1.29 |
  | d028039 (+ mulh) | 1138, 1138 | 81.93 | 12.21 | 1.28 |
  | gcc -O2 (gccdoom) | 888 | 105.00 | 9.52 | 1.00 |

  (2664 gametics; the base agrees with phase 4b's 12.47 ms.)
- Frame hashes on the board: d028039's headless image `exit 255; 96.1 s`, `timed 2664 gametics in 2703 realtics
  (34.495007 fps)`, `final 2702 a565931c`, digest 300 `788f96db` (the manifest's rv32emu check); the base's: `exit 255;
  99.5 s`, the same `timed` and `final` lines. Both equal the manifest's reference.

### Why
- The board is the check that counts for RV32 code; the frame hashes make it a correctness check too, not only a
  timing.

### What worked
- Everything above; the timedemo runs are deterministic to the realtic on this firmware.

### What didn't work
- The first `26-p4-doom-hashes.ts run` (in the background) stopped in `put`: `Error: recv: no result at put
  (…/apps/c/realworld/doom/p4.ts:116:27)`. `p4.ts put` right after worked, and the same upload in the next run
  ("on the card already" afterwards), so a transient of the serial upload.
- `Error: no board function for wasi_snapshot_preview1.poll_oneoff`: the headless program imports nanosleep's
  poll_oneoff, which the firmware lacks. Bound to proc_exit: `incompatible import type:
  wasi_snapshot_preview1.poll_oneoff is [i32] -> [], not [i32 i32 i32 i32] -> [i32]`. Bound to fd_write (the same
  type); the deterministic clock never sleeps, and counts the sleeps asked for, so the digests do not depend on it.

### What I learned
- Doom's frame hashes can be checked on the board with the existing WASI runner; about 100 s per demo.

### What was tricky to build
- Output arrives as `#O FD TEXT` pieces; lines are rebuilt per fd before matching.

### What warrants a second pair of eyes
- The poll_oneoff binding in script 26 (fd_write): harmless only because the deterministic clock never sleeps.

### What should be done in the future
- A firmware poll_oneoff (or a `-ctk` option that leaves nanosleep out) would make the binding unnecessary.

### Code review instructions
- `various/mid4c-timing/p4c-rv32-board-doom.txt`; `scripts/26-p4-doom-hashes.ts`.

### Technical details
- `node --conditions=ctk-source --stack-size=4000 ttmp/…/scripts/26-p4-doom-hashes.ts run /tmp/p4c-remat/img/hlnew2`

## Step 5: Validation — targeted gate, Csmith, x86-64 kernels, x86-64 and AArch64 spill counts

The shared allocator change (Step 1) reaches x86-64 and AArch64, so they were checked and measured: the native spec
suites, the bench checksums and Doom's rung pass on uu (and the bling part of an affected gate on AArch64), Csmith
agrees 337/337 natively against gcc, and the kernel timing on uu shows no slowdown (ctkc 1.132 → 1.128 × clang, ours
1.105 → 1.103, in the same run). Doom's spill slots drop on x86-64 (643 → 536) and AArch64 (262 → 181).

### Prompt Context
**User prompt (verbatim):** see Step 1. The coordinator, mid-task: "A correction to your brief, after the user asked
"are we overtesting again?". Yes, we were. … phase 4c is ONE PR built from three branches. … If you have one running,
let it finish and keep its result. … Don't start another unrestricted `gate affected` or `gate full`. … Run only what
your change reaches: packages/backend's tests; targeted suites via `npm run gate -- full --hosts uu --suites <...>`: the
spec native suites and the bench checksums, since the shared allocator affects x86-64; Doom's rung natively; Csmith on
your final tree; the board session. The coordinator runs the single full gate on the combined 4c branch."
**Assistant interpretation:** stop the full-scope gate, run the targeted suites on uu instead.
**Inferred user intent:** no duplicate full gates across the three 4c branches.
**Commit (code):** N/A

### What I did
- `npm run gate -- affected --base cd43b1d` (started before the correction, on d028039): its bling half ran and passed
  (spec/native, spec/native-checked, spec/rt-native: v1 18830, v2 52811; bench: every build 13; test/apps/wasm 266/266);
  its uu half waited 45 minutes for a slot (other agents' full gates held both) and had not started when the
  correction came, so I stopped it (verdict `gate affected: FAIL: … 35 failing verdicts` — all `not run: interrupted`
  on uu) and ran the targeted suites instead:
  `npm run gate -- full --hosts uu --suites spec/native,spec/native-checked,spec/rt-native,bench,realworld/doom/native,
  test/packages/backend,test/apps/wasm` →
  `gate full: PASS: 7 jobs on uu, 25 records, 215657 passed, 4630 skipped; 10 min 52 s; tree f57c012f2ea4 (HEAD 25f3ccb)`
  (log `various/mid4c-timing/p4cr-gate-uu-targeted.log`; Doom: `doom/native 8, doom/ref 9`).
- Csmith: `scripts/18-uu-csmith-detached.sh start . p4cr-cs p4cr-cs1 4500000 200 2` (results in
  `~/ctk-uu/results/p4cr-cs1-p{0,1}`, private): `200 generated, 28 discarded, 172 agreed, 0 differed, 0 UBError, 0
  crashed, 0 refused, 0 timed out` and `200 generated, 35 discarded, 165 agreed, 0 differed, …` — 337 agreed, 0 differed.
- Kernels: base objects built by `scripts/16-uu-bench-detached.sh start ../p4c-remat-base p4cr-base p4cr-k0 --builds
  clang,ours,ctkc --rounds 1 …` and copied to `~/ctk-uu/results/p4cr-k0-objs`; then `… start . p4cr p4cr-k1 --builds
  clang,ours,ctkc --rounds 3 --work /home/manuel/ctk-uu/results/p4cr-k1-work --extra ours-base=…/p4cr-k0-objs/ours
  --extra ctkc-base=…/p4cr-k0-objs/ctkc`. CPU 15 at 3782-3796 MHz, other reserved CPUs at most 1.1 % busy. Record
  `various/mid4c-timing/p4cr-k1.{md,json,csv,state.txt}`.

  | geometric mean × clang | ours | ctkc |
  |---|--:|--:|
  | base cd43b1d | 1.105 | 1.132 |
  | d028039 | 1.103 | 1.128 |

  Per kernel the two agree within 1 % except jacobi2d (ours 1.29 → 1.25) and binary_trees (ctkc 0.79 → 0.76, a noisy
  cell); none slower by more than 1 %.
- Doom's mid through each tree's native backends (a scratch script summing `stats`): x86-64 643 → 536 spill slots
  (751 → 640 values spilled; 113 rematerialized), AArch64 262 → 181 (264 → 182; 70 rematerialized).

### Why
- The allocator is shared; RV32's gate is the board (Step 4), x86-64's and AArch64's are these.

### What worked
- All of the above.

### What didn't work
- The first base kernel run passed `--work '~/ctk-uu/results/p4cr-k0-work'` quoted: script 16 quotes its arguments
  with `printf %q`, so the run made a directory literally named `~` inside its copy
  (`/home/manuel/ctk-uu/p4cr-base/~/ctk-uu/results/p4cr-k0-work`); I copied the objects out and used absolute paths.

### What I learned
- The gate's two uu slots are not first come, first served in practice: runs started after mine took them.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- N/A

### What should be done in the future
- The program timing (p4cr-p0 base, p4cr-p1 this branch: `--workloads programs --builds clang,ctkc --rounds 2`) is
  queued behind other timed runs; see the next step.

### Code review instructions
- `various/mid4c-timing/p4cr-k1.md`, `p4cr-gate-uu-targeted.log`.

### Technical details
- `ssh manuel@uu.local 'grep "^csmith:" ~/ctk-uu/results/p4cr-cs1-p*.log'`

## Step 6: x86-64 program timing, and where item 2 stands

The real-world programs on uu, base (cd43b1d, run p4cr-p0) and this branch (d028039, p4cr-p1), 2 rounds each, back to
back on CPU 15 (3793-3797 MHz, other reserved CPUs at most 1.3 % busy): ctk-c's geometric mean over clang 1.468 →
1.480, but clang's own cells moved between the two runs (embench nbody 16.4 → 14.1 ms); ctk-c's own times, new over
base, have a geometric mean of 0.994. Beyond ±2 %: micropython +3.5 % (3929 → 4065 ms), micropython-nothrow +2.8 %
(1024 → 1052 ms) slower; embench nbody −8.6 %, cubic −4.7 %, st −4.8 % faster. The MicroPython slowdown is a finding I
did not explain: the shared allocator's choices changed there (rematerialized constants have half the spill weight, so
another value can stay in a register while a constant is recomputed at every use in the interpreter loop).

### Prompt Context
**User prompt (verbatim):** see Step 1 (and the coordinator's correction in Step 5)
**Assistant interpretation:** the x86-64 timing of kernels and programs, since the allocator is shared; report any
slowdown.
**Inferred user intent:** know that the RV32 work costs x86-64 nothing, or what it costs.
**Commit (code):** N/A

### What I did
- `scripts/16-uu-bench-detached.sh start ../p4c-remat-base p4cr-base2 p4cr-p0 --workloads programs --builds clang,ctkc
  --rounds 2` and `… start . p4cr2 p4cr-p1 …` (the same); fetched to `various/mid4c-timing/p4cr-p{0,1}.*`; compared the
  JSON cells (ctkc medians, new over base) with a few lines of Python.
- Removed the scratch worktree `../p4c-remat-base` (`git worktree remove --force`).

### Why
- A shared allocator change is measured on every target it reaches.

### What worked
- Kernels (Step 5) and programs: no broad slowdown.

### What didn't work
- N/A

### What I learned
- Between two program runs minutes apart, clang's cells move by up to 14 % (embench nbody): ratios over clang from
  separate runs are not an A/B; the build's own times are.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- MicroPython's +3 %: whether it is the halved spill weight (a remat-aware weight that counts uses per loop depth
  against reloads would be the fix), or noise; a perf diff of its interpreter loop would tell.

### What should be done in the future
- Item 2's remaining gap in R_RenderSegLoop: a static-data base cannot cross the loop's calls because any call may move
  memory (s11). A whole-program "may grow memory" analysis of callees (direct calls, and call_indirect through the
  table's functions of the type) would let bases live across calls that cannot, as LLVM's absolute `lui` do.
- A spill heuristic that knows rematerialization is cheap per use; then constants could also leave loops with calls
  (Step 2's failed experiment).
- Limiting promotion: not done (Step 3); the board says promotion and its spills win.

### Code review instructions
- `various/mid4c-timing/p4cr-p0.md`, `p4cr-p1.md`.

### Technical details
- Commits of this branch: 273cca0 (allocator rematerialization), 6de3371 (static-data bases), d028039 (mulh), and the
  diary commits.
