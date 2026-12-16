---
Title: Compiling complete arithmetic loops with guarded native regions
Ticket: CTK-CL-022
Status: active
Topics:
    - frontend
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/bytecode.ts
      Note: Checked packet and scope control
    - Path: repo://apps/common-lisp/src/world/native-flow.ts
      Note: Direct and nonlocal edges
    - Path: repo://apps/common-lisp/src/world/native-mid.ts
      Note: Guarded word arithmetic and resumable dispatch
    - Path: repo://apps/common-lisp/src/world/native-sites.ts
      Note: Policy invocation and validation
    - Path: repo://apps/common-lisp/src/world/native-transfer.ts
      Note: Frame projection
    - Path: repo://packages/mid/src/control.ts
      Note: Open labels and branch edges
    - Path: repo://packages/mid/src/ssa.ts
      Note: Translation of lexical locations into SSA
    - Path: repo://packages/toolkit/src/std/ssa.ts
      Note: Sealed SSA construction
    - Path: repo://ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/scripts/04-summary.py
      Note: Reduce paired order, build and guard observations
    - Path: repo://ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/scripts/05-edges.mjs
      Note: Independent signed operator and path oracle
    - Path: repo://ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/sources/04-repeat.tsv
      Note: Quiet rotation with ranges and repayment
    - Path: repo://ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/sources/05-audit.txt
      Note: Both hardware and portable guard counts
ExternalSources: []
Summary: Measure native service transfers and compile private arithmetic loops through Mid SSA.
LastUpdated: 2026-12-16T03:25:28.736379788-05:00
WhatFor: Guard exact arithmetic and retain a correct ordinary fallback for general Common Lisp.
WhenToUse: Review the proof of entry specialization or compare native compiler costs.
---

# Compiling complete arithmetic loops with guarded native regions


## 1. An observation that changes the optimization target

Consider a single definition in the application.

```lisp
(defun triangle (n)
  (let ((s 0))
    (dotimes (i n s)
      (incf s i))))
```

For `n = 10` the exact answer is 45. There are eleven comparisons with the bound, ten additions to the sum and ten increments of the induction variable. On the compiler at `1d36da4` the existing native implementation carried out all 31 operations on its fast path. No arithmetic guard failed. The body still issued 104 requests to the Lisp machine. Each request returns control from the generated code or immediately selects a service already known to the host.

A request is not the same as a native invocation. The existing [transfer analysis](../../../../../../apps/common-lisp/src/world/native-transfer.ts) can establish that no generated work precedes a service. In that case it issues the service directly. In the example only 66 of the 104 requests entered native code. The transfers moved 107 Lisp words into generated execution and 56 back. A change to the instruction sequence for addition alone would leave most of that interaction intact.

The [experiment](../scripts/00-scalar.mjs) measured ten definitions on the native x64 backend in local Gate tree `6f9a6de0fabd9fb2`. It did not take timings. Each evaluation checked the whole result packet. Runtime counting began after evaluating the definition, and excluded the outer driver. [The complete record](../sources/00-scalar.txt) includes the instructions, incoming packet depth, active bindings and transfer edges. The input programs are in [00-cases.mjs](../scripts/00-cases.mjs).

| Case | Result | Fast calls | Requests | Native invocations |
| --- | ---: | ---: | ---: | ---: |
| `dotimes` with `incf` | 45 | 31 | 104 | 66 |
| `dotimes` with `setq` | 45 | 31 | 64 | 56 |
| Explicit `tagbody` | 45 | 31 | 18 | 14 |
| `do` with parallel updates | 45 | 31 | 77 | 43 |
| `loop` with `sum` | 45 | 31 | 24 | 16 |
| Early `return` | 5 | 23 | 34 | 30 |
| Nested triangular sum | 120 | 166 | 559 | 356 |
| Piecewise update | −25 | 41 | 104 | 81 |
| Multiply and add | 2,037 | 41 | 64 | 56 |
| Destructive update through `car` | 45 | 31 | 146 | 97 |

Three spellings of a sum have identical arithmetic counts and substantially different control costs. The last program has observable heap mutation. It is a negative control. Matching its numerical answer would be insufficient to justify repeating its writes.

### The engineering question

Can generated code keep the entire calculation private until it has either produced a complete function result or established that ordinary Lisp execution is necessary? If it succeeds, it can publish exactly one final request to the machine. If a late arithmetic check fails, returning to the original entry is safe only when the abandoned work could not be observed. Proving that property is the main task. Faster instruction selection is secondary.

The shortest alternative is to keep the existing call-site specializations and reduce another part of the transfer protocol. That is useful for effectful code. The measurements above isolate a different source of cost. Entering and leaving nested lexical and control scopes accounts for most of the traffic even when every primitive succeeds. An optimized entry offers the opportunity to remove those particular transfers entirely.

## 2. Follow the existing compiler

Read an application program as a sequence of forms. Each top-level form has a compiler graph. A graph node names a computation and its inputs. Requesting its value evaluates the dependencies. Describing the stages is passive. The same verified code can be retained in a program pool, written into a compiled file as a relocatable unit, loaded into another session, or compiled for native execution at a later entry.

```text
source text
    │ reader, package lookup, macro expansion, lexical resolution
    ▼
CoreProgram ─────────────► integer interval proof for a small arithmetic DEFUN
    │                                         │
    ▼                                         │
verified Bytecode                             │
    │ walkBytecode and nativeFlow             │
    ▼                                         ▼
packet depths, active slots, effects ──► nativeSites ◄── specialization policy
                                                │
                            ┌───────────────────┴─────────────────┐
                            ▼                                     ▼
                    transfer projections                    verified lowering
                            │                           ┌─────────┴─────────┐
                            │                           ▼                   ▼
                            │                    ordinary blocks    guarded loop
                            │                           └─────────┬─────────┘
                            │                                     ▼
                            │                              Mid and its plan
                            │                                     ▼
                            │                              nativeWindow
                            └────────────► invoke and publish ◄───┘
                                                   │
                                                   ▼
                                           Machine.step
```

### First reading list

| File | Symbols and question |
| --- | --- |
| [core.ts](../../../../../../apps/common-lisp/src/world/core.ts) | `Binding`, `Lambda`, `Context`. Which identifier denotes a binding and which denotes a source symbol? |
| [bytecode.ts](../../../../../../apps/common-lisp/src/world/bytecode.ts) | `compileBytecode`, `walkBytecode`, `Instruction`. Why does a stack entry contain a whole packet? |
| [machine.ts](../../../../../../apps/common-lisp/src/world/machine.ts) | `Machine.drive`, `step`, `target`, `unwind`, `original`. When is an operation visible to Lisp? |
| [backend.ts](../../../../../../apps/common-lisp/src/world/backend.ts) | `Backend`, `Executable`, `Activation`, `Request`. What is exchanged with a backend? |
| [native.ts](../../../../../../apps/common-lisp/src/world/native.ts) | `Native.extend` and `compile`. Which graph nodes are consumed, and when is the target linked? |
| [native-flow.ts](../../../../../../apps/common-lisp/src/world/native-flow.ts) | `nativeFlow`, `verifyNativeFlow`. Which transfers are conservative and which have an exact destination? |
| [native-abi.ts](../../../../../../apps/common-lisp/src/world/native-abi.ts) | `NativePoint`, `FunctionSites`, `Specialization`, `header`. Which descriptions reach a policy callback? |
| [native-sites.ts](../../../../../../apps/common-lisp/src/world/native-sites.ts) | `nativeSites`, `verifySites`. Where is a choice made and where is it independently checked? |
| [native-frame.ts](../../../../../../apps/common-lisp/src/world/native-frame.ts) | `frameLayout`, `pack`, `publish`. What are the live locations and how are they exchanged? |
| [native-mid.ts](../../../../../../apps/common-lisp/src/world/native-mid.ts) | `inlineOperator`, `inline`, `emitFunction`, `lowerNative`. Which arithmetic expressions are total and checked? |
| [kernel.ts](../../../../../../apps/common-lisp/src/world/kernel.ts) | `kernel`, `emitKernel`. What permits the existing scalar definition to skip the ordinary body? |
| [window.ts](../../../../../../packages/run/src/native/window.ts) | `nativeWindow`. How long can generated code borrow a signed-lane array? |

The bytecode VM interprets Lisp operations in TypeScript. The optional native backend consumes the same checked function graph. It constructs Mid, runs a Mid pass plan, lowers and links the program for the current host, and enters generated code with a bounded view of a signed 64-bit array. Allocation, condition signalling, general application, binding dynamic state and unwinding remain machine services. Mid is one available IR. It is appropriate here because it already represents typed scalar operations, memory access, control flow and native machine selection. A custom backend that emitted assembly directly would also have to implement guarded control, physical register allocation and two target conventions.

### Inspect the expansion

The first definition's loop begins with the following checked points. Some intermediate rows are omitted here. Consult the full record before inferring a predecessor or a result depth.

```text
PC    incoming packets   operation
 0           0           argument 0
 1           1           bind slot 0
 2           0           block key 1, normal target 64, context all
 3           0           scope
 4           0           literal 0
 5           1           bind slot 2                 ; accumulator
 6           0           block key 3
 ...
11           0           tagbody key 6, five destinations
12           0           function >=
13           1           read slot 5                 ; index
14           2           read slot 4                 ; limit
15           3           call >= with two arguments
16           1           one
17           1           branch on NIL to 20
18           0           go to 52                    ; leave the loop
 ...
33           3           call + with two arguments
37           1           set slot 2
 ...
47           2           call 1+ with one argument
49           1           set slot 5
51           0           go to 12                    ; next comparison
 ...
64           1           done
```

A branch pops one packet and tests its primary value against NIL. A parallel bind obtains all the old values before installing the new locations. `go` restores the stack prefix that existed at the tagbody and retains that tagbody's destination. `return-from` removes its block and delivers a packet in the context of the opener. An ordinary block or tagbody introduces a runtime key because a closure can normally carry the destination into a later call. When no such reference escapes and no general call is possible, the corresponding jumps can be lexical edges in generated code.

The flow graph at PC 15 conservatively includes transfers to tagbody labels and both block destinations. A condition handler or callback entered by a general call could initiate one of those transfers. The optimized edge from a successfully guarded primitive is different. It has only the normal continuation. The guard-failure edge goes to ordinary execution, where all the original edges remain available.

## 3. Supported domain of the new optimization

The full application continues to accept the language forms supported by its ordinary compiler. The optimization is an optional entry for a narrower domain of already verified code. Unsupported shapes take the ordinary compiler path. The choice is made on lowered operations and lexical identity. It has no dependency on the source macro name.

A candidate is a first-order function with required direct lexical parameters, no captured environment, a local backward transfer and a reachable normal completion. A unit may contain both eligible and ineligible functions. Only the chosen function enters its optimized path. A completing path supplies exactly one packet, which can contain zero, one or several values when the shape is known.

| Eligible operation | Necessary property |
| --- | --- |
| Literal or required argument | The program pool or activation already owns the word |
| Read, bind, set, multiple-value bind | Direct lexical locations owned by the function. No dynamic or boxed binding |
| Scope, block, tagbody and leave | There is no allocation, escaping destination or special binding to publish |
| Branch, jump, local go and local return | Verified target, valid prefix depth and one statically resolved destination for a local transfer |
| Function lookup and named call | The evaluated callee must still be present, identical to the intended current primitive and eligible for untraced execution |
| `values`, `one` and `drop` | The analysis knows the width on each incoming edge. An ordinary call argument is exactly one value |
| Completion | The result fits the verified return lane capacity. The active lexical locations can be published without reconstructing any private control record |

The optimizer declines a candidate with a global variable read or write, an indirect reference, a closure construction, an arbitrary function call, a special parameter, an optional parameter protocol, a catch, a throw or an unwind-protect. Protecting a store merely by checking that the final integer fits would still allow the store to occur twice. This experiment therefore excludes writes outside SSA variables. Another design would resume from the exact failing instruction by materializing private scopes, packet stacks, argument temporaries and destination identities. The additional state and failure paths are unnecessary for this first domain.

Single-value argument requirements are important for dynamic bytecode. The ordinary machine flattens arguments to a call. A call proof based only on packet depth could silently change the arity if a packet contains zero or two values. A known call site with incompatible packet widths must decline specialization even if the printed source resembles a supported primitive.

### A finite attempt

A pure function can still loop indefinitely. Crossing a machine boundary normally gives the host another opportunity to observe a request. Generated code must not turn an unbounded local jump into a permanently occupied synchronous invocation. Limit the number of backward transfers in one attempt, then continue in ordinary generated code from the original entry. This is an optimization limit. It never changes how many iterations the Lisp program is allowed to execute.

The initial budget is **1,114,112 backward transfers**. This is the number of loop indices in one traversal of this implementation's character code range, a workload exercised by the [CL-PPCRE character study](../../../15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/reference/01-how-ctk-runs-asdf-and-validates-a-lisp-build.md). The count includes the non-character codes at which CODE-CHAR returns NIL. We want one such linear scan to be possible in a single attempt and do not yet have an application requirement for a longer scan. The [scaled Mid probe](../sources/01-scale.txt) computed 620,622,217,216 on exactly that range and took the ordinary exit on a forced failure at the last index. The budget is a count, not a wall-clock guarantee. An attempt with very expensive straight-line work can take longer. Test the exhausted path with a local transfer whose ordinary request is intercepted, so the test itself terminates.

A smaller measured budget can be reconsidered after the first results. A fixed machine-word overflow bound alone would permit a much larger and operationally unhelpful delay. The runtime should count every edge capable of repeating a cycle. In this compiler ordinary forward branches and jumps arrange straight-line joins. A candidate with an unaccounted backward edge must be declined. Count a backward local GO, including a self-target, before entering its successor.


## 4. Construct the proof at the existing selection boundary

The new selection should use the current `Native.specialize` grammar. This is the same mechanism a compiler author uses to compare call-site specialization and the straight-line integer kernel. Add a `loop` alternative to the public `Specialization` union. Its fields describe a function and count static properties of the candidate. Do not give an author callback a mutable reference to the IR, the opcode table or the verifier's maps.

```ts
// Proposed public alternative, alongside kind 'call' and kind 'kernel'.
type LoopChoice = {
  kind: 'loop'
  id: number
  points: number
  calls: number
  backEdges: number
}
```

`points` counts the checked points reached in private execution, `calls` counts eligible static call sites on those paths, and `backEdges` counts static backward transfers. None predicts a runtime iteration count. The ordinary call decision and the whole-entry decision are independent. A caller can explicitly choose the loop while keeping the fallback fully general. Requiring the same callback to approve the ordinary call optimizations before offering a loop would prevent this experiment.

### Minimal caller, comparative run and inspection

```ts
import { bytecodeCompiler, native, onEntry, reader, Session } from '@go-go-golems/ctk-common-lisp'
import { nativeWindow } from '@go-go-golems/ctk-run/window'

const definition = '(defun triangle (n) (let ((s 0)) (dotimes (i n s) (incf s i))))'
const s = new Session().use(native(nativeWindow))
try {
  s.evaluate(definition)
  const [result] = s.evaluate('(triangle 10)')
  console.log(s.world.heap.integerValue(result)) // 45n
} finally {
  s.close()
}
```

The next caller requests a policy for functions in a given source file, records the candidates seen by the selector, and reports what was published at runtime. The file selection in RET6 concerns **when to compile a program**. The guard selector concerns **which optimizations to emit inside it**. The observer runs after the activation is valid for collection and before the requested operation takes effect.

```ts
const backend = native(nativeWindow)
  .specialize(site => {
    if (site.kind === 'loop') console.log(site.id, site.calls, site.backEdges)
    return site.kind === 'loop'
  })
  .observe(event => console.log(event.entry, event.op, event.kernel))

const selected = onEntry(backend).when(x => x.file === 'arithmetic.lisp' && x.id !== 0)
const run = new Session().use(selected)
try {
  run.evaluate(definition, 'arithmetic.lisp')
  run.evaluate('(triangle 10)')
  console.log(run.describe().native)
} finally {
  run.close()
}

// The control retains all the earlier entry and call optimizations.
const control = native(nativeWindow).specialize(site => site.kind !== 'loop')
```

The diagnostic caller below uses the existing graph. Stage description and documentation must not select an operation, execute a test or link a target. Forcing `sites` may call the specialization policy. Repeated access to the same graph node observes its cached value. Verification before lowering must not call the author's policy again.

```ts
const inspect = new Session()
const source = reader(inspect.world, definition)
try {
  const target = native(nativeWindow)
  const graph = target.extend(bytecodeCompiler(inspect.world, source.read()!), inspect.world)
  console.log(graph.stages().describe())
  const fn = graph.get('sites').functions[1]
  console.log(fn.loop, fn.resumes, fn.layout.words)
  console.log(graph.get('mid').module.exports)
} finally {
  source.close()
  inspect.close()
}
```

A graph transformation is allowed to replace a node between inspection and lowering. `verifySites` already reruns the structural checks on native flow and lane layout. Extend that boundary to derive the trusted region from the checked function for a selected loop. Never trust supplied summary counts to establish a control edge, operand type or packet width. A fabricated loop choice for an effectful function should fail at site verification with `invalid native loop proof`. An unselected function continues to use the existing path.

### State analysis

Use the existing `NativeFunction.points` and the verified instruction array. There is no need to parse the source or implement a new resolver. In particular, the optimizer must not infer from the name of a user symbol that it is the standard Common Lisp plus operation. The existing `inlineOperator` checks the exact symbol and supported arity. Runtime identity is a separate guard.

The extra fact at an instruction is a vector of packet widths. The length must equal `point.depth`. A width of zero is a real empty result packet. Reading its primary in a one-value context gives NIL. The local variables and exit identities are still identified by the original binding numbers. On a merge, require equal width vectors. A single unknown width is enough to decline this representation. A dynamic count would require a different storage plan and copying rules at every merge.

```text
analyze(code, checked flow, layout):
    reject ineligible signatures and code with no possible loop
    remember the local declarations of block and tagbody identities
    enqueue (entry, empty packet widths)
    while there is an unvisited reachable instruction:
        read its verified depth and active bindings
        check that its operation is private or a guardable primitive
        compute the widths after the operation
        choose the ordinary successors for a successful private operation
        for go and return, substitute the exact lexical destination
        record branch targets and the start of each basic block
        for each successor:
            decline if its width vector conflicts with an earlier incoming edge
            otherwise enqueue the first incoming vector
    require at least one accounted backward edge and a reachable completion
    check that completion can publish the required locations and packet
    return the path facts and a small summary
```

The worklist can process a point as soon as it has a width vector. The meeting rule is equality. A later incoming edge either agrees with it or excludes the function from this optimization. There is no iterative widening and no threshold controlling whether the proof converges. Reachable points bound the number of successful visits.

#### Packet effects to verify

- A literal, function, required argument or read appends one packet of width one.
- A simultaneous bind consumes one argument packet per destination. A multiple-value bind consumes one packet and fills missing values with NIL. Neither is a machine service on the private path if every destination is direct and local.
- `values n` consumes n primary values and appends one packet of width n. `one` projects its input packet to a primary. `drop` removes a whole packet.
- A supported call consumes the evaluated callee plus its one-value arguments and returns one value. `set` preserves the assignment expression's primary result.
- A conditional branch consumes the predicate. A normal lexical jump keeps the remaining prefix.
- A local `go` keeps the packet prefix at the target's verified depth. A local return keeps the prefix at the block's original depth and then delivers no packet for `discard`, one primary for `one`, or the original packet for `all`.
- `done` needs one result packet and no private destination record. All the active identities at this point must be publishable. Required parameters assigned inside the function must publish their final values, not their original arguments.

An outer expression may already have operands on its stack when a block starts. For example, the second operand of an addition can be a block containing a loop. A local return must leave the evaluated function and the first argument untouched. Requiring the prefix to be empty would rule out an important ordinary case. A regression should use a nonempty prefix and a return that abandons a partially evaluated nested expression.

## 5. Construct SSA using Mid's existing control objects

SSA stands for static single assignment. Each IR value has one definition. A loop usually needs a block parameter for a variable that has a different value on entry and after one iteration. The generated code below illustrates the accumulator and induction variable, omitting the word tags and guards.

```text
entry(n)
    jump compare(0, 0)

compare(i, s)
    if i >= n then jump finish(s)
    else jump body

body
    next_s = checked_add(s, i)
    next_i = checked_add(i, 1)
    jump compare(next_i, next_s)

finish(answer)
    commit(answer)
    request done
```

Use [MidControl](../../../../../../packages/mid/src/control.ts) and [SsaBuilder](../../../../../../packages/mid/src/ssa.ts). The latter specializes the toolkit's [VariableSsa](../../../../../../packages/toolkit/src/std/ssa.ts) for Mid types. Wasm already uses it in [translate.ts](../../../../../../apps/wasm/src/translate.ts). The second use here is a Lisp loop with private lexical variables and logical packet components. The API already supports the required construction. No new shared SSA framework is warranted.

### Probe the construction before relying on it

[01-ssa.mjs](../scripts/01-ssa.mjs) tests a nested SSA builder in a surrounding ordinary dispatcher. It was run through Gate before implementation. A successful edge carries an answer to a non-SSA label. A failed guard at index nine takes the fallback edge after nine iterations, which returns the sentinel −1 rather than the partial sum. The zero-iteration case produces zero. Both the unoptimized and optimized Mid program passed the SSA and Mid checks. The native handle reported 13,680 bytes on x64. The [scaled run](../sources/01-scale.txt) reached a late exit at index 1,114,111. The probe inspected `ssa.zero` to check that a missing definition had not silently turned into an integer zero.

The following conventions keep the generated graph correct.

1. The outer `MidControl` owns the PC dispatcher, request label and ordinary entry. Create the private builder after selecting PC zero. A continuation at another PC skips the private entry altogether.
2. Use logical variable numbers for direct lexical slots and packet components. A frame layout may reuse a physical slot for disjoint lifetimes. A logical binding must keep its own identity in the SSA construction. Frame argument, function and packet offsets remain the external ABI.
3. Create open labels for the private basic blocks before emitting forward branches or back edges. Make the ordinary fallback label known to the private builder with `adopt` if it is a destination of a private guard.
4. Emit `readVar` and `writeVar` at the current Mid block. A `branchOut` guard changes that block. Resolve forwarded values where a stored builder reference could outlive simplification of a trivial parameter.
5. Each internal edge must be recorded with the builder. `MidControl.goto` and `branch` do this when `ssa` is set. A direct jump to the outer final publication block can use the surrounding control because no private variable is read there.
6. Seal each open block only after emitting every incoming edge. An undeclared read is a compiler error in this representation. The default zero used by some other front ends is not a valid substitute for a missing Lisp binding. Exercise the missing-definition check before accepting the constructed region.
7. Apply `tk.std.verifySSA` and `verifyMid` before and after the selected pass plan. Keep both checks in the existing lowering function so ordinary code and the new region are reviewed together.

The simplest alternative is to keep every intermediate word in the existing native scratch array. That would allow the optimizer to reuse ordinary emission. A failed guard would then encounter partially changed slots and packet counts. Preserving an untouched copy or reconstructing stale flags would duplicate activation state. Private SSA gives explicit data dependencies and keeps tentative writes out of the host frame. Its cost is a larger generated function when the ordinary fallback is retained. Measure both the compile time and the linked bytes.


## 6. Check values before publishing anything

A Lisp Word in this implementation is a signed 64-bit lane. Fixnums have a zero low bit. The other words represent Lisp identities or other tagged values. The native entry can carry a non-fixnum through a variable without interpreting its payload. Numeric operations need the appropriate checks. The existing arithmetic lowering already has a rule for each supported operation. Reuse it.

- A function reference must be bound on the path that evaluates it. At an actual call, compare the evaluated callee with the current definition. Also require the existing `original` flag, which includes whether observation of the primitive is active. An inferred name alone proves neither condition.
- `EQ` tests two words for identity. `NOT` and `NULL` compare with the session's NIL. Numeric comparisons first check the operand tags. The truth value represented in Lisp is the world's T or NIL word.
- For addition and subtraction, the input and result sign bits determine overflow in the tagged representation. For multiplication remove the tag shift from one operand. The signed high product must equal the sign extension of the low product. Check every intermediate result of an n-ary operation.
- The generated integer operations must be total even on values that fail the tag check. No invalid memory dereference or trapping division can be justified by discarding the result later. Arithmetic that needs the general numeric tower remains on the ordinary path.

The tentative value can be used only on the success edge of its guard. All observed redefinitions, traced primitives and numeric violations return to the fallback before publishing any result. An invocation that reaches the last iteration and then overflows must compute the exact bignum result under ordinary execution. The guard is not a substitute for Lisp arithmetic.

### The two exits

```text
function entry with verified frame
   │
   ├─ other resume PC ─────────────────────────► ordinary dispatcher
   │
   └─ PC zero with an approved loop
           │
           ├── bad identity, tag, overflow or budget
           │         │
           │         └─ record a rejected attempt ─► ordinary PC zero
           │
           └── reached DONE with complete SSA values
                     │
                     ├─ write final active lexical locations
                     ├─ write packet zero with its actual count
                     ├─ record a successful attempt
                     └─ publish at DONE ─► observer ─► Machine.step
```

A suspended caller owns its own execution choice. A nested program activated through `onEntry` cannot change that choice. `native-transfer.ts` must include every required parameter and function cell used by an approved private entry in the projection of PC zero. The immediate-service shortcut must not bypass that attempted entry. Ordinary continuation projections retain their current scope. Without this change a correct loop could read a stale function pointer left by a previous invocation.

Use the existing header outcome for a whole-function kernel. A loop is also a guarded whole-function kernel, with a different static proof. The outcome is one on completion, minus one on a failed attempt, and zero when no attempt occurred. Ordinary fast-call and instruction counters describe the ordinary lowering. Do not add a second machine-level count for speculative arithmetic that never committed. The measured success criterion for an optimized body is one region stopping at `done`, with a complete packet and the expected values. The number of entry attempts is not by itself evidence of success.

### Example of late failure

Suppose `f(n, initial)` adds one to a lexical accumulator at each iteration. Its initial value is two less than the greatest positive fixnum. The first two operations succeed. The next addition needs a bignum. No lexical state is visible outside the current frame. No heap or special location has changed. At rejection, the ordinary body receives the original `n` and `initial`. It handles the promotion and remaining iterations normally. A test should also call the same compiled function again with a small seed to detect stale scratch flags.

Now replace the update by `(incf (car cell))` or pass the accumulator to a traceable user callback. Repeating the first two updates would be observable. This is why a failed arithmetic test can restart the first function but cannot justify treating the second function as private. A static negative example for each exclusion matters as much as the successful arithmetic check.

## 7. Implementation sequence and acceptance tests

### Work in the following order

1. Keep the expansion census and the SSA construction probe in this ticket. They distinguish a failure of the frontend from one in the Mid builder or the host interface.
2. Factor the existing primitive recognition and checked arithmetic into one location if a second emitter needs them. Provide a private loop analysis adjacent to `native-flow.ts`. Return a small summary for selection and retain the trusted control and width information only for lowering.
3. Connect `FunctionSites` and the callback in `native-sites.ts`. Re-check the selected proof at the Mid boundary. Expand the PC-zero projection and preserve ordinary service entries. Document the new variant where the current README describes `Native.specialize`.
4. Emit the guarded blocks using the existing dispatcher, function layouts and Mid control. Reuse existing arithmetic and the final publication code. Test success, bailout and the unsupported ordinary path before changing selection defaults.
5. Compile a realistic batch, a nested reduction, a data-dependent branch and the existing negative heap-write case. Compare direct evaluation, compiled-file installation, delayed linking and a restored image. Include both checking modes and both native targets. Exercise alternate Mid plans through `Native.plan`.
6. Measure isolated compilation and warm work through the existing uu timing protocol. Keep the previous native control selectable. Decide which policy to recommend from the data. An optimization that increases first-call latency might still be appropriate for a caller using the existing program-entry plan.
7. Run the app checkpoint and the historical replay. Check every affected source result and packet. Record generated size and timing as measurements, without requiring a particular assembly sequence.

### What each test can disprove

| Test family | Observable obligation |
| --- | --- |
| Counted forms and explicit local jumps | Distinct source expansions compute identical sums and reach a single final request on success |
| Empty range, first and last exits | The induction variable and final result match ordinary evaluation for zero and nonzero trip counts |
| Nested loops, joins, parallel updates | A back edge or branch cannot read a value defined only on another path |
| Return with an outer operand prefix | The prefix survives restoration of the block depth |
| Empty, single and multiple packets | Correct value count, ordering and NIL fill, including under `multiple-value-bind` |
| Overflow near a fixnum boundary | No wraparound, exact value from the ordinary tower and no double write |
| Rational, float and error inputs | Same result or condition as the ordinary application |
| Primitive redefinition, unbinding and tracing | The visible callee, tracing order and number of calls match an ordinary evaluation |
| User-defined same-name symbol | Package identity prevents accidental use of a standard arithmetic operation |
| Escaping closure, protected cleanup, special variable and store | Private entry declined, effects occur once |
| Attempt budget | A pure unbounded cycle reaches its ordinary service before the observer stops the test |
| Configuration and inspected graph | No eager policy callbacks, exactly one selection per offered candidate and rejection of forged facts |
| Re-entry and collection at publication | Caller-visible final variables and result packet remain valid across a collection |
| Saved and relocated programs | The new world guards its own function identities and observes later redefinitions |

Use an exact independent formula or an SBCL packet for reference when the result is defined by the portable language. The application VM provides an additional comparison for representation-specific inputs, including the chosen fixnum boundary. If a case uses implementation-dependent widths, compare its mathematical integer result. A VM/native agreement is useful but cannot independently validate a shared macro expansion.

### Boundary campaign after the first two complete timing rotations

The timing applications give strong evidence for their own inputs. They use positive counts and narrow products. An incorrect signed comparison or high word in a product can pass all of them. Exercise the following additional finite domain in the ordinary VM, native without the loop optimization, native with it, and the existing WebAssembly test link. Use the same Lisp definitions as input to SBCL. The reference is an independent host calculation with exact integers. A correct arithmetic result after fallback alone is insufficient to show that the guard worked, so observe the hit and miss outcomes as well.

Use the endpoints of the CTK immediate range `[−2^62, 2^62−1]` with their immediate neighbors on either side. The positive and negative square-root boundaries `±2^31` and their neighbors distinguish a signed product that just fits from one that needs the high half. Include 0, the additive identity, both signs of 1, the unit multipliers, and both signs of 2, the smallest nontrivial factors. This gives seventeen distinct inputs. Use every ordered pair because subtraction and directional comparisons are asymmetric.

Run zero, one and two iterations. These are the paths that skip the body, execute once and revisit an induction value. A result packet carries the computed value and an independent witness to the path selected by the comparison. Include repeated additions, subtractions and products, cancellation in a variadic operation, a product that becomes zero after its first partial result, adjacent comparisons, unary operations and a conditional update. Derive expected private eligibility from every actual arithmetic input and partial result. A number returned unchanged when a loop takes no iterations requires no arithmetic type guard. Distinguish numerical promotion from a cold branch that is never visited.

Do not give the host's width to SBCL as a type declaration. The comparison concerns exact mathematical values and control history, independent of SBCL's representation. Use the independent WebAssembly link from `apps/common-lisp/test/native-web.ts` so the same Mid arithmetic, including high multiplication and narrowing, is lowered a second way. Keep the campaign under the ticket's `scripts` and `gate` directories, recording the operation counts, hit and miss distributions and the exact workload digest.

### Measurement design

The earlier [numeric workload](../../../15/CTK-CL-016--general-common-lisp-native-compilation/scripts/40-program.lisp) calls `AFFINE-NORM` in its inner loop. That call is a deliberate negative control for whole-function eligibility. Include an arithmetically equivalent form with the expression in the loop body. Otherwise a report on a rewritten benchmark could imply an improvement in the application that was never measured.

Use the existing native link function to count linked bytes, links and actual invocations. Keep a fresh process and fresh Lisp world for each policy in each order. Rotate the policy list through every starting position so that each strategy occupies every position once. Record the ordered runs. Use the existing calibrated repetition method from [the earlier workload driver](../../../15/CTK-CL-016--general-common-lisp-native-compilation/scripts/41-measure.py). The independent final batch checks a checksum and the logical call count. Separate compilation, loading, first use and repeated application work. The reference is an SBCL compilation of the same Lisp computation and its own calibrated batch. Record the actual loaded SBCL version.

Report paired elapsed time and CPU time per invocation, peak resident memory, loaded image size where measurable, and fast path hit and miss counts. Record ordinary requests and linked bytes separately for CTK. Include cold costs in any estimate of the number of calls needed to repay the extra compilation.

```text
extra_setup = setup_with_loop - setup_control
saving_per_call = time_control - time_with_loop
if saving_per_call > 0:
    first_amortized_call = ceiling(max(0, extra_setup) / saving_per_call)
else:
    report that this observation provides no positive recurring saving
```

The quotient is a workload-specific estimate. Measurement noise is visible in repeated paired results. It is unsuitable as a universal threshold for the compiler. The existing builder policy should allow an author to choose this optimization consciously after seeing the cost on their actual input.

### Commands for reviewing the probes

Use the worktree root. These are local Gate correctness checks. Actual timed runs go through `tools/bench/uu.sh` on the scheduled host. See the [diary](../log/01-implementation-diary.md) for commands and the exact trees used before the implementation.

```sh
t=ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp
npm run -s gate -- link "$t/gate/50-scalar.ts"
npm run -s gate -- test --here --base 1d36da4 \
  --also cl/scalar-probe --suites cl/scalar-probe
npm run -s gate -- unlink 50-scalar.local.ts

npm run -s gate -- link "$t/gate/51-ssa.ts"
npm run -s gate -- test --here --base 1d36da4 \
  --also cl/scalar-ssa --suites cl/scalar-ssa
npm run -s gate -- unlink 51-ssa.local.ts
```

## 8. What the deployed program did

### Verification

The [new tests](../../../../../../apps/common-lisp/test/native-loop.test.ts) include late integer failure with activation inspection, incorrect proof rejection, package identity, redefinition of a primitive before and after an unexecuted branch, collection on publication, WebAssembly linking, delayed compilation and restoration. They run as part of the application. The [checkpoint](../sources/cl022-checkpoint.txt) on tree `1a31d7934838ee44` executed all 370 items. Common Lisp ran 823 tests in each mode on each machine. The [historical comparison](../sources/cl022-historical.txt) passed all 155 items, with 135 run and 20 prior proofs. The [workload check](../sources/cl022-cross2.txt) ran six items from scratch. The two hosts ran the new eleven tests under each checks mode and x64 completed the CL-016 and CL-022 programs together with the independent SBCL comparisons.

### Independent boundary results

[The signed campaign](../scripts/05-edges.mjs) ran ten definitions over the 17 × 17 ordered operands and three trip counts described earlier. The result of a call is a pair. Its first field is the final value. Its second field encodes the comparison outcomes along the path. The driver derives both fields and each expected guard outcome independently. [The SBCL run](../sources/05-sbcl.txt) executed all 8,670 calls from the same generated definitions. The [Gate verdict](../sources/cl022-edges-remote.txt) records three fresh jobs.

[The x64](../sources/05-x64.txt) and [arm64](../sources/05-arm64.txt) observations include both checks modes, VM execution, ordinary native calls, the new native path using standard Mid and the WebAssembly path using baseline Mid. Each optimized deployment recorded 6,315 successful attempts and 2,355 misses. Each implementation agreed with the full set of exact mathematical and control-path answers.

A useful pair of controls is cancellation and multiplication by zero. In the cancellation program `(+ x y (- y))` the exact result is the original `x`. Computing either the negation or a partial sum may exceed the immediate range. In `(* x y 0)` the final value is zero even when the first product overflows. The respective programs declined private execution in 232 and 320 of their 867 calls. An assertion on the final value alone would have missed an optimizer that ignored the intermediate widths. [The auditor](../scripts/05-audit.py) rechecks the program digest, answer counts and guard distributions in the [comparison](../sources/05-audit.txt).

### The two measurements

Use [the workload](../scripts/03-workload.lisp), [the rotation](../scripts/03-paired.py) and [the independent reader](../scripts/04-summary.py). Each measurement has 928 records from 52 processes. Six rotating orders contain two builds and six execution workers each. A final set of four processes measures instrumented stages separately. They identify compiler revision `8599848+` and source SHA-256 `d7913057f5955fc19fe5f3cfcab08e20b8d3e4208e0c68427d8c5764333c48e3`. Node was 24.18.0 and SBCL was 2.1.11.debian.

- [First rotation r9877](../sources/cl022-guarded.txt), [machine state](../sources/cl022-guarded.state.txt), [records](../sources/cl022-guarded.jsonl), [summary](../sources/04-guarded.tsv). The other CPUs in the timing CPU's cache group were 2.5% to 9.1% active. The 256-element inline program took 6.109 µs in the optimized configuration, compared with 3,435.353 µs for ordinary native execution.
- [Repeat r9883](../sources/cl022-repeat.txt), [machine state](../sources/cl022-repeat.state.txt), [records](../sources/cl022-repeat.jsonl), [summary](../sources/04-repeat.tsv). Neighbor activity was 0.1% to 1.0%. The timing service reported 372 seconds of work on CPU 15. The tables below use this run. The first run remains available to illustrate the magnitude of host variation.

The test protocol starts the compiler as a separate process and writes a real file. It checks the file in another process. The first application request always calls the inline function for a single element. Each order alternates the remaining inputs forward and backward. A request for a larger input can therefore follow an earlier invocation of the same function. Treat that request as first for the input. In particular, it is not a new cold process. The batch calibration aims to reduce the contribution of the larger of a millisecond timer quantum and the median protocol round trip to less than one percent. After calibration the driver asks the worker to collect and measures a fresh batch of the selected length. Its elapsed time includes one command and reply. Each CTK iteration uses `Machine.call` and extracts the integer answer in the host. SBCL performs its loop in Lisp.

### Compilation, loading and first use

CTK wrote 24,576 bytes in 26.80 ms of elapsed build time, with 25.03 ms of measured CPU. SBCL wrote 5,546 bytes in 6.62 ms of elapsed time with 6.51 ms of CPU. The CTK file is the serialized program and literals. CTK generates native instructions at installation or first use. Reading the build column alone therefore omits most of the cost of targeting native code.

| Median observation | VM | Ordinary | Combined | Entry | Baseline Mid | SBCL |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Program startup, ms | 792.35 | 797.05 | 787.54 | 783.46 | 793.27 | 11.88 |
| Load, ms | 13.52 | 768.17 | 983.94 | 13.66 | 1,047.66 | 0.26 |
| Load CPU, ms | 11.78 | 596.86 | 807.74 | 11.94 | 876.04 | 0.23 |
| Load plus first inline request, ms | 14.92 | 769.19 | 984.36 | 282.80 | 1,048.14 | 0.29 |
| Peak RSS over worker, MiB | 148.92 | 195.56 | 267.70 | 236.76 | 270.19 | 43.68 |
| Linked bytes at load | 0 | 127,984 | 132,080 | 0 | 132,080 | Different format |

The entry policy linked eight programs and 118,400 bytes over the subsequent first requests. The two eager native policies linked nine programs at load. These byte counts include the target allocation convention. They do not measure the number of instructions retired.

The instrumented native build gave 114.75 ms of self time to `allocate+emit` in the ordinary configuration and 214.10 ms in the combined configuration. The `mid` stage itself rose from 25.63 ms to 49.97 ms. Allocation and emission grew more expensive as expected from the additional control flow. The independent assembly times moved in the opposite direction. There is just one instrumented run per policy, so these figures suggest places to investigate. They do not supply a stable cost model for each pass.

### Program behavior and cost

These are median steady elapsed microseconds per invocation. The [table of ranges](../sources/04-repeat.tsv) includes first requests, batch sizes, CPU, Lisp allocation, collections, instruction and word counts and paired ratios. Decimal places distinguish the measured values without implying equivalent precision across the workers.

| Workload | VM | Ordinary | Combined | Entry | Baseline Mid | SBCL |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Inline norm, 1 | 19.55 | 21.69 | 3.242 | 2.859 | 2.853 | 0.0158 |
| Inline norm, 16 | 206.85 | 185.70 | 3.324 | 3.357 | 3.456 | 0.145 |
| Inline norm, 256 | 3,204.53 | 2,842.84 | 5.024 | 5.461 | 5.568 | 2.106 |
| Norm through helper, 256 | 3,670.70 | 3,834.10 | 3,959.44 | 3,613.85 | 3,717.52 | 2.648 |
| Triangular, 256 | 1,546.65 | 1,666.92 | 3.723 | 3.529 | 3.940 | 1.296 |
| Nested sum, 256 | 218,058 | 331,622 | 117.111 | 116.946 | 125.785 | 114.462 |
| Raster, 256 | 4,111.28 | 4,719.05 | 5.603 | 5.179 | 5.848 | 2.778 |
| Late promotion, 256 | 1,382.26 | 1,884.25 | 1,871.80 | 1,866.33 | 1,814.64 | 1.286 |
| Visible store, 256 | 2,821.49 | 4,470.15 | 4,526.79 | 4,838.26 | 4,744.14 | 1.170 |

The ordinary inline norm at 256 took 1,798 native invocations. The new path takes one. The nested case fell from 197,894 to one. The raster case fell from 2,922 to one. The helper case continues to take 2,054 invocations despite completing 256 specialized arithmetic kernels. The arithmetic in the callee was already cheap relative to invoking it and returning through the caller. A general claim about Lisp performance would be unjustified. The visible store remains ineligible. The late promotion attempts the new path, records one miss, then performs the original 1,287 native invocations.

Subtracting the per-order load times gives a median additional cost of 209.11 ms for this module. This differs from subtracting the column medians. Charging the whole increment to a single repeatedly called function, the paired crossing counts for the inline norm at 256 ranged from 29 to 85 calls, with a median of 69.5. At length 1 they ranged from 4,070 to 12,841. All six orders repaid the extra load on one nested sum. For the helper only two orders showed a positive steady saving. For promotion and stores it was three orders each. These controls supply no stable basis to expect an eventual gain. This load-only calculation excludes isolated first-use costs, process startup and artifact construction. The latter two have the same protocol for the two eager CTK variants.

Use the following offline reduction to verify the medians. It samples no clocks.

```sh
t=ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp
python3 "$t/scripts/04-summary.py" "$t/sources/cl022-repeat.jsonl" |
  diff -u "$t/sources/04-repeat.tsv" -
```

## Later

- **Interprocedural arithmetic inlining.** A statement about an arbitrary user function needs a definition identity, dependency tracking and a proof of its effects.
- **Effects within optimized loops.** A mid-loop resume needs a materialization map for live words, private control records and the exact next operation.
- **Dynamic packet widths.** Measure candidates declined for incompatible joins before extending scratch and SSA storage.
- **Asynchronous interruption.** A backward-edge limit bounds one speculation. It is not a general cancellation protocol for the synchronous Lisp runtime.
- **Vector operations.** Contiguous storage, aliasing and bounds evidence require a separate study of array kernels.
