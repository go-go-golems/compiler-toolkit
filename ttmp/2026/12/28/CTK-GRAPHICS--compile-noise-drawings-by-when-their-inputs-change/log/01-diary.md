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

## Step 1: Locate the frontend and define a joint experiment

The Clunk line at x = 247 moves along the y axis by 13 times the level.
A compiler can separate that movement from the geometry of the line.
A driver can independently verify the resulting coordinates.

### Prompt Context

**User prompt (verbatim):** "ok, do both, design doc (+ 1 deepseek review, it's fine), then implement, with commit + diary, then vault report when done."

**Assistant interpretation:** Update the compiler guide with the driver fixture
and implement the frontend after the joint design review.

**Inferred user intent:** Support multiple execution paths from one drawing
while preserving all pen effects.

### What I did

Read F12-OS revision babf51c files book/kern/devloop/host/noise-draw.mjs
and noise-figures.js. Inspected CTK 1b77b38 including apps/circuit/src
and apps/js/src/front. Updated design-doc/01 and incorporated the single
DeepSeek newcomer review in sources/deepseek.md.

### Why

The existing generator retains JavaScript control flow. Rebuilding control
flow would add another place where callback timing could diverge. Keep
executable control flow and associate it with an inspectable site list.

### What worked

A Node source-mode import printed "Program function" for Acorn parse
and tk.graph. A second probe parsed the actual catalog with
ecmaVersion:2022 and locations:true. Passing the whole tree through
apps/js/src/front/scopes.ts analyze returned root, scopeOf, fnOf, refs,
holeChecks and annexB. children(tree).length was 1.

### What didn't work

git ls-files | grep -Ei 'ctk-fx|/fx/' produced no matches. I cannot
attribute any code here to CTK-FX. The reviewer could not tell where
the compiler ended or which examples had run. I added status, site
identity, output types and scope boundaries.

### What I learned

The existing JavaScript app resolves lexical bindings including
captured references in arrows. I chose it over Circuit because its
resolver can distinguish two bindings with the same name.

### What was tricky to build

The endpoints can be transformed exactly, while the real pen vibrates
intermediate points. The guide makes the boundary explicit.

### What warrants a second pair of eyes

Check that the independent driver fixture uses the same coordinates.

### What should be done in the future

Implement and check the graph without changing the F12 release pipeline.

### Code review instructions

Read noise-figures.js lines 403–458 beside the guide. Reproduce the
probe with node --conditions=ctk-source on scripts/01-graph.mjs,
passing the absolute CTK root directory.

### Technical details

Half level yields local y coordinates 40.5 and 92.5. With origin 800
the endpoints reach 840.5 and 892.5. The extra six strokes depend on
a strict comparison with 0.03.
