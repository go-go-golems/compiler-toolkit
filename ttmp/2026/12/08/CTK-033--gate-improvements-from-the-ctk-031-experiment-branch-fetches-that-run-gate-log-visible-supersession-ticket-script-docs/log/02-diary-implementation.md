---
Title: 'Diary: implementation'
Ticket: CTK-033
Status: active
Topics:
    - gate
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "The implementation of CTK-033 items 1-18 (design-doc/01 §10 order), one step per item or group, with commands, failures and commits."
LastUpdated: 2026-12-08T07:44:37.208830716-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: implementation

The diary of the subagent that implements CTK-033's eighteen gate improvements in the order of design-doc/01 §10.
Steps are chronological (oldest first, as in `log/01`).

## Step 1: The request, the worktree, the baseline, and the lock file

I read the plan (design-doc/01, all of it), `tasks.md` and the planning diary, ran `npm install` in the worktree, and
took the gate's test baseline. `npm install` modified `package-lock.json` as the plan's §9 predicts; the fix was the
one `bin` entry npm writes plus the bin's executable bit, so I committed both on their own.

### Prompt Context
**User prompt (verbatim):** "implement CTK-033, commit at appropriate intervals and keep a detailed diary as you work
(using the diary format from the skill)"
**Assistant interpretation:** Build items 1-18 of design-doc/01 in §10's order, each with a test that fails without it,
its docs and error messages, its task ticked and an "As built" note where the build differs; write recommendations
under §8.1-8.3 without implementing them (beyond C8's default); commit per item; no push, no PR. The coordinator's
brief (a summary, not the user's words) adds: test narrowly (`npm test` in `tools/gate`), show real behaviour in the toy
repository and `--here`, one `test --here --base origin/main` at the end, nothing on uu.
**Inferred user intent:** The gate stops failing its users the ways CTK-031's four agents showed, in one reviewable PR.
**Commit (code):** 5bb0bc6 — "package-lock.json: the gate's bin entry, as npm install writes it"

### What I did
- `cd compiler-toolkit-wt/gate-improve; npm install` → `git status` showed ` M package-lock.json`; `git diff` showed
  only `"bin": { "gate": "bin/gate.ts" }` added to the `@go-go-golems/ctk-gate` entry.
- A second `npm install` left the lock as it was; committed it. `git status` then showed
  ` M tools/gate/bin/gate.ts` (`old mode 100644` → `new mode 100755`): npm marks a bin executable. The file starts
  `#!/usr/bin/env node`, so the mode is right; amended the commit to include it. A third `npm install` left
  `git status --short` empty.
- Baseline: `cd tools/gate; npm test` → `ℹ tests 153 … ℹ pass 153 ℹ fail 0`, 29 s wall.
- `docmgr doc add --ticket CTK-033 --doc-type log --title "Diary: implementation"` → this file.

### Why
- The coordinator's brief: fix the lock entry in its own commit if it is a one-line, verified fix. It is one entry,
  and the mode bit is the other half of the same "install leaves the tree modified" problem.

### What worked
- Three installs, the last one leaving a clean tree.

### What didn't work
- N/A.

### What I learned
- `npm install` touches two things for a workspace `bin`: the lock entry and the file mode.

### What was tricky to build
- N/A.

### What warrants a second pair of eyes
- N/A.

### What should be done in the future
- N/A.

### Code review instructions
- `git show 5bb0bc6`; in a fresh worktree, `npm install && git status --short` prints nothing.

### Technical details
- During this step the coordinator relayed a design change from the user for D1/R1 (subpath imports `#gate/*` and
  order-independent event joins); it is recorded where D1 is built.
