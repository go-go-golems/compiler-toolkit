---
Title: A calling convention for compiled Lisp modules and precise suspension
Ticket: CTK-CL-PERF-10
Status: active
Topics:
    - testing
    - tooling
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/backend.ts
      Note: Publish activation, linkage and request contracts
    - Path: repo://apps/common-lisp/src/world/heap.ts
      Note: Protect live Lisp identities during allocation
    - Path: repo://apps/common-lisp/src/world/machine.ts
      Note: Own frame reconstruction and fault delivery
    - Path: repo://apps/common-lisp/src/world/native-continuation.ts
      Note: Transfer through independently bound windows and defer suspension until needed
    - Path: repo://apps/common-lisp/src/world/native-stack-mid.ts
      Note: Emit entry, push, return and publication branches
    - Path: repo://apps/common-lisp/src/world/native-stack.ts
      Note: Plan and decode packed activations
    - Path: repo://apps/common-lisp/src/world/native.ts
      Note: Bind verified layouts to executable windows
    - Path: repo://apps/common-lisp/test/native-stack.test.ts
      Note: Compare packets and exact generated execution paths
ExternalSources: []
Summary: Keep verified Lisp callers packed across selected services and separately linked code.
LastUpdated: 2026-12-16T15:14:01.83672233-05:00
WhatFor: Teach native activation layout, safe transfer, root ownership and qualification.
WhenToUse: Before changing the Common Lisp native entry protocol, spill handling or runtime metrics.
---

# A calling convention for compiled Lisp modules and precise suspension

**Design basis** — the compiler at `23216db`, the [performance roadmap](../../CTK-CL-PERF-ROADMAP--common-lisp-performance-roadmap/index.md), [PERF-04](../../CTK-CL-PERF-04--native-lisp-activation-records-and-runtime-services/index.md) and [PERF-07](../../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/index.md). The measurements in sections 1 and 2 describe that prior implementation. Sections 3 onward propose a change. [Tasks](../tasks.md) record which parts have been implemented.

A nested function call suspends its caller. The caller keeps the values it still needs, a place for the result and an instruction position at which computation can continue. An **activation** is this state for one live invocation of a function. Calling a function again creates another activation, even when the two invocations share the same machine code.

In this compiler, a generated function can execute many Lisp calls together in a private array. The general Lisp runtime still performs work such as allocation, condition handling and inspection of lexical bindings. Requesting one of those operations currently converts every waiting activation in the array to an ordinary machine frame. A single read near the bottom of a recursion can dominate the whole computation.

A **calling convention** specifies the representation, transfer and lifetime of arguments, results and suspended state. The proposal extends the existing native calling convention with a way to return a packet of Lisp values to an exact waiting call. The same operation can return from a limited runtime service or from a separately linked program. Expanding callers becomes necessary when a runtime operation needs to interpret their control state, an observation demands their bindings, a resource limit is met or the fast path is no longer legal.

## 1. One example from source to the waiting caller

Use the following four forms to orient yourself. The final two illustrate the change we want. The first two come from the [controlled leaf study](../../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/24-boundary.lisp).

```lisp
(defun descend-batch (n)
  (if (zerop n) 0 (+ n (descend-batch (1- n)))))

(defun inspect-batch (n)
  (if (zerop n) (car '(0)) (+ n (inspect-batch (1- n)))))

(defun terminal (x)
  (values (car x) (cdr x)))

(defun use-terminal (n x)
  (if (zerop n)
      (multiple-value-bind (v tail) (terminal x)
        (values (+ 1 v) tail))
      (multiple-value-bind (v tail) (use-terminal (1- n) x)
        (values (+ n v) tail))))
```

Both `(descend-batch 2)` and `(inspect-batch 2)` must return 3. The second form additionally reads a literal pair. At the instant of the read, the additions of 1 and 2 are still pending. The compiler has already evaluated some operands of those calls. Re-evaluating a call or an operand could duplicate an observable effect.

```text
first activation          call with 2    keep 2       await the result for 1
second activation         call with 1    keep 1       await the result for 0
innermost activation      call with 0    request CAR  input is the pair (0)
                                                        |
                           receive 0 <------------------+
                           add 1 and return 1
                           add 2 and return 3
```

A **packet** is the ordered sequence of values returned by one Lisp operation. It can be empty. A caller that asks for just the primary result takes the first value or NIL when the packet is empty. A caller that binds multiple values can inspect subsequent elements. The third and fourth functions demonstrate why the transfer must carry the count separately.

Compile `terminal` and `use-terminal` in distinct source units with a stack budget that admits the local recursion and borrowed callee. For `(use-terminal 2 '(7 . 11))` the child should return `[7, 11]`. The depth-zero parent returns `[8, 11]`. The next two results are `[9, 11]` and `[11, 11]`. If only the primary result crosses the boundary, the second answer becomes NIL. Use the ordinary Lisp evaluator as an independent behavioral control and confirm both values in tests.

### 1.1 Follow the code in dependency order

A **unit** in this application owns a Core program, verified bytecode and the program's literal pool. A pool is a Lisp vector of literal words. A compiled closure carries the function index and the identity of its pool. A local index alone cannot identify a function in another unit. A linked executable provides entries for one unit, possibly in a library shared with other units.

```text
source forms --> Core --> verified bytecode
                  |              |
                  |            flow and active slots
                  +--------------+
                                 v
                   candidate calls and layouts
                             /          \
                 transfer plan           checked stack plan
                             \          /
                          Mid lowering
                                 |
                    independent Run windows
                                 |
                  machine drives the next service
```

- [`bytecode.ts`](../../../../../../apps/common-lisp/src/world/bytecode.ts) defines `Code`, the function-local instruction sequence and the verified walk. Each instruction has a source span. The program owns the binding identifiers and literal index space.
- [`native-flow.ts`](../../../../../../apps/common-lisp/src/world/native-flow.ts) and [`native-abi.ts`](../../../../../../apps/common-lisp/src/world/native-abi.ts) describe the state arriving at an instruction. The packet depth and active lexical slots are needed at a stop. A slot visible to a debugger may remain active after its last ordinary use.
- [`native.ts`](../../../../../../apps/common-lisp/src/world/native.ts) builds these dependencies with `Native.extend`. `Native.compileGroup` demands the selected outputs and binds the result to one or more executable owners. [`native-sites.ts`](../../../../../../apps/common-lisp/src/world/native-sites.ts) selects eligible optimizations and checks their descriptions before lowering.
- [`native-stack.ts`](../../../../../../apps/common-lisp/src/world/native-stack.ts) plans the packed activation layout. [`native-stack-mid.ts`](../../../../../../apps/common-lisp/src/world/native-stack-mid.ts) emits the transitions as Mid control flow. Mid is the chosen intermediate representation for this backend. The rules for lexical visibility and Lisp value counts belong to this application.
- [`packages/run/src/window.ts`](../../../../../../packages/run/src/window.ts) defines `NativeWindow.invoke(index, frame)`. It borrows a bounded word array for one synchronous call. [`window-image.ts`](../../../../../../packages/run/src/native/window-image.ts) checks the program before use. The code has no authority to hold onto a borrowed view between calls.
- [`machine.ts`](../../../../../../apps/common-lisp/src/world/machine.ts) owns the live program map, dynamic bindings, roots, control destinations and the next Lisp effect. `Machine.drive` chooses the next activation. `Machine.step` performs an operation. `Machine.adopt` turns generated state back into machine frames before the operation can inspect them.

### 1.2 Current execution and the missing return path

The current `Native.stack(words)` option bounds the space used for generated activations. `planStack` considers named fixed-arity functions without captures. It omits initializers and already selected scalar kernels or loops. It can lower a directly referenced peer's body into the root's own plan. A recursive call inside that plan can push a child record and jump directly to a generated block. The caller stores a small continuation number in the child. Returning from a child selects the waiting call using that number.

For an unresolved operation, generated code instead records the current program counter (PC) and the innermost occupied record. `publishStack` walks every record, validates its continuation, reconstructs argument arrays, lexical maps and packet arrays, and returns a `Request` with a chain of suspended frames. `Machine.adopt` installs those frames, including their control regions. `Machine.step` executes the pending effect once. The remaining work resumes through the ordinary activation protocol in [`native-frame.ts`](../../../../../../apps/common-lisp/src/world/native-frame.ts) and [`native-transfer.ts`](../../../../../../apps/common-lisp/src/world/native-transfer.ts). A resumed PC other than zero cannot re-enter the original packed computation.

Consider the distinction between returning from a generated child and completing that same call in the runtime. In the first case the generated program already knows its return destination. In the second case that information is spread over materialized frames, so each waiting activation can require a separate resumption. The missing operation is delivery to a waiting packed caller from outside its current invocation.

## 2. Evidence for the first change

The [PERF-07 results](../../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/clperf07-boundary.tsv) came from Gate timing `r11047` on uu. The same recursive sum used four different leaf expressions. Each order used matching arithmetic inputs and verified the output. Compare the stack configuration with itself before comparing it with SBCL. At depth sixteen the reported medians were as follows.

| Leaf expression | Time per answer (µs) | Published frames | Generated invocations | New Lisp bytes |
|---|---:|---:|---:|---:|
| `0` | 5.74 | 1 | 1 | 0 |
| `(car '(0))` | 84.86 | 17 | 18 | 0 |
| `(car (nth 0 '((0))))` | 86.76 | 17 | 19 | 0 |
| `(car (cons 0 nil))` | 93.02 | 17 | 19 | 24 |

The pair allocation is absent from the second row. The large change therefore occurs even without allocation of a Lisp object. To separate a fixed primitive cost from a cost that grows with the number of suspended callers, [the new offline analysis](../scripts/01-depth.py) uses the actual four rotations in that campaign. It invokes the existing [measurement reader](../../CTK-CL-PERF-04--native-lisp-activation-records-and-runtime-services/scripts/08-summary.py) with the [leaf definitions](../../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/24-boundary.py) before forming differences.

```text
for each measured order i and depth d
    contrast(i,d) = inspect(i,d) - descend(i,d)
    if d > 0
        increment(i,d) = (contrast(i,d) - contrast(i,0)) / d
report the median of each quantity across orders
```

| Waiting callers | First read, paired increase (µs) | Extra µs per waiting caller | Second read, extra µs per waiting caller |
|---:|---:|---:|---:|
| 0 | 4.16 | — | — |
| 1 | 8.93 | 5.02 | 1.34 |
| 16 | 79.17 | 4.69 | −0.03 |
| 64 | 273.81 | 4.23 | −0.05 |

The second contrast uses `fetch - inspect` and removes its own zero-depth cost. Its estimate is noisy. The [individual ranges](../sources/01-depth.tsv) include both increases and decreases at depth 64. The first contrast is consistently positive. Its slope includes decoding, machine bookkeeping and later resumption. The measurement does not isolate an individual method.

The simplest improvement for one read is an inline operation with a checked heap projection. PERF-09 investigates that approach. It cannot eliminate unrelated allocation and cross-program calls. A different alternative copies more callee bodies into every root. That grows compilation work, makes late replacement more consequential and still leaves a costly first service. This ticket chooses a reusable return path.

The source population matters. The [first three registry chapters](../../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/19-scope.txt) produced nine stack plans in 32,925 compiled functions and recorded zero stack executions for their 2,894 tested cases per host. That result prevents a general speed claim from these examples. The first application profile now gives us a more relevant set of call shapes.

### 2.1 Why dynamic closures are part of this ticket

The first PERF-08 application census, Gate `r11137` on uu, changes the choice of input shapes. Two reports of the restored request service accounted for 50,388 VM instructions, 5,989 host calls and 1,270 Lisp frames. The receipt is `CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/sources/01-census-x64.work.txt` under `ttmp/2026/12/16/`. The following rows identify three functions by both their source locations and local indexes. A source location alone is ambiguous.

| Source under `/cl-ppcre/` | Pool ordinal | Function | Source offset | Entries | VM instructions |
|---|---:|---:|---:|---:|---:|
| `repetition-closures.lisp` | 1561 | 8 | 32487 | 84 | 11,256 |
| `repetition-closures.lisp` | 1553 | 13 | 7582 | 48 | 7,680 |
| `convert.lisp` | 1467 | 3 | 3986 | 354 | 2,832 |

All three functions are anonymous. Together the first two account for 18,936 instructions. The two reports also contain 1,234 host invocations of `FUNCALL`. These counts measure frequency and instruction volume. They do not establish the identity of each call's target, the amount of CPU time it consumed or how often the native policy would select it.

A protocol that requires a global function name misses these anonymous functions by construction. The revised protocol supports the actual closure selected by `FUNCALL`. It still has to verify the call shape, the selected backend and any intervening effects. Report the fraction actually reached. A function can be frequent and fail to reach its first compact call because an earlier instruction needs the machine.

Consider two closures made from the same definition in one installation and a caller installed separately.

```lisp
(defun offset-reader (offset)
  (lambda (n) (+ n offset)))

(defun apply-offset (reader n)
  (+ 1 (funcall reader n)))

(let ((a (offset-reader 2))
      (b (offset-reader 9)))
  (values (apply-offset a 5) (apply-offset b 5)))
```

The packet must be `[8, 15]`. Both closures are backed by the same generated function. Their captured bindings are different. Using a remembered set of captures from the first call would incorrectly return `[8, 8]`. Later tests should retain both closures across a forced collection and repeat the calls in reverse order.

## 3. Contract and ownership

The design targets one synchronous `Session` executing verified Lisp bytecode under the existing trusted backend contract. The heap uses stable tagged 64-bit identities. A handle is valid in its owning world while reachable. The proposal keeps executable installations and heap ownership in that world. It preserves the existing image verifier, checks on native entry widths and control targets, and the allocator's reservation and storage-condition behavior.

The initial compact path has a deliberately identifiable domain. Programs outside it still run through the existing ordinary service path.

- The caller has an enabled stack plan. Its parent chain contains only the scope and block shapes the current lowering can hold privately. Eligible local and external functions have known required parameters, no optional or keyword parameters and no rest parameter. A locally pushed member has no captures. A segment root can have captures initialized from the selected closure or incoming activation. The function must have valid layout and continuation metadata for the actual instruction.
- A dynamic call through the installed `FUNCALL` can transfer an actual Lisp closure. It can be anonymous and carry lexical captures. The operation must reach the approved point without a preceding effect that already required full publication. A dynamic entry uses the same owner, arity and substitution checks as a named one.
- A direct call to a separate unit needs a current, matching, untraced Lisp closure in the same world. Its unit has already linked a compatible compact entry and permits substitution. Initializers, pending compilation, observed executables, unavailable entries and incompatible argument shapes use normal machine entry. An entry selector must still run at its intended time.
- An ordinary service can use packed callers only when its implementation is known to the machine, cannot call back into Lisp, cannot mutate existing bindings or ordinary data, has a bounded result and satisfies the current binding checks. Start with canonical read operations such as `CAR`, `CDR` and `NTH` plus the fresh allocation `CONS`. Include a service only after auditing its actual implementation. Mutating setters, arbitrary platform procedures and callback-taking operations require full exposure.
- Local multiple-value packets retain their existing layout. Transfers between units accept every result count that fits the receiving packet. If a completed child has a wider result, finish the child through the machine without rerunning the child. Callers must see every value or the precise context-required subset.
- Region observers preserve the current ordinary protocol. A traced alias can make a formerly eligible closure observable. Neither a static name nor a previous invocation is proof of its current eligibility.

### 3.1 What crosses the boundary

The common interface transfers a callee identity, arguments and a return packet. Each compiled unit retains its own array layout. A continuation is a fact about the **caller**. It designates a checked point at which the caller can accept a result, independent of the callee's own function index or packet width.

```text
caller window A                       callee window B
+----------------------------+        +----------------------------+
| ordinary lanes and guards  |        | ordinary lanes and guards  |
| stack layout A             |        | stack layout B             |
| ...                        |        | root required arguments    |
| waiting call at pc k       | -----> | execute entry zero         |
| destination packet p       |        | ...                        |
| successor k + 1            | <----- | done, packet [7, 11]       |
+----------------------------+        +----------------------------+
    local storage is live                released after transfer
    across the borrow of B
```

The host owns the transition. A checked word window is the existing Run interface both for independently linked libraries and for partitions within a single image. A direct jump to a machine address in another library would require a different verification, relocation and lifetime contract. A shared flat global arena would prevent independently sized windows and complicate reentry. Retain the current bounded interface and route only the argument and result words plus the two locally interpreted control positions.

A **segment** is one active window containing one or more private activations. An invocation begins with the root segment. Local pushes and pops stay in that segment. A transfer to an independently compiled peer borrows the peer's segment and stores the waiting segment in a small host-owned sequence. The host can iterate this sequence without recursing through the JavaScript call stack. The new compact state belongs to one invocation. No prepared program, product cache or controller keeps a pending result.

| Owner | Storage and lifetime | Responsibility |
|---|---|---|
| `StackLayout` | Immutable after compilation | Own field offsets, point maps, approved continuation destinations and packet capacities. |
| Bound executable | From installation to release of its pool | Supply the current entry index, scratch array and checked target. |
| Active invocation | From root entry to ordinary publication or return | Own exclusive segment use, pending transfers and counters. |
| `Machine` | For the lifetime of its session | Resolve bindings and primitive capabilities, report conditions and expose control state. |
| `Heap` | For the lifetime of its world | Enumerate live roots, trace handles and control allocation. |

A segment can be lent only once while live. A recursive attempt to borrow an already active array must first take the materialization path. Ordinary local recursion remains cheap because it already has multiple records in one array. Before any observer or user code can reenter, the machine owns every live frame and all segment borrows have ended.

### 3.2 Read one record

The existing record constants and layouts in [`native-stack.ts`](../../../../../../apps/common-lisp/src/world/native-stack.ts) supply the following address computation. All quantities except the final Mid memory address are in 64-bit words.

```text
base(d)      = first + d * stride
packet(d,p)  = base(d) + packets + p * packetSize

base + 0     member, selecting the function description
base + 1     pc, naming the pending operation in that function
base + 2     return continuation, interpreted by the local parent
base + 3...  required arguments
             lexical slots at their allocated offsets
             operand packets, each holding count and payload
```

The stride is the next power of two fitting the largest local record. The current capacity is the greatest power of two fitting the chosen word budget at that stride. These choices support the existing bounds proof for masked addresses. A local push needs room for both caller and callee. A segment that never pushes a local frame needs one record. Keep the checked byte-address extent, the local push check and the instruction-attempt limit. Check any additional packet space before computing the stride. Count the occupied portions of all borrowed segments against the root's allowed native frame space. A nested entry must not create a second independent recursion allowance.

The count field of each packet is raw metadata. A zero count requires a NIL primary for subsequent single-value contexts. Other lanes in its reserved payload can contain data from an earlier invocation. Never enumerate those stale lanes as Lisp roots.

### 3.3 Represent a legal continuation once

Extend the existing point map in `planStack` with a return description for any call that can complete without materialization. At a direct call with `a` arguments and an incoming depth `d`, the destination is `d - a - 1`. The prefix before that destination stays in the caller. The instruction's evaluated function and argument packets occupy the suffix. The call result replaces the suffix with **one packet**, even when it contains zero values. The successor is the existing verified position immediately after the call.

```text
Example before a two-argument call

index     0             1            2           3             4
packet   [saved +]     [n]          [fn]        [first arg]   [second arg]
depth = 5, destination = 5 - 2 - 1 = 2

Example after a two-value return

index     0             1            2
packet   [saved +]     [n]          [7, 11]
depth = 3
```

Use a dense continuation identity in the current plan. The compiler already produces such identities for local calls. Extend the same destination description for an external return. Neither the caller nor the callee may supply an arbitrary instruction number as a resume target. Resolve the member, point, operand depth, destination and successor through immutable compiler metadata. Verify that the result fits both the receiving packet and the checked array.

The emitter needs a fresh-entry branch and a continuation branch. Reserve a raw control lane in stack mode that the ordinary transfer path does not depend on while the stack is active. Initialize it on every root entry, including a reused array. Use the mode to choose either the fresh root initialization or a switch over the compiled continuation destinations. Reuse the local successor labels. The activation index, original arguments and pending lexical state survive reentry. The return branch must preserve the admission checks, call budget, peak and accumulated counters.

The simplest alternative would deliver a result into a reconstructed `Frame` and call `Executable.resume` again with that frame. This is correct and remains the slow path. It cannot recover the cheap generated return through all earlier callers, because `packStack` currently accepts only fresh entries. The new branch gives the generated program an explicit continuation without teaching Run any Lisp semantics.

## 4. Execution protocol

### 4.1 Choose the route at an actual stop

Continue to prefer the native implementation of an operation when its guards hold. A local generated call can still push directly. Otherwise a bounded stop returns only the current top index and point to the dispatcher. Reading that point does not require an argument map, a lexical map or an array of ancestor objects.

The following pseudocode is a design sketch. `invoke` denotes the existing synchronous window borrow. `handoff` denotes handing all current state to the normal machine once.

```text
start with the caller's packed root
while a segment is active
    invoke the current window at fresh entry or approved return
    read and validate the top point

    if the point completes the outermost root
        expose just that root and use ordinary DONE

    if this segment finished and another is waiting
        if the return packet fits its destination
            deliver the complete packet to the waiting caller
            release this segment and select its caller
            continue
        handoff at the child's DONE

    if this is not an admitted call or the limit was reached
        handoff before the requested operation

    resolve the evaluated function against the live binding
    if a compatible, unleased peer accepts the arguments
        record the pending caller and enter the peer
        continue

    if this is an authorized host service
        make the packed state available to the collector
        perform the canonical operation once
        if it failed
            expose the original stop and deliver its condition
        if another effect may have invalidated the plan
            expose the completed result, with no call left to execute
        otherwise deliver its packet to the same waiting point
        continue

    handoff before the requested operation
```

Each accepted operation either advances the program or returns authority to the ordinary machine. The transfer loop does not retry the same failed guard. Counts of fresh entries, resumed generated invocations, compact host operations, cross-unit calls, fallback reasons and expanded frames must make these paths distinguishable.

### 4.2 Resolve a compiled peer

`Linkage.resolve` in [`machine.ts`](../../../../../../apps/common-lisp/src/world/machine.ts) consults the current symbol cell. For a Lisp definition it obtains a closure, a local function index and a program. Extend the live lookup with access to the installed executable, or an equivalent machine-owned capability. The binder should recognize a compatible native entry by a private component it installed. An arbitrary `Executable` supplied by an embedding application need not support the compact operation.

To enable a real crossing, let a body with an eligible external call request a return destination even when it has no local recursion. When an independently compiled peer is eligible, use the peer's own generated body. Avoid copying that same peer into the caller as well. Keep local recursion in the original layout. An uncompiled known peer can still use the existing local proof if applicable. Track the actual route so a test distinguishes a cross-unit call from a copied body or VM fallback.

Before, and only before, transferring work, check the evaluated callee against the live definition and the existing substitution permission. The static name may now resolve to another function. Maintain the current installation's program, arity, identity and trace guards. Reject an inherited stale target before dereferencing any of its former pool's fields. Use the normal machine for pending compilation and non-substitutable code.

A fresh child receives required argument words in its own layout. Its root must be admitted with the same rules as entry from a machine frame. Bind the child to its own cells, never to offsets in the caller's array. At a returned child `done`, validate the packet header against the child's capacity, check values at the host boundary and copy only the count and actual words needed into the parent. Preserve the child's return if it must be handed off instead.

A small function returning multiple values can be the target even when it has no nested call. Decide eligibility for the incoming path as well as for the outgoing one. Use the verified maximum static packet size of a known producer where available. An independently selected producer can still have a larger runtime result. At that point the ordinary `done` operation already knows how to deliver it to a waiting machine caller.

### 4.3 Enter a closure by value

`Machine.invoke` already implements a redirection loop. After evaluating `FUNCALL` and its operands, the loop checks the procedure and then invokes the function provided as the first argument. A compact transfer may bypass that loop for the canonical `FUNCALL` only if both steps permit it. The procedure must be the original installed one, untraced. The evaluated first argument must be a live Lisp closure admitted for compact execution. A symbol designator, a host procedure, a traced alias or an unavailable compiled entry takes the ordinary route. The caller still retains every original operand at a decline.

A function closure records the index in field zero, its pool in field one, and captured words in the remaining fields in bytecode order. A **capture** is a binding supplied by an enclosing lexical scope. For a mutable shared binding the word can denote a cell. Copy the cell identity. Reading through the cell and then copying its current contents would destroy sharing.

```text
require the actual canonical FUNCALL and a function argument
selected = primary(first argument packet)
look up the live Lisp definition by selected, using its pool and index
check pending state, observer, ownership, fixed arity and current executable
borrow that executable's independently sized array
for each required parameter j
    write primary(argument packet j + 1) to parameter j
for each capture id at position i
    write heap.get(selected, 2 + i) to the lane for id
run the same fresh-entry path as a named call
```

Use the same machine-owned lookup for this case and for a direct call. A direct name additionally requires the current cell check. An already evaluated closure value can legally be older than the definition that now occupies a cell. Check the actual closure's live owner and tracing state. Replacing a definition does not replace the captured environment of a retained value.

Keep the actual root identity or equivalent pool and capture ownership with its segment. A machine activation already has its pool, function index and capture map. A borrowed peer additionally needs its actual closure for reconstruction. The present `StackLayout` assumes a name for every member. Make the root name optional. Use the live target for an anonymous root. Keep local pushes restricted to members whose named identity and argument-only initialization are proved. Two different closures of the same function must not take the local self-call path merely because their function indexes agree.

The active slot order starts with `code.captures` in [`native-flow.ts`](../../../../../../apps/common-lisp/src/world/native-flow.ts). Capture slots contribute to roots and live bindings. They do **not** count as locals introduced by the current function. When converting the point map into an ordinary `Frame`, remove that leading capture group from `locals` and subtract its length from lexical scope limits. Leave it present in `slots`. In particular, a `leave` instruction can discard a temporary binding without losing a capture needed later. Indirect reads and writes that require the machine continue to expose the chain before the operation.

Widening the plan to every anonymous function could increase compile time, code size and retained scratch memory. The historical corpus contains 13,044 unnamed functions among those 32,925 functions. Prefer bodies with feasible continuation sites. Keep non-recursive entry storage proportional to a single record when no local push can occur. Compare a dedicated incoming leaf with reuse of the ordinary generated entry for a peer that immediately returns. Use the retained image measurements to select the simpler effective implementation. No public selector is needed beyond the existing specialization and deployment policies.

### 4.4 Call an ordinary runtime operation without exposing the callers

The [primitive registrations](../../../../../../apps/common-lisp/src/world/primitives.ts) already check arity and return Lisp packets. Annotate the few proven non-reentrant implementations at their registration point or derive an equivalent private capability there. Reuse their existing checked bodies. A name supplied by a Lisp source file or a platform override cannot confer this authority. Require the exact installed identity and the existing trace guard, including an alias traced under another name. Bypass no applicable observation.

For example, the canonical `CAR` implementation accepts NIL or checks that its argument is a pair and reads the car field. `CONS` allocates a fresh pair. A runtime helper can call the corresponding existing procedure while the packed inputs remain available. The primitive's result is delivered exactly once. The alternative of recoding these functions inside the dispatcher would create two language definitions, especially dangerous for weak references, NIL, type conditions and resource pressure.

An operation that can invoke a function, redirect `FUNCALL`, run a user callback, assign an existing binding or change observable control state must first expose the chain. If a guard rejects the call, leave the function and every argument in the original packets. `Machine.step` then consumes them in the normal order. If a checked procedure signals a fault after entry, propagate that same fault at the original instruction after materialization. Never retry the procedure to reproduce the fault.

## 5. Safepoints, faults and frame expansion

A **safepoint** is a program state where the runtime can identify the live Lisp references required to continue. Generated code has no internal callback into the collector. It returns to the host before requesting an allocation. That return gives the host a checked top position and the immutable map needed to find live words. A packed record can be a source of precise roots without first becoming a machine object.

### 5.1 Enumerate references only when needed

The existing [`Heap.roots`](../../../../../../apps/common-lisp/src/world/heap.ts) method registers a provider and returns its release function. The machine already registers its own root iterator during an outer drive. Add the pending compact state to that iterator or install a scoped provider before an allocating service. Keep it in effect through the allocation and until the result is either resident in an owned packet or owned by an ordinary frame. Do not invoke the provider on every read. An allocation can complete without requiring collection.

Define one checked record walk. Use it when the collector demands roots and when ordinary frames become necessary. Its visitor can yield individual words in one use and create the already defined `SuspendedFrame` records in the other. The top-only check at a routine return does not require the walk.

```text
for every pending segment, from outermost to current
    for every occupied record, from its root to its top
        validate the member, point and preceding return relation
        visit the live closure or code pool for this record
        visit each required argument
        visit each active lexical word from the point map
        if the record has an active child
            visit packets below the pending call's destination
        otherwise
            visit every current packet, including unconsumed inputs
        for each visited packet
            check its count and visit exactly that many payload words
visit any result that has completed but is still being transferred
```

An active child can be the next record in the same segment **or** the root of the next segment. In both cases the parent has already consumed the callee and arguments. The child owns its argument copies. Ignoring the second case either loses a live value or retains dead operands. Preserve the closure or pool for every live activation so an edit followed by collection cannot retire the code behind a suspended return.

The tag on a live word tells the heap how to interpret it. Offsets, frame numbers, masks, counts, PCs and continuation identifiers have no Lisp identity. Neither stale packet tails nor unoccupied records are roots. Include temporarily held results when a later allocation might otherwise make them unreachable. Native and portable scanners share this definition of the live set.

### 5.2 Materialize at an observation

`Machine.adopt` has an important two-stage structure. It first creates all required ordinary activation objects, sets argument and lexical maps and connects the frames to the machine. Only after the frames are rooted does it allocate observable block identities and rebuild control records. Retain that order across all outstanding segments. A callback cannot see a partly reconstructed chain.

For a caller waiting on another segment, the program counter in the ordinary activation points just past the call and the waiting operand prefix is present. A final activation requesting an unperformed effect still points at that effect with the inputs intact. The machine advances its PC in the same way it currently does before `step`. For a completed effect, the continuation must distinguish a returned packet from a pending call. Install the returned packet and continue past the operation. For a failed effect, restore the original operands and precise control state and enter the existing fault path. Preserve the first cause, source span and actual exception payload.

```text
selected stop
    |
    +-- guard declined ------> publish operands --------> ordinary step
    |
    +-- call completed ------> deliver packet ----------> packed return
    |                            |
    |                            +-- no longer admissible --> machine continuation
    |
    +-- fault ---------------> publish original site ---> existing dispatcher
    |
    +-- debugger / transfer -> publish all live frames -> ordinary control
```

After a collection, re-establish any facts the operation could invalidate. In particular, attached providers can run during collection and prepared reads may depend on heap state. A conservative initial rule is to complete a successful allocating call through the machine after an actual collection, while keeping ordinary no-collection success compact. This rule costs occasional frame expansion but avoids relying on a stale projection. The return packet must stay rooted during that conversion. A later refinement can refresh every needed guard when the measured cost justifies the work.

The heap reservation for delivering a storage condition belongs to the outer drive. A compact call does not begin another reservation. If a storage fault occurs, make the suspended callers visible before invoking the condition handler. Ensure that the ordinary debugger, a restart, a nonlocal exit and an `unwind-protect` cleanup see the correct frames and execute effects once. A raw return code cannot encode the dynamic destinations held by this application. Reuse the existing dispatch and unwind procedures.

### 5.3 Boundaries to challenge in review

- **Reentry.** Stop inside a compiled peer. From the debugger, call the same function, force collection and use the returned value to invoke a restart. The old stack storage may be reused only after all readers have released it.
- **Lifetime.** Replace a symbol function while an old closure is still retained elsewhere. The old closure and a newly compiled caller can have the same printed names and local indexes. The old target must never be used as a pointer to an unrooted program.
- **Effects.** Arrange for a helper to produce a visible write before a later condition or nonlocal exit. The ordinary result, cleanup count and debugger locals independently check the continuation placement.
- **Pressure.** Exhaust the local stack budget and exercise a repeated call through an already borrowed window. The pending call remains executable exactly once through the ordinary path. Exercise an allocation both below capacity and at a collection or reservation boundary.

## 6. Author-facing API

Keep the existing [`Native` builder](../../../../../../apps/common-lisp/src/world/native.ts) and [`EntryPlan` and `InstallPlan`](../../../../../../apps/common-lisp/src/world/backend.ts). The following examples use the current public sources through the workspace's `ctk-source` condition. They illustrate configuration and inspection. The continuation protocol above is proposed internal behavior. The native linker import requires the supported Node host.

### 6.1 A minimal caller

```ts
import { Session, native } from '@go-go-golems/ctk-common-lisp'
import { nativeWindow } from '@go-go-golems/ctk-run/window'

const page = 65536 / BigInt64Array.BYTES_PER_ELEMENT
const s = new Session()
try {
  s.use(native(nativeWindow).stack(page))
    .evaluate('(defun f (n) (if (zerop n) 0 (+ n (f (1- n)))))')
  s.use()
  const answer = s.evaluate('(f 2)')
  const evidence = s.describe().native
} finally {
  s.close()
}
```

The word count matches one 64 KiB WebAssembly memory page and the historical stack campaign. It is an experimental input, not a new global default. Calling `s.use()` here restores the ordinary evaluator for the driver form. The installed definition remains compiled. Compare native counter deltas around the call so that the initializer does not become part of the observed result.

### 6.2 Compose one policy

```ts
import { Native, onInstall } from '@go-go-golems/ctk-common-lisp'
import { mid } from '@go-go-golems/ctk-mid'

const recursive = (backend: Native) =>
  backend.stack(page)
    .specialize(site => site.kind !== 'kernel')
    .doc(({ params }) => ({
      summary: 'Use ' + params.plan + ' with a ' + params.stack + '-word stack.'
    }))

const backend = recursive(native(nativeWindow).plan(mid.standard))
const deploy = onInstall(backend)
  .when(unit => unit.file.startsWith('/event-report/'))
  .groupBy(unit => unit.file)
```

The ordinary function `recursive` is a local fragment over an existing component. It runs while configuring the backend. The specialization predicate runs while selecting legal sites. The installation selector chooses a unit and the group key chooses its linkage group at installation. Grouping and the compact calling convention determine different things. A caller in one group can still require a safe transfer to another. The runtime must test actual live definitions even if compilation saw the same two source files.

### 6.3 Inspect without running

```ts
const options = backend.help()
const policy = deploy.describe()
const steps = mid.standard.steps().describe()
```

Requesting help runs the documentation function, if present. Describing an installation policy does not choose a unit, link code, execute Lisp or evaluate a stage. If a compiler graph `g` already exists, `g.stages().describe()` and `g.runs('verified')` expose its declarations and demand history. Calling `g.get('verified')` requests compilation work. Keep that distinction visible in the new documentation. Registering `Native.observe` for an execution census would suppress stack planning. Use the session's detached counters for that measurement.

No new global toolkit API is justified by this change. Scheme and Elixir share the ability to lower programs and analyze live words, but neither uses this combination of dynamic symbol identity, packet semantics and debugger state. The existing graph, Mid labels, bounded windows and metadata providers are sufficient shared primitives. The first user-visible addition should be documentation and passive evidence for the existing opt-in stack policy.

## 7. Implementation sequence and qualification

### 7.1 Build one path for each job

| Step | Code to change | Review question |
|---|---|---|
| 1 | [`native-stack.ts`](../../../../../../apps/common-lisp/src/world/native-stack.ts), [`native-stack-mid.ts`](../../../../../../apps/common-lisp/src/world/native-stack-mid.ts) | Can local and externally completed calls select the same verified destination without resetting the frame array? |
| 2 | [`native.ts`](../../../../../../apps/common-lisp/src/world/native.ts), [`backend.ts`](../../../../../../apps/common-lisp/src/world/backend.ts), [`machine.ts`](../../../../../../apps/common-lisp/src/world/machine.ts) | Can one synchronous dispatcher keep a successful primitive compact and expose state before a non-admitted operation? |
| 3 | [`primitives.ts`](../../../../../../apps/common-lisp/src/world/primitives.ts), [`heap.ts`](../../../../../../apps/common-lisp/src/world/heap.ts), [`machine.ts`](../../../../../../apps/common-lisp/src/world/machine.ts) | Does the runtime reuse the exact checked primitive and protect live inputs, outputs and code owners throughout an actual collection? |
| 4 | [`native.ts`](../../../../../../apps/common-lisp/src/world/native.ts), [`native-stack.ts`](../../../../../../apps/common-lisp/src/world/native-stack.ts) | Can two independent links finish a call while sharing neither generated bodies nor local indexes? |
| 5 | [`native-stack.test.ts`](../../../../../../apps/common-lisp/test/native-stack.test.ts), [application README](../../../../../../apps/common-lisp/README.md), ticket scripts | Does every new counter have an observable meaning, including zero? Do limitations appear beside the caller examples? |

In the first change, keep the current ordinary decoder as the only expansion path. Split its checked point traversal from construction only where actual root enumeration needs it. Introduce the top-level dispatcher directly at the synchronous host boundary. Implement the authoritative service admission and registration once. Keep current state in the bound executable and machine, with no retained native pointer or loader-specific trampoline.

For separately linked peers use per-executable entry capabilities and the existing generation and identity facts. Explicitly test code linked into a group as well as code linked independently. A newly restored image can have different handles and ordinals. Build the runtime capability from the new installation and derive executable cache identities from the lowered program and the target. A serialized lookup must never hold a reference to a function from a previous process.

### 7.2 Prove execution as well as results

Use the [feature-test playbook](../../../../../../tools/gate/docs/playbook-feature-tests.md). Keep each property at the cheapest level capable of observing it. A semantic answer alone can pass on the VM fallback.

| Property | Smallest useful experiment | Evidence to inspect |
|---|---|---|
| Packet destination and continuation | Reuse the existing stack fixture with a saved operand and zero, one and multiple results. | Compare the complete returned packet, caller PC, publication count and exact ordinary answer. |
| Independently linked peers | Install the two example definitions separately. Exercise a matched call, replacement, traced alias and a pending unit. | Confirm distinct installations and actual compact transfers. Show a guard decline when identity changes. |
| Calls through closure values | Construct the two offset readers in section 2.1 and exercise a mutable captured variable, a nested lexical scope and two closure instances sharing an index. | Verify complete packets, actual dynamic transfers, distinct captures, exact locals after scope exit and ordinary fallback before an unproved effect. |
| Bounds and ownership | Use the admitted capacity from the specialization callback. Exercise the last fitting depth, the next one and a peer cycle. | Confirm no overwritten record and normal completion under resource fallback. |
| Collection safety | Force a collection with a live pair reachable only from a suspended caller. Include a child result wider than the parent destination and a temporary result at collection. | Verify identities both before and after heap verification. Check buried inputs and omitted stale tails. |
| Error and cleanup | Exercise the [existing debugger and restart path](../../../../../../apps/common-lisp/test/native-stack.test.ts), a primitive type fault, storage pressure and a nonlocal escape. | Confirm the original datum, ordering of effects, visible locals and one cleanup. |
| Engine agreement | Run the affected Common Lisp suites in both toolkit check modes, including the current WebAssembly test adapter and native on uu and bling. | Save the Gate receipt, architecture and exercised counters. Compare behavior rather than generated bytes. |
| Application use | Reuse the measured profile and restored service from PERF-07 and PERF-08. | Report admitted calls, ineligible shapes, transitions and the fraction of work that still needs the VM. |

Keep the earlier control measurements reproducible. The previous [boundary reader](../../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/24-boundary.py) correctly expects the old number of published frames. Preserve it for its own evidence. Reuse the workload generator, answer checks, process controls and rotations, then replace the experiment-specific path assertions for this ticket. A new comparison must not require the old number of machine frames when the explicit purpose of the change is to remove them.

### 7.3 Compare the results

The following offline command reads only the stored Gate records and prints the pre-change table.

```sh
ticket=ttmp/2026/12/16/CTK-CL-PERF-10--shared-native-calls-and-precise-common-lisp-suspension
python3 -B "$ticket/scripts/01-depth.py"
```

For new work start with the [Gate working loop](../../../../../../tools/gate/docs/user-guide.md). The branch starts at `23216db`. With the repository's Gate route configured, use the ordinary development commands below. Each test request goes through Gate. Add any new measured driver under the ticket's `scripts/` directory and a numbered workload in `gate/`, listing every input. Link that file only in the corresponding worktree.

```sh
npm run -s gate -- plan test --base 23216db
npm run -s gate -- test --base 23216db
npm run -s gate -- checkpoint --base 23216db --no-supersede
```

For timings, run the linked study through `tools/bench/uu.sh` under a fresh label. Follow the [uu measurement protocol](../../../../../../tools/uu/README.md). Request a paired comparison of VM, ordinary native, compact stack and SBCL with the same arithmetic answers. Compare the first read with the constant, the second read with the first, and allocation with the second read. Include a peer whose callee is separately linked, a service that must expose the chain and an application case selected from measured work. Evaluate time through launch, preparation, first answer, repeated answer and shutdown separately.

For each order record wall and CPU time, allocation bytes, complete collection intervals, peak resident memory, code size and link counts. Separate generated invocations from occurrences of an actual primitive, peer entry or fallback. Confirm that the reported work reaches the proposed path before attributing a timing difference to it. Account for extra generated code even if steady-state execution improves. Report reversals individually. Keep timing separate from semantic gates.

The decisive question for the controlled workload is whether the first-read cost still grows with the number of waiting callers. For a single successful compact host service and no interruption, expect an initial invocation and one continuation invocation regardless of depth. A separately compiled peer has its own entry and completion. When an allocation causes actual collection, root enumeration and possibly expansion legitimately depend on live depth. The [modeled counts](../sources/01-depth.tsv) are predictions for the no-collection case. They do not predict a speedup or a policy for a whole application.

## Later

- Extend compact binding to optional arguments and keyword defaults if application measurements justify the additional entry and allocation rules.
- Extend nonlocal control in generated code only with a precise representation of dynamic destinations and cleanup ownership.
- Share a continuation component with another language when a second emitter needs the same return and lifetime semantics.
- Consider direct native-to-native linking if the measured remaining cost lies in the checked window transfer and a reusable verified linking design is available.
