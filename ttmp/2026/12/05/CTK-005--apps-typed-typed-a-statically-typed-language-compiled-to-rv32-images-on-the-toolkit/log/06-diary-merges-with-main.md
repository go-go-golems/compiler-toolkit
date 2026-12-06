---
Title: 'Diary: merges with main'
Ticket: CTK-005
Status: active
Topics:
    - compiler
    - typescript
    - rv32
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-05T22:58:58.129789882-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: merges with main

## Step 1: main merged into ctk-005/typed after PR #3 went in first

PR #3 (apps/query) was merged before this PR; the only conflict was package-lock.json. I merged origin/main into the
branch and regenerated the lock; no force-push.

### Prompt Context
**User prompt (verbatim):** "resolve conflicts on https://github.com/go-go-golems/compiler-toolkit/pull/2 https://github.com/go-go-golems/compiler-toolkit/pull/4"
**Assistant interpretation:** Make PRs #2 and #4 mergeable again without rewriting their history.
**Inferred user intent:** Merge the remaining PRs.
**Commit (code):** 77b81b2 — "Merge origin/main (PR #3, apps/query) into ctk-005/typed: resolve the package-lock.json conflict"

### Evidence and commits
- `git merge --no-ff --no-commit origin/main`: `CONFLICT (content): Merge conflict in package-lock.json`; rerere had no
  resolution for this order. `git checkout --theirs package-lock.json`, then `npm install --package-lock-only`: the
  lock's workspaces are apps/query, apps/typed, packages/toolkit; against main it adds only apps/typed and its link.
- After `npm ci`: root `npm test` toolkit 35/35 (both modes), query 36/36 and 4/4, typed 35/35; `npm run test:corpus`:
  51 projects, O2 199340 image bytes and 10497692 instructions run, speed 350704 and 7988972 (unchanged);
  `11-readme-blocks.mjs apps/typed --check --quick` → `every block is current`.
- Pushed; GitHub: `MERGEABLE CLEAN`.

### Noteworthy decisions or failures
- N/A

### Remaining requirements and next action
- After #2 is merged, this branch will likely conflict again in package-lock.json; the same regeneration resolves it.
