---
Title: Package compatibility results and native failure analysis
Ticket: CTK-JS-APPS-001
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/src/whole.ts
      Note: Eligibility and exception edges
    - Path: repo://ttmp/2026/12/12/CTK-JS-APPS-001--test-markdown-it-preact-ssr-mustache-and-typescript-on-ctk-js/scripts/01-capture.mjs
      Note: Node references and timer diagnostic
    - Path: repo://ttmp/2026/12/12/CTK-JS-APPS-001--test-markdown-it-preact-ssr-mustache-and-typescript-on-ctk-js/scripts/02-compare.mjs
      Note: Comparison contract
    - Path: repo://ttmp/2026/12/12/CTK-JS-APPS-001--test-markdown-it-preact-ssr-mustache-and-typescript-on-ctk-js/scripts/04-handler.mjs
      Note: Reduced handler case
ExternalSources: []
Summary: All four bundles agree with Node on the source host. Mustache also agrees on both native paths.
LastUpdated: 2026-12-12T22:18:43.268819766-05:00
WhatFor: Select a workload and isolate independent compiler issues.
WhenToUse: When replaying the probes or evaluating native JS coverage.
---

# Package compatibility results and native failure analysis

## Which workload to use

**Start with Mustache for native profiling. Use Preact next for an independent SSR study.** Mustache produced the complete Node output on all four paths. A separate Preact diagnostic produced the same HTML and scheduled no timers. The ordinary Preact bundle still needs a scheduler binding at initialization.

The source frontend and host runtime successfully ran all four programs at `d15191e`. That includes a 10,364,987-byte TypeScript compiler bundle. This establishes compatibility for the [four drivers](../scripts/drivers) on these inputs. The runs compared correctness only. They provide no speed ratios and no evidence that an optional React optimization fired.

## Measurements

Node v22.23.5 supplied the expected stdout. The compiler ran under Node v24.18.0 with the workspace's esbuild 0.28.2. Each row used exactly one bundle. The [package lock](../scripts/package-lock.json) fixes the library versions. The [reference files](../sources) contain the complete Node outputs, byte counts and SHA-256 hashes.

### CTK reads the JavaScript source

| Workload | Functions translated / present | Host | Native whole program |
|---|---:|---|---|
| [Mustache 4.2.0](../sources/mustache.source.json) | 47 / 47 | Match | Match, exit 0 |
| [Preact 10.27.2 and preact-render-to-string 6.6.3](../sources/preact.source.json) | 54 / 54 | Match | Exit 0, uncaught ReferenceError in stdout |
| [Markdown-it 14.1.1](../sources/markdown.source.json) | 297 / 297 | Match | Lowering error in `encode2` |
| [TypeScript 5.9.3](../sources/typescript.source.json) | 21,748 / 21,748 | Match | Ineligible by inspection of 18 resumable functions |

All four had zero source refusals. CTK's host runtime runs the translated operations with access to host objects. Native compilation has to provide its own implementation of the operations and global environment. A host match therefore answers a different question from a native match.

### CTK imports the printed V8 bytecode

| Workload | Functions translated / listed | Host | Native | First translation failure |
|---|---:|---|---|---|
| [Mustache](../sources/mustache.import.json) | 35 / 35 | Match | Match, exit 0 | None |
| [Preact](../sources/preact.import.json) | 15 / 16 | Missing `_` | Skipped | `_@17 CreateMappedArguments` |
| [Markdown-it](../sources/markdown.import.json) | 147 / 150 | Missing `f0` | Skipped | `f0@1574 LdaConstant [233]` |
| [TypeScript](../sources/typescript.import.json) | 1,601 / 1,609 | Missing `exports` | Skipped | `exports@80080 LdaConstant.Wide [8809]` |

V8 can defer compiling functions until JavaScript invokes them. The importer has only the listing from this particular Node execution. The 35 Mustache functions suffice for this input. They do not establish that the other twelve source functions can be imported. The runner attempts host execution to determine if an omitted function is actually needed. All three incomplete translations needed a missing function. The native path requires complete translation of its input.

## Evidence and implications

### Mustache exercises both successful and missing lookups

The [driver](../scripts/drivers/mustache.js) renders a cart twice. A partial reads the current item's name and price, then looks up `currency` in its parent context. One record lacks `soldOut`. The second render has an empty item list and executes the inverted section. The [output](../sources/mustache.node.json) checks escaping, both item prices, the conditional label and the empty cart. The same template is used twice. A future timing workload should specify whether it includes the initial template parse and how it varies the data on each render.

### Preact reads a scheduler during module initialization

In `scripts/node_modules/preact/src/component.js:193–196`, Preact chooses a function for scheduling component updates. The emitted code at `scripts/work/preact.js:252` is equivalent to

```js
const defer = typeof Promise === 'function'
  ? Promise.prototype.then.bind(Promise.resolve())
  : setTimeout
```

The native executable printed `uncaught ReferenceError: setTimeout is not defined`. This happened while evaluating the fallback expression. The process returned zero, which is why the runner checks full stdout.

The opt-in [preact-sync diagnostic](../scripts/01-capture.mjs) supplies a function-local undefined Promise and a local timer that increments a counter and throws. It leaves the original bundle bytes between a prefix and a final print. Node had to emit the original HTML plus `undefined 0`. The [host and native runs](../sources/preact-sync.source.json) both matched, with 55 functions compiled, zero refusals and zero timer calls. This establishes that synchronous rendering works with the binding supplied. It says nothing about later state updates. Keep the diagnostic separate from normal results. A silent timer stub would lose updates if the input changed.

For an independent SSR comparison, first establish the scheduler contract for the chosen environment, then measure the same component tree with and without the relevant optimizations. The bytecode importer's missing mapped-arguments instruction is independent of that decision.

### Markdown-it exposes an exception edge that needs a value earlier

The bundle includes Punycode's encoder, even though the document links to `/shop`. At `scripts/node_modules/punycode.js/punycode.js:366–367` the encoder resets `delta` to zero and increments a counter in a `for...of` loop. CTK generates a protected region so that it can close the iterator on abrupt exit (`apps/js/src/front/generate.ts:708–741`). The compiler visits this function when building the whole program. [The reduction](../scripts/04-handler.mjs) only requires the following code.

```js
function reduced(x) {
  let delta = 1.5
  try {
    x()
    delta = 0
    ++x
  } catch (e) {}
  return delta
}
```

If `x()` throws, the handler must see 1.5. If converting `x` to a number throws after the assignment, it must see zero. The handler takes a floating-point value, so the integer zero requires a conversion. The [recorded blocks](../sources/handler.txt) show exactly where this fails.

```text
Typed JS instruction                 Mid lowering
%10 int32_constant 0                 define integer zero
%11 to_float64 x                     may call ToNumber and throw
                                      └─ handler needs %14 now
%12 float64_constant 1
%13 float64_add
%14 int32_to_float64 %10             definition comes too late
catch_branch → handler(%14)
```

- `apps/js/src/whole.ts:757–760,1159` converts edge operands when constructing the typed JS terminator. The conversion precedes its explicit use there. The toolkit's SSA verifier therefore passes.
- `whole.ts:1770,2147–2166` installs the handler and emits the exception test inside `to_float64`. The branch at `whole.ts:1664` needs the handler operands at this earlier point.
- `whole.ts:1647–1652` cannot find a Mid value for `%14`. In `encode2` the same dependency is `%251` needing `%254`. Both fail before machine code generation.

A focused compiler fix should make the pure conversion available on the exceptional path before constructing the branch. Moving arbitrary conversions earlier risks changing when user code runs. A regression test should exercise a throwing initial call and a callable with a throwing numeric coercion, checking 1.5 and 0 respectively.

The reduction has no typed JS rejections. The library also has an independent refusal of `class_builder` in `f13`. Repairing the exception edge alone does not qualify Markdown-it for native benchmarking.

### TypeScript is a feasible host workload

The [driver](../scripts/drivers/typescript.js) calls `ts.transpileModule` with an in-memory typed function. The Node result includes the emitted JavaScript with type syntax removed, a lowered nullish-coalescing expression, and an empty diagnostic list. The bundle selects TypeScript's JavaScript implementation with the Node filesystem adapter disabled. Project loading, declaration resolution, semantic type checking and the CLI are outside this input.

I interrupted the initial source build in `compileWhole` after identifying generator functions in the bundle. The replay checks `fn.meta.resumeKind` after host execution and records 18 such functions, starting with `mapIterator#2`. Source generation records the kind at `apps/js/src/front/generate.ts:232,297`, translation copies it at `translate.ts:627`, and `whole.ts:544` refuses it. This result is a known eligibility limit under the complete-module policy. There was no completed native build or measured native runtime failure. Remove this ticket-local preflight when the compiler supports resumable functions.

### Two listings share a missing class description

The [listing excerpts](../sources/class-constants.txt) show `<ClassBoilerplate>` at both failing constant indices. The Markdown-it listing places `EntityDecoder` beside the entry. The listing supplies only the kind of the class description. `apps/js/src/program.ts:149` records an inexact constant. `translate.ts:196–199` accepts a class builder from the source frontend but refuses the inexact constant. The first useful importer question is how to recover the missing class data from source or capture. Treating the printed name as a complete class would discard information. Other skips may have different causes.

## Replay from the repository root

Use the root workspace install, the repository's pinned Node capture binary (`npm run node22 -w apps/js` if missing), and the local native compiler toolchain. The ticket owns its library install and scratch directory. The package scripts call the existing APIs in `apps/js/src`, with the same bundle and capture conventions as `apps/js/ladder/ladder.ts`.

```bash
T=ttmp/2026/12/12/CTK-JS-APPS-001--test-markdown-it-preact-ssr-mustache-and-typescript-on-ctk-js
S=$T/scripts
batch npm ci --prefix "$S" --ignore-scripts --no-audit --no-fund --cache "$S/work/npm-cache"
batch bash "$S/00-run.sh" 01-capture.mjs
batch bash "$S/03-probe.sh"
```

`01-capture.mjs` checks existing Node receipts before saving the V8 listings. `03-probe.sh` accepts one or more names (`mustache preact markdown typescript`) and runs source then import in separate processes. It continues after negative results and exits nonzero if any pair fails. At this revision the full comparison exits 1. For only one route, use `batch bash "$S/00-run.sh" 02-compare.mjs mustache source`. For the focused diagnostics after capture, run

```bash
batch bash "$S/00-run.sh" 01-capture.mjs preact-sync
batch bash "$S/00-run.sh" 02-compare.mjs preact-sync source
batch bash "$S/00-run.sh" 04-handler.mjs
```

The timer diagnostic passes. The last command reproduces the reduction and exits 1. Use `git diff -- "$T/sources"` to review new observations. Generated bundles, listings and native build products stay under the ignored `scripts/work` directory. The [diary](../log/01-diary.md) records the original run order and the change to the eligibility check.

## Later

- Promote Mustache to a repeated workload with a checksum and a stated template-cache policy.
- Evaluate Preact's independent SSR behavior after agreeing on the native scheduler binding.
- Exercise the reduced handler case in a focused compiler change before retrying Markdown-it.
- Examine class support, mapped arguments and resumable functions separately from application timings.
