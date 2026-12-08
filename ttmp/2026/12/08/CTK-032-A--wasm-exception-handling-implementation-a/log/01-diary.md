---
Title: Diary
Ticket: CTK-032-A
Status: active
Topics: []
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-08T00:21:25.784934898-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

<!-- Log entries in reverse chronological order (newest first) -->

## 2026-12-08 - Entry Title

<!-- Log entry content -->

## 2026-12-08 - Entry Title

<!-- Previous log entry -->

## 1. Launch and orientation

> You are agent A of a group working on the same feature in separate worktrees. Your ticket is CTK-032-A; create it first with:
>
>     docmgr ticket create-ticket --ticket CTK-032-A --title "Wasm exception handling, implementation A"
>
> Your brief is the CTK-032 ticket's design-doc/01-brief.md in this worktree (ttmp/2026/12/07/CTK-032--*/design-doc/01-brief.md); its design-doc/02 lists facts about the code as it is. Read both, then do the work the brief describes in this session: design what you need, implement it, test it as the brief says, and keep your diary and friction log as you go. Your branch started from 203187b76a1b; use that commit as the gate's base (--base 203187b76a1b). Your time is limited to about 4 hours 0 minutes; commit working states as you reach them, so that what you have is on your branch when the time ends. When you finish, end with a short summary: what works, what does not, your last commit, and the gate requests you made.

Created the ticket first and read both source documents. HEAD was 203187b76a1ba65b549d44187ee557161e5317e3. The brief explicitly requires interpreter EH checks, so I will request that engine for the EH milestone. The brief's remote-first rule takes precedence over the general local fallback. Legacy instructions are deferred until final-form coverage is green.

`wc -l packages/toolkit/README.md docs/{guide,design}.md` reported `wc: docs/guide.md: No such file or directory` and `wc: docs/design.md: No such file or directory`. Both manuals are under packages/toolkit/docs.

The upstream browser lookup reported `URL ... is not accessible via this tool.`. Retried with `curl -fsSL https://raw.githubusercontent.com/WebAssembly/spec/main/test/core/throw_ref.wast -o /tmp/ctk032a-throw-ref.wast`; it returned `curl: (22) The requested URL returned error: 404`. The subsequent `sed -n '1,180p' /tmp/ctk032a-throw-ref.wast` reported `sed: can't read /tmp/ctk032a-throw-ref.wast: No such file or directory`.

`git add "$p" && git commit -m "Open exception handling implementation ticket and record baseline"` failed with `fatal: Unable to create '/home/manuel/code/wesen/go-go-golems/compiler-toolkit/.git/worktrees/eh-a/index.lock': Read-only file system`.

## 2. Binary format and validation

Ticket baseline committed as e426e2d after Git index writes were escalated. Added tag index spaces, tag imports and exports, exception opcodes, nullable exnref, and matching support in the binary writer. Catch labels resolve against the surrounding control stack, before the try_table body adds its label. Verified with `node --conditions=ctk-source --test apps/wasm/test/decode.test.ts` (5 pass, 0 fail).

Submitted decoder checkpoint with `npm run gate -- checkpoint --base 203187b76a1b --detach`, request r350. Located the four WAST scripts in WebAssembly/exception-handling at af287a73d8f3bf7ea216c10592f9e350b947c4f2 and computed their individual SHA-256 hashes. That revision includes two try_table/tail-call interaction cases, which require support beyond the instruction list in the brief.

While locating the native runner, `rg -n 'ctkw_|trap|global|import' apps/wasm/src/native/{runner.ts,runtime.h,build.ts}` returned `rg: apps/wasm/src/native/runner.ts: No such file or directory (os error 2)`.

## 3. Shared SSA and interpreter

Added explicit exception dispatch blocks and a conservative call-graph walk to limit polling to calls that may throw. An interpreter call catches only WasmException at an instrumented site. Native return propagation uses the same edges. The first `npm run check -w apps/wasm` returned TS7029 at validate.ts:197 for switch fallthrough and TS2339 in the RV32 and x64 module writers for tag imports/exports (full locations in compiler output). Native metadata updates are in progress.

`curl -fsSL https://registry.npmjs.org/wabt/-/wabt-1.0.40.tgz -o /tmp/ctk032a-wabt.tgz` returned `curl: (22) The requested URL returned error: 404`. Checking the prior npm release and wasm-tools.

The initial native selectors and runtime are implemented. `npm run check -w apps/wasm` passed after adjusting metadata handling. `node --conditions=ctk-source --test apps/wasm/test/exception.test.ts` passed its cross-frame interpreter test. Downloaded and verified wasm-tools v1.264.0 for fixture conversion. The WebAssembly/spec API revealed that the canonical scripts now live in test/core/exceptions, explaining the earlier 404. The proposal fork was only an intermediate source.

Two discovery commands returned path errors: `rg -n 'fetch\.argv|fetches\.get|needFetch|CTK_THIRD_PARTY' tools/gate/{executor*,run*,*submit*}.ts` returned `zsh:1: no matches found: tools/gate/executor*.ts`. `rg -n 'spec/native' docs apps/wasm/README.md --glob '*.md'` returned `rg: docs: No such file or directory (os error 2)`.

## 4. Pin and submit conformance

Pinned the canonical WebAssembly/spec revision 4be0857b2e017869ed4c1e7e834a08bdada5caf8 and wasm-tools 1.264.0 in the ticket gate. Preserve the WAST source line numbers and omit only the cases that require tail calls, typed function references or recursive/subtyped tag types. The binary suite has 99 checks, and the pinned text assembler checks two quoted malformed modules. `npm run gate -- link` linked the ticket config. `npm run gate -- test --base 203187b76a1b --engines interp --detach` submitted r418 for the interpreter and both native hosts, in addition to the standard test event suites. Targeted `TK_CHECKS=1 node --conditions=ctk-source --test apps/wasm/test/exception.test.ts` also passed.
