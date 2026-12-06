---
Title: 'Diary: gaps'
Ticket: CTK-014
Status: active
Topics:
    - compilers
    - performance
    - llvm
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-06T15:57:04.983861131-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: gaps

The diary of the CTK-014 analysis agent (role: gaps). Worktree `compiler-toolkit-wt/gaps`, branch `ctk-014/gaps`
(made from `ctk-011/realworld` at a3094b4; ticket commit 5151f91). Steps are in chronological order.

## Step 1: The assignment, the ticket, and what the dashboard already says

The coordinator handed me CTK-014: go over all our compiler work and benchmarks, find where we lose time against
upstream LLVM, and rank the optimizations that would close the gap. I read the ticket (index.md, tasks.md), the
repo's AGENTS.md, CTK-011's uu scripts (17-uu.sh, 19-uu-timed.sh, 16-uu-setup.sh, 30-uu-simd-runs.sh,
31-combine-runs.ts) and the dashboard artifact's data files (read-only; I do not publish to it).

### Prompt Context
**User prompt (verbatim):** "then a new ticket to inspect our gaps with upstream llvm and whch optimizations would
help or could be improved" and "so, one docmgr ticket for making a general purpose tool, new repo, implementation,
push. then, a new ticket for going over all our work and benchmarks, and figuring out what to improve"
**Assistant interpretation:** Measure three gaps apart (ctk-c vs clang on the same Wasm backend; our Wasm backend vs
clang native; our RV32 vs clang rv32 on the cycle model), find what each LLVM -O2 pass is worth on our workloads
(knockouts), look at what the valuable passes did in the hot functions (trace-repl), compare with what ctk-c and our
backends do, and rank the improvements with evidence, gain, cost and risk.
**Inferred user intent:** A prioritized, evidence-backed roadmap for the compilers' performance work, plus data for
the benchmark dashboard.
**Commit (code):** N/A

### What I did
- Read the ticket and the coordinator's brief; created this diary (`docmgr doc add --ticket CTK-014 --doc-type log
  --title "Diary: gaps"`).
- Read the dashboard (artifact 17c01e0e…): it is a store-based dashboard with eight datasets, each a fixed CSV. The
  ones that matter here: `x64_simd` (laptop i7-1165G7, ms: native, ours, ours_simd, ctkc), `a64_bench` (GB10,
  ms), `p4_c` (board cycles: native gcc -O2, clang's Wasm on our RV32, ctk-c's Wasm on our RV32), `c3_passes`
  (cycle model, ctk-c over clang after each C3 optimization).

### What worked
- `db_list` on `datasets` and `read_asset` on the CSVs read the dashboard's data.

### What didn't work
- `read_artifact` does not serve a type-based artifact's content ("This artifact is made from a type, so this tool
  shows none of its content"); the store had to be read instead.

### What I learned
- The dashboard's x86-64 numbers are from the laptop (before timing moved to uu); the kernel-suite ratios I need
  must be re-measured on uu. Laptop, ms, ctk-c vs clang's Wasm on our backend: matmul 1488.0 vs 923.6, jacobi2d
  1565.0 vs 1056.9, fannkuch 540.7 vs 424.8, fib 698.7 vs 591.8; ctk-c is level or ahead on sha256, chacha20,
  crc32, mandelbrot, binary_trees.
- On the P4 board (Mcycles), clang's Wasm through our RV32 against native gcc -O2: binary_trees 705.9 vs 365.4,
  fannkuch 489.6 vs 392.3, quicksort 450.4 vs 360.0, chacha20 441.8 vs 357.3; ctk-c is worse than clang on
  fannkuch (674.9) and quicksort (482.7).

### What was tricky to build
N/A

### What warrants a second pair of eyes
N/A

### What should be done in the future
N/A

### Code review instructions
N/A

### Technical details
Dashboard dataset ids: a64_bench, c3_passes, conformance, findings, p4_c, p4_wasm, x64_simd, x64_wasm.
