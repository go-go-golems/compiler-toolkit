---
Title: From JavaScript source to native whole-program assembly
Ticket: CTK-JS-APPS-008
Status: active
Topics:
    - testing
    - tooling
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/wasm/src/native/build.ts
      Note: Native linker
    - Path: repo://packages/backend/src/compile.ts
      Note: Backend entry
    - Path: repo://packages/backend/src/x64/emit.ts
      Note: Immediate encoding
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T09:52:58.024491016-05:00
WhatFor: ""
WhenToUse: ""
---

# From JavaScript source to native whole-program assembly

## The problem and the experiment

A compiler is itself a program. The JavaScript implementation of CTK can run inside Node, where V8 supplies the JavaScript language and Node supplies such services as opening files. CTK can also compile JavaScript into a native program with its own JavaScript runtime. Bootstrapping here means using the first compiler to produce a native copy of a particular compiler entry point, then asking that copy to compile another program. Every operation performed by the copy has to work in CTK's runtime.

The input for this experiment is one closed, synchronous script, fixed at packaging time. The machine is Linux x86-64. We use the source frontend, disable inline caches and optional backend optimization, and use the same nonthrowing import configuration as the preceding ticket. We train on the same input. The compiler executable only needs the functions selected for this route.

```js
function twice(x) { return x+x; }
console.log(twice(21))
```

The observable requirement is a successful process that writes the three bytes 34 32 0a in hexadecimal. The implementation requirement is equally important. The native compiler must produce assembly for the top-level script, its functions, runtime and initial memory. The host may package and build the compiler, assemble and link its output, and run the result. The host must never fill in a missing portion of the target assembly. These constraints distinguish this milestone from two earlier experiments.

| Ticket | Work performed in the native compiler | Remaining host responsibility |
|---|---|---|
| APPS-006 | Whole script through typed JS, or a separate integer export through assembly | Supply the caller for that export |
| APPS-007 | Whole script through standard Mid | Read Mid, select instructions, allocate registers, emit and link |
| APPS-008 | Whole script through x64 assembly | Assemble, link and launch |

A passing run would establish that the backend executes in CTK. Compiling the compiler's own sources as the target would be a separate test. The size of that target and the number of new code paths it exercises are different.

## Follow the two programs

The build has two inputs at different times. First, the host reads the TypeScript implementation of the compiler. A packager removes types, resolves imports and bundles JavaScript. Then the resulting native compiler parses the small JavaScript program printed above. Confusing these inputs produces misleading memory numbers and misleading claims about self-compilation.

```text
Build on Node
  compiler sources + rtq texts + constant tables
    -> bundle and run for coverage
    -> selected JavaScript functions
    -> CTK whole-program build
    -> compiler.so

Run without Node
  ctkc-wasi + compiler.so
    -> parse source of twice and its caller
    -> Ign -> TJS -> Mid and module description
    -> machine IR -> allocation -> x64 assembly
    -> program.s

Use platform tools
  cc + program.s + libctkwasm
    -> program.so
  ctkc-wasi + program.so
    -> stdout compared with node -e
```

A shared object is a loadable unit of native code and data. The WASI host starts the program and supplies external operations such as writing bytes. The emitted code uses CTK's native runtime conventions. The module description gives the host enough information to instantiate the generated program. The presence of a WASI API does not imply that a WebAssembly interpreter executes the arithmetic.

### Source, Ign and typed JavaScript

`apps/js/src/front/generate.ts` implements `compileSource`. It produces bytecode functions for the script and the named function. The bytecode records operations such as reading a variable, calling a function and adding values. The frontend also reports functions whose source it cannot represent. `translate` in `apps/js/src/translate.ts:390` builds a graph for each selected function. The result is Ign, an intermediate representation whose operations retain JavaScript semantics. An intermediate representation is a data structure on which the compiler can transform code.

The meaning of `+` depends on its operands. A compiler that always emits integer addition would mishandle strings and numbers outside the signed integer range. `speculateWhole` in `apps/js/src/whole.ts:136` constructs typed JavaScript IR, called TJS. It can use type information from callers when a function has a known set of calls. The previous module offers a concrete way to see the consequence. Its `twice#direct` body contains a conversion from signed int32 to double, then a floating-point add and return. The argument is an integer here. An addition of two such arguments can exceed int32.

```text
typed argument x
      |
      v
f64.convert_i32_s
      |     |
      +--+--+
         v
      f64.add
         |
        ret
```

This sketch omits the entry block. The complete body also has a call and jump. Do not infer the calling convention of every function from the sketch. The program contains both a typed entry and a JavaScript call entry. The latter takes the JavaScript calling convention, including the receiver and argument list.

### Why Mid includes a module

Mid is the shared, lower-level representation of typed operations and control flow. Each value in static single assignment form has one definition. A block has parameters. A jump to the block supplies an argument for each parameter. This makes data movement at a join explicit and gives the allocator enough information to handle multiple predecessors.

`compileWhole` in `apps/js/src/whole.ts:1361–1484` returns two complementary objects. `p.ir` contains the functions, including compiled runtime code. `p.shell` describes the module, including signatures, tables, memory, initial data, exports and names. An instruction referring to a global or a function index is meaningful in the context of that description. Passing only the graph would lose the data required to run it.

The runtime is written in rtq, a typed language for operations on JavaScript values and their heap layouts. The normal compiler reads its source, checks types, lays out objects and lowers builtins to Mid. The bundle packages those texts and the precomputed bytes for large decimal powers. Its own image builder still writes the actual target image. The compiler then places GC roots so that allocating calls can update references when the copying collector moves objects. The backend must preserve those memory effects.

## Reading the backend

Start at `packages/backend/src/compile.ts:76–133`. The backend receives the in-memory graph and description directly. The standard Mid serialization boundary from APPS-007 is unnecessary here. Writing and immediately reading several megabytes would allocate another copy and would require more runtime functions.

```ts
const target = compileMid(p.shell, p.ir, {
  target: 'x64',
  opt: false,
  importsThrow: false,
})
console.log(target.asm)
```

The following stages still run with optional optimization disabled. Each one has a separate correctness obligation.

1. **Legalization** rewrites operations into forms the target selector accepts. An x64 overflow predicate can remain available for a branch that tests the overflow flag. The mode skips optional passes such as vectorization. A compiler that merely prints Mid operations has performed none of the subsequent work.
2. **Selection** uses `packages/backend/src/x64/select.ts` to express each operation with machine-specific constraints. The value of a constant, sign extension and available addressing modes determine which forms are legal. The result is machine IR. Its operands may still refer to values without physical registers.
3. **Allocation** in `packages/backend/src/common/regalloc.ts:148` assigns storage. It computes which values are live together and which registers may be used. Arguments and call results impose fixed locations. Two-address operations tie a result to an input. A value that cannot stay in a register needs a spill slot or another way to reconstruct it.
4. **Emission** in `packages/backend/src/x64/module.ts:172` iterates over functions, invokes allocation and uses `x64/emit.ts` to turn assigned instructions into assembler text. It also emits callable entries, constant data and the descriptor at `module.ts:454`. The latter uses TextEncoder for name bytes and represents words with assembler directives.

Consider a jump that passes two arguments to a successor. After allocation each source may occupy a register needed as a destination for another argument. A sequential pair of moves can overwrite one of the inputs. The edge code must implement a parallel copy. The allocator tries to assign matching locations to avoid moves. It must preserve the values even when this optimization fails.

```text
successor requires     a in R1, b in R2
predecessor has        a in R2, b in R1
safe movement          save R1, copy R2 to R1, restore saved b to R2
```

This is an illustrative constraint, not a recorded instruction trace. See the discussion at the start of `common/regalloc.ts` and the edge copy implementation in `common/edges.ts`.

## The first concrete requirement

The compiler running on CTK uses CTK's implementation of BigInt. APPS-007 introduced signed magnitudes through the full uint64 range, exact comparisons of two BigInts, negation, narrowing and decimal printing. A word used by the target program is data to the compiler. The native compiler's ability to print an exact word and the processor's ability to execute the eventual instruction are separate requirements.

I inspected the standard Mid produced by APPS-007. [The input census](../sources/input.json) counts definitions before selection. Of 5,530 i64 constants, 5,227 are nonzero and 39 fall outside the union of signed and unsigned 32-bit ranges after signed 64-bit normalization. These counts establish that wide values occur. They do not predict the final number of move instructions.

`packages/backend/src/x64/emit.ts:575–585` chooses an encoding for a constant. A 32-bit register write zeroes the high half. A 64-bit move with a signed 32-bit immediate sign-extends it. For example, the unsigned word 4,294,967,295 must produce zero in its high half, whereas −1 must produce ones. Both have the same low 32 bits.

```text
normalize to signed 64 bits
if destination is 32 bits
    use low 32 bits
else if zero
    clear destination
else if positive and below 0x100000000
    write the 32-bit register
else if between -0x80000000 and 0x7fffffff
    use sign-extended immediate
else
    materialize the full 64-bit word
```

The existing source computes powers of two with BigInt exponentiation. The simplest change is to spell fixed boundaries as exact literals. It preserves the numeric decision and avoids general BigInt arithmetic. ES2019 bundling converts those literals into constructor calls that CTK already executes. Review other occurrences such as signed division and address displacements. Checked access code can add two BigInts. Do not generalize from its presence in the source to its execution under these options. Use observed calls and a native failure to decide what else is required.

## Implementation and validation plan

Use the existing APPS-007 source packaging and training procedure. Factor reusable functions out of the scripts where their behavior matches. Keep the entry explicit so the machine-code producer is easy to audit. No runtime flag should switch between host code generation and native code generation.

```text
train
    package compiler entry with runtime and constant resources
    collect entered source ranges under Node
    discard output, retain bundle hash and selected IDs
build
    verify bundle hash, translate selected compiler bodies
    require all selected bodies compiled
    build compiler.so using the host CTK backend
generate
    execute compiler.so in a fresh WASI host
    direct its stdout to program.s
    require a normal exit
check
    link program.s with the existing runtime
    run program.so using the WASI host
    require successful exit and equal stdout to Node
```

### Interfaces to inspect during review

| Operation | Source | Check |
|---|---|---|
| Bundle the runtime | APPS-007 `scripts/01-train.mjs` | Only source and constant resources enter the bundle |
| Select bodies | `apps/js/src/translate.ts:390` | Include main and distinguish omitted from skipped |
| Lower the script | `apps/js/src/whole.ts:1361` | Both main and twice were compiled |
| Generate assembly | `packages/backend/src/compile.ts:76` | Pass shell and IR from the same compile |
| Assemble and link | `apps/wasm/src/native/build.ts:55` | Use linkArgs directly on the native output |
| Launch | `apps/wasm/src/run/native.ts:25,70` | Inspect exit code, stderr and stdout |

Training obtains function ranges with the Node Inspector. CTK's method positions may start at the parameter list where V8 starts at the method name. As in APPS-007, associate a range with the first source function it encloses and include synthetic class bodies. The standalone executable contains no Node callback for missing functions. Keep the observed refusal list separate from the selected set. A successful build of a subset is useful only if the actual run reaches the end.

### Memory and failure isolation

The previous native compiler used two 512 MiB semispaces. One is active and the collector copies survivors to the other. Start with those settings because the previous default growth policy ran out of destination space. Machine IR, allocation structures and assembly strings add new live data. If the run exhausts the heap, measure the active stage and survivor bounds before changing capacity. Preserve signed address bounds in the runtime.

Collect peak RSS separately for the host builder and native producer. RSS describes resident pages. It includes code, live objects, unused portions of touched memory and runtime bookkeeping. Neither peak is a time measurement. Comparing these two processes as if they compiled the same input would be invalid.

- A training failure is a problem executing the bundled JavaScript in the selected host context. Check globals such as TextEncoder.
- A selected lowering failure identifies a compiler function that cannot run natively. Inspect the original source position and the selected body.
- A native exception or trap occurs after the compiler is built. Locate the responsible operation before broadening the runtime. The APPS-007 GDB script explains the heap globals.
- An assembler error can be the result of a diagnostic on stdout. The only allowed producer output is assembly.
- A wrong answer after linking requires inspecting the generated call, data and descriptor, even if the final numeric addition is correct.

### Decisions and limits

A separate native backend process consuming APPS-007 Mid would isolate backend bugs but require a Mid input reader and leave the integrated compiler untested. Prefer direct composition. An export-only arithmetic program is cheaper but omits the runtime and caller. An optimizing build introduces many additional passes and makes diagnosis harder. Use the preceding run's backend settings. A custom assembler would duplicate platform tooling and would test a different deliverable.

Run the complete workload through `batch`, one job at a time. Store generated sources and binaries in the ticket's ignored work directory. Retain small receipts in `sources`. The acceptance criterion is execution. Instruction order and binary identity are free to change.

## Later

- Compile the compiler as target input after establishing body coverage and memory requirements for that larger workload.
- Extend coverage to optimized backend passes and other targets in separately measured configurations.
- Revisit collector growth if the working set repeatedly exceeds usable space.
- Generalize BigInt arithmetic when an exercised operation requires it.

## Implementation outcome

The integrated run at `92a3abd` completed on Linux x86-64. The compiler emitted 2,997,331 assembly bytes. The linked command wrote `42` followed by one newline, matching Node. GDB observed the direct call and its return, then the same value tagged at the console boundary. The APPS-007 runner now delegates to `train.mjs` and `build.mjs` alongside it.

Run these commands in sequence from the repository root. The second is an optional diagnostic tied to this build's function numbering.

```sh
S=ttmp/2026/12/13/CTK-JS-APPS-008--bootstrap-native-whole-program-x64-assembly/scripts
batch bash "$S/05-bootstrap.sh"
batch bash "$S/06-call.sh"
```

See [the report](02-how-a-native-javascript-compiler-generated-the-code-for-its-own-runtime.md), [the final receipt](../sources/result.json) and [the disassembly and observations](../sources/direct.txt).
