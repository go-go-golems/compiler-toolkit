# Gate friction

## 2026-12-08 Documentation path mismatch
- **Command:** `cat packages/toolkit/README.md && cat docs/guide.md && cat docs/design.md`
- **What happened:** `cat: docs/guide.md: No such file or directory`; because the command used `&&`, `docs/design.md` was not read either.
- **What I expected:** the project brief's root-relative `docs/` paths to exist.
- **Cost:** less than a minute; located toolkit docs under `packages/toolkit/docs/` and read both.
- **Severity:** annoyed

## 2026-12-08 Gate test is pending, local typecheck found cross-cutting model errors
- **Command:** `npm run check` (from `apps/wasm`)
- **What happened:** TypeScript failed with `Property 'catches' does not exist on type 'Instr'`, and adding tag kinds exposed unhandled tag cases in runtime, validator, RV32 metadata, Wasm encoding and x64 metadata. The full exact output was emitted by `tsc -p tsconfig.json`.
- **What I expected:** the decode model additions to typecheck locally before the gate completed.
- **Cost:** several minutes to identify all consumers; gate request `r1138` is independently running. Fixing the model consumers next.
- **Severity:** slowed

## 2026-12-08 Git worktree metadata needs elevated writes
- **Command:** `git add ttmp/2026/12/08/CTK-032-H--wasm-exception-handling-implementation-h/log/01-diary.md && git commit -m "docs: record CTK-032-H recovery and commits"`
- **What happened:** `fatal: Unable to create '/home/manuel/code/wesen/go-go-golems/compiler-toolkit/.git/worktrees/eh-h/index.lock': Read-only file system`.
- **What I expected:** Git to write its index and lock in the worktree's linked metadata.
- **Cost:** required elevated Git commands; a prior alternate-index workaround created a malformed commit, repaired by follow-up commits.
- **Severity:** slowed

## 2026-12-08 Checkpoint caught pre-EH suite regression and model literal omission
- **Command:** `npm run gate -- checkpoint --base d02bca240a9a` (request `r1195`)
- **What happened:** completed `FAIL`; the app Wasm suite failed because binary 113 expected `illegal opcode` but got `unexpected end of section or function` after `WASM2` enabled 0x1f. apps/c, workbench and bench typechecks failed because `WasmModule.tags` was required but the synthetic C module did not initialize it. Overall 1,291 passed, 30 known failures, 5 failures.
- **What I expected:** pinned pre-EH v2 tests and downstream module constructors to remain valid under the new feature model.
- **Cost:** 11:45 gate wait; fixed by introducing a distinct `WASM3` preset and initializing tags in the C module literal. Requesting a fresh `test` event.
- **Severity:** slowed
