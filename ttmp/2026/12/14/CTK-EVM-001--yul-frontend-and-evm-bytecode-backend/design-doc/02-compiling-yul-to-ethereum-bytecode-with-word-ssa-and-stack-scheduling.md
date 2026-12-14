---
Title: Compiling Yul to Ethereum bytecode with word SSA and stack scheduling
Ticket: CTK-EVM-001
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/evm/src/index.ts
      Note: Public stage graph and optimization plans
    - Path: repo://apps/evm/src/ir.ts
      Note: Typed opcode fragment and SSA
    - Path: repo://apps/evm/src/layout.ts
      Note: Symbolic byte layout
    - Path: repo://apps/evm/src/stack.ts
      Note: Stack scheduling and call frames
    - Path: repo://ttmp/2026/12/14/CTK-EVM-001--yul-frontend-and-evm-bytecode-backend/scripts/05-compare.mjs
      Note: Five-plan qualification harness
    - Path: repo://ttmp/2026/12/14/CTK-EVM-001--yul-frontend-and-evm-bytecode-backend/scripts/09-upstream.mjs
      Note: Upstream qualification
    - Path: repo://ttmp/2026/12/14/CTK-EVM-001--yul-frontend-and-evm-bytecode-backend/sources/upstream-results.txt
      Note: Reviewed per-file decisions
ExternalSources: []
Summary: How a strict Yul program becomes conventional Cancun bytecode, with word SSA, verified stack transitions, measured pass alternatives, and two independent test corpora.
LastUpdated: 2026-12-14T15:19:23.952726893-05:00
WhatFor: Implement and verify an independent compiler for Ethereum contracts.
WhenToUse: When changing Yul semantics, optimization or EVM code generation.
---

# Compiling Yul to Ethereum bytecode with word SSA and stack scheduling

The expression `not(3)` in Yul, a structured language for writing low-level programs, has a 256-bit result. A compiler can emit `PUSH1 03` followed by `NOT`, which occupies three bytes. It can also evaluate the expression during compilation and emit the result as a single `PUSH32`. That takes 33 bytes. In the complete example below, constant folding saved three units of execution gas and added thirty bytes to the program. Both programs returned the same word.

This observation explains a design choice in Compiler Toolkit. A compiler needs a representation on which it can prove that a calculation is constant. It also needs a way to choose an implementation of that constant for a particular machine. The representation and the choice have different inputs. Separating them lets us measure each decision and replace one without changing the language.

Gas is the EVM's unit of execution cost. The measurements below come from isolated calls on a local machine. No cryptocurrency or live network is involved.

The project in `apps/evm` compiles strict Yul to conventional Ethereum Virtual Machine bytecode with the Cancun instruction set. It uses the toolkit's graph, operation definitions, single static assignment construction, verification, liveness, and optimization plans. It supplies its own word arithmetic, function convention, stack scheduling and object layout. The compiler runs in TypeScript. Solidity's compiler and Go Ethereum are external tools in the test process. A user can compile and inspect a program without either tool installed.

## 1. Follow one call from source to bytes

An EVM invocation receives a byte array called calldata. A program can load a 32-byte word at a chosen offset, compute another word and place it in linear memory. The return instruction identifies an interval of that memory as the output. For this first program we deliberately choose a simple input convention. Byte zero starts a single unsigned, big-endian integer. A caller that uses a Solidity function selector would need a different convention.

```text
{
    mstore(0, add(calldataload(0), 2))
    return(0, 32)
}
```

Supply 31 zero bytes and a final byte `28` in hexadecimal. The integer is 40. The result should contain 31 zero bytes and a final byte `2a`, the encoding of 42. An empty input yields 2 because the load substitutes zeros beyond the input. This program has no function dispatcher, length check, or persistent state. A function selector is the four-byte identifier used by the usual Solidity calling convention to choose a function. Section 9 follows a program that uses one.

The complete emission in the recorded run was `60025f35015f5260205ff3`. The following trace shows every instruction. Offsets are hexadecimal, stack entries are decimal and the rightmost stack entry is the top. The machine advances over the immediate data of a push instruction as well as its opcode.

| Offset | Bytes | Instruction | Stack after the instruction | Other state |
| --- | --- | --- | --- | --- |
| 00 | 60 02 | PUSH1 2 | [2] | |
| 02 | 5f | PUSH0 | [2, 0] | |
| 03 | 35 | CALLDATALOAD | [2, 40] | Reads the input at offset zero |
| 04 | 01 | ADD | [42] | |
| 05 | 5f | PUSH0 | [42, 0] | |
| 06 | 52 | MSTORE | [] | Memory bytes 0 through 31 now encode 42 |
| 07 | 60 20 | PUSH1 32 | [32] | |
| 09 | 5f | PUSH0 | [32, 0] | |
| 0a | f3 | RETURN | [] | The invocation ends with those 32 bytes |

Two details are useful when reading a larger listing. The second source argument of `add` appears first in the program. This puts the first argument on top at the point of execution. The offset of `MSTORE` also appears on top of the value it will store. Addition would hide an exchange of its two operands. Subtraction and memory writes would expose it.

Both built-in plans emitted this eleven-byte body, and Geth measured 24 gas in the local call. These numbers describe this example. A valid compiler can emit a different sequence. The executable check consumes the result as a word and checks its value.

### Run and inspect the example

Use a checkout with Node 22.18 or newer and the root npm workspaces installed. The application resolves the toolkit through the `ctk-source` export condition. All file paths here start at the compiler-toolkit root unless a path is identified as a ticket artifact.

```sh
printf '%s\n' '{ mstore(0, add(calldataload(0), 2)) return(0, 32) }' |
  node --conditions=ctk-source apps/evm/src/cli.ts --listing -
```

Omit `--listing` to obtain hex. Pass `--baseline` to bypass optional optimizations. Supply a filename in place of `-` to compile a source file. The CLI reads text, selects a plan, asks the graph for a single result and prints it. The compiler itself contains no subprocess calls to a reference compiler. The CLI in `apps/evm/src/cli.ts` is also distinct from the Go Ethereum command named `evm`. In the experiments the latter executes bytes.

### Establish the supported domain

The frontend accepts self-contained, untyped strict Yul blocks and named objects, nested objects and literal data. Variables hold one 256-bit word. Functions can have multiple parameters and multiple named results. They have lexical visibility but cannot capture variables. Structured statements include nested blocks, conditionals, switches and loops with distinct initialization, condition, update and body. The compiler supports calldata, memory, storage, transient storage, environment reads, hashes, event logs, calls, contract creation and terminating instructions through its Cancun catalogue.

A source-level contract written in Solidity must first be translated to Yul. This distinction matters even when the input is the exact text produced by `solc`. An object that asks the linker to resolve a library symbol or patch an immutable needs information outside the ordinary word and data model. Those operations and arbitrary `verbatim` bytecode are outside this implementation. The practical domain is also constrained by the stack layouts the scheduler can realize and the size the assembler can address. Sections below give the specific bounds and their consequences.

## 2. The three different graphs in a compiler

A compiler stage computes an artifact from other artifacts. A control-flow block transfers execution to a successor. A value supplies an argument to another value. All three relationships can be represented as directed edges. They answer different questions. Confusing them can lead to invalidation bugs during compilation or to incorrect code during execution.

The **compiler graph** records which artifacts must be recomputed after an edit. Its inputs are source text and an optimization plan. Reading the bytecode runs the necessary stages. The term IR means intermediate representation, the data a compiler uses between the source text and its final output. A request for a listing can use the same already assembled image. A client interested only in a syntax error need not run code generation.

```mermaid
flowchart TD
    S["source · Yul text"] --> P["syntax · tokens and tree"]
    P --> C["checked · declarations and references"]
    C --> I["ir · one SSA module per object"]
    I --> O["optimized · verified clone"]
    T["plan · ordered pass occurrences"] --> O
    O --> K["stack · symbolic instructions"]
    K --> L["layout · byte image and symbols"]
    L --> B["bytecode · Uint8Array"]
    L --> A["listing · annotated offsets"]
```

The **control-flow graph** belongs to one function in one object. Its edges say where execution can continue. A loop creates a cycle in this graph. The compiler graph above remains acyclic. Nothing requires the compiler to repeat its own parsing stage each time the source program goes around a loop.

The **value dependencies** within that function describe computations. In the running example the load produces an operand of the add, which produces the value supplied to the store. An effect such as the store has a place in the block's instruction order even when no expression consumes a result from it. Pure value dependencies alone would omit that fact.

| Representation | Question answered | Where to inspect it |
| --- | --- | --- |
| Stage graph | What has to run to answer this query? | `apps/evm/src/index.ts`, `g.stages()` and `g.runs(name)` |
| Object tree | Which code owns a data reference? | `apps/evm/src/check.ts`, `ObjectTree<T>` |
| Control flow | Which paths can reach this block? | `apps/evm/src/ir.ts`, block predecessors and terminators |
| Single static assignment (SSA) values | Where was each operand defined? | `g.get('ir').code.fn('main').values()` |
| Symbolic instructions | Which word will occupy the top slot at this transfer? | `apps/evm/src/stack.ts`, `g.get('stack')` |
| Byte image | Which bytes implement this label or data symbol? | `apps/evm/src/layout.ts`, `g.get('layout')` |

### Use the public objects

The app exports `evm` from `apps/evm/src/index.ts`. The following example belongs in a TypeScript file at the repository root. It reads a stage with a literal name to preserve its precise inferred type. The application is a private workspace. The example imports its entry point from the checkout.

```ts
import { evm } from './apps/evm/src/index.ts'

const program = '{ mstore(0, add(calldataload(0), 2)) return(0, 32) }'
const g = evm.compiler(program, evm.baseline)
const main = g.get('ir').code.fn('main')
const additions = main.values('evm.add')
const first: Uint8Array = g.get('bytecode')
const listing: string = g.get('listing')

const selected = evm.standard.derive('without-fold')
  .use(p => p.steps().get('fold').disable())
  .seal()

g.set('plan', selected)
const second: Uint8Array = g.get('bytecode')
const descriptions = g.stages().filter(s => !!s.label).describe()
```

The two predefined plans are sealed. An edit belongs to a derived plan. An occurrence called `fold` is a place in that plan, so the client can remove the effect of that occurrence without editing the shared implementation of constant folding. A second use of the same pass in a different position would have its own identity.

The compiler creates an input node for the plan and reads it only at `optimized`. It clones the original module before applying the chosen plan and verifies the result. A client holding the original module can compare the two versions. In the test harness, a reference-identity assertion checked that the original module tree survived plan changes.

The recorded two-plan walk requested both final artifacts in each iteration. It measured the following execution counts with `g.runs`.

| Stages | Executions per stage |
| --- | ---: |
| source, syntax, checked, ir | 1 |
| optimized, stack, layout | 2 |
| bytecode, listing | 2 |

Reusing the frontend makes the pass experiment less expensive and gives it a stable input. It does not imply that the two output images share a mutable array. A client that edits a derived plan after installing it must set the input again to tell the graph that a dependency has changed.

### Why this compiler can bypass Mid

The project already has a well-developed intermediate representation called Mid. A representation is useful when the operations it defines, its invariants, and the assumptions of its transformations fit the language and target. Consider unsigned division with a zero divisor, a 512-bit intermediate in modular multiplication, object-relative data offsets, and a call that returns a tuple. A path through another representation would have to preserve the semantics of each of these operations. It would still require scheduling for an operand stack.

The simplest alternative for the initial add example is to emit instructions directly during parsing. That becomes much harder to reason about when a variable is assigned along several paths or a value must survive a function call. The compiler instead uses the shared toolkit's blocks, values and analyses with a Yul-specific vocabulary. The new target requires no change to Mid. The decision is local to this compiler. A language with existing Mid lowering can continue to use it.

This separation also avoids a second optimizer framework. An operation declaration supplies an evaluator when evaluation is safe. The existing folding pass can use that evaluator. A shared liveness analysis identifies values that must cross an edge. The local scheduler decides how an EVM block receives them. These are the boundaries at which the toolkit contributes most of the reusable machinery.

## 3. From tokens to binding identities

An expression such as `add(x, 1)` is meaningful only after the compiler knows which declaration introduced `x`, whether `add` is callable and whether its result count fits the surrounding expression. A compiler that defers these questions until stack scheduling would have to explain an invalid source program in terms of missing machine operands. The frontend resolves them while tokens still identify the exact source locations.

### Parse text without losing the unit of a literal

The lexer in `apps/evm/src/parse.ts` advances through the source with a position and line counter. A token carries its text and a one-based location. A byte-string token also carries its decoded bytes. The parser builds a tree using a small set of expression forms. A literal contributes a value, a read names a variable, and a call supplies a callee and a list of expressions. A statement can additionally introduce bindings, transfer control or declare a function.

Strings have two uses that require different treatment. In a word expression, `"A"` contributes byte `41` at the high end of a 32-byte word. As a data item, it contributes exactly one byte to the object. A quoted object name is an identifier for a section of the image. Treating all three uses as ordinary numbers would erase the length or the leading zeroes.

| Yul expression or declaration | Representation at the next boundary |
| --- | --- |
| `0x41` | The unsigned integer 65 |
| `"A"` used in a word expression | 65 shifted left by 248 bits |
| `hex"0041"` used in a word expression | Two bytes followed by 30 zero bytes |
| `data "tag" hex"0041"` | A named two-byte span containing zero and 65 |
| `dataoffset("tag")` | A symbolic request for the span's starting byte |

The parser validates numeric spelling, the number of significant digits and the final word range before converting a source value into the IR. The maximum unsigned value is 2²⁵⁶ − 1. Its hexadecimal representation has 64 digits, and its decimal representation has 78. The decimal length test is necessary but insufficient. Some 78-digit integers exceed the largest word. A final exact comparison handles that case.

The host parser counts nested blocks, object structure and nonempty argument lists. The implementation tests the boundary at 256 levels and rejects the next descent with a source location. It separately bounds operand and binding lists by the machine's 1,024 slots. The nesting bound protects the recursive host implementation. It is an implementation limit, independent of the machine's dynamic stack height. The distinction matters to a client deciding how to split generated source.

### Resolve declarations in two passes over a block

A function can be called before its definition appears in the block. A local variable becomes usable at a particular program point. The checker first collects the block's function declarations and then walks its statements in source order. A function declaration gets a key derived from its name and location. A variable gets a numeric identifier and an owning function. The checker associates uses with those identities.

```text
checkBlock(statements, inheritedBindings, context)
    scope = copy(inheritedBindings)
    for each declaration of a function in statements
        enter its signature and identity in scope

    for each statement in statements
        if it declares a variable
            check the initializer against the number of targets
            allocate identities for the targets
            enter those identities in scope
        if it assigns values
            check all right-hand results before binding any target
            resolve all targets and check for repeated identities
        if it declares a function
            create a scope containing its parameters and named results
            check the body with this function as its owner
        if it contains a nested block
            check the block with the appropriate inherited scope
```

A name can occur in two disjoint sibling blocks. Each declaration receives its own identity. A function may refer to a function visible in an enclosing block, but a variable read whose owner differs from the current function would require a captured environment. The checker rejects that read. This is a scope rule, independent of the eventual calling convention.

Result cardinality is also a static property. In `let q, r := split(n)` the call must provide two results. A nested call used as an argument must provide one. A standalone expression statement must provide zero. An expression whose result is deliberately discarded can use `pop`. Checking these contracts avoids silently discarding an extra stack word that a caller expected to consume later.

A loop's initialization block establishes the bindings visible to the condition, body and update block. A declaration immediately in that initializer has different rules from one in the body of a nested loop. One upstream test caught an overly broad context flag that applied the outer rule to an inner construct. The regression test now records the specific nesting that caused the problem.

### Read the checked artifact

`ObjectTree<T>` preserves the hierarchy of code and data through successive representations. In a checked tree, the code component is a collection of facts about the parsed body. A field name refers to an actual member in `apps/evm/src/check.ts`.

| Field | Key | Fact recorded |
| --- | --- | --- |
| `functions` | Internal function key | Declaration, parameter tokens, result tokens and body |
| `calls` | Call token | Resolved user function identity |
| `variables` | Declaration or use token | Numeric variable identity |
| `words` | Literal or recognized special operation token | Exact BigInt value |
| `references` | Offset or size request token | Validated object-relative path |

Using token identity makes it possible to preserve one source tree and refer to it from several analyses. The lowerer can ask which variable an occurrence denotes without performing another lexical search. The checker can validate that a named section exists without deciding where the assembler will place it.

## 4. Define the word semantics once

Every EVM stack word is a sequence of 256 bits. A signed comparison and an unsigned comparison interpret the same bits differently. The implementation stores the canonical unsigned value using JavaScript `bigint`. It converts to a signed two's-complement interpretation only for operations that require it. A JavaScript `number` would lose integer precision on many valid inputs. Ordinary JavaScript numeric bitwise operators would also select a much narrower width.

The conversion functions correspond to reduction modulo 2²⁵⁶ and reinterpretation of the sign bit. Write `U(x)` for `BigInt.asUintN(256, x)` and `S(x)` for `BigInt.asIntN(256, x)`. Then unsigned addition is `U(x + y)`. Signed division for a nonzero divisor is `U(S(x) / S(y))` with truncation toward zero. When the divisor is zero, the EVM result is zero. A host division by zero must never be reached by the evaluator.

### Determine where truncation belongs

Let `M = 2²⁵⁶ − 1`. In the operation `addmod(M, 1, 3)` the intermediate sum is 2²⁵⁶. The result is one because 2²⁵⁶ has remainder one modulo three. If the compiler canonicalizes the sum to a word before reducing by three, it gets zero. This error would survive any test suite that never crosses a word boundary.

Multiplication has the same problem with a wider intermediate. A product of two 256-bit integers can require 512 bits. `mulmod(M, 2, 7)` evaluates to two. Multiplication truncated to a word followed by reduction modulo seven gives zero. The correct implementation retains the intermediate as a BigInt until reduction by the specified modulus. The tests include both a literal version and a version with values loaded from calldata.

| Operation | Boundary worth checking | Reason |
| --- | --- | --- |
| `sdiv` | Most negative signed value divided by −1 | The mathematical quotient needs canonicalization back to a word |
| `smod` | Negative dividend | The remainder follows the sign of the dividend |
| `byte` | Index 0, 31 and 32 | Byte numbering begins at the most significant byte and ends at 31 |
| `signextend` | Byte containing `80` and an index at the word boundary | The selected byte supplies the sign bit |
| `shl` and `shr` | Shift by 255, 256 or more | Logical shifts by at least the word width yield zero |
| `sar` | Same shifts with the high bit set | Arithmetic right shift propagates the sign |
| `exp` | Exponents near the largest word | Repeated squaring with reduction at each step keeps intermediate sizes bounded |

The implementation handles large shift amounts before issuing a host shift. This avoids constructing a huge intermediate integer in order to discard it. For exponentiation, each iteration processes one bit of the exponent. A word-sized exponent requires at most 256 iterations even when its numerical value is enormous.

### Use a catalogue to construct a dialect

`apps/evm/src/builtins.ts` contains the operation definitions. Each entry specifies the opcode, input count, output count, termination property where relevant, and an evaluator where the result is a pure calculation on words. The source checker uses the arities. The stack scheduler uses the opcodes. The IR definition in `apps/evm/src/ir.ts` turns the entries into a typed `Cancun` fragment. Keeping those consumers on the same definitions removes several ways a declaration and an emitter could disagree.

The prefix `evm.` separates source operations from existing builder methods. In particular, a method representing the environment opcode `ORIGIN` must coexist with toolkit operations that record the origin of a value. The operation name in an IR dump is `evm.origin`. The spelling in source remains `origin()`.

The following is the construction pattern with the documentation calls and type parameters abbreviated. The installed fragment supplies its signatures through `OpcodeDefs`. The toolkit's operation handles make a description available to an inspector without invoking the compiler.

```ts
for (const [name, op] of builtins) {
  const kind = 'evm.' + name
  const evaluate = op.evaluate
  dialect.op(kind, {
    args: op.args,
    result: !!op.results,
    terminator: op.halt,
    effect: evaluate ? undefined : 'evm',
    eval: evaluate && (args => evaluate(...args))
  })
  dialect.ops().get(kind).doc({
    summary: name + ' consumes ' + op.args + ' words'
  })
}
```

Pure evaluation and effects are deliberately tied together here. A pure operation that depends only on constant inputs can be folded. A load, call, log or store has no such evaluator. The conservative effect marker prevents the generic dead-code pass from deleting it solely because no other value uses the result. This is also why the catalogue must be reviewed when adding a new builtin.

### A load can be observable even if its result is dead

Consider a call that discards a memory load but subsequently asks for the size of active memory.

```text
{
    pop(mload(64))
    mstore(0, msize())
    return(0, 32)
}
```

The load covers bytes 64 through 95. The active memory now has room for three 32-byte words. The program reads that size before performing the store and returns 96. Removing the load would change the observation. The fixture called `dead-load` checks this example in Geth. A general rule that removes every unused read would be incorrect.

A more precise effect model could distinguish memory growth, memory contents, persistent storage, transient storage, return data and environmental state. The current representation deliberately retains potentially observable operations. Introducing more distinctions is useful when a transformation can state exactly which ones it needs to commute or remove.

## 5. Lower variables, loops and calls into word SSA

Single static assignment, usually abbreviated SSA, assigns each computed value a unique definition. A variable may change in the source. A use of that variable in the lowered program names the particular value visible at that point. At a join with different incoming values the destination block receives a parameter, and each incoming edge supplies its own argument.

The word graph for the first example was printed by the same module used to emit the eleven bytes. The notation `%n` identifies one definition. The operands on the right refer to previous definitions, in the semantic order of the operation.

```text
fn main() {
  entry:
    %0 = const 2
    %1 = const 0
    %2 = evm.calldataload %1
    %3 = evm.add %2, %0
    %4 = const 0
    evm.mstore %4, %3
    %5 = const 32
    %6 = const 0
    evm.return %6, %5
}
```

The first definition is the second argument to addition. The add instruction still names the load first. These two facts describe different orders. One is evaluation order, which can affect storage. The other is the argument order used by the arithmetic operation. The [Yul reference](https://docs.soliditylang.org/en/latest/yul.html) states that arguments are placed on the stack “from right to left”. The lowerer walks the argument expressions in decreasing index order and assigns each result to its original index.

A test makes both orders observable at once.

```text
{
    function mark(a) -> r {
        sstore(0, add(mul(sload(0), 10), a))
        r := a
    }
    mstore(0, sub(mark(3), mark(1)))
    return(0, 32)
}
```

Starting with zero in slot zero, evaluating `mark(1)` stores one. Evaluating `mark(3)` next stores thirteen. The subtraction still computes three minus one and returns two. Storage 31 would identify the wrong evaluation order. Returning the word encoding −2 would identify the wrong order of subtraction. A test that inspects just one of these outcomes would leave the other defect undetected.

### Close a loop only after its incoming edges exist

The toolkit's `tk.std.ssaBuilder` reads and writes variable identities for a particular block. A newly created loop header is special because the update block will later branch back to it. A read in the header cannot yet know every incoming definition. Sealing a block tells the builder that its set of predecessors is complete.

```mermaid
flowchart TD
    A["initialization · i = 0, sum = 0"] --> H["header receives i and sum"]
    H -->|"i less than n"| B["body"]
    H -->|"condition false"| X["exit receives sum"]
    B -->|"continue"| P["update receives i and current sum"]
    B -->|"ordinary case"| R["next = sum + i"]
    R --> P
    P -->|"i + 1, next sum"| H
    B -->|"break"| X
```

A continue reaches the update block. A break goes directly to the exit. A leave returns the function's named results. The lowerer does not append a second jump after a terminating statement. The loop header is sealed only after the update has had an opportunity to add its edge. Sections of the source that terminate on all paths do not acquire an accidental continuation.

```text
lowerFor(loop)
    lower the initializer
    create head, body, post and exit blocks
    jump from the initializer to head
    enter head without sealing it
    branch on the condition to body or exit
    seal body and lower it with continue = post and break = exit
    send ordinary fallthrough to post
    seal post and lower the update statements
    send update fallthrough to head
    seal head
    seal and enter exit
```

The same reasoning applies to a switch. Its selector is computed once, each case has its own entry block, and a missing default still needs a path around the body. A join must have exactly the predecessors that actually reach it. The verifier checks dominance and edge arity. An erroneous continue edge can satisfy both structural checks while implementing the wrong language semantics. That is why the test suite also executes nested loops containing both kinds of transfer.

### Represent several results without re-executing a function

One Yul object lowers to one toolkit module. The module contains an entry function called `main` and one function per resolved declaration. The application adds `invoke` for calls and `pick` for projections of results. Consider a function that returns both the quotient and remainder.

```text
function split(n) -> q, r {
    q := div(n, 5)
    r := mod(n, 5)
}
let a, b := split(17)
```

The invocation has two results. Two projection values identify positions zero and one. They refer to a single call. If the function also wrote storage, replacing the projections with two independent calls would duplicate that write. When the scheduler reaches the call, it assigns the returned words to the identities of the projections. A discarded result still occupies a physical position at the return point. The scheduler can remove it once the return convention has been satisfied.

Named results start at zero. The same SSA read used for any variable recovers their current values at `leave` or ordinary fallthrough. The compiler verifies the word range, block arguments and call contracts when constructing or changing a module. Tests deliberately insert an invalid constant and an inconsistent call result count through custom transformations. Rejecting them at the boundary keeps a malformed pass from turning a source-level value into an incorrectly sized machine immediate.

## 6. Schedule values on a stack

A useful property of SSA is that an operand has a name independent of its physical location. A machine instruction has no access to those names. It consumes the words at the top of the operand stack. The scheduler must turn a sequence of named operations into a sequence of stack states with the required values in the required order.

The function `schedule` in `apps/evm/src/stack.ts` simulates the stack at compile time. Each entry represents a value identity, a continuation or a result that will be discarded. The array starts at the bottom of the stack. A bottom-to-top state `[x, y]` means that the next pop will consume `y`. The same value identity can appear more than once.

### Separate the words to keep from the words to consume

Suppose the stack contains `[a, b]` and the next expression is `sub(a, b)`. The subtraction needs `a` on top of `b`. If both inputs die here, `SWAP1` gives `[b, a]` and the subtraction leaves a single result. If `a` is needed later, the desired input state is `[a, b, a]`. In that case `DUP2` supplies the extra copy in one instruction. The same source operation needs a different implementation because of its later uses.

The scheduler obtains a liveness analysis from `tk.std.liveness(fn)`. A value is live at a position if there is a path on which its current value will be needed before being replaced. Block arguments make data transfer explicit, but a value may also pass through a block without a local use. The scheduler counts successor live-ins and outgoing edge arguments as uses at the transfer. Forgetting either category permits an early pop.

```text
for block in reverse postorder
    initialize the simulated stack from the block's entry convention
    compute each operand's last local use
    extend those uses to account for outgoing transfers

    for operation in the block
        keep = words used later, plus the current continuation
        consume = operation's own operands in reverse order
        arrange(keep followed by consume)
        emit the instruction, call or branch
        consume its arguments in the simulation
        append the identities of its results
```

The code has separate paths for terminating operations, return transfers, branches and calls. For example, the operands on a conditional transfer include its condition and values needed only on particular edges. The condition must be consumed before the chosen edge supplies its arguments.

### Reconcile the simulated and requested stacks

The routine `arrange(want)` first reconciles the number of occurrences of every identity. It counts the target multiplicities, removes surplus occurrences by swapping them to the top and popping them, and duplicates retained identities when additional copies are needed. At this point the two stacks contain the same multiset of words.

The remaining permutation proceeds from the bottom. For each incorrect slot, move a suitable copy to the top and exchange it with the current slot. Already fixed slots can stay in place. With duplicate identities, using a copy in the unfixed suffix is important. Otherwise the second exchange could undo earlier work.

| State | Requested state | Example edit |
| --- | --- | --- |
| `[a, b]` | `[a, b, a]` | `DUP2` |
| `[a, b, c]` | `[a, c]` | `SWAP1` followed by `POP` |
| `[a, b, c]` | `[c, b, a]` | `SWAP2` |
| `[a, b, a]` | `[a, a, b]` | `SWAP1` |

Each row is a valid edit independent of whether an earlier scheduling decision might have avoided it. Producing any valid layout and finding the cheapest layout are two different problems. This scheduler provides a deterministic construction. It does not search all valid permutations.

The EVM stores up to 1,024 words, while the conventional duplicate and exchange instructions can reach only a small part of that stack. `DUP16` copies the sixteenth word from the top. `SWAP16` exchanges the top with the word sixteen positions below it. In the latter case the stack must contain at least seventeen words. The backend checks the exact distance required by each operation. It can reject a program that never approaches the total stack height limit.

### Give every predecessor the same entry convention

A block must be compilable before the compiler knows which of its predecessors will execute at runtime. Its entry layout consists of the function's continuation when present, the live-in values in the analysis's chosen order and the block parameters. The predecessor supplies the same positions using its own outgoing argument identities. Once control enters the destination, those positions are known under the destination parameter names.

An ordinary jump needs one transformation of the stack. A conditional branch can need two different transformations. The scheduler emits a small sequence of instructions on each outgoing path. It saves the simulated state without the condition, constructs one edge's layout and restores the saved state to emit the other. The restore happens in the compiler. The running EVM executes only the path it selects.

```mermaid
flowchart TD
    S["Current stack includes condition"] --> T["JUMPI consumes destination and condition"]
    T -->|"false"| F["Arrange false edge arguments"]
    T -->|"true"| Y["JUMPDEST and arrange true edge arguments"]
    F --> B["False block"]
    Y --> C["True block"]
    B --> FB["Supply join parameter from b"]
    C --> FC["Supply join parameter from c"]
    FB --> J["Join sees one parameter at the agreed position"]
    FC --> J
```

A switch duplicates its selector to compare the cases in turn. It consumes the remaining selector on the selected path, then constructs the edge's stack. This explains why a large switch can require several short jumps even if there are few arithmetic operations in each case. It also explains why choosing a different strategy for case dispatch can be a backend optimization independent of language parsing.

### Call a user function with an explicit continuation

An internal Yul function call transfers control within the current EVM invocation. A Solidity call to a different contract would involve a separate EVM call operation with its own execution context. The compiler implements the internal transfer using ordinary jumps. A continuation is the code address where the caller will resume.

For a call `split(n)`, let `p` denote live words owned by the caller. The compiler arranges the arguments and preserves `p` at the bottom. It pushes the continuation and the callee address. The entry jump consumes only the callee address. The callee can now use its arguments and continuation without knowing the contents of `p`.

```text
Before call                     [p …, n]
Push return and entry addresses [p …, n, resume, split]
JUMP enters split               [p …, n, resume]
Just before returning           [p …, q, r, resume]
JUMP reaches caller             [p …, q, r]
```

The function body compiles against a local frame. A path through several calls may retain parts of several earlier frames. The scheduler records a peak height for each function and the size of the caller prefix at every call site. On an acyclic path, the contribution of calling a function is the retained prefix plus the callee's peak. The check must include temporary jump targets. A regression test builds a chain in which one additional internal call crosses the limit.

A recursive call has an input-dependent depth. The implementation checks the statically visible frames. It cannot infer a universal dynamic bound for an arbitrary recursive function. The factorial example in the corpus validates a terminating recursion and the preservation of earlier caller words. A deeper invocation can exhaust the VM stack.

It is tempting to use memory as temporary storage whenever a shuffle becomes too deep. Yul code can observe memory contents and expansion. A spill into an unreserved location would modify the program. A general solution must establish a reservation and handle calls that may overlap it. The current backend reserves no private memory. It preserves the numeric argument of `memoryguard` and diagnoses inaccessible layouts. Six upstream cases made that limitation concrete.

## 7. Resolve jumps, data and deployment

A stack program with named targets is already sufficient to ask which instructions it uses and what stack changes they make. A byte image needs more information. An address is measured in bytes, and a push instruction can have an immediate with a length from zero to 32. A reference to a nested object's start depends on the length of the containing code and any sections before that object.

The symbolic instruction type in `apps/evm/src/stack.ts` carries the opcode, a readable name, source position and an optional label or immediate. A numeric immediate is exact. A reference says whether it requests a jump label, a data offset or a data size. The representation keeps that distinction until the assembler knows all addresses.

### Fix the width of symbolic references

The assembler uses minimal-width pushes for direct unsigned literals, including `PUSH0` for zero. It uses `PUSH2` for symbolic references. Two bytes encode values through 65,535. That is also the largest complete image the assembler permits, including its child objects and literal data. A reference to the total size of the image therefore fits the same rule as a reference to a target inside it.

A variable-width reference would sometimes save a byte. It would also make the location of a target depend on the width chosen for its own reference. Near offset 256, reducing one instruction's width can make another target fit in a single byte. The implementation chooses a fixed width to obtain a predictable layout without iteration. The crossing at 256 is still a useful test because encoding the wrong byte order can remain invisible on small programs.

```text
assemble(object)
    assign byte offsets to the code and record its jump labels
    assemble each child in its own coordinate system
    append children and data, placing metadata last
    publish each visible part's offset and size in the parent
    record the object's own span starting at zero
    resolve immediates and write their bytes most significant first
    copy the child images
    translate child listing offsets into parent listing offsets
    return bytes, symbols and annotated lines
```

A child object has its own byte zero. For example, a label at offset 9 in a child that begins at parent offset 40 is displayed at offset 49 in the combined listing. A jump that will execute after copying the child to its own runtime image still needs the local address 9. Adding the parent offset to that encoded immediate would corrupt the deployed program. The assembler translates listing positions and published spans, leaving the already resolved child instructions intact.

### Execute initialization separately from the runtime

A deployment program returns the bytes that will become the contract's runtime. The following object contains both programs. Its outer code uses the layout functions to find the child and copies that exact interval into memory.

```text
object "Create" {
    code {
        datacopy(0, dataoffset("Runtime"), datasize("Runtime"))
        return(0, datasize("Runtime"))
    }
    object "Runtime" {
        code {
            mstore(0, add(calldataload(0), 2))
            return(0, 32)
        }
    }
}
```

```mermaid
flowchart LR
    A["Parent byte image"] --> B["Run initialization"]
    B --> C["Returned bytes of Runtime"]
    C --> D["Run with calldata 40"]
    D --> E["Return word 42"]
    F["Parent section table"] --> B
    G["Runtime local offsets"] --> D
```

`dataoffset` and `datasize` become constants during layout. `datacopy` becomes an actual copy from the executing code image, implemented with `CODECOPY`. A test that directly slices out the child in the host would miss a bad argument order in that copy. The qualification code executes the initialization and then supplies its returned bytes to a second invocation. The generated contracts used in that experiment require no state established by the constructor. A test that depends on persistent constructor state would need an execution host that carries the post-creation state into the next transaction.

The assembler's image bound is distinct from deployment validity. [EIP-170](https://eips.ethereum.org/EIPS/eip-170) specifies a deployed-code maximum of 24,576 bytes for the relevant fork. [EIP-3860](https://eips.ethereum.org/EIPS/eip-3860) limits initialization code to 49,152 bytes. A program that fits a two-byte symbolic operand can exceed either of these sizes. A deployment tool must apply the appropriate bound to each artifact. The upstream experiment includes large layout fixtures and makes no deployment claim for them.

### Decide what to compare

Two encodings of the same source can differ in instruction selection, unused data, label positions and object sizes. If a program records `datasize("Runtime")` in storage, the stored word is supposed to describe the particular compiled object. Both compilers can be correct while storing different words. The interpretation of the test must follow the source expression.

For a fixed byte string, compare the copied bytes directly. For a request to return a child image, check the bytes against the child span and, where the runtime has a known input convention, execute it. For an offset stored in a slot, compare the observed word against the location in that image. The external tests in `scripts/11-layout.mjs` do this on named upstream inputs. A span produced by the compiler is evidence of internal consistency. It is weaker than running a child against an independent behavioral expectation. The generated Counter and Sum contracts provide the latter observation as well.

## 8. Measure a pass in the context of the whole pipeline

The project exposes a sealed `baseline` with no optional transformations and a sealed `standard` that runs constant folding followed by dead-code elimination. The first evaluates operations with constant arguments using their registered evaluators. The second removes unused pure values and redundant parameter definitions until no more candidates remain. Both operate before the physical stack has been selected.

To attribute an effect to an individual pass, the experiment derived two more plans. It disabled `dce` in one and `fold` in the other. A fifth plan ran the two ordinary steps and then applied a target-specific alternative for wide literals. All five ran against the same source graph with an identity check on the unoptimized module. The fifth plan is an experiment in the ticket, available through `scripts/07-compact.mjs`.

```ts
const foldOnly = evm.standard.derive('fold-only')
  .use(p => p.steps().get('dce').disable())
  .seal()
const dceOnly = evm.standard.derive('dce-only')
  .use(p => p.steps().get('fold').disable())
  .seal()

const g = evm.compiler(source, evm.baseline)
const original = g.get('ir')
for (const plan of [evm.baseline, foldOnly, dceOnly, evm.standard]) {
  g.set('plan', plan)
  const image = g.get('layout')
  record(plan.name, image.bytes.length, g.get('listing'))
  assertSameIdentity(original, g.get('ir'))
}
```

Here `record` and `assertSameIdentity` denote harness operations. The executable version in `scripts/05-compare.mjs` measures an actual invocation for every compiler and input. A plan that emits fewer bytes but changes results fails the comparison. Image size and gas remain measurements. Neither must be identical across compilers.

### Why folding alone grew the code

In the simplest case, the program returns the bitwise complement of three.

```text
{ mstore(0, not(3)) return(0,32) }
```

The baseline emits a one-byte constant and an operation. The standard plan computes the complement and presents it to the assembler as a single unsigned literal. The high bytes of this literal are all `ff`. Dropping them would give a different unsigned word. The assembler therefore emits 32 immediate bytes.

| Property | Baseline | Standard |
| --- | ---: | ---: |
| Instructions producing the word | PUSH1 03, NOT | PUSH32 ff…fc |
| Bytes producing the word | 3 | 33 |
| Complete program bytes | 9 | 39 |
| Geth call gas | 19 | 16 |

This example isolates a real trade-off. The standard encoding executes one fewer operation and pays for a larger image. A second effect appears when folding runs alone. Replacing a computation with a literal can leave its former inputs in the block as dead definitions. Folding's responsibility ends when it replaces the value. Without the later cleanup the backend may still emit those definitions followed by stack cleanup. Measuring the number of folded operations alone misses both effects.

### Try a size-oriented encoding step

For a constant `n`, define `P(n)` as the number of bytes in its smallest unsigned push. `P(0) = 1` for `PUSH0`. For a nonzero integer the length is one opcode byte plus its number of significant bytes. The experiment considers two alternatives to direct emission.

- A word whose high bytes are mostly `ff` can have a much smaller complement. Push the 256-bit complement and apply `NOT`. Its byte cost is `P(U(~n)) + 1`.
- A word with trailing zero bytes can be represented by an unshifted prefix and a left shift. Let `k` be the number of trailing zero bits removed in whole bytes. Push the prefix, push `k` and apply `SHL`. Its cost is `P(n >> k) + P(k) + 1`.

The pass chooses an alternative only when it is strictly shorter. In particular, the number of leading zeroes needed to make a replacement profitable follows from the actual encoding lengths. There is no tuning constant. For zero itself the algorithm returns immediately, since repeatedly shifting zero to discard trailing bytes would never terminate.

```text
for each nonzero literal n
    direct = P(n)
    complement = U(~n)
    byNot = P(complement) + 1
    remove trailing zero bytes to obtain prefix and shift
    byShift = P(prefix) + P(shift) + 1

    if byNot < direct and byNot <= byShift
        replace the literal with evm.not(const(complement))
    else if byShift < direct
        replace it with evm.shl(const(shift), const(prefix))
```

This runs after folding. Placing it immediately before folding would recreate the same large constants. The implementation uses `tk.pass('compact').each(...)` and `v.replaceWith(...)`, then appends the step to a derived standard plan. No parser, SSA builder, scheduler or assembler changes are needed. The `SHL` form can require an extra temporary stack slot. Local byte savings do not establish that every program with a nearly full stack can accept the rewrite.

### Results on the curated corpus

The corpus has 253 source programs and 294 distinct fixture calls. For each plan the byte total counts each top-level output image once. A creation program contributes its complete creation image to the byte column. The creation gas column sums the five creation runs belonging to that plan. The call gas column aggregates measured invocations, with the deliberate invalid-instruction case excluded from the gas aggregate because it consumes the execution budget. That case still participates in correctness checks.

| Compiler or plan | Image bytes | Creation gas | Call gas |
| --- | ---: | ---: | ---: |
| solc on identical Yul inputs | 115,526 | 315,417 | 1,663,125 |
| Baseline | 203,769 | 478,677 | 1,658,611 |
| Fold only | 252,636 | 512,107 | 1,567,251 |
| Dead-code elimination only | 203,763 | 477,477 | 1,658,551 |
| Standard | 124,901 | 504,301 | 1,511,543 |
| Standard plus compact literals | 103,972 | 457,265 | 1,514,583 |

The first observation is an interaction. Dead-code elimination alone saves six bytes over baseline. After folding, the difference between fold only and standard is 127,735 bytes. The pass has more work to do once the preceding pass has replaced computations. A rule that disables a pass because it changed little when evaluated by itself would produce the wrong conclusion here.

Standard reduced the size of 217 programs, left 24 unchanged and increased 12. Compact literals then reduced 232 of the standard images and left 21 unchanged. Aggregate size dropped by 20,929 bytes. Aggregate call gas rose by 3,040. These totals are dominated by the 225 arithmetic programs chosen specifically for word boundaries. They cannot estimate the expected performance of an arbitrary Solidity application.

### Examine the two Solidity inputs separately

The original Solidity compiler can supply ordinary Yul and optimized Yul from one contract. The following table takes its optimized Yul as the input to each backend. Every entry uses the runtime returned by the corresponding initialization code. The call columns sum the same eight fixture calls per contract. The separate whole-Solidity control is omitted from this table because it starts from different input.

| Plan on optimized Yul | Counter runtime bytes | Counter call gas | Sum runtime bytes | Sum call gas |
| --- | ---: | ---: | ---: | ---: |
| solc | 108 | 441,691 | 285 | 4,146 |
| Baseline | 188 | 442,178 | 462 | 6,072 |
| Fold only | 255 | 442,190 | 563 | 6,092 |
| Dead-code elimination only | 188 | 442,178 | 458 | 6,032 |
| Standard | 243 | 442,160 | 538 | 6,002 |
| Standard plus compact literals | 189 | 442,178 | 460 | 6,035 |

In Sum, standard emits three full-width constants that do not occur in the baseline listing. One is the complement of three. Two contain the selector for a Solidity panic shifted into the high bytes of a word. Counter introduces two such constants. The compact plan removes those five full-width pushes. The listings with source locations appear in `sources/final-comparison.txt`.

Even with that change, the optimized-Yul reference compiler produces smaller runtime bodies than our five plans for both contracts. The compact pass addresses one cause of expansion. It leaves the cost of the calling convention, the number of branch transfers, symbolic address widths and other instruction-selection decisions intact.

The reporting method is transferable to another representation. Pick a real input boundary. Retain a baseline artifact, derive plans with individual occurrences disabled, and compare observable behavior before interpreting size and cost. Record the stage that changed, inspect a representative difference and test a candidate explanation. Keep the choice of a plan explicit until the workload and objective justify a default. This experiment measured encoded sizes and Geth's simulated execution gas. It did not measure host compiler CPU time or the speed of a production chain.

## 9. Build independent evidence for correctness

A structurally valid graph can compute the wrong answer. A correctly scheduled word expression can still be encoded with the wrong opcode. A deployment that succeeds can return a runtime with bad addresses. The tests therefore check several representations and compare independently constructed programs under a real execution engine.

### Start with a small, observable contract

Counter has one public function, `bump(uint256)`. It rejects zero, adds the input to a private storage variable and returns the new value. In these isolated tests the initial slot is empty. The expected output and the expected final storage are therefore independently calculable. The function selector obtained from the Solidity output is `b20eb4c4`. A successful call with 42 supplies those four bytes followed by the 32-byte encoding of 42.

The second contract accepts `uint256[]` as calldata and returns the checked sum of its nonzero elements. Its selector is `0194db8e`. The [Solidity ABI specification](https://docs.soliditylang.org/en/latest/abi-spec.html) describes how the position of variable-length data is encoded relative to the argument area. For the single dynamic argument the first word is 32. At that relative position the next word gives the array length, followed by the elements.

```text
sum([40, 0, 2])
    0194db8e       function selector
    word(32)       byte offset of the array from the start of the argument area
    word(3)        number of elements
    word(40)
    word(0)
    word(2)
```

The Sum calls include empty and all-zero arrays, a mixed array, a maximum word, overflow by adding one to that word, a truncated final word, an excessive offset and an excessive length. The overflow case checks the exact panic payload, including the four-byte selector `4e487b71` and the encoded code `11` in hexadecimal. A program that reverted for every malformed input but returned the wrong panic data would fail this test.

The compiler receives the Yul text generated by `solc` in both its `ir` and `irOptimized` forms. Standard JSON compilation uses `viaIR`, a Cancun target and disabled metadata CBOR for the Solidity inputs. The independent Yul reference compiles each Yul source with the optional Solidity optimizer disabled. The direct Solidity result is an additional control on the same calls. Those are three separate comparisons. Recompiling a Solidity-produced Yul string does not in itself test Solidity source-language semantics.

```mermaid
flowchart TD
    X["Counter.sol or Sum.sol"] --> SOL["solc standard JSON"]
    SOL --> D["Direct Solidity creation code"]
    SOL --> Y["ir or irOptimized as Yul text"]
    H["Handwritten and generated Yul"] --> Y
    Y --> REF["solc · Yul input"]
    Y --> TK["Toolkit · five plans"]
    REF --> VM["Geth executes isolated images"]
    TK --> VM
    D --> VM
    VM --> OUT["Termination, data, storage and selected traces"]
    EXP["Independent expected answers"] --> CMP["Compare observations"]
    OUT --> CMP
```

### Cover the word operations systematically

The arithmetic generator uses fifteen values. Zero, one and two distinguish identities, divisors and small shifts. Seven supplies a small odd modulus. The pair 31 and 32 crosses the byte-index boundary. The pair 127 and 128 changes the sign bit of the low byte. The values 255, 256 and 257 cross the word-width shift boundary. The two values on either side of the signed transition are 2²⁵⁵ − 1 and 2²⁵⁵. The final two are the largest unsigned word and its predecessor.

The generator takes the Cartesian product of the first two operand indexes, giving 225 programs. For a three-argument operation, the third index is `(i + j) mod 15`. Fixing either index and ranging over the other visits every possible third index. The method therefore covers every pair of positions for the selected domain. It does not cover every triple. Each program calculates the results of all 25 pure operations twice. One version uses constants and one reads the operands from calldata. The comparison checks both halves and the full returned buffer against the external compilation.

The matrix is complemented by small cases with hand-computed results. A corpus composed solely of large generated buffers would be inconvenient to debug. The `wide` fixture makes the modular arithmetic and sign rules explicit. The `order` fixture separates evaluation order from operand order. The `dead-load` fixture makes a load's effect on memory size visible. Additional fixtures cover aliases, multiple returns, nested loops, hashing, transient storage, overlapping memory copies, identity precompile calls, rollback, child creation, logs and ordinary termination.

### Interpret an execution result

The Geth command can exit with operating-system status zero and still report an EVM error. A probe with byte `fe` demonstrated this behavior. An empty successful return and an empty revert also have the same data length. The observation parser checks the process result, separates the state dump from returned data, and identifies the reported VM outcome. It compares storage values after normalizing the keys and payloads. Code hashes would be inappropriate comparison keys because different instruction sequences have different hashes.

The event tests use pre-instruction stack and memory snapshots. At `LOG1` the top two stack entries give the memory offset and length. The next word supplies the topic. In the recorded probe, the bottom-to-top stack was `[4, 32, 0]`. The log contained the 32-byte representation of 42 and topic four. The main fixture checks all five log arities. These traces establish the arguments at the instructions. They do not assert eventual receipt inclusion after arbitrary outer calls or reverts.

The environment fixture consumes its reads in a log. An earlier version discarded the values, which allowed the reference compiler to remove the reads. The test then checked a trace consisting solely of `STOP`. The current test verifies the presence of the actual opcode numbers. The trace printer's historical name for byte `44` is `DIFFICULTY`. The Cancun source operation is `prevrandao`, as specified by [EIP-4399](https://eips.ethereum.org/EIPS/eip-4399). Counting mnemonic strings would have misclassified the instruction.

### Establish that the checks detect errors

A separate script modifies copies of compiled images at instruction boundaries obtained from the typed listing. It leaves the workspace and original arrays intact. Each altered program is executed with the same input and its relevant observation must differ from the unmodified program.

| Change to one opcode | Check that detects the change |
| --- | --- |
| SUB becomes ADD | The returned word changes from 38 to 42 for input 40 |
| REVERT becomes RETURN | The termination status changes even though the payload is empty |
| SSTORE becomes TSTORE | A persistent storage write disappears from the post-state |
| LOG1 becomes LOG0 | The executed event has a different number of topics |

The application tests also caught a deliberately altered subtraction opcode while type checking still succeeded. The compiler change was restored before qualification. These controls provide direct evidence that the tests exercise the emitted instructions and can detect several distinct classes of mistakes.

The final curated run evaluated 294 calls for each of five compiler plans. All 1,470 comparisons agreed. Including the Yul reference, direct Solidity controls and 34 initialization runs, the experiment used 1,830 isolated Geth invocations. The number of invocations is larger than the number of distinct semantic cases. Repeating a fixture across plans gives evidence about transformations, not additional input diversity.

## 10. How far does the upstream suite take us?

A language test and a virtual machine test place the implementation under examination at different points. The Solidity project contains source tests for the parser, optimizer, interpreter, object compiler and related analyses. The [Ethereum execution specifications](https://github.com/ethereum/execution-specs) supply an executable reference and fork-specific fixtures for execution clients. Running a fixture's preassembled code in Geth tells us about the client. Our compiler participates only if the test also supplies a source or intermediate representation that we compile.

The most useful starting point here was the [libyul directory from Solidity v0.9.0](https://github.com/argotorg/solidity/tree/v0.9.0/test/libyul). It contains 1,265 files ending in `.yul`. They serve different purposes. One may describe a program expected to fail parsing. Another may give a precise expected result for an internal optimizer step. A third may depend on a special interpreter stub or a particular target fork. Combining all these inputs into a single unqualified pass percentage would be misleading.

### Define the experiment before counting

The input index reads every regular `.yul` member under that directory in the pinned release archive. The harness strips the comments that introduce per-test settings and expected outputs. It submits the source to the installed version of `solc` with standard JSON and the target set to Cancun. It asks the toolkit for both standard and baseline output, recording the stage of any rejection. For accepted programs the execution comparison uses our standard output and the reference output.

This protocol deliberately reuses upstream **inputs**. It fixes the target for every file, including fixtures originally intended for other forks. It does not run the upstream C++ test harness, match diagnostic numbers, reproduce exact optimizer text, or require the stack layout chosen by Solidity. The resulting counts answer a narrower and useful question. Given the same text and target, which compilers can produce an artifact, and how do the runnable artifacts behave on the same empty input?

| Directory in test/libyul | Both compile | Both reject | Toolkit rejects, solc accepts | Toolkit accepts, solc fails |
| --- | ---: | ---: | ---: | ---: |
| controlFlowSideEffects | 8 | 0 | 0 | 0 |
| evmCodeTransform | 47 | 1 | 0 | 0 |
| functionSideEffects | 15 | 0 | 1 | 0 |
| objectCompiler | 33 | 0 | 3 | 0 |
| ssa | 43 | 1 | 5 | 0 |
| yulCallGraph | 24 | 0 | 0 | 0 |
| yulControlFlowGraph | 11 | 0 | 1 | 0 |
| yulInterpreterTests | 48 | 4 | 2 | 1 |
| yulOptimizerTests | 674 | 3 | 6 | 0 |
| yulStackLayout | 8 | 0 | 0 | 0 |
| yulSyntaxTests | 101 | 218 | 7 | 0 |
| **All files** | **1,012** | **227** | **25** | **1** |

The last column contains `yulInterpreterTests/long_object_name.yul`. The toolkit resolved a nested path. The installed reference compiler reported an uncaught exception in `libyul/Object.cpp`. This is recorded as an unavailable reference result. The experiment cannot establish equivalence for this file.

The 25 programs accepted only by the reference compiler decompose into five groups. Each group has a specific engineering implication.

| Cases | Boundary | What the compiler would need |
| ---: | --- | --- |
| 8 | Verbatim bytecode | A checked account of consumed and produced words, effects and possible transfers |
| 6 | A requested DUP or SWAP is out of range | Better layouts, rematerialization or memory with a proved reservation |
| 5 | Immutable values | Locations in runtime code and a way for initialization to patch them |
| 4 | Library symbols | A link artifact and a symbol-resolution contract |
| 2 | Image bound | A different address-width policy for objects beyond the present format |

Several differences in the first run were ordinary frontend bugs. The parser once accepted names ending in a dot or containing adjacent dots. The declaration checker missed machine-only names such as `dup1`. A balanced Unicode direction check was missing from the comment scanner. Hex-encoded section names and a nested-loop declaration were handled incorrectly. The implementation now has focused regression tests for these cases. Separately, the original comparison harness called an empty compiled result an error. Two valid inputs containing only unused functions exposed that mistake. Fixing the test and fixing the compiler were different tasks.

### Interpret the execution results

The execution step runs each available pair with empty calldata, a fresh VM and a finite gas budget. It compares status, returned data and storage. It does not repeat the full range of possible arguments, starting balances, block environments or transaction histories. Its coverage is strongest on unconditional calculations and control flow reached from the initial state.

| Outcome on the 1,012 jointly accepted inputs | Count | Interpretation |
| --- | ---: | --- |
| Equal compared observations | 886 | The observed statuses, data and storage agreed for this invocation |
| Layout-dependent result | 12 | The source exposes bytes, offsets or sizes. The result was checked against the toolkit image |
| Execution reached a resource limit | 112 | No behavioral conclusion is drawn from these invocations |
| Empty code | 2 | Both compilers accepted the source. No paired execution was attempted |

The follow-up run in `sources/resource-pairs.txt` accounts for all 112 resource-limited cases. Both images ran out of gas in 65 cases, both overflowed a gas calculation in 11 and both exhausted the stack in eight. In 27 the reference ran out of gas and the toolkit image exhausted the stack. One case showed the reverse. Neither member of any of these pairs returned normally. The 28 different failure modes deserve separate investigation before making claims about resource-sensitive programs.

One of the twelve layout tests returns the compiled child program itself. Other tests write self sizes or child offsets into storage. A more subtle test masks an offset and a length to four bits before copying bytes from the code and recording the resulting words. `scripts/11-layout.mjs` computes those exact intervals from the assembled image, pads unread bytes with zeroes and compares the resulting words. This exercise detects errors that a blanket exemption for programs containing `datasize` would conceal.

The regression job reads the reviewed record in `sources/upstream-results.txt`. A newly rejected file that both compilers previously accepted fails its individual check. A change to an expected rejection that the two compilers shared also needs review. Each formerly completed execution must still agree directly or pass a recognized image-specific check. This prevents a change that gains one input and loses another from passing on the strength of its total count.

### What evidence would justify a stronger claim?

An official upstream test result would need a runner that interprets the original settings, per-fork applicability, expected failures, special stubs and the relevant result type for each suite. Even then, an optimizer that reaches a correct result in a different representation should be evaluated by a suitable semantic observation. An exact internal rewrite result is useful when testing that particular rewrite.

For the Ethereum execution suite, select a fixture with specified prestate, transaction, fork and poststate. Preserve those inputs and substitute a separately compiled Yul program only when its entry convention and intended effects are known. Compare the resulting account state, logs, return or revert behavior and any gas-sensitive constraints the fixture requires. A test that only changes the code bytes while retaining a code-dependent expected hash must account for that dependency. This project has not performed an execution-client conformance run.

## 11. Reproduce a finding and make a change

The durable entry points are the application, its tests and the ticket. The development branch for the work is `ctk-arch/integration`. The application lives in `apps/evm`. The compiler revision measured for the final local qualification is `352fb2d`. The ticket directory, used as the base for the script and result paths below, is

```text
ttmp/2026/12/14/CTK-EVM-001--yul-frontend-and-evm-bytecode-backend/
```

The [local evidence directory](file:///home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/14/CTK-EVM-001--yul-frontend-and-evm-bytecode-backend/sources/) contains the underlying observations. The method and main results are reproduced here so the article can also be read away from that checkout.

### Start at the nearest boundary

For a wrong answer, first obtain a small case and an independent expected observation. Read the output of `g.get('checked')` to see the binding and the result arity. Inspect `g.get('ir')` and `g.get('optimized')` independently. If the initial module is already wrong, a later pass cannot explain the first difference. If the optimized definition has changed, rerun with one plan occurrence disabled. If both graphs are correct, use the listing to trace the lifetimes of the inputs and the position of the result.

The following sequence illustrates how a reviewer can divide the work. The order follows the flow of information.

| File in the checkout | What to examine |
| --- | --- |
| `apps/evm/src/index.ts` | `evm.compiler`, `evm.ir`, `evm.baseline`, `evm.standard` and stage dependencies |
| `apps/evm/src/parse.ts` | Tokens, byte decoding, expressions, statements, object parsing and source positions |
| `apps/evm/src/check.ts` | Function signatures, scopes, reserved names, object paths and result counts |
| `apps/evm/src/builtins.ts` | Operator arity, opcode, word interpretation and pure evaluation |
| `apps/evm/src/ir.ts` | Cancun fragment, `mapObjects`, SSA construction, projections and verification |
| `apps/evm/src/stack.ts` | `schedule`, stack arrangements, control transfers and call-depth accounting |
| `apps/evm/src/layout.ts` | `assemble`, relative symbols, immediate encoding, listing and image bounds |
| `apps/evm/src/cli.ts` | File input, plan selection and output formatting |
| `apps/evm/test/compiler.test.ts` | Static checks, invalid transformations, pure arithmetic, recursive limits and plan edits |
| `apps/evm/test/execution.test.ts` | Execution of selected emitted instructions against independent expectations |
| `.gate.d/10-suites-packages.ts` | Workspace registration, architectures and enforced mode counts |

For the shared abstractions, read `packages/toolkit/docs/guide.md` first. The variable construction algorithm lives in `packages/toolkit/src/std/ssa.ts`. Liveness is in `std/liveness.ts` and graph traversal is in `std/graph.ts` relative to that same source directory. `std/passes.ts` implements the generic folding, elimination and SSA verification passes. `plan.ts` defines the shared occurrence editor and `pass.ts` defines toolkit pipelines. These files are useful when an observation could affect several compilers.

### Recreate the measurements

The ticket README contains the complete Gate commands. The external checks were run on x86-64 Linux with `solc 0.9.0+commit.e1c1dafd` and the `evm` command built from Go Ethereum `v1.17.11`. Keep the source archive and binaries outside the source repository. The preparation script checks the release archive digest before reading the fixture members. The compiler application requires neither executable at runtime. In the local Gate run, 27 application tests passed with toolkit checks disabled and the same 27 passed with checks enabled. The workspace also passed TypeScript validation. The 1,265 upstream inputs and 294 curated calls are independent of this unit test count.

The finite execution ceiling is 2²⁴ gas, borrowed from [EIP-7825](https://eips.ethereum.org/EIPS/eip-7825) as a test budget. The compiler's target is Cancun. The Geth command runs in its default synthetic environment. The budget does not select the fork, establish consensus behavior or reproduce the gas schedule of a particular deployed network. An offline VM call also omits parts of the cost of a signed transaction. For this reason the numeric results in this article compare only these particular invocations.

| Ticket file or group | How it contributes |
| --- | --- |
| `scripts/01-tools.mjs` and `sources/probe-output.txt` | Confirm the two tools and execute the first word example |
| `scripts/02-reference.mjs` | Construct standard JSON, execute Geth and normalize the observations |
| `scripts/03-generated.mjs`, `Counter.sol`, `Sum.sol` and `06-trace.mjs` in the scripts directory | Generate the two contracts' Yul, method identifiers and an instruction trace |
| `scripts/04-corpus.mjs` and `05-compare.mjs` | Generate the controlled cases and compare all plans |
| `scripts/07-compact.mjs` | Implement the alternative constant materialization as a regular pass |
| `scripts/08-upstream.py` and `09-upstream.mjs` | Index the pinned upstream release and classify each compilation and paired execution |
| `scripts/10-controls.mjs` and `11-layout.mjs` | Check deliberate image mutations and source-specific layout observations |
| `sources/controls-results.txt` and `sources/log1-trace.txt` | Inspect the actual SSA, listing, gas, stack and memory observations |
| `sources/final-comparison.txt` | Recover plan totals, contract sizes and the full-width constant sites |
| `sources/upstream-results.txt` | Look up an individual upstream file and its classification |
| `sources/qualified.txt`, `sources/upstream-regression.txt` and `sources/resource-pairs.txt` | Verify the combined local run, the per-file regression check and the resource-limit breakdown |
| `log/01-integration-and-qualification-diary.md` and `log/02-yul-compiler-implementation-diary.md` | Follow the experiment and implementation histories, including mistakes and repairs |

### Decide where the next change belongs

A new pure word instruction usually starts with a catalogue entry and an evaluator. Its tests need independent expected answers near the word boundaries, dynamic inputs, literal inputs and a check for the wrong operand order. An operation that reads or changes machine state needs an effect policy and an observation that would fail if the operation were dropped. A new source construct may need a parser and binding change even when existing block and value operations are sufficient to express it.

Changing the calling convention requires a different review. Write down the stack before entry, after the entry jump, before return and after return. Include a caller value that survives, a function with several results and a caller that uses just one of them. Then revisit the peak-height bound and the assumptions used by the scheduler's liveness calculations. The arithmetic matrix alone cannot validate that change.

The compact-literal experiment illustrates a smaller intervention. A new step can be expressed through the existing pass API, run after the ordinary plan and measured independently. Changing the shared folding pass to know about EVM immediate widths would force every compiler to depend on one target's cost model. An operation-specific pass in the EVM application or experiment keeps that decision with the emitter that understands the representation.

## 12. References and remaining work

The project uses published specifications for language and instruction semantics and recorded local executions for claims about this implementation. The following references identify the relevant boundaries.

| Primary reference | Use |
| --- | --- |
| [Yul language reference](https://docs.soliditylang.org/en/latest/yul.html) | Evaluation order, scope, object access, memory promises and EVM builtins |
| [Solidity standard JSON interface](https://docs.soliditylang.org/en/latest/using-the-compiler.html) | Selecting the target and requesting IR, method identifiers and bytecode |
| [Contract ABI specification](https://docs.soliditylang.org/en/latest/abi-spec.html) | Selector, integer and dynamic array encoding |
| [Solidity v0.9.0](https://github.com/argotorg/solidity/releases/tag/v0.9.0) and [libyul inputs](https://github.com/argotorg/solidity/tree/v0.9.0/test/libyul) | Exact tool release and upstream source corpus |
| [Solidity test documentation](https://github.com/argotorg/solidity/blob/develop/docs/contributing.rst) | Differences among the upstream test modes |
| [EVM overview](https://ethereum.org/developers/docs/evm/) and [opcode table](https://ethereum.org/developers/docs/evm/opcodes/) | Stack, memory, storage and instruction conventions |
| [EIP-145](https://eips.ethereum.org/EIPS/eip-145) and [EIP-3855](https://eips.ethereum.org/EIPS/eip-3855) | Shift semantics and the one-byte zero push |
| [EIP-1153](https://eips.ethereum.org/EIPS/eip-1153) and [EIP-5656](https://eips.ethereum.org/EIPS/eip-5656) | Transient storage and overlapping memory copies |
| [EIP-4399](https://eips.ethereum.org/EIPS/eip-4399) | Meaning of opcode 0x44 |
| [EIP-170](https://eips.ethereum.org/EIPS/eip-170) and [EIP-3860](https://eips.ethereum.org/EIPS/eip-3860) | Deployed code size and initialization size |
| [EIP-7825](https://eips.ethereum.org/EIPS/eip-7825) | Source of the finite test budget |
| [Go Ethereum evm command](https://github.com/ethereum/go-ethereum/tree/v1.17.11/cmd/evm) | Offline execution, state dumps and instruction traces |
| [Ethereum execution specifications](https://github.com/ethereum/execution-specs) and [fixture releases](https://github.com/ethereum/execution-specs/releases) | Execution-layer behavior and client qualification |

### Later

- **Deep stacks.** Use the six excluded inputs to compare alternative layouts and rematerialization before reserving private spill storage.
- **Linking and immutables.** Define where an external address or constructor result comes from and which byte ranges may be patched. The present artifact has only local symbols.
- **Verbatim instructions.** Establish a checked transfer and effect contract before permitting an opaque instruction sequence in a program optimized by the toolkit.
- **Additional optimization policies.** Measure compact literals on a larger application corpus with several stack pressures and call frequencies. Decide whether a size-oriented plan deserves a public preset.
- **Fork and state coverage.** Preserve fixture state, transaction history, environmental values and explicit fork selection when comparing complete execution scenarios.

The first example required an accurate account of two input words and one result. The generated contracts require the same account at every call, branch, memory operation and section boundary. The value of the compiler's intermediate representations is that each makes a different part of that account inspectable. The largest measured optimization surprise came from a correct calculation whose cheaper execution required a larger encoding. It was possible to identify the cause, test an alternative and quantify the trade-off using only the public plan interface and the emitted artifacts.
