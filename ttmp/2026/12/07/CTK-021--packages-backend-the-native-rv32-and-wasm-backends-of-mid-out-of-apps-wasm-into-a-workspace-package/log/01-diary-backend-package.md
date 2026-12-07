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
