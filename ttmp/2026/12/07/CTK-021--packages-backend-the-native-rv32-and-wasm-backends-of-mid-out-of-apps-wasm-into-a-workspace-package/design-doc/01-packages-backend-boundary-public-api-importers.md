---
Title: 'packages/backend: boundary, public API, importers'
Ticket: CTK-021
Status: active
Topics:
    - compilers
    - architecture
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/wasm/src/compile.ts
      Note: compileWasm, roundTrip
    - Path: repo://apps/wasm/src/rv32/engine.ts
      Note: LegalModule call/callIndirect
    - Path: repo://packages/backend/src/index.ts
      Note: native entry point
    - Path: repo://packages/backend/src/rv32/index.ts
      Note: RV32 entry point
    - Path: repo://packages/backend/src/rv32/legal/ir.ts
      Note: LegalRunner, the call split
    - Path: repo://packages/backend/src/wasm/index.ts
      Note: Wasm entry point
    - Path: repo://tools/gate/suites.ts
      Note: packages/backend suite, apps/wasm minimum
ExternalSources: []
Summary: Where packages/backend (@go-go-golems/ctk-backend) ends, what it exports, who imports it, and what stays in apps/wasm
LastUpdated: 2026-12-07T09:44:43.761678133-05:00
WhatFor: ""
WhenToUse: ""
---

# packages/backend: boundary, public API, importers

## Summary

The backends of mid (x86-64, AArch64, RV32, and Wasm as a target) move out of `apps/wasm/src/backend/` into a
workspace package, `packages/backend`, named `@go-go-golems/ctk-backend` (private, like `@go-go-golems/ctk-mid`). The
package's input is a module of mid with its module description (`WasmModule`); its outputs are assembler text (x86-64,
AArch64), an RV32 code image, or a Wasm module. It knows nothing of Wasm *binaries*: decoding, validation and
translation to mid stay in apps/wasm, which composes them with the backends.

This was planned in CTK-015's design (§ "The backends' home": "In phase 4 they move from apps/wasm/src/backend to
`packages/backend` (`@go-go-golems/ctk-backend`, private), because apps/c then calls them directly"). Phase 4b left it
undone; it is done now, before phase 4c (the vectorizer, RV32 register allocation) touches these files.

It is a move: the generated code does not change. Gates: the package's tests and apps/wasm's in both modes, `npm run
gate -- affected --base 8bd378d`, one `npm run gate -- full` on the final tree.

## The boundary

A file belongs in the package when it turns mid into target code, or runs that code (the RV32 emulator runtime), and
needs nothing of the Wasm front end. The dependency rule that decides the cut: **the package depends on the toolkit,
packages/mid and packages/rv32, never on apps/**. apps/wasm, apps/c and tools/bench depend on it.

| moves to packages/backend/src | from | what |
|---|---|---|
| `abi.ts`, `common/`, `x64/`, `a64/` | apps/wasm/src/backend | the runtime ABI, the shared allocator, edges, layout and slots, the two native targets |
| `compile.ts` | apps/wasm/src/backend/compile.ts | `compileMid` only (mid → x86-64 or AArch64 text); `compileWasm` stays in apps/wasm |
| `rv32/` | apps/wasm/src/backend/rv32 | selection, the machine passes, emission, images, the emulator runtime, the helper library; `compileRv32Mid` only (`compileRv32Image` stays) |
| `rv32/legal/` | apps/wasm/src/rv32 (all but `engine.ts`) | the RV32 legalization (`wasm-rv32`: i64 pairs, f64 helpers, v128 words, float and division fixups) and the IR passes before it (`prepare.ts`, `hoist.ts`) |
| `wasm/` | apps/wasm/src/backend/wasm | mid → Wasm: the structurizer, wasm trees and their emitter; `roundTrip` stays in apps/wasm |
| `wasm/encode.ts` | apps/wasm/src/encode.ts | a `WasmModule` to bytes: the last stage of mid → Wasm |
| `tools/rv32-helpers.ts` | apps/wasm/tools | the generator of `rv32/helpers-lib.ts`, which writes into the package |

What stays in apps/wasm: the Wasm front end (`binary.ts`, `validate.ts`, `translate.ts`), the interpreter runtime
(`runtime.ts`), the spec runner and its engines (`spec/`), the RV32 legalization *engine* that runs legalized modules on
the interpreter (`rv32/engine.ts`), the node side of the native targets (`native/`: `cc`, runtime.c, host.c), the P4
firmware and its host tools (`p4/`), the benchmarks, and the three entry points that start from a Wasm binary, which
become small compositions of the front end and a backend:

- `compileWasm(bytes, opts)` (apps/wasm/src/compile.ts): decode, validate, translate, then `compileMid`;
- `roundTrip(bytes)` (apps/wasm/src/compile.ts): the same front end, then `emitModule` and `encode`;
- `compileRv32Image(bytes, opts)` (apps/wasm/src/rv32/compile.ts): the front end, then `compileRv32Mid`.

### Two places the cut needed more than a move

1. **The RV32 legalization was outside `backend/`** (apps/wasm/src/rv32), but the RV32 backend imports it
   (`select.ts` the `wasm-rv32` IR, `compile.ts` `legalize` and `prepareRv32`). It is the per-target part of
   legalization that CTK-015's design gives to each backend ("RV32's `wasm-rv32` (pairs, helpers, words) and its
   `hoist`"), so it moves, as `rv32/legal/`.
2. **The legalized IR's `call` and `call_indirect` evals used the interpreter's runtime** (`FuncInst`, `invoke`,
   `instanceof FuncInst`: legal/ir.ts imported apps/wasm/src/runtime.ts). Their bodies move into the engine that runs
   legalized modules (apps/wasm/src/rv32/engine.ts, `LegalModule.call` and `callIndirect`), and the evals ask the
   runner, as mid's own call evals ask `MidRuntime.call`: `ctx.ir` is a `LegalRunner` (legal/ir.ts) with `call(ctx,
   func, args)` and `callIndirect(ctx, table, sig, i, args)`. The code is the same code in another file; only the
   interpreter runs it (the spec engine `--rv32` and the legalization tests), never the code generator.

### Why `wasm/` moves too

The task left it open. It moves, because:

- it is a backend of mid like the other three (mid in, target code out), and CTK-015 calls it "a target beside x64,
  a64 and rv32";
- it shares `common/` with them (`locals.ts` allocates locals with `common/regalloc.ts`, `pipeline.ts` splits edges
  with `common/edges.ts`): left behind, it would make apps/wasm import the package's internals;
- its main user besides apps/wasm's round trip is apps/c (`wasmBinary`: ctk-c's mid emitted as Wasm), which then takes
  every backend from one package and the Wasm *compiler* (apps/wasm) only for what it is: the interpreter and the
  front end.

`encode.ts` moves with it: the structurizer's output is a `WasmModule`, and bytes are what a target emits. Only the
round trip (which starts from bytes) stays, beside `compileWasm`.

## The public API

Three entry points, so that importing one target does not load the others (as `index-rv32.ts` kept the RV32 backend and
its helper library out of `@go-go-golems/ctk-wasm`):

- **`@go-go-golems/ctk-backend`** (`src/index.ts`), the native targets: `compileMid`, `CompileOptions`, `Compiled`,
  `NativeTarget`, `FunctionStats`, and `shufflePlan` (x86-64's shuffle lowering, which apps/wasm's SIMD test checks).
- **`@go-go-golems/ctk-backend/rv32`** (`src/rv32/index.ts`): `compileRv32Mid` and its options and result; the emulator
  runtime (`EmuRuntime`, layouts, `Trap32`, `TRAP_MESSAGES`, …); the image ABI (`TRAP`, `RV32_ABI_HASH`, `ImageMeta`);
  the f64 helper hooks (`ROM_F64_HOOKS`, `stubF64Helpers`, `HELPERS`, `HELPERS_LIB`); and the legalization, for an
  engine that runs legalized modules and for its tests (`legalize`, `STAGES`, `prepareRv32`, `afterLegalize`,
  `WasmRv32`, `LegalRunner`, `toLegal`/`fromLegal`, the case tables).
- **`@go-go-golems/ctk-backend/wasm`** (`src/wasm/index.ts`): `emitModule`, `emitFunction`, `encode`, `codeSize`, the
  wasm trees (`W`, `printTree`, …), `emitTree`, `makeReducible` and `isReducible`.

`@go-go-golems/ctk-wasm` stops re-exporting what moved (no shims): its index keeps the front end, the interpreter
runtime, `compileWasm` and `roundTrip`; its `./rv32` subpath goes (its only outside users, apps/c's `rv32emu.ts` and
Doom's `p4.ts`, wanted `compileRv32Mid` and the emulator runtime, which are the package's, and the cycle model, which
is packages/rv32's).

## Who imports it

| importer | what |
|---|---|
| apps/wasm | `compileWasm`, `roundTrip`, `compileRv32Image` (src/compile.ts, src/rv32/compile.ts), the spec engines (spec/native.ts, rv32emu.ts, rv32board.ts, modules.ts), native/build.ts, cli.ts, rv32/engine.ts, the tests, p4/host |
| apps/c | `compileMid` (corpus), `compileRv32Mid` and `EmuRuntime` (rv32emu.ts, realworld/doom/p4.ts), `emitModule` and `encode` (index.ts's `wasmBinary`) |
| tools/bench | `compileRv32Mid`, `EmuRuntime`, `P4_LAYOUT` (kernels.ts) |
| tools/gate | none in code: `packages/backend` is a suite in suites.ts, and the affected selection follows package.json dependencies |

## Package setup

Like packages/mid: `src/index.ts` and the subpath entries exported under the `ctk-source` condition and as default (no
`dist/`, private); `tsconfig.json` with `customConditions: ["ctk-source"]` over src and test, `tsconfig.src.json`
checking src alone against ES2022 with no host types (the backends run under QuickJS on the P4 too); `npm test` type-
checks, then runs the tests with `TK_CHECKS` off and on.

Tests: the backend's tests that need no Wasm front end move with it (rv32-riscv.test.ts, the RISC-V meanings of the
legalized IR's ops, and a64.test.ts's four immediate-encoding tests, as a64-imm.test.ts). The rest of apps/wasm's tests
compile Wasm binaries with the interpreter as the oracle; they test the front end and a backend together and stay.

## Left for later

- runtime.c, runtime.h and host.c (the native runtime ABI's C side) stay in apps/wasm/src/native with the node code that
  runs `cc`; CTK-015's design says "the runtime ABI moves with them". They can follow when apps/c's native path
  stops going through apps/wasm's `native/` (it imports `buildRuntime`, `compileToSo`, `NATIVE_SRC`).
- Tests of the package that build mid directly (instead of through apps/wasm's front end) would let more of the
  backend's tests live with it.
