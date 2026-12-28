---
Title: Diary
Ticket: CTK-GRAPHICS
Status: active
Topics:
    - js
    - frontend
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-28T11:19:46.691937356-05:00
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

Begin with Clunk in F12-OS book/kern/devloop/host/noise-figures.js and the parser in host/noise-draw.mjs. At half level, moving the origin from 800 to 801 changes the screen coordinate from 840.5 to 841.5 without recomputing the 6.5 offset. The attached guide explains the original experiment. This ticket owns the shared frontend. The sibling tickets own executable backends.

This is planning work. See the task list for implementation.

The copied Clunk probe matched sources/graph.txt byte for byte on 74a0bd2. All three compiler tickets passed docmgr doctor.
