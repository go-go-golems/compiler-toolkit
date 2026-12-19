---
Title: Implementation diary
Ticket: CTK-OS-003
Status: active
Topics:
    - frontend
    - backend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-19T18:24:25.721464354-05:00
WhatFor: ""
WhenToUse: ""
---

# Implementation diary


## Step 1: Start from the reviewed compiler

I created an isolated implementation branch from the build that produced the review failures. The original design ticket was present only in the main working directory. I copied that ticket here to keep the design, tests and code together.

### Prompt Context

**User prompt (verbatim)**

> implement, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
>
> then when done,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>  Commit and push the bsidian vault when done (go-go-parc vault).

**Assistant interpretation** Implement and verify CTK-OS-003, preserve review evidence and publish a full technical article.

**Inferred user intent** Make the modular compiler and kernel useful to the next contributor and explain their behavior from actual measurements.

### What I did

Checked worktrees and branch tips, copied CTK-OS-003 into the new worktree, created this log and added a vault task. Installed the locked workspace dependencies with `npm install --offline --ignore-scripts --no-audit --no-fund`.

### Why

The base contains the module and continuation utilities. Main alone lacks them.

### What worked

The worktree started clean at c22d462. The offline install added 117 packages.

### What didn't work

`git worktree add -b ctk-os-003/modular-courier /tmp/ctk-os-003-courier c22d462` failed with `fatal: cannot lock ref 'refs/heads/ctk-os-003/modular-courier': unable to create directory for .git/refs/heads/ctk-os-003/modular-courier`. Repeating with permission to update Git metadata succeeded. `cat ../go-go-parc/AGENTS.md` reported `No such file or directory`. I used the vault skills and existing notes.

### What I learned

The application already has a planner and an engine split. The compiler parts can move without moving the runner.

### What was tricky to build

The source branch and main each carry different ticket notes. The review checks stay in the main ticket until ported as regression cases.

### What warrants a second pair of eyes

Avoid editing the colleague's branch or staging unrelated vault files.

### What should be done in the future

Extract the planner and make it host independent.

### Code review instructions

Compare this branch against c22d462. Use that revision for gate requests.

### Technical details

The original vault has two unrelated untracked files. Only the new project report is in scope.
