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
