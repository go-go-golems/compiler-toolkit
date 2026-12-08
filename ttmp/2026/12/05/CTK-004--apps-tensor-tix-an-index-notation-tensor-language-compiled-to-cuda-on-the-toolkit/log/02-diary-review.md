---
Title: 'Diary: review'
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
LastUpdated: 2026-12-05T19:28:24.781875572-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: review

<!-- Log entries in reverse chronological order (newest first) -->

## 2026-12-05 - Entry Title

<!-- Log entry content -->

## 2026-12-05 - Entry Title

<!-- Previous log entry -->

## Step 1: Review of the tensor port (main agent)

The port was done by a subagent (its diary: `01-diary-tensor-port.md`). This entry records the main agent's
independent check of its report before the branch goes to a PR. Every claim that could be rerun was rerun; all held.

### Evidence and commits
- Branch `ctk-004/tensor`: `08752d5` (toolkit), `debf2fe` (the app), `f8fc7b0` (diary); based on `3bf3246`, which
  `main` contains (PR #1 merged as `77ed3c7`).
- Root `npm test`: toolkit `ℹ tests 33`, `ℹ pass 33`, `ℹ fail 0` twice (checks off, on); app `ℹ tests 30`,
  `ℹ pass 30`, `ℹ fail 0`.
- `packages/toolkit`, `QJS_STACK=57344 QJS=…/qjs-run npm run -s test:quickjs`: blocks 4, examples 13, more 11, types 5,
  `failed 0`, checks off and on. (The subagent's report did not mention QuickJS; AGENTS.md requires it for a change
  to `src/`.)
- `apps/tensor`, `CUDA_REMOTE_HOST=manuel@bling.local npm run test:gpu`: `ℹ tests 9`, `ℹ pass 9`, `ℹ fail 0`,
  `duration_ms 131716`, on the NVIDIA GB10.
- The toolkit change only adds an argument (the matched value) to a rule's `.when` and `.to`; existing rules are
  unaffected.

### Noteworthy decisions or failures
- My first GPU rerun printed only `exit 1`: I had run `npm run -s test:gpu` at the worktree root, which has no such
  script (`npm error Missing script: "test:gpu"`, hidden by `-s`). Not a test failure; run it in `apps/tensor`.
- The app's `npm test` runs with `TK_CHECKS=1` only, not in both modes as the toolkit's does.

### Remaining requirements and next action
- A PR for `ctk-004/tensor` when the user asks.
