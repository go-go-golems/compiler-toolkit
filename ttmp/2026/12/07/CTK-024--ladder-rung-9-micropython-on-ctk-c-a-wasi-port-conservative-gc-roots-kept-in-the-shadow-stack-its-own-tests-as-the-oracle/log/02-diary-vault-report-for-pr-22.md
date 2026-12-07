---
Title: 'Diary: vault report for PR 22'
Ticket: CTK-024
Status: active
Topics:
    - c-compiler
    - realworld
    - wasm
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-07T12:50:45.020989699-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: vault report for PR 22

This diary records the writing of the go-go-parc vault report for compiler-toolkit PR #22
(`ctk-023-024/ladder`): real-world ladder rungs 7 (chibicc), 9 (MicroPython, with `-fgc-roots`) and 10
(zstd, xz/liblzma). Entries are in chronological order.

## Step 1: Docs branch brought up to date with main and the PR branch

Before reading the records I merged `origin/main` and `ctk-023-024/ladder` into the docs worktree branch
`ctk-docs/coordinator`, so the report, its figure script and this diary sit next to the CTK-023 and CTK-024
tickets they cite. `origin/main` was already contained; the ladder merge conflicted in one import line.

### Prompt Context
**User prompt (verbatim):** On 2026-12-05: "write a detailed project report for the obsidian vault as a deep dive
technical analysis blog post using a textbook writing style (no analogies, see skill). Commit and push the obsidian
vault when done (go-go-parc vault)". On 2026-12-06: "we should keep doing vault reports as we open PRs (basically,
on signfiicant milestones)".
**Assistant interpretation:** Write the vault report for PR #22 (CTK-023 and CTK-024), with 3-5 figures made by a
ticket script, commit and push the vault; keep this diary and commit it on the docs branch.
**Inferred user intent:** A durable, textbook-style record of each significant milestone, numbers checked against
the records.
**Commit (code):** 5d13af7 — "Merge branch 'ctk-023-024/ladder' into ctk-docs/coordinator"

### What I did
- `git fetch origin`; `git pull --no-edit origin ctk-docs/coordinator` (the branch has no remote:
  `fatal: couldn't find remote ref ctk-docs/coordinator`); `git merge --no-edit origin/main` ("Already up to date.");
  `git merge --no-edit ctk-023-024/ladder`.
- Resolved the conflict in `apps/c/src/index.ts` by keeping both sides: the docs branch's (CTK-027) type imports
  `Fn, ModuleOf` and `MidIR`, plus the ladder branch's `keepGcRoots` in the `@go-go-golems/ctk-mid` import.
- `docmgr doc add --ticket CTK-024 --doc-type log --title "Diary: vault report for PR 22"`.

### Why
- The instructions ask for the merge first, so the docs branch carries the tickets being reported on.

### What worked
- The rest of the merge (including `tools/gate/suites.ts`) merged automatically.

### What didn't work
- `git merge --no-edit ctk-023-024/ladder` -> `Automatic merge failed; fix conflicts and then commit the result.`
  (`apps/c/src/index.ts`, import block only).

### What I learned
- The docs branch carries CTK-027 code (`seen(...)` pass instrumentation in `compileProgram`), so code merges into
  it are not purely ticket merges.

### What was tricky to build
- N/A beyond the import resolution.

### What warrants a second pair of eyes
- The resolved `apps/c/src/index.ts` was not typechecked: the docs worktree has no `node_modules`. The resolution
  only unions two import lists; the body (`seen('dead', ...)` and the `opts.gcRoots` block) merged cleanly.

### What should be done in the future
- N/A

### Code review instructions
- `git show 5d13af7 -- apps/c/src/index.ts`

### Technical details
- Another agent's uncommitted files (PR #21 vault report, CTK-026) are present untracked in this worktree; I leave
  them alone and stage only my own paths.
