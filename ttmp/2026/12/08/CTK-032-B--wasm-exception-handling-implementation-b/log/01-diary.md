---
Title: Diary
Ticket: CTK-032-B
Status: active
Topics: []
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-08T00:21:36.435654386-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

<!-- Log entries in reverse chronological order (newest first) -->

## 2026-12-08 - Entry Title

<!-- Log entry content -->

## 2026-12-08 - Entry Title

<!-- Previous log entry -->

## 2026-12-08 - Module representation and first type check

Request: “You are agent B of a group working on the same feature in separate worktrees. Your ticket is CTK-032-B; create it first with: `docmgr ticket create-ticket --ticket CTK-032-B --title "Wasm exception handling, implementation B"` Your brief is the CTK-032 ticket's design-doc/01-brief.md in this worktree (ttmp/2026/12/07/CTK-032--*/design-doc/01-brief.md); its design-doc/02 lists facts about the code as it is. Read both, then do the work the brief describes in this session: design what you need, implement it, test it as the brief says, and keep your diary and friction log as you go. Your branch started from 203187b76a1b; use that commit as the gate's base (--base 203187b76a1b). Your time is limited to about 4 hours 0 minutes; commit working states as you reach them, so that what you have is on your branch when the time ends. When you finish, end with a short summary: what works, what does not, your last commit, and the gate requests you made.”

Created the ticket and diary, then read the CTK-032 brief and landscape. A first bundled read used nonexistent root paths `docs/guide.md` and `docs/design.md`, producing `cat: docs/guide.md: No such file or directory`; corrected to `packages/toolkit/docs/` and read the toolkit documentation. Added tags to the mid module model and feature flags, added tag-section/import/export decoding, `exnref` value decoding, and initial validation for tag types and `throw`/`throw_ref`. Updated consumers to explicitly handle tag module kinds (RV32 rejects tag imports; native x64 currently gives explicit unsupported error). The representation decision and limitation are in design/01.

Validation command `npm run check` in `apps/wasm` initially failed with these TypeScript diagnostics: runtime export space lacked tag; RV32, Wasm encoder, x64 import/export code were not exhaustive for tag. Added handling and reran `npm run check` in `apps/wasm`; it passed (exit 0). This is a type check only, not feature correctness. A later ticket write ran from `apps/wasm` and failed exactly with `zsh:13: no such file or directory: ttmp/2026/12/08/CTK-032-B--wasm-exception-handling-implementation-b/log/01-diary.md`; the mistakenly created empty nested `apps/wasm/ttmp` was removed, and ticket documentation is now written from repository root. Next: add focused decoder/validator coverage, assess remaining compile issues/tests, then request the gate with `--base 203187b76a1b`.

## 2026-12-08 - Decoder and validator coverage

Added a decoded tag-section / `throw` example, invalid tag-signature validation, and `try_table` catch clause decoding and static label/type validation. Added exnref to the binary reference-type decoder. `npm run check` in `apps/wasm` passed. The first targeted command `node --conditions=ctk-source --test test/decode.test.ts` failed one existing malformed-binary assertion because section id 13 is now a valid tag section in default features; error was `MalformedError: unexpected end of section or function` rather than the expected `malformed section id`. Updated that preexisting test to use section id 14. Rerun `node --conditions=ctk-source --test test/decode.test.ts` passed: 5 tests, fail 0. This remains a decoder/validator milestone; interpreter and x64/A64 execution, native unwinding, spec vectors and gate checks are not implemented/verified.

## 2026-12-08 - Try-table and exnref coverage; gate submitted

Expanded the implementation to decode `try_table` catch clauses, validate catch payloads against label types, encode tag definitions and try-table clauses in the Wasm encoder, and support `exnref` in the module's reference types. Added focused coverage for `ref.null exnref` and an empty `try_table`; `node --conditions=ctk-source --test test/decode.test.ts` passed (6 tests, fail 0), and `npm run check` from `apps/wasm` passed. A root-level `npm run check` was mistakenly attempted and failed with `npm error Missing script: "check"`; npm also could not write `/home/manuel/.npm/_logs`. The workspace check was then run from `apps/wasm` successfully; friction is recorded in `various/gate-friction.md`.

Committed initial slice as `f6ac572` (`Add Wasm exception tag decoding and validation`). `npm run gate -- test --base 203187b76a1b` submitted request `r371`; it planned 11 demands / 11 items: Wasm, mid, backend, C tests, workbench and bench typechecks, native spec on x64 and arm64, and benchmarks on x64 and arm64. At the last poll, gate reported `[1:00] r371: 4 of 787 items have an outcome`; this request covers commit `f6ac572` and predates the additional try-table / encoder edits, so a later gate request is needed for the final tree. Git initially failed to write the worktree index with a read-only filesystem error; after recording the issue, an escalated git add/commit succeeded. No request was made for the optional legacy instruction stretch.

Gate follow-up: `r371` was superseded by the newer tree after commit `b7e4289`; its report says 225 passed and 562 pending, with no known test failures. I recorded the supersession in the friction log and submitted `r383` for `b7e4289`. `npm run gate -- explain r383` reported apps/c running (~2.7 min estimate), Wasm x64 queued (~55 s), Wasm arm64 queued (~2.2 min), spec/native x64 queued (~38 s), spec/native arm64 running (~37 s estimate), and benchmarks running (~1.7–1.8 min). The gate request is active at this diary update.

The Wasm suite failure detail is limited by the gate client: `ledger r383` gives one fail per architecture; `wait r383 --json /tmp/ctk-032-b-r383.json` contains only counts and the remote log paths, not the failure names/output. The gate CLI reference has no log-fetch command. This is recorded in the friction log. The focused `decode.test.ts` passes, including imports/exports and instantiation identity after adding `TagInst`; `npm run check` also passes. `TagInst` and `WasmException` are now represented in the interpreter runtime, and tag imports are linked by matching function type and exports preserve tag identity. Actual instruction throw/catch handling is still missing.

## 2026-12-08 - Separate Wasm 2 and Wasm 3 presets

The gate run `r383` had one failed apps/wasm test in each architecture while its other 785 required items passed (one item already proven); the remote log detail is unavailable through the gate client. I noticed the exception flag had been added to `WASM2`, which the existing pinned v2 spec and encoder roundtrip suites use. To keep v2 semantics stable while enabling standardized EH by default for the compiler, I separated `WASM3` (WASM2 plus exception handling) and restored `WASM2.exceptionHandling` to false. Decoder, validator, translator, interpreter compile, x64/a64 compile, CLI and round-trip defaults now use WASM3; the RV32 default remains WASM2 because RV32 is out of scope. The app README records this and the remaining execution/unwinding gap.

Verification after this change: `npm run check` in `apps/wasm` passed; `node --conditions=ctk-source --test test/decode.test.ts` passed (7 tests, fail 0), including that the Wasm2 preset rejects a tag section. A fresh gate request `r473` was submitted on commit `b7a12a1` before this preset change and is pending; it does not qualify the new preset changes. I will request a gate run for the committed preset fix.

Gate request `r542` was submitted on commit `72bba97` (tree `6b2d22313f11d8f7`) with `npm run gate -- test --base 203187b76a1b`. It includes the same 11 demands, including x64 and arm64 Wasm app tests and native spec/bench checks. Request `r473` was still running its older tree when `r542` was submitted. No result for `r542` yet.

## 2026-12-08 - Gate result and current boundary

`r473` (submitted on `b7a12a1`) was superseded by `r542`; it ran 0 items and had only one already-proven item. `r542` completed against tree `6b2d22313f11d8f7` after 4:33: 785 of 787 required items passed, and the only two failures were the Wasm app suite on x64 and arm64 (each checks-off run had one failure; checks-on did not run). Mid, backend, C, workbench and bench typechecks, native v1/v2 spec runs on x64 and arm64, and all benchmark checks passed. The WASM2/WASM3 preset split did not clear the Wasm app failures. As above, neither gate ledger nor JSON names the failing test, only remote log paths, so I could not reproduce the specific failure without leaving the worktree isolation boundary.

Current implemented boundary: module model and tag index space; tag section/import/export decoding and validation; exnref; `throw`, `throw_ref`, `try_table` decode and static validation; tag identity linking/export in the interpreter runtime; Wasm encoder support for tag definitions and try-table instructions; exnref target representation mappings. Focused decoder/validator/runtime linking coverage passes (7 tests), and the Wasm workspace typecheck passes. Not implemented: translated execution of throw/throw_ref/try_table, actual interpreter unwinding/catching, x64/AArch64 exception transfer/unwind across compiled frames or uncaught exported-function propagation, pinned official EH spec data/tests. The optional legacy exception stretch was not attempted.

Gate requests made: `r371` (superseded by `r383`; 225 items passed before supersession), `r383` (785 passed, 2 Wasm app failures), `r473` (superseded by `r542`; 0 items run), and `r542` (785 passed, 2 Wasm app failures). Last implementation commit before this diary result: `72bba97`; diary update follows as a separate commit.

## 2026-12-08 - Interpreter throw, catch and propagation

Implemented exception state in the interpreter runtime, with tag identity and payload values; internal mid ops expose pending/match/payload/reference/clear operations. The translator routes direct `throw` and `throw_ref` through the nearest `try_table`, branches with tag payloads, checks after calls, and propagates unmatched exceptions across function frames. `Instance.invoke` throws an uncaught `WasmException` at the outer boundary. Native compile and round-trip paths reject EH modules with an explicit `UnsupportedError` until native lowering is implemented; ordinary modules without EH instructions get no pending checks.

Added `apps/wasm/test/exception.test.ts`: local catch, cross-frame catch, uncaught exported exception, `catch_ref`/`throw_ref` identity. The first run `node --conditions=ctk-source --test test/exception.test.ts` failed on the third test with `ValidationError: type mismatch (in function 1)` at validator `popVals` during `throw`. Diagnostic inspection showed `try_table` validation appended `exnref` to the tag function type's parameter array in place for `catch_ref`. Changed validation to copy the parameter array before appending. Rerun `npm run check && node --conditions=ctk-source --test test/exception.test.ts test/decode.test.ts` passed: 10 tests, fail 0; the typecheck passed. This is an interpreter milestone, not full spec/native qualification. Next: request a gate checkpoint on this commit; continue native support and then pin/run the proposal's official spec tests if time permits.

Follow-up test authoring hit invalid fixtures. `npm run check && node --conditions=ctk-source --test test/exception.test.ts` in `apps/wasm` first failed typecheck because `BlockType` does not accept `"void"` (`TS2322`). After removing those `bt` fields, the typecheck passed but two new runtime tests failed validation with `ValidationError: type mismatch (in function 0)`: the catch_all fixture branched to an i32-result block without a payload; the nested fixture's control stack/label setup was invalid. I am correcting the fixtures to satisfy Wasm label arity and will rerun the same focused command.

Added catch_all and nested mismatched-handler coverage. Corrected the fixtures after the recorded type mismatch: an empty `try_table` uses omitted `bt`, and the nested try's normal path must supply the outer result. Final `npm run check && node --conditions=ctk-source --test test/exception.test.ts` in `apps/wasm` passed (5 tests, fail 0). The checkpoint request `r717` remains queued at this point; `npm run gate -- explain r717` showed all items pending/queued other than the AArch64 benchmark suite, which was running. The extra test coverage is a separate milestone; next I will commit it and request a checkpoint for this tree.

The commit attempt for the nested exception tests failed exactly with `fatal: Unable to create '/home/manuel/code/wesen/go-go-golems/compiler-toolkit/.git/worktrees/eh-b/index.lock': Read-only file system` from `git add apps/wasm/test/exception.test.ts ...`; this repeats the worktree Git metadata mount issue recorded above. The worktree files remain present; I will retry through the authorized Git metadata write path.

`r717` completed only after `r766` had superseded it. Its final command output was `FAIL checkpoint ctk-032/b (r717) on tree ae7604f66e5d35f1 after 4:23: 3310 items, 170 run, 0 shared, 0 already proven; the request was superseded`; the AArch64 Wasm checks-off item ran 270 tests with 2 failures, while most other items had not run. The newly added catch_all/nested-handler tests were not in that tree, and their invalid-fixture failures were corrected and pass locally; `r766` is the replacement checkpoint for commit `76b658e`. The older request also passed the AArch64 benchmark item. `npm run gate -- wait r717 --json /tmp/ctk-032-b-r717-resume.json` returned exit 1 because the checkpoint was superseded and had an incomplete failing ledger; no other gate request was inspected.

Updated `apps/wasm/README.md` to describe the current interpreter behavior accurately and state the native x64/AArch64 round-trip and RV32 gaps. No native lowering or official Wasm 3 exception spec corpus has been added in this continuation; the active code/test milestone remains interpreter dispatch. Checkpoint `r766` is running on tree `3d10ce725f6c41a3` / commit `76b658e`; ledger last showed 169 passed and 3141 pending, and `explain` showed the test demands waiting for reserved cores. This documentation correction does not alter test behavior.

At 6 minutes, `r766` remains at 611/3310 outcomes. `npm run gate -- explain r766` reports test and most x64 demands queued behind occupied executor capacity; `npm run gate -- hosts` reports both executors connected and active. I am keeping the code tree unchanged so the gate can continue. This is scheduler delay, not a test failure.

At 13 minutes, `npm run gate -- ledger r766` reported `734 passed ... 1 fail`; the failed demand is `test/apps/wasm @arm64`, with x64 still pending. The new focused interpreter tests pass locally, but the remote full suite has failed on AArch64. I will wait for the final request summary and inspect only r766's reported detail; the gate's previous interface exposed suite counts and remote log paths, not the test failure itself.

While looking for the gate's remote log retrieval interface, I ran `rg -n "ledger|wait|log" tools/gate/README.md tools/gate/cli.ts tools/gate/*.ts | head -n 100`; it reported `rg: tools/gate/cli.ts: No such file or directory (os error 2)` because the CLI entry point is under `tools/gate/bin/`. The corrected search and README review show the repository's available request commands (`ledger`, `wait`, `explain`, `hosts`); I have not found a remote-log download command. This is a documentation/path miss only.

The completed `r766` report provided request-owned log paths, so I read only those two logs with `ssh -o BatchMode=yes manuel@uu.local 'tail -n 100 ~/ctk-uu/gated/jobs/0cfb9f-j767/log'` and the corresponding `manuel@bling.local` path for job `j768`. Both architectures failed the same two tests: `test/rv32-legalize.test.ts` expected the RV32-supported op inventory to exclude the seven newly added interpreter-only `eh.*` ops, and `test/spec.test.ts`'s v2 `binary` script expected malformed tag import kinds to be rejected as `malformed import kind`, while the decoder accepted kind 4 then reached end-of-input. I fixed the RV32 inventory with an explicit comment that RV32 compilation defaults to Wasm 2 and does not lower these interpreter internals. The decoder now rejects tag imports/exports when exception handling is disabled, preserving Wasm 2's malformed import/export kind errors.

Verification: `npm run check && node --conditions=ctk-source --test test/decode.test.ts test/rv32-legalize.test.ts` passed (17 tests, fail 0); `node --conditions=ctk-source --test --test-name-pattern='spec v2 binary' test/spec.test.ts` passed (1 test, fail 0). These are focused local checks. I will commit the correction and request another checkpoint; r766 itself remains failed for its older tree.

Committed the two r766 fixes as `9ab1c11` (`Keep Wasm 2 tag imports and RV32 inventory strict`) and submitted the next required milestone with `npm run gate -- checkpoint --base 203187b76a1b`: request `r826`, tree `1aaff95a437c3236`, HEAD `9ab1c11`, 20 demands (3310 required items). This request is active; r766 completed with both architecture test failures described above, while the other 18 demands passed.

The diary-only commit attempt `git add ttmp/2026/12/08/CTK-032-B--wasm-exception-handling-implementation-b/log/01-diary.md && git diff --cached --check && git commit -m "Record corrected exception checkpoint request"` failed exactly with `fatal: Unable to create '/home/manuel/code/wesen/go-go-golems/compiler-toolkit/.git/worktrees/eh-b/index.lock': Read-only file system`; the appended entry is still present. I will retry using the authorized Git metadata write path.

Checkpoint `r826` completed successfully: `PASS checkpoint ctk-032/b (r826)` on tree `1aaff95a437c3236` after 20:51; 3308 items ran, 2 were already proven. Both Wasm app suites passed checks-off and checks-on (x64: 272/272 each, 2 skipped; AArch64: 274/274 each). All other demands passed: mid/backend/C/workbench/bench checks; v1/v2 native and checked spec suites on x64 and arm64; C/torture/libc corpora; benchmarks; Doom/Lua/SQLite/zstd. This confirms the fixes for the r766 regression and the interpreter exception tests on both architectures. Gate request made in this continuation: `r826` (r766 was also made in this continuation and failed before fixes).

The commit attempt for this passing-gate diary update failed exactly with `fatal: Unable to create '/home/manuel/code/wesen/go-go-golems/compiler-toolkit/.git/worktrees/eh-b/index.lock': Read-only file system`; the diary entry is saved and I will retry via the authorized Git metadata write path.

After `r826` passed, I added the i64/f32/f64 payload cases corresponding to the official WebAssembly exception suite's `throw-catch-param-*` vectors. Source reference: `WebAssembly/spec` `test/core/exceptions/try_table.wast`, commit `b07507e80210a8640b7655355714b8e931a0b807`; these focused TypeScript fixtures exercise the same observable payload preservation via the local Wasm module builder. `npm run check && node --conditions=ctk-source --test test/exception.test.ts` in `apps/wasm` passed (8 tests, fail 0). This adds focused coverage, not the full official exception suite or native EH support.

While locating the pinned source, `curl -fsSL https://api.github.com/repos/WebAssembly/spec/contents/test/core/exceptions?ref=main` failed with `zsh:1: no matches found: https://api.github.com/repos/WebAssembly/spec/contents/test/core/exceptions?ref=main`; quoting the URL fixed it. I then mistakenly used the file blob SHA as a commit in `https://raw.githubusercontent.com/WebAssembly/spec/a6183366ffcb5eeff725ca0e4cf1eeb6fa7164cb/test/core/exceptions/try_table.wast`, which returned `curl: (22) The requested URL returned error: 404`. `git ls-remote https://github.com/WebAssembly/spec.git refs/heads/main` supplied commit `b07507e80210a8640b7655355714b8e931a0b807`; fetching the WAST at that commit succeeded. Next: commit these vectors and request a checkpoint for the new exception test milestone.

The commit attempt for the focused payload coverage failed exactly with `fatal: Unable to create '/home/manuel/code/wesen/go-go-golems/compiler-toolkit/.git/worktrees/eh-b/index.lock': Read-only file system`; changes remain in the worktree, and I am retrying with the authorized Git metadata write path.

Committed the official-vector payload coverage as `f4ff1d1` (`Test Wasm exception payload types`) and submitted checkpoint `r859` with `npm run gate -- checkpoint --base 203187b76a1b`. It covers tree `727733944c32330d` / HEAD `f4ff1d1`, 20 demands (3310 required items). The request is active.

The diary commit attempt for request `r859` failed exactly with `fatal: Unable to create '/home/manuel/code/wesen/go-go-golems/compiler-toolkit/.git/worktrees/eh-b/index.lock': Read-only file system`; the entry is saved, and I will retry with the authorized metadata write path.

Revised the ticket's design note to match the implemented boundary: `WASM3` enables exception handling while `WASM2` remains unchanged; tag import/export feature gating is explicit; the interpreter's try_table, catch and cross-frame behavior is implemented; native lowering and round-trip remain unavailable. This fixes stale statements from the early design slice.

The design-note commit attempt `git add ttmp/.../design/01-module-and-decoder.md ... && git diff --cached --check && git commit -m "Refresh exception design note for current implementation"` failed exactly with `fatal: Unable to create '/home/manuel/code/wesen/go-go-golems/compiler-toolkit/.git/worktrees/eh-b/index.lock': Read-only file system`; the updates remain saved and I will retry through the authorized Git metadata path.

At five minutes, `r859` remains at 1415 outcomes. `npm run gate -- explain r859` shows the x64 Wasm suite and other long items waiting for executor capacity. The AArch64 app test has completed without a failure in the ledger; I am waiting on the x64 run.

Checkpoint `r859` passed on tree `727733944c32330d` after 13:03: 3310 required items, 1896 run, 0 shared, 1414 already proven. Both Wasm app suites passed checks-off and checks-on (x64 275 each, 2 skipped; arm64 277 each). Mid/backend/C/workbench/bench checks, v1/v2 native and checked spec suites on both architectures, C/torture/libc corpora, benchmarks and real-world workloads all passed. This qualifies the new official-vector payload tests and the earlier Wasm 2/RV32 fixes. Native EH lowering remains explicitly unsupported; the official exception test corpus is represented only by focused adapted payload vectors, not an imported/full corpus. Gate requests in this continuation now include r717 (superseded/fail), r766 (failed before fixes), r826 (pass), and r859 (pass).

The pass-record commit failed exactly with `fatal: Unable to create '/home/manuel/code/wesen/go-go-golems/compiler-toolkit/.git/worktrees/eh-b/index.lock': Read-only file system`; the update remains in the diary and I will retry via the authorized Git metadata write path.

Added `catch_all_ref` execution to the exception test, reusing the caught `WasmException` through `throw_ref` and asserting object identity. `npm run check && node --conditions=ctk-source --test test/exception.test.ts` in `apps/wasm` passed (8 tests, fail 0). This is another interpreter semantics milestone; I will commit it and submit a checkpoint.

The `catch_all_ref` test commit attempt failed exactly with `fatal: Unable to create '/home/manuel/code/wesen/go-go-golems/compiler-toolkit/.git/worktrees/eh-b/index.lock': Read-only file system`; the test and diary remain saved; retrying with authorized Git metadata writes.

Submitted checkpoint `r894` for commit `45ea027` with `npm run gate -- checkpoint --base 203187b76a1b`; its tree is `f8b80dbdb10210d1`, with 20 demands and 3310 required items. It is active.

The r894 diary commit failed exactly with `fatal: Unable to create '/home/manuel/code/wesen/go-go-golems/compiler-toolkit/.git/worktrees/eh-b/index.lock': Read-only file system`; the entry is saved and will be committed through authorized Git metadata access.

At nine minutes, `r894` still has 1415 outcomes; `npm run gate -- explain r894` shows the x64 Wasm suite queued for four cores. The request has no known failures, and the AArch64 suite already completed.

Checkpoint `r894` passed on tree `f8b80dbdb10210d1` after 13:17: 3310 required items, 1896 run, 0 shared, 1414 already proven. x64 Wasm tests passed checks-off/on (275 each, 2 skipped); AArch64 passed checks-off/on (277 each); every other required demand passed as in r859. This qualifies the added catch_all_ref/rethrow identity coverage. No optional legacy exception extension was started because native EH lowering and full official exception-suite integration remain incomplete.

The r894 pass-record commit failed exactly with `fatal: Unable to create '/home/manuel/code/wesen/go-go-golems/compiler-toolkit/.git/worktrees/eh-b/index.lock': Read-only file system`; the diary entry is saved, and I will retry with authorized metadata writes.

I re-read the assigned CTK-032 brief and landscape to confirm the remaining scope. Success item 1 explicitly requires pinned official `tag`, `throw`, `throw_ref` and `try_table` scripts to pass on the interpreter and native x64/AArch64. Item 2 is the current gate checks, now passing at r826/r859/r894. Item 1 remains incomplete: the official scripts are not fetched/pinned/integrated as a suite, and native x64/AArch64 exception execution and cross-frame unwind are not implemented (native compile rejects EH modules). I will not start the optional legacy stretch because items 1 and 2 are not both complete.

The commit attempt for this scope clarification failed exactly with `fatal: Unable to create '/home/manuel/code/wesen/go-go-golems/compiler-toolkit/.git/worktrees/eh-b/index.lock': Read-only file system`; the diary entry remains saved and will be committed through authorized Git metadata access.
