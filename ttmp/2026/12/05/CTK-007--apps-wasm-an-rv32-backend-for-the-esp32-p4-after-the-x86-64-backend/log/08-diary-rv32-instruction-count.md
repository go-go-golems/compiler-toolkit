---
Title: 'Diary: rv32 instruction count'
Ticket: CTK-007
Status: active
Topics:
    - compiler
    - wasm
    - riscv
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Phase R5 of CTK-007: fewer instructions where the RV32 backend trails native gcc on the ESP32-P4. Eight compiler changes (frameless base cases, shared and hoisted native addresses, implied checks left out, deeper inlining, sinking, native induction values) take ours from 1.07x to 0.993x native on the board (0.927 of R4; WAMR AOT 1.60x), all checksums equal; bench/results/2026-12-06-picocalc-p4-ours-r5.md."
LastUpdated: 2026-12-06T05:15:00-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: rv32 instruction count

The diary of phase R5 of CTK-007: after R4 our RV32 code runs at 1.07x native on the PicoCalc's ESP32-P4 (geomean
over 13 benchmarks; WAMR AOT 1.60x), and instructions per cycle already match native's, so what remains is
instruction count: binary_trees runs 2.23x native's instructions, fannkuch and quicksort 1.24x. Kept by the R5 agent
in the worktree `compiler-toolkit-wt/rv32-r5`, branch `ctk-007/rv32-r5` (from `ctk-007/rv32-r4` at 076053c). Steps are
chronological (oldest first), as in diaries 04-07.

## Step 1: The brief and what R4 left

I read the brief and the documents it names, and planned the night from R4's ranked list. Nothing was changed in this
step.

### Prompt Context
**User prompts (verbatim), as relayed by the coordinator:**
1. "I want to build a competitive with wazero WASM to riscv32 compiler, using our toolkit. How?"
2. "ik'm going to sleep and was looking for something for you to do wuntil tomorrow  moniing, so do a good job"

**Assistant interpretation:** Phase R5: reduce the instruction count of the RV32 backend's code where it is furthest
from native (binary_trees 1.93x, fannkuch 1.25x, quicksort 1.25x on the board) without regressing the others. Fix
`p4.ts ours-suite` first so it never overwrites a committed results file. Candidates, by R4's ranking: the native
address as an IR value (shared between a load and a store, kept across calls and hoisted where s11 cannot change),
loop versioning for converging induction variables (shared `src/opt/`), binary_trees' frameless base cases and second
check, quicksort's sentinel scans, Zcmp push/pop after a microbenchmark, hardware loops only if ESP-IDF 5.4.2 saves
their state across preemption. Every change on the P4 cycle model; kept changes on the board in groups (lease,
app-flash only, no --force); a final table native / WAMR AOT / R3 / R4 / R5; gates per change; stop by about 07:30.
**Inferred user intent:** A Wasm-to-RV32 compiler that is competitive with native code on the target, validated on
the real chip, with an honest record ready for review in the morning.
**Commit (code):** N/A

### What I did
- Read R4's diary (`log/07-diary-rv32-quality.md`, all steps, especially Step 12's "what remains" and the board
  instret ratios), R3's diary (`log/06-diary-rv32-on-the-board.md`) for the board tooling (`72-r3-firmware.sh`,
  `p4.ts ours-build`/`ours-suite`), `reference/02-the-rv32-runtime-abi.md` (s9-s11, memory growth and the s11
  reload rule), `reference/03-esp32-p4-hp-core-instruction-set-probe.md` (Zcmp yes, hardware loops yes with
  `HWLP_STATE` and `SOC_CPU_HAS_HWLOOP_STATE_BUG` to respect), `apps/wasm/bench/results/2026-12-06-picocalc-p4-ours-r4.md`,
  `packages/rv32/README.md` and the root `AGENTS.md`.
- Read the measuring scripts: `80-gates.sh`, `81-model-bench.ts` (n = P4 n / 8, `--base`, `--emit-img`,
  `--img-dir`), `82-model-compare.ts`, `60-rv32-disasm.ts`, `84-board-vs-model.py`, `85-r4-table.py`.
- `npm ci`: "added 10 packages, and audited 17 packages in 682ms".

### Why
- R4's Step 12 already located the remaining instructions in the listings; R5 starts from there.

### What worked
- N/A (reading).

### What didn't work
- N/A

### What I learned
- The ABI rule that limits candidate 1: s11 (membase) is reloaded after `memory.grow` and after every call through a
  function object; a direct call can reach a `memory.grow`, so a native address computed before such a call is stale
  after it on a runtime that moves memories (the P4 runtime does, when a memory outgrows its MMU slot).

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- N/A

### What should be done in the future
- N/A

### Code review instructions
- N/A

### Technical details
- R4's board instret ours/native (session 2): binary_trees 2.23, fannkuch 1.24, quicksort 1.24, crc32 1.16, sieve
  1.47 (sieve is PSRAM-store bound: 84 % of its model cycles), the others 0.83-1.02.

## Step 2: p4.ts never overwrites a results file; the R4 baseline on the model

`p4.ts ours-suite` wrote `apps/wasm/bench/results/<today>-picocalc-p4-ours-runs.json` unconditionally, and R4's
sessions overwrote R3's committed file with it (R4 restored it by hand each time). Every results file p4.ts writes now
goes through `freshPath`: if `<name>.json` or its `.md` exists, it writes `<name>-2.json`, `-3`, ..., as `bench/run.ts`
does; `ours-suite` (and `engines`) also take `--out FILE`, which goes through the same rule. Then the P4-sized modules
were rebuilt and R4's last build re-run on the model as R5's baseline.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** The brief's "fix that tool first ... in its own small commit".
**Inferred user intent:** Board sessions that cannot destroy committed measurements.
**Commit (code):** ffbad2b — "apps/wasm p4.ts: never overwrite a results file (-2, -3 as bench/run.ts); ours-suite --out FILE (CTK-007 R5)"

### What I did
- `apps/wasm/p4/host/p4.ts`: `freshPath(base)` (taken when the .json or the .md exists); used by `resultPath`
  (suite), `engines`, `engines-report`, `ours-suite`, `ours-report`; usage comment updated.
- `npx tsc -p apps/wasm/p4/tsconfig.json`: no errors. The function itself checked in a scratch copy: base, then
  `-2` once base exists, then `-3` once `-2.md` exists.
- `p4.ts wasm-build` (after the machine-sharing wait; 03:22:59): the 13 modules, each byte-identical to R4's
  (`cmp` against `rv32-r4/apps/wasm/p4/build/wasm/*.wasm`, read only).
- `81-model-bench.ts --out various/r5-model/00-r4.json --base various/r4-model/11-x0.json` (1:54): every benchmark
  1.000 in cycles and instret, checksums equal: the R4 head reproduces R4's last model run.

### Why
- The board sessions of R5 write with `--out various/r5-board/...`; the fallback still cannot overwrite.

### What worked
- As above.

### What didn't work
- N/A

### What I learned
- N/A

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- An explicit `--out` that exists also gets `-2`: never an overwrite, even when asked.

### What should be done in the future
- N/A

### Code review instructions
- `apps/wasm/p4/host/p4.ts` (`freshPath` and its five callers).

### Technical details
- Model baseline (n = P4 n / 8), Mcycles / Minstret: fannkuch 121.57 / 110.35, quicksort 52.65 / 43.24,
  binary_trees 725.96 / 528.84 (`various/r5-model/00-r4.json`).

## Step 3: binary_trees' base cases without a frame (entry values split at the branch)

R4 left binary_trees' base cases framed: bottom_up allocates the node in its entry block and both paths store
through it; check() loads node->left in its entry and branches on it. On the recursive path those values live across
calls, so the allocator gave them callee-saved registers, and the base case, reading them too, needed the stack
check, five saves and five restores to return. `backend/rv32/wrapsplit.ts` copies such a value at the top of each
call-reaching successor of the entry (a `split`, which the allocator does not coalesce) and renames the uses there;
the original then gets a caller-saved register, and R4's shrink-wrapping leaves the frame out of the base case.
bottom_up(0) is 13 instructions instead of 27, check(leaf) 6 instead of 20. Model: binary_trees 0.800 in cycles,
0.762 in instructions; the other 12 benchmarks 1.000.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Brief candidate 3a: split the entry block's live ranges so that binary_trees' base
cases run without a frame.
**Inferred user intent:** Fewer instructions per call where we trail native most (binary_trees 2.23x native's).
**Commit (code):** c4d940e — "apps/wasm rv32: entry values split at the entry's branch, so base cases run without a frame (CTK-007 R5)"

### What I did
- Listings (`scripts/60-rv32-disasm.ts` on `p4/build/wasm/binary_trees.wasm`): bottom_up's leaf path ran
  `lw t6,20(s9); addi sp; bltu; 5 x sw; ...; 5 x lw; addi sp; ret` around 6 instructions of work.
- `wrapsplit.ts` (machine IR, after scheduling, before allocation): only when the entry needs no frame and a
  successor of it reaches a `ret` without a call. For each call-reaching successor S (an edge of its own when S has
  other predecessors, e.g. a loop header), each entry value that is used on S's side across a call (a use in
  another block, after a call in S, or as an edge argument, which becomes a parameter the allocator would coalesce
  with it) gets `split` (or a new `li`/`ctxaddr`) at S's top; uses in blocks S dominates read it. Values with uses
  in a join of both sides are left alone.
- `ir.ts`: op `split` (a copy without the allocator's `copy` flag); `emit.ts`: emitted as `mv`/`fmv.s`.
- `compile.ts`: `wrapSplit` option (default: opt), after `schedule`.
- Test in `rv32-emu.test.ts`: binary_trees' check() shape; check(leaf) at most 6 instructions with the pass and
  more than 12 without; results equal both ways.
- Model `various/r5-model/01-wrapsplit.json` against `00-r4.json`.
- Gates (`80-gates.sh rv32 rv32-emu test`, 03:32-03:35): rv32 and rv32-emu "v1: 18830 passed, 0 failed; v2: 27343
  passed, 0 failed"; test, after the fix below, all pass (wasm 169/169 in both modes).

### Why
- On the machine IR rather than in the shared allocator: the allocator stays target-independent, and the split is
  only worth its move where the emitter can then drop a frame.

### What worked
- Model (n = P4 n / 8): binary_trees 725.96 -> 581.05 Mcycles (0.800), 528.84 -> 403.19 Minstret (0.762);
  quicksort 52.65 -> 52.66 (a split that buys nothing there); the others identical in cycles.

### What didn't work
- First version: check() unchanged. Its recursive side is a loop whose header takes node->left as a parameter; the
  use was the jump's edge argument in S, which my "lives across a call" test did not count, and the allocator then
  coalesced the value with the header's callee-saved parameter. Edge arguments now count as living across.
- `npm test` failed at the type check: `src/backend/rv32/wrapsplit.ts(88,97): error TS2345: Argument of type
  'Block<any> | null' is not assignable to parameter of type 'Block<any>'.` (`u.block` is nullable); fixed with
  `u.block!` and the test gate rerun.

### What I learned
- After this change bottom_up's leaf is `lw; addi; sw; addi; beqz` (the allocation) and `bgeu; add; sw zero; bgeu;
  add; sw zero; mv; ret`: the remaining waste there is the second check and add (Steps 4 and 5).

### What was tricky to build
- Uses through block parameters: what matters is the coalescing, not the liveness of the value itself.

### What warrants a second pair of eyes
- `wrapsplit.ts`'s conditions for splitting: a missed case costs only the frame on a base case, a needless split
  one move on the recursive path; correctness does not depend on them (the copy holds the same value).

### What should be done in the future
- N/A

### Code review instructions
- `apps/wasm/src/backend/rv32/wrapsplit.ts`; `compile.ts`; the last tests of `test/rv32-emu.test.ts`.

### Technical details
- Profile after Steps 3-4 (`scripts/90-pc-profile.ts binary_trees`): 395.7 M instructions at n = 1; bottom_up 62.5 %
  (the frameless leaf 7.4 M times, 12 instructions), check 37.4 %.

## Step 4: Native addresses shared by the accesses of a block

Every access computed its native address in t6 (`add t6, s11, x; lw rd, off(t6)`), so a load and a store of one
address, or the accesses of one base at several folded offsets, each paid the add. `backend/rv32/nataddr.ts` makes one
`nat` value (`add rN, s11, x`) per address register and block when two or more accesses use it, and the accesses go
through it (`loadn`, `storen`, `storezn`). A group ends at every call and `reloadmem`, where s11 may change. fannkuch's
swap loop is 14 instructions instead of 16. Model: fannkuch 0.925, sha256 0.967, chacha20 0.976, binary_trees 0.987,
sieve 0.992, matmul 0.992; geomean 0.987.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Brief candidate 1 (the native address as an IR value), the part within a block.
**Inferred user intent:** Fewer address instructions in the hot loops.
**Commit (code):** 7e694fe — "apps/wasm rv32: accesses of one block through one address register share s11 + x (CTK-007 R5)"

### What I did
- `nataddr.ts` (after selection, before scheduling), ops `nat`, `loadn`, `storen`, `storezn` (`ir.ts`, `emit.ts`);
  the scheduler moves `nat` and `loadn` like `load` (`sched.ts`); `nat` option in `compile.ts`.
- Test in `rv32-emu.test.ts`: a swap makes two `nat` values, none without the pass, none when a call separates
  two loads of one address; results equal.
- `scripts/90-pc-profile.ts` (new): the instructions executed per pc of a benchmark on the emulator, as a listing of
  the hot functions (2.5 s for quicksort at n / 8).
- Model `02-nat.json` against `01-wrapsplit.json`; gates 03:45-03:48.

### Why
- As a machine value after selection: the allocator then gives the address a register for as long as the block needs
  it, and only where it is shared (a single access keeps the t6 form, which needs no register).
- Not across calls: a direct call can reach memory.grow, which moves s11 (the ABI's reload rule).

### What worked
- Model: fannkuch 121.57 -> 112.50 Mcycles; sha256, chacha20, matmul, jacobi2d, nbody, sieve and binary_trees
  0.967-0.997; quicksort, crc32, fib, mandelbrot, xorshift64 1.000. Checksums equal.
- Gates: rv32-emu and rv32 "v1: 18830 passed, 0 failed; v2: 27343 passed, 0 failed"; test all pass (wasm 170/170
  both modes) after the fix below.

### What didn't work
- R4's test "stores of the constant 0 store x0" failed: `AssertionError [ERR_ASSERTION]: no store of x0 in the
  image`. It looked for the exact words `sw zero, 0(t6)` and `sb zero, 5(t6)`; the stores now go through a shared
  native address register. The test now looks for an sw and an sb with rs2 = x0 through any base, at every halfword
  of the image.

### What I learned
- quicksort gains nothing: its swap's loads happen in the scan loops, the stores in another block.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- The group boundary (`MOVES_BASE`: call, calli, callr, reloadmem). Helpers and runtime calls also end a group
  (they are `call`s), which is conservative.

### What should be done in the future
- Across blocks and calls where no call can grow memory (a module without memory.grow): binary_trees' node stores
  around the recursive calls, quicksort's swap after the scans.

### Code review instructions
- `apps/wasm/src/backend/rv32/nataddr.ts`; `ir.ts`, `emit.ts` (nat, loadn, storen, storezn), `sched.ts`.

### Technical details
- fannkuch's flip loop now: `bgeu t4,s10; add s2,s11,t4; lw s1,0(s2); bgeu t3,s10; add s0,s11,t3; lw t1,0(s0);
  sw t1,0(s2); sw s1,0(s0); addi t4,4; addi t3,-4; addi a3,-1; addi t1,t2,1; blt t2,a3; mv t2,t1` (4.54 M of its
  101.3 M instructions are this loop's iterations: 63 %).

## Step 5: A check implied by an earlier fast test of the same register

memcheck's fast test `bgeu x, s10` proves u32(x) + 8 <= memsize, more than a 4-byte access needs, and memory never
shrinks: a later check of the same register whose items lie in those 8 bytes passes whenever the first fast test did.
The bounds-check passes cannot merge such checks when a store or a call sits between them (a trap must come after the
store). The emitter now leaves the later check out of the straight-line code and lets the first check's slow path (its
fast test failed, its exact test passed) go on in a cold copy of the code up to the last check left out, with those
checks in full. binary_trees' leaf is `bgeu; add; sw zero; sw zero; mv; ret`. Model: binary_trees 0.965, sieve 0.995.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Brief candidate 3b: drop the second bounds check on a node whose first check covers it.
**Inferred user intent:** Fewer instructions per node in binary_trees.
**Commit (code):** d7486a4 — "apps/wasm rv32: a check that an earlier fast test of the same register implies is left out (CTK-007 R5)"

### What I did
- `emit.ts`: per block, `findRegions` pairs a fast-form memcheck (K <= 8, or K up to the declared minimum: the fast
  test proves max(K, 8) bytes) with the later checks of the same value whose items lie within; regions do not
  overlap. The dropped checks emit nothing; the first one's slow path jumps to a cold copy (`mcopy`) of the values
  up to the last dropped check (with them, in full), which jumps back to a label after it (`mr`). The copy is
  emitted into its own buffer, so that the slow paths of checks inside it go to the cold section first.
- `shareChecks` option (compile.ts -> module.ts -> EmitContext; default: opt).
- Test in `rv32-emu.test.ts`: `put2(p, a, b)` (two stores, so two checks the passes cannot merge): one bgeu fewer
  executed in bounds; at p = 65532 the first store is done and then the trap comes (the copy's path); at 65536 the
  trap; the same with and without.
- Model `03-sharecheck.json` against `02-nat.json`; gates 03:49-03:50 (rv32-emu, rv32: 18830 / 27343, 0 failed;
  test: all pass, wasm 171/171 both modes).

### Why
- A machine-level copy is simple after allocation: straight-line values, each re-emitted by `instr`. The IR-level
  alternative (versioning a region on `inbounds`) costs a 7-instruction test.

### What worked
- binary_trees 573.52 -> 553.21 Mcycles (0.965); sieve 0.995; the others 1.000.

### What didn't work
- My first test counted `bgeu`s in the function's code: 2 both ways, because the copy (cold) holds the second check
  in full. The test now counts executed instructions.

### What I learned
- A first naive copy that wrote to `cold` directly would have fallen into the slow path of a check inside the copy
  (memcheck emits its slow path before its fast test); hence the separate buffer.

### What was tricky to build
- Ordering of cold code: the slow path of check 1 is emitted before its fast test, the copy after it.

### What warrants a second pair of eyes
- `fastK`: it must match memcheck's fast forms exactly (8 for K <= 8; K for K <= the declared minimum, K < 2^31).
- That s10 only grows between the two checks (calls may reload it, memory.grow raises it).

### What should be done in the future
- Across blocks (quicksort's insertion sort checks v[j] and then v[j + 1] in the next block).

### Code review instructions
- `apps/wasm/src/backend/rv32/emit.ts`: `findRegions`, `fastK`, the `memcheck` case (`region`, `emitCopy`), the block
  loop (`dropped`, `backAt`).

### Technical details
- N/A

## Step 6: Three levels of direct recursion inlined

R4's inliner copied a self-recursive function's body into its own calls once. With the base cases frameless (Step 3),
more levels pay: `inlineCalls(ir, selfLevels)` copies the body into the calls that the previous level's copies make,
and prepare.ts uses 3. Model: fib 0.905, binary_trees 0.964 (instructions 0.902), the other 11 unchanged; two levels
gave fib 0.933 and binary_trees 0.987.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** binary_trees' call overhead (brief candidate 3), by a means outside the listed ones.
**Inferred user intent:** Fewer instructions per node in binary_trees without regressing the others.
**Commit (code):** ce56f02 — "apps/wasm rv32: three levels of direct recursion inlined, not one (CTK-007 R5)"

### What I did
- `src/rv32/inline.ts`: a `Copy` records its blocks; after a function's first-level copies, each further level copies
  the intact body into the calls to the function inside the previous level's copies (MAX_CALLER still bounds the
  growth). `prepare.ts`: option `selfLevels` (default 3).
- Test in `test/rv32-legalize.test.ts`: fib (two self-calls) and a one-call recursion that traps for a negative
  argument; at 2 and 3 levels the counts of inlined calls (8 and 16) and the outcomes (results and traps) match the
  module without inlining.
- Model `04-inline3.json` (against 03), `04b-inline2-part.json` (two levels, three benchmarks).
- Gates 03:57-03:58: rv32-emu and rv32 18830 / 27343, 0 failed; test all pass (wasm 172/172 both modes).

### Why
- After Step 3 a leaf call costs 11 instructions, the call around it a frame; three levels make an eighth of the
  frames. Four levels would pass 8 KB of code for binary_trees (BTB misses already grew: +21 M modelled cycles at
  three levels against -37 M retired).

### What worked
- Model: binary_trees 553.21 -> 533.02 Mcycles, 383.20 -> 345.80 Minstret; fib 40.96 -> 37.06.

### What didn't work
- First version: copy the second level from the snapshot after wiring the first. The model run failed in fib:
  `TkError: select-rv32: %36 (i32.add) in fib.loop3.i' uses %16 before it is lowered` (the first wiring had moved and
  rewritten values the snapshot still listed). Fixed by making every copy, of every level, before wiring any.

### What I learned
- The model's branch costs (BTB capacity) now limit inlining more than instruction count does.

### What was tricky to build
- N/A (see What didn't work).

### What warrants a second pair of eyes
- Code size: binary_trees 3100 -> 4640 bytes, fib 228 -> 264.

### What should be done in the future
- N/A

### Code review instructions
- `apps/wasm/src/rv32/inline.ts` (`inlineCalls`, the level loop); `prepare.ts`; the last test of `rv32-legalize.test.ts`.

### Technical details
- N/A

## Step 7: Board session 1 (ce56f02)

Lease `rv32-r5` 03:59:09-04:02:58. Flashed our engines firmware (`72-r3-firmware.sh engines --flash`, app-flash at
0x10000, 811376 bytes, "Hash of data verified", 03:59:15-03:59:45); `p4.ts info`: version v0.2.0-155-gce56f02, chip
revision 103, 360 MHz. `p4.ts ours-build`, then `p4.ts ours-suite --out various/r5-board/s1-ce56f02-ours-runs.json`
(03:59:52-04:01:45): 13 of 13 checksums = host. Spec subset on the board (`npm run spec:rv32-board -- v2 address
memory_trap call fac i32 i64 traps linking memory memory_fill left_to_right br_table loop`, 04:01:49-04:02:56):
"v2: 2023 passed, 0 failed, 26 skipped", no failing scripts. No incident.

### Evidence and commits
- `various/r5-board/s1-ce56f02-ours-runs.json`, `board-s1.log`, `board-spec1.log`. Against R4's last session
  (`84-board-vs-model.py ... r4-board/s3-366bce6-ours-runs.json r5-model/00-r4.json`): geomean 0.955 of R4 on the
  board (model 0.957); against native 1.072 -> 1.024. binary_trees 0.721 of R4 (model 0.734; 1.93 -> 1.39 x native),
  fib 0.924 (0.84 -> 0.78), fannkuch 0.934 (1.25 -> 1.17), quicksort 0.970 (model 1.000: 1.25 -> 1.21), sha256 0.967,
  chacha20 0.976; model error within +-3.1 %.

### Noteworthy decisions or failures
- The first line of `p4.ts info` after the flash read `#ERR unknown command: ÿ` (a byte from the reset), then the
  command succeeded: the same as in R4's sessions.

### Remaining requirements and next action
- quicksort (1.21 x) and fannkuch (1.17 x): the address add per access in their scan and flip loops (a native-address
  induction variable); binary_trees (1.39 x): per node, a check and an add per field access.

## Step 8: Loop increments sunk into the back edge

fannkuch's flip loop ended in `addi t1, t2, 1; blt t2, a3, L` and a back-edge block `mv t2, t1`: the latch compares the
old i after making the new one, so the two interfere and the allocator cannot coalesce them. `backend/rv32/sink.ts`
moves a pure value whose uses are all in one single-predecessor successor into it; after critical edges are split
(the shared splitter, which module.ts runs before allocation anyway), the increment lands in the back edge's block and
coalesces: `addi t2, t2, 1`. Model: fannkuch 0.926 (instructions 0.917), quicksort and mandelbrot 0.999.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** fannkuch (brief: 1.25 x native): fewer instructions in the flip loop.
**Inferred user intent:** Close the gap where we trail native most.
**Commit (code):** 287a89f — "apps/wasm rv32: pure values sunk into the edge block that uses them, so a loop increment coalesces (CTK-007 R5)"

### What I did
- Read the flip loop's machine IR (a scratch dump of `compileRv32Image(...).mir`): `%148 = alui %136, addi 1` used
  only by the back edge's jump, `brc %136, %145, "lt"`.
- `sink.ts` (machine IR, after nataddr, before scheduling): arithmetic only (li, fli, alu, alui, un, rot, roti, setcc,
  setcci, fop, fsqrt, fcmp, fcvtsw, fmvxw, fmvwx); not loads, nat, tied or effectful ops. `sink` option (default: opt).
- Test in `rv32-emu.test.ts`: a loop that compares the old counter after incrementing; with the pass at least 100
  instructions fewer over 101 iterations, results equal.
- Model `05-sink.json` against `04-inline3.json`; gates 04:17-04:18 (rv32-emu, rv32 18830 / 27343, 0 failed; test
  all pass, wasm 173/173 both modes).

### Why
- On the machine IR: the move is a register allocation artefact; the IR passes do not see it.

### What worked
- fannkuch 112.50 -> 104.18 Mcycles, 101.27 -> 92.83 Minstret.

### What didn't work
- First version: no effect. At sink time the back edge was still a `brc` edge straight to the header (the edge block is
  made by `splitCriticalEdges` in module.ts, after the machine passes); the pass now splits them first.

### What I learned
- After the change the flip loop is 10 instructions plus 3 in the back edge's block (2.63 M of its 4.54 M iterations
  take the back edge; the entry jumps past it).

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- Splitting critical edges earlier: wrapsplit.ts runs after and now sees edge blocks as the entry's targets (single
  predecessor, so it takes them as heads directly); its test and the model show no change.

### What should be done in the future
- N/A

### Code review instructions
- `apps/wasm/src/backend/rv32/sink.ts`; `compile.ts`.

### Technical details
- N/A

## Step 9: Native bases for call-free loops

crc32's inner loop computed `add x, i, table; add t6, s11, x; lw` per table lookup and `add x, i, p; add t6, s11, x; lbu`
per byte: the checks were gone (versioned loop), but every access paid two adds. `backend/rv32/natbase.ts` makes
s11 + base once in the loop's preheader when the base is defined outside the loop and the loop has no call, calli,
callr or reloadmem; the address becomes `add x', nbase, i` and the access goes through it. Model: crc32 0.827,
sha256 0.971, quicksort 0.992.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Brief candidate 1 (native address as an IR value: hoisting).
**Inferred user intent:** Fewer instructions per access in hot loops.
**Commit (code):** 5a6a168 — "apps/wasm rv32: a call-free loop's accesses at invariant base + index go through s11 + base (CTK-007 R5)"

### What I did
- Per-benchmark classification of executed instructions (script 90's profiles): native-address adds were 10-15 % of
  quicksort, fannkuch, binary_trees and sieve, 20 % (with the base add) of crc32's.
- `natbase.ts` (machine IR, before nataddr): loops outermost first; an `alu add` whose every use is a load, store
  (as the address) or storez in the loop, with a 12-bit offset, and one operand defined outside the loop; the
  preheader from `tk.std.loops`, or one made on the single entry edge. `natBase` option (default: opt).
- Test in `rv32-emu.test.ts`: a table walk (check proved) gets one `nat`, none without the pass, none with a call in
  the loop; results equal; at least 999 instructions fewer over 1000 iterations.
- Model `06-natbase.json` against 05; gates 04:22-04:23 (as before; wasm 174/174 both modes).

### Why
- In a loop without calls s11 cannot change, so the native base made before the loop stays valid; the address
  arithmetic is the same modulo 2^32.

### What worked
- crc32 46.40 -> 38.39 Mcycles; sha256 40.80 -> 39.61; quicksort 52.60 -> 52.19.

### What didn't work
- N/A

### What I learned
- matmul, nbody, jacobi2d and mandelbrot are f64 programs whose loops call the soft-float helpers: the pass leaves
  them (a helper call is a `call`); their time is in the helpers, as native's is.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- Helper calls end the loop's eligibility although they preserve s11; a finer rule (only calls that can reach
  memory.grow) would also cover f64 loops, for little gain.

### What should be done in the future
- N/A

### Code review instructions
- `apps/wasm/src/backend/rv32/natbase.ts`; `compile.ts`.

### Technical details
- N/A

## Step 10: Induction values copied onto exit edges

quicksort's insertion sort kept its `mv a3, a2`: the new j goes to the header and to the exit block, so Step 8's
single-successor rule did not apply. sink.ts now also moves such a value to the back edge's block with a copy in each
other edge block; every path runs one. Model: quicksort 0.989 (instructions 0.986), the others 1.000.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** quicksort (brief: 1.25 x native): the insertion sort's inner loop.
**Inferred user intent:** As Step 8.
**Commit (code):** cbfd166 — "apps/wasm rv32: an induction value passed on the back edge and on exit edges is sunk with a copy per edge (CTK-007 R5)"

### What I did
- `sink.ts`: copies only for an `alu`/`alui` used only as edge arguments, one edge a back edge whose header parameter
  the value is made from and the latch reads again after it.
- Test: `down(n, lim)`, a loop that passes the new j on the back edge and on an exit edge; at least 100 instructions
  fewer, results equal (including an early exit and a negative n).
- Model `07-sink-copies.json` against 06; gates 04:33-04:34 (as before; wasm 175/175 both modes).

### Why
- The narrow rule: see What didn't work.

### What worked
- quicksort 52.19 -> 51.61 Mcycles.

### What didn't work
- Copying any value used on several out-edges: fib 1.045 and fannkuch 1.023 in cycles. fib's accumulator went into
  edge blocks that had been empty after coalescing; they then needed a jump each (`c.j` on loop entry).
- My test first ran into an unknown op: `I['i32.gt_s']` is not in test/asm.ts, and the undefined entry dropped out of
  the body, which compiled to `trapc` ("Error: unreachable"); the test uses the opcode 0x4a. Its first shape (the
  decrement before the early exit) did not exercise the rule (611 instructions both ways).

### What I learned
- An edge block that stays empty is free; one that gets an instruction costs a jump when it is not placed before its
  target.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- N/A

### What should be done in the future
- N/A

### Code review instructions
- `apps/wasm/src/backend/rv32/sink.ts` (the `Us.length > 1` rule); the second sink test.

### Technical details
- N/A

## Step 11: Board session 2 (9bd617e)

Lease `rv32-r5` 04:36:40-04:40:39. Firmware rebuilt (`72-r3-firmware.sh engines`, host only) and app-flashed
(04:36:45, 811376 bytes at 0x10000, "Hash of data verified"); `p4.ts info`: version v0.2.0-160-g9bd617e. `p4.ts
ours-suite --out various/r5-board/s2-9bd617e-ours-runs.json` 04:37:13-04:39:05: 13 of 13 checksums = host. Spec subset
on the board (`npm run spec:rv32-board -- v2 address memory_trap call fac i32 loop br_table memory memory_fill
memory_copy left_to_right block if`, 04:39:09-04:40:39): "v2: 6325 passed, 0 failed, 63 skipped", no failing scripts.
No incident.

### Evidence and commits
- `various/r5-board/s2-9bd617e-ours-runs.json`, `board-s2.log`, `board-spec2.log`. Against R4's runs (script 84 with
  `r4-board/s3-366bce6-ours-runs.json` and `r5-model/00-r4.json`): geomean 0.932 of R4 on the board, 0.934 in the model;
  against native 1.072 -> 0.999. crc32 0.827 (1.05 -> 0.87 x native), fannkuch 0.861 (1.25 -> 1.07), sha256 0.939,
  quicksort 0.951 (model 0.980; 1.25 -> 1.19), binary_trees 0.721 (1.93 -> 1.39), fib 0.925; model error within
  +-3.0 %.
- `scripts/91-r5-table.py` (new): the R5 table from the results files (never overwrites; -2, -3 appended).

### Noteworthy decisions or failures
- N/A

### Remaining requirements and next action
- The final table from this session unless the compiler changes again; the R5 section of tasks.md.

## Step 12: Native addresses shared across blocks

Step 4 grouped accesses per block. quicksort's swap stores v[i] in the block after the scans, through the address
the i scan's last load used, and the insertion sort loads v[j] in the loop's header and stores v[j + 1] in its latch:
each paid its own add. nataddr.ts now takes accesses in reverse postorder and lets an access join an earlier group of
its address register when the group's first access dominates it and no call or reloadmem lies on a path between them.
Model: quicksort 0.976 (instructions 0.971), sha256 0.999, the others 1.000.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Brief candidate 1 (native address as an IR value), across blocks.
**Inferred user intent:** quicksort (1.19 x native after session 2).
**Commit (code):** 2667c75 — "apps/wasm rv32: native addresses shared across blocks where no call lies between (CTK-007 R5)"

### What I did
- `nataddr.ts`: `serves(first, v)`: same block, no s11 change between; else first's block dominates v's, no call or
  reloadmem after `first` in its block, before `v` in its block, or in the blocks between (forward from first's
  successors without passing first's block, intersected with backward from v's predecessors; v's whole block when it
  is on such a cycle). An access joins the latest group it can.
- Test in `rv32-emu.test.ts`: a load and a conditional store of one address (one nat), the same with a call before the
  store (none), and with a call in a loop between (none); results equal.
- Model `08-nataddr-blocks.json` against `07-sink-copies.json`; gates 04:45-04:46 (rv32-emu, rv32 18830 / 27343, 0
  failed; test all pass, wasm 176/176 both modes).

### Why
- A nat that crosses no call lives in a caller-saved register; the t6 form remains for single accesses.

### What worked
- quicksort 51.61 -> 50.40 Mcycles, 42.19 -> 40.98 Minstret.

### What didn't work
- N/A

### What I learned
- The j side of quicksort's swap does not share: the j scan decrements its address after the load, so the store
  goes through another value (with offset 4).

### What was tricky to build
- The path condition: a block on a cycle through the access's block must be call-free as a whole, not only its prefix.

### What warrants a second pair of eyes
- `between()` in nataddr.ts (the blocks on paths from the first access to a later one).

### What should be done in the future
- N/A

### Code review instructions
- `apps/wasm/src/backend/rv32/nataddr.ts` (`shareNativeAddresses`, `serves`, `between`).

### Technical details
- N/A

## Step 13: Address induction values carried natively

fannkuch's flip loop starts its i address at the constant 1120 and adds s11 to it on every iteration. nativ.ts carries
such a header parameter as q = s11 + x: the start becomes `addi q, s11, 1120` (`natk`), the accesses go through q, and
the header's memcheck becomes `memcheckn`: `bgeu q, lim` with lim = s11 + s10 made before the outermost call-free loop
(here once per bench_run). Model: fannkuch 0.956 (instructions 0.951), the others 1.000.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** fannkuch: the address add in the flip loop (brief candidate 1, hoisting of the native
address; candidate 2's converging IVs are the loop's two sides).
**Inferred user intent:** Fewer instructions per flip iteration.
**Commit (code):** 3e6783a — "apps/wasm rv32: a call-free loop's address induction value carried as a native address (CTK-007 R5)"

### What I did
- `nativ.ts` (machine IR, after natbase, before nataddr), ops `natk`, `natlim`, `memcheckn` (`ir.ts`, `emit.ts`). The
  exactness argument is in the file's header: from an in-bounds constant start, each x is the previous (checked) x plus
  s, so s11 + x never wraps and `bgeu q, lim` decides as `bgeu x, s10` does; going down, the first x below 0 wraps to
  the top and puts q below s11, which `bltu q, s11` catches. The out-of-line test is exact (y = q - s11; trap unless
  y + K <= memsize).
- A loop without a check takes any start (`nat` of it): only the address arithmetic changes.
- Test in `rv32-emu.test.ts`: up from 65520 on one page (the last word goes through the out-of-line test; the fifth
  access traps after four stores), down from 8 (traps when the address wraps), memory.grow before the loop, and a loop
  with a call (left alone); memcheckn counts 1, 1, 1, 0 and outcomes and memory equal with and without the pass.
- Model `09-nativ.json` against 08; gates 04:52-04:53 (as before; wasm 177/177 both modes).

### Why
- fannkuch's j side starts from a loaded value: it would need a check before the loop (2 instructions per entry
  against 2.4 iterations per entry), so it is left as it is. quicksort's scans are the same (2.5 iterations per
  entry), which is also why the brief's loop versioning of converging IVs does not pay here: its inbounds test before
  the loop costs more than the adds of 2-3 iterations.

### What worked
- fannkuch 104.18 -> 99.64 Mcycles, 92.83 -> 88.30 Minstret.

### What didn't work
- First version: 0.975 instead of 0.956: the start constant (`li 1120`) stayed in the preheader after its only use
  became the natk; the pass now erases it.

### What I learned
- N/A

### What was tricky to build
- Where lim goes: before the outermost loop that contains this one and has no call, so that it is made once and no
  memory.grow can come between it and the loop.

### What warrants a second pair of eyes
- The conditions in nativ.ts against the header's argument, especially the step's uses (only the back edges' argument
  at x's position) and the start's bound (x0 + K <= the declared minimum).

### What should be done in the future
- N/A

### Code review instructions
- `apps/wasm/src/backend/rv32/nativ.ts`; `emit.ts` (`natk`, `natlim`, `memcheckn`); the nativ test.

### Technical details
- N/A

## Step 14: The candidates not taken (hardware loops, Zcmp, converging-IV versioning, sentinel scans)

Four of the brief's candidates are recorded here rather than built. Hardware loops: ESP-IDF saves their state, but
Wasm loops exit in ways that leave a counter armed, and our tools cannot model them. Zcmp: no tool support and no
board measurement yet. Versioning of converging IVs and sentinel scans: the loops run too few iterations per entry
for a test before the loop to pay.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Brief candidates 2, 4, 5 and 6: decide, with evidence, and record why when skipped.
**Inferred user intent:** No time spent on changes that cannot pay or cannot be checked overnight.
**Commit (code):** N/A

### What I did
- Hardware loops: read ESP-IDF v5.4.2's `components/freertos/FreeRTOS-Kernel/portable/riscv/portasm.S` (HWLP
  registers saved at interrupt entry when the state is dirty, `hwlp_restore_if_used` on a context switch) and
  `components/soc/esp32p4/include/soc/soc_caps.h` (`SOC_CPU_HAS_HWLOOP 1`, `SOC_CPU_HAS_HWLOOP_STATE_BUG 1`: "HWLOOP
  state doesn't go to DIRTY after executing the last instruction of a loop", worked around for revisions up to
  CONFIG_ESP32P4_REV_MIN_FULL 1); our firmware's `build-engines/config/sdkconfig.h` has
  `#define CONFIG_ESP32P4_REV_MIN_FULL 1`. So the state survives preemption.
- Profiles (script 90) and loop shapes for the other three (Steps 4, 9, 13).

### Why
- Hardware loops, not used: a Wasm loop leaves by branches, traps (a bounds check's slow path, a division check) and
  calls; a `esp.lp` counter left armed by an early exit would then fire at the loop end address later, so every exit
  would need the counter cleared, and the hot loops here exit early (scans, flips). packages/rv32's encoder, emulator
  and cycle model have no esp.lp, so neither the spec gates nor the model could check the change.
- Zcmp `cm.push`/`cm.popret`, not tried: present on the chip (R0's probe), and saves and restores are 21 % of fib's
  and 11 % of binary_trees' instructions, but the brief asks for a board microbenchmark first, and the encoder,
  emulator and model would all need the instructions before the gates could run. Not done tonight.
- Converging IVs (candidate 2) and quicksort's sentinel scans (candidate 4): fannkuch's flip loop runs 2.37 iterations
  per entry (4.54 M iterations, 1.91 M entries) and quicksort's scans about 2.5 (1.64 M and 1.72 M iterations, 0.65 M
  entries). Versioning on an inbounds test costs 7-8 instructions per entry (the exact form) or 2-3 with a fast
  form, against 1-2 address instructions saved per iteration. What paid instead: the native start for a constant
  (Step 13) and shared native addresses (Steps 4, 12).

### What worked
- N/A

### What didn't work
- N/A

### What I learned
- For this suite, the per-entry cost of a loop transformation matters as much as the per-iteration saving.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- The hardware-loop reading of portasm.S (only the save and restore paths were read, not every exit path of the
  interrupt handler).

### What should be done in the future
- Zcmp: a board microbenchmark (cm.push/cm.popret against the sw/lw sequences), then encoder, emulator and model
  support, if it is not slower.

### Code review instructions
- N/A

### Technical details
- tasks.md: the R5 section added; the former "R5 (later)" item (compiling on the P4 under QuickJS; PIE for v128)
  renamed "R6 (later)", since the coordinator named this phase R5.

## Step 15: Native addresses grouped by the root of an addi chain (tried, reverted)

The j side of quicksort's swap stores at x' + 4 where x' = x - 4 and the j scan loaded at x: the same native address.
I let nataddr.ts key its groups by the root of an `addi` chain (x' at offset off as x at off + c; s11 + x' + off and
s11 + x + c + off are the same 32-bit sum). The model got worse, so the change was reverted without a commit.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** quicksort (1.16 x native after Step 12): the j side of the swap.
**Inferred user intent:** As Step 12.
**Commit (code):** N/A (reverted with `git checkout apps/wasm/src/backend/rv32/nataddr.ts`)

### What I did
- `root(x, off)` in `shareNativeAddresses`, the offsets of the rewritten accesses adjusted; model run
  (`81-model-bench.ts --out scratchpad/natroot.json --base r5-model/09-nativ.json`).

### Why
- N/A

### What worked
- N/A

### What didn't work
- quicksort 50.40 -> 53.28 Mcycles (1.057), instructions 1.025; nbody 1.000, chacha20 1.001; the rest unchanged. Not
  investigated further: the groups then span the scan loops (a nat per iteration that lives out of the loop) and
  merge accesses whose roots stay live longer.

### What I learned
- N/A

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- N/A

### What should be done in the future
- If the j side is taken up again: only when the root's group would not span a loop the access is outside of.

### Code review instructions
- N/A

### Technical details
- N/A

## Step 16: Final board session (59a87c4) and the R5 table

Lease `rv32-r5` 05:00:33-05:05:48. Firmware rebuilt (host only) and app-flashed (05:00:38, 811376 bytes at 0x10000,
"Hash of data verified"); `p4.ts info`: v0.2.0-165-g59a87c4 (compiler code as at 3e6783a; the commits after it are
docs). `p4.ts ours-suite --out various/r5-board/s3-59a87c4-ours-runs.json` 05:01:09-05:02:59: 13 of 13 checksums =
host. Spec subset on the board (`npm run spec:rv32-board -- v2 address memory_trap call call_indirect fac i32 i64 f32
f64 conversions loop br_table memory memory_fill memory_copy left_to_right block if traps endianness int_exprs`,
05:03:05-05:05:48): "v2: 12754 passed, 0 failed, 80 skipped", no failing scripts. No incident in any of the three
sessions; the lease was held only for them (03:59-04:03, 04:36-04:41, 05:00-05:06).

### Evidence and commits
- `scripts/91-r5-table.py various/r5-board/s3-59a87c4-ours-runs.json 3e6783a` wrote
  `apps/wasm/bench/results/2026-12-06-picocalc-p4-ours-r5.{json,md}`. Geomeans over 13, ratio to native: WAMR AOT
  1.60x, R3 1.25x, R4 1.07x, R5 0.993x; R5 / R4 0.927; R5 / WAMR 0.62; all checksums agree (native, WAMR AOT, R3, R4,
  R5).
- Per benchmark, R5 / R4 on the board (model): binary_trees 0.721 (0.734), fannkuch 0.824 (0.820), crc32 0.827
  (0.827), fib 0.925 (0.905), quicksort 0.927 (0.957), sha256 0.939 (0.938), chacha20 0.976, sieve 0.988, jacobi2d
  0.990, nbody 0.992, matmul 0.985, xorshift64 1.000, mandelbrot 1.005 (0.999). Model error within +-3.2 %.
- Against native now: binary_trees 1.39x, quicksort 1.16x, fannkuch 1.03x, crc32 0.87x, sha256 0.89x, fib 0.78x.

### Noteworthy decisions or failures
- The model predicted quicksort's gain low in every session (board 0.927 against model 0.957).
- No shared code changed in R5 (`src/opt/`, `src/backend/common/` untouched; sink.ts imports `splitCriticalEdges`
  unchanged), so the x86-64 gates were not required and were not run.

### Remaining requirements and next action
- Ranked: (1) binary_trees 1.39x: a check implied by a dominating fast test in another block needs the code after it
  versioned (about 3.5 % of its instructions), and inlining's 8 callee-saved registers per framed call (Zcmp
  push/pop after a board microbenchmark; note added in Step 17: measured, slower, rejected); (2) quicksort 1.16x: short scans, the j side of the swap; (3) fannkuch 1.03x:
  the flip loop's j side and its counters (comparing addresses instead needs a range guard on the loaded k).

## Step 17: Zcmp on the board: cm.push/cm.popret are slower than c.swsp/c.lwsp

Step 14 left Zcmp for a board microbenchmark; this is it. Each variant runs N = 100,000 calls to a leaf that saves and
restores {ra, s0-s7} (9 registers, as binary_trees' framed calls after inlining) or {ra, s0-s2} (4), through the
firmware's `exec` command (code in the executable PSRAM alias; the second call's cycles, caches warm). Zcmp loses at
both sizes: it is denser (4 bytes against 40 and 20) but not faster, so the emitter keeps its sequences and Zcmp needs no
encoder, emulator or model support.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** The brief's "Zcmp only after a board microbenchmark".
**Inferred user intent:** Decide Zcmp on measurement, not on density.
**Commit (code):** N/A (script and log only; see the commit of this step)

### What I did
- `scripts/92-zcmp-microbench.ts`: assembles five blobs with the ESP-IDF toolchain's `riscv32-esp-elf-as`
  (`-march=rv32imac_zicsr`; Zcmp as `.insn 2, 0xb8c2` / `0xbec2` for {ra,s0-s7} -/+48 and `0xb872` / `0xbe72` for
  {ra,s0-s2} -/+16, the encodings checked against R0's probe `probe_cm_push_pop`'s 0xb842), `--dry` checked the
  listing, then `exec HEX 100000` per blob.
- Board session 4: lease `rv32-r5` 05:09:02-05:09:44; `72-r3-firmware.sh engines --flash` (app only, "Hash of data
  verified"), `p4.ts info` v0.2.0-166-gf9e14ec; the script at 05:09:41. Log: `various/r5-board/board-s4-zcmp.log`.

### Why
- Saves and restores are 21 % of fib's instructions and most of binary_trees' framed-call cost (Step 14).

### What worked
- All results 77/77 (both calls of each blob).

| variant | bytes | cycles (2nd call) | per call | per call above `empty` |
|---|--:|--:|--:|--:|
| empty (only `ret`) | 32 | 803,811 | 8.04 | 0.00 |
| zcmp-9 (cm.push; cm.popret) | 32 | 3,316,805 | 33.17 | 25.13 |
| swlw-9 (addi; 9 c.swsp; 9 c.lwsp; addi; ret) | 72 | 2,613,406 | 26.13 | 18.10 |
| zcmp-4 | 32 | 2,412,940 | 24.13 | 16.09 |
| swlw-4 | 52 | 1,607,691 | 16.08 | 8.04 |

### What didn't work
- N/A

### What I learned
- On the P4's HP core cm.push/cm.popret cost about 2 cycles per register plus about 8 (9 registers: 25 against 18
  for the sequence; 4 registers: 16 against 8). The sequence runs at one load or store per cycle.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- The leaf is a leaf: no stores of its own between push and pop. A store-buffer interaction in real prologues is not
  modelled, but nothing suggests it would favour Zcmp.

### What should be done in the future
- Nothing for Zcmp (code size only; the image budget is not a constraint).

### Code review instructions
- `node --conditions=ctk-source scripts/92-zcmp-microbench.ts --dry` prints the listings and bytes (no board).

### Technical details
- Encoding: cm.push = 101 11000 rlist[7:4] spimm[3:2] 10, cm.popret = 101 11110 ...; rlist 7 = {ra,s0-s2}, 12 =
  {ra,s0-s7}; on RV32 the base adjustment for 9 registers is 48.
