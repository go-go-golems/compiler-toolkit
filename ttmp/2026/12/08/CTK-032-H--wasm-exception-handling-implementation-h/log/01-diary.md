---
Title: Diary
Ticket: CTK-032-H
Status: active
Topics: []
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-08T10:03:55.813425028-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

<!-- Log entries in reverse chronological order (newest first) -->

## 2026-12-08 - Entry Title

<!-- Log entry content -->

## 2026-12-08 - Entry Title

<!-- Previous log entry -->

## 2026-12-08 — Kickoff
- Request: implement WebAssembly exception handling per CTK-032 brief; first create CTK-032-H, read brief and landscape; base gate requests on `d02bca240a9a`; commit working states.
- Created ticket with `docmgr ticket create-ticket --ticket CTK-032-H --title "Wasm exception handling, implementation H"`.
- Read CTK-032 brief and landscape. Read toolkit README. The brief's `docs/guide.md` and `docs/design.md` were at `packages/toolkit/docs/`; read them after locating.
- A root-relative docs-path mismatch was recorded in `various/gate-friction.md`.
- Design decision: represent tags in a separate index space, `try_table` catches inline in the flat `Instr`, and `exnref` as an ordinary reference value type. Native cross-frame exception transport requires backend/runtime support and is not safely emulated via existing trap unwinding.
- Gate request: `npm run gate -- test --base d02bca240a9a`; submitted as `r1138` (`test ctk-032/h`), listed 2 of 2 suites' items on uu; verdict pending at diary update.
- Local `npm run check` in apps/wasm failed with missing `Instr.catches` and non-exhaustive tag kind consumers in runtime/validator/backends. Recorded in friction log; fixing.
- A combined edit/test command was mistakenly run from `apps/wasm` with root-relative paths. Exact errors: `zsh:1: no such file or directory: ttmp/2026/12/08/CTK-032-H--wasm-exception-handling-implementation-h/log/01-diary.md` and `FileNotFoundError: [Errno 2] No such file or directory: 'apps/wasm/test/decode.test.ts'`; no intended edits occurred.
- A validation inspection command again used root-relative paths while running in `apps/wasm`: `sed: can't read apps/wasm/src/validate.ts: No such file or directory` and `rg: apps/wasm/src/validate.ts: IO error: No such file or directory`. The subsequent app `npm run check` succeeded. I will use repository-root paths only from the root.
- Commit attempt using `GIT_INDEX_FILE="$PWD/.git-index-ctk032h" git add … && GIT_INDEX_FILE=… git commit …` failed with `fatal: could not open '…/COMMIT_EDITMSG': Read-only file system`. The elevated retry succeeded but the temporary index had represented the full tree as absent, producing accidental broad deletion commit `260bd00`. I preserved history and repaired the tree in follow-up `dd072e8`, then removed the accidentally committed `.git-index-ctk032h` in `cc6c99b`. This was an index-handling error; final tree diff is limited to feature files and ticket docs.
- Commits: `260bd00 feat(wasm): decode and validate exception tags` (malformed broad deletion tree); `dd072e8 fix: restore worktree after malformed index commit` (restored repository and feature); `cc6c99b chore: remove temporary commit index` (removed temp artifact).
- A regular `git add … && git commit …` for the diary was blocked with `fatal: Unable to create '…/index.lock': Read-only file system`. The worktree metadata resides in the common `.git/worktrees/eh-h` path; using elevated Git writes has worked for the required commits.
- Local verification after correcting fixtures: `npm run check` in `apps/wasm` passed; `node --conditions=ctk-source --test test/decode.test.ts` passed all 5 tests (0 failed). The focused cases cover tag section, exnref in function types, a try_table catch and validation of a tag type with no results.
- Submitted current checkpoint with `npm run gate -- checkpoint --base d02bca240a9a` as `r1195`. `npm run gate -- explain r1195` reported all 17 demands waiting at rank 2 for cores on uu/bling; no gate verdict yet. Request includes tests, native spec suites, benchmarks and selected real-world suites.
- `r1138` verdict: failed on the earlier pre-fix snapshot (`test/apps/wasm` x64 and arm64; backend and dependent app typechecks), while package/mid, specs and benchmarks passed. Exact gate summary: `781 passed, 0 known failures, 6 fail`; corrected app typecheck and decoder tests pass locally, but r1195 is the current tree's decisive gate.
- Incomplete: translating `throw`/`throw_ref`/`try_table`, interpreter exception transfer, native x64/AArch64 frame unwinding, uncaught exported exceptions, and pinned EH proposal spec suites remain unimplemented. Time went into completing the decode/type/validation slice and recovering the worktree commit mishap. No optional legacy EH stretch attempted because final-form execution is still incomplete.
- Gate `r1195` exposed two regressions. Wasm spec binary 113 expects `illegal opcode`; `WASM2` was incorrectly changed to enable exception handling, so decoding of an old unknown opcode returned `unexpected end`. The apps/c typecheck also found its synthetic `WasmModule` lacked required `tags`. Fixed by keeping `WASM2.exceptionHandling=false`, adding `WASM3` with exception handling enabled, explicitly using `WASM3` in EH decoder tests, and setting `tags: []` in the C synthetic module.
- `npm run check` and `node --conditions=ctk-source --test test/decode.test.ts` passed again after those corrections. A fresh gate `test` request will check affected suites.
- Fresh iteration gate request: `npm run gate -- test --base d02bca240a9a`, request `r1251`, tree `2f837faad202e549`, 11 demands including apps/wasm x64+arm64 and apps/c. Verdict pending.
- Gate `r1251` passed on tree `2f837faad202e549`: 787/787 required items; apps/wasm checks-off/on passed on x64 (265 each) and AArch64 (267 each); apps/c, packages, dependent typechecks, native spec suites and benchmarks also passed.
- Final state remains a partial implementation despite the gates passing: decoder, module model and validator support exist; interpreter translation and native cross-frame/uncaught exception propagation are not implemented, and the pinned exception-handling spec suites were not fetched or added. The current gate exercises existing suites only.
