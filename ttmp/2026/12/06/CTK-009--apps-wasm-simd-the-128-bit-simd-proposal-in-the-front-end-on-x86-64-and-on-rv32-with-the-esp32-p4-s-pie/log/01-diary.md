---
Title: Diary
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
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-06T08:00:27.464661913-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

<!-- Log entries in reverse chronological order (newest first) -->

## 2026-12-06 - Entry Title

<!-- Log entry content -->

## 2026-12-06 - Entry Title

<!-- Previous log entry -->

## Step 1: The request, what PIE is on the P4, and the plan

The user asked for SIMD in the WebAssembly compiler, and for Espressif's PIE on the ESP32-P4 in the RV32 backend.
Before planning I checked two facts: that the P4 has PIE, and that ESP-IDF saves its registers across task switches.
The plan has four phases (S1 to S4), and S1 starts now.

### Prompt Context
**User prompt (verbatim):** "Can we add SIMD support too? and PIE for rv32 esp32-p4?"
**Assistant interpretation:** Implement WebAssembly's fixed-width 128-bit SIMD (part of Wasm 2.0) in apps/wasm: front
end and interpreter, the x86-64 backend, and the RV32 backend, using PIE where it fits.
**Inferred user intent:** Close the vectorization gap to native on x86-64 (matmul 1.60×, jacobi2d 1.92×), and
use the P4's vector unit.
**Commit (code):** N/A

### What I did
- **PIE on the P4.** CTK-007 `reference/03-…` records that ESP-IDF 5.4.2 compiles for
  `-march=rv32imafc_zicsr_zifencei_xesppie`, and the probe found the Xesploop hardware loops (part of `xesppie`).
  PIE's vector instructions have not been probed yet.
- **PIE across task switches.** ESP-IDF 5.4.2's FreeRTOS port treats PIE as a lazily saved coprocessor:
  - `components/soc/esp32p4/include/soc/soc_caps.h:181` sets `SOC_CPU_HAS_PIE 1`;
  - `components/freertos/FreeRTOS-Kernel/portable/riscv/portasm.S` has `pie_save_regs` and `pie_restore_regs`
    (`generate_coprocessor_routine pie, PIE_COPROC_IDX, …`, line 327);
  - interrupt entry disables PIE (`pie_disable`, line 512) and re-enables it on return (line 675).
  
  So code in a task, which is where our compiled code runs (a core-1 task), may use PIE; interrupt handlers may not.
- **Created** ticket CTK-009, branch `ctk-009/simd` from `ctk-006/wasm` (PR #5's head), worktree
  `compiler-toolkit-wt/simd`.

### Why
- The plan:
  - **S1, front end:** decode, validate, translate and interpret all of SIMD exactly; the 57 `simd_*` spec scripts
    pass on the interpreter.
  - **S2, x86-64:** v128 in xmm registers, which the float class already uses; SSE4.1 lowering; spec natively in both
    builds; the benchmarks also built with `-msimd128`, against vectorized native and wazero with SIMD on.
  - **S3, RV32 correctness:** v128 legalized to scalars, so spec SIMD passes on the RV32 emulator.
  - **S4, PIE:** probe PIE on the board (semantics, alignment, cycles); PIE in `packages/rv32` (encoder
    byte-identical to GNU as with `xesppie`, emulator, cycle model); integer lanes lowered to PIE.
- **Expectation on the P4,** an inference: PIE is integer-only according to Espressif's documentation, which the
  probe must confirm. The f64 benchmarks (matmul, nbody, jacobi2d) stay soft-float either way. Gains, if any, come
  from integer loops that clang vectorizes.

### What worked
- N/A (planning)

### What didn't work
- N/A

### What I learned
- ESP-IDF's coprocessor scheme covers PIE as it covers the FPU, which removes the main risk of using it from compiled code.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- Whether PIE has any floating-point lanes on the P4: to be settled by S4's probe, not assumed.

### What should be done in the future
- S2 waits for the allocator crash fix (CTK-006 `log/10-…`), because it adds a register class to the shared allocator.

### Code review instructions
- N/A

### Technical details
- N/A
