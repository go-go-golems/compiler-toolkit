---
Title: Build a second native compiler and verify it on unseen programs
Ticket: CTK-JS-APPS-012
Status: active
Topics:
    - js
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/src/whole.ts
      Note: Runtime options for the next generation
    - Path: repo://apps/js/tools/native-compiler/build.mjs
      Note: Seed construction and compiler runtime settings
    - Path: repo://apps/js/tools/native-compiler/ctk-js
      Note: Assembly completion and link
    - Path: repo://apps/js/tools/native-compiler/entry.js
      Note: Native compiler entry
ExternalSources: []
Summary: Use one native compiler to build its successor, then compare independent applications with Node.
LastUpdated: 2026-12-13T13:53:49.763868623-05:00
WhatFor: ""
WhenToUse: ""
---

# Build a second native compiler and verify it on unseen programs

## What would establish self-compilation?

A native compiler that can compile an application has demonstrated code generation. A second-generation bootstrap requires that native compiler to compile the implementation of the compiler, and the resulting binary to compile applications. Use one frozen bundle and two independent compiler processes. This test covers CTK's JavaScript-to-x64 compilation path. The initial bundling of TypeScript sources, host construction, assembly and linking remain external.

The input domain is the trusted closed JavaScript bundle produced by `apps/js/tools/native-compiler/bundle.mjs`, followed by unseen scripts supported by the CTK standalone runtime on Linux x86-64. No execution coverage, training, target manifest or per-program compilation flags participate in either compiler. Node may prepare inputs and serve as a reference process. All compilation after the seed runs under the native WASI host.

```text
esbuild and runtime resources -> immutable compiler.js
                                      |
Node-hosted CTK builds seed C1 <-------+
                                      |
ctkc-wasi + C1 + compiler.js ----------+-> compiler.s -> cc -> C2
                                                              |
unseen source -----------------------------------------------+-> application.s
                                                                    |
Node on identical input -> expected stdout                cc + host -> actual stdout
```

The APPS-009 compiler at `f513789` was 16,837,136 bytes. Its seed build used 13,147,220 KiB peak RSS. Native application compilation peaked near 2 GiB. Those numbers identify earlier observations and establish no size or memory requirement for C2. APPS-010 supplies stage evidence. APPS-011 supplies native suspension support. Run the first attempt as soon as the compiler input is supported. A refused, unreachable interpreter helper is a documented limitation. A compiler invocation that enters a refused body cannot qualify.

## Make compiler targets expressible

The existing [build script](../../../../../../apps/js/tools/native-compiler/build.mjs) requests `stdin: true` and two 1,008 MiB semispaces when compiling the seed. In contrast, `streamProgram` currently passes only `{gc}` to `wholeRuntime`. Compiling `compiler.js` as an ordinary application would leave its `readStdin()` call without a binding. The size of the compiler's own heap also has no bearing on the heap of the program it emits.

Use one explicit compiler-target choice at the driver boundary. Keep the existing default for an application. Detecting `readStdin` by source text is ambiguous and would make a program's spelling grant an input capability. Enabling stdin in every application would invalidate the existing Unicode isolation probe.

1. Supply the choice to the native entry as a compiler-only argument using the host's `args_sizes_get` and `args_get` imports in `apps/wasm/src/native/wasi-host.c`. Introduce the corresponding minimal compiler-only binding alongside the opt-in reader in `rtq/externs.ts`, `wholeRuntime` and `builtins.ts`. Bound WASI argument buffer sizes before allocating or indexing linear memory. The shell wrapper passes the choice explicitly when producing C2. Do not put option bytes into the source stream.
2. Share the compiler runtime settings between `build.mjs` and the bundled entry. Propagate only the needed fields from `WholeOptions` to `streamProgram`. Both compiler generations must be able to emit an ordinary application with the original runtime defaults. The new compiler target must receive input and compiler options itself. Keep the ordinary call signature and lowering path for both roles.
3. Reuse the seed's measured heap configuration as a starting point. Two regions of 1,008 MiB leave 32 MiB below the signed 2 GiB boundary. The streaming image may differ. At `rtq/gc.ts` layout time, include actual image, root stack, card tables, scratch and alignment before choosing the two equal regions. Respect the existing page and signed address bounds. If the seed setting cannot fit, size from the remaining aligned space, record the resulting limit and use APPS-010 evidence to diagnose retained data. Enlarging a constant without checking the complete layout risks invalid addresses.
4. Use the existing `ctk-js` link path and `# ctk-js complete` marker. Give each generation a distinct output directory containing its compiler, host and support library. Verify runtime library resolution when moving a generated shared object. Never let an old output satisfy a failed attempt.

## Implementation sequence

### Freeze the inputs

Run the ordinary seed builder once. `bundle.mjs` resolves imports and packs the rtq sources and decimal tables. Retain that exact `compiler.js`. Record the revision, input digest, compiler digest, target settings, host and runtime dependencies. Use the emitted JS bytes as C1's input. Running esbuild again would make source differences another variable in the experiment.

### Build and exercise the successor

The following pseudocode describes the intended test. The compiler-target switch and generation-aware harness still need implementation.

```text
bundle, C1 = buildSeedOnce()
C2 = compileAndLink(C1, bundle, target = compiler)
probe = prepareFreshClosureAndUnicodeScript()
for compiler in [C1, C2]
    compile invalid source in a fresh directory and check that no link occurs
    compileAndLink(compiler, probe, target = application)
    compare the application's output and exit with Node
```

The positive probe should call a later-defined function, capture a variable, handle an exception and print a non-ASCII value. Confirm `typeof readStdin` is `"undefined"` in the target. The negative case checks that the compiler itself parsed new source and the wrapper rejected incomplete assembly. Inspect compiler diagnostics separately from assembler and target errors.

Use the APPS-010 observer to identify the first incomplete stage in a failed rebuild. Keep the compiler being executed distinct from the compiler being produced in every record. If the failure is a language gap, reduce the actual operation and add coverage in its owning JS layer. If a runtime helper is included solely by the interpreter, separate that dependency by module boundary. A hand-edited list of reached bodies would invalidate the experiment.

### Compare applications across generations

Extend [the existing matrix driver](../../CTK-JS-APPS-009--general-purpose-native-ctk-js-compiler-for-real-world-benchmarks/scripts/02-programs.mjs) to accept a compiler artifact and a distinct result root for each generation. Generate each source once. Reuse the pinned script-mode oracle and the same check-size constants. A Node process driving subprocesses must never invoke a JS-hosted fallback for compilation. Keep compile, link, execute and compare results distinct.

| Evidence | What it establishes |
|---|---|
| C1 completes the compiler link and C2 handles a fresh source | A second native compiler exists and runs |
| Both generations match Node on all registered `kind === 'program'` workloads | The benchmark milestone passed |
| Mustache, Preact SSR, Markdown-it and the TypeScript transpilation driver | Package coverage, reported separately for each generation |
| Input hashes, compiler diagnostics, peak compiler RSS, stages, ELF sizes and application output | Reproduction and localization of differences |

The registered matrix currently has ten programs. Discover it from `tools/bench-js/js.ts`. Include new registered entries when executing the plan. Any pending or failed application remains visible, including TypeScript if it is still incomplete. Do not call a receipt from C1 a C2 result. Require independent Node comparisons because two compiler generations can reproduce the same defect. Different assembly or binary bytes are diagnostic only.

## Acceptance and review

Keep the seed, C2, application binaries and generated assembly in the ignored work directory. Publish small receipts containing the producer, input and result digests, flags, stage, diagnostics and comparison. Summarize the fresh-input proof, complete registered suite and extra package results independently. Keep the actual compiler-generation proof even if an application reveals a subsequent defect. Check the compiler-only capabilities, the final completion marker and absence of training before interpreting size or speed.

## Later

- A third generation can test repeated bootstrapping once C2 is demonstrated.
- A self-contained TypeScript bundler and native assembler would change the scope of the toolchain under test.
- Other target architectures require separate ABI and host validation.
