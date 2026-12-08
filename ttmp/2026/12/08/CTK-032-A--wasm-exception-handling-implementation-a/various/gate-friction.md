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

## Native runner path differs from guess
- **Command:** `rg -n 'ctkw_|trap|global|import' apps/wasm/src/native/{runner.ts,runtime.h,build.ts}`
- **What happened:** `rg: apps/wasm/src/native/runner.ts: No such file or directory (os error 2)`
- **What I expected:** The runner beside the native build and runtime.
- **Cost:** Locate the native spec driver by searching for ctkw_call.
- **Severity:** annoyed

## Type-check identified decoder integration gaps
- **Command:** `npm run check -w apps/wasm`
- **What happened:** `src/validate.ts(197,7): error TS7029: Fallthrough case in switch.` Native metadata writers also reported `error TS2339: Property 'global' does not exist on type ... { kind: "tag"; type: number; }` and `Property 'tag' does not exist on type '{ func: number; table: number; memory: number; global: number; }'.`
- **What I expected:** The new tag switch cases would cover shared module consumers.
- **Cost:** Updating each native module descriptor writer and the validator's block case.
- **Severity:** slowed

## WABT 1.0.40 npm artifact missing
- **Command:** `curl -fsSL https://registry.npmjs.org/wabt/-/wabt-1.0.40.tgz -o /tmp/ctk032a-wabt.tgz`
- **What happened:** `curl: (22) The requested URL returned error: 404`
- **What I expected:** A portable npm package containing wast2json.
- **Cost:** Checking the prior release and wasm-tools as alternatives.
- **Severity:** slowed

## File discovery commands assumed incorrect paths
- **Command:** `rg -n 'fetch\.argv|fetches\.get|needFetch|CTK_THIRD_PARTY' tools/gate/{executor*,run*,*submit*}.ts` and `rg -n 'spec/native' docs apps/wasm/README.md --glob '*.md'`
- **What happened:** `zsh:1: no matches found: tools/gate/executor*.ts` and `rg: docs: No such file or directory (os error 2)`.
- **What I expected:** Those paths would resolve to executor implementation files and manuals.
- **Cost:** Search by content in verified directories.
- **Severity:** annoyed
