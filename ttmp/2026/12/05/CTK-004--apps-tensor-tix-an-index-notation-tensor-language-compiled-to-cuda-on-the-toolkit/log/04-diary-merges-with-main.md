---
Title: 'Diary: merges with main'
Ticket: CTK-004
Status: active
Topics:
    - compiler
    - typescript
    - tensor
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-05T22:58:56.239848814-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: merges with main

## Step 1: main merged into ctk-004/tensor after PR #3 went in first

PR #3 (apps/query) was merged into main before this PR, so the conflicts that the review agent's trial merge
(#2 -> #3 -> #4) had found now came from main. I merged origin/main into the branch; no force-push.

### Prompt Context
**User prompt (verbatim):** "resolve conflicts on https://github.com/go-go-golems/compiler-toolkit/pull/2 https://github.com/go-go-golems/compiler-toolkit/pull/4"
**Assistant interpretation:** Make PRs #2 and #4 mergeable again without rewriting their history.
**Inferred user intent:** Merge the remaining PRs.
**Commit (code):** cd88103 — "Merge origin/main (PR #3, apps/query) into ctk-004/tensor: resolve the conflicts with #3"

### Evidence and commits
- `git merge --no-ff --no-commit origin/main`: `CONFLICT (content)` in package-lock.json, packages/toolkit/docs/guide.md,
  packages/toolkit/test/more.test.ts; `Resolved '…' using previous resolution.` for all three (rerere, from the trial
  merge).
- Checked by hand: no conflict markers; more.test.ts has base 10 + main's 3 + this branch's 1 = 14 tests; the guide's
  RuleSet table has `match(pattern)`, `when(…)` and `to(…)`; package-lock.json is byte-identical to
  `npm install --package-lock-only`.
- After `npm ci`: root `npm test` toolkit 36/36 (both modes), query 36/36 and 4/4, tensor 31/31;
  `node --conditions=ctk-source ttmp/…/scripts/03-readme-outputs.ts` → `47 blocks, 0 not current (GPU blocks not run)`;
  QuickJS (`QJS_STACK=57344 QJS=…/build/qjs/qjs-run npm run test:quickjs`): blocks 4, examples 13, more 14, types 5, 0
  failed, checks off and on.
- Pushed; GitHub: `MERGEABLE CLEAN`; CI test (22) and test (24) pass.

### Noteworthy decisions or failures
- N/A

### Remaining requirements and next action
- After #2 is merged, #4 will likely conflict again in package-lock.json (both add a workspace).
