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
