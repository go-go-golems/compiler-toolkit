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

## Step 1: Review the three lowering contracts

We need a test for the affine row layout. A valid binary can calculate the wrong points.

### Prompt Context

> Ok, do it, run review on the design docs, then revise.
>
> Then implement, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
>
> And when done,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>  Commit and push the bsidian vault when done (go-go-parc vault).    (also one deepseek review to make sure we are clear and pedagogical)
>
> and as said, any metadata / custom IR / annotations / fragments in the compiler toolkit that allows you to transfer information that makes for efficient lowering / buiilding your own custom optimization passes, anything goes, that's why it's a compiler toolkit

### What I did

Inspected the catalog, Room vertex packing and circuit lowerer. Sent the three guides together to DeepSeek through Pi for a newcomer reading. See design-review.md in sources.

### Why

We need a test for the affine row layout.

### What worked

The integer compute demo compiled. The two Wasm modules validated. The review called for a shear example, cost units, explicit tail ownership and a release rule.

### What didn't work

tools/far.sh run 'true' first reported “ssh: Could not resolve hostname uu: Name or service not known”. The authorized retry worked. A circuit tick(x,y) returning [x,y+dy] with dy zero, block 2 and pack points returned [1,1,3,3] for [1,2,3,4].

### What I learned

The time-kernel input in lower.ts uses loadAll even when the loop advances by two points.

### What was tricky to build

The matrix order changes at the shader boundary. Compare a shear and distinct adjacent inputs.

### What warrants a second pair of eyes

The matrix order changes at the shader boundary. Compare a shear and distinct adjacent inputs.

### What should be done in the future

Qualify the shared expression and execute both lanes.

### Code review instructions

Read the first worked example and compare with host/noise-figures.js lines 403 to 453 in F12-OS. Inspect the loadAll case in apps/circuit/src/lower.ts.
