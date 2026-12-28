---
Title: Diary
Ticket: CTK-GRAPHICS-WASM
Status: active
Topics:
    - js
    - backend
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-28T11:19:59.087682261-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## 2026-12-28 · Assign compiler ownership

**Request**

> perfect. Create the tickets, you can group I think F12-GPU-VECTOR, F12-NOISE-RENDERER  and CTK-GRAPHICS-GPU + CTK-GRAPHICS-PARTITION. CTK tickets in CTK (look if we need to merge some PRs first), F12 tickets here.

> ok, merge both.

> you can turn it from draft into ok

**Investigation**

The first gh pr list returned "error connecting to api.github.com".
Retrying with network access showed two relevant PRs. An unquoted
GitHub contents path also produced "zsh:6: no matches found". Quoting
the query exposed apps/shader/src. The search for CTK-FX was inconclusive.
Do not assume the compute compiler implements that project.

**Decision**

Merged #149 at 72420a1 and marked #148 ready before merging at
74a0bd2. Verified both heads with git merge-base --is-ancestor against
origin/main. Both PRs had two successful GitHub checks. The draft
noted an SSH issue with the shared gate. No full gate rerun here.

Use the Clunk fixture from CTK-GRAPHICS. Inspect apps/circuit/src/kernel.ts, schedule.ts and apps/circuit/test/sample.test.ts from #149. Start with scalar output because it isolates the cost of leaving JavaScript. Pair independent points only where the access and effect rules permit it.

This is planning work. See the task list for implementation.
