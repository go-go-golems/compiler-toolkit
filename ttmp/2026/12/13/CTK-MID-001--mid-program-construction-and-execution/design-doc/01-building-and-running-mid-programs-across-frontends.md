---
Title: Building and running Mid programs across frontends
Ticket: CTK-MID-001
Status: active
Topics:
    - backend
    - tooling
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/c/src/lower/lower.ts
      Note: C artifact
    - Path: repo://apps/js/src/rtq/lib.ts
      Note: Module builder
    - Path: repo://apps/wasm/src/run/native.ts
      Note: Native execution
    - Path: repo://apps/wasm/src/runtime.ts
      Note: Current MidProgram and instantiation
    - Path: repo://packages/mid/src/opt/dead.ts
      Note: Renumbering
ExternalSources: []
Summary: "Give compilers one Mid program artifact and move common execution services out of the Wasm frontend."
LastUpdated: 2026-12-13T10:32:21.120832706-05:00
WhatFor: "Give compilers one Mid program artifact and move common execution services out of the Wasm frontend."
WhenToUse: "Follow one imported function and one exported function from RuntimeModule.finish through removeDeadFunctions and compileNative."
---

# Building and running Mid programs across frontends

[Roadmap](../../CTK-ROADMAP-001--composable-compilers-and-elixir/ROADMAP.md) · [Ticket](../index.md) · [Implementation tasks](../tasks.md)

## Existing contracts

Consider a program with an imported host function followed by an unused local function and a live exported local. Removing the unused function changes the export index, indirect-call entries and call metadata. The first retained definition now occupies slot zero in `module.funcs` but function index one in the combined space. A builder that handles only instructions cannot keep that agreement for all consumers.

Use the existing `MidProgram` in `apps/wasm/src/runtime.ts:217–230` as the starting shape. C's `Lowered` already extends it. JS's `engines.ts` instead repackages `{shell, ir}`, assumes features and tracks its own optimization cache. Support current Mid programs and their existing WASI and freestanding hosts. Binary decoding stays in Wasm. Keep ordinary non-Mid compilation independent.

## Stage A — Construction

Move the program interface to Mid with `module`, `ir`, `features` and optional profile layout. Keep language-specific diagnostics, image builders and intermediate traces outside it. JS training profiles have different keys and meaning from the program counter layout. Do not alias the two.

Extract type interning, import ordering, declarations, definitions, tables, exports and data segments from `apps/js/src/rtq/lib.ts:85–204`. The language runtime declares its own globals, allocation helpers and memory ranges. Supply typed labels and branch helpers using `typedParams` and existing SSA construction. Avoid a parallel builder for individual Mid instructions.

```js
// Proposed construction API for a freestanding exported function.
const m = mid.program({ features })
const identity = m.declare('identity', ['i32'], ['i32'])
m.define(identity, (b, x) => b.ret(x))
m.exportFunction('identity', identity)
const program = m.finish()
```

Use a declaration handle so a later definition does not repeat a signature. Derive the module description and function metadata from the same ordered declarations. Reuse the existing dead-function transform to update both. Exercise an import, a dead local, a table reference, a direct call and a live export together. Compare indices, signatures and behavior after renumbering and serialization. Keep C symbol resolution and relocations in C. Migrate the common finalization where the same description is built.

## Stage B — Execution

Separate Mid instantiation in `apps/wasm/src/runtime.ts` from decode, validation and translation. Move the node-free WASI host, profile access and instance execution into focused `packages/run` exports. Move native building, linking, host sources and child process management together behind Node-only entries. A caller with raw bytes uses the Wasm frontend to produce the artifact before handing it to shared services. Preserve the native host's import exception assumptions in that call. This removes a reverse dependency from the runner on a frontend.

Keep target generation in `packages/backend`. Make optimization ownership explicit at the call site. A JS caller can prepare one optimized artifact, then generate Wasm and native code independently. A C caller with an optimized artifact must not silently optimize again. Preserve raw output bytes until a consumer requests text. A long-lived exported-function instance and a one-shot WASI command have different state lifetimes.

The smaller alternative is keeping runner subpaths in the Wasm app as CTK-JS-009 did. It isolates Node imports but still couples compiler consumers to frontend packaging. Verify the new import graph and gate reach before declaring the package split a win.

## Migration and evidence

Update workspaces, dependencies, lockfile, source exports, native resource paths, C real-world scripts, JS, QJS, benchmark tooling, workbench and gate inputs. Review Doom's direct resolution of the browser host source. Remove old exports. Compare native outputs and benchmark checksums, profiled versus ordinary execution, separate instance state and both target request orders. Report browser inputs and repeated-build memory.

## Later

- Replacing the Wasm-shaped module format would require new backend evidence beyond the duplicated construction problem.

## Review handoff

Check index consistency after renumbering, host isolation and browser-safe imports across C, Wasm, JS, QuickJS and tooling. Follow the [validation and landing rules](../../CTK-ROADMAP-001--composable-compilers-and-elixir/ROADMAP.md#validation-and-landing) for the affected paths. Record the selected alternative, evidence and next action in the [diary](../log/01-design-diary.md).
