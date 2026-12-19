---
Title: Moving a running computation and deciding who may resume it
Ticket: CTK-OS-002
Status: active
Topics:
    - backend
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/native-frame.ts
      Note: Native activation records
    - Path: repo://os/textbook/chapters/18-migration.md
      Note: Five properties and migration between engines
    - Path: repo://os/textbook/chapters/23-frontiers.md
      Note: One-shot resumption and cross-target maps
    - Path: repo://os/textbook/checks/23-frontiers.js
      Note: Reusable snapshot example
    - Path: repo://os/textbook/lib/os9b.js
      Note: Capture, validation and old process reference
    - Path: repo://packages/mid/src/opt/gcroots.ts
      Note: Saving and repairing roots
    - Path: repo://packages/run/src/native/instance.ts
      Note: Scalar export calling convention
    - Path: repo://packages/toolkit/src/std/liveness.ts
      Note: Live values across calls
ExternalSources: []
Summary: How to derive portable frames from compiled calls, admit a single runner and test what happens when a handoff is repeated.
LastUpdated: 2026-12-19T17:05:37.907557564-05:00
WhatFor: Chapter draft and implementation guide for the first Courier experiment.
WhenToUse: Before choosing a capture strategy, changing Mid or reviewing an OS migration claim.
---

# Moving a running computation and deciding who may resume it

> **Superseded in part, 2026-12-19.** [Document 02](02-choosing-how-to-stop-compiled-code-and-how-to-hand-it-over.md) studies the alternatives to §6 (how code stops), §7 (the hand-off's states) and §10D (the cross-machine check), and chooses differently in each. Its §1 lists the differences. The text below is unchanged.

Imagine two machines, alpha and beta. Alpha stops a program halfway through a sum. Beta finishes it and prints 495. Then alpha prints 495 too.

Which part failed? A compiler engineer checks the saved loop index. An operating system engineer checks the run queue. A file server sees two appends. All three can be looking at correct arithmetic.

This chapter follows one call from a source program to a proposed compiled representation, then follows that representation across a change of owner. By the end you should be able to draw the missing return value in a stack frame, explain why a garbage collector's map is insufficient, and decide who can act after a lost acknowledgement. You need to know how a loop, a function call and a message work. We will derive the rest.

**Reading convention.** The source tour describes compiler-toolkit at `b09a630`. The project names follow the working notes in `os/IDEAS.md`. The experiments in Chapters 18 and 23 already exist. The compiled example, interfaces for a new pass and transfer protocol below are a design for a colleague to implement. All listings are pseudocode unless specifically identified as existing calls.

## 1. Stop between two instructions

A function call leaves work behind. In the expression `multiplier * inner(n)`, the multiplication cannot happen until `inner` returns. The **continuation** at that call is the computation that will consume the answer. If the answer is `x`, multiply `x` by the saved multiplier and return that product to the caller. We can describe that work without knowing which processor will do it.

Consider a slightly longer program. A small host routine, the **driver**, starts the computation and records its final answer. Every number here is an **i32**, a 32-bit integer. The loop's upper bound is exclusive.

```text
outer(n):
    multiplier = n + 1
    x = inner(n)
    return multiplier * x

inner(n):
    sum = 0
    i = 0
    while i < n:
        sum = sum + i
        if i == 5:
            suspend()
        i = i + 1
    return sum
```

Here `suspend()` asks the runtime to return control to the driver. It takes no input on resumption and yields no result to the loop. Execution continues immediately after the call. This chosen place is a **safepoint**, a point where the compiler and runtime agree how to expose the state of the computation. We have a precise boundary even though no source line says how a register should be saved.

Set `n = 10`. Just before the stop, the loop has added 0 through 5. The next action increments `i`. A **frame** records one invocation of a function. Two invocations are unfinished here. Read from the top down to see the return order.

```text
  next to run
  +------------------------------------------+
  | inner   after suspend, before increment  |
  |         n = 10    i = 5    sum = 15      |
  |         needs no input                   |
  +--------------------+---------------------+
                       | returns one i32
                       v
  +------------------------------------------+
  | outer   after the call to inner          |
  |         multiplier = 11                  |
  |         x = [waiting for result]         |
  +--------------------+---------------------+
                       | returns one i32
                       v
                  driver records it
```

*Figure 1. The suspended stack.* The empty place for `x` is part of the contract between the two frames. Storing zero there and using it immediately would multiply by zero. Restarting the call would run the prefix again. Supplying 45 when the child actually returns completes the waiting operation.

A frame can therefore be read as a function waiting for input. The top frame expects no arguments. It adds 6, 7, 8 and 9 to 15 and produces 45. The parent accepts 45 and produces `11 × 45 = 495`. This composition explains why a continuation includes callers. Saving only the place where we stopped explains 45 and loses the multiplication.

### A paper experiment

Try describing the stop in two ways. First save every in-scope source binding already assigned a value. Then keep only the values the remaining computation reads before replacing them. Such a value is **live** at the stop. Assume each integer occupies one 32-bit word, or four bytes. Count the named payload only.

| Description | Outer | Inner | Bytes |
|---|---|---|---:|
| In scope | n, multiplier | n, i, sum | 20 |
| Live across | multiplier | n, i, sum | 16 |

The second choice saves one of five words, 20% in this example. The parent's `n` was needed to start the child. It has no further use in that frame. The child's `n` still controls the loop. We could infer `i` from the branch and reconstruct the multiplier from the child's argument, but that requires extra knowledge of this program. We will carry the four words. A debugger may quite reasonably want all five.

Now consider two mistakes in reconstruction. Repeating the addition of 5 once gives `11 × 50 = 550`. Incrementing twice skips 6 and gives `11 × 39 = 429`. All three computations use perfectly ordinary integers. No count of bytes can tell the destination which operation comes next.

These are hand calculations. They exclude the program identity, frame tags, storage alignment and transport. They measure neither a native frame nor a speedup.

> **Exercise 1.** Where would you stop if you wanted to store `i = 6`? Would a test for 495 detect that the driver printed the number twice?

**Answer.** Save after the increment and resume at the loop test. Changing only the value double-increments the index. A result check alone misses duplicate output. Count the accepted operations as well.

## 2. What exactly travels?

Separate four things before writing a serializer.

- **Code** defines what a site means. A site names a particular place to continue in a particular program version.
- **A continuation** specifies future control, saved values and the input expected when execution continues. We stop collecting frames at the driver. This boundary is a **delimiter**. The driver's own machine stack stays on its host.
- **A process image** adds the state those frames depend on. A process reading a file might need memory, globals, a mailbox, a pending read and handles to services.
- **Authority** determines who may run or use a service. A capability is a reference conveying permission to perform particular operations. A file descriptor is a local way to find such a reference. Copying its integer to another machine does not establish permission there.

These distinctions change the meaning of copying. A checkpoint is a saved state. A suspension parks a computation. Migration transfers the right to run it. A fork creates a second computation under a separate identity with deliberately assigned rights. Restoring an old checkpoint for recovery requires deciding which subsequent events still count. Replaying a trace can answer a question about the past without authorizing any live output.

A language can choose repeated invocation. [R6RS §11.15](https://www.r6rs.org/final/html/r6rs/r6rs-Z-H-14.html) permits repeated calls to a continuation obtained with `call-with-current-continuation`. A **one-shot** continuation accepts at most one resumption. A language-level one-shot value can constrain code inside one runtime. A migration system must also handle two runtimes with a copy of the same image. The policy has to survive copying the bytes.

### The book's five demands

Read [Chapter 18, §18.9](../../../../../../os/textbook/chapters/18-migration.md) as a set of questions to ask of Figure 1.

1. **Typed.** What may arrive next? The loop expects nothing. The caller expects one i32. A blocked read also has an effect and an authorized endpoint.
2. **Serializable.** Can the receiver identify the program, the two sites and the four values without the sender's addresses?
3. **Resource-explicit.** Which references leave the image? Our sum has none. Courier's open file does.
4. **Validatable.** Can the receiver check the chain against its own code before letting it run?
5. **Compiled.** How can code running on a real processor produce and consume that state?

[Chapter 23, §§23.2, 23.3, 23.5 and 23.7](../../../../../../os/textbook/chapters/23-frontiers.md) connects those questions to copying a snapshot, ownership of a capability graph, replay and migration between instruction sets. The strongest ambition includes stopping in arbitrary compiled execution. Our first design promises a stop inside a nested call at a designated marker. It leaves arbitrary instruction capture open.

## 3. Follow a migration that already exists

Start in [os/textbook/lib/machine.js](../../../../../../os/textbook/lib/machine.js) around lines 278–327. The teaching machine interprets instructions. Its **program counter** (PC) tells it which instruction to execute next. The interpreter owns the PC and the arrays it manipulates. It can copy them directly.

- `machine.snapshot()` copies linear memory, globals, the operand stack, frames, status, result, counters, pending import and fuel information.
- Each frame records a function index, PC, locals, operand stack base, return arity and open control labels. The operand stack holds intermediate results, the base tells where this call's portion begins and the arity counts the results it returns. A label carries a destination and the height and result count needed to leave the block correctly.
- `Machine.restore(mod, imports, snap, opts)` reconstructs a machine against supplied code and freshly bound imports. The frame refers to code through the module. Restoring constructs state. Running it is a separate action.
- An import can yield `Machine.SUSPEND`. On a machine suspended for that reason, `resume(value)` completes the import, supplying a result if required. Do not call it indiscriminately on every restored snapshot.

Look at [checks/23-frontiers.js](../../../../../../os/textbook/checks/23-frontiers.js) around lines 66–72. The program has printed `he`. The check clears the observed output and runs two restorations of the same snapshot. It expects `llo\nllo\n`. This is an intentional demonstration that a snapshot is reusable. Keep that property for teaching and replay. Put the restriction on admitting a *live process*.

### How OS-9b packages the machine

[os/textbook/lib/os9b.js](../../../../../../os/textbook/lib/os9b.js) supplies a small world with two nodes, alpha and beta. Follow `world`, `capture` and `migrate` around lines 248–326.

```text
alpha                              beta
  capture(p)
  MANIFEST  ---------------------> compare code
            <--------------------- WANT
  IMAGE     ---------------------> assemble
                                   validate
                                   rebind handles
            <--------------------- ACK
  replace world entry, mark p moved, attach q
```

*Figure 2. The teaching protocol.* Both nodes live in one JavaScript world. The last line is synchronous work in that world. The acknowledgement is an event in the model. It supplies no durable decision between machines that can fail separately.

`splitModule` separates a skeleton and typed function bodies for reuse by hash. `encodeState` and `decodeState` carry dynamic state. `validateState` checks it against the program, including PCs, locals, stack shape, labels and the call chain. When a caller has advanced past a call and the child is still running, the missing result is legitimate. Figure 1 gives the reason. A file handle can be rebound to a matching local replica or forwarded through a proxy. The console can stay at home.

The host engine called `native` here is the browser's WebAssembly (Wasm) engine. For `tally`, the application returns to its host between calls to `tick()`. Memory and exported globals suffice there. In the middle of `wc`'s `_start` the host cannot read the guest's frames this way. This is a different interface from the toolkit's Linux native runner.

### A lab the reader can do today

In a built copy of the book (`os/textbook/dist/index.html`), open Chapter 18 and find the migration sketch. Its controls are defined in [18-migration/migrate](../../../../../../os/textbook/sketches/18-migration/migrate.js). Select `wc`, `machine`, step 1000 for the migration, no forgery and a cold store. Use the event control to stop before validation. Predict which transfers can shrink without changing the answer.

- With `ask=no`, switch memory from `all` to `changed`. [checks/18-migration.js](../../../../../../os/textbook/checks/18-migration.js) records state sizes of 65,687 and 195 bytes. The latter comprises 10 header bytes, 49 for memory and 136 for registers. The corresponding totals on the link are 66,273 and 781 bytes.
- Keep changed memory and set `ask=yes`. The total is 879 bytes cold and 364 warm. Asking costs a round trip and can lose on a cold store. The cache changes which code must travel.
- Set `forge=pc`, then `forge=lines`. A bad PC fails a structural check. An invented line count fits its slot. The latter case yields `110 244` instead of `12 244` in the check.

These are the repository's check expectations, not measurements from a new run. The last experiment is the important one for a new runtime. A well-shaped state need never have occurred. Verification of the sender and the particular captured image is a separate obligation.

### Why alpha could still finish

Read the last few lines of `migrate` slowly. They send `ACK`, construct a replacement object `q`, assign `w.procs[p.pid - 1] = q`, set `p.moved = true` and call `dst.attach(q, got)`. The caller receives `r.proc`. Replacing the table entry does not erase a reference the caller already has to `p`. The original teaching machine can still be running in that object.

`w.finish(p)` steps the machine it was handed. Neither that loop nor the public ways to run to a point, tick or migrate enforce current ownership. The helper in the Chapter 18 check finishes `r.proc`. It never tries both runners. The reported observation about alpha is therefore consistent with the code.

For the single-world teaching OS, the smallest useful change would be one scheduler admission check for the current process object and runnable state at **every** execution and transfer entry, with the raw machine private to that scheduler. A `moved` flag alone misses unregistered copies. Even a correct local check cannot settle a dispute between separate worlds. We return to that dispute in §7.

## 4. What the compiler already knows

Suppose alpha is x86-64 and beta is AArch64. A register is a small storage location inside a processor. A register number on alpha has no meaning to beta. Even two compilations for the same processor can put `sum` in different places. To decide how to stop compiled code, first separate three questions.

1. Which values must survive?
2. Where can the running program find them?
3. How can the destination make them available to the rest of the code?

The repository has parts of all three answers. It does not expose a general migration interface joining them.

### From a line of source to a live set

An **intermediate representation** (IR) describes a program in a form useful to a compiler. Mid is the shared IR between several languages and the machine code generators. In **static single assignment** form (SSA) each value has one definition. A loop passes the next iteration's values as arguments to a block. A block is a sequence of operations with explicit control transfers at the end.

Here is the relevant fragment, using names instead of numbered values. `s1` and `s` are distinct definitions.

```text
test(i, s):
    if i >= n: return s
    s1 = add(s, i)
    if i == 5: go to park
    go to advance

park:
    call suspend()
    go to advance

advance:
    j = add(i, 1)
    go to test(j, s1)
```

Read backwards from `test(j, s1)`. The edge needs `j` and `s1`. Defining `j` replaces that demand with a demand for `i`. The next test also needs `n`. At `park` we recover `n, i, s1`. The old sum `s` is dead. A traversal around a loop repeats until the sets stop changing.

Now read the parent backwards. After `x = call inner(n)` we need `multiplier` and `x`. Remove the call's result because the child has yet to supply it. Record what remains. Only then add the arguments needed to execute the call. That ordering distinguishes *across* from *before*.

```text
before call       across call       after return
n, multiplier     multiplier        multiplier, x
```

**Existing API.** Given a toolkit function `fn` and the actual call value `call` in it, the minimal query is

```ts
const facts = tk.std.liveness(fn, {
  coverage: 'all'
})
const kept = facts.across(new Set([call])).get(call)
```

[packages/toolkit/src/std/liveness.ts](../../../../../../packages/toolkit/src/std/liveness.ts), lines 15–39, implements this backwards scan. `liveIn(block)` reports entry facts. `before(block, index)` counts operations excluding block parameters. To inspect a whole function, collect all its suspension sites and pass the set to `across` once. The map is keyed by the IR objects in this function. Its keys and iteration order are unsuitable as saved program identities. Inspect facts before rewriting the instructions they refer to.

### A map of reusable parts

**Garbage collection.** A garbage collector reclaims objects that the program can no longer reach. The references from which it begins tracing objects are its **roots**. A moving collector must find references to objects that survive a call and repair them if the objects move. In [packages/mid/src/opt/gcroots.ts](../../../../../../packages/mid/src/opt/gcroots.ts) follow `reaching`, `liveAcross` (183), `keepPreciseRoots` (343) and `repairUses` (520). The pass finds calls, saves selected roots, reloads them and repairs later SSA uses. Borrow the analysis, slot assignment and reconstruction techniques. A loop over only integers may have no heap roots and still need every word of Figure 1. A saved pointer also needs an object on beta to point at.

**Native activation records.** The closest working client is Common Lisp. An activation is the runtime's record of one call. In [apps/common-lisp/src/world/native-frame.ts](../../../../../../apps/common-lisp/src/world/native-frame.ts), `frameLayout` groups active lexical identities at each PC, including ones the debugger can see. Mid's `assignSlots(groups)` lets identities that never coexist share space. `pack` transfers selected inputs into a native buffer and `publish` makes changes visible to the runtime. Read `native-transfer.ts` beside it and [the native stack tests](../../../../../../apps/common-lisp/test/native-stack.test.ts). The runtime can restore the live chain before servicing a request. `session.describe().native` exposes counters including `stackPublished` and `stackResumes`. The Lisp words refer to that runtime's world. Copying its array to beta would leave their meaning behind.

**Language transformations.** [apps/scheme/src/continuations.ts](../../../../../../apps/scheme/src/continuations.ts) makes the return path explicit for programs that can capture it. In continuation-passing style a procedure receives a function describing what to do with its result. A finite set of such functions can instead be represented by a site tag and its captured arguments. That is the idea behind Figure 1. In [apps/js/src/whole/resumes.ts](../../../../../../apps/js/src/whole/resumes.ts), `buildResumes` constructs paths back into general code when specialized assumptions cease to hold. This is a precedent for entering a computation with live values. Neither language's private state is a portable OS contract.

**Physical storage.** [packages/backend/src/common/regalloc.ts](../../../../../../packages/backend/src/common/regalloc.ts) assigns registers. It can put a value in memory under pressure (spilling), give two compatible values the same register, or compute a cheap value again. Those choices happen downstream of Mid liveness. I found no published, all-value native stack map and inverse resume interface in `packages/mid` or `packages/backend`. That finding is narrower than saying the compiler knows nothing about suspended state.

## 5. Choose where to make the stack visible

### Recover the native stack

A **stack map** relates a machine code location to descriptions of selected values at that point. [LLVM's stack map documentation](https://llvm.org/docs/StackMaps.html) shows how a compiler can record locations for explicitly selected operands. Chapter 23 proposes extending the idea to all values needed at migration sites.

```text
 source PC and saved registers   (host specific)
                 |
         read through map
                 v
   inner.afterStop {n: 10, i: 5, s1: 15}
                 |
         enter compiled code
                 v
 target registers and stack      (host specific)
```

*Figure 3. Lifting and lowering.* The middle line is the agreement. A source map might describe `s1` as a register and `i` as a constant. The target might require `s1` in a stack slot. An i64 held in one register on x86-64 might become two pieces on RV32. These are illustrative placements.

A backend taking this route must keep the required operands available through optimization, associate the final machine PC with their locations after allocation and frame layout, and recover callers, including any logical calls combined by inlining. A receiver needs an entry sequence that satisfies its own calling convention, stack layout and control flow. A table saying where values can be *read* does not by itself create a legal place to *jump*. Saving a stack pointer and bytes is simpler on one fixed process layout and cannot supply that agreement across hosts.

This route is attractive when ordinary calls should stay as native calls. It requires cooperation from every participating backend, including handling values that disappeared during optimization. Reserve it for a measured need.

### Make the return path explicit before allocation

The simplest working boundary is `tally`'s hand-written tick. It asks the application author to arrange every stop. We want to keep the direct call in `outer`. Generate the equivalent boundary from Mid instead. Split at suspension sites and calls that can reach them. Compiled pieces return typed packets to a driver. Between pieces there is no guest native stack to inspect.

[Asyncify](https://emscripten.org/docs/porting/asyncify.html) offers a related technique for instrumented Wasm. [os/textbook/lib/asyncify-05.js](../../../../../../os/textbook/lib/asyncify-05.js) demonstrates unwinding and rewinding around `os.getc` using an already transformed module. [MVVM](https://multi-v-vm.github.io/) is a useful comparison for migration around a shared Wasm representation. As §23.2 explains, a typed Wasm stack-switching reference can live in an engine without that engine giving its owner a way to write it to bytes. Choosing Wasm as the common boundary would tie this first experiment to that execution model. Choosing Scheme alone would tie it to one frontend. A new continuation IR would duplicate control and type information already present in Mid.

**Recommendation.** Generate explicit frames in Mid for the first experiment. Keep leaf calls that cannot suspend ordinary. This makes scalar state visible to both native targets using their existing call interfaces. It charges extra transitions and value copying even when a suspending call ultimately runs straight through. Measure that cost before generalizing.

A hybrid would let optimized native code run until a request, then reconstruct simpler frames at a safepoint. This transition is called **deoptimization**. The JS client shows how to think about it. The hybrid still needs recovery information for optimized values. It is a follow-up if the cost of explicit frames matters.

## 6. Design the first compiled experiment

**Supported input.** Start with the two direct, nonrecursive functions in §1 expressed as typed Mid control flow, one designated void suspension call, a counted loop, branches and i32 arithmetic. Accept nonnegative signed i32 `n`, with signed comparisons and i32 wraparound for addition and multiplication. The index reaches `n` without overflowing. The image represents the unique stop when reached. Smaller inputs can return directly. Both hosts compile the same logical program and frame schema. Use a content identity for the agreed original program and manifest, independent of each host's generated machine code. The driver supplies the only observable output. There is no guest heap, foreign stack, exception, indirect call or pending I/O in this fixture.

This is intentionally a test of compiled control and data. A handwritten switch that recognizes the number 5 could reproduce these answers without learning anything about the calling program. The compiler should discover the parent save set from the call, even if the author changes which value the return expression uses.

### Plan from the original functions

Call the compiler's description of all the resumable sites the **manifest**. It is static information, shared by all runs. The values kept at those sites belong to individual invocations. This is a separate use of the word from the code inventory sent by OS-9b.

Use [packages/mid/README.md](../../../../../../packages/mid/README.md) as the construction reference. `mid.program()` makes a builder. Use `declare` before `define`, name the callable entries with `exportFunction` and obtain the program with `finish()`. Its `module` describes linking and signatures, `ir` holds code, and `features` and any `profile` describe other compilation choices. `writeMid` and `readMid` describe code, not an in-progress invocation.

For this fixture designate a named imported function with signature `() → ()` as the marker. Declare it before the local functions. Resolve it by its declared identity. Consume the marker during transformation before native emission. This avoids a new Mid opcode and avoids assuming an arbitrary imported call is resumable.

```text
find functions containing the designated marker
repeat until the set stops growing:
    add each direct caller of a function in the set

for each function in the set:
    select markers and calls to members of the set
    compute values across those sites in one query
    for each site:
        name the logical successor
        describe saved values and expected input
        record which child, if any, can return here
```

This is a backwards walk along the call graph. If only `inner` were transformed, `outer` would still be waiting on alpha's hardware stack. Keep the original graph intact while planning. Name sites in that graph before inlining or target-specific changes. A simple key is program revision, schema revision, function name and a site ordinal in the agreed original body. Ship the same manifest to both compilations. Rebuilding ordinals independently after optimization can silently change their meaning. Even `removeDeadFunctions` can renumber functions.

### Turn the plan into callable pieces

Generate entries that take saved fields and the outstanding result as ordinary parameters. Rebuild the uses reached from each entry with those definitions. For a loop, route the initial and resumed edges into the same loop body through block parameters. That makes the saved value available on every resumed path and preserves the original value on paths that never stopped. The resumed path enters `advance`, then the test, never the addition that just finished.

```text
outer.start(n)  -- save multiplier
       |
       v
inner.start(n) ----> loop -----> return(sum)
                      |  ^            |
                 park |  |            v
                      v  |     outer.afterInner
                [image]  |     (multiplier, sum)
                   |     |            |
                   v     |            v
     inner.afterStop     |      return(product)
        (n, i, s1)       |
             +--advance--+
```

*Figure 4. Generated entries and the driver.* Follow the left path down into the saved image. On wake, `inner.afterStop` takes the upward path via `advance`. The normal loop back edge is implicit. The driver holds the waiting caller throughout. On a normal child return it supplies the result along the right-hand edge, even if no migration occurred.

Native exports have fixed result signatures. A **packet** is the tuple of numbers returned by one such call. If more than one exit is possible, put a tag identifying the exit first, followed by enough i32 fields for the largest payload. In this example `outer.start` always transfers to the child and needs just the argument and multiplier. The inner loop needs a choice between `park(n,i,s1)` and `return(sum)`. One discriminator plus the three fields of the widest alternative suffices. Ignore unused lanes on return. The driver copies only the fields declared by the tag into a frame. This local call convention is distinct from the on-wire image.

```text
on transfer to child:
    push caller site and saved fields
    invoke child's compiled start with arguments

on park:
    push stop site and saved fields
    return a frozen chain to the scheduler

on authorized wake:
    pop the stop frame
    invoke its compiled entry with its fields

on child return:
    if the chain is empty:
        finish with the result
    else:
        pop the waiting caller
        invoke its entry with fields and result
```

Use an iterative driver so these transitions do not build a second host call stack. In the compiler check SSA with `tk.std.verifySSA` and Mid with `program.ir.apply(verifyMid)` on the generated program. Optimize the generated entries through the ordinary Mid pipeline, preserving their exported signatures. Execute their instructions as compiled code. The driver dispatches between entries and never evaluates guest arithmetic.

### The interface from a caller's seat

The first three lines below describe a **proposed private API**. The final two use the existing [native runner](../../../../../../packages/run/src/native/instance.ts) surface. The signature comes from the generated manifest.

```text
plan = planStops(program, marker)
summary = plan.describe()
built = plan.lower()
vm = nativeInstance(built.program)
packet = vm.invoke(name, args, signature)
```

- **Minimal caller.** Build the fixture and invoke `outer.start` with `[10]`. Its signature has parameters `['i32']` and results `['i32', 'i32']` in child-argument, saved-multiplier order. The first transfer carries 10 for the child and 11 for the waiting caller.
- **Composition.** Pass the same manifest and an invocation function to the driver. Wrap invocation to record entry names and exits, returning the original packet immediately. A fresh destination driver uses its own VM and the decoded frames. The wrapper observes the same synchronous calls.
- **Passive inspection.** `plan.describe()` reports sites, ordered fields, incoming types and possible exits using stable names. It neither lowers code nor starts a VM. Include field meanings in the description so an author can explain a save set. The compiler owns the plan, the driver owns the mutable chain and the scheduler owns admission.

Import `nativeInstance` from `@go-go-golems/ctk-run/instance`. [packages/run/README.md](../../../../../../packages/run/README.md) documents `invoke(name, args, {params, results})` and scalar packets on Linux x86-64 and AArch64. Close each instance in a cleanup block. `snapshot(offset, length)` copies exported memory. It cannot supply the live call stack. Closing the source instance before local restoration is a useful way to expose hidden dependence on it.

### What crosses the wire

The following is a readable view of **one proposed image**, bottom frame first. The sender and receiver agree on the manifest. Field names are expanded here so you can check the values against Figure 1.

```text
program = sum-example, revision A
schema  = first
frames  =
    outer.afterInner { multiplier = 11 }
    inner.afterStop  { n = 10, i = 5, s1 = 15 }
```

Use a UTF-8 JSON record for the first transfer. These i32 values have exact integer representations in the host. No binary packing is needed to answer the portability question. The 16-byte count in §1 describes the logical words only. Measure the actual encoded length separately. The local manifest determines permitted entries, field order, input types and child relationships. No executable address, host object, code selected by the sender or permission to start appears here.

At the receiving boundary, cap the message before allocation using the largest permitted encoding of this fixed schema, including framing, identifiers and signed decimal fields. Define one compact encoding so that bound can be derived. Use a bounded decoder for the fixed structure. Validate the trusted program and schema identity, exact frame chain and depth, unique fields, i32 ranges, child result type and legal top stop against the local manifest. For example, the decoder can say “inner.afterStop is missing s1” and the chain check can say “outer.afterInner expects one i32 result”. Bind the accepted bytes to the authorized source and transfer record before admission. A valid-looking change from 15 to 16 illustrates why shape checks alone cannot do that job.

> **Exercise 2.** Suppose the source saves only the fields that a precise garbage collector marks. How many of our four words must it preserve as object references?

**Answer.** None. All four are integers. This is a counterexample to treating a root map as a complete continuation.

## 7. Give the right to resume an owner

Imagine sending the image twice. The second message contains a valid program identity, the same four good words and exactly the same call chain. A pure validator must give it the same answer. It follows that **one-shot resumption requires state outside the image**. Somewhere, admitting one copy must change the answer for the next copy.

There are three distinct promises.

- **At most one admission for this stop.** Even two workers on beta racing to install the same image cannot both enter the guest.
- **One current owner of this process.** A previous owner cannot keep exercising its old permissions when a new generation takes over.
- **One observable effect per logical request.** Retrying a request whose reply vanished must not append a second line. This needs cooperation from the service.

An at-most-once decision allows zero executions. A machine can fail between winning and executing its first instruction. Never infer eventual execution from uniqueness.

### Start with a single authority

A **scheduler** is the kernel component that decides which waiting or runnable computation may execute next. For the first handoff assume trusted, cooperative schedulers, an authenticated identity for each node and one trusted authority that serializes decisions for a process. Messages may be duplicated, delayed or lost. A worker may stop. Images arriving over a link are untrusted. The authority stores decisions durably if they must survive its own restart. While its decision is unavailable, a participant with an uncertain outcome waits. This model prioritizes exclusivity over progress during a partition.

A single transactional owner table is the simplest way to give competing operations a single order. Begin with one coordinator for the two nodes and a test output service under the same transaction boundary. Here a transaction makes a group of changes visible together or leaves the previous record in place. An in-memory table is adequate to teach races in one run. Claims across coordinator restarts require persistent transactions and a retained image before transfer. Independent flags on alpha and beta cannot provide a shared order. A timeout or a lease by itself cannot stop a delayed request already on its way to a service.

Use a **process incarnation**, a stable identity for this run of process 42 that will never be confused with a later reuse of PID 42. Add a **generation**, a counter that changes when authority passes to another runner. Number the stop independently so repeated stops at the same site are distinct. In the example the numbers 17 and 18 are consecutive generations, not time limits.

```text
RUNNING    alpha, generation 17, worker a
    | scheduler parks a, seals image S
    v
FROZEN     stop K, image S, intended node beta
    | atomic decision for K
    +-------------------------------+
    | transfer                      | cancel
    v                               v
READY beta, 18                 READY alpha, 18
    | single admission              | single admission
    v                               v
RUNNING beta, worker b         RUNNING alpha, worker c
```

*Figure 5. Two possible histories.* Only one branch can follow a particular frozen record. Cancellation also retires the old generation. A delayed transfer for that stop cannot undo cancellation. The old activation is never simply unpaused on suspicion that a message was lost.

### Move one process

The source scheduler removes the worker from dispatch at the stop, drains local execution and keeps it parked through any uncertain outcome. It stores the image privately with the authority, which checks the current worker and binds the exact bytes to the stop and intended destination. The receiver may prepare a dormant instance. It has no live capabilities yet.

```text
alpha             authority                  beta
  park a
  freeze(K,S) --> FROZEN
  offer K,S ---------------------------------->
                                   check and stage
                  <----------------- accept K
                  READY beta,18
  X <------------ decision notice lost
                  <----------------- admit K,b
                  RUNNING beta,18,b
                  -----------------> winner runs
  query K ------> decision for beta
  retire a
```

*Figure 6. A lost acknowledgement.* The change to READY decides the owner. The change to RUNNING consumes the permission to start. Receipt of an acknowledgement decides neither. Splitting the two transitions lets beta stage an image and recover a committed handoff before anyone starts it.

The following operations are proposals for that authority. Each indented transaction runs as one indivisible decision. The authority obtains the caller identity from the authenticated connection. Only the intended destination can accept, and only the frozen source can cancel. It never trusts a node name inside the image.

```text
decide(K, choice):
    atomically:
        require current frozen stop is K
        require choice authorized for this stop
        choose destination or cancelling source
        record decision and next generation
        set current state to READY for that owner

admit(K, worker):
    atomically:
        require READY for this stop and caller
        require prepared image matches sealed copy
        record RUNNING with fresh worker identity
        deliver start permission to this winner only
```

Here “deliver” means only the winning transition can return a fresh start to its caller. Network delivery itself cannot be made atomic with the transaction. Bind the response to a single waiting worker invocation. The scheduler consumes it once under its local lock. Reading a past decision may explain who won but never produces another start. Every local dispatch checks the selected activation. No public method may step an old guest behind the scheduler.

**Why the race has one winner.** The first successful decision consumes FROZEN. A competing cancellation or acceptance can no longer see it for K. Likewise, the first successful admission consumes READY. Two workers cannot both be first in the authority's order. Checking only the generation would let two copies on beta share generation 18. This is why the worker and the state transition both matter.

- If beta fails before the decision, alpha may request cancellation against the still-frozen stop. If acceptance already won, alpha learns that outcome.
- If beta fails after the transfer and before admission, a replacement on beta can stage the retained image and compete for the still-unused admission.
- If a winner fails after admission, a retry cannot tell whether guest code ran. Recovery must retire the old runner and make a separate recovery decision using a committed checkpoint and its effect history. The original admission stays consumed.

A trusted scheduler can prevent local dispatch of a stale worker. No remote record can physically stop an isolated CPU executing instructions. To claim exclusive *effects* in that situation, every resource must also enforce the decision. To claim that the old worker has physically stopped, wait for evidence of quiescence or isolation before allowing a replacement. This first cooperative move obtains that evidence at the source stop. It is not a forced takeover protocol.

## 8. Follow one message across the move

For a second experiment move the stop to a different place. Let alpha finish the sum, send `append("495")` from the driver, and park while awaiting the reply. The saved state now includes a pending operation. Suppose the service has already appended the line on alpha's behalf, but its reply is delayed. Beta sees a pending operation and tries again. Even perfect one-shot resumption allows this second request. There is only one beta.

A **fence** is a check at the resource that rejects work from an obsolete owner. A related design appears in [Chubby §2.8 on sequencers](https://research.google.com/archive/chubby-osdi06.pdf#page=5). For this experiment, check the authenticated worker and current RUNNING generation in the same transaction that commits the effect. A check on message receipt followed by an unchecked later write leaves a race. Remembering the largest generation *seen by the file server* also leaves a gap before beta's first message arrives.

Give each logical operation a second identity, such as `(incarnation, requestSequence)`. Allocate it before sending and preserve it across transfer. The **generation changes**, while the **request identity stays the same**. If generation were part of the deduplication key, beta's retry would look new.

```text
at the test service, in one transaction:
    check caller, owner, generation and rights
    look up the logical operation
    if already committed:
        match the original request and return its reply
    otherwise:
        apply the append
        save request identity, arguments and reply
        return the recorded reply
```

Retain the record while a retry is possible. Recording the result separately after appending creates a crash window. [RIFL §3](https://web.stanford.edu/~ouster/cgi-bin/papers/rifl.pdf) explains why request identity, durable completion, where retries go and eventual cleanup belong together. Here the test service and ownership table share a transaction. For a remote device without this cooperation, specify what can be retried and expose ambiguous completion. A snapshot alone cannot promise exactly-once output.

### When the saved value is a handle

The file loop in Courier has more to remember than our sum. It can be stopped with a request outstanding. Keep the operation identity, expected reply type, destination in the suspended frame, mailbox position and whether the reply was already consumed. Route a delayed reply by process incarnation and request identity to the current mailbox. Admit it once for the matching pending call. A duplicate reply must not complete the next read.

In [os/textbook/lib/os5.js](../../../../../../os/textbook/lib/os5.js) a handle selects an object and rights in a kernel table. In [lib/os9.js](../../../../../../os/textbook/lib/os9.js) sending a linear channel end makes the sender lose it. An aliased end permits multiple holders and changes where channel state can live. Moving a process therefore means walking the reachable resources and accounting for each edge.

- Rebind an immutable file to a validated replica with the right content, cursor and permissions.
- Forward access to a home service if the resource must stay there. Preserve or reduce rights.
- Stage a linear endpoint transfer with ownership so it cannot become live on both nodes. Account for queued messages and blocked peers.
- Decline the move if a required reference has no authorized destination. A local numeric handle cannot settle that question.

> **Exercise 3.** Alpha's delayed write arrives after generation 18 wins but before beta sends anything. Later beta retries an earlier append whose reply was lost. Which two checks matter?

**Answer.** The current-owner fence rejects alpha even if the service has seen only generation 17 so far. The stable operation identity lets the service return the earlier committed reply to the authorized beta. Neither check substitutes for the other.

## 9. Put the four OS projects side by side

At the stop in Figure 1, ask each project what it wants to do with the same two frames.

**Courier wants to change the machine.** Ship the image, bring up compatible code on the destination, rebind the reachable capabilities and move the admission right. The program version stays fixed. A successful handoff shows the captured bytes from uu being used on bling and shows the old owner losing access.

**Continuum wants to change the time.** A restart after a power loss needs a committed set of frames, heap contents, mailboxes, scheduler state and ownership decisions that agree about which messages have already happened. In [os/textbook/lib/os11.js](../../../../../../os/textbook/lib/os11.js), Amber checkpoints changed memory blocks, channels and scheduling state. Follow `World.restart`. If the checkpoint precedes a payment but the service has already accepted it, recovery must reconcile that operation by its original identity. Restoring a private counter from an older checkpoint cannot authorize reusing a request number for a different payment.

**Live update wants to change the code.** First ask whether the old service can finish outstanding calls. [lib/os8.js](../../../../../../os/textbook/lib/os8.js) and [lib/liveupdate14.js](../../../../../../os/textbook/lib/liveupdate14.js) show this with `update` and `meterKernel`. Holding new calls and waiting for current calls to finish is called quiescence. Transfer the service state there when possible. For an indefinitely waiting call, version A might store `i` before increment and B might store `nextI` after it. A translation must turn 5 into 6 **and** map the successor to the test, preserving the outstanding return type. Changing the code label alone gives the wrong answer. Keep the old code available to drain calls when there is no justified translation.

**Glass wants to inspect several futures without committing any.** [lib/replay15.js](../../../../../../os/textbook/lib/replay15.js) records import results and writes to memory. `Tape.seek(k)` restores a checkpoint with a log cursor and replays forward. Use a replay-only world with logged imports, no live handles and no path to the admission authority. Distributed replay also needs the ordering of message deliveries, scheduling and ownership decisions that affected the run. Reading a live trace or replaying from the beginning can already answer many questions. Portable compiled frames make seeking cheaper when they let Glass skip long prefixes. They are not a prerequisite for every debugger feature.

> **Exercise 4.** A developer wants to try two different responses to a blocked read. Should Glass copy the process's permission to read from the device?

**Answer.** Give each branch a simulated response. Neither branch gets a live device capability. Promoting a branch to a real process would require an explicit fork or recovery policy and a new decision about each resource.

## 10. Implementation guide for the colleague

Treat the following as proposed work. Each milestone has an observation that a reviewer can ask for independently. Keep the explanation of where state lives alongside the measurements. A final answer of 495 alone is weak evidence.

### A. Establish the compiler boundary

1. Put a private prototype in `os/courier/`. The root `package.json` already includes `os/*`. Give it a workspace manifest, lockfile entry, TypeScript configuration and the existing `ctk-source` condition. Import toolkit packages by public package names. Read `packages/toolkit/docs/api-design.md` before publishing an interface.
2. In a proposed `src/example.ts` build §1 with `mid.program()`. In `src/plan.ts` derive the call graph, selected sites and save sets. Check the parent before and across sets separately. Change the final expression to also use `n` and show it reappears in the parent plan. This mutation tests the analysis without requiring another compiler.
3. Implement the module transformation at the shared Mid layer when both Courier and Continuum need the same facility. Until then keep the fixture-specific plan and emission in Courier, using the existing Mid builder. If an operation needed to rebuild the module is missing, add that operation with its own test in `packages/mid/src/program.ts` or `module.ts` and expose it from `src/index.ts`. Avoid a private copy of Mid's IR or liveness engine.

The transformation changes declarations, exports and bodies together. Run it at module scope before target preparation. A per-function optimizer callback alone cannot own a changing interface between callers. Check the declaration indices against the link description after removing the marker. See [Mid's optimizer guide](../../../../../../packages/mid/README.md#edit-the-optimizer).

### B. Prove a compiled stop is real

In proposed `src/lower.ts` generate the entries. In `src/driver.ts` implement the packet transitions. Keep the wire record and manifest check in `src/image.ts`. First run an uninterrupted compiled sum with the marker erased as the comparison program. Then capture, close the source, start a fresh compiled instance and continue from the serialized record. Use the same lowering and driver on both targets.

| Input n | Observation | Result |
|---:|---|---:|
| 0 | Empty loop | 0 |
| 5 | Last input before any stop | 60 |
| 6 | Stops on the final addition | 105 |
| 10 | Stops with work left | 495 |

The boundary cases follow from the exclusive upper bound. At 6 the increment is still required but no further addition is allowed. At 10 record the four fields and the entry trace. Require one call to `outer.start`, one to `inner.start`, one wake at `inner.afterStop` and one return through `outer.afterInner`. A fresh call to `outer.start` on beta fails this observation even if it produces the right answer. Validate a missing field, mismatched revision, wrong parent and a well-typed altered value. Explain which check detects each.

### C. Put two schedulers under one decision

Use the original stop for admission races and the separate pending append from §8 for effect races. Add the coordinator and the small transactional output service to the prototype. Keep their state out of the frame codec. Start with controlled delivery of messages so a reviewer can choose the ordering in Figure 6. For a restart claim use persistent storage supporting conditional updates and atomic effect records. Record the transitions and committed outputs as data that Glass could inspect.

- Hold the old reference on alpha and try every dispatch path after transfer. No further accepted guest step is allowed through that scheduler.
- Deliver the image twice and race two beta workers. Observe exactly one admission in the successful schedule. Lose the confirmation and inspect the decision without issuing another start.
- Order cancellation first, then acceptance first. The loser in each history must observe the same recorded winner as the reviewer.
- Delay a generation-17 request until after the decision. Then lose the reply of an already committed request and retry under generation 18. Check both the number of committed lines and the identity of the returned reply.
- Repeat a replay from the same snapshot with live service access disabled. Both replays should run and neither may change the live output.

### D. Demonstrate the physical move

Use the repository scheduler for all future tests. Read `tools/gate/docs/user-guide.md`, chapters 1 and 8, and `tools/gate/docs/playbook-feature-tests.md`. Define the prototype suite in this ticket's `gate/45-courier.ts` and link it locally with `npm run gate -- link <ticket>/gate`. Use the actual ticket path and the commit from which the implementation branch started. Request `npm run gate -- test --base <commit>` while developing and `npm run gate -- checkpoint --base <commit>` at a milestone. Stay with native engines for this experiment.

Two green local round trips, one on uu and one on bling, still leave a question. Did any state actually cross architectures? Have the uu job publish its frozen image to the coordinator under a fresh run identity. The bling job must retrieve that same record, use its own local compilation and report the source receipt, destination entry trace and outcome. Schedule capture before restore and preserve both receipts in the ticket. Use the coordinator as the data path. A gate `g.fetch` prepares data on the executing host and does not by itself connect two runs. If the suite needs a fixture handoff between requests, expose the coordinator record as a named, immutable input to the destination job.

Report the target pair, revision, encoded bytes, stops, dispatches and result. Compare normal execution with instrumented execution on the same workload, separating compilation, calls into the host, transfer and resumed work. Use the repository timing service for timed runs. Keep correctness about behavior, not identical assembly or elapsed time. A successful migration with expensive calls is a useful result.

### A future chapter demonstration

Place Figure 1 beside Figure 5. Give the reader controls to step, copy the image, delay the decision notice and request a wake. Show the next operation, saved fields, current owner, admission count and committed output. Predict the effect of copying first. After the copy, both frame drawings should be identical. After admission, only one worker may change the live output. This is a storyboard for a future sketch. The existing Chapter 18 lab is the runnable exercise today.

## 11. Later

- **Arbitrary native stops.** Study backend maps, inline frames and reconstruction only after measuring the cost of cooperative boundaries.
- **Richer control.** Recursion, indirect calls, exceptions and foreign calls need additional proofs about possible callers and exits.
- **Richer values.** Object identity, cycles, moving collection, memory aliases and floating-point bit patterns require a shared representation beyond i32 fields.
- **Real devices and distributed failure.** Independent services, replicated ownership and forced recovery need protocols beyond the single trusted coordinator.
- **Code evolution.** General frame conversion requires versioned semantic mappings and evidence that pending effects survive translation.
- **Book integration.** Add figures, glossary, references, a sketch and executable checks under `os/textbook/STYLE.md` once the colleague has observations to teach from.

Return to the two printouts. The number 495 tells us that one execution found the right arithmetic. The four words and two sites explain how it could do so on another machine. The decision record tells us who was allowed to continue. The service record tells us whether the world saw the answer once. To review a migration, ask to see all four.
