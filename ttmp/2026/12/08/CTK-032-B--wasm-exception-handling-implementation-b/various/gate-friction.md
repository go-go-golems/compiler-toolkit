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
