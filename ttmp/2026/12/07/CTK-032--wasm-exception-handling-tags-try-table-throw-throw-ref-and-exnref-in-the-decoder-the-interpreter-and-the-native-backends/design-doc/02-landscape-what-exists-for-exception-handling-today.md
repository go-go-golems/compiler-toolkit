---
Title: 'Landscape: what exists for exception handling today'
Ticket: CTK-032
Status: active
Topics:
    - backend
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Facts, with paths, about what the decoder, validator, interpreter, backends, spec data and apps/c do today that bears on exception handling, and what clang emits. Not a design."
LastUpdated: 2026-12-07T22:39:01.195583277-05:00
WhatFor: ""
WhenToUse: ""
---

# Landscape: what exists for exception handling today

Facts about the repository at 7ceb55b (main after PR #28), for every implementer of the brief. This is not a design:
it says where things are and what they do now. Paths are from the repository root; line numbers are as of that commit.

**There is no exception-handling support anywhere today.** Nothing in `packages/*/src`, `apps/wasm/src` or
`apps/wasm/test` mentions exceptions, `exnref`, `try_table`, tags, `rethrow` or `delegate`: no partial code, no TODO,
no specific rejection message.

## 1. The decoder

- **Where.** `apps/wasm/src/binary.ts`. The module's types (`ValType`, `RefType`, `BlockType`, `Instr`,
  `WasmModule`, `Features`) are in `packages/mid/src/module.ts`.
- **Sections.** `binary.ts:156` fixes the order of the non-custom sections, `[0,1,2,3,4,5,6,7,8,9,12,10,11]`.
  `binary.ts:161` rejects an id above 12: `malformed('malformed section id')`. So a tag section (13) is an error
  today, not a skip. Sections are dispatched by a `switch (id)` in `Decoder.section` (`binary.ts:215-262`).
  `apps/wasm/test/decode.test.ts:55` checks that id 0x0d is refused with `malformed section id`.
- **The module.** `WasmModule` (`module.ts:111-129`) has no tags. Import kinds 0-3 only, otherwise `malformed import
  kind` (`binary.ts:326-336`); export kinds 0-3 only, otherwise `malformed export kind` (`binary.ts:341-342`).
  `ExternKind` and `ImportDesc` (`module.ts:32-42`) have no tag.
- **Opcodes.** The tables `OPS`, `FC_OPS`, `FD_OPS` are in `packages/mid/src/opcodes.ts` (from line 50), filled by
  `def(code, name, imm, proposal)`; the immediate kinds are the `Imm` type (`opcodes.ts:11-38`) and a definition may
  name the proposal that gates it (`opcodes.ts:41`). 0x06, 0x07, 0x08, 0x09, 0x0a, 0x18, 0x19 and 0x1f are not
  defined; an undefined opcode fails at `binary.ts:462` with `illegal opcode`. The instruction loop is `instrs()`
  (`binary.ts:447-580`); nesting is handled only for the `blocktype` immediate (`binary.ts:467-479`).
- **Value types.** `valType()` (`binary.ts:269-291`) accepts the numeric types, `v128` (SIMD), and `funcref` 0x70 /
  `externref` 0x6f (reference types); anything else, 0x69 included, is `malformed value type`. `RefType` is
  `'funcref' | 'externref'` (`module.ts:9`).
- **Block types.** `BlockType = null | ValType | number` (`module.ts:50`), decoded at `binary.ts:425-437`.
- **Features.** The `Features` flags and the `WASM1`/`WASM2` presets are at `module.ts:132-156`. There is no flag for
  exception handling.

## 2. The validator

- `apps/wasm/src/validate.ts`, the spec appendix's algorithm: a value stack and a control stack.
- A control frame is `Ctrl {op, start, end, height, unreachable}` (`validate.ts:23-29`). `labelTypes()` gives a loop's
  parameters, otherwise its results (`validate.ts:101-103`); `label(l)` fails with `unknown label` (`validate.ts:104-107`).
- `block`, `loop`, `if`, `else`, `end`: `validate.ts:184-209`. `br`, `br_if`, `br_table`: `validate.ts:210-235`.
- Types are compared exactly (`popExpect`, `validate.ts:76-80`); there is no subtyping.
- The module context (`validate.ts:32-45`) has no tags. Module-level validation is `validate()` (`validate.ts:371`);
  constant expressions, `validateConst` (`validate.ts:353`).

## 3. The interpreter

- Wasm is translated to the mid-level SSA IR by `apps/wasm/src/translate.ts` (control frames at `translate.ts:26`;
  block, loop, if, br, br_table and call at `translate.ts:223-305`; `br_table` becomes a `switch`, `translate.ts:284`).
- The IR is run by the toolkit's `Module.run`, a block-by-block loop that follows each terminator
  (`packages/toolkit/src/ir.ts:1070-1120`). The mid ops and their evaluation are in `packages/mid/src/ir.ts`; `call`
  and `call_indirect` (`ir.ts:572-590`) recurse through `ctx.call`; `unreachable` throws a trap (`ir.ts:629-634`).
- **Traps are JavaScript exceptions:** `class Trap extends Error` (`packages/mid/src/numeric.ts:15-21`). `invoke()`
  (`apps/wasm/src/runtime.ts:172-188`) catches only `RangeError` (turned into `call stack exhausted`); anything else
  propagates up the JavaScript stack. That is the only unwinding mechanism there is.
- The runtime interface is `MidRuntime` (`packages/mid/src/runtime.ts`).

## 4. The native backends

- **The pipeline.** Wasm → `translate` → mid → `compileMid` (`packages/backend/src/compile.ts`): legalization,
  optimization (`packages/mid/src/opt`), instruction selection, register allocation
  (`packages/backend/src/common/regalloc.ts`), assembler text. The driver is `apps/wasm/src/compile.ts:17-27`;
  `apps/wasm/src/native/build.ts` links the result with `cc`.
- **Where.** x86-64: `packages/backend/src/x64/` (`select.ts`, `emit.ts`, `module.ts`); AArch64:
  `packages/backend/src/a64/`. An unknown mid op makes selection throw `select: …` (`x64/select.ts:418`,
  `a64/select.ts:378`). RV32 (out of scope): `packages/backend/src/rv32/`, `packages/rv32/`, `apps/wasm/src/rv32/`.
- **Traps.** Each function has out-of-line stubs that call `ctkw_trap`, then `ud2` on x86-64
  (`x64/emit.ts:828-835`) or `brk` on AArch64 (`a64/emit.ts:794-799`). The runtime, `apps/wasm/src/native/runtime.c`,
  `siglongjmp`s back to the `sigsetjmp` in `ctkw_call` (`runtime.c:53`, `runtime.c:116`); SIGSEGV, SIGBUS and SIGFPE
  (the memory and stack guards) become traps in a handler on an alternate signal stack (`runtime.c:65-110`).
- **Frames.** A function pushes its callee-saved registers and subtracts from `rsp` (`x64/emit.ts:156-158`). `rbp` is
  an ordinary callee-saved register for allocation (`x64/ir.ts:28`), so there is no frame-pointer chain; only the
  array-entry trampolines push `rbp` (`x64/module.ts:267-301`). There is no `.cfi`, no unwind table, no landing pad
  and no personality routine in `packages/backend/src`.
- Imported functions are called through the context's import table (`x64/emit.ts:472`); the C API is in
  `apps/wasm/src/native/runtime.h:130-145`.
- The Wasm-emitting backend (`packages/backend/src/wasm/`, used by the round-trip suites) has a call attribute
  `unwind` for ctk-c's setjmp/longjmp (`wasm/wtree.ts:42-45`; §5).

## 5. How apps/c lowers setjmp and longjmp

`apps/c/src/lower/sjlj.ts` uses **no exception-handling instructions**: it is a return-flag scheme
(`sjlj.ts:1-9`).

- `longjmp` stores the target site, the stack pointer and the value in globals, sets the token `$jtok` (never 0), and
  jumps to the function's pad (`sjlj.ts:178-190`).
- After every call that may unwind, the caller emits `br $jtok, pad, cont` (`sjlj.ts:83-88`).
- A function's pad returns a dummy value, or, in the function whose activation the token names, lands: it restores the
  stack pointer, clears the token and switches on the site (`sjlj.ts:95-123`). Entry points call a "lost" function,
  then `unreachable` (`sjlj.ts:130-140`). `setjmp` stores the token, the site and the stack pointer in the `jmp_buf`
  and splits the block (`sjlj.ts:148-175`).
- Which functions may unwind is decided over the whole program (`sjlj.ts:38-70`).
- CTK-015's design notes that Wasm exception handling "would replace the test after e[ach call]"
  (`ttmp/2026/12/06/CTK-015--*/design-doc/01-*.md:532`).

## 6. What clang emits, and the real-world programs it blocks

- **The reference compiler** is the system clang (`$CLANG`, else `clang-18`, else `clang`: `apps/c/libc/reference.ts:30-41`;
  on the laptop, Ubuntu clang 18.1.3), with wasi-libc pinned at `wasi-sdk-34` (`apps/c/libc/fetch.ts:37-40`) and
  compiler-rt 18.1.8 (`fetch.ts:65-68`), linked by rust-lld. Its flags include `-mllvm -wasm-enable-sjlj`
  (`reference.ts:114`). wasi-libc's `libsetjmp` is not among the linked archives (`apps/c/libc/library.ts:46`).
  `-fwasm-exceptions` (C++) is used nowhere, and no libunwind or libc++abi is involved.
- **What it emits.** A probe (a four-line setjmp/longjmp program, compiled with those flags, then `llvm-objdump-18`)
  shows a `TAG` section and the **legacy** instructions `try` (0x06) and `catch` (0x07). clang 18 does not know
  `-mllvm -wasm-use-legacy-eh=false`, so it cannot emit `try_table`/`exnref`.
- **The programs whose reference builds it blocks** (each fails in the native engine with `malformed section id`, the
  tag section):
  - Lua: `apps/c/realworld/lua/manifest.json:1131` ("clang --target=wasm32 has no setjmp without WebAssembly's
    exception handling, which apps/wasm does not implement, so the program lua … has no reference build;
    lua-nothrow is built …").
  - xz: `apps/c/realworld/xz/manifest.json:709` (the tuktest programs use setjmp/longjmp; "-mllvm
    -wasm-enable-sjlj, whose tag section apps/wasm does not decode").
  - MicroPython: `apps/c/realworld/micropython/manifest.json:7890` (only `micropython-nothrow` runs in the reference
    build).
  - Also `apps/c/docs/testing.md:189` and `:212`.
- Their reference counts in the gate are low for that reason (`.gate.d/36-suites-realworld.ts`: Lua `ref: 5`, xz
  `ref: 4`, MicroPython `ref: 2`).

## 7. The spec suites and the gate

- **The spec data** is pinned in `apps/wasm/src/spec/data.ts:23-35`: wazero v1.9.0's tarball (sha256
  `b294ef32baf69cb7ef9be85ecdfa13b0e59a4bac2f1ad58ec21231e7e0d592e0`), of which only the wabt `wast2json` outputs are
  extracted, `v1/` (WebAssembly 1.0) and `v2/` (the 2.0 draft of March 2024). **None of its scripts is about
  exception handling**, and none uses `assert_exception`.
- **The runner** reads those JSON scripts and their binary modules; text-format modules are skipped. `outOfScope()`
  excludes no script (`apps/wasm/src/spec/runner.ts:32-34`). An unknown command type, such as `assert_exception`,
  throws `Unsupported` and is counted as skipped (`runner.ts:353`). The suite names `v1` and `v2` are fixed
  (`apps/wasm/src/spec/main.ts:58-62`, `runner.ts:30`).
- **Tools.** No `wast2json`, `wat2wasm` or `wasm-tools` is installed on the laptop.
- **The gate's suites** for this code: `.gate.d/20-suites-wasm.ts` declares `spec/native`, `spec/native-checked`,
  `spec/interp`, `spec/rv32`, `spec/rv32-emu` and the `spec/rt-*` round trips; each fetches `spec` and expects
  `v1: 18830`, `v2: 52811`. `spec/interp` runs only on request (`g.onRequest(['interp', 'rv32emu'])`,
  `.gate.d/60-inputs.ts:17`): with `--engines interp`, or, once the gate-fix follow-up (`ctk-029/review`) is in your
  base, when `--suites` names it exactly (`tools/gate/docs/cli.md`, the `--suites` option). The package
  tests are in `.gate.d/10-suites-packages.ts` (apps/wasm: 250 on x64, 252 on arm64). The spec data's pin and fetch
  are in `.gate.d/02-data.ts` (`g.dataPins`, `g.fetch`); a suite's fields (`fetch`, `data`, `inputs`, `expect`) are in
  `tools/gate/docs/config-api.md` §3-§4 and §8.
