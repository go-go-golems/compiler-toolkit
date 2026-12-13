---
Title: Compiling unseen JavaScript with a native CTK compiler
Ticket: CTK-JS-APPS-009
Status: active
Topics:
    - testing
    - tooling
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T10:50:25.353995827-05:00
WhatFor: ""
WhenToUse: ""
---

# Compiling unseen JavaScript with a native CTK compiler

A compiler that accepts its source on standard input can be tested with a program written after the compiler was built. This gives a precise experiment for the JavaScript frontend of Compiler Toolkit (CTK). Build the compiler once. Save the digest of the resulting native code. Supply each application to a new process running that code, assemble the result, execute it and compare its output with Node.

The earlier bootstrap compiled a single example, `function twice(x) { return x + x; }` followed by a call that printed 42. The compiler implementation, the text of the example and a record of which compiler functions had run all participated in that build. Removing the text and removing the record are independent changes. A compiler that accepts a filename could still lack the implementation of a feature which no example used during its construction.

This report follows the two programs that exist during compilation. The **compiler** is a large JavaScript program obtained by bundling CTK's TypeScript sources. The **target** is the script the user wants to compile. Both use the same object model, JavaScript runtime and x86-64 backend. They have different memory layouts, different entry points and different lifetimes. Confusing their costs would make a memory comparison difficult to interpret.

## What runs on the host

The build starts under Node. The small entry in `apps/js/tools/native-compiler/entry.js` imports CTK's frontend, the lowering code and the native backend. esbuild resolves those imports from the workspace. Two compiler resources normally come from the host. The first is the source for the runtime builtins, expressed in CTK's runtime language, rtq. The second is a collection of numeric conversion tables. `bundle.mjs` makes both resources available in memory. A new target requires no filesystem API inside the generated compiler.

The builder performs the ordinary whole-program compilation of this bundle. The resulting ELF shared object is loaded by `ctkc-wasi`. This small host links the runtime support library, establishes memory and supplies input and output functions with the WASI calling convention. WASI describes how code calls the host. The instructions executed here are native x86-64 instructions.

```text
Build on the development machine
    Node + esbuild + compiler sources + runtime resources
        -> compiler.js
        -> CTK source frontend and whole-program lowering
        -> x64 assembly -> system assembler and linker -> compiler.so

Use the installed compiler
    source.js -> fd_read -> ctkc-wasi compiler.so
                                  |
                                  v
                              program.s
                                  |
                           system assembler + linker
                                  |
                                  v
                       ctkc-wasi program.so -> stdout

Check independently
    node source.js -> expected stdout
```

The comparison uses Node twice for separate reasons. It builds the initial native compiler and supplies an independent answer for each workload. It also runs the automation that prepares original benchmark inputs. Once those inputs exist, the command-line compiler and the target can run without Node. The system assembler and linker remain part of the toolchain. A self-rebuild would add a further experiment in which this native compiler compiles its own entire bundle.

The input domain is a bundled UTF-8 script that runs within the synchronous language features and builtins CTK supports. Examples that use npm packages first pass through the existing bundling step. A target cannot import arbitrary Node packages at execution time. Filesystem operations, the Node module loader and the Node event loop are outside the services provided by this command.

## An input stream crosses two representations

The native host reads bytes. JavaScript indexes strings in UTF-16 code units. A character outside the Basic Multilingual Plane takes four bytes in UTF-8 and two code units in UTF-16. The host can divide those four bytes between any two calls. The reader must carry the partially decoded scalar value across calls. Treating the end of every read as the end of the input would change otherwise valid programs.

The implementation in `apps/js/runtime/stdin.rtq` requests one WebAssembly page of bytes at a time. The size sets the capacity of the transfer buffer. A partial read has the same interpretation as a full one. The function records the number of remaining continuation bytes, the bits collected so far and the minimum scalar value for the encoded width. The minimum rejects overlong forms. A valid scalar must also be outside the surrogate range and at most U+10FFFF.

```text
while the host returns bytes
    for each byte
        update the current UTF-8 sequence
        if the sequence is complete
            validate the scalar
            append one or two UTF-16 units to scratch storage
    choose the narrowest valid string representation for these units
    append the string to the result
at EOF require that no sequence is incomplete
```

One byte can finish a four-byte sequence begun during the preceding read. That single byte then produces two UTF-16 units, which explains the extra unit of scratch space. An allocation can move either buffer. The reader reconstructs the WASI vector of raw addresses before every host call.

The first implementation created a two-byte string while decoding the bytes. The heap verifier stopped it with `broken rule 4`. CTK stores a string in a one-byte representation whenever every unit fits in a byte. A sequential two-byte string has to contain at least one wider unit. An allocation that occurred during error handling exposed a partially initialized string to the verifier. The corrected code holds unclassified units in a ByteArray and allocates the string only after choosing the representation. The focused test places the first byte of a four-byte character at the last position of the transfer buffer. It also checks invalid encodings with collection forced at every allocation.

`WholeOptions.stdin` controls both the host import and the JS global. The compiler enables them. Ordinary targets retain their existing interface. The boundary probe asks `typeof readStdin` in the target itself, so it detects accidental exposure of the compiler's own input facility.

## Why a handler in Acorn exposed a compiler dependency

The source frontend in `apps/js/src/front/generate.ts:47` parses a script, analyzes scopes and produces a bytecode program. Each function has a stable identifier within the program. The bytecode uses an accumulator for intermediate expression results, virtual registers for other values, a constant pool and a table of exception handlers. The handler table associates a range of instructions with the block that receives an exception.

`translateFunction` in `apps/js/src/translate.ts:416` turns this bytecode into Ign, a graph of basic blocks and values. Each operation in a basic block executes in sequence. A branch ends the block. A later operation that uses a value from one of several predecessors receives it through a block parameter. The translator maintains these definitions while constructing the control flow.

Consider the operations required to evaluate `o.n` inside a try block. Reading a property of null throws. The result of a failed read cannot flow into the rest of the expression. The handler must see the pending exception and recover the context saved on entry to the protected region.

```text
               load property n, with exception handling
                                 |
                           catch_branch
                          /            \
                  handler              continuation
                read exception          use result
```

The previous translator wrapped its builder in a JavaScript Proxy when a function had a handler table. The proxy intercepted access to builder methods and added an exceptional successor to operations that could throw. This dependency was invisible in the original example. The native compiler stopped with `ReferenceError: Proxy is not defined` while compiling both Acorn and TypeScript. The failing code belonged to the compiler's translation of protected operations.

Ign already defines the set `THROWING` from operation effects. The revised translator creates a builder view with overrides for exactly those operations. Outside a handler range an override forwards directly. Inside the range it adds the exception attribute, terminates the block with `catch_branch` and continues in a fresh block. The original builder remains responsible for the cursor and source locations. This change avoids implementing the entire observable behavior of Proxy to intercept a finite set of compiler methods. Application code requiring general Proxy semantics still needs separate language support.

## The lifetime of a compiler graph

After the handler correction, Acorn translated and lowered 367 functions. The last diagnostic was `emitting x64`. The compiler had used over 325 CPU seconds without writing any assembly when I stopped the attempt. I stopped a second attempt on TypeScript after it had printed `translating 21748`. The compiler exited with status 143 in both cases because I sent SIGTERM. Neither process reported heap exhaustion. Without a stack sample the observations cannot identify the precise source of the CPU cost.

The code does identify a retention problem. The original driver created an Ign module for every function, passed the complete module to `compileWhole` and retained its Mid graphs through instruction selection. The backend built a complete set of machine graphs, allocated registers, assembled arrays of text lines and returned a string. An empty output file was compatible with normal progress anywhere in that sequence. An intermediate representation (IR) is the data structure on which a compiler pass operates. A JS instruction may generate many machine operations, and each graph carries its values, blocks, use lists, control-flow edges and metadata.

The original path supports profiling, type inference across calls and direct specialized function entries. These capabilities benefit from retaining more than one function. For the current experiment the compiler can use a simpler calling convention. Every closure receives its own function object, a receiver, the target of construction, an argument count and a pointer to the argument vector. Values crossing the boundary remain tagged. The callee's implementation can be generated independently once that interface and its index are known.

```text
Transient data for a source function
    bytecode -> Ign -> TJS -> Mid -> x64 -> allocation -> text
                 |      |      |       |          |
             release at the end of this function's compilation

Shared data for the program
    bytecode, function signatures and indices, object image,
    runtime, pooled constants, symbols and final module descriptor
```

TJS is CTK's typed JavaScript IR. Calling `speculateWhole` with `types: false` uses its existing generic translation. Generated operations still have representations. A tagged JavaScript value and an integer argument count have different calling conventions. The option removes the whole-program number analysis and direct specialization. Inline caches are disabled in the baseline and object construction begins with the default estimate of zero extra properties. The normal object implementation grows storage as needed.

The smallest change to the original backend would have emitted one machine function from a complete Mid module. That would still retain every input function at translation time. The streaming version starts the temporary unit at a single bytecode function. This design also explains which data remains large. `compileSource` still parses and generates bytecode for the entire input. Each individual function has to fit through all its own passes. A large entry function that creates a namespace or initializes every exported declaration can dominate one iteration.

## Module identity before body emission

`streamProgram` in `apps/js/src/whole.ts:2265` creates a runtime and an image. The image contains the JS objects, strings, builtin functions and shared function information needed at startup. A closure created during execution holds a reference to this information and its own lexical context. The record includes the JS name, formal parameter count, flags and a function-table index.

The compiler reserves all user function indices before generating a single user body. Consider a call to `later` in a function `read`, where the declaration of `later` comes second. The compiler knows the uniform signature and how to create the closure. The assembler resolves the code label when it processes the complete output. Neither function's graph has to stay live to resolve the other one's name.

```text
runtime = createRuntime()
for each bytecode function f
    reserve f's entry signature and table slot
    allocate the function information record in the image
writer = startX64(runtime.describe())

for each bytecode function f
    translate f into a fresh Ign module
    produce generic TJS for this function
    lower into a new Mid fragment with shared declaration metadata
    remove unreachable blocks
    place precise GC roots at possible collection points
    legalize, select, allocate and write this body

finish the image, GC layout and runtime functions
emit runtime functions and the final module descriptor
write a completion comment
```

Three identifiers play distinct roles. The frontend function identifier distinguishes equally named JavaScript functions. A module index identifies a code entry after the imported functions. A table slot identifies a callable target at runtime. `RuntimeModule` maintains separate maps for name lookup, signature interning and table slots. This prevents repeatedly scanning a growing array when a program declares thousands of functions.

`RuntimeModule.describe` produces a shell with the signatures, global types and table structure for code generation. The first version describes the interface. The final one is produced by `finish` after the last literal has entered the image. The root stack starts after the image, and card-table and heap addresses depend on where the image ends. Generating the write barrier at the original provisional addresses would make a later store mark the wrong memory. Initialization data therefore belongs in the final descriptor. The backend checks for missing and duplicate function indices and checks that the layout size has stayed fixed.

## Garbage collection across a fragment boundary

A copying collector moves live objects. A machine register containing the old pointer becomes invalid after collection. Before a call that can collect, the compiler places live tagged values on a root stack. The collector updates that stack, and the generated code reloads the values afterward. This is separate from saving machine registers across a call. A perfectly preserved register could contain an obsolete address.

In the full module, `keepGcRoots` can analyze direct calls to determine which callees may reach the collector. A fragment contains only one function. The absence of a callee's definition cannot prove that it does not allocate. The isolated case in `apps/js/src/rtq/gc.ts:231` passes an empty collector list to the existing precise mode. Under `packages/mid/src/opt/gcroots.ts:167` this treats every internal call as potentially collecting. Root identity and liveness remain precise. The change can generate extra root stores at calls that in fact never collect.

The focused test in `apps/js/test/stream-program.test.ts` calls a later-defined function, then uses an object that was live across that call. The callee performs an allocation and reads a property. With a null argument, the read throws and the catch block uses the same saved object. Running the generated program with heap verification and collection at every allocation checks both paths. The test compares the observable result with Node.

## Instruction selection, emission and the last line

The existing x64 selector converts legalized Mid values into machine operations. Register allocation assigns locations and introduces spill slots when necessary. The emitter resolves machine operands, chooses local labels and writes GNU assembler text. `startModule` in `packages/backend/src/x64/module.ts:188` owns the module-wide pools and labels. The original compiler collects text and statistics. `streamX64` in `packages/backend/src/compile.ts:138` hands completed bodies to a writer and releases per-function allocation data. Both use the same instruction emitter.

A successful process exit alone is insufficient. The JS runtime's `RunMain` catches uncaught JS exceptions and can return normally after printing an error. A file can also contain thousands of valid instructions and still lack the module descriptor. The native entry writes the assembler comment `# ctk-js complete` only after finalization. The command-line driver checks the last line before calling the system toolchain. The diagnostic runner checks the same suffix with a positional read. A probe of the six bytes starting at byte two of AGENTS.md returned `AGENTS`. This permits the check without loading hundreds of megabytes of assembly into the runner.
