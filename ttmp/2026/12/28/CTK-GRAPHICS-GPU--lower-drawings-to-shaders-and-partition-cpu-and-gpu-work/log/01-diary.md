---
Title: Diary
Ticket: CTK-GRAPHICS-GPU
Status: active
Topics:
    - frontend
    - backend
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-28T11:20:00.144378594-05:00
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

Read CTK-GPU-001 and apps/shader/src/index.ts, ir.ts, portable.ts and xelp.ts from #148. Its unsigned integer compute map does not establish floating point vertex support. Inspect apps/circuit before adding another numerical representation. Use a fixed split as a baseline because conversion and synchronization may outweigh a faster kernel.

This is planning work. See the task list for implementation.
