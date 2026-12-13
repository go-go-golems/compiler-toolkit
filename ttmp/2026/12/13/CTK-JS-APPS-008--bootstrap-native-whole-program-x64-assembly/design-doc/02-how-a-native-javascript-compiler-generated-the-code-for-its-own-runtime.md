---
Title: How a native JavaScript compiler generated the code for its own runtime
Ticket: CTK-JS-APPS-008
Status: active
Topics:
    - testing
    - tooling
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/12/13/CTK-JS-APPS-008--bootstrap-native-whole-program-x64-assembly/scripts/01-train.mjs
      Note: Native backend entry
    - Path: repo://ttmp/2026/12/13/CTK-JS-APPS-008--bootstrap-native-whole-program-x64-assembly/sources/direct.txt
      Note: Observed direct call and return
    - Path: repo://ttmp/2026/12/13/CTK-JS-APPS-008--bootstrap-native-whole-program-x64-assembly/sources/elf.txt
      Note: ELF function and file sizes
    - Path: repo://ttmp/2026/12/13/CTK-JS-APPS-008--bootstrap-native-whole-program-x64-assembly/sources/result.json
      Note: Native run receipt
ExternalSources: []
Summary: "An x64 bootstrap traced from source to a 22-byte direct function, with ELF attribution and a measured pass-ordering experiment."
LastUpdated: 2026-12-13T10:00:31.222410756-05:00
WhatFor: ""
WhenToUse: ""
---

# How a native JavaScript compiler generated the code for its own runtime

A debugger stopped at the entry of a JavaScript function. The low 32 bits of the third integer argument register contained 21. At the return address, the low double in a floating-point register contained 42. A third stop, at the entry of the console builtin, showed the first argument in memory.

```text
direct input EDX = 21
direct return XMM0 low double = 42
ConsoleLog argc = 1, argv[0] = 0x0000002a00000000
42
```

The program that produced these observations was short enough to read in one line.

```js
function twice(x) { return x+x; } console.log(twice(21))
```

The last word is 42 shifted left by 32 bits. The argument, the result and the value supplied to the console each obey a different representation rule. All three rules were implemented by a native compiler that was itself written in TypeScript, bundled as JavaScript and compiled with the same JavaScript compiler.

This article follows two executions. The first is the native compiler generating a complete x86-64 assembly file. The second is the resulting program computing and printing a number. Following both explains why a program with one addition required 314 generated functions, why the compiler needed exact 64-bit integers, and why the successful run still leaves an important self-compilation experiment open.

> [!summary]
> CTK-JS-APPS-008 moved instruction selection, register allocation and assembly emission into the native CTK JavaScript compiler for a fixed, trained input. The compiler produced 2,997,331 bytes of assembly. The platform assembler and linker produced a 591,000-byte shared object. The command exited normally and matched Node byte for byte. Node still built and trained the compiler. The generated compiler did not rebuild itself.

## 1. Identify the program under test

The word *compiler* can refer to a set of sources, a running process or a generated executable. All three appear during bootstrapping. Keeping track of which program is executing resolves an apparent contradiction. If Node ran the backend during this experiment, how can the experiment demonstrate that CTK ran the backend?

There are two separate invocations of the backend. The first runs on Node and generates the executable that will act as the compiler. The second runs inside that executable and generates code for `twice`, its caller and the runtime required by that caller. The intermediate files have different producers, sizes and consumers.

| File | Producer | Size in bytes | Consumer |
|---|---|---:|---|
| `compiler.js` | Host packaging | 2,257,739 | Training and host CTK frontend |
| `compiler.s` | CTK backend on Node | 60,787,671 | System assembler and linker |
| `compiler.so` | Host tools | 11,973,032 | First native WASI host invocation |
| `program.s` | CTK backend running natively | 2,997,331 | System assembler and linker |
| `program.so` | Host tools | 591,000 | Second native WASI host invocation |

A shared object holds machine code and data that a process can load. Here the process is `ctkc-wasi`, CTK's native host. It instantiates a module, resolves imports, locates the exported entry and calls it. WASI supplies the program's external interface, including output. The processor executes native instructions for the body of `twice`. We will inspect their encoding directly.

```mermaid
flowchart TD
    Sources["CTK compiler sources, runtime texts, table bytes"] --> Bundle["Packaged JavaScript"]
    Bundle --> Coverage["Training under Node"]
    Coverage --> IDs["Entered function IDs"]
    IDs --> Build["Host CTK build under Node"]
    Bundle --> Build
    Build --> Compiler["compiler.so"]
    Compiler --> Producer["Native WASI process"]
    Input["Embedded twice program"] --> Producer
    Producer --> Assembly["program.s"]
    Assembly --> Link["Assembler and linker"]
    Link --> Target["program.so"]
    Target --> Execution["Native WASI process"]
    Execution --> Actual["Actual stdout"]
    Input --> Reference["Node reference execution"]
    Reference --> Expected["Expected stdout"]
    Actual --> Compare["Compare bytes"]
    Expected --> Compare
```

Training needs special attention. It runs the compiler entry on the host to identify functions that the particular input exercises. That execution also generates target assembly. The console supplied to training counts its bytes and discards the string. The only persistent selections are function identities and metadata. The native producer later writes a new file through an independent process. The linking script accepts this file as its sole program text.

This distinction is testable. After building the compiler, `03-generate.sh` changes to its work directory and invokes `./ctkc-wasi ./compiler.so compiler`, directing stdout to `program.s`. The executable receives no path to host-generated target code. The subsequent JavaScript check calls the system compiler driver with `linkArgs` and the assembly file. It never calls `compileMid` or `compileToSo` for this file. The division of responsibility is visible in the scripts.

### Three experiments with different claims

An earlier test in APPS-006 lowered an integer function and invoked its export from a host harness. It proved that native execution could drive a backend on a limited graph. The harness supplied the argument and interpreted the returned value. It never needed to implement JavaScript's global lookup of `console`.

APPS-007 kept the complete caller. The native compiler parsed and lowered the program and constructed its runtime and initial memory. It stopped at a serialized intermediate representation. A process running on Node read the module and performed code generation. This gave us a known module with a readable record of each block and value.

APPS-008 kept the script and configuration but passed the in-memory module directly to the backend. This is the smallest experiment that includes the whole caller and the backend in a single native compiler process. Repeating the integer-only test would exercise neither the program image nor the difficult transition from a typed arithmetic result to a dynamically dispatched method call.

## 2. What a complete compilation must preserve

The expression `console.log(twice(21))` constrains the order of operations. JavaScript evaluates the receiver and resolves its property before evaluating the arguments. Looking up a property can run a getter. An exception there would prevent the argument from being evaluated. Even when the receiver happens to be an ordinary builtin, a compiler needs a reason to use a different order.

The emitted top-level function in this run first creates a closure for the function declaration. A closure associates executable code with its surrounding environment. The script then calls `LoadGlobal` to obtain the console, calls `GetProperty` to obtain its log method, retains the receiver and callable, and invokes the direct entry of `twice`. Finally it converts the result into a general JavaScript value and calls `CallFunction`.

```text
_start
  CreateClosure for the script
  RunMain
    main#call
      FunctionContext
      CreateClosure for twice
      LoadGlobal       -> receiver
      GetProperty      -> callable
      twice#direct(closure, receiver slot, 21)
        FunctionContext
        convert and add
      convert result to tagged value
      CallFunction(callable, console, ..., argc=1, argv)
        ConsoleLog
          FormatArguments
          WriteString
```

The names come from assembler aliases and the function metadata of the preceding Mid experiment. The tree summarizes the successful control flow. Several intermediate runtime calls are omitted. The GDB stops directly establish the argument, return and console values. The remaining structure comes from reading the code.

### Source and the first two representations

CTK's frontend in `apps/js/src/front/generate.ts` parses source and constructs bytecode functions. Bytecode is a sequence of operations over an abstract execution state. The frontend reports source constructs it cannot represent. A second step, `translate`, converts individual functions into explicit control-flow graphs in a representation called Ign. An operation such as addition still describes JavaScript semantics. Depending on the operands, addition might require conversion, concatenation or numeric arithmetic.

A control-flow graph consists of blocks of operations and edges describing possible transfers between blocks. A value defined by an operation can be used by a later operation. The graph records the relationship explicitly. To express a choice between two possible incoming values, a successor can take a block parameter and each incoming jump can supply an argument. This convention is useful later when those values occupy different registers.

Typed JavaScript IR, abbreviated TJS, records more specific facts about the computations. The type analysis in `apps/js/src/numbers.ts` distinguishes a signed 32-bit integer from a general JavaScript Number. It also accounts for unknown values. In this example the compiler sees a function whose calls it controls. This permits a direct entry taking a machine integer for the declared argument.

The result deserves separate analysis. Suppose the argument may be any signed 32-bit integer. Doubling 2,147,483,647 yields 4,294,967,294. A signed 32-bit add would wrap, while a JavaScript Number represents this result exactly. Doubling any integer in the input range is exact in binary64. The observed graph uses a double result. A compiler with stronger information about this exact call could transform it further. The purpose of the experiment was to preserve the existing unoptimized backend configuration.

### Mid and its module description

Mid is shared by several frontends. A function in Mid contains typed values, memory operations, control flow and calls. A separate module description supplies the context in which indices and data addresses have meaning. In the source, these two objects are `p.ir` and `p.shell`. Their relationship matters when reading a call. A function index is a number in one particular module. Looking up the same number in the compiler's own module would identify an unrelated function.

The Mid file from APPS-007 records the following signature and operations for `twice#direct`. The notation below gives the values names and omits serialization details.

```text
fn twice#direct(closure: i64, receiver: i64, x: i32) -> f64
  entry
    context = call FunctionContext(closure)
    jump body
  body
    d = f64.convert_i32_s(x)
    sum = f64.add(d, d)
    ret sum
```

The original file gives the direct function index 313 and the context lookup index 168. It has three formal parameters even though the source declares one. Closure and receiver occupy the first two positions. The explicit source argument occupies the third. The context value is unused by the arithmetic. The retained call has consequences for register allocation that become visible in the disassembly.

A complete module also contains the initial heap image. Objects such as strings, builtin functions and prototypes need addresses and relationships before a JavaScript instruction can load them. The image builder writes these objects into byte arrays using layouts derived from the runtime declarations. The module supplies initial data, a function table, globals, imports and exports. The x64 emitter turns those into a descriptor, constants and native code. Omitting the descriptor would leave the native host without the information needed to instantiate the command.

## 3. The two JavaScript runtimes

The native compiler is a JavaScript program from the point of view of CTK's runtime. Its own objects include arrays of instructions, maps of values, strings of assembler text and descriptions of heap classes. It also constructs a second runtime for the target. The target needs different objects, such as a console, a function object for `twice` and a representation of the number 42.

The runtime source language is called rtq. It describes heap classes, typed operations, builtins and macros. The compiler reads and checks the bundled texts. Class information determines field offsets and the pointer fields that garbage collection must visit. The runtime lowering code produces Mid bodies. `apps/js/src/whole.ts` builds an image and joins the selected runtime code and JavaScript functions in one module.

```mermaid
flowchart TD
    A["Compiler process heap"] --> B["Parsed rtq and class layouts"]
    A --> C["JS function graphs"]
    B --> D["Runtime Mid bodies"]
    B --> E["Target image bytes"]
    C --> F["Target JS Mid bodies"]
    D --> G["Module description and functions"]
    E --> G
    F --> G
    G --> H["x64 backend in the compiler"]
    H --> I["Linked target loaded later"]
    I --> J["New target heap initialized from data"]
```

A pointer in the compiler's heap cannot be used directly by the target process. The image builder encodes addresses in the target's linear memory. The generated module carries the bytes from which that memory is initialized. The target then allocates new objects in its own heap. This accounts for much of the apparent size difference between the source script and the emitted assembly.

### Resources that can be prepared in advance

Some work is independent of the input. Decimal conversion uses large tables of powers. The generators require arithmetic wider than one machine word. APPS-007 split the generators from the per-image registration code. During packaging, the host uses the same generators to create the four fixed byte sequences. The compiler bundle can then instantiate these resources with typed arrays.

The distinction between data and generated program matters here. A precompiled runtime graph would eliminate a sizeable part of what the native compiler was supposed to demonstrate. Packaging the rtq texts and numeric tables still requires the compiler to parse those texts, derive layouts, assign addresses, emit runtime code and arrange collection. The input script determines the rest of the module.

### References across collection

A copying garbage collector can move a JavaScript object. If a live reference exists only in a machine register when collection starts, the collector must have some way to find it and the program must use the updated value afterward. CTK's JS lowering makes live tagged values visible through roots. `keepRoots` runs before the final removal of dead functions in `compileWhole`.

The top-level function provides an example. Looking up a property or preparing a boxed argument can allocate. The method and receiver must remain usable across those operations. In the assembly, offsets into the runtime's root stack are used to save tagged words. The generic call also receives an argument array in linear memory. This memory is distinct from the processor's call stack, which stores return addresses, saved registers and temporary values.

The distinction explains why two superficially similar stores have different meanings. A store at `[rsp + 0]` in the caller temporarily holds a double. A later store through `[r15 + r13]` writes the tagged argument into linear memory. Moving the former into a register might be a local code-quality improvement. Removing the latter would change what the generic callee can read.

## 4. A backend running inside its own frontend's language

A backend has to represent values its source language may not conveniently express. CTK writes its backend in TypeScript and ordinarily executes it in a JavaScript environment supporting arbitrary-precision BigInt. The native JavaScript runtime used for this experiment supports a much smaller domain. This produces a practical design question. Which integer operations does the backend genuinely require to emit this program?

The backend must preserve all the bits of a 64-bit immediate. For example, 9,223,372,036,854,775,807 is the largest signed 64-bit integer. Converting it through binary64 loses a low bit. The emitted assembly actually contains `movabs rax, 9223372036854775807`. A printer that first converted that number to a JavaScript Number could select the wrong sign or produce the wrong literal.

APPS-007 implemented a heap object with a uint64 magnitude and a separate negative flag. It handles the minimum signed value and the maximum unsigned value. The runtime canonicalizes zero and supplies decimal formatting, exact comparisons of two BigInts, negation and narrowing. The source frontend still rejects raw BigInt literals. The ES2019 bundler supplies constructor calls, which this runtime accepts. The distinction between the representation of a number in the compiled JavaScript source and its representation in the resulting target code is essential.

### Four expressions in the emitter

A fixed upper bound for a 32-bit unsigned integer is 2 raised to the power 32, exclusive. Computing that expression at run time with BigInts calls for exponentiation. It has precisely one result. The exact literal `0x100000000n` expresses the same bound with no exponentiation.

The production diff in `packages/backend/src/x64/emit.ts` changes four lines. It replaces the limits in the signed displacement test, the unsigned and signed immediate tests and the signed lower clamp for a 64-bit conversion. The comparison directions and inclusive or exclusive endpoints remain unchanged. There is no separate compiler-specific instruction selector.

```ts
const n = BigInt.asIntN(64, BigInt(value))
// Within the 64-bit destination case
if (n === 0n) return emit(/* clear the low register */)
if (n > 0n && n < 0x100000000n) return emit(/* 32-bit write */)
if (n >= -0x80000000n && n < 0x80000000n)
  return emit(/* sign-extended immediate */)
return emit(/* full immediate */)
```

This is abbreviated pseudocode. Three nearby numbers reveal what an implementation has to preserve.

| Mathematical value | Desired 64-bit bits | Consequence |
|---|---|---|
| −1 | `ffffffffffffffff` | Sign extension gives the desired high bits |
| 4,294,967,295 | `00000000ffffffff` | A 32-bit destination write clears the high half |
| 4,294,967,296 | `0000000100000000` | Neither short form expresses this word |

The order matters. A positive integer fitting both short ranges takes the unsigned write path. The same test applied only to the low bits of a negative value would produce an incorrect nonnegative result. The normalization at the beginning ensures signed range comparisons have a precise meaning.

### Count definitions and instructions separately

The APPS-007 Mid file contained 5,530 `i64.const` definitions. Of these, 5,227 were nonzero. Normalizing each value to a signed 64-bit integer and applying the union of the two short ranges left 39 wide definitions. The final assembly here contains 61 `movabs` lines. The two numbers describe different objects.

An IR constant is a definition with zero or more uses. A machine instruction is a particular instance of materializing or using a value. The selector can use an immediate directly in another operation. Allocation can choose to recompute a constant near a use. Emission can also introduce constants for code that implements a more complex operation. The difference of 22 is therefore not a count of any single transformation. Attributing individual instructions would require preserving and following the origins through selection and allocation.

The same distinction applies to unsupported operations. The source tree includes code to combine BigInts for checked addresses and to handle SIMD values. Seeing an operator in that tree is insufficient evidence that this compilation executes it. The successful run establishes coverage for the chosen options. Acceptance of arbitrary backend inputs would require independent evidence.

## 5. From a graph to an instruction stream

The backend starts with `compileMid(p.shell, p.ir, options)`. The caller chooses `target: 'x64'`, `opt: false` and `importsThrow: false`. Disabling optional optimization keeps the experiment comparable to the previous one. It still exercises the core backend. The representation of a call, the location of a value and the assembly encoding of an immediate must be decided in every build.

### Legalization and selection

Legalization replaces operations with forms a target can implement. The target may retain a high-level operation when it has a corresponding instruction or instruction sequence. In `packages/backend/src/compile.ts`, x64 can keep overflow predicates for branches that use processor flags. The ordinary optional optimization sequence is skipped for this build.

The selector then produces machine IR, a graph of operations specific to the target. It records register classes, fixed argument registers and constraints on which operands must share a location. Consider a double add. Its mathematical description can use an independent destination. The two-address form used here updates the destination operand. If the old input is still needed later, the compiler may have to copy it. In `twice` the same converted value supplies both inputs and its old value has no further use.

### Allocation and calls

A live value is one whose current contents may still be read. Two live values that need independent contents at the same point cannot occupy the same register. The allocator represents these conflicts in an interference graph. Nodes may correspond to a physical register or to values that must share one location. Physical registers fixed by an instruction or calling convention constrain which assignments remain possible.

Register allocation tries to assign nonconflicting locations while eliminating avoidable copies. If two values connected by a move can occupy the same register, the allocator may coalesce them. A value that cannot remain in a register may be stored in a stack slot and later reloaded. A cheap constant can sometimes be reconstructed instead. `packages/backend/src/common/regalloc.ts` exposes separate counts for spills and rematerialization. This run recorded no such counts, so a particular stack store cannot be attributed to register pressure solely from its presence.

A call is an especially useful point to inspect. The caller must place arguments where the callee expects them. Registers designated as caller-saved may be overwritten. A value used on both sides must survive. The direct body of `twice` receives its argument in EDX and calls `FunctionContext` before doing arithmetic. The generated code preserves the argument in RBX and preserves the caller's old RBX on the stack.

### Block parameters and parallel copies

At a control-flow join a block's parameters may occupy locations different from the corresponding values supplied by a predecessor. The assignments have simultaneous semantics. Suppose a predecessor has the first value in register B and the second in register A. Its successor expects them in A and B respectively. Moving B to A first would destroy the second value.

```text
before       A = second     B = first
save         temp = A
transfer     A = B
restore      B = temp
after        A = first      B = second
```

`common/edges.ts` implements the general case. A critical edge joins a predecessor with several outgoing edges to a successor with several incoming edges. Unconditionally inserting the required copies at either endpoint could execute them on another path. `splitCriticalEdges` creates a place on the edge itself. After allocation, `edgeCopyPlace` selects the position and `sequentialize` orders the copies, breaking cycles with temporary storage. This example explains the mechanism. It does not assert that `twice` required a cycle.

### Emission and the module descriptor

`packages/backend/src/x64/module.ts` indexes the selected functions by module function index. It visits each definition, splits critical edges, chooses register constraints, allocates registers, coalesces stack slots and calls `emitFunction`. The emitter then writes the entry conventions, read-only data, module descriptor and storage for the runtime context. The last step joins the lines into one assembly string.

Names that are suitable as assembler symbols can become aliases. In the recorded output, `.set FunctionContext, __ctkw_f168` identifies the helper called by the direct function. `twice#direct` contains a character outside the emitter's accepted identifier pattern. Its native symbol is numeric. The earlier module metadata and the call site together identify the relevant body. Numeric identities are local to this build.

The descriptor writer uses TextEncoder to obtain name bytes. During training the sandboxed Node context has to receive that constructor. During native compilation the JavaScript runtime supplies it. This is another distinction between the two processes. Supplying an API to the training context tells us nothing about whether native execution will find it.

## 6. Read the emitted code alongside the live values

The shared object contains the following disassembly. Addresses are offsets displayed by objdump for this artifact. The processor may load the object at a different address. The instruction bytes and offsets below come from `sources/direct.txt`.

```text
51320  53               push    rbx
51321  48 89 d3         mov     rbx,rdx
51324  e8 37 6a fe ff   call    FunctionContext
51329  0f 57 c0         xorps   xmm0,xmm0
5132c  f2 0f 2a c3      cvtsi2sd xmm0,ebx
51330  f2 0f 58 c0      addsd   xmm0,xmm0
51334  5b               pop     rbx
51335  c3               ret
```

The complete body occupies 22 bytes. Only one instruction adds two values. The other seven instructions implement calling conventions, the retained context lookup, register preparation, conversion and return. This is a static instruction count. It excludes the instructions executed inside the helper and says nothing about elapsed time.

### Entry and preservation

The caller contains the sequence below. It has already placed the closure in RDI and retained the receiver and method of the outer call.

```asm
mov edx, 21
mov esi, 2177
call __ctkw_f313
movsd QWORD PTR [rsp + 0], xmm0
```

The direct function's declared argument is in the third integer argument position. Writing EDX supplies its low 32 bits. At the breakpoint on the first instruction, GDB reported `EDX = 21`. The compiler retains this argument in RBX across the call to `FunctionContext`. Reading EBX after the call retrieves the signed integer input for conversion.

`xorps` clears XMM0. `cvtsi2sd` converts the signed 32-bit operand into a scalar double, and `addsd` adds the low double to itself. The return uses XMM0. The diagnostic at the return program counter showed 42. This observation distinguishes the live floating-point result from the integer argument passed into the function.

### Why a nearby entry intentionally aborts

The preceding function, `__ctkw_f312`, loads abort reason 6 and calls `ReportAbort`. The earlier Mid identifies it as `twice#call`. Its presence might appear to indicate a partial compilation. The decision comes from `apps/js/src/whole.ts:1564`, where `defineAdapter` checks the representations of the declared arguments after the closure and receiver.

A normal uniform entry reads a dynamic argument list and can supply undefined for omitted arguments. A closed function with an untagged parameter is assumed to have only direct callers. For such a function the uniform entry is intentionally unreachable. CTK emits an internal abort so that a violation of the call analysis is observable. The actual caller at assembly line 106667 selects function 313. The breakpoint confirms that choice. Nothing in this result proves the same analysis correct if another program exposes the closure to an unknown caller.

### From XMM0 to an argument slot

The dynamic console builtin accepts JavaScript values. It cannot assume that its argument is an unboxed double just because this caller produced one. The caller therefore converts the returned value into CTK's tagged representation.

In the selected layout a tagged word occupies eight bytes. A small integer, called a Smi in the runtime, stores a signed 32-bit payload in the high half and zeroes the low half. A floating-point value that cannot use this representation requires a heap number. The choice has to preserve JavaScript number semantics.

```text
chooseRepresentation(d)
    i = convert d to a candidate signed int32
    if converting i back to double differs from d
        return a heap number containing d
    if d is unordered in the comparison
        return a heap number containing d
    if i equals zero and d has the negative sign bit
        return a heap number containing d
    return signExtend(i) shifted left by 32
```

The actual implementation includes the target-specific conversion and exceptional cases. The pseudocode highlights the final decision. A quiet NaN fails the ordered comparison. Negative zero requires a separate sign check because it compares equal to positive zero. Converting both to the same integer would lose information that JavaScript can observe.

The recorded caller executes code containing `cvttsd2si` to form a candidate, `cvtsi2sd` to convert it back and `ucomisd` to compare. The small-integer block contains `movsxd rax, edx` followed by `shl rax, 32`. The alternative block reserves 16 bytes and writes a heap number. For the value 42 the integer representation suffices.

```text
mathematical value          42
low 32-bit integer          0x0000002a
target tagged argument      0x0000002a00000000
```

A breakpoint at the entry of `ConsoleLog` reported one argument and precisely that word. In the recorded native convention ECX contains the count, R8D the linear-memory offset and R15 the memory base. The diagnostic reads eight bytes from the sum. The builtin formats the arguments and appends a newline before writing to descriptor 1. The final program output in the direct run and the trace was 42.

### What these breakpoints establish

The GDB script stops at the native host after the module is loaded. It installs a temporary breakpoint on the first instruction of the direct function. Before that instruction pushes RBX, the machine stack already contains the return address deposited by the caller's call instruction. A temporary breakpoint there observes the result before the caller overwrites it. A final stop at the console observes the argument after tagging.

```mermaid
sequenceDiagram
    participant M as main
    participant T as twice direct
    participant C as FunctionContext
    participant L as ConsoleLog
    M->>T: EDX contains 21
    T->>C: Read closure context
    C-->>T: Return to arithmetic
    T-->>M: Low double in XMM0 equals 42
    Note over M: Convert number to a tagged word
    M->>L: Generic call with one argument
    Note over L: First argument equals 0x0000002a00000000
```

The trace adds evidence that a byte comparison cannot provide. It verifies a specific argument convention, the actual result of the direct call and the representation supplied to a runtime boundary. It does not require future builds to use the same symbol number, register allocation or instruction bytes. Production validation compares the program's behavior.

## 7. How large is twice in the ELF file?

There are three useful answers to a question about code size. The symbol table gives the number of bytes occupied by an individual function. The section table gives the size of all the generated code together. The file length gives the cost of storing the entire artifact. Each answers a different engineering question.

GNU readelf 2.42 identifies `program.so` as an ELF64 shared object for x86-64. ELF is the container format in which the linker records the machine code, initialized data, symbol information and loading instructions. The following sizes come from the symbol table of the actual linked artifact. Function names in the first column use the previous Mid metadata to identify the numeric machine symbols.

| Role | Symbol | Bytes |
|---|---|---:|
| Top-level script | `__ctkw_f311` | 544 |
| Unreachable uniform entry for twice | `__ctkw_f312` | 43 |
| Direct entry for twice | `__ctkw_f313` | 22 |
| Module start | `__ctkw_f314` | 32 |

Both symbols associated with `twice` occupy 65 bytes in total before inter-function alignment. Only the 22-byte direct body is entered in this run. That size includes the call instruction targeting `FunctionContext`, while the helper's implementation is charged to its own symbol. Summing the callees of every function would count shared runtime code repeatedly.

The scalar addition itself is four bytes, `f2 0f 58 c0`. Dividing the file length by four would give a number with little practical meaning. A program that provides function calls, object lookup, a console, allocation and exception handling contains facilities the add instruction does not provide.

| ELF component | Bytes | Interpretation |
|---|---:|---|
| `.text` | 321,711 | Machine instructions including the target's JS runtime and generated entries |
| `.data.rel.ro` | 219,917 | Data that requires relocation, including module description and associated data |
| `.rela.dyn` | 14,256 | Dynamic relocation records |
| `.bss` | 15,960 | Zero-initialized storage reserved in memory |
| Entire file | 591,000 | All file-backed sections, headers, tables and alignment |

These rows are not a partition of file size. The table omits small sections and includes `.bss`, whose zero-filled bytes need no equivalent file payload. The ELF file is about 577.1 KiB. The three-megabyte assembly source includes textual instructions, labels, directives and representations of data. Its length is a poor estimator of the linked size.

The ELF dependency table lists `libctkwasm.so`. In this build that library occupies 98,056 bytes. The host executable occupies another 137,520 bytes. Both can be shared by many generated programs. Distributing these three particular files together costs 826,576 bytes before packaging and any platform dependencies. The 11,973,032-byte compiler shared object is needed to generate the program, not to run it again.

### Why use a debugger if the answer is already correct?

The process comparison answered the acceptance question. It did so before any debugger session. The symbol and section tables then established the static size of the result. Neither records which of two possible call entries received the argument. A direct breakpoint supplied that missing observation. The debugger also gave a way to relate the representation in the Mid file to the tagged argument in memory without changing the program or instrumenting its compiler. It was a diagnostic for understanding this build. No debugger is part of the generated program or the normal build sequence.

### What code accounts for the size?

A function's ELF symbol size provides a useful attribution unit. I joined the text symbols printed by `nm -S` to builtin declarations in `apps/js/runtime/*.rtq` and counted each address once. Deduplication matters because an assembler alias and its numeric symbol can denote the same body. The join assigned 313,024 of 321,711 text bytes to named runtime builtins. It leaves alignment, anonymous entries and other unmatched instructions outside the per-file totals.

| Runtime source | Matched code bytes | Work represented |
|---|---:|---|
| `gc.rtq` | 74,276 | Allocation, collection, verification |
| `regexp.rtq` | 42,111 | Regular expression parsing and matching |
| `inspect.rtq` | 36,897 | Formatting arbitrary JavaScript values |
| `collections.rtq` | 25,070 | Collection operations and constructors |
| `elements.rtq` | 20,545 | Indexed elements and changes of storage |
| `conversions.rtq` | 17,332 | Conversion between numbers and text |
| `objects.rtq` | 13,298 | Object operations and property lookup |
| `builtins.rtq` | 12,302 | Builtin operations including the console |
| `maps.rtq` | 12,178 | Object layouts and transitions |
| `strings.rtq` | 10,320 | String operations |

The program contains no regular expression literal. Why does an entire matcher appear? The frontend makes the builtin constructor graph available through an initial object image. CTK removes code by proving which builtins cannot be reached. Its proof is deliberately conservative. It does not specialize the entire object graph for a program that happens to print a single integer. The measured retained set includes `RegExpConstructor` and the constructors of maps, sets, weak collections, buffer views and errors.

The table measures retained definitions. It cannot establish that any particular constructor executed. It also cannot justify removing the matcher based on this one source inspection. A general-purpose runtime helper can call other helpers with arguments not represented by a literal at the original JavaScript call site.

### What CTK already removes

A normal whole-program build has two complementary forms of tree shaking, the removal of code proved unreachable. The first operates on JavaScript builtin reachability. The second operates on the lower-level module graph.

An image function holds a table index. A module function table is a potential source of indirect calls. A lower-level pass that treats each function in the table as reachable would retain every builtin. `apps/js/src/prune.ts` first identifies builtin functions that the higher-level program cannot reach. It follows function calls, function addresses, image object references and strings or symbol keys in reachable code. It accounts for enumerable properties and conservatively keeps the full set in the presence of certain reflection or dynamic property operations.

A potential property key is not a precise receiver-and-property pair. The key `constructor` can correspond to many prototype properties. The pass indexes candidates by key. It can therefore retain more methods than a proof which also knows each receiver. This is a reasonable safety policy given incomplete information about aliases and mutations.

For this input the first pass redirected **201 table slots** to the aborting `PrunedBuiltin` stub. It retained **83 distinct builtin names** and did not activate its keep-everything fallback. The two counts use different units. The following Mid pass, `removeDeadFunctions` in `packages/mid/src/opt/dead.ts`, starts from exports, table references, constant references and the start function. It follows calls and addresses, removes unreferenced definitions and updates indices throughout the module.

```mermaid
flowchart TD
    Live["Reachable JS operations and runtime helpers"] --> Keys["Possible property keys and builtin objects"]
    Keys --> Table["Redirect unreachable builtin slots"]
    Table --> Roots["Exports, table entries, start and other roots"]
    Roots --> Graph["Follow Mid calls and function addresses"]
    Graph --> Delete["Remove unseen functions and renumber"]
    Delete --> Output["314 target bodies in the control run"]
```

A call instruction in an unreachable basic block can still keep a function alive when the pass visits all instructions. That is the next measurable opportunity.

### A disabled verifier cost more than the entire script

The collector can verify the consistency of heap objects before and after a collection. The normal configuration used in this run disables this diagnostic. `apps/js/src/rtq/gc.ts:449` lowers `VerifyHeapEnabled` to a compile-time integer. The relevant generated instructions inside `CollectGarbage` were as follows.

```asm
xor eax, eax
test eax, eax
je .L__ctkw_f116_2
.L__ctkw_f116_1:
xor edi, edi
call __ctkw_f119
```

The first instruction produces zero. The test sets the zero flag, so the jump always skips the verifier call. The module's static graph still contains an edge to function 119. Its body alone takes 31,229 bytes. A second disabled call occurs after the collection. Both have to disappear before the verifier becomes unreachable.

The obvious experiment is to simplify the collector before the last reachability pass. An existing Mid operation, `simplifyFunction`, already folds constant conditions and cleans up unreachable blocks. I ran it on the collector in a host-side build of the same target, then reran `removeDeadFunctions`. A second variant simplified every function before repeating the same reachability pass. The control used the original settings. Backend verification was enabled on the host variants. This is an experiment in pass ordering, separate from the native compiler acceptance run.

| Build | Bodies | Text bytes | ELF bytes | Stripped ELF bytes |
|---|---:|---:|---:|---:|
| Native producer | 314 | 321,711 | 591,000 | 562,976 |
| Host control | 314 | 321,711 | 591,000 | 562,976 |
| Simplify collector, repeat reachability | 303 | 253,151 | 520,560 | 493,344 |
| Simplify all, repeat reachability | 303 | 238,703 | 508,272 | 481,056 |

The control matched the measured sizes of the native artifact. All four stripped commands executed and matched Node. The two experimental variants removed the same eleven functions, including `VerifyHeap`, the invariant and slot verifiers, and helpers that count and mark boxes. The collector-only variant saved 70,440 bytes of file space, 11.9%. The additional all-function simplification reduced instructions within the remaining bodies. These savings belong to the combination of the simplifier and dead-function pass. The simplifier transforms more than branches.

Running `strip --strip-unneeded` on a copy of the original ELF alone saved 28,024 bytes. Stripping removes information useful to debuggers and symbol-based tools. It does not establish new control-flow facts. The smallest measured file, 481,056 bytes, saves **109,944 bytes or 18.6%** relative to the delivered control. This is a demonstrated result on this input, not an estimate for other programs or a production change.

### The next limit is the initial image

The data section requiring relocation changed from 219,917 to 219,653 bytes after simplification. Most of it did not shrink. The host control has four data segments of 2,384, 198,808, 32 and 1,556 bytes. The 198,808-byte segment is the startup image. The object list in `Image` records the starting address of each allocation. For each object we can read its map, obtain the instance type, and subtract adjacent addresses to count its space including alignment.

| Image object class | Occupied bytes |
|---|---:|
| Fixed arrays | 102,080 |
| Internalized one-byte strings | 29,104 |
| Byte arrays | 26,240 |
| JavaScript function objects | 16,072 |
| Shared function information | 11,560 |
| Object maps | 6,192 |
| Internalized two-byte strings | 3,760 |

A fixed array is a storage class used by several structures. Its aggregate size does not imply that 102,080 bytes of ordinary JavaScript arrays can be discarded. The image contains the interned string table, dictionaries and runtime state. `Image.finish` constructs the string table and finalizes image data before builtin pruning. Replacing a table target cannot retroactively eliminate the string for its name, the property in its owner or the function object's metadata.

A reasonable next change would apply constant-branch cleanup before final reachability, with a verifier-enabled control that must keep its diagnostics. To go further, attribute fixed arrays by owner and separate observable builtin properties from their implementations. A method body can be unreachable even though an application can observe a property name. Deleting the property requires a stronger proof. The same caution applies to simplifying the general console formatter based on the value observed in this one run.

To reproduce the size study after the main build, use `batch bash "$S/00-run.sh" 07-size.mjs`. The stripped files and the host variants have separate names. The script does not overwrite the original native ELF.

## 8. Body selection and the meaning of coverage

A compiler implementation includes many functions irrelevant to one particular compilation. Architecture-specific emitters, optional optimizations, error reporting and alternate execution modes coexist in the sources. A fixed-input bootstrap can choose which compiler functions to lower. Doing so creates an obligation to say what a successful experiment covers.

The host packages a JavaScript entry with esbuild, then opens a Node Inspector session and collects precise function coverage. It runs the entry in an isolated context with a counting console. After collecting ranges it compiles the same source with the CTK frontend. The bundle hash ties the resulting selection to the exact source in the next step.

```text
entered = V8 function ranges whose execution count was positive
candidates = CTK source functions ordered by start position
selected = top-level and synthetic bodies
for each entered range other than the enclosing script
    find the first candidate starting inside that range
    add its function identity to selected
translate the compiler using selected
require no selected translation skips
require every selected body to lower
```

A method can be located by its name in V8 and by its opening parenthesis in CTK. Requiring equal offsets would miss methods. The range approach accommodates the difference for this bundle. It is a heuristic. A new syntax form or nested function can make a simple association ambiguous. The strongest evidence here is successful execution of the actual compiler path after selection.

| Observation | APPS-007, through Mid | APPS-008, through x64 |
|---|---:|---:|
| Bundle bytes | 1,888,285 | 2,257,739 |
| Imported compiler functions | 3,605 | 4,857 |
| Entered V8 ranges | 1,301 | 1,757 |
| Selected compiler functions | 1,350 | 1,811 |
| Selected compilation rejections | 0 | 0 |

The difference of 461 selected functions is a net change. The later entry removes Mid serialization and adds backend work. The count does not identify an exact set of 461 backend functions. Synthetic class bodies contribute to the difference between entered ranges and selected functions. The target's 314 numbered bodies belong to a different module entirely.

The compiler frontend reported one refusal in an unselected host helper, `ctor`, for `new.target` at source offset 474713. This remains a limitation when importing the compiler bundle. It did not affect either source function in the target. The target entry checks the frontend refusal list, translator skips, whole-program rejections and presence of both `main` and `twice`. The experiment therefore establishes a working route for a fixed input without claiming that every path in the compiler is executable.

## 9. What the memory figures say

The compiler process and the target process can both allocate. A third participant, the host builder, has to process a much larger set of compiler functions. The recorded memory figures describe the host builder and the native producer. We did not measure the resident size of the final command printing 42.

| Process | APPS-007 peak RSS | APPS-008 peak RSS |
|---|---:|---:|
| Node running CTK to build the compiler | 7,165,412 KiB | 9,035,496 KiB |
| Native compiler producing the target | 1,060,480 KiB | 1,063,168 KiB |

The two APPS-008 figures correspond to approximately 8.62 GiB and 1.01 GiB. Peak resident set size counts resident pages, including executable code and data. `process.resourceUsage().maxRSS` reports the builder process. `/usr/bin/time -f %M` measures the separate native WASI invocation. Neither reading is a count of live JavaScript heap objects.

The experiments used the same native compiler heap configuration. Each semispace is 512 MiB. The collector allocates in one region and copies surviving objects into the other. A collection that touches both can make a large fraction of the reserved capacity resident. The increase in measured native peak was 2,688 KiB. That small difference does not establish that machine IR, the allocator and the emitted strings occupied only 2,688 KiB. Those data structures can occupy memory previously used and reclaimed during frontend work.

The reason for this configuration is a measured failure from APPS-007. During a growing-heap run the active region had reached 256 MiB. The other region held 128 MiB. A new 256 MiB region would have exceeded the linear memory maximum because earlier regions still occupied address space. Evacuation reached a position only 104 bytes from the end of its destination and aborted. Equal initial regions avoided that failure. APPS-008 reused the working setting. There was no need to change the collector for this ticket.

The large difference between the builder and producer peaks also cannot establish a memory advantage over V8. The builder compiled 1,811 selected JavaScript compiler functions plus runtime support. The native producer compiled a two-function JavaScript input plus its runtime. A valid engine comparison would hold the input program, compilation options, package resources and final product constant. A self-build is attractive partly because it would let both processes do comparable work.

## 10. Reproducing and auditing the experiment

The implementation revision is `92a3abd56b2b1dfa5de3e0801c2e7e937c2e90a1` in the compiler-toolkit worktree on branch `ctk-js-apps-001/package-probes`. The ticket is `CTK-JS-APPS-008`. The commands below use the repository root as their working directory. They assume the workspace dependencies, Linux x86-64 tools and the project's batch scheduler are available. Run heavy jobs sequentially.

```sh
S=ttmp/2026/12/13/CTK-JS-APPS-008--bootstrap-native-whole-program-x64-assembly/scripts
batch bash "$S/05-bootstrap.sh"
```

The wrapper runs four separate steps. A later reader can isolate a failure without rebuilding all preceding artifacts.

| Script | Work | Evidence to examine |
|---|---|---|
| `01-train.mjs` | Package the entry and obtain function ranges | Source digest, imported count, selected bodies |
| `02-build.mjs` | Compile the selected compiler functions and link the compiler | Selected rejection list, build receipt, compiler shared object |
| `03-generate.sh` | Run the native producer with stdout directed to a file | Native exit status, assembly, resident peak |
| `04-check.mjs` | Link the assembly directly, run it and compare with Node | Program exit code, stdout and final receipt |

The first two steps use helpers in the adjacent APPS-007 ticket. This refactoring leaves the distinction between the compiler entries explicit. One entry calls `writeMid`. The other calls `compileMid` and writes its `asm` string. They share the runtime resource preparation, coverage matching and selected-body build.

After a successful build the producer and consumer can be repeated independently of training.

```sh
batch bash "$S/03-generate.sh"
batch bash "$S/00-run.sh" 04-check.mjs
```

The ELF inspection is read-only. These commands establish the container type, symbol sizes, section sizes, dynamic dependencies and on-disk size. They require no debugger.

```sh
readelf -h "$S/work/program.so"
readelf -sW "$S/work/program.so" | grep -E ' __ctkw_f31[1-4]$'
size -A "$S/work/program.so"
readelf -d "$S/work/program.so"
wc -c "$S/work/program.so"
objdump -d -Mintel --disassemble=__ctkw_f313 "$S/work/program.so"
```

The build-specific call diagnostic is `batch bash "$S/06-call.sh"`. Before applying it to another build, identify the direct call in the new assembly and check the native host's call site. The recorded function numbers are observations, not stable API identifiers. The diagnostic is deliberately outside the ordinary pass criterion.

### How to distinguish failures

Failures in this sequence have different owners. A missing global in the training context calls for checking the host context. A selected function refusal calls for inspecting source import or lowering. A heap abort while executing `compiler.so` concerns the native compiler's working set. An assembler error first calls for inspecting stdout and ensuring that diagnostic text has not entered the source. A linked program returning the wrong value calls for comparing the expected and actual representations at instruction boundaries.

An especially useful distinction is between an absent helper and a helper receiving malformed input. If a direct function breakpoint is never reached, investigate control flow and function tables first. If it receives 21 and returns 42 but the console sees another word, the interval between return and generic call is the smallest region containing the defect. This is why the three observations in the introduction were chosen.

## 11. The next experiment

The decisive next question is whether the native compiler can consume the packaged compiler source as its target. A successful self-build would generate another functioning compiler. A useful acceptance test would then ask that second compiler to compile and run a small known program. The second-generation compiler need not have identical instruction bytes or internal numbering to demonstrate behavioral equivalence.

A practical first step is to separate the compiler's test input from its training manifest. The existing entry embeds a short source string. Naively embedding the entire compiler in itself raises a circular packaging problem. Supplying the compiler text as a separate input resource gives each generation a well-defined source. It also makes it possible to compare the host and native builds using one manifest and one digest.

Before attempting a full native self-build, determine which functions the larger compile reaches. The present selection was trained on the two-function target. A compiler compiling source classes, extensive control flow and many compiler-specific operations can exercise additional frontend and backend paths. Record the first missing behavior and memory phase independently. A refusal at import and a shortage of memory during allocation require different changes.

The current result narrows the uncertainty. Instruction selection, register allocation, module emission and the native runtime can already execute together on a real whole-program module. The remaining investigation is how far that implementation scales and which inputs it supports. No new backend architecture is required to ask those questions.

## Source and evidence guide

The working repository is `/home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/js-023-v8-compare`. The durable ticket directory is `ttmp/2026/12/13/CTK-JS-APPS-008--bootstrap-native-whole-program-x64-assembly`. All paths below are relative to the repository or the indicated ticket. The measurements were collected locally. The compiler branch has not been pushed as part of this report.

| Source | What to inspect |
|---|---|
| `apps/js/src/front/generate.ts` and `apps/js/src/translate.ts:390` | Source entry and selected-body translation |
| `apps/js/src/numbers.ts` and `apps/js/src/whole.ts:136,1361,1564` | Type propagation, whole-program construction and direct-entry conditions |
| `apps/js/src/rtq/heap.ts:35–49`, `apps/js/src/rtq/lib.ts` | Small integers, tagged words and conversion to a general Number |
| `apps/js/src/rtq/gc.ts:129,231` and `apps/js/runtime/gc.rtq:276` | Memory layout, placement of roots and growth |
| `apps/js/runtime/bigint.rtq` and `apps/js/runtime/buffers.rtq` | Compiler word operations and aliased byte transfers |
| `apps/js/runtime/builtins.rtq:253` | Formatting console arguments and writing a newline |
| `packages/backend/src/compile.ts:76` and `x64/select.ts` | Backend sequence and target selection |
| `packages/backend/src/common/regalloc.ts:148` and `common/edges.ts:45,83` | Allocation, critical edges and parallel copies |
| `packages/backend/src/x64/module.ts:39,172,454` and `x64/emit.ts:565–585` | Symbol aliases, module construction, descriptors and integer encoding |
| `apps/wasm/src/native/build.ts:55`, `apps/wasm/src/run/native.ts:70` and `apps/wasm/src/native/wasi-host.c:1000` | Linker arguments, execution and the debugger's host stop |
| APPS-007 `sources/result.json` and `sources/heap.txt` | Earlier Mid result and failed default heap experiment |
| APPS-008 `sources/input.json` | Previous Mid constant census and direct-body operations |
| APPS-008 `sources/result.json` | Source digest, selected count, size, process memory and stdout |
| APPS-008 `sources/caller.txt` and `sources/direct.txt` | Numbered assembly excerpts, disassembly and debugger observations |
| APPS-008 `sources/elf.txt` | ELF type, function sizes, sections, dependency and file lengths |
| APPS-008 `sources/runtime.txt` | Static text attribution by rtq declaration and deduplicated ELF symbol address |
| APPS-008 `scripts/07-size.mjs` and `sources/size.json` | Tree shaking, image class totals and stripped executable controls |
| `apps/js/src/prune.ts` and `packages/mid/src/opt/{simplify,dead}.ts` | Builtin reachability, constant simplification and module cleanup |
