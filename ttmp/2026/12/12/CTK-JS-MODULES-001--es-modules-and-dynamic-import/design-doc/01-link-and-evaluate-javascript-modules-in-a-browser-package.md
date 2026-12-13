---
Title: Link and evaluate JavaScript modules in a browser package
Ticket: CTK-JS-MODULES-001
Status: active
Topics:
    - js
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/src/front/generate.ts
      Note: Script parsing and function identities
    - Path: repo://apps/js/src/front/scopes.ts
      Note: Local and captured bindings
    - Path: repo://ttmp/2026/12/12/CTK-JS-MODULES-001--es-modules-and-dynamic-import/scripts/01-host.mjs
      Note: Reference behavior in native JavaScript
ExternalSources: []
Summary: Compile a closed set of source files and link live JavaScript bindings in a single runtime.
LastUpdated: 2026-12-12T19:39:22.485142514-05:00
WhatFor: Plan ES modules and dynamic import for CTK browser applications.
WhenToUse: Before implementing or reviewing CTK-JS-MODULES-001.
---

# Link and evaluate JavaScript modules in a browser package

## Application case

Inventory should be able to put storage access in one module and load a report component only when the user asks for it. The selected input is an application manifest with an entry file and a finite map of bundled JavaScript source files. JSX has already been transformed per file. The host supplies an explicit mapping for any library specifiers.

```js
// state.js
export let rows = []
export function replace(next) { rows = next }

// main.js
import { rows, replace } from "./state.js"
export async function preview(next) {
  replace(next)
  const report = await import("./report.js")
  return report.render(rows)
}
```

The binding `rows` must track reassignment. Copying a value into a destructured local at startup would display the previous inventory. A browser bundler can flatten the example but loses the module boundaries the inspector needs.

## Design

Keep `compileSource` as the script entry point. Add a module compilation entry to `apps/js/src/browser.ts` using the same source generator. In `front/generate.ts` parse modules with Acorn's module goal and strict rules. In `front/scopes.ts` distinguish read-only imports from writable local bindings. Record default, named, namespace and side-effect imports, export declarations and re-exports, including star exports. Resolve exported names across cycles and report ambiguous imports during linking.

```text
source files -> compile each file -> module records
                                     |
entry -> resolve -> instantiate -> link cells -> evaluate
dynamic import -> same resolver and instance table
```

- **Identity.** Key an instance by canonical package path within one runtime. Qualify function addresses, IDs and locations by file. Today `addressOf` starts each script at `src@root`. Two files with identical offsets must remain distinguishable.
- **Linkage.** Allocate one binding cell per exported local and point imports and re-exports at those cells. Initialize hoisted declarations during instantiation. Preserve uninitialized lexical reads through the existing hole checks. `bytecodes.ts` describes `LdaModuleVariable` and `StaModuleVariable`. Add verification and translation for their slot operands before using them.
- **Execution.** Instantiate the reachable static graph before running bodies. Evaluate dependencies in module order with cycle tracking. Dynamic `import(expr)` evaluates the specifier at runtime and returns a host Promise for the cached namespace. Concurrent imports share the evaluation. Dynamic import works with `.then` before async syntax lands.
- **Boundary.** Keep the resolver inside the package and its declared libraries. Resolve relative to the importing file and reject escapes at the loader with `Module is outside this package`. Compile the file map in the worker and verify entry, file identities and references on receipt. The wire carries code and linkage records. The UI session owns cells, namespaces and promises.

## Review example

Use two files that export the same local name. Confirm that a static consumer sees writes, a re-export points to the same cell and a dynamic consumer evaluates only on demand. Include a cycle with a delayed read and a second window with independent state. Select a function in each file and recover the correct file and source line.

## Host observation

Run `node scripts/01-host.mjs` from this ticket. On Node v24.18.0 the [example](../scripts/01-host.mjs) gave the following result.

```text
0 1 1 true
```

A statically imported counter and a dynamically imported namespace observe the same write. Repeated imports return one namespace. This is the reference behavior for a future CTK test.

## Later

- Top-level await needs asynchronous evaluation of dependency cycles and a new root publication contract.
- Network and npm package acquisition belong to package installation. This loader operates offline.
