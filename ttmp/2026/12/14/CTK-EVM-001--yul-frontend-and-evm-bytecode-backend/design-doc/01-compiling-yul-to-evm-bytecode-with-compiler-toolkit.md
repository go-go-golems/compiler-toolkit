---
Title: Compiling Yul to EVM bytecode with compiler-toolkit
Ticket: CTK-EVM-001
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://packages/toolkit/src/frag.ts
      Note: Toolkit control flow
    - Path: repo://packages/toolkit/src/plan.ts
      Note: Shared definition editing
    - Path: repo://packages/toolkit/src/std/passes.ts
      Note: Pure folding and DCE
    - Path: repo://ttmp/2026/12/14/CTK-EVM-001--yul-frontend-and-evm-bytecode-backend/scripts/01-tools.mjs
      Note: Measured reference input
ExternalSources: []
Summary: An independent strict Yul frontend, word and control-flow representation, stack scheduling, bytecode layout, and differential qualification against Solidity and Geth.
LastUpdated: 2026-12-14T15:03:39.342116821-05:00
WhatFor: Implement and verify an independent compiler for Ethereum contracts.
WhenToUse: When changing Yul semantics, optimization or EVM code generation.
---

# Compiling Yul to EVM bytecode with compiler-toolkit

## 1. Compile a complete calculation

A client sends a sequence of bytes, called calldata, to a contract. The contract's code chooses how to interpret those bytes. The following strict Yul program reads a 32-byte unsigned integer, adds two and returns a 32-byte result. It is a complete executable body. When called with a word ending in hex 28 and zeroes in all other positions, it must return a word ending in 2a.

```text
object "Add" {
  code {
    mstore(0, add(calldataload(0), 2))
    return(0, 32)
  }
}
```

We used the Solidity compiler, `solc` 0.9.0, with the Cancun target and optimization disabled. It emitted `60025f35015f5260205ff3`. Geth's `evm` 1.17.11 executed those bytes and returned 42. See [the driver](../scripts/01-tools.mjs) and [the actual output](../sources/probe-output.txt).

| Byte offset | Instruction | Operand stack after execution, top on the right |
| ---: | --- | --- |
| 0 | PUSH1 02 | 2 |
| 2 | PUSH0 | 2, 0 |
| 3 | CALLDATALOAD | 2, 40 |
| 4 | ADD | 42 |
| 5 | PUSH0 | 42, 0 |
| 6 | MSTORE | empty, memory contains the word |
| 7 | PUSH1 20 | 32 |
| 9 | PUSH0 | 32, 0 |
| 10 | RETURN | execution ends with memory bytes 0 through 31 |

Byte offsets differ from instruction counts because PUSH1 includes one byte of immediate data. PUSH0 has no immediate. The sizes and stack effects in this table can be checked against the [instruction reference](https://ethereum.org/developers/docs/evm/opcodes/) and [EIP-3855](https://eips.ethereum.org/EIPS/eip-3855).

This project teaches compiler construction with an independent implementation of this path. The compiler accepts Yul text and returns bytes that Geth can execute. Its intermediate products are inspectable so a new optimization, calling convention or layout policy can be studied separately. We will compare observable behavior with the reference execution. Several instruction sequences may produce the same answer.

## 2. Which system does each job?

The [Ethereum Virtual Machine](https://ethereum.org/developers/docs/evm/) executes instructions over a stack of at most 1,024 words. A word has 256 bits. The instruction chooses whether to interpret a value as signed, unsigned, an address, or a sequence of bits. Each call has its own stack and memory. It can read its calldata and interact with persistent storage belonging to the current account. Gas is a resource budget charged by the execution engine. A contract may complete successfully, explicitly revert or halt exceptionally.

[Strict Yul](https://docs.soliditylang.org/en/latest/yul.html) is a structured language with lexical variables, function calls, loops and conditionals. Solidity can produce it through its IR pipeline. The language also works as a standalone input. To try code from a higher-level language, request `ir` and `irOptimized` from [solc's standard JSON interface](https://docs.soliditylang.org/en/latest/using-the-compiler.html). Record the compiler version and the target fork. Treat generated code as additional inputs to qualify.

Three separations prevent category errors.

- **Frontend and virtual machine.** Reading Yul requires scopes, evaluation order, assignment and control-flow rules. Executing EVM instructions requires a stack, state and call semantics. The repository will implement compilation. The reference harness delegates execution to Geth.
- **Initialization and runtime.** Ethereum runs initialization code during deployment. The bytes it returns become the contract's runtime code. Calling the deployed contract starts a new invocation. A standalone code body can be tested directly. An object whose body constructs runtime code must be tested in both phases.
- **Calling convention and ABI.** An internal Yul function is compiled within the same piece of code. Calling it need not execute the EVM CALL instruction. A public Solidity method normally uses a [four-byte selector and encoded arguments](https://docs.soliditylang.org/en/latest/abi-spec.html). The Add example intentionally uses a raw word, with no selector.

```text
Yul source ─────┬── own frontend → verified IR → stack code → bytes
                │                                          │
                │                                   Geth execution
                │                                          │
                │                                   compare outcomes
                │                                          │
                └── solc JSON → reference bytes ──→ Geth execution
```

Using solc for both sides would verify the harness and leave the new compiler untested. Building a second Ethereum client would direct the work toward host state and fork configuration. Independent compilation plus a common execution engine isolates compiler defects. Add hand-computed answers for key operations so a shared fixture error cannot silently validate both sides.

## 3. Supported domain for the first implementation

Target conventional Cancun EVM bytecode. Support self-contained strict Yul blocks and named objects with code, deployable runtime subobjects and literal data. Programs can contain multiple functions, nested control flow, local values and explicitly observable EVM effects. The acceptance set includes at least the following features, subject to the target's stack addressing and code size constraints.

- Number, hex and boolean literals, strings and hex strings within a word, comments, names, nested scopes, declaration with zero initialization, assignment and simultaneous assignment.
- Arithmetic and comparisons, signed and unsigned interpretation, bit operations, shifts, modular arithmetic, memory, calldata, storage, hashes and environment operations. Use one builtin catalogue for arity, effects, opcode and target availability.
- `if`, `switch` with cases and default, `for` with initialization and post block, `break`, `continue`, function declarations, parameters, calls, named results and `leave`. Include functions returning more than one value.
- Successful return, revert and terminating builtins. Include object-relative references needed for deployment, in particular `datasize`, `dataoffset` and `datacopy`. Exercise a Solidity-generated Yul object that falls in this domain.
- A baseline pipeline and an editable optimization pipeline. Emit a traceable listing and executable bytes for the same selected definition.

This scope accepts finite programs within the backend's accessible stack layouts. The compiler should report a source location and the unsupported operation, unresolved binding or inaccessible stack depth at the component that detects it. It should never silently substitute a different operation. At external input boundaries check literal widths, counts, nesting and bounds before allocating or converting to machine indexes. Keep external execution offline with bounded gas, time and output. The corpus uses no network, private keys or live accounts.

### Later

- Full Solidity source semantics and ABI generation belong in a separate frontend.
- Library linking, constructor argument packaging and immutable patching need explicit artifact and deployment metadata.
- Stack spilling into user memory requires a proved memory reservation. Unrestricted recursion and unusually deep live sets require further stack analysis.
- A native Ethereum state host, consensus tests and economic modeling are independent projects. Geth supplies the execution boundary here.
- Additional EVM forks require a target-specific opcode and resource model.

## 4. Repository architecture

Place language-specific source in `apps/evm`, a private npm workspace. Import the public `@go-go-golems/compiler-toolkit` package with the repository's `ctk-source` condition. Keep production TypeScript free of process invocations for compilation. Separate the Node CLI and integration harness from importable definitions. No plugin registry is required for the first backend.

| Existing source | Read it for |
| --- | --- |
| `packages/toolkit/src/index.ts` | Public constructors and type exports |
| `packages/toolkit/src/stages.ts` and `collection.ts` | Typed demand graph, cached stage dependencies and handle lookup |
| `packages/toolkit/src/ir.ts` and `types.ts` | Operation arity, attributes, effect flags and evaluation callbacks |
| `packages/toolkit/src/frag.ts` | Blocks, control-flow edges, arguments and terminators |
| `packages/toolkit/src/plan.ts` and `pass.ts` | Ordered occurrences, derivation, guards and passes |
| `packages/toolkit/src/std/passes.ts` | Folding through operation evaluators and deletion of unused pure values |
| `packages/toolkit/src/replay.ts` | Isolation of mutable modules and replay of a compatible prefix |
| `packages/mid/src/ir.ts` | Existing use of edges, BigInt constants and memory operations |
| `apps/typed/src/compiler.ts` | A small compiler graph whose inputs are program and plan |
| `apps/typed/src/passes/pipelines.ts` | Deriving sealed presets with independent step identities |

Mid provides a Wasm-oriented set of numeric operations, 32-bit pointers and a different memory model. A translation through Mid would need to implement every 256-bit operation in smaller parts and encode Ethereum state as calls. That conversion would obscure the exact operations which the emitter needs. An independent word IR reuses the toolkit's graph, builder, effect handling and optimization machinery. Adding Ethereum-specific builtins to the common library would burden every language with this target's protocol.

### Proposed compiler graph

```text
 source → syntax → checked declarations → word IR
                                            │
                                plan ──→ optimized copy
                                            │
                                      stack program
                                            │
                                        layout
                                        ╱    ╲
                                   listing   bytecode
```

Each arrow is a dependency. A compiler graph is lazy. Looking up the syntax output should never start a reference compiler or execute contract code. Changing an optimization plan invalidates optimization and its descendants. The validated frontend result remains reusable. Only the optimizing stage owns a mutable copy. Editing a retained plan requires assigning it back to the input stage to advance the graph's version.

The following TypeScript sketches the caller. Stage names are provisional until integration. Use it to check that the public API remains small.

```ts
const trial = evm.standard.derive('without folding')
trial.steps().get('fold').disable()
const g = evm.compiler(source)
const outputs = g.stages().filter(s => !!s.label).describe()
g.stages().get('plan').set(trial)
const bytes: Uint8Array = g.get('bytecode')
const listing = g.get('listing')
```

Give independently meaningful outputs `output(label)` and `doc({ summary })`. Attach dynamic documentation to an operation or occurrence when its help depends on the selected function. `describe()` is passive. `help(selection)` requests contextual information. Use `plan.use(p => ...)` for authoring changes and `step.when(ctx => ...)` for decisions at execution. Keep semantic requirements such as legal stack depth and effect order outside the optional plan.

## 5. Frontend and semantics

### Source to declarations

Tokenization separates identifiers, punctuation, numeric literals and quoted contents while retaining spans. A parser recognizes nested blocks and calls. An alternative is to import solc's experimental Yul AST. That would introduce a version-dependent dependency on a compiler process for every build. A local parser is appropriate because the selected grammar is compact, and the resulting declarations remain available to diagnostics and other tools.

A binding is the identity of a declaration. Resolve a variable use to its declaration before emitting instructions. Enter function signatures for a block before checking the bodies so a call may precede its declaration. Variables introduced by `let` become visible according to lexical scope. A function can see its parameters and results. It cannot capture an enclosing function's variable. Check result counts at the expression's consumer. Evaluate the right side of a simultaneous assignment before updating any target.

```text
checkBlock(block, enclosing):
    scope = child(enclosing)
    declare signatures for this block
    for statement in source order:
        resolve operands against the current scope
        check builtin or function input and result counts
        attach binding identities and source spans
        extend scope with newly declared names
```

Yul evaluates call arguments from right to left. The resulting list still has logical argument order. In `sub(f(), g())` run `g` first, then `f`. The arithmetic must compute the result of `f` minus the result of `g`. A test in which both functions update the same storage location catches a reversal that pure addition cannot reveal.

### Represent words exactly

Use unsigned BigInt values normalized to 256 bits. The operation interprets signs when required. Reuse the toolkit's existing arbitrary-value attribute for trusted BigInt constants, as Mid does for its wider literals, and validate the domain in the frontend and IR verifier. Avoid changes to generic predicate tables until another language needs the same domain. Printed interchange formats should represent large words as hex strings.

```ts
const u = (x: bigint) => BigInt.asUintN(256, x)
const s = (x: bigint) => BigInt.asIntN(256, x)
const add = (x: bigint, y: bigint) => u(x + y)
const div = (x: bigint, y: bigint) => y === 0n ? 0n : x / y
const addmod = (x: bigint, y: bigint, m: bigint) =>
  m === 0n ? 0n : (x + y) % m
```

The position of normalization is semantic. With maximum word `M = 2^256 − 1`, `addmod(M, 1, 3)` gives one. Reducing the sum to a word first gives zero. Similarly, `mulmod(M, 2, 7)` gives two rather than zero. The [early probe](../../CTK-ARCH-004--composable-handles-and-shared-optimization-plans/scripts/09-word256.mjs) compiled eight boundary expressions. The existing folder and dead-code eliminator reduced 36 values to 16. All eight results agreed with hand calculations in both checks modes. This supports reusing the evaluator-driven folder. It says nothing about the legality of moving storage or memory operations.

## 6. Lowering and optimization

Separate a checked source tree, an optimization representation and symbolic machine instructions. These levels answer different questions. The source tree explains a declaration and its lexical reach. The word IR describes dependencies and effects. The machine program specifies the order of stack actions and jump destinations. Jump offsets are unknown until final layout.

Use toolkit operations for word computation. Express control flow with explicit blocks and edges or retain structured control with explicit locals when it permits a simpler correct scheduling rule. In the block model, a block argument is a value supplied by each incoming edge. A loop header can therefore refer to its initial values and its backedge values using the same names.

```text
let total := 0
for { let i := 0 } lt(i, n) { i := add(i, 1) } {
    total := add(total, i)
}

entry                  → head(0, 0)
head(i, total)         → body if i < n, otherwise exit(total)
body                   → post(i, total + i)
post(i, total)         → head(i + 1, total)
exit(answer)           → use answer
```

The initialization scope includes the loop condition, body and post block. A continue in the body transfers to the post block. A break transfers directly to the exit. A switch evaluates its selector once. Each selected case transfers to the common exit unless it terminates. `leave` exits the current Yul function and returns the current named results. EVM RETURN ends the whole invocation. Keeping those two operations distinct is essential.

Start with a conservative effect policy. A pure closed arithmetic operation may be evaluated during compilation. Loads can depend on preceding writes, storage can be affected by external calls, and memory expansion can be observed. Mark such operations with effects so an ordinary folder or eliminator cannot erase or duplicate them. A later alias analysis can prove selected rewrites safe.

An empty plan is useful as a control. A standard plan should initially fold pure words and remove dead pure values. Run mandatory verification outside both plans. Use `tk.instruments.time().groupBy(e => e.slot ?? e.name)` for compiler cost. Instruction gas and compiler CPU time are separate quantities. Changing gas use can change the behavior of programs that inspect remaining gas, depend on forwarded gas or approach exhaustion. Restrict differential equivalence claims to the tested programs and budgets.

## 7. Stack code and layout

The EVM provides DUP1 through DUP16 and SWAP1 through SWAP16. A legal stack may be much deeper than the range directly accessible to these instructions. Model the stack at each point as an ordered vector of value identities. The backend tracks operand order, live bindings and temporary results. For a preserved input, duplicate the word. For a dead input, prefer consuming it. The simplest implementation may duplicate and remove dead originals explicitly.

```text
schedule(block, incomingLayout):
    stack = incomingLayout
    for operation in execution order:
        prepare operands in reverse order
        ensure every requested duplication and swap is encodable
        emit operation and apply its stack effect
    for edge in outgoingEdges:
        prepare the destination's agreed layout
        emit a jump to its symbolic label
```

When two branches reach a join with equal heights but different word orders, a height check alone misses the defect. Use a canonical order for incoming arguments or live bindings and normalize both paths. A conditional edge may need its own short sequence of shuffles. Include loop backedges and function returns in the same invariant.

A function can be called by pushing a return label, preparing arguments and jumping to its entry. The callee returns its results in the declared order and jumps back. An alternative for acyclic calls is inlining with fresh bindings and an explicit exit label. Inlining simplifies return handling but duplicates code and requires a code-size budget. Choose the smallest strategy covering the accepted programs, check actual depth and never use arbitrary guest memory as a hidden spill area.

### Assemble symbolic code

Represent a destination by an identifier before laying out the bytes. Emit JUMPDEST for actual branch targets. A label locating a data blob should not add an executable instruction. Each object has its own offset origin. Code and data references in a deployed child must be measured relative to that child's own beginning.

```text
object "Factory" {
  code {
    datacopy(0, dataoffset("Runtime"), datasize("Runtime"))
    return(0, datasize("Runtime"))
  }
  object "Runtime" {
    code { mstore(0, 42) return(0, 32) }
  }
}
```

Lay out the child first. A fixed-width push for a label is the simplest choice when the declared object bound proves it can represent every offset. Narrowing pushes is an optional optimization. If implemented, recompute positions to a fixed point and test the transition where a destination begins to require a second byte. Encode immediates in big-endian order. The code-size limits for this target are 24,576 bytes for deployed code from [EIP-170](https://eips.ethereum.org/EIPS/eip-170) and 49,152 bytes for initialization code from [EIP-3860](https://eips.ethereum.org/EIPS/eip-3860). Distinguish enforcing a deployable artifact's limits from assembling a standalone experiment.

## 8. Implementation sequence and acceptance

1. **Record reference tools.** The installation and Add execution are complete. Keep the tool versions and runnable input beside the tests. Use `solc --standard-json` with `language: "Yul"` for references. Always inspect the JSON diagnostics. Use `evm run` for direct execution with explicit gas and input bytes.
2. **Build the workspace.** Add `apps/evm/package.json`, a source-conditions tsconfig, the npm workspace lockfile entry, an importable module and small CLI. Add the workspace to Gate's package tests and type checks. Keep the local reference suite in this ticket's `gate/` directory. Do not require Geth for ordinary toolkit consumers.
3. **Build and inspect a first object.** Complete parsing, resolution, word operations, stack scheduling and layout for Add. Disassemble the result and calculate the operand vectors by hand. The [guide](../../../../../../packages/toolkit/docs/guide.md) is the exact toolkit API reference.
4. **Generalize through real programs.** Add loop-carried state, nested switches, simultaneous assignment, multiple returns and function calls. Exercise a stateful counter and a deployment wrapper. Include a reference-generated Solidity example. Keep all missing syntax explicit in diagnostics.
5. **Qualify compiler variants.** Compare the baseline and optimized result of each program against solc-generated code on the same VM and against independent expected answers. Compare termination, revert data, returned bytes and relevant state changes. Do not require identical instruction bytes or gas usage. Capture mismatches with the smallest source and calldata which reproduce them.
6. **Review and publish.** Read the actual stage descriptions and execution traces. Reconcile the final API and any limitations with this design. Save scripts and evidence, record commits, and publish the requested technical account.

| Boundary | A revealing test | Defect it exposes |
| --- | --- | --- |
| Lexer and scope | Comments around a declaration, forward call and two sibling scopes | Confusing textual positions with binding identity |
| Word arithmetic | Max value, zero divisor, wide modular intermediate | Host numeric coercion or early wrap |
| Evaluation order | Two functions with observable writes used in a subtraction | Reversing evaluation or operand order |
| Control flow | Continue from a nested switch, break before post, early leave | Wrong edge, unbalanced stack or fallthrough |
| Data layout | Execute initialization then invoke returned code | Confusing code-relative and parent-relative addresses |
| Optimization | Compare enabled and disabled folds with a write in the same block | Removing effects along with dead arithmetic |
| Real inputs | Compile a solc-produced Yul object and invoke known calldata | Unhandled generated syntax or dispatch semantics |

### How to review a result

Begin with the smallest disagreement. Inspect the checked argument order and binding identities. Compare the optimization representation before and after each active pass. Then follow the listing, recording the stack before every transfer. Use `evm run --trace` only when a shorter observation cannot isolate the problem. The first differing observable result or invalid stack transition is usually more actionable than a whole-bytecode diff.

This is the design at the start of implementation. The ticket diary records actual milestones, file names, changed decisions, measurements and remaining limitations.
