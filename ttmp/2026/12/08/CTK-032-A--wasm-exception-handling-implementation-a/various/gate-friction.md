# Gate friction

“By” timestamps give the commit time of the recorded entry.

## By 2026-12-08T00:22:11-05:00 — Initial orientation — Guide paths in AGENTS.md
- **Command:** `wc -l packages/toolkit/README.md docs/{guide,design}.md`
- **What happened:** `wc: docs/guide.md: No such file or directory` and `wc: docs/design.md: No such file or directory`
- **What I expected:** The paths named by AGENTS.md to exist at the repository root.
- **Cost:** One path discovery command.
- **Severity:** annoyed
## By 2026-12-08T00:22:11-05:00 — Spec source lookup — browser could not open raw fixtures
- **Command:** web open for https://raw.githubusercontent.com/WebAssembly/spec/main/test/core/try_table.wast and https://raw.githubusercontent.com/WebAssembly/spec/main/test/core/throw_ref.wast
- **What happened:** `URL ... is not accessible via this tool.` for both files.
- **What I expected:** Read upstream fixture syntax.
- **Cost:** Retrying via curl.
- **Severity:** annoyed
## By 2026-12-08T00:22:11-05:00 — Upstream fixture URL returned 404
- **Command:** `curl -fsSL https://raw.githubusercontent.com/WebAssembly/spec/main/test/core/throw_ref.wast -o /tmp/ctk032a-throw-ref.wast`
- **What happened:** `curl: (22) The requested URL returned error: 404`
- **What I expected:** The final-form fixture at the path in the brief.
- **Cost:** Looking up the exception-handling proposal repository.
- **Severity:** slowed
## By 2026-12-08T00:22:11-05:00 — Git index is read-only under the sandbox
- **Command:** `git add "$p" && git commit -m "Open exception handling implementation ticket and record baseline"`
- **What happened:** `fatal: Unable to create '/home/manuel/code/wesen/go-go-golems/compiler-toolkit/.git/worktrees/eh-a/index.lock': Read-only file system`
- **What I expected:** Stage the ticket on my branch.
- **Cost:** Retrying with sandbox escalation.
- **Severity:** slowed

## By 2026-12-08T00:32:01-05:00 — Native runner path differs from guess
- **Command:** `rg -n 'ctkw_|trap|global|import' apps/wasm/src/native/{runner.ts,runtime.h,build.ts}`
- **What happened:** `rg: apps/wasm/src/native/runner.ts: No such file or directory (os error 2)`
- **What I expected:** The runner beside the native build and runtime.
- **Cost:** Locate the native spec driver by searching for ctkw_call.
- **Severity:** annoyed

## By 2026-12-08T00:32:01-05:00 — Type-check identified decoder integration gaps
- **Command:** `npm run check -w apps/wasm`
- **What happened:** `src/validate.ts(197,7): error TS7029: Fallthrough case in switch.` Native metadata writers also reported `error TS2339: Property 'global' does not exist on type ... { kind: "tag"; type: number; }` and `Property 'tag' does not exist on type '{ func: number; table: number; memory: number; global: number; }'.`
- **What I expected:** The new tag switch cases would cover shared module consumers.
- **Cost:** Updating each native module descriptor writer and the validator's block case.
- **Severity:** slowed

## By 2026-12-08T00:32:01-05:00 — WABT 1.0.40 npm artifact missing
- **Command:** `curl -fsSL https://registry.npmjs.org/wabt/-/wabt-1.0.40.tgz -o /tmp/ctk032a-wabt.tgz`
- **What happened:** `curl: (22) The requested URL returned error: 404`
- **What I expected:** A portable npm package containing wast2json.
- **Cost:** Checking the prior release and wasm-tools as alternatives.
- **Severity:** slowed

## By 2026-12-08T00:32:01-05:00 — File discovery commands assumed incorrect paths
- **Command:** `rg -n 'fetch\.argv|fetches\.get|needFetch|CTK_THIRD_PARTY' tools/gate/{executor*,run*,*submit*}.ts` and `rg -n 'spec/native' docs apps/wasm/README.md --glob '*.md'`
- **What happened:** `zsh:1: no matches found: tools/gate/executor*.ts` and `rg: docs: No such file or directory (os error 2)`.
- **What I expected:** Those paths would resolve to executor implementation files and manuals.
- **Cost:** Search by content in verified directories.
- **Severity:** annoyed

## By 2026-12-08T00:37:55-05:00 — r418 rejected the new fetch before dispatch
- **Command:** `npm run gate -- test --base 203187b76a1b --engines interp --detach` (r418), observed with `npm run gate -- status r418`
- **What happened:** `spec/eh-interp @x64: error (no x64 host has data:wasm-exceptions-4be0857b2e01-wasm-tools-1.264.0): tag, throw, throw_ref, try_table`; the same error hit the four native demands on x64 and arm64.
- **What I expected:** A declared fetch hook would make the data available before suite execution.
- **Cost:** All 20 EH items were rejected at scheduling. Inspecting how fetches interact with host data capabilities.
- **Severity:** blocked

## By 2026-12-08T00:37:55-05:00 — r443 status omitted the failing assertion diagnostics
- **Command:** `npm run gate -- status r443` and `npm run gate -- ledger r443`
- **What happened:** Status printed `spec/eh-interp @x64: fail: throw` and likewise for both x64 native suites. The ledger's first page lists pending regular suites and hides the exception item details.
- **What I expected:** See the failing assertion or error while unrelated jobs were queued.
- **Cost:** Inspected the pinned converted fixture and compared its exact diagnostic text with the validator.
- **Severity:** slowed

## By 2026-12-08T00:37:55-05:00 — Gate diagnostic source discovery used stale paths
- **Command:** `rg -n 'export .*forward|export .*load' tools/gate/src/{remote,load}.ts tools/gate/config.ts` and `rg -n 'interface LedgerLine|interface JobResult|job.*log' tools/gate/src/{protocol,client}.ts tools/gate/types.ts`
- **What happened:** `rg: tools/gate/src/load.ts: No such file or directory (os error 2)` and `rg: tools/gate/src/protocol.ts: No such file or directory (os error 2)`.
- **What I expected:** Source names corresponding to the imports I was looking for.
- **Cost:** Read the CLI imports and queried only our request via its client.
- **Severity:** annoyed

## By 2026-12-08T00:37:55-05:00 — rg is missing on the gate worker's SSH PATH
- **Command:** `ssh manuel@uu.local "rg -m 22 '^✖ |has no attr .eh.|select: .*exn' /home/manuel/ctk-uu/gated/jobs/0cfb9f-j447/log"`
- **What happened:** `bash: line 1: rg: command not found`
- **What I expected:** Filter our job log on the worker.
- **Cost:** Use awk for the same read-only filter.
- **Severity:** annoyed

## By 2026-12-08T00:37:55-05:00 — r484 selected unrelated interpreter workloads
- **Command:** `npm run gate -- checkpoint --base 203187b76a1b --engines interp --detach` (r484)
- **What happened:** Alongside `spec/eh-interp`, it selected `corpus/c-testsuite/interp`, `corpus/torture/interp`, and the Doom, Lua, SQLite, and zstd interpreter runs.
- **What I expected:** The required EH interpreter checks alongside the native checkpoint.
- **Cost:** Cancelled my own overbroad request and assigned the EH interpreter suite its own engine selector.
- **Severity:** slowed

## 2026-12-08T00:38:43-05:00 Docmgr relation requires YAML frontmatter
- **Command:** `docmgr doc relate --doc "ttmp/2026/12/08/CTK-032-A--wasm-exception-handling-implementation-a/design-doc/01-exception-handling.md" --file-note "/home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/eh-a/apps/wasm/src/translate.ts:Builds exceptional control-flow edges and handler dispatch" --file-note "/home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/eh-a/apps/wasm/src/native/runtime.c:Owns native tag identity and pending exceptions" --file-note "/home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/eh-a/apps/wasm/test/exception.test.ts:Checks native and interpreter agreement" --file-note "/home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/eh-a/ttmp/2026/12/08/CTK-032-A--wasm-exception-handling-implementation-a/gate/91-eh-spec.ts:Registers the conformance suites"`
- **What happened:** `Error: document has invalid frontmatter (fix before relating files)`, with `frontmatter delimiters '---' not found`.
- **What I expected:** Docmgr would add code links to the design.
- **Cost:** Added ticket document metadata and retried.
- **Severity:** annoyed

## 2026-12-08T06:27:35Z Directory linking rejects already linked files
- **Command:** `npm run gate -- link ttmp/2026/12/08/CTK-032-A--wasm-exception-handling-implementation-a/gate`
- **What happened:** `gate: .gate.d/91-eh-spec.local.ts exists already (gate unlink 91-eh-spec.local.ts first)`.
- **What I expected:** Link the newly added numbered script while keeping the existing link.
- **Cost:** Linked only the new file.
- **Severity:** annoyed

## 2026-12-08T06:31:26Z A later checkpoint superseded an active milestone
- **Command:** `npm run gate -- wait r591 --json /tmp/ctk032a-r591.json`
- **What happened:** `3330 items, 12 run, 0 shared, 0 already proven; the request was superseded` after submission of r644.
- **What I expected:** The legacy compiler milestone and the clang reference checkpoint would keep running independently.
- **Cost:** The first checkpoint lost its independent verdict. r644 contains the same compiler changes and the reference suites. Waiting for that verdict before submitting the next checkpoint under the same task.
- **Severity:** slowed

## 2026-12-08T06:42:48Z Legacy fixture paths have an extra core directory
- **Command:** `curl -fsSL https://raw.githubusercontent.com/WebAssembly/spec/4be0857b2e017869ed4c1e7e834a08bdada5caf8/test/legacy/exceptions/$name.wast -o /tmp/ctk032a-legacy-wast/legacy_$name.wast` for rethrow, throw, try_catch, and try_delegate.
- **What happened:** `curl: (22) The requested URL returned error: 404` for each script.
- **What I expected:** The legacy fixtures immediately under test/legacy/exceptions.
- **Cost:** Retried with the core subdirectory shown by the repository API.
- **Severity:** annoyed

## 2026-12-08T06:43:04Z wasm-tools cannot parse the legacy folded syntax
- **Command:** `/tmp/ctk032a-wasm-tools/wasm-tools json-from-wast /tmp/ctk032a-legacy-wast/legacy_$name.wast --wasm-dir /tmp/ctk032a-legacy-bin -o /tmp/ctk032a-legacy-bin/legacy_$name.json`
- **What happened:** `error: unknown operator or unexpected token` at `(do` in rethrow:9, throw:26, try_catch:27, and try_delegate:9.
- **What I expected:** The converter could assemble the archived syntax used by the upstream legacy tests.
- **Cost:** Looking for a pinned assembler that accepts legacy folded instructions.
- **Severity:** slowed

## 2026-12-08T06:47:00Z Clang reference imports an unresolved setjmp helper
- **Command:** `npm run gate -- checkpoint --base 203187b76a1b --engines eh-interp --detach` (r644)
- **What happened:** The xz and MicroPython reference items reported `engine error: ctkc-wasi: unknown import env.saveSetjmp`.
- **What I expected:** Linking pinned wasi-libc's libsetjmp would satisfy the clang 18 generated runtime symbols.
- **Cost:** The 16 xz tuktests and 389 MicroPython reference items could not start. Inspecting clang 18's emitted helper ABI.
- **Severity:** slowed

## 2026-12-08T06:54:00Z Wait applies the current worktree's expectations to older requests
- **Command:** `npm run gate -- wait r644 --json /tmp/ctk032a-r644.json`.
- **What happened:** The report failed EH suites with `spec/eh-checked/legacy_try_delegate on bling: no record (expected at least 26 passed)`. The suite was added after r644 was submitted. The same report judges r644's old tag and try_table counts against the newer full fixture minima.
- **What I expected:** A historical request would be judged against the expectations at submission.
- **Cost:** Need to read the per-item records and compare against the old checkpoint's expectations. Requests with the current configuration are unaffected.
- **Severity:** slowed

## 2026-12-08T06:53:35Z Wrong harness path in zsh search
- **Command:** `rg -n 'refFlags|reference' apps/c/src/realworld* apps/c/realworld/*.ts`.
- **What happened:** `zsh:3: no matches found: apps/c/src/realworld*`.
- **What I expected:** Find the flags used for clang's references.
- **Cost:** Reissued the search in apps/c/realworld with explicit filenames.
- **Severity:** annoyed

## 2026-12-08T06:50:00Z Pinned portable parser emits a Node WASI warning before each gate operation
- **Command:** `npm run gate -- checkpoint --base 203187b76a1b --engines eh-interp --task ctk-032/a-legacy-spec --detach` (r771).
- **What happened:** `ExperimentalWarning: WASI is an experimental feature and might change at any time` appeared during gate configuration, before the converter ran.
- **What I expected:** Loading only the suite or listing items would be quiet.
- **Cost:** The warning is cosmetic. The first AArch64 legacy fixture run passed.
- **Severity:** annoyed

## 2026-12-08T06:56:00Z Looking for the real-world reference engine and reports
- **Command:** `rg -n -C3 'nativeModule' apps/c/realworld/{engines,realworld}.ts` followed by `rg -n 'reference|nothrow' apps/c/realworld/micropython/report.md apps/c/realworld/lua/README.md apps/c/realworld/xz/README.md`.
- **What happened:** ripgrep reported `No such file or directory (os error 2)` for engines.ts and for each proposed report path.
- **What I expected:** Project directories to contain standalone reports or READMEs.
- **Cost:** Under a minute. Actual harness entry is in run.ts, and apps/c/docs/testing.md and the manifests hold the descriptions.
- **Severity:** annoyed

## 2026-12-08T07:01:00Z Patch context mismatch in reference flag comment
- **Command:** `tools.apply_patch` for reference root stores in apps/c/realworld/build.ts, realworld.ts and run.ts.
- **What happened:** `apply_patch verification failed: Failed to find expected lines in .../apps/c/realworld/build.ts`.
- **What I expected:** A single patch would update the comment and the native reference pipeline.
- **Cost:** Under a minute. Read the exact lines and retried with narrow context.
- **Severity:** annoyed

## 2026-12-08T07:02:00Z Local single-file test defaults to an absent out-of-worktree cache
- **Command:** `node --conditions=ctk-source --test --test-name-pattern='native reference compilation' apps/c/test/gcroots.test.ts`.
- **What happened:** `ENOENT: no such file or directory, mkdir '/home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/_third_party/ctk-c-libc-4120e88c3bc9a828f17c.tmp-394/include'`.
- **What I expected:** The program could prepare its libc cache using the shipped inputs.
- **Cost:** One local unit test retry. Set the test command's CTK_THIRD_PARTY explicitly to a private directory in /tmp.
- **Severity:** annoyed

## 2026-12-08T07:03:00Z Local unit test's pinned libc input is missing
- **Command:** `CTK_THIRD_PARTY=/tmp/ctk032a-third-party node --conditions=ctk-source --test --test-name-pattern='native reference compilation' apps/c/test/gcroots.test.ts`.
- **What happened:** `no wasi-libc-wasi-sdk-34 in /tmp/ctk032a-third-party/wasi-libc-wasi-sdk-34`.
- **What I expected:** The local checkout held the shipped libc extraction.
- **Cost:** Fetch the pinned unit-test input into the private cache.
- **Severity:** annoyed

## 2026-12-08T07:07:00Z Queue estimate at zero with jobs still held
- **Command:** `npm run gate -- explain r845`.
- **What happened:** x86-64 jobs remained held with `waiting for 4 cores on uu, free in about 0 s` and `which starts on uu in about 0 s`.
- **What I expected:** A nonzero estimate while work remains queued, or an explanation of what still prevents the estimated allocation.
- **Cost:** Continued monitoring. Cancelled my r689 checkpoint after its EH fixture results because newer requests cover that code.
- **Severity:** slowed

## 2026-12-08T07:08:00Z WABT Linux release has a newer glibc requirement than uu
- **Command:** `readelf --version-info /tmp/ctk032a-wabt-native/bin/wast2json | rg 'GLIBC_2\.3[678]'`.
- **What happened:** The native WABT 1.0.39 asset reports `Name: GLIBC_2.38  Flags: none  Version: 17`. The local run works, while uu uses Ubuntu 22.04.
- **What I expected:** The release asset could run directly on both gate hosts.
- **Cost:** Used the pinned WABT 1.0.38 WASI asset and Node's WASI support. The remote fixture jobs verified it without needing a request just to reproduce a loader failure.
- **Severity:** slowed

## 2026-12-08T07:18:00Z Standalone longjmp compile needs the exception target feature
- **Command:** `clang-18 --target=wasm32-wasip1 -ffreestanding -O2 -c /tmp/ctk032a-third-party/wasi-libc-wasi-sdk-34/libc-top-half/musl/src/setjmp/wasm32/rt.c -o /tmp/ctk032a-sjlj-unit/longjmp.o`.
- **What happened:** `error: '__builtin_wasm_throw' needs target feature exception-handling`.
- **What I expected:** The target triple by itself would accept the exception builtin.
- **Cost:** Recompiled the unit's object with the target feature that the pinned libc build uses.
- **Severity:** annoyed

## 2026-12-08T07:18:00Z General exception target option lacks the clang 18 SjLj tag definition
- **Command:** `clang-18 --target=wasm32-wasip1 -ffreestanding -O2 -mexception-handling -c /tmp/ctk032a-third-party/wasi-libc-wasi-sdk-34/libc-top-half/musl/src/setjmp/wasm32/rt.c -o /tmp/ctk032a-sjlj-unit/longjmp.o`.
- **What happened:** `fatal error: error in backend: undefined tag symbol cannot be weak`.
- **What I expected:** Enabling exception instructions would also configure the longjmp tag.
- **Cost:** Checked the pinned libc-top-half CMake flags and used `-mllvm -wasm-enable-sjlj` for this object.
- **Severity:** annoyed

## 2026-12-08T07:18:00Z Unit expectation omitted the volatile loop counter
- **Command:** `node --conditions=ctk-source --input-type=module` with `assert.deepEqual(inst.invoke('run', [0]), [1])` on the linked C unit.
- **What happened:** `AssertionError [ERR_ASSERTION]` with actual `[7]` and expected `[1]`.
- **What I expected:** The value to reflect only the restored setjmp result.
- **Cost:** Correct the unit expectation to include the volatile loop index of six, which is live across longjmp.
- **Severity:** annoyed

## 2026-12-08T07:34:00Z MicroPython reference with clang's uninstrumented Wasm locals fails GC stress
- **Command:** `npm run gate -- checkpoint --base 203187b76a1b --engines eh-interp --task ctk-032/a-legacy-spec --detach` (r771).
- **What happened:** The EH-capable default reference passed 195 items. The GC-stress reference passed zero. Its hello item exited 1 without the expected stdout. Default `extmod_re_stack_overflow` reported `trap: wasm trap: call stack exhausted`.
- **What I expected:** Clang's setjmp helpers would unlock normal exception-using runs. The root instrumentation is needed for stress, but I needed an integration result to identify the independent issues.
- **Cost:** Waiting for the r845 rerun with root instrumentation. The uninstrumented run isolates the root visibility issue from EH.
- **Severity:** slowed

## 2026-12-08T07:43:00Z Wrong native host command in the standalone root-plus-SjLj unit
- **Command:** `ctkw-host` with stdin `load 1 /tmp/ctk032a-sjlj-unit/with-roots.so` followed by two `invoke` commands.
- **What happened:** `error unknown command load` followed by `error no exported function` twice.
- **What I expected:** Load the module before invoking it.
- **Cost:** Inspect the host's protocol and retry the same already linked module.
- **Severity:** annoyed

## 2026-12-08T07:48:00Z One remaining MicroPython GC-stress oracle mismatch
- **Command:** `npm run gate -- checkpoint --base 203187b76a1b --engines eh-interp --task ctk-032/a-reference-roots --detach` (r845).
- **What happened:** `micropython/ref/micropython-gcstress/extmod_vfs_fat_finaliser` reported `wrong output: stdout differs from tests/extmod/vfs_fat_finaliser.py.exp, line 2: got "", expected "x0"`. The regular clang reference passes it.
- **What I expected:** The existing root-store pass would preserve the test's expected finalizer behavior under both collection schedules.
- **Cost:** One reference run remains below the ctk-c passing count. Reviewing the source of the oracle while preserving the existing check.
- **Severity:** slowed

## Initial implementation, r443 — Request-scoped job log unavailable in the CLI (added in the report turn)
- **Command:** `npm run gate -- status r443` and `npm run gate -- ledger r443`.
- **What happened:** Status identified the failing item. The available output lacked the package job's assertion lines. I queried my request with the client library and read its job log over SSH. The worker lacked `rg`, so I retried with `awk`.
- **What I expected:** A documented command to read the failed job's diagnostic excerpt by request and suite without direct worker access.
- **Cost:** Several source reads and a remote retry. The session does not give an isolated elapsed time for log retrieval.
- **Severity:** slowed

## Continuation, r644 and r738 — Raw status and judged verdict are easy to conflate (added in the report turn)
- **Command:** `npm run gate -- wait r644 --json /tmp/ctk032a-r644.json` and `npm run gate -- wait r738 --json /tmp/ctk032a-r738.json`.
- **What happened:** The server status and the CLI judgment answer different questions. The historical waits also applied new legacy minima. Applying the gate's judge to the original item records and submission-era expectations printed `r644 PASS 27 demands 4152 items` and `r738 PASS 27 demands 4152 items`.
- **What I expected:** A request view that identifies the execution status, the policy judgment, and which expectations produced it.
- **Cost:** Retrieved records, recovered the minima from the submitted revisions, and reran the judgment. Diary §7 records the result at 07:29 UTC.
- **Severity:** slowed

## Continuation, r689 through r900 — New task labels obscure overlapping checkpoint work (added in the report turn)
- **Command:** `npm run gate -- checkpoint --base 203187b76a1b --engines eh-interp --task ctk-032/a-tail-calls --detach` (r689), followed by checkpoints with new task labels.
- **What happened:** New labels preserved an independent verdict after r591 was superseded, but let broad requests overlap. The supplied audit reports up to four active checkpoints. I later cancelled three after newer requests covered their work.
- **What I expected:** An indication at submission of my other active checkpoints for the same worktree and the size of the overlapping plan.
- **Cost:** Shared queue contention and extra monitoring. The audit attributes about 60,900 core-seconds to my requests in total, which includes useful work and is not a measure of avoidable cost alone.
- **Severity:** slowed
