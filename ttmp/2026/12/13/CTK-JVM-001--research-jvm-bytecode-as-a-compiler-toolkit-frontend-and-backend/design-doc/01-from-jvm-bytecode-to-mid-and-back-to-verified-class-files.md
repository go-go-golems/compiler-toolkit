---
Title: From JVM bytecode to Mid and back to verified class files
Ticket: CTK-JVM-001
Status: active
Topics:
    - backend
    - tooling
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/wasm/src/translate.ts
      Note: Compare the stack translator and locals handling
    - Path: repo://packages/mid/src/control.ts
      Note: Typed control flow and joins
    - Path: repo://packages/mid/src/numeric.ts
      Note: Check arithmetic compatibility
    - Path: repo://packages/mid/src/program.ts
      Note: Declare methods and build a typed Mid artifact
ExternalSources: []
Summary: "Compile a Java 21 method into Mid, emit verified JVM classes from Mid and identify the runtime decisions needed to scale beyond integer code."
LastUpdated: 2026-12-13T17:06:26.748914896-05:00
WhatFor: "Design the first JVM frontend and backend and reproduce their shared experiment."
WhenToUse: "Before implementing class import, bytecode generation, stack maps or JVM runtime support."
---

# From JVM bytecode to Mid and back to verified class files

## One calculation in two formats

A Java class file stores executable instructions, a table of constants, descriptions of fields and methods, and metadata that a Java Virtual Machine (JVM) uses when loading and running the class. A compiler can read one of these files without seeing the original source code. A compiler can also produce one without ever reading Java. This distinction gives compiler-toolkit two useful projects with a shared test.

The **frontend** takes a method from a class file and expresses its computation in Mid, the intermediate representation shared by several compilers in this repository. The **backend** takes a Mid function and makes a class that a Java program can call. The first example for both is a static method accepting one 32-bit integer and returning another. A static method has no implicit receiver. Its first argument occupies local variable slot zero. The [JVM specification on frames](https://docs.oracle.com/javase/specs/jvms/se21/html/jvms-2.html#jvms-2.6) describes both the local slots and the separate operand stack where instructions obtain their inputs.

Consider the complete body of a method called `score`.

```java
public static int score(int x) {
    return (x < 0 ? x - 3 : x + 5) * 2;
}
```

At `x = -4`, the negative arm produces −7 and the method returns −14. At zero, the other arm produces 5 and the method returns 10. The multiplication applies to either result. Immediately before the multiplication, the JVM must have the chosen value available on its operand stack. Mid must have a definition of that value which is valid along both incoming paths. The two formats express this requirement in different ways.

A **basic block** is a sequence of instructions entered at the beginning and ending at a transfer of control. A **join** is an entry reached from more than one predecessor. Mid uses *static single assignment* (SSA), which assigns one definition to each value. A block may declare parameters. An incoming control-flow edge supplies actual arguments, matching each parameter by position and type. At this join the frontend gives the multiplication block one integer parameter. The backend must recover the same incoming value on each path and tell the JVM what its type will be there.

```mermaid
flowchart LR
    A[Java source] -->|javac| B[Input class]
    B -->|decode method and translate stack| C[Mid function]
    D[Independent Mid builder] --> E[Second Mid function]
    C --> F[Mid evaluation]
    E --> F
    C --> G[JVM backend]
    E --> G
    G --> H[Generated classes]
    H --> I[Java verification and execution]
```

The independent builder in the diagram provides a separate check. A backend that accidentally consults the original class, or a pair of compiler mistakes that cancel each other, could pass a round-trip test. Comparing input Java execution with Mid, and independently emitting a function produced entirely within CTK, gives each direction a separate check.

## Scope of the first decision

The recommended entry point is a class file, rather than Java source or a textual disassembly. The [class file format](https://docs.oracle.com/javase/specs/jvms/se21/html/jvms-4.html#jvms-4.1) specifies byte offsets, descriptors, constant-pool references and attributes precisely. Java source would add overload resolution, type inference and source-language desugaring to the task. A disassembler provides a readable inspection view, but its printed syntax is a poor substitute for the binary contract.

The experiment accepts trusted, locally compiled Java 21 fixtures. Its selected method has descriptor `(I)I`. Within this descriptor, `I` means JVM `int`, parentheses delimit the parameter list, and the trailing type is the result. The proof concerns integer expressions and forward edges with a stack join. It does not imply support for arbitrary Java libraries, class initialization with side effects or untrusted class uploads. The production design below explains the additional work required for those boundaries.

## 1. What the experiment covers

The evidence here comes from ticket-local programs. The proposed production API and directories in the later sections are design decisions. The production compiler and its package dependencies are unchanged.

| Direction | Executed in this ticket | Proposed first production profile |
|---|---|---|
| JVM → Mid | One chosen static method from a trusted `javac --release 21 -g:none` class, with forward branches and no handlers | A closed set of verified static integer methods, fixed local types, loop backedges, conditional joins and direct calls |
| Mid → JVM | Three fresh public classes with static `score(I)I`, including two that had no JVM input | A scalar Mid module with declared exports, pure integer operations, branches, loops and single-result direct calls |
| Execution | OpenJDK 21.0.13.1, the Mid evaluator, an independent arithmetic oracle and JVM verification | Repeatable conformance runs on a supported JDK and execution of the supported imports through a CTK native target |

In that first production profile, a closed set means that each referenced method is supplied in the input and resolved before code generation. The participating classes have no active class initializer, mutable fields, inheritance-based dispatch or dynamic loading requirements. That makes direct calls a checkable property. A launcher may use ordinary Java classes outside the compiled set, as the experiment's test driver does.

A useful first milestone is the capability to take a simple JVM program written elsewhere through the existing Mid optimization pipeline, then produce a fresh class that another Java program can call. This tests a source language boundary, a target language boundary and the shared IR in one exercise. The exact target profile should include wrapping `i32` addition, subtraction and multiplication, bitwise operations, shifts with JVM-compatible counts, comparisons, selection, arbitrary jumps between typed blocks and a single integer return. Division introduces an additional exception requirement, which Section 6 derives from the observation in the experiment.

## 2. Read the input as a computation

### 2.1 The class, the method and its code

The Java 21 input in [the runner](../scripts/03-roundtrip.mjs) is compiled by [javac](https://docs.oracle.com/en/java/javase/21/docs/specs/man/javac.html). The class starts with the four bytes `ca fe ba be`, a minor version and a major version. The ordinary class used here is 65.0. A constant pool follows. This indexed table holds names, descriptors, literal constants and symbolic references. Several pool entries can participate in a single reference. A method reference, for example, names a class and a pair of entries for the method name and descriptor. The frontend needs the owner and descriptor as well as the name, since overloads can share a name.

The [fixture reader](../scripts/01-import.mjs) accepts the pool tags used by this file, namely `Utf8`, `Class`, `NameAndType` and `Methodref`. It reads only nonzero ASCII strings. It skips the constructor and extracts the `Code` attribute of public static `score(I)I`. A Java constructor is called `<init>` in the class file. Skipping it here is justified because the selected method never constructs an object. The experiment does not preserve the rest of the class.

A production reader needs the actual [constant-pool formats](https://docs.oracle.com/javase/specs/jvms/se21/html/jvms-4.html#jvms-4.4), including the extra index consumed by long and double constants. Java's [modified UTF-8](https://docs.oracle.com/javase/specs/jvms/se21/html/jvms-4.html#jvms-4.4.7) encodes a zero code unit using two bytes and represents supplementary characters through surrogate pairs. Reusing a standard UTF-8 decoder for all strings would corrupt valid input. The format uses big-endian multibyte integers, while many Wasm fields use variable-length encodings. The reusable part of `apps/wasm/src/binary.ts` is its separation of a bounded reader from a format decoder.

A method's [Code attribute](https://docs.oracle.com/javase/specs/jvms/se21/html/jvms-4.html#jvms-4.7.3) supplies the byte array, capacity requirements for the operand stack and local slots, a table of exception handlers and nested attributes. The program counter (PC) used below is an offset in that method's code array. It differs from the offset of the method in the class file and the ordinal of an instruction.

### 2.2 Trace the branch and the stack join

Here is the input method as reported by [javap](https://docs.oracle.com/en/java/javase/21/docs/specs/man/javap.html), with stack states reconstructed for the explanation. The top of a stack is at the right. Local 0 contains `x` throughout.

| PC | Instruction | Stack immediately afterwards | Next PC |
|---:|---|---|---|
| 0 | `iload_0` | `[x]` | 1 |
| 1 | `ifge 10` | `[]` | 10 for nonnegative `x`, otherwise 4 |
| 4 | `iload_0` | `[x]` | 5 |
| 5 | `iconst_3` | `[x, 3]` | 6 |
| 6 | `isub` | `[x − 3]` | 7 |
| 7 | `goto 13` | `[x − 3]` | 13 |
| 10 | `iload_0` | `[x]` | 11 |
| 11 | `iconst_5` | `[x, 5]` | 12 |
| 12 | `iadd` | `[x + 5]` | 13 |
| 13 | `iconst_2` | `[chosen, 2]` | 14 |
| 14 | `imul` | `[chosen × 2]` | 15 |
| 15 | `ireturn` | method returns | caller |

The instruction at PC 1 occupies three bytes. Its signed branch offset is 9, relative to the opcode at PC 1. The table displays the resolved destination 10. The [JVM instruction descriptions](https://docs.oracle.com/javase/specs/jvms/se21/html/jvms-6.html#jvms-6.5.if_cond) define how the condition is consumed. PC 4 is the first instruction after the conditional branch. PC 13 is a branch destination reached either by an explicit jump at PC 7 or by ordinary fallthrough after PC 12.

Those two arrivals at PC 13 agree on a stack depth of one and a verification type of integer. They disagree on which value is present. That distinction determines the frontend algorithm. A table of types can certify that the multiplication is well formed, but it cannot recover the arithmetic expression that should arrive on an edge. A table of SSA values can supply the expression, but it must have the right types and height. We keep these two concerns separate.

### 2.3 Construct SSA with the existing toolkit

`packages/mid/src/program.ts` supplies `mid.program()`, which assigns the method its function index and records the parameter and result types. The ticket calls `declare` before `define` so that the declaration remains available even when a later extension introduces mutual recursion. The actual building function is short.

```js
const m = mid.program();
const i = m.declare('score', ['i32'], ['i32']);
m.exportFunction('score', i);
m.define(i, build);
const p = m.finish();
p.ir.apply(tk.std.verifySSA);
p.ir.apply(verifyMid);
```

The callback `build` starts with a builder and a value for `x`. The reader first records every instruction boundary and branch destination. Basic block entries are PC 0, each destination and each conditional fallthrough. The trusted fixture has only forward branches. By the time the importer visits a block in increasing PC order, at least one incoming edge has established its entry stack. A label is created on the first edge, with one typed parameter for each incoming value. Every later edge checks the height and supplies its arguments in stack order.

A load of local 0 pushes the existing value for the function argument. An arithmetic operation pops its right operand, then its left operand, and pushes a new Mid definition. The order matters for subtraction. The branch consumes its condition, and each successor receives the remaining stack values. The actual code uses `MidControl.label` and `bind` from `packages/mid/src/control.ts`. It passes the values with `label.block.to(...stack)`. The underlying `typedParams` in `packages/mid/src/ir.ts` attaches the Mid parameter types. There is no new Phi node family to implement.

This is a readable rendering of the [serialized Mid in the final run](../sources/resident-run.txt). The labels and definitions have descriptive names here. Two different arithmetic definitions supply the same parameter at the join. The control-flow graph is the important part.

```text
entry(x: i32)
  condition = i32.ge_s x, 0
  br condition, at10(), at4()
at10()
  sum = i32.add x, 5
  jump at13(sum)
at4()
  difference = i32.sub x, 3
  jump at13(difference)
at13(chosen: i32)
  product = i32.mul chosen, 2
  ret product
```

Block order in the rendered Mid function follows label creation. The taken edge of `ifge` was created first, which explains why PC 10 precedes PC 4. The incoming argument on each edge determines the result independently of where the backend places the blocks. Recording `b.loc` positions with the original class, method and PC is valuable precisely because layout is allowed to change.

## 3. Generalize the importer without confusing locals and stack values

For a method with loops, a single ascending walk is insufficient to discover every predecessor before translating a block. Consider a Java calculation with two evolving locals, counting its parameter.

```java
static int sumTo(int n) {
    int sum = 0;
    while (n > 0) {
        sum += n;
        n--;
    }
    return sum;
}
```

At the loop header the operand stack can be empty even though the values of `n` and `sum` depend on the path into the header. A stack-only translation would have no place for these loop-carried definitions. The proposed lowering is as follows.

```text
entry(n0)
  jump header(n0, 0)
header(n, sum)
  br (n > 0), body(), done()
body()
  jump header(n - 1, sum + n)
done()
  ret sum
```

In this example each of the two header parameters corresponds to a **local** variable. At the join in `score` one parameter instead represents a value on the **operand stack**. Both are valid uses of the same Mid edge mechanism. The difference is how the frontend decides which parameters are needed.

The [Wasm translator](../../../../../../apps/wasm/src/translate.ts) already uses `SsaBuilder` for locals and an explicit array of values for a stack. The JVM frontend can reuse that arrangement. If bytecode jumps back to PC 0, create a separate Mid prologue that supplies the initial parameter values. The Mid entry must remain free of predecessors. JVM branches are indexed by bytecode offsets, whereas the Wasm translator maintains a stack of structured control constructs. Directly reusing its control stack would impose a structure that arbitrary JVM branches need not possess.

The production algorithm should first compute block entry type states and the complete predecessor relation. The following pseudocode describes an extension beyond the fixture.

```text
decode each instruction and establish its legal targets
build normal edges and exceptional edges
seed method entry with descriptor locals and an empty operand stack
while a queued block has a new entry state
    simulate its typed instructions
    merge each outgoing state into the matching successor
    check declared stack map types at the required entries

create Mid labels with typed operand stack parameters
start SsaBuilder with the method's fixed local types
adopt each nonentry label before creating any incoming edge to it
write the incoming parameter definitions at the entry
for each reachable block in construction order
    start the stack with that label's explicit parameters
    read and write locals through SsaBuilder
    translate computation and calls in bytecode order
    build the outgoing terminator and call edgesOut to record its edges
    seal each destination whose complete incoming edge set now exists
verify SSA and Mid operand types
```

A sealed block is one to which no more predecessor edges will be added. `packages/mid/src/ssa.ts` provides `adopt`, `edgesOut`, `seal` and `resolve` via the shared variable SSA implementation. Incomplete loop parameters can be created before all incoming definitions are available. Sealing resolves the outstanding edges and may remove a trivial parameter. A caller retaining a value across these edits must resolve its current representative. This is why the existing builder should own local-variable SSA repair.

An important mismatch remains. The Mid helper can synthesize a zero for an uninitialized Wasm local. Java bytecode verification must establish that a local has a usable type before a load. Feeding an uninitialized local into the builder would change the method's meaning. For the first fixed-type profile, reject loads without a reaching initialization during the verifier pass. Later bytecode may reuse one physical local slot for unrelated types. Allocate separate SSA variables for distinct compatible live ranges, keeping unusable slots out of the numeric variable table. JVM `long` and `double` consume two local slots and two units of operand-stack capacity, although each represents one value. A typed stack manipulation pass must count widths when processing `dup` variants and assigning `max_stack`. These obligations follow from [JVMS 2.6](https://docs.oracle.com/javase/specs/jvms/se21/html/jvms-2.html#jvms-2.6) and [the verification rules](https://docs.oracle.com/javase/specs/jvms/se21/html/jvms-4.html#jvms-4.10.1).

## 4. Turn a Mid function into a class

### 4.1 Which values belong on the stack?

A Mid operation names its operands. A JVM arithmetic instruction consumes values already present at the top of a stack. The order in which a compiler emits computations therefore determines which values can stay on the stack and which need a local slot. A conservative baseline gives every live definition a dedicated local. This is straightforward to verify, but the compiler inserts a store and one or more loads even when the next instruction consumes a result immediately.

The [ticket emitter](../scripts/02-emit.mjs) traverses a pure expression from its root. It emits the left operand, then the right operand, then the arithmetic instruction. For the independently constructed Mid function `x × x − x`, the generated sequence is as follows.

| PC | Operation | Stack after operation |
|---:|---|---|
| 0 | `iload_0` | `[x]` |
| 1 | `iload_0` | `[x, x]` |
| 2 | `imul` | `[x × x]` |
| 3 | `iload_0` | `[x × x, x]` |
| 4 | `isub` | `[x × x − x]` |
| 5 | `ireturn` | result returned |

This function uses one local and reaches a depth of two. No Java source, original constant pool or input bytecode is available to the emitter. It has only the Mid program and a requested class name.

A join adds one complication. The incoming value in `score` already occupies the bottom of the operand stack. The baseline consumes it with `istore_1` and reloads it with `iload_1`. An alternative is to leave the value there until the multiplication. The test in `firstAndOnlyUse` starts at a return value and follows the first evaluated operand through single-use arithmetic nodes. If this path ends in the single-use parameter, the incoming word is already in position. Every ancestor must be checked, since re-emitting a shared ancestor would consume its children again.

The counterexample is `square(y) = y × y` with `y` supplied as a block argument. The first multiply operand consumes one copy, but the second requires another. The current emitter stores the parameter in slot 1 and reloads it twice. A JVM `dup` would be shorter here. Retaining the local in this case demonstrates that the optimization has a working fallback.

General Mid graphs can include reads, calls, writes and traps. Recursively emitting a shared call could invoke it twice. Moving a trapping operation above a branch could introduce an exception on a path that would never have executed it. The production baseline should preserve operation order, materialize shared definitions in locals and schedule only pure single-use subexpressions whose movement is legal. The existing [Wasm stackifier](../../../../../../packages/backend/src/wasm/stackify.ts) and [local assignment](../../../../../../packages/backend/src/wasm/locals.ts) are concrete starting points. Factor out a shared use and movement analysis once both targets need it. Keep JVM operand order, slot widths and verifier states in the JVM target. Wasm's structured-control reconstruction would impose work that direct JVM jumps do not require.

### 4.2 Conditional branches and edge values

Here is the revised `Imported.score` listing. Both paths supply one integer to PC 20. The first two instructions implement the explicit operands of the signed Mid comparison.

```text
 0  iload_0
 1  iconst_0
 2  if_icmpge 8
 5  goto 14
 8  iload_0
 9  iconst_5
10  iadd
11  goto 20
14  iload_0
15  iconst_3
16  isub
17  goto 20
20  iconst_2
21  imul
22  ireturn
```

The experiment allows one word on a jump and requires the two arms of a conditional to start with empty stacks. A compiler for arbitrary typed block arguments can make every block start with an empty operand stack by writing each incoming argument to an agreed local on its edge. This also accommodates loops and unrelated values that remain live across branches. The one-word optimization can then apply selectively.

These writes have simultaneous assignment semantics. If the successor wants `(v, u)` in the slots that currently hold `(u, v)`, writing `v` to the first slot destroys `u`. A scratch local solves this by saving `u`, writing `v`, and then copying the saved value to the second slot. [The common edge functions](../../../../../../packages/backend/src/common/edges.ts) already provide `incomingEdges`, `splitCriticalEdges`, `edgeCopyPlace` and `sequentialize`. An edge from a block with multiple successors into a block with multiple predecessors needs an intermediate block when its copies belong to that edge alone. The common functions can place and order such copies once the target supplies compatible slot identities and scratch storage.

[Block layout](../../../../../../packages/backend/src/common/layout.ts) can choose a fallthrough path before rendering JVM instructions. Inverting the comparison lets the nonnegative arm follow it immediately, removing the jump at PC 5. The jump at PC 17 already targets the next instruction. A comparison against zero also has a single-operand form. The first version keeps them explicit for easier inspection. Branch patching must use final byte offsets. The [ordinary goto](https://docs.oracle.com/javase/specs/jvms/se21/html/jvms-6.html#jvms-6.5.goto) uses a signed 16-bit displacement from the opcode. For a farther destination, use `goto_w`. An out-of-range conditional needs an inverted short branch over a `goto_w`. Since widening moves later instructions, repeat layout until all displacements fit, then derive frame offsets. A new skip target also needs its verifier state.

### 4.3 Encoding and checking the class

The emitter writes eight constant-pool entries. Two pairs identify the new class and `java/lang/Object`, with one UTF-8 string and one `Class` entry per pair. The remaining four strings are `score`, `(I)I`, `Code` and `StackMapTable`. The class declares a single public static method, no instance constructor and no fields. The Java driver can call it directly. The code array must have positive length less than 65,536 bytes, a [class-file constraint](https://docs.oracle.com/javase/specs/jvms/se21/html/jvms-4.html#jvms-4.7.3) independent of branch displacement limits.

A **stack map frame** describes the verification types of the locals and operands when execution arrives at a particular instruction. The verifier checks transfers against these states. The initial frame follows from the signature and access flags. For `Imported`, every nonentry block has an explicit `full_frame`. The [StackMapTable rules](https://docs.oracle.com/javase/specs/jvms/se21/html/jvms-4.html#jvms-4.7.4) give the first explicit frame its PC as its offset delta. For later entries, subtract the previous PC and one. A previous PC initialized to −1 handles both cases.

| Entry PC | Locals | Operand stack | Encoded delta |
|---:|---|---|---:|
| 8 | `[int]` | `[]` | 8 |
| 14 | `[int]` | `[]` | 5 |
| 20 | `[int]` | `[int]` | 5 |

At PC 20 the map states that an integer has arrived. Both the original store and the optimized multiply sequence begin with this same state. The compiler can change the code after this point without changing the type on entry. A full implementation must propagate verification types over the final instruction graph, including any new blocks added during branch expansion. Tracking only a depth, as in the all-integer fixture, would lose reference types, uninitialized objects and the distinction between category-one and category-two values. Compact map encodings can follow after the full frames verify.


## 5. Reproduce and interpret the measurements

Run the following from the repository root in a tmux session, with the workspace installed and a Java 21 JDK available. The suite runs locally on x64. The recorded base identifies the starting tree used during the experiment. The final line removes only the ticket's own link.

```sh
ticket=ttmp/2026/12/13/CTK-JVM-001--research-jvm-bytecode-as-a-compiler-toolkit-frontend-and-backend
npm run -s gate -- link "$ticket/gate"
npm run -s gate -- test --here --base a4ece2a --suites jvm/roundtrip
npm run -s gate -- unlink 73-jvm.local.ts
```

[The runner](../scripts/03-roundtrip.mjs) writes the source and generated classes into a temporary directory and removes it when finished. It builds the input with `javac`, verifies the Mid graphs, serializes them with `writeMid`, emits fresh class files, inspects each with `javap -v -c`, compiles the Java driver against the new classes and runs `java -Xverify:all`. The program compares Java results with the Mid evaluator. For `Independent` it also uses exact BigInt arithmetic narrowed to 32 bits. For `Shared` it uses `Math.imul`. The gate repeats this process with toolkit checks enabled.

| Class and revision | Class bytes | Method code bytes | Max stack | Local slots | Explicit frames |
|---|---:|---:|---:|---:|---:|
| Input from javac | 204 | 16 | 2 | 1 | 2 |
| Imported, baseline | 182 | 25 | 2 | 2 | 3 |
| Imported, single use on stack | 180 | 23 | 2 | 1 | 3 |
| Independent, `x × x − x` | 141 | 6 | 2 | 1 | 0 |
| Shared, `x × x` across a jump | 148 | 9 | 2 | 2 | 1 |

The measurements come from the [first run](../sources/first-run.txt) and [revised run](../sources/resident-run.txt). The input class includes a constructor. The emitted classes omit it. Class size also depends on name length, constant-pool contents and frame encoding. The two-byte gain between the two versions of `Imported` measures one saved store and one saved load. Comparing the 16-byte input method with the 23-byte output shows the remaining cost of the extra zero operand and two explicit jumps. These data say nothing about execution speed after JVM compilation.

The fifteen inputs exercise sign selection, zero, ordinary values, both signed endpoints and integer boundaries of the two additions or subtractions and the product. For example, at `x = 1,073,741,818` the positive arm produces 1,073,741,823 and doubling gives 2,147,483,646. Increasing `x` by one gives 2,147,483,648 before narrowing, or −2,147,483,648 as a signed 32-bit value. Testing adjacent values distinguishes the expected wrap from saturation. The [final gate result](../sources/resident.txt) covers three generated methods on these inputs in each mode. This sample exercises the specific control-flow and arithmetic decisions under study. It does not establish correctness for every integer or every class file.

### A fault that passed verification

Changing the emitted opcode for subtraction from `0x64` to `0x60` makes the JVM execute addition. Both operations consume two integers and return an integer. The JVM verified and ran the class. At `x = −2,147,483,648`, the Java reference and Mid returned −6 while the faulty class returned 6. The [comparison failed](../sources/fault-excerpt.txt). Restoring `0x64` restored agreement.

This result separates two obligations. Verification establishes that a class satisfies the JVM's structural and typing requirements. A differential test establishes agreement with an independent execution for the cases it actually checks. Both belong in a target gate. A compiler that changes block order or frame compression can satisfy both without reproducing javac's byte sequence.

## 6. Translate semantics operation by operation

Signed integer arithmetic is a useful starting point because many primitive operations already have the needed interpretation in [Mid's numeric table](../../../../../../packages/mid/src/numeric.ts). The applicable JVM rules are the [instruction definitions](https://docs.oracle.com/javase/specs/jvms/se21/html/jvms-6.html#jvms-6.5). For each lowering, compare the result on ordinary inputs, overflow behavior, failure behavior and observable effects.

| JVM operation | Mid representation or required work |
|---|---|
| `iadd`, `isub`, `imul` | Use wrapping `i32` operations. Do not attach facts promising that signed overflow is impossible. |
| `if_icmpge` | Use `i32.ge_s` and a branch. In the opposite direction, a comparison used as data needs an actual zero or one. |
| `ishl`, `ishr`, `iushr` | The low five bits of the shift count govern the result. Use `shl`, `shr_s` and `shr_u` respectively. For long shifts the JVM takes an integer count, so adapt its width when necessary. |
| `i2b`, `i2s`, `i2c` | Narrow, then sign-extend byte and short or zero-extend char. Local integer slots alone do not express these conversions. |
| `fcmpl`, `fcmpg` | Preserve the chosen result for unordered comparisons. Test NaNs and signed zero before simplifying comparisons. |
| `f2i`, `d2i` | Account for zero on NaN and saturation at the signed limits. A trapping truncation changes behavior. |

### An observed mismatch in both directions

The runner executes Java division with the minimum signed integer and −1. It independently evaluates `i32.div_s` in Mid on the same pair. The JVM returns the minimum integer. Mid's `divS32` traps with `integer overflow`. Both behaviors are intentional. The [JVM idiv definition](https://docs.oracle.com/javase/specs/jvms/se21/html/jvms-6.html#jvms-6.5.idiv) also specifies an `ArithmeticException` for a divisor of zero.

A JVM frontend with exception handling can use this control flow.

```text
if b == 0                         transfer to ArithmeticException path
if a == INT_MIN and b == -1       jump result(INT_MIN)
otherwise                         jump result(i32.div_s(a, b))
result(q)                         continue with q
```

Computing the division eagerly and selecting between its result and the special case still traps on the overflow pair. The excluded path must avoid executing that operation. Conversely, when compiling a Mid division to JVM bytecode, check both the zero divisor and overflow before `idiv` and invoke the target's Mid trap convention. A Java handler for an application exception must not accidentally convert a Mid trap into a normal return. Postpone division until both exceptional outcomes have an explicit contract, or support cases whose operands prove those outcomes unreachable.


## 7. What changes when the method interacts with a runtime?

### 7.1 Method identity, resolution and initialization

A JVM symbolic method reference contains an owner, method name and descriptor. For a first example, let `A.score(I)I` compute `B.twice(x + 1)`. In the closed set containing `A` and `B`, first declare both signatures in `mid.program()`. Resolve the call to the index of `B.twice`. The frontend can now build either body first, even if two bodies call one another. A simple backend for the same graph can place both static methods in a single generated class with distinct names. Use a constant-pool `Methodref` and `invokestatic` to call the helper. Declared exports determine the names and descriptors visible to Java callers. Private helper names may change.

This approach works when both methods belong to the stated profile, including the absence of initializer effects and the validity of access to each callee. For general classes, a symbolic owner is only part of the identity. The [JVM loading rules](https://docs.oracle.com/javase/specs/jvms/se21/html/jvms-5.html#jvms-5.3) distinguish classes defined by different loaders. [Resolution](https://docs.oracle.com/javase/specs/jvms/se21/html/jvms-5.html#jvms-5.4.3) considers the hierarchy and access rules. A virtual call also selects an implementation based on its receiver. Mapping a method name alone to a global integer loses both overloads and dispatch behavior. A static call can trigger [class initialization](https://docs.oracle.com/javase/specs/jvms/se21/html/jvms-5.html#jvms-5.5), including observable writes or failure in `<clinit>`. A general importer must preserve these effects and their timing, even if optimization later inlines the callee.

### 7.2 Object identity and garbage collection

The JVM distinguishes a reference to an object from a numeric address. The type state after `new` records an uninitialized value associated with its allocation site. A constructor call via `invokespecial <init>` changes the verification state of its aliases. These [verification rules](https://docs.oracle.com/javase/specs/jvms/se21/html/jvms-4.html#jvms-4.10.1) apply even when the backend uses only a few instructions to create an object.

A Mid `ptr` is a 32-bit linear-memory address, as defined in [ir.ts](../../../../../../packages/mid/src/ir.ts). It can participate in address arithmetic. Mid also has `funcref` and `externref`. These types alone cannot describe JVM allocation-site identity, a class hierarchy or initialization state. The simpler design for object support is to preserve those distinctions in a JVM-specific typed operation set until choosing the destination runtime. Carry the class and method descriptors through construction and verification. Use the existing Mid operations for numeric computations whose semantics agree. A new cross-language managed-reference type would need another frontend with the same requirements to justify a shared representation.

On the JVM target, keep genuine managed references in reference-typed stack entries, locals and fields. The JVM owns their lifetime. For a JVM frontend producing native code, choose a runtime that implements object headers, type tests, virtual dispatch, allocation and an explicit policy for references across calls that may collect. A handle table can provide stable identities at the cost of an extra lookup. Direct movable references require roots to be visible and updated after collection. Mid's [keepGcRoots](../../../../../../packages/mid/src/opt/gcroots.ts) already supports a precise root stack for a cooperating runtime, with a [moving-collection test](../../../../../../packages/mid/test/gcroots-precise.test.ts). That pass can support such a runtime after its root representation and collecting calls are specified. It supplies neither class loading nor a Java heap.

A separate question concerns existing CTK programs that use linear memory. The JVM target can represent a bounded byte-addressed memory with a `byte[]` and explicit helpers for little-endian loads and stores, unsigned addresses, checked ranges and the program's trap convention. A single array also has a signed integer indexing limit. Full 32-bit addressability would require segmentation or another storage implementation. A program with its own collector remains responsible for that heap even if the JVM manages the outer array. The integer experiment requires no support library beyond the JVM's ordinary classes.

### 7.3 Exceptions change the graph

Suppose a method has a local `a`, evaluates `a / b` inside a protected region, then assigns its result back to `a`. At a zero divisor, a handler reading `a` must observe the old value. An exceptional edge placed after the store would read the wrong one. The frontend must identify possibly throwing operations, separate the normal continuation from the exceptional one, and supply the locals appropriate to each transfer.

JVM [exception handling](https://docs.oracle.com/javase/specs/jvms/se21/html/jvms-2.html#jvms-2.10) consults ordered table entries covering the throwing PC in a half-open interval. The first applicable handler receives a fresh operand stack containing only the thrown object. A zero `catch_type` in a [Code exception table](https://docs.oracle.com/javase/specs/jvms/se21/html/jvms-4.html#jvms-4.7.3) matches every exception. If none qualifies, the caller may have a matching handler. Verification must account for protected ranges and handler frames even when some instructions are known safe at execution time.

Mid's `exn.new`, `exn.raise`, `exn.pending` and `exn.match` support an existing exception protocol. The current `exn.match` compares tag identity. Java catch clauses depend on subtype compatibility and ordered matching. Importing a Java exception therefore requires a managed exception object and type tests or a runtime operation for handler selection. In the other direction a JVM backend for Mid exceptions can encode a dedicated throwable carrying a tag and payload and dispatch on that tag in a handler. Keep traps distinct. Attempting to model every application exception with a single catch-all around an entire method would lose both the protected PC ranges and the values of locals at the transfer.

## 8. Implementation order and ownership

### A small public surface

The proposed API takes class bytes and an explicit method selection for import. Emission accepts a Mid program plus its public class and method mapping. The two operations are independent. In particular, the backend must accept a program produced by another CTK frontend. The following code documents the proposed shape. Only the ticket scripts currently implement a restricted version of the operations.

```ts
const program = importJvm({
  classes: [inputBytes],
  exports: [{ owner: "Input", name: "score", descriptor: "(I)I", as: "score" }],
});

const bytes = emitJvm(program, {
  className: "demo/Scoring",
  methods: [{ export: "score", name: "score", descriptor: "(I)I" }],
});
```

Validate the descriptor against the selected function at the boundary. The same list supplies the names used for linking and for inspection. Avoid a second mutable builder for the function body. A caller constructing a program directly has `mid.program()` already. For users experimenting with optimization order, compose named stages in `tk.graph` and passes in `tk.pipeline` from [the toolkit entry point](../../../../../../packages/toolkit/src/index.ts). Stage descriptions should expose the method, descriptor, input PC, output range, local types and stack state. That information also supports a workbench view without adding runtime dependencies to the toolkit.

### Milestone A. Share the class-file model and build a scalar backend

Add a private `packages/jvm-classfile` workspace with a typed descriptor model, constant-pool references, bounded binary reader and writer, decoded instructions, code labels and stack map encoding. The importer needs a decoder and the backend needs an encoder. Both need the same descriptor grammar, opcode widths and types. This is a concrete reason to share the class-file model from the beginning. Use `Uint8Array` and explicit big-endian operations to keep the reusable model independent of Node. The scripts' `Buffer` helpers are convenient for the local experiment.

An alternative is a Java helper using the [JDK 24 Class-File API](https://docs.oracle.com/en/java/javase/24/docs/api/java.base/java/lang/classfile/package-summary.html) and its [stack map generation options](https://docs.oracle.com/en/java/javase/24/docs/api/java.base/java/lang/classfile/ClassFile.StackMapsOption.html). That would reduce encoding work but require a newer JDK and a separate Java process for ordinary compilation. The measured host runs Java 21, and the workbench can use an in-process TypeScript codec. Retain the JDK as a verifier and an independent inspection tool. The JDK 24 API was reviewed in documentation only.

Add `packages/backend/src/jvm/index.ts` and expose `@go-go-golems/ctk-backend/jvm` following the existing [Wasm and RV32 subpaths](../../../../../../packages/backend/package.json). Start with the agreement on static integer exports, constants, expression order, joins, locals and returns. Accept any verified Mid graph in that operation profile, including a graph hand-built without JVM input. The first acceptance case is an independent Mid method called by ordinary Java after verification. Add loop-carried swaps and long branch displacements to exercise the cases missing from the fixture.

### Milestone B. Import integer methods with verified control flow

Create `apps/jvm` with a symbolic method table, class and method selection, type-state worklist, and translation using `MidControl` and `SsaBuilder`. Reuse the class-file model from A. Exercise methods from javac and hand-constructed bytecode for branches, switches, a loop with an empty stack and changing locals, a nonempty stack join, and a cross-class static call. Compare the original JVM with Mid evaluation, optimized Mid and regenerated JVM execution. Add one existing CTK native backend to show the JVM input can leave the JVM. Keep direct calls and loops in the same milestone because both depend on knowing declarations and entries before translating a body.

Before accepting arbitrary files, validate every read and attribute span, constant-pool reference kind, branch destination, instruction boundary, stack effect, descriptor and required verifier frame. Bound work and memory by checked code and table sizes plus an explicit host request budget. Validate lengths before allocating. Keep execution of user-supplied classes out of the inspection path. Loading unknown Java into a process with access to the host is a separate execution decision. The ticket reader and runner operate exclusively on controlled fixtures.

### Milestone C. Make the experiment a reusable compiler comparison

Add an opt-in JVM runner under `packages/run`. Keep filesystem and JDK process management there. Add a gate tool fingerprint for the JDK so different Java installations cannot silently share cached results. Promote the ticket's differential comparison to a suite using the workspace dependencies of the actual compiler. Gate behavior, verification and agreement after optimization. Report method size, maximum stack and local use separately. Retain the arithmetic mutation as a diagnostic check on the test design.

Expose the class listing, verified stack states, Mid graph before and after passes and emitted bytecode in `apps/workbench`. Start with the existing [backend selection surface](../../../../../../apps/workbench/src/backends.ts) and display `writeMid` artifacts keyed by method and source PC. A useful first interaction selects input PC 13 and shows its two incoming values, the resulting Mid block parameter and the final frame at PC 20. Record provenance through each transformation, since compiler-generated instructions and merged operations need not correspond one-to-one with source PCs. This is independently useful before the workbench can execute a JVM class.

### Milestone D. Choose a runtime with an executable test

Extend integer arithmetic with the guarded division case, then implement the exception path that returns the old value of a local after a divide by zero. Require the same test to pass with and without inlining. Use it to settle how an exception crosses a method boundary and which parts of that ABI belong in Mid. For object support, introduce a field read through a base-class reference, a virtual call and an allocation that may collect. Verify object identity and dispatch across that allocation. These cases should determine the needed managed operations and runtime interfaces before expanding the class library.

### Later

- **Java source** requires a Java language frontend. Class files already allow javac and other JVM language compilers to supply input.
- **JAR selection and multi-release archives** require an archive reader and a target-release policy beyond the class byte API.
- **Dynamic loading, method handles and `invokedynamic`** need loader identity, bootstrap execution and linkage caching.
- **Threads, monitors and volatile fields** need a memory-model and synchronization implementation for non-JVM targets.
- **Full class library and native methods** need explicit runtime bindings and a portability policy for each host.
- **Compact frames and advanced stack scheduling** need a broader corpus to justify the added complexity.

A Java-produced method can express a nonempty stack join as an ordinary Mid block parameter, and a freshly built Mid function can become a Java-callable class. The experiment also identifies where direct substitution fails. Division already needs distinct control flow, and object or exception behavior will require runtime decisions beyond instruction encoding.
