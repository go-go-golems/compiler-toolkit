---
Title: 'Diary: backend package'
Ticket: CTK-021
Status: active
Topics:
    - compilers
    - architecture
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-07T09:44:44.077343476-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: backend package

## Step 1: The brief, the boundary, and the decisions before moving files

CTK-021 moves the backends of mid out of `apps/wasm/src/backend/` into a workspace package, `packages/backend`
(`@go-go-golems/ctk-backend`, private), before CTK-015's phase 4c (the vectorizer, RV32 register allocation) starts
editing those files. The worktree is `compiler-toolkit-wt/backend-pkg`, branch `ctk-021/backend-package` from
`ctk-015/p4b-backend` at 8bd378d (PR #18's head, not merged yet). I read AGENTS.md (Gates, How much to run,
Refactors), CTK-015's design (§ "The backends' home" already names the package and says why: apps/c calls the
backends directly) and its tasks (phase 4b's line: "backends to packages/backend not done"), then mapped every import
that crosses the planned boundary before moving anything. The decisions are in the design doc
(design-doc/01-packages-backend-boundary-public-api-importers.md).

### Prompt Context
**User prompt (verbatim):** "what about … moving the backends to packages/backend" — then, after the coordinator
recommended doing it first as a short refactor before phase 4c: "ok … yes". (Relayed by the coordinating agent; the
ellipses are in the relay.)
**Assistant interpretation:** Move `apps/wasm/src/backend/{x64,a64,rv32,common,abi.ts,compile.ts}` (and, my call,
`wasm/`) into `packages/backend` with `git mv`, update every importer directly (no shims), set the package up like
packages/mid, move the backend's own tests with it, register it in tools/gate/suites.ts, and keep the generated code
unchanged. Gates: native only; package and apps/wasm tests while working, `npm run gate -- affected --base 8bd378d`,
one `npm run gate -- full` at the end. Commit, don't push.
**Inferred user intent:** A clean home for the backends that apps/c and later front ends use directly, settled before
phase 4c's agents touch the same files, at the cost of one short, behaviour-preserving refactor.

### What I did
- `npm ci` in the worktree (it had no node_modules), then a baseline of apps/wasm's tests on the laptop at
  `--test-concurrency=4`: checks off `tests 267, pass 267, fail 0`; checks on `tests 267, pass 267, fail 0`
  (/tmp/ctk021/base-wasm-{off,on}.txt). (The gate's minimum for apps/wasm is 260 on x86-64 and 262 on AArch64; the
  laptop runs a few more because it has the AArch64 cross-assembler.)
- Listed what `apps/wasm/src/backend` imports from outside itself, and who imports it (grep of `from '…'` in every
  workspace, tools included).
- `docmgr ticket create --ticket CTK-021 …`, the design doc and this diary.

### Why
- The cut has to follow a dependency rule, not a directory listing: the package may depend on the toolkit, mid and
  packages/rv32, never on apps/. The import map showed three places where `backend/` reaches into the Wasm front end.

### What worked
- The import map was small: only `compile.ts`, `rv32/compile.ts`, `rv32/select.ts` and `wasm/pipeline.ts` reach
  outside `backend/` (to `binary.ts`, `validate.ts`, `translate.ts`, `encode.ts`, and `src/rv32/{ir,legalize,prepare}.ts`).

### What didn't work
- My first baseline command ended with `tail -9 file1 file2`, which this `tail` rejects: `tail: option used in invalid
  context -- 9` (exit 1). The test runs themselves had finished; I read the summaries with `tail -n 9` per file.

### What I learned
- `compileWasm`, `compileRv32Image` and `roundTrip` are front end + backend compositions (decode, validate, translate,
  then `compileMid` / `compileRv32Mid` / `emitModule`+`encode`). They stay in apps/wasm; only the mid entry points move.
- The RV32 legalization (`apps/wasm/src/rv32/`, outside `backend/`) is part of the RV32 backend: `select.ts` selects
  from its `wasm-rv32` IR and `compile.ts` calls `legalize`/`prepareRv32`. It must move too, as `rv32/legal/`.
- `rv32/ir.ts`'s `call` and `call_indirect` evals call into apps/wasm's interpreter runtime (`FuncInst`, `invoke`,
  `instanceof FuncInst`). That is the one place where moving needs more than new import paths.
- Almost all of apps/wasm's tests build Wasm binaries (test/asm.ts) and use the interpreter as the oracle, so they test
  front end and backend together and stay. Only rv32-riscv.test.ts (6) and a64.test.ts's four immediate tests need
  no front end.

### What was tricky to build
- N/A (no code yet).

### What warrants a second pair of eyes
- The wasm/ decision and the three entry points (design doc, "The public API").

### What should be done in the future
- N/A here; see later steps.

### Code review instructions
- Read the design doc first.

### Technical details
- Outward imports of `apps/wasm/src/backend` at 8bd378d: compile.ts → binary/validate/translate; rv32/compile.ts →
  binary/validate/translate, rv32/legalize, rv32/prepare; rv32/select.ts → rv32/ir; wasm/pipeline.ts →
  binary/validate/translate/encode.

## Step 2: The move, the two cuts, and identical output

I moved the files with `git mv`, cut the three Wasm-binary entry points out of the backend, decoupled the legalized
IR's call evals from the interpreter, set the package up like packages/mid and updated every importer directly. Both
workspaces' tests pass in both modes, every affected workspace type-checks, and the backends' output on 4074 spec
modules is byte-identical to 8bd378d's on all six targets. Commit c80d52f.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Do the move with no behaviour change and no shims.
**Inferred user intent:** see Step 1.
**Commit (code):** c80d52f — "CTK-021: the backends of mid move to packages/backend (@go-go-golems/ctk-backend)"

### What I did
- `git mv apps/wasm/src/backend/{abi.ts,compile.ts,common,x64,a64,rv32,wasm} packages/backend/src/`;
  `apps/wasm/src/rv32/{boundary,f64,fixups,helpers,hoist,i64,ir,legalize,prepare,riscv,split,v128}.ts` →
  `packages/backend/src/rv32/legal/`; `apps/wasm/src/encode.ts` → `src/wasm/encode.ts`; `apps/wasm/tools/rv32-helpers.ts`
  → `packages/backend/tools/` (now `npm run helpers`); `apps/wasm/test/rv32-riscv.test.ts` → `packages/backend/test/`;
  a64.test.ts's four immediate tests → `packages/backend/test/a64-imm.test.ts`.
- Backend side: `compile.ts` keeps `compileMid` only, `rv32/compile.ts` `compileRv32Mid` only, `wasm/pipeline.ts` loses
  `roundTrip`; their two identical stopwatches became `common/stopwatch.ts`. Entry points `src/index.ts`,
  `src/rv32/index.ts`, `src/wasm/index.ts`; package.json exports ".", "./rv32", "./wasm" under `ctk-source` and default.
- `legal/ir.ts`: `call`/`call_indirect` evals call `ctx.ir`'s `LegalRunner.call(ctx, func, args)` /
  `callIndirect(ctx, table, sig, k, args)`; the old bodies (`callLegal`, the table checks and trap messages) are now
  in apps/wasm's `rv32/engine.ts`, `LegalModule implements LegalRunner`. `ctx` is typed `LegalContext` (mid's
  `MidRuntime` with typed globals) instead of the interpreter's `Instance`.
- apps/wasm: new `src/compile.ts` (`compileWasm`, `roundTrip`) and `src/rv32/compile.ts` (`compileRv32Image`), the code
  as it was; `index-rv32.ts` and the `./rv32` export deleted; `index.ts` re-exports only the front end, the runtime,
  `compileWasm` and `roundTrip`; spec engines, cli, native/build.ts, p4/host/p4.ts's dynamic import, the tests and
  comments updated; the `@go-go-golems/rv32` dependency dropped (only index-rv32.ts used it), ctk-backend added.
- apps/c: `compileMid`, `compileRv32Mid`/`EmuRuntime`, `emitModule`/`encode` from ctk-backend; `CycleModel`/`P4_V1`
  from `@go-go-golems/rv32` directly (they were re-exported by index-rv32.ts); comments say "ctk-backend's" instead of
  "apps/wasm's" where they meant the backends. tools/bench/kernels.ts likewise; both package.json files gained
  `@go-go-golems/ctk-backend`.
- tools/gate/suites.ts: `packages/backend` at 10/10; apps/wasm 250/252 (was 260/262). Its own test that checks suite
  workspaces against a fixed list got `packages/backend` in that list.
- README rows (root, apps/wasm's pieces table, apps/c's), `npm install` (lockfile: the new workspace and the deps).
- Diagnostic (not a gate): scripts/01-output-hashes.ts hashes x64, x64-checked, a64, a64-checked, rv32 and round-trip
  output per module, loading either layout; run on a detached worktree of 8bd378d (`git worktree add --detach
  /tmp/ctk021/base 8bd378d`, `npm ci`) and on this tree, over all of v1's modules and every third of v2's (4074).

### Why
- The dependency rule (package → toolkit, mid, rv32; never apps/) forced the two cuts: the Wasm-binary entry points
  stay with the front end, and the call evals' interpreter-specific half moves to the engine that owns the
  interpreter.

### What worked
- `npm run check` clean in packages/backend (both tsconfigs), apps/wasm, apps/c, tools/bench, and apps/wasm's p4 and
  bench tsconfigs.
- Laptop tests, `--test-concurrency=4`: packages/backend `tests 10, pass 10, fail 0` with checks off and on; apps/wasm
  `tests 257, pass 257, fail 0` with checks off and on (267 before, minus the 10 that moved). tools/gate `npm test`
  `tests 32, pass 32, fail 0` after the fix below.
- Hashes: `cmp hash-base.txt hash-new.txt` → identical, 24444 lines each (4074 modules × 6 targets; 15648 of them are
  the same refusal messages, the spec's invalid and malformed modules).
- `git show --stat -M` shows the moves as renames, so `git log --follow` keeps the history.

### What didn't work
- Pre-creating `packages/backend/src/rv32/legal` before `git mv apps/wasm/src/backend/rv32 packages/backend/src/rv32`
  moved the directory *into* it (`src/rv32/rv32/`); fixed with `git mv` of each file one level up.
- `tsc -p tsconfig.src.json` (src without host types) failed on host APIs the backends always used:
  `src/common/stopwatch.ts(4,35): error TS2304: Cannot find name 'performance'.`,
  `src/wasm/encode.ts(57,19): error TS2304: Cannot find name 'TextEncoder'.`,
  `src/x64/module.ts(315,19): error TS2304: Cannot find name 'TextEncoder'.` Not a regression (apps/wasm never had a
  src-only check). I declared exactly these two in `packages/backend/host.d.ts`, included only by tsconfig.src.json,
  with where they are used, rather than change code in a move.
- tools/gate's own test failed after registering the suite: `AssertionError [ERR_ASSERTION]: test/packages/backend:
  packages/backend` (test/select.test.ts:151, suite workspaces checked against a fixed list); added the workspace to
  that list.
- In zsh, `sed … $files` with a multi-line variable passed one argument (`sed: can't read src/native.ts
  corpus/corpus.ts …`); redone with `xargs`. And `tail -3 file1 file2` again (`tail: option used in invalid context
  -- 3`) at the end of the hash command; the comparison before it had run (`diff-exit=0`).

### What I learned
- apps/wasm's tests are nearly all front end + backend + interpreter oracle; a package-local test suite for the
  backends would need mid built directly (left for later, design doc).
- Changing the root lockfile makes `gate affected` select everything (README: "the root package.json or lockfile …
  reaches everything"): `--dry-run` showed the same 39 native suites for `affected --base 8bd378d` and `full`.

### What was tricky to build
- The legalized IR's calls: the eval must keep pairs inside one instance and convert at the boundary, which needs
  `FuncInst` identity and `invoke` from the interpreter. Making the runner (`ctx.ir`, already the LegalModule) answer
  the call keeps the IR free of the runtime and the code byte-for-byte the same, only in another file. Only the
  interpreter runs these evals (`spec --rv32`, rv32-legalize/simd tests); code generation never calls them.

### What warrants a second pair of eyes
- `packages/backend/src/rv32/legal/ir.ts` and `apps/wasm/src/rv32/engine.ts` (the call split).
- The public API lists in the three index files: the rv32 entry exports the legalization's case tables for apps/wasm's
  tests; acceptable, or should those tests move once they can build mid directly?

### What should be done in the future
- runtime.c/host.c (the native runtime ABI's C side) could follow into the package with native/build.ts's node half.
- TextEncoder → packages/rv32's `utf8` if x64 or the Wasm emitter ever has to run under QuickJS.

### Code review instructions
- Start with the design doc, then `packages/backend/src/{index.ts,rv32/index.ts,wasm/index.ts}`, `apps/wasm/src/compile.ts`,
  `apps/wasm/src/rv32/{compile.ts,engine.ts}`, `packages/backend/src/rv32/legal/ir.ts`.
- `git show -M --stat c80d52f`; `npm test -w packages/backend`; `npm test -w apps/wasm`;
  `node --conditions=ctk-source --stack-size=4000 ttmp/2026/12/07/CTK-021*/scripts/01-output-hashes.ts TREE MODULE.wasm…`.

### Technical details
- Hash run: `node --conditions=ctk-source --stack-size=4000 scripts/01-output-hashes.ts {/tmp/ctk021/base,$PWD}
  $(cat /tmp/ctk021/modules.txt)` where modules.txt is `ls $SPEC/v1/*.wasm; ls $SPEC/v2/*.wasm | awk 'NR%3==0'`.

## Step 3: One full gate on uu and bling: PASS

`gate affected --base 8bd378d` and `gate full` select the same 39 native suites here (the lockfile changed, which
reaches everything: `changed: 132 files (outside the workspaces: package-lock.json: everything)`), so I ran the full
gate once on the code-final tree instead of running the same suites twice. It passed. Everything committed after it
is ticket documentation (ttmp/ diaries and designs, which reach no workspace).

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Gate the move: affected, then one full run on the final tree, native only.
**Inferred user intent:** Proof that the move changed nothing a gate sees.

### Evidence and commits
- `npm run gate -- full --md /tmp/ctk021/gate-full.md` on c80d52f (tree 76a13faefabb):
  `gate full: PASS: 39 jobs on uu, bling, 92 records, 434171 passed, 9316 skipped; 9 min 52 s; tree 76a13faefabb (HEAD c80d52f)`;
  run `backend-pkg-20261207-145734-429a`. The Markdown table is `various/gate-full-c80d52f.md`.
- Per workspace: packages/backend 10/10 (new); apps/wasm 255/255 on uu (2 skipped) and 257/257 on bling (minimum now
  250/252); apps/c 199/199 (1 skipped); tools/bench 4; tools/gate 31 (1 skipped); toolkit 36/36, mid 55/55, rv32 43,
  query 36/4, tensor 31, typed 35 unchanged. Spec v1 18830 and v2 52811 on native, native-checked and rt-native on
  both machines; bench checksums 13 × 13 builds on both; c-testsuite 219, torture 1518, libc-test 120; the real-world
  ladder native and round-tripped.
- bling waited 1 min 35 s for a slot held by `gb-app-20261207-145503-53ab` (the CTK-022 agent's run).

### Noteworthy decisions or failures
- No timed run: it is a move, and the output hashes (Step 2) are identical. A `tools/bench/uu.sh` kernel check would
  be the cheap confirmation if wanted; not run.
- The interpreter and RV32-emulator suites (41) were not run (native only by default). The legalized-IR call split
  (Step 2) only runs on the interpreter (`spec/rv32`); apps/wasm's tests that use it (rv32-legalize, rv32-simd,
  rv32-spec, simd) passed on the laptop and in the gate.

### Remaining requirements and next action
- Not pushed, no PR (as asked). When PR #18 merges, merge origin/main into this branch.
