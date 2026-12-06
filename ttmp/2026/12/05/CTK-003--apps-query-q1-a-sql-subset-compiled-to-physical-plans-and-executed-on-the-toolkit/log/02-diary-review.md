---
Title: 'Diary: review'
Ticket: CTK-003
Status: active
Topics:
    - compiler
    - typescript
    - query
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-05T19:31:22.319907637-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: review

<!-- Log entries in reverse chronological order (newest first) -->

## 2026-12-05 - Entry Title

<!-- Log entry content -->

## 2026-12-05 - Entry Title

<!-- Previous log entry -->

## Step 1: Review of the query port (main agent)

The port was done by a subagent (its diary: `01-diary-query-port.md`). This entry records the main agent's
independent check of its report, and a trial merge with the tensor port, whose toolkit change touches the same files.

### Evidence and commits
- Branch `ctk-003/query`: `48c9bc0` (toolkit: as-patterns, `tk.choose` per function), `7db8d07`, `69cbb85`, `64c4882`
  (the app), `7e3fc61` (diary); based on `3bf3246`, which `main` contains.
- Root `npm test`: toolkit `ℹ tests 34`, `ℹ pass 34`, `ℹ fail 0` twice; app `ℹ tests 30` / `ℹ pass 30` and, under
  `TK_CHECKS=1`, `ℹ tests 4` / `ℹ pass 4`; no failures.
- `packages/toolkit`: `npm run -s test:dist` 34/34 twice. QuickJS with the P4's runner and stack
  (`QJS_STACK=57344 QJS=…/agent-a82d0f832c2bb2eb4/build/qjs/qjs-run`): blocks 4, examples 13, more 12, types 5,
  `failed 0`, checks off and on. The subagent had used a plain `qjs` from another project, without the 56 KB stack;
  the runner exists in the gb-riscv32 lab worktree that CTK-001's diary names.
- Trial merge, scratch worktree from `main` (`77ed3c7`): `git merge ctk-004/tensor` clean, then
  `git merge ctk-003/query` → `CONFLICT (content)` in `packages/toolkit/test/more.test.ts`,
  `packages/toolkit/docs/guide.md` and `package-lock.json`. `rules.ts` and `types.test.ts` merged automatically. Each
  conflict is two additions at one place: keep both tests; in the guide's RuleSet table, take query's `match` row
  (as-patterns) and tensor's `when`/`to` rows (the matched value); regenerate the lock with
  `npm install --package-lock-only`. Resolved that way: toolkit 35/35 twice, query 30 + 4, tensor 30, no failures.

### Noteworthy decisions or failures
- The two toolkit changes are compatible: as-patterns put matched values into the bindings; tensor's change passes the
  top matched value as an extra argument. Both stay.
- `apps/query` depends on the toolkit as `^0.2.0`, `apps/tensor` as `*`; both resolve to the workspace.

### Remaining requirements and next action
- PRs when the user asks; the second of query/tensor to merge needs the resolution above.
