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

## Step 2: main merged again after PR #2 went in

PR #2 was merged after Step 1, and package-lock.json conflicted again, as Step 1 expected. Same resolution.

### Prompt Context
**User prompt (verbatim):** "resolve conflict on #4 again"
**Assistant interpretation:** Merge the new main into the branch and resolve the lock conflict.
**Inferred user intent:** Merge #4.
**Commit (code):** 6e64d12 — "Merge origin/main (PR #2, apps/tensor) into ctk-005/typed: resolve the package-lock.json conflict again"

### Evidence and commits
- `git merge --no-ff --no-commit origin/main` (main at 42e6c91, "Merge pull request #2 …"): `CONFLICT (content): Merge
  conflict in package-lock.json`, nothing else. `git checkout --theirs package-lock.json`, `npm install
  --package-lock-only`: workspaces apps/query, apps/tensor, apps/typed, packages/toolkit; 19 changed lines against main,
  only the apps/typed entry and its link.
- After `npm ci`: root `npm test` toolkit 36/36 (both modes), query 36/36 and 4/4, tensor 31/31, typed 35/35;
  `npm run test:corpus` 51 projects, O2 199340 / 10497692, speed 350704 / 7988972 (unchanged); README check
  `every block is current`.

### Noteworthy decisions or failures
- N/A

### Remaining requirements and next action
- Push; the user merges #4.
