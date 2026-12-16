---
Title: Heap implementation diary
Ticket: CTK-CL-PERF-05
Status: active
Topics:
    - backend
    - frontend
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Host heap representation, allocation, tracing and measured controls.
LastUpdated: 2026-12-16T10:52:40.73662825-05:00
WhatFor: Capture the evidence for the memory workstream.
WhenToUse: Before reproducing a heap experiment or changing its runtime boundary.
---

# Heap implementation diary

## Step 1: Establish a worktree and a stable population

I started the heap work in `/tmp/ctk-perf05-memory` on `ctk/cl-perf-05` at `9b64a50`. This branch isolates the heap from the concurrent compiler and entry policy experiments. I revised the design to specify what can be tested independently of the forthcoming native frame maps and introduced the matched population checks before touching the runtime.

### Prompt Context

**User prompt (verbatim)**

> Then implement, you can use subagents when appropriate. All should commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
>
> After each milestone / significant work is done:
>  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>  Commit and push the bsidian vault when done (go-go-parc vault).

**Assistant interpretation** Implement the independent storage and tracing work in PERF-05. The coordinator owns the vault reports and publication.

**Inferred user intent** Judge representation changes on observable language behavior and memory and execution costs.

### What I did

- Read the CL-018 sustained study and the existing `Heap`, checked the frozen r10529 and r10231 controls and extended the design. Created this log with `docmgr doc add --ticket CTK-CL-PERF-05 --doc-type log --title 'Heap implementation diary'`.
- Added `gate/51-heap.ts`, `scripts/01-workload.mjs` and `scripts/01-timing.sh`. The two-host diagnostic and the timing workers share one workload and independent answers.
- Prepared the new workspace with `npm install --offline --ignore-scripts --no-audit --no-fund`. It added 40 packages. Linked this ticket with `npm run -s gate -- link ttmp/2026/12/16/CTK-CL-PERF-05--compact-lisp-storage-and-native-garbage-collection/gate` and submitted `ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 9b64a50 --suites cl/heap-population --no-supersede` in tmux.

### Why

The reference inputs have stable names and answers but they do not isolate the incremental resident cost of a large live population. A bounded arena and alternating live and dead pairs fix both the payload allocation and amount of movement. This separates metadata cost from changing list length and resizing of Lisp payload storage.

### What worked

The local planner identified the declared x64 and arm64 demands after the linked-worktree permission correction. The remote verdict is recorded separately.

### What didn't work

- `ls -ld node_modules` returned `ls: cannot access 'node_modules': No such file or directory` on the fresh worktree. Installed workspace dependencies offline.
- `npm run -s gate -- plan test --base 9b64a50 --suites cl/heap-population` initially returned `gate: Command failed: git -C /tmp/ctk-perf05-memory add -A` and `error: unable to create temporary file: Read-only file system`. The linked worktree needs permission to access the shared Git object store even when Gate plans locally. Reran with the project escalation mechanism and got a two-item plan.

### What I learned

The prior CL-018 study ties its 668 retained closures and 43 active files to an ASDF receipt. The benchmark derives both counts with the same reader. The 256 list elements match the scalar study. A full paired allocation cycle creates 342,016 objects and must move 513,024 words.

### What was tricky to build

Two processes can have equal live Lisp data and unequal allocator and V8 reservation. The diagnostic records Lisp counters and explicitly collects V8 before reading the memory observation. The timing worker omits that intervention. Hot Lisp code sees the same arguments and follows the same declared input per backend.

### What warrants a second pair of eyes

Review whether the reservoir of deleted map keys survives a peak. Verify that the list program does real native work and that unobserved allocations cannot invalidate the arithmetic control.

### What should be done in the future

Compare the stock measurements with dense metadata, then reconsider the retained map and marking frontier based on the measured outcomes. Keep native allocation independent until the runtime protocol is agreed with PERF-04.

### Code review instructions

Start with `pairs` and `list` in [the worker](../scripts/01-workload.mjs). Check the [registration](../gate/51-heap.ts) against actual imports and `history` from CL-018. Review [the first request](../sources/01-probe.txt).

### Technical details

Only the routed Gate client schedules tests. The three process types occupy every order position once per timing request. The command uses `tools/bench/uu.sh` with the same scoped transport as the repository's Gate wrapper.

Gate r10548 on `8702eab2554ecaba` passed both declared items in 7 seconds. This is the diagnostic control, not a complete checkpoint. The service reported Gate `b24aba9e4bbc` and this client `6be1c63176d2`. The tests used the server scheduler.
