## Initial orientation — Guide paths in AGENTS.md
- **Command:** `wc -l packages/toolkit/README.md docs/{guide,design}.md`
- **What happened:** `wc: docs/guide.md: No such file or directory` and `wc: docs/design.md: No such file or directory`
- **What I expected:** The paths named by AGENTS.md to exist at the repository root.
- **Cost:** One path discovery command.
- **Severity:** annoyed
## Spec source lookup — browser could not open raw fixtures
- **Command:** web open for https://raw.githubusercontent.com/WebAssembly/spec/main/test/core/try_table.wast and https://raw.githubusercontent.com/WebAssembly/spec/main/test/core/throw_ref.wast
- **What happened:** `URL ... is not accessible via this tool.` for both files.
- **What I expected:** Read upstream fixture syntax.
- **Cost:** Retrying via curl.
- **Severity:** annoyed
## Upstream fixture URL returned 404
- **Command:** `curl -fsSL https://raw.githubusercontent.com/WebAssembly/spec/main/test/core/throw_ref.wast -o /tmp/ctk032a-throw-ref.wast`
- **What happened:** `curl: (22) The requested URL returned error: 404`
- **What I expected:** The final-form fixture at the path in the brief.
- **Cost:** Looking up the exception-handling proposal repository.
- **Severity:** slowed
## Git index is read-only under the sandbox
- **Command:** `git add "$p" && git commit -m "Open exception handling implementation ticket and record baseline"`
- **What happened:** `fatal: Unable to create '/home/manuel/code/wesen/go-go-golems/compiler-toolkit/.git/worktrees/eh-a/index.lock': Read-only file system`
- **What I expected:** Stage the ticket on my branch.
- **Cost:** Retrying with sandbox escalation.
- **Severity:** slowed
