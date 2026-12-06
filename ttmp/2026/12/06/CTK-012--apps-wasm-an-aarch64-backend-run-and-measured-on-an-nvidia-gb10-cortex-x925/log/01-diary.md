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

## Step 2: PR #12 and its review: v128 arguments the array entry could not load

I merged origin/main into the branch twice, first with #10 and then with #11. The one conflict,
`apps/wasm/src/native/bench.ts` (main's `vectorize` option beside arm64's skip of unsupported modules), was resolved by
rerere. I opened PR #12 once both machines' gates passed on 27c1701. The automated review found one real bug: an export
whose v128 parameter sits at a slot offset that no load immediate encodes produced assembler text that does not
assemble. The array entry now loads its slots through the emitter's `memImm` rule.

### Prompt Context
**User prompt (verbatim):** "https://github.com/go-go-golems/compiler-toolkit/pull/12 <- address code review comment, then merge and continue"
**Assistant interpretation:** Fix the review finding with a test, gate it, merge #12, then go on to the cleanup PR.
**Inferred user intent:** Land the AArch64 backend without the known bug, and keep the sequence moving.
**Commit (code):** the commit after this entry, "apps/wasm a64: the array entry loads arguments at any slot offset (PR #12 review)"

### What I did
- **Gates on 27c1701:**
  - bling, `scripts/05-suite.sh`: npm test 263/263 in both modes; spec v1 18,830 and v2 52,811, plain and `--checked`;
    benchmark checksums all equal;
  - uu, `27-pr5-review-gates-uu.sh a64m2`: npm test 0 failures; spec v1/v2 on 5 engines; c-testsuite 216/217/217;
    torture 1,455 ×3.
- **Review comment 4819491259 (P2, `a64/module.ts:144`).** With 33 i32 parameters and then a v128, `arrayEntry`
  emitted `ldr q0, [x19, #264]`. 264 is not a multiple of 16, which `ldr q` with a scaled offset needs, and it is past
  `ldur`'s −256…255.
- **Fix.** A `slotLoad` helper uses `memImm`, the same rule as `emit.ts`'s `access`: a scaled `ldr`, else `ldur`,
  else the address in x16 (`movImm` + `add`). Stack copies use it too, which removes the old
  `array entry: too many parameters` limit.
- **Test** "a64 array entries: v128 arguments at any slot offset, assembled and run natively" (`test/a64.test.ts`):
  - `wide` has 33 i32s, a v128 at 264, an i32 and a v128 at 288; `narrow` has an i32 and a v128 at 8 (`ldur`);
  - the AArch64 text assembles with `aarch64-linux-gnu-as`;
  - a spec script with v128 arguments runs on the interpreter and natively in both builds: x86-64 here, AArch64 when
    bling runs the suite.
  - It fails on the old module.ts: the text contains `ldr q0, [x19, #264]`.

### Why
- The reviewer suggested reusing the emitter's offset handling; `memImm` is that rule, so the two cannot disagree.

### What worked
- The test passes locally, and fails on the old code.

### What didn't work
- N/A.

### What I learned
- The array entry was the one place in the backend that wrote a load immediate without asking `memImm`.

### What was tricky to build
- `scriptAgrees` only passes i32 arguments, so the test writes its own spec script with `v128` arguments (`lane_type`
  i32) for the native runner.

### What warrants a second pair of eyes
- x16 as the scratch: it is IP0, never an argument register, and every `slotLoad` uses it on its own.

### What should be done in the future
- N/A.

### Code review instructions
- `apps/wasm/src/backend/a64/module.ts` `arrayEntry`; `apps/wasm/test/a64.test.ts`, the last test.
- Run `cd apps/wasm && node --conditions=ctk-source --test test/a64.test.ts`.

### Technical details
- The gates on this commit (bling suite, apps/wasm's npm test locally) are in Step 3.

## Step 3: The review fix gated; PR #12 merged

The fix ae3a728 passed the AArch64 suite on bling and GitHub's CI. As the user asked in Step 2's prompt, I then merged
PR #12 (merge commit 9d90725).

### Evidence and commits
- bling, `scripts/05-suite.sh` on ae3a728:
  - npm test 264/264 in both modes. The new array-entry test ran natively on AArch64 in both, one more than before;
  - spec v1 18,830 and v2 52,811, 0 failed, plain and `--checked`;
  - bench-build ok; checksums ok.
- Locally (x86-64): `test/a64.test.ts` 7/7. That includes the AArch64 assembly of every spec module in both builds and
  the new test's native run.
- CI: test (22) and test (24) pass.
- uu was not rerun for ae3a728. The change is confined to `backend/a64/module.ts` plus one test, and 27c1701's uu
  gates (Step 2) cover the rest of the tree.

### Noteworthy decisions or failures
None.

### Remaining requirements and next action
CTK-012 is merged. Timing on arm64 with the new runner (tools/bench) remains, in CTK-016's list.
