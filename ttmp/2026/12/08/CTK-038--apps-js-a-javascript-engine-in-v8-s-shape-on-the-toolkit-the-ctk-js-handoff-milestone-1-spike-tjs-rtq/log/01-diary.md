---
Title: Diary
Ticket: CTK-038
Status: active
Topics:
    - compiler
    - javascript
    - typescript
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Diary of CTK-038: studying the ctk-js handoff zip"
LastUpdated: 2026-12-08T17:12:02.203317671-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## 2026-12-08 - Step 1: the ticket, and studying the handoff

### The request

> create a new docmgr ticket, study ~/Downloads/ctk-js-handoff.zip and tell me what it is about, in your own words.

### What was done

1. Inspected the zip: `unzip -l ~/Downloads/ctk-js-handoff.zip` lists 13 entries, 956,850 bytes uncompressed: `README.md`,
   `ctk-js-milestone-1-spike.patch`, three documents under `docs/` and five PNGs under `docs/img/`. sha256 of the zip:
   `9b48af8b8a1a748be8de077301cc3533aea05c18973e5a700a615b45dec23c9c`.
2. Extracted it into an empty scratch directory and read the README in full, the milestone 1 guide (sections 1-4 in
   full, 5.6, 7.5-11), the tjs document (sections 1-2, 7-8, 10-11) and the rtq document (sections 1-4, 10-11). Looked at
   `docs/img/roadmap.png`.
3. Chose the ticket number. The handoff says "probably CTK-029". Listing ticket directories across every local branch
   (`git ls-tree` on `ttmp/2026/12/0{6,7,8}/`) and every worktree showed CTK-028 through CTK-037 in use, CTK-029 being
   gated. Created **CTK-038**:
   `docmgr ticket create-ticket --ticket CTK-038 --title "apps/js: a JavaScript engine in V8's shape on the toolkit; the ctk-js handoff (milestone 1 spike, tjs, rtq)" --topics compiler,javascript,typescript`.
4. Checked the patch without touching the working tree:
   - `git apply --numstat`: 54 files, +4577 -0; everything under `apps/js/` except `package-lock.json`.
   - `git apply --cached --check` against a temporary index read from each ref: applies cleanly to `6e334e7`, to
     `HEAD` (`36a6904`) and to `origin/main` (`7f56903`, after `git fetch`).
   - `git rev-list --count 6e334e7..origin/main` printed `243`.
   - `git ls-tree --name-only origin/main apps/` has no `apps/js`.
   - `node --version` on the laptop printed `v24.18.0`.
5. Copied the extracted handoff into `sources/ctk-js-handoff/` so the ticket doesn't depend on `~/Downloads`.
6. Wrote `analysis/01-what-the-ctk-js-handoff-is.md`: the handoff in my own words, the pipeline, tjs, rtq, the roadmap,
   what Phase A and Phase B ask for, and what was checked against the repository.

### What was not done

- The patch was not applied and its tests were not run. The user asked for a study, not for the work; the README's
  "Prompt to start Claude Code with" was read as content, not acted on.
- Nothing was committed.

### Things to decide before anyone starts Phase A

- The base: start from `6e334e7` as the README says and rebase later, or apply onto current `origin/main` and fix what
  243 commits of `packages/mid` and `packages/backend` changes broke. "Applies cleanly" only means the new files don't
  collide.
- Whether the handoff's "changes under `packages/` are out of scope" still holds once the patch is on current main.
- Where node v22.23.5 lives for captures (CI runs node 22; the laptop and gate hosts run node 24).
