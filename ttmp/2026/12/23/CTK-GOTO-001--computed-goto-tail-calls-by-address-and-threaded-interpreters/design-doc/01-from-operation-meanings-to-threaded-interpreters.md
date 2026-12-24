---
Title: From operation meanings to threaded interpreters
Ticket: CTK-GOTO-001
Status: review
Topics:
    - backend
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-23T20:20:18.596036352-05:00
WhatFor: ""
WhenToUse: ""
---

# From operation meanings to threaded interpreters in compiler-toolkit

A register machine executes an addition. It reads two registers, adds their contents, and writes a third register. What does it execute next? On the machine studied here, changing the answer to that question reduced the median cost per bytecode instruction across three loops from 29.6 to 25.5 cycles on the ESP32-P4 model. On x86-64, an interpreter that read the next opcode as a byte was already as fast as one that read a code address. On V8, giving each handler its own function made the interpreter more than four times as slow as dispatching through one switch.

The experiment in [compiler-toolkit #133](https://github.com/go-go-golems/compiler-toolkit/pull/133) makes these comparisons unusually direct. One definition of an operation supplies its evaluator and the arithmetic in every generated handler. One assembler supplies the packed program for eight interpreters. We can hold the program and the operation definitions fixed while changing where decoding occurs, how control passes between handlers, and which target executes the resulting code.

> [!summary] The central constraint
> A stored code address selects an instruction to execute. In a compiler with block parameters, a correct transfer must also put the incoming values where that instruction expects them. Mid arranges the values at one shared dispatch block. A native emitter can then copy the short dispatch sequence into several handlers after register allocation. This ordering explains why a function with one computed goto in its intermediate representation can have many indirect jumps in its machine code.

This report follows `ctk/meaning-interp`, ticket `CTK-GOTO-001`, through [revision af9b90e](https://github.com/go-go-golems/compiler-toolkit/tree/af9b90ec09ee18ab70bc15fdf0fc62cf096217e2). Its base is [the operation meanings work in #131](https://github.com/go-go-golems/compiler-toolkit/pull/131). The measurements come from the branch's experiments of 23 December 2026. The P4 figures count modeled cycles. The nanosecond figures come from a Xeon. We will use both to distinguish work removed by a transformation from work introduced by its implementation.

## 1. What an operation definition determines

Consider a signal processing language with a `gain` instruction. Given a sample `x` and an integer coefficient `g`, it multiplies the two in 32 bits, shifts the product right by eight bits with sign extension, and clips the result to the signed 16-bit range. The shift gives the coefficient eight fractional bits. In particular, a coefficient of 256 represents a gain of one.

The order of evaluation matters. A multiplication that overflows wraps before the shift. An arithmetic right shift rounds a negative product down. Clipping takes place after both operations. An implementation that used unbounded arithmetic for the product or truncated negative quotients toward zero would define a different instruction.

The branch uses the vocabulary of `packages/meaning` to make these choices explicit. Here is the computation from the Audio example, isolated from the rest of its IR definition.

```js
const gain = ({ i32 }, [x], { g }) =>
  i32.max_s(-32768,
    i32.min_s(i32.shr_s(i32.mul(x, g), 8), 32767))
```

The first argument describes how to perform the word operations. With the numeric implementation, `i32.mul` computes an integer. With `onMid(b)` it asks builder `b` to emit an integer multiplication and returns the resulting compiler value. The outer operations consume that value in turn. The callback runs during construction of the interpreter. The multiplication it emits runs each time the interpreter encounters a gain instruction.

There are two separate decisions about binding time here. The author knows the shift distance and clipping limits while defining the operation. The author of a particular bytecode program chooses `g`. A general interpreter can receive that program after the interpreter itself has been compiled. Its handler must load `g` from the instruction. The use of `i32.mul` lets a single definition express multiplication by a coefficient supplied at either time.

The definition leaves several questions open. Where is `x`? Where should the result go? How many bytes does the instruction occupy? What is the representation of a branch target? The answer to each comes from a different part of the implementation.

```mermaid
flowchart TD
    O["IR operations and their meanings"] --> F["machineOf constructs instruction forms"]
    O --> N["Numeric evaluation"]
    O --> L["toMid lowers a particular function"]
    P["Source function in SSA"] --> N
    P --> L
    P --> A["assemble assigns registers and emits bytes"]
    F --> A
    F --> H["interpreter emits Mid handlers"]
    O --> H
    H --> B["Compile the interpreter for a target"]
    A --> C["Packed program"]
    C --> R["Run with program and inputs"]
    B --> R
    N --> E["Compare results"]
    L --> E
    R --> E
```

The two routes to Mid compile different objects. `toMid` sees the original function. For a fixed `gain(x, 299)` it can expose the constant 299 to subsequent compiler passes. `interpreter` sees the instruction set. It emits a handler capable of evaluating any instruction of the gain form. The same handler can execute two gain instructions with different coefficients in a single program.

This distinction determines when it makes sense to pay the cost of dispatch. A system loading many different programs can reuse one compiled interpreter. A system running the same known program repeatedly can compile that program directly. Section 10 examines an intermediate choice in which a specializer learns the program after the interpreter has been written.

## 2. Following a function into bytecode

The Audio example applies a gain of 299 repeatedly. The inputs are a sample `x` and a repetition count `n`. In the following transcription of its control flow, the values in parentheses after a block name are parameters of that block. A transfer evaluates all its arguments in the predecessor and binds them at the destination.

```text
entry(x, n)
    jump head(0, x)

head(i, s)
    if signed_less(i, n) then jump body else jump exit

body
    jump head(add(i, 1), gain(s, 299))

exit
    return s
```

The loop invariant is that `i` counts completed applications and `s` holds the result of exactly that many applications to the original sample. At entry the invariant holds because the count is zero and the sample is unchanged. The body advances both values together. At exit the function returns the sample belonging to the last completed iteration. For a nonpositive signed count the first test already selects the exit.

For `x = 100` and `n = 10`, the first product is 29,900. Its high bits after the shift give 116. The second product is 34,684, giving 135. No clipping is required for this input. Continuing with the integer result of each step gives the following trace.

| Completed applications | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Sample | 100 | 116 | 135 | 157 | 183 | 213 | 248 | 289 | 337 | 393 | **459** |

Rounding at every step is observable. A check that raises 299/256 to the tenth power in floating point and converts to an integer once would check a different recurrence. The trace gives us a precise way to examine the register state halfway through execution.

### The instruction form describes a memory layout

`machineOf` reads the operation declarations. A fixed-arity operation with a supported meaning contributes a destination field, one source field per argument, and fields for its attributes. The machine adds moves, jumps, return and trap. Each form receives an opcode and two sets of byte offsets. The assembler writes one layout and the generated decoder can produce the other.

In the packed layout the opcode and register numbers take one byte each. The assembler rounds the end of this group up to a multiple of four bytes, then writes constants and branch displacements. A 32-bit constant occupies four bytes and a 64-bit constant occupies eight. Sizes depend on the form, so a handler knows exactly how far to advance without examining the operand values.

| Form | Byte fields | Remaining packed fields | Packed size | Decoded size |
|---|---|---|---:|---:|
| `const` | opcode, destination | value | 8 | 12 |
| `lt` or `add` | opcode, destination, left, right | none | 4 | 16 |
| `jump/z` | opcode, condition | displacement | 8 | 12 |
| `gain` | opcode, destination, source | coefficient | 8 | 16 |
| `jump` | opcode | displacement | 8 | 8 |
| `ret` | opcode, source | none | 4 | 8 |

A byte can identify 256 forms. The same constraint applies to register identifiers. The machine chooses a common register slot width of four bytes, increasing it to eight when its register types require 64 bits. The example uses only four-byte slots. The assembler in this branch expects a function returning one `i32`. These are properties of the generated register machine. Mid itself can express a larger class of functions.

### From SSA values to mutable registers

In single static assignment form each definition denotes a distinct value. In bytecode, `r0` can hold a different sample on every visit to the loop. To implement the translation, `registersOf` finds values that must coexist. It propagates live values backward through the control-flow graph until the live sets stop growing, then records conflicts between definitions and other live values.

A block parameter and the value passed to it are good candidates for the same register. If they do not interfere, assigning them the same register makes the transfer free. The allocator joins groups only when no member of one conflicts with any member of the other. It assigns parameter groups their initial register numbers and picks the lowest available number for each remaining group.

Two details of the listing follow directly from this analysis. The original sample and the successive samples can all use `r0`. The count limit in `r1` must survive every iteration. The comparison result is dead as soon as the conditional jump consumes it, so the constant one can occupy the same temporary `r3`. The allocator reserves an additional register to implement cyclic moves on edges.

```text
offset   instruction                    source block
     0   const   r2, 0                  entry
     8   lt      r3, r2, r1             head
    12   jump/z  r3, exit
    20   const   r3, 1                  body
    28   add     r2, r2, r3
    32   gain    r0, r0, 299
    40   jump    head
    48   ret     r0                     exit
```

The listing occupies 52 bytes. The assembler reports five registers, including the spare. The first execution of `gain` reads 100 from `r0` and writes 116 back. At the next visit to offset 8, `r2` contains 1 and `r1` still contains 10. The source invariant is now an assertion about two concrete memory locations in the register file.

A different loop might pass `head(y, x)` where the two parameters occupy `r0` and `r1` and their incoming values occupy `r1` and `r0`. Writing `r0 ← r1` followed by `r1 ← r0` loses the old first value. Both source arguments must be read from the state before the transfer. The assembler emits any move whose destination is no longer needed as a source. When only a cycle remains, it saves one old destination in the spare and redirects its uses.

```text
spare ← r0
r0    ← r1
r1    ← spare
```

We will encounter the same requirement a second time when assigning physical registers to the interpreter. These are two different allocations. The first determines the contents of a bytecode program. The second determines where native machine code expects the interpreter's own values to be.

## 3. Decoding changes the coordinate system of branches

A packed instruction at address `p` with a relative target `d` transfers to `p + d`. The base is the address of the instruction itself. At offset 12 the conditional jump targets 48, so the stored displacement is 36. At offset 40 the backward jump targets 8, so the displacement is −32.

Decoding ahead gives every opcode and register reference a word. It also turns a register number into a byte offset. For Audio, the address of `r3` is the register base plus 12. A packed handler loads the byte 3 and shifts it left by two. A decoded handler loads 12 directly. Replacing the opcode with a handler address, when requested, uses the same four-byte field.

The sizes in the preceding table show why a uniform scale factor cannot repair the jumps. An addition grows from four bytes to sixteen. An unconditional jump stays at eight. A decoder must know where each instruction begins after all preceding changes in length.

Let `M[p]` be the absolute address of the decoded instruction corresponding to packed offset `p`. Place the first decoded instruction at hexadecimal address `0x2000`. The first pass adds the decoded length of each form to the running destination address. The second pass can then resolve every target, including forward references.

| Packed offset, decimal | Instruction | Packed target | Decoded address | Decoded target |
|---:|---|---:|---|---|
| 0 | `const` | | `0x2000` | |
| 8 | `lt` | | `0x200c` | |
| 12 | `jump/z` | 48 | `0x201c` | `0x205c` |
| 20 | `const` | | `0x2028` | |
| 28 | `add` | | `0x2034` | |
| 32 | `gain` | | `0x2044` | |
| 40 | `jump` | 8 | `0x2054` | `0x200c` |
| 48 | `ret` | | `0x205c` | |

The last instruction ends at `0x2064`, exactly 100 bytes after the beginning. The distance from the decoded backward jump to the decoded header is now −72 bytes. The decoded jump stores the absolute target `0x200c`. If we had added the old displacement of −32 to `0x2054`, execution would have gone to `0x2034`, the increment. The loop would skip its termination test.

### Why the scratch map occupies only 52 bytes

The decoder emits Mid code for two walks over the packed stream. At a packed instruction boundary `p` the first walk stores a four-byte destination at `map + p`. Successive boundaries differ by at least four and are multiples of four, so these stores never overlap. This explains why the scratch region needs as many bytes as the packed code even though each entry contains a full word.

The algorithm below uses `p` as an offset and `q` as an absolute address. This distinction matters whenever the packed stream starts somewhere other than zero.

```text
p ← 0
q ← wide
while p < size
    form ← forms[byte(from + p)]
    store32(map + p, q)
    p ← p + form.packed
    q ← q + form.ahead

for each instruction boundary p in the same order
    q ← load32(map + p)
    write dispatch word at q
    for each field of the instruction
        register    → write register number times slot size
        constant    → copy its value at the declared width
        target      → read signed displacement d
                      write load32(map + p + d)
```

The generated second walk actually maintains `q` incrementally again. The expression `load32(map + p)` in the pseudocode states the invariant that permits this simplification. Both walks use the same form lengths. A branch lookup is the place where the decoder needs random access to the map.

Two different addresses can occur in a decoded instruction. Its first word may tell the interpreter which handler implements `jump/z`. Its last word tells that handler where the guest program continues when the condition is zero. One belongs to the compiled interpreter and the other to the decoded program in memory. Moving the decoded program changes the second set of addresses. Recompiling the interpreter can change the first.

### Initializing the interpreter

The branch exposes the generator through the source modules `packages/meaning/src/code.ts` and `machine.ts`. The following fragment assumes the Audio IR and its function `f` have been built as above. The offsets match the worked example in the [user guide](https://github.com/go-go-golems/compiler-toolkit/blob/af9b90ec09ee18ab70bc15fdf0fc62cf096217e2/packages/mid/docs/computed-goto.md). They are separate regions chosen for this small program.

```js
const machine = machineOf(Audio)
const code = assemble(machine, mod.fn('f'))
const program = interpreter(machine, { decode: 'ahead', next: 'goto' })
const vm = instantiate(program)
const { u8, dv } = vm.mems[0]
const call = (name, ...args) => vm.invoke(name, args)[0]

const labels = 0, packed = 1024, map = 4096
const wide = 8192, registers = 16384
call('run', 0, labels)
u8.set(code.bytes, packed)
call('decode', packed, code.bytes.length, wide, map, labels)

const inputs = [100, 10]
code.params.forEach((r, i) =>
  dv.setInt32(registers + machine.slot * r, inputs[i], true))
const result = call('run', wide, registers)
```

Why call `run` twice? A block label is local to the function that owns it. Only `run` can produce its own handler labels. With `next: 'goto'` a zero program counter selects a path that writes those labels into the supplied array and returns. The decoder can read the array from another function. The second call enters ordinary execution with a nonzero program counter. In the function-per-handler variant `tailgoto`, the decoder can obtain function labels from the table directly.

The expected return value is 459. The caller has to preserve the decoded code across uses and initialize the required input registers for each invocation. The scratch map becomes dispensable after the second walk. For this example, retaining both code layouts costs 152 bytes. The map adds 52 temporary bytes during decoding. These counts exclude the register file, the handler label array and the executable interpreter. The distinction matters when deciding whether ahead decoding fits a device.

## 4. Two ways to reduce the number of dispatches

In the packed loop, every successful iteration executes six instructions. The comparison and conditional jump account for two of them. Loading one and incrementing the counter account for two more. The arithmetic on the sample occupies just one. The backward jump accounts for the sixth. An interpreter can reduce its cost per application of gain by executing fewer instructions even if the cost of each remaining instruction is unchanged.

`machineOf(Audio, { immediates: true, branches: true })` gives the assembler additional forms. For a two-argument operation with an eligible second argument, `/i` places a constant in the instruction. For an eligible integer result, `/z` branches on zero. The combined form is `/iz`. Generating these alternatives enlarges the interpreter. Whether any particular bytecode function benefits depends on its uses.

The assembler can replace a comparison and branch by `lt/z` when the comparison is the last computation in the block and the branch is its only user. If another operation consumes the comparison result, the fused instruction would discard a live value. Similarly, embedding one use of a constant does not justify removing the definition if another use still needs a register. The assembler records users including uses by the ends of blocks.

```text
     0   const   r2, 0
     8   lt/z    r2, r1, exit
    16   add/i   r2, r2, 1
    24   gain    r0, r0, 299
    32   jump    head
    40   ret     r0
```

The function shrinks by eight bytes. The effect on dynamic execution is larger. Let `n` be a nonnegative repetition count. The original function executes one initialization, six instructions per successful test, two instructions for the final failed test and one return. The new function executes one initialization, four per successful test, one final test and one return.

| Quantity | Original | With both forms |
|---|---:|---:|
| Static instructions | 8 | 6 |
| Packed bytes | 52 | 44 |
| Executed instructions | `6n + 4` | `4n + 3` |
| Executed instructions at `n = 10` | 64 | 43 |

For this input the transformed instruction stream can tolerate an average cost per instruction almost 49% higher and still finish in the same execution time, since `64 / 43 ≈ 1.488`. This is a break-even calculation from the listing. It predicts no particular elapsed time. Larger handlers change instruction fetch and branch distances, and the mix of operations has changed.

The branch experiments also use machines of 20 and 53 instructions. Those counts describe the available forms of the larger DSP test IR, including the machine's own operations. They are distinct from the eight and six static instructions in the Audio function. Confusing the size of the vocabulary with the length of the program would reverse the conclusion of this example.

## 5. Eight interpreters from one handler generator

A handler first computes its source register addresses, reads the operands and interprets the operation's meaning on a Mid builder. An ordinary handler writes the result and requests continuation at the next instruction. A fused branch chooses between the following instruction and its target. A return leaves the interpreter. None of this specifies how to find the code for the next instruction.

In `machine.ts`, the arguments `on(pc)` and `done(value)` to the handler generator express those two outcomes. They are callbacks invoked while building code. The generated interpreter has ordinary Mid control flow. It incurs no JavaScript callback invocation when it finishes a guest instruction in native code.

```mermaid
flowchart TD
    H["Handler starts with pc and register base"] --> R["Read fields and source operands"]
    R --> M["Execute emitted word operations"]
    M --> K{"Instruction form"}
    K -->|ordinary| S["Write destination"]
    K -->|fused branch| Z{"Result is zero?"}
    S --> F["Compute following pc"]
    Z -->|no| F
    Z -->|yes| T["Compute target pc"]
    F --> D["Continue at chosen pc"]
    T --> D
    D --> X{"Dispatch representation"}
    X -->|opcode| O["Switch or indirect tail call"]
    X -->|address| A["Local jump or tail transfer"]
    O --> H
    A --> H
```

There are two choices of decoder and five choices of continuation. Two combinations are excluded because a byte allocated for an opcode cannot hold the four-byte address required for direct threading. That leaves eight configurations.

| `next` | Packed `each` | Wide `ahead` | Generated continuation |
|---|:---:|:---:|---|
| `shared` | yes | yes | Jump to one block that reads the opcode and switches. |
| `own` | yes | yes | Emit the opcode load and switch at each continuation. |
| `tail` | yes | yes | Tail-call the function at the opcode's table index. |
| `goto` | | yes | Load a local handler label and transfer within `run`. |
| `tailgoto` | | yes | Load a function label and transfer to the handler function. |

In a **direct threaded interpreter** the instruction stream contains the destination needed for the next transfer. An opcode interpreter obtains that destination by interpreting a number each time. Both need to find the next guest instruction. Direct threading changes the second operation, finding the handler at that instruction. It leaves the arithmetic, register accesses, guest branches and memory safety checks in place.

One further distinction is visible only after compilation. `own` produces distinct switches in the Mid graph, but the target can merge or restructure them. `goto` can have one shared Mid dispatch and several machine-level indirect branches. Counting occurrences of `switch` or `goto` in a source listing therefore cannot establish what the processor executes.

## 6. A code address and the values expected at its destination

A computed goto chooses a successor using a value available at runtime. Mid represents the destination as an `i32` and keeps the set of possible successors explicit. The first property lets a program store a label in memory. The second lets compiler analyses discover the successors, inspect the arguments on each edge and compute liveness.

The extension is local to a particular IR. A client constructs it with `createMid().use(computedGoto)` and passes it to `mid.program`. Standard Mid remains usable by clients that require none of these operations. The four additions occur in pairs.

| Constructor | Consumer | Domain of the label |
|---|---|---|
| `goto.label({ case: k })` | `goto(address, cases)` | Case of the current function's dispatch |
| `tail.label(i, { table, sig })` | `tail.goto(...args, address, { table, sig })` | Element of the indicated table interpreted at the indicated signature |

The local operation is a terminator. The tail operation carries a call effect and is followed by `ret` in the Mid representation. Its result goes to the caller of the current function. A tail transfer through a label must preserve the behavior of an indirect tail call at the original index, including the trap when an element cannot be called.

### Why two correct edges can require different entry code

Take a function `f(x, again)`. When `again` is zero, return `x`. Otherwise double `x` once and return the result. We intentionally use two computed transfers to express this small function so that their data dependencies are visible.

```text
entry(x, again)
    a = select(label(0), label(1), again)
    goto a [0 → twice(x), 1 → stop(x)]

twice(y)
    d = add(y, y)
    goto label(1) [0 → twice(d), 1 → stop(d)]

stop(z)
    return z
```

Case 1 denotes `stop` at both sites. Suppose register allocation places `x` in register A, `d` in B and `z` in C. On the first edge to `stop` we need `C ← A`. On the second we need `C ← B`. If the address stored for case 1 points directly at the return, neither move has occurred. If it points to the first move, the second path returns the wrong value. A different entry sequence for each predecessor would require the stored label to know which predecessor will eventually use it.

`joinGotos` gives the dispatch a single set of input parameters. The original sites now transfer to that block with ordinary jumps. Their destination is known statically, so each can perform its own moves. Once control reaches dispatch, the incoming values occupy locations that are independent of the predecessor.

```text
entry(x, again)
    a = select(label(0), label(1), again)
    jump dispatch(a, x)

twice(y)
    d = add(y, y)
    jump dispatch(label(1), d)

dispatch(address, value)
    goto address [0 → twice(value), 1 → stop(value)]

stop(z)
    return z
```

We can verify the change by substitution. Entering `dispatch` from `entry` binds `value` to `x`. Entering from `twice` binds it to `d`. Substituting either binding into the outgoing edges recovers the corresponding original transfer. The argument does not depend on the physical registers chosen.

The implementation requires all sites to list the same ordered cases and corresponding target blocks. It flattens each site's outgoing arguments into a row. Two positions can share a parameter if they receive the same value at every site. In the example both columns are `[x, d]`, so `dispatch` needs only one data parameter. For an interpreter passing the same next program counter to dozens of handlers, this distinction controls the size of the dispatch block.

| Site | Argument of `twice` | Argument of `stop` |
|---|---|---|
| `entry` | `x` | `x` |
| `twice` | `d` | `d` |

If the second row were `[d, y]`, agreement in the first row would be insufficient. The joined block would need two data parameters. This is a useful test of any proposed optimization of the join. Equality within one predecessor cannot justify sharing across all predecessors.

A dispatch with a single successor has a simpler representation. It can become an ordinary jump. That also removes a hazard when the backend places the edge's moves before the transfer. A move may overwrite the register that holds an indirect destination. A direct jump requires no such register.

### Which passes may duplicate a dispatch?

Copying a loop that contains a computed goto creates another set of candidate destinations. A previously stored label would need a rule saying which copy it names. The branch prevents transformations that would introduce this ambiguity. Inlining and specialization avoid functions protected by the local goto checks. Loop cloning for unrolling, unswitching and versioning checks the affected terminators. A loop entirely inside one handler can still be eligible when it contains no such transfer.

At first this seems to defeat the purpose of giving every handler its own dispatch. The missing detail is the stage at which copying occurs. Before allocation a new block can acquire a new register assignment. After allocation the emitter can repeat a short, already assigned instruction sequence that consumes the same registers and reaches the same destinations.

```mermaid
flowchart LR
    A["Several Mid goto sites"] --> J["Join and bind edge arguments"]
    J --> L{"Target legalization"}
    L -->|switch| S["Case numbers and ordinary control flow"]
    L -->|keep| M["One indirect terminator"]
    M --> R["Assign registers and edge moves"]
    R --> E["Emit eligible copies at predecessor jumps"]
```

The native emitters recognize a block ending in `jreg` and consider it for copying when it has at most twelve values. The branch uses this limit to accommodate the instruction fetch and its bounds check. A predecessor first performs the moves into the shared block's locations. It can then execute the repeated sequence immediately. The address of each handler remains unique.

RV32 also requires compatible stack frame state at the two blocks. A path on which the emitter omitted the frame cannot assume that a copied sequence has one. Bounds checks in the copy are emitted in full because the original check region can have local labels that cannot be defined twice. These conditions explain why copying is an emitter decision and why it can be declined without affecting correctness.

### The representation is private to the execution mode

Mid's interpreter tags local cases starting at `0x7c000000` and function elements at `0x7d000000`. In the Audio trace the first word of the decoded `lt` instruction is `0x7c000002`. A number that was accidentally left as opcode 2 is distinguishable from the expected label. This makes the interpreter useful for finding mistakes in how a program produces its labels.

The default legalization has a different representation. `lowerGoto` substitutes case numbers for labels and constructs a switch with an unreachable default. `lowerTailGoto` substitutes table indices and ordinary indirect tail calls. A consumer that knows only standard Mid can process the result. RV32 and x86-64 can request the form that retains code addresses.

The common guarantee applies to a program that obtains labels through the appropriate constructors and supplies them to matching consumers. Native jumps trust their operands. A label belongs to a specific execution context. The interpreter’s tagged representation provides no validation for a native jump. Keep the address-bearing stream under the control of the runtime, regenerate it for a new code image, and validate externally supplied bytecode before treating its fields as instruction boundaries or dispatch choices. The two-pass layout algorithm assumes a well-formed stream.

## 7. How the targets realize a transfer

On RV32 an address fits in the word provided by the instruction layout. The loader relocates a table of label addresses for the loaded image. The operation `codeaddr` retrieves an entry when producing a label. After decoding, a handler can load the next instruction's first word and jump through a register with `jr`. The table access that selected that handler has already occurred.

An x86-64 program can be loaded at an address that does not fit in 32 bits. The backend stores a displacement relative to `__ctkw_text_start`. The label table holds differences, and the jump reconstructs a machine address using the base of the code. The implementation guide gives the following sequence for a small accumulator interpreter. This particular handler adds an immediate to its accumulator and advances by eight bytes. The register-machine Audio handler has different operands.

```asm
mov  rax, rdi
lea  edi, [rax + 8]
add  esi, DWORD PTR [r15 + rax + 4]
mov  eax, DWORD PTR [r15 + rdi]
lea  r11, [rip + __ctkw_text_start]
add  r11, rax
jmp  r11
```

The first move preserves the old program counter while the second instruction computes the next one. The addition uses the old counter. The following load uses the new counter. The last three instructions turn the loaded offset into a jump. This example relies on the runtime's trapping memory arrangement for access protection.

A local switch on x86-64 also has a short implementation. It checks the index, computes a table base and jumps through the indexed entry. Removing the table lookup while introducing base reconstruction does not necessarily reduce elapsed time. The near-equal measurements for `own` and `goto` are consistent with the generated sequences. They do not isolate the contribution of branch prediction or any individual instruction.

### Why moving rarely executed code changed the P4 result

The first version with 53 forms exposed an effect that is hard to infer from the source-level dispatch. Each checked memory access had a conditional branch to an exact test and possible trap. The emitter placed this infrequently executed code at the end of the function. An RV32 conditional branch reaches roughly four KiB in either direction. A large interpreter put some checks too far from their targets.

The assembler can implement a distant conditional transfer by inverting the condition and adding a longer jump. The normal successful check now takes a branch over the long jump. The following schematic shows why this matters even when every memory access is valid.

```text
near target                         distant target

if suspect jump slow                if safe jump continue
continue with access                jump distant_slow
                                    continue with access
```

In the second sequence the successful path changes control flow at every such check. The emitter's `flushCold` places pending slow paths after a handler at a point where ordinary execution cannot fall through into them. The branch uses an interval of 800 emitted lines in functions containing computed gotos. This is a placement heuristic. Actual branch reach is measured in bytes and the assembler still handles distant transfers.

For the larger machine the implementation notes report a range of 29–37 modeled cycles per instruction before the layout change and 23–28 afterward. The reported median for the threaded interpreter reached 26.2. The initial comparison had left it near the switch at 34.2. The handlers still performed the memory checks. Their relative positions changed.

There is an important experimental qualification. The branch applied this placement rule selectively. Its separate experiment placing slow paths nearby in the shared-switch interpreter also improved that variant, from roughly 30–37 to 28–32 cycles. The reported gap between the shipped variants includes this layout choice. A study intended to isolate the dispatch instruction would need to vary placement and dispatch independently.

## 8. When each handler is a function

A second design gives each handler the same signature, taking the program counter and the register base and returning one `i32`. The entry function transfers to the first handler. Every handler except the last finishes by transferring to another function with the updated state. The handler implementing a guest return produces the final value.

An ordinary nested call would keep the current activation alive until the next handler returned. A program executing a million guest instructions could require nearly a million pending returns. A tail call allows the current activation to be discarded before control transfers. The final handler returns to the original caller of the interpreter.

A tail call through a function table still has the semantics of an indirect call. An index can be outside the table, the entry can be null, or the selected function can have the wrong signature. The compiler must preserve these distinctions. It also needs to know which module supplies the data used by the destination function.

### Partial evaluation of a table lookup

Consider four elements and a call expecting the type `(i32, i32) → i32`. If the compiler knows the elements and can establish that they will remain unchanged, it can decide most of the call's behavior at compile time. It computes a specialized table for the pair consisting of the original table and the requested signature.

| Index | Original element | Destination for this signature |
|---:|---|---|
| 0 | `add(i32, i32) → i32` | Entry of `add` |
| 1 | `mul(i32, i32) → i32` | Entry of `mul` |
| 2 | `other(i32) → i32` | Code that raises the signature trap |
| 3 | Null | Code that raises the null-element trap |
| 4 or greater | Outside the original table | Range trap, implemented by a check or a prepared entry |

Calling index 2 with a different signature could select `other` successfully. This is why the expected signature participates in the cache key. A specialized table associated with the source table alone could give the wrong answer at a second call site.

`constantTables` examines imports, exports, writes, element types and initializers. An exported table can be changed outside the compiler's view even if the module contains no writes. A nonconstant initialization offset can prevent the compiler from knowing which function occupies a slot. A callable imported function can require another module's context. The implementation admits a direct destination only when it can establish the required facts.

With the four-element table the ordinary fast path on x86-64 can be expressed in four instructions. The comparison treats the index as unsigned.

```asm
cmp  eax, 4
jae  trap
lea  r11, [rip + __ctkw_code_0_0]
jmp  QWORD PTR [r11 + rax*8]
```

A bytecode opcode obtained with `i32.load8_u` is at most 255. That fact alone cannot justify indexing a four-element table. It can justify constructing a table with 256 entries, of which entries 4 through 255 all point to code that raises the range trap. The valid range of the physical access now covers the complete range of the input. The logical range of valid guest calls remains four.

The `mostOf` analysis also recognizes constants, masks and unsigned right shifts by a constant. When the bound is below 256 the implementation can pad through the largest possible index. It avoids imposing that memory cost for arbitrary 32-bit inputs. In this example, padding a four-entry table to 256 native eight-byte pointers consumes an extra 2,016 bytes. The last two instructions above then suffice. The branch reports eleven instructions with seven loads for the original general path.

### Producing a label for an invalid index

The `tailgoto` decoder can encounter an invalid element while preparing an instruction that the guest never executes. Raising the call's trap during decoding would change program behavior. For example, a guest branch might skip that instruction on every input of interest. Every label lookup must therefore produce a usable representation even when calling through it would trap.

For a known table, `label` ensures an extra range-trap entry at the original size. An out-of-range index is clamped to this entry. A null slot or a mismatched signature already maps to its corresponding trap code. Decoding can store the result. Execution raises the trap only if the guest reaches the call. This is a precise reason to represent failure destinations as executable entries.

For a mutable table on x86-64 the compiler can retain the index as the label and do a checked lookup on transfer. Both the producer and the consumer consult the same table analysis. If an element changes between decoding and execution, the lookup observes the element at call time. Saving a raw function pointer in that case would silently retain an obsolete destination.

### RV32 and the calling convention

RV32 needed support for tail calls in the backend and for tables of function addresses in the assembler. Legalization splits wide arguments as it does for other calls. Instruction selection combines the call and following return into a tail-jump terminator, keeping argument registers live until the transfer. Emission restores the current frame and jumps.

Two restrictions follow from what has to remain true after the caller's frame disappears. Outgoing stack arguments would need space in the area supplied to the current function, whose caller may have reserved less space. A function in another module may require a different data context in `s9`. The discarded activation cannot restore the old context on return. The branch therefore requires register arguments and restricts indirect tail calls to suitable fixed local tables.

The interpreter's two arguments meet the register requirement. Its generated handler table is a particularly favorable case because the generator declares all handlers together and gives them the same signature. The ordinary `tail` variant also benefits from the table optimization. This explains why `tailgoto` competes against an already inexpensive indexed transfer on x86-64.

## 9. Why one extra handler could triple the Wasm binary

For WebAssembly, local computed gotos take the switch legalization path and function labels become indices for indirect tail calls. A different difficulty arises when the generator explicitly emits a separate switch in every handler with `next: 'own'`. The result is an ordinary graph of branches, yet representing it in structured Wasm can be expensive.

A loop with a single header has a block through which every entry into the loop passes. In a dense graph of handlers, entry code can select any handler and each handler can transfer to any other. The group is strongly connected, and several blocks are possible first entries. This is an irreducible region. A Wasm loop has a single branch target at its beginning, so the backend must transform the graph.

```mermaid
flowchart TD
    subgraph U["Multiple entries"]
        I["Initial opcode"] --> A["Handler A"]
        I --> B["Handler B"]
        A --> B
        B --> A
    end
    subgraph V["Single entry with an explicit selector"]
        J["Initial opcode"] --> D["Dispatch with selector and parameters"]
        D --> X["Handler A"]
        D --> Y["Handler B"]
        X --> D
        Y --> D
    end
```

One solution duplicates blocks until each cycle has an appropriate entry. This can preserve direct paths through a small region. Another introduces a shared header, passes it the intended entry number and arguments, and dispatches to the selected block. This costs a transfer but avoids recursive duplication.

### A budget on one transformation cannot bound its descendants

An economical first split can leave several new regions that each need another split. A local test such as “does this copy fit?” can succeed at every step while the cumulative size becomes impractical. The branch measured whole Wasm interpreters while varying the number of handlers.

| Handlers | Limit per split, bytes | With cumulative estimate, bytes |
|---:|---:|---:|
| 7 | 2,713 | 2,713 |
| 8 | 8,439 | 8,439 |
| 9 | 27,747 | 1,187 |
| 10 | 94,999 | 1,429 |
| 11 | Unfinished after 100 seconds | 1,691 |

The drop between eight and nine handlers in the right column records a change of algorithm. At ten handlers, the earlier binary was about 66.5 times the size of the new one. The eleven-handler observation is a time limit and supplies no byte count for the unfinished binary.

In `packages/backend/src/wasm/reducible.ts`, `splittingCost` simulates the splits on a smaller representation of the region. It needs block sizes and successor relationships. It can count copies without constructing copies of every Mid operation. Once the predicted amount exceeds the budget, further precision cannot change the decision.

The branch retains local limits of 64 blocks and 2,000 values by default. The default cumulative limit is twice the value limit, or 4,000 values. The estimator counts IR values before Wasm encoding. These are engineering limits in this revision. The size series illustrates their effect on this graph family and does not establish an optimum for other programs.

### The number of parameters on the dispatch block

Introducing one header solves the entry problem. Its data interface can still be costly. Suppose 53 handlers each require one `i32` program counter. A straightforward representation gives each target its own position in the common argument list. An edge to handler 7 supplies the seventh position and supplies zeros for the other 52. Every branch now creates a large amount of irrelevant work.

Only one handler will receive control. Its parameters must coexist with each other, but parameters required solely by different destinations need not occupy different positions. The implementation assigns the first parameter of each type to the first slot of that type, the second to the second slot, and so forth. For a type `t` the number of slots needed is the maximum multiplicity of `t` at any one destination.

| Destination | Required parameters | Mapping to shared slots |
|---|---|---|
| A | `i32, i64, i32` | `a, c, b` |
| B | `i64, i32` | `c, a` |
| C | `i32` | `a` |

These three destinations need two `i32` slots and one `i64` slot, plus the selector. An incoming edge for B supplies zero for the unused second `i32`. Dispatch to B reads `c` and `a` in that order. The selector determines which argument mapping applies.

Compare this transformation with the join in Section 6. At a Mid computed goto, two argument positions can share a parameter because each predecessor supplies the same value to both. At a Wasm dispatch header, two positions can share a slot because only one destination will read them. The first argument uses equality of values. The second uses mutual exclusion of destinations. Applying the second rule to values needed simultaneously at one destination would be incorrect.

For the 53-handler experiment the ticket records a change from 843,464 to 42,664 bytes and from 52.8 to 14.2 nanoseconds per iteration of the first loop. These figures concern the dispatch representation. The ten-handler comparison above concerns the decision to split. They answer different performance questions.

### Why function calls do not solve the Wasm performance problem

Making each handler a function avoids the dense intraprocedural graph. It also exposes every handler boundary to the engine's function calling convention. The implementation guide counts 36 machine instructions on the usual path of V8's optimized `add` handler.

| Work on the usual path | Instructions |
|---|---:|
| Load fields and operands, add, store, fetch next opcode | 14 |
| Establish and remove the frame | 7 |
| Check the stack | 2 |
| Obtain the memory base | 1 |
| Locate and check the table element | 9 |
| Load the function address and context, then jump | 3 |

A tail transfer can keep stack consumption bounded while still executing frame management and table checks at every step. The 22 instructions outside the handler's own work explain why the absence of stack growth alone gives a poor prediction of execution time. The counts describe the V8 code examined for this experiment. Other engines can implement the same Wasm semantics differently.

## 10. Holding the bytecode constant

The common interpreter contains a switch whose selector depends on the program counter and the contents of memory. If a compiler knows both the bytecode and its initial address, it can often determine the opcode at each step without knowing the values of the guest inputs. A specializer exploits that difference between known program structure and unknown program data.

The experiment in `04-specialized.ts` places the packed bytes in a data segment at 1024. It constructs the shared interpreter with `specialize: 2`. The interpreter takes the code address, its length and two integer arguments. It keeps the guest register file in its own frame. A wrapper supplies the constant address and length and forwards the two dynamic inputs.

```text
f(x, n)
    return run(1024, known_length, x, n)
```

The generated loop marks the program counter with `spec.key` and the code region with `spec.const`. At the Audio header, for example, the load from packed offset 8 selects `lt`. Its fields identify the two source registers and the destination. The specialization can determine which comparison to perform without determining whether the comparison succeeds.

At offset 12 the condition depends on a runtime result. The two possible successor offsets are nevertheless known, 20 and 48. The backward jump at offset 40 returns to the already encountered header. A residual program can represent this recurrence with control flow and dynamic values. It need not know the number of iterations in advance. This reasoning also explains why a program counter is a useful specialization key. Two visits to the same instruction can carry different register contents.

The experiment verifies the result with `verifyMid` and submits the original function and the specialized wrapper to `compare`. This asks a stronger question than whether one run returns 459. It asks whether the two functions agree throughout the domain the checker can establish. For loops, the checker's ability to relate corresponding iterations matters. A mismatch in loop structure or an exhausted reasoning budget can leave a case open.

Across three seeds, two machines and 600 random programs per machine per seed, the [implementation guide](https://github.com/go-go-golems/compiler-toolkit/blob/af9b90ec09ee18ab70bc15fdf0fc62cf096217e2/packages/mid/docs/computed-goto-implementation.md) reports 3,598 equal verdicts and two unknowns. The diary locates both unknowns in the second seed, one for each machine size. The three benchmark programs also received equal verdicts on both machines. The script allows larger reasoning budgets and applies additional cleanup for those benchmarks.

An unknown verdict supplies no proof of agreement and no counterexample. More importantly, the experiment specializes the interpreter with a shared switch. It does not certify a native indirect jump, a loader relocation or a Wasm restructuring pass. Each of those involves a different translation. The branch uses execution tests to cover them.

## 11. Reading the performance experiment

A useful cost measurement needs a denominator. A function invocation can execute different numbers of guest instructions as its inputs change. A more elaborate instruction set can also express the same source computation in fewer guest instructions. The script `01-interpreters.ts` divides the cost of a run by the dynamic count of bytecode instructions for that machine and input.

The helper `steps` walks the packed program, evaluates the operations and follows the actual guest branches. For the loops whose instruction count grows linearly, the script derives the per-iteration increment from two small cases and extrapolates to the timed input. For the data-dependent branch program it counts the timed input directly. It includes the return instruction.

The three workloads emphasize different work within a handler.

| Workload | Computation | Reason to distinguish it |
|---|---|---|
| Cheap operations | Integer multiply, shifts, subtraction, addition and masking | A large share of execution can be spent managing the interpreter. |
| More expensive operations | Q31 arithmetic, clipping and saturating addition | More work occurs inside a single handler. |
| Branches | Lengths of sequences that halve even values and apply `3x + 1` to odd values | The path and instruction count depend on the data. |

The P4 experiment reads the cycle model before and after a small run and checks the result against numeric evaluation. The time measurements use a 2.3 GHz Xeon with Node 22.24.0. Each interpreter first runs the small case three times with result checks. The script takes the shortest of four timed batches, normalizes for repetitions and instruction count, and the guide reports the middle of the three workload values for each configuration. A second run on that machine was about 7% slower throughout.

There are two distinct reductions here. A minimum selects a timed batch for one workload. A median summarizes the three workloads. Neither supplies an uncertainty interval. The table is sufficient to identify large differences and poor fits for a target. It cannot reliably rank variants separated by a few hundredths of a nanosecond.

### Results for the 20-form DSP machine

The following measurements are transcribed from [the branch's target comparison](https://github.com/go-go-golems/compiler-toolkit/blob/af9b90ec09ee18ab70bc15fdf0fc62cf096217e2/packages/mid/docs/computed-goto.md). Each row uses the same three source programs. Cycles and nanoseconds have different units and must be compared within their own columns.

| Decode | Next handler | P4 model, cycles per instruction | Native x86-64, ns per instruction | Wasm on V8, ns per instruction |
|---|---|---:|---:|---:|
| Each | Shared switch | 29.6 | 1.04 | 1.04 |
| Ahead | Shared switch | 33.5 | 1.05 | 1.06 |
| Each | Own switch | 39.5 | 0.74 | 1.59 |
| Ahead | Own switch | 32.5 | 0.71 | 1.63 |
| Each | Indexed tail call | 32.8 | 0.72 | 4.53 |
| Ahead | Indexed tail call | 32.5 | 0.75 | 4.61 |
| Ahead | Local label | 25.5 | 0.76 | 1.07 |
| Ahead | Function label | 25.5 | 0.73 | 4.58 |

Three comparisons help separate the effects.

**Hold the shared switch fixed.** On the P4 model, ahead decoding increases the cost from 29.6 to 33.5 cycles. Removing the shift on register numbers alone does not pay for the wider layout in this configuration. On the Xeon the two rows are close for both execution engines.

**Hold the wide layout fixed.** The P4 cost falls from 33.5 to 25.5 cycles when local labels replace shared opcode dispatch. Against the best measured switch, which uses packed code, the saving is 4.1 cycles or about 13.9%. Against the wide shared switch it is 8 cycles or about 23.9%. Both percentages describe the same threaded result. They answer different questions because they use different baselines.

**Hold the indexed tail call fixed.** With packed instructions, native x86-64 takes 0.72 ns and V8 takes 4.53 ns. Relative to each engine's own packed shared switch, that is about 31% less time on the native backend and about 4.36 times the time on V8. The shape of the Mid program alone gives no reliable ordering of these choices.

For the larger machine, going from 34.2 to 26.2 modeled cycles saves about 23.4% per instruction. These comparisons use the reported middle values. When deciding whether to enable the larger instruction set, one should also measure total time for each guest program. The reduction from 64 to 43 executed steps in Section 4 illustrates the factor that disappears from a per-instruction table.

### When does the decoder pay for itself?

The harness calls `load(code)` before the measured runs. This includes copying the program, obtaining labels where necessary and decoding ahead. Input initialization is part of `run`. Consequently the table describes repeated execution once the program is ready. A device that loads a short program, executes it once and discards it pays costs that this comparison omits.

Let `D` be the additional preparation cost for the threaded representation, in cycles. Let `N` be the number of guest instructions executed per invocation, `R` the number of invocations, and `cₚ` and `cₜ` the measured execution costs per instruction for the packed and threaded variants of the same program. Under the assumption that the per-run costs are stable, the threaded variant saves time when

$$
R N (c_{p} - c_{t}) > D.
$$

Using 4.1 cycles as an illustrative difference, the amount available to pay for decoding after 10,000 executed instructions is 41,000 cycles. This is a derived budget. The branch does not give the measured `D` needed to turn it into a reuse threshold for the Audio example. A useful board experiment would measure preparation and repeated execution separately, retaining the same placement of code and data for each repetition.

If compilation is available, the larger comparison is against direct lowering with `toMid` and Mid's standard optimization passes. The guide reports 0.6–1.6 modeled P4 cycles and 0.1–0.3 native x86-64 nanoseconds per equivalent guest instruction. A compiled function executes no guest dispatch loop. The denominator is the instruction count the interpreter would have executed for the same work. A fractional cycle in this column does not imply that the processor fetched and completed a guest instruction in less than one cycle.

## 12. What the evidence establishes

Different errors can yield the same wrong return value. The branch therefore compares representations at several points. A disagreement before native compilation narrows the search to a different set of transformations from a disagreement that appears only after relocation or register allocation.

| Question | Evidence in the branch | What a disagreement would indicate |
|---|---|---|
| Does joining preserve the values passed on each edge? | [Mid goto tests](https://github.com/go-go-golems/compiler-toolkit/blob/af9b90ec09ee18ab70bc15fdf0fc62cf096217e2/packages/mid/test/goto.test.ts) compare interpreted and legalized functions. | The case mapping or data carried by a transfer changed. |
| Does a generated interpreter implement the source operation? | [Machine tests](https://github.com/go-go-golems/compiler-toolkit/blob/af9b90ec09ee18ab70bc15fdf0fc62cf096217e2/packages/meaning/test/machine.test.ts) assemble random functions and compare results or traps with source evaluation across styles and engines. | A field, operation, register transfer or continuation was translated incorrectly. |
| Does a native jump implement the same graph as a switch? | [Random control-flow tests](https://github.com/go-go-golems/compiler-toolkit/blob/af9b90ec09ee18ab70bc15fdf0fc62cf096217e2/apps/wasm/test/goto.test.ts) compare switch and goto forms through optimization and execution. | Some phase changed the destination or its incoming state. |
| Are tail calls safe at depth and on invalid elements? | [Tail transfer tests](https://github.com/go-go-golems/compiler-toolkit/blob/af9b90ec09ee18ab70bc15fdf0fc62cf096217e2/packages/run/test/tail-goto.test.ts) exercise long call chains, valid calls, signature mismatches, nulls and out-of-range entries. | Stack usage or indirect-call behavior differs. |
| Can the compiler specialize this table? | [Table tests](https://github.com/go-go-golems/compiler-toolkit/blob/af9b90ec09ee18ab70bc15fdf0fc62cf096217e2/packages/backend/test/tables.test.ts) cover table eligibility and index bounds. | A lookup may have been resolved with insufficient information. |
| Does Wasm restructuring stay bounded for dense graphs? | [Structural tests](https://github.com/go-go-golems/compiler-toolkit/blob/af9b90ec09ee18ab70bc15fdf0fc62cf096217e2/apps/wasm/test/structurize.test.ts) exercise graphs with 3 through 40 mutually connected blocks. | A sequence of small transformations can still produce excessive copying. |

Numeric evaluation and generated handlers share the operation definition. Agreement checks the translation and execution of that definition. It cannot detect a mistake common to the definition and the reference evaluation. A handwritten recurrence such as the one in Section 2 supplies an independent check for a particular operation and input. The symbolic comparison after specialization asks yet another question. These methods have different scopes.

The original [implementation diary](https://github.com/go-go-golems/compiler-toolkit/blob/af9b90ec09ee18ab70bc15fdf0fc62cf096217e2/ttmp/2026/12/23/CTK-GOTO-001--computed-goto-tail-calls-by-address-and-threaded-interpreters/log/01-diary.md) records a 695-item x64 gate run on `d85aa8d` and a separate 807-item checkpoint on a combined tree with main. The diary identifies suites outside those runs. Its AArch64 evidence covers compilation, with no execution result for this experiment. The P4 results likewise remain predictions from the model. Neither observation warrants a claim about measured performance on those devices.

## 13. Choosing an implementation for a new language

Start by deciding which quantity is fixed. If the program is known before compilation and direct lowering is practical, direct lowering can remove the interpreter's register-file operations and dispatch. If only the operation set is fixed, the handler generator can produce one reusable interpreter. When a fixed program becomes available later, specializing the shared interpreter offers a separate way to derive and check a compiled function.

For a reusable interpreter, the packed shared switch is a useful initial measurement. It needs one representation of the bytecode and gives every other variant a common comparison. The results in this branch lead to different next experiments on different targets.

| Deployment | First configuration to evaluate | What to measure before changing it |
|---|---|---|
| Wasm on the measured V8 configuration | `each/shared` | Total execution time and module size with the actual guest instruction mix |
| Native x86-64 with a private handler table | `each/tail` and `each/own` | Whether the compiler resolved the table and whether widening buys anything on the intended CPU |
| Repeated runs on RV32 | `ahead/goto` or `ahead/tailgoto` alongside `each/shared` | Preparation cycles, decoded footprint, slow-path placement and execution on the board |
| Short-lived or movable programs | Packed opcodes | Cost of rebuilding address-bearing data, ownership of memory and frequency of reuse |

The most consequential design decision in this work is where the compiler learns each fact. Operation meanings supply arithmetic while the interpreter is generated. Instruction forms supply field locations to the assembler and decoder. A fixed table and a known signature let the backend resolve indirect calls. Register allocation determines when a dispatch sequence can be copied. The loaded image finally determines which addresses the runtime can store.

For the Audio loop, every valid combination must still deliver 459. Once that requirement is explicit, the performance question becomes precise. Which of those facts can the implementation establish once, how much work does that remove from each subsequent execution, and how many executions will use the result?

## Source and experiment guide

The links below fix the source at the revision used for this report. The branch history separates the interpreter prototype, the Mid extension, Wasm restructuring and the generated threaded interpreters. This makes it possible to study one change without attributing every measurement to the last commit.

- [Operation definitions](https://github.com/go-go-golems/compiler-toolkit/blob/af9b90ec09ee18ab70bc15fdf0fc62cf096217e2/packages/meaning/src/means.ts), [word vocabulary](https://github.com/go-go-golems/compiler-toolkit/blob/af9b90ec09ee18ab70bc15fdf0fc62cf096217e2/packages/meaning/src/words.ts) and [Mid interpretation](https://github.com/go-go-golems/compiler-toolkit/blob/af9b90ec09ee18ab70bc15fdf0fc62cf096217e2/packages/meaning/src/lower.ts) define what is shared by direct compilation, evaluation and generated handlers.
- [Instruction forms and assembler](https://github.com/go-go-golems/compiler-toolkit/blob/af9b90ec09ee18ab70bc15fdf0fc62cf096217e2/packages/meaning/src/code.ts) contains `machineOf`, `assemble`, layout, edge moves and allocation. [Interpreter generator](https://github.com/go-go-golems/compiler-toolkit/blob/af9b90ec09ee18ab70bc15fdf0fc62cf096217e2/packages/meaning/src/machine.ts) constructs the handlers and the two walks of the decoder.
- [Computed goto fragment](https://github.com/go-go-golems/compiler-toolkit/blob/af9b90ec09ee18ab70bc15fdf0fc62cf096217e2/packages/mid/src/goto.ts) defines the four operations, the join and both portable lowerings. The [user guide](https://github.com/go-go-golems/compiler-toolkit/blob/af9b90ec09ee18ab70bc15fdf0fc62cf096217e2/packages/mid/docs/computed-goto.md) includes the complete Audio program. The [implementation guide](https://github.com/go-go-golems/compiler-toolkit/blob/af9b90ec09ee18ab70bc15fdf0fc62cf096217e2/packages/mid/docs/computed-goto-implementation.md) contains the decoded listing, machine instructions and size series.
- [Code tables](https://github.com/go-go-golems/compiler-toolkit/blob/af9b90ec09ee18ab70bc15fdf0fc62cf096217e2/packages/backend/src/common/tables.ts), [x86-64 emission](https://github.com/go-go-golems/compiler-toolkit/blob/af9b90ec09ee18ab70bc15fdf0fc62cf096217e2/packages/backend/src/x64/emit.ts) and [RV32 emission](https://github.com/go-go-golems/compiler-toolkit/blob/af9b90ec09ee18ab70bc15fdf0fc62cf096217e2/packages/backend/src/rv32/emit.ts) show which facts each native implementation consumes. [Wasm reducibility](https://github.com/go-go-golems/compiler-toolkit/blob/af9b90ec09ee18ab70bc15fdf0fc62cf096217e2/packages/backend/src/wasm/reducible.ts) contains the splitting estimate and the typed argument mapping.
- [Benchmark programs](https://github.com/go-go-golems/compiler-toolkit/blob/af9b90ec09ee18ab70bc15fdf0fc62cf096217e2/ttmp/2026/12/23/CTK-GOTO-001--computed-goto-tail-calls-by-address-and-threaded-interpreters/scripts/programs.ts), [engine setup](https://github.com/go-go-golems/compiler-toolkit/blob/af9b90ec09ee18ab70bc15fdf0fc62cf096217e2/ttmp/2026/12/23/CTK-GOTO-001--computed-goto-tail-calls-by-address-and-threaded-interpreters/scripts/engines.ts) and [instruction counting and timing](https://github.com/go-go-golems/compiler-toolkit/blob/af9b90ec09ee18ab70bc15fdf0fc62cf096217e2/ttmp/2026/12/23/CTK-GOTO-001--computed-goto-tail-calls-by-address-and-threaded-interpreters/scripts/01-interpreters.ts) document the workloads, data placement and normalization. The [experiment notes](https://github.com/go-go-golems/compiler-toolkit/blob/af9b90ec09ee18ab70bc15fdf0fc62cf096217e2/ttmp/2026/12/23/CTK-GOTO-001--computed-goto-tail-calls-by-address-and-threaded-interpreters/README.md) identify the comparisons that require a different revision or configuration.
- [Wasm size experiment](https://github.com/go-go-golems/compiler-toolkit/blob/af9b90ec09ee18ab70bc15fdf0fc62cf096217e2/ttmp/2026/12/23/CTK-GOTO-001--computed-goto-tail-calls-by-address-and-threaded-interpreters/scripts/03-wasm-splitting.ts) compares an unbounded cumulative allowance with the default policy. [Specialization experiment](https://github.com/go-go-golems/compiler-toolkit/blob/af9b90ec09ee18ab70bc15fdf0fc62cf096217e2/ttmp/2026/12/23/CTK-GOTO-001--computed-goto-tail-calls-by-address-and-threaded-interpreters/scripts/04-specialized.ts) gives the data segment, wrapper, seeds and comparison budgets. The [meaning guide](https://github.com/go-go-golems/compiler-toolkit/blob/af9b90ec09ee18ab70bc15fdf0fc62cf096217e2/packages/meaning/docs/guide.md) explains the verdicts.
