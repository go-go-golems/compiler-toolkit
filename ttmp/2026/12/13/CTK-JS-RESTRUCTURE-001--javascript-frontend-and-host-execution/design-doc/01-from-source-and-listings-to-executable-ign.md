---
Title: From source and listings to executable Ign
Ticket: CTK-JS-RESTRUCTURE-001
Status: active
Topics:
    - js
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/src/front/generate.ts
      Note: Emitter state and control
    - Path: repo://apps/js/src/modules.ts
      Note: Module execution
    - Path: repo://apps/js/src/program.ts
      Note: Bytecode identity and recovery
    - Path: repo://apps/js/src/translate.ts
      Note: Ign construction
    - Path: repo://apps/js/test/browser.test.ts
      Note: Browser boundary
ExternalSources: []
Summary: "Split source generation, listing recovery and host execution while maintaining one bytecode program contract."
LastUpdated: 2026-12-13T10:32:09.322120974-05:00
WhatFor: "Split source generation, listing recovery and host execution while maintaining one bytecode program contract."
WhenToUse: "Begin at compileTree, FunctionGenerator and translateFunction. Agree on function identity and refusal reporting with item 03."
---

# From source and listings to executable Ign

[Roadmap](../../CTK-ROADMAP-001--composable-compilers-and-elixir/ROADMAP.md) · [Ticket](../index.md) · [Implementation tasks](../tasks.md)

## Supported inputs and boundary

Retain the script, function-body, module and captured listing inputs currently accepted by `apps/js`. Use the current language suite, `front.test.ts`, `browser.test.ts` and the V8 importer fixtures as the coverage inventory. Preserve explicit per-function refusals and translation skips. Moving code must not silently turn a previously executed function into an omission.

```text
Acorn → class lowering → scopes → bytecode emitter ─┐
V8 capture → listing decoder → constant recovery ───┴→ Program → verify → Ign → host
```

`Program` remains the shared handoff. The assembler needs `functionKey`, yet importing it from `program.ts` currently also reaches listing parsing and source recovery. Put identity calculation and the representation beside the bytecode types. Move the V8-specific decimal printer, site ordering and recovery out of `source.ts` into the import path. Both producers use literal shape and boilerplate construction, so leave those in a focused shared JS module.

## Divide the generator by ownership

At `front/generate.ts:134` one class owns 1,734 lines. Extract operations in groups that can share a small typed state surface.

| Unit | Owns | Client of |
|---|---|---|
| Function emission | Assembler, temporary registers, feedback slots, suspend points | Scope analysis |
| Bindings | Context depth, lexical checks, immutable stores, iteration copies | Function emission |
| Control | Label targets, deferred completion, try handlers and final dispatch | Bindings and assembler |
| Iteration | Stepping, close protocol, destructuring and async iteration | Control |
| Expressions and statements | Recursion and evaluation order, value versus effect and jump contexts | The capabilities above |

Keep recursive dispatch in the entry module. Pass specific callbacks into handlers for nested expressions and statements. Begin with ordinary functions and a typed table. A fluent emitter definition earns its place only if 01 demonstrates safer composition or better diagnostics. A mixin split would keep every writer able to change every piece of state.

### Worked migration

Take `for (const x of xs) { try { return x } finally { tick() } }`. The expression emitter leaves the result in the agreed register. Control saves the pending return, executes cleanup and restores the appropriate context. Iteration owns closing the iterator on the abrupt exit. If cleanup throws, the original return cannot complete. Compare an event log with Node, including iterator close, so a plausible return value cannot conceal a repeated effect. Repeat for an awaited step through the existing async suite.

## Host and consumer cutover

Separate compilation of the module graph from instantiation in `modules.ts`. Keep environments, closure identity, suspension and module caching per running session. Keep the host's compiled-call hook distinct from the optimizer that supplies it. Use portable entry points for source, inspection and host invocation. Node-only capture depends inward on the bytecode layer. Audit CLI, ladder, tests, `tools/bench-js` and the browser consumer in 06 before deleting old exports. Update the package description and supported language documentation.

## Validation and exit

Compare accepted functions, keys for the same bytecode, source positions, diagnostics, output, side effects and module identity. Changes to generated instructions are allowed. Rebuild profiles when bytecode changes. A stale profile must not be attached merely by function name. Run the reached JS ladder and language suites in addition to the frontend and browser coverage. Re-run the parent import census after updating its entry paths. The browser should require no Node capture or runtime source loading.

## Later

- Expanding JS syntax and compiling additional host-only constructs would mix behavior changes into the cutover.

## Review handoff

Review abrupt completion, lexical bindings and the browser import graph together with the module and host tests. Follow the [validation and landing rules](../../CTK-ROADMAP-001--composable-compilers-and-elixir/ROADMAP.md#validation-and-landing) for the affected paths. Record the selected alternative, evidence and next action in the [diary](../log/01-design-diary.md).
