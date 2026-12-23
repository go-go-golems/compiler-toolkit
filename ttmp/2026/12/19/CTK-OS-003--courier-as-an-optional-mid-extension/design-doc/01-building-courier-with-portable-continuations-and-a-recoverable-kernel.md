---
Title: Building Courier with portable continuations and a recoverable kernel
Ticket: CTK-OS-003
Status: active
Topics:
    - frontend
    - backend
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/c/src/index.ts
      Note: Ownership boundary after C lowering
    - Path: repo://apps/js/src/whole/session.ts
      Note: Stage graph with linked Mid output
    - Path: repo://packages/mid/src/ir.ts
      Note: Independent IR definitions and memory access widths
    - Path: repo://packages/mid/src/legalize.ts
      Note: Bounds checks and target handoff
    - Path: repo://packages/mid/test/create-mid.test.ts
      Note: Local extension isolation
    - Path: repo://packages/toolkit/src/std/liveness.ts
      Note: Live values across calls
    - Path: repo://tools/gate/src/db.ts
      Note: Node SQLite transaction precedent
ExternalSources: []
Summary: An optional module transformation for Mid and a kernel that moves compiled processes, replays committed effects and protects the guest memory boundary.
LastUpdated: 2026-12-19T18:12:49.674993378-05:00
WhatFor: Implementation guide and teaching chapter for an independent Courier design.
WhenToUse: When implementing or reviewing portable continuations, kernel admission, crash recovery or frontend integration.
---

# Building Courier with portable continuations and a recoverable kernel

A program prints five letters. You ask it to move to another machine after every third request. The program runs on alpha for A, B and C. On beta it asks to print D. A third participant, the home, records all four letters on its console. The power goes out. The last saved copy of the program, its **image**, still shows a program waiting for the answer to request 3. The durable console already contains `ABCD`.

On restart, should the kernel move the process again?

A machine can know precisely where to resume execution and still make the wrong decision about what to do next. To build Courier we need to understand what the compiler remembers, what the kernel has committed, and which decisions are still open.

This guide is for an engineer who can read a function, a loop and a message exchange. By the end you should be able to derive a saved stack by hand, build the compilation stages, follow a move across two processors and explain why E appears exactly once in a particular console history.

**Design decision.** Build Courier as a kernel that consumes an optional compiler package. Give the package an explicit, inspectable description of suspended calls. Keep ordinary calls compiled. Separate the act of resuming computation from permission to perform an effect. Use the committed request sequence to decide when recovery has caught up.

**Reading the sources.** The guide distinguishes two existing revisions from the proposed work.

- **Main at `b09a630`** supplies the toolkit, Mid, its backends and the OS textbook. Relative links in this guide point into that tree. [Chapter 18](../../../../../../os/textbook/chapters/18-migration.md) introduces migration. [Chapter 23](../../../../../../os/textbook/chapters/23-frontiers.md) asks what a portable, typed continuation would require.
- **The reference build at `c22d462`** on `ctk-os-002/courier` supplies the working Courier prototype and additional Mid utilities. Inspect its files using `git show c22d462:os/courier/src/plan.ts` from the repository root, or open that worktree. A reference to an existing Courier file below means this revision.
- **CTK-OS-003** is the proposed implementation. Package names, records and interfaces described as proposed are design sketches. The goal is one eventual Courier in `os/courier`. Develop on an isolated branch based on the reference build and replace the relevant pieces there. Do not install two competing OS packages in the final tree.

## 1. Learn to see a continuation

A **continuation** is the work that remains after a particular point, together with the values needed to do it. Consider the nested sum in `os/courier/examples/programs.ts`. The guest is the program we compile. The host is the software that invokes it. This is pseudocode for the ordinary version of `sum()`.

```text
outer(n):
    multiplier = n + 1
    answer = inner(n)
    return multiplier * answer

inner(n):
    total = 0
    for i from 0 up to, but excluding, n:
        total = total + i
        if i modulo 4 equals 1:
            request os.suspend()
    return total
```

The **kernel** is the part of the OS that controls execution and access to resources. A request hands control to the kernel. Here it carries no arguments, and the reply carries no values. When the reply arrives, execution continues at the increment of `i`. A **frame** holds the part of one invocation we will need at that point. A **site** names the particular call that is waiting.

With `n = 10` the program stops three times. Track all the numbers. Each is an i32, an integer represented by 32 bits.

| Stop | Parent multiplier | Child n | Child i | Total |
|---|---:|---:|---:|---:|
| First | 11 | 10 | 1 | 1 |
| Second | 11 | 10 | 5 | 15 |
| Third | 11 | 10 | 9 | 45 |

At the second stop, draw the stack from the oldest call to the youngest.

```text
outer#0   saved [11]           wants one i32
    |
    +-- inner#0   saved [10, 5, 15]
            |
            +-- os.suspend()   wants no values

reply ()  --> increment i, continue the loop
return 45 --> fill outer's missing answer
return 495
```

*Figure 1. Two frames and one outstanding request.* The middle stop is followed by another stop before the return. The parent survives both. The input to the child continuation is an empty tuple. The input to the parent continuation is the child's eventual result. There is no value for `answer` to save yet.

The review of CTK-OS-002 ran this case with a fresh WebAssembly instance at every stop. It observed exactly the words in the table and a final result of 495. The earlier chapter draft used a single stop at 5. Keep the three-stop variant. It also tests whether code entered by resumption can suspend again.

### Scope of the first implementation

Build for the ordinary Mid programs accepted by the reference examples, including `sum`, `tree`, the numeric and call fixtures, and `wc.wat`. Keep the following contract explicit at the compiler boundary.

- A complete, linked program has numeric entry and request signatures. Saved values are i32, i64, f32 or f64. Direct calls, recursion, statically resolved sets of indirect targets and tail transfers to guest code are in scope. Each host can represent the generated export signatures.
- The program has zero or one fixed-size wasm32 memory, numeric mutable globals and static tables. Active initial data have constant offsets. Suspension occurs at a declared, nonthrowing request. Every external function in this first guest model is declared as a request. No hidden foreign activation can be waiting below a stop.
- The host supplies a resource budget for state and frame storage. The original memory and reserved storage must fit the selected engines. The guest's own logical extent never changes. Reject an unsupported program during planning with the function, operation and reason. For example, at a live pointer report “this stop would save a host-relative pointer”.
- A process has one running thread and one pending request at a time. From the same committed state and replies, the guest must produce the same sequence of requests. A program that branches on engine-dependent NaN payloads needs additional portability rules.
- The first home is a single trusted coordinator with local persistent storage. Workers are trusted to execute their admitted code. Links may lose, delay or repeat messages. A worker or home may restart. The service effects covered here are the home's recorded console, immutable files and handle cursors. An image presented for restoration still crosses a validation boundary.

The first milestone uses the sum to establish control flow. The acceptance workload is `wc` reading a file on two hosts. It exercises memory and a persistent handle as well as the call stack. Neither workload requires interruption at an arbitrary processor instruction.

> **Exercise.** Change `outer` to return `multiplier * answer + n`. Which frame grows?

**Answer.** The parent now needs its own `n` after the call. The child still needs three values. The reference builder already offers `sum({ late: true })`. Use it to check that the compiler derives the save set from the program.

### Try the analysis without starting a guest

In the reference worktree at `c22d462`, with workspace dependencies installed, change to `os/courier`. This is a real read-only query against the existing package. It does not need either worker host.

```sh
node --conditions=ctk-source \
  --input-type=module <<'JS'
import { planStops } from './src/index.ts'
import { sum } from './examples/programs.ts'
for (const late of [false, true]) {
  const plan = planStops(sum({ late }))
  console.log(plan.describe().sites.map(
    s => [s.name, s.keeps.length]
  ))
}
JS
```

The two observed results, in order, were

```text
[ [ 'outer#0', 1 ], [ 'inner#0', 3 ] ]
[ [ 'outer#0', 2 ], [ 'inner#0', 3 ] ]
```

Only the parent gained a field. The child still receives exactly the same input. Add `console.log(plan.help())` inside the loop to see which operation defined each saved value. The identifiers beginning with a percent sign belong to this compilation. The comparison to carry forward is the role of the added value.

## 2. Make the compiler optional

A frontend turns a source language into an **intermediate representation** (IR). An IR gives the compiler a vocabulary of operations and rules for combining them. Mid is the shared vocabulary in this repository. A backend turns a Mid program into code for a target, for example WebAssembly or native AArch64.

The important choice is where to introduce the concept of stopping. A flag in each backend would make each target responsible for discovering the same callers. A flag on every frontend would repeat the policy in every language. The common point is the complete Mid program, while calls and types are still explicit.

```text
        C      Wasm      Scheme      other
         \       |         |          /
             ordinary Mid program
                      |
          +-----------+-------------+
          |                         |
    ordinary build          optional package
          |                  analyze sites
          |                  generate entries
          |                  verify standard Mid
          |                      |    |
          +--------+-------------+    +-- manifest
                   |                           |
           existing backends                   |
                   |                           v
              compiled code <----- process driver
                                         |
                              kernel and services
```

*Figure 2. The optional branch.* A compiler that never imports the package can take the left path. A target that already compiles the emitted ordinary Mid can consume the right path. The process driver also needs the manifest describing the generated entry points and frames.

### Three ways to extend Mid

**A loadable transformation.** Import an ordinary workspace package and call it on a complete Mid program. A transformation that adds functions, removes imports and changes exports must see the module descriptor and the executable IR together. [Mid's optimizer guide](../../../../../../packages/mid/README.md#edit-the-optimizer) places module transformations outside the editable sequence of function passes. Use a stage in the existing compiler graph. A plugin registry and runtime discovery protocol would add machinery without helping either Courier or Continuum select this transformation.

**A private Mid dialect.** A dialect extends the instruction vocabulary for a particular compilation. [createMid](../../../../../../packages/mid/src/ir.ts) already makes an independent definition. A trusted frontend can use `createMid().op(...)` or a toolkit fragment. This is useful when a language needs to express an operation before it has an ordinary Mid meaning. Changing the shared `Mid` singleton would let one compiler change another's vocabulary.

I tried a local `probe.id` operation. It was present only in the extended definition. A second definition and shared Mid both lacked it. `requireStandardMid` rejected the unlowered operation. [The existing isolation test](../../../../../../packages/mid/test/create-mid.test.ts) also demonstrates replacing a private instruction and round-tripping the resulting standard program. The factory's built-in treatment of invalid intermediate values, called poison, does not automatically supply semantics for a new instruction.

This matters for loading. [writeMid](../../../../../../packages/mid/src/serial.ts) checks for standard operations and `readMid` builds ordinary Mid. The existing builder in [program.ts](../../../../../../packages/mid/src/program.ts) also creates an ordinary module. A future frontend that actually builds private instructions through that builder should be able to pass its IR definition to the builder, with type inference preserved. For this design the requests already exist as imported calls. There is no reason to teach a portable program file how to load executable JavaScript.

**A separate IR.** A full second instruction language would need to specify arithmetic, control flow and memory again, or constantly translate references back into Mid. Choose a smaller representation. Describe only the suspended calls, their dependencies and their legal successors. This **continuation plan** is data alongside the executable program. Two consumers want it immediately. The lowering needs ordered fields and typed entries. The validator needs the same description to check a received stack. Glass can display it without starting a guest.

### Where the files go

These are proposed paths. Use the reference branch as source material and move the relevant responsibilities once.

- `packages/mid` retains the general graph and module utilities introduced by the reference build. In particular keep `continueAt` in `src/opt/continue.ts`, `appendFunction` in `src/program.ts`, `removeUnusedImports` in `src/opt/dead.ts` and `repairUses` in `src/ssa.ts`. The collector and continuation copier already share SSA repair.
- `packages/continuations` is a proposed private workspace, `@go-go-golems/ctk-continuations`. Move the compiler portions of Courier's `plan.ts` and `lower.ts` here. Export the typed manifest, planning API and lowering result from `src/index.ts`. They depend on the toolkit and Mid. No SSH, database, native runner, placement logic or Node-specific hashing belongs in this package.
- `os/courier` owns the guest driver, image codec, capability bindings, scheduler, durable store, node protocol and CLI. It imports the optional package and the existing backend and run workspaces. Keep program identification and byte encoding on this side.
- The root already matches `packages/*` and `os/*`. Add the private package manifest, source exports, TypeScript settings, dependencies and lockfile entry. Consume workspaces through package names under `ctk-source`. Register the package in the gate's workspace suite definitions.

### A caller should be able to stop at the plan

The following is the proposed package API. The graph operations already exist. The example assumes the frontend supplied a linked `program` and the application supplied a verified request declaration for each imported function.

```ts
import { planStops } from
  '@go-go-golems/ctk-continuations'

const plan = planStops(program, { requests })
const manifest = plan.describe()
const built = plan.lower()
```

The plan owns a stable snapshot of the input. `describe()` returns detached data. `help()` explains the supported domain, the field order and the reasons each call can stop. `lower()` produces an independent program and the matching manifest. A caller that wants an optimization experiment can supply a derived Mid plan to `lower({ optimize })`. Keep the usual optimizer as the default. Avoid running an extra reference optimization just to count values on every production build.

Now compose that operation with other stages. The graph below is pseudocode using [tk.graph](../../../../../../packages/toolkit/README.md#the-stage-graph).

```text
g = tk.graph("courier")
    .node("input", () => program)
    .node("requests", () => declarations)
    .node("plan", ["input", "requests"],
          (p, r) => planStops(p, { requests: r }))
    .node("compiled", ["plan"], p => p.lower())

g.stages().describe()       // inspect the graph
g.get("plan").describe()    // analyze the calls
g.get("compiled")           // emit only on demand
```

In a probe using the current Courier planner on `sum()`, describing the graph executed zero stages. Asking for the plan executed only input and analysis and produced `outer#0` and `inner#0`. Lowering did not run. That is the behavior to preserve when the declarations become their own graph input. Put summaries on the stages with `.doc(...)` and expose the output types with `.output(...)` as the Scheme graph does.

## 3. Compile a call that may stop

Open `os/courier/src/plan.ts` at `analyse` on the reference branch. The first question is whether a call might eventually reach a request. The second is what an invocation needs to keep when it does. A **call graph** draws a directed edge from each caller to each possible callee. The first question travels backwards along its edges.

### Prepare the program before naming its sites

A `MidProgram` pairs a module descriptor with executable functions. The descriptor names imports, signatures, memory, globals and exports. The program also carries feature choices and may carry a profiling layout. `writeMid(module, ir)` serializes the pair. If the package uses that operation for an owned snapshot, explicitly retain the other configuration that affects compilation. The existing `StopPlan.lower` reconstructs a program with `WASM3`. Silently replacing the caller's feature selection makes it harder to know what two hosts agreed to compile.

Take one immutable input description. Resolve requests by their declared module, name, signature and original import position. A dotted display name alone is ambiguous. Check the bindings before generating anything. Choose the original program version and the continuation format together. Record the feature selection, request signatures, logical memory dimensions and ordered site schema in that identity. Bind a parked stop to the exact accepted image separately. Two correct machines may emit different assembly.

Normalize the owned program before collecting live values. In particular replace guest `memory.size` with the original page count while that count is still visible. Resolve ordinary frontend details that would otherwise be erased during rewriting. Then identify the sites. If emission needs a fresh copy, rebuild the references from the same normalized snapshot and check that the description agrees. Never keep an object from one mutable IR as an instruction in another.

The review exposed the ordering bug in a tiny example. A one-page guest reads `memory.size`, suspends and returns the earlier size. In `lower.ts:70–79` the instruction was erased after planning. Its users were changed, but the save list still named the erased value. Frame emission tried to store it at line 107. The proposed ordering turns the value into a constant before deciding whether it needs saving. Restoring that program should return 1.

### Derive the save set

A **basic block** contains operations that run in order until a control transfer. In **static single assignment** form, or SSA, an instruction defines a distinct value. Loop iterations pass values as arguments to the block at the loop head. A value is **live across** a call when some future operation needs its current value and the call has not itself produced it.

```text
m = add(n, 1)
x = call inner(n)
r = multiply(m, x)
return r
```

Read backwards. The multiplication needs `m` and `x`. The call will produce `x` later. Subtract `x` to obtain the save set `{m}`. Only then add the argument `n` to obtain what must be available before the call. This distinction prevents saving an argument merely because it is being passed.

Use [tk.std.liveness](../../../../../../packages/toolkit/src/std/liveness.ts). The API accepts actual call values, and the result is keyed by those values.

```ts
const facts = tk.std.liveness(fn, {
  coverage: 'all'
})
const kept = facts.across(new Set(calls))
```

Run the query once for all selected calls in each function. `liveIn(block)` is useful when cutting at a block entry. `before(block, index)` answers a different question about the position before an operation. The existing collector in [gcroots.ts](../../../../../../packages/mid/src/opt/gcroots.ts) saves heap roots across calls and repairs later uses after a moving collection. The four integers at our stop include no heap roots. A precise collector alone could save nothing and still be correct as a collector.

```text
mark functions that directly request a service
repeat until no marks change:
    mark each caller of a marked function

for each marked function:
    select non-tail calls that can reach a request
    compute all their live-across sets
    for each selected call in original order:
        omit numeric constants we can recreate
        order fields by original definition order
        record field roles, types and result types
        record legal immediate children or request
```

For an indirect call, take the addressable targets compatible with its signature. A tail transfer returns directly to the previous caller. Follow its edges to find legal children without inventing a frame for a caller that no longer exists. See `targets` and `inside` in `plan.ts:114–138`. If a target set cannot be justified, explain the unsupported operation during planning.

The proposed plan can be small. The following two records are the logical description for our example. Values on a particular run live elsewhere.

```text
outer#0
    keep     multiplier:i32
    wait     child returning i32
    child    inner
    return   i32

inner#0
    keep     n:i32, i:i32, totalAfterAdd:i32
    wait     os.suspend() returning ()
    next     increment the index
    return   i32
```

A human name improves inspection. The machine needs an unambiguous identity within the versioned program and a stable order of typed slots. Do not serialize a register number, an SSA object address or a function index renumbered by dead-function elimination.

### Keep ordinary calls until a request unwinds them

A tempting first design splits every potentially suspending call into a round trip through a host driver. It makes frame ownership obvious, but a recursive program pays for every transition even when no request occurs. Keep the reference implementation's **return-on-stop** transformation. Generated code follows the usual call path. A request writes the innermost frame and returns. Each waiting caller sees a private status value, saves its own fields and returns in turn. This gradual return is unwinding.

```text
outer(n):
    m = add(n, 1)
    x = call inner(n)
    if parkedBytes != 0:
        appendFrame(outerSite, [m])
        return unusedResult
    return multiply(m, x)

afterOuter(m, x):
    return multiply(m, x)
```

A placeholder result may flow out of a parked call. No guest operation may consume it before the parked check. Reset the status at every generated entry. Make the generated state observable to the optimizer as mutable and the stores as effects. A stale nonzero status would make a successful return look like a new suspension.

For each site split the block immediately after its call. Make results block parameters. Preserve the mapping of replaced values and projections for multi-result calls. Emit the unwind edge and a normal edge. At a request, emit the save and return in place of the import. In the reference implementation `lower.ts:77–137` does the split and makes resume entries with `continueAt(module, ir, block, keep, name)`.

The difficult case is the back edge of a loop. On resumption at 5, the first increment must use the saved index. When the loop comes around again it must use the new index. `continueAt` copies the reachable blocks and introduces parameters for the saved values and outstanding results. `repairUses` in `packages/mid/src/ssa.ts` determines which definition reaches each use. Read `packages/mid/test/continue.test.ts` before touching that algorithm. Replacing every occurrence with the initial index would freeze the loop.

Finish by exporting start and resume wrappers, removing consumed imports, checking SSA and Mid, applying the chosen Mid plan, eliminating dead functions and checking again. Keep the descriptor paired with the rewritten functions. An original export and a generated helper need distinct internal names. Build a mapping from logical sites to final exports instead of assuming an author never picks the same name.

### Why the backends can stay ordinary

A native **stack map** relates a machine code location to the registers and memory holding selected values there. A migration system based on maps would also have to reconstruct optimized-away callers and arrange legal target entry. That is attractive if normal calls cannot afford the status check. The present design explicitly generates the saves and the entry points before target-specific allocation. The backend sees ordinary calls, stores, globals and branches.

The reference build measured a cost. In its timing request r11658 the recursive native kernel went from 1.002 to 1.375 nanoseconds per call, approximately 37% more time. The WebAssembly kernel went from 1.151 to 1.615, about 40% more. The loop comparison had inlined the callee, so its nearly identical timings cannot tell us the cost of a call. See CTK-OS-002's `sources/os002-courier.tsv` and `log/02-build-diary.md` at `c22d462`. Those measurements preceded the larger frame area. Do not present them as timings of this proposal.

## 4. Protect memory across a move

The reference code stores a transient frame as one eight-byte lane for its site number followed by lanes for request arguments and saved fields. A lane can hold the bits of the widest supported scalar. The inner frame in Figure 1 uses four lanes and the outer uses two. That makes 48 bytes of transient storage for 16 bytes of logical integers. Neither number predicts the size of the JSON record sent over the network.

```text
0                     guestEnd            physicalEnd
| guest's bytes          | frame scratch       |
| load/store/copy/fill   | generated code only |
                        ^
               first forbidden guest byte
```

*Figure 3. Logical and physical limits.* The guest is told it has one page, 65,536 bytes in the worked case. If we extend the physical memory and change only the value returned by `memory.size`, a guest load at 65,536 may still succeed. The review got 0 where an ordinary one-page instance should trap.

### Preserve the original extent

For the first implementation use the existing single-memory engines. Give the compiler a declared scratch budget and protect the original range before inserting scratch accesses. A separate memory for frames would provide a clearer physical division, but it needs a matching multi-memory call and snapshot interface in the participating backends and runner. The fixed-bound approach works with the existing single-memory interface.

[Mid's bounds pass](../../../../../../packages/mid/src/legalize.ts) already enumerates scalar and SIMD access widths through `accessWidth`. Its ordinary `mem.check` refers to the memory that the engine actually sees. Once that memory has grown, applying this pass unchanged cannot restore the original bound. Extend the existing Mid bounds machinery with an explicit fixed logical extent. Courier and memory-backed instrumentation both need to reserve space outside a guest's addressable range. Use ordinary widened arithmetic and a trap edge when lowering the fixed check.

```text
checkGuestRange(base, offset, width):
    start = widenUnsigned32(base) + offset
    end   = start + width
    if end > originalByteLength:
        trap at the original access
```

Here `offset` is the instruction's unsigned static offset, not a wrapped guest addition. Widen each dynamic length as unsigned too. The sum of a wasm32 address, offset and access width fits in i64. Check both ranges of `memory.copy` and the destination of `memory.fill` before writing anything. A zero-length range beginning at the logical end is legal. One beginning past it is not. Check active initial data against the original extent before enlargement. Apply the same logical limit to host reads and writes implementing requests.

**Ordering matters.** Identify the original accesses, terminate each failing edge at the original operation, then add generated stores and helpers. Preserve checks through optimization. A later pass that widens or invents guest accesses must preserve their logical limits. Keep a final check for unaccounted guest accesses or disable a transformation that cannot preserve them. Never apply a frontend's assumption that invalid loads are undefined to an ordinary Wasm guest that requires a trap.

Derive the required frame space from the site widths and the maximum active call depth the host agrees to support. If the configured budget is smaller, publish its actual limit. Compare the next frame width with remaining scratch capacity before writing the frame. An ordinary stack can overflow independently of an image. Bound the total retained chain too, including callers saved at earlier stops. The reference build's 16 extra pages are an experimental configuration, not a universal minimum.

> **Exercise.** For a one-page memory, which four-byte loads at 65,532 and 65,533 should succeed?

**Answer.** The first ends exactly at 65,536, exclusive. The second ends at 65,537 and must trap. The answer is unchanged by suspension and by the size of the frame area.

## 5. Run a process until it needs the world

A **process** here is a compiled guest together with its private data, pending interaction and references to services. An **effect** is an operation whose result or consequence depends on something outside the guest. Opening a file, receiving a message and reading a clock are effects. Our kernel is an **effect handler**. It chooses how a request is answered and where the computation continues.

Start with the working interfaces in `os/courier/src/engine.ts` and `process.ts`. [The native runner](../../../../../../packages/run/README.md#calling-a-compiled-export) exposes `invoke(name, args, signature)`, `snapshot(offset, length)` and `close()`. A snapshot there is a copy of exported memory. It cannot retrieve the native stack. The compiled unwind has already made all waiting calls visible in scratch by the time the driver reads them.

### The engine loop

Keep one owner of mutable execution state. The proposed driver returns an outcome describing a request, a normal return or a guest trap. The kernel can inspect that outcome without running another instruction.

```text
start(entry, arguments) -> outcome
reply(values, memoryWrites) -> outcome
image()  -> copy of a waiting process
freeze() -> image and end this local activation
thaw(program, image, engine) -> waiting process
```

On `start` or `reply` the driver performs the following loop. The generated wrapper returns a fixed packet consisting of a parked-byte count and the result lanes. Use integer representations of floating-point bits at this boundary, as `wordOf`, `toWord` and `fromWord` do in the reference lowering.

```text
repeat:
    packet = invoke(selectedEntry, arguments)
    if packet.parkedBytes > 0:
        decode newly written frames, inner first
        append them in reverse to retained callers
        expose the pending service request
        return Waiting(request)

    if retained chain is empty:
        return Finished(packet.results)

    parent = pop innermost retained caller
    selectedEntry = parent.resumeExport
    arguments = parent.saved + packet.results
```

For a reply, validate the result tuple and any memory writes against the outstanding request. Deliver the bytes to the designated guest range. Pop the request frame and enter its resume export with saved values followed by results. A fresh stop during that invocation adds only newly unwound frames. In Figure 1 the parent's multiplier remains in the driver from the first stop until the child returns. Saving the parent anew on every suspension would make a deep recursive traversal needlessly expensive.

Distinguish a guest trap from losing the channel to the home or failing to load a native runtime. A guest trap can finish the process. A lost channel leaves the result uncertain. In `node.ts:125–129` a broad catch tries to finish with a trap for many different exceptions. Keep transport recovery outside the guest execution boundary.

### The image and the authority record

An **image** is portable data describing the process at a stop. A **manifest** belongs to a version of the compiled program and describes every legal kind of frame. An **admission** belongs to the kernel and selects a live worker. The following example expands the compact fields for reading.

```text
manifest, one per program
    inner#0  saves [i32, i32, i32]
             takes [] and returns [i32]

image, one per saved stop
    program version, schema, entry
    request number and arguments
    frames [outer#0(11), inner#0(10,5,15)]
    mutable globals and changed memory
    logical capability references

home record, one per process incarnation
    accepted image reference and stop identity
    owner node, generation, admitted worker
    committed request position, replies, handles
```

The image should contain enough data to construct a waiting process, with no credential that allows another live execution. A debugger can copy an image. The kernel controls admission. The distinction explains how [Chapter 23's repeated restore](../../../../../../os/textbook/checks/23-frontiers.js) can remain a useful experiment.

Reuse the canonical image codec in `os/courier/src/image.ts` for the scalar and memory payload. It carries signed words, decimal i64 strings and changed eight-byte memory runs relative to initial data. A fresh destination reconstitutes its original data before applying the differences. Preserve special number encodings across the service protocol too. Bind the envelope to the exact program, schema, entry and incarnation the home admitted.

At a real receiving boundary, validate before calling an engine.

1. Enforce the configured encoded-state budget while reading the transport, before an unbounded line reader or JSON parser allocates the whole message. Budget decoded memory, number of frames and field counts separately. Derive limits from the admitted program, retained-stack budget and host allocation policy. A small delta can name a large base memory.
2. Resolve the trusted program description locally. Check the entry, ordered chain of allowed calls, scalar widths and outstanding reply type. The innermost frame waits for the named request. Every other frame must accept the next child's return tuple.
3. Check globals, aligned nonoverlapping changed ranges, capability requirements and legal destinations. Check the canonical representation against the incoming bytes. At a bad child report the two incompatible sites, for example “outer#0 cannot wait for this child”.
4. Match the prepared bytes to the immutable checkpoint held by the home and verify the worker's authenticated channel before admission. A plausible forged value such as a running total of 16 has exactly the right type. Shape validation cannot recover its history.

The system accepts programs admitted by a trusted operator. Treating a guest image as untrusted data does not make this prototype a general sandbox for arbitrary native machine code.

## 6. Let the kernel decide who can resume

Two workers may read the same valid image. Nothing inside that image changes when either one starts. A one-shot decision therefore needs a record elsewhere. We call the coordinator that owns that record the **home**.

Keep a single home process for this implementation. Separate its roles as ordinary modules with narrow functions. Separate services over a network would require an additional agreement protocol for what now fits in one transaction.

- The **scheduler** chooses a suitable live destination. Its choice is a proposal, and can change before the destination starts.
- The **authority** records the sole current activation. Its decision has to survive a restart.
- The **effect handler** checks the activation and the relevant capability, then commits an answer together with its state change.
- The **store** owns transactions and durable images. A passive inspector reads a consistent view without consuming an admission or a reply.

Make `os/courier/src/home.ts` the public coordinator. Move placement out of `cli.ts` into a proposed `scheduler.ts`, keep state transitions in `authority.ts` and replace the line journal with `store.ts`. Keep `services.ts` responsible for declaring the operations and computing their consequences. Pass each handler a transaction view of just the state it needs. Reuse `node.ts` and `channel.ts` for the worker loop and request correlation. The CLI should choose files, workers and policy. It should not be the only place that knows how to recover.

### A single decision to start

Give each new process a unique **incarnation**. A later process can reuse a display name without inheriting this incarnation's requests. Within the incarnation, a **generation** numbers successive ownership grants. A **stop identity** distinguishes visits to the same instruction. A **worker identity** names a particular worker lifetime, including when a node restarts.

```text
Running(alpha, generation 17, worker a)
        |
        | freeze locally, commit checkpoint K
        v
Parked(K, preferred destination beta)
        |     ^
        |     +-- change offer while still parked
        |
        | admit K to worker b atomically
        v
Running(beta, generation 18, worker b)
        |
        +-- next park, finish, or recovery
```

*Figure 4. One transition confers permission.* An offer changes where a parked process should run. It authorizes no guest step. The successful admission changes the generation and names the worker together. A concurrent cancellation can redirect the offer only while the same stop remains parked.

Adopt the reference build's single admission decision. The earlier design separated READY and RUNNING. That extra intermediate state would need its own recovery rules. Here a destination can fetch code and check the image while it remains parked. Admission is the only point where a staged worker becomes the owner.

```text
admit(incarnation, stop, offer, worker, attempt):
    begin transaction
    if same current worker and same winning attempt:
        return recorded decision after transaction
    require exact parked stop and current offer
    bind authenticated node and worker lifetime
    increment generation, record attempt and image
    set replayThrough to lastCommitted
    mark running
    commit
    return decision
```

The worker opens one local activation for that attempt and handles duplicate replies through the same pending invocation. A repeated answer must never start an independent second driver. A worker that restarts has a new identity. It must recover through the authority instead of reclaiming an old admission. A source that loses the response to `park` asks for the decision while remaining stopped. It cannot infer permission from a timeout.

**Recovery is an explicit transition.** On a home restart, first reconcile every persisted running record before accepting work. In one transaction per incarnation retire its old admission, select its most recent committed checkpoint, issue a fresh stop identity and mark it parked. If there is no checkpoint yet, use the saved entry and initial arguments. A replacement starts a new generation. Keep a parked job parked and a finished job finished. Use the same transition after a worker is declared dead, conditioned on the generation that actually failed. A delayed report of death must not retire a successor.

Check the complete owner tuple on requests, saves, parks and completion. Serialize these checks with the transition they protect. In the reference `home.ts:206–215` checks generation and node. Bind the worker as well so two sessions on the same node are distinguished. An old CPU might still compute in isolation after an operator wrongly declares it dead. The home can prevent that activation from committing effects. Physical cessation of all stale computation requires independent evidence of isolation or a cooperative stop.

### The destination dies in transit

The review found a race by reading `cli.ts:53–88`. Imagine this delivery order.

```text
home recommends beta to alpha
beta exits while alpha is still running
the exit handler removes beta from the live set
alpha's image arrives addressed to beta
no further exit event is coming
```

An exit-only repair leaves the job stranded. Serialize destination changes at the home. Reconcile the offer against the latest live set on **park, node exit, node arrival and restart**. If no worker is eligible, retain a parked record that the next arrival can find. On admission compare the stop and offer revision again. A delayed acceptance of an earlier offer cannot override the latest decision. Hold the park message explicitly in a test to obtain this order without relying on timing.

## 7. Recover through committed effects

We can now answer the opening question. Give every request a logical key `(incarnation, sequence)`. Allocate its number when the guest stops. Include that number in the image. Keep it stable on retransmission and after a change of owner. Adding the generation to the logical key would make a retry look like new work.

Return to `ABCDE`. The guest has just one operation per letter, `os.putc`. The home moves the process after request 3, and the image waits for that answer even though it is already committed. Beta handles D and the home restarts.

```text
request         1     2     3     4     5
argument        A     B     C     D     E
committed       yes   yes   yes   yes   .
saved image                 ^
last committed                    ^
after recovery              C? -> D? -> E!
```

*Figure 5. Recovery is execution behind the durable history.* The two question marks stand for previously committed answers. The exclamation mark is the first new effect. The home has already recorded C and D in its durable console. It returns both replies without appending either letter.

### A failure that the happy path hides

At `c22d462`, `Home.request` in `home.ts:153–164` retrieves the old answer and still asks where to move. At `node.ts:110–116` alpha tries to move again before consuming C. At `home.ts:179–182` the save rule rejects a checkpoint at 3 when the home is already at 4. The worker polls again and receives its own admission again. The review saw the same refusal twice, with the console stuck at `ABCD`.

The new design distinguishes a lost response to a **current** request from a request repeated by a **recovered** activation. Record the last committed number at recovery as `replayThrough`. This value is fixed for that recovery attempt. For ordinary live migration, the admitted image may also wait for an already committed request. Set the same boundary on admission so the destination consumes that reply locally.

```text
on admission:
    replayThrough = lastCommitted
    resume from checkpoint or original entry

on request q under the current activation:
    check owner, sequence and operation identity
    if q.number <= replayThrough:
        match the stored arguments and input bytes
        return recorded answer with no placement
    if q already committed by this activation:
        match the stored arguments and input bytes
        return its recorded answer and move intent
    require q.number == lastCommitted + 1
    propose a destination from the live set
    commit effect, reply, intent and lastCommitted
    return the answer and placement, if any
```

During replay withhold routine saves and placement until the guest consumes the last historical reply. The first later request resumes ordinary operation. An explicit worker failure can still cause recovery. A move intent is a recorded suggestion to park for another node. Record it with the fresh answer when a move is due. Invalidate that intent on park or recovery. A retried current answer may repeat its intent. A recovered activation may not.

A mismatch between replayed input and the stored request means the computation diverged. Report the differing request number at the home. A routine poll for work cannot resolve it. Record the outcome for inspection. In particular, do not treat every refused transition as proof that ownership changed.

### Commit the reply and its consequence together

The reference journal writes a line then syncs. In the CTK-OS-002 review, a single simulated short write omitted the final newline. The home returned success for `os.putc('X')`. Reopening discarded the partial line and the console was empty. Fixing the byte-count loop is a valid small repair to that prototype. A new kernel also needs atomic changes spanning admissions, file cursors, replies, output and retained images. I would use SQLite for those changes.

Use the built-in [Node SQLite interface](https://nodejs.org/api/sqlite.html) in the home, following the local `DatabaseSync` usage in [tools/gate/src/db.ts](../../../../../../tools/gate/src/db.ts). Borrow the library pattern only. The scheduler's database, schema and evidence policy are unrelated. The CLI and local test harness should use the same transaction code, with a temporary or memory database for tests that do not restart.

One proposed logical schema follows. Indented lines continue the record above them. Store the guest's bytes as binary data, using the canonical codec at transport boundaries.

```text
process   incarnation, program, entry, initialArgs
          state, generation, owner, worker, attempt
          currentStop, currentOffer
          checkpoint, lastCommitted, replayThrough
stop      incarnation, stopId, request, image
          preferredNode, offerRevision
effect    incarnation, sequence, request, reply
          admittedGeneration, moveIntent
handle    incarnation, handleId, object, rights
          position
console   incarnation, sequence, payload
```

Key effects and console records by incarnation and sequence. Store the checkpoint bytes and the pointer to them in the same database transaction as the transition to parked. A periodic save advances the checkpoint under the current owner without changing the admission. Keep the previous checkpoint and all necessary replies until the replacement checkpoint is committed. A checkpoint waiting for request 3 needs reply 3 itself. Reclaim earlier replies only if no retained recovery image or permitted retry depends on them. For the first experiment keep the full history of the bounded workload. Glass can then explain the recovery.

Use [an immediate write transaction](https://www.sqlite.org/lang_transaction.html) to check the ownership record, locate a duplicate or apply a fresh effect, persist the reply and update the request position. Commit before sending the answer. For a file read, include the cursor update and exact returned bytes in that transaction. No synchronous call into an external device belongs inside it. For a file-backed home use WAL and request [FULL synchronization](https://sqlite.org/pragma.html#pragma_synchronous) on the writing connection. Check the effective settings. A failure to commit cannot authorize a success response.

**A small experiment.** On the workspace's Node v24.18.0 I opened a disposable database in WAL mode. The connection reported synchronous mode 2 after setting FULL. Two inserts for one primary key with different byte payloads changed one row and zero rows respectively. I committed, inserted a second key and rolled that transaction back. After reopening, exactly one row remained, with the first payload, byte 65. This demonstrates the binding, duplicate-key and rollback mechanics. It does not test power loss, the Courier state machine or filesystem reliability. A duplicate-key constraint alone cannot tell whether a repeated request has different arguments.

The durable console is a sequence of records. Printing those records to an ordinary terminal after a restart may display earlier letters again. Label the viewer's position separately or let the reader request a transcript. Exactly one committed console record makes no promise about an arbitrary printer, payment service or terminal. Those services must participate in their own durable request protocol.

> **Exercise.** If D committed and its reply was lost, should the restart assign a fresh number to D to indicate that beta has gone away?

**Answer.** No. The owner generation changes. The logical request for D keeps number 4. Its recorded reply advances the guest to E.

## 8. Decide what a handle means on beta

A guest calls `os.read(3, dst, 32)`. The number 3 is an index in a process-specific table. A **capability** is the authorized reference found there, carrying the right to operate on a particular object. Looking up entry 3 in an unrelated worker's file table might identify a different file altogether.

For `wc`, keep the table at the home. This is the smallest useful proxy arrangement. A worker sends a logical request with its activation identity. The home checks the process, handle rights and operation before touching the service state. The worker applies only the returned bytes to the range authorized by the waiting request. A second read after recovery must start at the same committed cursor that an uninterrupted run would have reached.

Take a file that has more than one block. The first read returns 32 bytes and advances the cursor from 0 to 32. Crash before sending the reply. The restarted worker repeats the same read identity, gets the original 32 bytes and leaves the cursor at 32. If it reads again from the current cursor to reconstruct that first reply, it skips an entire block.

Start from `os/courier/src/services.ts`. It already separates the description of a service result from the actual update. Unify each service's signature, required right, guest byte ranges and handler in a declaration used both by planning and execution. The compiler receives only the static description. The implementation stays at the home. Validate the declared output range before committing a cursor change. The client must not learn that a read destination was invalid only after the file has advanced.

[OS-5](../../../../../../os/textbook/lib/os5.js) illustrates reduced rights. [OS-9](../../../../../../os/textbook/lib/os9.js) distinguishes a channel end that moves from one holder to another from an end that can be shared. [OS-9b](../../../../../../os/textbook/lib/os9b.js) shows rebinding a file to a matching replica. They suggest a useful admission question for each future capability. Can it remain at home, be rebound locally with the same or fewer rights, or be transferred exclusively? If none is possible, keep the process parked until the kernel has an authorized placement.

### Other operating systems using the same plan

- **Continuum** resumes on a later day. It needs checkpoint retention, consistent mailbox and handle state, and the same record of committed effects. See `World.restart` in [OS-11](../../../../../../os/textbook/lib/os11.js).
- **Glass** follows an earlier execution. Supply only recorded answers and memory writes in a replay-only world without a route to live services. [Tape.seek](../../../../../../os/textbook/lib/replay15.js) is a useful local example. Glass should display saved frames beside the committed request position.
- **Live update** changes the meaning of sites. Prefer draining old calls and transferring service state, as [OS-8](../../../../../../os/textbook/lib/os8.js) demonstrates. A conversion from a site before increment to a site after increment must translate both the index and the successor. Keep program identity exact until a checked conversion exists.

## 9. Improve the frontend boundary

A modular compiler needs one point where a caller can take ownership of a complete program without triggering the rest of that frontend's preferred build. An event callback that observes a mutable module is useful for diagnostics. It is a poor handoff if the frontend immediately continues mutating the same module.

I would use the following acceptance question for each frontend. Can a client obtain the linked program, explain the assumptions it carries, and build an ordinary version and a resumable version in either order with the same observable results?

### Wasm is the first integration

[apps/wasm/src/compile.ts](../../../../../../apps/wasm/src/compile.ts) already exposes `compile(bytes, features, opts)` before native target work. Use that path. The reference `assemble` in `os/courier/examples/programs.ts` sets `importsThrow: false`. The declaration is justified only when every bound request follows that contract. Derive it from checked bindings and keep the assumption visible in the program description. If a guest depends on exception-propagating imports, do not silently change its semantics.

The translator in [translate.ts](../../../../../../apps/wasm/src/translate.ts) constructs `Mid.module()`. No change is needed to load the optional transformation after translation. Adding an extension registry to this translator would solve the wrong problem.

### C would benefit most from a cleaner split

[apps/c/src/index.ts](../../../../../../apps/c/src/index.ts), around `compileProgram`, performs frontend analysis, linking, lowering, specialization, optimization, elimination of dead functions, GC work and profiling. It already labels work with `tk.stage` and accepts a Mid plan. The missing handoff is a reusable, owned result after linking and lowering, with the facts required by the subsequent stages.

Expose that boundary as a named graph output. Preserve its symbols, source map, memory layout and facts alongside the module. Apply specialization before the site plan when it changes the call graph. Determine which uses of pointers have been legalized before accepting a site. Recompute whole-program facts invalidated by synthesized functions and changed exports. Avoid carrying C's `memoryUB` assumption into shared Wasm or kernel code. Do not add a Courier flag to C's driver.

### JavaScript and Scheme are useful comparisons

[apps/js/src/whole/session.ts](../../../../../../apps/js/src/whole/session.ts) has a graph ending in `linked`. Its comments tell consumers to clone the IR before editing. Courier also changes declarations and exports. Add a shared operation for obtaining an owned program, including a copied module descriptor and the matching IR. This has two immediate users, the JS workbench and Courier's optional branch. Reuse the existing Mid serialization of standard programs for the first version and retain feature and profile information explicitly. Check frontend metadata needs before presenting that operation as a general clone of an application runtime.

[apps/scheme/src/index.ts](../../../../../../apps/scheme/src/index.ts) exposes direct and checked routes in one graph. [The nanopass pipeline](../../../../../../apps/scheme/src/nanopass/pipeline.ts) is a good model for named stages and contextual help. Keep Scheme's language-level continuation conversion distinct from a single kernel admission. A tagged Scheme word might identify an object in its heap. A numeric slot type alone does not establish that all referenced objects and host imports can travel.

The common improvement is a documented ownership boundary and explicit assumptions. The source languages should keep their own semantic stages. A monolithic universal frontend pipeline would obscure where those assumptions enter.

## 10. Build and review in observable steps

Every step below ends with something an intern can show a reviewer. The future work belongs on an implementation branch. Keep the existing reference commit available to reproduce a failure without maintaining a second implementation in the product.

### Milestone A. An optional package that describes a stop

1. Establish the branch base. Confirm the general Mid helpers from `3bdd203` are present or bring those changes and tests into the implementation branch. Read [the toolkit API guide](../../../../../../packages/toolkit/docs/api-design.md) before fixing the public surface.
2. Extract the planner, declaration types and compiler lowering into `packages/continuations/src/`. Keep the OS handler map and process state out. Split compiler facts from dynamic values. Give the plan's owner a fresh standard Mid image for each mutating compilation.
3. Show a plain build with no extension loaded, a graph description with no guest execution, the three-stop sum and its late-use variant. Build ordinary and resumable versions in both orders. Verify that the original exports, signatures, call relationships and behavior remain usable.

### Milestone B. Restore compiled state safely

Generate entries and a manifest. Restore the middle image in a fresh instance after closing the source. Inspect the call sequence, frame order, requests and result. Require 495 for input 10 and 505 for the version that also adds `n`. Exercise `tree` for repeated nested stops, and the reference numeric, indirect and tail-call cases for packet and control correctness.

Make the following regressions permanent. The historical locations are in the CTK-OS-002 review. Port the behaviors to the owning workspace tests. Some historical probes refer directly to the line journal that this design replaces.

| Regression | Required observation |
|---|---|
| Live `memory.size` | A saved one-page size returns 1 |
| Guest crosses logical end | Trap at the same access as an ordinary guest |
| Restart after D | Exactly `ABCDE` in committed console order |
| Interrupted storage write | No acknowledged request disappears on reopen |
| Destination exits before park | A live eligible worker can take the parked job |

Also check bulk copy ranges, a changed global, malformed field widths and an incompatible caller. A well-typed changed value should illustrate the distinction between a valid schema and the home-approved bytes. Use the same frame and state budgets on capture and restoration.

### Milestone C. Put the decision under test

Replace the home journal with the transactional store. Use an in-memory database for deterministic scheduling tests and reopen a file database for restart tests. Inject delivery order at the node message boundary. Keep the real request handlers. A second model that never calls the kernel cannot demonstrate what the kernel does.

- Deliver duplicate admission messages to one worker and race distinct workers for the same offer. Count local starts and admitted activations separately.
- Lose the answer to park, reorder destination exit and park, and deliver an old acceptance after a redirect. Inspect the surviving runnable owner.
- Abort before committing the output and crash after committing but before sending the acknowledgement. Compare the console records after restart. Inject an actual store error as well as a clean rollback.
- Replay earlier replies with periodic checkpointing and placement enabled. Delay an old generation's request until after ownership changes. Check the current handle cursor and the identity of the recorded answer.
- Inspect the same checkpoint twice with only recorded answers. Neither replay can submit a live effect.

### Milestone D. Move the actual image

Use `os/courier/examples/wc.wat` with `examples/log.txt` and the existing command-line node protocol. On uu, compile the agreed program for x86-64 and capture a waiting image. Have the home retain its exact bytes and a receipt tied to this run. On bling, fetch that record, compile the same program locally for AArch64 and consume the pending reply. The reviewer should be able to follow one process incarnation across the two admissions.

Record the actual source and destination revisions, manifest identity, image identity, stop, worker generation, request sequence and final output. The expected transcript is eight dots, a newline, `12 244` and a final newline. Capture a second run with a worker exit. The reference branch contains `sources/04-live-move.txt` and `sources/04-live-move-bling-killed.txt` in CTK-OS-002. They are demonstrations from the earlier build. Repeat the move on the final revision with immutable staged inputs.

A local equality test comparing native and WebAssembly images is a useful diagnostic. The reference `test/process.test.ts:34–44` alternates one side while the other stays on WebAssembly, so every other comparison is WebAssembly against WebAssembly. Keep a continuous native producer for the comparison and separately exercise actual moves. Compare decoded logical state and behavior. Assembly identity is irrelevant.

### Use the repository's scheduler

Read [the gate guide](../../../../../../tools/gate/docs/user-guide.md), chapters 1 and 8, and [the feature test playbook](../../../../../../tools/gate/docs/playbook-feature-tests.md). Extend `.gate.d/10-suites-packages.ts` for durable package coverage. Put a ticket-specific two-host experiment in this ticket's `gate/` directory and link it only for the implementation worktree. Use the implementation branch's actual starting commit as the base.

```text
npm run gate -- plan test --base <base>
npm run gate -- test --base <base>
npm run gate -- checkpoint --base <base>
npm run gate -- status --head
```

Use the normal native targets. A job fetching its own local fixture cannot certify that the other host produced it. Use the home as the transfer path and include its receipt as an immutable input for restoration. If the gate needs coordination between jobs, schedule the capture first, then supply its named record to the restore request. The checkpoint must cover the final compiler tree, including shared Mid changes.

For measurements use the repository's timing service. Record normal and resumable builds on the same input, separating ordinary execution, stops, state encoding, transfer and cold compilation. Count actual calls remaining after optimization. Record transient frame bytes, transmitted bytes and retained history separately. A fast result that inlined the measured call answers a different question.

## 11. Later

- **Private effect instructions.** Add a local dialect and builder injection when a frontend requires semantics that an imported call cannot express.
- **Native stack maps.** Investigate optimized frame reconstruction once real workloads show the cost of return-on-stop.
- **General heaps and foreign stacks.** Define relocation, aliasing and resource rules before admitting opaque references.
- **Concurrent guest threads.** A consistent checkpoint needs a stop protocol spanning all the guest's activations.
- **Distributed ownership.** Replicating the home and fencing independent devices require decisions beyond this single-store model.
- **General live update.** Different program versions need a verified mapping between sites and their outstanding operations.
- **Textbook publication.** Build the interactive figures and chapter checks after the implementation produces reproducible traces.

The program at the start of this chapter was waiting for C. The kernel had committed D. Both descriptions were correct. The compiler's job is to reconstruct the waiting call. The kernel's job is to give it the answers that already exist, then let one worker ask for E.
