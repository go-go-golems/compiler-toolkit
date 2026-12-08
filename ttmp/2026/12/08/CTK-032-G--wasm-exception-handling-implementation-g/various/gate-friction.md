# Tool friction

## Start — toolkit manual paths moved
- **Command:** `wc -l packages/toolkit/README.md docs/{guide,design}.md`
- **What happened:** `wc: docs/guide.md: No such file or directory` and `wc: docs/design.md: No such file or directory`.
- **What I expected:** The AGENTS.md paths to resolve.
- **Cost:** One lookup to find the relocated files.
- **Severity:** annoyed

## Start — spec tag lookup
- **Command:** `curl -fsSL https://api.github.com/repos/WebAssembly/spec/git/ref/tags/wasm-3.0 | head -25`
- **What happened:** `curl: (22) The requested URL returned error: 404`.
- **What I expected:** A release ref to pin.
- **Cost:** Switched to resolving a commit on main.
- **Severity:** annoyed

## Front-end type check — tag descriptor union
- **Command:** `npm run check -w @go-go-golems/ctk-wasm`
- **What happened:** TS2339 in native and RV32 descriptor emitters (`Property 'global' does not exist on type '{ kind: "tag"; type: number; } | { kind: "global"; global: GlobalType; }'`) and the x64 export map (`Property 'tag' does not exist`).
- **What I expected:** Remaining exhaustive consumers of the old module schema to be identified.
- **Cost:** Updated descriptor handling next.
- **Severity:** annoyed

## Front-end design — missing doc subdirectory
- **Command:** `cat > "$T/design-doc/01-design.md" <<'EOF'`
- **What happened:** `zsh:19: no such file or directory: ttmp/2026/12/08/CTK-032-G--wasm-exception-handling-implementation-g/design-doc/01-design.md`.
- **What I expected:** The ticket template to contain design-doc.
- **Cost:** Created the directory and wrote the design.
- **Severity:** annoyed

## SSA checkpoint — sandbox denied the worktree index lock
- **Command:** `git add apps packages "$T"` and `git commit -m 'Lower final Wasm exceptions to SSA and share propagation across native frames'`
- **What happened:** `fatal: Unable to create '/home/manuel/code/wesen/go-go-golems/compiler-toolkit/.git/worktrees/eh-g/index.lock': Read-only file system`
- **What I expected:** The authorized writable Git metadata path to permit staging and committing on my branch.
- **Cost:** Retry Git with its own approval wrapper.
- **Severity:** slowed

## Spec history — mistyped commit probe
- **Command:** `curl -fsSL 'https://api.github.com/repos/WebAssembly/spec/commits/0f7a95af2931bfd558a49cf6a917c4ab00b5a39' | head -4`
- **What happened:** `curl: (22) The requested URL returned error: 422`.
- **What I expected:** Commit details.
- **Cost:** Continued with the exact upstream Option B commit from the path history.
- **Severity:** annoyed

## Final checkpoint — shell expands a nonexistent benchmark glob
- **Command:** `rg -n 'size|bytes|detail' tools/bench/bench.ts tools/bench/{host*,build*,results*}.ts | head -50`
- **What happened:** `zsh:9: no matches found: tools/bench/host*.ts`.
- **What I expected:** The files matching the other globs would be searched.
- **Cost:** Search the bench directory with an rg file filter instead.
- **Severity:** annoyed

## Timing — tmux transcript unavailable in temporary directory
- **Command:** `tmux new-session -d -s ctk032g-timing 'tools/bench/uu.sh ctk032g-fib --workloads fib --builds clang,ours,ours-checked --rounds 3 > /tmp/ctk032g-timing.txt 2>&1'` then `cat /tmp/ctk032g-timing.txt`
- **What happened:** `cat: /tmp/ctk032g-timing.txt: No such file or directory`.
- **What I expected:** The timing request ID and verdict in the transcript.
- **Cost:** Inspect the named tmux session and retry with a shared workspace path if no request was submitted.
- **Severity:** slowed

## Timing — no tmux server for the first launch
- **Command:** `tmux has-session -t ctk032g-timing`
- **What happened:** `no server running on /tmp/tmux-1000/default`.
- **What I expected:** The timing session to be visible while the remote request was queued.
- **Cost:** Launch through a dedicated socket with an explicit worktree and console path.
- **Severity:** slowed

## 10:23 — gate ledger gives job IDs, log takes request IDs
- **Command:** `npm run gate -- log j1226 | tail -135`
- **What happened:** `gate: no request j1226`.
- **What I expected:** The output of the failed job identified by my checkpoint's ledger.
- **Cost:** Look up the request-log job selector.
- **Severity:** annoyed

## 10:24 — Wasm package test failed on bling
- **Command:** `npm run gate -- checkpoint --base d02bca240a9a --also spec/interp-eh-g --detach` (r1221); diagnosis via `npm run gate -- log r1221`
- **What happened:** `every op of wasm-rv32 is legal, or legalized by a pass` failed with the seven new `exn.*` operations in the unexpected operation list. The npm test stopped after checks-off, with 266 passed and one failed.
- **What I expected:** The RV32 coverage inventory to distinguish its supported op vocabulary from EH-only operations.
- **Cost:** Update the RV32 support boundary and rerun the package gate.
- **Severity:** slowed

## 10:24 — guessed RV32 source path
- **Command:** `rg -n 'WasmRv32 =|export const LEGAL_OPS|unsupported|not supported' packages/backend/src/rv32/{ir,compile,legalize}.ts`
- **What happened:** `rg: packages/backend/src/rv32/legalize.ts: No such file or directory (os error 2)`.
- **What I expected:** The legalization entry point at the RV32 package root.
- **Cost:** Located it under rv32/legal/.
- **Severity:** annoyed
