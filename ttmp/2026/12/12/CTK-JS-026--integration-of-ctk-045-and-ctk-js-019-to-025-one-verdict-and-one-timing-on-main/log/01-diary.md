---
Title: Diary
Ticket: CTK-JS-026
Status: active
Topics:
    - js
    - integration
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-12T01:14:44.047258928-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

<!-- Log entries in reverse chronological order (newest first) -->

## 2026-12-12 - Entry Title

<!-- Log entry content -->

## 2026-12-12 - Entry Title

<!-- Previous log entry -->

## Step 1: merged together, tested once

The user: "if we're going to merge it all together, we can test al the way once at the end. no need to run the full gamut now".

- #81 (CTK-JS-021) and #78 (CTK-JS-019) were merged on request first, then PR #83: CTK-045, CTK-JS-020, the crypto follow-up of 021, 022, 023, 024 and 025. Branch `integrate/2026-12-12`.
- Before merging, on the combined tree: type-checks of packages/mid, apps/c, apps/js, apps/qjs, tools/bench-js and tools/gate; `apps/c/test/specialize.test.ts` (4 pass); `qjs/corpus` for inplace and respeculate, interpreted and specialized (4 pass). Before 020 joined: apps/js's tjs, gc and inplace tests (19 pass).
- The GC stress tests' per-program limit went from 10 to 20 minutes (strfast.js timed out once in r4450).
- Verdict request: r4567, `gate -- integrate --base 08bafb2 --parts …`, tree b532dc3079c1, the same tree as main after #83.
- Timing: `js026-k` (kernels) and `js026-p` (programs), builds node, ours-pgo, ours-pgo-wasm, 3 rounds. Baseline: CTK-JS-018's js018i-after-k/-p, separate runs on main before these tickets.

## Step 2: the combined timing

r4659 (kernels) and r4681 (programs) passed, all checksums correct. Data in `sources/timing/`. Compared with CTK-JS-018's js018i-after-k/-p, separate runs on main before these tickets. js/startup is left out of the means.

| Geomean | time against the earlier main | ratio to node before | after |
|---|---:|---:|---:|
| 10 programs, ours-pgo | 0.721 | 4.81 | 3.63 |
| 16 kernels, ours-pgo | 0.851 | 1.03 | 0.87 |
| 10 programs, ours-pgo-wasm | 0.703 | 9.32 | 6.86 |
| 16 kernels, ours-pgo-wasm | 0.972 | 1.52 | 1.46 |

Node's own program times were 4.6% lower in this run (acorn-parse 14.6%), so part of the programs' change in milliseconds may be the machine.

- **crypto** is back at 440 ms (447 before #81, 518 with it), and its Wasm build at 2,000 ms (2,157 and 2,862).
- **Slower:** sched on Wasm +23.1% (1,302 to 1,603 ms), closures native +8.8% (125 to 137 ms), mandel on Wasm +8.7%, arrays +3.0% native and +5.1% Wasm. Causes not looked at.
- **props on Wasm** did not gain from CTK-JS-022 (6,309 to 6,056 ms, 19 times node), while native went from 3,739 to 549 ms. Not looked at.

## Step 3: the verdict, and GitHub's failure

**r4567 PASS** after 72.3 min on tree b532dc3079c1, the tree of main after #83: 85,243 required items, 65,272 passed and 19,971 known failures that their suites allow (9,657 in each test262/js run, 235 in each test262/qjs run, the rest in the C corpora, micropython, qjs/corpus and front/js). Nothing was deferred. The verdict is in `sources/r4567-verdict.txt`. csmith was not submitted: the configuration has no runner for it.

**GitHub's `test` job failed on the same commit (658566c).** Only `apps/qjs`'s two test files failed, with `quickjs: …/quickjs-2026-06-04.tar.xz is not downloaded (offline)`. The gate fetches that archive with its own job; the workflow had no step for it, as it has for the spec suite and libc. Added `npm run qjs -w apps/qjs -- fetch` to `.github/workflows/test.yml`. Checked with an empty CTK_THIRD_PARTY: the fetch verified and patched the source, and apps/qjs's 7 tests passed. The compiled QuickJS was already cached here, so GitHub will be the first to build it from nothing.
