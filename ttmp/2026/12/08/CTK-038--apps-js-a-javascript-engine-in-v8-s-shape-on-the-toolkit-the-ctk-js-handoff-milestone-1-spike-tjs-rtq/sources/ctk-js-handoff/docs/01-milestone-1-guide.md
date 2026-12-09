# apps/js: an Ignition bytecode front end for compiler-toolkit

Dec 7, 2026 · @Manuel Odendahl

This guide specifies milestone 1 of a JavaScript engine built on compiler-toolkit in the shape of V8: import the bytecode V8 generates, interpret it with the toolkit, and compile its integer subset to native code. It is written for an engineer who has not worked in the repository before and will implement the milestone from this text.

## 1. What we are building, and in what order

The goal of the project is a JavaScript engine written in TypeScript on compiler-toolkit, built in the shape of V8: an interpreter for V8's bytecode, compilers that turn that bytecode into machine code, a heap with a garbage collector, and a library. This section explains the order in which those parts are built and why that order lets every step end with a program that runs. The rest of the guide specifies the first three steps in enough detail to implement them.

### 1.1 An engine has five parts, and all of them can be borrowed

To run a JavaScript program, an engine needs five things. It needs a *front end* that turns source text into instructions. It needs a *representation of values*: how the number 3, the string `"a"` and `undefined` are stored. It needs an *object model* with a *collector*: how objects and arrays are laid out in memory, and how the ones no longer in use are reclaimed. It needs a *library*: `Array.prototype.map`, `Math.sqrt`, string methods, regular expressions. And it needs a way to *execute* the instructions, by interpreting them or by compiling them to machine code.

Writing all five before the first program runs would mean months of work with nothing to test. The project avoids that by starting with all five supplied by software that already exists, and then replacing them one at a time. Two hosts supply them.

The first host is node. V8, the engine inside node, compiles every function to **bytecode**: a sequence of small instructions for a virtual machine, such as "load the constant 0" or "add register r0 to the current value". Node prints that bytecode on request. Our engine takes the printed bytecode as its input, so it has a front end from the first day without containing a parser.

The second host is the JavaScript process that runs the toolkit. In compiler-toolkit, every instruction of an intermediate representation can carry an `eval`: a JavaScript function that computes the instruction's result from its arguments. An instruction that means "add two JavaScript values" can therefore be given the eval `([a, b]) => a + b`. The values, the objects, the collector and the library are then those of the process that runs the eval. This is slow, and it is not our engine yet, but it is correct, and it lets the instruction set, the control flow and the calling convention be built and tested before any runtime of our own exists.

We call a part **borrowed** when a host supplies it and **owned** when our code does. Every step after the second replaces one borrowed part with an owned one. The test for such a step is always the same: each program in the corpus prints what it printed before the replacement, and what node prints.

### 1.2 Why V8's bytecode, and not a bytecode of our own

An engine could define its own instruction set. Taking V8's has three consequences that a private instruction set would not have.

- Node produces V8's bytecode for any program. Real programs therefore run on our interpreter before we have written a scanner, a parser or a bytecode generator, and when we do write them, node's output is the reference for ours.
- Node can be asked about every internal structure we will rebuild. With the flag `--allow-natives-syntax`, a script can call `%HaveSameMap(a, b)` to learn whether two objects share a hidden class, and `%DebugPrint(f)` prints the state of every feedback slot of a function. Both work in the release build of node, so each later step has a way to compare its data structures with V8's, not only its output.
- The book [Inside V8](https://claude.ai/artifact/LfrEKoxz1dbWtQopo96jFU) documents this exact version of V8, part by part. Each step below has a part of that book as its specification.

The cost is that V8's bytecode is an internal format. V8 changes it between versions without notice, so the project pins one version: node v22.23.5, which contains V8 12.4.254.21, the version the book uses. The importer checks the version and refuses any other.

### 1.3 The steps

The table lists the steps in build order. "Replaces" names the borrowed part that the step makes owned, and "Checked with" names the comparison that decides whether the step is done.

| # | Step | Replaces | Checked with |
| --- | --- | --- | --- |
| 1 | Bytecode model: the instruction table, an importer for node's listing, a printer | Nothing; this is the input format | Our printer's output against node's listing |
| 2 | Interpreter: an eval for every instruction, over host values | Node as the executor | Program output against node |
| 3 | First compile: tjs, a typed JavaScript IR between ign and mid, on the integer subset; checks, their elimination, and lowering to mid for the existing backends | The interpreter, for integer functions | Compiled result against the interpreter |
| 4 | Runtime language: rtq, a language of our own shaped after Torque, compiled to mid through a TypeScript library | Nothing; it is the language steps 5 to 8 are written in | Each builtin against the host's operation, on mid's interpreter and as WebAssembly |
| 5 | Values and heap: tagged words, heap numbers and strings in linear memory | Host numbers and strings | Program output |
| 6 | Object model: maps and transitions, properties, elements | Host objects | `%HaveSameMap` on the same program |
| 7 | Baseline compiler for every bytecode | The interpreter as the main executor | Output of compiled code against the interpreter |
| 8 | Collector | The host's collector | Output with a collection forced at every allocation |
| 9 | Feedback and inline caches | Nothing; step 10 needs it | Slot states printed by `%DebugPrint` |
| 10 | Optimizing compiler and deoptimization | Nothing; it is the speed tier | `--trace-opt` and `--trace-deopt`, and forced bailouts |
| 11 | Run-time code install: byte encoders and executable memory | The system assembler and linker | The same suites, compiled in process |
| 12 | Own front end: scanner, parser, scopes, bytecode generator | Node's front end | Generated bytecode against node's listing |
| 13 | Library and regular expressions | The host's library | test262 |
| 14 | Self-hosting | Node as the process that runs the compiler | The engine compiles itself and passes the same suites |

![Roadmap: 14 steps, 4 phases, 4 gates](img/roadmap.png)

The steps fall into four phases. Each phase ends at a gate, marked with a diamond: the comparison with node that has to hold before work on the next phase starts. Steps 3 and 4 have design documents of their own: [tjs: a typed JavaScript IR between ign and mid](02-tjs-typed-js-ir-step-3.md) and [rtq: the runtime language](03-rtq-runtime-language-step-4.md). Compatibility with V8's internal formats is not a goal: each owned part must make JavaScript run correctly, not reproduce V8's layouts.

### 1.4 What this guide covers

This guide covers **milestone 1**, which is steps 1 to 3. At its end, a JavaScript function that node has compiled to bytecode can be imported, printed, interpreted with the toolkit, and, when it computes on small integers, compiled through mid to WebAssembly and native code. Milestone 1 is thin on purpose: it contains no runtime of our own, but it touches every layer from the input format to the backends, so every interface the later steps depend on exists and is tested.

Sections 2 and 3 introduce the two systems the milestone connects, V8's execution model and the toolkit. Section 4 follows one function through the whole pipeline. Sections 5 to 9 specify each component, and section 10 turns the specification into an ordered list of tasks.

## 2. How V8 runs a function

This section defines the parts of V8's execution model that the design depends on: bytecode, the frame it runs in, constants, contexts, feedback and tiers. Each term is defined once, in the order in which the definitions build on each other, and each is shown on real output of node v22.23.5. After it you can read a bytecode listing and say what every line does to the machine's state.

### 2.1 Source becomes bytecode when a function is first called

V8 does not execute source text. The first time a function is called, V8 parses its source and generates bytecode for it; this is called **lazy compilation**, and it means a function that is never called is never compiled. The part of V8 that generates bytecode and interprets it is named **Ignition**. The running example of this guide is `corpus/sum.js`:

```js
function sum(n) {
  let s = 0;
  for (let i = 0; i < n; i++) s += i;
  return s;
}
console.log(sum(10), sum(100000));
```

The flag `--print-bytecode` makes V8 print each function's bytecode at the moment it generates it, and `--print-bytecode-filter` restricts the printing to one function name. This is the complete output for `sum`:

```text
$ node --print-bytecode --print-bytecode-filter=sum corpus/sum.js
[generated bytecode for function: sum (0x0cc99f02b219 <SharedFunctionInfo sum>)]
Bytecode length: 32
Parameter count 2
Register count 3
Frame size 24
   28 S> 0x3827b958a4c8 @    0 : 0c                LdaZero
         0x3827b958a4c9 @    1 : c9                Star0
   46 S> 0x3827b958a4ca @    2 : 0c                LdaZero
         0x3827b958a4cb @    3 : c8                Star1
   51 S> 0x3827b958a4cc @    4 : 0b 03             Ldar a0
   51 E> 0x3827b958a4ce @    6 : 71 f8 00          TestLessThan r1, [0]
         0x3827b958a4d1 @    9 : 9e 14             JumpIfFalse [20] (0x3827b958a4e5 @ 29)
   61 S> 0x3827b958a4d3 @   11 : 0b f8             Ldar r1
   66 E> 0x3827b958a4d5 @   13 : 3b f9 01          Add r0, [1]
         0x3827b958a4d8 @   16 : 19 f9 f7          Mov r0, r2
         0x3827b958a4db @   19 : c9                Star0
   57 S> 0x3827b958a4dc @   20 : 0b f8             Ldar r1
         0x3827b958a4de @   22 : 53 02             Inc [2]
         0x3827b958a4e0 @   24 : c8                Star1
   33 E> 0x3827b958a4e1 @   25 : 8e 15 00 03       JumpLoop [21], [0], [3] (0x3827b958a4cc @ 4)
   71 S> 0x3827b958a4e5 @   29 : 0b f9             Ldar r0
   80 S> 0x3827b958a4e7 @   31 : ae                Return
Constant pool (size = 0)
Handler Table (size = 0)
Source Position Table (size = 23)
0x3827b958a4e9 <Other heap object (TRUSTED_BYTE_ARRAY_TYPE)>
45 4999950000
```

Each instruction line has five columns. The first, when present, is a position in the source text: `28 S>` says that the statement starting at character 28 begins here, and `E>` marks an expression. The second is the memory address of the instruction in this run, which changes from run to run. The third, after `@`, is the instruction's **offset**: its distance in bytes from the start of the function's bytecode, which is how jumps name their targets. The fourth is the instruction's bytes in hexadecimal, and the fifth is the same instruction in readable form. The last line of the output, `45 4999950000`, is the program's own output, which shares the stream with V8's; section 6 deals with that.

The term **SharedFunctionInfo** in the header names the object in which V8 keeps everything about a function that does not depend on a particular closure of it: its name, its source range and, once compiled, its bytecode. Its address identifies the function, and the importer uses it for exactly that.

### 2.2 A frame: registers and the accumulator

Every call of a function gets a **frame**, the storage for that one call. An Ignition frame holds the following, and the bytecode addresses all of it by name.

- The **parameters**: the receiver, printed `<this>`, and the declared parameters `a0`, `a1` and so on. "Parameter count 2" for `sum` counts the receiver and `n`.
- The **registers** `r0`, `r1` and so on: the function's local variables and temporaries. "Register count 3" says `sum` has `r0`, `r1` and `r2`.
- The **accumulator**: one more slot that most bytecodes read or write without naming it. A bytecode whose name starts with `Lda` loads the accumulator; `Star` stores the accumulator to a register; an operator such as `Add r0` combines the register it names with the accumulator and leaves the result in the accumulator. The accumulator exists to make instructions short: an addition needs one register operand instead of three.
- The **current context** and the **closure**, printed `<context>` and `<closure>`, which section 2.4 defines.

With those definitions the listing can be read line by line. In `sum`, V8 has put `s` in `r0` and `i` in `r1`.

| Offset | Bytecode | Effect on the frame |
| --- | --- | --- |
| 0 | `LdaZero` | accumulator = 0 |
| 1 | `Star0` | r0 = accumulator, so `s = 0` |
| 2 | `LdaZero` | accumulator = 0 |
| 3 | `Star1` | r1 = accumulator, so `i = 0` |
| 4 | `Ldar a0` | accumulator = `n` |
| 6 | `TestLessThan r1, [0]` | accumulator = (r1 < accumulator), the test `i < n` |
| 9 | `JumpIfFalse [20]` | if the accumulator is `false`, continue at offset 9 + 20 = 29 |
| 11 | `Ldar r1` | accumulator = `i` |
| 13 | `Add r0, [1]` | accumulator = r0 + accumulator, the sum `s + i` |
| 16 | `Mov r0, r2` | r2 = r0, a copy that nothing in this function reads |
| 19 | `Star0` | r0 = accumulator, so `s = s + i` |
| 20 | `Ldar r1` | accumulator = `i` |
| 22 | `Inc [2]` | accumulator = accumulator + 1 |
| 24 | `Star1` | r1 = accumulator, so `i = i + 1` |
| 25 | `JumpLoop [21], [0], [3]` | continue at offset 25 - 21 = 4 |
| 29 | `Ldar r0` | accumulator = `s` |
| 31 | `Return` | return the accumulator |

Two things in this table matter for the design. First, most instructions only move a value between the accumulator and a register: 9 of the 17 are `Ldar`, `Star` in one of its forms, or `Mov`. An IR in which values are named directly needs none of them, which is why section 7 does not give them ops. Second, the operators do not say what types they work on. `Add r0, [1]` adds two JavaScript values, whatever they are: numbers, strings, or objects with a `valueOf` method. The bytecode says which operation happens, and the values at run time decide what it means.

### 2.3 Constants live in a pool beside the bytecode

An operand is at most four bytes, so a value that does not fit in an operand is stored in the function's **constant pool**, an array beside the bytecode, and instructions name it by index. Strings, numbers that are not small integers, and the functions declared inside the function are all constant pool entries. `sum` has none, so the listing says `Constant pool (size = 0)`. The top-level code of `corpus/fib.js` has four, and V8 prints them after the instructions:

```text
Constant pool (size = 4)
0x8eea1e0a711: [TrustedFixedArray]
 - map: 0x2746a45c09a9 <Map(TRUSTED_FIXED_ARRAY_TYPE)>
 - length: 4
           0: 0x16a8978bbf29 <ScopeInfo FUNCTION_SCOPE>
           1: 0x16a8978bc029 <SharedFunctionInfo fib>
           2: 0x2746a45c6ec1 <String[7]: #console>
           3: 0x2746a45ce9d9 <String[3]: #log>
```

An instruction such as `GetNamedProperty r2, [3], [2]` therefore reads "load the property whose name is constant 3, `log`, from the object in `r2`". Entry 1 is the function `fib`, named by the address of its SharedFunctionInfo: the same address that appears in the header of `fib`'s own listing. That shared address is the only link between a function and the functions declared inside it, and section 6 builds the program's structure from it.

### 2.4 Contexts hold the variables that closures share

A register lives in a frame, and a frame is gone when its call returns. A variable that an inner function uses must outlive the frame, so V8 does not put it in a register. It puts it in a **context**: an object, allocated when the scope is entered, with one numbered slot per such variable and a link to the context of the enclosing scope. A **closure** is the pair of a function and the context it was created in; it is what a JavaScript function value is at run time. The frame's `<closure>` slot holds the closure being run, and its `<context>` slot holds the context that code is currently executing in.

`corpus/fib.js` shows all of this in a few instructions, because `fib` calls itself and so uses a variable of the enclosing scope, the variable `fib`. The top-level code begins:

```text
   0  CreateFunctionContext [0], [1]     accumulator = a new context with 1 variable slot
   3  PushContext r0                     r0 = <context>; <context> = accumulator
   5  CreateClosure [1], [0], #2         accumulator = a closure of constant 1 (fib) in <context>
   9  StaCurrentContextSlot [2]          slot 2 of <context> = accumulator
```

Slot numbers start at 2 because V8 uses the first two slots of every context for its own bookkeeping. Inside `fib`, the recursive reference is the instruction `LdaImmutableCurrentContextSlot [2]`: load slot 2 of the current context. The word **Immutable** is a fact V8 has proved about the program: no code assigns that variable after its initialization. Section 9 relies on it to know, without a run-time check, which function a call reaches.

### 2.5 Feedback slots record what the operators saw

Many bytecodes carry an operand in square brackets that the table above did not explain: the `[1]` of `Add r0, [1]`, the `[0]` of `TestLessThan r1, [0]`. It is the number of a **feedback slot**. Every closure has a **feedback vector**, an array with one slot for each instruction whose meaning depends on the types of its operands. While the interpreter executes such an instruction, it also records in the slot what it saw: for an addition, whether the operands were small integers, other numbers, or strings; for a property load, which object layouts it met and where the property was in each.

Feedback is what makes fast machine code possible later, and it is observable from a script. `%DebugPrint(f)`, available with `--allow-natives-syntax`, prints a function's feedback vector; for a function that loaded `o.x` from objects of two layouts, node prints the line `slot #0 LoadProperty POLYMORPHIC` followed by both layouts.

Milestone 1 records no feedback. It keeps every slot number in the IR, so that the step which adds recording, step 9, has a place to attach it.

### 2.6 Tiers, and what a small integer is

V8 executes the same function in up to four ways, called **tiers**, and moves a function to a higher tier when it has run often enough. The interpreter, Ignition, executes bytecode directly. The **baseline compiler** translates each bytecode into the machine code that does the same thing, with no knowledge of types. The two **optimizing compilers** read the feedback vector and generate machine code for the types that were actually seen, guarded by checks. When a check fails at run time, the machine code cannot continue, and V8 **deoptimizes**: it rebuilds the interpreter's frame from the machine state and continues in the interpreter at the corresponding bytecode offset.

The project rebuilds these tiers in steps 2, 7 and 10. Milestone 1 contains the interpreter and a first compiled path that covers one case of the optimizing tier: code whose values are all small integers.

A **small integer**, or **Smi**, is an integer that V8 stores directly in a value word instead of as an object in the heap. The bytecode has dedicated forms for them: `LdaSmi [15]` loads the integer 15 from its own operand without a constant pool entry, and `AddSmi [1], [2]` adds the integer 1 to the accumulator. In the node build this guide pins, Smis cover the 32-bit signed integers: the literal 1073741824 compiles to `LdaSmi.ExtraWide [1073741824]`, while 2147483648 becomes the constant pool entry `<HeapNumber 2147483648.0>`.

### Key points

- Bytecode is generated per function, at its first call. A listing exists only for functions that ran.
- A frame is a set of named slots: parameters, registers, the accumulator, the current context and the closure. Every bytecode is a small change to those slots.
- More than half of typical bytecode only moves values between the accumulator and registers. The operators themselves are untyped: the values at run time decide what `Add` means.
- A function's nested functions and its strings are constant pool entries, and nested functions are named by the address of their SharedFunctionInfo.
- Feedback slot numbers are part of the bytecode. They connect each operator to the place where its observed types are recorded.

## 3. How the toolkit represents a compiler

This section introduces the toolkit concepts that milestone 1 is built from: an IR whose operations can run, blocks with parameters, lowerings, and provenance. It then places the two existing components the milestone plugs into, mid and its backends. After it you can read every IR printed in this guide and name the package each stage lives in. The toolkit's own manual is `packages/toolkit/docs/guide.md`; this section covers only what the milestone uses.

### 3.1 An IR is a set of ops, and every op can run

An **intermediate representation**, or **IR**, is the form in which a compiler holds a program between reading it and emitting code. In compiler-toolkit an IR is defined by listing its operations, called **ops**. An op's definition says how many arguments it takes, which constant **attributes** it carries, and, in a function named `eval`, what it computes. The following program defines a three-op IR, builds the function `sum` in it, prints it and runs it. It is complete, and node runs it as it stands.

```ts
import { tk } from '@go-go-golems/compiler-toolkit';

// An IR is a set of ops. Each op says how many arguments it takes, which attributes it carries, and what it computes.
const Mini = tk
  .ir('mini')
  .use(tk.frag.edges) // blocks with parameters, and the terminators jump, br, ret
  .op('smi', { attrs: { value: 'int' }, eval: (_, { value }) => value })
  .op('lt', { args: 2, eval: ([a, b]: any[]) => a < b })
  .op('add', { args: 2, eval: ([a, b]: any[]) => a + b });

// A function is built with a builder whose methods are the IR's ops.
const mod = Mini.module();
mod.fn('sum', ['n'], (b, n) => {
  const head = b.block('head'), body = b.block('body'), exit = b.block('exit');
  const [i, s] = b.params(head, 2); // the two values that change around the loop
  b.jump(head.to(b.smi(0), b.smi(0))).at(head);
  b.br(b.lt(i, n), body.to(), exit.to()).at(body);
  b.jump(head.to(b.add(i, b.smi(1)), b.add(s, i))).at(exit);
  b.ret(s);
});

mod.fn('sum').print();
console.log(mod.run('sum', [10]));   // the evals interpret the function
console.log(mod.run('sum', ['4']));  // with JavaScript's meaning of < and +, whatever the argument is
```

```text
fn sum(%n) {
  entry:
    %3 = smi 0
    %4 = smi 0
    jump head(%3, %4)
  head:
    %1 = arg
    %2 = arg
    %5 = lt %1, %n
    br %5, body(), exit()
  body:
    %6 = smi 1
    %7 = add %1, %6
    %8 = add %2, %1
    jump head(%7, %8)
  exit:
    ret %2
}
45
6
```

Three objects appear. A **module** holds functions. A **builder**, the `b` passed to the function body, has one method per op and appends each value it makes to the block it currently stands in; `b.at(block)` moves it. And `mod.run(name, args, context)` executes a function by calling the `eval` of each value in turn. The optional third argument is passed to every `eval` as its third parameter, which is how an op reaches state outside its arguments: memory, a global object, a way to call another function.

The last line of the output is the reason the toolkit suits this project. `mod.run('sum', ['4'])` returns 6 because the `eval` of `lt` is JavaScript's `<`, which converts the string `'4'` to a number, and the loop therefore adds 0, 1, 2 and 3. Nobody wrote an interpreter for the IR `mini`. An IR whose ops have evals is its own interpreter, and if those evals are written with JavaScript's operators, it interprets with JavaScript's semantics. Step 2 of the roadmap is this observation applied to V8's whole instruction set.

### 3.2 Values are defined once, and blocks take parameters

In the printed function every value has one definition: `%7` is the `add` in block `body` and nothing else. This property is called **static single assignment** form, or **SSA**, and every IR in this repository has it. It makes a value's meaning independent of where it is read, which is what lets passes move, merge and delete values safely.

A source variable such as `i` takes many values over time, so SSA needs a way to say "the value of `i` here is either the initial 0 or the incremented one". In this toolkit a block declares **parameters**, printed as `%1 = arg`, and every jump to the block passes arguments for them: `jump head(%3, %4)` enters the loop with 0 and 0, and `jump head(%7, %8)` re-enters it with the new `i` and the new `s`. A jump with its arguments is called an **edge**. The fragment `tk.frag.edges`, named in the IR's definition, supplies this machinery and the terminators `jump`, `br`, `switch` and `ret`.

Bytecode is not in SSA form: section 2 showed `r0` and `r1` being overwritten on every iteration. Turning registers into SSA values is the central job of step 2's translator, and section 7 describes how.

### 3.3 Lowerings connect IRs, and every value remembers its origin

A compiler built with the toolkit is a sequence of IRs, each closer to the machine than the one before. A **pass** changes a module of one IR in place, for example by replacing `x * 8` with `x << 3`. A **lowering** reads a module of one IR and builds a module of another. The toolkit offers a table-driven form, `tk.lower(from, to, name)` with one case per op; a lowering that has to change the block structure is written as an ordinary function that walks the source and drives a builder of the target, which is how `apps/wasm` translates and how section 9's lowering is written.

Every value records what it was made from: the builder call `b.origin(v)` names the source values of the values built next, and `b.loc(where, text)` names a position in the original input. The toolkit keeps these records through every pass, so any value of any stage can be asked for its **trace**. This is the trace of the addition in the mid code of `sum`, three stages after the bytecode it came from:

```text
$ npm run js -- trace corpus/sum.listing sum i32.add
mid     %6 = i32.add %2, %1
tjs     %7 = checked_int32_add %3, %2, checks=overflow, state=%1
ign     %10 = add %9, %7, 1
source  Add r0, [1]                                                sum@13
```

The trace reads from the result back to the input: the mid value `i32.add` was made for the tjs value `checked_int32_add`, which was made for the ign value `add`, which was made for the bytecode `Add r0, [1]` at offset 13 of `sum`. When compiled code computes a wrong result, this is how the faulty instruction is found, and it costs the implementer two builder calls per translated instruction.

### 3.4 mid and its backends already exist

**mid** is the IR that the repository's front ends share (`packages/mid`). Its ops are WebAssembly's instructions, named as WebAssembly names them (`i32.add`, `i64.mul`, `i32.lt_s`), each with an `eval` of exact WebAssembly semantics, plus pointers and stack frames for C. Its values are machine words: 32-bit and 64-bit integers, floats, vectors. One optimizer, `optimizeMid`, runs on it, and four backends in `packages/backend` compile it.

| Backend | Output | How the output runs |
| --- | --- | --- |
| WebAssembly | a module's bytes | any WebAssembly engine, including the one in node |
| x86-64 | GNU assembler text | the system C compiler assembles and links it into a shared object, which a small C host loads |
| AArch64 | GNU assembler text | the same, on an arm64 machine |
| RV32 | a code image, encoded by the toolkit itself | an emulator, or an ESP32-P4 board |

A front end that produces mid therefore gets machine code for four targets without writing any of it. The C compiler `apps/c` and the WebAssembly compiler `apps/wasm` both work this way, and so will `apps/js`.

### 3.5 Why JavaScript needs an IR of its own above mid

`apps/wasm` is the model for `apps/js`, and the comparison shows the one place where the model does not carry over.

| Stage | apps/wasm | apps/js |
| --- | --- | --- |
| Input | a `.wasm` binary | node's listing of a program's bytecode |
| Reading it | `binary.ts` | `listing.ts`, `decode.ts`, `program.ts` |
| Checking it | `validate.ts` | every decoded instruction must print as V8 printed it |
| Translation to SSA | `translate.ts`, to mid | `translate.ts`, to ign |
| Reference interpreter | mid's evals, with `Instance` as their context | ign's evals, with `HostRuntime` as their context |
| Machine code | mid goes to the backends | `speculate.ts` types integer functions into tjs, `checks.ts` removes the checks it can, `lower.ts` takes tjs to mid |

A WebAssembly instruction means the same thing every time: `i32.add` adds two 32-bit integers, so the WebAssembly translator can emit the mid op `i32.add` directly. A bytecode does not. `Add r0, [1]` is a 32-bit addition when both values are small integers, a floating-point addition for other numbers, a concatenation for strings, and a call to user code for objects. No single mid op is `Add`.

The project therefore has an IR whose ops are JavaScript's operations, named **ign** after the interpreter whose bytecode it mirrors, and a separate lowering that decides which machine operations implement each ign op in a given function. In milestone 1 that decision is made once per function and has two outcomes: all values are 32-bit integers, or the function is not compiled. Between ign and mid sits a third level, **tjs**: the same JavaScript operations, typed, each carrying the checks that make the typed operation agree with JavaScript's. Every type decision is made when ign is translated to tjs, every check that can be removed is removed on tjs, and the step from tjs to mid only translates. Later steps refine the decisions with feedback; the three levels stay. The [tjs document](02-tjs-typed-js-ir-step-3.md) specifies the middle level.

### Key points

- An op with an `eval` can run, so an IR is also an interpreter. Step 2's interpreter is `module.run` on ign.
- Printed IR uses `%n = arg` for a block parameter and `block(args)` for an edge. These replace the phi functions of other SSA notations.
- `b.loc` and `b.origin` give every later value a trace back to the bytecode instruction. Call them in every translation.
- mid is a typed machine-level IR with four backends. Producing mid is the only thing a front end has to do to get machine code.
- JavaScript's operators are untyped, so `apps/js` translates bytecode to ign first and reaches mid through tjs, a separate typed level.

## 4. One function, end to end

This section follows `sum` through every stage of milestone 1 and shows the real output of each stage. Sections 5 to 9 then take the stages one at a time. The commands are those of the spike implementation that accompanies this guide (section 10.1 says what the spike is and how to apply it); each can be run in `apps/js` as printed.

![Milestone 1 pipeline: 7 stages and their files](img/milestone-1-pipeline.png)

The drawing shows the stages in the order the section visits them. The files in the box "Corpus files" are the boundary: to their left is the one stage that runs V8, and everything to their right and below reads them.

### 4.1 Capture

`npm run corpus` runs every program of `apps/js/corpus/` under node with `--print-bytecode` and writes two files beside each: the listing of the program's own functions and the text the program printed. For `sum.js` these are `sum.listing`, which begins as follows, and `sum.stdout`, which holds the line `45 4999950000`.

```text
# corpus/sum.js under node v22.23.5 (V8 12.4.254.21-node.57); made by npm run corpus
 - shared_info: 0x0280046bbfb1 <SharedFunctionInfo>
[generated bytecode for function:  (0x0280046bbfb1 <SharedFunctionInfo>)]
Bytecode length: 42
Parameter count 1
Register count 6
Frame size 48
    0 E> 0x25747fe4a778 @    0 : 85 00 00 02       CreateClosure [0], [0], #2
         0x25747fe4a77c @    4 : c9                Star0
   83 S> 0x25747fe4a77d @    5 : 21 01 00          LdaGlobal [1], [0]
```

The function with the empty name is the program's top-level code. Everything after this point reads only these two files, so it runs on any version of node.

### 4.2 Import

The importer parses the listing, decodes each instruction from its bytes, and checks that what it decoded prints exactly as V8 printed it. The command `bytecode` shows the result for one function.

```text
$ npm run js -- bytecode corpus/sum.listing sum
sum: 2 parameters (the receiver included), 3 registers, 17 instructions
     0  LdaZero
     1  Star0
     2  LdaZero
     3  Star1
     4  Ldar a0
     6  TestLessThan r1, [0]
     9  JumpIfFalse [20]  -> 29
    11  Ldar r1
    13  Add r0, [1]
    16  Mov r0, r2
    19  Star0
    20  Ldar r1
    22  Inc [2]
    24  Star1
    25  JumpLoop [21], [0], [3]  -> 4
    29  Ldar r0
    31  Return
```

### 4.3 Translate to ign

The translator turns the 17 instructions into an ign function of eight operations and three jumps.

```text
$ npm run js -- ir corpus/sum.listing sum
fn sum(%closure, %this, %a0) {
  entry:
    %3 = context %closure
    jump b0()
  b0:
    %4 = smi 0
    %5 = smi 0
    jump b4(%5, %4)
  b4:
    %7 = arg
    %9 = arg
    %8 = lt %7, %a0, 0
    br %8, b11(), b29()
  b11:
    %10 = add %9, %7, 1
    %11 = inc %7, 2
    jump b4(%11, %10)
  b29:
    ret %9
}
```

Every block is named after the bytecode offset it starts at: `b4` is the loop's test at offset 4, `b11` its body, `b29` the code after it. The block `b4` has two parameters, `%7` and `%9`. They are what became of the registers `r1` and `r0`: the value of `i` and the value of `s` at the top of each iteration. The nine instructions that moved values between registers and the accumulator have produced nothing, and neither has `Mov r0, r2`, whose result no instruction reads. The last number of `lt`, `add` and `inc` is the feedback slot, carried along as an attribute.

### 4.4 Interpret

Running the program means calling `module.run` on its top-level function with a context that supplies the global object and the means to call functions. The option `--check` compares what the program printed with `sum.stdout`.

```text
$ npm run js -- run corpus/sum.listing --check
45 4999950000
same output as node
```

The second number is larger than any 32-bit integer. The interpreter computes it correctly because the `eval` of `add` is the host's `+` on host numbers. The compiled code of the next stage cannot, and how it avoids returning a wrong answer is the main subject of section 9.

### 4.5 Lower to mid

`sum` computes only on integers and booleans, so the integer lowering accepts it. The top-level function does not qualify, and the tool says why on its error stream: `not an integer function: main: main@0 CreateClosure [0], [0], #2: closure is outside the integer subset`.

```text
$ npm run js -- mid corpus/sum.listing sum
fn sum(%0) {
  entry:
    jump b0()
  b0:
    %3 = i32.const 0
    %4 = i32.const 0
    jump b4(%4, %3)
  b4:
    %1 = arg
    %2 = arg
    %5 = i32.lt_s %1, %0
    br %5, b11(), b29()
  b29:
    ret %2
  b11:
    %6 = i32.add %2, %1
    %7 = i32.xor %2, %6
    %8 = i32.xor %1, %6
    %9 = i32.and %7, %8
    %10 = i32.const 0
    %11 = i32.lt_s %9, %10
    br %11, bail(), ok1()
  bail:
    unreachable
  ok1:
    %12 = i32.const 1
    %13 = i32.add %1, %12
    jump b4(%13, %6)
}
```

The function now has one parameter of type `i32` and the same blocks as before, plus two new ones. The ign op `add %9, %7` has become `%6 = i32.add` followed by four operations that test whether the 32-bit addition overflowed, and a branch to the block `bail` if it did. JavaScript numbers do not wrap around, so a 32-bit sum that overflowed is not the JavaScript result, and the code must not continue with it. `bail` contains the single instruction `unreachable`, which stops the function with a trap. The increment `i + 1` in `ok1` has no such test. It runs only after `i < n` has held, so `i` is at most 2³¹ − 2 and `i + 1` cannot overflow; the check elimination of section 9 removed its test.

### 4.6 Compile, and call on every engine

The backends take the mid function as it is. This is the x86-64 backend's output for it on the machine this guide was written on.

```text
$ npm run js -- asm corpus/sum.listing sum
__ctkw_f0:
.L__ctkw_f0_0:
.L__ctkw_f0_1:
  xor eax, eax
  xor edx, edx
  jmp .L__ctkw_f0_3
  .p2align 4
.L__ctkw_f0_2:
  lea edx, [rdx + 1]
  mov rax, rcx
.L__ctkw_f0_3:
  cmp edx, edi
  jl .L__ctkw_f0_5
.L__ctkw_f0_4:
  ret
.L__ctkw_f0_5:
  lea ecx, [rax + rdx]
  xor eax, ecx
  mov rsi, rdx
  xor esi, ecx
  and eax, esi
  cmp eax, 0
  jge .L__ctkw_f0_2
.L__ctkw_f0_6:
  jmp .L__ctkw_f0_trap1
.L__ctkw_f0_trap1:
  and rsp, -16
  mov edi, 1
  call ctkw_trap@PLT
  ud2
```

The command `call` runs one function with the same arguments on four engines: the ign interpreter, mid's interpreter, the WebAssembly backend's output on node's own WebAssembly engine, and the native backend's output as a shared object.

```text
$ npm run js -- call corpus/sum.listing sum 10
ign interpreter       45
mid interpreter       45
Wasm on node's engine 45
native x64            45

$ npm run js -- call corpus/sum.listing sum 100000
ign interpreter       4999950000
mid interpreter       trap: unreachable
Wasm on node's engine trap: unreachable
native x64            trap: unreachable
```

For the argument 10 all four agree. For 100000 the sum leaves the 32-bit range on the way, and the three compiled forms stop with a trap at the same point instead of returning a wrapped number. A trap is the compiled code's way of saying "this call is outside what I was compiled for". The caller responds by making the same call on the interpreter, whose answer is the right one.

### Key points

- The whole pipeline is five transformations: capture, import, translate, lower, compile. Each has a printed form and a command that shows it.
- Translation removes the register moves and makes the loop's changing values explicit as block parameters.
- Lowering is where types appear. It adds the checks that make 32-bit machine arithmetic agree with JavaScript's arithmetic, or stop.
- The three compiled forms of a function must agree with each other on every input, and with the interpreter on every input they do not trap on. That sentence is the test of step 3.

## 5. Reading Ignition bytecode

Section 2 read a listing by its text. The importer reads it by its bytes, and this section gives the rules for that: how an instruction is encoded, how each kind of operand is stored and printed, how registers are numbered, and where jumps go. It ends with the full set of bytecodes, grouped by what milestone 1 does with each. Every rule here was checked against node: the spike decodes 9,303 instructions from one capture, covering 96 different bytecodes, and prints every one of them exactly as V8 did.

### 5.1 The table: one row per bytecode

An instruction is one byte that says which bytecode it is, followed by that bytecode's operands. Which operands a bytecode has is fixed, and V8 declares all of it in one macro, `BYTECODE_LIST` in `src/interpreter/bytecodes.h`. The script `apps/js/tools/gen-bytecodes.mjs` turns that header into `src/bytecodes.ts`, an array in which the row at index *i* describes the bytecode whose first byte is *i*:

```ts
export const BYTECODES: readonly BytecodeRow[] = [
  ['Wide', 'None'],                                          // 0x00
  ['ExtraWide', 'None'],                                     // 0x01
  // …
  ['Ldar', 'WriteAccumulator', 'Reg'],                       // 0x0b
  ['LdaZero', 'WriteAccumulator'],                           // 0x0c
  ['LdaSmi', 'WriteAccumulator', 'Imm'],                     // 0x0d
  // …
  ['Add', 'ReadWriteAccumulator', 'Reg', 'Idx'],             // 0x3b
  // …
  ['JumpLoop', 'ClobberAccumulator', 'UImm', 'Imm', 'Idx'],  // 0x8e
  // …
  ['Star0', 'ReadAccumulatorWriteShortStar'],                // 0xc9
  ['Illegal', 'None'],                                       // 0xca
];
```

A row is the bytecode's name, how it uses the accumulator, and the types of its operands in order. The table for V8 12.4.254.21 has 203 rows. The table is generated and never edited by hand, because the position of a row is the encoding: a row inserted or removed anywhere shifts every byte value after it, which is exactly what happens between V8 versions and why the project pins one.

### 5.2 Operands

There are sixteen operand types. Each has a size, a signedness and a printed form.

| Operand type | What it holds | Bytes | Signed | Printed as |
| --- | --- | --- | --- | --- |
| `Reg`, `RegOut` | one register, read or written | scalable | yes | `r0`, `a0`, `<this>`, `<context>`, `<closure>` |
| `RegList`, `RegOutList` | the first of a run of registers; the next operand is the count | scalable | yes | `r1-r3` |
| `RegCount` | the length of the list before it | scalable | no | not printed |
| `RegPair`, `RegOutPair` | the first of two consecutive registers | scalable | yes | `r1-r2` |
| `RegOutTriple` | the first of three | scalable | yes | `r1-r3` |
| `Idx` | an index: a constant pool entry, a feedback slot, a context slot | scalable | no | `[3]` |
| `UImm` | an unsigned number: a jump distance, a context depth | scalable | no | `[20]` |
| `Imm` | a signed number: a small integer | scalable | yes | `[-1]` |
| `Flag8`, `Flag16` | flag bits | 1, 2 | no | `#2` |
| `RuntimeId` | the number of a runtime function | 2 | no | its name: `[DefineClass]` |
| `IntrinsicId`, `NativeContextIndex` | the number of an intrinsic, of a native context slot | 1 | no | its name |

A **scalable** operand is one byte wide by default. The two **prefix** bytes change that for the instruction that follows: after `Wide`, byte `00`, every scalable operand is two bytes, and after `ExtraWide`, byte `01`, four. Multi-byte operands are little-endian. V8 prints the prefix as a suffix of the name. Three real lines show the three widths, and one shows a fixed two-byte operand:

```text
0d 0f                      LdaSmi [15]
00 2f e5 ff b6 00 0c 01    GetNamedProperty.Wide r20, [182], [268]
01 0d 00 00 00 40          LdaSmi.ExtraWide [1073741824]
68 b0 01 f7 01             CallRuntime [DebugPrint], r2-r2
```

In the second line the bytes `e5 ff` are the signed 16-bit number -27, `b6 00` is 182 and `0c 01` is 268. In the last line `b0 01` is runtime function number 432, which stays two bytes wide whatever the prefix, `f7` is the register `r2` and `01` is the count of the list, which is not printed separately.

The names of runtime functions, intrinsics and native context slots come from tables inside V8 that the listing does not contain. The importer therefore takes those three kinds of name from the text and keeps the number from the bytes. Every other operand is decoded from the bytes alone, and the text is used only to check the result.

### 5.3 Register operands

A register operand is a signed number that names a slot of the frame. The numbering looks odd because it is the slot's distance from the frame pointer in V8's actual frame layout.

| Operand value | Register | Example from `sum` |
| --- | --- | --- |
| -7, -8, -9, … | `r0`, `r1`, `r2`, …: register *n* is the operand -7 - *n* | `f9` is `r0`, `f8` is `r1`, `f7` is `r2` |
| 2 | `<this>`, the receiver |  |
| 3, 4, 5, … | `a0`, `a1`, `a2`, …: argument *n* is the operand 3 + *n* | `03` is `a0` |
| -1 | `<context>` |  |
| -2 | `<closure>` |  |

A register list names consecutive registers in increasing register number, so the operand value falls by one for each local register in the list: the list `r3-r5` is the operand -10 with the count 3. V8 prints an empty list as its first register twice, `r0-r0`; the importer's printer must do the same for the check of section 5.1 to hold.

The sixteen bytecodes `Star0` to `Star15` exist to save a byte: `Star0` is one byte, while `Star r0` would be two. They have no operand, and the register is part of the name. They occupy the last sixteen rows before `Illegal`, in descending order, so `Star0` is byte `c9` and `Star15` is byte `ba`.

### 5.4 Jumps

A jump's first operand is a distance in bytes, and its direction depends on the bytecode. For `JumpLoop` the target is the instruction's own offset minus the operand, because `JumpLoop` only ever goes back to the head of a loop. For every other jump the target is the instruction's offset plus the operand. In `sum`, `JumpIfFalse [20]` at offset 9 goes to 29, and `JumpLoop [21], [0], [3]` at offset 25 goes to 4; its other two operands are the nesting depth of the loop and a feedback slot. V8 prints the target after the instruction, as `(0x3827b958a4e5 @ 29)`. The importer computes it from the operand and ignores the printed one.

Two more forms exist for distances and tables that do not fit an operand. A bytecode whose name ends in `Constant`, such as `JumpIfFalseConstant [4]`, takes its distance from constant pool entry 4. `SwitchOnSmiNoFeedback [first], [count], [base]` reads a table of distances from `count` consecutive constant pool entries. The spike does not translate either yet; section 10 lists them as a task.

### 5.5 The handler table

The line `Handler Table (size = 16)` in a listing is followed by one row per `try` block:

```text
   from   to       hdlr (prediction,   data)
  (   3,  17)  ->    17 (prediction=1, data=0)
```

The row says that an exception thrown by an instruction at an offset from 3 up to, but not including, 17 continues at offset 17, and that register `r0` holds the context to restore before it does. The importer parses the table and keeps it. Milestone 1 does not execute it: a function that needs its handler table is reported as not yet supported.

### 5.6 The bytecode set, by what milestone 1 does with it

Of the 203 rows, twelve never appear in a function to translate: the two prefixes, the nine debugger breakpoints, and `Illegal`. The remaining 191 fall into four groups.

| Group | Bytecodes | Count |
| --- | --- | --- |
| Translated by the spike: moves and constants | `Ldar`, `Star`, `Star0`–`Star15`, `Mov`, `LdaZero`, `LdaSmi`, `LdaUndefined`, `LdaNull`, `LdaTheHole`, `LdaTrue`, `LdaFalse`, `LdaConstant` | 27 |
| Translated by the spike: operators | the 12 binary operators and their 12 `…Smi` forms, `Inc`, `Dec`, `Negate`, `BitwiseNot`, `ToNumeric`, the 6 comparisons, `LogicalNot`, `ToBooleanLogicalNot`, `TypeOf`, `TestReferenceEqual`, `TestNull`, `TestUndefined`, `TestUndetectable` | 42 |
| Translated by the spike: control | `Jump`, `JumpLoop`, the 10 conditional jumps, `Return`, `Throw` | 14 |
| Translated by the spike: globals, contexts, closures | `LdaGlobal`, `LdaGlobalInsideTypeof`, `StaGlobal`, `CreateFunctionContext`, `CreateBlockContext`, `PushContext`, `PopContext`, the 4 context loads, the 2 context stores, `ThrowReferenceErrorIfHole`, `CreateClosure` | 15 |
| Translated by the spike: properties and calls | the 4 named and keyed property loads and stores, `CreateEmptyObjectLiteral`, `CreateEmptyArrayLiteral`, the 4 `CallUndefinedReceiver` forms, the 4 `CallProperty` forms, `CallAnyReceiver` | 15 |
| To add in milestone 1: conversions and tests | `TestTypeOf`, `TestInstanceOf`, `TestIn`, `ToName`, `ToNumber`, `ToObject`, `ToString`, `ToBoolean` | 8 |
| To add in milestone 1: defining and deleting properties | `DefineNamedOwnProperty`, `DefineKeyedOwnProperty`, `DefineKeyedOwnPropertyInLiteral`, `StaInArrayLiteral`, `DeletePropertyStrict`, `DeletePropertySloppy`, `CloneObject` | 7 |
| To add in milestone 1: construction and argument forms | `Construct`, `CallWithSpread`, `ConstructWithSpread`, `CreateRestParameter`, `CreateUnmappedArguments`, `CreateRegExpLiteral`, `CreateArrayFromIterable`, `GetIterator` | 8 |
| To add in milestone 1: control | the 11 `Jump…Constant` forms, `SwitchOnSmiNoFeedback`, `Debugger`, `IncBlockCounter` | 14 |
| Blocked by the listing (section 6.5) | `CreateArrayLiteral`, `CreateObjectLiteral`, `GetTemplateObject` | 3 |
| Later steps: exceptions | `CreateCatchContext`, `SetPendingMessage`, `ReThrow` | 3 |
| Later steps: generators and async functions | `SwitchOnGeneratorState`, `SuspendGenerator`, `ResumeGenerator` | 3 |
| Later steps: classes and `super` | `GetNamedPropertyFromSuper`, `GetSuperConstructor`, `FindNonDefaultConstructorOrConstruct`, `ConstructForwardAllArgs`, `ThrowSuperNotCalledIfHole`, `ThrowSuperAlreadyCalledIfNotHole`, `ThrowIfNotSuperConstructor` | 7 |
| Later steps: calls into V8's runtime | `CallRuntime`, `CallRuntimeForPair`, `CallJSRuntime`, `InvokeIntrinsic` | 4 |
| Later steps: `for`-`in` | the 5 `ForIn…` bytecodes, `GetEnumeratedKeyedProperty` | 6 |
| Later steps: scripts, modules, `eval`, `with` | the 2 script context stores, the 6 `LdaLookup…` forms, `StaLookupSlot`, the 2 module variable bytecodes, `CreateEvalContext`, `CreateWithContext` | 13 |
| Later steps: other | `CreateMappedArguments`, `Abort` | 2 |

The spike translates 113 of the 191. Milestone 1 adds 37, all of which are a few lines each on host values. The other 41 wait for a later step or for a decision about the importer, and a function that uses one of them is reported with the bytecode's name and offset instead of being translated wrongly.

### Key points

- The first byte of an instruction indexes a generated table that gives the bytecode's name and operand types. The table is specific to one V8 version.
- Scalable operands are 1, 2 or 4 bytes depending on a prefix byte; five operand types have a fixed size.
- A register operand is a signed frame offset: -7 and below are locals, 3 and above are arguments, 2 is the receiver, -1 and -2 are the context and the closure.
- Jump targets are computed from the instruction's offset and its first operand, backward only for `JumpLoop`.
- The importer decodes from bytes and uses V8's text as a check. That check is what makes a wrong table or a wrong operand rule fail immediately.

## 6. Capturing bytecode from node

The importer's input is text that V8 prints for its own developers. Nothing about that text is specified, and getting a complete, unmixed copy of it turned out to need four separate precautions. This section describes the capture as it has to be built, and gives for each precaution the failure that made it necessary. It ends with what the text cannot tell us at all.

### 6.1 The driver

A **capture** is one run of a program under node that produces two things: the bytecode listing of the program's functions, and the program's own output, which later serves as the expected result. Node does not run the program directly. It runs a small **driver**, `src/driver.cjs`, which loads the program:

```js
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(process.env.CTK_PROGRAM, 'utf8');
const out = fs.openSync(process.env.CTK_OUT, 'w');
process.stdout.write = chunk => (fs.writeSync(out, typeof chunk === 'string' ? chunk : Buffer.from(chunk)), true);
const main = vm.compileFunction(source, [], { filename: process.env.CTK_PROGRAM });
%DebugPrint(main);
main.call(undefined);
```

The module `capture.ts` starts it with `node --allow-natives-syntax --print-bytecode --single-threaded driver.cjs` and with V8's standard output connected to a file. Each line of the driver answers one problem.

**The program is compiled as a function body.** `vm.compileFunction` compiles the source the way node compiles a CommonJS module: as the body of one function. The program's top-level declarations are then locals of that function, and every function the program defines is created by a `CreateClosure` bytecode that the listing shows. The alternative, compiling it as a classic script, makes top-level functions properties of the global object, and V8 sets those up with one call into its runtime whose argument is an array the listing prints only as `<FixedArray[2]>`. The names and the functions would be unrecoverable.

**`%DebugPrint(main)` marks the program's own listing.** A capture contains far more than the program. Node's internal JavaScript is compiled lazily like any other code, so every internal function that happens to run for the first time during the capture is listed too: between 70 and 100 functions in the captures made for this guide, and several hundred kilobytes of text. `%DebugPrint` prints the object it is given, including the line `  - shared_info: 0x0280046bbfb1 <SharedFunctionInfo> `. That address is the one in the header of the program's top-level listing, so the importer knows where the program starts.

**The program's output goes to a file.** V8 prints listings to the process's standard output, which is where `console.log` writes too. The driver replaces `process.stdout.write` with a function that writes to the file named by `CTK_OUT`, so standard output carries only V8's text.

### 6.2 Standard output must be a file, not a pipe

The first version of the capture read V8's output through a pipe, as `child_process.spawnSync` does by default. Two of its first six runs produced a listing that was cut in the middle of a line:

```text
listing line 12270: function refresh: expected an instruction or its constant pool:
  "  972 E> 0x33d98db102b1 @ [generated bytecode for function: shouldColorize (0x… <SharedFunctionInfo shouldColorize>)]"
```

The rest of the listing of `refresh` never appeared; the text simply resumed with the next function. With standard output opened as a file instead, sixteen captures out of sixteen were complete and contained the same 101 functions each. The cause I infer, without having traced it inside node, is that node switches a pipe on its standard output to non-blocking mode when it first uses it, and that V8 prints through C's buffered output, which drops data when a non-blocking pipe is full. What is established is the observation: through a pipe, text is lost in a fraction of runs; into a file, none was.

This failure is the reason the listing parser checks two redundant facts for every function: the bytes of its instructions must add up to the "Bytecode length" in its header, and the constant pool must have as many entries as its header announces. A truncated listing fails one of them with the line number.

### 6.3 Lazy compilation decides what is in a listing

V8 prints a function's bytecode when it generates it, and it generates it when the function is first called (section 2.1). A function that the program defines but does not call during the capture has no listing. The importer records such a function as known but not compiled, and the interpreter raises an error with that explanation if anything calls it.

The flag `--no-lazy` looks like the remedy and is not. In a test it raised the number of listings in a capture from 72 to 485, nearly all of them node's internal functions, and a top-level function that the program never called was still missing. The capture therefore runs with lazy compilation as it is, and a corpus program is expected to call what it defines.

The flag `--single-threaded` is a precaution of a different kind. It turns off V8's background threads, so that no compilation job can print while the main thread prints. I did not observe interleaved output without it once standard output was a file; it stays because it costs nothing and removes the possibility.

### 6.4 From a capture to a program

Three functions turn the captured text into the importer's data structure.

`parseListing` in `listing.ts` splits the text into one record per function. It recognizes a function by its header line and reads what follows with one regular expression per kind of line:

```ts
const HEADER = /^\[generated bytecode for function: (.*) \((0x[0-9a-f]+) <SharedFunctionInfo.*>\)\]$/;
const FIELD = /^(Bytecode length|Parameter count|Register count|Frame size):? (\d+)$/;
const INSTR = /^\s*(?:(\d+) ([SE])> )?\s*0x[0-9a-f]+ @ +(\d+) : ((?:[0-9a-f]{2} )+) *(.*)$/;
const POOL = /^Constant pool \(size = (\d+)\)$/;
const ENTRY = /^ +(\d+)(?:-(\d+))?: (.*)$/;
const TABLE = /^Handler Table \(size = (\d+)\)$/;
const ROW = /^\s*\(\s*(\d+),\s*(\d+)\)\s+->\s+(\d+) \(prediction=(\d+), data=(\d+)\)$/;
const POSITIONS = /^Source Position Table \(size = (\d+)\)$/;
const MARK = /^ - shared_info: (0x[0-9a-f]+) <SharedFunctionInfo/;
```

Two details of the format are easy to miss. A constant pool entry line may cover a range, `3-5: …`, meaning that entries 3, 4 and 5 hold the same value. And any line that matches none of the patterns is skipped, because V8 prints other things to the same stream, the `%DebugPrint` output among them.

`importProgram` in `program.ts` then builds the program. It takes the function whose address `%DebugPrint` marked as the root, decodes it, and follows every `<SharedFunctionInfo …>` entry of its constant pool to the listing with the same address, recursively. Functions of node that are not reachable this way are dropped. Each imported function gets an `id` that is unique in the program: `main` for the root, the function's own name otherwise, with a suffix when two functions share a name.

`programListing` produces the text that is committed to the repository beside a corpus program: the mark line and, verbatim, the listings of exactly the functions `importProgram` would reach. For the corpus of the spike these files are between 3 and 18 kilobytes.

### 6.5 What the listing does not give exactly

V8 prints constant pool entries in a short form meant for a person skimming a listing. For some kinds of constant the short form is the whole value. For others it is not, and no setting of this node build prints more: the flag `--print-ast` is accepted and prints nothing. The table shows what V8 printed for each kind in the tests made for this guide.

| Constant in the source | What V8 prints | Exact |
| --- | --- | --- |
| `15` | no constant: the operand of `LdaSmi [15]` | yes |
| `2147483648` | `<HeapNumber 2147483648.0>` | yes: an integral number is printed in full |
| `0.3333333333333333` | `<HeapNumber 0.333333>` | no: six significant digits |
| `1.7976931348623157e308` | `<HeapNumber 1.79769e+308>` | no |
| `"log"` | `<String[3]: #log>` | yes |
| a string with a tab, a newline, a NUL, a backslash | `\x09`, `\n`, `\x00`, `\\` in place of the character | recoverable, with care |
| `"ünïcödé ✓"` | `<String[12]: u#\xfcn\xefc\xf6d\xe9 \x2713 …>` | no: the escapes have no fixed length |
| `123456789012345678901234567890n` | `<BigInt ...14083847773837265618>` | no: the leading digits are cut |
| `[1, 2, 3]` | `<ArrayBoilerplateDescription PACKED_SMI_ELEMENTS, 0x… <FixedArray[3]>>` | no: the elements are absent |
| `{ p: 1, q: "two" }` | `<ObjectBoilerplateDescription[4]>` | no: keys and values are absent |
| a scope | `<ScopeInfo FUNCTION_SCOPE>` | only its kind |

The importer does not guess. `parseConstant` returns `{ kind: 'inexact', what, text }` for every constant it cannot reproduce exactly, and the translator refuses an instruction that needs such a value, naming the reason. This is what the spike prints for a program containing `7 / 2`, which V8's parser folds to the constant 3.5:

```text
not translated: main @61: LdaConstant [4]: the constant is a number that is not integral (V8 prints six digits)
```

The practical consequence is a restriction on the corpus of milestone 1. A corpus program may not contain a non-integral number literal, an array or object literal with elements, a template literal, a class, a BigInt literal, or a string outside printable ASCII. The empty literals `[]` and `{}` are fine, because V8 compiles them to bytecodes without a constant. Section 11 discusses how to lift the restriction; it is the first decision to take after this milestone.

### 6.6 One version of V8, and tests that do not need it

`capture.ts` compares `process.versions.v8` with the version the bytecode table was generated from and refuses to capture under any other, with a message that names both. Node 22 contains V8 12.4.254.21 throughout its release line, so any node 22 can capture.

The repository's machines do not all run node 22. The continuous integration job does; the gate hosts and the laptop run node 24, whose V8 is a later version, for which no table has been generated. The tests therefore read the committed `.listing` and `.stdout` files and need no capture. The tests that do capture, which compare a fresh capture with the committed files and decode node's internal listings as an extra corpus, are skipped with a stated reason when the running node is not the pinned one. Under node 22 the spike's 49 tests all pass; with captures switched off by `CTK_JS_CAPTURE=0`, 42 pass and the 7 that capture are skipped. Running the suite under node 24 itself is listed in section 10 as a check to make on the gate host, since this guide was written on a machine with node 22 only.

### Key points

- The driver compiles the program as a function body, marks its listing with `%DebugPrint`, and sends the program's own output to a file.
- V8's standard output must be a file. Through a pipe, part of the text was lost in two runs out of six.
- Only functions that ran have a listing, and node's own functions are in the capture too. The program is the marked function plus everything its constant pools reach.
- Numbers that are not integral, non-ASCII strings, BigInts and the contents of array and object literals cannot be recovered from the text. The importer marks them and the translator refuses to use them.
- Captures need node 22. Everything else, the tests included, reads committed listings and runs on any node.

## 7. The ign IR

ign is the IR in which the project holds JavaScript code: one op for each operation V8's bytecode performs on JavaScript values, in SSA form. This section specifies its ops, the translation from bytecode, and the interface through which its evals reach the world outside their arguments. It also records the decisions that shaped it and the alternatives that were set aside, because the later steps build on these choices and should not have to rediscover why they were made.

### 7.1 What an ign function looks like

An ign function stands for one bytecode function. Its parameters are `(closure, this, a0, a1, …)`: the function object being run, which the bytecode calls `<closure>`; the receiver; and the declared parameters. Its blocks are named after the bytecode offsets they start at, with one extra block, `entry`, that the translator adds in front. Its values are JavaScript values. It has no registers and no accumulator.

The IR is defined in `src/ir.ts` with the toolkit's `tk.ir`. This excerpt shows the three shapes an op definition takes:

```ts
export const Ign = tk
  .ir('ign')
  .use(tk.frag.edges, numeric)
  // a constant: no arguments, one attribute
  .op('smi', { attrs: { value: 'int' }, constant: true, eval: (_, { value }) => value })
  // an operation that asks the runtime: the third parameter of eval is the context of module.run
  .op('global_get', { attrs: { key: 'str', slot: 'int', inside_typeof: 'bool?' }, effect: 'read',
    eval: (_, { key: name, inside_typeof }, rt: Rt) => rt.globalGet(name, !!inside_typeof) })
  // an operation with any number of arguments: (callee, receiver, arguments…)
  .op('call', { args: '*', attrs: { slot: 'int' }, effect: 'call',
    eval: ([callee, receiver, ...args], _, rt: Rt) => rt.call(callee, receiver, args) })
  // …
```

The operators are defined from three tables, so that adding one is one line:

```ts
export const BINARY: Record<string, (a: any, b: any) => unknown> = {
  add: (a, b) => a + b,
  sub: (a, b) => a - b,
  mul: (a, b) => a * b,
  // … div, mod, exp, bitor, bitxor, bitand, shl, sar
  shr: (a, b) => a >>> b,
};

const numeric = tk.fragment('ign-operators').define(ir => {
  for (const [name, f] of Object.entries(BINARY))
    ir.op(name, { args: 2, attrs: { slot: 'int' }, effect: 'call', eval: ([a, b]: unknown[]) => f(a, b) });
  // … the same for COMPARE and UNARY
});
```

Two fields of these definitions deserve a sentence each. The field `effect` marks an op that the toolkit's standard passes must neither delete when its result is unused nor evaluate at compile time. Every operator has it, because `a + b` in JavaScript can call a user-defined `valueOf` method, and deleting or reordering that call would change the program. And the attribute `slot` holds the feedback slot number from the bytecode; no eval reads it in this milestone.

### 7.2 The ops

The spike defines 48 ops of its own, beside the terminators `jump`, `br`, `switch` and `ret` that `tk.frag.edges` supplies.

| Group | Ops | Attributes | Meaning of the eval |
| --- | --- | --- | --- |
| Constants | `smi`, `num`, `str`, `oddball` | `value`; for `oddball`, `which`: undefined, null, true, false or hole | the constant |
| Binary operators | `add`, `sub`, `mul`, `div`, `mod`, `exp`, `bitor`, `bitxor`, `bitand`, `shl`, `sar`, `shr` | `slot` | the host's operator on two values |
| Comparisons | `eq`, `strict_eq`, `lt`, `gt`, `le`, `ge` | `slot` | the host's comparison; a boolean |
| Unary operators | `inc`, `dec`, `neg`, `bitnot`, `to_numeric` | `slot` | the host's operator; `inc` and `dec` keep a BigInt a BigInt |
| Tests of one value | `is`, `to_boolean`, `not`, `typeof`, `ref_eq` | for `is`, `which`: null, undefined, nullish, true, false or receiver | a boolean, or the `typeof` string |
| Variables not yet initialized | `throw_if_hole` | `key`: the variable's name | throws a `ReferenceError` if the value is the hole |
| Global object | `global_get`, `global_set` | `key`, `slot`, `inside_typeof` | asks the runtime |
| Contexts | `context`, `ctx_new`, `ctx_get`, `ctx_set` | `slot`, `depth`, `immutable`, `slots`, `scope` | asks the runtime |
| Closures | `closure` | `target`: the id of the function; `cell`, `flags` | asks the runtime |
| Objects | `new_object`, `new_array`, `get_named`, `set_named`, `get_keyed`, `set_keyed` | `key`, `slot` | the host's property access |
| Calls | `call` | `slot` | asks the runtime; arguments are callee, receiver, then the call's arguments |
| Exceptions | `throw` |  | a terminator: throws its argument as a host exception |

The correspondence with bytecodes is not one to one, by design. `Add r0, [1]` and `AddSmi [1], [2]` are both `add`; in the second, the right operand is a `smi` constant. The ten conditional jumps are all `br`, preceded where needed by `to_boolean` or `is`. The **hole** is the value V8 stores in a `let` or `const` variable before its declaration has run; a program can never obtain it, and `throw_if_hole` is the check that guarantees so. It is represented by a unique symbol, `HOLE`, exported from `ir.ts`.

One rule of the toolkit constrains the attribute names. An attribute becomes a property of the op's values, so it may not have the name of a property that every value already has: `name`, `fn`, `args`, `uses`, `block`, `loc`, `kind`. The names `id`, `ref`, `op`, `attrs` and `spec` are taken in the same way. The toolkit rejects such a definition when the IR is created:

```text
TypeError: op throw_if_hole: attr 'name' would hide the value member 'name'
```

This is why a property name is the attribute `key` and a closure's function is the attribute `target`.

### 7.3 From instructions to blocks

A **basic block** is a run of instructions that is only entered at its first instruction and only left at its last. The translator finds the blocks of a bytecode function in two passes over its instructions.

The first pass collects the **leaders**, the offsets at which a block starts: offset 0, the target of every jump, and the offset after every instruction that ends a block. An instruction ends a block if it is a jump, a `Return` or a `Throw`.

The second pass starts at offset 0 and follows the edges, marking the blocks it reaches and counting, for each block, how many edges enter it. Bytecode contains unreachable instructions, for example after a `return` inside a loop, and they must not become blocks: a block without a predecessor has no values for the registers. The count of entering edges is needed in section 7.4.

Then each reachable block gets an IR block named `b` followed by its offset, and the blocks are translated in increasing offset order. A block that ends without a jump, because the next instruction is a leader, gets an explicit `jump` to the next block.

### 7.4 From registers to values

The bytecode keeps its state in the accumulator, the registers, the parameters and the current context, and overwrites them freely. The IR needs a distinct value for each definition. The translator closes this gap with an **SSA builder**: a helper that is told about every write and every read of a variable, per block, and returns the right value for each read, inserting block parameters where the values of two predecessors meet.

The repository already has one, `SsaBuilder` in `packages/mid/src/ssa.ts`, which implements the algorithm of Braun and others ("Simple and Efficient Construction of Static Single Assignment Form", 2013) on blocks with parameters. `apps/wasm` uses it for WebAssembly's local variables. It assumes mid's value types in two places, so `apps/js` uses it through a subclass of twenty lines:

```ts
/** mid's SSA builder for an IR without value types: parameters are plain, and a variable read before any write is undefined */
class RegSsa extends SsaBuilder {
  override newBlock(name: string): Block {
    const blk = this.b.block(name) as Block;
    this.incoming.set(blk, []);
    return blk;
  }
  override newVarParam(blk: Block, x: number): V {
    const [p] = this.b.params(blk, 1) as V[];
    this.varParams.set(p, x);
    return p;
  }
  override zeroOf(x: number): V {
    // … an `oddball undefined`, made once in the entry block
  }
}
```

The variables are numbered: 0 is the accumulator, 1 is the current context, then the receiver and the arguments, then the registers. With the builder in place, the translation of most bytecodes is one line. These are the cases for the bytecodes of `sum`, taken from `translate.ts`, where `get`, `set`, `acc` and `setAcc` are four small functions that call `ssa.readVar` and `ssa.writeVar` for the current block:

```ts
if (n === 'Ldar') setAcc(get(i, o[0]));
else if (n === 'Star') set(i, o[0], acc());
else if (/^Star\d+$/.test(n)) ssa.writeVar(FIRST_PARAM + P + Number(n.slice(4)), cur, acc());
else if (n === 'Mov') set(i, o[1], get(i, o[0]));
else if (n === 'LdaZero') setAcc(b.smi(0));
else if (n in BINARY) setAcc(b[BINARY[n]](get(i, o[0]), acc(), { slot: o[1] }));
else if (n in COMPARE) setAcc(b[COMPARE[n]](get(i, o[0]), acc(), { slot: o[1] }));
else if (n in UNARY) setAcc(b[UNARY[n]](acc(), { slot: o[0] }));
```

The first four lines build nothing. They only change which value a variable currently names, which is why register moves leave no trace in the IR. The order of operands in the fifth and sixth lines follows V8: for `Add r0, [1]` the register is the left operand and the accumulator the right one.

The builder has one obligation that the translator must meet. A block can be completed, or **sealed**, only when all its predecessors have been translated, because only then are all the values that flow into it known. The translator counted the entering edges of each block in section 7.3; after building each terminator it decrements the count of every target and seals a target whose count reaches zero. A loop's first block is entered from before the loop and from the `JumpLoop` at the loop's end, so it is sealed when the `JumpLoop` is translated, and the values read inside the loop before that point are provisional block parameters that the builder completes, or removes if they turn out to be unnecessary, at that moment.

That last behaviour has a consequence for the translator's own code. A value obtained from `readVar` in an unsealed block can be removed later and replaced by another. The builder keeps track of this for the variables; a value that the translator stores in a variable of its own across other reads must be passed through `ssa.resolve(v)` before use. The spike avoids the problem by reading the operands of an instruction immediately before building its op.

Finally, each instruction's values are labelled with their origin by one call before the instruction is translated:

```ts
b.loc(`${f.id}@${i.offset}`, printInstr(i));
```

This is the call that makes the trace of section 3.3 end in a line of the listing.

### 7.5 The runtime interface

Everything an eval needs beyond its arguments, it asks of the context that `module.run` was given. The interface that context implements is `IgnRuntime` in `src/runtime.ts`:

```ts
export interface IgnRuntime {
  globalGet(name: string, insideTypeof: boolean): unknown;
  globalSet(name: string, value: unknown): void;
  contextOf(closure: unknown): unknown;
  newContext(parent: unknown, slots: number): unknown;
  contextGet(context: unknown, depth: number, slot: number): unknown;
  contextSet(context: unknown, depth: number, slot: number, value: unknown): void;
  newClosure(fn: string, context: unknown): unknown;
  set(object: unknown, key: unknown, value: unknown): void;
  call(callee: unknown, receiver: unknown, args: unknown[]): unknown;
}
```

This interface is the seam along which borrowed parts are replaced. In milestone 1 its only implementation is `HostRuntime`, in which every method is a few lines over host objects. Step 5 will add a second implementation whose values are tagged words in a linear memory, and the IR and the translator will not change.

Three choices in `HostRuntime` are worth knowing before reading its code.

- A closure is a real host function. `newClosure` returns a JavaScript function whose body calls `module.run` on the IR function, and which carries the function's id and its context under two private symbols. Because it is a host function, host code can call it and it can call host code through the same mechanism, `Reflect.apply`. A program that passes a callback to `Array.prototype.map`, or a function to `setTimeout`, works without any special case.
- A context is the object `{ parent, slots }`, where `slots` is an array indexed by V8's own slot numbers. The slot count that `CreateFunctionContext` carries is ignored, since a host array grows on demand.
- A function without IR still gets a closure. If the program defines a function that node never called, or that uses an unsupported bytecode, `newClosure` returns a function that throws an explanatory error when called. Creating the closure must not fail, because defining a function and never calling it is ordinary.

One default of the toolkit must be overridden. `module.run` stops with `out of fuel` after evaluating ten million values, a guard meant for tests of small functions. `HostRuntime` sets `fuel` to `Infinity`, since the count is per call of `module.run` and a real program exceeds it.

### 7.6 Decisions and alternatives

| Decision | Alternative that was set aside | Reason |
| --- | --- | --- |
| Registers become SSA values at translation | Keep the frame as an array of registers that ops read and write | Every later consumer needs SSA: mid requires it, and the optimizing tier reasons about values, not registers. Doing it once, at the input, also removes more than half of the instructions. The cost falls on exceptions and generators, which need the register values at certain points; section 11 says how that will be met. |
| A JavaScript-level IR above mid | Translate bytecode directly to mid, with JavaScript values as mid's `externref` and every operation a call to an imported function | The direct form would run, but it erases what each operation is. A later tier that wants to replace a generic `add` by an integer addition has to recognize it first, and an opaque call does not say. |
| One `add` for `Add` and `AddSmi` | One op per bytecode | The Smi forms exist to shorten bytecode. In an IR the constant operand is visible as a `smi` value, so a second op would only double every rule that mentions `add`. |
| Feedback slot numbers kept as attributes from the start | Add them when feedback is implemented | The numbers are only available at translation. Keeping them costs one attribute and avoids changing every op's definition in step 9. |
| `SsaBuilder` reused through a subclass in `apps/js` | Move a generic SSA builder into `packages/toolkit` | The subclass is twenty lines and touches nothing shared. Moving the builder is the right change when a third front end needs it, and it is then a toolkit change with its own tests. |
| `JumpIfTrue` and `JumpIfFalse` branch on the accumulator as it is | Test for the exact values `true` and `false` | V8 emits these two only where the accumulator is known to hold a boolean, and `JumpIfToBooleanTrue` elsewhere. The spike relies on that; a verifier pass that checks it is a task of section 10. |

### Key points

- ign has one op per JavaScript operation, not per bytecode. The spike defines 48.
- Translation is: find blocks, translate them in offset order, let the SSA builder turn register reads and writes into values, seal each block when its last predecessor is done.
- An attribute may not be called `name`, `fn`, `args`, `uses`, `block`, `loc` or `kind`.
- `IgnRuntime` is the boundary between the IR and the values it computes on. Milestone 1 implements it with host objects, and later steps implement it again without changing the IR.
- Closures are host functions, so calls between our code and the host's library need no bridge.

## 8. The interpreter and the differential test

With ign defined and the translator written, the interpreter needs no further code: it is `module.run` with a `HostRuntime` as its context. What needs design is the test, because "the interpreter is correct" has to mean something checkable. This section describes what happens during a call, defines the test, and lists what the corpus covers and what the test deliberately leaves out.

### 8.1 What happens when a program runs

`HostRuntime.main()` makes a closure of the program's root function and calls it with an undefined receiver. From there on, every call follows the same four steps, shown here for `fib(20)` called from the top-level code of `corpus/fib.js`.

1. The eval of the op `call` runs in the caller. Its arguments are the callee, which is the closure of `fib`, the receiver `undefined`, and the number 20. It calls `rt.call(callee, receiver, [20])`.
2. `HostRuntime.call` checks that the callee is a function and calls it with `Reflect.apply`. It does not ask whether the callee is one of ours or a function of the host; both are host functions.
3. The callee is a closure made by `newClosure`. Its body builds the argument list of the IR function, `[closure, this, a0]`, padding missing arguments with `undefined`, and calls `module.run('fib', [closure, undefined, 20], rt)`.
4. `module.run` evaluates the values of `fib` block by block. When it reaches a `call`, the sequence starts again one level deeper; when it reaches `ret`, it returns the value to step 3, which returns it to step 2, which returns it as the result of the `call` op in step 1.

The host's call stack therefore mirrors the program's: each JavaScript-level call is four host frames, namely the eval, the runtime's call method, the closure and the interpreter loop. Running `corpus/fib.js` performs 21,891 calls of `fib` this way, a number the runtime counts in `HostRuntime.calls`, and prints 6765.

An exception is a host exception throughout. If an eval throws, for instance because `get_named` was applied to `undefined`, the exception leaves `module.run`, passes through the closure and `Reflect.apply`, and arrives at the caller's `call` op as an exception thrown by its eval, and so on outward. An uncaught exception ends the program, as in node. What milestone 1 cannot do is catch one inside the program: a function with a `try` statement has a handler table, and the translator refuses it with the message `its handler table: try, catch and finally are not translated yet`.

### 8.2 The test: the same output as node

The interpreter is correct for a program if running the program on it prints exactly what node printed when the program was captured. This is a **differential test**: two implementations run the same input, and any difference in their output is a defect in one of them. Node is the reference, so a difference is a defect in ours.

The helper that every interpreter test uses is short enough to show whole. It is in `test/interp.test.ts`.

```ts
/** run a translated program with a console that collects what it prints */
export function interpret(listing: string): { out: string; runtime: HostRuntime } {
  const { module, skipped } = translate(importProgram(listing));
  assert.deepEqual(skipped.map(s => s.error.message), []);
  module.apply(tk.std.verifySSA);
  let out = '';
  const sink = new Writable({
    write(chunk, _encoding, done) {
      out += chunk;
      done();
    },
  });
  const runtime = new HostRuntime(module, Object.create(globalThis, { console: { value: new Console(sink) } }));
  runtime.main();
  return { out, runtime };
}

for (const program of PROGRAMS)
  test(`${program}: interpreted from node's bytecode, it prints what node printed`, () => {
    const c = fixture(program);
    assert.equal(interpret(c.listing).out, c.stdout);
  });
```

Four lines of it carry design decisions.

- `assert.deepEqual(skipped…, [])` makes an untranslated function a test failure whose message is the list of reasons. A corpus program must be translated completely.
- `module.apply(tk.std.verifySSA)` runs the toolkit's structural check on the translator's output: every value is defined before its uses, every edge passes as many arguments as its target has parameters. A translator bug usually fails here first, with a precise message, before it produces a wrong result.
- The global object given to the program is an object whose prototype is the real `globalThis` and whose own `console` is a node `Console` writing into a string. The program sees every real global, and its output is formatted by the same code that formatted node's output. The comparison then tests our engine and not our ability to imitate how `console.log` prints `-0` or an array.
- The comparison is string equality on the whole output. There is no tolerance and no normalization.

### 8.3 The corpus

A corpus program is a small, deterministic, synchronous program that prints its results with `console.log`. Deterministic excludes the clock and random numbers. Synchronous excludes timers and promises, because `interpret` reads the output when `main` returns. The spike's corpus has seven programs, chosen so that each family of translated bytecodes is executed by at least one.

| Program | What it exercises | Output |
| --- | --- | --- |
| `sum.js` | a counted loop, small-integer arithmetic, a result beyond 32 bits | `45 4999950000` |
| `fib.js` | recursion through an immutable context slot, a conditional expression | `6765` |
| `gcd.js` | parameters that are assigned, `%`, `/`, `!==`, `while` | `6 1 111 118` |
| `nested.js` | three functions that call each other, with results on both sides of the int32 limit | `4294967292 4294967294 4294967282` |
| `counter.js` | two closures over the same function with separate captured variables, `typeof`, a function's `name` and `length` | `11 13 105 16 function next 1` |
| `objects.js` | `{}` and `[]`, named and keyed properties, method calls with a receiver, string concatenation | `36 5 milestone one len:9 16` |
| `bits.js` | every binary and unary operator and every comparison, on integers, a negative, a string, the int32 limit, `null` and `undefined`; division results `Infinity` and `-0` | six lines |

All seven print what node printed. One of them was refused twice before it ran, and both refusals were instructive. `bits.js` originally contained the expression `7 / 2`, which V8 folds to the constant 3.5, and an array literal; both are things the listing does not give exactly (section 6.5), and the translator said so by name. The program now computes the quotient in a function and builds its array with `push`. The lesson for whoever extends the corpus is to read the `not translated` messages as statements about the input format, and to change the program, not the importer, when the message names an inexact constant.

### 8.4 Three kinds of refusal

The importer and the translator never guess. Each has its own error class, and each message names the place.

| Error | Raised by | Example message |
| --- | --- | --- |
| `ListingError` | `parseListing`, when the text is not a complete listing | `listing line 12270: function refresh: expected an instruction or its constant pool: …` |
| `ImportError` | `importProgram`, when the decoded bytes and V8's text disagree, or the marked root is missing | `sum @13: decoded as «Add r0, [2]», V8 printed «Add r0, [1]»` |
| `UnsupportedError` | `translateFunction`, for a bytecode or constant it has no exact translation for | `main @61: LdaConstant [4]: the constant is a number that is not integral (V8 prints six digits)` |

The first and the third messages are real output quoted earlier in this guide. The second shows the form of the message; the spike has not produced one since its decoder was completed, which is the point of the check.

`translate` catches `UnsupportedError` per function, leaves that function out of the module, and returns the list. One unsupported function therefore does not hide the state of the rest of a program, and the command `npm run js -- ir program.js` prints the reasons on its error stream while still showing every function that did translate.

### Key points

- The interpreter is `module.run` plus `HostRuntime`. A JavaScript call is a host call of a host function whose body calls `module.run`.
- Correct means: the program's output equals node's, as a string.
- The program's `console` is node's own `Console` class writing to a string, so output formatting is not under test.
- Corpus programs are deterministic and synchronous, call every function they define, and stay inside what the listing gives exactly.
- Unsupported input is refused with the function, the offset and the reason. The refusal messages are part of the interface and have tests.

## 9. Lowering integer code to mid

This section specifies the first compiled code of the project: the path that turns ign functions computing on integers into mid functions. It runs in three stages, each in its own file. `speculate.ts` translates ign to **tjs**, the typed JavaScript IR, giving every value the type int32 and every arithmetic op the checks that keep it equal to JavaScript's. `checks.ts` removes the checks that branch conditions make impossible. `lower.ts` turns each tjs op into a fixed sequence of mid ops. The [tjs document](02-tjs-typed-js-ir-step-3.md) specifies the middle level and the check elimination; this section gives the contract between compiled code and the interpreter, and the rules for each op, which are the same at every stage. It is deliberately narrow. Its purpose in milestone 1 is to establish the path from JavaScript to machine code and that contract, on the smallest subset where the contract can be stated and tested completely.

### 9.1 The contract

An ign value is a JavaScript value. A mid value is a machine word. The two agree on integers only as long as every intermediate result fits the word: JavaScript's `2147483647 + 1` is 2147483648, while a 32-bit addition gives -2147483648. A compiled function therefore cannot promise to compute what JavaScript computes for all inputs. It promises less, and the promise is exact:

> For arguments that are 32-bit integers, a compiled function either returns exactly the number JavaScript's semantics give, or it traps. It never returns a different number.

A **trap** is a controlled stop of compiled code: mid's instruction `unreachable`, which every backend implements. When compiled code traps, its caller makes the same call on the interpreter. We call the jump to the trapping instruction a **bailout**.

Restarting a call from its beginning is only correct if the abandoned attempt left no trace. That is the reason for the second half of the subset's definition: a compiled function has no effect other than returning a value. It stores nothing, and it calls only other compiled functions. Under that condition a bailout followed by a restart is indistinguishable from never having tried.

### 9.2 Which functions qualify

A function qualifies if every one of its values can be given one of two types, **int** for a 32-bit integer and **bool** for a boolean, under the following rules.

| ign value | Requirement on its operands | Its type |
| --- | --- | --- |
| a declared parameter |  | int, by assumption |
| `smi`; `num` with an int32 value |  | int |
| `add`, `sub`, `mul`, `div`, `mod`, the bitwise operators and shifts, `inc`, `dec`, `neg`, `bitnot`, `to_numeric` | all int | int |
| `eq`, `strict_eq`, `lt`, `gt`, `le`, `ge` | both int | bool |
| `not` | bool | bool |
| `to_boolean` | int or bool | bool |
| a block parameter | all incoming values of one type | that type |
| `call` | the callee is a known function that also qualifies; the receiver is `undefined`; all arguments int | int |
| `br` | the condition is bool |  |
| `ret` | the value is int |  |
| `context`, and `ctx_get` and `oddball` used only by a `call` |  | none: they exist only to name a callee and a receiver |
| anything else |  | the function does not qualify |

Two of these rules need an iteration. A block parameter in a loop receives a value that is computed later in the loop, so a function is typed repeatedly until no type changes. And whether a `call` is acceptable depends on whether its callee qualifies, which for a recursive function depends on itself. `integerFunctions` resolves this over the whole module optimistically: it assumes that every function qualifies, types each one under that assumption, removes the ones that fail, and repeats until none fails. A function that calls only itself and is otherwise integral, such as `fib`, survives; a function that calls a rejected function is rejected in the next round.

A rejected function keeps the reason, in the same form as the translator's refusals:

```text
not an integer function: main: main@0 CreateClosure [0], [0], #2: closure is outside the integer subset
not an integer function: Point: Point@0 CreateEmptyObjectLiteral: new_object is outside the integer subset
not an integer function: norm1: norm1@0 GetNamedProperty a0, [0], [1]: get_named is outside the integer subset
```

### 9.3 What each op becomes

Every ign op of the subset becomes one mid op plus the checks that keep the contract. A check computes a condition and bails out if it holds.

| ign op | mid op | Bails out when | Because in JavaScript |
| --- | --- | --- | --- |
| `add`, `inc` | `i32.add` | the sum overflowed | numbers do not wrap |
| `sub`, `dec` | `i32.sub` | the difference overflowed | numbers do not wrap |
| `mul` | `i64.mul` of the sign-extended operands, then `i32.wrap_i64` | the 64-bit product differs from its low 32 bits; or the product is 0 and an operand is negative | numbers do not wrap; `0 * -5` is `-0` |
| `div` | `i32.div_s` | the divisor is 0; the operands are -2147483648 and -1; the dividend is 0 and the divisor negative; the quotient times the divisor is not the dividend | `1 / 0` is `Infinity`; the quotient is 2147483648; `0 / -5` is `-0`; `7 / 2` is 3.5 |
| `mod` | `i32.rem_s` | the divisor is 0; the operands are -2147483648 and -1; the result is 0 and the dividend negative | `1 % 0` is `NaN`; `-4 % 2` is `-0` |
| `neg` | `i32.sub` from 0 | the operand is 0 or -2147483648 | `-0`; the result is 2147483648 |
| `shr` | `i32.shr_u` | the result is negative as an int32 | `>>>` gives an unsigned result up to 4294967295 |
| `bitor`, `bitxor`, `bitand`, `shl`, `sar`, `bitnot` | `i32.or`, `i32.xor`, `i32.and`, `i32.shl`, `i32.shr_s`, `i32.xor` with -1 | never | these operators are defined on int32 |
| the comparisons | `i32.lt_s` and so on; `i32.eq` for both equalities | never |  |
| `not`, `to_boolean` | `i32.eqz`; `i32.ne` with 0 for an int | never |  |
| `call` | `call` with the callee's function index | never, itself |  |

Several rows mention `-0`. JavaScript numbers have two zeros, and they can be told apart: `1 / -0` is `-Infinity`. A 32-bit integer has one zero, so an operation whose JavaScript result is `-0` has no int32 result, and compiled code must not return 0 for it.

The lowering of `add` shows the pattern. For a sum `r = x + y` computed in 32 bits, overflow happened exactly when `x` and `y` have the same sign and `r` has the other sign, which is the case when both `x ^ r` and `y ^ r` have their sign bit set:

```ts
// lower.ts, CHECK_TESTS: each check of a checked tjs op, as a mid test that is non-zero when the check fails
checked_int32_add: {
  // the sum overflowed when both operands differ in sign from it
  overflow: { when: 'after', test: (b, x, y, r) => b['i32.lt_s'](b['i32.and'](b['i32.xor'](x, r), b['i32.xor'](y, r)), b['i32.const'](0)) },
},

// lowerFunction, for each checked op: the tests that come before the operation, the operation, the tests on its result
// (mul and neg build the operation their own way)
for (const c of checks) if (tests[c]!.when === 'before') bailIf(tests[c]!.test(b, x, y, x));
r = b[MID[ARITH[k].plain]](x, y);
for (const c of checks) if (tests[c]!.when === 'after') bailIf(tests[c]!.test(b, x, y, r!));
```

`bailIf` is where the block structure changes, and it is the reason this lowering is written by hand and not as a `tk.lower` table, whose cases map one value to one value within a block:

```ts
/** leave for the bail block when `cond` is not zero; building goes on in a new block */
const bailIf = (cond: V): void => {
  bail ??= b.block('bail') as Block;
  const cont = b.block(`ok${++conts}`) as Block;
  b.br(cond, bail.to(), cont.to());
  b.at(cont);
};
```

Each check ends the current mid block with a branch and continues in a fresh block, `ok1`, `ok2` and so on. All checks of a function share one `bail` block, created when the first check needs it, which contains `unreachable`.

### 9.4 A worked bailout

`gcd` from `corpus/gcd.js` computes the greatest common divisor with the remainder operator. Called with -48 and 18, the four engines disagree in the intended way:

```text
$ npm run js -- call corpus/gcd.listing gcd -48 18
ign interpreter       6
mid interpreter       trap: unreachable
Wasm on node's engine trap: unreachable
native x64            trap: unreachable
```

The loop computes `-48 % 18`, which is -12, then `18 % -12`, which is 6, then `-12 % 6`. In JavaScript that last remainder is `-0`, because the sign of a remainder follows the dividend. The compiled code reaches the third check of the `mod` row, zero result with a negative dividend, and bails out. The interpreter continues with `-0`, finds that `-0 !== 0` is false, and returns 6.

Compiled code that ignored the case would have returned 6 as well here, since the `-0` is only compared with 0. The check is still required: the lowering cannot know that the value is only compared, and a function that returned the remainder would return the wrong zero. The price of the check is that this call runs on the interpreter. Recognizing where a `-0` cannot be observed is an optimization for the tier of step 10, which has the type feedback to justify it.

### 9.5 Knowing which function a call reaches

A `call` in ign calls a value. To compile it as a direct call, the lowering must know which function that value is, and in JavaScript a variable that holds a function can in general be reassigned. V8's bytecode marks one case in which it cannot. Inside `fib`, the recursive reference is compiled to `LdaImmutableCurrentContextSlot [2]`, which the translator turned into `ctx_get` with the attribute `immutable` (section 2.4). `knownCallee` in `lower.ts` accepts a callee when all of the following hold.

1. The callee is a `ctx_get` with `immutable` set and depth 0, applied to `context(closure)`: an immutable slot of the context the running function was created in.
2. The running function is created at exactly one `closure` op in the program, so that context is known: it is the context argument of that op.
3. That context was made by a `ctx_new` in the creating function, and the creating function stores to the slot exactly once.
4. The stored value is itself a `closure` op. Its `target` is the callee.

No check is needed at run time, because V8's marking means no code can assign the slot again. The result for `fib` is visible in its mid, shown here after mid's optimizer:

```text
$ npm run js -- mid corpus/fib.listing fib -O
fn fib(%0) {
  entry:
    %2 = i32.const 2
    %3 = i32.lt_s %0, %2
    br %3, b41(%0), b11()
  b11:
    %16 = i32.const -1
    %17 = i32.add %0, %16
    %6 = call fib(%17)
    %18 = i32.const -2
    %19 = i32.add %0, %18
    %9 = call fib(%19)
    %10 = i32.add %6, %9
    %11 = i32.xor %6, %10
    %12 = i32.xor %9, %10
    %13 = i32.and %11, %12
    %14 = i32.const 0
    %15 = i32.lt_s %13, %14
    br %15, bail(), b41(%10)
  bail:
    unreachable
  b41:
    %1 = arg
    ret %1
}
```

Both calls are direct calls of `fib`. The subtractions `n - 1` and `n - 2` have no overflow test: they run only after `n < 2` has failed, so check elimination knows that `n` is at least 2 and that neither can overflow. The one test left is on the sum of the two results. A trap in a nested call unwinds every compiled frame above it, on every backend, so a bailout deep in a recursion also ends at the outermost caller, which restarts the outermost call on the interpreter.

Calls to anything else, a global function, a method, a function passed as an argument, are outside the subset in this milestone. They need either a guard that the callee is the expected one or an indirect call, and both belong to step 7.

### 9.6 What mid's optimizer does with this code

The lowered functions are ordinary mid, so `optimizeMid` applies to them unchanged. On `gcd` it reduces 15 values to 12. The test `%5 = i32.eq %2, 0; br %5, b24(), b6()` becomes `br %2, b6(), b24()`, and the block `ok1`, which only jumped back to the loop head, disappears into the branch before it: `br %10, bail(), b0(%6, %2)`.

The remainder in `gcd` has no test for a zero divisor. That test would sit in a block reached only when the loop condition `b !== 0` has just held for the same value, and mid's optimizer does not remove a branch whose condition a dominating branch has already decided. Check elimination on tjs does: it learns that `b` is not 0 from that branch and drops the check before lowering, the analysis that `passes/speed-guards.ts` performs in the Typed compiler of `apps/typed`. The check that remains is the `-0` test of section 9.4, which the call `gcd(-48, 18)` fails.

The same applies to the overflow check itself, which costs four operations here and is a single flag test on every target. A mid op for addition with overflow detection would let the backends emit that. It is a change to mid and all four backends and should be argued with measurements when step 7 makes compiled code the common case.

### 9.7 Calling compiled code from the interpreter

The pieces so far are a compiled function and a contract. What connects them to a running program is a dozen lines in the closure that `HostRuntime.newClosure` makes (section 7.5). Before a closure runs its IR function, it looks for compiled code for the same function and uses it when the contract's precondition holds:

```ts
// compiled code first, under its one assumption: every declared argument is an int32 (and not -0)
const fast = rt.compiled.get(fn);
if (fast && args.length >= declared && args.every((a, i) => i >= declared || isInt32(a))) {
  try {
    const r = fast(...(args.slice(0, declared) as number[]));
    rt.compiledCalls++;
    return r;
  } catch (e) {
    // a trap is a bailout: the call starts again on the interpreter (sound: compiled code has no effects)
    if (!isTrap(e)) throw e;
    rt.bailouts++;
  }
}
```

`rt.compiled` is a table from function id to a callable. `compileIntegers` in `src/tier.ts` fills it: it lowers the module's integer functions, runs mid's optimizer, emits one WebAssembly module with the backend, and instantiates that module in the running process. WebAssembly is the engine here because every node has one. Native code would have to be placed into this process's memory, which the native backends cannot do yet; that is step 11.

With the table filled, a whole program runs partly interpreted and partly compiled, and its output must still equal node's. The option `--stats` prints how the calls were divided:

```text
$ npm run js -- run corpus/fib.listing --compiled --stats --check
interpreted calls: main 1; compiled calls: 1; bailouts: 0
6765
same output as node

$ npm run js -- run corpus/sum.listing --compiled --stats --check
interpreted calls: main 1, sum 1; compiled calls: 1; bailouts: 1
45 4999950000
same output as node
```

Interpreted alone, `fib.js` makes 21,891 calls of `fib`. Here the top-level code makes one call into compiled code, and the recursion never leaves the WebAssembly module, because `fib` calls itself directly (section 9.5). In `sum.js` the call `sum(10)` runs compiled, while `sum(100000)` bails out and is computed by the interpreter.

`corpus/nested.js` shows what restarting costs. It has three functions, `outer` calling `middle` calling `inner`, and `inner` adds 2147483647 to its argument:

```text
$ npm run js -- run corpus/nested.listing --compiled --stats --check
interpreted calls: main 1, outer 3, middle 1, inner 1; compiled calls: 2; bailouts: 5
4294967292 4294967294 4294967282
same output as node
```

The call `outer(1)` alone accounts for three of the five bailouts. Compiled `outer` calls compiled `middle`, which calls compiled `inner`, whose addition overflows; the trap unwinds all three, and `outer` starts again on the interpreter. Interpreted `outer` then calls `middle` through its closure, which tries the compiled `middle` again; it traps again inside `inner`, and `middle` starts again on the interpreter, which calls `inner` through its closure, which traps once more. The addition in `inner` is attempted three times before the interpreter performs it.

Restarting repeats work, and the amount grows with the depth of the calls. Milestone 1 accepts that, because its compiled subset is small and its purpose is to fix the interface between the two ways of executing a function. Two later changes remove the cost: a function that has bailed out is not tried again for the same call path, which is a small policy change listed in section 10, and step 10 replaces restarting by resuming.

### 9.8 The test of step 3

The oracle of step 3 is step 2. For each function and each list of arguments in a table, the test computes the reference result by calling the function's closure on the ign interpreter, then runs the lowered function on mid's interpreter and as WebAssembly on node's engine, and asserts three things, in `test/lower.test.ts`:

```ts
const want = reference(...args);
const exact = typeof want === 'number' && (want | 0) === want && !Object.is(want, -0);
const onMid = attempt(() => (low.ir.run(name, args, ctx) as number[])[0]);
const onWasm = attempt(() => wasm[name](...args));
// an int32 result is returned by both, or both trap (a bail on the way: the caller would run the interpreter)
assert.equal(onMid, onWasm, `${name}(${args}): mid ${onMid}, Wasm ${onWasm}`);
if (onMid !== 'trap') assert.equal(onMid, want, `${name}(${args})`);
if (!exact) assert.equal(onMid, 'trap', `${name}(${args}) is ${String(want)} in JavaScript: compiled code must not return a number`);
```

The two engines must agree with each other, trap included. A returned number must be the reference. And where the reference is not an int32, a trap is the only acceptable outcome. The argument table includes inputs chosen to leave the 32-bit range, to divide by zero and to produce `-0`, because the checks are the part of the lowering most likely to be wrong and least likely to be exercised by ordinary inputs. The test runs twice, without and with `optimizeMid`, so the optimizer is checked on this code as well.

Native code has a test of the same form, named `integer functions as native code: the same numbers, the same traps`. It builds each lowered module as a shared object and compares every call with mid's interpreter. It needs a C compiler and a Linux machine on x86-64 or arm64, and is skipped with the reason elsewhere.

### 9.9 Decisions and alternatives

| Decision | Alternative that was set aside | Reason |
| --- | --- | --- |
| Compiled integers are full 32-bit words | 31-bit integers with a tag bit, as the project's own values will be from step 5 | Milestone 1 has no values of its own, so there is nothing a tag would distinguish. Step 5 narrows the range and adds the tag in this same lowering. |
| A bailout restarts the call on the interpreter | A bailout resumes in the interpreter at the bytecode offset of the failed check | Resuming needs the interpreter's frame rebuilt from machine state, which is deoptimization, step 10. Restarting is sound for effect-free code and needs nothing. |
| A bailout is a trap | The function returns a second value that says whether the first is valid | A trap unwinds nested compiled calls by itself and costs nothing on the path that does not bail. A status value has to be tested after every call. |
| A function is compiled only if all its values are integers | Compile the integer parts of a function and call the runtime for the rest | Mixed code needs a representation for non-integer values in compiled code, which does not exist before step 5. |
| The type assumption is on parameters, checked by the caller | Compiled code checks its own arguments | The arguments are host values until step 5, and only host code can test a host value, so the closure tests them before it calls compiled code (section 9.7). When values are tagged words, the test becomes a tag check at the compiled function's entry. |

### Key points

- The contract: for int32 arguments, the exact JavaScript result or a trap, never another number.
- The subset: every value an int32 or a branch condition, no effects, calls only into the subset. The absence of effects is what makes restarting after a bailout correct.
- Each arithmetic op is its mid op plus checks for overflow, division cases and `-0`.
- A callee is known statically when it comes from an immutable context slot that the creating function initialized with a closure.
- Do not add an op with an effect to this lowering before deoptimization exists. A bailout after an effect would repeat it.

## 10. Implementation guide

This section turns the design into work. It describes the spike that already implements most of sections 5 to 9, the rules of the repository that a newcomer has to know before changing anything, the files, and then the tasks that take the spike to a finished milestone, in order, each with the check that says it is done.

### 10.1 The spike

Every listing and every number in this guide was produced by running code. That code is a **spike**: an implementation written to find out whether the design works and where it is hard, without review and outside the repository's process. It accompanies this guide as the file `ctk-js-milestone-1-spike.patch`, a patch against commit `6e334e7` of `go-go-golems/compiler-toolkit` that adds the workspace `apps/js`: 54 files, 4,577 lines, of which about 3,460 are source, tests and tools and the rest are corpus listings and the lockfile entry. The patch is a separate file and is not embedded in this document; if the guide reached you without it, ask whoever sent the guide.

```sh
git checkout -b ctk-js-milestone-1 6e334e7
git apply ctk-js-milestone-1-spike.patch
npm install                 # links the new workspace
npm test -w apps/js         # type check, then 49 tests with the toolkit's checks off, then the same 49 with them on
```

What the spike establishes is that the three steps work end to end on real output of node: the importer reads every listing of a capture exactly, seven programs print what node printed, and six integer functions return the same results on four engines or trap. The patch also holds the first piece of step 4: the library of the runtime language, and NumberAdd built on it, which agrees with the host's `+` on 256 pairs of numbers ([rtq document](03-rtq-runtime-language-step-4.md), section 3). What it does not establish is listed as tasks below. The milestone is not "apply the patch". It is the patch reviewed, completed to the scope of section 10.5, and landed under the repository's rules.

### 10.2 Rules of the repository

`AGENTS.md` at the repository's root is the authority, and the following points from it bear directly on this work.

- **Node versions.** The packages support node 22.18 and later and run TypeScript sources directly. The gate hosts and the laptop run node 24; continuous integration runs node 22. Only a capture needs node 22 (section 6.6).
- **Erasable TypeScript only.** Node runs the sources by removing the type annotations, so syntax that needs translation is not allowed: no `enum`, no `namespace`, no parameter properties. A class field that the constructor assigns is written with `declare`, as in the spike's error classes: `declare line: number;`.
- **Apps use the toolkit by its package name.** Import `@go-go-golems/compiler-toolkit`, `@go-go-golems/ctk-mid` and `@go-go-golems/ctk-backend`, never a relative path into another workspace. The flag `--conditions=ctk-source` in every script makes those names resolve to the sources in the same checkout.
- **Tests run in two modes.** `npm test` type-checks, then runs the tests with the toolkit's internal checks off and again with `TK_CHECKS=1`. Both must end with no failure.
- **A change to the toolkit comes with its own test** and, if it changes a public function, with a change to `packages/toolkit/docs/guide.md` in the same commit. Milestone 1 needs no toolkit change; if one turns out to be needed, it is made in the toolkit, not worked around in the app.
- **Gates check correct output, not identical output.** Never write a test that requires generated code to be byte-for-byte what it was. The tests of `apps/js` compare results and printed program output, and the importer's round trip compares against V8's text, which is an input.
- **The diary.** Work happens in a docmgr ticket under `ttmp/`, with a log written as the work proceeds: the request, what was done, what failed with the exact command and error, and the commits. Output is never invented. This guide belongs in the ticket as its design document.
- **The gate.** `npm run gate` is the quick check on the laptop. `npm run gate -- affected --base <commit>` runs what a change reaches on the shared hosts; the full gate runs once per pull request, on its final tree.

### 10.3 The files

| File | Lines | Responsibility |
| --- | --- | --- |
| `src/bytecodes.ts` | 222 | The bytecode table of V8 12.4.254.21. Generated; never edited. |
| `tools/gen-bytecodes.mjs` | 68 | Generates the table from V8's `bytecodes.h`. |
| `src/driver.cjs` | 16 | The program node runs during a capture (section 6.1). |
| `src/capture.ts` | 58 | Runs the driver; the only file that starts a node process. Checks the V8 version. |
| `src/listing.ts` | 160 | V8's text to one record per function. Knows the listing's format and nothing about bytecodes. |
| `src/decode.ts` | 176 | Bytes to instructions and back to V8's text. Knows operand encodings and register numbering. |
| `src/program.ts` | 162 | Links a program's functions through constant pools; classifies constants as exact or not. |
| `src/ir.ts` | 118 | The ign IR: its ops and their evals. |
| `src/translate.ts` | 303 | Bytecode to ign: blocks, SSA construction, one case per bytecode. |
| `src/runtime.ts` | 139 | `IgnRuntime` and `HostRuntime`: globals, contexts, closures, calls, and the call into compiled code. |
| `src/tjs.ts` | 198 | The tjs IR: int32 and bit ops, checked ops and their checks, frame states, and their evals. |
| `src/speculate.ts` | 254 | Which functions are integer functions; ign to tjs. |
| `src/checks.ts` | 210 | Check elimination on tjs: facts learned from branches, checks they make impossible. |
| `src/lower.ts` | 210 | tjs to mid: each op a fixed sequence of mid ops, each check a branch to `bail`. |
| `src/tier.ts` | 28 | Integer functions as a WebAssembly instance in this process. |
| `src/native.ts` | 35 | Integer functions as a shared object, called through `apps/wasm`'s host. |
| `src/rtq/heap.ts` | 91 | The object model the runtime prototype assumes, and the host's view of it. |
| `src/rtq/lib.ts` | 246 | The library of the runtime language: mid builders for tags, fields, allocation and labels. |
| `src/rtq/number.ts` | 80 | NumberAdd, written against the library. |
| `src/cli.ts` | 153 | `npm run js -- bytecode, ir, run, tjs, mid, asm, call, trace, wasm`. |
| `src/index.ts` | 36 | The package's exports. |
| `tools/capture-corpus.ts` | 17 | `npm run corpus`: regenerates `corpus/*.listing` and `corpus/*.stdout`. |
| `test/corpus.ts` | 36 | Reads the corpus; decides whether capturing tests can run. |
| `test/import.test.ts` | 71 | Step 1: the table, the round trip, the program structure, constants. |
| `test/interp.test.ts` | 67 | Step 2: output against node, with and without compiled code; the refusals. |
| `test/lower.test.ts` | 107 | Step 3: the contract on mid, WebAssembly and native code; callees; provenance. |
| `test/tjs.test.ts` | 127 | Step 3: tjs against ign before and after check elimination; traps exactly where tjs deoptimizes; check counts. |
| `test/rtq.test.ts` | 72 | Step 4: NumberAdd against the host's `+`, on mid's interpreter and as WebAssembly. |

The dependencies between the source files run in one direction, which is also the order to read them in: `bytecodes` → `decode` → `listing` → `program` → `ir` → `runtime` → `translate` → `tjs` → `speculate` → `checks` → `lower` → `tier`, `native`. Only `capture.ts`, `native.ts`, `cli.ts` and the tools use node's own modules. The rest uses nothing but the language and the toolkit's packages, which keeps open the possibility of running the engine somewhere other than node. The three files of `src/rtq/` depend only on the toolkit's packages and on each other: `heap` → `lib` → `number`.

### 10.4 The tasks, in order

Each task ends in a state where `npm test -w apps/js` passes. Commit at least once per task.

**Task 1: open the ticket and land the spike as the starting point.** Create the docmgr ticket; at the time of writing the next free number is CTK-029. Add this guide as its design document and start the log. Apply the patch on a branch, run the tests, and commit. Then read the source files in the order given above with sections 5 to 9 beside them; the remaining tasks assume that reading. *Done when* the branch has the ticket, the patch and a first log entry, and `npm test -w apps/js` reports 49 passing tests twice.

**Task 2: regenerate the bytecode table yourself.** The table is the foundation of the importer, and you should not take it on trust.

```sh
git clone --depth 1 --branch 12.4.254.21 --filter=blob:none --no-checkout https://github.com/v8/v8 /tmp/v8
git -C /tmp/v8 show HEAD:src/interpreter/bytecodes.h > /tmp/bytecodes.h
node apps/js/tools/gen-bytecodes.mjs /tmp/bytecodes.h 12.4.254.21 | diff - apps/js/src/bytecodes.ts
```

*Done when* the `diff` prints nothing, and the log records the command and that result.

**Task 3: confirm the suite on node 24.** The design claims that everything but capturing runs on any node. That was verified on node 22 with captures switched off, not on node 24 itself. Run `npm test -w apps/js` on a gate host. *Done when* it reports 42 passing and 7 skipped tests in each mode there, or the differences are found, fixed and recorded.

**Task 4: make the translator a table.** `translateFunction` is one chain of `if` statements, which was the fastest way to write a spike and is the wrong shape for 150 cases. Restructure it as a table from bytecode name to a function that receives the instruction and a small context object with `get`, `set`, `acc`, `setAcc`, `ctx`, the builder and the constant accessors. Export the set of names in the table. Then add the test that the table makes possible: every bytecode with a translation is executed by at least one corpus program, computed from the corpus listings. That test will fail for the bytecodes the current corpus does not reach; extend the corpus until it passes. *Done when* the coverage test passes and no behaviour has changed.

**Task 5: add the 37 remaining bytecodes of milestone 1.** Work through the four "to add" groups of section 5.6. For each bytecode: read its handler in V8's `src/interpreter/interpreter-generator.cc` to learn exactly what it does with its operands and the accumulator; add an ign op only if no existing op expresses it; add the table entry; add or extend a corpus program that executes it; run `npm run corpus` under node 22 and commit the new listing. Three of them need a decision that this guide leaves to you, to be recorded in the log:

- `CreateRestParameter` and `CreateUnmappedArguments` need the actual arguments of the call, of which the IR function currently receives only the declared ones. The suggested change is one more leading parameter that carries the full argument list, read only by these two ops.
- `Construct` needs a runtime method beside `call`. On host values it is `Reflect.construct`, and a closure made by `newClosure` already works as a constructor because it is an ordinary host function.
- The `Jump…Constant` forms and `SwitchOnSmiNoFeedback` read distances from the constant pool, where they appear as plain integers; `parseConstant` already returns them as `{ kind: 'smi' }`. V8 prints a switch's targets after the instruction in braces, which the importer's text check currently strips; extend the check to compare them.

*Done when* 150 of the 191 bytecodes have a translation, the coverage test of task 4 passes, and every corpus program prints what node printed, with and without compiled code.

**Task 6: decode escaped strings.** A one-byte string with a tab, a newline or a backslash is printed with escapes that can be reversed exactly: `\\`, `\n` and `\xNN` with two hexadecimal digits (section 6.5). `parseConstant` currently treats any backslash as inexact. Decode these three forms when the header says the string is one-byte, which is when its text starts with `#` and not `u#`, and check the decoded length against the length V8 prints. Leave two-byte strings inexact. *Done when* a corpus program that prints a string containing a tab and a backslash passes.

**Task 7: verify what the importer assumes.** Add a function that checks an imported function before translation and throws `ImportError` otherwise: every jump target is the offset of an instruction; every register operand is within the function's parameter and register counts; every constant pool index is within the pool; every handler range starts and ends at an instruction. Add a second check, on the ign side, of the assumption recorded in section 7.6: the condition of a `br` that came from `JumpIfTrue` or `JumpIfFalse` is produced by an op that yields a boolean. *Done when* both checks run in `importProgram` and `translate` and each has a test with a deliberately damaged input.

**Task 8: bound the cost of bailouts.** Section 9.7 showed a call that bails out three times. Give `HostRuntime` a count of bailouts per function and stop trying compiled code for a function once the count passes a small limit. *Done when* a test shows that a function which always bails out is tried a bounded number of times, and the corpus still prints what node printed.

**Task 9: put the workspace in the gate.** Add an entry for `apps/js` to the `TESTS` list in `tools/gate/suites.ts`, with the number of passing tests as the gate hosts report it and both architectures, since the native test runs on each:

```ts
{ ws: 'apps/js', expect: { 'checks-off': at(42), 'checks-on': at(42) }, arch: ['x64', 'arm64'] },
```

The number is the one for node 24, where the capturing tests are skipped; use the count your final tree reports. Add a row for `apps/js` to the table in the root `README.md`. *Done when* `npm run gate -- affected --base <the commit the branch started from>` is green on both hosts and the continuous integration job, which runs node 22 and therefore the capturing tests too, is green.

**Task 10: widen the corpus to at least twenty programs.** Seven programs proved the path. Twenty give the later steps something to stand on. Write programs that a later step will care about: property access on objects built in different orders, arrays that grow and are indexed, closures nested three deep, string building in a loop, a small interpreter of its own. Keep each one deterministic, synchronous, and inside what the listing gives exactly. *Done when* twenty programs pass all tests.

### 10.5 Definition of done for milestone 1

- [ ] The bytecode table is regenerated from V8's header and matches the committed file.
- [ ] Every listing of a fresh capture decodes and prints back to V8's text, for every corpus program.
- [ ] 150 of the 191 bytecodes have a translation, and each is executed by at least one corpus program.
- [ ] At least twenty corpus programs print what node printed when interpreted.
- [ ] The same programs print what node printed with their integer functions compiled.
- [ ] Every integer function in the test table keeps the contract of section 9.1 on mid's interpreter, as WebAssembly, and as native code on x86-64 and arm64, without and with mid's optimizer; its tjs agrees with the ign reference before and after check elimination.
- [ ] Unsupported input is refused with function, offset and reason, and each kind of refusal has a test.
- [ ] The suite passes on node 22 with captures and on node 24 without, and is registered in the gate.
- [ ] The ticket holds this design document and a log with every decision that sections 10.4 and 11 leave open.

### 10.6 Mistakes the spike already made

Each of these cost time once. They are listed so that they cost it only once.

| Symptom | Cause | What to do |
| --- | --- | --- |
| A listing is cut in the middle of a line, in some runs only | V8's output was read through a pipe | Connect the child's standard output to a file (section 6.2) |
| `TypeError: op …: attr 'name' would hide the value member 'name'` | An attribute named like a property of every value | Use another name: `key`, `target` (section 7.2) |
| `TypeError: module has no function 'main'` from code that only wanted to ask | `module.fn(name)` throws for a missing function | Test with `module.fns.some(f => f.name === name)` |
| `run …: out of fuel (ctx.fuel)` on a correct program | `module.run` stops after ten million values by default | The runtime sets `fuel` to `Infinity` (section 7.5) |
| A program with no fractional literal is refused for a fractional constant | V8 folded a constant expression such as `7 / 2` | Compute the value at run time in the corpus program |
| A function of the program is missing from the listing | It was never called during the capture | Call it; the listing only has functions that ran (section 6.3) |
| Compiled code returns 0 where JavaScript gives `-0` | A missing check in the lowering | Every op whose result can be `-0` bails out for it (section 9.3) |
| A command-line argument such as `-48` is ignored | The tool took it for an option | Fixed in the spike's `cli.ts`; keep the test of it in mind when changing argument parsing |

### 10.7 Commands

```sh
npm test -w apps/js                                    # everything: type check, tests in both modes
CTK_JS_CAPTURE=0 npm test -w apps/js                   # the same without starting node 22 for captures
npm run corpus -w apps/js                              # node 22 only: regenerate corpus/*.listing and *.stdout

cd apps/js
npm run js -- bytecode corpus/fib.listing fib          # imported bytecode
npm run js -- ir       corpus/fib.listing fib          # ign
npm run js -- run      corpus/fib.listing --check      # interpret; compare with node's output
npm run js -- run      corpus/fib.listing --compiled --stats --check
npm run js -- tjs      corpus/fib.listing fib          # tjs, after check elimination (--raw: before)
npm run js -- tjs      corpus/fib.listing fib --stats  # fib: 3 checks, 1 after check elimination
npm run js -- mid      corpus/fib.listing fib -O       # mid, after mid's optimizer
npm run js -- asm      corpus/fib.listing fib          # assembler text for this machine
npm run js -- call     corpus/fib.listing fib 20       # one call on all four engines
npm run js -- trace    corpus/fib.listing fib i32.add  # a mid value back through tjs and ign to its bytecode
```

Every command also accepts a `.js` file in place of a `.listing` file and captures it first, which requires node 22.

## 11. What comes after milestone 1

Milestone 1 is finished when the checklist of section 10.5 is ticked. This section looks past it: what the milestone leaves in place for the later steps, the decisions that have to be taken before those steps can start, and the questions this guide could not answer. It is deliberately less detailed than the sections before it. Its statements about later steps are plans, not results, and none of them has been run.

Two decisions that bear on every later step are made. Compatibility with V8's internal formats is not a goal: an owned part must make JavaScript run correctly, and need not reproduce V8's object layout, Torque's bindings or, once the project has its own front end, V8's bytecode. And the runtime is written in rtq, a language of our own shaped after Torque, compiled to mid through a TypeScript library; [its document](03-rtq-runtime-language-step-4.md) specifies step 4.

### 11.1 What the later steps will find in place

| Left by milestone 1 | Used by | For |
| --- | --- | --- |
| The corpus, its listings and outputs, and the `call` and `run --check` tools | every step | The test of each step is "the corpus prints what node printed" |
| `IgnRuntime` | steps 5, 6 and 8 | A second implementation whose values are tagged words in a linear memory, without changing the IR |
| The `slot` attribute on every op that has feedback | step 9 | Recording observed types where V8 records them |
| `b.loc` with the bytecode offset on every value | step 10 | Knowing at which offset the interpreter continues when compiled code gives up |
| The parsed handler tables | exceptions | The ranges and handlers are already imported |
| `rt.compiled`, the contract of section 9.1 and the bailout counters | steps 7 and 10 | The subset grows; restarting is replaced by resuming; the call site stays |
| tjs: `tjs.ts`, `speculate.ts`, `checks.ts`, `lower.ts` | steps 7 and 10 | The IR both compilers produce. The baseline compiler is the speculation policy that speculates nothing and calls the runtime where integer code now bails out; step 10's policy reads feedback, and its frame states resume instead of restarting |
| `src/rtq/`, the library of the runtime language | steps 4 to 8 | The layer every runtime operation is built on, and where step 5's object model is written down |

### 11.2 The first decision: where exact constants come from

Section 6.5 showed that the listing does not give fractional numbers, non-ASCII strings, BigInts, or the contents of array and object literals. Milestone 1 lives with that by restricting its corpus. The restriction starts to hurt at step 5, whose subject is the representation of numbers that are not small integers, and it blocks step 6, whose subject is objects, since nearly every realistic program creates them with literals. There are three ways out, and the choice should be made, with a short experiment for the favoured one, before step 5 begins.

| Option | What it takes | What speaks against it |
| --- | --- | --- |
| Keep the restriction until the project has its own front end (step 12), which generates constant pools itself | Nothing now; step 12 moves forward in the order | Steps 5 to 11 are developed against a corpus without floats or literals, or step 12 has to come before step 5 |
| Read the inexact constants from the program's source text | A scanner for JavaScript's literals (numbers, strings, nested array and object literals of constants), and a way to find the literal for a constant. The listing gives a source position on the lines of many instructions, `CreateObjectLiteral` and `CreateArrayLiteral` among them in the captures examined | The position is not printed for every instruction that loads a constant, so the mapping has to be established kind by kind and checked: for a number, by comparing the six digits V8 printed. The scanner is the first piece of step 12, written early |
| Read V8's code cache, which `vm.Script` can produce and which holds every constant in full | A reader for V8's internal serialization format of version 12.4 | The format is undocumented and tied to the version. It was not examined for this guide beyond confirming that node produces the cache, 664 bytes for a program the size of `sum.js` |

My recommendation is the second option, tried first on number literals, where V8's six printed digits give an independent check of every value recovered. But it is a recommendation made without having built it, and the experiment may show otherwise.

Since compatibility with V8's internal formats is not a goal, the first option is cheaper than its row suggests. An own front end need not reproduce V8's bytecode; it can emit bytecode that ign accepts, or ign itself, with every constant exact. Step 12 is therefore a candidate to move before step 5, and the experiment for the second option should be weighed against a prototype scanner and parser for the corpus programs.

### 11.3 Exceptions and generators

Both are part of step 2 in the roadmap's sense, the interpreter, and both were left out of this milestone because they need a design decision that the milestone's code does not force.

For **exceptions**, the bytecode says where control goes: the handler table gives, for a range of offsets, the handler's offset and the register that holds the context to restore, and the exception arrives in the accumulator. What has to be designed is how the IR expresses that an op in the middle of a block may leave it. The two candidates are to end a block after every op that can throw inside a handler's range, giving that op's block a second edge to the handler, or to keep blocks as they are and let the interpreter consult the table when an eval throws, which the compiled tiers would then have to mirror. The first makes exceptional control flow visible to every pass at the cost of many small blocks; the second is less work now and more later. Neither was tried.

For **generators and async functions**, the bytecode is unusually explicit, which helps. `SuspendGenerator` names the registers to save in its operands, `ResumeGenerator` names the registers to restore, and `SwitchOnGeneratorState` at the function's start dispatches to the resume point. A translation can therefore treat a suspension as: write the listed values into the generator object, return; and a resumption as: enter at a block whose parameters are read back from the generator object. That is a sketch, to be checked against real listings before it is relied on.

### 11.4 The cost of SSA comes due at step 10

Section 7.6 recorded the decision to turn registers into SSA values at translation, and named its cost. Step 10 is where it has to be paid. Deoptimization means stopping in compiled code at a check and continuing in the interpreter at the matching bytecode offset, with the registers holding what the bytecode would have computed up to there. The compiled side of that is well understood: each check records the offset and, for every register that is live there, which value holds it, and the translator has that information while it translates, since the SSA builder knows the current value of every variable at every instruction.

The interpreter side is the open part. `module.run` starts a function at its entry block; it has no way to start in the middle with values supplied from outside. The most direct answer is a second way of executing the same bytecode, used only for resumed frames: a loop over the decoded instructions with an explicit array of registers, calling the same operator functions that the ign evals call. It is small, because the semantics are shared, and it can be tested exactly like the first: on the corpus, against node. It is also a second interpreter, and whether the project wants one, or prefers to give ign functions additional entry blocks, should be decided when step 9 has produced real feedback to deoptimize on, not before.

### 11.5 Open questions

These are things this guide knows it does not settle. Each should end as an entry in the ticket's log with the decision and its reason.

- **Strict and sloppy functions.** The listing does not say whether a function is strict. Two behaviours depend on it: a sloppy function called with an undefined receiver sees the global object as `this`, and a failed property assignment is silently ignored in sloppy code and throws in strict code. The spike passes the receiver through unchanged, as strict code would see it, and ignores failed assignments, as sloppy code would. That mixture is wrong for both modes in some program. The simplest consistent rule is to require `'use strict'` at the top of every corpus program and make `HostRuntime.set` throw on failure; it should be adopted or replaced in task 5.
- **The source of exact constants** (section 11.2).
- **How an op that can throw leaves its block** (section 11.3).
- **How a frame resumes in the interpreter** (section 11.4).
- **The full argument list.** Task 5 suggests an extra parameter for `arguments` and rest parameters. Whether every function pays for it or only those whose bytecode asks for it is a choice with a measurable cost once calls are compiled.
- **Upgrading V8.** The table generator makes a new table in seconds, and the round-trip test shows at once which operand rules changed. What an upgrade costs beyond that is unknown until one is done; the first one should be done deliberately, early, as an experiment, so that the cost is a known quantity.
- **Checks that mid's optimizer leaves in place** (section 9.6). Check elimination on tjs removes the ones a dominating branch decides. The cost of the overflow test itself, four operations where most targets need one flag test, remains to be measured when compiled code is the common case; the tjs document proposes mid ops for addition with overflow.

## Sources

The repository was read at commit [`6e334e7`](https://github.com/go-go-golems/compiler-toolkit/tree/6e334e716a3f831484a301bcdfbbe77c6cf9e035) of `go-go-golems/compiler-toolkit`, and V8 at the tag `12.4.254.21`. All output shown was produced on node v22.23.5 (V8 12.4.254.21-node.57) on x86-64 Linux.

- [AGENTS.md](https://github.com/go-go-golems/compiler-toolkit/blob/6e334e716a3f831484a301bcdfbbe77c6cf9e035/AGENTS.md): the repository's rules summarized in section 10.2.
- [packages/toolkit/docs/guide.md](https://github.com/go-go-golems/compiler-toolkit/blob/6e334e716a3f831484a301bcdfbbe77c6cf9e035/packages/toolkit/docs/guide.md): the toolkit's manual; op definitions, `tk.frag.edges`, lowerings, `module.run` and its fuel.
- [packages/mid/src/ir.ts](https://github.com/go-go-golems/compiler-toolkit/blob/6e334e716a3f831484a301bcdfbbe77c6cf9e035/packages/mid/src/ir.ts) and [ssa.ts](https://github.com/go-go-golems/compiler-toolkit/blob/6e334e716a3f831484a301bcdfbbe77c6cf9e035/packages/mid/src/ssa.ts): mid and its SSA builder.
- [packages/mid/src/opt/pipeline.ts](https://github.com/go-go-golems/compiler-toolkit/blob/6e334e716a3f831484a301bcdfbbe77c6cf9e035/packages/mid/src/opt/pipeline.ts): `optimizeMid`.
- [packages/backend/src/compile.ts](https://github.com/go-go-golems/compiler-toolkit/blob/6e334e716a3f831484a301bcdfbbe77c6cf9e035/packages/backend/src/compile.ts) and [wasm/pipeline.ts](https://github.com/go-go-golems/compiler-toolkit/blob/6e334e716a3f831484a301bcdfbbe77c6cf9e035/packages/backend/src/wasm/pipeline.ts): the native and WebAssembly backends.
- [apps/wasm/src/translate.ts](https://github.com/go-go-golems/compiler-toolkit/blob/6e334e716a3f831484a301bcdfbbe77c6cf9e035/apps/wasm/src/translate.ts) and [native/build.ts](https://github.com/go-go-golems/compiler-toolkit/blob/6e334e716a3f831484a301bcdfbbe77c6cf9e035/apps/wasm/src/native/build.ts): the model front end, and how native code is built and loaded.
- [apps/typed/src/passes/speed-guards.ts](https://github.com/go-go-golems/compiler-toolkit/blob/6e334e716a3f831484a301bcdfbbe77c6cf9e035/apps/typed/src/passes/speed-guards.ts): the pass for checks that dominating branches decide.
- [tools/gate/suites.ts](https://github.com/go-go-golems/compiler-toolkit/blob/6e334e716a3f831484a301bcdfbbe77c6cf9e035/tools/gate/suites.ts): where a workspace's tests are registered.
- V8 [src/interpreter/bytecodes.h](https://github.com/v8/v8/blob/12.4.254.21/src/interpreter/bytecodes.h): the bytecode list the table is generated from.
- V8 [src/interpreter/bytecode-operands.h](https://github.com/v8/v8/blob/12.4.254.21/src/interpreter/bytecode-operands.h), [bytecode-decoder.cc](https://github.com/v8/v8/blob/12.4.254.21/src/interpreter/bytecode-decoder.cc) and [bytecode-register.cc](https://github.com/v8/v8/blob/12.4.254.21/src/interpreter/bytecode-register.cc): operand sizes, how operands are printed, and register names.
- [Inside V8](https://claude.ai/artifact/LfrEKoxz1dbWtQopo96jFU): the book whose parts the roadmap's steps follow. Only its part list and the opening of its first chapter were read for this guide.
- M. Braun and others, "Simple and Efficient Construction of Static Single Assignment Form", Compiler Construction 2013: the algorithm of `SsaBuilder`, cited from the comment in `ssa.ts`.
- The flags and natives used (`--print-bytecode`, `--print-bytecode-filter`, `--allow-natives-syntax`, `--single-threaded`, `--no-lazy`, `--print-ast`, `%DebugPrint`, `%HaveSameMap`) were each run on the node named above; `node --v8-options` lists the flags.
