---
Title: 'Diary: wasi-libc and Doom together on main'
Ticket: CTK-018
Status: active
Topics:
    - c-compiler
    - libc
    - wasm
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "The integration agent's diary: CTK-018 (wasi-libc) and CTK-019 (Doom) merged onto main after PR #16, Doom moved onto wasi-libc, the hosts and the board checked, the PR's full gate."
LastUpdated: 2026-12-07T05:21:07.72318839-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: wasi-libc and Doom together on main

Chronological, oldest first. Worktree `compiler-toolkit-wt/libc-doom`, branch `ctk-018/libc-doom`, created from
origin/main 0e7a9fa (PR #16, CTK-015 phases 2+3+4a, merged).

## Step 1: The brief, and the three merges

The coordinator's brief: merge `ctk-018/wasi-libc` (ff19288), `ctk-019/doom` (b2952ef) and `ctk-docs/coordinator`
(9a8080d) onto the new main, move Doom onto wasi-libc the way Lua and QuickJS were moved, check the browser, SDL2 and
the P4 firmware with wasi-libc, run Doom on the board once, then one full gate, Csmith and timing on uu. The three
merges are done; both feature branches had been built on phase 4a's b6ffacb, so the conflicts were with PR #16's
review commit (3a300aa) and with each other.

### Prompt Context
**User prompt (verbatim):** the user's words, as the coordinator relayed them: "yes" to the plan of two PRs, "PR 1,
now: phases 2+3+4a … PR 2, after PR 1 merges: wasi-libc and Doom together. Doom is moved onto wasi-libc the way Lua and
QuickJS already were, and that PR's full gate covers both", and then "merged" (PR #16 at 0e7a9fa). Standing
priorities: fewer, larger PRs; progress measured as performance and coverage; gates are correct output, not identical
bytes; refactors are gated on their end result. The brief itself is the coordinator's, not the user's.
**Assistant interpretation:** one branch that holds CTK-018, CTK-019 and PR #16's fixes, with Doom on wasi-libc and
every gate passing on its final tree; I don't push or open the PR.
**Inferred user intent:** land both tickets as one PR whose gate covers Doom on the new library.
**Commit (code):** 4c14cee — "Merge ctk-018/wasi-libc (ff19288) …"; 6f2985c — "Merge ctk-019/doom (b2952ef) …";
e1cca0f — "Merge ctk-docs/coordinator (9a8080d) …"

### What I did
- Read AGENTS.md (with "How much to run"), CTK-018's design doc §5–§11 and its diary Steps 9–11, CTK-019's design doc
  §6–§10 and its diary Steps 11–13.
- `git merge --no-ff --no-commit ctk-018/wasi-libc`: conflicts in `apps/c/corpus/corpus.ts`,
  `apps/c/realworld/build.ts`, `tools/gate/suites.ts` (as the brief expected; `apps/c/src/cli.ts` merged cleanly).
- `git merge --no-ff --no-commit ctk-019/doom`: conflicts in `apps/c/src/wasi.ts` and `apps/c/test/realworld.test.ts`.
- `git merge --no-ff ctk-docs/coordinator`: clean.
- `npm install`, then `npm run check` in apps/c (tsc) after each merge: no errors.

### Why
- wasi-libc first: it is the large one and changes the call sites; Doom then merges onto the library it must use.

### What worked
- The resolutions, each kept so that both sides survive:
  - **build.ts, corpus.ts:** wasi-libc's `hosted(include)` (or `hosted()`), which replaces `fileResolver(…, { hosted:
    true })` plus `libcSources()`, and the review's `...optimizerBisection(process.env)` on both compile calls.
  - **suites.ts:** apps/c 195 = wasi-libc's 194 + the review's one new test (compile.test.ts "the compiler runs without
    node"), with wasi-libc's data; packages/mid stays at main's 43 (merged cleanly). c-testsuite 219, torture 1518 and
    `libc-test/native` came in without conflict. To be confirmed by the gate.
  - **wasi.ts:** Doom moved the node-free host into `src/wasi-host.ts` for the browser; wasi-libc had changed that host
    inside `wasi.ts`. I took Doom's `wasi.ts` and applied wasi-libc's diff of `wasi.ts` (b6ffacb..ff19288) to
    `wasi-host.ts` with the path rewritten: `git apply --3way` → `Applied patch to 'apps/c/src/wasi-host.ts'
    cleanly.` (173 changed lines against Doom's file, the size of wasi-libc's diff).
  - **realworld.test.ts:** Doom's new V8 test called `fileResolver([tmp], { hosted: true }), libc: libcSources()`; now
    `{ ...hosted([tmp]) }`, and the unused `fileResolver` import is gone.

### What didn't work
- No failures in the merges themselves.

### What I learned
- Doom's real-world rung has no minimums in `tools/gate/suites.ts`'s `REALWORLD` table (the Doom branch never added
  one), so its gate suites `realworld/doom/native` and `realworld-rt/doom/native` ran with an empty `expect`: their
  passes were reported (native 8, ref 9 in CTK-019's Step 13) but not gated. To add once the counts hold on wasi-libc.

### What was tricky to build
- The wasi.ts conflict is a file split on one side and edits inside the moved code on the other: resolving the
  conflict hunks would have lost wasi-libc's edits; replaying them on the new file keeps both.

### What warrants a second pair of eyes
- wasi-host.ts is meant to be node-free for the browser. wasi-libc's additions use `performance`, `TextDecoder`,
  `SharedArrayBuffer` and `Atomics.wait` (poll_oneoff's sleep, inside try/catch with a busy-wait fallback): all exist
  in browsers, but the page should be checked.

### What should be done in the future
- Doom on wasi-libc (next step); minimums for Doom in suites.ts.

### Code review instructions
- `git show 4c14cee 6f2985c --cc`; `apps/c/src/wasi-host.ts` against ff19288's `apps/c/src/wasi.ts`.

### Technical details
- Merge bases: both feature branches at b6ffacb; ctk-docs/coordinator at 61b5ca1.
