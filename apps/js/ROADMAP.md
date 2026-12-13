# JavaScript support for browser applications

[JavaScript engine](README.md) · [Browser API](src/browser.ts) · [UI application checklist](../../ttmp/2026/12/12/CTK-JS-ASYNC-001--async-functions-and-await-in-the-ctk-javascript-host-runtime/reference/01-js-ui-application-readiness-in-patchos.md)

## What we want to run

A developer writes an ordinary component, splits storage and rendering into separate files, awaits a service response and inspects the running handler by file and line. A host such as PatchOS supplies React, windows and permissions. CTK owns language semantics, the executable program, source locations and observable execution.

The first target is trusted application source executed through `HostRuntime` in a browser. All six tickets below have host implementations. The [browser entry](src/browser.ts) exposes them. The [bundle test](test/browser.test.ts) combines them in one program and the [language tests](test/language.test.ts) exercise their boundaries. The ticket designs record the original proposals. The implementation diaries describe the choices that landed in this worktree.

## Tickets and designs

| Priority | Feature | Ticket | Read the design |
| --- | --- | --- | --- |
| Critical | Async functions and await | [CTK-JS-ASYNC-001](../../ttmp/2026/12/12/CTK-JS-ASYNC-001--async-functions-and-await-in-the-ctk-javascript-host-runtime/index.md) | [Saving an activation](../../ttmp/2026/12/12/CTK-JS-ASYNC-001--async-functions-and-await-in-the-ctk-javascript-host-runtime/design-doc/01-compiling-async-functions-and-await-for-the-ctk-javascript-host-runtime.md) |
| Critical | ES modules and dynamic import | [CTK-JS-MODULES-001](../../ttmp/2026/12/12/CTK-JS-MODULES-001--es-modules-and-dynamic-import/index.md) | [Binding and evaluating a module graph](../../ttmp/2026/12/12/CTK-JS-MODULES-001--es-modules-and-dynamic-import/design-doc/01-link-and-evaluate-javascript-modules-in-a-browser-package.md) |
| High | Classes, inheritance, super and private fields | [CTK-JS-CLASSES-001](../../ttmp/2026/12/12/CTK-JS-CLASSES-001--classes-inheritance-super-and-private-fields/index.md) | [Receivers and private state](../../ttmp/2026/12/12/CTK-JS-CLASSES-001--classes-inheritance-super-and-private-fields/design-doc/01-compile-class-bodies-and-preserve-receiver-semantics.md) |
| Medium | Generators and yield | [CTK-JS-GENERATORS-001](../../ttmp/2026/12/12/CTK-JS-GENERATORS-001--generators-and-yield/index.md) | [Suspension and delegation](../../ttmp/2026/12/12/CTK-JS-GENERATORS-001--generators-and-yield/design-doc/01-resume-generators-through-next-throw-and-return.md) |
| Medium | Async iterators and for await | [CTK-JS-ASYNC-ITER-001](../../ttmp/2026/12/12/CTK-JS-ASYNC-ITER-001--async-iterators-and-for-await/index.md) | [Streams and cleanup](../../ttmp/2026/12/12/CTK-JS-ASYNC-ITER-001--async-iterators-and-for-await/design-doc/01-consume-and-produce-asynchronous-iterators.md) |
| Medium | Tagged template literals | [CTK-JS-TEMPLATES-001](../../ttmp/2026/12/12/CTK-JS-TEMPLATES-001--tagged-template-literals/index.md) | [Template site identity](../../ttmp/2026/12/12/CTK-JS-TEMPLATES-001--tagged-template-literals/design-doc/01-preserve-template-identity-and-tag-receivers.md) |

## One example across the system

Inventory first resolves a filename, then reads the text using the returned ID. The example uses the two critical additions and can run inside a [module session](README.md#a-browser-package). The caller supplies the service object, so the compiler needs no knowledge of storage permissions.

```js
// files.js
export async function load(os, path) {
  const entry = await os.call("storage", "resolve", {
    base: "root", path
  })
  return os.call("storage", "readText", { id: entry.id })
}

// main.js
import { load } from "./files.js"
export async function preview(os, path) {
  const file = await load(os, path)
  const { render } = await import("./report.js")
  return render(file.text)
}
```

A source position alone cannot identify the running code here. Two windows can each load the same package. A user can issue two requests in one window. The host needs the file and function for static navigation, the module instance and activation for runtime navigation, and its own request ID for each service call.

## Implementation relationships

1. **Async execution and modules.** Async functions resume from a saved invocation. [Module linking](src/modules.ts) uses a generator root to publish getter closures after hoisting and before application statements execute. Each session owns an instance table. Dynamic import resolves to a shared namespace within that session.
2. **Classes.** [Class lowering](src/front/classes.ts) emits functions with lexical captures. [Host construction](src/classes.ts) supplies property descriptors, home objects and private storage per class evaluation.
3. **Generators and async iteration.** The [runtime](src/runtime.ts) distinguishes waiting for the consumer from waiting for a promise. An async generator serializes consumer requests. The existing loop emitter awaits advance and cleanup when the source uses `for await`.
4. **Tagged templates.** A template constant preserves raw and cooked text. The ordinary call emitter keeps the tag receiver. A per-runtime cache supplies one frozen object per site.

## What a feature must preserve

| Stage | Review question |
| --- | --- |
| [Parse and analyze](src/front/scopes.ts) | Are names, captures and lexical receivers resolved at the correct scope? |
| [Generate](src/front/generate.ts) and [assemble](src/front/assembler.ts) | Do emitted instructions and constants describe the program without embedding host objects? |
| [Verify](src/verify.ts) | Are new operands, references and control targets checked before execution? |
| [Translate](src/translate.ts) | Can each instruction be traced to the right file and bytecode offset, including exceptional exits? |
| [Execute](src/runtime.ts) | Are values, effect order, identity and cleanup observable through the browser API? |
| [Select execution tiers](src/speculate.ts) | Do unsupported optimized paths decline the feature before running user effects? |

Start with each ticket's small host observation, then compare the compiled program with the same input. Cover the browser bundle and inspect an actual consuming app. Use the [repository gate](../../tools/gate/docs/user-guide.md) for implementation verdicts. The existing [async guide](../../ttmp/2026/12/12/CTK-JS-ASYNC-001--async-functions-and-await-in-the-ctk-javascript-host-runtime/design-doc/01-compiling-async-functions-and-await-for-the-ctk-javascript-host-runtime.md) covers the most involved control-flow change.

## Later

- Update the PatchOS dependency, carry module records across its worker boundary and expose runtime activations in the inspector.
- Top-level await requires asynchronous dependency evaluation. The current linker evaluates module bodies synchronously.
- Linking remote packages and granting host services are responsibilities of the embedding application.
- Source-level stepping and profiling need stable locations and activation identities from these features.
- Native and Wasm execution of new language constructs need target-specific runtime support and a demonstrated use case.
- Broader language compatibility, including BigInt and the remaining operator and declaration gaps, should follow real application examples.
