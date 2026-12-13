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
                            parseProgram -> outlineInitializers -> compileTree
                            streamProgram -> streamX64
                            finish image and runtime
                          -> stdout -> target.s
  cc + runtime + target.s -> target.so -> ctkc-wasi -> compare with Node
```

A native compiler here means the CTK compiler implementation itself has been compiled by CTK. An embedded Node process would run the compiler in a different engine. A second call to compileToSo for the submitted JavaScript would bypass the native backend. Use plain cc with the existing linkArgs for the second link.

## Original boundaries and implementation order

The diagram above describes the installed tool. Step 3 below records the first implementation. The two revisions at the end explain why the installed compiler uses per-function lowering and how the frontend limits the size of individual initializers. The build of the compiler itself still uses `compileWhole`.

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

## Revision after the two interrupted runs

Acorn reached x64 with a complete Mid module. TypeScript reached translation with 21,748 bytecode functions. Both pre-streaming attempts were interrupted manually after the observations in sources/03. Neither reported heap exhaustion. This revision tests whether shrinking the lifetime of compiler objects is enough to complete the programs.

The native tool accepts source-generated scripts with CTK's existing synchronous execution model. The baseline compiler uses explicit source context sizes, the generic JS call convention and tagged values. It cannot use unbounded lexical scope sizes from a captured listing. The normal profiled and optimizing compiler continues to use the whole-module path.

```text
source -> bytecode program (shared address-to-function map)
       -> declare every function, runtime signature and global
       -> for each source body
            Ign -> untyped TJS -> Mid -> precise GC roots
                -> legalize -> x64 -> allocate -> write text
       -> complete the runtime image and GC descriptor
       -> emit runtime, constant pools, table, data and module descriptor
```

The first option was to emit one native function at a time from a complete Mid module. This would address the lifetime of machine instructions for Acorn. It would still require TypeScript to retain every Ign and TJS graph before emission begins. Start the unit of work at bytecode instead. Each function gets a temporary Ign module, a TJS module and a Mid module. Calls go through the uniform JS function entry and can reference a body that has yet to be written. Preserve the signature index of every builtin and user function. Keep the same compiler-toolkit selection rules and register allocator for both paths.

A second option was to perform a second pass over all bodies to infer types, compute expected property counts and prove which calls can reach collection. The baseline uses the existing untyped mode of speculateWhole and leaves the expected count at zero. Objects can grow their property storage. The precise GC pass gets an empty collector list for isolated bodies. Under keepGcRoots this means any internal call can collect. The pass still saves only live tagged roots. Runtime functions use the existing collector reachability analysis.

`RuntimeModule.describe` supplies function types, names and table structure before bodies are emitted. `finish` verifies definitions and emits the final addresses for the image, root stack and GC. The write barrier must see the completed image. `streamX64` shares one register-independent machine layout and module emitter across fragments. Its function-index set detects duplicate, missing and unexpected bodies. The assembler consumes complete lines in emission order. The CLI checks a final assembler comment because RunMain can print an uncaught exception and still return normally. Partial text is never a successful compiler result.

The input bytecode program, symbol table, runtime graphs and shared constant pools remain live. Very large individual functions and global data segments are still possible memory limits. Input-independent compilation is a correctness goal. Performance comparisons with the normal profiled build would need separate evidence.

## Revision after the first streaming matrix

The first emitted Markdown-it function occupied 584 bytes of assembly text. The next contained a 1,315-entry table and most of the bundle's array literals. The TypeScript attempt emitted 11 functions before entering the large module initializer. Their partial assembly sizes and manual terminations are in sources/04-streaming.json. Neither a crash nor an allocator error was observed.

The direct syntax inspection in scripts/06-initializers.mjs measures those inputs alongside the successful controls. A minimal response would be to wait for the current graph to finish. It leaves the amount of code emitted for constant data proportional to the number of stores. A second possibility is to replace data tables with text and parse them at runtime. JSON would lose holes and several numeric cases and require parsing a second format.

The implementation adds two forms of bounded work.

- `array_recipe` describes a static nested array in TJS. The image stores a FixedArray with the elements kind and tagged values. A nested FixedArray describes a child. The JS runtime materializes a fresh array at each level on every evaluation. The explicit element kind preserves holes, doubles and Smis. The first version required every leaf to be static. The actual table contains objects and computed entries. The corrected path embeds the static children of mixed arrays, leaving undefined placeholders for dynamic rows. Existing code initializes the other entries, including objects, and performs computed stores at their original positions. The change applies to the generic no-IC path.
- `outlineInitializers` partitions declaration lists in large synchronous function bodies into lexical helper calls before scope allocation. Leave bare variable declarations in their original scope. Emit function initializers before other statements, preserve directive prologues and split runs of identifier-based var initializers in order. Do not move control flow into these helpers. Plain data properties with static names can be assembled from several object spreads. Methods, accessors, prototype setters and computed keys exclude this transformation. The frontend gives synthesized helper functions unique addresses. The regular scope analysis discovers the resulting captures.

The thresholds are the largest measured counts in the two initially successful controls. React contains 156 declarations in one body and Acorn contains 77 properties in a single object. These are empirical starting values for the native baseline. They do not assert an architectural limit. A pass based on actual emitted work might also recognize a single large expression.

`sources/05-initializers.json` records 312 helpers for TypeScript, reducing the largest remaining declaration count from 4,289 to 127 and the largest object from 2,244 to 491 properties. Acorn, React and Markdown-it receive no helper functions. Check the results with scripts/02-programs.mjs and preserve the final compiler's own digest in sources/06-final.json.

## Outcome

One untrained compiler matched Node on ten registered programs, Mustache, Preact SSR, Markdown-it and an independent Unicode probe. The TypeScript package remains open after source emission, before linking. See design-doc/03 for interpretation and design-doc/02 for outstanding implementation work.
