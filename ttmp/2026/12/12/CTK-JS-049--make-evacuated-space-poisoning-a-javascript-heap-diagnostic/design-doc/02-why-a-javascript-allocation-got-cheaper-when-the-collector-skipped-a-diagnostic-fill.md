---
Title: Why a JavaScript allocation got cheaper when the collector skipped a diagnostic fill
Ticket: CTK-JS-049
Status: complete
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/runtime/gc.rtq
      Note: Source bounds, evacuation, verification and conditional poisoning
    - Path: repo://apps/js/src/native-costs.ts
      Note: Native measurement and attribution
    - Path: repo://apps/js/test/gc.test.ts
      Note: The number and missed field experiments
    - Path: repo://packages/mid/src/opt/gcroots.ts
      Note: Root visibility and reloads at collection points
    - Path: repo://ttmp/2026/12/12/CTK-JS-044--profile-the-remaining-react-ssr-gap-against-node/sources/edges.tsv
      Note: Historic direct calls to the native fill helper
    - Path: repo://ttmp/2026/12/12/CTK-JS-049--make-evacuated-space-poisoning-a-javascript-heap-diagnostic/sources/before.json
      Note: Baseline site costs
    - Path: repo://ttmp/2026/12/12/CTK-JS-049--make-evacuated-space-poisoning-a-javascript-heap-diagnostic/sources/count.json
      Note: Matched site costs after the change
ExternalSources: []
Summary: A site in retryNode executed 451,600 times in each build. Its inclusive cost fell by 88,081,140 instructions when ordinary collections stopped poisoning retired storage.
LastUpdated: 2026-12-12T21:06:21.058411754-05:00
WhatFor: Relate a native call profile to the copying collector, its safety conditions and the measured effect of the guard.
WhenToUse: When explaining an unexpected allocation cost or reviewing the diagnostic modes.
---

# Why a JavaScript allocation got cheaper when the collector skipped a diagnostic fill

An array allocation in React's server renderer ran 451,600 times before a change to the JavaScript runtime. It ran 451,600 times afterward. The three stores that initialized each array executed just as often and cost precisely the same number of instructions. Yet the total charged to the allocation fell from 212,148,156 instructions to 124,067,016.

Where did those 88 million instructions go?

On some calls, allocating the array required a garbage collection. The collector copied the objects that were still needed and then overwrote every byte of the region it had just emptied. This diagnostic technique is called poisoning. CTK-JS-049 made that last write conditional. Understanding why the change is safe requires following an object through two collections. Understanding the measurement requires following a single instruction through several levels of a call profile.

> [!summary]
> Ordinary collections in compiler-toolkit's JavaScript runtime now skip a diagnostic write. Heap verification and allocation stress still enable it. Over 200 React server renders, the native program and host executed **465,571,740 fewer Callgrind instructions, a 5.87% reduction**. The allocation site's saving is part of that total. This experiment measured instruction counts only.

## 1. What React was allocating

A server renderer traverses a tree of components and elements to produce HTML. The traversal needs a way to describe where work occurred. In the measured production bundle, `retryNode` constructs a path from its parent's path, a component name and a key or child index. This is the expression at bundle line 4273.

```js
key = [task.keyPath, name, keyOrIndex]
```

The first entry can itself refer to another array. Passing the result to the renderer can extend the lifetime of that parent. A compiler that wants to remove this allocation has to establish what observes the array and how long those observations remain possible.

CTK-JS-045 had already answered a narrower question about this expression. The compiler knows that the three writes initialize a fresh, dense array. It can place the computed values into the correct slots as their expressions finish. It still allocates the array and evaluates the expressions in order. This matters if a property read invokes a getter, allocates another object or throws.

In compiler-toolkit (CTK), the JavaScript frontend translates operations from bytecode into a typed graph called TJS. A graph operation can retain a reference to its originating bytecode offset. The offset identifies an instruction within a function. Several generated operations may have the same origin. The following table shows the relevant native helper calls grouped by origin in the two CTK-JS-049 captures.

| Offset in `retryNode` | Helper | Calls in each build | Before | After |
|---:|---|---:|---:|---:|
| 112 | `JSAllocateArrayLiteral` | 451,600 | 212,148,156 | 124,067,016 |
| 125 | `JSStoreLiteralElement` | 451,600 | 11,290,000 | 11,290,000 |
| 135 | `JSStoreLiteralElement` | 451,600 | 11,290,000 | 11,290,000 |
| 145 | `JSStoreLiteralElement` | 451,600 | 11,290,000 | 11,290,000 |

The two right columns measure **inclusive instruction references**, abbreviated Ir in Callgrind. Every instruction executed during a call counts toward its inclusive cost, including instructions executed by functions it calls. A function's **self cost** counts the instructions in its own body. This distinction is the first step in reading the table.

Each of the three stores costs 25 instructions per call in this measurement. Dividing the two allocation totals by the call count gives averages of 469.77 and 274.73 instructions. The difference of 195.04 instructions per call says little about the sequence that usually executes. A small number of expensive calls can change the mean while leaving the most frequently executed path untouched.

### Two allocations inside one helper

An array has an identity and length, and it needs storage for its elements. CTK represents these with a `JSArray` and a separate backing object. For the expression above, the selected representation is a packed array of tagged values. A tagged value is a machine word whose bits distinguish a small integer from an object reference. A packed array contains a value at every index below its length.

The literal helper in `apps/js/runtime/js.rtq` forwards the length as both capacity and length.

```text
builtin JSAllocateArrayLiteral(n: int32, kind: int32): Object {
  return AllocateJSArray(n, n, kind);
}
```

In `elements.rtq`, `AllocateJSArray` constructs the backing `FixedArray`, initializes its elements to valid values and constructs the `JSArray` that refers to it. For this literal the initial values are three references to `undefined`. The final stores replace them. During construction the backing object can already be live when the runtime asks for memory for the array header.

```text
JSArray
  length   = 3
  elements -----------------> FixedArray
                                length = 3
                                [0] = parent path
                                [1] = name
                                [2] = key or index
```

This is the state after the stores. Between allocation and the first store there is a different valid state. A correct collector has to handle both. Counting requests for the literal helper gives a precise count of calls at this site, but it cannot tell us the number of raw allocations performed by the whole program.

## 2. How a source expression acquires a collector cost

CTK compiles the program and its runtime together. The runtime functions above are written in `rtq`, a typed language for defining heap objects and operations on them. The JavaScript frontend and the rtq compiler both generate Mid, the toolkit's shared intermediate representation. A native backend turns that representation into machine code. Bulk memory operations can call functions in a native C host.

The first diagram follows one possible execution. The compiler can inline individual functions, so the arrows describe dependencies in the implementation. A profile of a particular executable determines which arrows remain actual machine calls.

```mermaid
flowchart TD
    R[retryNode at offset 112] --> L[JSAllocateArrayLiteral]
    L --> A[AllocateJSArray]
    A --> M[Reserve storage for an object]
    M --> Q{Fits below the limit?}
    Q -->|Yes| B[Advance the allocation top]
    Q -->|No| S[AllocateRawSlow]
    S -->|Collection required| G[CollectGarbage]
    G --> E[Move reachable objects and update references]
    E --> V{Verification or stress?}
    V -->|Yes| F[Fill retired space with 0xF1]
    V -->|No| P[Prepare the next space and reset the limit]
    F --> P
    P --> C[Resume the allocation]
    S -->|No collection needed| C
    B --> I[Initialize the object]
    C --> I
```

### The allocation limit

The heap is the memory in which runtime objects are allocated. Within one active region, the runtime maintains a **top** pointing to the next free byte and a **limit** that controls the fast allocation path. For an aligned request of a known size, reserving memory usually requires a load, an addition, checks and an update. The following pseudocode summarizes `Rt.allocate` in `apps/js/src/rtq/lib.ts`.

```text
reserve(size):
    start = top
    next = start + size
    if unsigned(next) > unsigned(limit) or unsigned(next) < unsigned(start):
        return AllocateRawSlow(size)
    top = next
    return start
```

The second comparison detects arithmetic wraparound. The slow path handles both space exhaustion and the deliberate scheduling of collections. In ordinary execution the limit is the active region's end. In stress mode the runtime sets the limit to the current top so that every positive request enters the slow path. A countdown decides when to collect.

A request that still does not fit after one collection can force a second collection. The first collection can discover that the surviving objects and the new request need a larger region. The runtime then prepares a larger destination. It may take another collection to move the survivors there before the allocation fits. In stress mode, a slow allocation can also return without collecting. Consequently, treating a count of slow allocations as a count of collections requires evidence about that run.

### Attribution follows the current call

Suppose many completed operations have left the current region almost full. A subsequent request for an array forces collection. Its caller waits while the runtime examines roots, copies survivors, checks capacity and optionally writes a diagnostic pattern. The profiler charges those instructions to this call. The earlier operations may have consumed most of the space. Objects retained by completely different parts of the renderer may account for most of the bytes copied.

This gives three questions with three different measurements.

| Question | Evidence that answers it |
|---|---|
| Which operation waited for collection? | The active call chain at the collection. |
| Which operations consumed the available space? | Bytes allocated by site since the previous collection. |
| Which objects made collection expensive? | The reachable graph, bytes copied, roots visited and fixed work per collection. |

Our call profiles answer the first question at selected sites and identify a large component of fixed work. They do not give a per-object lifetime distribution. An allocation can merit investigation even when eliminating that particular allocation would only move the next collection to another caller.

## 3. Finding the write among 1.3 million fills

The earlier CTK-JS-044 investigation retained a table of native call edges. Each row combines a caller, a callee, a count of executions and their inclusive instruction cost. It provides a way to distinguish uses of exactly the same machine operation. This earlier build predates the literal, induction-variable and property-construction changes in CTK-JS-045 through 047.

The program addresses its objects by offsets into a contiguous byte array called linear memory. The target of interest is `ctkw_memory_fill`. The native host implements it in `apps/wasm/src/native/runtime.c`. In simplified form, it checks the destination range against the current linear memory size, selects the low eight bits of the fill value and calls `memset`. The host has no information about the JavaScript object or algorithm that requested the operation. It knows a destination, a byte and a length.

Grouping the 044 rows with that exact host target produces the following distribution. Each row here is a separate set of calls into the same helper.

| Caller | Calls | Inclusive Ir |
|---|---:|---:|
| `CollectGarbage` | 111 | 465,571,185 |
| `GrowFastElements` | 85,617 | 77,200,577 |
| `CreateUnmappedArguments` | 451,600 | 11,370,400 |
| `AllocateJSArray` | 452,080 | 11,302,647 |
| Other 15 callers | 312,580 | 8,761,352 |
| **Total for 19 callers** | **1,301,988** | **574,206,161** |

The collector made **0.0085% of these calls and accounted for 81.08% of their inclusive instructions**. A ranking by frequency would have put the collector well below the array and arguments helpers. The difference is the size of a request. Initializing a short backing array writes a few words. The collector filled an entire heap region at a time.

A second view of the same run narrows the decision. The edge from `AllocateRawSlow` to `CollectGarbage` recorded 111 calls and 742,449,090 inclusive Ir. The 465,571,185 instructions in the first row of the table are already part of that total. They represent 62.71% of that collector cost and 5.51% of the 8,443,798,867 instructions for the entire earlier execution. All three percentages in this section use the same numerator and answer different questions about its importance.

### What the profiler preserved

CTK can attach a label to a generated direct call and associate that label with a compiler value. The native-cost reader in `apps/js/src/native-costs.ts` asks Callgrind for uncompressed instruction positions, locates those labels in the shared object using `nm`, and reads the execution counts and inclusive costs at the corresponding call sites. The origin of the compiler value can then connect the site back to a JavaScript function and bytecode offset.

For 044, the analysis also attributed instruction addresses to native function ranges. This gave the separate caller-to-callee table above. The two 049 builds use a smaller retained selection of JavaScript sites. The selection is sufficient to measure the change at `retryNode` and compare program totals. It does not contain a second full table of runtime edges. That distinction will matter when we account for the final difference.

## 4. When old object storage becomes reusable

A moving garbage collector must preserve every object accessible through the program's live references. It can choose new addresses for these objects as long as references continue to identify the same objects. In CTK, the moving heap occupies two regions of linear memory. Each is called a **semispace**. Initially each has a capacity of 4 MiB. The term *from-space* identifies the source of the current collection, and *to-space* identifies its destination.

An object's address is an offset into linear memory. The addresses in the diagrams below are symbolic. Assume that A is the active region before the first collection, B is the spare, and neither has to grow.

```text
Before collection

A    [ live X ][ dead Y ][ live Z ][        free        ]
     ^                             ^                    ^
     space                         top                  spaceEnd

B    [            available as a destination            ]
     ^                                                  ^
     other                                              otherEnd
```

The collector discovers live objects by following references. It starts with a set of locations called **roots**. In this runtime the movable references can occur on a root stack, in a pending exception, or in fields of the nonmoving image that contains objects created for the compiled module. The collector must be able to change those locations to refer to copies.

### A register can hold the last reference

Consider the interval between allocating the backing array and allocating the array header. The backing array may exist only as the result of the first allocation in generated code. If that value lives in a register when the second allocation collects, simply scanning objects in the heap cannot find it.

The frontend marks values containing JavaScript tags. CTK's `keepRoots` invokes the precise mode of Mid's `keepGcRoots` pass. The pass identifies values that remain live across a call capable of reaching the collector. It arranges for those values to have slots on a root stack in linear memory and for code after the call to use the potentially updated values. Here is the dependency in pseudocode, before redundant saves are eliminated.

```text
backing = allocateAndInitializeElements()
rootStack[slot] = backing
array = allocateHeader()              # may move backing
currentBacking = rootStack[slot]
array.elements = currentBacking
```

Suppose one control-flow branch calls the allocator and another does not. A use after the branches join needs the reloaded value on the first path and the original value on the other. Mid repairs the value definitions along the control-flow edges. A store alone would keep the object alive yet leave the program using an obsolete address. The reload completes the contract.

The image presents a different problem. Its objects stay at fixed addresses but can acquire references into the moving heap. A write barrier records the affected 512-byte region of the image, called a **card**. During collection, `ScanDirtyCards` visits objects intersecting marked cards. If an updated field still references a moving object, its card is marked again for the next collection. The collector can thus find a reference even when no new store occurs between successive collections.

### The first copy also records identity

A tagged JavaScript reference contains the object's aligned address plus one. The low two bits of such a reference are `01`. The first word of a heap object normally refers to a map that describes its layout. During collection the first visit to an object at address `a` produces a copy at `b`. The collector then replaces the first word of the original object with a **forwarding word**.

```text
address of the copy         b
tagged pointer to the copy  b + 1     low bits 01
forwarding word at a        b + 3     low bits 11
```

When a second reference to the original object is encountered, `Evacuate` recognizes the low bits `11`, subtracts two and returns `b + 1`. The second reference now points to the same copy. The order also handles a cycle. By the time a scan follows a field back to an object that has already been copied, that object's forwarding word is in place.

Here is an abbreviated account of the actual operations in `gc.rtq`. The source check matters because a value can be a small integer or a pointer into nonmoving storage.

```text
evacuate(word):
    if word is an immediate value:
        return word
    a = untag(word)
    if a lies outside the source region:
        return word
    if header(a) is a forwarding word:
        return header(a) - 2

    size = objectSize(a)
    b = top
    require b + size <= destinationEnd
    top = b + size
    copy size bytes from a to b
    header(a) = b + 3
    return b + 1
```

The destination has a moving boundary at `top`. A second cursor, `scan`, walks the copies. The interval from the beginning to `scan` contains objects whose fields have been visited. The interval from `scan` to `top` contains copies whose fields still have to be examined. Discovering another object extends the latter interval. This traversal is the implementation's version of Cheney's copying algorithm.

```text
B during traversal

[ scanned copies ][ copies awaiting scan ][ unused bytes ]
^                 ^                       ^              ^
to                scan                    top            toEnd
```

When the cursors meet, every copied object's reference fields have been examined. Given complete roots and correct field declarations, every reachable object has a copy or resides outside the moving region. Every reference needed by the resumed program now identifies a valid object. The collector installs B as the active region and records A as the spare.

This is the point at which the former source can be reused. It still contains old payloads, forwarding words and unreachable objects. No part of the next scan derives its extent by looking for a special byte in that memory. The next scan uses the new destination top, which advances only as whole objects are copied there.

## 5. What the byte 0xF1 detects

A missing root, an omitted field or a use of an address computed before a move can violate the argument above. The program may continue to use a pointer into A. The old address can still be within linear memory, and the bytes there may still look like a valid object. A failed relocation can therefore go undetected.

**Poisoning** deliberately writes a recognizable invalid pattern into retired storage. The collector fills every byte of A with 241, or `0xF1`. A computer reading eight such bytes as a word obtains `0xF1F1F1F1F1F1F1F1`. The low bits look like a tagged reference. Following the apparent map pointer leads outside CTK's 1 GiB linear memory limit. A program that consults that map can trap. A direct read of the old numeric payload can instead return a nonsensical value. The distinction is visible in the regression test below.

Poisoning is useful only while the pattern remains in place. The next collection can overwrite it. A bad pointer that happens to identify a new object after reuse may go unnoticed. Correctness comes from the root and field contracts. The pattern is a way to expose violations of those contracts.

### A bug shared by the collector and its verifier

Heap verification explicitly checks the heap's structure. Given a valid object start, it can check the map, visit its reference fields and check that each points to a valid target or contains a permitted immediate value. It also checks invariants specific to particular classes. The collector and verifier both generate part of their field traversal from the same class descriptions. This creates a subtle limit on how independently they check one another.

Consider the declaration in `apps/js/runtime/base.rtq`.

```text
class ConsOneByteString extends OneByteString {
  first: String;
  second: String;
}
```

A concatenation can hold references to its two parts. The test creates a string of length 21 from `"first half"` and `"second half"`. It deliberately removes the final tagged field from the visitor metadata while compiling a test module. It restores the metadata immediately afterward. The instance layout still includes the second field, but the generated visitor in this module does not enumerate it.

```mermaid
flowchart TD
    Root[Updated root] --> C[Concatenated string in B]
    C -->|first was visited| F[First part in B]
    C -->|second was missed| S[Old second part in A]
    S --> W[Bytes overwritten with 0xF1]
    C --> I[Check the lengths of both parts]
    I --> X[Broken string invariant]
```

The collector copies the concatenated object byte for byte. Its first reference is fixed up. Its second reference retains the old address. A generic verifier traversing the same incomplete set of fields also skips the second reference. The class-specific `VerifyString` implementation reads the lengths of both parts independently of that metadata. It can detect that the object no longer satisfies its declared invariant.

This test needs to observe the heap in the interval between the faulty move and a subsequent explicit verification. It therefore disables automatic verification while forcing the stress setting. It performs a collection directly, establishes that the stale target lies in the old region, reads the poison word and then calls the verifier. A second module with the sound visitor demonstrates that both strings can survive the same operation intact.

A seemingly simple change would have folded the poison write into the existing verification block. The deliberate visitor failure shows why the runtime needs a separate condition. A developer investigating a stale reference can request frequent collections and observe the corrupted state without first running an automatic verifier.

### Why the ordering matters

The verifier needs to distinguish valid object starts from aligned addresses inside an object. It records one bit per eight-byte position in temporary bitmaps. A full region of 4 MiB requires 65,536 bytes for such a bitmap before padding. The runtime places these temporary tables in the spare semispace. A post-collection check also tracks mutable numeric boxes and whether they have unexpected aliases.

The spare before a collection is B. The spare after the swap is A. Calling `VerifyHeap(1)` after poisoning A could therefore replace some of the pattern with bitmap data. There is also a later step, `PrepareNextSpace`, which can replace A with a larger destination for a subsequent collection. The saved source bounds and the order of operations are both significant.

| Operation | Region written | Required effect |
|---|---|---|
| Evacuate an object | New copy and old header | Preserve object contents and identity. |
| Clear verifier bitmaps | Currently spare region | Begin each validation with empty membership sets. |
| Poison the retired source | Saved old bounds | Help diagnose stale references until reuse. |
| Initialize tagged array elements | Newly allocated object | Give the visitor valid fields before a later allocation can collect. |

The last row is especially easy to overlook. An ordinary reused region may contain arbitrary old data. When the rtq compiler lowers a new variable-length object with tagged elements, it emits a zero fill of those elements. Zero encodes a small integer. The specific allocator can then write more precise initial values, such as `undefined` for a packed array. Omitting the diagnostic write does not remove the need to initialize a new object before it can be visited.

## 6. The change in the runtime

The runtime already had independent controls for two diagnostic behaviors. The effective verification setting is the explicit `gc.verify` option when supplied. Otherwise the compiler uses `tk.checks()`, normally enabled for a checks build with `TK_CHECKS=1`. The command line enables verification explicitly with `--verify-heap`. The allocation stress setting comes from `gc.interval` or `--gc-interval N`. A positive interval forces a collection every N allocations. The interval is separate from the changing countdown until the next forced collection.

The production change in `c5aeeef` is at the end of `CollectGarbage`. This is the complete sequence after the space descriptors have been exchanged.

```text
if (VerifyHeapEnabled()) {
  VerifyHeap(1);
}
// Poison stale references in diagnostic runs, after the verifier has used from-space for its bitmaps.
if (VerifyHeapEnabled() || GcInterval() != 0) {
  MemoryFill(from, 241, fromEnd - from);
}
PrepareNextSpace(HeapTop() - to, toEnd - to, request);
ResetLimit();
```

The two predicates enter the compiled program differently. `VerifyHeapEnabled` in `apps/js/src/rtq/gc.ts` produces a constant using the effective setting when the runtime is lowered. `GcInterval` reads an existing module global. The condition belongs at a collection boundary. No additional check executes for each successful fast allocation. Both capacity preparation and resetting the allocation limit execute in every mode.

| Automatic verification | Stress interval | Automatic checks | Retired-space fill |
|---|---|---|---|
| Off | Zero | None | Skipped |
| On | Zero | Before and after | Once |
| Off | Positive | None | Once |
| On | Positive | Before and after | Once |

The supported case is CTK's JavaScript runtime with 64-bit tagged words and a root stack. Modules without a root stack use the existing growing allocator. This patch adds no frontend recognition of React code, no new Mid operation, no host interface and no third option.

Keeping the original write would have preserved the strongest ordinary-build symptom for stale references. Deleting it everywhere would have discarded the stress diagnostic. Restricting the write to previously allocated bytes would have required another saved boundary and would still touch almost the whole source when exhaustion triggered collection. The two existing diagnostic settings express the policy directly.

There is a real consequence for debugging. If generated code has a stale reference, it may read apparently valid bytes for longer in ordinary execution. Raw memory inspection by a host can also reveal old payloads until they are overwritten. No caller should rely on erasure of retired data. This change has no mechanism for reducing the amount of address space reserved for the two regions.

## 7. The experiment that distinguishes reuse from clearing

A benchmark can complete successfully with either policy. A useful regression must establish that a real move occurred, distinguish the two policies at the exact write being changed, and check what happens when the original region becomes a destination again.

The new case in `apps/js/test/gc.test.ts` puts a single `HeapNumber` on the root stack of a small runtime fixture. The first word of a `HeapNumber` is its map. Its second word, eight bytes after the object address, is an IEEE double. The value `42.5` is exactly representable, and the test can inspect it through the host's memory view.

| Observation | Initially | After first move | After second move |
|---|---|---|---|
| Root | `a + 1` | `b + 1` | `a + 1` |
| Active region | A | B | A |
| Live number | 42.5 | 42.5 | 43.5 |
| Header at `a` | HeapNumber map | Forwarding word | HeapNumber map |
| Payload at `a + 8` | 42.5 | 42.5 in ordinary mode | 43.5 |

The test changes the live payload in B to `43.5` between the two collections. This is a fixture operation performed by the host. It makes the two copies distinguishable. The successful second read through the root shows that the new copy replaced the previous contents of A. If both copies had contained `42.5`, the same read could have succeeded even if the old payload had accidentally survived.

The test uses the normal `HeapView.read` method to check the active copy, including its map. It uses a raw `DataView` read for the retired payload. The latter distinction is deliberate. The old header has become a forwarding word even in a completely correct, unpoisoned run.

### The failure before the fix

The new test was run against the unmodified collector first. Its live-copy assertions succeeded. The retired payload assertion produced this diagnostic, recorded in Step 4 of the ticket diary.

```text
AssertionError [ERR_ASSERTION]: no fill of the retired space
actual:   -7.478635795308384e+240
expected: 42.5
```

That particular number has a simple explanation. Reading eight bytes of the integer 241 as a little-endian double gives precisely the observed value. In Node, the following expression reproduces the conversion independently of CTK.

```js
Buffer.alloc(8, 0xf1).readDoubleLE()
// -7.478635795308384e+240
```

The failed assertion established that the test was sensitive to the old write. A change that replaced the pattern with zeros would also fail this particular check. Its scope is intentionally limited to a known surviving object's old payload in a small fixture, observed immediately after a collection. It gives JavaScript code no right to inspect that region.

### What passed

The ordinary two-move case passed with the guard in place. The existing randomized graph case checked that the graph survived, every moving pointer was in the new space and verification still left the old space poisoned. That case ran through the Mid interpreter and WebAssembly adapters of the unit fixture. The deliberately broken visitor test passed in stress-only mode, including its inspection of the poisoned word and explicit invariant failure. That makes four focused test results. The JavaScript workspace type check passed as well.

These checks are complementary. The direct heap fixture can inspect memory between moves. The native application benchmark can demonstrate that the complete renderer still produces its expected output with the new policy. The focused cases did not exercise every combination of flags, target and application program.

## 8. Accounting for 465,571,740 instructions

The comparison used two snapshots of the JavaScript compiler and runtime on the same branch. The first, `3fc372c`, includes CTK-JS-045 through 047. The second, `c5aeeef`, includes the conditional fill. The harness archived each revision's JavaScript sources and used the same toolkit, native backend, bundle and training profile. It rejected a mismatch in either input digest.

The benchmark constructs 200 product rows once using seed 12345 and renders the same page 200 times. Training used two renders of 50 rows with seed 54321. Both builds used the same five explicitly selected SSR experiments. Property iteration also selected the dependent construction optimization. Both captures list the same 43 selected TJS operations and the same execution counts for all 14 retained JavaScript call rows.

The driver computes a length and a 32-bit hash of the final HTML string. It prints `51078 891038458`. The harness compared native stdout exactly with the output captured from Node 22.23.5. This is a check of the result the driver exposes. It does not compare every intermediate page or every byte of HTML independently.

| Measurement | Before | After |
|---|---:|---:|
| Native program and host, Ir | 7,930,141,969 | 7,464,570,229 |
| Native shared object, bytes | 3,645,360 | 3,645,360 |
| Array helper at `retryNode` 112, calls | 451,600 | 451,600 |
| Array helper at `retryNode` 112, inclusive Ir | 212,148,156 | 124,067,016 |
| Output comparison with Node | Equal | Equal |

Subtracting the totals gives a reduction of 465,571,740 Ir. Dividing by the starting total gives **5.8709%**. The array helper accounts for 88,081,140 of those instructions. The other 13 retained site costs are unchanged. The remaining 377,490,600 instructions lie outside the reduction attributed to that one site. The selected sites are only an excerpt of the program.

### An arithmetic check using the earlier profile

The historical call table makes an unusually specific prediction possible. In the older execution there were six direct callers of `AllocateRawSlow`. Their counts add to 111. The same execution had 111 calls from that routine to `CollectGarbage` and 111 from the collector to the fill helper.

| Caller of `AllocateRawSlow` in CTK-JS-044 | Executions |
|---|---:|
| `AllocateJSObjectFromMap` | 23 |
| `GrowFastElements` | 23 |
| `flushSubtree#direct` | 22 |
| `AllocateJSArray` | 21 |
| `renderWithHooks#direct` | 21 |
| `SSRScanHTML` | 1 |

For a consistency check, suppose the new workload has the same distribution of collections and each removed fill contributes the same net number of instructions. The old collector edge cost divided by its 111 calls is exactly 4,194,335 Ir. The new whole-program difference divided by that same historical count is exactly 4,194,340 Ir. Compare the latter number with the change at the array site.

```text
Program difference     111 × 4,194,340 = 465,571,740
Array site difference   21 × 4,194,340 =  88,081,140
Remaining difference    90 × 4,194,340 = 377,490,600
```

The multiplication for the array site uses the old allocator's 21 slow calls and the quotient from the new program total. It reproduces the observed site difference exactly. This also explains the misleading average in Section 1. The same cumulative change could arise from approximately one large saving per 21,505 invocations of the array helper.

Two qualifications matter. First, `AllocateJSArray` serves multiple sites. The earlier table aggregates them. Second, the newer JSON files contain no direct count of collections. These equations support the interpretation that the large reductions come from uncommon collections. They cannot reconstruct the exact sequence of events in the later executable. Even the small difference of 555 Ir between the historical fill cost and the later program reduction cannot be assigned to a particular branch from this evidence.

### Why the instruction count cannot predict elapsed time

The initial semispace holds 4,194,304 bytes. If capacity stays constant, 111 full writes cover a cumulative 444 MiB. That is a sum of write lengths and can include many writes to the same addresses. It is neither a peak heap measurement nor a measure of traffic reaching physical memory.

Callgrind's mean count across these large fills is numerically close to the byte count. The native host delegates the operation to `memset`. The original hardware sample in 044 included 26 samples in the host fill wrapper and libc memset together, accounting for 3.70% of sampled cycle weight **across all callers**. The native cycle sample and Callgrind count represent different events and include different sets of calls. Applying either percentage directly to an elapsed time would assume a relationship the experiment did not measure.

To determine the runtime effect of this change, time the two snapshots on an isolated host with the same training and rendering inputs. Later comparisons that also include child-array changes answer a different question about the combined implementation. Keep that distinction when comparing a new build with Node.

## 9. Reproducing the analysis

The measurements are versioned with the compiler. A reader can audit the cost calculation without compiling anything or loading the larger native traces. From the compiler worktree root, this Python example reads the two evidence sets, selects the exact native helper and compares the array site. The directory globs identify the ticket slugs.

```python
from pathlib import Path
import csv
import json

root = Path("ttmp/2026/12/12")
old = next(root.glob("CTK-JS-044--*")) / "sources"
new = next(root.glob("CTK-JS-049--*")) / "sources"
with (old / "edges.tsv").open() as f:
    edges = list(csv.DictReader(f, delimiter="\t"))
fills = [e for e in edges if e["to"] == "[host] ctkw_memory_fill"]
gc, = [e for e in fills if e["from"] == "CollectGarbage"]
print(len(fills), sum(int(e["calls"]) for e in fills),
      sum(int(e["inclusive_Ir"]) for e in fills))

before, after = [json.loads((new / name).read_text())
                 for name in ("before.json", "count.json")]
assert before["stdout"] == after["stdout"] == "51078 891038458"
assert before["selected"] == after["selected"]
assert before["operations"] == after["operations"]
for name, row in before["calls"].items():
    assert row["calls"] == after["calls"][name]["calls"]
site = "retryNode#2bd39b956f0b@112 JSAllocateArrayLiteral"
total = before["instructions"] - after["instructions"]
share = before["calls"][site]["inclusiveIr"] - after["calls"][site]["inclusiveIr"]
print(total, share, divmod(total, int(gc["calls"])))
```

The expected two lines are `19 1301988 574206161` and `465571740 88081140 (4194340, 0)`. The remainder of zero is the arithmetic observation from Section 8. The script makes the source of the denominator explicit.

The full comparison uses the same Linux x86-64 harness as the preceding SSR work. It requires the workspace dependencies, pinned Node installation, Valgrind and the pinned inputs or the prerequisites for rebuilding them. The following commands give each reproduction its own results directory under the ticket. Use a checkout with the same shared compiler packages as the recorded snapshots. The harness archives the JavaScript frontend and runtime from each revision while running the shared packages from the working tree.

```bash
root=ttmp/2026/12/12
a=$(echo "$root"/CTK-JS-045--*)
t=$(echo "$root"/CTK-JS-049--*)
mkdir -p "$t/scripts/work"
out=$(mktemp -d "$t/scripts/work/reproduce-XXXXXX")
mkdir -p "$out/sources"
batch bash "$a/scripts/01-count.sh" 3fc372c "$out"
mv "$out/sources/count.json" "$out/sources/before.json"
batch bash "$a/scripts/01-count.sh" c5aeeef "$out"
```

### Source map for the investigation

The main checkout is `/home/manuel/code/wesen/go-go-golems/compiler-toolkit`. This investigation used `/home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/js-023-v8-compare` on `ctk-js-045/ssr-construction`. For a reproducible reading, inspect code at `c5aeeef` and the paired evidence at `5c7903f`. The following locations are relative to the compiler repository.

| Subject | Where to read |
|---|---|
| Literal representation and calls | `apps/js/src/whole.ts:667–681`, `apps/js/runtime/js.rtq:182–200` and `apps/js/runtime/elements.rtq:662–695` |
| Layout and field declarations | `apps/js/runtime/base.rtq`, especially `ConsOneByteString`, `FixedArray` and `JSArray` |
| Creation of valid tagged fields | `apps/js/src/rtq/lower.ts:338–360` and `apps/js/src/rtq/heap.ts` |
| Root selection and reloads | `apps/js/src/rtq/gc.ts`, `keepRoots` and `visitTaggedFields`, and `packages/mid/src/opt/gcroots.ts`, precise mode |
| Allocation and the two controls | `apps/js/src/rtq/lib.ts:209–225,530–546`, `apps/js/src/cli.ts:158` and `apps/js/src/rtq/gc.ts`, `GcInterval` and `VerifyHeapEnabled` |
| Collection, forwarding and growth | `apps/js/runtime/gc.rtq:68–105,138–206,230–277` |
| Verifier and string invariant | `apps/js/runtime/gc.rtq`, `VerifyHeap`, `VerifyBoxes` and `VerifyWord`, and `apps/js/runtime/strings.rtq:451` |
| Native memory operation | `apps/wasm/src/native/runtime.c:491–495` |
| Focused tests | `apps/js/test/gc.test.ts:242–278,304–323,410–444` |
| Native instruction attribution | `apps/js/src/native-costs.ts`, `callCosts` and `nativeCalls` |

The project tickets live under `ttmp/2026/12/12/`. CTK-JS-044 contains the historical `sources/edges.tsv`, `sources/host.tsv`, `sources/proof.json`, `sources/sites.tsv` and the analysis that produced them in `scripts/05-costs.py`. The pinned driver is reconstructed or verified by `scripts/01-input.sh`. CTK-JS-045 supplies `scripts/01-count.sh` and `scripts/02-count.ts`. CTK-JS-049 records `sources/before.json`, `sources/count.json`, the original design in `design-doc/01` and the test failure in `log/01-diary.md`. The original collector rationale is in CTK-JS-005, dated 2026-12-08, design document 01, sections 5.6–5.9.

Related vault articles cover [[PROJECT REPORT - CTK-JS-028 - From CPU samples to JavaScript bytecode with trace-repl|native call attribution]], [[PROJECT REPORT - CTK-JS-045 - Initializing JavaScript array literals without repeated property definitions|the key-path literal]] and [[PROJECT REPORT - CTK-JS-047 - Specializing JavaScript property construction during object iteration|the preceding construction optimization]].

## 10. What to investigate next

A different array operation remains in `exports.createElement` at bytecode offset 186. It executed 280,800 general keyed assignments costing 141,030,000 inclusive Ir in each 049 build. An assignment to an absent element can invoke a setter inherited from a prototype. A literal's own-element definition obeys different rules. The next optimization must establish the conditions for a direct store and retain the observable assignment behavior when those conditions fail.

The lesson from the collector applies directly to that investigation. Start with the operation observed at the source, identify the native work charged to it, then locate the code that decides whether that work is necessary. Here the array still needed storage, the collector still needed to move the survivors, and the verifier still needed cleared scratch data. Only the final full-region write had a purpose restricted to diagnostic runs. Changing that one decision removed most of the historically observed collector cost without changing the renderer.
