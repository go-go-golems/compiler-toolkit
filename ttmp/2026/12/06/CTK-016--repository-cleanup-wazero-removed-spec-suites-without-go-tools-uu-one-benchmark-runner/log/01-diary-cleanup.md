---
Title: 'Diary: cleanup'
Ticket: CTK-016
Status: active
Topics:
    - cleanup
    - benchmarks
    - infrastructure
    - webassembly
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-06T17:16:25.699336711-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: cleanup

## Step 1: The cleanup ticket, and the three unmerged branches merged in

The cleanup PR (wazero out, spec suites without Go, the uu scripts as `tools/uu/`, one benchmark runner,
housekeeping) has to sit on top of three branches whose PRs have not landed: the vectorizer (ctk-013/vec), the
AArch64 backend (ctk-012/arm64) and real-world C (ctk-011/realworld). Most of what the cleanup touches (the uu
scripts, three of the five benchmark runners, the realworld harness's wazero engine) exists only there. I created
this ticket and its diary, and merged the three branches into `ctk-016/cleanup` in the order given.

### Prompt Context
**User prompt (verbatim):** "make cleanup PR", pasted with the coordinator's proposal, which is the scope:

> 1. Remove wazero.
>    - Code: apps/c/src/wazero.ts, the Go benchmark harness in apps/wasm/bench/wazero/, and the wazero engines in bench/run.ts.
>    - Spec suites: the runner reads its test scripts out of wazero's Go module cache. I'd switch it to a pinned, checksummed download of the official WebAssembly spec test suite, so the checks no longer need Go at all.
>    - Old result files stay as history.
> 2. One benchmark runner and one results format. Today there are five: apps/wasm/bench/run.ts; CTK-008's benchmark scripts; CTK-011's timing scripts (19, 30, 31, 55, 61–63); CTK-013's comparison scripts; the real-world harness's timing. One tool would take workloads × builds × engines, run them on uu and write one JSON format. The dashboard's data would come straight from it.
> 3. Move the uu scripts into the repo (tools/uu/). The setup, sync, checks and timing wrapper (16–19) currently live in a ticket folder, but they're infrastructure now. Also drop the workaround in CTK-006's script 27 that patches files on uu.
> 4. Housekeeping: Delete merged worktrees and branches […]. Close the finished tickets (CTK-006 to CTK-013). Fix stale README counts, such as rv32emu torture 1,453 → 1,455.

**Assistant interpretation:** The coordinator's brief narrows it: worktrees, branches and the pve VMs are the
coordinator's; the tree optimizer and Typed's backend are CTK-015's. Everything else above is mine, on
`ctk-016/cleanup` on top of the three unmerged branches; commit, don't push; gates on uu through the new
`tools/uu` gates script.
**Inferred user intent:** One PR that removes dead weight (wazero, Go), turns ticket-folder infrastructure into
maintained tools, and leaves one way to time things whose output feeds the dashboard.
**Commit (code):** 5faf334, 92ade8f, 4fd68f3 (the three merges)

### What I did
- `docmgr ticket create-ticket --ticket CTK-016 --title "Repository cleanup: wazero removed, spec suites without Go, tools/uu, one benchmark runner" --topics cleanup,benchmarks,infrastructure,webassembly`
  and `docmgr doc add --ticket CTK-016 --doc-type log --title "Diary: cleanup"`.
- `git merge --no-edit ctk-013/vec` (a2bb8b3): clean, 5faf334.
- `git merge --no-edit ctk-012/arm64` (7209250): `CONFLICT (content): Merge conflict in apps/wasm/src/native/bench.ts`,
  the expected one. HEAD passed `vectorize` to `compileToSo`; arm64 wrapped the call in a `try` that skips a module
  with an `UnsupportedError`. Kept both (the `try` with `vectorize` in the options): 92ade8f.
- `git merge --no-edit ctk-011/realworld` (1ebc820): a second, unannounced conflict in `apps/wasm/test/asm.ts`.
  HEAD (via vec/SIMD) added imported and defined globals to the test assembler's `ModuleDef`; realworld added
  imported functions. Both write the import section (2) and shift export indices. Merged into one import section
  (functions, then globals) and exports that offset functions by the imported functions and globals by the
  imported globals: 4fd68f3.

### Why
The cleanup's diff must be only the cleanup once the three PRs land, and the files it changes must exist here.

### What worked
rerere recorded both resolutions (`Recorded resolution for 'apps/wasm/src/native/bench.ts'`), so a re-merge
replays them.

### What didn't work
N/A

### What I learned
`merge.ff` is off in this repository: even the vec merge, which could fast-forward, made a merge commit.

### What was tricky to build
N/A

### What warrants a second pair of eyes
The `asm.ts` resolution: index spaces are separate for functions and globals, so one import section with both
kinds is valid and the offsets are independent.

### What should be done in the future
Merge again when a branch gets new commits (ctk-011/sqlite-lua is not in ctk-011/realworld yet) and merge
origin/main once the three land.

### Code review instructions
`git show 92ade8f -- apps/wasm/src/native/bench.ts`, `git show 4fd68f3 -- apps/wasm/test/asm.ts`.

### Technical details
Base: origin/main 78550ea (PR #5 and PR #9 merged).
