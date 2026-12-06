---
Title: Diary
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
Summary: ""
LastUpdated: 2026-12-05T21:18:03.971272239-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

The diary of CTK-007, the RV32 backend of the Wasm compiler (`apps/wasm`) for the ESP32-P4. Implementation waits for
CTK-006's x86-64 work to reach its performance goal; until then this ticket holds the plan. Steps are chronological.

## Step 1: The plan

The user asked for an RV32 backend to be planned now and implemented once the x86-64 results are satisfactory. I
collected what the gb-riscv32 work already measured and built for the P4 (the calibrated cycle model, the encoder with
RVC, the code-image loader), what ESP-IDF says about the P4's ISA, and which Wasm runtimes run on the P4, and wrote the
design doc. The requirements the plan places on CTK-006's phase 2 went into that phase's brief before it started.

### Prompt Context
**User prompt (verbatim):** "let's plan out a riscv32 backend too, which we can then implement once we are satisfied
with our performance"
**Assistant interpretation:** A design for the RV32 target of `apps/wasm`, with phases and exit criteria, to be
implemented after CTK-006 phase 3; and any requirement on the x86-64 work that makes RV32 cheaper, stated now.
**Inferred user intent:** Keep the original goal (a competitive Wasm compiler for the P4) in view while x86-64 is
optimized, and avoid x86-64 decisions that RV32 would have to undo.
**Commit (code):** this step's commit (docs only).

### What I did
- Read GBRV-003's design doc (sections 3.2-3.3, 13.2-13.5: pipeline, caches, calibrated costs at 360 MHz) and GBRV-006's
  (encoder with RVC and relaxation, the image header, the loader, code-size results).
- `grep march ~/esp/esp-idf-5.4.2/tools/cmake/toolchain-esp32p4.cmake`:
  `-march=rv32imafc_zicsr_zifencei_xesppie -mabi=ilp32f`.
- `soc/esp32p4/include/soc/soc_caps.h`: `SOC_CPU_HAS_FPU 1`, `SOC_CPU_HAS_HWLOOP 1`,
  `SOC_CPU_HAS_HWLOOP_STATE_BUG 1`, `SOC_CPU_HAS_PIE 1`; `riscv/csr_hwlp.h`: loop CSRs 0x7C6-0x7CB, state CSR 0x7F1.
- Listed the reusable RV32 code: gb-riscv32 `compiler/rv32/` (12 files, 2,688 lines, incl. `encode.js`, `rvc.js`),
  Typed `apps/typed/src/backend/` (2,244 lines, incl. `rv32-interp.ts`, `encode.ts`, `ilp32f.ts`, `image.ts`), and the
  cycle model `costmodel/` in the gb-riscv32 lab repo (`rv32p4.js`, `rvc.js`, `rv32f.js`, `memsys.js`, `cache.js`,
  `bpred.js`, `params/`).
- Read the phase 0 benchmark sizes (`apps/wasm/bench/README.md`: sieve 8 MiB, jacobi2d 4 MiB of f64 grids).
- Two web searches (standard): WAMR is an ESP-IDF component whose example lists the ESP32-P4; WAMR's build docs list
  `RISCV32_ILP32F`. No source lists the P4 HP core's Zb*/Zc* extensions.
- Wrote `design-doc/01-design-an-rv32-backend-for-the-wasm-compiler-measured-on-the-esp32-p4.md` and `tasks.md`.

### Why
- A separate ticket, because the work starts later and is a unit of its own; CTK-006's design keeps "phase 4: RV32" as
  a pointer to it.

### What worked
- Every hardware number in the plan comes from GBRV-003's calibrated parameters, not from the TRM's claims alone.

### What didn't work
- My first bounds-check example folded an `i32.add`'s constant into the load's immediate while the check tested the
  unadded index, which checks the wrong address. Corrected before the commit: the check tests the wrapped Wasm address;
  the fold applies only once a check is removed or shared, and a shared check must test the unwrapped base against
  `memsize - 7 - max(c)`.

### What I learned
- An L1 D miss served by L2 (PSRAM-backed, 8.2 cycles) costs about the same as one served by HP SRAM (9.0), so placing
  linear memory in internal SRAM is not a large win; working sets beyond the 256 KB L2 (about 155 cycles per line) are
  what costs.
- On RV32, folding an `i32.add` constant into the access's immediate is exact (32-bit modular addition is
  associative); on x86-64 it is not, without a no-wrap proof.

### What was tricky to build
- N/A (plan).

### What warrants a second pair of eyes
- Section 4.2's check sequences and merging conditions; section 4.4's float fixups (especially `nearest` and the NaN
  paths).

### What should be done in the future
- R0 when CTK-006 phase 3 is done (needs the user's go-ahead for downloading WAMR and wasm3).

### Code review instructions
- Read the design doc; compare section 2's table with GBRV-003 §13.2.

### Technical details
- Branch `ctk-007/rv32-plan` from `daac4b5` (CTK-006 with phases 0 and 1 merged).

## Step 2: Three RV32 streams in parallel; WAMR and wasm3 downloaded

The user asked to start the RV32 work now, in parallel with CTK-006's x86-64 backend, and asked that every subagent
keep a diary. Three streams started from `9862ad3`, each in its own worktree, each with a diary created in advance
so that parallel agents could not pick the same number. Then the user approved the downloads for the P4 baselines;
I fetched WAMR and wasm3 at pinned revisions and passed their integration to the P4 stream.

### Prompt Context
**User prompts (verbatim):** "can we start work in parallel?"; "make sure the subagents keep diaries as well.";
"go ahead and download WAMR / wasm3"
**Assistant interpretation:** Start the parts of the RV32 plan that do not depend on the x86-64 backend; mandatory
diaries for every agent; fetch WAMR and wasm3 and add them to phase R0.
**Inferred user intent:** Shorten the path to a P4 result without waiting for x86-64 phase 3.
**Commit (code):** `9862ad3` (the three diary files)

### What I did
- Created `log/02-diary-packages-rv32-encoder-emulator-images.md`, `log/03-diary-rv32-legalization-on-the-ir.md`,
  `log/04-diary-p4-bring-up-and-baselines.md` with `docmgr doc add`, committed (`9862ad3`), then worktrees
  `compiler-toolkit-wt/rv32-pkg`, `rv32-legalize`, `rv32-p4` on branches `ctk-007/rv32-pkg`, `ctk-007/rv32-legalize`,
  `ctk-007/rv32-p4`.
- Started three agents:
  - **A, packages/rv32:** the encoder ported from gb-riscv32, byte-equal to GNU `as`; the RV32IMFC emulator; images;
    libgcc soft-float NaN findings; the cycle model if context allows. Scripts 01–19.
  - **B, legalization:** i64 to pairs, f64 to soft-float helpers, f32 fixups, division traps; the spec suite on the
    legalized IR. Bounds checks are left to CTK-006 phase 2's pass. Scripts 20–39.
  - **C, P4 bring-up (R0):** the ISA probe, native benchmarks at P4 sizes, code loaded at run time, memory growth with
    a fixed base. Scripts 40–59.
- Checked before starting C: `tools/board-lock.sh status` → `free`; the factory backup exists in the lab repo
  (`backups/picocalc-os-factory-0x10000.bin`, 8 MiB; `p4-bootloader-ptable-0x0-0x10000.bin`); the console's by-id path
  is present.
- Told the x86-64 agent about the other agents (machine sharing, its diary, keeping the check op stable for B).
- Downloads, into `~/code/wesen/go-go-golems/compiler-toolkit-wt/_third_party/`, outside every repository:
  `git clone --depth 1 --branch WAMR-2.4.6 https://github.com/bytecodealliance/wasm-micro-runtime wamr-2.4.6`
  (commit `0fa4211`) and `https://github.com/wasm3/wasm3` at `28ecb9a` (main, 2026-09-29; the last tag, v0.5.0, is
  older). WAMR's `build-scripts/esp-idf/wamr/CMakeLists.txt` sets `RISCV32_ILP32F` for `CONFIG_IDF_TARGET_ESP32P4`.
  `build_llvm.py` pins LLVM `release/18.x`; `llvm-18-dev` 18.1.3 is installed, so `wamrc` can be built without
  downloading LLVM.
- Passed the WAMR and wasm3 integration to agent C (build `wamrc`, the AOT/interpreter/wasm3 engines on the board).

### Why
- `wamrc` was not built by me: `pgrep -f 'bench/run.ts|bench-native|bench-wazero'` showed a timing run (pid 4051806)
  when I was about to build. Agent C builds it when the machine is free.

### What worked
- All three repositories cloned; the ESP-IDF integration of WAMR names the P4 explicitly.

### What didn't work
- N/A

### What I learned
- WAMR's ESP-IDF component already chooses `RISCV32_ILP32F` for the P4, so WAMR AOT and our compiler will use the same
  float ABI.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- That the three streams' edits to shared files stay minimal (B's spec-runner registration, A's root `package.json`).

### What should be done in the future
- Merge the streams after their reports. B's branch goes after CTK-006 phase 2, so it can use phase 2's check op.

### Code review instructions
- N/A

### Technical details
- Diaries: A `log/02-…`, B `log/03-…`, C `log/04-…`. The review-fix agent for PRs #2–#4 keeps its diaries in CTK-003,
  CTK-004 and CTK-005.

## Step 3: R0 reviewed, R2 verified, R3 started on a branch that joins them

Agent C (P4 bring-up, R0) and the R2 agent (the RV32 backend) finished. I checked both, then made
`ctk-007/rv32-board`, which merges R2 and R0, and started R3 there: our images on the board and the first table. Phase
3 (x86-64) runs in parallel, and the user chose to work on both at once (see CTK-006's diary, Step 5).

### Prompt Context
**User prompt (verbatim):** see Step 1; overnight: "ik'm going to sleep and was looking for something for you to do wuntil tomorrow  moniing, so do a good job"
**Assistant interpretation:** Keep the RV32 work moving through the night: verify each stage, then start the next.
**Inferred user intent:** Results on the board by morning.
**Commit (code):** c276c68 — "Merge ctk-007/rv32-p4 … into the R3 branch"; 1a4fe9b, cd6e2b2 (the renumbered reference and its note)

### What I did
- R0 (`ctk-007/rv32-p4`, 72c834c…5e60cc0):
  - `git diff d477c00...HEAD`: 35 files, all its own (firmware, host driver, results, diary 04, ISA reference); 0
    deletions outside them.
  - Its `partitions.csv` is identical to the lab's `firmware/partitions.csv` (diff with comments and spaces removed).
  - I did not rerun anything on the board.
- R2 (`ctk-007/rv32-backend`, e82d43b…7df0784): 24 files. Outside `backend/rv32/` and the ticket, the edits are
  `spec/main.ts`, `spec/rv32emu.ts`, `test/rv32-emu.test.ts`, `tools/rv32-helpers.ts`, the package.json script and
  dependency, the lock, `packages/rv32`'s `emu.ts` (additions) and a README section.
  - `npm ci`: exit 0, so the hand-edited lock is consistent.
  - Root `npm test`: rv32 28/28, toolkit 32/32 twice, wasm 142/142 twice.
  - `npm run spec:rv32-emu` (23:59:43–00:00:02): v1 18830 passed, 0 failed, 430 skipped, 0 refused; v2 27343, 0,
    602, 1 refused. These are the interpreter's counts.
- `ctk-007/rv32-board` from 7df0784: `git merge --no-ff ctk-007/rv32-p4` had no conflicts. I renumbered the ISA probe
  doc 01 → 03 (01 is the legalization's, 02 R2's runtime ABI). After `npm ci`, `npm test` passed with the same counts.
- R3 diary `log/06-diary-rv32-on-the-board.md` (ed6baf6); the R3 agent was briefed with the board rules: lease, app
  flash only, identical partitions, no `--force`, and stop if the board wedges, since nobody can power-cycle it
  overnight.

### Why
- R3 needs both the backend and the board tools.
- I verified R2's spec claim before building on it.

### What worked
- R2's counts reproduced exactly.

### What didn't work
- `grep -rl … --include=*.md --include=*.ts …` in zsh: `(eval):1: no matches found: --include=*.md`. The unquoted
  globs aborted the pipeline, so the renumbering commit c276c68 went in without its link updates. Fixed in 1a4fe9b
  with quoted patterns.
- The link fix touched diary 04, another agent's file, so I added an attributed note there (cd6e2b2).

### What I learned
- In zsh, quote every glob passed as an argument.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- R2's cycle-model numbers (geomean 1.28× gcc over eight benchmarks) are the agent's; I did not rerun
  `61-rv32-bench.ts`. R3 measures on the board and compares with the model.

### What should be done in the future
- R4 after R3: bounds-check elimination (phase 3's IR passes may carry over), offset folding into load and store
  immediates, and the binary_trees instruction count (2.8× gcc).

### Code review instructions
- `git -C …/rv32-board log --oneline 7df0784..ed6baf6`.

### Technical details
- N/A

## Step 4: R3 verified on the board, the result: ours 1.25× native against WAMR AOT's 1.60×

R3 is done (diary 06, Steps 1–9, branch `ctk-007/rv32-board` at 3b01897). The firmware runs our backend's images. On
the board, ours is 1.25× native (geometric mean over 13 benchmarks) against WAMR AOT's 1.60×, so 0.79× WAMR, and
faster than WAMR on 11 of 13. The whole spec suite ran on the board, with 2 failures per suite, both `memory_grow`'s
50 MiB grow on a 32 MiB board. I reran the tests and a board session of my own, and both agree.

### Prompt Context
**User prompt (verbatim):** see Step 1 and Step 3.
**Assistant interpretation:** Verify R3's board results before reporting them or building on them.
**Inferred user intent:** "competitive with wazero WASM to riscv32 compiler": on the P4 the comparison is WAMR AOT.
**Commit (code):** N/A (verification)

### What I did
- `ctk-007/rv32-board` at 3b01897, clean.
- `npm test` (the agent had not rerun it after its last changes): rv32 28/28, toolkit 32/32 twice, wasm 142/142
  twice.
- `scripts/72-r3-firmware.sh engines` (incremental build), then `p4.ts ours-build`: 13 images.
- Board session 1, lease `coordinator` 01:31:29–01:32:12:
  - `72-r3-firmware.sh engines --flash`: "Wrote 811376 bytes … at 0x00010000", "Hash of data verified";
  - `npm run spec:rv32-board -- v2 i32 i64 traps linking`: "v2: 1031 passed, 0 failed, 4 skipped … scripts failing:
    none".
- Board session 2, lease 01:32:22–01:33:53: flashed again, then `p4.ts ours NAME N 1 5` and `p4.ts engine wamr-aot
  NAME N 1 5`. Median Mcycles, mine (the agent's table), checksums agree in every run:

  | | ours | WAMR AOT |
  |---|---:|---:|
  | fib 48 | 451.4 (451.4) | 1068.0 (1068.3) |
  | quicksort 58 | 464.6 (464.7) | 880.6 (880.6) |
  | xorshift64 10M | 411.5 (411.5) | 366.3 (366.3) |

  Our cycle counts vary by under 0.1 % between runs, so the board measures far more precisely than the laptop.

### Why
- The board numbers are the result the user asked for: they decide whether the RV32 compiler is competitive.

### What worked
- Every board number reproduced.

### What didn't work
- My first board session ran the benchmarks as `$P ours …` with `P="node --conditions=ctk-source …"`. zsh does
  not split the parameter, so each failed with `(eval):1: no such file or directory: node --conditions=ctk-source
  apps/wasm/p4/host/p4.ts`. The second session used a shell function.
- The first command after the reset (`p4.ts info`) got `#ERR unknown command: ÿ`: a 0xFF byte on the line after
  reset. It was harmless; later commands worked.

### What I learned
- zsh: use functions, not parameters, for commands with arguments (the third word-splitting slip tonight).

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- The R3 agent recorded a slip (diary 06): it started a full v2 spec run, an incremental `ninja -j4` and a
  3-script check 33 s after the phase 3 agent took the timing lock for its final table (2026-12-06-f). That table
  may be perturbed. My spot check of five benchmarks agreed within 3 % on the geometric mean (CTK-006 diary,
  Step 7). I rerun the whole table on a quiet machine (CTK-006 diary, next step).
- The cycle model overestimates the f64 benchmarks by 1.64–2.02×: the model runs the toolchain's libgcc soft-float,
  while the board calls the ROM's.

### What should be done in the future
- R4: phase 3's IR passes (check elimination, unrolling) in the RV32 pipeline; i64 multiply (xorshift64, where we
  lose to WAMR); fannkuch, crc32 and sha256; the model's f64 helper costs.
- The vault report for CTK-006's phase 4 (RV32), which covers R0–R3.

### Code review instructions
- The table: `apps/wasm/bench/results/2026-12-06-picocalc-p4-ours.md` on `ctk-007/rv32-board`.

### Technical details
- N/A

## Step 5: R4 verified: ours 1.07× native on the board, at or below WAMR AOT on every benchmark

The R4 agent finished (diary 07, Steps 1–12, branch `ctk-007/rv32-r4` at 076053c). It took our code from 1.25× native
to 1.07× native on the board. That is 0.855 of R3's cycles and 0.67 of WAMR AOT's, and ours is now at or below WAMR on
all 13 benchmarks. I reviewed its change to the shared optimizer, ran every gate on the host, and reproduced six
benchmarks and a spec subset on the board.

### Prompt Context
**User prompt (verbatim):** see Step 1 and Step 3.
**Assistant interpretation:** Verify R4 before reporting it.
**Inferred user intent:** A competitive RV32 compiler, with numbers that hold up.
**Commit (code):** N/A (verification)

### What I did
- **Review of the shared optimizer change** (`opt/ranges.ts`, `opt/checks.ts`, 5549b85).
  - In `ranges.ts`, an `i32.add` whose smallest sum is already above `2^32 − 1` gives the interval of the sums minus
    `2^32`. Every sum is below `2^33 − 1`, so it wraps exactly once.
  - In `checks.ts`, `decompose` and `versionOne` accept a part, or a part plus an item's constant, when all its sums
    wrap; when only some wrap, `n` is set to `Infinity`. The runtime test `base + n ≤ memsize < 2^32` then forces
    `u32(base + p + c) = base + p + c − wraps` exactly, and the lower bound is `≥ 0`, because a wrap is subtracted
    only when the smallest sum reaches `2^32`.
  
  I found nothing wrong.
- **Host gates,** at 076053c after `npm ci`:
  - `npm test`: 9 suites, 0 failures;
  - `spec`, `spec:native`, `spec:native -- --checked`, `spec:rv32` and `spec:rv32-emu`: each v1 18830 and v2 27343
    passed, 0 failed;
  - `bench:build` and CTK-006 `scripts/06-quick-checksums.sh`: all 13 ok, in both builds.
- **Board,** lease `coordinator` 03:17:59–03:20:28:
  - `72-r3-firmware.sh engines --flash` gave "Hash of data verified". I rebuilt the images with `p4.ts ours-build`.
  - `p4.ts ours NAME N 1 5`, median Mcycles, mine (R4's table):

    | | mine | R4's table |
    |---|---:|---:|
    | fib | 306.66 | 306.7 |
    | crc32 | 370.96 | 371.0 |
    | sha256 | 335.62 | 335.6 |
    | xorshift64 | 351.26 | 351.3 |
    | binary_trees | 705.87 | 705.9 |
    | fannkuch | 489.45 | 489.5 |
    
    Checksums agree in every run.
  - `npm run spec:rv32-board -- v2 i32 i64 f32 f64 memory traps linking call_indirect`: "v2: 6287 passed, 0 failed
    … scripts failing: none".

### Why
- R4 changed a pass shared with x86-64, and its result is the project's headline number.

### What worked
- Everything above.

### What didn't work
- N/A

### What I learned
- The board gives the same cycle count to 0.05 % across sessions and reflashes. One board session is enough to check a
  table.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- fib runs at 0.84× native because R4 inlines one level of direct recursion, which gcc -O2 did not do for this
  source.
  > **Correction (coordinator, 03:55):** wrong. gcc -O2 did inline fib's recursion. The board's `bench_fib.o`
  > (`rv32-board/apps/wasm/p4/firmware/build/esp-idf/main/`, native ELF `aca8a15fd…`) has a 0x2a2-byte `fib`
  > (287 instructions) with one `R_RISCV_CALL_PLT fib`, so gcc inlined several levels deep. Ours retires 0.83 of
  > native's instructions on fib. Why gcc's deeper version executes more is the phase 5 report agent's inference
  > (CTK-006 `log/07-diary-phase-5-report.md`). The transformation is semantics-preserving, but it is the main reason fib beats native.
- `ours-suite` writes to today's file name and overwrote R3's committed runs file during R4's sessions. R4 restored it
  each time. The tool should not overwrite.

### What should be done in the future
- The vault report for R4.
- R5 candidates, from R4's list: the native address as an IR value (shared by a load and a store to the same address);
  versioning loops whose two induction variables converge (fannkuch); binary_trees' frames; quicksort.

### Code review instructions
- `git -C …/compiler-toolkit-wt/rv32-r4 log --oneline b7e566e..076053c`; the table is
  `apps/wasm/bench/results/2026-12-06-picocalc-p4-ours-r4.md`.

### Technical details
- N/A

## Step 6: R5 verified: ours 0.993× native on the board, the full v2 suite on the board

The R5 agent finished (diary 08, Steps 1–17, branch `ctk-007/rv32-r5` at d987a95). It took our RV32 code from 1.07×
native to 0.993× native on the board, the geometric mean over 13 benchmarks. That is 0.927 of R4's cycles and 0.62 of
WAMR AOT's. The largest changes:
- binary_trees: 1.93× → 1.39× native;
- fannkuch: 1.25× → 1.03×;
- crc32: 1.05× → 0.87×.

R5 changed no shared file. I ran every host gate, tested the benchmarks at two other sizes on the emulator, and on the
board reproduced six benchmarks and ran the whole v2 spec suite (R5 had run only subsets there).

### Prompt Context
**User prompt (verbatim):** see Step 1 and Step 3.
**Assistant interpretation:** Verify R5 before reporting it.
**Inferred user intent:** A competitive RV32 compiler, with numbers that hold up.
**Commit (code):** N/A (verification)

### What I did
- **Shared files:** `git diff --stat 076053c HEAD -- apps/wasm/src/opt apps/wasm/src/backend/common
  apps/wasm/src/backend/x64 packages/toolkit` is empty.
- **Host gates,** after `npm ci`:
  - `npm test`: 9 suites, 0 failures;
  - `spec`, `spec:native`, `spec:rv32` and `spec:rv32-emu`: each v1 18830 and v2 27343 passed, 0 failed.
- **Other sizes on the emulator.** R5's passes, such as cold copies after a failed fast test and native address
  induction values, depend on sizes and trip counts. So I ran CTK-007 `scripts/61-rv32-bench.ts` (desktop-sized
  modules, not the P4 sizes) at `--div 997` and `--div 131` against native x86-64 at the same n.
  - Every benchmark the emulator finishes agrees: fib, sieve, nbody (n 100 and 763), fannkuch, sha256, chacha20,
    crc32 (n 1 and 3), quicksort, xorshift64 (n 4012 and 30534) and binary_trees.
  - matmul, mandelbrot and jacobi2d exceed the 400 M-instruction limit even at n = 1, at desktop size. This is the
    emulator's limit, not a failure.
- **Board,** lease `coordinator` 05:37:15–05:45:44:
  - `72-r3-firmware.sh engines --flash` gave "Hash of data verified", then `p4.ts ours-build` (binary_trees: 4640
    bytes of code).
  - `p4.ts ours NAME N 1 5`, median Mcycles, mine (R5's table):

    | | mine | R5's table |
    |---|---:|---:|
    | fib | 283.71 | 283.7 |
    | fannkuch | 403.18 | 403.2 |
    | crc32 | 306.81 | 306.8 |
    | quicksort | 417.49 | 417.5 |
    | binary_trees | 509.14 | 509.0 |
    | sha256 | 315.03 | 315.0 |
    
    Checksums agree in every run.
  - `npm run spec:rv32-board -- v2` (the whole suite) from 05:38:48 to 05:45:44 gave "v2: 27341 passed, 2 failed,
    602 skipped … scripts failing: memory_grow". These are the same 2 failures as R3: the 50 MiB grow on a 32 MiB board.

### Why
- R5's passes are its most aggressive (cold copies, carried native addresses), and the result is at parity with
  gcc -O2.

### What worked
- Everything above.

### What didn't work
- N/A

### What I learned
- Each phase got cheaper to check: the model predicted the board within 0.3 % on the geometric mean in each of R5's
  three sessions.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- **Code size:** R5's binary_trees is 4640 bytes of code, against R4's 2228. Inlining three levels of recursion plus
  cold copies trade size for speed; the P4 has room, but smaller targets would not.
- **Inlined recursion:** the result counts fib's inlining of three recursion levels; gcc also inlines its recursion
  (Step 5's correction).

### What should be done in the future
- The vault report for R5.
- R6, if any: binary_trees' pointer chasing (check, add, load per access) and quicksort's short scans. R5's ranking
  is in diary 08, Step 17.
  > **Correction (coordinator, 06:20):** the ranking is in diary 08, Step 16; Step 17 is the Zcmp measurement. Also, total
  > code size fell slightly from R4 to R5 (54,408 → 53,960 bytes); binary_trees (×2.08) and fib (×1.42) grew
  > (phase 6 report agent, CTK-006 `log/09-diary-phase-6-report.md`).

### Code review instructions
- `git -C …/compiler-toolkit-wt/rv32-r5 log --oneline 076053c..d987a95`; the table is
  `apps/wasm/bench/results/2026-12-06-picocalc-p4-ours-r5.md`.

### Technical details
- N/A
