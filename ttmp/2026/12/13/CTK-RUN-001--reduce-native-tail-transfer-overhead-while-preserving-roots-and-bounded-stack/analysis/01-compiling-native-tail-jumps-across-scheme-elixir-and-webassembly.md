---
Title: Compiling native tail jumps across Scheme, Elixir and WebAssembly
Ticket: CTK-RUN-001
Status: active
Topics:
    - backend
    - testing
DocType: analysis
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://packages/backend/src/common/entries.ts
      Note: Jump eligibility and stack reservations
    - Path: repo://packages/run/src/native/runtime.c
      Note: Request ownership, reentry and exception roots
    - Path: repo://packages/run/test/tail.test.ts
      Note: Execution and trap tests
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T23:45:17.813625305-05:00
WhatFor: ""
WhenToUse: ""
---

# Compiling native tail jumps across Scheme, Elixir and WebAssembly

A compiled version of the Chapter 5 compiler in *Structure and Interpretation of Computer Programs* makes 6,079 tail transfers while compiling and executing a guest program that computes 6 factorial. The correct result is 720. Before CTK-RUN-001, each of those transfers allocated a request in the native runtime. Reusing buffers reduced that count to 18. It left most of the execution cost in place.

The rest of the cost was concentrated in the calling convention. The native implementation could receive a function's arguments in registers, copy them to an array, recover them into registers and then construct another array for the next procedure. The new backend can prove when a whole chain of calls can preserve its original return address and pass the arguments directly. On that workload the median time per invocation fell from 566.89 to 198.15 microseconds on the same x64 host. This article develops the proof and examines the costs of each part of the change.

## A call that has no local continuation

Consider two Scheme procedures.

```scheme
(define (forward f n)
  (f n))

(define (answer f n)
  (+ 100 (forward f n)))
```

When `forward` calls `f`, its only remaining task is to return whatever `f` returns. The caller `answer` still needs to add 100. If the code for `f` can use the return address originally supplied by `answer`, that address describes exactly the continuation it needs.

Now suppose `f` transfers to a third procedure and that procedure transfers back to `forward`. Repeating the cycle any number of times must use a bounded amount of control stack. Identifying a direct recursive self-call and converting it to a loop handles only one subset of this requirement. Mutual recursion and calls through procedure values require an agreement between separately compiled functions.

CTK represents these cases with `tail.call` and `tail.call_indirect` in Mid. [Scheme](https://github.com/go-go-golems/compiler-toolkit/blob/main/apps/scheme/src/lower.ts) can emit both forms. The [Elixir lowerer](https://github.com/go-go-golems/compiler-toolkit/blob/main/apps/elixir/src/mid/lower.ts) emits direct tail calls. The [WebAssembly translator](https://github.com/go-go-golems/compiler-toolkit/blob/main/apps/wasm/src/translate.ts) translates `return_call` and `return_call_indirect` into the same instructions. The instruction is followed by a placeholder return to satisfy the block structure of Mid. The actual control transfer never resumes to evaluate a local continuation.

## The general native protocol

CTK supports imported functions, calls between module instances, mutable tables, vector parameters, multiple results and nonlocal traps. The [native runtime](https://github.com/go-go-golems/compiler-toolkit/blob/main/packages/run/src/native/runtime.c) handles the general case using a driver that iterates over requests.

1. An ordinary entry makes its argument slots available and invokes a raw body.
2. A body finishing with a tail call requests storage for the target's parameters and results. A checked indirect transfer first resolves its table entry.
3. The body fills the request and returns through its own epilogue.
4. The driver activates the replacement request and invokes its target.
5. Once there is no successor, the driver copies the final result back to the original slots.

The driver can call any number of successors without retaining a new native frame for each one. Its cost is the work performed on every transfer. That work includes signature traversal, allocation, storing arguments into slots and loading them again in the next entry.

### Measuring storage demand

A slot is an eight-byte word. A vector uses two slots. The same array is used first for parameters and then for results, so its capacity must be at least the larger of the parameter and result word counts. Instrumented one-shot runs measured the size of each request and the number simultaneously live. The counts below come from [the diagnostic run](https://github.com/go-go-golems/compiler-toolkit/blob/main/ttmp/2026/12/13/CTK-RUN-001--reduce-native-tail-transfer-overhead-while-preserving-roots-and-bounded-stack/sources/request-counts.jsonl).

| Program | Direct | Indirect | Total requested words | Largest request in words | Peak simultaneous requests | Allocations with reuse |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Fibonacci | 0 | 0 | 0 | 0 | 0 | 0 |
| Prime stream | 181 | 119 | 895 | 6 | 15 | 30 |
| Metacircular evaluator | 471 | 80 | 2,441 | 11 | 9 | 25 |
| Chapter 5 compiler | 2,627 | 3,452 | 41,133 | 10 | 11 | 18 |

The prime stream makes fewer calls than the compiler but has a higher simultaneous demand. An ordinary call made while a tail chain is active can suspend that chain. Its own driver can then begin a new sequence of transfers. A single reusable argument buffer could overwrite the suspended caller's data.

### Which storage can be reused?

Each request has an ownership state. A pending request belongs to a body preparing a transfer. An active request belongs to a driver invoking a target. A spare request contains no live words. Only the first two states participate in exception tracing.

Suppose request A is active. Its callee prepares B while A is still live. Only when the callee returns can the driver retire A and activate B. A is now available as a spare. A later request C can reuse A if its capacity suffices. If C needs more space, the allocator replaces that spare with a larger buffer. In the compiler example the active population reached eleven requests and seven replacements increased capacity, accounting for all eighteen allocations.

A reused buffer records both its capacity and its current slot count. The implementation clears the requested words and scans only those words. This distinction prevents a previous wide signature from retaining an obsolete exception reference during a subsequent narrow call.

The spare list belongs to the current thread and lasts through nested drivers. The outermost driver releases it. A nonlocal trap can skip the driver epilogues, so `ctkw_call` saves and restores the active chain, pending request and depth. During host reentry a suspended pending request becomes part of the visible root chain until the nested invocation returns. The collector must still be able to find its references.

## A first result and a second question

In [run r5748](https://github.com/go-go-golems/compiler-toolkit/blob/main/ttmp/2026/12/13/CTK-RUN-001--reduce-native-tail-transfer-overhead-while-preserving-roots-and-bounded-stack/sources/tail-pool.jsonl), the original runtime took 562.47 microseconds per invocation of the compiler workload. Reusing the buffers reduced that median to 483.37 microseconds. The experiment also compiled a diagnostic variant that converted cross-procedure tail transfers into ordinary calls, while keeping self-loops intact. It took 204.78 microseconds.

The control is useful because these four chosen inputs have finite, manageable recursion depths. It would exhaust the stack on sufficiently deep inputs. Its advantage identifies a remaining cost associated with the complete transfer protocol. It does not isolate any one instruction or prove how much time each wrapper consumes. The next experiment therefore removed the protocol entirely where the native ABI allowed it.

## Proving that a jump is sufficient

The [shared entry planner](https://github.com/go-go-golems/compiler-toolkit/blob/main/packages/backend/src/common/entries.ts) examines the complete Mid module before instruction selection. A single direct edge to a local target is insufficient evidence. If a back edge goes through a public entry that starts another driver, each circuit of a recursive cycle could add a frame. The planner currently chooses a single strategy for the entire module.

For the jump strategy, tail results must use the ordinary zero-result or single-result convention. Multiple results require a hidden result-area pointer. Imported tail targets require the general driver. Indirect jumps require private local tables, and the optimization is conservative about explicit table operations and escaping function references. An index still undergoes the same bounds, null and canonical type checks as an ordinary indirect call. A wrong signature and an uninitialized element continue to produce distinct traps.

The remaining question is whether the next callee's stack arguments fit. x64 uses six general argument registers. AArch64 uses eight. Both have eight floating-point or SIMD argument registers under this convention. Excess scalar arguments take eight bytes each. Excess vectors take sixteen. The planner counts these spaces using the corresponding register descriptions.

### A narrow-to-wide transfer

Suppose a two-integer procedure calls a nine-integer procedure in tail position. On x64 the first procedure has no incoming stack arguments and the second needs three words, or 24 bytes. On AArch64 it needs one word, or eight bytes. Simply writing above the current frame would overwrite the original caller's storage.

Let A be the largest stack-argument area required by any tail target in the module. When an ordinary local call enters a tail source whose own signature requires less than A, its caller reserves at least A outgoing bytes. The same reservation applies to ordinary indirect calls. Every subsequent tail transfer can reuse that area. The allocation occurs once per ordinary caller frame.

```text
ordinary caller reserves A outgoing bytes
  call narrow(index, n)
    place wide's stack operands into the caller's reserved area
    restore narrow's frame
    jump to wide
    restore wide's frame
    jump to narrow
    ...
  return to ordinary caller with one result
```

The first ordinary call establishes a sufficient area by construction. Each tail jump uses at most A bytes, restores its frame and preserves the continuation. Induction over the number of transfers gives a bounded stack for the chain. The first caller may itself be outside the module. If a narrow tail source is exported or used as a start function, that caller cannot be assumed to supply any private space. The planner then retains the runtime protocol. The same restriction applies to potentially escaping table targets.

### Emitting the transfer

The selectors reuse ordinary call argument assignment. Stack stores address the incoming area of the current function. The other arguments use the existing precolored register copies. A machine terminator keeps those registers live until the transfer and eliminates the Mid placeholder return.

The [x64 emitter](https://github.com/go-go-golems/compiler-toolkit/blob/main/packages/backend/src/x64/emit.ts) releases the frame, restores callee-saved registers and emits a jump. For a checked table transfer, the function object remains in `rax`. The [AArch64 emitter](https://github.com/go-go-golems/compiler-toolkit/blob/main/packages/backend/src/a64/emit.ts) restores the saved registers, including the link register where applicable, and branches directly or through `x9`. The module-local proof preserves the pinned memory base. A streamed x64 compilation can receive element segments after the first body has been emitted. It lacks the complete-module proof and therefore uses the reusable driver.

This mechanism also preserves an important ordering constraint for moving garbage collection. The Mid root pass releases a tail frame's shadow slots before the transfer. The backend changes how the transfer occurs after those instructions. It does not move the safepoint or discard a suspended ordinary caller's saved roots.

## The paired experiment

[Run r5751](https://github.com/go-go-golems/compiler-toolkit/blob/main/ttmp/2026/12/13/CTK-RUN-001--reduce-native-tail-transfer-overhead-while-preserving-roots-and-bounded-stack/sources/tail-jump.jsonl) compared four variants built from the GC-enabled Scheme frontend. Each program used a common batch size. The variants rotated through all four positions over four rounds. Each invocation went through the existing native host protocol, and the harness checked every returned value against the recorded GNU Guile answer. Compilation and host-side answer validation occurred outside each timed interval. The measurements include process startup, protocol I/O and repeated main invocations. Separate instrumented executions supplied the allocation counts.

| Program | Batch size | Original µs | Reuse µs | Native jumps µs | Finite ordinary calls µs | Change from original |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Fibonacci | 65,536 | 11.70 | 11.82 | 11.80 | 11.77 | +0.8% |
| Prime stream | 32,768 | 37.38 | 33.96 | 17.81 | 19.07 | −52.3% |
| Metacircular evaluator | 65,536 | 48.56 | 40.54 | 18.02 | 18.50 | −62.9% |
| Chapter 5 compiler | 2,048 | 566.89 | 483.68 | 198.15 | 204.41 | −65.0% |

Each time is the median batch duration in milliseconds multiplied by 1,000 and divided by the batch size. The jump variant made zero native transfer requests on all four programs. For the compiler, its four observations ranged from 197.67 to 198.70 microseconds. The ordinary-call control ranged from 203.93 to 205.56. Fibonacci has no dynamic cross-function tails. Its original range of 11.62 to 11.85 microseconds overlaps the jump range of 11.66 to 11.85. The measurements do not resolve a meaningful change for this case.

The earlier investigation recorded 189.46 microseconds for an older compiler workload before the Scheme heap and precise root-stack work. The current jump result is still higher than that historical number. The paired result addresses the cost of the transfer path under the current runtime. It does not establish that all other compiler costs have remained constant. These are x64 measurements of four Scheme programs. Elixir and Wasm can use the same mechanism, but their speedups and AArch64 timings remain unmeasured.

## Correctness as an independent experiment

The [native tests](https://github.com/go-go-golems/compiler-toolkit/blob/main/packages/run/test/tail.test.ts) exercise a long alternating chain from a narrow procedure to a wide procedure through a table, and directly back. The original caller performs arithmetic on the returned result, so preserving the outer continuation is observable. Another test rearranges nine vector arguments and verifies the ninth in the callee. A separate import between two instances returns two vectors through the runtime's result slots.

The [driver probe](https://github.com/go-go-golems/compiler-toolkit/blob/main/packages/run/test/tail-driver.c) isolates exception retention. It prepares a successor, forces a reentrant host trap and checks that both suspended requests survive with the correct owner. It then excludes conservative stack matches so that the active slot must keep the retained exception alive. Temporarily removing the active slot scan caused the retention assertion to fail with toolkit checks both disabled and enabled. Restoring that scan returned the tests to passing. This experiment verifies that the test can detect a specific loss of a live reference.

The final focused x64 gate passed 31 backend tests and eight runtime tests in each checking mode, plus both typechecks. The full shared checkpoint, r5763, was submitted for 2,179 items on both hosts. That request covers the native spec suite, compiler clients, GC stress tests and real-world programs. Its result is tracked separately from the measurements.

## Limits and next measurements

The module-wide proof deliberately forgoes some eligible edges in mixed programs. A single imported tail can keep unrelated local chains on the reusable driver. A wide private target can also increase the frame reservation of unrelated callers. A follow-up can measure the frequency and cost of both effects before introducing a finer analysis of strongly connected components.

The central result is the separation of two runtime costs. Reusing request storage reduces allocator traffic for the general ABI. Eliminating the transfer protocol for provably compatible chains removes an additional cost that remained after reuse. A frontend expresses the required continuation once in Mid. The backend then chooses a native implementation with an explicit stack and visibility argument.
