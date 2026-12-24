---
Title: Moving compiled processes between machines with Courier
Ticket: CTK-OS-003
Status: active
Topics:
    - frontend
    - backend
    - testing
DocType: reference
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/12/19/CTK-OS-003--courier-as-an-optional-mid-extension/scripts/01-transfer.ts
      Note: Two-host experiment
    - Path: repo://ttmp/2026/12/19/CTK-OS-003--courier-as-an-optional-mid-extension/sources/01-uu.txt
      Note: Source checkpoint
    - Path: repo://ttmp/2026/12/19/CTK-OS-003--courier-as-an-optional-mid-extension/sources/02-bling.txt
      Note: Receiving worker receipts
    - Path: repo://ttmp/2026/12/19/CTK-OS-003--courier-as-an-optional-mid-extension/sources/03-orders.txt
      Note: Build order, frame counts and size study
ExternalSources: []
Summary: The compiled state, memory boundaries and durable decisions behind a native x86-64 to AArch64 transfer.
LastUpdated: 2026-12-19T18:43:58.115474419-05:00
WhatFor: Reproduce and understand the CTK-OS-003 implementation.
WhenToUse: When reviewing the compiler, home, recovery tests or measurements.
---

# Moving compiled processes between machines with Courier
A compiled program has read the first 32 bytes of a file. It has counted one newline. It calls the operating system to print a dot. The operating system commits the dot, the program stops on an x86-64 machine, and an AArch64 machine takes over. Which instruction should execute next? Where is the integer that counts lines? Should the new machine print a dot?

Courier answers these questions at two different levels. The **continuation** describes the computation that remains and the values it needs. The **home** is the operating system component that decides which worker may run a process and records what its requests have already done. At the move in this example, the continuation still awaits a reply to the print request. The home already has that reply. Delivering it allows the loop to request the next file block.

> [!summary]
> - The optional continuation compiler generates ordinary Mid functions that resume at particular calls. A backend compiles these functions for the destination processor.
> - A stopped process carries typed values, mutable globals, changed memory and a pending request. Our native transfer carried 238 bytes of process state in addition to the code and home records.
> - The home records one decision per effect. In the second transfer an AArch64 worker died after a read committed. A replacement finished with exactly 27 recorded requests and the same 16 output bytes.

This report follows the implementation on `ctk-os-003/modular-courier` in `/home/manuel/code/wesen/go-go-golems/compiler-toolkit`. The implementation revision is `1c3002d`. The baseline is the earlier Courier prototype at `c22d462`. Paths below are relative to the repository at the implementation revision. The experiments and their receipts live in `ttmp/2026/12/19/CTK-OS-003--courier-as-an-optional-mid-extension`.

## 1. A process can be waiting for an operation that has already happened

A process is a particular execution of a program. Two executions may use the same code, reach the same instruction and have the same values in memory. One of them may have permission to perform an operation while the other does not. To see why, begin with the actual program we transferred.

The word count example in `os/courier/examples/wc.wat` is written in WebAssembly text. It opens a file, reads successive blocks and counts newlines and bytes. In the pseudocode below each call beginning with `os.` is a request to the home. The file name occupies the first 17 bytes of guest memory. Each read writes its result at address 256.

```text
h = os.open(0, 17)
lines = 0
bytes = 0
loop:
    n = os.read(h, 256, 32)
    if n <= 0: break
    bytes += n
    for i in 0 .. n-1:
        lines += memory[256 + i] == 10
    os.putc(46)
os.close(h)
print_decimal_counts(lines, bytes)
```

The guest is the program being run. A worker is the host process that executes it. Courier suspends the guest on entry to each request, while its arguments are still known and before the guest receives its result. This choice gives us a precise meaning for a saved request number. An image numbered 3 needs the answer to request 3, even when that answer is the empty tuple.

The following table reconstructs the first three decisions from the source machine's records. Columns describe the state immediately after the home commits. The guest may still be waiting.

| Request | Arguments | Recorded answer | New state at the home |
|---|---|---|---|
| 1, open | Address 0, length 17 and the name bytes | Handle 3 | Read permission for one file at offset 0 |
| 2, read | Handle 3, address 256, length 32 | Count 32 and 32 bytes | Offset 32 |
| 3, putc | Integer 46 | No return values | One dot in the console |

After receiving the answer to request 2 the guest has the first block in its memory. It computes its two counts and asks for the dot. The home records the dot and recommends a move. The worker freezes the guest before delivering the empty answer. This is how a checkpoint and a durable output can refer to apparently different moments of the same execution.

A naive destination could issue the call again and append a second dot. It could also skip the call because the output looks complete. Skipping fails for a read whose returned bytes have not yet entered memory. Courier uses one rule for both. The destination presents the pending request, the home finds the earlier decision and the worker delivers the recorded reply. A new effect is possible only at the next uncommitted number.

## 2. What the compiler has to remember

Before looking at the file program's machine-independent state, consider a smaller program in which all the values fit on a page. The `sum` builder in `os/courier/examples/programs.ts` constructs it directly in Mid, the intermediate representation shared by the compilers in this repository. Mid describes functions in terms of operations, typed values, basic blocks and transfers of control.

```text
outer(n):
    m = n + 1
    answer = inner(n)
    return m * answer

inner(n):
    total = 0
    for i from 0 to n exclusive:
        total += i
        if i % 4 == 1:
            os.suspend()
    return total
```

A **site** identifies a call in the code. A **frame** describes one invocation waiting at that site. A single site can produce many frames, including multiple frames present at once during recursion. The value needed by a frame depends on the uses that are reachable after the call returns.

For `outer(10)` the three suspensions occur after adding 1, 5 and 9. Include the first term in the partial sum when calculating the table. For instance, the middle row has added 0 through 5, yielding 15. The loop has yet to increment its index.

| Waiting request | Parent keeps | Child limit | Child index | Child total |
|---|---:|---:|---:|---:|
| 1 | 11 | 10 | 1 | 1 |
| 2 | 11 | 10 | 5 | 15 |
| 3 | 11 | 10 | 9 | 45 |

At the second suspension there is no value of `answer` to save. The inner invocation has not returned. The outer frame keeps the multiplier and specifies the type of the missing result. When the child eventually supplies 45, the parent computes 11 times 45, yielding 495.

```text
oldest    outer#0     keeps [11]           needs one i32
             |
             +-- inner#0    keeps [10, 5, 15]   needs ()
                       |
youngest               +-- os.suspend()
```

*Figure 1. The two saved invocations at request 2.* The empty tuple resumes the child. The integer 45 later resumes its caller. At the middle stop only the inner frame has to be written again because the outer frame is already held by the driver.

Change the last line of `outer` to `return m * answer + n`. Now the original input has a use after the call. The actual variant is `sum({ late: true })`. It retains one more integer in the outer frame and returns 505. The new use is a useful test because the request and the entire inner loop stay exactly the same. A hand-maintained list of saved locals could miss the change.

### Live values at a call

A value defined before a call is **live across the call** if a computation reached after the call can use that definition. In single static assignment form, usually abbreviated SSA, every value has one definition. A loop represents the values arriving on different edges using parameters of a block. These parameters make the current loop index as much a value as the result of an addition.

The planner delegates this calculation to the toolkit. In `packages/continuations/src/plan.ts` the analysis collects the calls of a particular function and asks for liveness at those calls.

```ts
const across = tk.std.liveness(f, { coverage: 'all' }).across(new Set(calls));
const keep = across.get(call)!
  .filter(v => !remade(v))
  .sort((a, b) => order.get(a)! - order.get(b)!);
```

`remade` comes from `packages/mid/src/opt/continue.ts`. A numeric constant can be emitted again in the resumed function. The old result of a memory load generally cannot be recovered by issuing another load because an intervening store may have changed the bytes. The conservative rule here is small and inspectable. Remake constants and keep the other live definitions. Sorting by original definition order gives the entry parameters and saved fields one shared order.

The algorithm has to identify which calls may stop before asking about their fields. Direct imports are the initial set of requests. An ordinary function may suspend if it calls a request or a function already known to suspend. There may be cycles. Iterate until no function is added.

```text
stopping = {}
repeat:
    previous = size(stopping)
    for each defined function f:
        if any call in f may reach an import or a member of stopping:
            add f to stopping
until size(stopping) == previous
```

A typed indirect call can reach several functions. The planner considers address-taken functions with matching signatures. A tail call transfers control with no return to the current function. The planner follows it when calculating the possible children of a waiting frame, but the transfer itself contributes no waiting frame. These relationships matter again when a destination validates the order of the calls it has received.

## 3. Where this belongs in a compiler toolkit

An ordinary compiler already knows how to translate the addition, comparison, loop and call in the example. The additional information is the set of possible suspensions and the state needed to restart at each one. That information concerns the whole module. A transformation that sees one local operation cannot determine on its own which other functions may eventually call a request.

The package `@go-go-golems/ctk-continuations` supplies the analysis and a whole-program transformation. It is a private workspace. The ordinary Mid workspace has no dependency on it. A client selects it by importing it and using the resulting plan in a compilation graph. Loading an extension here means ordinary module composition. There is no process-wide registry, shared table of active guests or plugin-discovery service.

```mermaid
flowchart TD
    F["Frontend or Mid builder"] --> P["MidProgram"]
    P --> B["Ordinary backend"]
    P --> S["planStops"]
    S --> M["Manifest and help"]
    S --> L["lower on an owned copy"]
    L --> R["Mid with start and resume functions"]
    R --> X["Native backend"]
    R --> W["WebAssembly backend"]
    X --> D["Process driver"]
    W --> D
    D <--> H["Home and durable decisions"]
```

*Figure 2. The two compilations share the input language.* The nodes above the process driver deal with static program structure. Worker identity and file handles enter below it. A compiler can stop after the manifest to inspect a program without instantiating it.

### A small caller and a composed caller

Given a linked standard Mid program, the smallest caller is `const guest = planStops(program).lower()`. A frontend author will often want the plan separately. Here is the composition for a program whose only service is `os.suspend`.

```ts
import { tk } from '@go-go-golems/compiler-toolkit';
import { planStops } from '@go-go-golems/ctk-continuations';

const build = tk.graph('sum')
  .node('source', () => program)
  .node('plan', ['source'], p => planStops(p, {
    requests: [{ module: 'os', name: 'suspend', params: [], results: [] }],
  }))
  .node('guest', ['plan'], p => p.lower());

const stages = build.stages().describe();
const plan = build.get('plan');
const fields = plan.describe().sites;
const explanation = plan.help();
const guest = build.get('guest');
```

The first description runs no graph callbacks. Requesting the plan triggers its prerequisites. A plan description is detached data, so an inspector can sort or discard fields in its own copy. Only the last line requests the guest. The graph test in `packages/continuations/test/plan.test.ts` increments counters in the callbacks to verify those distinctions.

A service declaration describes which module and function a guest may import and the parameter and result types of that function. The declaration contains no handler. A different client may supply a different vocabulary. Courier supplies the signatures in `os/courier/src/services.ts` when accepting a program and when the worker compiles it. The compiler records the request's index as well as the human-readable operation name.

### Who owns the mutable module

Lowering introduces globals and exports, changes memory limits, rewrites blocks and removes imports. Copying only the graph would leave two compilations sharing the descriptor of the module. That can produce plausible instructions for a module whose exports now name the wrong functions.

`StopPlan` captures a versioned snapshot named `ctk-continuations/1`. It contains the result of `writeMid(module, ir)` together with the program's features and profile. The planner reads its own copy for analysis. Every lowering reads a fresh copy and computes the site references for that copy. A reference to an instruction belongs to the particular graph that contains it. A serialized site label can be compared between builds.

Courier supplies a content digest through the package's `identify` callback. Without that callback the snapshot text itself identifies a plan. This keeps host APIs in the client. The package type-checks without Node types. It also means that identity describes a specific serialized program. Semantically equivalent rewrites need not have the same identity.

The simplest alternative would be to keep the whole transformation inside Courier. That would work for a single kernel. It would couple the next client that wants to inspect a suspended computation to the OS workspace and its host dependencies. At the other extreme, a second full instruction language would need to duplicate Mid's arithmetic, control-flow and memory semantics. The manifest records the extra facts, and the existing backends continue to consume ordinary Mid.

## 4. Generating code that can return in the middle of a call

The compiler has a problem that the operating system alone cannot solve. When `inner` stops, part of `outer` may be in registers. The two targets choose different registers, calling conventions and instructions. The compiler knows which logical values the program still needs before the backend assigns physical locations. Courier exploits this by generating the operations that save those values while their definitions are still explicit.

The result is cooperative suspension. An import designated as a request is a legal stopping point. This construction does not capture a machine at an arbitrary instruction. A computation that never reaches a request can run indefinitely. That difference determines which OS designs can use this compiler unchanged.

### From a waiting call to a function

Take the call of `inner` in `outer`. The compiler splits the caller's basic block immediately after the call. A basic block is a sequence of operations with an entry and a terminating transfer of control. The new block takes the call's results as parameters. All later uses of the results are rewritten to use those parameters. For a multi-result operation the projections of the individual results get corresponding replacements.

The transformed control flow below omits the conversions between floating values and their integer bit patterns.

```text
outer(n):
    m = n + 1
    r = inner(n)
    if parked != 0:
        append_frame(outer_site, m)
        return 0
    goto after(r)

after(answer):
    return m * answer

resume_outer(m, answer):
    return m * answer
```

If the child returns an ordinary result, the caller follows the usual edge into `after`. If the child has suspended, the caller appends its own frame and returns a placeholder of the required type. That placeholder cannot participate in the multiplication because the caller takes the other branch. After the original stack is gone, the driver can call the generated resume function with the saved multiplier and a real answer.

At the request itself there is no child call to execute. The generated code saves the site number, outgoing arguments and live fields. It sets a private mutable global, `parked`, to the number of bytes written. Each caller that observes a nonzero value appends its frame and increments the byte count. When the entry wrapper finally returns, all the native calls involved in the stop have returned as well.

The compiler creates three kinds of callable entry point in `packages/continuations/src/lower.ts`.

| Entry | Input | Output or effect |
|---|---|---|
| `start:<export>` | Original arguments represented as words | Saved byte count followed by ordinary result words |
| `resume:<site>` | Saved fields followed by the missing result words | Same convention, for the resumed function's result type |
| `globals.get`, `globals.set` and `memory.set` | The state being extracted or installed | Access to the original mutable state when present |

For each start or resume the wrapper clears `parked`. A zero status says the ordinary results are available. A positive status says how much of the private frame area the driver should read. Integer and floating values travel as `i32` or `i64` words. The float conversions use bit reinterpretation. This keeps an IEEE negative zero distinct from a positive zero and avoids representing every 64-bit word as a JavaScript number.

### Why copying a loop requires SSA repair

In the sum program the region reachable after `os.suspend` contains the increment, the loop condition and another visit to the addition that computed the saved total. At the first entry to this region the total comes from a resume parameter. On a later iteration it comes from the newly executed addition. Both definitions are present in the copied function.

A transformation that replaced every use by the resume parameter would keep using 15 even as later terms were added. Replacing every use by the copied addition would require that addition to have executed before the first increment. Both translations are wrong.

The shared Mid helper `continueAt(module, ir, block, keep, name)` copies the reachable region. It records the initial parameter and the copied definitions associated with each original value. Mid's `repairUses` in `packages/mid/src/ssa.ts` reconstructs the uses so that an execution observes the definition reaching it on that path. In a loop this can require a block parameter whose incoming value differs on the entry and back edges.

```mermaid
flowchart LR
    A["Resume with total 15 and i 5"] --> I["Increment i"]
    I --> H["Loop head with incoming i and total"]
    H -->|i below n| B["Add i to total"]
    B -->|continue| I
    B -->|request| S["Return a fresh inner frame"]
    H -->|finished| R["Return total to the driver"]
```

*Figure 3. Two ways to reach the increment.* Entry uses the values saved at the preceding suspension. Continued execution uses the definitions computed in the copied loop. The next suspension ends the current invocation of this generated function.

After building the continuations the compiler removes blocks unreachable from the original entries, emits the wrappers, removes unused imports and verifies SSA and Mid. It runs the selected Mid optimization plan, removes dead functions and verifies again. The generated functions are subject to the usual backend compilation. No backend has to reconstruct a saved x86 return address on AArch64.

## 5. Two different bounds on the same physical memory

For a one-page wasm32 guest, addresses 0 through 65,535 are valid individual bytes. Suppose the runtime extends the physical memory with another 16 pages to hold frames. A load at 65,536 can now succeed according to the engine. It should trap according to the program. The prototype review observed exactly this discrepancy.

The original extent is a semantic property of the guest. The enlarged allocation is a property of the implementation. Fixing the number that `memory.size` returns is necessary, but that instruction is independent of the address checks performed by loads and stores.

```text
byte       0                       65,536                 1,114,112
           | original linear memory  | transient frames      |
guest      [-------------------------)
physical   [-------------------------------------------------)
```

*Figure 4. One page of guest memory plus the configured 16-page frame area.* A one-byte access at 65,536 touches the first byte of the private area. A range of length zero beginning at 65,536 touches no bytes and is valid.

### Normalize the size before computing liveness

Consider this function in WebAssembly text, with a request import called `$wait`.

```wat
(func (export "size") (result i32)
  memory.size
  call $wait)
```

The value of `memory.size` stays on the operand stack across the call. After translating to Mid it has a definition and a use. If liveness records the definition and a subsequent pass erases it in favor of a constant, the saved-field list holds an obsolete instruction reference.

The planner now replaces each `memory.size` in its private copy by the original page count before computing live fields. The field disappears for a principled reason. It is now a constant that the continuation can reconstruct. A one-page instance returns 1 even though the generated program has access to more pages. This optimization depends on refusing memory growth in the supported subset.

### Check the complete range before the operation

The optional `fixedBounds(length)` pass lives beside `boundsChecks` in `packages/mid/src/legalize.ts`. The existing pass emits checks against the engine's memory. The new one accepts a specific logical limit. It reuses Mid's `accessWidth` for scalar and SIMD operations. Other transformations that append private storage can apply the same pass before they insert their own accesses.

For an ordinary access with address `a`, static offset `o` and byte width `w`, validity requires

$$
\operatorname{u32}(a) + \operatorname{u32}(o) + w \le L
$$

where $L$ is the original length in bytes. The implementation uses zero extension and 64-bit addition. The sum of two unsigned 32-bit quantities and a scalar or vector width fits comfortably in a 64-bit integer. Computing the sum in 32 bits would let an address of `-1` and an offset of 1 wrap to 0.

For a bulk operation the length is itself a guest value. Zero-extend it before adding it to the base. A copy has two ranges. Both must fit before any write takes place.

```text
too_far(base, count) = unsigned64(base) + unsigned64(count) > limit

if too_far(dst, count) or too_far(src, count):
    trap
memory.copy(dst, src, count)
```

The implementation splits a block immediately before each original access. One successor traps and the other begins with the access. Installing the guards first matters because the generated stores must write into the private region. The module's initial data is also applied to an array of the original size before expanding the memory. On the host side `Process.checkRange` uses the same original extent. The worker preflights the destination of a file read before it asks the home to advance the cursor.

| Operation on a one-page guest | Last byte or empty position | Required observation |
|---|---:|---|
| Four-byte store at 65,532 | 65,535 | Succeeds |
| Four-byte store at 65,533 | 65,536 | Traps |
| One-byte load at 65,535 with offset 1 | 65,536 | Traps |
| Copy zero bytes from and to 65,536 | 65,536, empty | Succeeds |
| Copy zero bytes to 65,537 | 65,537, empty | Traps |
| Fill from 0 with length `-1` interpreted unsigned | 4,294,967,294 | Traps |

The tests in `os/courier/test/extent.test.ts` run these cases after a suspension and a move. The Mid test checks the shape of the transformation separately. Four original accesses produce four trap blocks and five comparisons because the copy needs two. This checks the intended construction. Executing the cases on the engines checks its consequences.

### Bound the accumulated chain

A transient frame consists of one eight-byte lane for its site number, one lane per request argument and one per saved field. The lane width accommodates the widest supported scalar. The example's outer frame takes 16 bytes, the inner takes 32. A complete first unwind therefore writes 48 bytes before encoding.

The inherited scratch configuration is 16 pages or 1,048,576 bytes. If all frames kept two values and had no request arguments, each would cost 24 bytes and at most 43,690 would fit. Real capacities depend on the sites. The host's native call stack can run out independently.

The driver may already hold waiting callers from an earlier suspension. Checking only the most recent unwind leaves the sum of all retained frames unconstrained. Courier therefore increments a retained-byte counter on collection, decrements it when removing a frame, reconstructs it on thaw and checks the same limit while decoding and encoding. The existing 64 MiB limit on the serialized image is separate. It includes changed memory and the textual representation of the values. Neither limit follows from the semantics of continuations. Both are explicit resource choices of this implementation.

## 6. Reading the 238 bytes from the source machine

The following JSON is the image captured by native x86-64 code on `uu`. It has been reindented. The original single-line encoding occupies 238 bytes. The base64 string is the first file block. You can recover the original bytes from the compressed decision records in `sources/01-uu.txt`.

```json
{
  "format": "courier/1",
  "program": "9883b4f16831ed3a9dcb0ba59119d2f3ee96f866b2e1c1c5bf5dbbfa8e9a1bee",
  "entry": "_start",
  "n": 3,
  "args": [46],
  "frames": [["f5#8", 3, 32, 1]],
  "globals": [],
  "memory": [[256, "am9iIDAxIGRvbmUgb24gYWxwaGEKam9iIDAyIGRvbmU="]]
}
```

Start by reading the small integers. The `3` at the top level gives the request number. The `3` inside the frame is the file handle. Their equality is accidental. Opening another file or inserting another request would separate them. The remaining frame values describe 32 bytes counted so far and one newline. The character to print is the pending argument 46. The operation to which it belongs can be looked up at the site `f5#8` in this program's manifest.

The memory entry means that bytes beginning at 256 differ from a fresh instance. The original data segment that installed the file name at offset zero is still part of the program. A new instance will contain it automatically. `changedMemory` compares the memory with the initial image in eight-byte units and combines adjacent changed units into runs. This is a complete difference against the initial program. Reconstructing it does not require earlier checkpoints.

The compact result has a cost. Determining the differences requires scanning the guest memory and producing the changed runs. A 238-byte result says very little about how long that scan takes for a larger guest. The program text in the source record alone has 8,802 characters. A complete transfer can also require that text, the home decisions and a packet envelope.

### Validation and provenance answer different questions

The destination uses the program identity to obtain the corresponding code. It independently lowers that code and checks the image against its manifest. `decode` in `os/courier/src/image.ts` verifies the entry, request number, field widths, global types, allowed nesting and the innermost request. Integer words representing 64 bits travel as decimal strings. The decoder also checks the memory runs and requires that re-encoding the decoded state produces the canonical bytes.

The nesting check starts with the functions reachable from the selected entry through allowed tail transfers. Each outer site restricts the functions that may supply its immediate child. Only the innermost frame may be waiting for a service. A frame with the right number of integers can still be impossible at that depth. Using a map of site names makes the lookup independent of the position of the site in the manifest.

Consider changing the last integer in `["f5#8",3,32,1]` to 2. Two fits in an i32, and every function and type can still match. A reader of the bytes alone cannot establish whether the worker actually counted two newlines. This is why the home retains the specific image it accepted and gives a detached copy of it to the admitted worker. The transfer experiment separately compares the image digest at each end. Neither validation nor digest comparison establishes the honesty of a worker that fabricates the original checkpoint. The worker and home are trusted participants in this prototype.

### The driver across a stop

The generated code writes innermost frames first as calls return. The driver keeps the full chain outermost first. On collection it reads the new portion, reverses its order and appends it to the existing callers. On reply it removes the last frame and invokes the corresponding entry. If that entry finishes normally, its results supply the missing values for the preceding frame.

```text
resume(reply):
    frame = remove_innermost()
    words = reply
    repeat:
        status, words = enter(frame.site, frame.fields, words)
        if status > 0:
            collect_new_frames(status)
            return waiting
        if no caller remains:
            return finished(words)
        frame = remove_innermost()
```

`Process.image()` copies the state while the request is outstanding. `Process.freeze()` obtains the image and closes this engine. `Process.thaw(guest, open, bytes)` validates the bytes, opens a fresh engine, installs the memory differences and globals and reconstructs the pending request. It waits for a reply before running more guest code.

These methods concern one driver object. Calling `freeze` makes that object unusable. A copy of the bytes can still be passed to `thaw` any number of times. Offline debugging depends on precisely that property. The choice of who may submit a live effect has to be made somewhere else.

## 7. Giving one worker the right to act

The home has a record for each process in its database. For the lifetime of a database a process name identifies one incarnation. The home generates an incarnation identifier at spawn. A new database can use the same human-readable name and still identify a new execution. The home also assigns an identity to each worker pipe. A guest request contains neither a choice of node nor a choice of its worker identity.

Five identifiers appear in a trace. They distinguish events that can happen to have identical payloads.

| Identifier | What changes it | Example |
|---|---|---|
| Incarnation | Creating the process | The two experiments created two different executions of `wc` |
| Offer revision | Parking, recovery or redirecting a parked offer | The first move created revision 2 |
| Generation | Admitting a worker | Source 1, destination 2, replacement 3 |
| Worker lifetime | Attaching a new channel | A replacement on the same node has a new identity |
| Request number | Reaching the next request in the logical execution | Replaying request 3 keeps the number 3 |

The process record has three possible states. A parked process has a preferred destination and no running owner. A running process names the node, worker and current generation. A finished process has returned values or a trap. Its effects remain in the durable history.

```mermaid
stateDiagram-v2
    [*] --> Parked: spawn
    Parked --> Parked: redirect and increment revision
    Parked --> Running: admit one worker
    Running --> Running: record request or save checkpoint
    Running --> Parked: park or recover
    Running --> Done: finish
    Done --> [*]
```

*Figure 5. Only admission grants a generation.* Saving a checkpoint leaves the worker admitted. Parking relinquishes that admission. Recovery also retires it, even if there is no saved image yet.

### Discovery and admission

`Home.work(node)` is a read. It returns the process name, incarnation and current revision of an offer. Treating that read as permission would allow two workers to start from the same result. Instead, `Home.admit(owner, offer)` checks the offer against the current record and commits the owner change synchronously. A redirected offer acquires a new revision even if it later returns to its original node. This handles the case where a delayed acceptance names a destination that looks current again.

The same winning worker may retry the admission. The home retains the image supplied at admission separately from the latest saved image. A retry therefore describes the original start even after a save. The worker loop also remembers the last generation it started for each incarnation. Receiving the same grant twice cannot create a second local driver in that loop. The regression test counts actual calls to `open` as well as admission replies.

The protocol gives the home control over effects. If an operator incorrectly declares a live worker dead, that worker might still execute arithmetic on its own CPU. Each new request, save, park or finish checks the current authority. The old worker cannot commit a new change once its generation has been retired. Claiming total physical cessation of stale execution would require a separate mechanism for stopping or isolating a machine.

### The destination disappears before the park arrives

Assume the policy recommends beta after a request on alpha. Beta exits while alpha is still freezing the guest. At the instant the exit event is processed, alpha is the running owner. There is no job waiting for beta to repair. If the later park installs beta unconditionally, the process is stranded even though alpha is alive.

`Scheduler.destination` selects the preferred node if it remains live, otherwise a surviving node when one exists. The home consults that decision on park, spawn and recovery. On arrival or exit it revisits parked processes. If every node has gone, the checkpoint stays parked until an eligible node arrives. The demo CLI controls one worker channel per named node. The scheduler tracks its worker identity so a delayed exit from an earlier channel does not retire a replacement registered under the same name.

This rule leaves a meaningful difference between a recommendation and a grant. The recommendation is recorded with a request for retry. The eligible destination is determined at the time the home actually receives the park. In `test/recovery.test.ts` the harness removes beta after the home produces the recommendation and before returning that answer to alpha. The parked job is available on alpha and finishes in generation 2.

## 8. Committing the reply and its effect together

A file cursor is state in the operating system. Suppose a read at offset 32 returns 32 bytes and advances the cursor to 64. If a worker dies before receiving that answer, repeating the read against the current cursor would give the guest the block beginning at 64. The guest would skip 32 bytes. Recording only the new cursor loses the information needed to give the correct reply.

`perform` in `os/courier/src/services.ts` computes an answer without changing an external resource. The answer for a read includes its count, the bytes that should be placed in guest memory and the replacement handle with its new offset. The answer for a console operation includes the text to append. The home records the original operation, arguments, outgoing bytes, reply, changes and any placement advice in one `perform` event.

The previous prototype serialized a decision as a line and advanced a position by the count returned from a single file write. A short write could leave a partial line even after the caller received an acknowledgement. Discarding that line on restart removed an apparently successful effect. Retrying short writes would address that particular problem. We also needed a single commit boundary covering grants, checkpoint bytes, recorded replies and changes in resource state.

### The concrete database

The implementation in `os/courier/src/store.ts` uses Node's built-in `DatabaseSync`. A new home defaults to SQLite in memory. `Home.open(path, options)` uses a local file with write-ahead logging and full synchronization. The durable schema has one table.

```sql
CREATE TABLE IF NOT EXISTS decisions (
  seq INTEGER PRIMARY KEY,
  body TEXT NOT NULL
) STRICT
```

Each row is one complete decision. `seq` orders all decisions across the database. It differs from the guest's request number because spawn, admission, checkpoint and recovery have rows of their own and multiple guests can share a home. The body uses the same typed JSON codec as the worker protocol. Byte arrays and big integers have explicit representations.

The home prepares the record, inserts it in one SQLite statement and only after that statement returns applies it to the in-memory view and replies. One statement suffices because the entire change is a single row. The next expected sequence number is explicit. An obsolete writer that tries to occupy a used sequence position cannot silently append a decision based on an out-of-date prefix.

```text
decide(owner, generation, request):
    require the active worker and generation
    if the number already has an answer:
        compare the recorded call with this call
        return a copy of the recorded answer
    require the next request number
    answer = compute changes from the current handles and immutable files
    row = request, answer, placement decision
    insert row in SQLite
    apply row to the in-memory process record
    return a copy of the answer
```

The design considered separate process, admission, reply and capability tables. The version implemented here retains the prototype's deterministic state transition function and persists its inputs. This avoids a second implementation of those state transitions in SQL. The cost is that a restart reads the entire committed history. Saving a new checkpoint lets the in-memory view discard older replies. It does not compact the database. A deployment with long-lived processes would need a retention and compaction policy.

The operational assumptions matter. One home owns the local store. This is not a protocol for competing homes during a network partition. A successful commit concerns the modeled file state and console. The terminal that displays the accumulated console is outside the transaction. Reopening the CLI can display that text again without creating another console event.

### The same file on another node

A handle such as 3 identifies a process-local record with a path, a read right and a cursor. The home takes its files from an explicit mapping. An open operation resolves the guest's name against that mapping. There is no instruction to open the same path on the destination's host filesystem. The worker transfers a number whose meaning the home preserves.

At construction the home copies file bytes and computes a stable identity over the file names and content digests. On replay it checks the recorded file-set identity. The test changes a byte, observes the refusal to reopen with different contents, then supplies the original bytes. It also mutates a returned read buffer and verifies that the replayed byte is still the original. A fresh second request reads the next byte.

This implementation gives a process access to the named files configured for that home. Handles carry read rights. It does not implement arbitrary capability delegation, remote revocation or independent namespaces per process. Those mechanisms require additional decisions about who can grant a right and what happens to previous grants during recovery.

## 9. Recovery when the image is behind the home

The most instructive failure requires only five calls to `os.putc`. Have the guest print `ABCDE`, recommend beta on request 3 and save the image before delivering the reply for C. Beta receives the recorded answer for C and requests D. The home commits D. The connection breaks before the answer reaches beta.

Two numbers now describe the same process.

- The saved image awaits request 3. Its next computation depends on the answer for C.
- The home has already committed request 4. The authoritative console is `ABCD`.

A rule that recomputes the placement policy for every repeated request will recommend beta again on C. A periodic save can similarly attempt to replace a newer checkpoint while the replacement worker is still consuming old answers. The fix in `Home.apply` captures the last committed request in `replayThrough` at admission. That number stays fixed throughout the activation.

```mermaid
sequenceDiagram
    participant A as Alpha
    participant H as Home
    participant B as Beta
    A->>H: Request 3, print C
    H-->>A: Committed C, move to beta
    A->>H: Park image waiting for 3
    B->>H: Accept offer
    H-->>B: Generation 2, replay through 3
    B->>H: Request 3 again
    H-->>B: Recorded reply
    B->>H: Request 4, print D
    H--xB: D committed, reply lost
    Note over H: Reopen, retire generation 2
    A->>H: Accept new offer
    H-->>A: Generation 3, image 3, replay through 4
    A->>H: Requests 3 and 4 in sequence
    H-->>A: Two recorded replies
    A->>H: Request 5, print E
    H-->>A: Committed E
```

*Figure 6. Recovering from the earlier image.* The restarted worker uses the saved continuation twice before it is entitled to ask for any new effect. The home returns both earlier answers without issuing their old move recommendations.

The distinction between a retry in the same activation and a replay after admission is important. Suppose the answer to request 3 is lost on the original alpha. That worker still needs the move recommendation. Its admission boundary precedes 3. Asking again returns the original recorded move. On beta the same request is inside the replay interval. The application answer remains the same, but the earlier placement decision has already served its purpose.

The worker applies each returned memory write before passing the result words to `Process.reply`. It considers a periodic save only after delivering the reply whose number reaches or exceeds the admission boundary. With `saveEvery: 1` the recovery test consequently sees a single new image waiting for request 5. A worker that dies during the replay can start from the older image again. The recorded responses still exist.

### A trap and a lost reply mean different things

A guest that accesses a byte beyond memory has encountered a program failure. A channel that disappears while the home is replying gives the worker no information about whether the operation committed. Reporting both events as a guest trap can incorrectly finish a recoverable process. The worker loop in `os/courier/src/node.ts` confines its guest trap reporting to starting or restoring the computation, preparing the guest data and delivering a reply. A failure of the transport escapes the worker. Recovery can then use the last committed home state.

Silence on a channel may trigger retransmission. A correlated reply resolves one pending question. If the park succeeded but its acknowledgement was lost, the source has already frozen its driver. Repeating the same park can acknowledge that earlier transition without granting the source another activation. A delayed request from the source's retired generation fails the ownership check.

### Inspection without live effects

The same recovery interval is useful to a debugger. `Home.history(process)` returns detached copies of the checkpoint and the retained decisions. `inspect(guest, open, history)` accepts those copies and an engine factory. Its interface has no channel, worker token or service handler. It reconstructs the request at the saved stop, compares it with the recorded call, delivers the recorded response and stops at the first unanswered request or the result.

In the letters experiment both inspections reach `os.putc(69)` at request 5. The console still holds `ABCD`. This provides a concrete distinction between inspecting what would happen next and authorizing it. A future debugger can display the state at that boundary without acquiring a live worker generation.

## 10. Moving the actual process between architectures

A local equivalence test and an inter-machine transfer answer different questions. Comparing a native engine with WebAssembly tells us whether the two executions agree at a particular stop. A transfer additionally checks whether a different machine can decode the bytes produced by the first one, rebuild the guest locally and continue with the same committed effects.

The baseline test alternated one producer between native and WebAssembly while the second producer always ran WebAssembly. Every other comparison therefore used two WebAssembly instances. The revised `os/courier/test/process.test.ts` runs a continuous native producer beside a continuous WebAssembly producer and compares decoded state at every request. A separate execution alternates fresh engines to exercise repeated moves.

For the transfer we used two scheduled jobs and the same worker executable used by the CLI. Job `j11894` on `uu` ran the source. Job `j11899` on `bling` ran the destination. The ticket script `scripts/01-transfer.ts` spawns the actual `src/cli.ts node --engine native` subprocess and attaches it to the home through standard input and output. The host provides the file `os/courier/examples/log.txt`.

1. **Capture on x86-64.** Start `wc` twice in independent databases. Have each source worker process the first read and reach the first dot. Park for bling at request 3 and close the source home.
2. **Preserve the decision prefix.** Read the committed rows in order. Save their portable encoding with the measured compiler revision, program identity, incarnation, image digest, pending number and offer revision. Compress the two histories and take the resulting log record as an explicit input to the second gate job.
3. **Restore on AArch64.** Independently build the local program description. Check its identity against the source. Insert the exact preceding decisions in order into a fresh local database. Reopen through `Home.open` and verify the incarnation and the image digest. Admit the native worker.
4. **Interrupt the second run.** When the home has committed the next read, withhold the response and send `SIGKILL` to the receiving worker. Reopen the home, retire its running admission and launch a different worker on the destination.
5. **Check the observations.** Assert the entire output, the final generation and the ordered list of all `perform` numbers. Counting rows alone would overlook a duplicated number paired with a missing one.

| Observation | Uninterrupted move | Lost reply after the move |
|---|---|---|
| Process incarnation | `6a14ab21-a651-4cae-ae85-ae62ac15239a` | `7650629c-1f17-46fc-98b5-4eab3d38d0b5` |
| Source | x86-64, generation 1 | x86-64, generation 1 |
| Checkpoint | 238 bytes, request 3 | 238 bytes, request 3 |
| Receiver | AArch64, generation 2 | AArch64, generations 2 and 3 |
| Committed request numbers | 1 through 27 | 1 through 27 |
| Console | `........\n12 244\n` | `........\n12 244\n` |

Both source images have digest `44090ca8eead9f84df3b25dee7559a916bbc471e27e25caf844ada3542f56035`. The two independent process identities demonstrate why even an exact image digest cannot serve as the authority to resume.

The measured transfer is **staged**. The source stops and closes its local store before the destination restores the committed history. The gate transports an explicit test fixture containing the program and decisions. Sending only the 238 bytes would leave the receiving home without its file cursor, recorded replies and admission history. This experiment establishes the portability of the computation and the recoverability of those decisions. It does not measure live network downtime or implement a replicated home.

### Deriving the expected output independently

The file contains 244 bytes. Seven full reads account for 224 bytes. The eighth supplies 20 bytes. A ninth read returns zero and terminates the loop. There are eight progress characters, a close operation and eight characters in the final line including the leading and trailing newline. The request count is

$$
1\ \text{open} + 9\ \text{reads} + 8\ \text{dots} + 1\ \text{close} + 8\ \text{final characters} = 27.
$$

After the killed worker's last read the home has advanced its cursor from 32 to 64. The replacement's image still contains the earlier block at address 256. It first consumes the recorded empty return for request 3, then receives the recorded second block for request 4 and installs it at address 256. Only now can it count the next set of bytes and submit request 5. This explains how the output checks the combined behavior of the compiler, the memory restoration path and the file service.

## 11. Measuring the cost of a compiled continuation

There are at least three distinct costs. A program may pay for having stopping points even when it never stops. A suspension writes and reads the frames that are newly waiting. Constructing a replacement engine adds compilation or instantiation and state restoration. Combining these into one throughput number would give no indication of which part a compiler change improved.

The two build orders in gate request `r11901` start from one input per case. One emits ordinary WebAssembly first and then lowers the resumable form. The other reverses the order. Each ordinary run uses a synchronous `os.suspend` function that counts requests. Each resumable run delivers an empty reply. The middle frames recorded by the two variants were

```json
[["outer#0",11],["inner#0",10,5,15]]
```

and

```json
[["outer#0",10,11],["inner#0",10,5,15]]
```

The newly live value appears before the multiplier in definition order. Both compilation orders produced 495 for the first variant and 505 for the second, with three stops in each case.

### Code size and frame traffic

The same job reused the previous ticket's size study. The two columns of WebAssembly sizes are the emitted ordinary and resumable programs. The Mid counts describe the input before optimization and the resumable output after optimization. The earlier implementation optimized a separate copy to count the input. Its old input counts therefore measure a different stage.

| Program | Input Mid values | Resumable Mid values | Ordinary Wasm bytes | Resumable Wasm bytes |
|---|---:|---:|---:|---:|
| Loop | 24 | 103 | 192 | 516 |
| Fibonacci | 17 | 132 | 176 | 598 |
| Recursive tree | 15 | 88 | 143 | 549 |
| File counter | 68 | 270 | 488 | 1,493 |

The file counter grows by 1,005 bytes compared with the ordinary compilation. Its earlier resumable version measured 1,528 bytes. The difference of 35 bytes between builds is an observation about this program. The study did not isolate the cause of the difference. The generated entry functions and their state operations remain a substantial cost.

The recursive tree example visits every node of a complete binary tree and makes one request per node. A driver that rewrote all waiting frames at every stop would process the full depth of every node. The current driver retains older callers outside the engine. It writes the frames of calls made since the previous stop.

| Depth | Stops | Frames written | Frames in all complete stacks |
|---:|---:|---:|---:|
| 2 | 7 | 13 | 17 |
| 4 | 31 | 61 | 129 |
| 6 | 127 | 253 | 769 |
| 8 | 511 | 1,021 | 4,097 |
| 10 | 2,047 | 4,093 | 20,481 |

For depth $d$ there are $2^i$ nodes at depth $i$. Counting all the frames at every stop gives $\sum_{i=0}^{d}(i+1)2^i$. For $d=10$ this is 20,481. The measured new-frame count is one per request and one per tree edge, or $2N-1$ for $N$ nodes in this example. This saving concerns the temporary unwind. A full checkpoint still serializes the entire waiting chain.

### Timing protocol

The ticket's `gate/75-costs.ts` selects the same study used by CTK-OS-002 and delegates timed execution to the reserved timing resource on `uu`. The loop contains 20 million iterations. The recursive case evaluates Fibonacci at 32. Each engine is warmed up before nine measured rounds. The script reverses the order of the cases on alternating rounds and verifies results against independent calculations. It reports the median, minimum and maximum. The number of calls in the recursive case follows from its two recursive branches and base cases.

The plain kernel has no request branch. The tested kernel has the conditional with a trap on the untaken path. The Courier kernel has the same conditional leading to a suspension. The chosen inputs never take that branch, so this part measures the cost of being able to stop. The tree experiment actually stops and divides elapsed time by the number of requests. Its fresh-engine measurement includes a WebAssembly move at each stop. None of these intervals includes the inter-host transfer procedure or a SQLite commit.

### What the measurements show

The first implementation run was `r11896`. The following medians are nanoseconds per loop iteration or recursive call. They are elapsed time divided by a count of logical operations. A backend may inline a call or simplify the loop. These numbers do not directly measure the latency of a machine call instruction.

| Workload | Plain | Conditional with trap | Conditional with suspension |
|---|---:|---:|---:|
| Loop, native | 1.331 | 1.322 | 1.323 |
| Loop, WebAssembly | 1.319 | 1.319 | 1.318 |
| Fibonacci, native | 1.004 | 0.928 | 1.381 |
| Fibonacci, WebAssembly | 1.176 | 1.230 | 1.618 |

The loop has little measurable difference in this experiment. Fibonacci shows the cost of a call that may suspend even when it returns normally. Its native median is about 38 percent higher than the plain compilation. It performs very little arithmetic per call and each of the two recursive results participates in later work. The tests after potentially stopping calls therefore account for a larger fraction of execution. Comparing the tested column with the plain one also shows that changing a branch can change the optimized code in either direction. These numbers cannot assign a separate exact cost to each instruction.

A different observation initially suggested that the new driver was slower. The previous ticket measured 1.853 ms per move to a fresh WebAssembly engine. The first new run took 3.517 ms. The old host-state record begins with a one-minute load average of 0.65 and the new record with 21.11. To investigate, I ran the unchanged prototype from a detached worktree at `c22d462` through the same timing service, then repeated the new build. The table shows median times per stop in the depth-seven tree. The units differ by row.

| Operation | Earlier prototype study | New build r11896 | Prototype rerun r11910 | New build rerun r11912 |
|---|---:|---:|---:|---:|
| Stop and reply, WebAssembly, µs | 8.91 | 17.56 | 22.07 | 15.61 |
| Stop and reply, native, µs | 172.08 | 224.66 | 221.29 | 218.36 |
| Move to fresh WebAssembly engine, ms | 1.853 | 3.517 | 3.995 | 3.561 |
| One-minute load average at start | 0.65 | 21.11 | 22.83 | 15.57 |

The rerun of the prototype also took substantially longer than its earlier measurement. The minimum to maximum interval for a fresh-engine move was 3.819 to 5.022 ms for the prototype rerun and 3.161 to 4.735 ms for the new build rerun. The ranges overlap. This does not establish an improvement or a regression from the implementation change. Other work on the host varied, and creating a new engine exercises more than the arithmetic loop. Host load is a possible contributor. The measurements do not isolate it as the cause.

The native stop also crosses the native runner's process boundary, while the WebAssembly engine is invoked in the worker. A comparison of these two stop times includes the cost of those interfaces. It cannot tell us which processor executes a given continuation more efficiently.

The full observations are in `sources/os003-courier-1c3002d.tsv`, `sources/os002-courier-compare.tsv` and `sources/os003-courier-repeat.tsv`, each with a neighboring `.state.txt` file. The historical series and the exact workload are in CTK-OS-002, `sources/os002-courier.tsv` and `scripts/05-courier-costs.mjs`. The same script produced all three new series.

## 12. Reviewing and extending this implementation

A new frontend author should begin with the smallest exported function that needs to suspend. Choose the protocol first. Which import will request assistance, which arguments name memory, and which results must be delivered before the guest continues? In this implementation each imported function in the input module is a potential request. A helper intended to run synchronously must already have been resolved into ordinary code before this extension is used.

The compiler accepts a standard linked Mid program with a fixed wasm32 memory when memory is used. It requires numeric request and saved values and supported entry signatures, fixed tables and compatible statically enumerable call targets. The startup action is an explicitly selected export. The worker needs deterministic computation between requests. Mutable numeric globals and the guest's own memory are part of the image. Guest exceptions, mutable tables, passive data initialization, references or raw stack pointers live across a stop and memory growth require state or semantics outside the current encoding.

The two concrete producers in this project illustrate different frontend work. The sum and tree examples construct Mid directly through `mid.program`. The word counter starts in WebAssembly text. `assemble` in `os/courier/examples/programs.ts` uses WABT to produce a binary and the toolkit's Wasm frontend to produce Mid, with `importsThrow: false`. That setting is appropriate for these request imports because the worker returns a typed reply or ends execution. Languages that allow external calls to unwind through guest handlers need their own treatment of that control flow.

### A practical extension exercise

Add an integer-valued request that reads a logical clock supplied by the home. First decide what it means to replay the reading. If the handler looks up the current time on every delivery, a process that restarts may branch differently before it reaches the next request. A simple specification is that one request number gets one recorded integer. For a deterministic exercise use a value derived from the request number. Keep the handler inside the home and check that the clock is never consulted again on replay.

1. Declare the operation and its exact numeric signature in `services.ts`. Describe any ranges it sends or fills. Test a mismatched frontend declaration at plan construction.
2. Emit the corresponding import and call from a small frontend. Use the clock result after a second suspension. Inspect the second site's saved fields.
3. Provide a handler that computes a reply and a description of any state change. Represent the change in the same committed decision the home will replay. Update `Home.apply` if the service introduces new persistent state.
4. Drop the reply after the decision commits. Resume from an older checkpoint and verify the original value is delivered. Call the offline inspector twice and verify that neither inspection changes the durable history.
5. Compare ordinary and resumable executions in both compilation orders. Keep a continuous native producer when comparing intermediate states with WebAssembly. Exercise movement separately.

The important constraint in this exercise is that the service can express its modeled consequence inside the decision. A real external payment, append or message delivery would require the recipient's cooperation to deduplicate a repeated operation. Giving Courier a local transaction cannot impose that behavior on another independent service.

### Running the example

Use the implementation worktree with its npm workspace dependencies installed. This example launches local native and WebAssembly workers. Choose a fresh database path for a new experiment. The SQLite format replaces the earlier line journal.

```sh
npm run -s courier -w os/courier -- describe examples/wc.wat
npm run -s courier -w os/courier -- run examples/wc.wat \
  --file /home/ada/log.txt=examples/log.txt \
  --journal /tmp/courier-article.sqlite
```

The first command exposes the sites and values. The second prints eight dots, a newline, `12 244` and another newline. The workers' admission and movement reports go to the diagnostic stream. The command uses the supplied guest name to select the file bytes. The guest never needs the host's file path.

For the scheduled experiments, `reference/02-reproducing-the-courier-experiments.md` in the ticket gives the exact order of linking the ticket-local suites, capturing the x86-64 history, staging the filtered receipt, restoring on AArch64, measuring, and unlinking the temporary definitions. The shared gate configuration permanently registers the new workspace. Temporary experiment definitions stay in the ticket.

### Verification at publication

The focused gate requests were r11766 for extraction, r11774 for memory and r11783 for the storage and worker changes. Each passed. The final compiler and kernel at `1c3002d` added six recovery tests to the earlier 80 Courier cases. The full checkpoint r11788 covered the resulting workspace suites, including both Courier architectures, the continuation compiler and Mid. The ledger snapshot in `sources/04-checkpoint-at-publication.txt` shows 2,760 of 2,977 required items passed. The remaining 217 belonged to `test/apps/js` on x86-64. This snapshot is an interim result. A separate frontend and Test262 request, r11915, was also pending.

Why does a change to an OS prototype select JavaScript tests? The implementation adds a 27-line optional function to `packages/mid/src/legalize.ts`. Its production caller is `packages/continuations/src/lower.ts`. No standard Mid pipeline enables the pass. The gate follows workspace dependencies and declared inputs. JavaScript consumes Mid, so a change to Mid's implementation selects the consumer even when its compilation path never invokes the new function. This gives broad integration coverage at a cost that depends on the shared workspace, not just the number of lines changed.

### Implementation map

| Question | Start here |
|---|---|
| How is the compiler loaded? | `packages/continuations/src/index.ts` and `packages/continuations/test/plan.test.ts` |
| Which calls stop and which fields survive? | `packages/continuations/src/plan.ts`, especially `analyse` and `StopPlan` |
| How do results cross a stop? | `packages/continuations/src/lower.ts`, `lower` and the generated entry wrappers |
| How is a copied loop repaired? | `packages/mid/src/opt/continue.ts`, `packages/mid/src/ssa.ts` and `packages/mid/test/continue.test.ts` |
| Where are guest accesses checked? | `packages/mid/src/legalize.ts`, `fixedBounds` and `os/courier/test/extent.test.ts` |
| Which bytes identify a checkpoint? | `os/courier/src/image.ts` and `os/courier/src/process.ts` |
| How does an admitted worker communicate? | `os/courier/src/channel.ts`, `node.ts` and `wire.ts` |
| Who can move, resume or finish? | `os/courier/src/home.ts`, `authority.ts` and `scheduler.ts` |
| What survives a crash? | `os/courier/src/store.ts`, `services.ts` and `os/courier/test/recovery.test.ts` |
| Where is the observed execution? | Ticket files `sources/01-uu.txt`, `sources/02-bling.txt` and `sources/03-orders.txt` |
| Where is the original question developed? | `os/textbook/chapters/18-migration.md` and `os/textbook/chapters/23-frontiers.md` |

### Later

- **Arbitrary suspension.** Stopping at a machine instruction outside a request would require additional safepoints or backend information about live locations.
- **Other language runtimes.** A moving garbage collector, managed stack, exception state or mutable function table needs a defined representation and reconstruction procedure before it can cross a stop.
- **Live program replacement.** The program identity currently binds a checkpoint to its original plan. A new program version needs an explicit translation of sites, fields and persistent state.
- **Multiple independent homes.** Distributed ownership transfer needs a protocol for agreement and fencing under partitions. The current transfer has one closed source and one successor.
- **Smaller restores.** Measure large working sets and changed-memory density before choosing a different representation or a database compaction policy.

## 13. What resumed on the other processor

Return to the first dot. The source worker has left an integer handle, the byte and line counts, a saved block of memory and the pending character. The destination has compiled an entry for the same site. Everything needed to continue the arithmetic is present. Whether the character should appear again is a question about earlier operating system decisions.

The home supplies the already recorded empty reply. That permits the guest to enter the next loop iteration. A later worker can even die after committing the next read, and the replacement still receives the correct block. The experiment separates three independently testable properties. The compiler preserves the definitions needed after a call. The driver restores a specific waiting computation. The home determines which worker may commit an effect and which replies are already recorded.
