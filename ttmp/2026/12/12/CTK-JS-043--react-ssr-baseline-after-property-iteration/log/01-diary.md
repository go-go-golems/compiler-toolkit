---
Title: Diary
Ticket: CTK-JS-043
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-12T19:26:25.264509515-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## Step 1 — Set up the merged-tree measurement

The two pull requests have landed. I used compiler-toolkit `91b6357` as the base of `ctk-js-043/react-ssr-baseline`. This measurement compares Node, the normal profiled native compiler and that same compiler with the five selected passes from CTK-JS-042. I kept the harness changes in the ticket.

### Prompt Context

**User prompt (verbatim)** “ok, let's establish the new baseline”

**Assistant interpretation** Measure the 200-render workload on the reserved machine and report the cost to build and run it.

**Inferred user intent** Find out how far the merged renderer remains from Node and distinguish the default compiler from optional optimizations before choosing another change.

### What I did

- Checked the merged revision, JS-041 timing evidence and JS-042 driver. Read the JS benchmark, the timing protocol and gate guide chapters 1 and 8.
- Created CTK-JS-043 with docmgr. Updated the benchmark temporarily to select `iteration`, `dispatch`, `output`, `scan` and `strings`. The normal PGO build remains available alongside it.
- Kept the standard JS capture and training step. Each native compilation reads the same listing, source and profile in its own worker with the benchmark's Node arguments. Stored selection counts, input digests and worker peak RSS alongside the existing stage times.
- Added a separate render before the timed rounds for each configuration. A fresh Python parent runs the usual command, checks its output via the harness and reports the child's Linux peak RSS. Timing still calls the original runner directly.

### Why

Reusing the JS-040 timing patch would request two deleted selectors. Compiling twice in the original worker would make its second memory high-water mark include the first build. An aggregate scheduler RSS sample also includes the harness.

### What worked

`node --conditions=ctk-source tools/bench-js/bench.ts items --workloads react-ssr --builds node,ours-pgo,ssr-iteration --rounds 3` returned just `js/react-ssr`. A probe of `jsCommand` returned different paths ending in `.pgo.so` and `.iteration.pgo.so`. A Python subprocess probe of Node returned 45,216 KiB via child resource usage and 42,656 KiB from within Node before exit. The parent sees the child's full lifetime. The patch round trip left no edits under tools.

### What didn't work

`ls .gate.d/*local* 2>/dev/null` printed `zsh:1: no matches found: .gate.d/*local*`. No local script is necessary. `git switch -c ctk-js-043/react-ssr-baseline` created the branch but reported `error: Unable to create '/home/manuel/code/wesen/go-go-golems/compiler-toolkit/.git/worktrees/js-023-v8-compare/HEAD.lock': Read-only file system` and `fatal: unable to update HEAD`. Confirmed that the branch existed and switched to it with approved access. Review of the initial patch caught an over-escaped newline expression before running.

### What I learned

The old prose confused rounds, renders and rows. The profile tag `N2-R50-SEED54321` means two renders with 50 rows per page. The timed tag `N200-R200-SEED12345` means 200 renders with 200 rows. See the loops over R and N in tools/bench-js/programs/react-ssr.driver.js.

### What was tricky to build

The request uploads a temporary worktree diff. The runner has to see the same build names and file paths at build, timing and report time. A shell exit trap reverses just the ticket patch after the request.

### What warrants a second pair of eyes

Check that both compiler records share source and profile digests and that the selected build really rewrote iteration regions. The old measurements were taken in another request.

### What should be done in the future

Run the comparison and verify each renderer and startup cell.

### Code review instructions

Start with scripts/02-timing.sh and scripts/01-baseline.patch. Compare jsCommand in tools/bench-js/js.ts with runJs and the startup subtraction in tools/bench-js/render.ts.

### Technical details

Three rounds match the prior scheduled baseline and the benchmark default. Memory is one process observation per configuration. The compiler's peak covers the Node worker, including imports and decoding. It excludes the training driver and compiler subprocesses such as cc.
