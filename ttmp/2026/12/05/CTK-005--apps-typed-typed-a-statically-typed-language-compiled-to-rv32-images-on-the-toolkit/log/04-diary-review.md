---
Title: 'Diary: review'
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
LastUpdated: 2026-12-05T20:18:38.681281859-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: review

<!-- Log entries in reverse chronological order (newest first) -->

## 2026-12-05 - Entry Title

<!-- Log entry content -->

## 2026-12-05 - Entry Title

<!-- Previous log entry -->

## Step 1: Review of the typed port (main agent)

The port was done by a subagent (its diary: `01-diary-typed-port.md`, with two helper diaries `02-…` and `03-…`).
This entry records the main agent's independent check of its report before the PR. Every claim that could be rerun
was rerun; all held.

### Evidence and commits
- Branch `ctk-005/typed`: `36cfcbe`, `b36fa7b`, `d08c41a`, `eb7c94f`, `b8e3ff1`, `da221c4` (README), `073d78f`;
  based on `3bf3246`, which `main` contains. No toolkit change (`git diff --stat 3bf3246..HEAD -- packages/toolkit`
  is empty). 229 files, mostly `apps/typed/corpus` (161 files: the workbench's 51 projects); the largest file is
  `corpus/chess-search/project.json` (11,320 lines); no build outputs or binaries.
- Root `npm test`: toolkit `ℹ tests 32`, `ℹ pass 32`, `ℹ fail 0` twice; app `ℹ tests 33`, `ℹ pass 33`, `ℹ fail 0`
  (`duration_ms 8386`).
- `apps/typed`, `npm run test:corpus`, exit 0:
  `r0: 51 projects, 18575 cases agree, 105 inconclusive, of 18680; 232968 image bytes, 11055555 instructions run`,
  `O2: 51 projects, 18576 cases agree, 104 inconclusive, of 18680; 199340 image bytes, 10497692 instructions run`,
  `speed: 51 projects, 18576 cases agree, 104 inconclusive, of 18680; 350704 image bytes, 7988972 instructions run`
  — the numbers of the subagent's report.
- `node ttmp/…/scripts/11-readme-blocks.mjs apps/typed --check --quick` → `every block is current`.

### Noteworthy decisions or failures
- My first run of the README check omitted its first argument, the app directory:
  `Error: ENOENT: no such file or directory, open '--check/README.md'`. Not a defect; the usage line says
  `node 11-readme-blocks.mjs <apps/typed> [--check] [--quick]`.
- Open for the user (from the subagent's report): `specialize` and `pe` bind entry functions to the project's inputs,
  which is sound only if the host calls them with those inputs.

### Remaining requirements and next action
- The PR. `package-lock.json` will conflict with PRs #2 and #3 (each adds its app); regenerate it on merge.
