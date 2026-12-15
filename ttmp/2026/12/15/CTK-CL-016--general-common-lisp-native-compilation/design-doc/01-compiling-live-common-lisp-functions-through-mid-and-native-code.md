---
Title: Compiling live Common Lisp functions through Mid and native code
Ticket: CTK-CL-016
Status: active
Topics:
    - frontend
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/backend.ts
      Note: Existing backend contract
    - Path: repo://apps/common-lisp/src/world/machine.ts
      Note: Current call and unwind protocol
    - Path: repo://apps/common-lisp/src/world/numeric.ts
      Note: Guarded arithmetic pilot
    - Path: repo://apps/scheme/src/lower.ts
      Note: Second root protocol
    - Path: repo://packages/mid/src/opt/gcroots.ts
      Note: Precise root semantics
    - Path: repo://packages/run/src/native/instance.ts
      Note: Persistent native execution
ExternalSources: []
Summary: General native execution with live Lisp activations
LastUpdated: 2026-12-15T10:05:22.390672981-05:00
WhatFor: Plan resumable lowering and host resource ownership before RET5.
WhenToUse: Read before revising the design and starting implementation.
---

# Compiling live Common Lisp functions through Mid and native code

## Compile one function without changing its meaning

A Common Lisp function can return several values, capture variables that outlive its caller, and call another function whose definition changed after compilation. The native compiler must retain these behaviors when the processor executes machine instructions. This chapter follows a call through the existing virtual machine (VM), then specifies what the native compiler must produce to execute the same call.

Consider a function that increments a private counter and reports the new number through a function supplied by its caller. A closure contains the compiled function and references to the variables it captures. The captured N below must reside in a shared, mutable location because the returned lambda changes it on each invocation.

```lisp
(defun make-counter (n)
  (lambda (notify)
    (incf n)
    (unwind-protect
         (values n (funcall notify n))
      (note-finish n))))

(defparameter *seen* nil)
(defun note-finish (x) (push x *seen*))
(defparameter *next* (make-counter 40))
(funcall *next* #'1+)
(catch 'stop
  (funcall *next* (lambda (x) (throw 'stop (values x :stop)))))
```

The first call returns two values, 41 and 42. The next returns 42 and `:STOP` through CATCH. The final contents of `*seen*` are `(42 41)`. Each invocation updates the location once and executes the cleanup once. [VALUES](https://www.lispworks.com/documentation/HyperSpec/Body/f_values.htm), [CATCH](https://www.lispworks.com/documentation/HyperSpec/Body/s_catch.htm) and [UNWIND-PROTECT](https://www.lispworks.com/documentation/HyperSpec/Body/s_unwind.htm) determine these observations. Treat this as a proposed regression fixture. The code below describes the design, not a claim that a general native executable exists yet.

**Supported domain.** Target trusted synchronous programs accepted by the verified Core compiler at implementation time. Include every expression kind in that revision, all lambda-list defaults, recursive closures, arbitrary result counts within the runtime's documented limits, dynamic bindings, conditions, restarts, generic dispatch, file-loaded code and nonlocal exits. Use Linux x86-64 and AArch64 with the repository's native toolchains. Compile user functions and top-level initializers. The runtime may implement operations such as allocation, class migration and handler invocation. Require generated code to implement control flow, value movement and fast operations in real functions, including functions that call those services. Calling an evaluator with an entire function as data would leave this objective untested.

Core is the compiler’s tree of resolved expressions. A nonlocal exit moves control to an enclosing destination, possibly across function calls. A condition describes a situation detected by the program. A restart supplies an available recovery operation. Generic dispatch chooses methods from the classes of the actual arguments.

This initial plan is grounded at `ca43b40`. Before implementation read the outcomes of CL-013 through CL-015, RET3 and RET4. Update this document's activation layout, object kinds, class revision rules and service list. Record the live Core and VM variants, run the counter in the VM through Gate and keep its phase and effect history under this ticket. Resolve any differences before coding.

## What is already compiled

An intermediate representation (IR) records operations and their operands before machine code generation. The language-specific Core IR distinguishes variable identities, result demand, source spans and control destinations. Bytecode makes those operations executable as instructions in a VM. Mid is a different IR in this repository with scalar operations, explicit control flow and multiple machine targets. A compiler can use the Core information before lowering it to Mid. Bytecode and Mid have separate consumers.

Read these files under `apps/common-lisp/src/world/` in order.

| File and entry | Property the new compiler must preserve |
|---|---|
| `session.ts`, `Session.process` and `Session.load` | Source and relocated code can reach a backend with an already verified Core. Running macro expansion again could repeat effects. |
| `core.ts` and `analyze.ts`, `verifyCore` | A lexical binding ID is a number. A Lisp Word is a signed 64-bit bigint. An expression's context asks for one value, all values or none. |
| `bytecode.ts`, `bytecodeCompiler` and `fromCore` | Both graphs expose `core` and `bytecode`. The compiler makes assigned captures indirect and reserves cells needed by recursive definitions. |
| `machine.ts`, `Machine.invoke` and `roots` | A closure supplies a lambda ID, a code pool and captures. The pool is a heap vector anchoring literals and linked resources. The active frame records arguments, slots, packets and control state. |
| `heap.ts` and `world.ts` | A handle is a stable word identifying an allocation through a table. Collection can move the allocation. A handle survives collection only while reachable. A global function cell has a revision and a current value. |
| `backend.ts`, `numeric.ts` and `kernel.ts` | The optional numeric backend recognizes pure bounded arithmetic. Its executable accepts evaluated words and can decline before any effect. |

In the present implementation `Executable.invoke(id, args)` sees neither the closure's captured locations nor an active frame. Its possible answers include a result array and `undefined` for a declined call. The array `[]` is a successful return of zero values. Native code for the counter must see the cell containing N, suspend in NOTIFY, and resume cleanup even if no ordinary answer arrives. Adding a larger argument list to the pure function interface does not supply a continuation, the record of where execution must continue.

The [RET2 experiment](../../../14/CTK-CL-RET2--review-lisp-optimization-and-toolkit-reuse/sources/ablation-summary.txt) found that two reduced pass plans both produced 1,302 Wasm bytes on 22 selected definitions. On three held-out definitions they produced 181 and 173 bytes. These are compiled sizes for arithmetic. They give no native speed estimate for a callback or a collecting call. Preserve the experiment's use of distinct selection and evaluation programs.

## One execution contract for mixed frames

An activation is the per-invocation state of a function. A continuation identifies the block that can resume an activation after a service completes. The VM already maintains a stack of activations and dynamic control records. Make it the owner for bytecode and native activations. Give generated code a bounded interval of execution and an explicit result describing its next action.

```text
one verified Core and shared binding analysis
        |                               |
  verified bytecode               Lisp control blocks
        |                         + root and resume maps
        |                               |
        |                         Mid -> native module
        v                               v
   VM activation                  native activation
        \                               /
         Machine driver and control records
                  |
     runtime services in the same World
     heap, calls, handlers, dispatch, debugger
```

A native activation need not leave a processor stack frame suspended while the VM runs a callback. Its compiled entry takes a resume label and the words needed there. On an operation requiring the host it writes the live values and a request, then returns. The driver handles the request and resumes the selected activation. Bytecode calls can therefore enter native code, and native callers can enter bytecode or another native function. Neither path recursively invokes `Session.evaluate`.

Proposed internal contract, written as abbreviated TypeScript. The actual result and transfer records should reuse the types in `machine.ts` as they evolve.

```ts
type Exit =
  | { kind: 'return', packet: Word[] }
  | { kind: 'call', fn: Word, args: Word[], resume: Label }
  | { kind: 'service', site: Site, inputs: Word[], resume: Label }
  | { kind: 'transfer', transfer: Transfer }

interface Code {
  enter(closure: Word, evaluated: readonly Word[]): Activation
  step(frame: Activation, incoming: Word[]): Exit
}
```

Keep code selection on the linked unit. Choose an entry before binding defaults, with enough information to distinguish ineligible functions from failed assumptions about these arguments. `enter` receives the actual closure. Reuse `Machine.arguments` for suppliedness, keyword handling and rest values. Default expressions still execute in their defined order and environment. Implement the existing pure arithmetic specialization as a lowering of proven regions within the general path once it reproduces the RET2 observations. Remove the superseded optional invocation convention and its call sites together. No compatibility switch is needed.

The simplest fallback would invoke bytecode from the beginning on any failed guard. It works in the pure pilot. In the counter, after writing 41 the same fallback would increment N again. Use an alternate successor at the failing operation with the exact live inputs. For instance, the integer addition can branch on tags and checked overflow to a generic arithmetic call, then join before a single store. Invalidate assumptions about a function at the point of its use, including after a callback. [FDEFINITION](https://www.lispworks.com/documentation/HyperSpec/Body/f_fdefin.htm) accesses the current global definition. A retained closure still refers to its original pool.

## Lower a real call

Introduce a small Lisp-specific control-flow IR between Core and Mid. A block takes typed parameters, performs operations in order and terminates with a branch, a service request or an exit. Put the VM's existing binding-layout analysis before the split into consumers. Reuse the toolkit's IR construction, verification and pass facilities. A separate hand-built optimizer for integer expressions would duplicate Mid. Direct emission to Mid would force the compiler to reconstruct Lisp value demand, live captured cells and cleanup edges from scalar operations.

Here is the counter's inner lambda in proposed pseudocode. Each `await` marks a resumable edge in generated code. It does not require JavaScript promises.

```text
entry(cell, notify):
    old = await readCell(cell)
    next = checkedIncrementOrGeneric(old)
    await writeCell(cell, next)
    enterProtect(cleanup)
    first = await readCell(cell)
    argument = await readCell(cell)
    answer = await call(notify, [argument], one)
    protectNormal([first, answer], cleanup)

cleanup(pending):
    finish = await lookupFunction(NOTE-FINISH)
    x = await readCell(cell)
    await call(finish, [x], discard)
    resumePending(pending)
```

The reads of the captured location illustrate the evaluation points. The first result of VALUES is saved before NOTIFY runs. Cleanup reads the location after it runs, so a callback that recursively invokes the counter can change the observed value. Retain the dynamic destination and pending packet in the machine's rooted control record. On THROW, the driver finds the established destination, records the pending transfer, runs intervening cleanup blocks and restores bindings before delivery. A transfer initiated inside a cleanup can replace the pending one. The existing bytecode unwinder provides this behavior. Compile the control operations against it. Propagating a host exception through every frame first would lose live condition and restart contexts.

For a concrete suspension map, take the call to NOTIFY. The frame keeps a tagged cell handle for cleanup and the tagged value 41 for the first result. The outbound call owns NOTIFY and the argument 41 until the callee takes them. A resume label for the ordinary answer and a cleanup destination are raw control indices. The collector visits the tagged words, never the indices. A throw uses the cleanup destination instead of the ordinary label, so liveness calculated only along ordinary returns would miss the cleanup's cell use.

Implement a verifier before selecting Mid instructions.

- Check join parameters against every incoming edge. Distinguish tagged words, raw integers, predicate bits, packet lengths, local slot indices and control identities. Each continuation must accept its documented incoming result demand.
- Derive liveness by a backward fixed point over ordinary and exceptional successors. Protect values used only by cleanup, handler or debugger paths. Include request operands whose final use is inside the service.
- Assign stable frame slots to values live across a suspension. Verify that the stores cover each resume map and that each map describes exactly the tagged locations to trace. Preserve source spans and dynamic extent for debugging.
- Classify operations by effect. Assume unknown calls can allocate, change definitions, signal or transfer. Hoist checks or combine reads only across operations proved safe for that fact.
- Emit Mid with `mid.program()` and `MidControl`. Verify block parameters with `tk.std.verifySSA` and apply `verifyMid` before and after the configured optimization plan. Check generated request and resume layouts against the same site table after lowering.

## Memory and native transport

Read `packages/run/src/native/instance.ts` and `host.c` before writing the linker. `nativeInstance` builds a shared object and starts a child process. Calls exchange scalar bit patterns through pipes. The current wrapper checks actual signatures and the limits of the C host's fixed argument and return arrays. Sending an address in the parent's heap cannot make that memory accessible to the child. A module per function would also start too many processes for a complete system.

Use a bounded exchange area in a native module's linear memory, the byte array addressed by generated code. Add a checked bulk exchange operation to Run for clients passing a byte buffer to an exported scalar entry and retrieving its result bytes. Concrete second use to qualify before sharing is Scheme, whose `apps/scheme/src/heap.ts` already lays out tagged data in linear memory. Test a Scheme client inspecting a bounded result area alongside Lisp. If this proves to be a single-client operation, keep its record encoding and scheduling in the Lisp linker. Run should know only module identity, export signature, memory ranges, transport framing and lifecycle.

The proposed record has a fixed header containing module-local function and resume IDs, input and output sizes, and a site ID. A site table specifies the layout of the following tagged slots, scalar fields and variable-length packets. Specify byte order explicitly. Validate both ends against the module memory size, declared site and available bytes before access, including overflow in offset calculations. Use an exact-sized staging area derived from the frame layout and current packets. For variable-size outputs reserve space before committing effects, or return a request to reserve the required space with the suspended state. Repeating an effectful entry to grow a buffer is incorrect. Bound process and module resources by the explicit host configuration and release mappings when the owning pool becomes unreachable or the session closes.

Reuse the existing host's module IDs to serve multiple pools per session. Today `host.c` has a fixed `MAX_INST` table, and `instance.ts` starts a process for one module. Extend the host and runtime to track the loaded library, memory ownership and live dependencies per instance. Release those resources explicitly once no calls, suspended activations or referencing instances remain. Recycle a module ID only after the host acknowledges release. Exercise repeated compile, redefine, collect and close cycles beyond the current table capacity. The initial scalar probe should measure transport cost with a no-op exported function and packet sizes observed in VM traces. Compare against the bulk transport using identical generated computations. If process transitions dominate, prototype an in-process native linker under the same entry contract with a Node-specific module, isolate that code from portable application exports, then compare again. Keep one production transport for this workload after measurement. A direct in-process pointer API would require independent ownership and invalidation of pointers into a moving heap.

```text
step(active):
    publish inputs, captures and pool in Machine roots
    run generated block with collection excluded in this interval
    validate returned site and lengths
    publish live Word slots, request operands and pending packets
    perform service, which may allocate or transfer
    install returned packet in destination frame before dropping roots
    continue at the label selected by the driver
```

The exclusion applies to a synchronous interval with no host callback. Split before any possible collection or debugger entry. Child-local memory is scratch storage. Save every required value to the host activation before a nested invocation can reuse that memory. The compiler can group pure operations into one interval. Add polling at loop back edges so a computation without allocations can still be interrupted by the agreed debugger policy.

Scheme's `apps/scheme/src/lower.ts` uses `keepGcRoots` in precise mode. Its collector rewrites tagged references in generated memory. `packages/mid/src/opt/gcroots.ts` saves and reloads values around collecting calls. Common Lisp currently moves payloads while keeping handles stable. The host must see live handles, not native spill slots, and a raw i64 arithmetic result need not be a handle. Reuse the liveness or verification machinery only where both protocols actually agree. Give RET5 the two concrete maps and the measurements, including any failed sharing attempt.

## Configure and inspect compilation

Reuse `Session.use`, the stage graph and `MidPlan`. These examples sketch a proposed `native` builder. The linker is supplied by a Node caller. The graph argument in the inspection example is created from an existing verified unit.

```ts
const session = new Session().use(native(link))

const observations = []
const plan = mid.standard.derive('counter').observe(e => observations.push(e))
const target = native(link).plan(plan).doc(({ params }) => ({
  summary: params.target + ' with verified suspension sites'
}))
const graph = target.extend(formGraph, world)
const descriptions = graph.stages().describe()
const sites = graph.get('sites')
```

`describe` must not lower code, spawn a host or invoke a pass. `get('sites')` requests the layout and its prerequisites. The proposed builder supplies contextual documentation with the selected target. Keep linkage in `compile` so passive tools can inspect stages without native resources. In a real caller close the session in a `finally` block. Changing a policy for new units cannot silently change old closures.

## Implementation and qualification

1. Record the current baseline with the counter, a recursive generic visitor, an allocation-heavy parser and the RET2 arithmetic corpus. Add validation for revision changes, calls returning zero or many values and callbacks that leave a protected region. Keep original fixture inputs and independent SBCL results.
2. Factor shared activation setup and control operations from `machine.ts`. Introduce the control blocks, site maps and verifier with deliberately invalid test cases. A map missing the only reference to a captured cons must be detected before linking.
3. Implement the transport, linker and mixed execution. Force collection at every service, retain old closures across redefinition and check deterministic close on both normal and failing sessions. Include top-level and relocated units. Record which lambdas ran native code, service counts, fallback reasons and executed native blocks. Require actual native coverage on the named fixtures so an all-bytecode run cannot pass.
4. Compare a general lowering with guarded regions on fresh copies of the same Core. Change one primitive or class revision during a callback and compare packet contents, graph identity, mutations, cleanup order and condition/restart transcripts. Select candidate passes on one workload family and test them on another. Retire the old closed path only after migrating its target checks and decoder observations without weakening them.
5. Put scripts under `scripts/`, evidence under `sources/` and experimental suites in `gate/`. Read `tools/gate/docs/user-guide.md` chapters 1 and 8 and the feature playbook. Use `npm run -s gate -- plan test --base <branch-base>`, then the planned test event. Request a two-host checkpoint for the milestone, including all reached Run, Mid, backend, Scheme and Lisp suites. Native is the default engine. A local `--here` run covers only that host.
6. Register the workload with Gate's timing family before using `tools/bench/uu.sh LABEL …` on uu. Measure cold lowering/link time separately from warm calls, allocation, collection, transferred bytes, code size and services per call. Preserve each round, compiler revision, target and selected pass schedule. Compare repeated interleaved trials until the uncertainty can distinguish the proposed change, or report an inconclusive result. Correctness is gated. Timing and size are reported.

The decisive regression is a counter compiled from a file in a fresh session that crosses implementations in both directions, survives collection inside NOTIFY and executes cleanup once on a throw. Alongside the result packet, publish the native entry and resume trace that establishes what actually ran.

## Later

- RET5 compares the Scheme and Common Lisp root contracts before extracting any additional common mechanism.
- CL-017 owns persistent compiled files, foreign libraries and callbacks from outside the Lisp runtime.
- CL-018 qualifies complete systems and supported platform combinations over sustained execution.
- Concurrent execution needs a synchronization protocol for mutation and collection across active threads.
