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
    - Path: repo://apps/common-lisp/src/world/native.ts
      Note: Linked target and stage graph
    - Path: repo://apps/common-lisp/src/world/native-flow.ts
      Note: Resumption and nonlocal liveness
    - Path: repo://apps/common-lisp/src/world/native-mid.ts
      Note: Machine code regions and proof-based guards
    - Path: repo://apps/common-lisp/src/world/native-frame.ts
      Note: Publication of tagged words at machine service boundaries
    - Path: repo://packages/run/src/native/window.ts
      Note: Linux synchronous entry interface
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

The first call returns two values, 41 and 42. The next returns 42 and `:STOP` through CATCH. The final contents of `*seen*` are `(42 41)`. Each invocation updates the location once and executes the cleanup once. [VALUES](https://www.lispworks.com/documentation/HyperSpec/Body/f_values.htm), [CATCH](https://www.lispworks.com/documentation/HyperSpec/Body/s_catch.htm) and [UNWIND-PROTECT](https://www.lispworks.com/documentation/HyperSpec/Body/s_unwind.htm) determine these observations. The preflight experiment in `scripts/00-counter.mjs` established these results in the VM and on SBCL before any native implementation. The VM kept one shared cell across both calls with collection forced at every allocation.

**Supported domain.** Target trusted synchronous programs accepted by the verified Core compiler at implementation time. Include every expression kind in that revision, all lambda-list defaults, recursive closures, arbitrary result counts within the runtime's documented limits, dynamic bindings, conditions, restarts, generic dispatch, file-loaded code and nonlocal exits. Use Linux x86-64 and AArch64 with the repository's native toolchains. Compile user functions and top-level initializers. The runtime may implement operations such as allocation, class migration and handler invocation. Require generated code to implement control flow, value movement and fast operations in real functions, including functions that call those services. Calling an evaluator with an entire function as data would leave this objective untested.

Core is the compiler’s tree of resolved expressions. A nonlocal exit moves control to an enclosing destination, possibly across function calls. A condition describes a situation detected by the program. A restart supplies an available recovery operation. Generic dispatch chooses methods from the classes of the actual arguments.

The implementation baseline was the RET4 runtime through `0a88cf6`, its verdicts at `05a018a` and the transport probes at `00b4957`. The linked compiler described in this chapter runs on both architectures. The final sections record the measured implementation, including changes to the initial design. The bytecode engine remains the default for a new session.

## The question being answered

Can generated code execute the same live Lisp definitions as the VM, retain their identity across future calls, and resume correctly after an arbitrary Lisp callback? The observable contract includes mutations, dynamic variable bindings, condition and restart context, cleanup order and the exact number of values. It also includes what an interactive debugger can observe about suspended lexical variables.

The implementation should remain useful when a program allocates on most calls and replaces definitions interactively. A numerical leaf benchmark cannot establish these properties. The decisive integration case is a compiled, relocated counter in a fresh session, called across both execution tiers. A callback must allocate and collect, then either return, throw or invoke a restart. The program must retain its old captured cell and execute each cleanup once. A separate trace must establish the executed native entries and service sites.

The source contract applies to inputs checked by the existing Lisp reader, expansion, Core and bytecode stages. The new in-process linker receives compiler-generated, verified leaf functions with fixed memory accesses. Its caller is trusted compiler code. The native service protocol is synchronous. Multiple activations can be suspended in the machine, but a single native entry cannot call into JavaScript. The portable package can be imported without a compiler, shared library or Node headers. The Node-specific linker implements native execution for the two Linux hosts. The VM remains the language reference and a separate execution choice.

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
| `backend.ts`, `native.ts` and `kernel.ts` | The compiler accepts live and relocated forms and can guard an arithmetic entry before executing the general function body. |

In the earlier implementation `Executable.invoke(id, args)` could see neither the closure's captured locations nor an active frame. Its possible answers included a result array and `undefined` for a declined call. The array `[]` is a successful return of zero values. Native code for the counter must see the cell containing N, suspend in NOTIFY, and resume cleanup even if no ordinary answer arrives. Adding a larger argument list to the pure function interface does not supply a continuation, the record of where execution must continue.

The [RET2 experiment](../../../14/CTK-CL-RET2--review-lisp-optimization-and-toolkit-reuse/sources/ablation-summary.txt) found that two reduced pass plans both produced 1,302 Wasm bytes on 22 selected definitions. On three held-out definitions they produced 181 and 173 bytes. These are compiled sizes for arithmetic. They give no native speed estimate for a callback or a collecting call. Preserve the experiment's use of distinct selection and evaluation programs.

### What the intervening work changed

- [CL-013](../../CTK-CL-013--common-lisp-conditions-restarts-and-debugger/index.md) added handlers, restarts and debugger snapshots. `Machine.framesAtStop` reads locals, arguments and the instruction's original source range. An argument can still be observable there after its last arithmetic use.
- The numeric tower, arrays and library work introduced bignums, ratios, floating point values, complex numbers, displaced storage and user code inside standard functions. Untagging a non-integer or overlooking a slow-path allocation would be a semantic error. Use the existing runtime operations for these cases.
- [CL-015](../../CTK-CL-015--common-lisp-object-system-and-generic-dispatch/index.md) routes effective methods and next-method invocations through the machine. A redirect can introduce a new function and arguments. Keep `Machine.invoke` responsible for these dynamic calls even when the caller is native.
- [RET4](../../CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/index.md) verified that an apparently ordinary type test can perform a nested class revision, move an instance and change the correct field offset. Preserving the receiver's handle does not preserve that offset. Reuse `Classes.assign` and the generic protocol at service boundaries. RET4 also established that a caller must publish live handles while suspended even if the collector never changes a handle's bits.

## The compilation path

There is one stage at which binding storage, evaluation order, packet demand and control destinations are already explicit. It is the verified instruction schedule in `bytecode.ts`. Use this schedule as the input to a control-flow representation for native execution. Generating separate trees for native lambda lists, rest arguments, default evaluations, special bindings and nonlocal control would repeat the resolver's decisions. Going straight from raw instructions to Mid without recording the possible suspension points would make it difficult to verify a missing root or diagnose an invalid resume target.

```text
reader -> occurrence -> expansion and resolution -> verified Core
                                                             |
relocated file -> already resolved Core ---------------------+
                                                             v
                                        binding layout and instruction schedule
                                           /                            \
                             verified VM instructions          Lisp blocks and exits
                                      |                              |
                                      |                       site and root maps
                                      |                              |
                                      |                       Mid program -> plan
                                      |                              |
                                      |                    native x64 / AArch64
                                      v                              v
                              Machine frames, packets, services and unwind
                                                      |
                                       persistent World and precise heap
```

Core records the distinction between an expression requiring one value, all values or a discarded result. The shared lowering turns that distinction into explicit packet instructions. A packet is an ordered sequence of Lisp words. `[]` is a successful zero-value result. `[NIL]` is one value. An expression evaluated in a one-value context projects the first element or supplies `NIL`. `MULTIPLE-VALUE-CALL` uses every element. The compiler can choose how to represent an unobserved tail. It cannot discard that tail just because a call usually returns one value.

The guide uses `pc` for a program counter, the index of an instruction in a function. This gives the VM, native compiler and debugger a common source coordinate. Native code receives a resume index, executes a region of its own machine instructions and returns a request at a specific program point. There is no VM dispatch between the direct operations in that region. On return the same machine handles the requested operation, which may enter another function or unwind to a different activation. The VM and the native backend have different representations of execution inside a region. They share the semantics of an operation that can reenter the language.

## Reading a real control schedule

The preflight counter's inner function has one capture. The following intervals come from `sources/00-initial-3.log`. Count from zero. The function name of `(funcall notify n)` in this schedule is the global function FUNCALL. Its first argument is the local variable NOTIFY. A global function lookup and an indirect call are distinct actions.

| PC | Emitted schedule | Why it matters |
|---|---|---|
| 0–1 | argument, bind | Establish the local NOTIFY and its supplied value. |
| 2–12 | scope, function, read, literal, call, one, bind, read, set, drop, leave | Perform the expanded increment and write the shared location once. The temporary binding has lexical extent. |
| 13 | protect | Save the cleanup destination and dynamic depths. |
| 14–20 | read, function, read, read, call, one, values | Evaluate the first result before calling NOTIFY. The callback may recursively update the same cell. |
| 21 | cleanup | Save a normal packet on the existing control record. A nonlocal exit can enter cleanup by another route. |
| 22–27 | function, read, call, drop, resume, done | Read N again, run the cleanup, restore the saved packet or transfer and finish if control returns normally. |

The following pseudocode groups the instructions by effect. Each `await` marks a resumable edge in generated code. It does not require JavaScript promises.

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

The callable FUNCALL, the lexical binding and the arguments can occupy separate logical locations even when some words are equal. The transport pilot samples one primary result, a two-value result and a four-word slice of the live data to measure how size affects a call. Those widths do not limit a frame. The layout calculation below accounts for all packet positions, arguments, lookups and bindings.

## A typed control representation

Expose the successful flow analysis of `verifyBytecode` in `bytecode.ts` to `native-flow.ts`. The verifier already checks branch targets, packet depth, lexical owner identities, recursive storage and the identity of the enclosing control regions. Build each native function from reachable PCs. Retain its original `Instruction` and source range on each operation. Keep a control map by PC and form straight-line basic blocks ending at branches, calls that may require a service, resumption points and terminal requests. Names in the following internal sketches may change with implementation.

```ts
interface Point {
  pc: number
  depth: number
  normal: readonly number[]
  nonlocal: readonly number[]
  active: readonly number[]
  live: readonly number[]
  effect: 'direct' | 'guarded' | 'service'
}
interface FunctionFlow {
  id: number
  entry: number
  points: ReadonlyMap<number, Point>
  resumes: readonly number[]
}
```

`normal` describes ordinary successors. The `nonlocal` edges include destinations reachable through cleanup and dynamic exits, including an exit from a callee whose target belongs to this frame. An enclosing `BLOCK` can receive a packet after the caller has already evaluated part of a larger expression. The verifier's base depth and the target context determine whether this edge contributes zero or one packets. A tag target keeps its tagbody record. A cleanup destination retains a pending result or transfer and resumes with the protected form's original base depth. Use the same region facts as `verifyBytecode` for these edges. A conservative set of potential enclosing targets is sufficient for a call through an unknown closure. The transfer actually taken is still chosen by `Machine.unwind`.

Use `tk.view.graph` for the graph of program points and `tk.std.dataflow` for the backward fixed point. Both are documented in `packages/toolkit/docs/guide.md` under graph algorithms and dataflow. The operation here is on binding identities, including captured cells and exit keys. Scheme's `keepGcRoots` works on Mid values and writes relocated pointers to its own root stack. It cannot directly express which lexical words a suspended VM frame exposes to the debugger. The additional Lisp representation should retain only Lisp-specific facts.

```text
liveOut[p] = union(liveIn[q] for every normal or nonlocal successor q)
liveIn[p]  = uses[p] union (liveOut[p] minus locally defined bindings[p])
```

A closure uses every captured binding. A store through a cell uses the handle even when it replaces the previous contents. A direct assignment defines a new value. A branch can merge distinct histories of suppliedness. Model optional argument evaluation using two different outgoing depths, then join after the selected value has been placed on the packet stack. Include the caller's remaining packet prefix, all operands of the current service and values needed only by cleanup. Distinguish computational liveness from debugger visibility. The latter requires all active locals and supplied arguments, including shadowed bindings. The frame can continue to hold a debugger-visible word even when it has no further computational use.

For each service construct a map of tagged slots, the live packet prefix, dynamic roots and the resume destinations. The map enumerates binding IDs, never printed names. Check that active captured locations and live roots have storage, that every edge reaches a compatible depth and region, and that a request code denotes a legal exit at that point. Reject a map missing a captured location or a destination before native loading. Include tests that delete the only live reference to a cons, omit a cleanup-only use, change a join depth and point a resume at a non-entry. Feeding a modified map to the checker must detect the discrepancy. The ordinary bytecode verifier continues to check unreachable immediates.

### Ownership of the operations

Separate generated computation from service requests by semantics. A service can run arbitrary Lisp or change the dynamic environment. Within a generated interval the host makes no callbacks and initiates no heap operation. The program can assign directly to scratch words. It cannot keep a raw heap address. Every function, including function zero for the top level, gets a generated entry even if that function begins with a request.

| Operations in `bytecode.ts` | Implementation at this boundary |
|---|---|
| `literal`, `read`, `set` | Generate immediate or pool-word loads, direct lexical reads and direct assignments. Use a host operation for indirect cell access and special/global mutation. |
| `argument`, `supplied` | Read separate supplied and value lanes. Branch over the optional default only when supplied. Explicit NIL is supplied. |
| `bind` | Generate direct lexical writes. The machine binds special, boxed and recursive locations. A mixed binding group goes through one machine operation. |
| `branch`, `jump` | Generate real control-flow edges. Compare a Lisp condition with the world's NIL word. Zero is a true Lisp integer. |
| `values`, `one`, `drop` | Generate construction, projection and consumption. Preserve the opaque suffix of any incoming packet the operation leaves unchanged. |
| `function`, `call` | Read a projected binding or request a lookup when unbound. Emit guarded fast calls where proved. Otherwise publish the evaluated callee and arguments and request invocation. |
| `closure`, `reserve`, `defun`, `specialDef`, `global`, `ifBound`, `progv` | Use the existing allocation, definition and dynamic lookup operations, with their original source locations. |
| `mvCall`, `mvBind` | The machine consumes arbitrary incoming packet lengths, flattens arguments, supplies missing NIL values and handles binding effects. |
| `scope`, `leave`, `block`, `catch`, `tagbody`, `protect`, `cleanup`, `resume` | Change the existing control records. Native code resumes at the location selected by the operation. |
| `go`, `return`, `throw`, `done` | Publish the transfer operands or return packet. The machine owns the destination search and unwinding. |

This table describes the general path. It is deliberately possible to compile with specialization disabled. A function combining direct operations and calls must continue executing generated code on the ordinary edges in that configuration. Tests will count native entries, direct operations, requests and guard outcomes separately. A fallback consisting of invoking the whole VM function would fail the coverage assertion.

## The activation and its roots

The machine already has a stack. Each element owns its arguments, lexical slots, local restoration order, ordered value packets, pool, PC and control records. Add the function index and a reference to its linked unit. The code pool remains the owner of the linked resource. A retained older closure reaches that pool even after its global definition has been overwritten. The entry frame must be visible in the root set before a backend callback can collect.

The old `Executable.invoke(id,args)` interface has no place for the incoming packet, the dynamic environment or the resume point. Replace it. One synchronous service request can be identified by its PC because the checked program already owns the operation, names, counts and target. There is no need to allocate a second copy of the instruction or a recursive driver to represent every call.

```ts
interface Activation {
  readonly pc: number
  readonly args: ReadonlyMap<number, Word>
  readonly slots: Map<number, Word>
  readonly locals: number[]
  readonly stack: Word[][]
}
interface Executable {
  resume(id: number, activation: Activation): Request
  close(): void
}
```

`Request` identifies the stopped PC and the operations performed. `Machine.drive` records the stopped operation's source coordinate before dispatching the service. An ordinary return installs a packet on the caller. A call into compiled code pushes a new frame. A host redirect such as FUNCALL reuses the existing iterative `Machine.invoke`. If an exception crosses a synchronous host callback, `Crossing` and the current driver floor already describe where the unwind must continue. Do not convert a Lisp transfer into an unqualified host failure.

```text
while a frame is active above the current driver floor
    frame = top of the machine stack
    if frame has linked code
        fill its entry lanes from the frame at this PC
        execute generated code until it requests a service
        validate site, dimensions and all modified fields
        publish the current slots and packet prefix back into the frame
        instruction = program[reported service PC]
    else
        instruction = program[frame.pc]
    advance PC before the operation so the debugger sees its source
    run the shared machine operation
    honor the resulting call, packet or transfer
```

The service path and the VM use a single implementation of calls, dynamic control and allocation. A request is legal only at an operation classified for that purpose. Separate that dispatch from direct VM evaluation so that a computed value cannot be evaluated twice. The machine owns active roots continuously, including temporary roots within an individual service. The static map establishes which words have to be visible at publication. Once the service starts, partial binding of rest arguments or a new unwind can change those locations. The existing root enumeration tracks these dynamic updates.

### One scratch buffer per linked unit

Use a signed `BigInt64Array` as transient storage. Its elements are eight bytes in native little-endian order on the two targets. The layout is computed from the verified function. Number the words first and convert to byte offsets only at the Mid memory boundary. Each function's lanes are determined by the bindings and packet depths it actually needs. A linked unit can reuse the largest such allocation, because no callback can reenter it while a native entry is active.

| Field | Contents | Traced as a Lisp value |
|---|---|---|
| Header | Requested entry, reported exit, operation and optimization counters | No |
| Argument | Word and supplied flag | Only the supplied word |
| Lexical binding | Current value or shared cell handle, and indication of a new binding or assignment | Only the active word |
| Global function projection | Callable word and information about the defining primitive | Only the live Lisp word, owned by the function cell or the active packet |
| Packet at depth d | Size or unchanged marker, primary value and space for statically produced secondary words | Each actual result, including opaque results still owned by the frame |

The header is private to the compiled path. `Machine.roots` does not scan a scratch array indiscriminately. A raw PC whose bits resemble an object handle is still a PC. A slot written during the region must be committed even if it is used only by a later debugger invocation. A fresh lexical binding must also enter `locals` so `restore` knows when to remove it. At boundaries where no callback can run, entries and exits are entirely synchronous. No scratch address survives a return from the native module.

The incoming packet at each occupied depth stays on the frame until the request. Mark an untouched packet with a negative raw count reserved for this purpose. The scratch primary can be `NIL` for an empty packet, without changing the packet's actual cardinality. A new direct `VALUES` of arity `n` writes its own count and the words into a static range of at least `max(1,n)` lanes at that depth. A projection to one value explicitly sets the count to one. A zero-value constructor sets it to zero. No operation moves a variable-length tail to a new depth inside a direct region. Operations that need the complete sequence consume the original packet in the machine. This supports arbitrary dynamic return counts without allocating a fixed result budget or replaying a side effect to grow a buffer. The verifier derives the maximum **static** width at each depth from the actual constructors.

An activation suspended in a nested native call keeps its host frame, never a borrowed pointer into a reused buffer. This property is necessary for recursive calls and two closures from the same unit. Force collection in a callback that reenters the same unit, then compare its returned list identity and any secondary values against a VM execution.

## From a Lisp operation to Mid

`mid.program()` declares a module. Each Lisp function becomes one exported generated function. The export receives no scalar operands and returns no scalar results in the selected layout. It reads a resume PC and writes its service PC in the checked memory view. The machine supplies the function index separately. Generate static offsets, each relative to a constant base, and use the ordinary Mid instructions `i64.load` and `i64.store`. An empty signature keeps the processor calling convention independent of the number of Lisp arguments and values. Module memory sizes use whole WebAssembly pages when building the Mid descriptor. A native entry uses just the statically accessed word range.

Use `MidControl` for typed labels and branches. Place the entry dispatch at the start of each function. Its legal incoming PCs are the initial PC, service continuations, tag and block destinations, and cleanup entries. A compiler-generated jump inside a conditional stays in native code. The existing compiler represents loops with `TAGBODY` and `GO`. Their transfer takes the machine path, which provides a point for inspection on back edges. A standalone cycle made entirely of newly generated direct operations would also need a poll. No second interpreter for the control representation is needed.

Within a direct region, repeated reads and stores may stay in Mid values until publication. The simplest initial lowering emits the fixed loads and stores, retains exact flags and relies on the existing Mid optimization plan. A measured reduction of redundant transfers is preferable to introducing a second set of algebraic rewrites. Check the finished function with `tk.std.verifySSA` and `verifyMid` before and after the chosen `MidPlan`. The native backend then owns target preparation, selection, register allocation and assembly emission. Keep the unoptimized and optimized plans on independently built modules.

### Point-of-use guards

A global function in a call is evaluated before its arguments. Evaluating an argument can change that definition. The called word on the stack still denotes the function already obtained. Preserve a direct source name on `call` when the callee is a resolved global function. The compiler may recognize that name, but a name is insufficient evidence for executing an arithmetic instruction.

At the start of each uninterrupted generated interval, project just the function bindings used by the compiled code. Compare the captured function word, the current cell and the original implementation at the point of specialization. With a missing or replaced primitive, a changed callee or a non-fixnum input, issue the original operation as a service with the previously evaluated operands. A global lookup that fails must signal at the lookup's own position. Do not signal eagerly while projecting unused branches. A closed-over local function with an identical spelling has no such global proof.

The Lisp fixnum represents an integer `x` as the signed word `2x`. A clear low bit identifies an immediate integer. The interval is `−2^62` through `2^62 − 1`. To add two such integers, compute the signed 64-bit sum of the tagged operands. It is exact if there is no signed overflow. The sign of `(x xor sum) and (y xor sum)` detects addition overflow. Subtraction uses `(x xor y) and (x xor difference)`. Use the actual tagged words in these tests. For multiplication, shift one operand right arithmetically by one bit. Multiplying that untagged operand by the other tagged operand gives the desired tagged product. The high 64 bits of the signed product, `i64.mulh_s`, must equal the sign extension of its low half. This handles the negative endpoint without converting a 64-bit integer to a JavaScript number. Mid currently has i32 overflow predicates, plus high multiplication for i64. No new architecture-specific arithmetic instruction is necessary.

```text
fast addition at a particular call site
    if evaluated function no longer proves the primitive
        request this call with all evaluated arguments
    if either operand has a set tag bit
        request this call
    sum = add64(left, right)
    if signed overflow
        request this call
    replace the argument sequence and function by one packet containing sum
    continue with the ordinary successor
```

Use direct comparisons to select the world's `T` or `NIL` for proved integer predicates. Include fast calls in branches or after mutable operations. The slow path must support bignums, exact ratios, floating and complex arithmetic, redefined operators and exceptional calls. A source program that increments a counter before an overflowing addition must increment once. Replaying the enclosing function would violate that property.

Retain `kernel.ts` as the existing interval proof for a recognized pure definition. Reuse its operation emitter in the generated function with the same signature and ownership as its general path. An entry guard can check original functions and bounded arguments before any effects and jump to the ordinary native path on failure. A successful specialization contributes one result and finishes the same activation. The implementation removes the separate invocation convention and the public numeric backend. The existing numeric, kernel, close, replacement and acceptance tests, the RET2 grid and program measurements now use the new protocol where execution is required. Keep their semantic cases, including the endpoints, changed dependencies, zero values, repeated linking and non-integer inputs. Comparing isolated scalar sizes is still a valid analysis of the arithmetic emitter. It must have no role in choosing an alternate runtime protocol.

## The measured transport decision

A call involving generated code has two costs before doing useful Lisp work. The host must pass values to machine code and receive its request. Then it must run any required Lisp service. The first cost can be isolated by making every implementation add the tagged constant two to each input and return immediately.

The existing `nativeInstance` in `packages/run/src/native/instance.ts` uses a child host and a scalar line protocol. `packages/run/src/native/host.c` maintains an instance table of size 4,096. The protocol encodes scalar values in hex. The simple option of keeping this process interface for each service would retain process protection and use existing tools. It would also transfer each frame at every call. The preflight experiment compared this cost to the existing compiled array entries reached by a synchronous Node-API call.

`scripts/00-window.c` first checked that a signed subarray with a nonzero byte offset could be updated in place while the adjacent words were preserved. `r7661` passed on both hosts, along with the VM comparison. `scripts/01-transport.mjs` then built a real Mid module with a scalar export and a fixed-memory export. `scripts/01-transport.c` called the existing array entries in the generated ABI v4 descriptor. Both architectures passed `r7667`. These files are experiments in the ticket. The production loader requires an explicit lifetime and a verified input domain.

Each timing batch used 4,864 crossings, matching the repeated-edit batch from RET4. A warm batch preceded the measurements. Three transports have six possible orders. Executing every order once balances each transport's position. The pilot uses three widths chosen from the counter example. It checks the outside words and the final value of every word. Build and link work is outside this particular interval.

| Words | Scalar process, ns | In-process scalar lanes, ns | In-process fixed memory, ns |
|---:|---:|---:|---:|
| 1 | 16,910.89 | 103.01 | 98.50 |
| 2 | 15,618.97 | 101.89 | 97.08 |
| 4 | 16,802.61 | 103.63 | 100.68 |

Numbers are median nanoseconds per call on uu, request `r7672`, with zero other scheduled cores at its start and end. The first run `r7670` encountered activity on adjacent cores. Its scalar medians were 19,187–20,678 ns. Both sets, including min, max, per-round records and CPU observations, are in `sources/01-transport*.csv` and `sources/cl16-transport*`. The measurement covers transport and a trivial computation. It is not a speedup figure for compiling or executing a Lisp program.

The two in-process forms are close in absolute cost. Choose the fixed-memory form because the scalar form needs a new function signature and a result for every word that survives a suspension. A function with a large number of live locations should not require a correspondingly large processor argument and result list. An in-process synchronous call to a restricted module also avoids a host process per definition. Keep the existing process path for its ordinary scalar and specification clients. There will be only one native transport in the new Lisp compiler.

### Implement the linker next to the native ABI

`packages/run/src/native/build.ts` already provides `buildRuntime`, `hostTarget`, `compileToSo` and the linker arguments. `packages/backend/src/abi.ts` and `packages/run/src/native/runtime.h` define the array entry and context. Put the bounded entry and Node-specific library loading beside them in Run, with a dedicated subpath export and no runtime npm dependency. The Lisp compiler is one client. Another is the direct Mid transport and arithmetic test driver, which should be able to call a checked, state-free memory kernel with ordinary signed words and no Lisp metadata. The Scheme comparison in RET5 will evaluate what else transfers. Do not generalize this entry to unrelated Wasm modules.

Support trusted generated leaf functions with static, naturally aligned accesses inside the supplied word range. Reject imports, calls, traps, globals, start functions, tables, data initialization, memory growth, dynamic addresses and any unsupported instruction at the boundary that knows the module and final Mid operations. A useful diagnostic names the offending function and operation, for example `native window requires fixed memory offsets`. Validate the instruction subset on the program that reaches code generation. If a custom Mid plan introduces an unsupported operation, fail before loading. Ordinary backend verification must still run.

Use the existing compiler to create the target shared object in private temporary storage. Require the selected Node executable's headers or installed system headers, the system C compiler and dynamic loading support. The minimal preflight built with `cc -shared -fPIC` and loaded the resulting `.node` file through `createRequire`. The production addon is built once per process or isolated build directory. It loads only the shared objects built for these verified modules, with local symbol visibility. A raw user-provided library path does not belong in the public interface. C must check the descriptor ABI, export index, signature, typed-array element type, view size and representable byte offsets before calling the generated entry. Use the runtime ABI constants in one place. Do not install the general guest's signal handler inside Node or rely on a guard page beyond a JavaScript view.

A typed-array pointer is valid only for the synchronous duration of the call. Clear the temporary memory view before any host interaction. In particular a subsequent service might call the same linked function again. There is no live processor frame in the previous invocation by then. `close` releases the specific library and the application drops the reference when the last owning pool dies. Close resources allocated before a failed link, including when native selection or checking fails. A currently suspended frame roots its pool and cannot lose its code. Test repeated load, call and close cycles beyond the 4,096 slots of the old host using supported reuse of an already compiled test image. Also test fresh compilation and release across redefinitions. Confirm that loader ownership returns to baseline and that closing one session leaves the other operational.

## Configure a target and inspect the work

Author the target as a small documented builder. The loader is injected. A caller should be able to run the compiler, extend its existing graph, choose a Mid plan and restrict specialization independently. The following is the intended public shape. Check import paths and names against the implementation examples when the ticket closes.

```ts
import { Session, native } from '@go-go-golems/ctk-common-lisp'
import { nativeWindow } from '@go-go-golems/ctk-run/window'

const session = new Session().use(native(nativeWindow))
try {
  session.evaluate('(defun square (x) (* x x))')
  const result = session.evaluate('(square 19)')
  console.log(session.world.heap.integerValue(result[0]))
  console.log(session.describe().native)
} finally {
  session.close()
}
```

Select a plan when building the compiler. Resolve the specialization filter only during compilation. An existing closure retains its own linked unit if the session later changes target. A filter that disables a specialization still compiles the ordinary native path. This makes an experiment comparing guard strategies independent of the user's choice of engine.

```ts
const observations: string[] = []
const plan = mid.standard.derive('counter')
  .observe(event => observations.push(event.name))
const target = native(nativeWindow)
  .plan(plan)
  .specialize(candidate => candidate.kind === 'call')
  .doc(context => ({ summary: 'Native code for ' + context.params.plan }))

const graph = target.extend(bytecodeCompiler(world, occurrence), world)
const overview = graph.stages().describe()
const points = graph.get('sites')
const optimized = graph.get('mid')
```

`overview` is passive. It must not invoke the filter, ask for contextual help, schedule passes, open a library or install a definition. `get('sites')` requests the control description and maps with their prerequisites. `get('mid')` performs the selected transformations on that graph. Neither action needs to install definitions or create a native resource. The linking step belongs in `Backend.compile` after the entry frame has published its pool. The same graph extension must accept `fromCore` for relocated units. There must be no call back into source expansion at that point.

Make the runtime observations belong to `Machine` and expose a detached snapshot through `Session.describe()`. Record at least native function entries, region executions, direct operations, generated fast paths taken, guard exits, requests by operation, transferred words and code units linked and released. Keep bytecode execution attributable separately. An opt-in trace should identify the function, input PC, returned site and source span. Publish each complete event only after the host activation owns its words. The default statistics must not retain a frame or a Lisp object from a completed call.

## Implementation and qualification

### Milestone 1. Language facts and a native entry

Create the internal typed contracts. Attach the existing flow analysis to the shared schedule. Implement the native control representation, resume maps and verifier. In parallel, implement the isolated Node entry in Run, with negative tests on unsuitable modules, insufficient view lengths, stale references and resources. Use the preflight two-export fixture as the smallest behavioral reference. Test the portable Mid representation independently with `tk.std.verifySSA`, `verifyMid` and the existing WebAssembly emitter. The intended production engine remains native.

### Milestone 2. Regions and mixed activations

Lower each function into Mid with a true native entry, real branches, direct locals and packet movement. Migrate the activation driver and remove the old optional leaf-call convention. Keep all paths for dynamic effects in the machine. Include the following cases and identify which compiled functions, ordinary services and guards actually executed.

- A top-level initializer, an optional default with an effect, keyword aliases and supplied NIL, an `&REST` list, recursive `LABELS` and a pair of closures sharing a mutated cell.
- An old VM caller invoking a new native definition, and the reverse. Replace a definition while retaining the original function object. Execute functions from a compiled file in another world with a different arrangement of symbols and live heap objects.
- Zero values, multiple values, nested `MULTIPLE-VALUE-PROG1`, a variable-length result passed to `MULTIPLE-VALUE-CALL`, and a packet longer than every static `VALUES` constructor at the receiving site.
- A closure targeting a live lexical block, a tagbody back edge, a throw through nested cleanups, replacement of a pending transfer, dynamic rebinding and restoration, a handler invoking a restart and a debugger snapshot in a compiled caller.
- The reentrant class example in RET4, a generic visitor using a combination, a parser holding a list across allocating calls and the original counter. Repeat with forced collection and verify graph identity, output and callback count.
- A modified map and a malformed exit report must fail at their respective boundaries. A throwing native link or operation must not cause the caller to replay a committed effect.

The driver should compare source, VM and compiled-file executions against expected observations. Use SBCL for shared language examples. Keep specific invariants for CTK behaviors and record any reference discrepancy separately. A successful packet alone does not demonstrate native execution. Assert that the intended entries executed and that the relevant pure regions, transfers and guard misses appear in the counters or trace. Use deliberately damaged root and guard observations as negative controls.

### Milestone 3. Specialization and measurement

Exercise the existing RET2 arithmetic corpus, the counter, a recursive generic visitor and an allocation-heavy parser. Keep training and evaluation programs separate. Evaluate each under the VM, general lowering, guarded operation lowering and the combined policy, with fresh graphs and matched inputs. Use at least the standard and baseline Mid plans on a measured subset. Keep the simplest policy consistent with the observations. A candidate can lose. The report should give an explicit reason for retaining or removing it.

Register the workloads in `gate/` and keep sources, reductions and failed experiments in `scripts/` and `sources/`. All correctness requests use Gate. Work from the repository root in a separate tmux session for long requests. Use the roadmap's routed Gate client when the ordinary client cannot reach uu. A local request with `--here` covers the local architecture only. Include the actual Run, backend, Common Lisp, Scheme and other reached workspace obligations at the checkpoint. Select the event and inspect its plan before submitting it. Report the verdict, host coverage, measured suite counts and any unrelated failures separately.

```sh
npm run -s gate -- plan test --base e888dc4
npm run -s gate -- test --base e888dc4
npm run -s gate -- plan checkpoint --base e888dc4
npm run -s gate -- checkpoint --base e888dc4
```

For times use the reserved scheduler via `tools/bench/uu.sh`, and inspect the group state file after each run. The transport pilot demonstrated the need for that last step. Record cold read and expansion time, verification, control analysis, Mid lowering and optimization, target preparation, assembly and dynamic loading. Count emitted machine code or object bytes separately from source text. Measure subsequent calls with compilation excluded. Preserve every round's input size, checksum, allocation deltas, collection counts, number of requests, compiled region executions and words transferred. Compare to the existing SBCL protocol on the same concrete source where it applies. Avoid extrapolating from the isolated call benchmark. Use the raw observations to explain a slowdown, especially when the crossing itself is cheap but copying an activation dominates.

The ticket closes after both hosts exercise the linked implementation, the selected code is committed, previous conformance cohorts have run, the intern guide identifies the actual production interfaces, and the article in go-go-parc records the resulting limitations. A general native path alone does not qualify a Lisp release. It gives RET5 and the release work a second executable implementation to assess.

## Implementation record

The compiler and its loader landed in the commits through `555935a`. The native entry is an ordinary Mid function with no scalar parameters or results. A program consists of one of these functions per scheduled lambda, including the entry at zero. On Linux each defined index can be invoked synchronously through `nativeWindow(program, words)`. The memory window is the declared prefix of a signed, nonshared `BigInt64Array`. The ordinary Wasm target can execute the same Mid program. See [the test linker](../../../../../../apps/common-lisp/test/native-web.ts) for a copy-based comparison with a Wasm memory export.

### Reading and modifying the implementation

The source paths below are relative to `apps/common-lisp/src/world/` unless indicated. Start at `native.ts` and follow one instruction into its service. A call to `Session.use()` with no argument selects bytecode for future submissions, leaving already linked definitions available. A policy selects candidate optimizations only while resolving `sites`. A runtime observer is captured when linking, then called after publication and before the service. The observer sees metadata, including the service PC, its original source location, the entry PC and counters. It can force collection at that boundary.

| Owner | Entry point | What to inspect |
|---|---|---|
| `bytecode.ts` | `walkBytecode` | Shared verifier, packet depths and lexical regions. A resolved global call has a direct hint even if the original function later changes. |
| `native-abi.ts` | `effect` and `header` | Direct operations, operations that can stop on a failed guard, mandatory services and the six raw header lanes. |
| `native-flow.ts` | `nativeFlow`, `verifyNativeFlow` | Control edges, sorted resume PCs, lexical activation order and backward dataflow on binding IDs. |
| `native-sites.ts` | `nativeSites`, `verifySites` | Optional proofs, accepted call operators and recomputation of structural facts before emission. |
| `native-frame.ts` | `frameLayout`, `pack`, `publish` | Word addresses, the unchanged packet marker, modified lexical fields and the checked service PC. |
| `native-mid.ts` | `inlineOperator`, `lowerNative` | Static accesses, entry dispatch, deferred packet stores, identity checks, exact overflow and the Mid plan. |
| `machine.ts` | `invoke`, `drive`, `step`, `unwind` | One active stack, nested driver floors, dynamic extent, the selected service and the actual transfer. |
| `packages/run/src/native/window-image.ts` and `window.c` | `withWindowImage` and the local loader | Fixed offsets and allowed operations before and after preparation, bounded dynamic entry, release and failure cleanup. |

A complete request contains `pc`, `steps`, `fast`, `misses`, `kernel`, `wordsIn` and `wordsOut`. The last two measure actual Lisp words the application transfers, excluding bookkeeping. A common mistake is to use `steps` to infer all executed source instructions. A successful kernel computes the result without executing the original schedule. The driver credits a kernel hit and the return service. A miss proceeds through the general native function. An ordinary guarded call may also miss. Those outcomes are distinct. The current API exposes compilation and runtime counts through `Session.describe().native`. It returns an independent copy of the request histogram.

The following is one way to detect repeated execution. Read the [relocated counter test](../../../../../../apps/common-lisp/test/native-machine.test.ts) for the actual instrumentation with a collecting heap.

```text
compile definitions in world A
close A
install collecting observer in world B
load the definitions in B
select bytecode for new forms in B
call retained closure with an allocating callback
replace the constructor
call retained closure with an escaping callback
select native for new forms
call retained closure with a restart invocation
check 3 closure entries, 3 RESUMEs and 1 ordinary CLEANUP
check the log is (43 42 41)
```

The ordinary CLEANUP instruction saves a result when execution reaches it by fallthrough. A throw or a restart can enter the same cleanup body from the unwinder. Those paths install a pending transfer directly. Expecting three executions of that instruction is an incorrect test even though the user cleanup runs three times.

### Evidence from failed alternatives

A branch that only consults the lexical target of RETURN-FROM missed recovery through an enclosing CATCH. During an earlier transfer, the machine can mark a destination abandoned while its lexical region still appears in the schedule. A second return in cleanup signals CONTROL-ERROR. The handler can choose a different visible destination. The activation observer found a real `23 -> 28` transfer absent from the original map. A local target stays exact only before a pending region. An observer can also fail before executing an otherwise simple SCOPE instruction. Its transfer needs the old protected cleanup. These cases now have independent assertions in `native-flow.test.ts`. See [the flow diary](../log/04-flow-diary.md).

Generating every temporary stack write was simpler. The standard plan retained 244 packet and other stores across six modules. The emitter can instead keep pending packet values as Mid operands within one basic block. At a call guard, the hit emits the result and the miss emits the original operands. This reduced the aggregate to 196 stores while preserving 82 loads. The corresponding Wasm byte totals were 4,843 and 4,421. Removing the stores on the miss path deliberately produced seven test failures. Compare [the materialized version](../sources/32-materialized.txt), [the selected version](../sources/35-projected.txt) and [the omission control](../sources/36-omit-miss.txt). The comparison is static.

The independent [activation observer](../scripts/21-activation-observer.mjs) exercised 17 cases directly and after relocation, including the repository examples, with four library modules. For each tier the corpus describes 102 program instances, 210 functions and 3,838 reachable points. The VM took 3,943 instruction steps. The generated path took 1,365 service exits and 2,562 direct steps plus two successful interval entries. The native run recorded no VM instruction dispatch in this experiment. Compare [the two hosts](../sources/29b-flow-host-observations.txt).

The [arithmetic experiment](../sources/cl16-grid.log) matched 3,600 SBCL answers in every configuration. Each of eight compiled configurations used 625 interval entries and rejected 2,975 out-of-interval arguments. The ninth configuration was bytecode. This is a repeat across engines and policies of the same 3,600 inputs. It does not add 32,400 distinct language conformance cases.

### Measure a complete workload

The [shared Lisp program](../scripts/40-program.lisp) contains four cases for policy selection, followed by four holdouts. For every workload the runner sends one batch of 256 elements to cover the full unsigned-byte input range. It doubles the repetition count until a typical command round trip or a one-millisecond timer quantum contributes about one percent or less to the warm interval. The final measurements come from fresh batches with the selected counts. Programs run in separate processes. In each round the five CTK modes load the same private intermediate artifact. SBCL compiles a FASL from the same source. The complete protocol rotates all six configurations through all execution positions once, alternates source compiler and workload order and checks every result.

[Run r7737](../sources/cl16-paired.txt) completed on uu. The [state file](../sources/cl16-paired.state.txt) records CPU 15, zero other scheduler cores at both endpoints and at most 0.1 percent on any other member of its cache group. [The 600 raw records](../sources/cl16-paired.jsonl) include a separate instrumented profile. Recompute [the summary](../sources/42-paired.txt) with `python3 scripts/42-summary.py cl16-paired` in this ticket. For each pair calculate the time ratio within a round, find the median of its six values per workload and take a geometric mean of those eight medians. For absolute times below, take the median independently for each configuration.

| Workload | VM, µs per batch | General native | Combined, standard | SBCL |
|---|---:|---:|---:|---:|
| Squared integer norm | 4,285 | 13,216 | 5,907 | 2.64 |
| Counter with cleanup | 6,284 | 23,180 | 18,161 | 4.16 |
| Recursive generic visitor | 77,764 | 171,033 | 144,260 | 19.05 |
| Parser and expression walk | 157,718 | 478,199 | 416,413 | 132.10 |
| Bignums and ratios | 8,275 | 19,864 | 16,110 | 248.77 |
| GO and cleanup | 1,930 | 6,487 | 3,928 | 1.47 |
| Unsigned byte vector | 5,153 | 21,451 | 16,415 | 0.85 |
| Optional and keyword arguments | 5,492 | 16,350 | 11,521 | 3.30 |

The native compiler with neither specialization took 3.068 times the VM duration. Guarded call sites reduced that duration to 0.729 of the general native version, winning all 48 pairs. The combined policy with standard Mid took 2.182 times the VM duration. The same guards with baseline Mid took 2.160 times the VM duration. Standard versus baseline is a small difference next to the frequency of publication. The parser issued 181,646 service requests, projected 1,583,645 input words and published 114,182 output words per batch. The VM won every comparison with combined native. Keep bytecode as the default. The arithmetic interval guard provides a measurable option in functions with proven integer inputs. Its ratio against call guards alone was 0.815 on the integer norm and 1.002 across the holdout set.

The VM took 1,231 times the SBCL duration by the same method. Combined native took 2,677 times the SBCL duration. These ratios include the particular runtime and language operations requested by these eight programs. A direct comparison of the generated integer instructions alone does not explain them.

CTK compilation and writing took 48.35 ms for a 237,468-byte private V8 artifact. SBCL took 21.23 ms for a 20,055-byte FASL. The CTK file stores reloadable intermediate programs. Machine-code generation for the new target happens on load. A fresh VM-only load took 10.56 ms, the combined native load 1,361.66 ms including 22 images totaling 320,320 ELF bytes, and SBCL load 0.74 ms. The separate profile attributed 382.13 ms to the Mid stage including verification, 485.03 ms to target preparation and generation, 281.21 ms to assembly, 76.91 ms to the one-time Node loader build and 2.31 ms to opening the 22 images. Timings at nested phases overlap. The overhead of instrumentation makes their sum unsuitable as a replacement for elapsed time.

The [flow, activation and lowering probes](../gate/86-native-evidence.ts) form part of the cumulative replay. [Run it](../scripts/43-replay.sh) from the repository root. For timing, link only `gate/64-paired.ts` and request `tools/bench/uu.sh LABEL` on uu. The file worker accepts only the artifacts created by its paired compiler in its own temporary directory. CL-017 replaces that experiment-specific private representation with an explicit file contract.

### Final execution evidence

Read the [completed checkpoint](../sources/cl16-resume.txt) together with the [original checkpoint](../sources/cl16-checkpoint.txt). The planner required 2,655 items, including the backend, Mid and toolkit tests added explicitly to its plan. On r7739 the x64 JavaScript test job ran past its second time allowance. Its [last batch](../sources/43-js-timeout.txt) shows interruption by the scheduler. The other 2,595 items passed. Changing the configured allowance also changed the job identities and would have repeated the whole checkpoint. I cancelled [that request](../sources/cl16-retry.txt) before it produced a result. On the original configuration, r8518 reused the 2,595 proven items and executed the remaining 60 to completion. The submitted tree for this final verdict was `e0a9f0ba2d6e693a`. The full wait of 86 minutes and 34 seconds included over 85 minutes in the queue.

| Scope | x64 on uu | AArch64 on bling |
|---|---:|---:|
| Common Lisp, checks off and on | 679 each | 679 each |
| Native execution subset in the replay | 43 each | 43 each |
| Run package, checks off and on | 20 each | 20 each |
| Scheme, checks off and on | 103 each | 103 each |

The [cumulative request r7792](../sources/cl16-replay.txt) completed all 42,612 obligations in 134 minutes and 1 second on tree `d71162bf0c94fcf8`. Their units include test files, separate checking modes, both architectures, and suites that cover many Lisp forms in one item. The count cannot be used as an ANSI test count. In particular the transport probes, static control checks, native policy comparisons, relocated application and SBCL oracle have different roles. A code path can satisfy all of these application comparisons and still have an unsupported language operation. The later release review measures that question against the original registry.

The completed experiment supports making the native backend selectable, keeping the portable VM as the default, and using the native backend to investigate lowering and boundary cost. It establishes no native speed advantage for the suite as a whole and no native artifact persistence. Recompile Core on each target. When reviewing a future change repeat the measurement with the same batch sizes and checksums before comparing times.

## Later

- RET5 compares the Scheme and Common Lisp publication rules, value-to-slot assignment and use of toolkit passes on real emitted programs.
- CL-017 owns durable compiled files, dependency checks, external libraries and callbacks from outside the Lisp machine.
- CL-018 qualifies whole systems and platform combinations over sustained execution and publishes the release decision.
- Concurrent access to the same world requires a synchronization protocol beyond the synchronous contract.
