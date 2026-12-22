# Compiler libraries

[Repository](../README.md) · [Application examples](../apps/README.md) · [API design](toolkit/docs/api-design.md) · [Toolkit reference](toolkit/docs/guide.md#19-reference)

Only [`@go-go-golems/compiler-toolkit`](toolkit/README.md) is published to npm. The other libraries are private workspaces. After `npm ci` at the root, use package imports and run examples with `node --conditions=ctk-source` to load the checkout's TypeScript sources.

## How the parts fit

A compiler declares operations for its intermediate representation (IR). The toolkit supplies builders, analyses, passes and a graph of named results. A graph can end in a query plan, an interpreter, a byte array or several different outputs.

```mermaid
flowchart TD
    S[Source] --> F[Frontend]
    F --> D[Domain IR]
    D --> O[Domain output or evaluator]
    D --> M[Mid program]
    F --> M
    M --> I[Mid interpreter]
    M --> B[Native, Wasm or RV32 backend]
    M --> J[JVM backend for scalar programs]
    B --> A[Assembly, Wasm bytes or code image]
```

Three examples illustrate the choices in the diagram.

- [Q1](../apps/query/README.md) lowers SQL to logical and physical plans. Its executor evaluates the physical operations directly.
- [Scheme](../apps/scheme/README.md) resolves bindings before generating Mid. The same program can run on the interpreter or become a Wasm binary.
- [Halide](../apps/halide/README.md) exposes a loop plan, direct execution and a route through Mid. A client that requests only the plan avoids compiling an executable.

## Pick an entry point

| Library | Use it for | First code to read |
| --- | --- | --- |
| [Toolkit](toolkit/README.md) | Define operations and their semantics, rewrite values, compose passes and inspect provenance | [Public API](toolkit/src/index.ts) · [Examples](toolkit/test/examples.test.ts) |
| [Mid](mid/README.md) | Build a program in static single assignment form with typed block parameters, a module interface and a shared optimizer | [Program builder](mid/src/program.ts) · [Edit an optimization plan](mid/README.md#edit-the-optimizer) |
| [Meaning](meaning/README.md) | Say once what an op computes, then run it, lower it to Mid, bound its results, and check rewrite rules, lowerings and passes for every input | [User guide](meaning/docs/guide.md) · [Implementation guide](meaning/docs/implementation.md) |
| [Backend](backend/README.md) | Generate x86-64 or AArch64 assembly, Wasm binaries or RV32 images from Mid | [Generate and call a function](backend/README.md#run-a-generated-webassembly-function) |
| [Run](run/README.md) | Instantiate a program, supply imports, execute a WASI command or invoke native exports | [Instance lifetime](run/README.md#instance-lifetime) |
| [RV32](rv32/README.md) | Encode and decode instructions, emulate code images or estimate cycles on the ESP32-P4 | [Instruction records](rv32/README.md#instruction-records) |
| [JVM](jvm/README.md) | Emit a Java class from a closed scalar Mid program | [Class file frontend](../apps/jvm/README.md) |
| [Workbench](workbench/README.md) | Connect a compiler worker to the browser editor, graph, traces and experiments | [Adapter contract](workbench/src/adapter.ts) · [Runnable pages](../apps/workbench/README.md) |

## Design a new compiler

1. Give a representative program an observable result. Define the [operations](toolkit/docs/guide.md#2-defining-an-ir-and-its-ops) needed to express it and decide which stages you can execute.
2. Expose the outputs as a [stage graph](toolkit/docs/guide.md#15-the-stage-graph). Keep a choice such as the image schedule explicit so an edit invalidates only its dependents.
3. Group transformations into a [pipeline](toolkit/docs/guide.md#8-combining-passes). Give each occurrence an identity so two uses of the same pass can be controlled independently.
4. [Compare plans on representative inputs](toolkit/docs/optimization-studies.md). Check the answers, record which passes changed the IR and measure the cost separately.

The [design guide](toolkit/docs/api-design.md) covers callbacks, fragments, documentation, inspection and editing. The [original design notes](toolkit/docs/design.md) explain the underlying choices.
