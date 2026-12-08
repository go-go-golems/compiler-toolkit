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

Implementation and conformance setup committed as 5dfdc85. `npm run gate -- status r418` reports `no x64 host has data:wasm-exceptions-4be0857b2e01-wasm-tools-1.264.0` and the equivalent for arm64. Existing regression jobs are still queued. The declared fetch needs a matching scheduler data capability.

The gate fetch was moved into the suite runner and the pin script remains a fingerprinted input. Resubmitted as r443. `npm run gate -- status r443` reported `spec/eh-interp @x64: fail: throw` and the same script failed on both x64 native modes. The converted fixture expects the required and actual operand stacks in two validation messages. Added those details specifically for throw; the rest of the validator's existing error format stays as before.

Source discovery used two stale paths. `rg -n 'export .*forward|export .*load' tools/gate/src/{remote,load}.ts tools/gate/config.ts` reported `rg: tools/gate/src/load.ts: No such file or directory (os error 2)`. `rg -n 'interface LedgerLine|interface JobResult|job.*log' tools/gate/src/{protocol,client}.ts tools/gate/types.ts` reported `rg: tools/gate/src/protocol.ts: No such file or directory (os error 2)`. The CLI imports point to the actual client and deployment modules.

r443 reached all EH jobs. Exact own-request evidence confirmed the two throw diagnostics were the only EH script failures. The package test reported `8 failed (258 passed, 2 skipped)` on x64. Its log shows `call_indirect has no attr 'eh' (attrs: sig, table, ty)` after feeding an instrumented module into the RV32 interpreter legalization and old binary cases expecting `illegal opcode` or `malformed import kind` for bytes that the newer format reserves for EH. The latter establishes the need to keep a historical WASM2 feature preset.

`ssh manuel@uu.local "rg -m 22 '^✖ |has no attr .eh.|select: .*exn' /home/manuel/ctk-uu/gated/jobs/0cfb9f-j447/log"` returned `bash: line 1: rg: command not found`. Reading only this job's log with awk instead.

Added explicit nullable exception-reference decoding and a dual-engine unit test for mixed vector/integer/float payloads, multi-value results, null traps, and repeated rethrow from a table. The decoder, validator, interpreter and native compiler now default to WASM3. Public WASM2 still rejects EH syntax for the historical suite. RV32 sampling paths translate without unwind polling and the RV32 legal IR excludes EH-specific operations, preserving the existing RV32 unit tests without implementing the proposal there.

Request r484 used the broad `--engines interp` on a checkpoint and selected unrelated long-running interpreter workloads. Cancelled it and registered a dedicated `eh-interp` selector, so checkpoints include exactly the interpreter work the brief requires.

## 5. Native and historical feature validation

Submitted scoped checkpoint r516 with `npm run gate -- checkpoint --base 203187b76a1b --engines eh-interp --detach`. Its 25 demands include the EH interpreter, native and native-checked suites, ordinary package suites, the historical native specs, benchmarks, C corpora, and the native real-world ladder. The initial decoder checkpoint r350 passed the historical native spec counts on both hosts, benchmark checksums, corpora minima, and real-world checksums. Its six package failures were on the earlier intermediate schema before native/module consumers were updated.

The mixed payload unit passed locally on x86-64 with checks off and on, and the Wasm workspace type-check passed. The pinned conformance suite and history keep exact message assertions. Legacy work was not attempted because the mandatory checkpoint was still in flight, and the brief places it after the final-form gates.

At 2026-12-08T00:38:43-05:00, `docmgr doc relate --doc "ttmp/2026/12/08/CTK-032-A--wasm-exception-handling-implementation-a/design-doc/01-exception-handling.md" --file-note "/home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/eh-a/apps/wasm/src/translate.ts:Builds exceptional control-flow edges and handler dispatch" --file-note "/home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/eh-a/apps/wasm/src/native/runtime.c:Owns native tag identity and pending exceptions" --file-note "/home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/eh-a/apps/wasm/test/exception.test.ts:Checks native and interpreter agreement" --file-note "/home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/eh-a/ttmp/2026/12/08/CTK-032-A--wasm-exception-handling-implementation-a/gate/91-eh-spec.ts:Registers the conformance suites"` failed with `Error: document has invalid frontmatter (fix before relating files): /home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/eh-a/ttmp/2026/12/08/CTK-032-A--wasm-exception-handling-implementation-a/design-doc/01-exception-handling.md: taxonomy: docmgr.frontmatter.parse/yaml_syntax: /home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/eh-a/ttmp/2026/12/08/CTK-032-A--wasm-exception-handling-implementation-a/design-doc/01-exception-handling.md frontmatter delimiters '---' not found`. Added standard ticket metadata before retrying.

Historical preset, RV32 regression fixes, and test coverage committed as f3eb051. Review found the normal Wasm CLI explicitly supplied the historical WASM2 preset. Switched it to the default WASM3 features, exposed tag signatures in decode output, and accepted null exnref arguments. The CLI smoke test `npm run -s wasm -w apps/wasm -- run /tmp/ctk032a-cli.wasm main` returned `42 (i32)`. The targeted EH test passed again (2 tests). Normal direct interpreter calls bypass the exception-catching wrapper when the call graph proves it unnecessary. At the last status check, r516 had executed zero items. Superseding it with a checkpoint that includes the CLI fix.

CLI entry-point fix committed as 93d3dd9. Final implementation checkpoint `npm run gate -- checkpoint --base 203187b76a1b --engines eh-interp --detach` submitted r554 on tree f2955344e8e270d2. r516 was cancelled as superseded. The gate listed all 13 itemized suites.

Early r554 records show all four fixture items passing on the interpreter, x86-64 native and native-checked, and AArch64 native and native-checked. Each engine/mode reports tag 4, throw 13, throw_ref 22, and try_table 62. The broader checkpoint remained active when these records became available.

## 6. Checkpoint verdict

`npm run gate -- wait r554 --json /tmp/ctk032a-r554.json` exited 0. It reported `PASS  checkpoint ctk-032/a (r554) on tree f2955344e8e270d2 after 14:30: 3330 items, 3330 run, 0 shared, 0 already proven`.

- EH passed 101 checks per run on the interpreter and in both native modes on x86-64 and AArch64. All package tests passed. apps/wasm passed 267 per checks mode on x86-64 and 269 on AArch64.
- Historical native and native-checked specs passed 18,830 v1 and 52,811 v2 checks in each architecture and mode.
- Benchmark checksums passed for all 13 variants on both architectures. C conformance counts were 219 c-testsuite, 1,518 torture, and 120 libc-test. Doom, Lua, SQLite and zstd met their existing native and reference counts.
- Gate request history: r350 was the decoder checkpoint before the shared schema was integrated. r418 could not schedule branch-local data. r443 found intermediate diagnostics and RV32 unit regressions. I cancelled r484 because it selected unrelated interpreter workloads and r516 before it ran because the CLI fix superseded it. r554 qualified implementation commit 93d3dd9. Only ticket notes differed when reading the verdict.

The agent checkpoint verifies benchmark checksums. There are no reserved-CPU timing or size measurements in this ticket. Legacy EH and its setjmp reference builds remain an optional extension. Native references exposed to Wasm survive for the process lifetime.

## 7. Continuation

> Your session ended before its time did. The implementation turn runs until 09:21 UTC, about 2 hours 56 minutes from now, so continue the work in this session.
>
> First, the items your own summary lists as not working or not done. Then the brief's remaining requirements (§1, items 1 and 2), sending a `checkpoint` at each milestone as the brief's §3 says. If items 1 and 2 are complete, go on to the optional stretch (§1, item 3).
>
> Use the gate as the brief says, and keep your diary and friction log as you go. Commit working states. When you finish, or when the time ends, end with the same kind of summary: what works, what does not, your last commit, and the gate requests you made in this continuation.

Resumed at 6307ddc. Checkpoint r554 established the scoped mandatory tests. Beginning with legacy EH, which was named first in the earlier summary and also unlocks the real-world stretch. The legacy addendum distinguishes an implicit delegate target from a rethrow's caught-exception operand. Implement both using the existing SSA exception edges.

Implemented legacy try, catch, catch_all, rethrow, and delegate using the [legacy execution rules](https://webassembly.github.io/exception-handling/legacy/exceptions/core/exec.html). Catch arms use the same pending object as try_table, with only rethrow-capable legacy scopes retaining a reference. File-global EH support stays inside the WASM3 decoding preset. The focused unit file passed all three tests, and the Wasm type-check passed. Submitting the legacy compiler milestone before changing the reference C build.

`npm run gate -- link ttmp/2026/12/08/CTK-032-A--wasm-exception-handling-implementation-a/gate` failed with `gate: .gate.d/91-eh-spec.local.ts exists already (gate unlink 91-eh-spec.local.ts first)`. Linked the new 92-legacy-reference.ts file by itself.

Legacy compiler commit d8c2f00 submitted as r591 via the scoped interpreter checkpoint. For clang's reference build, the pinned wasi-libc CMake declares a `sysroot-setjmp-static` target and installs `libsetjmp.a`. Added that target and linked the archive only in the clang reference path. Added xz and MicroPython native suites to the local checkpoint event while keeping the existing minima for the first measurement. The C workspace type-check passed.

Reference build milestone 2fd1569 submitted as r644. `npm run gate -- wait r591 --json /tmp/ctk032a-r591.json` exited 1 because its request was `superseded` after 12 items. r644 supersedes the compiler milestone and runs both new real-world suites.

Implemented bounded native reclamation at outermost host returns. The collector follows exception payloads, tables, globals, and element segments. It marks returned host references as roots and skips collection when raw C entry points or shared exception tables/globals can hold pointers outside the runtime. The new single-file stress case accumulates 300 dropped exception references, crosses the collection threshold, then rethrows an exception kept alive by another exception's payload in a table. The focused x64/interpreter tests and Wasm type-check passed.

Native reclamation commit 6f02b41. Added direct and indirect tail calls to restore the two canonical try_table cases. The interpreter consumes a frame-replacement request in its invocation loop. Native code uses ordinary epilogues to return a request to an array-entry trampoline, which installs the target body only after the previous native frame returns. Native targets remain eligible across modules and stack argument widths. Tail-calling functions are kept out of the inliner. The targeted unit tests pass, including 20,000 direct and indirect tail calls carrying stack arguments and mixed results, and an exception that bypasses the eliminated frame's handler. The pinned fixture cache key is bumped so no host reuses the old filtered try_table data.

Tail-call and lifetime milestone 4ccd46e is running as r689 under the separate task label ctk-032/a-tail-calls, leaving r644's reference build verdict in flight. Added function-reference refinements and recursive function-group identities for the remaining canonical exception fixtures. Validation compares nullability and declared subtype ancestry within a module. For links, a canonical key closes a recursive group over its dependency groups, so two positions in one group are distinct even when their erased signatures are the same. Compiled SSA uses the existing pointer representations, while native metadata retains closed identities. The focused tests pass, including a typed-reference payload and a negative nullability test. The ticket's pinned fetch now converts all four canonical WAST inputs byte-for-byte, with 12 tag, 13 throw, 22 throw_ref, and 72 try_table checks expected per engine.

Commit c715504 submitted as full-spec checkpoint r738. Supplemental legacy fixture discovery initially used `curl -fsSL https://raw.githubusercontent.com/WebAssembly/spec/4be0857b2e017869ed4c1e7e834a08bdada5caf8/test/legacy/exceptions/$name.wast -o /tmp/ctk032a-legacy-wast/legacy_$name.wast`; all four attempts returned `curl: (22) The requested URL returned error: 404`. The API shows the additional core directory.

Pinned legacy WAST downloaded successfully from test/legacy/exceptions/core. The command `/tmp/ctk032a-wasm-tools/wasm-tools json-from-wast /tmp/ctk032a-legacy-wast/legacy_$name.wast --wasm-dir /tmp/ctk032a-legacy-bin -o /tmp/ctk032a-legacy-bin/legacy_$name.json` rejected each old folded `(do ...)` with `error: unknown operator or unexpected token`. The final-form four scripts are unaffected. Checking WABT for legacy fixture conversion.

r644's xz and MicroPython reference items reached instantiation but failed with `engine error: ctkc-wasi: unknown import env.saveSetjmp`. xz retained 20 native and 4 reference checks. MicroPython retained 387 native and 2 reference checks. The wasi-sdk-34 archive exports the newer helper entry points; the reference clang is version 18. Inspecting its object output before deciding how to supply its ABI.

### 06:50 UTC — clang 18 setjmp tables

`llvm-nm-18 -u /tmp/ctk032a-sjlj.o /tmp/ctk032a-sjlj-eh.o` confirmed that both ordinary Wasm SjLj and `-fwasm-exceptions` generated references to `saveSetjmp`, `testSetjmp` and `getTempRet0`. The pinned wasi-libc uses the newer `__wasm_setjmp` table ABI and supplies the `__wasm_longjmp` throw needed by both. I added the table helpers to clang's lazily linked reference objects and included their source in the reference cache key. The initial allocation and sentinel layout come from the LLVM 18 lowering. Each function activation owns its own table, and the helpers attach a unique cookie to the jump buffer so a catch can decide whether to resume or propagate. The older clang ABI is needed by the brief's stretch. [LLVM 18 lowering](https://github.com/llvm/llvm-project/blob/llvmorg-18.1.8/llvm/lib/Target/WebAssembly/WebAssemblyLowerEmscriptenEHSjLj.cpp)

Commit 309b0ca includes the clang reference runtime and 95 checks in four official legacy scripts. WABT 1.0.38's pinned WASI build converted all four legacy WAST files during a parser-only probe. The ticket's gate still uses wasm-tools for the final form. `npm run gate -- checkpoint --base 203187b76a1b --engines eh-interp --task ctk-032/a-legacy-spec --detach` submitted r771 on tree 1ec8016bed6a735f with 27 demands and all 15 itemized suites listed.

### 06:54 UTC — native imports and tail-call adapters

Review found that the WASI host and external C embedders may fill `ctkw_func.code` and leave `array` empty. A tail call can reach one of those via a direct import or a table, so the trampoline now uses an adapter with the static Wasm signature if the target lacks its own array entry. Both adapters execute after the caller has exited. The AArch64 array entry also handles wide stack offsets with register addressing. Native exception collection now defers if a C import can save an exception reference passed as an argument. The WASI host reports uncaught exceptions distinctly.

`npm run check -w apps/wasm && node --conditions=ctk-source --test apps/wasm/test/exception.test.ts` passed. The new linked C-host test verifies register argument and result exchange with an imported function that supplies only a normal call entry. Both tail opcodes return 42. An earlier `rg -n 'refFlags|reference' apps/c/src/realworld* apps/c/realworld/*.ts` failed with `zsh:3: no matches found: apps/c/src/realworld*`; the harness lives in apps/c/realworld.

r771 AArch64 native passed all eight fixture files, including the 95 legacy assertions. Other engines and the regression suites were still in progress.

Host tail adapters and the collection guard are in 66c8935. The `npm run gate -- wait r644 --json /tmp/ctk032a-r644.json` CLI reported FAIL with `spec/eh-checked/legacy_try_delegate on bling: no record (expected at least 26 passed)` and similar failures because it loads the current worktree expectations. r644 predates the legacy fixture registration and the unfiltered final suite. Its records show the original EH assertions passed. I will use own request records and submission-era expectations when reading old requests.

Own request records for r738 now show all 119 final-form assertions passing in all five requested configurations. r771 shows all 214 assertions passing on the interpreter and in the two AArch64 modes. Its x86-64 legacy spec and real-world jobs are pending. The Node WASI import now runs lazily. `npm run gate -- plan checkpoint --base 203187b76a1b --engines eh-interp` listed 27 demands without emitting the warning.

Ticket config and notes committed as 6258965. `npm run gate -- checkpoint --base 203187b76a1b --engines eh-interp --task ctk-032/a-native-import-tail --detach` submitted r799 on tree e977cd5966e32d30. This checkpoint includes the linked host-tail regression in both architectures' Wasm tests.

`TK_CHECKS=1 node --conditions=ctk-source --test apps/wasm/test/exception.test.ts` passed all six focused tests as well. r771's x86-64 native fixture run also passed all eight scripts. Reviewing the MicroPython reference path while the project jobs build. If its runtime exposes collection gaps, the leanest approach for this EH stretch is the port's existing no-automatic-collection mode with real setjmp. The alternative is to reuse `keepGcRoots` after translating clang's module, with an explicit shadow stack pointer, named collector and exceptional exits that restore the added frame. The extra instrumentation is worthwhile only if the result requires root-sensitive cases.

`rg -n -C3 'nativeModule' apps/c/realworld/{engines,realworld}.ts` reported `rg: apps/c/realworld/engines.ts: No such file or directory (os error 2)`; `nativeModule` is in run.ts. `rg -n 'reference|nothrow' apps/c/realworld/micropython/report.md apps/c/realworld/lua/README.md apps/c/realworld/xz/README.md` reported `No such file or directory (os error 2)` for all three paths. The current user-facing counts and descriptions are in apps/c/docs/testing.md and the project manifests.

At 07:01 UTC, the first patch for MicroPython reference root stores failed with `apply_patch verification failed: Failed to find expected lines in .../apps/c/realworld/build.ts`. Retrying with narrower context. The focused experiment uses the existing `keepGcRoots` pass on the translated reference only when its project opts into the shared flag. The clang linker exports the shadow stack pointer for the pass to find. Native root stores are useful here because otherwise MicroPython's collector cannot safely observe values in clang's Wasm locals even when EH works.

The C type-check passed. The first `node --conditions=ctk-source --test --test-name-pattern='native reference compilation' apps/c/test/gcroots.test.ts` failed with `ENOENT: no such file or directory, mkdir '/home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/_third_party/ctk-c-libc-4120e88c3bc9a828f17c.tmp-394/include'`. Pointing the child at a private /tmp directory for its libc cache.

`CTK_THIRD_PARTY=/tmp/ctk032a-third-party node --conditions=ctk-source --test --test-name-pattern='native reference compilation' apps/c/test/gcroots.test.ts` then failed with `no wasi-libc-wasi-sdk-34 in /tmp/ctk032a-third-party/wasi-libc-wasi-sdk-34: run \`npm run libc:fetch -w apps/c\` (or set CTK_WASI_LIBC_DIR)`. The worktree has no shipped copy. Fetching the existing pinned input into the private cache only.

The pinned fetch verified the libc archive SHA-256 and extracted 5,491 files. The focused post-Wasm root-store regression passed with TK_CHECKS off and on, and the C type-check passed. It feeds the existing conservative-collector fixture into the real-world native reference path as Wasm with an exported shadow stack pointer and recovers the expected `roots kept` output. The actual clang-built MicroPython suites remain the integration check for unwinding and collection together.

The reference root instrumentation and its focused regression are in 7cf5441. `npm run gate -- checkpoint --base 203187b76a1b --engines eh-interp --task ctk-032/a-reference-roots --detach` submitted r845 on tree e9de7144648750f8, with 27 demands and all 15 itemized suites listed.

At 07:07 UTC, cancelled my earlier r689 with `npm run gate -- cancel r689` after all five of its EH engines/modes passed. r738 covers the complete final spec on the next commit and r845 covers the current branch, so the remaining r689 jobs duplicate newer checkpoints. r845's AArch64 Wasm package and both AArch64 EH suites passed. Its interpreter and x86-64 native EH suites have also passed.

Verified the portability decision during review. `/tmp/ctk032a-wabt-native/bin/wast2json --version` printed `1.0.39` locally. `readelf --version-info /tmp/ctk032a-wabt-native/bin/wast2json | rg 'GLIBC_2\.3[678]'` reported `Name: GLIBC_2.38  Flags: none  Version: 17`. The repository identifies uu as Ubuntu 22.04, so the Linux asset's dependency makes it unsuitable there. The selected WASI asset removes that dependency.

At 07:12 UTC, cancelled my r799 after the AArch64 package test and four of its five EH configurations passed. `npm run gate -- explain r845` showed that the pending x86-64 checked EH and Wasm package jobs are already shared with r845, so the current checkpoint retains them. The older reference jobs omit the GC-root change and overlap with r771's baseline.

A bare clang 18 unit exercises six setjmp registrations in one activation, a nested catch that must rethrow, and longjmp's zero-to-one rule. Compiled the branch's helper and the pinned wasi-libc longjmp implementation as separate Wasm objects. The first `clang-18 --target=wasm32-wasip1 -ffreestanding -O2 -c /tmp/ctk032a-third-party/wasi-libc-wasi-sdk-34/libc-top-half/musl/src/setjmp/wasm32/rt.c -o /tmp/ctk032a-sjlj-unit/longjmp.o` failed with `error: '__builtin_wasm_throw' needs target feature exception-handling`. Retried that object with `-mexception-handling`, mirroring the wasi-libc build target.

The retry with `-mexception-handling` alone emitted `fatal error: error in backend: undefined tag symbol cannot be weak`. The pinned libc-top-half CMake actually supplies `-mllvm -wasm-enable-sjlj` for the setjmp-static target. Reusing those precise flags in the standalone unit.

With the CMake flags, the object linked and the module had no imports. The first assertion in `node --conditions=ctk-source --input-type=module` expected `inst.invoke('run', [0])` to return `[1]` and got `AssertionError [ERR_ASSERTION]` with actual `[7]`. The assertion overlooked the test's volatile loop index, which has reached six at longjmp and keeps that value after it. The corrected expected results are seven and 43.

The corrected standalone unit passed on the interpreter and the x86-64 native engine. It used the branch's actual helper, the pinned `rt.c` compiled with clang 18's CMake flags, and rust-lld's same lazy object arguments as the reference build. The result verifies that the explicit env imports resolve to the supplied helper, capacity grows past four entries, a catch in an intervening frame rethrows, and a zero longjmp value is delivered as one. The unit supplied only its own allocator to avoid a complete reference libc build outside the gate.

### 07:29 UTC — complete mandatory checkpoint

r738 finished all 4,152 items across 27 demands. The normal wait command still judges archived results against the current branch's additional legacy minima and reports `no record (expected at least 16 passed)` for the first legacy fixture in each engine. I queried only r644 and r738's own historical item records and applied the gate's `judgeRequest` function with each request's four submission-era EH expectations, obtained with `git show 2fd1569:ttmp/2026/12/08/CTK-032-A--wasm-exception-handling-implementation-a/gate/91-eh-spec.ts` and the same path at c715504. The program printed `r644 PASS 27 demands 4152 items` and `r738 PASS 27 demands 4152 items`.

For r738, all 119 final-form assertions passed per engine/mode. Every existing suite met its previous counts. The historical Wasm suites kept 18,830 and 52,811 passes in both native modes on both hosts. C conformance kept 219 c-testsuite, 1,518 torture and 120 libc-test passes, and all 13 benchmark variants kept their checksums across both hosts. Lua, xz and MicroPython met the pre-stretch reference minima. r771 and r845 are still running the extended requirements with clang's table helpers.

### 07:34 UTC — first MicroPython reference results

r771 resolved the clang 18 table helpers and ran the real-setjmp MicroPython build. The default build passed 195 of 198 reference items. The existing two VFS working-directory cases still differ, and `micropython/ref/micropython/extmod_re_stack_overflow` reported `trap: wasm trap: call stack exhausted`. The uninstrumented GC-stress variant failed all 191 of its reference items. Its hello item reported `wrong output: stdout lacks "hello 1267650600228229401496703205376 [0, 1, 4, 9, 16] {'a': 1.5} 3.142" (exit 1)`. The no-throw timing variant retained both passes. This confirms why r845 needs native reference root stores for the stress variant.

r771's xz suite finished with all 20 native and all 20 clang reference items passing, including the 16 new tuktest reference runs. The new helper therefore covers the actual pinned libc and rust-lld reference link, beyond the standalone unit.

At 07:38 UTC, r771's Lua suite passed all 35 clang references, including 30 real-setjmp Lua and Lua-T runs, and kept all eight native passes. r771 and r845 now both have all 214 final and legacy assertions passing in each of the five engine/mode configurations. Set ticket-local reference minima at the counts observed with the table ABI alone (Lua 35, xz 20, MicroPython 197). The documentation now describes the regular reference programs and the separate no-throw timing builds. r845 will establish the additional MicroPython stress count with root stores.

The documentation and minimum updates are in be57238. `npm run gate -- checkpoint --base 203187b76a1b --engines eh-interp --task ctk-032/a-final --detach` submitted r865 on tree 80936c257ecaf24f with 28 demands and all 15 itemized suites listed. The local gate expectation change also selects the gate's own tests.

`npm run gate -- wait r771 --json /tmp/ctk032a-r771.json` returned PASS after 49:32 with all 4,172 items run. This is the first checkpoint with all eight EH scripts and the clang 18 table helper. It kept the previous package, corpus, historical spec, and benchmark counts. The newer r845 and r865 checkpoints include GC-root stores for clang-built MicroPython.

The scratch LLVM linkage also accepted `--export=__stack_pointer`, and the real-world `nativeModule(..., ['jump'])` successfully inserted roots and linked the SjLj unit. A first raw `ctkw-host` protocol probe sent `load 1 ...` followed by two invokes and printed `error unknown command load` and two `error no exported function` messages. Checking the host protocol and rerunning that one linked module.

The corrected `instantiate 1 /tmp/ctk032a-sjlj-unit/with-roots.so` followed by the two `invoke` commands returned `ok`, `ok 7`, and `ok 2b`. The clang linker export and the reference runner's root instrumentation coexist with legacy unwinding in the unit.
A direct stats read from `keepGcRoots` on that same linked input confirmed `{ calls: 2, stores: 11, functions: 2, maxBytes: 24 }`.

### 07:48 UTC — real-setjmp MicroPython with GC roots

r845 passed 386 of 391 clang reference items: 196 default, 188 GC-stress, and 2 no-throw. The stack-overflow oracle that failed in the uninstrumented default build now passes. The reference retains the four VFS path mismatches also present in the ctk-c build. Its only additional failing item is `micropython/ref/micropython-gcstress/extmod_vfs_fat_finaliser`, which reports `wrong output: stdout differs from tests/extmod/vfs_fat_finaliser.py.exp, line 2: got "", expected "x0"`. The regular reference build passes that case. Checking the pinned upstream test to characterize the remaining difference without loosening the oracle.

The upstream FAT finalizer test creates files without closing them, forces collection, and reads four back to check that the finalizers flushed them. Its setup attempts to avoid stale C-stack values, and deliberately omits the last file because conservative stack scanning can retain it. The clang stress case's missing first file contents are consistent with retention under a different allocation schedule. The current evidence establishes the output difference but does not isolate the retained value. Kept the oracle and raised the reference minimum from 197 to the 386 observed with root stores. [MicroPython v1.29.0 test](https://github.com/micropython/micropython/blob/v1.29.0/tests/extmod/vfs_fat_finaliser.py)

Commit ced78dc sets the observed reference floor. `npm run gate -- checkpoint --base 203187b76a1b --engines eh-interp --task ctk-032/a-final-counts --detach` submitted r900 on tree 74b52206bf64f38b. The only production-code changes since r845 are comment corrections in the shared timing fixtures. The new gate also carries the new exact reference count requirements.

r845 finished with PASS after 47:59 (4,172 items, 3,124 run, 571 shared, 477 already proven). `npm run gate -- wait r845 --json /tmp/ctk032a-r845-strict.json` repeated that PASS against the updated reference floors of Lua 35, xz 20 and MicroPython 386. The C workspace passed 222 tests per mode with one skip. All historical specs, compiler corpora, benchmark checksums and the 214 EH assertions per configuration kept their counts. r900 remains in flight on the stricter final checkout.

At 07:54 UTC, cancelled my r865 with `npm run gate -- cancel r865` because r900 covers the same compiler code, corrected documentation and the higher MicroPython reference minimum. The remaining r865 jobs would duplicate the stricter final checkpoint.

The official MicroPython 1.29.0 archive subsequently matched the manifest SHA-256. The extracted FAT test and its .exp confirm the same fixture as the tagged source and the expected lines `MemoryError`, `x0`, `x1`, `x2`, `x3`.

At 08:03 UTC, r900 repeated the 386 of 391 MicroPython clang reference passes and all 20 xz references. The same five MicroPython reference differences recurred. r900 also passed the gate package's 148 tests, selected because the ticket's expectations changed.

## 8. Final verdict

`npm run gate -- wait r900 --json /tmp/ctk032a-r900.json` returned `PASS  checkpoint ctk-032/a-final-counts (r900) on tree 74b52206bf64f38b after 17:37: 4173 items, 4173 run, 0 shared, 0 already proven`. The tested commit is ced78dc. All 28 demands met their minima.

- All 119 final assertions and 95 legacy assertions passed on the interpreter and in both native modes on x86-64 and AArch64.
- Historical specs kept 18,830 v1 and 52,811 v2 checks in each native configuration. All 13 benchmark variants passed their checksum checks on both architectures. The C conformance suites kept 219 c-testsuite, 1,518 torture and 120 libc-test passes.
- Wasm package tests passed 271 per mode on x86-64 and 273 on AArch64. The C package passed 222 per mode. The gate package passed 148.
- Lua passed all 35 clang reference checks. xz passed all 20. MicroPython passed 386 of 391 reference checks. The remaining reference differences were four known WASI working-directory cases and one FAT finalizer case specific to the clang GC-stress variant.
- Native exception reference collection runs at an outermost host-call return. Live host handles and unmanaged C escapes may retain references for the process lifetime. Reserved-core timings were outside the continuation's correctness runs.

Continuation requests r644 and r738 passed when judged against their submission-era expectations. r771, r845 and r900 printed PASS directly. r591 was superseded by r644. I cancelled r689, r799 and r865 after later requests covered their pending work. Every request used base 203187b76a1b.
