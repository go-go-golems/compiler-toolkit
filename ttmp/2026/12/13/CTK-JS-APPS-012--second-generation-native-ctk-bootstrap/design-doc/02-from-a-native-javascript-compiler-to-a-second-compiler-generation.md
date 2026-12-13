---
Title: From a native JavaScript compiler to a second compiler generation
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
    - Path: repo://apps/js/src/runtime.ts
      Note: Reference trace and activation driver
    - Path: repo://apps/js/tools/native-compiler/build.mjs
      Note: Seed compiler configuration
    - Path: repo://ttmp/2026/12/13/CTK-JS-APPS-009--general-purpose-native-ctk-js-compiler-for-real-world-benchmarks/sources/10-typescript-partial.json
      Note: Interrupted native compiler evidence
ExternalSources: []
Summary: An engineering study of compiler attribution, saved activations and the proof required for native self-compilation.
LastUpdated: 2026-12-13T13:59:55.484708936-05:00
WhatFor: ""
WhenToUse: ""
---

# From a native JavaScript compiler to a second compiler generation

A native compiler can produce correct executables for applications and still lack a capability that it needs to compile itself. Compiler Toolkit (CTK) provides a concrete example. The native compiler reads a script from standard input. The application runtime it emits normally has no JavaScript binding for that operation. Feeding the compiler its own bundled source therefore exposes a problem even before we ask how quickly the new executable runs.

There are three engineering questions behind the next stage of this project. How can we identify the operation that occupies the compiler for several minutes? What state must an invocation retain when it suspends in the middle of a function? What observation establishes that one compiler has produced another working compiler? The [JavaScript roadmap](https://github.com/go-go-golems/compiler-toolkit/blob/407ced95fcb07db5f781c626689bd1c7e2590d92/apps/js/ROADMAP.md#native-compilation-and-self-hosting) assigns these questions to APPS-010 through APPS-012. This article develops the proposed designs from the measurements already available. The three implementations remain open.

## Establishing the current boundary

CTK's JavaScript implementation is written in TypeScript. The first build runs in Node. A bundler resolves module dependencies and includes the runtime definitions and decimal conversion tables. The compiler running in Node translates this bundled JavaScript to x86-64 assembly. The system assembler and linker create an ELF shared object. CTK's native host then loads that object and supplies a small set of services through the WebAssembly System Interface (WASI) calling convention. The processor executes native instructions. WASI specifies the interface to the host.

The resulting executable can parse another JavaScript program, construct intermediate representations, assign machine registers and write assembly. Call it **C1**. The distinction between building C1 and invoking C1 matters for both memory accounting and correctness. The Node process that built C1 peaked at 13,147,220 KiB of resident memory. A process running C1 for a completed application peaked near 2 GiB. The linked compiler itself occupied 16,837,136 bytes on disk. All three measurements describe different objects or processes.

The [recorded comparisons](https://github.com/go-go-golems/compiler-toolkit/blob/407ced95fcb07db5f781c626689bd1c7e2590d92/ttmp/2026/12/13/CTK-JS-APPS-009--general-purpose-native-ctk-js-compiler-for-real-world-benchmarks/sources/06-final.json) use a digest to identify C1. Every successful application comparison used the same binary and the same Node 22.23.5 reference environment. Each invocation started with a fresh process. No prior execution of that application selected which compiler bodies to include.

| Experiment | Observed result | What remains unproved |
|---|---|---|
| Ten registered JavaScript workloads at check size | All matched Node | Performance at benchmark size |
| Mustache, Preact SSR and Markdown-it | All matched Node | Coverage of other application paths |
| Separate Unicode input | A character crossing a read boundary survived and the application lacked the compiler input binding | General operating-system services |
| TypeScript 5.9.3 using the untrained compiler | 22,043 source bodies emitted, 17 rejected during lowering | A completed application link and execution |
| C1 rebuilding its own implementation | Proposed experiment | A working successor compiler |

Earlier work did execute a native TypeScript transpiler. Its [APPS-005 receipt](https://github.com/go-go-golems/compiler-toolkit/blob/407ced95fcb07db5f781c626689bd1c7e2590d92/ttmp/2026/12/12/CTK-JS-APPS-005--run-typescript-transpilation-natively/sources/native.json) records 1,655 selected functions from a bundle containing 21,748. A host run identified these functions before compilation. Selecting the functions needed by a known operation made it possible to check the runtime behavior of that operation. A compiler receiving a fresh file has no corresponding execution history.

## How the compiler processes one function

A source function passes through several representations. The frontend builds bytecode, where instructions refer to a register-based execution model. **Ign** converts this bytecode to a graph with explicit control flow. **TJS** represents JavaScript operations and their value representations. In a generic build many values retain their JavaScript tags, which allow runtime operations to distinguish numbers, objects and other values. **Mid** expresses lower-level operations shared with other CTK frontends. The backend selects machine operations, allocates registers and emits assembly.

A whole-program compiler can retain all these graphs together. The streaming implementation reserves stable indices for the functions first, builds the graphs for one body, emits it and releases its temporary representations. A call can refer to a function whose instructions will appear later. The index, signature and shared data outlive the graph.

```mermaid
flowchart TD
    A[Source and runtime definitions] --> B[Bytecode and declaration map]
    B --> C[Choose next body]
    C --> D[Ign and generic TJS]
    D --> E[Mid and precise GC roots]
    E --> F[Selection and register allocation]
    F --> G[Write one body]
    G -->|more bodies| C
    G -->|source loop complete| H[Finish image and collector tables]
    H --> I[Emit runtime and shared data]
    I --> J[Completion marker and link]
```

This organization changes what can be inferred from the length of an assembly file. In the [x64 writer](https://github.com/go-go-golems/compiler-toolkit/blob/407ced95fcb07db5f781c626689bd1c7e2590d92/packages/backend/src/x64/module.ts#L247), the call to write the text comes after critical-edge splitting, register allocation, stack-slot coalescing and rendering of instructions. While any of those operations is running, the last visible label still belongs to the preceding function.

### One interval in the TypeScript compiler

The TypeScript bundle occupied 10,364,987 bytes. Its JavaScript implementation includes a function called `checkGrammarModifiers`, which handles legality and ordering of modifiers on syntax nodes. The test application transpiles only three lines of TypeScript. CTK still generates code for the checker because the submitted program contains it. The length of the source passed to the resulting transpiler tells us little about the cost of producing that transpiler.

Two interrupted builds provided complementary observations. The earlier partial assembly included the checker. During the retry the assembly size remained fixed at 75,042,513 bytes for over four minutes. Looking at that location in the earlier output identified the function that came next. Replaying the declaration order after initializer outlining resolved its name. Twelve rejected declarations before this point had retained function indices. Counting the number of bodies emitted would have picked the wrong source function.

| Function | Assembly text in bytes | Static call instructions |
|---|---:|---:|
| `resolveHelpersModule` | 5,526 | 17 |
| `checkGrammarModifiers` | 936,407 | 1,027 |
| `reportObviousModifierErrors` | 3,549 | 13 |
| `findFirstModifierExcept` | 3,148 | 12 |

A static count includes exception paths and branches that may never run. It measures how much code the backend produced. The profile of a running checker would answer a different question. The [original label investigation](https://github.com/go-go-golems/compiler-toolkit/blob/407ced95fcb07db5f781c626689bd1c7e2590d92/ttmp/2026/12/13/CTK-JS-APPS-009--general-purpose-native-ctk-js-compiler-for-real-world-benchmarks/design-doc/03-compiling-unseen-javascript-with-a-native-ctk-compiler.md#a-specific-function-in-typescript-593) includes the lookup procedure and the source lines.

After the last implemented source body, the compiler had still to produce shared runtime code and data. The process spent another interval without extending the file before the operator stopped it. The [partial receipt](https://github.com/go-go-golems/compiler-toolkit/blob/407ced95fcb07db5f781c626689bd1c7e2590d92/ttmp/2026/12/13/CTK-JS-APPS-009--general-purpose-native-ctk-js-compiler-for-real-world-benchmarks/sources/10-typescript-partial.json) records 175,440,125 bytes and no completion marker. A solution to expensive individual functions could leave this second interval unchanged.

## Measuring work at the point where it occurs

A CPU sample can identify a machine address inside the compiler. The symbol table and the function names emitted by the seed builder let us resolve this address to an implementation function such as `allocate`. The identity of the JavaScript function being compiled resides in data held by that implementation. Recovering both names requires a second observation.

APPS-010 proposes recording the active input and compiler stage. The observer needs an event when the operation begins. A timer which writes its result on return provides no evidence during an unfinished operation. The input mapping should be recorded as declarations are allocated, when the compiler already has the source identifier and actual machine index. Generated helper functions need the same treatment.

```text
Input record     source digest, declaration ID, location
Stage entry      process, event ID, parent ID, input ID, phase, time
Stage exit       event ID, self time, total time, result size, counters
CPU sample       process, time, compiler object, machine address
```

These are proposed fields. The [toolkit instrumentation API](https://github.com/go-go-golems/compiler-toolkit/blob/407ced95fcb07db5f781c626689bd1c7e2590d92/packages/toolkit/src/instrument.ts#L147) already supplies before and after events, parentage and self time. Its `stage` function can mark a handwritten region. A probe on a two-function script found that parsing, translation and generic TJS construction completed without automatic events. The same observer immediately saw an explicit stage. This is a boundary in instrumentation coverage.

At each matched exit the observer can add elapsed self time to a per-stage total. For an enclosing event that runs for 100 ms and contains one child lasting 40 ms, the enclosing self time is 60 ms. Adding 100 and 40 would count the child twice. The same reasoning applies to differences in the collection counter across nested regions. An unmatched entry means the measurement is incomplete.

The observer must also respect the lifetime of compiler data. A pass event can refer to the input graph and its result. Keeping a list of events with these references would keep the graphs live after the compiler released them. Copying the name, input size and counters on entry, then dropping the active record on return, preserves the chief memory property of streaming.

```text
on entry
    publish the active phase and input identity
    remember scalar measurements for this invocation
on exit
    record the size and expense of the completed operation
    discard the saved measurements
before finalization
    clear the source identity
    record image construction, GC layout and runtime work separately
```

A time join with perf requires a shared clock and process identity. An elapsed duration reported by a toolkit pass has no absolute position relative to an independent sample stream. The design calls for a known event to verify clock alignment before assigning samples to individual inputs. If the clocks cannot be aligned, retain separate reports about the compiler's CPU usage and the stage durations.

### A controlled change in input representation

The [Markdown-it experiment](https://github.com/go-go-golems/compiler-toolkit/blob/407ced95fcb07db5f781c626689bd1c7e2590d92/ttmp/2026/12/13/CTK-JS-APPS-009--general-purpose-native-ctk-js-compiler-for-real-world-benchmarks/sources/09-observe.json) illustrates how to combine an operation count with a CPU profile. It isolated one array expression, selected the same generic compilation path and kept inline caches disabled across two revisions. The earlier revision expanded the initializer into allocation and store operations. The later revision encoded constant rows in the image, made fresh arrays at runtime and evaluated the remaining computed rows through ordinary code.

| Backend input or observation | Expanded initializer | Constant rows in the image |
|---|---:|---:|
| Mid values | 23,483 | 2,639 |
| Assembly bytes | 556,159 | 63,267 |
| CPU samples inside the measured backend entry | 682 | 89 |
| Of those, including allocation | 277 | 34 |
| Of those, including instruction selection | 241 | 38 |

The input reduction is approximately 88.8 percent, computed as `1 − 2639 / 23483`. The revised compiler performs less work across several stages. These counts were collected in one Node-hosted process. The measurements do not predict a native speedup or identify the dominant operation for TypeScript. They motivate measuring the shape of the input to an expensive pass before changing the pass itself.

For the checker, the first experiment should retain its lexical dependencies and record values, blocks, spills and allocation rounds. For finalization, a different experiment can vary declaration count while holding the volume of constant data fixed, then vary constants at a fixed body count. If these two experiments isolate different costs, the implementation should address the dominant measured one and record what remains. The full application then supplies a behavioral comparison.

## The state that survives suspension

A normal call can keep temporary values in registers and its current stack frame. A generator invocation returns control to the caller while retaining the ability to continue later. An **activation** is the state belonging to that individual invocation. Two iterators created by the same source function can be at different instructions and can retain different values. The code is shared. The activation belongs to one iterator.

The following example exercises a case in which the next instruction alone is insufficient to explain the required behavior.

```js
function* example(n) {
  try {
    yield n
  } finally {
    yield n + 1
  }
}
const g = example(4)
console.log(JSON.stringify([g.next(), g.return(9), g.next()]))
```

I ran the example in Node 24.18.0 and passed the same source through CTK's `compileSource`, `translate` and `HostRuntime`. Both returned the following sequence.

```json
[{"value":4,"done":false},{"value":5,"done":false},{"value":9,"done":true}]
```

The first call yields 4. The second asks the generator to return 9. The language requires the enclosing `finally` to execute before that return completes. The cleanup itself yields 5. Control passes back to the consumer with the return of 9 still pending. Only the third request resumes the cleanup and completes the return.

The [host runtime](https://github.com/go-go-golems/compiler-toolkit/blob/407ced95fcb07db5f781c626689bd1c7e2590d92/apps/js/src/runtime.ts#L111) exposes an observation callback. The following is the recorded trace, with columns for phase, bytecode offset, suspension purpose and outcome. The frontend reported zero refusals and translation skipped zero functions.

```text
enter - - -
suspend 1 start -
resume 1 start next
suspend 31 yield -
resume 31 yield return
suspend 78 yield -
resume 78 yield next
leave - - return
```

The line `resume 31 yield return` records the request from the consumer. The line `resume 78 yield next` records a different incoming request. The return value 9 must therefore survive independently of the most recent incoming value. The frontend already generates the completion state required to traverse a finally block. The native implementation needs to preserve the translated values containing that state.

### From a graph to a persistent invocation

The [frontend suspension emitter](https://github.com/go-go-golems/compiler-toolkit/blob/407ced95fcb07db5f781c626689bd1c7e2590d92/apps/js/src/front/generate.ts#L207) assigns a site and emits paired suspend and resume instructions. The [Ign translator](https://github.com/go-go-golems/compiler-toolkit/blob/407ced95fcb07db5f781c626689bd1c7e2590d92/apps/js/src/translate.ts#L580) builds a dispatch from the saved site to the appropriate restore block. At suspension it supplies the context, parameters and a prefix of the bytecode registers to `frame_save`, then returns the accumulator. The resume block retrieves values through `frame_get`. The incoming mode determines how `frame_resume` continues.

APPS-011 proposes translating these operations into ordinary TJS and Mid operations that access a garbage-collected activation object. A public JavaScript entry allocates the object. A private step function accepts the object and runs until the next suspension, return or exception. A public function and a step have different calling conventions. Both require declared signatures before the streaming writer can generate indirect calls.

```mermaid
flowchart TD
    A[Call generator] --> B[Initialize parameters and suspend at start]
    B --> C[Request from iterator]
    C --> D[Restore activation and dispatch by site]
    D --> E{Outcome}
    E -->|yield| F[Save state and return iteration result]
    F --> C
    E -->|return| G[Complete and release saved references]
    E -->|uncaught throw| H[Close and propagate exception]
    E -->|await in async variant| I[Register promise reactions]
    I -->|reaction job| D
```

The heap representation solves a lifetime problem. The public caller's argument array may refer to temporary stack storage. Saving its address would allow the next invocation to overwrite the suspended function's arguments. Copy the needed values into owned storage. Initialize every field the collector scans before a subsequent allocation can trigger collection. Preserve references with the existing write barriers and clear unused slots when a later suspension needs fewer registers.

The [host frame operations](https://github.com/go-go-golems/compiler-toolkit/blob/407ced95fcb07db5f781c626689bd1c7e2590d92/apps/js/src/ir.ts#L421) distinguish a suspension from completion even when both produce `undefined`. This distinction belongs in the frame. Suspending with `undefined` allows another request to continue the function. Completing with `undefined` closes the iterator. An escaping exception must close the invocation, while a caught exception may continue through another yield.

The specialized [mapping iterator](https://github.com/go-go-golems/compiler-toolkit/blob/407ced95fcb07db5f781c626689bd1c7e2590d92/apps/js/runtime/iterate.rtq#L295) already implements an executing state, completion and iterator cleanup for one syntactic form. Supporting another special form could remove an individual refusal. Each additional recognizer would have to preserve the ordering and cleanup of its own restricted syntax. The existing graph expresses these decisions once. The proposal retires the specialized mapping path after the general path passes its behavior tests.

### Scheduling the next step

A synchronous generator advances when a consumer calls it. An async function resumes when a promise reaction runs. Both need saved state. They differ in who schedules the next step and where the resulting value goes.

```js
async function schedule() {
  console.log("enter")
  await 0
  console.log("resume")
}
schedule()
console.log("caller")
setTimeout(() => console.log("timer"), 0)
```

This small Node reference produced `enter`, `caller`, `resume` and `timer`, in that order. The value 0 requires no external work. Even so, continuing the body immediately at the await would print `resume` before `caller`. Reusing CTK's timer queue for all continuations would also lose the distinction between a promise job and a timer callback.

The native [main entry and timer code](https://github.com/go-go-golems/compiler-toolkit/blob/407ced95fcb07db5f781c626689bd1c7e2590d92/apps/js/runtime/js.rtq#L295) currently calls the script and then drains zero-delay timers. The proposed runtime adds a rooted first-in, first-out queue of promise jobs. Drain the queue to exhaustion after the script and after each timer callback. A job can enqueue further reactions, so processing just the jobs present at the beginning of a drain is insufficient.

An async generator adds a queue of consumer requests belonging to that invocation. Suppose a consumer issues two `next` requests while the generator is awaiting a promise. Resolving that promise should continue the first request until it yields or completes. The second request must wait its turn. A per-generator queue preserves request order, while the runtime job queue decides when runnable continuations execute.

For verification, compare observations at the language boundary. A useful case keeps an object reachable only from a suspended activation, triggers a moving collection and then reads the object's field after resumption. A second case interleaves two activations with different values. A third follows a rejected promise into a catch and a yielding cleanup. These tests exercise storage, scheduling and exception handling independently. Compiling a large library that never calls the rejected functions cannot substitute for them.

## Constructing the successor compiler

Let `B` denote the bundled JavaScript implementation of CTK. Let `C1` denote the compiler built while running CTK in Node. The bootstrap proposal asks C1 to compile B. The resulting compiler is `C2`. The executable used to compile an input is its producer. A build record must distinguish the producer from the artifact it produced.

```mermaid
flowchart LR
    B[Immutable compiler bundle] --> N[Node-hosted CTK]
    N --> C1[Native C1]
    B --> R[C1 builds a compiler target]
    C1 --> R
    R --> C2[Native C2]
    P[Unseen application] --> A[C2 builds an application]
    C2 --> A
    A --> E[Link and run]
    P --> O[Node reference]
    E --> V[Compare behavior]
    O --> V
```

Assembly generation, system linking and execution are separate boundaries. C1 can write complete assembly for B while producing an executable unable to consume application source. The simplest demonstration of a working C2 is to supply a new script after C2 exists, link its output and execute the resulting application. This tests the successor's input path, parser, lowering, emitter and ability to construct an application runtime.

### Why a compiler target needs explicit settings

The current [seed builder](https://github.com/go-go-golems/compiler-toolkit/blob/407ced95fcb07db5f781c626689bd1c7e2590d92/apps/js/tools/native-compiler/build.mjs) includes the option `stdin: true`. The runtime builder imports `fd_read` and installs the `readStdin` binding when requested. The [native entry](https://github.com/go-go-golems/compiler-toolkit/blob/407ced95fcb07db5f781c626689bd1c7e2590d92/apps/js/tools/native-compiler/entry.js) calls that binding immediately. The [streaming implementation](https://github.com/go-go-golems/compiler-toolkit/blob/407ced95fcb07db5f781c626689bd1c7e2590d92/apps/js/src/whole.ts#L2302) currently supplies garbage collector options to the runtime builder and leaves stdin disabled.

There are two different decisions. The first concerns how the compiler receives today's source. The second concerns the services tomorrow's generated executable may call. An ordinary application in this experiment must continue to see no compiler input binding. A successor compiler must receive it. Passing an explicit compiler-target choice to the driver preserves that distinction. Detecting a particular identifier in the source would couple program spelling to a runtime capability.

The host already supplies WASI argument access. APPS-012 proposes a small compiler-only binding for a target choice and propagation of that choice through the streaming path. The normal application remains the default. The script still arrives as bytes on stdin. Both generations use the same compilation machinery, with the runtime construction settings appropriate to the artifact they are producing.

Memory sizing has a similar dependency. The seed uses two equal regions of 1,008 MiB for copying collection. Their combined size leaves 32 MiB below the signed 2 GiB boundary. A successor built by a different code generation path can have a different static image. The actual image, root stack and collector metadata must fit alongside those two regions. Check the final layout and alignment before choosing the heap sizes. The earlier process's peak resident memory cannot tell us how many bytes of live data survived its last collection.

### A reproducible proof

The generation test should begin with immutable input bytes and separate output locations. The existing [wrapper](https://github.com/go-go-golems/compiler-toolkit/blob/407ced95fcb07db5f781c626689bd1c7e2590d92/apps/js/tools/native-compiler/ctk-js) checks the last assembly line before invoking the linker. A program can report an exception without a failing host exit code. A distinct output directory and a completion check prevent an old application from satisfying a new build by accident.

```text
Freeze B and record its digest
Build C1 using the existing Node-hosted builder
Run C1 on B with the compiler target selected
Check completion and link C2
Generate a fresh application
Run C2 on that application with ordinary runtime settings
Check completion, link and compare execution with Node
Repeat the registered application matrix under C1 and C2
```

A negative source case is useful as well. A malformed script should trigger the existing frontend diagnostic and prevent the wrapper from linking partial output. A positive case can combine a later-defined function, a captured variable, a caught exception and a Unicode value. The application can also check the absence of the compiler-only input binding. Together these cases reveal more about the successor than comparing two executable sizes.

Keep a receipt for each generation and application. It should identify the producer, source digest, runtime choices, refusals, completed stage and program output. A pair of identical outputs from C1 and C2 is valuable, but both compilers can share the same translation defect. The separate Node comparison supplies an independent reference. Conversely, a difference in register selection can change the assembly without changing the program.

## What the next three results should establish

The three designs have distinct completion criteria. A runtime may support a language operation and still compile it slowly. A compiler may be fast and still omit a runtime binding needed by the executable it generates. Keeping the claims separate makes each failure actionable.

| Design | Smallest useful evidence | Broader validation |
|---|---|---|
| [APPS-010](https://github.com/go-go-golems/compiler-toolkit/blob/407ced95fcb07db5f781c626689bd1c7e2590d92/ttmp/2026/12/13/CTK-JS-APPS-010--native-compiler-instrumentation-and-scalability/design-doc/01-measure-and-reduce-native-compiler-work-per-function-and-during-finalization.md) | Associate a long interval with an input and an operation, then measure the effect of a change | Repeat the TypeScript compilation with stage evidence and compare output when executable |
| [APPS-011](https://github.com/go-go-golems/compiler-toolkit/blob/407ced95fcb07db5f781c626689bd1c7e2590d92/ttmp/2026/12/13/CTK-JS-APPS-011--native-resumable-execution-for-javascript/design-doc/01-lower-generators-and-async-functions-through-shared-suspension-frames.md) | Preserve a pending return across a second suspension and collection | Exercise promises, delegation, asynchronous iteration and cleanup in both native compilation paths |
| [APPS-012](https://github.com/go-go-golems/compiler-toolkit/blob/407ced95fcb07db5f781c626689bd1c7e2590d92/ttmp/2026/12/13/CTK-JS-APPS-012--second-generation-native-ctk-bootstrap/design-doc/01-build-a-second-native-compiler-and-verify-it-on-unseen-programs.md) | Have C2 compile a previously unseen script into a working application | Compare the registered programs and additional package applications across generations and Node |

Start with the compiler measurements. The expensive body and the finalization interval have distinct inputs and deserve separate experiments. The generator trace provides an independent starting point for the language work. The bootstrap should proceed as soon as C1 can execute the compiler paths needed to produce C2. The resulting evidence will support a precise claim about JavaScript-to-native self-compilation while leaving the TypeScript bundler, system linker and native host explicit in the toolchain.
