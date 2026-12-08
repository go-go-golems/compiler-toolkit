# Gate friction

No gate friction encountered yet.

## 2026-12-08 Git index is read-only
- **Command:** `git add ...; git diff --cached --check; git commit -m "Add Wasm exception tag decoding and validation"`
- **What happened:** `fatal: Unable to create '/home/manuel/code/wesen/go-go-golems/compiler-toolkit/.git/worktrees/eh-b/index.lock': Read-only file system`
- **What I expected:** stage and commit in my own worktree.
- **Cost:** one commit attempt; code remains unstaged and present in the worktree while I investigate the Git metadata mount.
- **Severity:** blocked
