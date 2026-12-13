---
Title: Four package probes from JavaScript source to native output
Ticket: CTK-JS-APPS-001
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/ladder/ladder.ts
      Note: Host and native protocols
    - Path: repo://apps/js/src/whole.ts
      Note: Native eligibility
    - Path: repo://tools/bench-js/programs.ts
      Note: Bundle conventions
ExternalSources: []
Summary: Isolate package, source, bytecode, host and native failures on four deterministic programs.
LastUpdated: 2026-12-12T22:03:28.562837156-05:00
WhatFor: Record the supported inputs, oracle, experiment and decision criteria.
WhenToUse: Before promoting a package to the benchmark ladder.
---

# Four package probes from JavaScript source to native output

## The decision

Find an independent workload for the JavaScript compiler after React SSR and Acorn. A candidate for native performance analysis must first produce the correct result. A package that runs only on the host can still help assess the language features in PR #87. This is a compatibility investigation on the merged revision `d15191e`. It does not change PatchOS, the JS compiler or the permanent test matrix.

CTK has two program inputs. Its source frontend parses JavaScript with Acorn and emits bytecode. Its other entry point imports the printed bytecode of functions compiled by a particular V8 execution. Both routes translate bytecode to `ign`, CTK's representation of JavaScript operations and control flow. `HostRuntime` executes these operations with host objects. `compileWhole` lowers them to typed JavaScript IR, then to Mid with the JS runtime and heap image. The native backend executes the result using the WASI host.

The distinction matters for a library containing unused async functions. A source compilation can encounter those functions even when this input never calls them. The V8 listing can omit them. The new host runtime supports suspension, while `apps/js/src/whole.ts` rejects a resumable function. A successful captured run alone establishes coverage of that captured program.

## Inputs and observable results

Use one self-contained synchronous program per package. The package code and driver must be in the bundle. No filesystem, HTTP server, UI service, external compiler or test runner should supply the computed answer. Use the repository's esbuild and an isolated npm lock under this ticket. Include all transitive package versions in the lock. Do not modify workspace dependencies.

| Candidate | Program | Why this input |
|---|---|---|
| Markdown-it | Render a document with structure, inline formatting, links and escaped text. Print the HTML. | Exercises block and inline parsing, token arrays, strings and escaping. A hand-built token list would skip the parser. |
| Preact SSR | Render function components with a list of differently shaped props, conditional content and escaped text. Print the HTML. | Exercises real element creation and the independent server renderer. Plain string concatenation would bypass both. |
| Mustache | Render nested fields and a list, an inverted section, escaping and a partial. Print the text. | Covers context lookup and iteration. Simple interpolation alone would miss lookup in a parent context. |
| TypeScript | Bundle the JavaScript compiler and call `transpileModule` on a typed module. Print its emitted JavaScript and diagnostic codes. | Exercises parsing, transformation and emission. A single file avoids filesystem and standard-library discovery. It does not establish type-checking or project support. |

Use a published JavaScript distribution for TypeScript. `node_modules/typescript/lib/tsc.js` in this checkout delegates to an executable. Launching that binary would measure an external implementation. Pin one stable release of each package and report the versions. This experiment addresses these exact bundles and calls, without a claim of compatibility across every release or API.

## Comparison contract

```text
driver + pinned packages → esbuild IIFE → one bundle
                                          │
             ┌────────────────────────────┴─────────────────────┐
        compileSource                                 capture in Node 22
             │                                        ├── reference stdout
             │                                        └── importProgram
             └─────────────────► translate ◄────────────────────┘
                                     │
                     ┌───────────────┴────────────────┐
                  HostRuntime               compileWhole → native
                     └──────── exact stdout comparison ┘
```

Follow `apps/js/ladder/ladder.ts` and `tools/bench-js/programs.ts` for the bundle and output protocol. Use `capture` with the existing Node 22.23.5 driver. Verify successful, meaningful reference output before CTK comparison. The driver can report an uncaught exception through stdout, so exit status alone is insufficient. Keep the full small output and a bundle digest. Reuse the same source for all paths. An alternative that transpiles the source again after a refusal changes what the experiment tests.

For each path report the first stage that prevents execution, a count and a representative diagnostic where available. Distinguish source refusals, translation skips, observed host output, whole-program rejection, build failure, native exit and output mismatch. A host match with omitted functions is partial evidence. Native eligibility requires a complete translation for its input and no rejected functions. A native pass requires a successful execution and byte-for-byte equality. Do not count an unavailable path as a measured mismatch. Compare the unprofiled native compiler first. PGO or optional React optimizations would conflate compatibility with specialization.

```text
capture once and retain Node output and the listing in scratch storage
for each program input (source, captured bytecode):
    translate and record any refusals
    attempt host execution where an entry exists
    if functions were omitted: report incomplete coverage and stop this route
    compile the translated module with the ordinary whole-program settings
    if any functions were rejected: report those reasons and stop this route
    run native once and compare the output to the saved reference
```

The permanent ladder hardcodes its driver directory, package manifest and engine columns. A ticket-local script can exercise these same APIs without registering new gated workloads, executing unrelated engines or altering established expectations. Keep commands serial under `batch`, including the capture and whole builds. Keep temporary data in `scripts/work`. Run large routes in separate processes so that one program's graphs are released before starting the next. Reuse the JS benchmark heap and stack settings for large inputs. Preserve a partial receipt if the compiler reaches a resource limit. A resource limit is inconclusive about language support.

## Review and next steps

Use the first failing operation or runtime discrepancy to identify a small next task. When a driver fails due to packaging, correct the driver and explain the correction. Keep compiler limitations visible. Prefer a real independent native match for the next profiling study. A host-only match and a precise native refusal can be a better frontend project. A simple negative result is useful.

- `apps/js/src/capture.ts` and `driver.cjs` own the Node version and listing protocol.
- `apps/js/src/front/generate.ts`, `translate.ts` and `runtime.ts` own source compilation, lowering and host execution.
- `apps/js/src/whole.ts` and `engines.ts` own native eligibility and execution.
- `apps/js/test/browser.test.ts` exercises the combined language additions on the host.

## Later

- Add qualified workloads to the permanent ladder after reviewing runtime and maintenance costs.
- Schedule timing or trace-repl only after selecting a correct candidate.
- Investigate compiler fixes and full TypeScript type checking separately once the limiting stages are known.

## Outcome

See [results and replay commands](02-package-compatibility-results-and-native-failure-analysis.md). The implementation added a preflight for `fn.meta.resumeKind` after the initial TypeScript build attempt. This records a known eligibility limit separately from a completed compiler rejection. The timer diagnostic and the reduction remain separate from the four normal probes.
