---
Title: Compiling async functions and await for the CTK JavaScript host runtime
Ticket: CTK-JS-ASYNC-001
Status: active
Topics:
    - js
    - backend
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/src/front/assembler.ts
      Note: Layout, positions, handler records and verification
    - Path: repo://apps/js/src/front/generate.ts
      Note: Function generation, await syntax and deferred finally commands
    - Path: repo://apps/js/src/ir.ts
      Note: Operation definitions and exception control
    - Path: repo://apps/js/src/program.ts
      Note: Program representation and function keys
    - Path: repo://apps/js/src/runtime.ts
      Note: Closure invocation and host state
    - Path: repo://apps/js/src/translate.ts
      Note: Bytecode to ign control flow and register SSA
    - Path: repo://apps/js/src/verify.ts
      Note: Instruction and handler validation
    - Path: repo://packages/toolkit/src/ir.ts
      Note: Synchronous Module.run interpreter
    - Path: repo://ttmp/2026/12/12/CTK-JS-ASYNC-001--async-functions-and-await-in-the-ctk-javascript-host-runtime/scripts/01-host-order.mjs
      Note: Reproducible comparison of native and stepped execution
ExternalSources: []
Summary: Compile await into verified suspend and resume instructions, then run them with native host promises.
LastUpdated: 2026-12-12T19:32:16.337585954-05:00
WhatFor: Design and implement async JavaScript in the CTK host interpreter.
WhenToUse: When adding source support, inspecting activations or integrating browser applications.
---

# Compiling async functions and await for the CTK JavaScript host runtime

## 1. What the application needs

**CTK-JS-ASYNC-001 is a design for the JavaScript application in compiler-toolkit.** The code observations refer to CTK `3d99208` and PatchOS `6ecc332`. Paths starting with `workbench/` are relative to [PatchOS at the inspected revision](https://github.com/wesen/2026-12-13--pulse-ir/tree/6ecc33260492dace2b6a0a4ef8ad2da437fd3ed0). Compiler paths are relative to [the CTK checkout](https://github.com/go-go-golems/compiler-toolkit/tree/3d992083636851c43c436425178d47c0ee950d98) or its `apps/js/src` directory. The proposed compiler changes have not been made. The experiment in this ticket runs in Node and measures the behavior the implementation should reproduce.

Start with the Inventory window. The storage service resolves a filename to a file record. A second request needs the identifier from that record. By the time the second request completes, the click handler has already returned control to the browser. The current code in `workbench/workstation/apps/examples.ts` expresses the dependency with two success callbacks. This excerpt names the second one to keep the example short.

```js
os.call("storage", "resolve", {
  base: "root", path: "Inventory.json"
})
  .then(file => os.call("storage", "readText", {
    id: file.id
  }))
  .then(applyFile)
  .catch(report)
```

Here `applyFile` stands for the application's existing validation and state update. We want to let the author write the same operation as one ordinary piece of control flow.

```js
async function load() {
  setStatus("Loading…")
  try {
    const ref = await os.call("storage", "resolve", {
      base: "root", path: "Inventory.json"
    })
    const file = await os.call("storage", "readText", {
      id: ref.id
    })
    applyFile(file)
  } catch (error) {
    report(error)
  }
}
```

Clicking Load begins one **activation**, meaning one invocation of `load` with its own local variables and control state. An **await site** is a particular instruction in the compiled function. The two sites above are fixed at compile time. Clicking twice creates two activations that can stop at the same site and resume in either order. An inspector must distinguish those calls even when the source line is identical.

The design compiles each async function to one function in `ign`, CTK's JavaScript intermediate representation. Each invocation of the interpreter executes that function until an await or a final exit. At an await, it saves the values needed later and returns the operand to a small native async loop. The host JavaScript engine schedules a continuation while the browser is free to handle other events. The next interpreter call enters at the corresponding resume block. This keeps the compiler responsible for program control flow and the host responsible for Promise scheduling.

### Supported input and execution domain

The input is a script or function body accepted by `apps/js/src/front/generate.ts`, with the following additions. The target is the existing `compileSource → translate → HostRuntime` route in a JavaScript host with native async functions. PatchOS uses this route after its JSX transformation.

- Async declarations, named or anonymous async function expressions, async arrows with either body form, and object methods already represented as these function nodes.
- `await` anywhere permitted in those bodies by the script parser, including operands of larger expressions, branches, loops, nested function calls and existing try, catch and finally constructs.
- The existing parameter, closure, receiver, argument and lexical binding rules. The async addition also covers functions with no await.
- Ordinary values, native promises and thenables supplied by the host or the program. Successful return, rejection, caught exceptions and cleanup use the same generated control flow as their synchronous counterparts.

The existing frontend grammar still governs everything else. There is no new module loader, React renderer, promise library or second parser. The final section separates later language features and targets.

### Why change CTK at all?

Keeping the promise chains is the smallest way to run Inventory today. Compiling away async syntax before CTK could also make the source shorter. Both choices leave the inspector describing callbacks or helper code. We want a named activation, the actual await location, and a visible continuation in the program the UI server executes. The proposed changes to the source frontend, translator and host runtime supply those three pieces together.

## 2. Follow the existing program through the system

Read `packages/toolkit/README.md` and the sections on operations, control flow and interpretation in `packages/toolkit/docs/guide.md` and `design.md`. The shared toolkit lets an application define operations with evaluation functions. A **basic block** is a sequence of operations ending in a control decision. A block can transfer values to the parameters of its successor. The interpreter follows those transfers and calls the operations' evaluation functions. The JavaScript app supplies the meaning of JavaScript operations.

```text
PatchOS compiler worker
  JSX source
    | Sucrase removes JSX
    v
  script -> parseProgram -> analyze
    | FunctionGenerator + Assembler
    v
  Program -> encode -> window package
                             |
PatchOS UI server            |
  decode + verifyFunction <--+
    | translate
    v
  ign module -> HostRuntime.main()
    | publish(Component)
    v
  React calls a component or handler
    | HostRuntime.newClosure made the callable
    v
  Module.run -> ign operations -> host services
```

### From source to the application package

`workbench/workstation/jsx.ts` calls Sucrase with `transforms: ["jsx"]` and `disableESTransforms: true`. Consequently the compiler sees JavaScript containing the author's async syntax. `compileSource` parses with Acorn, computes bindings in `front/scopes.ts`, assigns function identifiers, and runs a `FunctionGenerator` for each function. The scope walk already visits expression children and takes care of the enclosing receiver and arguments for arrows.

The current refusal is in `FunctionGenerator.generate` at `front/generate.ts:199`. Expression generation also refuses `AwaitExpression` at lines 1065–1066. A nested refusal goes into `refused`. PatchOS checks that list and reports the function and source line. The PATCHOS-022 diary recorded `load at line 1: CTK cannot compile an async function`. Replacing the parser would leave both refusals in place.

`Assembler.finish` lays out bytes, decodes them back into instruction records and calls `verifyFunction`. A `Program` has a root and a map of functions by address. A `BytecodeFunction` carries instructions, parameters, registers, constants, source positions and exception handler ranges. Its `address` ties a closure to the correct compiled child, `id` names it within the program and `key` relates it to profiles. A function key is derived from the name and bytecode digest. None of these identify a particular invocation.

`workbench/bytecode.ts` serializes instructions as tuples and source positions as offset, character position and line. The wire format is the serializable representation that passes between the compiler worker and the UI server. Promise objects, live closures and operating system grants stay in the UI server. `compileWindows` in `workbench/workstation/runtime.ts` can recompile JSX and compare the resulting wire with the submitted package.

### From program to a click handler

The UI server calls `translate(decode(executable.wire))` in `ReactSession.tsx`. A translator refusal appears in `skipped`. The session checks that list before starting the runtime. `HostRuntime.main()` runs the root synchronously. Its call to the supplied `publish` function gives the host a component callable. When React later invokes a handler, the callable created by `HostRuntime.newClosure` assembles the receiver and arguments, records the call, and invokes `Module.run`.

The interpreter at `packages/toolkit/src/ir.ts:1190` allocates a fresh map of computed values per run. It evaluates a block, passes values along an edge, or returns the value supplied by a terminator. That map is local to the run. An operation returning a Promise merely puts a Promise in the map. A later instruction could immediately read that Promise as if it were the resolved file. That is why adding an ordinary `await` evaluation lambda is insufficient.

### Two existing build changes and the PR boundary

PatchOS already supplies two changes during bundling. They explain why the source in a clean checkout and the compiler in a browser can differ. Neither change implements suspension.

1. `workbench/document.mjs` registers `browserJS()` and adds `toolkit()` for compiler entries. In `workbench/toolkit.mjs`, `toolkit()` copies the Wasm backend files named in `wasm-origins.patch` to a temporary directory. It applies the patch there, reads the modified strings into a map and deletes the directory. The esbuild load callback serves those strings for the original paths. `structure.ts` attaches source values to tree instructions, `emit.ts` preserves contributors across instruction fusion and `pipeline.ts` exposes the parallel array. `workbench/inspection.ts` reads it to explain Wasm instructions.
2. `browserJS()` replaces the Node crypto import and digest expression in `apps/js/src/program.ts` as the file is loaded. The replacement uses `@noble/hashes` and keeps the synchronous function key calculation. A probe of the callbacks changed exactly the four sampled sources in memory. Node and browser hash functions produced `0ff830e8c68a` as the first twelve hex digits for bytes `[0, 1, 128, 255]`. Git showed a clean submodule afterwards.

The existing hooks suffice for PatchOS. For upstream maintenance, put instruction contributors in `packages/backend` with a check that fused instructions retain the contributing origins. Separately, make `apps/js` use a portable synchronous hash directly, declaring the library there. A change to asynchronous hashing would spread through synchronous assembly and import. Neither proposal adds a dependency to `packages/toolkit`. After each merge, update the submodule pin and remove the corresponding hook. This ticket concerns only async functions.

## 3. Represent an await in the bytecode

Use one small example to design the saved state.

```js
async function price(id) {
  const fee = feeFor(id)
  return fee + await quote(id)
}
```

`feeFor` must run once, before `quote`. Even if the source had written `feeFor(id) + await quote(id)` with no named local, the computed left operand would still have to survive. At the instruction level the **accumulator** holds the latest expression result. Registers hold locals and partially evaluated expressions. A **context** holds captured bindings shared by closures. Saving a dictionary of source variables would lose temporary values and could break the shared identity of bindings.

### The smallest addition to the existing format

Add `async?: true` to `BytecodeFunction` in `program.ts`, set only by the source generator for async functions. Pass it into `Assembler.finish` so verification sees it. Propagate it to `fn.meta.async` in `translateFunction`. The flag is necessary even for `async () => 7` because the caller receives a Promise. It also distinguishes the source convention below from arbitrary imported V8 listings. Preserve the existing bytecode-based key and source ranking. Consult the async flag separately when choosing an execution tier.

The generated `bytecodes.ts` already contains `SuspendGenerator` with operands `Reg, RegList, RegCount, UImm` and `ResumeGenerator` with `Reg, RegOutList, RegCount`. Use their existing encoding in a narrowly defined CTK source convention. Leave the generated opcode table and the listing importer alone. The first operand is `CLOSURE_REG`, the existing read-only pseudo-register identifying the function. It is a marker for these pairs. No mutable state is stored on the closure. The last unsigned operand is a per-function site number in emission order.

This convention avoids allocating a new opcode that would force changes to the decoder, assembler, wire reader and listing printer. It does not claim to run the V8 generator protocol. Imported generator instructions without the source flag continue through the translator's existing unsupported path. The workbench should label a verified pair with its source meaning, for example `await #0` and `resume #0`, while retaining raw instruction names in the listing detail.

```text
price, schematic bytecode

  ... evaluate feeFor(id), save the result ...
  ... evaluate quote(id) into accumulator ...
  SuspendGenerator <closure>, r0..rN, #0
  ResumeGenerator  <closure>, r0..rN
  Add savedLeft, feedbackSlot
  Return
```

The range notation represents a first register and a count. In the source generator, `this.next` is the first free register. It begins at `fn.registers` and moves with `temp`, `mark` and `reset`. The prefix it describes includes locals and allocated temporaries. Capture that prefix at the suspension point. Saving a narrower set would require a liveness analysis over the new control flow. A prefix is easy to audit, bounded by the existing register file and adequate for the small handlers here. The trade-off is retaining values that will never be read again.

### Emission algorithm

Keep `node.generator` and `for await` on their existing paths. Remove the blanket async refusal. Retain the existing parameter prologue, scope creation, expression order and return machinery. The following is pseudocode for the new expression case. `siteCount` belongs to the current `FunctionGenerator`.

```text
emitAwait(n):
    expr(n.argument)
    count = this.next
    site = siteCount++
    asm.position(n.start)
    emit("SuspendGenerator", CLOSURE_REG,
         reg(0), count, site)
    asm.position(n.start)
    emit("ResumeGenerator", CLOSURE_REG,
         reg(0), count)
```

The inner expression runs first so nested awaits receive their sites in execution order along that expression. Reset the position immediately before each emitted instruction. `Assembler.emit` consumes the pending position. If the operand itself contains a call, its location must not replace the location of `await`. A count of zero denotes an empty register list. Parameters and the context are saved separately by translation.

### Verification at a program boundary

`verifyFunction` already checks register operands, constants, instruction targets and handler offsets. Extend that function for marked functions. Use the same decoded records for a locally assembled function and a package received by the UI server. An ordinary verifier finding should include the existing function and instruction position.

- Check that each suspend is immediately followed by its resume and each resume belongs to one pair. Require `CLOSURE_REG` and the `reg(0)` base in both instructions, with matching counts. Report `await requires a matching resume` at the pair.
- Check consecutive site numbers in emission order. Report `unexpected await site` at the suspend. Loop iterations reuse the same site.
- Check that no jump, switch or handler enters a resume directly and that both instructions have the same enclosing handler ranges. Report `invalid entry into await continuation` at the target. A normal jump to the instruction after the pair is valid.
- At the package boundary retain the existing resource and source checks. Validate tuple shapes, valid opcode indices, finite nonnegative integer counts and offsets, and register spans before expanding lists or allocating frames. Validate unique addresses and the entry function before use. A small JSON number can describe a very large register count. In PatchOS, recompile and compare the source before trusting the decoded counts.

A verifier should never allow bytecode to select an arbitrary private frame field. The translator derives fixed frame reads from the verified site and the function signature. Extend `Tx` with local `suspend` and `resume` helpers implemented inside `translateFunction`, where the SSA state and frame parameter are available. Keep opcode dispatch in `TRANSLATIONS`. The frame never occupies a guest register. The browser continues to run trusted applications in its own JavaScript realm. Verification protects the executable format and does not isolate hostile JavaScript.

## 4. Translate one function into resumable ign

The existing `translate.ts` assigns each bytecode register a variable in `RegSsa`. SSA means static single assignment. An IR value has one definition. When paths supply different definitions for the same register, the builder can create a parameter on the receiving block. A block is **sealed** when all incoming edges are known. A late edge could otherwise invalidate a decision to use one incoming definition directly.

For an async function the entry selects either the original block at offset zero or a resume block. A normal return from `Module.run` has two meanings for the driver. A save operation executed immediately before the return means the value is the operand to await. A return without a save means that this invocation has finished its body.

```text
                   entry(frame.site)
                     /           \
                  start          resume #0
                    |                |
              feeFor, quote     restore slots
                    |                |
               save frame        rejected?
                    |             /      \
               ret operand     yes        no
                    |           |          |
             host awaits       throw    add fee
                    |                      |
              re-enter #0              ret total
```

The edge through the host in this diagram crosses two interpreter calls. It cannot carry an SSA value directly. In the second call the interpreter creates a fresh environment. A read of the original fee value would fail because the block defining it did not run in that environment. The resumed block must define a new value by loading the saved fee.

### The calling convention

For async functions append one private parameter `frame` after all ordinary parameters, including `argv` if present. The latter contains the actual argument array for rest parameters and `arguments`. Pop the frame before the current `argv` extraction in `translateFunction`. Adjust `declaredParams` in `ir.ts` to exclude both suffixes when they are present. The host uses that function when calculating the number of declared arguments. The frame must never change what the program sees as `arguments`, `this` or the function's arity.

```text
IR input    closure, this, a0 ... aK, [argv], frame

frame       site              entry or saved site
            offset            suspend instruction
            message           saved host message
            waiting           did this step suspend?
            failed, value     incoming completion
            slots             saved values

slots       CTX
            receiver, a0 ... aK (current values)
            r0 ... r(count - 1)
```

The closure and original `argv` remain in the driver's argument vector. Parameters can be reassigned, so restore their current SSA values as well. Store contexts and objects by reference. For example, while `price` is waiting, another closure may update a captured discount. Reading that discount through its original context after resumption observes the update. A cloned context would return an obsolete value. The accumulator is the outgoing operand before suspension and the incoming completion after it.

### Two small operations

Define the following operations in `apps/js/src/ir.ts` using the same `Ign.op` declarations as the context operations. These signatures are proposed. Both act on compiler-owned data. Put them with the existing nonthrowing operations in the `Ign.extend` list so the `THROWING` calculation does not wrap a frame access in guest exception handling.

- `frame_read(frame, {field, index?}) → value` reads the site, failed bit, incoming value or a statically selected saved slot. Use a read effect and keep host objects private.
- `frame_save(frame, ...slots, {site, offset})` writes the slot vector, records the suspend offset and site, and sets `waiting`. Use a write effect and no result. Use the existing `ret` for the awaited operand.

A new terminator, a second interpreter and a shared coroutine facility would all duplicate control flow already supported by `switch`, `br` and `ret`. Ordinary JS property operations are also a poor fit here. They imply user-visible property access and possible exceptions. These two operations describe only the private state required between interpreter invocations.

### Build the graph without inventing an edge

Use `successors`, `leaders`, `left`, `ended` and the existing handler walk. Treat the pair as a logical continuation during discovery. Substitute the dispatch edge for the logical edge when building real blocks. The following procedure keeps the counts consistent. The `left` map counts predecessors still to be emitted. `ended` informs the builder of outgoing edges and decrements the relevant counts.

1. During reachable-block discovery, a suspend ends its block and discovers the immediately following resume as its one logical successor. Count that predecessor once in `left`. Include only reachable sites in the entry switch. Dead code after a return must stay dead.
2. A resume starts a block. The entry switch goes to each reachable resume, with the original block zero as the initial path. Use a distinct entry value outside the unsigned site numbers. Call `ended` with those targets, consuming each counted edge once. If the function contains no reachable await, use the original entry jump.
3. At suspend, read the current context, parameter variables and register prefix through `RegSsa`. Emit `frame_save` followed by `ret(acc)`. Emit no jump to the resume and do not decrement its predecessor count again.
4. At resume, write the restored values into the SSA variables before interpreting the completion. Branch on `to_boolean(frame.failed)`. The rejection block passes `frame.value` to `Tx.throwValue` for this instruction. The success block assigns that value to the accumulator and continues normally.
5. Create and seal the two small blocks through the same builder operations used for the existing protected-operation splits. Record both edges before sealing. Keep `cur` aligned with the builder when changing blocks. Preserve `b.loc` on the save, restores and rejection edge. Leave the current unreachable-block removal and boolean branch verification in place.

A useful review exercise is to draw a loop that reaches the same await twice. The entry has one edge to that site. A successful resume reaches the loop back edge through normal code. The next suspension overwrites only this invocation's saved slots. There is no new block per iteration.

## 5. Execute the function and preserve exceptions

`HostRuntime.newClosure` already knows which IR function a closure runs. Keep its existing synchronous path for ordinary functions. For an async function create an actual host `async function` as the callable, attach the same `CONTEXTS` and `FUNCTIONS` entries, and preserve name and length handling. A native async callable cannot be invoked with `new`. An ordinary wrapper returning a Promise would otherwise require separate constructor handling and conversion of early throws into rejections.

Share the receiver normalization and actual-argument preparation already in `runtime.ts`. The source frontend resolves lexical `this` and `arguments` in an arrow. Keep that mechanism. Do not capture the receiver of a resume callback. Increment `runtime.calls` and call `feedback.invoke` at activation entry exactly once. The driver below is the body of the async callable itself. `runStep` is synchronous.

```text
async closure(receiver, ...args):
    count this invocation
    frame = { site: ENTRY, message: HOLE,
              waiting: false, slots: [] }
    actual = prepare(closure, receiver, args)
    actual.push(frame)
    announce enter with parent from currentAsync()
    try:
        loop:
            frame.waiting = false
            x = runStep(fn, actual, frame)
            if not frame.waiting:
                return x
            announce suspend at frame.offset
            try:
                frame.value = await x
                frame.failed = false
            catch reason:
                if isInternal(reason): throw reason
                frame.value = reason
                frame.failed = true
            announce resume at frame.offset
    finally:
        announce leave
        release activation metadata

runStep(fn, actual, frame):
    previous = runtime.swapMessage(frame.message)
    install this activation as current
    try:
        return runtime.module.run(fn, actual, runtime)
    finally:
        frame.message = runtime.swapMessage(previous)
        restore the previous activation
```

There are two important places to avoid an extra asynchronous boundary. Invoke the first step immediately so its initial effects are visible before control returns to the caller. Keep the final `return x` as written. Native async return adopts a returned promise. An additional `await` could change both ordering and which exception handler sees a rejection. No host queue, timer, manual test for a `then` property or special case for numbers is needed.

The driver uses `waiting` to distinguish a suspension from a completed body. A program is free to return an object with a property called `waiting`. Testing the guest result for an internal tag would either collide with data or invoke a getter. Only the private frame communicates the decision.

### Find the handler by the await instruction

For a call that throws before producing a promise, the existing protected-operation path already works. `ir.ts` wraps a potentially throwing operation marked `eh`, `HostRuntime.pend` records the exception, and `catch_branch` selects the handler. For a promise that rejects later, the interpreter has already returned. The new driver records the rejection in its own frame. On reentry, `Tx.throwValue` consults `handlerOf` using the paired instruction's offset. That function selects the innermost enclosing range.

```text
await quote(id)
  |
  +-- quote throws now --> existing eh operation
  |                            |
  +-- promise rejects --> resume, raise
                               |
                          handler block
                         caught(), CTX restore
                               |
                          catch or finally
```

Inside a protected range `throwValue` emits `raise` and a jump. The handler reads `caught()` and restores the saved context register identified by the handler row. Without a handler the existing `throw` exits the synchronous step, and the native async callable rejects. A thrown `undefined` is a real rejection. The independent `failed` bit preserves that distinction. Keep CTK's `isInternal` boundary when a nested async call propagates an engine fault.

The host has one pending exception field and a pending message field. The message initially holds `HOLE`, the existing sentinel imported by `runtime.ts`. A pending exception is consumed synchronously at handler entry. Never suspend between raising it and executing `caught`. Save and restore the current activation's pending message around each synchronous step using the existing `swapMessage` operation, including nested calls. Keep the previous host value in a local until the step exits. No activation should leave ambient exception state for the next call while waiting.

### Why finally works with the same saved slots

Read `FunctionGenerator.tryFinally` in `front/generate.ts:859`. It allocates registers for a token, a result, the saved context and a pending message. The token describes how control entered cleanup. The result holds a pending return value or the thrown reason. After cleanup the generated instructions examine the token and continue the original action, unless the cleanup itself chose a different exit.

```js
async function checked(p) {
  try {
    return await p
  } catch (err) {
    return describe(err)
  } finally {
    await release()
  }
}
```

Suppose `p` rejects. The first resume enters the catch, `describe` supplies a return value, and the generated code defers the return through cleanup. The second suspension saves the token and value with the ordinary registers. On fulfillment of `release()`, cleanup finishes and the token restores the pending return. On rejection of `release()`, the handler covering that second await determines the new exit. The earlier catch does not surround its own finally. Implementing another host-side finally dispatcher would duplicate the source generator's control logic.

Now replace `return await p` with `return p`. The return value is the promise object. The body takes its normal return path through cleanup, and adoption happens at the outer async return. That local catch does not receive a later rejection of `p`. This distinction is covered by the experiment below.

### Preserve the execution boundary

Inspect `integerFunctions` and `numberFunctions` in `speculate.ts`, and `translateAll` in `whole.ts`. Remove async functions from fast-tier eligibility before reasoning about callees. Preserve the existing machinery for recording refusals and for excluding direct callers whose targets cannot be compiled. At selection, explain `async function requires HostRuntime`. This also matters for async bodies with no await and no frame operations. They still return promises. Avoid entering the synchronous compiled call path or replaying a function that already issued a host request.

`Module.run` initializes fuel from `ctx.fuel` on every invocation. PatchOS sets this to `policy.work`. This existing limit bounds one synchronous step. It cannot bound a chain of immediate awaits. Report that distinction in the host documentation. Keep the browser's existing process checks on service calls, its service chain budget and its wire size limits. An execution budget for an entire untrusted JavaScript application would require isolation beyond what this trusted React session provides.

## 6. What the experiment establishes

The ticket contains `scripts/01-host-order.mjs`. Run `node scripts/01-host-order.mjs` from its directory. It compares a native async function to a handwritten synchronous step under the proposed async loop. Both save a computed return through a cleanup that itself awaits a number. A queued microtask writes `tick` immediately after the initial call. That marker reveals an extra immediate yield or an accidental synchronous continuation.

The following observations were recorded on Node v24.18.0. Each row begins with `start → caller`. The two implementations matched in every row.

| Input | Remaining observations in order |
| --- | --- |
| Number 2 | value → cleanup → tick → clean → result 12 |
| Fulfilled promise of 2 | value → cleanup → tick → clean → result 12 |
| Rejected promise of E | catch E → cleanup → tick → clean → result 10 |
| Thenable resolving 2 | tick → value → cleanup → clean → result 12 |

The thenable is the useful discriminator. Its resolution runs through an additional host job. A driver that directly calls this example's `then` and resumes inline would put the first value on the wrong side of the marker. The experiment also returned `finally / escaped reason` for a plain returned rejection and `finally / caught reason` for the awaited variant.

This is a host mechanism experiment. The hand-written step covers just the example's paths. It establishes neither correctness of future CTK bytecode and SSA nor browser timing or throughput. Its value is a short reproducible sequence to compare against during implementation.

## 7. Connect execution to the inspector

The CTK change should let a host observe a suspended function without making the compiler aware of windows, audio or broker grants. The following is a proposed addition to `HostRuntime`. Export its event type beside `HostRuntime` in `apps/js/src/index.ts`. Ordinary calls need no observer.

```ts
type Activation = {
  id: number
  fn: string
  parent?: number
}

type AsyncEvent = Activation & (
  | { kind: "enter" | "leave" }
  | { kind: "suspend", offset: number }
  | { kind: "resume", offset: number,
      outcome: "value" | "throw" }
)

// HostRuntime, proposed
onAsync?: (event: AsyncEvent) => void
currentAsync(): Activation | undefined
```

Give each invocation an ID local to its runtime. At entry take the parent from the currently executing activation, if any. Install the current activation only for the synchronous `runStep` extent and restore its predecessor in a finally block. Emit lifecycle events outside the guest exception path. The observer receives copies containing identifiers and offsets. Neither the observer nor a polling caller needs a reference to saved registers, promises or exceptions.

A host can maintain a small map by adding an entry on `enter`, marking it waiting on `suspend`, marking it running on `resume` and deleting it on `leave`. Leave means the interpreter has finished its body. A returned promise may still be settling. A last-event counter alone cannot show two outstanding calls to the same function. One mutable global for the whole lifetime of an async function would also associate unrelated clicks with the wrong request.

### The PatchOS consumer in a separate change

Use the following steps after the CTK feature has landed. A turn is the context that ties an application's requests to its owner, abort signal and shared chain budget. The existing `ui.mount` handler in `workbench/workstation/desktop.ts` compares the executable with the window's bound program before starting the React session. Preserve that check, the JSX recompilation comparison, grant checks and package limits. Both the worker and the UI server should use the same submodule pin.

1. In `workbench/bytecode.ts` check the round trip of `async` and the paired instructions. `encode` and `decode` already spread function headers. The tuple schema already includes both opcodes. Display the await annotation only for marked functions. Keep the existing `ctk-js/1` package layout and rebuild packages against the new pin.
2. In `ReactSession.tsx` move creation of the abort controller, signal and activation map ahead of `runtime.main()`. Install the observer there too. The root can start an async function while publishing the component. Associate a top-level activation with a `newTurn(api.owner, signal)`. Nested calls inherit the same root object from their parent at entry. In `os.call` select the turn by `runtime.currentAsync()?.id`. Create a fresh turn for callbacks outside an async activation. Forward it through `api.send` with the handler name. Share the root object so the existing request budget is spent across the whole action.
3. Extend `session.inspect()` with a snapshot of the active rows and the corresponding root IDs. Keep the lazy static `ign` listing separate. `main.tsx` already merges session details into the UI inspector. Include an async revision in `windows()` and in the refresh dependencies of `apps/Live.tsx`. Advance it when the observer changes state and notify the desktop through its window update path. A resumption changes no call count.
4. Join a suspended row to the `<function id>@<suspend offset>` location in the ign listing, then use the tuple's source position to select the JSX line. The stored character position is in the transformed script. Use the existing line map for the original JSX. Exact JSX columns would require a source map.
5. Release turn records on leave and clear session-owned maps on close. Keep the existing abort signal, subscription cleanup and `live()` check on service calls. A host Promise can remain pending after the window closes. Guard application updates and avoid repopulating a closed inspector. No generic cancellation of arbitrary JavaScript promises is assumed.

```text
window W / activation A / action root R
  load enters
  |-- request X   W -> storage.resolve     root R
  |   suspend at site 0
  |   resume with file reference
  |-- request Y   W -> storage.readText    root R
  |   suspend at site 1
  |   resume with file contents
  load leaves
```

Currently `ReactSession.call` creates a new turn on each call. With this change the two requests share an action. Request Y is issued by the window after X returns. It is not a service call issued by X. Keep `Kernel.send` in `workbench/os/kernel.ts` responsible for request IDs, sender, destination and actual `parentRequest`. Use the shared root for grouping. Deriving parentage from the most recent response would produce incorrect traces for concurrent requests.

### Apply the same pattern to Synth Studio

Synth Studio in `workbench/workstation/apps/examples.ts` illustrates a separate concurrency problem. If Play and Stop overlap, the last user choice must own the status label. Sequential syntax does not order different invocations. Preserve the existing transport token across the await. The shortened example below uses the same message shape as Studio.

```js
async function send(method) {
  const token = ++transport.current
  const args = method === "play" ? {
    score: os.program("line"),
    params: { notes, wave }, tone, bpm
  } : {}
  setStatus(method === "play" ? "Preparing…" : "Stopping…")
  try {
    const reply = await os.call("audio", method, args)
    if (token === transport.current) setStatus(reply.status)
  } catch (error) {
    if (token === transport.current) setStatus(String(error))
  }
}
```

Here `token` is local to the invocation and `transport.current` is shared. Comparing them after resumption is a practical check of both register restoration and object identity. The handler runs in the window. It sends a score to the audio service. The audio rendering thread never runs this async driver.

## 8. Implementation sequence and review

Work in `apps/js` on the ticket branch. Use the existing npm workspace and its `ctk-source` package resolution. The design needs no new parser or runtime dependency. During implementation read chapters 1 and 8 of `tools/gate/docs/user-guide.md` and the feature test playbook in the same directory before submitting tests.

### Milestone A. A verified source representation

Change `src/program.ts`, `src/front/generate.ts`, `src/front/assembler.ts` and `src/verify.ts`. Inspect `src/decode.ts` for existing register utilities. Use `test/front.test.ts` for source and assembly examples. Print the function with `printInstr` and inspect the source offsets. Include an async function with no await, an empty register prefix, an expression with a saved left operand and a nested await. Exercise a malformed pair at the package verifier.

The milestone is complete when the source representation identifies every site, a second function gets its own site sequence and no caller has to guess whether a function returns a Promise. Translation is the next commit.

### Milestone B. One executable path

Change `src/translate.ts`, `src/ir.ts` and `src/runtime.ts` together with eligibility decisions in `src/speculate.ts` and `src/whole.ts`. Use the existing app test harness and an async test body. Inject a host `publish` callback, capture the generated callable and await its actual result. Comparing a printed promise or just the synchronous stdout would miss the continuation.

```text
source = "async function price(id) { ... } publish(price)"
result = compileSource(source)
inspect result.refused
translated = translate(result.program)
inspect translated.skipped
host = new HostRuntime(translated.module, globals)
host.main()
pending = published(id)
check feeFor and quote already ran once
resolve the pending quote
compare awaited result and effect order with native JS
```

For each mechanism below, one discriminating example is more informative than many equivalent arithmetic cases.

| Exercise | Evidence to inspect |
| --- | --- |
| Throw before first await, async return without await | Calling returns a Promise in both cases |
| Reassigned parameter, rest and arrow receiver | Original call shape and restored bindings |
| Pending left operand and loop back edge | One effect per iteration, no replay |
| Two invocations resolved in reverse | Distinct local state, shared captured object |
| Rejection including `undefined` | Correct catch at the original site |
| Await in finally, returning and throwing | Original completion restored or superseded |
| Direct return versus awaited return | Different local catch behavior |
| Thenable and marker from the experiment | Same observable job order |

Review the IR around handler blocks. A save must precede its return. Every restored value must be defined on its incoming path. A dispatch target must be counted before sealing. Verify fast-tier exclusion for the no-await case as well.

### Milestone C. Observability and delivery

Add the observer surface, coverage of nested calls and event order, and the supported domain in `apps/js/README.md`. Its opening section currently lists async functions among refusals. Update `apps/js/src/index.ts` if the event type is exported. Use the repository gate's worktree events from the repository root. The base below is the commit this branch was created from.

```sh
npm run gate -- test --base 3d99208
npm run gate -- plan checkpoint --base 3d99208
npm run gate -- checkpoint --base 3d99208
```

For a PR confined to the app, use the narrowed checkpoint procedure in `AGENTS.md` with the reached suites from the final plan. Record the gate verdict in the ticket. This guide and its host experiment make no claim about an implementation verdict.

The first downstream demonstration should be Inventory loading a real stored file. Stop the reply in the host fixture, inspect the outstanding activation, then release it and follow the second request to the same root. Repeat with overlapping Studio commands. The acceptance evidence is an accurate source selection, a trace with the correct sender and recipient, one invocation count per user call and no outstanding activation after the handler leaves.

### Later

- PatchOS integration, example ports and screenshots belong in the consumer repository after the compiler change.
- Wasm contributors and browser hashing can be upstreamed independently to retire the two build hooks.
- Async generators and `for await` need iterator protocol and close semantics beyond function suspension.
- Top-level await requires a module evaluation contract. The current root publishes synchronously.
- Imported V8 async listings require a separate mapping of V8 intrinsics and generator state.
- Native and Wasm async lowering require a host continuation ABI for those targets.
- Frame compaction should wait for measurements of retained values in actual handlers.
