---
Title: Choosing a native compilation unit and measuring repeated compiler work
Ticket: CTK-CL-RET6
Status: active
Topics:
    - frontend
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/backend.ts
      Note: Portable language backend and executable contract
    - Path: repo://apps/common-lisp/src/world/image.ts
      Note: Recovered pools and independent verification
    - Path: repo://apps/common-lisp/src/world/machine.ts
      Note: Entry publication, program ownership and release
    - Path: repo://packages/run/src/native/window-image.ts
      Note: Private verified native mappings
    - Path: repo://packages/toolkit/src/stages.ts
      Note: Fixed Core and bytecode inputs
ExternalSources: []
Summary: Trace the ownership of compiled programs and choose activation on measured application demand.
LastUpdated: 2026-12-16T02:44:36.005434346-05:00
WhatFor: Implement explicit backend selection at program entry without migrating live frames.
WhenToUse: Before editing the machine, image loader or backend policy.
---

# Choosing a native compilation unit and measuring repeated compiler work

## Start with a measurable decision

A Common Lisp application can save a running world and restore it in another process. The saved state includes reachable definitions, their literal objects, live bindings, the class hierarchy and a designated entry point. One CTK sample includes the system loader, its dependencies and a counter. The client needs the counter twice, and expects successive answers 43 and 44. What compiler work belongs between opening the file and returning 43?

The answer depends on two separate choices. A **compilation unit** determines which functions share code, literal ownership and retirement. A **compilation policy** determines when a unit first obtains executable code. The current native compiler uses the set of lambdas from one Core program as a unit. Restoration installs every such program with the selected backend. The eager policy is useful for validating an entire image and for clients willing to pay startup costs before accepting requests. It makes installation time proportional to all live programs, including those no request will ever reach.

Keep the existing unit. Add a way for callers to schedule its compilation at a function entry. Use the existing bytecode evaluator on earlier calls, leave already running frames on their original execution path, and use the compiled executable for the accepting call and subsequent entries. Preserve an explicit eager control. Measure cold loading, restored entry, repeated calls, memory and closure retirement. This review is a proposal for a new experiment on the CTK-CL-018 production sources. The candidate under qualification remains separate.

### Supported inputs

- A trusted synchronous compiler definition, a CTK Common Lisp session and programs admitted by its current reader, expander, Core and bytecode verifier. The policy accepts the same Core and bytecode stages for a direct evaluation, a compiled file or a restored program.
- A backend that consumes the documented `FormStages` inputs using `Backend.compile`. The implementation may return an executable or decline a unit. Deferred compilation supplies these two inputs. Source-only stages such as the original reader occurrence are outside this contract.
- Sessions in one JavaScript execution context. Selectors are synchronous functions of detached entry information and their own application state. They can use the same synchronous host interfaces available to compiler hooks. There is no shared mutable executable across processes or worlds.
- The existing native path accepts verified compiler-generated Mid leaves on Linux x86-64 and AArch64 with Node, headers and the system toolchain. Its windows have fixed word counts and synchronous entry points. Other backends may supply their own links. A portable test client uses the WebAssembly route from the existing native Mid tests.
- Files are the CTK-CL-018 compatible, trusted application sources, compiled units or worlds. The implementation must retain the current validation and size bounds before creating any pending policy. In particular, permitting delayed compilation cannot permit delayed validation of an image or its references.

No threshold for enabling native code is assumed. There is no requirement to promote all functions or to accept every unit. Rejected entries and an explicit decision never to compile a unit have different lifetimes, which we will model below.

## Follow one program through the repository

For the first reading, take a source form that defines a function and a second form that later calls it. A saved closure can also call that function without preserving either textual form.

```lisp
(defparameter *count* 40)
(defun next () (incf *count*))
(values (next) (next))
```

A source form is read into an occurrence carrying the location of the reader input. Macro expansion and lexical resolution produce Core, nested lambdas and their binding relationships. The bytecode builder consumes this resolved representation. It emits functions, a table of literal Lisp words and binding metadata. The verifier walks reachable operations and protected scopes, checking packet depths as well as ordinary and exceptional destinations. A packet can contain zero, one or several Lisp results. A function call that uses a value in a single-value context and a multiple-value return are therefore different operations.

A **pool** is a Lisp vector with one element per literal slot. A runtime closure refers to that vector and a function index, with further slots for captures. The machine uses the pool word as its program key. The program record holds Core, bytecode and the optional executable. The entry lambda has index zero. Other lambdas can escape that entry through global bindings or captured values. A pool stays alive while a reachable closure or active frame owns it. Redeclaring the name `NEXT` changes its current binding. A client holding the old closure can still call the older body.

```text
source occurrence                compiled file           saved world
       |                               |                       |
 expand, resolve               relocate literals         restore arena
       |                               |                 and references
       +-------------------------------+-----------------------+
                                       |
                             Core and verified bytecode
                                       |
                     pool word ----> installed program
                        ^              |           |
                        |              |           +-- optional executable
                 reachable closure     |
                        |              +-- entry decision, if pending
                        |
                active Lisp frame
```

Three code paths meet at this point.

1. `KernelSession.evaluate` reads forms in order, expanding and evaluating them with the definitions already established. `Machine.run` allocates a pool and invokes its entry. This ordering matters for a macro used by a later form.
2. `KernelSession.compile` builds a `CompiledFile`. Loading it with `Session.load` instantiates its units and evaluates load-time work. A FASL stores code and relocatable literal data. Installing it in two worlds gives each world its own locations and closures.
3. `restoreImage` reconnects pools to objects in a saved arena. The loader checks library digests, layouts, closures, captures and class relationships, and validates bytecode and heap references. It calls `Machine.installPool` on the recovered programs without re-executing their top-level forms. The user can then call `Session.start` repeatedly on the named entry.

All three paths need correct behavior before any optimization. There is already a complete implementation of bytecode execution for an installed pool without a native executable. Making an entry policy possible therefore requires no new interpreter. The necessary change is to the point at which the compiler acquires and publishes an executable.

### The backends and the role of Mid

The application-specific interface `Backend.compile(graph, world, original)` receives a graph with two guaranteed stages. `original` tests whether a current operator binding is still the original implementation. A compiler can decline a program. A selected target returns an `Executable` whose `resume` method runs until the next operation that requires the Lisp machine. Its byte count belongs to that mapping. Calling `close` releases its resources.

The native backend is one consumer of this interface. In `apps/common-lisp/src/world/native.ts`, `Native.extend` adds the following graph to the form compiler.

```text
core -------------> kernel --------------------+
                        |                       |
bytecode -> flow -----+ |                       |
                      v v                       |
                      sites -------> transfers  |
                        |                       |
                        +---------> Mid <-------+
                                     |
                         backend verifies and emits
                                     |
                       Run assembles and opens the image
```

- `kernel` supplies an optional integer specialization and its dependencies. A binding name alone is insufficient evidence for replacing a dynamic function call.
- `flow` proves where the bytecode machine can resume, including the number of packets and active control scopes.
- `sites` lays out the activation and selects the permitted specializations. The compiler checks the maps before lowering.
- `transfers` decides which words to put into the exchange buffer at a resumption. A request that needs only a machine service can be immediate.
- `mid` constructs a typed control-flow program for the chosen target plan. Mid is a possible representation of this backend's regions. The proposed activation decision needs no Mid type, operation or configuration option.

The generated instructions process direct work. The full Lisp machine owns the active frames, roots, packets and service operations. An invocation uses the scratch buffer of its executable until it publishes a request. Only then can `observe` inspect the region and re-enter the runtime. Changing that ordering would affect collection and reentrancy even in a program with no new compilation policy.

### What a native link actually costs

`packages/run/src/native/window-image.ts` clones the input IR. It verifies SSA, Mid, state restrictions, signatures, memory offsets and each declared prefix. It calls `compileMid` for the host target inside `window.target`, checks the prepared IR again, assembles a private shared object and opens it using a checked Node-API loader. The temporary file is unlinked. The handle keeps the mapping alive until close. The loader borrows the caller's typed array for one call and clears the address before returning.

On the earlier CTK-CL-017 [four-way measurement](../../../15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/47-summary.txt), eager native restoration took a median 67.420 seconds from process start through the first answer. The VM run took 2.202 seconds and selecting the application source only took 3.216 seconds. These numbers include the original system, toolchain and restoration workload. They motivate a new measurement. They cannot tell us what fraction of that time would disappear if the compiler made fewer links on a later tree.

## Establish the baseline with a real link

[The first probe](../scripts/00-probe.mjs) installed a toolkit instrument around the existing native link. A completed stage supplies `PassDone.result`. For `window.target` the result contains the actual emitted assembly. The probe produced 5 twice. It observed two equal strings of length 3,482 and two linked images totalling 27,360 bytes. This validated the observation point without inserting a second compiler.

For the [larger census](../scripts/01-observe.mjs), the key consists of the ordered decimal word counts followed by the complete assembly string. The prefix matters because the width is part of the loader's validation. The experiment compares strings exactly and keeps them for the duration of a run. It never uses them to serve a later request. There is no assembly identity requirement on the compiler. A change in instruction selection is acceptable when it preserves behavior.

```text
on link(program, widths)
    call the normal native linker once under an instrument
    read the emitted assembly from window.target
    key := (widths, assembly)
    if a previous handle for key is live, count one overlap
    increment live[key]
    give this request a fresh set of called function indices
    return the native handle with counting wrappers

on invoke(index, frame)
    remember this index in this request's set
    call the real entry with the original frame

on close
    close the native handle and decrement live[key]
    check every request was released at the end of the experiment
```

The five workloads in [01-census.mjs](../scripts/01-census.mjs) and the [image run](../scripts/02-restore.mjs) use ordinary application APIs. Every measurement below counts events from a single local Gate run. No laptop timing is used.

| Input | Links | Declared functions | Called functions | Never called units | Distinct keys | Active duplicates |
|---|---:|---:|---:|---:|---:|---:|
| One compiled CL-016 program | 22 | 53 | 33 | 0 | 21 | 1 |
| Two overlapping worlds | 44 | 106 | 66 | 0 | 32 | 11 |
| Two successive worlds | 44 | 106 | 66 | 0 | 32 | 2 |
| Repeated and changing arithmetic | 64 | 64 | 64 | 0 | 17 | 33 |
| Cold ASDF and sample | 2,276 | 4,640 | 2,140 | 423 | 2,114 | 120 |
| Restored ASDF and two calls | 1,043 | 3,372 | 1 | 1,042 | 1,008 | 35 |

Here a called function is a distinct pair of a link request and function index with at least one actual generated call. An entry serviced entirely by the Lisp machine can appear as never called. A unit can contain both called and uncalled functions. The number of native invocations, the number of units selected for an executable and the number of linked bytes answer different questions.

The first three rows exercise the same compiled definitions for arithmetic, captured mutation, generic dispatch, parsing, wide numbers, nonlocal control, octet arrays and optional parameters. The drivers use two iterations to exercise both branches of each parity-sensitive workload. Two worlds are the minimum to distinguish simultaneous ownership from sequential use. In the arithmetic row the program alternates an identical source form with values covering a four-bit domain. The second traversal makes every varying source a repeated request too. This is deliberately favorable to caching. It is a useful control for the other runs.

The real cold system opened 33,112,112 bytes of linked ELF files and made 5,715,571 generated calls. Overlapping identities explained only 1,645,056 bytes. Its distinct comparison keys alone occupied 17,528,014 bytes when encoded as UTF-8. A cache for every emitted string would therefore have a substantial cost even before counting the maps and live loaders. This count describes file sizes and encoded strings, not resident physical pages.

In the restored sample, opening the session had already linked 16,265,888 bytes while `native.entries` and `native.invocations` were both zero. The two calls to the saved entry generated two entries, 22 regions and eight actual invocations, all in one function. Of those bytes 16,252,112 belonged to units with no generated invocation in this workload. Even a perfect elimination of the 35 duplicate links cannot achieve comparable savings. The raw [cold](../sources/01-census.txt) and [restored](../sources/02-restore.txt) records are available for independent inspection.

### Alternatives and consequences

| Decision | Simplest alternative | Reason for this design |
|---|---|---|
| Leave the existing program and closure representation intact | Recompile each individual lambda the first time it runs | A program shares literal slots, guard proofs and transfer layouts. Unit-level demand already identifies 1,042 idle restored units without changing function indices. |
| Make activation explicit | Defer every backend silently | Existing applications observe callbacks during load and expect eager verification of target-specific constraints. A deliberate policy makes that time visible. |
| Perform selection in the machine | Store a lazy native handle behind `NativeLink` | A link wrapper already paid for flow, site verification, Mid and its optimization plan. It cannot tell a new runtime call from a resumption or decide to keep a live caller in the VM. |
| Keep the policy in Common Lisp | Add demand scheduling to `StageGraph` | The toolkit graph already computes a node on demand. It cannot choose when an application enters a Lisp closure, roots it or retires a pool. There is no second runtime with that same frame protocol here. |
| Recreate only the two stable graph stages | Keep the entire source graph until first use | The machine already owns resolved Core and verified bytecode. Retaining the source graph can also retain reader occurrences, expansion callbacks and temporary source state. |
| Preserve one execution choice per invocation | Re-read the unit's current executable after each return to the machine | A nested call can activate the unit after its caller has advanced. The caller can be between transfer positions. Changing it mid-frame requires an independent state conversion proof. |
| Compile a selected unit once | Cache native objects by source text or emitted assembly | Reusing source text ignores literal and binding identities. Reusing complete assembly still pays the compiler and requires a new lifetime protocol. The live-overlap census shows little benefit on the real workloads. |
| Let the author choose the entry predicate | Install a universal hot-call count | Cold installation, restored entry and interactive evaluation have different cost distributions. Counts alone cannot identify the profitable setting for every backend. |
| Preserve the artifact revision | Write native plans or code into saved images | The policy and host code belong to the receiving process. Core and the saved reachable object graph retain exactly the same meaning. |

## Proposed caller interface

The new component extends the application where the decision exists. A client still chooses the implementation of `Backend`. The execution schedule can be reused with a checked Linux window, a WebAssembly link or an application backend that declines some programs. Nothing in the entry predicate mentions numeric lowering or guest memory.

### Eager and first-entry clients

```ts
import { Session, native, onEntry, restore } from '@go-go-golems/ctk-common-lisp'
import { nativeWindow } from '@go-go-golems/ctk-run/window'

const eager = new Session().use(native(nativeWindow))
try {
  eager.evaluate('(defun next (x) (1+ x))')
} finally {
  eager.close()
}

const plan = onEntry(native(nativeWindow))
const app = restore(image, s => {
  s.use(plan)
  // Reinstall any application services required by this image here.
})
try {
  const before = app.describe().native.linked
  const first = app.start()
  const after = app.describe().native.linked
} finally {
  app.close()
}
```

Eager compilation continues to take place at installation. With `onEntry` the default selector accepts the first program entry. Evaluation of fresh source invokes the initializer as part of the load, so a first-entry policy usually has no savings there. Restoring an image executes no initializer. This is why measuring both cases matters. A session with no backend uses the VM.

### Compose a policy and a backend

```ts
import { mid } from '@go-go-golems/ctk-mid'
import type { ProgramEntry } from '@go-go-golems/ctk-common-lisp'

const chosen = (entry: ProgramEntry) =>
  entry.id !== 0 && entry.file.startsWith('/sample/')

const target = native(nativeWindow)
  .plan(mid.standard)
  .observe(region => recordRequest(region))

const selected = onEntry(target)
  .when(chosen)
  .doc(({ params }) => ({
    summary: params.filtered
      ? 'Use generated code when an application function is called.'
      : 'Compile each unit at the first entry.',
  }))

const session = new Session().use(selected)
```

Here `recordRequest` stands for the application's own receiver. The selector runs before compiling the unit. The region observer runs later after publication. Index zero is the initializer in the current Core grammar. Selecting a nonzero index does not compile just that index. It activates the entire owning unit. The filter above is an example for the sample layout, with names obtained from source spans. A library installed at another path can use a different predicate.

### Passive inspection

```ts
const policy = selected.describe()
const help = selected.help()
const state = session.describe().native
const linked = state.linked
const liveBytes = state.liveBytes
```

Inspecting the policy returns data and never asks the selector to decide a sample call. Help evaluates only a documentation callback, when supplied. The machine continues to account for actual executable acquisition, release, requests and invocations. A plan for a saved unit consumes no linked bytes until it receives an executable. The existing machine description may collect retired program records. It must never compile a program just to display a count.

### Type and timing contract

```ts
interface ProgramEntry {
  readonly id: number
  readonly calls: number
  readonly file: string
  readonly start: number
  readonly end: number
}

type EntrySelector = (entry: ProgramEntry) => boolean

// Public shape, omitting the inherited doc and help overloads.
interface EntryPlan {
  when(select: EntrySelector): this
  describe(): { filtered: boolean }
}

declare function onEntry(backend: Backend): EntryPlan
// The receiving Session accepts Backend | EntryPlan, or no argument.
```

`calls` counts entries offered to the selector for the current program, starting at one. It spans every lambda in that unit. It does not include service resumptions, host primitives or reentrant calls made during the selector or compilation itself. The file and source offsets come from the body span of the entering lambda. They are copied into a plain event. Changing the event cannot modify a Core span. The event carries no live heap object.

Each new unit takes the current selector from the plan. A later `when` call replaces the selector for future installations. The backend itself is held by reference. Its `compile` method reads its own settings when the policy accepts, which is also when specialization callbacks execute. Clients wanting different backend configurations concurrently should supply different backend objects. Changing `Session.use` applies to future installations. There is no automatic rescheduling of existing closures.

## Implementation guide

### Give each runtime object a single responsibility

| Owner | Persisted or live data | Lifetime |
|---|---|---|
| `EntryPlan` | Backend reference and author selector | Mutable configuration for future installations |
| Machine program record | Core, verified bytecode, pending selection or installed executable | One pool in one machine |
| Frame | Execution choice, argument slots, local slots, packet stack, dynamic scopes and control records | One invocation, including resumptions |
| Native executable | Scratch buffer, transfer maps, target reference and observer | One successfully linked unit |
| Saved image | Supported object graph, saved code, entry metadata and library identity | Independent of the installing process |

An executable is owned by the program record. The frame borrows it. Keeping a reference in a frame does not transfer release responsibility. The Lisp pool is already rooted by each frame, so retiring the program cannot race a live call on the supported synchronous path. Reuse the existing close logic in `Machine.release`. A pending policy owns no target to close.

```text
                install
                   |
          +--------+----------+
          |                   |
    ordinary backend       entry plan
          |                   |
          |               waiting <---- selector declines
          |                   |            ^
          |             publish frame      |
          |                   |            |
          |               selecting -------+
          |                   |
          +------------> compile once
                              |
                      +-------+--------+
                      |                |
                   linked          VM only
                      |                |
                      +--------+-------+
                               |
                        pool retirement
```

The diagram omits two short-lived situations. A callback can re-enter a unit while the first entry is selecting or compiling. In that interval the new frame runs in the VM. It is already possible to execute this unit because its bytecode and literal pool were installed first. Separately, an author hook can raise an exception. Use the existing machine error and unwind path. Remove the temporary lock on evaluation by returning the pending decision to its owner when an attempt did not complete. Never retry the same invocation or duplicate effects by running it from the beginning.

### Install programs without retaining source stages

Put the public description and entry types beside `Backend` in `apps/common-lisp/src/world/backend.ts`. Use the toolkit's `Documented` for static or callback help and a typed method for passive inspection. Re-export the author-facing names in `src/index.ts`. Pass the selection through `KernelSession.use` and the existing machine and image runtime references. The bytecode interpreter and native backend need no second compile entry point.

Factor the existing bookkeeping in `Machine.installPool` into one operation that calls `Backend.compile`, publishes the returned target, and accounts for `linked`, cumulative `bytes` and `liveBytes` only on success. Retain the original graph when compiling eagerly. In a delayed unit, hold the policy input, count and backend reference. At the selected entry construct `fromCore(unit.core).set('bytecode', unit.program)`. The `set` supplies the existing verified program. The toolkit graph allows the backend to extend it and compute dependent nodes normally. `world/unit.ts` already uses this fixed-stage operation when linking relocated bytecode.

The graph must be local to that compilation. CTK-CL-017 identified a concrete V8 retention bug in which a closure around a live target also retained the private Mid clone and compiler values. Its fix constructs the published handle outside the loader's lexical scope. Keeping a deferred closure over the source graph would introduce a similar lifetime error at an earlier layer. Store only a detached selector and target on long-lived pending records. The author owns any data their own selector captures.

```text
install(pool, graph, deployment, fresh)
    program := graph.get("bytecode")
    core := graph.get("core")
    check pool and literal count
    attach existing name roots
    publish the program under pool
    if deployment is an entry plan
        bind the current selector to this program
    if fresh
        publish the initializer frame with its ordinary roots
    if deployment is an eager backend
        link using the original graph and existing original-binding test
        make the initial frame, when present, use that executable
```

The first callback in the eager case can already cause collection. Preserve the ordering of the frame publication even if a refactor makes it tempting to link earlier. During restoration the decoded arena supplies those roots. The compiler must never run merely because the deserializer reads a value for the pending path.

### Choose once at function entry

`Machine.invoke` already resolves symbol functions, expands `FUNCALL` and `APPLY` redirects, checks arguments, installs captured cells and assembles a program frame. Wait until the frame is visible to the root visitor. Then select its execution mode exactly once. Host functions have no program entry of this kind. A compiler should never see them as potential Core units.

```text
after publishing a program frame
    take the pending decision from this unit, if any
    while it is absent, a recursive invocation uses current code
    if there was a decision
        increment its per-unit count
        build detached entry information from the entering lambda
        if the predicate declines
            restore the pending decision
        otherwise
            use the fixed Core and bytecode stages to compile
            publish the executable, or keep the unit on the VM
    let the frame borrow the unit's current executable

on each machine resumption
    if this frame borrowed an executable
        run its region, publish state, observe and service its request
    otherwise
        execute the next verified instruction
```

When a selector returns false, the next program entry can still choose compilation. When a backend returns `undefined` after being chosen, its decision is final for that installation. Calling the same backend again on every entry would repeatedly execute an author callback and mask a configuration mistake. Keep these cases distinct in the tests.

Consider a recursive factorial with a protected cleanup, where the outer call is interpreted and the recursive call compiles the unit. The outer caller can have a pending multiplication, a return destination, a local binding and a cleanup record. It has executed part of a verified instruction sequence. Its next instruction might have no native entry in the region layout. A global switch consulted on every iteration of `Machine.drive` would therefore be incorrect.

```text
time         caller                 nested call             program
 t0          VM frame pushed                                  pending
 t1          suspends on call        frame pushed              pending
 t2                                  select and link           linked
 t3                                  generated region          linked
 t4          VM resumes              return packet             linked
 t5          cleanup and return                                linked
 t6          later call borrows the same executable            linked
```

A nonlocal transfer is an equally important test. When the nested call throws through a protected caller, the machine owns the transfer, restores the dynamic state and executes the cleanup using the original caller frame. No generated frame migration or second exception stack is needed.

### Linkage and release checks

The loader has already validated the instructions and returns a handle with synchronous `invoke(index, frame)` and idempotent `close()`. Preserve that interface. Do not memoize a mutable exchange buffer by assembly, attach a host pointer to a Lisp object or serialize an open window. Release the installed target exactly once through the normal pool collection or session close. An unused plan can be reclaimed with its pool. A saved image reconstructed under another backend receives the receiving session's policy.

The trusted author can observe a link, request GC from an instrumentation callback or enter a different function. Test both a callback that completes normally and one that raises. If a loader hook raises after loading, Run's existing scope closes its unpublished handle. If a frontend supplies a different backend, the backend remains responsible for resources it acquires before it returns. A successfully returned executable belongs to the machine.

### Files to read and edit

All source paths below are relative to the repository root.

| File | Locate | Why it matters |
|---|---|---|
| `apps/common-lisp/src/world/core.ts` | `Span`, `Lambda`, `CoreProgram` | Source locations and entry index |
| `apps/common-lisp/src/world/bytecode.ts` | `compileBytecode`, `fromCore`, `walkBytecode` | Existing verified representation and graph construction |
| `apps/common-lisp/src/world/backend.ts` | `Backend`, `FormGraph`, `Executable` | Add the entry policy beside its consumer interface |
| `apps/common-lisp/src/world/session.ts` | `use`, `compile`, `load`, `install` | Author control and future installations |
| `apps/common-lisp/src/world/unit.ts` | `link`, `CompiledFile.instantiate` | Existing fixed stage and relocation |
| `apps/common-lisp/src/world/image.ts` | `programs`, `restoreImage` | Restored programs, integrity checks and roots |
| `apps/common-lisp/src/world/machine.ts` | `Unit`, `Frame`, `invoke`, `installPool`, `drive`, `release` | Decision, publication, resumptions and retirement |
| `apps/common-lisp/src/world/native.ts` | `Native.extend` and `Native.compile` | Reuse the compiler unchanged |
| `apps/common-lisp/src/world/native-mid.ts` | `emitFunction`, `lowerNative` | Literal identity and function indexing |
| `apps/common-lisp/src/world/native-transfer.ts` | `transfers` and `transferAt` | Machine entry positions and immediate requests |
| `apps/common-lisp/src/index.ts` and `apps/common-lisp/README.md` | Public application API | Export the author vocabulary and runnable examples together |
| `packages/toolkit/src/stages.ts` and `instrument.ts` | `StageGraph.set` and `PassDone.result` | Use existing graph and instrumentation contracts |
| `packages/run/src/native/window-image.ts` and `window.c` | `verifyWindow`, `withWindowImage`, `invoke` | Code ownership and trust boundary |
| `apps/common-lisp/test/native-web.ts` and `native-machine.test.ts` | Alternative link and machine tests | Exercise separate target implementations |
| `apps/common-lisp/test/image.test.ts` | Recovery across sessions | Check the same saved state under different policies |

No new runtime module dependency, host tool, artifact section or shared compiler abstraction is required for this design. The existing `StageGraph` provides fixed inputs, `Documented` supplies inspection, the existing `NativeLink` supplies execution and the machine already tracks ownership. The missing capability is a choice at a language-specific program entry.

## Validation and measurement

Separate language correctness from compiler work. Instrumented builds can change the cost of every pass. Use them for counts and stage order. Collect elapsed time with a separate uninstrumented driver. Keep the Lisp results, selected actions and checksums identical.

### Establish behavior at the call boundary

1. Verify the existing earliest observable events. An eager backend still runs for every installed program. A fresh initializer is visible before the compiler can collect. A deferred restore runs no backend callbacks. The first call can link and return a value. A second call reuses the executable.
2. Check the documented entry metadata against source, a precompiled file and a restored application. One predicate rejects an initializer and accepts the first nonzero entry. Another accepts the second offered call. Two offers are the minimum needed to distinguish rejection from permanent abstention. Confirm that a declining backend is called once and no target is counted.
3. Compile during recursion. Cross interpreted and native callers in both directions. Check multiple values, mutable closures, special bindings, cleanup and a throw whose catch is outside the compiled call. Assert exact callback order and coverage of the two modes, not the generated instruction spelling.
4. Trigger a collection while the selector and linker are active. Re-enter the same pool during selection or linking. Confirm that the nested call runs exactly once in the VM and that only one executable becomes live. Trigger a compiler exception with the same hooks, inspect the surviving runtime and distinguish a later call from replay of the original one.
5. Hold an old closure during replacement. Capture calls to each target's `close`, retain the old binding until explicitly released, and collect before and after. Count unactivated units separately. Save and restore under a different policy and prove a changed host selection cannot alter the saved counter or apply the initializer again.
6. Require the checked native window, the existing WebAssembly client and an author backend with a deliberate decline. Run both toolkit checks settings. Include an independent comparison to the VM using the existing multi-workload arithmetic, dispatch, control and parsing program.

Verify that no compiled code is executed from untrusted bytes by this new route. Keep the loader's existing structural and reference tests on the deferred path, with a counter that would expose any eager call. Input validation belongs before the policy. Target verification belongs at compilation.

### Reproduce the preliminary measurements

Run from the repository root on the review branch. The script uses the same pinned inputs as CTK-CL-017. Use the local Gate executor for counts or the normal configured server for the host matrix. The gate flag `--here` still creates an isolated checked tree. `--base` names the branch point. Additional probes, receipts and commands are recorded in the diary.

```sh
ticket=ttmp/2026/12/16/CTK-CL-RET6--review-native-compilation-units-and-ownership-across-compiler-clients
npm run -s gate -- link "$ticket/gate/50-census.ts"
checks=cl/entry-assembly,cl/window-census,cl/window-restore
npm run -s gate -- test --base 8df03f6 --no-supersede \
  --also "$checks" --suites "$checks"
npm run -s gate -- unlink 50-census.local.ts
npm run -s gate -- plan checkpoint --base 8df03f6
```

Put focused Gate suites and timetable inputs in this ticket. Exercise the app tests in both checks modes and the normal app and dependency checkpoint on both architectures. Compare the historical application coverage on the affected execution paths. A link-count reduction alone cannot pass the correctness gate.

### Separate compiler costs from the cost of the resulting program

Use the already pinned ASDF application with a fresh worker for each policy. Build the same image under the VM and hand identical saved bytes to the chosen receiving policies. Check two successive answers in each fresh process, then a growing run of repeated actions with an independently derived sum of the counter values. Use both orders of every pair by rotating the complete list of policies and its reverse, or an equivalent balanced schedule. Keep each worker's raw samples.

For an entry-only process, separate the work done before the loader returns from the first request. A client could otherwise appear to start quickly by moving all compiler work into the first request. Report both the first request and start through first answer. The steady section begins after activation. Use the existing calibrated batch protocol when collecting throughput. Confirm the callable identity, number of links, generated entries, actual invocations and checksum in every row. Do not time instrumented compiler tracing and then report it as plain application latency.

| Question | Measurement |
|---|---|
| How much work was avoided? | Installed programs, compiler selections, target links, generated file bytes, live bytes and releases |
| Was the first answer faster? | Process startup, image restore, first call, combined time to the checked result |
| Is the cost just deferred? | First and second calls, calibrated wall and CPU cost per operation after activation |
| Does a real build exercise more units? | Source bootstrap, system load, compile and load actions, first application entry and repeated loads |
| Does memory track the live workload? | Heap words, collections, resident process peak, linked file sizes and post-close observations reported separately |

The pre-work census observed many unused images on restore. For a fresh application every initializer actually runs. A fresh load with an always-accept policy is consequently a negative control for compile avoidance. A nonzero-index policy can avoid one-use initializers. Run it as a distinct experiment, including a simple VM control, and note any cost of delaying specialization or switching an application from VM to compiled code.

Request the calibrated measurements only through `tools/bench/uu.sh` on uu with the ticket's timing definition linked. Keep suite timings, process timings and steady-state costs in their correct categories. List the host, source tree, Node version, policy, order and sample range with every summary. A slower policy can be useful evidence without being enabled by default.

## Completion criteria

- The same application behavior and cleanup pass under eager, delayed and declined compilation, including both native architectures.
- The sample receiver can avoid compiling the system loader when it calls only the saved counter. The upper bound on useful savings comes from actual calls. A fixed number of assembly instructions or an identical binary is never required.
- The public policy has a minimal example, a composed example and passive inspection. The author can identify the exact callback time. The machine contains a single accounting and ownership path.
- Measurements include failed hypotheses, artifact and heap costs and a fair control. The final guide, release implications and review appear in the ticket and the technical report.

## Measured decision

Keep `onEntry` as a policy that a caller can select. A VM session stays the default. A caller passing a backend directly continues to request eager compilation. Commit `d1d11ad` introduced the change. The checked observation of a suspended frame is in `681dc7e`. Entry-based selection removed most of the native preparation cost for one use of a large restored system. It also introduced a measurable first-call cost and produced no general improvement in application throughput.

### The experiment

The [source of the six-way study](../scripts/04-measure.py) uses the same ASDF version, application, worker protocol, commands and heap accounting as CL-017. The policies apply at two distinct times. The following names are the exact labels used in the data.

| Label | What causes compilation |
| --- | --- |
| `vm` | No backend installed |
| `native` | Each installed program, including every program restored from an image |
| `entry` | First entry into any function of the program, including initializer zero |
| `functions` | First entry whose index is nonzero |
| `selected` | Installation if the program's source is the protocol driver or a sample file |
| `application` | First nonzero entry from one of the selected files |

A separate VM producer ran the application through the answers 41 and 42. It wrote one 4,545,159-byte image, whose SHA-256 is `fd87b22ad451adae5ca92b0ae636be196e87c97dcd654589caa7437c1fccd382`. Before and after each restore worker the driver recomputed the digest. Every worker observed 43 and 44 from the saved entry and 45 through the batch driver. The driver then advanced the same counter during calibration and the measured series. The [auditor](../scripts/05-summary.py) reconstructs each sum. It verifies the image-producing process separately and excludes it from the policy estimates.

Each restored worker then asked ASDF for the same system again. None of those requests compiled or loaded a new sample source file. That observation concerns the ASDF actions. The compiler may still have to activate code belonging to ASDF itself. Cold workers began with new directories, booted ASDF, compiled and loaded PACKAGE, OPS and READER and returned 41 and 42.

On uu, [r9121](../sources/clret6-units.txt) used timing CPU 15, Node v24.18.0, tree `fc63dee64c47c789`, label `clret6-units`. Six rotations put each policy in each process position once within each workload. The [948 records](../sources/clret6-units.jsonl) describe 72 measured workers and the producer. The [host record](../sources/clret6-units.state.txt) documents execution and neighbouring CPU activity. The tables give the medians across six fresh processes per cell. Open the [summary](../sources/05-summary.tsv) for every range, individual phase, CPU, memory and paired ratio.

### Opening an existing application

| Policy | Ready through first answer, s | First call alone, ms | Links before and after that call | Final links | Repeat ASDF, s | Peak MiB | Steady μs/call |
| --- | ---: | ---: | --- | ---: | ---: | ---: | ---: |
| vm | 2.158 | 6.51 | 0 → 0 | 0 | 0.538 | 301 | 39.52 |
| native | 72.055 | 16.59 | 1,052 → 1,052 | 1,053 | 0.885 | 1,408 | 51.22 |
| entry | 2.387 | 196.98 | 0 → 1 | 176 | 13.615 | 434 | 52.65 |
| functions | 2.446 | 195.43 | 0 → 1 | 175 | 13.580 | 435 | 53.06 |
| selected | 3.199 | 6.55 | 11 → 11 | 11 | 0.557 | 318 | 50.24 |
| application | 2.364 | 193.35 | 0 → 1 | 2 | 0.816 | 310 | 51.68 |

An unconditional first-entry policy took a median 0.03293 times the eager restore-through-first-answer interval within a rotation. The observed ratios ranged from 0.03177 to 0.03366. It had to compile the saved function on that first call, at a median cost of 196.98 ms for the whole call. The later batch driver was the second program. Returning to ASDF triggered 174 more links. The source-filtered policy avoided those links. In every process the machine released all its linked images on close.

All native policies made approximately 11 generated invocations per operation of the steady counter loop. That number includes the driver. VM execution took 39.52 μs per operation, with observed values between 36.70 and 45.98. The source-filtered entry policy took 51.68 μs, between 47.29 and 56.14. Its within-rotation median time ratio to VM was 1.256. The comparison concerns this stateful counter, which accesses the application through operations the native engine repeatedly hands to the machine. It motivates the separate transfer study in CTK-CL-022.

### Booting the system from source

| Policy | Through first answer, s | Bootstrap, s | Sample load, s | Links through first answer | Total process CPU, s | Peak MiB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| vm | 25.93 | 24.40 | 0.613 | 0 | 25.99 | 446 |
| native | 141.71 | 139.35 | 1.509 | 2,291 | 139.45 | 732 |
| entry | 144.34 | 141.59 | 1.780 | 2,291 | 141.66 | 733 |
| functions | 75.81 | 60.50 | 14.333 | 453 | 75.16 | 610 |
| selected | 27.14 | 25.30 | 0.960 | 24 | 27.26 | 445 |
| application | 26.34 | 24.01 | 1.379 | 9 | 26.36 | 445 |

The fresh-load negative control behaved as predicted. Each initializer runs, so unconditional entry selection made all 2,291 links. Its paired time ratio to eager was 1.017 with range 0.934 to 1.127. Excluding initializer entries cut the number to 453 but moved expensive activations into the first request to build the sample. For `application` versus VM, the paired median was 0.9998 with range 0.954 to 1.076. This experiment gives no clear evidence of a faster cold start than VM.

The earlier count of 1,043 restored programs and 2,276 cold links came from the unclocked census. That program does not install the timing protocol's definitions. The production cost experiment includes its driver and instrumentation controls. Use the 1,052 and 2,291 counts from the latter when accounting for these times. The exact-byte duplicate count is useful for choosing an experiment. It is never a compiler correctness requirement.

### Independent checks and reproduction

The [checkpoint](../sources/clret6-checkpoint.txt) passed all 366 items, including 812 Common Lisp tests in each mode on each host. The [client run](../sources/clret6-clients2.txt) exercised the cold and restored protocols on both hosts and the activation, application and image suites. Two historical frame observers initially assumed a frame would look up its execution mode from the shared unit. The diagnostic now inspects the actual frame. The [fresh replay](../sources/clret6-historical3.txt) with the corrected Gate client ran and passed all 155 items in r9537.

From the repository root the following commands inspect the archived data and reproduce the measurement with a distinct label. The last command removes this worktree's ticket registration. Use the exact worktree and tailnet wrapper from the [diary](../log/01-implementation-diary.md) when a host requires that path.

```sh
t=ttmp/2026/12/16/CTK-CL-RET6--review-native-compilation-units-and-ownership-across-compiler-clients
python3 "$t/scripts/05-summary.py"
npm run -s gate -- link "$t/gate/52-measure.ts"
OUT="$PWD/$t/sources" tools/bench/uu.sh clret6-independent
npm run -s gate -- unlink 52-measure.local.ts
python3 "$t/scripts/05-summary.py" "$t/sources/clret6-independent.jsonl"
```

## Later

- Consider per-function code splitting only after profiling expensive units with many cold siblings.
- Consider code sharing between worlds only if repeated compilation remains material and a safe lifetime contract pays for itself.
- Adaptive thresholds require workload-specific train and held-out evidence.
- Cross-thread activation and background linking require a separate synchronization design.
- Migrating a running frame to a different backend requires verified state translation for every possible interruption point.
- Recoverable heap pressure is CTK-CL-019 work. This review tests root visibility and does not alter the allocator's limits.
