---
Title: Diary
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
LastUpdated: 2026-12-06T11:01:04.967466804-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

<!-- Log entries in reverse chronological order (newest first) -->

## 2026-12-06 - Entry Title

<!-- Log entry content -->

## 2026-12-06 - Entry Title

<!-- Previous log entry -->

# Diary (coordinator)

## Step 1: The ticket, the worktree, the machine, and the agent's brief

The user asked for an AArch64 backend for apps/wasm, built by an agent and tested on an ARM machine they named.
I made the ticket, a worktree on `ctk-012/arm64` from `ctk-009/simd` (1a21dae, so the backend starts with SIMD in
the front end and the x86-64 and RV32 SIMD lowerings as models), the agent's diary, and checked the machine.

### Prompt Context
**User prompt (verbatim):** "can you launh one more agent and build a arm64 backend, we have a arm64 machine at manuel@bling.local for you to test"
**Assistant interpretation:** Start one more agent that writes an AArch64 code generator for apps/wasm (next to
x86-64 and RV32) and tests and measures it on `manuel@bling.local`.
**Inferred user intent:** A third native target, on a fast modern ARM core, to see how the backend design carries over
and how it compares with native code and other engines there.
**Commit (code):** N/A

### What I did
- `git -C simd worktree add ../arm64 -b ctk-012/arm64 ctk-009/simd`; `docmgr ticket create-ticket --ticket CTK-012 …`;
  diaries `log/01-diary.md` (mine) and `log/02-diary-aarch64-backend.md` (the agent's).
- Probed the machine over ssh: Linux 7.0.0-1019-nvidia aarch64, NVIDIA GB10, 20 cores: 10 Cortex-X925 at 3.9 GHz
  (CPUs 5–9, 15–19) and 10 Cortex-A725 at 2.8 GHz (CPUs 0–4, 10–14); features include asimd, sve2, i8mm, bf16,
  lse atomics; node v26.8.1, npm, gcc 13.3.0, clang, git, go at /usr/local/go/bin/go; no wazero; 1.1 TB free.
  The same machine runs compiler-workbench's CUDA checks (`~/irwb-cuda/`, timed GPU runs hold
  `~/irwb-cuda/.gpu.lock`).
- Locally: `aarch64-linux-gnu-as` and `qemu-aarch64-static`, no aarch64 gcc.

### Why
- `ctk-009/simd` rather than `main`: it has the newest backend code (v128 in the register allocator, x64 `simd.ts`);
  starting from older code would mean a merge of the SIMD work later.
- Timing on the X925 cores only, pinned: the A725 cores are a different microarchitecture at a lower clock.

### What worked
- ssh to bling non-interactively.

### What didn't work
N/A

### What I learned
- The GB10 is a big.LITTLE part; `lscpu -e` shows which logical CPUs are X925.

### What was tricky to build
N/A

### What warrants a second pair of eyes
- The machine is shared with GPU work; the brief has the agent take its own lock and wait for a quiet machine.

### What should be done in the future
- Vault report when the backend is measured; dashboard section for AArch64 numbers.

### Code review instructions
N/A

### Technical details
- Worktree: `/home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/arm64`.
