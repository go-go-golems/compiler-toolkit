---
Title: Reviewing native call boundaries across Common Lisp and Scheme
Ticket: CTK-CL-RET5
Status: active
Topics:
    - frontend
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/native.ts
      Note: Compilation, invocation, teardown
    - Path: repo://apps/common-lisp/src/world/native-frame.ts
      Note: Frame ownership, pack and publish
    - Path: repo://apps/common-lisp/src/world/native-mid.ts
      Note: Service exits and guard misses
    - Path: repo://packages/run/src/native/window.ts
      Note: Borrowed synchronous scratch storage
    - Path: repo://apps/scheme/src/lower.ts
      Note: Scheme call and tail transfer lowering
    - Path: repo://apps/scheme/test/engines.test.ts
      Note: Native reentry and result memory use
    - Path: repo://packages/mid/src/opt/gcroots.ts
      Note: Precise roots and slot assignment
    - Path: repo://packages/mid/test/gcroots-precise.test.ts
      Note: Reload and control-flow tests
    - Path: repo://packages/run/src/native/instance.ts
      Note: Native scalar transport
    - Path: repo://packages/toolkit/src/std/liveness.ts
      Note: Live values at and across instructions
    - Path: repo://packages/toolkit/test/blocks.test.ts
      Note: Edge and loop examples
ExternalSources: []
Summary: Compare native liveness, publication, transport, transfers and guard costs on real Scheme and Common Lisp workloads.
LastUpdated: 2026-12-15T21:49:00-05:00
WhatFor: Prepare a reviewed design for the Common Lisp implementation roadmap.
WhenToUse: Use this review when changing a call convention or the set of roots visible at a service.
---

# Reviewing native call boundaries across Common Lisp and Scheme

## Start with an observable call

A caller holds the only reference to a mutable cell. Its callee allocates, triggers collection and returns. The caller reads the cell again. Which compiler operation kept that reference alive, and which value does the caller read after the collection?

This question connects [CL-016's native implementation](../../CTK-CL-016--general-common-lisp-native-compilation/design-doc/01-compiling-live-common-lisp-functions-through-mid-and-native-code.md) with the Scheme compiler. Both clients emit Mid, the toolkit's scalar intermediate representation. Both need accurate knowledge of what can be used after a call. Only one currently runs its collector in generated code. This retrospective must demonstrate the smallest useful common mechanism and identify any duplicated implementations to remove.

### Domain and prerequisites

The review covers synchronous execution of supported Common Lisp units and closed Scheme programs on the repository's Linux x86-64 and AArch64 native targets. Include calls between generated and host code, normal and nonlocal returns supported by each client, nested calls, collection and re-entry in the same process or native host. Hold target and compiler revision fixed within each comparison. Use both Scheme front ends where they share lowering. Use bytecode and reviewed Lisp observations as the Common Lisp control.

The code baseline is `ff32cdc`. The CL-016 compiler is implemented. Full qualification is still running as this design is revised. Read the [runtime comparison](../../CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/design-doc/01-reviewing-object-layouts-and-library-boundaries-across-compiler-clients.md) for decisions on stable references and class invalidation. Treat all loaded native images as trusted compiler output. This review does not create a safe native sandbox for arbitrary object code.

The two entry paths have quite different measured costs. CL-016 obtained a stable integer answer in about 16 microseconds through the separate native process and about 0.10 microseconds through the Node-API scratch call on uu. Even with this cheaper call and both forms of specialization enabled, eight programs took a geometric mean **2.182 times the bytecode time**. Across the same input families, call specialization alone reduced time to 0.729 of general native time. The first question for RET5 is which remaining work actually requires entering native code. The second is whether the compilers can reuse the same rule for assigning physical storage. The third is how to observe results held in the Scheme instance. The [raw comparison](../../CTK-CL-016--general-common-lisp-native-compilation/sources/42-paired.txt) separates startup, loading, first invocation and steady execution. Keep these denominators distinct.

## Trace the three existing interfaces

An application binary interface (ABI) defines the representation of arguments, results, control transfers and owned storage at a boundary. There are three separate boundaries here. Treating all three as a single native call would make the cost of one conversion indistinguishable from the work of running the program.

```text
Scheme source -> direct / checked         Lisp verified Core
                 |                         |             |
             Scheme Mid                 bytecode     kernel proof
                 |                         +-- flow --+-- sites
           native module                                 |
                 |                                     Lisp Mid
      long-lived child process                           |
             invoke(main)                   synchronous Node-API leaf
                 |                                       |
      one tagged result, heap                service exit, updated lanes
      read by an owned snapshot              pack <-> activation <-> publish
                                                         |
                                                Lisp service or unwind
```

| Boundary | Source entry at the baseline | Contract |
|---|---|---|
| Host to module | `packages/run/src/native/instance.ts`, `nativeInstance` and `NativeInstance.invoke` | Validate exported signature and pass scalar bit patterns through the native host. `close()` releases the instance. |
| Scheme procedure call | `apps/scheme/src/calls.ts`, `planCalls` and `lower.ts`, `invoke` | A known lifted procedure receives captures and arguments directly. A closure call can use a packed convention and an indirect table entry. The procedure returns one tagged i64. |
| Lisp backend selection | `apps/common-lisp/src/world/backend.ts` and `native.ts` | `Executable.resume(id, frame)` returns a request. The machine executes the service once and chooses the next activation. An optional kernel checks its proof at entry. Inline calls can fail after prior effects and continue at that call. |

The scalar transport can be reused because it does not interpret a word as a Lisp value. For example, a Scheme immediate integer 7 is `28n`, as decoded by `apps/scheme/src/values.ts`. A Lisp fixnum 7 is `14n`, and the numeric kernel receives `7n`. Every representation fits the signature `i64`. Treating all i64 values as tagged references at a suspension would be unsound.

The following integration was exercised in `scripts/00-boundaries.mjs` against the pinned revision. The Scheme example deliberately returns an immediate value so the decoder needs no memory. Use the workspace exports for each package as in `apps/scheme/test/engines.test.ts` and [RET2's native caller](../../../14/CTK-CL-RET2--review-lisp-optimization-and-toolkit-reuse/scripts/02-grid.mjs).

```ts
const graph = compiler('(let ((x 6)) (+ x 1))')
const stages = graph.stages().describe()
const app = graph.get('direct')
const vm = nativeInstance(app.program)
try {
  const [bits] = vm.invoke('main', [], { params: [], results: ['i64'] })
  const value = decode(bits)
} finally {
  vm.close()
}
```

Both routes reported zero stage runs during inspection. Requesting `checked` uses the checked intermediate languages. The Lisp control below also inspects a graph before executing it. `bytecodeCompiler` starts from a read form. Keep the reader and its owning world alive while querying this graph.

```ts
const target = native(nativeWindow)
  .plan(mid.standard)
  .specialize(c => c.kind === 'call')
  .observe(event => trace.push(event))
const graph = target.extend(bytecodeCompiler(world, form), world)
const help = graph.stages().describe()
const functions = graph.get('sites').functions
// To install this policy for subsequent evaluations
session.use(target)
```

`native(nativeWindow)` alone selects all eligible operations. A specialization predicate executes during site planning. The observer executes at run time, after publication and before the service. `session.use()` selects bytecode for subsequent forms. It does not recompile old closures. In the design probe, asking for `sites` linked zero images and fired zero observers. A method that performs execution inside `describe` would break that property.

### What crosses a Lisp boundary today

Follow one existing call from `apps/common-lisp/src/world/native.ts`. `Native.compile` obtains one Mid program per linked unit. The link receives each function's scratch size and returns an object with `bytes`, `invoke` and `close`. One signed 64-bit array with room for the widest function is reused. Inside `native-frame.ts`, `pack` checks the entry, projects host state and clears write markers. `native-mid.ts` emits loads, branches and integer operations. The compiled function eventually sets an exit PC. `publish` installs new values before `machine.ts` hands the request to the observer or service. The GC can see active words from the machine even if the next invocation overwrites every lane.

| Area in `native-abi.ts` | Input ownership | Exit contract |
|---|---|---|
| Six raw lanes | PC, invalid exit sentinel, cleared counters | Requested PC, direct step count, successful call count, misses, kernel outcome |
| Argument pairs | Tagged value or NIL, supplied bit | No writes |
| Lexical pairs | Active words, modified marker initially clear | A set marker installs a new or changed value. Binds also update lexical restoration order. |
| Function pairs | Current cell, identity with original primitive | The saved evaluated callee and the cell must agree for a fast call. |
| Packet areas | A count of −1 means the entire incoming packet still belongs to the host. Only its primary or NIL is copied. | Zero means zero values. A positive count names exactly that many words. Untouched tails can exceed the static width. |

The native leaf cannot run a callback, allocate a Lisp object, request collection or keep the array after return. A guard miss is an ordinary exit with original operands. Any side effect that preceded that guard has already occurred. The service must continue with the saved operands and continuation.

### Reproducible design observations

Local Gate request `r1` on tree `51f1f77cfe835682` ran the scoped `cl/review-boundaries` suite. See `sources/ret5-design.txt` and `sources/00-boundaries.log`. The two iterations per batch exercise both parities. These are diagnostic counts and have no timing interpretation. A candidate here is a same-PC exit without a recorded guard miss, kernel attempt or dynamic function lookup.

| CL-016 program | All requests | Same-PC candidates | Tagged input words | Words at candidates |
|---|---:|---:|---:|---:|
| numeric | 36 | 14 | 443 | 174 |
| counter | 92 | 44 | 893 | 430 |
| visitor | 388 | 182 | 3,067 | 1,303 |
| parser | 1,433 | 677 | 12,528 | 5,602 |
| wide | 51 | 18 | 649 | 215 |
| escaped | 25 | 10 | 215 | 85 |
| bytes | 66 | 25 | 1,141 | 419 |
| defaults | 48 | 21 | 627 | 282 |

A same-PC exit is only a profiling hint. For example a function lookup can fail because the current cell is unbound. Its next execution might find a newly installed function. The optimization must use the instruction and the selected guards to prove that no native operation can run.

## Experiment A. Find what spans a suspension

Single static assignment (SSA) gives every definition a distinct identity. A block parameter is defined on entry. The predecessor supplies a value on its outgoing edge. A value is live at an instruction if some continuation can still read that definition before replacing it. A site map associates a compiler operation with its live storage and the continuation that can resume there. A suspension occurs where generated execution yields to a service and later resumes. A root is a live tagged reference made visible to the collector.

The toolkit already has an appropriate analysis. See `packages/toolkit/src/std/liveness.ts` and `packages/toolkit/test/blocks.test.ts`. The latter checks edge arguments, disconnected blocks and a loop requiring more than one traversal. Mid uses it in `packages/mid/src/opt/gcroots.ts`, `liveAcross`.

```ts
const facts = tk.std.liveness(fn, { coverage: 'all' })
const spanning = facts.across(sites)
const beforeSite = facts.before(block, operationIndex)
```

`operationIndex` excludes the block parameters. `across` walks backward, removes the current result, records the remaining live values and then adds the current operands. A last-use operand is absent from `across`. This is correct for a caller saving what it needs after an ordinary call. It matters when describing a host service that has yet to read its arguments.

### A worked negative result

I applied the source transfer rule to a simplified version of CL-016's NOTIFY example. The following pseudocode is a proposed test case. `first` is the tagged first result saved before NOTIFY, `arg` is its separately evaluated argument, and `cell` is retained for cleanup.

```text
entry(cell, first, notify, arg):
    result = invoke notify(arg)       # service can collect or transfer
    route result to normal or cleanup
normal:
    returnAfterCleanup(first, result, cell)
cleanup:
    noteFinish(cell)
    resumePendingTransfer()
```

The ordinary source instruction has two spanning inputs, `first` and `cell`. It also has two request inputs, `notify` and `arg`. If none alias and there are no other references, publishing only the two spanning inputs omits half the required tagged positions. The result does not yet exist. Replace `normal` with an ordinary return that does not use the cell and retain its use on an exceptional edge alone. Omitting that edge loses the cell as well. These are hand-derived counts for this graph, excluding the pool, debugger state and dynamic chain. They are not a measured frame size.

Now put the service on a block terminator and pass the saved values as edge operands to distinct continuation parameters. Those operands are consumed by the terminator, so `across` can be empty. Use `before` to check the values required to execute it. Derive resume storage from the actual successor operands and the values live into the successors. Supply service results on resumption. Include metadata uses explicitly via the IR's operands or the existing `uses` option. The smallest change is to make missing cleanup edges visible in the client IR. A second backward solver would have to reproduce the toolkit's fixed point.

### Compare publication protocols

```text
Scheme                                    Common Lisp as proposed by CL-016
caller saves tagged roots                 enter with rooted closure and arguments
    |                                         |
generated callee polls                    generated interval, no host collection
    |                                         |
collector rewrites slots                  return site plus live and request slots
    |                                         |
reload changed words                      validate and publish to host roots
    |                                         |
continue with updated references          run service, publish result, resume
```

Scheme calls `keepGcRoots(program.ir, { mode: 'precise', collectors: ['collect'], rootStack, isRoot: v => v.type === 'i64' })` in `apps/scheme/src/lower.ts`. Its invariant allows this predicate at collecting procedure boundaries. Payload addresses are confined to primitive operations. `apps/scheme/src/heap.ts` polls on procedure entry and rewrites roots. `packages/mid/src/trace.ts` defines eight-byte root slots. The precise pass reserves and clears a frame, stores roots when needed, reloads updated references and releases the frame on exit. Test both sides of a control-flow merge where only one path collects.

The Lisp heap updates its handle table while keeping object identities stable. Publication means registering tagged words in host-owned activations before the first service allocation. A native spill in another process cannot register a handle. A service may trigger a nested call, so copy required values out of reusable exchange memory before re-entry. Keep the pending transfer and any partial results live through cleanup. Publish the returned packet in its destination before dropping the outgoing roots. A raw arena offset must be recomputed after collection even when its handle is unchanged.

Compare the two protocols at the level of site observations. Each client should expose the operation identity, live values, outgoing operands, saved tagged locations, resume inputs and exit paths to a ticket driver. Record raw values separately. Follow the source origin of each store and reload through optimization. Verify coverage by comparing valid slot contents on every incoming path and host registrations against the site description. A previous store may still be valid. Validate negative fixtures by omitting one last-use request operand, one cleanup-only value and one reload after a moving collection. Keep intentionally incorrect maps in verifier tests. Never time them.

### Candidate for extraction, assignment of stable slots

The private `homeWords` in `packages/mid/src/opt/gcroots.ts` assigns each saved value a fixed slot. Two values that must be saved simultaneously require distinct slots. The simplest Lisp alternative is to give each value its own slot for the entire activation. That avoids a conflict analysis, but it can enlarge every suspension record.

I applied `homeWords` by hand to two sets of coexistence constraints in the order shown.

| Required sets | One slot per value | Greedy stable assignment |
|---|---|---|
| `{a,b}`, `{b,c}` | 3 | 2, since a and c never coexist |
| `{a,b}`, `{b,c}`, `{a,c}` | 3 | 3, because every pair conflicts |

The largest single set has two members in both cases. Reserving only that many stable slots fails on the second graph. Measure the actual number of slots, bytes copied and analysis time on the recorded sites of both compilers. Count simultaneous values across normal and cleanup uses. Include any request fields sharing this storage. Keep fixed ABI fields and raw scalars outside the trial.

If both implementations need the same assignment, factor the existing algorithm at the lowest shared layer taking ordered sets of values and producing a value-to-slot map. The function has no reason to see a Lisp class or a Scheme address. Its tests must prove non-overlap at every site, including repeated values across disjoint branches. If Lisp packs a fresh variable-length record per site, assigning permanent slots may add holes and provide no transport benefit. In that case leave `homeWords` in Mid. A remapping on every resume is a different contract and needs independent justification.

### A concrete extraction rule

`packages/mid/src/opt/gcroots.ts` applies this algorithm to the kept SSA values of a call. `apps/common-lisp/src/world/native-frame.ts` currently assigns a distinct pair of lanes to every lexical identity in the entire function. The second possible caller is now concrete. Lisp stores tagged words and modified bits in consecutive lanes and can change the layout locally. Use the following core only if a trial on real layouts justifies it.

```text
for each group in deterministic compiler order:
    for each identity x in group:
        record group under x
for each x in order of first appearance:
    used = slots of already assigned members in all groups containing x
    home[x] = first nonnegative integer outside used
return home
```

The suggested exported operation in Mid takes an iterable of readonly groups and returns a map keyed by the original identities. In Mid, supply each suspended call's kept values. In Lisp, supply **every active set**, including entries that immediately lead to cleanup. The physical offset is `base + 2 * slot`. Scope exit and nonlocal restoration happen in the host. No two distinct coexisting identities may occupy the same pair. Check just-created bindings against the next point. A binding the debugger still sees interferes even when lexical liveness says it will never be read by the program. A simultaneous assignment must also have read its source operands before overwriting any reusable location.

Check disjoint siblings, nesting, captures, variable reassignment, grouped bindings, cleanup and a branch whose two predecessors have different definitions. Try a deliberate collision and require verification to detect it. Count unique layouts, occupied pairs, largest frame, merged repetitions of identical sets and analysis time on real inputs. Mid's existing redundancy removal depends on a stable home across calls. Packing dense slots independently at every site could cause unnecessary stores and reloads. Keep this function at Mid's existing optimization layer if both clients retain it. A generic graph-coloring framework would need additional clients with materially different allocation policies.

### How to observe Scheme publication

Start with `apps/scheme/src/lower.ts`, where `pollHeap` tests for collection and `keepGcRoots` is applied to the emitted IR with `mode: 'precise'` and the instance's root stack. `heap.ts` defines that stack and the copying collector. It forwards objects into a temporary area above the old top and compacts live bytes back to the heap base. Stress mode poisons discarded bytes. A Scheme collector can move an object. The pointer used after the call must identify its new location. A mere comparison of final integer values can miss stale references into a region that has yet to be reused.

```text
caller                        callee or poll            collector
  write roots to stack
  reserve live extent ------> allocate, request GC ---> trace stack and fields
                                                       move objects
  read updated homes <------- return <--------------- forward pointers
  join with other paths
  use the forwarded value
```

Use real `direct` and `checked` programs. Check source identities and the selected call operators in the final IR, including tail transfers and the merge between a collecting path and its alternative. If a site is removed by optimization, report its absence and choose a surviving case before claiming coverage. For a stress run, enable the existing stress policy at heap polls and record how many roots actually move. Check actual cycles and post-collection aliases. Use stable sentinels or high-water observations in a ticket-only instrumented IR to measure root depth, dynamic writes and reloads separately from emitted counts. Compare shallow and deeper traversals of the same paths. Repetition should increase work without growing the set of suspended callers on a tail transfer. A non-tail version provides a positive control for the depth measurement. Record whether a disabled reload actually changes the outcome in a negative trial.

Do not introduce production tracing into generated functions to support a one-off experiment. The intent is to test the existing collector and to identify any necessary fix to root handling. Reuse the public compiler graph, Mid transformations and the existing heap test utilities where available. Use a returned list of shared pairs on a held-out path, test alias identity inside the program and compare its decoded contents through the native snapshot and WebAssembly.

## Experiment B. Calls, transfers and guards

Use real language fixtures and keep a count of entered native functions and service exits. A passing result produced entirely by the fallback path gives no native coverage.

| Workload | Controlled change | Observation |
|---|---|---|
| Scheme suspended caller and cyclic vector from `apps/scheme/test/heap.test.ts` | Force collection at the nested call. Compare known and indirectly selected procedures. | Two increments through aliases make the captured 40 become 42. Inspect forwarded references after return. |
| Scheme tail-recursive allocation and captured procedures | Compare self-loop lowering, a known tail transfer and an indirect tail transfer. | Root-stack use stays bounded with recursion depth. Older suspended callers retain their roots. |
| CL-016 counter with NOTIFY and UNWIND-PROTECT | Normal callback, then throw two values during the next callback. Collect at service entry. | First packet `(41 42)`, second packet `(42 :STOP)`, cleanup log `(42 41)`. |
| Lisp definition mutation | Change a called function inside a callback after a visible store. Invoke the current global and an earlier retained closure. | The global uses the new definition, the closure keeps its original pool, and the store happens once. |
| Arithmetic and generic dispatch | Alternate proven inputs with interval misses and class or method revision changes. | Count successful guards, misses by reason, slow calls and all resulting effects. |

Inspect the actual call forms. `lower.ts` can replace self-tail recursion by a loop and other tail positions by `tail.call` or `tail.call_indirect`. An apparent higher-order example can become direct through `planCalls`. Confirm which form survives optimization before assigning it to a measurement group. Reuse the moved-object, merge, repeated-call and overflow controls in `packages/mid/test/gcroots-precise.test.ts`.

For Lisp compare a general lowering and guarded lowering from the same compiled unit relocated into separate fresh worlds. Compile each world's verified Core with the selected policy. Use recorded inputs, definitions and callbacks, with no repeated macro expansion during comparison. At an entry guard a pure call can decline. After an effect, follow a local slow successor with the evaluated operands. Replaying the counter from entry would increment it twice. Include zero results, NIL, multiple results, recursive callback entry and a cleanup that replaces a pending transfer. Record which continuation actually resumed. Keep the unwinder and language-specific guard semantics in Lisp.

### Eliminate entry with no native work

The simplest approach would retain every crossing and optimize the native call itself. The scalar experiment showed that the call is already much cheaper than the process protocol. More importantly, an unconditional service at the very first instruction of a resumed region needs **no** scratch image. There are no updated slots to install or changed packets to validate. The authoritative frame already belongs to the machine.

Compute the predicate from a verified site after specialization. Use the same predicate in the emitter and on the host. A direct call for which no fast operator was selected always requests the machine. A guarded lookup still has to execute. A proven integer kernel has first refusal at PC zero. The rule also applies when only some calls in a function were selected by a policy.

```text
on resume(function, frame):
    check resume membership, active count and packet depth
    if this entry has no kernel and immediately requires a service:
        request = same pc, zero steps, zero reads, zero writes
    else:
        project current inputs
        execute synchronous leaf
        publish validated changes
    notify observer with original entry and request
    execute the requested operation once
```

The host must never predict the **result** of the service. A callback during a scope change can signal, start a nested call, inspect roots or choose an enclosing destination. Keep all that machinery in `machine.ts`. Count logical service requests and physical invocations separately. The equality between recorded invocations and a counting link is an independent test. Observers should report the same PCs, effects and values as in the control run even when the transfer counts change.

### Project only the inputs that a region can read

At the baseline, `pack` visits all formal arguments, active lexicals, all referenced global functions and all incoming packet heads at each resume. A function containing several calls can project unrelated function cells many times. Try a second optimization independently of entry elision. Compute a demand set at each resumption. The node identities belong to the verified bytecode. The same program can have different demand sets when a different set of fast calls is selected.

Use `tk.view.graph` and `tk.std.dataflow` as `native-flow.ts` already does if analysis requires a fixed point. If the verified graph between unconditional services is acyclic, first try a simple reverse walk. The transfer is local to this segment. It never follows an unwinding edge into a handler because the machine must run first. The ordinary lexical liveness calculation still needs those exceptional edges. Its result determines what the continuation can require, not which scratch words the leaf reads.

```text
for each instruction p:
    if p always requests a service:
        successors[p] = {}
    otherwise:
        successors[p] = normal successors of p
repeat to convergence in backward order:
    after = union of demand at the chosen successors
    demand[p] = readHere(p) union (after minus writtenHere(p))
at entry zero add required arguments and dependencies of any kernel
for each resume retain only incoming locations present there
```

| Input | Demand rule | Pitfall |
|---|---|---|
| Argument pair | `argument` and `supplied`, plus kernel arguments | Absent and explicitly supplied NIL differ. |
| Lexical pair | A direct `read` needs the current value. Direct `bind` or `set` defines it. | Use identities through analysis. Apply shared physical offsets last. |
| Function pair | `function`, selected inline calls and kernel dependencies | The caller can have evaluated an old definition before re-entry. Never cache a cell across effects. |
| Packet primary | A test, projection, bind, constructor or selected call can read it. A push defines a new packet at its depth. | `one` can update a count without rewriting the primary. Keep the primary or project NIL for zero values. |

Start with conservative header initialization, counts and modified markers. A stale marker in the shared buffer is observable even if the corresponding value was never demanded. A callee can re-enter the same compiled unit between any two services. Reset every marker the exit code can examine. Preserve unchanged secondary values in the host. Defer narrower reset or output plans until measured separately. Compare the simple all-input baseline, the immediate-entry change and the input projection on the same programs. Remove candidate switches from production after the comparison. If a candidate fails a correctness check or makes real execution slower, retain its evidence and the simpler implementation.

Check a branch with a read only on the second path, optional defaults, a call that replaces its own function while evaluating operands, a kernel miss followed by a regular call, returning zero values, clearing an old packet marker, grouped binds, a tail of values wider than the native layout, re-entry, collection, pending cleanup and observer failure. A test link can poison reused scratch at a controlled point, remove a value or corrupt a length. Never apply a faulty variant to a timing run.

## Experiment C. Is the transport genuinely shared?

Scheme's existing native test invokes `main` through `buildHost` and `compileNative` and inspects the scalar reply. Its rational arithmetic test obtains a memory view on WebAssembly and uses `decode` to read a result list. Reuse that very list as the candidate second client for bounded native memory reads.

```scheme
(list (/ 2 6) (expt 2 -70) (+ 1 3/2))
```

The expected decoded result is `(1/3 1/1180591620717411303424 5/2)`. Reading one raw i64 cannot recover the list. The preflight tried `nativeWindow` on each real Scheme module. It correctly rejected both. The test programs have eight globals and one data segment, and the memory belongs to the long-lived instance. The WebAssembly view contained 131,072 bytes. The scalar result alone caused `decode` to request memory. Add bounded reads to the stateful instance instead. Preserve absolute offsets for the existing decoder, for example by copying a prefix beginning at zero. Compare its byte cost with a result region produced by generated Scheme code for the same values. A full copy of ever-growing memory is a poor default for small replies.

At the transport boundary validate module identity, export signature, capacity, in-bounds offsets and reply lengths. Check ranges as `offset <= size` and `length <= size - offset` after validating nonnegative integers. Reacquire memory after a call that can grow it. A scratch buffer belonging to one activation must not be overwritten by another before publication. Exercise malformed lengths and stale module references in Run tests. Test repeated load, redefine, collect and close cycles with retained old closures and record the peak live modules.

If both clients need checked range access, keep that operation in Run. Scheme decoding and Lisp activation encoding remain local. If Scheme needs only a read and Lisp alone needs transactional exchange, share only the range checks and ownership operations actually exercised. Use `nativeInstance` for the scalar Scheme invocation and the snapshot request. Keep a single implementation of each retained operation.

### Proposed Run API and ownership

Add one operation to the existing `NativeInstance`, with a short name describing the returned value. Prefer an explicit byte count and offset when the client knows a bound. For a prefix starting at zero, the decoder can use reference offsets without adjustment. The exact shape below is provisional until both clients and the existing memory API have been checked.

```ts
const vm = nativeInstance(app.program)
try {
  const [word] = vm.invoke('main', [], { params: [], results: ['i64'] })
  const copy = vm.snapshot(0, knownBytes)
  const value = decode(word, copy)
} finally {
  vm.close()
}
```

`knownBytes` is an explicit bound in the caller, for example the minimum memory size of the measured module when it has not grown. An exported memory used by a stateful machine may grow, so read the instance's current extent at request time. If the client needs the current size, obtain it through the same instance contract. A snapshot owns its bytes, remains readable after `close` and does not change when the next `main` resets the heap. An arbitrary subrange starts at local offset zero. Existing decoders that use absolute addresses must request a prefix.

Inspect `packages/run/src/native/instance.ts` for the named-pipe request loop and `host.c` for the module table. Resolve the live module and exported memory in the host. Validate requested lengths at both the JavaScript and C boundaries, including memoryless modules and empty reads at the end. Reuse the current line framing when it handles the measured payloads. Larger output than the input parser buffer must be read completely. Never form a pointer until the range has been checked against the current allocation. Report the decoded byte count and actual wire cost. Verify short replies or invalid encodings in a protocol test. There is no reason to expose writes, a borrowed pointer across process boundaries or a second host process for this operation.

The simplest alternative for this one case is a Scheme function that returns an integer checksum. It cannot test the reader's exact rational result or expose malformed pointer relationships. A dynamically generated copy routine that serializes only reachable objects can move fewer bytes. It must preserve tags, object identities and graph structure and would duplicate part of the decoder. Measure a bounded result region as a comparison before widening the transport API. Sharing range checks is valuable only where the address space and lifetime match. The scratch loader's bounded prefix and the stateful host's durable copy remain separate contracts.

### Integration order and change ownership

1. Save the two-client baseline and all pre-change controls. The design probe already verified scalar invocation, memory dependence, site inspection and service counts.
2. Work independently on Scheme publication tests, checked instance reads, stable home placement and Lisp resumption. The placement trial only owns the layout calculation. The transfer trial owns the inputs to that layout. Use distinct ticket scripts and diaries for each investigation.
3. Integrate the memory operation with the Scheme holdout and repeat both compiler routes. Integrate placement with projection, then repeat the malformed-layout tests. Run the same control with and without instrumentation. Recheck the CL-016 activation trace, relocated programs and bounded dispatch cases, including old and new method bodies.
4. Compare performance and costs by phase. Retain one implementation for each job. Review the public author surface with `packages/toolkit/docs/api-design.md`. Update source documentation, workspace guides and ticket references before final qualification.
5. Preserve the host verdicts with the versions and measurements. The final report should make it possible to reproduce both an accepted change and a rejected proposal.

### Follow a tail edge through the shared compiler

The real Scheme study exposed a further obligation. In `apps/scheme/src/lower.ts` a self-call can become a loop, a known other procedure can use `tail.call` and a dynamic procedure can use `tail.call_indirect`. These may return control directly to the enclosing caller. Mid represents either using a call-effect instruction followed by a separate terminator. Neither produces an ordinary SSA result. The receiving caller expects the **enclosing** function's declared results.

Before changing Mid, seven focused cases in `packages/mid/test/tail-references.test.ts` failed on the local Gate. See `sources/42-tails-before.log`. An exported function with a direct tail edge to a private function lost its only callee during dead function removal. A profiling import changed that same callee's index without changing the tail instruction. Both transfer forms lost read and write information. The verifier accepted inconsistent arguments and results, and the inliner misclassified a recursive component entered from outside.

| Consumer | Required interpretation |
|---|---|
| Dead function removal, profiling imports | A direct target is a function index even if the caller never resumes. A table slot and a signature number are separate index spaces. |
| Whole-program effects | A callee can read or write before returning to the caller's caller. Union those effects over all possible targets. |
| Call graph | An ordinary edge in one direction plus a tail edge back still makes a recursive component. Inlining a body that contains a tail transfer remains a separate decision. |
| Verifier | Check actual argument types, indirect selector and target results. The ordinary result attribute is absent on tail transfers. |
| Root publication | Propagate possible collection through tail edges. The old frame is not a suspended continuation at its own tail transfer. |

The simplest patch adds two strings to two local opcode lists. That leaves the remaining consumers inconsistent. Share direct and indirect classification and one function-index rewrite over definitions, instruction attributes and module references. Keep instruction-specific decisions, such as which calls can be inlined or require reloads, in their existing passes. Verify the altered module by name and index after serialization. Execute a real result through a qualified engine as an independent check.

## Measurement and decision record

Collect cold lowering, linking and instantiation separately from warm execution. For timed runs on uu pair the same input sequence across variants. Use both hosts for functional qualification. Measure a scalar echo, a generated loop performing the same work inside one entry, repeated host crossings, and the actual workload. Vary packet widths using the observed service-size distribution. An echo estimates the fixed cost of the transport. It cannot predict the total time saved by deleting a service that also performs allocation.

Interleave variants to limit drift. Where variation obscures the difference, report an inconclusive result and keep the simpler implementation.

Save revision, target, entry kind, optimized call form, plan, warmup, order, repetitions and checksums. Count publications, service bytes, guard outcomes, collections, resume events, high-water root depth and released modules. `GcRootsStats.stores` and `reloads` count generated instructions. Collect dynamic counts separately. Report timings with spread and separate instrumented from uninstrumented runs. Preserve contradictory observations.

The [RET2 ablation](../../../14/CTK-CL-RET2--review-lisp-optimization-and-toolkit-reuse/sources/ablation-summary.txt) found that two reduced plans and the standard plan all produced 1,302 aggregate WebAssembly bytes on the selection set. On held-out inputs the two-pass plan produced 181 bytes and the standard plan 173. Use the arithmetic and counter cases to select candidates. Hold back a recursive visitor with class changes and a Scheme list of shared pairs returned after forced collection to test transfer. Check the sharing in Scheme before decoding the list. Repeat on fresh inputs. Neither code size nor the number of changed passes establishes speed.

1. Keep drivers in `scripts/`, suites in `gate/` and raw traces and summaries in `sources/`. Use the project Gate playbook. Submit `npm run gate -- test --base <start>` in tmux. Use the timing family through `tools/bench/uu.sh LABEL …` on uu for measurements.
2. For each proposed extraction, show two actual call sites, the invariant both require, the simplest local option and the measured effect. Keep `tk.std.liveness` if it already answers both queries. Require evidence before changing its API. Remove superseded code and temporary selection flags.
3. Run the reached checkpoint on both hosts, including the relevant toolkit, Mid, Run, backend, Lisp and Scheme suites. Include the conformance counts and per-case observations. Review additional public API against `packages/toolkit/docs/api-design.md` and update the owning guide and tests. Publish the review with the retained owners, rejected experiments and open costs.

## Measured decisions after integration

Each number below describes a particular compiler configuration. The comparisons use the wall time of the same program for the same inputs. A ratio below one favors the numerator. For each workload the analysis takes the median of paired ratios taken within a rotation. The last column is a geometric mean of eight such medians, so the long parser workload does not dominate the answer. Read [the aggregation script](../scripts/47-paired.py) together with [the worker](../scripts/45-paired.mjs). They print absolute times in microseconds and retain CPU time separately.

### Which changes pay for themselves?

The two independent changes are (1) handling an immediate request in the host when there is no arithmetic for a native region to execute and (2) packing just the inputs the selected region can read. To separate their effects, the diagnostic program constructs all four combinations using the same compiler. The fifth implementation is the virtual machine. Each one occupies each position in the execution order once. There are eight programs, five rotations and five choices, giving 200 records per reservation. The 256-element workload also exercises every octet value. These diagnostic choices stay in the experiment. The public API has one native path.

| Numerator and denominator | First reservation | Repeat | Repeat wins |
|---|---:|---:|---:|
| Immediate handling / all crossings | 0.8476 | 0.8133 | 38/40 |
| Input projection / all crossings | 0.7263 | 0.7328 | 39/40 |
| Both / immediate alone | 0.7632 | 0.7519 | 38/40 |
| Both / projection alone | 0.8547 | 0.8298 | 37/40 |
| Both / all crossings | 0.6287 | 0.6161 | 40/40 |
| Both / VM | 1.7170 | 1.6919 | 3/40 |

Compare [the first summary](../sources/47-paired.txt) with [the repeat](../sources/47-repeat.txt). The repeat used CPU 15 on uu for 47 seconds. Its clock changed from 3,796 MHz to 3,790 MHz. The busiest other CPU in the group was active 0.3% of the interval, compared with 5.0% in the first reservation. The repeat's analogous CPU ratios for the last two rows were 0.6162 and 1.6921. These observations support both changes. They also show why a native default is premature. Only the numeric case has a median native/VM ratio below one in that run, at 0.9904. The other seven lie between 1.4717 and 2.3390.

The parser makes the competing costs visible. Its logical request count remained 181,646 per batch. The immediate path reduced real invocations from 181,646 to 96,006. Input projection reduced the 1,583,645 words packed into scratch storage to 190,087. The output count stayed at 114,182. The wall median fell from 789,338 to 488,563 microseconds. The VM completed in 208,881 microseconds. A reduction in the number of arguments crossing this interface cannot remove the cost of every remaining call.

The [broader six-engine measurement](../sources/44-summary.txt) includes startup, loading and SBCL. It recorded 600 rows. The optimized native strategy took 1.6985 times the VM time on the execution comparison and won four of 48 pairs. Its geometric mean relative to SBCL was 2,763.62. Load medians were 12.807 ms for CTK bytecode, 1,953.363 ms for the combined native strategy and 1.065 ms for SBCL. The native baseline with the less extensive Mid plan took 1.061 times the combined plan's execution time in this run. Cold code creation remains an important cost for short-lived clients. The SBCL number is a workload result, not an estimate for unrelated applications. Keep the VM default.

### A reusable primitive and two distinct runtime contracts

The shared primitive assigns a stable slot to each value subject to the simultaneous requirements at each program point. The simplest local rule, a distinct slot for every identity, is inexpensive but wastes memory across nonoverlapping lifetimes. Counting just the maximum width of a site is not sufficient either. Three two-element sites with pairwise conflicts can require three slots. [The placement study](../sources/37-stable-homes.md) gives a worked example and a direct comparison with the previous owners. On a repeat with all seven neighboring CPUs idle, the sparse placement took 3,121.10 µs across 1,656 Scheme functions versus 7,505.80 µs for the old Scheme placement. For 197 Lisp functions, compare the 205.50 µs with **170.24 µs**, the old distinct policy. The local cost increased by 35.26 µs. Use the client that actually existed as the baseline.

The shared invariant stops at placement. [The root publication study](../sources/15-scheme-publication.md) shows how Scheme repairs a live pointer after a moving collection. Lisp retains stable handles and a resumable VM activation. The two clients cannot share a rule about which bits are addresses or when a root ceases to belong to a frame. Similarly, [the native range study](../sources/24-transfer-review.md) measured a drop from about 1,300 µs to 63–68 µs for invocation and decoding on one bounded Scheme result. That supports the existing checked range copy. A single observed span does not bound a future result graph. Neither a general graph serializer nor a new execution framework follows from these data.

### How to check the evidence

1. Read the program, the two changes and the counters in [45-paired.mjs](../scripts/45-paired.mjs). Compare the checked client with the VM, including the order of service events.
2. Inspect [the first raw rows](../sources/ret5-factorial.jsonl) and [the repeat](../sources/ret5-repeat.jsonl). Run `python3 scripts/47-paired.py ret5-repeat` from this ticket directory. A win counts one paired wall measurement. Its magnitude appears in the ratio, independently of the win count.
3. Check the [combined Lisp replay](../sources/ret5-replay.txt). Gate r8054 ran all 155 selected items on the qualification tree. It covers the earlier studies and the new review exercises. The [repository checkpoint](../sources/ret5-checkpoint.txt) is independent of the replay.

### Disposition of this review

**Keep both crossing changes, the stable slot assignment and the checked native memory copy.** Retain one default VM and expose the optional native compiler. The compiler can reserve one slot for disjoint bindings in Lisp and use the same assignment algorithm for precise Scheme roots. A Lisp activation owns state during a service. A Scheme caller must be able to reload a moved object. Putting the two publication policies in one pass would make both sets of assumptions harder to verify.

The review also found inconsistent handling of function indices in the presence of direct and indirect tail transfers. Read `packages/mid/src/functions.ts` before editing a pass that deletes or inserts functions. A direct tail call names the callee. An indirect tail call refers to a signature and table. A `ref.func` in an initializer or in the function body still refers to an actual function. The shared enumeration and remapping rules now cover the code, exports, start function, element and global initializers, and optional debug names. The reference tests in `packages/mid/test/tail-references.test.ts` exercise renumbering, verification and profiling. A caller still owns updates to the function and type lists. Keeping a local list of operation spellings in every transform was simpler for a single pass and inadequate across inlining, elimination, alias analysis and profiling.

Checkpoint **r7994** accepted 2,655 items on tree `59e2805933770bff`. It ran 2,638 and reused 17 prior proofs. On each architecture both checking configurations passed 686 Lisp tests, 105 Scheme tests and 23 Run tests. On x64 both modes passed 113 Mid and 87 toolkit tests. The native specification groups on both architectures report 18,830 v1, 52,811 v2 and 205 exception-handling checks with 430, 1,112 and 9 respective skips. The evidence includes the representative Doom, Lua, SQLite and zstd workloads. The development checkpoint covered the reached workspaces. It was not a release or pull request verdict. The scheduler's elapsed 248 minutes and 2 seconds included time waiting for a reservation alongside other work on bling. It is not a timing comparison.

## Later

- CL-017 covers portable artifact loading and foreign calls across independent runtimes.
- CL-018 covers sustained complete-system qualification.
- Concurrent entry and cross-thread collection require an explicit synchronization model.
