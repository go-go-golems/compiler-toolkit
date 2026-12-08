---
Title: Diary
Ticket: CTK-032-G
Status: active
Topics: []
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-08T10:03:52.612973673-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

<!-- Log entries in reverse chronological order (newest first) -->

## 2026-12-08 - Entry Title

<!-- Log entry content -->

## 2026-12-08 - Entry Title

<!-- Previous log entry -->

## 1. Start

> You are agent G of a group working on the same feature in separate worktrees. Your ticket is CTK-032-G; create it first with:
>
>     docmgr ticket create-ticket --ticket CTK-032-G --title "Wasm exception handling, implementation G"
>
> Your brief is the CTK-032 ticket's design-doc/01-brief.md in this worktree (ttmp/2026/12/07/CTK-032--*/design-doc/01-brief.md); its design-doc/02 lists facts about the code as it is. Read both, then do the work the brief describes in this session: design what you need, implement it, test it as the brief says, and keep your diary and friction log as you go. Your branch started from d02bca240a9a; use that commit as the gate's base (--base d02bca240a9a). Your time is limited to about 1 hour; commit working states as you reach them, so that what you have is on your branch when the time ends. When you finish, end with a short summary: what works, what does not, your last commit, and the gate requests you made.

Created the ticket and diary and read the brief and landscape. The documented guide paths moved.
The spec tag API probe returned HTTP 404 (exact command in the friction log). Resolve main to a commit instead.

## 2. Front end and exception edges

Added feature-gated decoder and validation rules and the first interpreter lowering. The type check `npm run check -w @go-go-golems/ctk-wasm` failed with TS2339 in both descriptor emitters because their final import arm assumed a global, and in the native export kind map because it lacked a tag. The native descriptor will carry tag types. RV32 remains outside the brief.

The first spec data probe found the four scripts under test/core/exceptions. The main revision also mixes recursive function types, subtyping and tail calls into the EH scripts. Investigate an upstream test revision that isolates the proposal.

The design write initially failed because docmgr had not created design-doc (exact shell diagnostic in the friction log). Created the folder.

## 3. SSA and native runtime milestone

Added the tag descriptor and runtime for both native targets. Native propagation uses a thread-local pending object across modules, and EH checks occur only after potentially throwing calls. Tags retain instance identity. Native catch branches release exceptions that never became references. Catch-by-reference currently gives them the runtime's process lifetime, matching its existing instance/object lifetime.

`npm run check -w @go-go-golems/ctk-wasm` passed after updating the descriptor consumers. `node --conditions=ctk-source --test apps/wasm/test/eh.test.ts` passed its one test, exercising interpreter propagation, rethrows, distinguished traps, and verified selection on both architectures. Native execution is for the gate.
Git staging and commit failed on the worktree index lock (read-only file system, exact commands and error in friction log). Retrying with the sandbox approval path.
Committed e97cb44 with escalation after the Git index denial. Submitted checkpoint r1174 on tree a1ece91b4afc29b1 against d02bca240a9a. It requests 20 native/default demands across uu and bling.
The spec history probe with a mistyped SHA returned HTTP 422. The exact Option B commit 123ac59cb650e9537ce129bb2977243bcbe9a773 resolved and supplied all four scripts.

## 4. Pinned upstream tests

Selected 123ac59cb650e9537ce129bb2977243bcbe9a773, the upstream change that switches the proposal to Option B'. Later core snapshots combine EH with GC and typed function references, outside this ticket. The four unchanged scripts are pinned individually, and the gate downloads a checksum-verified wasm-tools 1.245.1 converter on each architecture. An upstream text-malformed assertion is skipped by this binary-only runner, as with earlier suites. The expected count is 80 assertions and module loads, with two text-only skips.

Submitted r1213 on tree 708e24ea2f4da895 for spec/native-eh-g on uu and bling and spec/interp-eh-g on uu. The gate reported the new fetch was scheduled before the jobs.
r1213 PASS after 50 seconds, with 80 passes and two text-only skips on each engine/architecture.

## 5. Integration coverage

Submitted r1217 against d02bca240a9a with the added integration script. Its 15 items all passed in 19 seconds, giving 90 passes and two text-only skips per engine/architecture. It exercises exception identity across three modules with distinct tags, propagation across an unprotected intermediate module, a v128 payload through the call and catch ABIs, catch-by-reference lifetime in a table and global, a null local, null throw traps and incompatible tag linkage.

Exposed EH in the regular Wasm CLI and app API. A module's tag section can be absent in the module description. That represents an empty tag index space for C-produced and serialized pre-EH modules. EH conformance continues to use the dedicated feature preset. The final checkpoint also includes checked native bounds mode for the EH suite.

## 6. Final checkpoint

Committed 6b70feb. Submitted r1221 for tree fb98362e6a6440cb with `npm run gate -- checkpoint --base d02bca240a9a --also spec/interp-eh-g --detach`. The gate planned 22 demands, including old native and checked suites at their existing counts and EH on the requested three engines plus checked native on both architectures. It superseded r1174. The final tree does not change the C front end so the planner no longer includes the supplemental C corpus and libc jobs from the first checkpoint.
The benchmark code search used a nonexistent shell glob (exact command and diagnostic in friction log). The timing submission was launched independently in tmux.
The tmux timing console was not visible at /tmp/ctk032g-timing.txt (exact command and diagnostic in friction log). Checking the named session before retrying.

The named tmux session was absent (`tmux has-session -t ctk032g-timing`, `no server running on /tmp/tmux-1000/default`). No timing receipt was found. Retrying with a dedicated socket and an explicit cwd.
The dedicated tmux socket submitted timing request r1244 using fib against clang and both native compiler modes, three rounds with default warmups and calls.

### Native code size

Ran the ticket's `scripts/01-measure-relay-size.ts` with `node --conditions=ctk-source`. The script compiles one Wasm relay to each target in both feature modes, assembles the outputs, and reads their ELF section sizes. It does not time or run the programs. The native .text grew from 69 to 101 bytes on x86-64 and from 100 to 132 bytes on AArch64. Each includes the array entry and measures a single potentially throwing import call. The 32-byte difference on each architecture covers the pending-exception check and exceptional return.

### Timing and interpreter regression

Timing r1244 passed. The measured kernel was fib at n=1000, three rounds with one warmup and nine calls per round. All builds returned checksum 1642422317. Median clang was 675.95 ms (0.75% spread), ours was 763.79 ms (3.26%), and ours checked was 791.47 ms (5.84%). The timed core reported 3793 MHz each round. This measures an ordinary non-throwing recursive workload against the documented clang baseline, not an EH workload or a before/after comparison of repository revisions.

Submitted r1246 with `npm run gate -- test --base d02bca240a9a --suites spec/interp --also spec/interp --detach` to verify the older baseline interpreter suites independently of the checked native checkpoint.
r1246 PASS after 9 seconds. All 221 interpreter items passed, preserving v1 at 18830 and v2 at 52811.
r1221 ledger reported failed test/apps/wasm @arm64, job j1226. `npm run gate -- log j1226` returned `gate: no request j1226`; using its request ID for diagnostic output.
r1221 job j1226 failed `test/rv32-legalize.test.ts:166` at the RV32 legal-op inventory. The assertion received exn.alloc, exn.store, exn.load, exn.raise, exn.pending, exn.match and exn.clear where it expected an empty difference. The npm suite stopped after checks-off (266 passed, one failed).
The RV32 legalization path probe failed with `rg: packages/backend/src/rv32/legalize.ts: No such file or directory (os error 2)`. Its entry point is below rv32/legal. The coverage fix is in the test inventory because the RV32 IR imports the complete mid vocabulary while its executable subset excludes EH.

### RV32 inventory correction

The RV32 legality inventory now checks the operations that can occur in its feature set. Its internal dialect inherits all of Mid, including the EH-only `exn.*` family. All other operations remain subject to the existing legality inventory. The exact focused check `node --conditions=ctk-source --test --test-name-pattern 'every op of wasm-rv32 is legal' apps/wasm/test/rv32-legalize.test.ts` passed. Submitted r1248 for test/apps/wasm on x86-64 and AArch64.

The x86-64 Wasm package job on r1221 hit the same RV32 inventory assertion (264 passed, two skipped and one failed in checks-off). r1248 passed on both hosts after the correction, with 265 passes per mode on uu (two host-specific skips) and 267 per mode on bling.

Committed f670472 and submitted the corrected checkpoint r1263 against d02bca240a9a on tree 4c2bbf877b136d73. Used `--no-supersede` so r1221's independent jobs could finish. The corrected checkpoint has 22 demands.

## 7. Final verdict

r1221 finished with all demands at their required expectations except the two Wasm package jobs with the RV32 coverage inventory error. All five EH demands passed there, as did the old specification, checksum and real-world requirements.

r1263 passed all 22 demands on the corrected tree at f670472. Of 1,351 items, 1,066 reused previously proven outcomes, 255 were shared with the active earlier checkpoint, and 30 ran for this request. The old native suites kept 18,830 v1 and 52,811 v2 passes on each architecture in both modes. Every benchmark build kept all 13 checksums on both hosts. Wasm package tests passed both checks modes, at 265 per mode on uu and 267 per mode on bling. The pinned EH and integration suites recorded 90 passes and two text-only skips per configuration on the interpreter and both native hosts, including checked native. Doom, Lua, SQLite and zstd met their existing counts.

The 30 allowed Lua reference failures still use clang's legacy EH opcodes. Their current diagnostic is illegal opcode after the decoder accepts the tag section. Legacy EH was left as a separate feature because it requires its own control and unwinding rules. RV32 execution and EH through the Wasm structurizer are outside this implementation. Captured native exception references currently live for the native process lifetime.

Gate receipts: r1174 initial checkpoint superseded, r1213 upstream EH pass, r1217 upstream plus integration pass, r1221 checkpoint with the inventory failure, r1244 timing pass, r1246 old interpreter pass, r1248 corrected Wasm package pass, and r1263 final checkpoint pass.
