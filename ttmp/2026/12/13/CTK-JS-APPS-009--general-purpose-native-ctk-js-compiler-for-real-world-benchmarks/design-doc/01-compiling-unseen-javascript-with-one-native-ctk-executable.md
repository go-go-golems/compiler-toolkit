---
Title: Compiling unseen JavaScript with one native CTK executable
Ticket: CTK-JS-APPS-009
Status: active
Topics:
    - testing
    - tooling
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/src/whole.ts
      Note: Whole program generation
    - Path: repo://apps/wasm/src/native/wasi-host.c
      Note: Input and execution
    - Path: repo://tools/bench-js/js.ts
      Note: Benchmark list
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T10:15:26.321757468-05:00
WhatFor: ""
WhenToUse: ""
---

# Compiling unseen JavaScript with one native CTK executable

## Goal and observable contract

APPS-008 demonstrated complete assembly generation for a single source string baked into a compiler selected with function coverage. This experiment removes both dependencies. The unit under test is one Linux x86-64 native compiler. Give it a UTF-8 script on standard input and collect x64 assembler text on standard output. The same compiler must accept successive unrelated files without a build or training run between them. The system assembler, linker, WASI host and CTK runtime library remain external tools. Node may build the compiler once and prepare benchmark bundles and reference output. It cannot participate in compiling the submitted source.

The language domain is CTK's standalone JavaScript frontend and whole-program runtime. Inputs are closed bundled scripts, including the complete real-program group in tools/bench-js. These scripts use synchronous execution and CTK's supported builtin and deferred-work model. An unsupported construct should be visible at the existing source, translation or lowering boundary. Do not silently replace source with a smaller example or rely on a manifest of observed target functions.

```text
One build
  esbuild(CTK sources, rtq resources, decimal bytes)
    -> compileSource -> translate all -> compileWhole
    -> compileToSo -> compiler.so

Each invocation
  UTF-8 script -> stdin -> ctkc-wasi compiler.so
                            compileSource
                            translate all
                            compileWhole
                            compileMid
                          -> stdout -> target.s
  cc + runtime + target.s -> target.so -> ctkc-wasi -> compare with Node
```

A native compiler here means the CTK compiler implementation itself has been compiled by CTK. An embedded Node process would run the compiler in a different engine. A second call to compileToSo for the submitted JavaScript would bypass the native backend. Use plain cc with the existing linkArgs for the second link.

## Boundaries and implementation order

1. **Input.** The native WASI host already implements fd_read at apps/wasm/src/native/wasi-host.c:356. The JS runtime has fd_write and its iovec layout in apps/js/runtime/builtins.rtq:91. Add the matching binding in src/rtq/externs.ts. Expose input only to a compiler build, keeping ordinary programs' imports and globals unchanged. Pipe input may be fragmented at any byte. Keep partially decoded characters across reads, respect UTF-16 code units used by Acorn, and bound memory by the runtime's representation limits. A command-line source argument is simpler but cannot carry a ten-megabyte file. Packaging a string with esbuild repeats APPS-008's limitation.

2. **Compiler build.** Extract the resource bundling portion of APPS-007's train.mjs. It supplies runtime language sources and the input-independent numeric tables. Keep their creation lazy for normal users. The new builder must never execute the bundle for coverage. CTK assigns stable identifiers to functions within one source. Translate without a body filter. Account explicitly for the two known interpreter-only constructs, class emulation using new.target and async iterator unwrapping. No input program can be used to choose compiler functions.

3. **Program compile.** Source parsing and bytecode generation produce one function per source body. Translate to Ign, a graph of JavaScript operations, then to typed JavaScript IR. compileWhole combines the resulting graphs with the runtime image, builtin functions and garbage collector. Pass the shell and Mid functions together to compileMid. Preserve the preceding x64 configuration with optional optimization disabled and nonthrowing host imports. The backend performs legalization, instruction selection, register allocation and emission. Only assembly goes to stdout. Report failures on stderr.

4. **Storage.** A copying collector must hold survivors in a second region. APPS-007 exhausted the default growing heap when an old destination could not accommodate live objects. APPS-008 used two 512 MiB regions. The rtq addresses and signed size comparisons constrain total linear memory below 2 GiB. Large graphs may require releasing intermediate compiler state or partitioning the work. Start with the existing semispace configuration and inspect the actual failing phase. Separate reserved bytes, peak resident bytes and live objects.

5. **Evidence.** Record a SHA-256 digest of the compiler, input identity, assembly bytes, compiler RSS, target exit and the Node comparison. Check the same compiler across all runs. An unsuccessful row needs a stage and the diagnostic. A single failed program cannot terminate the remaining matrix. Keep source and binaries under scripts/work and commit small receipts only.

## Workloads

The authoritative list is JS_WORKLOADS filtered on kind equal to program in tools/bench-js/js.ts. A probe returned ten entries. Use jsSize at check size and programSource in tools/bench-js/programs.ts, which uses pinned packages and the original drivers. A correctness comparison needs one check workload per program. Timing repetitions would add work without testing another compilation.

| Family | Inputs | What it tests |
|---|---|---|
| Octane | Richards, DeltaBlue, Navier-Stokes, Splay, Crypto | Scheduling, graph traversal, numerics, mutation and integer code |
| Packages | Acorn parse, React SSR, Semver, Picomatch, Cookie | Larger bundles, strings, regexps, classes, closures and rendering |
| Additional APPS-001 cases | Mustache, Preact SSR, Markdown-it, TypeScript | Independent application bundles including a 10 MB transpiler |

Use the existing APPS-001 / APPS-002 fixtures for the additional cases. The earlier APPS-005 TypeScript result used 1,655 recorded functions selected from 21,748. That is evidence for runtime compatibility on one execution. It cannot serve as evidence of untrained compilation. Measure this separately even if smaller cases pass.

## Validation and diagnosis

```text
for case in real programs and application fixtures
    generate the script with its original constants
    expected = run the same bytes through Node
    run the previously built compiler with this file as stdin
    if generation succeeded, link its output
    if linking succeeded, execute and compare stdout and exit status
    save the stage, diagnostics and measurements
```

Distinguish a source-reader error from a compiler error using one new Unicode script. Verify that the source is absent from the compiler package. Treat a refusal, a compiler trap, invalid assembly and incorrect program output as separate findings. The existing WASI host and compiler linker API are sufficient for all successful cases. No benchmark-specific code belongs in the compiler.

## Later

- Timings and profile-directed builds belong to a separate measurement.
- Native self-rebuild needs an independent comparison between compiler generations.
- Other host platforms and machine targets need their own ABI validation.
