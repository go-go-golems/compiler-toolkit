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
Summary: "One native CTK compiler passed 13 application comparisons and one input probe. TypeScript finalization remains open."
LastUpdated: 2026-12-13T10:50:25.353995827-05:00
WhatFor: ""
WhenToUse: ""
---

# Compiling unseen JavaScript with a native CTK compiler

A compiler that accepts its source on standard input can be tested with a program written after the compiler was built. This gives a precise experiment for the JavaScript frontend of Compiler Toolkit (CTK). Build the compiler once. Save the digest of the resulting native code. Supply each application to a new process running that code, assemble the result, execute it and compare its output with Node.

**Result.** One untrained native CTK compiler produced working x86-64 applications for all ten registered JavaScript programs at check size and for Mustache, Preact SSR and Markdown-it. Their output matched Node 22.23.5. A separate Unicode test also passed. The additional TypeScript compiler application reached the last source function. The runtime and final image remained unfinished when I stopped the run. No TypeScript output comparison was possible on this path.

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

`streamProgram` in `apps/js/src/whole.ts:2302` creates a runtime and an image. The image contains the JS objects, strings, builtin functions and shared function information needed at startup. A closure created during execution holds a reference to this information and its own lexical context. The record includes the JS name, formal parameter count, flags and a function-table index.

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

## Large initialization code inside a single body

The first streaming compiler completed Acorn and React SSR. The two applications still exposed an important limitation of the experiment. They exercise hundreds of functions, but the difficulty of compiling a program also depends on how much work the compiler must perform for the largest single function. The Markdown-it compiler process wrote the outer wrapper, then spent over nine CPU minutes without finishing the next body. TypeScript emitted 11 functions. I stopped these two exploratory attempts after saving their partial assembly sizes. This was an observation about progress at function boundaries. It did not establish the cost of an individual compiler pass.

I used the source parser independently to count syntax in the original bundles. `scripts/06-initializers.mjs` traverses child nodes, starting a new counter at each function. It records the largest number of direct function declarations in a single block, the largest object by number of properties, the largest count of array literals in any one function, and the largest single array by number of elements.

| Original input | Declarations in a block | Properties in one object | Array literals in a function | Elements in one array |
|---|---:|---:|---:|---:|
| Acorn | 42 | 77 | 5 | 634 |
| React SSR | 156 | 26 | 81 | 78 |
| Markdown-it | 118 | 16 | 1,570 | 1,315 |
| TypeScript | 4,289 | 2,244 | 422 | 1,538 |

These counts suggest two distinct kinds of work. Markdown-it includes a character-entity table made of nested arrays. A single array expression in source can denote many mutable JS objects. TypeScript declares a large number of named functions and exports values through objects whose properties contain expressions. Moving an arbitrary expression into immutable data would be wrong. Its evaluation may call user code, allocate closures or throw.

### Constant data with fresh object identity

The original array lowering allocated a new result and emitted a store for each element. It recursively produced the same sequence for a nested array. For a table of pairs with `n` rows the simple form requires one outer allocation, `n` inner allocations, `2n` stores into inner arrays and `n` stores into the outer array. That gives `4n + 1` runtime calls before accounting for the values themselves. The source for a large uniform table determines a large instruction graph, although every row uses the same construction algorithm.

The new TJS operation `array_recipe` represents the static data. The JS compiler identifies constant subarrays whose leaves are supported primitives or holes and stores their contents in the runtime image. A FixedArray is an internal, length-bearing sequence of tagged values. Entry zero encodes the elements kind. Each subsequent entry is a primitive, a special hole value or another FixedArray. The eligible source values cannot otherwise be FixedArrays. This gives the runtime a direct way to distinguish an inner table from a scalar.

```text
Image data for [[1,2], [3.5, ,4]]
   outer       [packed tagged, pointer A, pointer B]
   A           [packed small integers, 1, 2]
   B           [holey doubles, 3.5, the hole, 4]

At each evaluation
   allocate result with recorded kind and length
   for each element
       skip the hole
       recursively create a fresh child for a child table
       store each present value in the new array
   return result
```

`JSCloneArrayLiteral` in `apps/js/runtime/js.rtq:192` uses the existing allocator and literal-element stores. The image is shared. The result arrays are private to the evaluation. Mutating `a[0][0]` must leave a second evaluation `b[0][0]` unaffected. A missing index must continue to fail the `in` test even though reading it produces undefined. The test in `apps/js/test/stream-program.test.ts` checks these properties under forced collection. This technique changes the amount of generated code and preserves the required JavaScript allocations. It does not establish an improvement in execution time.

The first eligibility rule required the entire table to be constant. It passed the focused test and missed the actual table. A traversal of the array boilerplate at source offset 90,716 counted 1,313 arrays, 2,563 primitive values, 61 objects and three computed entries. The object entries alone were sufficient to exclude the table. I stopped that build's test matrix to correct the selection rule.

The revised rule represents mixed tables with placeholders. When the compiler finds a constant child array, it records the static children in the image. Ineligible rows initially hold undefined. The ordinary construction code fills the remaining object and mixed rows. The frontend's original bytecode still evaluates computed expressions in source order. Objects with mutable fields and BigInt elements do not enter the constant data representation. The revised regression test includes a nested object and a counter increment. It inspects the TJS for the new operation as well as comparing output. This matters because a test that checks results alone can pass when every input takes the previous path. The selection is in the no-inline-cache path shared by the generic build. The optimizing compiler can still use its existing specializations.

### Partitioning declarations without changing their bindings

Outlining means moving a region of code into a separate function and invoking that function where the original region executed. A function declaration has two distinct effects for this purpose. It establishes a binding in a scope, and it initializes that binding to a function object when execution enters the scope. Moving the whole declaration into a helper would put the name in the wrong scope.

`apps/js/src/front/outline.ts` operates before ordinary scope analysis. The transform leaves variable declarations in the enclosing function. A lexical helper creates the original functions and assigns them to those bindings. The assignment is performed before ordinary statements, including calls that appear before the original declarations. Subsequent assignments must still change the binding observed by closures. An anonymous function on the right of an assignment receives its inferred name from the normal frontend. Creating a named function expression instead could give recursive code an extra immutable binding of its own.

```js
// Original body, simplified to two functions.
function outer(x) {
  const initial = read();
  function value() { return x; }
  function read() { return value(); }
  value = () => x + 1;
  return [initial, read()];
}

// Shape of the transformation, with one group for illustration.
function outer(x) {
  var value, read;
  (() => {
    value = function () { return x; };
    read = function () { return value(); };
  })();
  const initial = read();
  value = () => x + 1;
  return [initial, read()];
}
```

At `x = 2` both calls to outer must return `[2,3]`. The helper creates new references to variables in the original function, so the normal scope pass chooses context slots for them. The transform also groups runs of simple var initializers, flushing them before intervening control flow. A directive prologue precedes the inserted calls. Asynchronous and generator bodies are excluded because moving a suspension point into an ordinary function would change its meaning.

For a plain object with many statically named data properties, the compiler can evaluate consecutive groups inside lexical helpers and spread their results into the final literal. Methods, accessors, computed properties and prototype setters take the existing path. They have additional requirements involving the identity of the object, property access or the timing of key evaluation.

The first group sizes use measured controls. React had successfully compiled a block containing 156 declarations and Acorn had successfully compiled a 77-property object. Those observations provide experimental starting sizes. They do not establish optimal cutoffs or bound the work in a single property expression. Across these four inputs the pass introduced 312 helpers into TypeScript and zero into the other three. TypeScript's largest remaining direct declaration count was 127. Its largest remaining object contained 491 properties. The count remains higher than 77 because the pass preserves ineligible objects.

The cost is additional closures, calls, temporary objects and captured variables. A later experiment could use the size of the lowered graph to choose partitions. It would need to account for the cost of making that measurement before the first graph has already grown too large.

### Measuring which path the compiler selected

`scripts/07-table.mjs` extracts the largest array expression from the same bundled source and surrounds it with a function. This isolates compilation of the expression. The test does not execute the extracted expression because several entries reference surrounding bindings. The diagnostic counts values and runtime calls after generic bytecode translation and TJS generation. The results are in `sources/07-table.json`.

| TJS observation | Expanded, inline caches on | Image data, inline caches off |
|---|---:|---:|
| Values | 16,397 | 1,376 |
| Calls allocating individual arrays | 1,456 | 64 |
| Explicit literal element stores | 4,356 | 189 |
| Clone calls | 0 | 4 |

Both paths run without type speculation. The first enables inline caches and the second uses generic calls, which also changes object-property lowering. The counts show that the table reaches the new operation and that the resulting graph is materially smaller. They do not isolate the cost of every change or predict elapsed time. The clone still performs work at execution time.

## Testing the installed compiler

The native tool and its wrapper live under `apps/js/tools/native-compiler`. The original ticket directory is `ttmp/2026/12/13/CTK-JS-APPS-009--general-purpose-native-ctk-js-compiler-for-real-world-benchmarks`. Run commands from the worktree root. The bundle and executables remain in ignored work directories. The receipt records their identities.

```sh
S=ttmp/2026/12/13/CTK-JS-APPS-009--general-purpose-native-ctk-js-compiler-for-real-world-benchmarks/scripts
batch bash "$S/01-build.sh"
batch bash "$S/05-driver.sh"
batch node --conditions=ctk-source "$S/02-programs.mjs"
node --conditions=ctk-source "$S/04-receipt.mjs"
```

The first step needs the workspace dependencies. The application inputs need the pinned Octane and package caches used by `tools/bench-js/programs.ts`, the APPS-001 npm dependencies and the benchmark Node release. The package fixture directory contains its own lockfile. The test runner uses the original benchmark driver and check-size constants for every program in `JS_WORKLOADS`. It separately bundles the four applications using the same drivers as APPS-001. Each invocation of the native process receives one file through standard input. It cannot use the previous invocation's runtime state.

To test a new script, set `S` as above, then invoke the installed compiler directly.

```sh
W="$PWD/$S/work"
printf '%s\n' 'function add(a,b){return a+b} console.log(add(20,22))' > "$W/example.js"
batch apps/js/tools/native-compiler/ctk-js "$W" "$W/example.js" "$W/example.so"
"$W/ctkc-wasi" "$W/example.so" example
```

The script computes 42. The shell command leaves both the assembler text and the linked shared object in the work directory. With malformed source the observed diagnostics were `compilation failed: SyntaxError: Unexpected token (1:9)` and `Compiler did not finish writing assembly`. The driver test verified that the linker produced no target.

### Why the reference runner matters

The initial runner used `node input.js` from a directory inside an ES module package. Octane Crypto contains an assignment to `setupEngine` without a declaration. A strict ES module rejects the assignment. The reference failed before CTK ran. `tools/bench-js/js/node-run.cjs` uses `vm.compileFunction` and invokes the resulting function with an undefined receiver. This is the source convention used by CTK. Under that convention the benchmark executes successfully. The corrected runner uses Node v22.23.5 and compares output bytes after checking the process status.

Replaying an old result requires verifying both the source hash and the actual compiler. The first set of streaming results included a Unicode test, nine registered workloads and two package programs that successfully ran. A separate control verified Crypto after the reference correction. No result from an older binary is counted in the final matrix. The helper `04-receipt.mjs` labels a record pending whenever its compiler digest differs.

## Results for the installed compiler

The build at `f513789` produced a 16,837,136-byte shared object. Its SHA-256 digest is `2561d24e075e234158ff1d5d96da8b225367e1e80e5278b60ccdfbf088dd702e`. The source frontend reported 4,377 functions, and whole-program lowering reported 4,376 compiled entries. Both numbers describe the compiler bundle. They include code for the compiler itself, independently of the number of functions in a submitted application.

Two diagnostics are worth preserving. The interpreter's `ctor` helper in `apps/js/src/classes.ts:29` uses `new.target` in an ordinary function. Source compilation refuses this occurrence. Class constructor syntax already follows a separate frontend rewrite. The interpreter's async iterator adapter `unwrap` in `apps/js/src/ir.ts:319` requires resumable execution. The whole-program lowering rejects this body. The compiler can compile programs without executing either interpreter helper. These observations do not establish general support for ordinary `new.target` expressions or suspension.

The following rows are correctness runs. An application passes when the native compiler writes complete assembly, the system linker accepts it, the native target exits successfully and stdout agrees byte for byte with the pinned reference. The function count comes from the source frontend in the native process. The assembly includes runtime code, tables and initial data. ELF size measures the linked target shared object, excluding the separate host and its support library.

| Input | Source bytes | Functions | Assembly bytes | ELF bytes | Compiler RSS in KiB | Node comparison |
|---|---:|---:|---:|---:|---:|---|
| unicode | 65,580 | 1 | 5,102,700 | 952,472 | 2,082,304 | Match |
| richards | 18,198 | 49 | 5,459,183 | 1,017,368 | 2,082,816 | Match |
| deltablue | 28,130 | 85 | 5,672,937 | 1,060,920 | 2,082,560 | Match |
| navier-stokes | 15,716 | 46 | 6,367,062 | 1,168,704 | 2,082,560 | Match |
| splay | 13,829 | 30 | 5,378,140 | 1,003,712 | 2,082,560 | Match |
| crypto | 50,331 | 142 | 9,483,010 | 1,728,576 | 2,082,688 | Match |
| acorn-parse | 505,784 | 367 | 11,324,508 | 2,265,136 | 2,082,688 | Match |
| react-ssr | 302,609 | 372 | 10,710,062 | 1,974,688 | 2,082,560 | Match |
| semver-many | 70,024 | 169 | 6,746,760 | 1,275,864 | 2,082,560 | Match |
| picomatch-many | 55,739 | 73 | 6,364,741 | 1,199,320 | 2,082,432 | Match |
| cookie-many | 7,266 | 14 | 5,322,067 | 994,368 | 2,082,560 | Match |
| mustache | 16,477 | 47 | 5,448,194 | 1,021,320 | 2,082,432 | Match |
| preact | 26,684 | 54 | 6,375,044 | 1,185,664 | 2,082,560 | Match |
| markdown | 253,361 | 297 | 10,953,939 | 2,075,640 | 2,082,688 | Match |

The ten registered programs cover five Octane tasks and five package tasks. Acorn produced the same syntax-tree census, including the same node counts. React SSR produced the checksum `5179 2944188655` at check size. Mustache, Preact and Markdown-it produced their expected rendered text. The Unicode probe is independent of the application count. None of these diagnostics listed a skipped target function.

The compiler build process peaked at 13,147,220 KiB, about 12.54 GiB. It ran in Node and built the compiler itself. The compiler processes for the rows above each peaked near 1.99 GiB RSS. A copying collector reserves two 1,008 MiB regions. The remaining 32 MiB below the signed 2 GiB boundary accommodate static data, the root stack and collector metadata in this build. A high-water mark close to the size of both regions is consistent with touching them over the course of several collections. RSS alone cannot identify the live objects at a given collection.

A second cost is visible in file sizes. The one-function Unicode probe generated a 952,472-byte shared object. This path compiles the runtime with its table of builtins intact. The original whole-program optimizer can perform reachability pruning using all the graphs at once. The baseline trades that information for the ability to release those graphs. Earlier results for an optimized, pruned target cannot be applied to the streaming baseline.

## What it means to compile TypeScript

The largest package has three distinct inputs. The first is the TypeScript implementation of CTK that esbuild bundles when building the native compiler. The second is the JavaScript distribution of TypeScript 5.9.3 together with a driver. This is the 10,364,987-byte source submitted to native CTK. The third is a small TypeScript module contained in a string inside that driver. The resulting native application receives this string in a call to TypeScript's `transpileModule`.

```text
CTK sources                -> compiler.so
compiler.so + JS bundle    -> assembly -> program.so
program.so + catalog.ts    -> ES2018 module text and diagnostic codes
Node       + same bundle   -> ES2018 module text and diagnostic codes
```

The APPS-001 driver defines an interface with a required price and an optional count. An exported function reduces an array of items to a total. The expression `x.count ?? 1` supplies a default. The requested output uses ESNext modules and ES2018 syntax. A comparison therefore exercises parsing, erasure of type declarations, rewriting of the nullish coalescing operator and printing of a module. The driver also prints the diagnostic codes. It has no filesystem project and requests no project-wide type checking.

The initial count of 21,748 functions grew to 22,060 after outlining. The compiler can enumerate all of them before it starts generating code. This figure measures the number of bodies considered. A separate count is needed for implementations available at execution time. In `apps/js/src/whole.ts:2341–2345`, a rejection of the root stops compilation. A rejected nested function retains its signature and receives a body that aborts with `ABORT.unsupported`. The message on standard error identifies it. There is no interpreter fallback for such a call. Preserving the signature lets the compiler represent a closure that is created but never invoked, which is common in large bundles.

### Where the TypeScript run ended

The first attempt with this compiler binary ended on SIGTERM. The retry ran from 12:23 to 13:41 local time. This interval describes a development session on a shared host, not a controlled benchmark. The compiler wrote 175,440,125 bytes of assembly, ending at `__ctkw_f22776`. The file contained 22,043 completed bodies. Seventeen nested functions required suspension and were rejected during lowering. Their names, including iterator helpers and asynchronous plugin loaders, appear in `sources/10-typescript-partial.json`. The counts account for all 22,060 declared functions. No source function was refused by the parser.

The last visible label appeared at 13:28:02. The process was still spending CPU with no further output at the time of the wrap-up. I interrupted the batch command at 13:41:15. Exit 130 describes that action. After the source loop, `streamProgram` must finish the runtime image, GC tables and declarations, place roots in runtime code, generate its machine code and emit shared data. The last label bounds the problem to the interval before the next emission. The available observations cannot identify the exact operation. Without the completion marker the driver cannot link the file. Whether the driver would execute a rejected function is unknown.

An earlier result uses the same input digest. In CTK-JS-APPS-005 the Node-hosted compiler selected the 1,655 functions observed during training from 21,748 original bodies. That executable ran and matched Node. Its receipt is `CTK-JS-APPS-005/sources/native.json`. Selection removes much of the compilation work and limits what the resulting program can do. The current experiment requires a reusable compiler with no such prior execution. It remains an open comparison for this one package.

## Diagnosing a long interval without output

An assembly file is an incomplete progress indicator. Consider a function that needs a large set of virtual registers. Its last visible predecessor might have finished minutes earlier. The source frontend, root placement, instruction selection and register allocation can each do work while the file length stays fixed. In `packages/backend/src/x64/module.ts:247–276`, the writer receives the text only after allocation, stack slot coalescing and emission of the body. The earlier whole-module path waited even longer, until all the text was ready.

In the interrupted attempts, Acorn reported that it had reached x64 emission and used more than 325 CPU seconds. Markdown-it wrote 584 bytes and used over nine CPU minutes. TypeScript wrote 58,644 bytes for eleven functions and used over six CPU minutes. I stopped those processes. Exit status 143 recorded the stop. There was no reported heap exhaustion or register allocator convergence error. A debugger attach to the first Acorn process failed. The observations do not distinguish a long finite computation from repeated work that makes no progress. The later builds changed the size and lifetime of intermediate representations, so their completion alone cannot identify the earlier expensive pass.

Four observations answer different questions.

| Observation | Question answered | Existing implementation |
|---|---|---|
| Function identifier and stage on entry | Which operation started most recently? | `tk.instrument` before event and `tk.stage` in `packages/toolkit/src/instrument.ts:147–175` |
| Value count before the pass and self time on return | How does pass cost change with function size? | `tools/bench-js/compile-time.ts:120–151` |
| Allocation rounds, moves, spills and slots | Did the allocator repeatedly rewrite the function? | `packages/backend/src/common/regalloc.ts:148–179` |
| Samples in the compiler and change in collection count | Did compilation spend its time executing compiler algorithms or runtime services? | `compiler.so` symbols, `names.json` and `apps/js/runtime/gc.rtq:138–139` |

The existing toolkit hooks observe steps that actually enter the toolkit. I installed `tk.instrument` around `compileSource`, `translate` and generic `speculateWhole` for a two-function example. The resulting TJS contained both functions. The instrument saw zero events. Introducing an explicit `tk.stage` produced one event. Handwritten operations need explicit boundaries. In the x64 emitter the local clock already runs around allocation, but the streaming branch writes the body without adding its statistics to the module's array. Retaining every module in the trace would defeat the lifetime change. A small observer can copy the scalar counts as each function finishes.

For native sampling the process of interest is `ctkc-wasi compiler.so compiler`. The ELF contains local symbols such as `__ctkw_f236`. In this build `names.json` identifies function 236 as `CollectGarbage`, 7835 as `streamProgram#direct` and 9364 as `streamX64#direct`. Those names describe the code running in the compiler. The current input function lives in the compiler's data. Joining the two requires a record of the input function and stage active at the time of a sample. A trace of the generated application's execution answers a different question.

### A specific function in TypeScript 5.9.3

The first run of the final binary stopped with status 143 while writing the TypeScript application. It had emitted 12,991 bodies. The batch script uses 128 plus the signal number when it receives SIGTERM and can also propagate the status of a child process. In this case no peak RSS file or new harness result was completed. The source of the signal is unknown. I preserved the partial assembly and started the same command again. Neither invocation enabled a profiler.

During the retry the file stopped growing at 75,042,513 bytes. The last completed label was `__ctkw_f7319`. At 12:46:55 local time the process reported 23 minutes 13 seconds of CPU time over 23 minutes 17 seconds elapsed. The assembly length stayed fixed from 12:44:45 through at least 12:48:53. The earlier partial file extended beyond that byte position, so it provided a direct way to inspect the next function while it was still being compiled. The retry subsequently emitted the same five body sizes.

The symbol names follow declaration order. `compileTree` in `apps/js/src/front/generate.ts:51–87` iterates the function map returned by scope analysis. `streamProgram` declares functions in that order. This input had zero source refusals. Each lowering refusal reserves its original index, although the compiler emits the abort body later. The first user label was 717. Subtract 717 from the label to get the zero-based index in the scope map after class lowering and initializer outlining. To reproduce the lookup, run `node --conditions=ctk-source "$S/09-labels.mjs" 7319 7320 7321 7322 7323`. Counting emitted labels alone would be off by twelve at this point.

| Label | TypeScript function | Line in bundle | Line in typescript.js | Assembly bytes | Lines | Call sites |
|---|---|---:|---:|---:|---:|---:|
| 7319 | `resolveHelpersModule` | 100096 | 93341 | 5,526 | 229 | 17 |
| 7320 | `checkGrammarModifiers` | 100103 | 93348 | 936,407 | 35,477 | 1,027 |
| 7321 | `reportObviousModifierErrors` | 100426 | 93664 | 3,549 | 156 | 13 |
| 7322 | `findFirstModifierExcept` | 100431 | 93669 | 3,148 | 141 | 12 |
| 7323 | `findFirstIllegalModifier` | 100435 | 93673 | 22,507 | 1,018 | 99 |

The span starts at the assembly `.type` directive and ends after `.size`. Counts of `call` instructions include runtime, exceptional and cold paths. They measure static code expansion. They say nothing about how often TypeScript executes this code in the test. The corresponding JavaScript function checks decorators and modifier combinations, tracks state such as the most recent `async` and `override` modifiers, and reports errors on specific tokens. Even a three-line TypeScript input incurs this compilation cost because CTK generates the application before it runs it.

There are two relevant ways to reduce the cost of large functions. [V8's Sparkplug](https://v8.dev/blog/sparkplug) generates initial machine code by walking bytecode directly. CTK's generic mode disables speculation but still builds multiple graphs, places precise roots and allocates registers. A direct baseline could avoid much of that work at the cost of another implementation of calling, exceptions and root handling. [Go's SSA builder](https://go.dev/src/cmd/compile/internal/ssagen/phi.go) retains the representation and selects a different algorithm for placing merge values in large functions. For CTK the simpler first experiment is to measure which pass dominates `checkGrammarModifiers`. If its cost comes from repeated allocation rounds, the relevant comparison is between allocators. If the cost precedes selection, replacing the allocator would miss the cause.

### A replay with one input expression

I extracted the array at byte 90,716 of Markdown-it and placed it inside `function table() { return … }`. An earlier comparison changed both the handling of arrays and the inline cache setting. The replay keeps inline caches off for both revisions and calls the same `streamX64` backend. It loads the application sources from Git at `3d2384a` and `f513789`, in that order, in a single Node 24.18.0 process. It stops when the table's code has been emitted. The expression refers to bindings in the original program so this replay addresses compilation only.

```sh
batch node --conditions=ctk-source --cpu-prof --cpu-prof-dir="$S/work" \
  --cpu-prof-name=table.cpuprofile "$S/08-observe.mjs"
```

| Observation within the table | Expanded literals | Mixed array recipes |
|---|---:|---:|
| Mid values passed to x64 | 23,483 | 2,639 |
| Assembly bytes for this function | 556,159 | 63,267 |
| Samples with `emitTable` on the stack | 682 | 89 |
| Samples including `allocate` in `regalloc.ts` | 277 | 34 |
| Samples including `run` in `select.ts` | 241 | 38 |
| Samples including `emitFunction` in `emit.ts` | 42 | 10 |

The toolkit observer saw legalization, selection and dead code elimination. Its enclosing stage also accounted for work outside these events. In the original case, 431.39 ms of 846.51 ms were outside those three events. The CPU profile makes that interval more legible. Of 682 samples with `emitTable` on the stack, 277 included register allocation. The selector accounted for another 241. Printing the function's instructions accounted for 42. To reproduce these counts, locate each `emitTable` node in the profile's `nodes` array in recording order and sum `hitCount` over the subtree rooted at the named frame. The last three groups are inside the total. They do not cover every sample.

Representing much of this expression as data removed about 89% of the Mid values that the backend previously processed. That is evidence of a smaller compilation problem across several passes. The measurements come from one instrumented replay under Node, with a shared backend and possible warmup effects. Only the larger input had hundreds of samples. The replay cannot attribute a percentage of the original native process's CPU time to register allocation. It does identify two operations worth sampling in the native compiler.

## How far the bootstrap goes

Each bootstrap test asks which compiler executes a particular operation. APPS-004 ran the JavaScript frontend natively. APPS-006 emitted working x64 code for integer operations. APPS-007 ran whole-program lowering for a fixed script inside a native process and produced a 314-function Mid module. APPS-008 moved x64 assembly generation into that process. APPS-009 removed the fixed input and training requirement and used a single installed compiler for unrelated programs.

The next stronger claim would require this compiler to process its own bundled implementation, link a second compiler and use that second compiler on fresh inputs. This study never produced such a second compiler. Node still runs esbuild and CTK to make the initial compiler. The installed compiler can then take a closed UTF-8 script through parsing, IR construction and x64 generation without running Node. The external assembler, linker and WASI host remain part of the workflow.

## Evidence and review order

The ticket stores small, inspectable receipts. The generated assembler files, native binaries and source bundles stay in the worktree. Source locations below refer to the implementation at `f513789`.

| Question | Starting point |
|---|---|
| What did the first compiler do? | `sources/01-first-probes.json` and `sources/02-rebuild.json` |
| Which compiles were interrupted? | `sources/03-interrupted.json` and `sources/04-streaming.json`, together with diary steps 5 and 9 |
| Which helpers were introduced? | `scripts/06-initializers.mjs`, `sources/05-initializers.json` and `apps/js/src/front/outline.ts:82` |
| What does the native host read? | `apps/js/runtime/stdin.rtq:4` and `apps/wasm/src/native/wasi-host.c:356` |
| Where does a body become temporary? | `apps/js/src/whole.ts:2302` and `apps/js/src/rtq/lib.ts:190` |
| What keeps tagged values valid? | `apps/js/src/rtq/gc.ts:231` and `packages/mid/src/opt/gcroots.ts:167` |
| Which code writes the machine instructions? | `packages/backend/src/compile.ts:138` and `packages/backend/src/x64/module.ts:188` |
| Did the literal transformation run? | `sources/07-table.json` and `apps/js/test/stream-program.test.ts` |
| Did one compiler match Node? | `sources/06-final.json`, `scripts/02-programs.mjs` and `scripts/oracle.mjs` |

The final receipt lists TypeScript as pending because the harness never received a completed compiler result. The partial receipts `sources/08-terminated.json` and `sources/10-typescript-partial.json` record the two different interruptions. The table replay in `sources/09-observe.json` measures compiler work independently of those jobs.

A reviewer can start with the small native tests before attempting the full build. The input test uses the actual WASI reader. The streaming test first runs the compiler under Node to isolate the code generation algorithm, then runs the resulting native program. The application matrix exercises an additional layer by running the compiler itself as native code. Each layer narrows the possible explanation for a failure.

## What to measure next

The most useful next change is a small set of stage events in the streaming compiler. Start with the current function and its graph size, followed by boundaries for image construction, GC layout, runtime lowering, selection and emission. Reuse the toolkit observer for entry and exit and the existing allocation counters on return. Emit scalar summaries on the diagnostic channel so tracing does not retain the graphs the compiler is trying to release. A final stage that never returns still has an entry record.

Begin with the two cases that already exposed long intervals. Compile the modifier checker in isolation to study a large branch-heavy function. Exercise runtime finalization with a large declaration and constant table independently of the cost of those bodies. The first concerns the shape of an individual graph. The second concerns work shared across the program. A second full TypeScript run is informative once an observation can distinguish the costs.

### Later

- Measure native CPU samples by stage before choosing a cheaper allocator or a different baseline compiler.
- Complete the TypeScript link and compare its actual output before expanding suspension support for this driver.
- Test a second compiler generation with independent programs once the cost of compiling a compiler is practical.
- Collect comparable time and live-memory measurements separately from these correctness checks.
