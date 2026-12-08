# Gate friction

No gate friction encountered yet.

## 2026-12-08 Git index is read-only
- **Command:** `git add ...; git diff --cached --check; git commit -m "Add Wasm exception tag decoding and validation"`
- **What happened:** `fatal: Unable to create '/home/manuel/code/wesen/go-go-golems/compiler-toolkit/.git/worktrees/eh-b/index.lock': Read-only file system`
- **What I expected:** stage and commit in my own worktree.
- **Cost:** one commit attempt; code remains unstaged and present in the worktree while I investigate the Git metadata mount.
- **Severity:** blocked

## 2026-12-08 Mistargeted workspace check
- **Command:** `npm run check` from the repository root
- **What happened:** `npm error Missing script: "check"`; npm also reported `Log files were not written due to an error writing to the directory: /home/manuel/.npm/_logs`.
- **What I expected:** run the Wasm workspace's TypeScript check.
- **Cost:** one failed command; reran `npm run check` from `apps/wasm`, which passed.
- **Severity:** annoyed

## 2026-12-08 Initial gate request superseded by follow-up commit
- **Command:** `npm run gate -- test --base 203187b76a1b` (request `r371`)
- **What happened:** `FAIL test ctk-032/b ... (judged with this checkout's configuration, tree 383e32885403a0d3; the request ran tree 76645a2887309d0c: wait from that tree's checkout for its own expectations)`; the second commit caused the newer tree to supersede the first request. Items already completed remained passed; unstarted items were pending.
- **What I expected:** the first request to remain the final qualification request.
- **Cost:** one superseded request; immediately submitted `r383` for the newer commit.
- **Severity:** slowed

## 2026-12-08 Gate ledger does not include failing test detail
- **Command:** `npm run gate -- ledger r383`, then `npm run gate -- wait r383 --json /tmp/ctk-032-b-r383.json`
- **What happened:** the ledger reports one Wasm test failure on each architecture and only gives remote paths (`uu:~/ctk-uu/gated/jobs/0cfb9f-j386/log`, `bling:~/ctk-arm64/gated/jobs/0cfb9f-j387/log`); the JSON likewise contains counts and paths, not test output. The gate CLI reference documents `ledger` as item outcomes and notes, with no log-fetch command.
- **What I expected:** identify the failing test from my own request's result so I can reproduce it narrowly.
- **Cost:** two read-only gate queries; I can only narrow via allowed focused tests in this checkout, and will repeat the suite through the gate after fixes.
- **Severity:** slowed

## 2026-12-08 Wasm suites failed without per-test output
- **Command:** `npm run gate -- test --base 203187b76a1b` (request `r383`)
- **What happened:** final output: `FAIL test/apps/wasm @x64 checks-off 265 (1 failed) (2 skipped)` and `FAIL test/apps/wasm @arm64 checks-off 267 (1 failed)`; gate gave only the remote log paths. The JSON ledger gave the same totals and paths.
- **What I expected:** all unaffected Wasm regression tests to pass.
- **Cost:** one full request (~4:52); investigation found the EH flag had been enabled in the WASM2 preset, so I split it into WASM2 and WASM3. Focused decoder tests pass; the next gate request will check whether this resolves the suite failures.
- **Severity:** slowed

## 2026-12-08 Follow-up request superseded before jobs started
- **Command:** `npm run gate -- test --base 203187b76a1b` (request `r473`)
- **What happened:** after submitting a new request for the follow-up code tree, the older request ended as `the request was superseded`, with `0 run, 0 shared, 1 already proven`.
- **What I expected:** the older request to complete independently.
- **Cost:** one request superseded; its replacement `r542` ran the full 787-item plan.
- **Severity:** slowed

## 2026-12-08 Exception fixture type mismatch
- **Command:** `npm run check && node --conditions=ctk-source --test test/exception.test.ts` from `apps/wasm`
- **What happened:** typecheck passed, then two new tests failed with `ValidationError: type mismatch (in function 0)` during module validation. The catch_all fixture targeted an i32 label despite catch_all carrying no values; the nested fixture also had an invalid label/control-stack arrangement.
- **What I expected:** the added fixtures to validate and exercise the dispatch paths.
- **Cost:** one focused test run; I am revising only the fixtures before rerunning.
- **Severity:** slowed

## 2026-12-08 Repeated read-only Git index
- **Command:** `git add apps/wasm/test/exception.test.ts ... && git diff --cached --check && git commit -m "Test nested Wasm exception dispatch"`
- **What happened:** `fatal: Unable to create '/home/manuel/code/wesen/go-go-golems/compiler-toolkit/.git/worktrees/eh-b/index.lock': Read-only file system`.
- **What I expected:** stage the focused tests and diary update.
- **Cost:** one failed commit attempt; content remains in the worktree. I will retry with the approved Git metadata write path, as on the earlier ticket commits.
- **Severity:** slowed

## 2026-12-08 Checkpoint superseded while waiting
- **Command:** `npm run gate -- wait r717 --json /tmp/ctk-032-b-r717-resume.json`
- **What happened:** exit 1: `FAIL checkpoint ctk-032/b (r717) ... 3310 items, 170 run ... the request was superseded`. One completed AArch64 Wasm checks-off suite reported `2 failed (270 passed)`; most demand items were still pending/not run. The gate included only a remote log path, not test names or output.
- **What I expected:** the earlier checkpoint to finish before the replacement milestone was submitted.
- **Cost:** r717 is not a valid final verdict for its tree; r766 is the replacement request for the updated tree.
- **Severity:** slowed

## 2026-12-08 Checkpoint waits on executor capacity
- **Command:** `npm run gate -- checkpoint --base 203187b76a1b` (request `r766`), followed by `npm run gate -- explain r766` and `npm run gate -- hosts`
- **What happened:** the checkpoint planned 3310 items; after 6 minutes only 611 had outcomes. `explain` showed most Wasm and x64 demands queued for capacity; `hosts` showed the executors connected and active.
- **What I expected:** the focused app suite to start soon after submission.
- **Cost:** qualification is delayed; the request remains active and I have not replaced it.
- **Severity:** slowed

## 2026-12-08 AArch64 Wasm gate suite failure lacks test detail
- **Command:** `npm run gate -- ledger r766`
- **What happened:** after 13 minutes, ledger reported `734 passed, 0 known failures, 2575 pending, 1 fail`, identifying `test/apps/wasm @arm64` only. The ledger summary does not show failed test names or output.
- **What I expected:** the remote full app suite to pass after the focused local exception tests passed.
- **Cost:** the checkpoint is not clean; I will collect its final report and inspect the permitted request's details before changing code.
- **Severity:** blocked

## 2026-12-08 Gate CLI source path was wrong
- **Command:** `rg -n "ledger|wait|log" tools/gate/README.md tools/gate/cli.ts tools/gate/*.ts | head -n 100`
- **What happened:** `rg: tools/gate/cli.ts: No such file or directory (os error 2)`; the CLI source was not at the guessed path.
- **What I expected:** locate any supported remote-log retrieval command.
- **Cost:** one failed search; corrected by searching the existing `tools/gate/` tree and reading its README. No remote log download command was found.
- **Severity:** annoyed

## 2026-12-08 Gate failure details required reading request-owned remote logs
- **Command:** `ssh -o BatchMode=yes manuel@uu.local 'tail -n 100 ~/ctk-uu/gated/jobs/0cfb9f-j767/log'` and the corresponding `manuel@bling.local` log for `j768`
- **What happened:** `r766`'s gate summary exposed remote paths but not test names. Reading only those logs belonging to my request identified the same two failures on both hosts: the Wasm 2 binary suite's malformed tag import error and the RV32 op inventory's unexpected internal exception ops.
- **What I expected:** the gate report itself to include actionable failure output.
- **Cost:** two read-only SSH log reads; no other request logs were accessed. Both failures now have focused local reproductions and fixes.
- **Severity:** slowed

## 2026-12-08 Diary-only commit hit read-only Git index
- **Command:** `git add ttmp/2026/12/08/CTK-032-B--wasm-exception-handling-implementation-b/log/01-diary.md && git diff --cached --check && git commit -m "Record corrected exception checkpoint request"`
- **What happened:** `fatal: Unable to create '/home/manuel/code/wesen/go-go-golems/compiler-toolkit/.git/worktrees/eh-b/index.lock': Read-only file system`.
- **What I expected:** commit the exact r826 request id and tree in the diary.
- **Cost:** one failed attempt; the diary entry is saved in the worktree. Retrying with the authorized Git metadata write path.
- **Severity:** slowed

## 2026-12-08 Passing checkpoint diary commit hit read-only index
- **Command:** `git add ttmp/2026/12/08/CTK-032-B--wasm-exception-handling-implementation-b/log/01-diary.md && git diff --cached --check && git commit -m "Record passing exception checkpoint"`
- **What happened:** `fatal: Unable to create '/home/manuel/code/wesen/go-go-golems/compiler-toolkit/.git/worktrees/eh-b/index.lock': Read-only file system`.
- **What I expected:** record the r826 pass in a separate diary commit.
- **Cost:** one failed attempt; entry remains in the worktree; retrying through authorized Git metadata write.
- **Severity:** slowed

## 2026-12-08 Official spec URL quoting and blob/commit distinction
- **Commands:** `curl -fsSL https://api.github.com/repos/WebAssembly/spec/contents/test/core/exceptions?ref=main`; then `curl -fsSL 'https://raw.githubusercontent.com/WebAssembly/spec/a6183366ffcb5eeff725ca0e4cf1eeb6fa7164cb/test/core/exceptions/try_table.wast' ...`
- **What happened:** zsh first returned `zsh:1: no matches found: https://api.github.com/repos/WebAssembly/spec/contents/test/core/exceptions?ref=main`; after quoting, API worked. The next request used the API's blob SHA as a repository commit and returned `curl: (22) The requested URL returned error: 404`.
- **What I expected:** fetch the official exception test source.
- **Cost:** two failed fetch attempts; `git ls-remote` provided the actual main commit, and fetching the file from that pinned commit succeeded.
- **Severity:** slowed

## 2026-12-08 Payload test commit hit read-only index
- **Command:** `git add apps/wasm/test/exception.test.ts ... && git diff --cached --check && git commit -m "Test Wasm exception payload types"`
- **What happened:** `fatal: Unable to create '/home/manuel/code/wesen/go-go-golems/compiler-toolkit/.git/worktrees/eh-b/index.lock': Read-only file system`.
- **What I expected:** commit the focused official-vector coverage and its diary.
- **Cost:** one failed attempt; changes remain in the worktree. Retrying with the approved Git metadata write path.
- **Severity:** slowed

## 2026-12-08 Checkpoint request diary commit hit read-only index
- **Command:** `git add ttmp/2026/12/08/CTK-032-B--wasm-exception-handling-implementation-b/log/01-diary.md && git diff --cached --check && git commit -m "Record exception payload checkpoint request"`
- **What happened:** `fatal: Unable to create '/home/manuel/code/wesen/go-go-golems/compiler-toolkit/.git/worktrees/eh-b/index.lock': Read-only file system`.
- **What I expected:** commit the r859 checkpoint id and tree in the diary.
- **Cost:** one failed attempt; the entry remains saved, retrying via authorized Git metadata write.
- **Severity:** slowed

## 2026-12-08 Design-note commit hit read-only index
- **Command:** `git add ttmp/.../design/01-module-and-decoder.md ... && git diff --cached --check && git commit -m "Refresh exception design note for current implementation"`
- **What happened:** `fatal: Unable to create '/home/manuel/code/wesen/go-go-golems/compiler-toolkit/.git/worktrees/eh-b/index.lock': Read-only file system`.
- **What I expected:** commit the correction of stale design statements.
- **Cost:** one failed attempt; updates remain in the worktree; retrying with authorized metadata write.
- **Severity:** slowed

## 2026-12-08 Official-vector checkpoint waiting for x64 capacity
- **Command:** `npm run gate -- checkpoint --base 203187b76a1b` (request `r859`), followed by `npm run gate -- explain r859`
- **What happened:** after 5 minutes, 1415 of 3310 items had outcomes; the x64 Wasm suite remained queued for four cores. The AArch64 suite was no longer queued and had no ledger failure.
- **What I expected:** the x64 suite to start soon after the AArch64 run completed.
- **Cost:** delayed final qualification; request remains active.
- **Severity:** slowed

## 2026-12-08 Passing r859 diary commit hit read-only index
- **Command:** `git add ttmp/.../log/01-diary.md && git diff --cached --check && git commit -m "Record passing exception payload checkpoint"`
- **What happened:** `fatal: Unable to create '/home/manuel/code/wesen/go-go-golems/compiler-toolkit/.git/worktrees/eh-b/index.lock': Read-only file system`.
- **What I expected:** record the full r859 pass in a commit.
- **Cost:** one failed attempt; diary update remains saved; retrying with authorized metadata write.
- **Severity:** slowed

## 2026-12-08 catch_all_ref test commit hit read-only index
- **Command:** `git add apps/wasm/test/exception.test.ts ... && git diff --cached --check && git commit -m "Test catch_all_ref exception identity"`
- **What happened:** `fatal: Unable to create '/home/manuel/code/wesen/go-go-golems/compiler-toolkit/.git/worktrees/eh-b/index.lock': Read-only file system`.
- **What I expected:** commit the passing catch_all_ref test.
- **Cost:** one failed attempt; test and diary remain in the worktree; retrying through the authorized Git metadata write path.
- **Severity:** slowed

## 2026-12-08 r894 request diary commit hit read-only index
- **Command:** `git add ttmp/.../log/01-diary.md && git diff --cached --check && git commit -m "Record catch_all_ref checkpoint request"`
- **What happened:** `fatal: Unable to create '/home/manuel/code/wesen/go-go-golems/compiler-toolkit/.git/worktrees/eh-b/index.lock': Read-only file system`.
- **What I expected:** commit the r894 request identifier and tree.
- **Cost:** one failed attempt; diary entry remains saved; retrying with authorized metadata write.
- **Severity:** slowed

## 2026-12-08 catch_all_ref checkpoint waiting on x64
- **Command:** `npm run gate -- checkpoint --base 203187b76a1b` (request `r894`), followed by `npm run gate -- explain r894`
- **What happened:** at nine minutes, 1415/3310 items had outcomes; the x64 Wasm test suite remained queued for four cores. The ledger showed no failures; AArch64 had completed.
- **What I expected:** x64 to start shortly after the AArch64 job.
- **Cost:** delayed checkpoint verdict; request remains active.
- **Severity:** slowed

## 2026-12-08 r894 pass diary commit hit read-only index
- **Command:** `git add ttmp/.../log/01-diary.md && git diff --cached --check && git commit -m "Record passing catch_all_ref checkpoint"`
- **What happened:** `fatal: Unable to create '/home/manuel/code/wesen/go-go-golems/compiler-toolkit/.git/worktrees/eh-b/index.lock': Read-only file system`.
- **What I expected:** record the r894 pass result in a commit.
- **Cost:** one failed attempt; diary entry saved; retrying with authorized metadata writes.
- **Severity:** slowed

## 2026-12-08 Scope diary commit hit read-only index
- **Command:** `git add ttmp/.../log/01-diary.md && git diff --cached --check && git commit -m "Clarify remaining exception success criteria"`
- **What happened:** `fatal: Unable to create '/home/manuel/code/wesen/go-go-golems/compiler-toolkit/.git/worktrees/eh-b/index.lock': Read-only file system`.
- **What I expected:** commit the clarified success-criteria status.
- **Cost:** one failed attempt; entry remains saved; retrying with authorized metadata write.
- **Severity:** slowed
