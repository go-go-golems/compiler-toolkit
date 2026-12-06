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
Summary: "Phase R5 of CTK-007: fewer instructions where the RV32 backend trails native gcc on the ESP32-P4 (binary_trees, fannkuch, quicksort), each change measured with the P4 cycle model and confirmed on the board in groups."
LastUpdated: 2026-12-06T03:21:05.320686068-05:00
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
